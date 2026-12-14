"""Questions the app asks about spending, and the savings counter built from the answers.

Plain Python without the database, so it can be tested on its own.
Texts are Polish and written without gendered verb forms ("wydano", not "wydałeś").

Only money the user confirms is counted: a subscription counts as saved after the user says
they cancelled it. "Not using it" is shown separately as money that could still be saved.
"""

from __future__ import annotations

import calendar
from collections import defaultdict
from datetime import date
from typing import Dict, Iterable, List, Optional, Sequence

from importer import fold
from insights import brand_of, monthly_equivalent
from localization import is_essential, money

# Answers the app accepts, per kind of question
ANSWERS = {
    "spike": ("once", "need", "cut"),
    "sub": ("uses", "unused", "cancelled"),
    "streaming": ("uses_all", "review"),
}
# What the user may say about a subscription they already marked as unused
FOLLOW_UP = ("cancelled", "uses")

STREAMING_BRANDS = {
    "netflix", "hbo", "max.com", "disney", "youtube", "canal+", "player.pl", "polsat box",
    "skyshowtime", "prime video", "amazon prime", "apple.com", "twitch",
}

# Extra wording for categories where a plain "more than usual" misses the point: (Polish, English)
_SPIKE_HINTS = {
    "transport": ("Dużo jazdy w tym miesiącu, czy to nowy nawyk?", "A lot of driving this month. Is it a new habit?"),
    "jedzenie i picie": ("Dużo na jedzenie i picie. Da się to ograniczyć?", "A lot on food and drinks. Could it be less?"),
    "food & drinks": ("Dużo na jedzenie i picie. Da się to ograniczyć?", "A lot on food and drinks. Could it be less?"),
}
_DEFAULT_HINT = ("Czy to jednorazowo, czy nowy nawyk?", "Is it a one-off or a new habit?")

MIN_DAYS_FOR_SPIKE = 10
MIN_AVERAGE = 100.0   # the category must normally cost at least this much per month
MIN_EXTRA = 80.0      # and the month must be at least this much above the average
MIN_RATIO = 1.3


def _month_key(year: int, month: int) -> str:
    return f"{year:04d}-{month:02d}"


def _previous_months(year: int, month: int, count: int) -> List[tuple]:
    months = []
    y, m = year, month
    for _ in range(count):
        m -= 1
        if m == 0:
            y, m = y - 1, 12
        months.append((y, m))
    return months


def spike_questions(transactions: Sequence[dict], today: date, lang: str = "pl", currency: str = "PLN") -> List[dict]:
    """Categories that cost clearly more this month than in the three months before.

    `transactions`: expense dicts with date (datetime), amount, category, type.
    Needs at least two full previous months with spending, and ten days of this month.
    """
    if today.day < MIN_DAYS_FOR_SPIKE:
        return []
    days_in_month = calendar.monthrange(today.year, today.month)[1]
    previous = _previous_months(today.year, today.month, 3)

    current: Dict[str, float] = defaultdict(float)
    history: Dict[str, Dict[tuple, float]] = defaultdict(lambda: defaultdict(float))
    for t in transactions:
        if t.get("type", "expense") != "expense":
            continue
        category = t.get("category") or "Inne"
        d = t["date"]
        if (d.year, d.month) == (today.year, today.month):
            current[category] += t["amount"]
        elif (d.year, d.month) in previous:
            history[category][(d.year, d.month)] += t["amount"]

    # Months with any spending at all: a user who started last week has no "usual" level yet
    active_months = {
        (t["date"].year, t["date"].month) for t in transactions
        if t.get("type", "expense") == "expense" and (t["date"].year, t["date"].month) in previous
    }
    if len(active_months) < 2:
        return []

    questions = []
    for category, amount in current.items():
        if is_essential(category):
            continue
        average = sum(history[category].values()) / len(active_months)
        projected = amount / today.day * days_in_month
        if average < MIN_AVERAGE or projected < MIN_RATIO * average or projected - average < MIN_EXTRA:
            continue
        extra = projected - average
        pct = round((projected / average - 1) * 100)
        en = lang == "en"
        hint = _SPIKE_HINTS.get(fold(category), _DEFAULT_HINT)[1 if en else 0]
        m = lambda a: money(a, currency, lang)  # noqa: E731
        questions.append({
            "key": f"spike:{fold(category)}:{_month_key(today.year, today.month)}",
            "kind": "spike",
            "title": f"{category}: {pct}% more than usual" if en else f"{category}: o {pct}% więcej niż zwykle",
            "text": (f"{m(amount)} so far, about {m(projected)} this month. It is usually about {m(average)}. {hint}" if en else
                     f"Do tej pory {m(amount)}, co daje ok. {m(projected)} w tym miesiącu. Zwykle jest to ok. {m(average)}. {hint}"),
            "answers": [
                {"value": "once", "label": "One-off" if en else "Jednorazowo"},
                {"value": "need", "label": "It's needed" if en else "Tak musi być"},
                {"value": "cut", "label": "I want to cut it" if en else "Chcę ograniczyć"},
            ],
            "category": category,
            "yearly_amount": 0,
            "weight": extra,
        })
    questions.sort(key=lambda q: -q["weight"])
    return questions


def subscription_questions(recurring: Sequence[dict], lang: str = "pl", currency: str = "PLN") -> List[dict]:
    """One question per active subscription, plus one for several streaming services."""
    subs = [
        r for r in recurring
        if r.get("active", True) and r.get("is_subscription") and r.get("type", "expense") == "expense"
    ]
    en = lang == "en"
    m = lambda a: money(a, currency, lang)  # noqa: E731
    questions = []
    for r in subs:
        monthly = monthly_equivalent(r["amount"], r.get("frequency", "monthly"))
        if monthly <= 0:
            continue
        name = r.get("name") or r.get("category") or ("Subscription" if en else "Subskrypcja")
        yearly = round(monthly * 12, 2)
        questions.append({
            "key": f"sub:{r['id']}",
            "kind": "sub",
            "title": f"{name}: {m(monthly)} a month" if en else f"{name}: {m(monthly)} miesięcznie",
            "text": (f"That is {m(yearly)} a year. Is anyone still using it?" if en else
                     f"To {m(yearly)} rocznie. Czy z tej subskrypcji nadal ktoś korzysta?"),
            "answers": [
                {"value": "uses", "label": "I use it" if en else "Korzystam"},
                {"value": "unused", "label": "Not using it" if en else "Nie korzystam"},
                {"value": "cancelled", "label": "Already cancelled" if en else "Już anulowano"},
            ],
            "category": r.get("category"),
            "yearly_amount": yearly,
            "name": name,
            "weight": yearly,
        })

    streaming = [
        r for r in subs
        if (brand_of(r.get("name") or "") or "") in STREAMING_BRANDS
    ]
    if len(streaming) >= 3:
        total = sum(monthly_equivalent(r["amount"], r.get("frequency", "monthly")) for r in streaming)
        questions.append({
            "key": f"streaming:{len(streaming)}",
            "kind": "streaming",
            "title": (f"{len(streaming)} streaming services: {m(total)} a month" if en else
                      f"{len(streaming)} serwisy streamingowe: {m(total)} miesięcznie"),
            "text": (f"That is {m(total * 12)} a year. Do you use all of them each month?" if en else
                     f"To {m(total * 12)} rocznie. Czy w danym miesiącu korzysta się ze wszystkich?"),
            "answers": [
                {"value": "uses_all", "label": "All of them" if en else "Ze wszystkich"},
                {"value": "review", "label": "I'll review the list" if en else "Przejrzę listę"},
            ],
            "category": None,
            "yearly_amount": 0,
            "weight": total * 12 + 1000,
        })
    questions.sort(key=lambda q: -q["weight"])
    return questions


def build_questions(
    transactions: Sequence[dict],
    recurring: Sequence[dict],
    answered_keys: Iterable[str],
    today: date,
    limit: int = 3,
    lang: str = "pl",
    currency: str = "PLN",
) -> List[dict]:
    """Open questions, most valuable first, without the ones already answered."""
    answered = set(answered_keys)
    found = subscription_questions(recurring, lang, currency) + spike_questions(transactions, today, lang, currency)
    found = [q for q in found if q["key"] not in answered]
    found.sort(key=lambda q: -q["weight"])
    return found[:limit]


def valid_answer(kind: str, answer: str, previous: Optional[str] = None) -> bool:
    if previous == "unused" and answer in FOLLOW_UP:
        return True
    return answer in ANSWERS.get(kind, ())


def kind_of(key: str) -> str:
    return key.split(":", 1)[0]


def build_savings(answers: Sequence[dict]) -> dict:
    """Totals for the counter: confirmed savings and money that could still be saved.

    `answers`: stored documents with key, answer, yearly_amount, name.
    """
    saved = 0.0
    potential = 0.0
    saved_items, potential_items = [], []
    for a in answers:
        if kind_of(a["key"]) != "sub":
            continue
        yearly = float(a.get("yearly_amount") or 0)
        item = {"key": a["key"], "name": a.get("name") or "Subskrypcja", "yearly_amount": round(yearly, 2)}
        if a.get("answer") == "cancelled":
            saved += yearly
            saved_items.append(item)
        elif a.get("answer") == "unused":
            potential += yearly
            potential_items.append(item)
    return {
        "saved_yearly": round(saved, 2),
        "potential_yearly": round(potential, 2),
        "saved_items": saved_items,
        "potential_items": potential_items,
        "answered_count": len(list(answers)),
    }
