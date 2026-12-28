import os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from datetime import date, datetime
from planner import build_plan


def bill(day, amount, frequency="monthly"):
    return dict(next_date=datetime.fromisoformat(day), amount=amount, frequency=frequency)


def test_december():
    plan = build_plan(date(2026, 12, 14), 4500, 3260.94,
                      [bill("2026-12-16", 49), bill("2026-12-19", 55), bill("2027-01-03", 1800)])
    assert (plan["days"], plan["reserved"], plan["daily"], plan["left"]) == (18, 10400, 6305, 113506)


def test_weekly_leap_month():
    plan = build_plan(date(2028, 2, 1), 100, 0, [bill("2028-02-08", 25.01, "weekly")])
    assert (plan["count"], plan["left"], plan["daily"]) == (4, -4, 0)


def test_last_day():
    assert build_plan(date(2026, 12, 31), 10, 9.99, [])["daily"] == 1
    assert build_plan(date(2026, 12, 31), 10, 0, [bill("2026-12-31", 1)]) is None
