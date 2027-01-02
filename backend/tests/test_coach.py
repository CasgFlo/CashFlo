"""Tests for the questions the app asks and the savings counter."""

import os
import sys
from datetime import date, datetime

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from coach import (  # noqa: E402
    build_questions,
    build_savings,
    kind_of,
    spike_questions,
    subscription_questions,
    valid_answer,
)

TODAY = date(2026, 12, 20)


def tx(y, m, d, amount, category="Transport"):
    return {"date": datetime(y, m, d, 12), "amount": amount, "category": category, "type": "expense"}


def usual_months(category="Transport", amount=200):
    return [tx(2026, 9, 10, amount, category), tx(2026, 10, 10, amount, category), tx(2026, 11, 10, amount, category)]


def rec(id_, name, amount, frequency="monthly", subscription=True):
    return {"id": id_, "name": name, "amount": amount, "frequency": frequency, "is_subscription": subscription,
            "type": "expense", "active": True, "category": "Rozrywka"}


def test_category_far_above_the_usual_level_gets_a_question():
    found = spike_questions(usual_months() + [tx(2026, 12, 5, 500)], TODAY)
    assert len(found) == 1
    q = found[0]
    assert q["kind"] == "spike"
    assert q["key"] == "spike:transport:2026-12"
    assert "Dużo jazdy" in q["text"]
    assert [a["value"] for a in q["answers"]] == ["once", "need", "cut"]


def test_no_question_for_normal_spending_or_early_in_the_month():
    assert spike_questions(usual_months() + [tx(2026, 12, 5, 150)], TODAY) == []
    assert spike_questions(usual_months() + [tx(2026, 12, 3, 900)], date(2026, 12, 6)) == []


def test_no_question_for_bills_or_for_new_users():
    bills = usual_months("Dom i Rachunki", 400) + [tx(2026, 12, 5, 1200, "Dom i Rachunki")]
    assert spike_questions(bills, TODAY) == []
    # Only one earlier month: there is no usual level yet
    assert spike_questions([tx(2026, 11, 10, 200), tx(2026, 12, 5, 900)], TODAY) == []


def test_small_categories_are_left_alone():
    small = usual_months("Zakupy", 30) + [tx(2026, 12, 5, 120, "Zakupy")]
    assert spike_questions(small, TODAY) == []


def test_every_subscription_gets_a_question_with_its_yearly_cost():
    found = subscription_questions([rec("a", "Netflix", 43), rec("b", "Rachunek", 100, subscription=False)])
    assert [q["key"] for q in found] == ["sub:a"]
    assert found[0]["yearly_amount"] == 516
    assert "516 zł rocznie" in found[0]["text"]  # pln() uses a non-breaking space


def test_three_streaming_services_get_a_group_question():
    recurring = [rec("a", "Netflix", 43), rec("b", "HBO Max", 30), rec("c", "Disney+", 28), rec("d", "Audioteka", 20)]
    found = subscription_questions(recurring)
    group = next(q for q in found if q["kind"] == "streaming")
    assert group["title"].startswith("3 serwisy streamingowe")
    assert not any(q["kind"] == "streaming" for q in subscription_questions(recurring[:2]))


def test_answered_questions_are_not_asked_again_and_the_list_is_limited():
    recurring = [rec(str(i), f"Netflix {i}", 40 + i) for i in range(5)]
    first = build_questions([], recurring, [], TODAY, limit=3)
    assert len(first) == 3
    again = build_questions([], recurring, [q["key"] for q in first], TODAY, limit=10)
    assert {q["key"] for q in first}.isdisjoint(q["key"] for q in again)


def test_valid_answers():
    assert kind_of("sub:abc") == "sub"
    assert valid_answer("sub", "unused")
    assert not valid_answer("spike", "unused")
    assert not valid_answer("sub", "banana")
    # After "not using it" the user can say they cancelled
    assert valid_answer("sub", "cancelled", previous="unused")


def test_only_cancelled_subscriptions_count_as_saved():
    answers = [
        {"key": "sub:a", "answer": "cancelled", "yearly_amount": 516, "name": "Netflix"},
        {"key": "sub:b", "answer": "unused", "yearly_amount": 240, "name": "Spotify"},
        {"key": "sub:c", "answer": "uses", "yearly_amount": 300, "name": "HBO"},
        {"key": "spike:transport:2026-12", "answer": "cut", "yearly_amount": 0},
    ]
    savings = build_savings(answers)
    assert savings["saved_yearly"] == 516
    assert savings["potential_yearly"] == 240
    assert [i["name"] for i in savings["saved_items"]] == ["Netflix"]
    assert savings["answered_count"] == 4


def test_questions_in_english_and_in_the_users_currency():
    found = subscription_questions([rec("a", "Netflix", 15.49)], lang="en", currency="USD")
    assert found[0]["title"] == "Netflix: $15.49 a month"
    assert found[0]["text"].startswith("That is $185.88 a year.")
    assert [a["label"] for a in found[0]["answers"]] == ["I use it", "Not using it", "Already cancelled"]
    spikes = spike_questions(usual_months("Food & Drinks") + [tx(2026, 12, 5, 500, "Food & Drinks")], TODAY, "en", "EUR")
    assert spikes[0]["title"].startswith("Food & Drinks: ") and "food and drinks" in spikes[0]["text"]
    # English bill categories are left alone too
    bills = usual_months("Home & Bills", 400) + [tx(2026, 12, 5, 1200, "Home & Bills")]
    assert spike_questions(bills, TODAY, "en") == []
