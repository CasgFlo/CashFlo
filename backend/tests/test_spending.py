"""Tests for the amount to spend today, the forecast until payday and the weekly look back."""

import os
import sys
from datetime import date, datetime, timedelta

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from spending import (  # noqa: E402
    bills_before,
    build_plan,
    build_week,
    daily_pace,
    find_payday,
    fit_budget,
    paydays_between,
    suggested_set_aside,
    to_local,
)

TODAY = date(2026, 12, 21)  # Monday
SET_AT = datetime(2026, 12, 21, 8)


def tx(day, amount, type_="expense", category="Zakupy", created=None, **extra):
    noon = datetime(day.year, day.month, day.day, 12)
    return {"date": noon, "created_at": created or noon, "amount": amount, "type": type_, "category": category, **extra}


def rec(name, amount, day, type_="expense", frequency="monthly"):
    return {"name": name, "amount": amount, "type": type_, "frequency": frequency, "active": True,
            "category": "Inne", "next_date": datetime(day.year, day.month, day.day, 12), "anchor_day": day.day}


def settings(balance=2000, set_aside=0, payday=None, day=TODAY, at=SET_AT):
    return {"balance": balance, "balance_at": at, "balance_day": day.isoformat(), "payday": payday, "set_aside": set_aside}


SALARY = rec("Pensja", 5200, date(2026, 12, 31), "income")


def test_amount_for_today():
    # 2000 - 500 rent - 500 savings = 1000 for 10 days
    plan = build_plan(settings(2000, 500), [], [SALARY, rec("Czynsz", 500, date(2026, 12, 28))], TODAY)
    assert plan["status"] == "ok"
    assert (plan["days_left"], plan["payday"]) == (10, "2026-12-31")
    assert (plan["left_today"], plan["bills_total"], plan["reserved"], plan["free"]) == (100, 500, 500, 1000)


def test_spending_today_lowers_todays_amount_not_the_daily_plan():
    plan = build_plan(settings(1000), [tx(TODAY, 30)], [SALARY], TODAY)
    assert (plan["per_day"], plan["left_today"], plan["current"]) == (100, 70, 970)


def test_spending_too_much_today_is_spread_over_the_next_days():
    plan = build_plan(settings(1000), [tx(TODAY, 190)], [SALARY], TODAY)
    assert plan["status"] == "over"
    assert (plan["left_today"], plan["over_today"], plan["tomorrow_per_day"]) == (0, 90, 90)


def test_only_payments_after_the_balance_was_set_move_it():
    items = [
        tx(TODAY, 40, created=datetime(2026, 12, 21, 7)),  # added before
        tx(TODAY - timedelta(days=1), 60),  # yesterday, already in the balance
        tx(TODAY, 70, import_id="x"),  # imported for the same day
        tx(TODAY, 10),
    ]
    assert build_plan(settings(1000), items, [SALARY], TODAY)["current"] == 990
    # An import that covers later days counts
    later = [tx(date(2026, 12, 22), 25, import_id="x")]
    assert build_plan(settings(1000), later, [SALARY], date(2026, 12, 23))["current"] == 975


def test_not_enough_for_bills_or_only_for_savings():
    rent = rec("Czynsz", 1800, date(2026, 12, 28))
    short = build_plan(settings(1500), [], [SALARY, rent], TODAY)
    assert (short["status"], short["free"], short["covers_bills"], short["left_today"]) == ("short", -300, False, 0)
    savings = build_plan(settings(2000, 500), [], [SALARY, rent], TODAY)
    assert (savings["status"], savings["covers_bills"]) == ("short", True)


def test_bill_on_payday_is_paid_from_the_new_salary_and_weekly_bills_repeat():
    recurring = [rec("Czynsz", 1800, date(2026, 12, 31)), rec("Zajęcia", 50, date(2026, 12, 22), frequency="weekly")]
    bills = bills_before(recurring, date(2026, 12, 31))
    assert [(b["name"], b["date"]) for b in bills] == [("Zajęcia", "2026-12-22"), ("Zajęcia", "2026-12-29")]


def test_planned_expense_before_payday_counts_as_a_bill():
    plan = build_plan(settings(1000), [tx(date(2026, 12, 24), 200, created=datetime(2026, 12, 21, 9))], [SALARY], TODAY)
    assert (plan["current"], plan["bills_total"], plan["free"]) == (1000, 200, 800)


def test_payday_from_the_biggest_income_or_from_the_user():
    side = rec("Zlecenie", 300, date(2026, 12, 23), "income")
    assert find_payday([side, SALARY], None, TODAY)["date"] == date(2026, 12, 31)
    # Typed in by hand: repeats every month, the 31st becomes the last day of shorter months
    assert find_payday([], "2026-01-31", date(2026, 2, 10))["date"] == date(2026, 2, 28)
    assert find_payday([], None, TODAY) is None
    assert build_plan(settings(), [], [], TODAY) is None


def test_on_payday_the_next_one_counts():
    assert find_payday([], "2026-12-21", TODAY)["date"] == date(2027, 1, 21)


def test_savings_from_earlier_paydays_stay_reserved():
    payday = find_payday([SALARY], None, TODAY)
    assert paydays_between(payday, date(2026, 11, 20), TODAY) == 1
    assert paydays_between(payday, date(2026, 11, 30), TODAY) == 0
    old = settings(3000, 500, day=date(2026, 11, 20), at=datetime(2026, 11, 20, 8))
    plan = build_plan(old, [], [SALARY], TODAY)
    assert plan["reserved"] == 1000
    assert plan["balance_stale"]


def history(amount, days=28, category="Zakupy"):
    return [tx(TODAY - timedelta(days=n), amount, category=category) for n in range(1, days + 1)]


def test_forecast_warns_when_the_money_runs_out():
    plan = build_plan(settings(500), history(100), [SALARY], TODAY)
    assert plan["forecast"] == {"pace": 100, "left_at_payday": -500, "runs_out": "2026-12-26"}
    calm = build_plan(settings(1500), history(100), [SALARY], TODAY)
    assert calm["forecast"]["left_at_payday"] == 500 and calm["forecast"]["runs_out"] is None


def test_pace_ignores_bills_single_big_purchases_and_short_history():
    assert daily_pace(history(100) + history(900, 1, "Dom i Rachunki") + [tx(TODAY - timedelta(days=3), 9000)], TODAY) == 100
    assert daily_pace(history(100, 10), TODAY) is None
    assert daily_pace([], TODAY) is None


def week_items(last_food):
    # Four ordinary weeks of 200, then last week
    start = date(2026, 12, 14)
    usual = [tx(start - timedelta(days=7 * n), 200, category="Jedzenie i Picie") for n in range(1, 5)]
    return usual + [tx(start + timedelta(days=2), last_food, category="Jedzenie i Picie")]


def test_last_week():
    week = build_week(week_items(290), TODAY)
    assert (week["from"], week["to"]) == ("2026-12-14", "2026-12-20")
    assert (week["spent"], week["usual"], week["difference"]) == (290, 200, 90)
    assert week["top"] == {"category": "Jedzenie i Picie", "extra": 90}
    free = build_week(week_items(290), TODAY, is_pro=False)
    assert free["top"] is None and free["locked"]
    assert build_week(week_items(150), TODAY)["top"] is None
    assert build_week(week_items(290), date(2026, 12, 24)) is None  # Thursday
    assert build_week([tx(date(2026, 12, 15), 50)], TODAY) is None  # nothing to compare with


def test_savings_suggested_from_goals():
    goals = [
        {"target_amount": 3000, "current_amount": 600, "deadline": datetime(2027, 6, 1)},
        {"target_amount": 1000, "current_amount": 0, "deadline": None},
        {"target_amount": 500, "current_amount": 500, "deadline": datetime(2027, 6, 1)},
    ]
    assert suggested_set_aside(goals, TODAY) == 400


def test_time_on_the_phone():
    # 1:30 at night UTC is still the evening before in New York; regular payments (12:00 UTC) keep their day
    assert to_local(datetime(2026, 12, 22, 1, 30), -300).date() == TODAY
    assert to_local(datetime(2026, 12, 21, 12), -480).date() == TODAY
    assert to_local(datetime(2026, 12, 21, 12), 660).date() == TODAY


# The budget and the amount for today have to agree

def month(left, days, reserved=0):
    return {"left": left * 100, "days": days, "reserved": reserved * 100}


def test_budget_lowers_todays_amount():
    plan = build_plan(settings(1000), [tx(TODAY, 10)], [SALARY], TODAY)  # 100 a day from the balance
    fitted = fit_budget(plan, month(left=210, days=11))  # 220 before today = 20 a day
    assert (fitted["per_day"], fitted["left_today"], fitted["status"]) == (20, 10, "ok")
    assert (fitted["tomorrow_per_day"], fitted["budget"]["limits_today"], fitted["budget"]["by_balance"]) == (21, True, 90)


def test_spending_over_the_budget_today():
    plan = build_plan(settings(1000), [tx(TODAY, 50)], [SALARY], TODAY)
    fitted = fit_budget(plan, month(left=170, days=11))
    assert (fitted["status"], fitted["over_today"], fitted["left_today"], fitted["tomorrow_per_day"]) == ("over", 30, 0, 17)


def test_a_roomy_or_missing_budget_keeps_the_amount_and_a_used_up_one_leaves_nothing():
    plan = build_plan(settings(1000), [], [SALARY], TODAY)
    assert fit_budget(plan, month(left=5000, days=11))["left_today"] == 100
    used = fit_budget(plan, month(left=-40, days=11))
    assert (used["left_today"], used["budget"]["used_up"], used["budget"]["limits_today"]) == (0, True, True)
    assert used["budget"]["by_balance"] == 100
    assert fit_budget(plan, None)["budget"] is None


def test_last_day_of_the_month_does_not_limit_tomorrow():
    plan = build_plan(settings(1000), [], [SALARY], TODAY)
    fitted = fit_budget(plan, month(left=30, days=1))
    assert (fitted["left_today"], fitted["tomorrow_per_day"]) == (30, plan["tomorrow_per_day"])
