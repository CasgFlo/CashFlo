"""What the assistant notices by itself, and its newer questions."""
import os
from datetime import date, datetime

import pytest

if not os.environ.get("MONGO_URL"):
    pytest.skip("MONGO_URL not set", allow_module_level=True)

import advisor  # noqa: E402
import watch  # noqa: E402
from test_money_system import bill, db, income, iso, make_user, next_day, op, plan, setup, spend, user_id  # noqa: E402, F401
import server  # noqa: E402

TODAY = date(2027, 3, 18)


def tx(day, amount, category="Jedzenie", description="", **more):
    return {"_id": f"{day}{amount}{description}", "date": datetime(day.year, day.month, day.day, 12), "amount": amount, "type": "expense",
            "category": category, "description": description, **more}


def facts(rows, plan=None, bills=(), **more):
    f = advisor.build_facts(rows, bills, more.pop("goals", ()), None, plan, 0, [], [], TODAY)
    return {**f, **more}


def keys(f, **state):
    return [s["key"].split(":")[0] for s in watch.detect(f, state)]


def test_growth_compares_the_same_days():
    rows = [tx(date(2027, 2, d), 20) for d in range(1, 29)] + [tx(date(2027, 3, d), 35) for d in range(1, 19)]
    g = watch.category_growth(rows, TODAY)
    assert (g["category"], g["before"], g["extra"]) == ("Jedzenie", 360, 270)
    step = next(s for s in watch.detect(facts(rows), {}) if s["key"].startswith("growth"))
    assert "od 1. do 18" in step["text"] and step["action"]["params"]["limitFor"] == "360"
    # Too early in the month, or without the whole previous month, nothing is said
    assert watch.category_growth(rows, date(2027, 3, 5)) is None
    assert watch.category_growth([r for r in rows if r["date"] > datetime(2027, 2, 10)], TODAY) is None


def test_duplicate_needs_two_different_sources():
    a = tx(date(2027, 3, 16), 89.9, description="Lidl")
    assert watch.possible_duplicate([a, {**a, "_id": 2}], TODAY) is None  # two coffees typed in by hand
    assert watch.possible_duplicate([a, {**a, "_id": 2, "import_id": "x"}], TODAY)["_id"] == 2


def test_unusual_expense_and_silence():
    rows = [tx(date(2027, 3, d), 40) for d in range(1, 13)]
    assert "quiet" in keys(facts(rows))
    rows.append(tx(date(2027, 3, 17), 600, description="Kolacja"))
    found = keys(facts(rows))
    assert "unusual" in found and "quiet" not in found and "nobills" in found
    assert keys(facts([])) == []


@pytest.mark.parametrize("question,start", [
    ("Ile mogę jeszcze dzisiaj wydać?", "Dziś możesz"),
    ("Ile pieniędzy naprawdę mam dostępnych?", "Wolne jest"),
    ("Ile udało mi się odłożyć?", "Odłożone w Cashflo"),
    ("Ile zostanie mi do wypłaty?", "Wystarczy, jeśli"),
    ("Na czym wydaję najwięcej?", "Jedzenie"),
    ("Co mogę ograniczyć?", "Do odzyskania"),
    ("Czy stać mnie na 200 zł?", "Zmieści się"),
    ("Ile potrzebuję na poduszkę finansową?", "Twoja poduszka"),
    ("Ile brakuje mi do celu?", "Auto"),
    ("Co się stanie, jeżeli stracę jedno źródło dochodu?", "Zabraknie"),
    ("Na ile dni wystarczą mi obecne pieniądze?", "Wystarczy na ok. 25 dni"),
])
def test_eleven_questions(question, start):
    rows = [tx(date(2027, m, d), 100) for m in (1, 2) for d in range(1, 29)] + [tx(date(2027, 3, d), 60) for d in range(1, 17)]
    p = {"today": TODAY.isoformat(), "status": "ok", "ended": False, "free": 1200, "spent_today": 0, "left_today": 100, "over_today": 0, "per_day": 100, "tomorrow_per_day": 109,
         "days_left": 12, "payday": "2027-03-30", "current": 2301.4, "spendable": 2301.4, "bills_total": 800, "bills": [], "reserved": 301.4, "goals": [], "goals_total": 0,
         "savings_total": 0, "business_total": 0, "budget": None, "forecast": None, "covers_bills": True, "balance_stale": False}
    jobs = [{"type": "income", "name": "Etat", "amount": 4000, "category": "Wypłata"}, {"type": "income", "name": "Zlecenia", "amount": 1000, "category": "Inne przychody"}]
    f = facts(rows, p, jobs, goals=[{"name": "Auto", "current_amount": 100, "target_amount": 5000, "on_account": True}], savings={"put_aside": 500, "transferred": 0})
    reply = advisor.answer(question, f)
    assert reply["title"].startswith(start), reply
    assert reply["lines"]


def test_losing_income_and_days_ask_for_what_is_missing():
    assert advisor.answer("Co jeśli stracę pracę?", facts([]))["action"]["to"] == "/income"
    assert advisor.answer("Na ile dni wystarczy?", facts([]))["action"]["to"] == "/setup"
    assert advisor.answer("Ile udało mi się odłożyć?", facts([]))["title"].startswith("Nie ma jeszcze")


def test_warnings_are_free_and_ordered(client):
    h = make_user(client)
    bill(client, h, 100, days=2)
    setup(client, h, 2000, days=12)
    spend(client, h, 20)
    db(client, "users.update_one", {"_id": server.ObjectId(user_id(client, h))}, {"$set": {"money_plan.balance_day": iso(-20)}})
    next_day(client, h)
    client.get("/api/plan?v=2", headers=h)
    found = [s["key"].split(":")[0] for s in client.get("/api/advisor", headers=h).json()["steps"]]
    assert found[:2] == ["stale", "bill"] and found[2] in ("day", "budget", "import")
    assert client.get("/api/reports/monthly", headers=h).json()["money"] is None


def test_monthly_report_keeps_cash_flow_and_savings_apart(client):
    h = make_user(client, pro=True)
    gid = client.post("/api/goals", headers=h, json={"name": "Poduszka", "kind": "cushion", "target_amount": 3000, "on_account": True}).json()["id"]
    setup(client, h, 3000, days=12)
    client.put(f"/api/goals/{gid}", headers=h, json={"current_amount": 200})
    spend(client, h, 60)
    # The rent was typed in by hand and is also a regular payment: counted once, as fixed
    bill(client, h, 1800, days=20, name="Czynsz")
    spend(client, h, 1800, description="czynsz")
    money = client.get("/api/reports/monthly", headers=h).json()["money"]
    assert (money["variable"], money["fixed"], money["put_aside"], money["against_plan"]) == (60, 1800, 200, None)
    assert (money["next_month"]["bills"], money["next_month"]["other"]) == (1800, 60)
    assert money["cushion"] == {"amount": 200, "target": 3000} and money["held_now"] == 200
