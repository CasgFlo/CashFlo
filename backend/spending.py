"""How much can be spent today: what is left until payday, a warning when the money won't last,
and a short look at last week.

Plain Python without the database, so it can be tested on its own. It returns numbers only;
the app turns them into sentences.

The starting point is the account balance typed in by the user. Everything added to the app later
moves it, so nobody has to connect a bank account.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import List, Optional, Sequence

from importer import fold
from insights import monthly_equivalent, next_occurrence, previous_occurrence
from localization import is_essential
from planner import cents

PACE_DAYS = 28
PACE_MIN_DAYS = 14
PACE_MIN_PAYMENTS = 5
STALE_BALANCE_DAYS = 14
WAITING_DAYS = 7  # how long the money is spread while pay is due but not confirmed
WEEK_CARD_DAYS = 3  # last week is shown Monday to Wednesday


def parse_day(value) -> Optional[date]:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    try:
        return date.fromisoformat(value)
    except (TypeError, ValueError):
        return None


def to_local(moment: datetime, offset_minutes: int) -> datetime:
    """UTC time -> time on the user's phone, so an evening purchase in New York isn't moved to tomorrow."""
    return moment + timedelta(minutes=offset_minutes)


# ---------------------------------------------------------------------------
# Payday
# ---------------------------------------------------------------------------

def main_income(recurring: Sequence[dict]) -> Optional[dict]:
    """The regular income the plan runs to: the one marked as main, otherwise the biggest."""
    incomes = [
        r for r in recurring
        if r.get("type") == "income" and r.get("active", True) and r.get("frequency", "monthly") != "yearly"
    ]
    chosen = next((r for r in incomes if r.get("is_main")), None)
    return chosen or max(incomes, key=lambda r: monthly_equivalent(r["amount"] or 0, r.get("frequency", "monthly")), default=None)


def find_payday(recurring: Sequence[dict], manual_payday, today: date) -> Optional[dict]:
    """Next payday after today: from the regular income, otherwise the date given by the user (every month)."""
    income = main_income(recurring)
    if income:
        day = income["next_date"].date()
        frequency, anchor = income.get("frequency", "monthly"), income.get("anchor_day")
        # Moved by a few days this time only: the usual day stays for the next ones
        postponed = parse_day(income.get("postponed_to"))
        if postponed and postponed > today:
            return {"date": postponed, "frequency": frequency, "anchor": anchor or day.day, "name": income.get("name"),
                    "amount": income["amount"] or None, "usual": day}
    else:
        day = parse_day(manual_payday)
        if day is None:
            return None
        frequency, anchor = "monthly", day.day
    guard = 0
    while day <= today and guard < 6000:
        day = next_occurrence(day, frequency, anchor)
        guard += 1
    return {
        "date": day, "frequency": frequency, "anchor": anchor or day.day,
        "name": income.get("name") if income else None,
        "amount": (income["amount"] or None) if income else None,
    }


def paydays_between(payday: dict, start: date, end: date) -> int:
    """How many paydays there were after `start`, up to and including `end`."""
    count, day = 0, payday.get("usual") or payday["date"]
    for _ in range(600):
        day = previous_occurrence(day, payday["frequency"], payday["anchor"])
        if day <= start:
            break
        if day <= end:
            count += 1
    return count


def period_start(payday: dict, day: date) -> date:
    """The last payday on or before `day`: when the current stretch between two paydays began."""
    start = payday.get("usual") or payday["date"]
    for _ in range(600):
        start = previous_occurrence(start, payday["frequency"], payday["anchor"])
        if start <= day:
            return start
    return day


def find_horizon(settings: dict, recurring: Sequence[dict], today: date) -> Optional[dict]:
    """Until when the money has to last.

    "payday": the next payday. "date": a day chosen by the user, so the days run down. "rolling": always
    the same number of days ahead, a buffer that never gets shorter. Nothing is switched by itself.
    """
    chosen = settings.get("horizon") or {"kind": "payday"}
    if chosen["kind"] == "rolling":
        return {"kind": "rolling", "end": today + timedelta(days=chosen["days"]), "payday": None, "ended": False}
    if chosen["kind"] == "date":
        end = parse_day(chosen["until"])
        # A finished plan isn't stretched: the user chooses the next one
        return {"kind": "date", "end": max(end, today + timedelta(days=1)), "payday": None, "ended": end <= today}
    payday = find_payday(recurring, settings.get("payday"), today)
    if payday is None:
        return None
    income, end = main_income(recurring), payday["date"]
    waiting = bool(
        settings.get("confirm_income") and income and income["next_date"].date() <= today
        and (parse_day(income.get("postponed_to")) or today) <= today
    )
    if waiting:
        # Pay that should be here but isn't confirmed: neither counted on for tomorrow nor written off for a month
        end = min(end, today + timedelta(days=WAITING_DAYS))
    return {"kind": "payday", "end": end, "payday": payday, "ended": False, "waiting": waiting}


def open_amount(r: dict) -> int:
    """What is still to pay of the nearest payment, in cents."""
    return max(cents(r["amount"]) - cents(r.get("paid_part") or 0), 0)


def bills_before(recurring: Sequence[dict], payday: date) -> List[dict]:
    """Every regular payment still to come before payday (a weekly one can be there several times)."""
    bills = []
    for r in recurring:
        if r.get("type", "expense") != "expense" or not r.get("active", True):
            continue
        day, first = r["next_date"].date(), True
        while day < payday and len(bills) < 500:
            amount = open_amount(r) if first else cents(r["amount"])
            if amount:
                bills.append({
                    "id": str(r.get("_id") or r.get("id") or ""), "name": r.get("name") or r.get("category", ""),
                    "amount": amount / 100, "date": day.isoformat(),
                })
            day, first = next_occurrence(day, r.get("frequency", "monthly"), r.get("anchor_day")), False
    return sorted(bills, key=lambda b: b["date"])


# ---------------------------------------------------------------------------
# Money. Everything is added up in cents; only the result goes back to whole units.
# ---------------------------------------------------------------------------

MAIN = None  # account_id of the account the balance was typed in for


def counts_after_balance(t: dict, balance_at: datetime, balance_day: date) -> bool:
    """Was this payment made after the user typed in the balance (so the balance doesn't include it yet)?"""
    day = t["date"].date()
    if day > balance_day:
        return True
    # The same day: only what was added by hand afterwards; an imported statement may already be in the balance
    return day == balance_day and t["created_at"] > balance_at and not t.get("import_id")


def planned_ahead(t: dict) -> bool:
    """Typed in before its date: the money was already taken off as a bill, so its day isn't charged again."""
    created = t.get("created_day") or t["created_at"].date()
    return t["date"].date() > created


def charged_to_day(t: dict) -> bool:
    """Spending that uses up the amount for its day: no bills, no payments from a reserve, nothing planned ahead."""
    return (
        t.get("type") == "expense" and not t.get("recurring_id") and not t.get("reserve_id")
        and not planned_ahead(t) and t.get("everyday_account", True) and not t.get("before_plan")
    )


def spent_on(transactions: Sequence[dict], day: date) -> int:
    return sum(cents(t["amount"]) for t in transactions if charged_to_day(t) and t["date"].date() == day)


def signed(t: dict) -> int:
    return cents(t["amount"]) if t["type"] == "income" else -cents(t["amount"])


def account_balance(base: dict, account_id, transactions: Sequence[dict], transfers: Sequence[dict], today: date) -> int:
    """The balance typed in for an account, moved by everything entered after it."""
    day = parse_day(base["balance_day"])
    total = cents(base["balance"])
    total += sum(
        signed(t) for t in transactions
        if t.get("account_id") == account_id and t["date"].date() <= today and counts_after_balance(t, base["balance_at"], day)
    )
    for move in transfers:
        if move["at"] > base["balance_at"]:
            total += cents(move["amount"]) * ((move["to"] == account_id) - (move["from"] == account_id))
    return total


def everyday(t: dict) -> bool:
    """Spending people decide about day by day: no bills, no regular payments."""
    return t.get("type") == "expense" and not t.get("recurring_id") and not t.get("reserve_id") and not is_essential(t.get("category", ""))


def daily_pace(transactions: Sequence[dict], today: date) -> Optional[float]:
    """Usual everyday spending per day in the last four weeks; None when there is too little history."""
    since = today - timedelta(days=PACE_DAYS)
    items = [t for t in transactions if everyday(t) and since <= t["date"].date() < today]
    if len(items) < PACE_MIN_PAYMENTS:
        return None
    days = (today - min(t["date"].date() for t in items)).days
    if days < PACE_MIN_DAYS:
        return None
    total = sum(t["amount"] for t in items)
    # One big purchase (a laptop, a trip) says nothing about ordinary days
    regular = sum(t["amount"] for t in items if t["amount"] <= 0.4 * total)
    return regular / days if regular > 0 else None


def build_plan(
    settings: dict, transactions: Sequence[dict], recurring: Sequence[dict], today: date,
    goals: Sequence[dict] = (), moves: Sequence[dict] = (), accounts: Sequence[dict] = (),
    transfers: Sequence[dict] = (), reserves: Sequence[dict] = (),
) -> Optional[dict]:
    """The one place where it is decided what can be spent. None when it isn't known how long the money must last.

    `transactions`: date, created_at, amount, type, category, recurring_id, import_id, account_id, reserve_id.
    `goals`: money of those marked `on_account` lies in this balance but isn't free.
    `moves`: money put on goals by hand (at, amount, out); `out` means it left for an account outside the app.
    `accounts`: other accounts with a purpose ("spend", "savings", "business", "excluded").
    `reserves`: money kept for taxes, costs or savings (group "business" or "savings").
    """
    horizon = find_horizon(settings, recurring, today)
    if horizon is None:
        return None
    payday, end = horizon["payday"], horizon["end"]
    balance_day = parse_day(settings["balance_day"])
    later = [t for t in transactions if t.get("account_id") is MAIN and counts_after_balance(t, settings["balance_at"], balance_day)]

    current = account_balance(settings, MAIN, transactions, transfers, today)
    # Savings sent outside the app left this balance; money taken back from there came in
    current -= sum(cents(m["amount"]) for m in moves if m["out"] and m["at"] > settings["balance_at"])
    balances = {a["id"]: account_balance(a, a["id"], transactions, transfers, today) for a in accounts}
    by_purpose = defaultdict(int)
    for a in accounts:
        by_purpose[a["purpose"]] += balances[a["id"]]
    spendable = current + by_purpose["spend"]

    bills = bills_before(recurring, end)
    # Expenses entered in advance with a date before the end of the plan
    bills += [
        {"id": "", "name": t.get("description") or t.get("category", ""), "amount": cents(t["amount"]) / 100, "date": t["date"].date().isoformat()}
        for t in later if t["type"] == "expense" and today < t["date"].date() < end
    ]
    bills.sort(key=lambda b: b["date"])
    bills_total = sum(cents(b["amount"]) for b in bills)

    # Money put aside from earlier paydays is still in the balance, so it stays reserved
    set_aside, periods, since = cents(settings.get("set_aside") or 0), 1, balance_day
    if payday:
        income = main_income(recurring)
        if income and settings.get("confirm_income"):
            # A payday counts once the money is really there
            key = str(income.get("_id") or income.get("id") or "")
            periods += sum(1 for t in later if t["type"] == "income" and t.get("recurring_id") == key)
        else:
            periods += paydays_between(payday, balance_day, today)
        since = period_start(payday, balance_day)
    elif (settings.get("horizon") or {}).get("start"):
        since = parse_day(settings["horizon"]["start"])
    # What already went to a goal in this time is not waiting to be put aside any more
    moved = sum(cents(m["amount"]) for m in moves if m["amount"] > 0 and m["at"].date() >= since)
    # `aside_extra`: savings from earlier paydays, carried over when only the balance was corrected
    aside = max(set_aside * periods + cents(settings.get("aside_extra") or 0) - moved, 0)

    kept = sorted((g for g in goals if g.get("on_account") and g.get("current_amount", 0) > 0), key=lambda g: -g["current_amount"])
    goals_total = sum(cents(g["current_amount"]) for g in kept)
    # Business money: reserves are covered by the business account first. Income not divided yet isn't private.
    business = [r for r in reserves if r["group"] == "business" and cents(r["amount"]) > 0]
    other = [r for r in reserves if r["group"] != "business" and cents(r["amount"]) > 0]
    undivided = sum(cents(t["amount"]) for t in later if t["type"] == "income" and t.get("business") and not t.get("divided") and t["date"].date() <= today)
    business_total = sum(cents(r["amount"]) for r in business)
    from_private = max(business_total - max(by_purpose["business"], 0), 0) + undivided
    other_total = sum(cents(r["amount"]) for r in other)

    free = spendable - bills_total - aside - goals_total - from_private - other_total
    spent_today = spent_on(transactions, today)
    days = (end - today).days
    # Rounded down, so the daily amounts never add up to more than there is; the rest stays for the last days
    per_day = max(free + spent_today, 0) // days
    if horizon["ended"]:
        per_day = 0
    left_today = per_day - spent_today
    tomorrow = max(free, 0) // (days - 1) if days > 1 else None
    status = "short" if free < 0 else "over" if left_today < 0 else "ok"

    u = lambda c: c / 100  # noqa: E731
    plan = {
        "today": today.isoformat(),
        "status": status,
        "left_today": u(max(left_today, 0)),
        "over_today": u(max(-left_today, 0)),
        "per_day": u(per_day),
        "tomorrow_per_day": u(tomorrow) if tomorrow is not None else None,
        "spent_today": u(spent_today),
        "days_left": days,
        "payday": end.isoformat(),
        "horizon": horizon["kind"],
        "ended": horizon["ended"],
        "waiting": horizon.get("waiting", False),
        "current": u(current),
        "bills_total": u(bills_total),
        "bills": bills[:40],
        "reserved": u(aside),
        "moved_to_goals": u(moved),
        "goals": [
            {"id": str(g.get("_id", "")), "name": g["name"], "amount": u(cents(g["current_amount"])), "target": g["target_amount"], "kind": g.get("kind")}
            for g in kept
        ],
        "goals_total": u(goals_total),
        "reserves": [{k: r.get(k) for k in ("id", "name", "group", "kind", "amount", "due")} for r in business + other],
        "business_total": u(from_private),
        "undivided": u(undivided),
        "savings_total": u(other_total),
        "accounts": [{"id": a["id"], "name": a["name"], "purpose": a["purpose"], "balance": u(balances[a["id"]])} for a in accounts],
        "total": u(spendable + by_purpose["savings"] + by_purpose["business"]),
        "spendable": u(spendable),
        "payday_amount": payday["amount"] if payday else None,
        "free": u(free),
        # When short: do the bills at least fit, once everything put aside is left out?
        "covers_bills": spendable - bills_total >= 0,
        "balance_stale": (today - balance_day).days >= STALE_BALANCE_DAYS,
        "forecast": build_forecast(u(free), u(spent_today), days, daily_pace(transactions, today), today),
    }
    plan["segments"] = build_segments(plan, by_purpose)
    return plan


def is_cushion(goal: dict) -> bool:
    name = fold(goal["name"])
    return goal.get("kind") == "cushion" or "poduszk" in name or "emergency" in name


def build_segments(plan: dict, by_purpose: dict) -> List[dict]:
    """Every part of the money with its purpose. Together they are the total, unless something is missing."""
    forecast = plan["forecast"]
    surplus = min(max(forecast["left_at_payday"], 0), plan["free"]) if forecast and plan["free"] > 0 else 0
    cushion = [g for g in plan["goals"] if is_cushion(g)]
    rest = [g for g in plan["goals"] if not is_cushion(g)]
    line = lambda kind: lambda x: {"kind": kind, "id": x.get("id") or "", "name": x["name"], "amount": x["amount"], "date": x.get("date") or x.get("due")}  # noqa: E731
    private = [r for r in plan["reserves"] if r["group"] == "business"]
    segments = [
        {"key": "bills", "amount": plan["bills_total"], "items": [line("bill")(b) for b in plan["bills"]]},
        {"key": "cushion", "amount": sum(g["amount"] for g in cushion), "items": [line("goal")(g) for g in cushion]},
        {"key": "goals", "amount": sum(g["amount"] for g in rest), "items": [line("goal")(g) for g in rest]},
        {"key": "aside", "amount": plan["reserved"] + plan["savings_total"],
         "items": [line("reserve")(r) for r in plan["reserves"] if r["group"] != "business"]},
        {"key": "business", "amount": plan["business_total"], "items": [line("reserve")(r) for r in private]},
        {"key": "savings_account", "amount": by_purpose["savings"] / 100,
         "items": [line("account")({**a, "amount": a["balance"]}) for a in plan["accounts"] if a["purpose"] == "savings"]},
        {"key": "business_account", "amount": by_purpose["business"] / 100,
         "items": [line("account")({**a, "amount": a["balance"]}) for a in plan["accounts"] if a["purpose"] == "business"]},
    ]
    if surplus >= 1:
        segments += [{"key": "usual", "amount": plan["free"] - surplus, "items": []}, {"key": "spare", "amount": surplus, "items": []}]
    else:
        segments.append({"key": "free", "amount": max(plan["free"], 0), "items": []})
    for s in segments:
        s["amount"] = round(s["amount"], 2)
    return [s for s in segments if s["amount"]]


def fit_budget(plan: dict, month: Optional[dict]) -> dict:
    """Keep the amount for today within the monthly budget, so both say the same.

    The budget covers every expense of the month, bills included, each of them once. `month` comes from
    planner.build_plan and is in cents: what is left once the bills still to come are paid. It is a limit
    chosen by the user, the balance is a limit of fact, and the lower one counts. A budget that is used up
    leaves 0 to spend within the plan, however much is in the account.
    """
    if month is None:
        return {**plan, "budget": None}
    left, days, spent = month["left"], month["days"], cents(plan["spent_today"])
    before_today = left + spent
    per_day = max(before_today, 0) // days
    budget = {
        "left": left / 100,
        "bills": month["reserved"] / 100,
        "days": days,
        "limits_today": False,
        "used_up": before_today <= 0,
        "by_balance": plan["left_today"],
    }
    if plan["status"] == "short" or plan["ended"] or per_day >= cents(plan["per_day"]):
        return {**plan, "budget": budget}

    left_today = per_day - spent
    # On the last day of the month tomorrow already belongs to a new budget
    tomorrow = plan["tomorrow_per_day"]
    if tomorrow is not None and days > 1:
        tomorrow = min(tomorrow, max(left, 0) // (days - 1) / 100)
    return {
        **plan,
        "status": "ok" if left_today >= 0 else "over",
        "per_day": per_day / 100,
        "left_today": max(left_today, 0) / 100,
        "over_today": max(-left_today, 0) / 100,
        "tomorrow_per_day": tomorrow,
        "budget": {**budget, "limits_today": True},
    }


def build_forecast(free: float, spent_today: float, days: int, pace: Optional[float], today: date) -> Optional[dict]:
    """Where the usual pace leads by payday."""
    if pace is None or free < 0:
        return None
    rest_of_today = max(pace - spent_today, 0)
    left = free - rest_of_today - pace * (days - 1)
    result = {"pace": round(pace, 2), "left_at_payday": round(left, 2), "runs_out": None}
    if left < 0:
        after_today = max(free - rest_of_today, 0)
        result["runs_out"] = (today + timedelta(days=min(int(after_today // pace) + 1, days - 1))).isoformat()
    return result


# ---------------------------------------------------------------------------
# Last week
# ---------------------------------------------------------------------------

def build_week(transactions: Sequence[dict], today: date, is_pro: bool = True) -> Optional[dict]:
    """Last full week (Monday to Sunday) against the four before it; only at the start of a new week."""
    if today.weekday() >= WEEK_CARD_DAYS:
        return None
    start = today - timedelta(days=today.weekday() + 7)
    items = [t for t in transactions if everyday(t)]
    if not items:
        return None
    weeks = min((start - min(t["date"].date() for t in items)).days // 7, 4)
    if weeks < 2:
        return None

    now, before = defaultdict(float), defaultdict(float)
    for t in items:
        day = t["date"].date()
        if start <= day < start + timedelta(days=7):
            now[t["category"]] += t["amount"]
        elif start - timedelta(days=7 * weeks) <= day < start:
            before[t["category"]] += t["amount"] / weeks
    spent, usual = sum(now.values()), sum(before.values())
    if spent <= 0 or usual <= 0:
        return None

    # The category that grew the most, if it is worth a mention
    growth = max(((amount - before.get(name, 0), name) for name, amount in now.items()), default=(0, ""))
    top = {"category": growth[1], "extra": round(growth[0], 2)} if growth[0] >= 0.1 * usual else None
    return {
        "from": start.isoformat(),
        "to": (start + timedelta(days=6)).isoformat(),
        "spent": round(spent, 2),
        "usual": round(usual, 2),
        "difference": round(spent - usual, 2),
        "top": top if is_pro else None,
        "locked": bool(top) and not is_pro,
    }


def suggested_set_aside(goals: Sequence[dict], today: date) -> float:
    """What the goals with a deadline need every month."""
    total = 0.0
    for g in goals:
        deadline = parse_day(g.get("deadline"))
        missing = g["target_amount"] - g.get("current_amount", 0)
        if deadline is None or deadline <= today or missing <= 0:
            continue
        months = max((deadline.year - today.year) * 12 + deadline.month - today.month, 1)
        total += missing / months
    return round(total)
