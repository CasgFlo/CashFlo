"""The private advisor: four checks, the next best steps and answers to questions about one's own money.

Plain Python without the database, so it can be tested on its own. No outside AI is asked: every
number comes from the user's own entries, so an answer can always be traced back and is never made up.
Texts are Polish and written without gendered verb forms ("wydano", not "wydałeś").

It helps with everyday money: spending, bills, saving, goals. It never recommends investments
or financial products; in Poland that needs a licence, and the app has none.
"""

from __future__ import annotations

import math
import re
from collections import defaultdict
from datetime import date, timedelta
from typing import Callable, Dict, List, Optional, Sequence, Tuple

from importer import fold
from insights import MONTHS_LOCATIVE, add_months, monthly_equivalent, next_occurrence
from localization import MONTHS_EN, is_essential, money

HISTORY_MONTHS = 3          # full months the averages are based on
CUSHION_MONTHS = 3          # an emergency fund should cover this many months of spending
GOOD_SAVINGS_RATE = 0.10    # keep at least a tenth of the income
GOOD_FIXED_SHARE = 0.50     # bills up to half of the income
HIGH_FIXED_SHARE = 0.65
SAVE_SHARE = 0.6            # part of the usual surplus that is safe to put away right after payday
CUT_SHARE = 0.10            # a first cut people can keep up
MAX_STEPS = 4
MAX_QUESTION = 200

_CUSHION_WORDS = ("poduszk", "awaryj", "czarna godz", "bezpiecz", "emergency", "rainy", "safety")


def _floor(value: float, step: int) -> float:
    return math.floor(max(value, 0) / step) * step


def _ceil(value: float, step: int) -> float:
    return math.ceil(max(value, 0) / step) * step


def _nice_step(value: float) -> int:
    return 100 if value >= 2000 else 50 if value >= 500 else 10


# ---------------------------------------------------------------------------
# Facts: what the entries say
# ---------------------------------------------------------------------------

def _full_months(transactions: Sequence[dict], today: date) -> List[Tuple[int, int]]:
    """Up to three full months before this one, without the month in which the user only started."""
    if not transactions:
        return []
    first = min(t["date"] for t in transactions).date()
    spent = {(t["date"].year, t["date"].month) for t in transactions if t.get("type", "expense") == "expense"}
    months = []
    for back in range(1, HISTORY_MONTHS + 1):
        start = add_months(today.replace(day=1), -back)
        if (start.year, start.month) in spent and first <= start + timedelta(days=6):
            months.append((start.year, start.month))
    return months


def build_facts(
    transactions: Sequence[dict],
    recurring: Sequence[dict],
    goals: Sequence[dict],
    budget: Optional[dict],
    plan: Optional[dict],
    set_aside: Optional[float],
    unused: Sequence[dict],
    answered: Sequence[str],
    today: date,
    pro: bool = True,
) -> dict:
    """Everything the checks, steps and answers are based on.

    `plan`: spending.build_plan after fit_budget, or None. `unused`: subscriptions the user marked as
    not used (key, name, yearly_amount). `answered`: keys of the coach questions already answered.
    `pro`: limits for single categories need Pro, so others are pointed to the monthly budget.
    """
    months = _full_months(transactions, today)
    count = len(months)
    income = expenses = essential = 0.0
    by_category: Dict[str, float] = defaultdict(float)
    now_income = now_spent = 0.0
    now_by_category: Dict[str, float] = defaultdict(float)
    for t in transactions:
        key = (t["date"].year, t["date"].month)
        is_income = t.get("type", "expense") == "income"
        category = t.get("category") or "Inne"
        if key in months:
            if is_income:
                income += t["amount"]
            else:
                expenses += t["amount"]
                by_category[category] += t["amount"]
                if is_essential(category):
                    essential += t["amount"]
        elif key == (today.year, today.month) and t["date"].date() <= today:
            if is_income:
                now_income += t["amount"]
            else:
                now_spent += t["amount"]
                now_by_category[category] += t["amount"]

    active = [r for r in recurring if r.get("active", True)]
    monthly = lambda r: monthly_equivalent(r["amount"], r.get("frequency", "monthly"))  # noqa: E731
    regular_income = sum(monthly(r) for r in active if r.get("type") == "income")
    bills = [r for r in active if r.get("type", "expense") == "expense"]
    subscriptions = sorted((r for r in bills if r.get("is_subscription")), key=monthly, reverse=True)

    avg_income = income / count if count else 0.0
    if avg_income <= 0:
        avg_income = regular_income
    avg_expenses = expenses / count if count else 0.0
    known = avg_income > 0 and avg_expenses > 0
    surplus = avg_income - avg_expenses if known else None

    cushion_goal = next((g for g in goals if any(w in fold(g["name"]) for w in _CUSHION_WORDS)), None)
    return {
        "today": today,
        "months": count,
        "has_transactions": bool(transactions),
        "transactions": transactions,
        "avg_income": round(avg_income, 2),
        "avg_expenses": round(avg_expenses, 2),
        "avg_essential": round(essential / count, 2) if count else 0.0,
        "avg_by_category": {k: round(v / count, 2) for k, v in by_category.items()} if count else {},
        "surplus": round(surplus, 2) if surplus is not None else None,
        "now_income": round(now_income, 2),
        "now_spent": round(now_spent, 2),
        "now_by_category": {k: round(v, 2) for k, v in now_by_category.items()},
        "regular_income": round(regular_income, 2),
        "bills": bills,
        "fixed_monthly": round(sum(monthly(r) for r in bills), 2),
        "subscriptions": subscriptions,
        "subscriptions_monthly": round(sum(monthly(r) for r in subscriptions), 2),
        "goals": list(goals),
        "cushion_goal": cushion_goal,
        "cushion_target": _ceil(avg_expenses * CUSHION_MONTHS, 100) if avg_expenses else 0.0,
        "budget_limit": float((budget or {}).get("monthly_limit") or 0),
        "category_limits": dict((budget or {}).get("category_limits") or {}),
        "plan": plan,
        "set_aside": float(set_aside or 0),
        "unused": list(unused),
        "answered": set(answered),
        "pro": pro,
        # Filled in by the server: sources of income (name, monthly) and the kinds of saving
        "incomes": [{"name": r.get("name") or r.get("category") or "", "monthly": round(monthly(r), 2)} for r in active if r.get("type") == "income"],
        "savings": {},
    }


def safe_saving(facts: dict) -> float:
    """What can be put away each month and still leave room for surprises."""
    surplus = facts["surplus"]
    return _floor(surplus * SAVE_SHARE, 10) if surplus and surplus > 0 else 0.0


def easiest_cut(facts: dict) -> Optional[dict]:
    """The flexible category that costs the most, with a first, realistic limit for it.

    Categories that already have a limit are left out: a second, looser one would only confuse.
    """
    limited = facts["category_limits"] if facts["pro"] else {}
    flexible = [
        (name, amount) for name, amount in facts["avg_by_category"].items()
        if not is_essential(name) and amount >= 100 and not limited.get(name)
    ]
    if not flexible:
        return None
    name, average = max(flexible, key=lambda c: c[1])
    limit = _floor(average * (1 - CUT_SHARE), 10)
    return {"category": name, "average": average, "limit": limit, "monthly": round(average - limit, 2)}


# ---------------------------------------------------------------------------
# Wording
# ---------------------------------------------------------------------------

def _tools(lang: str, currency: str) -> Tuple[Callable[[str, str], str], Callable[[float], str]]:
    english = lang == "en"
    return (lambda polish, en: en if english else polish), (lambda amount: money(amount, currency, lang))


def _route(label: str, to: str, **params) -> dict:
    return {"type": "route", "label": label, "to": to, "params": {k: str(v) for k, v in params.items()}}


def _limit_action(facts: dict, cut: dict, T, named: bool = False) -> dict:
    """`named`: the button says which category, when the text around it mentions more than one."""
    if facts["pro"]:
        label = T(f"Ustaw limit: {cut['category']}", f"Set a limit: {cut['category']}") if named else T("Ustaw limit", "Set a limit")
        return _route(label, "/budget/settings", category=cut["category"], limitFor=_plain(cut["limit"]))
    return _route(T("Ustaw budżet", "Set budget"), "/budget/settings", limit=_plain(suggested_budget(facts)))


def _plain(value: float) -> str:
    """Amount for a form field: 900.0 -> '900', 12.5 -> '12.50'."""
    return str(int(value)) if float(value).is_integer() else f"{value:.2f}"


def _months_text(months: float, lang: str) -> str:
    n = max(int(math.ceil(months)), 1)
    if lang == "en":
        return f"{n} month" if n == 1 else f"{n} months"
    if n == 1:
        return "miesiąc"
    return f"{n} miesiące" if n % 10 in (2, 3, 4) and n % 100 not in (12, 13, 14) else f"{n} miesięcy"


def _month_name(day: date, lang: str) -> str:
    """'w maju 2027' / 'in May 2027'"""
    return f"in {MONTHS_EN[day.month - 1]} {day.year}" if lang == "en" else f"{MONTHS_LOCATIVE[day.month - 1]} {day.year}"


# ---------------------------------------------------------------------------
# Four checks
# ---------------------------------------------------------------------------

def build_checks(facts: dict, lang: str = "pl", currency: str = "PLN") -> List[dict]:
    """Surplus, emergency fund, fixed costs, budget. `status`: good, watch, act or unknown."""
    T, m = _tools(lang, currency)
    checks = []

    def add(key, icon, title, status, value, text, action=None):
        checks.append({"key": key, "icon": icon, "title": title, "status": status, "value": value, "text": text, "action": action})

    # 1. Is anything left at the end of the month?
    title = T("Nadwyżka", "Surplus")
    surplus, income = facts["surplus"], facts["avg_income"]
    if surplus is None:
        if income <= 0:
            add("surplus", "trending-up", title, "unknown", None,
                T("Dodaj stałą wypłatę, a policzymy, ile zostaje co miesiąc.", "Add your regular salary to see what is left each month."),
                _route(T("Dodaj wypłatę", "Add salary"), "/recurring"))
        else:
            add("surplus", "trending-up", title, "unknown", None,
                T("Potrzebny jest jeden pełny miesiąc wydatków.", "One full month of spending is needed."),
                _route(T("Wgraj historię z banku", "Import bank history"), "/import"))
    else:
        rate = surplus / income
        status = "good" if rate >= GOOD_SAVINGS_RATE else "watch" if rate >= 0 else "act"
        value = T(f"{m(surplus)} miesięcznie", f"{m(surplus)} a month")
        if surplus < 0:
            text = T(f"Wydatki są wyższe od przychodów o ok. {m(-surplus)} miesięcznie.", f"Spending is about {m(-surplus)} a month above income.")
        elif status == "watch":
            text = T(f"Zostaje {round(rate * 100)}% przychodów. Dobry cel to co najmniej 10%.", f"{round(rate * 100)}% of income is left. Aim for at least 10%.")
        else:
            text = T(f"Zostaje {round(rate * 100)}% przychodów. Tak trzymać.", f"{round(rate * 100)}% of income is left. Keep it up.")
        add("surplus", "trending-up", title, status, value, text)

    # 2. How long would the emergency fund last?
    title = T("Poduszka finansowa", "Emergency fund")
    goal, average = facts["cushion_goal"], facts["avg_expenses"]
    if goal is None:
        target = facts["cushion_target"]
        text = (T(f"Cel na start: {m(target)}, czyli 3 miesiące wydatków.", f"A good target: {m(target)}, three months of spending.") if target else
                T("Pieniądze na 3 miesiące życia, gdy coś pójdzie nie tak.", "Money for three months, in case something goes wrong."))
        params = {"name": T("Poduszka finansowa", "Emergency fund")}
        if target:
            params["target"] = _plain(target)
        # Someone who has just started isn't behind with anything yet
        add("cushion", "umbrella", title, "act" if target else "unknown", None, text, _route(T("Utwórz cel", "Create goal"), "/goal/add", **params))
    elif not average:
        add("cushion", "umbrella", title, "unknown", m(goal["current_amount"]),
            T("Po pełnym miesiącu wydatków powiemy, na jak długo wystarczy.", "After a full month of spending you will see how long it lasts."),
            _route(T("Zobacz cel", "See goal"), "/goals"))
    else:
        covered = goal["current_amount"] / average
        status = "good" if covered >= CUSHION_MONTHS else "watch" if covered >= 1 else "act"
        weeks = int(covered * 52 / 12)
        lasts = (T(f"ok. {_months_text(math.floor(covered), lang)}", f"about {_months_text(math.floor(covered), lang)}") if covered >= 1 else
                 T(f"ok. {weeks} tyg.", f"about {weeks} weeks") if weeks >= 2 else T("kilka dni", "a few days"))
        text = T(f"Wystarczy na {lasts} życia. Cel to 3 miesiące.", f"It covers {lasts}. The goal is three months.") if status != "good" else \
            T(f"Wystarczy na {lasts} życia.", f"It covers {lasts}.")
        add("cushion", "umbrella", title, status, m(goal["current_amount"]), text, _route(T("Zobacz cel", "See goal"), "/goals"))

    # 3. How much of the income is spoken for?
    title = T("Stałe płatności", "Fixed costs")
    fixed = facts["fixed_monthly"]
    if fixed <= 0:
        add("fixed", "repeat", title, "unknown", None,
            T("Dodaj czynsz, rachunki i subskrypcje.", "Add your rent, bills and subscriptions."),
            _route(T("Dodaj płatności", "Add payments"), "/recurring"))
    elif income <= 0:
        add("fixed", "repeat", title, "unknown", T(f"{m(fixed)} miesięcznie", f"{m(fixed)} a month"),
            T("Dodaj wypłatę, aby zobaczyć, jaką to część przychodów.", "Add your salary to see what part of income it is."),
            _route(T("Dodaj wypłatę", "Add salary"), "/recurring"))
    else:
        share = fixed / income
        status = "good" if share <= GOOD_FIXED_SHARE else "watch" if share <= HIGH_FIXED_SHARE else "act"
        pct = round(share * 100)
        text = (T(f"To {pct}% przychodów, bezpieczny poziom.", f"That is {pct}% of income, a safe level.") if status == "good" else
                T(f"To {pct}% przychodów. Bezpieczniej jest do 50%.", f"That is {pct}% of income. Up to 50% is safer."))
        add("fixed", "repeat", title, status, T(f"{m(fixed)} miesięcznie", f"{m(fixed)} a month"), text,
            _route(T("Przejrzyj", "Review"), "/recurring"))

    # 4. Is this month going to plan?
    title = T("Budżet", "Budget")
    limit = facts["budget_limit"]
    if limit <= 0:
        params = {}
        if facts["avg_expenses"]:
            params["limit"] = _plain(suggested_budget(facts))
        add("budget", "wallet", title, "act" if facts["avg_expenses"] else "unknown", None,
            T("Bez limitu trudno zauważyć, że wydatki rosną.", "Without a limit it is hard to notice spending creep up."),
            _route(T("Ustaw budżet", "Set budget"), "/budget/settings", **params))
    else:
        today = facts["today"]
        days = (add_months(today.replace(day=1), 1) - today.replace(day=1)).days
        used, passed = facts["now_spent"] / limit, today.day / days
        left = limit - facts["now_spent"]
        over = [name for name, cap in facts["category_limits"].items() if facts["pro"] and 0 < cap < facts["now_by_category"].get(name, 0)]
        status = "act" if left < 0 else "watch" if over or (used > passed + 0.1 and used > 0.5) else "good"
        value = T(f"zostało {m(left)}", f"{m(left)} left") if left >= 0 else T(f"{m(-left)} ponad", f"{m(-left)} over")
        if left < 0:
            text = T("Limit na ten miesiąc jest już przekroczony.", "This month's limit has been passed.")
        elif over:
            text = T(f"Całość się mieści, ale limit przekroczyły: {', '.join(over)}.", f"The total is fine, but these went over their limit: {', '.join(over)}.") if len(over) > 1 else \
                T(f"Całość się mieści, ale limit przekroczyła kategoria {over[0]}.", f"The total is fine, but {over[0]} went over its limit.")
        elif status == "watch":
            text = T(f"Wydano {round(used * 100)}% limitu, a minęło {round(passed * 100)}% miesiąca.",
                     f"{round(used * 100)}% of the limit is spent and {round(passed * 100)}% of the month has passed.")
        else:
            text = T("Ten miesiąc idzie zgodnie z planem.", "This month is going to plan.")
        add("budget", "wallet", title, status, value, text, _route(T("Zobacz budżet", "See budget"), "/budget/settings"))
    return checks


def suggested_budget(facts: dict) -> float:
    """A monthly limit that is a little tighter than usual and leaves a tenth of the income."""
    average, income = facts["avg_expenses"], facts["avg_income"]
    wanted = average * 0.95
    if income > 0:
        wanted = min(wanted, income * (1 - GOOD_SAVINGS_RATE))
    # A limit far below the usual spending would be broken in the first week
    wanted = max(wanted, average * 0.8)
    return _floor(wanted, _nice_step(wanted)) or 10.0


# ---------------------------------------------------------------------------
# Next steps
# ---------------------------------------------------------------------------

def build_steps(facts: dict, dismissed: Sequence[str] = (), lang: str = "pl", currency: str = "PLN") -> List[dict]:
    """What to do next, the most useful first. Every step says why and what it changes."""
    T, m = _tools(lang, currency)
    steps: List[dict] = []

    def add(key, icon, title, text, action, yearly=0.0):
        steps.append({"key": key, "icon": icon, "title": title, "text": text, "action": action, "yearly": round(yearly)})

    surplus = facts["surplus"]
    cut = easiest_cut(facts)
    limits = {fold(k) for k in facts["category_limits"]}

    if not facts["has_transactions"]:
        add("import", "cloud-upload", T("Wgraj historię z banku", "Import your bank history"),
            T("To najszybszy start: plik z banku zamiast przepisywania. Po nim powiemy, gdzie uciekają pieniądze.",
              "The fastest start: a file from your bank instead of typing. After that you will see where the money goes."),
            _route(T("Wybierz plik", "Choose file"), "/import"))

    # Money may run out before payday: that comes before any long-term plan. The key holds the payday,
    # so a tip put off now comes back with the next pay period.
    plan = facts["plan"] or {}
    forecast = plan.get("forecast") or {}
    in_trouble = plan.get("status") == "short" or bool(forecast.get("runs_out"))
    if plan.get("status") == "short":
        missing = m(-plan["free"])
        if plan.get("covers_bills") and plan.get("goals_total") and -plan["free"] > (plan.get("reserved") or 0):
            add(f"short:{plan['payday']}", "alert-circle", T(f"Cele zajmują o {missing} za dużo", f"Your goals take up {missing} too much"),
                T("Na rachunki wystarczy, ale pieniądze na cele są już częściowo wydane. Popraw kwoty celów albo stan konta.",
                  "There is enough for the bills, but part of the goal money is already spent. Correct the goals or the balance."),
                _route(T("Zobacz cele", "See goals"), "/goals"))
        elif plan.get("covers_bills") and facts["set_aside"]:
            add(f"short:{plan['payday']}", "alert-circle", T(f"Odłóż w tym miesiącu o {missing} mniej", f"Save {missing} less this month"),
                T("Na rachunki wystarczy, ale nie na całe oszczędności. Lepiej odłożyć mniej, niż pożyczać przed wypłatą.",
                  "There is enough for the bills but not for all the savings. Saving less beats borrowing before payday."),
                _route(T("Zmień kwotę", "Change the amount"), "/plan/settings"))
        else:
            add(f"short:{plan['payday']}", "alert-circle", T(f"Do wypłaty brakuje {missing}", f"{missing} short until payday"),
                T("Rachunki są większe niż stan konta. Sprawdź, którą płatność da się przesunąć, i zadzwoń przed terminem.",
                  "The bills are bigger than your balance. See which payment can wait and call before it is due."),
                _route(T("Zobacz rachunki", "See the bills"), "/recurring"))
    elif forecast.get("runs_out"):
        # The same amount as on the home screen, unless today's is already spent
        enough = (plan.get("tomorrow_per_day") or 0) if plan["status"] == "over" else plan["per_day"]
        day = date.fromisoformat(forecast["runs_out"])
        add(f"pace:{plan['payday']}", "speedometer", T(f"Zwolnij do {m(math.floor(enough))} dziennie", f"Slow down to {m(math.floor(enough))} a day"),
            T(f"Zwykle wydajesz ok. {m(forecast['pace'])} dziennie. W tym tempie pieniądze skończą się {day:%d.%m}, przed wypłatą.",
              f"You usually spend about {m(forecast['pace'])} a day. At this pace the money runs out on {day:%d/%m}, before payday."),
            _route(T("Zobacz wydatki", "See spending"), "/stats"))

    # Spending more than comes in: nothing else matters as much
    if surplus is not None and surplus < 0 and cut:
        add("deficit", "alert-circle", T(f"Zetnij wydatki o {m(-surplus)} miesięcznie", f"Cut spending by {m(-surplus)} a month"),
            T(f"Co miesiąc wychodzi więcej, niż wpływa. Najłatwiej zacząć od kategorii {cut['category']}: średnio {m(cut['average'])} miesięcznie.",
              f"More goes out than comes in. {cut['category']} is the easiest place to start: {m(cut['average'])} a month on average."),
            _limit_action(facts, cut, T), -surplus * 12)

    # Money for nothing: subscriptions the user already said they don't use
    for item in sorted(facts["unused"], key=lambda i: -i["yearly_amount"])[:2]:
        add(f"cancel:{item['key']}", "close-circle", T(f"Anuluj {item['name']}", f"Cancel {item['name']}"),
            T(f"Ta subskrypcja jest oznaczona jako nieużywana, a kosztuje {m(item['yearly_amount'])} rocznie.",
              f"You marked it as not used, and it costs {m(item['yearly_amount'])} a year."),
            {"type": "coach", "label": T("Już anulowane", "Already cancelled"), "key": item["key"], "answer": "cancelled"},
            item["yearly_amount"])

    if facts["plan"] is None and facts["has_transactions"]:
        add("plan", "today", T("Policz kwotę na każdy dzień", "Work out an amount for each day"),
            T("Podaj stan konta. Odejmiemy rachunki i powiemy, ile można dziś wydać bez obaw.",
              "Enter your balance. We take off the bills and tell you what is safe to spend today."),
            _route(T("Podaj stan konta", "Enter balance"), "/setup"))

    if facts["budget_limit"] <= 0 and facts["avg_expenses"]:
        limit = suggested_budget(facts)
        saved = max(facts["avg_expenses"] - limit, 0)
        add("budget", "wallet", T(f"Ustaw budżet {m(limit)}", f"Set a budget of {m(limit)}"),
            T(f"Średnio wydajesz {m(facts['avg_expenses'])} miesięcznie. Taki limit jest realny i zostawia więcej na koncie.",
              f"You spend {m(facts['avg_expenses'])} a month on average. This limit is realistic and leaves more in the account."),
            _route(T("Ustaw budżet", "Set budget"), "/budget/settings", limit=_plain(limit)), saved * 12)

    if facts["cushion_goal"] is None and facts["cushion_target"]:
        saving = safe_saving(facts)
        when = (T(f" Odkładając {m(saving)} miesięcznie, zbierzesz ją w {_months_text(facts['cushion_target'] / saving, lang)}.",
                  f" Saving {m(saving)} a month gets you there in {_months_text(facts['cushion_target'] / saving, lang)}.") if saving else "")
        add("cushion", "umbrella", T("Zacznij poduszkę finansową", "Start an emergency fund"),
            T(f"{m(facts['cushion_target'])} to 3 miesiące Twoich wydatków.{when}",
              f"{m(facts['cushion_target'])} is three months of your spending.{when}"),
            _route(T("Utwórz cel", "Create goal"), "/goal/add", name=T("Poduszka finansowa", "Emergency fund"), target=_plain(facts["cushion_target"])))

    saving = safe_saving(facts)
    if saving >= 50 and facts["set_aside"] < saving * 0.8 and facts["plan"] is not None and not in_trouble:
        text = (T(f"Zwykle zostaje {m(surplus)}. Teraz odkładasz {m(facts['set_aside'])}. Pieniądze odłożone od razu po wypłacie nie znikają po drodze.",
                  f"You usually have {m(surplus)} left and put away {m(facts['set_aside'])}. Money saved right after payday doesn't slip away.") if facts["set_aside"] else
                T(f"Zwykle zostaje {m(surplus)}. Pieniądze odłożone od razu po wypłacie nie znikają po drodze.",
                  f"You usually have {m(surplus)} left. Money saved right after payday doesn't slip away."))
        add("save", "trending-up", T(f"Odkładaj {m(saving)} po każdej wypłacie", f"Save {m(saving)} after each payday"), text,
            _route(T("Ustaw kwotę", "Set the amount"), "/plan/settings", aside=_plain(saving)), (saving - facts["set_aside"]) * 12)

    if cut and facts["pro"] and fold(cut["category"]) not in limits and not (surplus is not None and surplus < 0):
        add(f"limit:{fold(cut['category'])}", "options", T(f"{cut['category']}: limit {m(cut['limit'])}", f"{cut['category']}: a limit of {m(cut['limit'])}"),
            T(f"To o 10% mniej niż średnie {m(cut['average'])}. Mała zmiana, a przez rok zostaje {m(cut['monthly'] * 12)}.",
              f"That is 10% below your average of {m(cut['average'])}. A small change that leaves {m(cut['monthly'] * 12)} a year."),
            _limit_action(facts, cut, T), cut["monthly"] * 12)

    open_subs = [r for r in facts["subscriptions"] if f"sub:{r.get('id')}" not in facts["answered"]]
    if len(facts["subscriptions"]) >= 2 and open_subs:
        yearly = facts["subscriptions_monthly"] * 12
        add("subscriptions", "play-circle", T(f"Przejrzyj {len(facts['subscriptions'])} subskrypcje" if len(facts["subscriptions"]) < 5 else f"Przejrzyj {len(facts['subscriptions'])} subskrypcji",
                                              f"Review {len(facts['subscriptions'])} subscriptions"),
            T(f"Razem kosztują {m(yearly)} rocznie. Czy wszystkie są potrzebne?", f"Together they cost {m(yearly)} a year. Do you need them all?"),
            _route(T("Zobacz listę", "See the list"), "/recurring"))

    skip = set(dismissed)
    return [s for s in steps if s["key"] not in skip][:MAX_STEPS]


# ---------------------------------------------------------------------------
# Questions
# ---------------------------------------------------------------------------

# Everyday words for the built-in categories: (start of the word, start of the folded category name)
_CATEGORY_WORDS = (
    ("jedz", "jedzenie"), ("zywnos", "jedzenie"), ("restaur", "jedzenie"), ("spozyw", "jedzenie"), ("food", "food"), ("eating", "food"), ("grocer", "food"),
    ("paliw", "transport"), ("benzyn", "transport"), ("auto", "transport"), ("samochod", "transport"), ("fuel", "transport"), ("petrol", "transport"),
    ("mieszkan", "dom i"), ("czynsz", "dom i"), ("prad", "dom i"), ("rent", "home"), ("leki", "zdrowie"), ("lekarz", "zdrowie"), ("aptek", "zdrowie"),
    ("rozryw", "rozrywka"), ("ubran", "zakupy"), ("clothes", "shopping"),
)
_TOKEN = re.compile(r"[a-z0-9+]+")


def _alike(text: str) -> str:
    """Biedronka/Biedronce, Żabka/Żabce: the same word once k and c are one letter."""
    return text.replace("c", "k")


def _word_match(word: str, question_word: str) -> bool:
    if len(word) < 4:
        return word == question_word
    stem = _alike(word)[:max(4, len(word) - 2)]
    return _alike(question_word).startswith(stem)


def _amount_in(text: str) -> Optional[float]:
    """'na 1 200 zł' -> 1200, '2,5 tys' -> 2500, '400' -> 400"""
    match = re.search(r"(\d{1,3}(?:[\s\u00a0.,]\d{3})+|\d+)(?:[.,](\d{1,2})(?!\d))?\s*(tys|k\b)?", text)
    if not match:
        return None
    value = float(re.sub(r"\D", "", match.group(1)) + "." + (match.group(2) or "0"))
    return value * 1000 if match.group(3) else value


def _find_category(words: List[str], facts: dict) -> Optional[str]:
    names = list(dict.fromkeys(t.get("category") or "Inne" for t in facts["transactions"] if t.get("type", "expense") == "expense"))
    for name in names:
        parts = [p for p in _TOKEN.findall(fold(name)) if len(p) >= 4]
        if any(_word_match(p, w) for p in parts for w in words):
            return name
    for start, category in _CATEGORY_WORDS:
        if any(w.startswith(start) for w in words):
            found = next((n for n in names if fold(n).startswith(category)), None)
            if found:
                return found
    return None


# Too common to be a shop's name
_NOT_SHOPS = {"zakup", "zakupy", "sklep", "karta", "platnosc", "przelew", "miesiac", "rachunek", "rachunki", "shop", "store", "card", "payment"}


def _find_merchant(words: List[str], facts: dict) -> Optional[str]:
    """The shop named in the question, as the folded word its entries start with."""
    seen = {}
    for t in facts["transactions"]:
        if t.get("type", "expense") != "expense":
            continue
        for part in _TOKEN.findall(fold(t.get("description") or ""))[:2]:
            if len(part) >= 3 and part not in _NOT_SHOPS:
                seen.setdefault(part, (t.get("description") or "").strip())
    for part in sorted(seen, key=len, reverse=True):
        if any(_word_match(part, w) for w in words):
            return part
    return None


def _period(text: str, today: date, lang: str) -> Tuple[date, date, str]:
    T, _ = _tools(lang, "PLN")
    first = today.replace(day=1)
    if re.search(r"\b(poprzedni|zeszl|ubiegl|ostatni\w* miesi)|last month|previous month", text):
        return add_months(first, -1), first - timedelta(days=1), T("W zeszłym miesiącu", "Last month")
    if re.search(r"\btydzien|\btygodni|\bweek", text):
        return today - timedelta(days=6), today, T("W ostatnich 7 dniach", "In the last 7 days")
    if re.search(r"\bdzis|\btoday", text):
        return today, today, T("Dziś", "Today")
    if re.search(r"kwarta|3 miesi|trzy miesi|quarter|3 months|three months", text):
        return add_months(first, -2), today, T("W ostatnich 3 miesiącach", "In the last 3 months")
    return first, today, T("W tym miesiącu", "This month")


def answer(question: str, facts: dict, lang: str = "pl", currency: str = "PLN") -> dict:
    """Reads the question, picks what it is about and answers with the user's own numbers."""
    T, m = _tools(lang, currency)
    text = fold(question[:MAX_QUESTION])
    words = _TOKEN.findall(text)
    has = lambda *starts: any(w.startswith(s) for w in words for s in starts)  # noqa: E731
    amount = _amount_in(text)
    category, merchant = _find_category(words, facts), _find_merchant(words, facts)
    about_spending = has("wyda", "posz", "kosztowa", "spen", "went", "cost")

    if has("inwest", "akcj", "krypto", "bitcoin", "etf", "gield", "obligac", "lokat", "forex", "fundusz", "invest", "stock", "crypto", "bond", "shares"):
        return _investing(facts, T, m)
    if has("prywat", "bezpieczn", "privacy", "private") or re.search(r"moje dane|my data|jak dzialasz|kim jestes|how do you work|who are you", text):
        return _about(T)
    if has("dlug", "zadluz", "pozyczk", "kredyt", "raty", "rate", "debt", "loan", "credit"):
        return _debt(facts, T, m)
    asks_to_buy = has("stac", "kupi", "kupn", "zakup", "pozwol", "afford", "buy", "purchase") or re.search(r"moge (dzis )?wydac|can i (still )?spend", text)
    # "400 zł?" alone is a question about buying too
    if amount and (asks_to_buy or (len(words) <= 3 and not (about_spending or category or merchant))):
        return _afford(amount, facts, T, m, lang)
    if has("stac", "kupi", "afford") and facts["pro"]:
        return _reply(T("Podaj kwotę", "Tell me the amount"), [T("Napisz na przykład: czy stać mnie na 400 zł?", "For example: can I afford 400?")])
    if re.search(r"(strac|bez).*(zrodl|dochod|prac|wyplat|pensj)|(lose|without|lost).*(income|job|salary|source)", text):
        return watch.without_income(facts, T, m)
    if re.search(r"(na )?ile dni|how many days", text):
        return watch.how_many_days(facts, T, m)
    if re.search(r"(ile|how much).*(udalo|juz).*(odloz|zaoszcz)|how much have i (saved|put)", text):
        return watch.saved_so_far(facts, T, m)
    if re.search(r"(naprawde|faktycznie|really|actually).*(mam|dostep|have|available)", text):
        return _purpose(facts, T, m)
    if has("nadwyzk", "surplus") or re.search(r"(na co|po co) (ja )?(mam|sa|jest)|what is (my|this|the) money for|ile (mam )?woln", text):
        return _purpose(facts, T, m)
    goal = _named_goal(words, facts)
    if goal or has("cel", "uzbier", "goal") or re.search(r"odloz\w* na|save (up )?for|saving for", text):
        return _goal(goal, facts, T, m, lang)
    if has("poduszk", "awaryj", "emergency"):
        return _cushion(facts, T, m, lang)
    if has("subskryp", "abonament", "subscri"):
        return _subscriptions(facts, T, m)
    if re.search(r"zostan\w* .*do (wyplat|konca planu)|left (by|at|on|when).*payday", text):
        return _lasts(facts, T, m, lang)
    if re.search(r"(starczy|dotrw|last until|enough|make it to|make it until)", text) and not (category or merchant):
        return _lasts(facts, T, m, lang)
    if re.search(r"(zosta|left).*(rachun|platnosc|bill)|(rachun|platnosc|bill).*(zosta|left)|\bpo (odjeciu |zaplaceniu |oplaceniu )?rachunk|after (the |my )?bills", text):
        return _after_bills(facts, T, m, lang)
    if about_spending and (category or merchant):
        return _spending(category, merchant, text, facts, T, m, lang)
    if re.search(r"(ile|how much).*(odklad|odloz|sav|set aside|put away)", text) or has("odklad"):
        return _saving(facts, T, m)
    if has("zaoszcz", "oszczed", "ciac", "obcia", "ogranicz", "cut", "save", "saving"):
        return _cut(facts, T, m)
    if has("rachun", "platnosc", "zaplac", "bill", "due", "upcoming", "payments"):
        return _bills(facts, T, m, lang)
    if has("dlacz", "porown", "wiecej", "mniej", "zmieni", "why", "compare", "more", "less", "change"):
        return _compare(facts, T, m, lang)
    if re.search(r"(gdzie|na co|where|what).*(najwie|most)|(najwie|most).*(kategor|categor)", text):
        return _top_categories(text, facts, T, m, lang)
    if has("najwie", "najdroz", "biggest", "largest"):
        return _biggest(text, facts, T, m, lang)
    if category or merchant:
        return _spending(category, merchant, text, facts, T, m, lang)
    if has("dzis", "wyplat", "zosta", "koniec", "konca", "today", "payday", "left") or about_spending:
        return _today(facts, T, m, about_spending, text, lang)
    return _reply(
        T("Tego jeszcze nie umiem policzyć", "I can't work that out yet"),
        [T("Odpowiadam tylko na podstawie Twoich wpisów, bez zgadywania. Spróbuj jednego z pytań poniżej.",
           "I only answer from your own entries and never guess. Try one of the questions below.")],
        intent="unknown",
    )


def _reply(title: str, lines: List[str], action: Optional[dict] = None, intent: str = "answer") -> dict:
    return {"title": title, "lines": [line for line in lines if line], "action": action, "intent": intent}


def _need_history(T) -> dict:
    return _reply(
        T("Potrzebuję pełnego miesiąca wydatków", "I need one full month of spending"),
        [T("Wgraj historię z banku, a odpowiem od razu.", "Import your bank history and I can answer right away.")],
        _route(T("Wgraj historię", "Import history"), "/import"),
    )


def _investing(facts, T, m) -> dict:
    lines = [T("Wskazywanie, w co inwestować, wymaga w Polsce licencji i Cashflo tego nie robi.",
               "Saying what to invest in needs a licence, and Cashflo doesn't do it.")]
    goal, average = facts["cushion_goal"], facts["avg_expenses"]
    if average and (goal is None or goal["current_amount"] < average * CUSHION_MONTHS):
        have = goal["current_amount"] if goal else 0
        lines.append(T(f"Mogę za to podpowiedzieć kolejność: najpierw poduszka na 3 miesiące. Brakuje do niej {m(max(facts['cushion_target'] - have, 0))}.",
                       f"What I can tell you is the order: first an emergency fund for three months. {m(max(facts['cushion_target'] - have, 0))} is still missing."))
    elif facts["surplus"] and facts["surplus"] > 0:
        lines.append(T(f"Mogę za to policzyć, ile masz wolnych pieniędzy: średnio {m(facts['surplus'])} miesięcznie.",
                       f"What I can work out is how much is free: {m(facts['surplus'])} a month on average."))
    return _reply(T("W inwestycjach nie doradzam", "I don't advise on investments"), lines, intent="investing")


def _about(T) -> dict:
    return _reply(
        T("Liczę tylko na Twoich danych", "I only use your own data"),
        [T("Odpowiedzi powstają na serwerze Cashflo z Twoich wpisów. Nie wysyłam ich do żadnej zewnętrznej AI, a treści pytań nie zapisuję.",
           "Answers are worked out on the Cashflo server from your entries. They are not sent to any outside AI, and your questions are not saved."),
         T("Swoje dane możesz pobrać albo usunąć w zakładce Więcej.", "You can download or delete your data under More.")],
        _route(T("Polityka prywatności", "Privacy policy"), "/privacy"),
    )


def _debt(facts, T, m) -> dict:
    lines = [T("Najpierw raty minimalne wszędzie, potem każda wolna złotówka na dług z najwyższym oprocentowaniem. Tak oddasz najmniej.",
               "Pay the minimum on everything, then put every spare bit into the debt with the highest interest. That costs the least.")]
    surplus = facts["surplus"]
    if surplus and surplus > 0:
        lines.append(T(f"Zwykle zostaje Ci {m(surplus)} miesięcznie, więc na nadpłatę bezpiecznie pójdzie ok. {m(safe_saving(facts))}.",
                       f"You usually have {m(surplus)} left a month, so about {m(safe_saving(facts))} is safe to pay extra."))
    lines.append(T("Jeśli może zabraknąć na ratę, zadzwoń do banku przed terminem. Wtedy łatwiej o niższą ratę albo przerwę.",
                   "If you may miss a payment, call the bank before it is due. It is easier to get a lower payment or a break then."))
    return _reply(T("Zacznij od najdroższego długu", "Start with the most expensive debt"), lines)


def _afford(amount: float, facts, T, m, lang) -> dict:
    plan = facts["plan"]
    if not facts["pro"]:
        # Checking a purchase is a Pro feature everywhere in the app; what can be spent today is free
        known = plan is not None and plan["left_today"] > 0
        return _reply(
            T(f"Dziś możesz wydać {m(math.floor(plan['left_today']))}", f"You can spend {m(math.floor(plan['left_today']))} today") if known else
            T("Zakupy sprawdza Cashflo Pro", "Cashflo Pro checks purchases"),
            [T(f"Czy {m(amount)} zmieści się w budżecie i wystarczy do wypłaty, policzysz w Cashflo Pro.",
               f"Whether {m(amount)} fits your budget and lasts until payday is worked out in Cashflo Pro.")],
            _route(T("Zobacz Cashflo Pro", "See Cashflo Pro"), "/pro/upgrade"), intent="pro",
        )
    if plan is None:
        return _reply(
            T("Muszę znać stan konta", "I need your balance"),
            [T("Podaj go raz. Potem przed każdym zakupem powiem, czy starczy do wypłaty.", "Enter it once. After that I can tell you before any purchase whether it will last until payday.")],
            _route(T("Podaj stan konta", "Enter balance"), "/setup"),
        )
    left = plan["free"] - amount
    if left < 0:
        saving = safe_saving(facts)
        wait = (T(f"Odkładając {m(saving)} miesięcznie, kupisz to za {_months_text(amount / saving, lang)} bez pożyczania.",
                  f"Saving {m(saving)} a month, you can buy it in {_months_text(amount / saving, lang)} without borrowing.") if saving else None)
        have = T(f"Po rachunkach i oszczędnościach masz do wypłaty {m(max(plan['free'], 0))}.",
                 f"After bills and savings you have {m(max(plan['free'], 0))} until payday.")
        goal = _route(T("Zrób z tego cel", "Make it a goal"), "/goal/add", target=_plain(amount))
        # The money put aside can cover it, but then it isn't put aside any more
        saved = plan["reserved"] + plan.get("goals_total", 0) + plan.get("savings_total", 0)
        if saved and -left <= saved:
            return _reply(T(f"Zabierze {m(-left)} z odkładanych pieniędzy", f"It takes {m(-left)} out of your savings"), [have, wait], goal)
        return _reply(T(f"Przed wypłatą zabraknie {m(-left - saved)}", f"You would be {m(-left - saved)} short before payday"),
                      [have, T(f"W tym przepada {m(saved)} odłożone na później.", f"That also uses up the {m(saved)} you set aside.") if saved else None, wait], goal)
    budget = plan.get("budget")
    over = amount - max(budget["left"], 0) if budget and not budget["used_up"] else 0
    usual, per_day = plan["per_day"], per_day_after(plan, amount)
    if over >= 1:
        return _reply(
            T(f"Pieniądze są, ale budżet pęknie o {m(over)}", f"You have the money, but it breaks the budget by {m(over)}"),
            [T(f"Ze stanu konta do wypłaty zostanie {m(left / plan['days_left'])} dziennie. Jeśli zakup może poczekać do nowego miesiąca, budżet zostanie cały.",
               f"Your balance leaves {m(left / plan['days_left'])} a day until payday. If it can wait for the new month, the budget stays intact.")],
        )
    tight = usual > 0 and per_day < usual * 0.6
    lines = [T(f"Zostanie {m(per_day)} dziennie do wypłaty zamiast {m(usual)}.", f"{m(per_day)} a day would be left until payday instead of {m(usual)}.")]
    if usual > 0 and amount > usual:
        n = max(round(amount / usual), 1)
        lines.append(T(f"To równowartość ok. {n} dni zwykłych wydatków.", f"That equals about {n} days of everyday spending."))
    return _reply(T("Zmieści się, ale będzie ciasno", "It fits, but it will be tight") if tight else T("Zmieści się w planie", "It fits your plan"), lines)


def per_day_after(plan: dict, amount: float) -> float:
    """The daily amount once `amount` is spent: the same sum as on the home screen, with the purchase taken off.

    The app counts it the same way in utils/plan.ts.
    """
    per_day = (plan["free"] + plan["spent_today"] - amount) / plan["days_left"]
    budget = plan.get("budget")
    if budget and not budget["used_up"]:
        per_day = min(per_day, (budget["left"] + plan["spent_today"] - amount) / budget["days"])
    return math.floor(max(per_day, 0) * 100 + 1e-6) / 100


def _named_goal(words: List[str], facts) -> Optional[dict]:
    for g in facts["goals"]:
        parts = [p for p in _TOKEN.findall(fold(g["name"])) if len(p) >= 4]
        if any(_word_match(p, w) for p in parts for w in words):
            return g
    return None


def _goal(goal, facts, T, m, lang) -> dict:
    open_goals = [g for g in facts["goals"] if g["current_amount"] < g["target_amount"]]
    goal = goal or (open_goals[0] if open_goals else None)
    if goal is None:
        return _reply(T("Nie masz jeszcze celu", "You have no goal yet"),
                      [T("Ustaw kwotę, a policzę, kiedy ją uzbierasz.", "Set an amount and I will work out when you get there.")],
                      _route(T("Utwórz cel", "Create goal"), "/goal/add"))
    missing = goal["target_amount"] - goal["current_amount"]
    if missing <= 0:
        return _reply(T(f"{goal['name']}: cel osiągnięty", f"{goal['name']}: goal reached"),
                      [T("Masz całą kwotę. Możesz ją wydać z czystym sumieniem.", "You have the full amount. Spend it with a clear conscience.")])
    monthly = facts["set_aside"] or safe_saving(facts)
    lines = [T(f"Brakuje {m(missing)} z {m(goal['target_amount'])}.", f"{m(missing)} of {m(goal['target_amount'])} is still missing.")]
    if monthly <= 0:
        cut = easiest_cut(facts)
        lines.append(T("Teraz nic nie zostaje na odkładanie, więc zacznij od cięcia wydatków.", "Nothing is left to save right now, so start by cutting spending."))
        return _reply(T(f"{goal['name']}: najpierw nadwyżka", f"{goal['name']}: first a surplus"), lines,
                      _limit_action(facts, cut, T) if cut else None)
    months = missing / monthly
    done = add_months(facts["today"], int(math.ceil(months)))
    lines.append(T(f"Przy {m(monthly)} miesięcznie to {_months_text(months, lang)}.", f"At {m(monthly)} a month that is {_months_text(months, lang)}."))
    deadline = goal.get("deadline")
    if deadline is not None:
        deadline = deadline.date() if hasattr(deadline, "date") else deadline
        months_left = max((deadline - facts["today"]).days / 30.4, 0.5)
        needed = missing / months_left
        lines.append(T(f"Żeby zdążyć na wybrany termin, odkładaj {m(needed)} miesięcznie.", f"To make your deadline, save {m(needed)} a month.") if needed > monthly else
                     T("Zdążysz przed wybranym terminem.", "You will make your deadline."))
    cut, safe = easiest_cut(facts), safe_saving(facts)
    if safe >= monthly * 1.2 and math.ceil(months) > math.ceil(missing / safe):
        lines.append(T(f"Możesz bezpiecznie odkładać {m(safe)}. Wtedy zajmie to {_months_text(missing / safe, lang)}.",
                       f"You can safely save {m(safe)}. Then it takes {_months_text(missing / safe, lang)}."))
        return _reply(T(f"{goal['name']}: uzbierasz {_month_name(done, lang)}", f"{goal['name']}: you get there {_month_name(done, lang)}"), lines,
                      _route(T(f"Odkładaj {m(safe)}", f"Save {m(safe)}"), "/plan/settings", aside=_plain(safe)))
    if cut and months > 2 and cut["monthly"] >= 10:
        sooner = missing / (monthly + cut["monthly"])
        if math.ceil(months) - math.ceil(sooner) >= 1:
            lines.append(T(f"Limit {m(cut['limit'])} na {cut['category']} przyspieszy to do: {_months_text(sooner, lang)}.",
                           f"A limit of {m(cut['limit'])} on {cut['category']} brings that down to {_months_text(sooner, lang)}."))
    return _reply(T(f"{goal['name']}: uzbierasz {_month_name(done, lang)}", f"{goal['name']}: you get there {_month_name(done, lang)}"), lines,
                  _route(T("Zobacz cele", "See goals"), "/goals"))


def _cushion(facts, T, m, lang) -> dict:
    if not facts["avg_expenses"]:
        return _need_history(T)
    target, goal = facts["cushion_target"], facts["cushion_goal"]
    lines = [T(f"To 3 miesiące Twoich wydatków, po {m(facts['avg_expenses'])}. Taka kwota pozwala spokojnie przetrwać utratę pracy albo awarię auta.",
               f"That is three months of your spending at {m(facts['avg_expenses'])}. It gets you through a lost job or a broken car.")]
    if goal:
        lines.append(T(f"Masz już {m(goal['current_amount'])}.", f"You already have {m(goal['current_amount'])}."))
    saving = safe_saving(facts)
    have = goal["current_amount"] if goal else 0
    if saving and target > have:
        lines.append(T(f"Odkładając {m(saving)} miesięcznie, dojdziesz do niej za {_months_text((target - have) / saving, lang)}.",
                       f"Saving {m(saving)} a month gets you there in {_months_text((target - have) / saving, lang)}."))
    action = _route(T("Zobacz cele", "See goals"), "/goals") if goal else _route(
        T("Utwórz cel", "Create goal"), "/goal/add", name=T("Poduszka finansowa", "Emergency fund"), target=_plain(target))
    return _reply(T(f"Twoja poduszka to {m(target)}", f"Your emergency fund is {m(target)}"), lines, action)


def _subscriptions(facts, T, m) -> dict:
    subs = facts["subscriptions"]
    if not subs:
        return _reply(T("Nie mam zapisanych subskrypcji", "No subscriptions saved"),
                      [T("Dodaj je w stałych płatnościach albo wgraj historię z banku, a znajdziemy je same.", "Add them under regular payments, or import your bank history and we will find them.")],
                      _route(T("Stałe płatności", "Regular payments"), "/recurring"))
    monthly = facts["subscriptions_monthly"]
    top = ", ".join(f"{r.get('name') or r.get('category')} {m(monthly_equivalent(r['amount'], r.get('frequency', 'monthly')))}" for r in subs[:4])
    lines = [T(f"Miesięcznie: {m(monthly)}. Najdroższe: {top}.", f"Per month: {m(monthly)}. The most expensive: {top}.")]
    wasted = sum(i["yearly_amount"] for i in facts["unused"])
    if wasted:
        lines.append(T(f"Nieużywane kosztują {m(wasted)} rocznie. Anuluj je w pierwszej kolejności.", f"Unused ones cost {m(wasted)} a year. Cancel those first."))
    return _reply(T(f"Subskrypcje kosztują {m(monthly * 12)} rocznie", f"Subscriptions cost {m(monthly * 12)} a year"), lines,
                  _route(T("Przejrzyj listę", "Review the list"), "/recurring"))


def _spending(category, merchant, text, facts, T, m, lang) -> dict:
    start, end, label = _period(text, facts["today"], lang)
    # A shop is more exact than a category: "ile wydaję w Lidlu na jedzenie"
    def matches(t: dict) -> bool:
        if t.get("type", "expense") != "expense":
            return False
        if merchant:
            return merchant in _TOKEN.findall(fold(t.get("description") or ""))[:2]
        return (t.get("category") or "Inne") == category

    rows = [t for t in facts["transactions"] if matches(t)]
    inside = [t for t in rows if start <= t["date"].date() <= end]
    total = sum(t["amount"] for t in inside)
    name = category
    if merchant:
        name = next((t["description"].strip() for t in reversed(rows)), merchant.title())
    lines = [f"{label}."]
    if inside:
        count = len(inside)
        lines = [T(f"{label}. Liczba transakcji: {count}, średnio {m(total / count)}.",
                   f"{label}. {count} {'transaction' if count == 1 else 'transactions'}, {m(total / count)} on average.")]
    if facts["months"]:
        first = facts["today"].replace(day=1)
        since = add_months(first, -facts["months"])
        usual = sum(t["amount"] for t in rows if since <= t["date"].date() < first) / facts["months"]
        if usual > 0:
            lines.append(T(f"Zwykle to {m(usual)} miesięcznie, czyli {m(usual * 12)} rocznie.", f"Usually it is {m(usual)} a month, {m(usual * 12)} a year."))
    limit = facts["category_limits"].get(category) if not merchant else None
    if limit:
        lines.append(T(f"Twój limit to {m(limit)}.", f"Your limit is {m(limit)}."))
    return _reply(f"{name}: {m(total)}", lines,
                  _route(T("Zobacz analizy", "See analysis"), "/stats"))


def _saving(facts, T, m) -> dict:
    if facts["surplus"] is None:
        return _need_history(T)
    surplus = facts["surplus"]
    if surplus <= 0:
        cut = _cut(facts, T, m)
        return {**cut, "title": T("Na razie nie ma z czego odkładać", "Right now there is nothing left to save"),
                "lines": [T(f"Wydatki są wyższe od przychodów o ok. {m(-surplus)} miesięcznie. Zacznij od tego:",
                            f"Spending is about {m(-surplus)} a month above income. Start here:"), *cut["lines"]]}
    saving = safe_saving(facts)
    lines = [T(f"Średnio wpływa {m(facts['avg_income'])}, a wychodzi {m(facts['avg_expenses'])}, więc zostaje {m(surplus)}.",
               f"On average {m(facts['avg_income'])} comes in and {m(facts['avg_expenses'])} goes out, so {m(surplus)} is left."),
             T("Resztę zostaw na niespodziewane wydatki.", "Keep the rest for surprises."),
             T(f"Przez rok to {m(saving * 12)}.", f"That is {m(saving * 12)} a year.")]
    return _reply(T(f"Bezpiecznie: {m(saving)} miesięcznie", f"Safely: {m(saving)} a month"), lines,
                  _route(T("Odkładaj po wypłacie", "Save after payday"), "/plan/settings", aside=_plain(saving)))


def _cut(facts, T, m) -> dict:
    lines, yearly = [], 0.0
    for item in facts["unused"][:3]:
        lines.append(T(f"{item['name']}: nieużywana subskrypcja, {m(item['yearly_amount'])} rocznie.", f"{item['name']}: an unused subscription, {m(item['yearly_amount'])} a year."))
        yearly += item["yearly_amount"]
    flexible = sorted(((n, a) for n, a in facts["avg_by_category"].items() if not is_essential(n) and a >= 100), key=lambda c: -c[1])[:2]
    for name, average in flexible:
        part = average * CUT_SHARE * 12
        lines.append(T(f"{name}: o 10% mniej to {m(part)} rocznie (średnio {m(average)} miesięcznie).", f"{name}: 10% less is {m(part)} a year ({m(average)} a month on average)."))
        yearly += part
    if not lines:
        return _need_history(T)
    cut = easiest_cut(facts)
    action = _limit_action(facts, cut, T, named=True) if cut else _route(
        T("Zobacz płatności", "See payments"), "/recurring")
    return _reply(T(f"Do odzyskania: ok. {m(yearly)} rocznie", f"You could get back about {m(yearly)} a year"), lines, action)


def _bills(facts, T, m, lang) -> dict:
    today = facts["today"]
    until = today + timedelta(days=30)
    rows = []
    for r in facts["bills"]:
        day = r["next_date"].date()
        while day <= until and len(rows) < 200:
            if day >= today:
                rows.append((day, r.get("name") or r.get("category"), r["amount"]))
            day = next_occurrence(day, r.get("frequency", "monthly"), r.get("anchor_day"))
    if not rows:
        return _reply(T("Nie mam zapisanych płatności", "No payments saved"),
                      [T("Dodaj czynsz, rachunki i subskrypcje, a przypilnuję terminów.", "Add rent, bills and subscriptions and I will keep an eye on the dates.")],
                      _route(T("Dodaj płatności", "Add payments"), "/recurring"))
    rows.sort()
    total = sum(r[2] for r in rows)
    lines = [f"{day.day:02d}.{day.month:02d}  {name}: {m(amount)}" for day, name, amount in rows[:6]]
    if len(rows) > 6:
        lines.append(T(f"i jeszcze {len(rows) - 6}", f"and {len(rows) - 6} more"))
    return _reply(T(f"W ciągu 30 dni: {m(total)}", f"In the next 30 days: {m(total)}"), lines, _route(T("Stałe płatności", "Regular payments"), "/recurring"))


def _compare(facts, T, m, lang) -> dict:
    if not facts["months"]:
        return _need_history(T)
    today = facts["today"]
    first = today.replace(day=1)
    since = add_months(first, -facts["months"])
    # The same days of the month only, so the 10th isn't compared with a whole month
    usual: Dict[str, float] = defaultdict(float)
    for t in facts["transactions"]:
        if t.get("type", "expense") == "expense" and since <= t["date"].date() < first and t["date"].day <= today.day:
            usual[t.get("category") or "Inne"] += t["amount"] / facts["months"]
    before = sum(usual.values())
    diff = facts["now_spent"] - before
    if before <= 0:
        return _need_history(T)
    changes = sorted(((facts["now_by_category"].get(c, 0) - usual.get(c, 0), c) for c in {*usual, *facts["now_by_category"]}), key=lambda x: -x[0])
    lines = [T(f"Do dziś wydano {m(facts['now_spent'])}, zwykle o tej porze jest to {m(before)}.", f"So far {m(facts['now_spent'])} is spent; by this day it is usually {m(before)}.")]
    up = [(d, c) for d, c in changes if d >= max(before * 0.02, 10)][:2]
    down = [(d, c) for d, c in reversed(changes) if d <= -max(before * 0.02, 10)][:1]
    for d, c in up:
        lines.append(T(f"Więcej na: {c} (+{m(d)}).", f"More on {c} (+{m(d)})."))
    for d, c in down:
        lines.append(T(f"Mniej na: {c} (−{m(-d)}).", f"Less on {c} (−{m(-d)})."))
    if abs(diff) < before * 0.05:
        title = T("Wydajesz tyle co zwykle", "You are spending as usual")
    elif diff > 0:
        title = T(f"Wydajesz o {m(diff)} więcej niż zwykle", f"You are spending {m(diff)} more than usual")
    else:
        title = T(f"Wydajesz o {m(-diff)} mniej niż zwykle", f"You are spending {m(-diff)} less than usual")
    return _reply(title, lines, _route(T("Zobacz analizy", "See analysis"), "/stats"))


def _need_balance(T) -> dict:
    return _reply(T("Muszę znać stan konta", "I need your balance"),
                  [T("Podaj go raz, a codziennie powiem, ile można wydać.", "Enter it once and I will tell you every day what is safe to spend.")],
                  _route(T("Podaj stan konta", "Enter balance"), "/setup"))


def _lasts(facts, T, m, lang) -> dict:
    """Will the money last until payday? From the usual pace, or from the daily amount when it isn't known yet."""
    plan = facts["plan"]
    if plan is None:
        return _need_balance(T)
    day = date.fromisoformat(plan["payday"])
    when = f"{day:%d.%m}" if lang == "pl" else f"{day:%d/%m}"
    forecast = plan.get("forecast")
    if plan["status"] == "short":
        return _today(facts, T, m, False, "left", lang)
    see = _route(T("Zobacz wydatki", "See spending"), "/stats")
    if not forecast:
        enough = plan["per_day"] if plan["status"] == "ok" else plan.get("tomorrow_per_day") or 0
        return _reply(T(f"Wystarczy, jeśli wydasz do {m(math.floor(enough))} dziennie", f"Yes, if you spend up to {m(math.floor(enough))} a day"),
                      [T(f"Wypłata {when}, zostało dni: {plan['days_left']}. Po rachunkach i oszczędnościach masz {m(max(plan['free'], 0))}.",
                         f"Payday is {when}, {plan['days_left']} days away. After bills and savings you have {m(max(plan['free'], 0))}."),
                       T("Twoje zwykłe tempo poznam po dwóch tygodniach wpisów.", "I will know your usual pace after two weeks of entries.")])
    if forecast["runs_out"]:
        end = date.fromisoformat(forecast["runs_out"])
        enough = plan["per_day"] if plan["status"] == "ok" else plan.get("tomorrow_per_day") or 0
        return _reply(T(f"W tym tempie zabraknie {m(-forecast['left_at_payday'])}", f"At this pace you will be {m(-forecast['left_at_payday'])} short"),
                      [T(f"Zwykle wydajesz {m(forecast['pace'])} dziennie, więc pieniądze skończą się {end:%d.%m}, a wypłata jest {when}.",
                         f"You usually spend {m(forecast['pace'])} a day, so the money runs out on {end:%d/%m} and payday is {when}."),
                       T(f"Przy {m(math.floor(enough))} dziennie wystarczy.", f"At {m(math.floor(enough))} a day it lasts.")], see)
    return _reply(T(f"Wystarczy, zostanie ok. {m(forecast['left_at_payday'])}", f"Yes, with about {m(forecast['left_at_payday'])} left"),
                  [T(f"Liczę ze zwykłego tempa {m(forecast['pace'])} dziennie. Wypłata {when}.", f"Based on your usual {m(forecast['pace'])} a day. Payday is {when}.")])


def _purpose(facts, T, m) -> dict:
    """What every part of the balance is for, and how much is really spare."""
    plan = facts["plan"]
    if plan is None:
        return _need_balance(T)
    lines = []
    if plan["bills_total"]:
        lines.append(T(f"Rachunki do wypłaty: {m(plan['bills_total'])}.", f"Bills before payday: {m(plan['bills_total'])}."))
    lines += [f"{g['name']}: {m(g['amount'])}." for g in plan.get("goals", [])[:5]]
    if plan.get("savings_total"):
        lines.append(T(f"Odłożone bez celu: {m(plan['savings_total'])}.", f"Put aside without a goal: {m(plan['savings_total'])}."))
    if plan.get("business_total"):
        lines.append(T(f"Rezerwy firmowe: {m(plan['business_total'])}.", f"Business reserves: {m(plan['business_total'])}."))
    if plan["reserved"]:
        lines.append(T(f"Do odłożenia: {m(plan['reserved'])}.", f"To put aside: {m(plan['reserved'])}."))
    see = _route(T("Zobacz cele", "See goals"), "/goals")
    if plan["free"] < 0:
        return _reply(T(f"Brakuje {m(-plan['free'])}", f"{m(-plan['free'])} is missing"), lines, see)
    forecast = plan.get("forecast")
    if not forecast:
        lines.append(T("Nadwyżkę policzę po dwóch tygodniach wpisów, gdy poznam Twoje zwykłe wydatki.", "I can work out the surplus after two weeks of entries, once I know your usual spending."))
        return _reply(T(f"Wolne jest {m(plan['free'])}", f"{m(plan['free'])} is free"), lines, see)
    surplus = max(forecast["left_at_payday"], 0)
    lines.append(T(f"Zwykłe wydatki do wypłaty: ok. {m(plan['free'] - surplus)}.", f"Usual spending until payday: about {m(plan['free'] - surplus)}."))
    if surplus < 1:
        return _reply(T("Nie ma nadwyżki", "There is no surplus"), lines, see)
    return _reply(T(f"Nadwyżka to ok. {m(surplus)}", f"The surplus is about {m(surplus)}"),
                  [*lines, T("Możesz przeznaczyć ją na cel albo na przyjemności.", "You can put it towards a goal or spend it on something nice.")], see)


def _after_bills(facts, T, m, lang) -> dict:
    plan = facts["plan"]
    if plan is None:
        return _need_balance(T)
    left = plan["current"] - plan["bills_total"]
    lines = [T(f"Stan konta {m(plan['current'])}, rachunki do wypłaty {m(plan['bills_total'])}.",
               f"Your balance is {m(plan['current'])} and bills before payday come to {m(plan['bills_total'])}.")]
    saved = plan["reserved"] + plan.get("goals_total", 0)
    if saved:
        lines.append(T(f"Po odjęciu oszczędności i celów ({m(saved)}) na życie jest {m(max(plan['free'], 0))}.",
                       f"After savings and goals ({m(saved)}) {m(max(plan['free'], 0))} is left to live on."))
    if not facts["bills"]:
        lines.append(T("Nie masz zapisanych rachunków. Dodaj je, a wynik będzie dokładny.", "No bills are saved. Add them to get an exact result."))
    action = _route(T("Zobacz rachunki", "See the bills") if facts["bills"] else T("Dodaj rachunki", "Add bills"), "/recurring")
    if left < 0:
        return _reply(T(f"Na rachunki brakuje {m(-left)}", f"{m(-left)} short for bills"), lines, action)
    return _reply(T(f"Po rachunkach zostaje {m(left)}", f"{m(left)} is left after bills"), lines, action)


def _top_categories(text, facts, T, m, lang) -> dict:
    start, end, label = _period(text, facts["today"], lang)
    sums: Dict[str, float] = defaultdict(float)
    for t in facts["transactions"]:
        if t.get("type", "expense") == "expense" and start <= t["date"].date() <= end:
            sums[t.get("category") or "Inne"] += t["amount"]
    if not sums:
        return _reply(T("Brak wydatków w tym czasie", "No spending in that time"),
                      [T(f"{label} nie ma jeszcze żadnego wydatku. Dodaj go albo wgraj historię z banku.", f"{label} there is no expense yet. Add one or import your bank history.")],
                      _route(T("Dodaj wydatek", "Add an expense"), "/transaction/add"))
    total = sum(sums.values())
    top = sorted(sums.items(), key=lambda c: -c[1])
    share = lambda amount: f"{round(100 * amount / total)}%"  # noqa: E731
    lines = [T(f"{label} to {share(top[0][1])} wydatków.", f"{label} that is {share(top[0][1])} of spending.")]
    if top[1:3]:
        lines.append(T("Dalej: ", "Next: ") + "; ".join(f"{name} {m(amount)} ({share(amount)})" for name, amount in top[1:3]) + ".")
    return _reply(f"{top[0][0]}: {m(top[0][1])}", lines, _route(T("Zobacz analizy", "See analysis"), "/stats"))


def _biggest(text, facts, T, m, lang) -> dict:
    start, end, label = _period(text, facts["today"], lang)
    rows = sorted((t for t in facts["transactions"] if t.get("type", "expense") == "expense" and start <= t["date"].date() <= end), key=lambda t: -t["amount"])
    if not rows:
        return _reply(T("Brak wydatków w tym czasie", "No spending in that time"), [f"{label}."])
    lines = [f"{(t.get('description') or t.get('category') or '').strip()}: {m(t['amount'])}" for t in rows[1:4]]
    top = rows[0]
    return _reply(f"{(top.get('description') or top.get('category') or '').strip()}: {m(top['amount'])}",
                  [T(f"{label} to największy wydatek.", f"{label} this is the biggest expense."), *([T("Dalej: ", "Next: ") + "; ".join(lines) + "."] if lines else [])])


def _today(facts, T, m, about_spending, text, lang) -> dict:
    if about_spending and not re.search(r"\bmoge|\bcan\b|zosta|left", text):
        start, end, label = _period(text, facts["today"], lang)
        total = sum(t["amount"] for t in facts["transactions"] if t.get("type", "expense") == "expense" and start <= t["date"].date() <= end)
        extra = T(f"Zwykle wydajesz {m(facts['avg_expenses'])} miesięcznie.", f"You usually spend {m(facts['avg_expenses'])} a month.") if facts["avg_expenses"] else None
        return _reply(T(f"Wydano {m(total)}", f"You spent {m(total)}"), [f"{label}.", extra], _route(T("Zobacz analizy", "See analysis"), "/stats"))
    plan = facts["plan"]
    if plan is None:
        return _need_balance(T)
    lines = [T(f"Do wypłaty zostało dni: {plan['days_left']}. Po rachunkach i oszczędnościach masz {m(max(plan['free'], 0))}.",
               f"Days until payday: {plan['days_left']}. After bills and savings you have {m(max(plan['free'], 0))}.")]
    if plan.get("budget") and plan["budget"]["limits_today"]:
        lines.append(T("Kwotę ogranicza budżet na ten miesiąc.", "This month's budget sets the amount."))
    if plan["status"] == "short":
        return _reply(T(f"Na rachunki brakuje {m(-plan['free'])}", f"{m(-plan['free'])} short for bills"), lines)
    if plan["status"] == "over":
        return _reply(T("Dzisiejsza kwota jest już wydana", "Today's amount is already spent"), lines)
    return _reply(T(f"Dziś możesz wydać {m(math.floor(plan['left_today']))}", f"You can spend {m(math.floor(plan['left_today']))} today"), lines)


def suggested_questions(facts: dict, lang: str = "pl", currency: str = "PLN") -> List[str]:
    """Questions worth asking now, so nobody starts with an empty box."""
    T, m = _tools(lang, currency)
    questions = [T("Ile mogę jeszcze dzisiaj wydać?", "How much can I still spend today?"), T("Ile zostanie mi do wypłaty?", "What will be left by payday?")]
    if facts["pro"]:
        questions.insert(1, T(f"Czy stać mnie na {m(400)}?", f"Can I afford {m(400)}?"))
    if facts["has_transactions"]:
        questions.append(T("Na czym wydaję najwięcej?", "What do I spend the most on?"))
    if facts["plan"]:
        questions.insert(1, T("Ile pieniędzy naprawdę mam dostępnych?", "How much money do I really have available?"))
        questions.append(T("Ile udało mi się odłożyć?", "How much have I saved so far?"))
        questions.append(T("Na ile dni wystarczą mi obecne pieniądze?", "How many days will my money last?"))
    if facts["months"]:
        questions += [T("Co mogę ograniczyć?", "What can I cut back on?"), T("Ile mogę odkładać?", "How much can I save each month?"),
                      T("Dlaczego wydaję więcej?", "Am I spending more than usual?")]
    open_goal = next((g for g in facts["goals"] if g["current_amount"] < g["target_amount"]), None)
    if open_goal:
        questions.append(T(f"Ile brakuje mi do celu: {open_goal['name']}?", f"How much is missing for my goal: {open_goal['name']}?"))
    if facts["bills"]:
        questions.append(T("Jakie rachunki mnie czekają?", "Which bills are coming up?"))
    if facts["subscriptions"]:
        questions.append(T("Ile kosztują moje subskrypcje?", "What do my subscriptions cost?"))
    questions.append(T("Ile potrzebuję na poduszkę finansową?", "How much do I need for an emergency fund?"))
    if any(r["monthly"] > 0 for r in facts.get("incomes", [])):
        questions.append(T("Co się stanie, jeśli stracę jedno źródło dochodu?", "What if I lose one source of income?"))
    return questions[:14]


import watch  # noqa: E402  (it uses the helpers above)
