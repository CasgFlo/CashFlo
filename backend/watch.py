"""What the assistant notices by itself. Plain Python: entries in, recommendations out.

Each one says what was seen, with real amounts, why it matters and what can be done, and has a button
that does it. Nothing is reported without enough data, and a month that isn't over is only compared
with the same days of the one before. `essential` ones are about safety and are never behind Pro.
"""

from __future__ import annotations

import math
from collections import defaultdict
from datetime import date, timedelta
from statistics import median
from typing import Dict, List, Optional, Sequence

import advisor
from importer import fold
from insights import add_months
from localization import is_essential

QUIET_DAYS = 5          # this long without any entry may mean missing data
BILL_DAYS = 3           # a bill is mentioned this many days ahead
GROWTH_MIN_SHARE = 0.25
GROWTH_MIN_AMOUNT = 50
UNUSUAL_TIMES = 4


def _spending(transactions: Sequence[dict]) -> List[dict]:
    return [t for t in transactions if t.get("type", "expense") == "expense"]


def category_growth(transactions: Sequence[dict], today: date) -> Optional[dict]:
    """The category that grew the most against the same days of the previous month."""
    if today.day < 7:
        return None
    this, last = today.replace(day=1), add_months(today.replace(day=1), -1)
    if not transactions or min(t["date"] for t in transactions).date() > last:
        return None  # the previous month isn't complete
    now: Dict[str, float] = defaultdict(float)
    before: Dict[str, float] = defaultdict(float)
    for t in _spending(transactions):
        day = t["date"].date()
        if t.get("recurring_id") or is_essential(t.get("category") or "") or day.day > today.day:
            continue
        if day >= this and day <= today:
            now[t.get("category") or "Inne"] += t["amount"]
        elif last <= day < this:
            before[t.get("category") or "Inne"] += t["amount"]
    grown = [(now[c] - before[c], c) for c in now if before.get(c, 0) > 0 and now[c] - before[c] >= max(GROWTH_MIN_AMOUNT, before[c] * GROWTH_MIN_SHARE)]
    if not grown:
        return None
    extra, name = max(grown)
    return {"category": name, "extra": round(extra, 2), "before": round(before[name], 2)}


def possible_duplicate(transactions: Sequence[dict], today: date) -> Optional[dict]:
    """The same amount and description twice within a day of each other, at least one typed in by hand."""
    seen: Dict[tuple, dict] = {}
    for t in sorted(_spending(transactions), key=lambda t: t["date"]):
        name = fold(t.get("description") or "").strip()
        if not name or t["amount"] < 20 or (today - t["date"].date()).days > 14:
            continue
        key = (round(t["amount"] * 100), name)
        other = seen.get(key)
        if other and (t["date"].date() - other["date"].date()).days <= 1 and (t.get("import_id") or None) != (other.get("import_id") or None):
            return t
        seen[key] = t
    return None


def unusual_expense(transactions: Sequence[dict], today: date) -> Optional[dict]:
    """One payment of the last days far above what is usual in its category."""
    groups: Dict[str, List[float]] = defaultdict(list)
    recent = []
    for t in _spending(transactions):
        if t.get("recurring_id"):
            continue
        age = (today - t["date"].date()).days
        if 0 <= age <= 2:
            recent.append(t)
        elif age > 2:
            groups[t.get("category") or "Inne"].append(t["amount"])
    strange = [
        (t["amount"] / median(groups[c]), t) for t in recent
        if len(groups[c := t.get("category") or "Inne"]) >= 8 and t["amount"] >= 100 and t["amount"] >= UNUSUAL_TIMES * median(groups[c])
    ]
    return max(strange, key=lambda s: s[0])[1] if strange else None


def detect(facts: dict, money_state: dict, lang: str = "pl", currency: str = "PLN") -> List[dict]:
    """Recommendations in the order they matter. `money_state`: expected, day, surplus_waiting."""
    T, m = advisor._tools(lang, currency)
    route = advisor._route
    plan, today, rows = facts["plan"], facts["today"], facts["transactions"]
    found: List[dict] = []

    def add(key, icon, title, text, action, essential=False):
        found.append({"key": key, "icon": icon, "title": title, "text": text, "action": action, "yearly": 0, "essential": essential})

    if plan:
        if plan["ended"]:
            add(f"ended:{today}", "flag", T("Ten plan już się skończył", "This plan has ended"),
                T(f"Zostało {m(max(plan['free'], 0))}. Wybierz, na jak długo mają teraz wystarczyć pieniądze.",
                  f"{m(max(plan['free'], 0))} is left. Choose how long the money should last now."),
                route(T("Ustaw nowy plan", "Set a new plan"), "/plan/settings"), True)
        if plan["balance_stale"]:
            add(f"stale:{today.isocalendar()[1]}", "refresh", T("Czy stan konta się zgadza?", "Is your balance right?"),
                T(f"Według Cashflo masz {m(plan['current'])}, ale saldo było potwierdzane ponad 2 tygodnie temu. Od niego zależy każda kwota.",
                  f"Cashflo counts {m(plan['current'])}, but the balance was last confirmed over two weeks ago. Every amount depends on it."),
                route(T("Zaktualizuj saldo", "Update balance"), "/balance"), True)
    for e in money_state.get("expected", [])[:2]:
        late = e["late_days"]
        what = f"{e['name']}{', ' + m(e['amount']) if e['amount'] else ''}"
        add(f"income:{e['id']}:{e['occurrence']}", "cash",
            T("Czy wypłata już wpłynęła?", "Has your pay arrived?") if not late else T(f"Wypłata spóźnia się: {late} dn.", f"Pay is {late} days late"),
            T(f"{what}. Dopóki tego nie potwierdzisz, nie liczymy tych pieniędzy.", f"{what}. Until you confirm it, this money isn't counted."),
            route(T("Sprawdź", "Check"), "/income/confirm", id=e["id"]), True)
    if plan:
        soon = [b for b in plan["bills"] if (date.fromisoformat(b["date"]) - today).days <= BILL_DAYS]
        if soon:
            b = soon[0]
            days = (date.fromisoformat(b["date"]) - today).days
            when = T("dziś", "today") if days <= 0 else T("jutro", "tomorrow") if days == 1 else T(f"za {days} dni", f"in {days} days")
            more = T(f" W ciągu {BILL_DAYS} dni razem {m(sum(x['amount'] for x in soon))}.", f" {m(sum(x['amount'] for x in soon))} in total within {BILL_DAYS} days.") if len(soon) > 1 else ""
            add(f"bill:{b['id']}:{b['date']}", "calendar", T(f"{b['name']}: {m(b['amount'])} {when}", f"{b['name']}: {m(b['amount'])} {when}"),
                T(f"Te pieniądze są już odliczone od kwoty na dziś.{more}", f"This money is already taken off today's amount.{more}"),
                route(T("Zobacz rachunki", "See the bills"), "/recurring"), True)
    day = money_state.get("day") or {}
    if day.get("changed"):
        d = day["changed"]
        add(f"changed:{d['day']}:{d['changed']['spent']}", "create", T("Zamknięty dzień się zmienił", "A closed day has changed"),
            T(f"Wydatki z {d['day'][8:]}.{d['day'][5:7]} to teraz {m(d['changed']['spent'])}, a było {m(d['spent'])}. Popraw wynik tego dnia.",
              f"Spending on {d['day'][8:]}/{d['day'][5:7]} is now {m(d['changed']['spent'])}, it was {m(d['spent'])}. Correct that day's result."),
            route(T("Popraw dzień", "Correct the day"), "/day", day=d["day"]), True)
    elif day.get("to_confirm"):
        d = day["to_confirm"]
        result = T(f"Według wpisów zostało {m(d['surplus'])}.", f"By your entries {m(d['surplus'])} was left.") if d["surplus"] else \
            T(f"Według wpisów wydano {m(d['spent'])} z {m(d['plan'])}.", f"By your entries {m(d['spent'])} of {m(d['plan'])} was spent.")
        add(f"day:{d['day']}", "moon", T("Czy wczorajsze wydatki są kompletne?", "Is yesterday's spending complete?"),
            result + T(" Potwierdź, a wynik będzie pewny.", " Confirm it to make the result certain."),
            route(T("Zakończ dzień", "Close the day"), "/day", day=d["day"]), True)

    if rows and not facts["bills"] and len(rows) >= 10:
        add("nobills", "repeat", T("Nie mamy Twoich rachunków", "Your bills are missing"),
            T("Bez czynszu, telefonu czy rat kwota na dziś może być za wysoka.", "Without rent, phone or loan payments today's amount may be too high."),
            route(T("Dodaj rachunki", "Add bills"), "/recurring"), True)
    typed = [t for t in rows if not t.get("recurring_id") and t["date"].date() <= today]
    if len(typed) >= 5:
        quiet = (today - max(t["date"] for t in typed).date()).days
        if quiet >= QUIET_DAYS:
            add(f"quiet:{max(t['date'] for t in typed).date()}", "help-circle", T(f"{quiet} dni bez żadnego wpisu", f"{quiet} days without an entry"),
                T("Jeśli coś było kupione, kwota na dziś jest za wysoka. Dopisz wydatki albo popraw stan konta.",
                  "If anything was bought, today's amount is too high. Add the spending or correct the balance."),
                route(T("Zaktualizuj saldo", "Update balance"), "/balance"), True)
    twice = possible_duplicate(rows, today)
    if twice:
        add(f"twice:{twice.get('_id')}", "copy", T(f"{twice['description']}: może wpisane dwa razy?", f"{twice['description']}: entered twice?"),
            T(f"Dwie płatności po {m(twice['amount'])} w odstępie najwyżej jednego dnia, jedna z importu.", f"Two payments of {m(twice['amount'])} within a day, one of them imported."),
            route(T("Sprawdź wpis", "Check the entry"), "/transaction/add", id=str(twice.get("_id", ""))))
    strange = unusual_expense(rows, today)
    if strange:
        add(f"unusual:{strange.get('_id')}", "alert-circle", T(f"Duży wydatek: {m(strange['amount'])}", f"A big expense: {m(strange['amount'])}"),
            T(f"W kategorii {strange.get('category')} zwykle są dużo niższe kwoty. Jeśli to pomyłka, popraw wpis.",
              f"Amounts in {strange.get('category')} are usually much lower. If this is a mistake, correct the entry."),
            route(T("Zobacz wpis", "See the entry"), "/transaction/add", id=str(strange.get("_id", ""))))
    growth = category_growth(rows, today)
    if growth and not facts["category_limits"].get(growth["category"]):
        limit = advisor._ceil(growth["before"], 10)
        add(f"growth:{fold(growth['category'])}:{today:%Y-%m}", "trending-up",
            T(f"{growth['category']}: {m(growth['extra'])} więcej niż miesiąc temu", f"{growth['category']}: {m(growth['extra'])} more than a month ago"),
            T(f"Porównanie tych samych dni, od 1. do {today.day}. Chcesz ustawić limit tej kategorii?", f"Comparing the same days, 1 to {today.day}. Would you like a limit for this category?"),
            advisor._limit_action(facts, {"category": growth["category"], "limit": limit}, T))
    waiting = money_state.get("surplus_waiting") or 0
    if waiting >= 20 and facts["goals"]:
        add(f"surplus:{today.isocalendar()[1]}", "flag", T(f"{m(waiting)} nadwyżek z tego tygodnia", f"{m(waiting)} of surplus this week"),
            T("Zostały w budżecie. Możesz przeznaczyć je na cel albo zostawić na kolejne dni.", "It stayed in the budget. You can put it towards a goal or keep it for the next days."),
            route(T("Wybierz cel", "Choose a goal"), "/goals"))
    return found


# ---------------------------------------------------------------------------
# Three more questions
# ---------------------------------------------------------------------------

def saved_so_far(facts: dict, T, m) -> dict:
    s = facts.get("savings") or {}
    total = (s.get("put_aside") or 0) + max(s.get("transferred") or 0, 0)
    lines = []
    if s.get("from_surplus"):
        lines.append(T(f"Z nadwyżek dni: {m(s['from_surplus'])}.", f"From daily surpluses: {m(s['from_surplus'])}."))
    by_hand = (s.get("put_aside") or 0) - (s.get("from_surplus") or 0)
    if by_hand > 0:
        lines.append(T(f"Wpłaty na cele: {m(by_hand)}.", f"Contributions to goals: {m(by_hand)}."))
    if s.get("transferred", 0) > 0:
        lines.append(T(f"Przelewy na konto oszczędnościowe: {m(s['transferred'])}.", f"Transfers to a savings account: {m(s['transferred'])}."))
    if s.get("virtual"):
        lines.append(T(f"Na głównym koncie na cele czeka teraz {m(s['virtual'])}. To oznaczenie, a nie osobne konto.", f"{m(s['virtual'])} is marked for goals in your main account. It is a mark, not a separate account."))
    if s.get("separate"):
        lines.append(T(f"Na osobnych kontach oszczędnościowych: {m(s['separate'])}.", f"In separate savings accounts: {m(s['separate'])}."))
    if s.get("planned"):
        lines.append(T(f"Zaplanowane, ale jeszcze nie odłożone: {m(s['planned'])}.", f"Planned but not put aside yet: {m(s['planned'])}."))
    if total <= 0:
        return advisor._reply(T("Nie ma jeszcze zapisanych wpłat", "No contributions recorded yet"),
                              lines or [T("Wpłać coś na cel albo odłóż nadwyżkę dnia, a pojawi się tutaj.", "Add money to a goal or put aside a day's surplus and it will show here.")],
                              advisor._route(T("Zobacz cele", "See goals"), "/goals"))
    return advisor._reply(T(f"Odłożone w Cashflo: {m(total)}", f"Put aside in Cashflo: {m(total)}"), lines, advisor._route(T("Zobacz cele", "See goals"), "/goals"))


def without_income(facts: dict, T, m) -> dict:
    """What changes when one source stops. Two figures, both from the user's own entries."""
    incomes = sorted((r for r in facts.get("incomes", []) if r["monthly"] > 0), key=lambda r: -r["monthly"])
    see = advisor._route(T("Zobacz źródła dochodu", "See income sources"), "/income")
    if not incomes:
        return advisor._reply(T("Nie znam Twoich źródeł dochodu", "I don't know your income sources"),
                              [T("Dodaj je z kwotą, a policzę, co się stanie bez jednego z nich.", "Add them with amounts and I can work out what happens without one.")], see)
    lost, rest = incomes[0], sum(r["monthly"] for r in incomes[1:])
    need = facts["avg_expenses"] or facts["fixed_monthly"]
    basis = T("średnie wydatki", "average spending") if facts["avg_expenses"] else T("same stałe rachunki", "fixed bills alone")
    if not need:
        return advisor._need_history(T)
    lines = [T(f"{lost['name']} to {m(lost['monthly'])} miesięcznie. Pozostałe źródła: {m(rest)}.", f"{lost['name']} is {m(lost['monthly'])} a month. Other sources: {m(rest)}.")]
    gap = need - rest
    if gap <= 0:
        return advisor._reply(T(f"Reszta dochodów wystarczy", "The other income is enough"), [*lines, T(f"Na {basis} potrzeba {m(need)}.", f"{m(need)} is needed for {basis}.")], see)
    plan = facts["plan"] or {}
    have = max(plan.get("free", 0), 0) + plan.get("goals_total", 0) + plan.get("savings_total", 0) + plan.get("reserved", 0) + (facts.get("savings") or {}).get("separate", 0)
    lines.append(T(f"Na {basis} ({m(need)}) brakowałoby {m(gap)} miesięcznie.", f"For {basis} ({m(need)}) you would be {m(gap)} short each month."))
    if have > 0:
        days = math.floor(have / gap * 365 / 12)
        lines.append(T(f"Wolne pieniądze i oszczędności ({m(have)}) pokryłyby to przez ok. {days} dni.", f"Free money and savings ({m(have)}) would cover it for about {days} days."))
    return advisor._reply(T(f"Zabraknie {m(gap)} miesięcznie", f"{m(gap)} short each month"), lines, see)


def how_many_days(facts: dict, T, m) -> dict:
    """How long the money lasts with no income at all, at the usual pace."""
    plan = facts["plan"]
    if plan is None:
        return advisor._need_balance(T)
    daily = (facts["avg_expenses"] * 12 / 365) if facts["avg_expenses"] else None
    if not daily:
        pace = (plan.get("forecast") or {}).get("pace")
        daily = pace + facts["fixed_monthly"] * 12 / 365 if pace else None
    if not daily:
        return advisor._reply(T("Nie znam jeszcze Twojego tempa", "I don't know your pace yet"),
                              [T(f"Masz {m(max(plan['spendable'], 0))}. Po dwóch tygodniach wpisów powiem, na ile dni to wystarczy.",
                                 f"You have {m(max(plan['spendable'], 0))}. After two weeks of entries I can say how many days that lasts.")])
    business = plan.get("business_total", 0)
    everything = max(plan["spendable"] - business, 0)
    saved = plan["goals_total"] + plan["reserved"] + plan["savings_total"]
    days = math.floor(everything / daily)
    lines = [T(f"Bez żadnych nowych wpływów, przy średnio {m(daily)} dziennie razem z rachunkami.", f"With no new income, at {m(daily)} a day on average, bills included.")]
    if saved:
        lines.append(T(f"Bez ruszania {m(saved)} oszczędności: ok. {math.floor(max(everything - saved, 0) / daily)} dni.",
                       f"Without touching {m(saved)} of savings: about {math.floor(max(everything - saved, 0) / daily)} days."))
    if business:
        lines.append(T(f"Rezerwy firmowe ({m(business)}) nie są wliczone.", f"Business reserves ({m(business)}) aren't included."))
    return advisor._reply(T(f"Wystarczy na ok. {days} dni", f"Enough for about {days} days"), lines)
