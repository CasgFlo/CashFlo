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
from insights import brand_of, monthly_equivalent, pln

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

# Categories people can't easily cut down on: no questions about them
_ESSENTIAL = ("dom i rachunki", "zdrowie", "edukacja", "czynsz", "kredyt", "rachunki", "oplaty")

# Extra wording for categories where a plain "more than usual" misses the point
_SPIKE_HINTS = {
    "transport": "Dużo jazdy w tym miesiącu, czy to nowy nawyk?",
    "jedzenie i picie": "Dużo na jedzenie i picie. Da się to ograniczyć?",
}

MIN_DAYS_FOR_SPIKE = 10
MIN_AVERAGE = 100.0   # the category must normally cost at least this much per month
MIN_EXTRA = 80.0      # and the month must be at least this much above the average
MIN_RATIO = 1.3


def _is_essential(category: str) -> bool:
    folded = fold(category or "")
    return any(e in folded for e in _ESSENTIAL)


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


def spike_questions(transactions: Sequence[dict], today: date) -> List[dict]:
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
        if _is_essential(category):
            continue
        average = sum(history[category].values()) / len(active_months)
        projected = amount / today.day * days_in_month
        if average < MIN_AVERAGE or projected < MIN_RATIO * average or projected - average < MIN_EXTRA:
            continue
        extra = projected - average
        pct = round((projected / average - 1) * 100)
        hint = _SPIKE_HINTS.get(fold(category), "Czy to jednorazowo, czy nowy nawyk?")
        questions.append({
            "key": f"spike:{fold(category)}:{_month_key(today.year, today.month)}",
            "kind": "spike",
            "title": f"{category}: o {pct}% więcej niż zwykle",
            "text": (f"Do tej pory {pln(amount)}, co daje ok. {pln(projected)} w tym miesiącu. "
                     f"Zwykle jest to ok. {pln(average)}. {hint}"),
            "answers": [
                {"value": "once", "label": "Jednorazowo"},
                {"value": "need", "label": "Tak musi być"},
                {"value": "cut", "label": "Chcę ograniczyć"},
            ],
            "category": category,
            "yearly_amount": 0,
            "weight": extra,
        })
    questions.sort(key=lambda q: -q["weight"])
    return questions


def subscription_questions(recurring: Sequence[dict]) -> List[dict]:
    """One question per active subscription, plus one for several streaming services."""
    subs = [
        r for r in recurring
        if r.get("active", True) and r.get("is_subscription") and r.get("type", "expense") == "expense"
    ]
    questions = []
    for r in subs:
        monthly = monthly_equivalent(r["amount"], r.get("frequency", "monthly"))
        if monthly <= 0:
            continue
        name = r.get("name") or r.get("category") or "Subskrypcja"
        yearly = round(monthly * 12, 2)
        questions.append({
            "key": f"sub:{r['id']}",
            "kind": "sub",
            "title": f"{name}: {pln(monthly)} miesięcznie",
            "text": f"To {pln(yearly)} rocznie. Czy z tej subskrypcji nadal ktoś korzysta?",
            "answers": [
                {"value": "uses", "label": "Korzystam"},
                {"value": "unused", "label": "Nie korzystam"},
                {"value": "cancelled", "label": "Już anulowano"},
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
            "title": f"{len(streaming)} serwisy streamingowe: {pln(total)} miesięcznie",
            "text": f"To {pln(total * 12)} rocznie. Czy w danym miesiącu korzysta się ze wszystkich?",
            "answers": [
                {"value": "uses_all", "label": "Ze wszystkich"},
                {"value": "review", "label": "Przejrzę listę"},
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
) -> List[dict]:
    """Open questions, most valuable first, without the ones already answered."""
    answered = set(answered_keys)
    found = subscription_questions(recurring) + spike_questions(transactions, today)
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
