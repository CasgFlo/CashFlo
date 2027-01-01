"""Product statistics: the sums and the tips of the free days."""

import os
import sys
from datetime import datetime, timedelta

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from events import build_metrics, trial_tip  # noqa: E402

NOW = datetime(2027, 3, 1, 12)


def person(id_, days_ago, *extra, trial=10):
    born = NOW - timedelta(days=days_ago)
    user = {"id": id_, "created_at": born, "trial_until": born + timedelta(days=trial)}
    rows = [{"user_id": id_, "name": "registration_completed", "key": "", "at": born}]
    for name, after, *key in extra:
        at = born + timedelta(days=after)
        rows.append({"user_id": id_, "name": name, "key": key[0] if key else at.isoformat(), "at": at, "source": "purchase"})
    return user, rows


def visit(days_ago, after):
    return ("active_day", after, (NOW - timedelta(days=days_ago)).date().fromordinal((NOW - timedelta(days=days_ago)).date().toordinal() + after).isoformat())


def test_activation_retention_and_sales():
    people = [
        person("a", 40, ("first_daily_budget_calculated", 1 / 1440), visit(40, 1), visit(40, 30), ("paywall_viewed", 5), ("subscription_started", 6)),
        person("b", 40, ("first_daily_budget_calculated", 3 / 1440), visit(40, 1), visit(40, 7), ("paywall_viewed", 12), ("subscription_started", 20)),
        person("c", 40, ("paywall_viewed", 11)),
        person("d", 5, visit(5, 1)),
    ]
    old = {"id": "old", "created_at": NOW - timedelta(days=300), "trial_until": NOW}
    m = build_metrics([u for u, _ in people] + [old], [e for _, rows in people for e in rows], NOW)
    assert m["people"] == 4  # the account from before the statistics isn't counted
    assert m["activated"] == {"count": 2, "percent": 50.0} and m["minutes_to_budget"] == 2.0
    assert m["retention"]["d1"] == {"people": 4, "percent": 75.0}
    assert m["retention"]["d7"] == {"people": 3, "percent": 33.3}  # d signed up too recently
    assert m["retention"]["d30"] == {"people": 3, "percent": 33.3}
    assert m["trial_to_pro"] == {"people": 3, "count": 1, "percent": 33.3}
    assert m["free_to_pro"] == {"people": 2, "count": 1, "percent": 50.0}
    assert m["paywall"] == {"people": 3, "count": 2, "percent": 66.7, "sources": {"purchase": 3}}


def test_nobody_yet_is_not_zero_percent():
    m = build_metrics([], [], NOW)
    assert m["activated"]["percent"] is None and m["minutes_to_budget"] is None and m["retention"]["d1"]["percent"] is None


def test_one_tip_that_fits_what_was_already_done():
    used = {"plan": False, "purchases": 0, "questions": 0, "transactions": 0, "imports": 0, "recurring": 0, "goals": 0}
    assert trial_tip(1, 10, used) is None
    assert trial_tip(3, 8, used) == "import"
    used["plan"] = True
    assert trial_tip(2, 9, used) == "purchase"
    assert trial_tip(2, 9, used, hidden=["purchase"]) == "ask"
    used.update(purchases=1, questions=2)
    assert trial_tip(2, 9, used) is None
    used["transactions"] = 40
    assert trial_tip(5, 6, used) == "recurring"
    used.update(recurring=3)
    assert trial_tip(5, 6, used) == "goal"
    used.update(goals=1)
    assert trial_tip(7, 4, used) is None
    assert trial_tip(9, 2, used) == "ending"
