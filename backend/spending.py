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

from insights import add_months, monthly_equivalent, next_occurrence
from localization import is_essential

PACE_DAYS = 28
PACE_MIN_DAYS = 14
PACE_MIN_PAYMENTS = 5
STALE_BALANCE_DAYS = 14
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
    """The biggest regular income: its next date is the payday."""
    incomes = [
        r for r in recurring
        if r.get("type") == "income" and r.get("active", True) and r.get("frequency", "monthly") != "yearly"
    ]
    return max(incomes, key=lambda r: monthly_equivalent(r["amount"], r.get("frequency", "monthly")), default=None)


def find_payday(recurring: Sequence[dict], manual_payday, today: date) -> Optional[dict]:
    """Next payday after today: from the regular income, otherwise the date given by the user (every month)."""
    income = main_income(recurring)
    if income:
        day = income["next_date"].date()
        frequency, anchor = income.get("frequency", "monthly"), income.get("anchor_day")
    else:
        day = parse_day(manual_payday)
        if day is None:
            return None
        frequency, anchor = "monthly", day.day
    guard = 0
    while day <= today and guard < 600:
        day = next_occurrence(day, frequency, anchor)
        guard += 1
    return {
        "date": day, "frequency": frequency, "anchor": anchor or day.day,
        "name": income.get("name") if income else None,
        "amount": income["amount"] if income else None,
    }


def paydays_between(payday: dict, start: date, end: date) -> int:
    """How many paydays there were after `start`, up to and including `end`."""
    count, step = 0, 1
    while step <= 600:
        if payday["frequency"] == "weekly":
            day = payday["date"] - timedelta(days=7 * step)
        else:
            day = add_months(payday["date"], -step, payday["anchor"])
        if day <= start:
            break
        if day <= end:
            count += 1
        step += 1
    return count


def period_start(payday: dict, day: date) -> date:
    """The last payday on or before `day`: when the current stretch between two paydays began."""
    step = 1
    while step <= 600:
        if payday["frequency"] == "weekly":
            start = payday["date"] - timedelta(days=7 * step)
        else:
            start = add_months(payday["date"], -step, payday["anchor"])
        if start <= day:
            return start
        step += 1
    return day


def bills_before(recurring: Sequence[dict], payday: date) -> List[dict]:
    """Every regular payment still to come before payday (a weekly one can be there several times)."""
    bills = []
    for r in recurring:
        if r.get("type", "expense") != "expense" or not r.get("active", True):
            continue
        day = r["next_date"].date()
        while day < payday and len(bills) < 500:
            bills.append({"name": r.get("name") or r.get("category", ""), "amount": r["amount"], "date": day.isoformat()})
            day = next_occurrence(day, r.get("frequency", "monthly"), r.get("anchor_day"))
    return sorted(bills, key=lambda b: b["date"])


# ---------------------------------------------------------------------------
# Money
# ---------------------------------------------------------------------------

def counts_after_balance(t: dict, balance_at: datetime, balance_day: date) -> bool:
    """Was this payment made after the user typed in the balance (so the balance doesn't include it yet)?"""
    day = t["date"].date()
    if day > balance_day:
        return True
    # The same day: only what was added by hand afterwards; an imported statement may already be in the balance
    return day == balance_day and t["created_at"] > balance_at and not t.get("import_id")


def everyday(t: dict) -> bool:
    """Spending people decide about day by day: no bills, no regular payments."""
    return t.get("type") == "expense" and not t.get("recurring_id") and not is_essential(t.get("category", ""))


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
    goals: Sequence[dict] = (), moves: Sequence[dict] = (),
) -> Optional[dict]:
    """The amount for today and what it is made of. None when the payday isn't known.

    `transactions`: dicts with date, created_at (datetime), amount, type, category, recurring_id, import_id.
    `goals`: the savings goals; money of those marked `on_account` lies in this balance but isn't free.
    `moves`: money put on goals (at, amount, out); `out` means it left for another account.
    """
    payday = find_payday(recurring, settings.get("payday"), today)
    if payday is None:
        return None
    balance_day = parse_day(settings["balance_day"])
    later = [t for t in transactions if counts_after_balance(t, settings["balance_at"], balance_day)]
    done = [t for t in later if t["date"].date() <= today]

    current = settings["balance"] + sum(t["amount"] if t["type"] == "income" else -t["amount"] for t in done)
    # Savings sent to another account left this balance; money taken back from there came in
    current -= sum(m["amount"] for m in moves if m["out"] and m["at"] > settings["balance_at"])
    bills = bills_before(recurring, payday["date"])
    # Expenses entered in advance with a date before payday
    bills += [
        {"name": t.get("description") or t.get("category", ""), "amount": t["amount"], "date": t["date"].date().isoformat()}
        for t in later if t["type"] == "expense" and today < t["date"].date() < payday["date"]
    ]
    bills.sort(key=lambda b: b["date"])
    bills_total = sum(b["amount"] for b in bills)
    # Money put aside from earlier paydays is still in the balance, so it stays reserved
    set_aside = settings.get("set_aside") or 0
    reserved = set_aside * (1 + paydays_between(payday, balance_day, today))
    # What already went to a goal in this time is not waiting to be put aside any more
    since = period_start(payday, balance_day)
    reserved = max(reserved - sum(m["amount"] for m in moves if m["amount"] > 0 and m["at"].date() >= since), 0)
    kept = [g for g in goals if g.get("on_account") and g.get("current_amount", 0) > 0]
    goals_total = sum(g["current_amount"] for g in kept)

    free = current - bills_total - reserved - goals_total
    spent_today = sum(
        t["amount"] for t in done
        if t["type"] == "expense" and not t.get("recurring_id") and t["date"].date() == today
    )
    days = (payday["date"] - today).days
    per_day = max((free + spent_today) / days, 0)
    left_today = per_day - spent_today
    tomorrow = max(free / (days - 1), 0) if days > 1 else None

    if free < 0:
        status = "short"
    elif left_today < 0:
        status = "over"
    else:
        status = "ok"

    return {
        "today": today.isoformat(),
        "status": status,
        "left_today": round(max(left_today, 0), 2),
        "over_today": round(max(-left_today, 0), 2),
        "per_day": round(per_day, 2),
        "tomorrow_per_day": round(tomorrow, 2) if tomorrow is not None else None,
        "spent_today": round(spent_today, 2),
        "days_left": days,
        "payday": payday["date"].isoformat(),
        "current": round(current, 2),
        "bills_total": round(bills_total, 2),
        "bills": bills[:20],
        "reserved": round(reserved, 2),
        # Every part of the balance has a purpose: bills + put aside + goals + free = current
        "goals": [
            {"id": str(g.get("_id", "")), "name": g["name"], "amount": round(g["current_amount"], 2), "target": g["target_amount"]}
            for g in sorted(kept, key=lambda g: -g["current_amount"])
        ],
        "goals_total": round(goals_total, 2),
        "payday_amount": payday["amount"],
        "free": round(free, 2),
        # When short: do the bills at least fit, once the savings are left out?
        "covers_bills": current - bills_total >= 0,
        "balance_stale": (today - balance_day).days >= STALE_BALANCE_DAYS,
        "forecast": build_forecast(free, spent_today, days, daily_pace(transactions, today), today),
    }


def fit_budget(plan: dict, month: Optional[dict]) -> dict:
    """Keep the amount for today within the monthly budget, so both say the same.

    `month` comes from planner.build_plan and is in cents: what is left of this month's budget once
    its bills are paid. The budget only ever lowers the amount; the balance still sets the ceiling.
    """
    if month is None:
        return {**plan, "budget": None}
    left, days = month["left"] / 100, month["days"]
    before_today = left + plan["spent_today"]
    budget = {
        "left": round(left, 2),
        "bills": round(month["reserved"] / 100, 2),
        "days": days,
        "limits_today": False,
        "used_up": before_today <= 0,
        "by_balance": plan["left_today"],
    }
    per_day = before_today / days
    if plan["status"] == "short" or before_today <= 0 or per_day >= plan["per_day"]:
        return {**plan, "budget": budget}

    left_today = per_day - plan["spent_today"]
    # On the last day of the month tomorrow already belongs to a new budget
    tomorrow = plan["tomorrow_per_day"]
    if tomorrow is not None and days > 1:
        tomorrow = min(tomorrow, max(left / (days - 1), 0))
    return {
        **plan,
        "status": "ok" if left_today >= 0 else "over",
        "per_day": round(per_day, 2),
        "left_today": round(max(left_today, 0), 2),
        "over_today": round(max(-left_today, 0), 2),
        "tomorrow_per_day": round(tomorrow, 2) if tomorrow is not None else None,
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
