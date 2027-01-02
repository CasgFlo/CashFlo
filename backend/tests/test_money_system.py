"""The scenarios of the money system, through the API: what the app really gets.

Every test makes its own user. Days are moved by changing stored dates, never the clock of the server.
"""
import os
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta


import pytest

if not os.environ.get("MONGO_URL"):
    pytest.skip("MONGO_URL not set", allow_module_level=True)

import insights  # noqa: E402
import server  # noqa: E402
import spending  # noqa: E402
from test_api import make_user, noon  # noqa: E402

TODAY = lambda: datetime.utcnow().date()  # noqa: E731
op = lambda: uuid.uuid4().hex  # noqa: E731


def iso(days=0):
    return (TODAY() + timedelta(days=days)).isoformat()


def user_id(client, h):
    return client.get("/api/auth/me", headers=h).json()["id"]


def db(client, name, *args, **kw):
    """Runs a database method inside the loop of the app."""
    target = server.db
    for part in name.split("."):
        target = getattr(target, part)
    return client.portal.call(lambda: target(*args, **kw))


def plan(client, h):
    return client.get("/api/plan?v=2&tz=UTC", headers=h).json()


def setup(client, h, balance, days=12, **more):
    r = client.put("/api/plan", headers=h, json={"balance": balance, "horizon": {"kind": "date", "until": iso(days)}, **more})
    assert r.status_code == 200, r.text
    return plan(client, h)["plan"]


def bill(client, h, amount, days=3, **more):
    r = client.post("/api/recurring", headers=h, json={"name": "Rachunek", "amount": amount, "category": "Dom i Rachunki", "next_date": noon(-days), **more})
    assert r.status_code == 200, r.text
    return r.json()["id"]


def income(client, h, amount, days=0, **more):
    r = client.post("/api/recurring", headers=h, json={
        "name": "Wypłata", "amount": amount, "type": "income", "category": "Wypłata", "next_date": noon(-days), **more})
    assert r.status_code == 200, r.text
    return r.json()["id"]


def spend(client, h, amount, days_ago=0, **more):
    r = client.post("/api/transactions", headers=h, json={"amount": amount, "type": "expense", "category": "Zakupy", "date": noon(days_ago), **more})
    assert r.status_code == 200, r.text
    return r.json()["id"]


def first(client, h, pro=False):
    """Scenario 1 from the brief: 2640, bills 1188, savings 300, 12 days."""
    bill(client, h, 1188)
    setup(client, h, 2640, set_aside=300)
    spend(client, h, 60)


def next_day(client, h):
    """Moves everything one day back, so that what was today is yesterday."""
    uid = user_id(client, h)
    me = db(client, "users.find_one", {"_id": server.ObjectId(uid)})
    mp = me["money_plan"]
    back = timedelta(days=1)
    mp["balance_day"] = (date.fromisoformat(mp["balance_day"]) - back).isoformat()
    mp["balance_at"] -= back
    mp["start_at"] -= back
    if mp["horizon"].get("until"):
        mp["horizon"]["until"] = (date.fromisoformat(mp["horizon"]["until"]) - back).isoformat()
    db(client, "users.update_one", {"_id": me["_id"]}, {"$set": {"money_plan": mp}})
    for t in everything(client, "transactions", uid):
        change = {"date": t["date"] - back, "created_at": t["created_at"] - back}
        if t.get("local_day"):
            change["local_day"] = (date.fromisoformat(t["local_day"]) - back).isoformat()
        db(client, "transactions.update_one", {"_id": t["_id"]}, {"$set": change})
    for r in everything(client, "recurring_payments", uid):
        db(client, "recurring_payments.update_one", {"_id": r["_id"]}, {"$set": {"next_date": r["next_date"] - back}})
    for d in sorted(everything(client, "days", uid), key=lambda d: d["day"]):
        db(client, "days.update_one", {"_id": d["_id"]}, {"$set": {"day": (date.fromisoformat(d["day"]) - back).isoformat()}})
    for o in everything(client, "reserve_ops", uid):
        if o.get("day"):
            db(client, "reserve_ops.update_one", {"_id": o["_id"]}, {"$set": {"day": (date.fromisoformat(o["day"]) - back).isoformat()}})


def everything(client, collection, uid):
    return client.portal.call(server.db[collection].find({"user_id": uid}).to_list, None)


# ---- 1: the day

def test_1_daily_plan_and_three_ways_with_a_surplus(client):
    for choice, saved, tomorrow in (("keep", 0, 99.27), ("save", 36, 96), ("split", 18, 97.63)):
        h = make_user(client)
        first(client, h)
        before = plan(client, h)
        assert (before["plan"]["per_day"], before["plan"]["left_today"]) == (96, 36)
        assert before["day"]["today"]["status"] == "estimated"
        after = client.post(f"/api/days/{iso()}/close", headers=h, json={"choice": choice}).json()
        assert after["day"]["today"]["surplus"] == 36 and after["day"]["today"]["saved"] == saved
        assert after["plan"]["tomorrow_per_day"] == tomorrow
        assert after["plan"]["savings_total"] == saved and after["plan"]["current"] == 2580
        if choice == "split":
            assert after["plan"]["free"] == 1074
        next_day(client, h)
        now = plan(client, h)
        assert (now["plan"]["per_day"], now["plan"]["days_left"]) == (tomorrow, 11)
        # Yesterday keeps its own plan and result
        assert (now["day"]["last"]["start_plan"], now["day"]["last"]["surplus"]) == (96, 36)


def test_1b_surplus_to_a_goal_and_back(client):
    h = make_user(client, pro=True)
    first(client, h)
    gid = client.post("/api/goals", headers=h, json={"name": "Wakacje", "target_amount": 4000, "current_amount": 100, "on_account": True}).json()["id"]
    free = plan(client, h)["plan"]["free"]
    url = f"/api/days/{iso()}"
    client.post(f"{url}/close", headers=h, json={"choice": "save", "target": f"goal:{gid}"})
    amount = lambda: client.get("/api/goals", headers=h).json()[0]["current_amount"]  # noqa: E731
    saved = plan(client, h)
    surplus = saved["day"]["today"]["surplus"]
    assert surplus > 0 and amount() == round(100 + surplus, 2) and saved["plan"]["free"] == round(free - surplus, 2)
    # Another choice moves only the difference, taking it back restores everything
    client.post(f"{url}/close", headers=h, json={"choice": "split", "target": f"goal:{gid}"})
    assert amount() == round(100 + int(surplus * 50) / 100, 2)
    back = client.post(f"{url}/reopen", headers=h).json()
    assert amount() == 100 and back["plan"]["free"] == free and back["day"]["today"]["status"] == "estimated"
    # A goal kept in another bank can't be filled just by writing it down
    other = client.post("/api/goals", headers=h, json={"name": "Auto", "target_amount": 4000, "on_account": False}).json()["id"]
    assert client.post(f"{url}/close", headers=h, json={"choice": "save", "target": f"goal:{other}"}).status_code == 400


def test_1c_goal_deleted_or_emptied_in_the_meantime(client):
    h = make_user(client, pro=True)
    first(client, h)
    goal = lambda name: client.post("/api/goals", headers=h, json={"name": name, "target_amount": 900, "on_account": True}).json()["id"]  # noqa: E731
    url, gid = f"/api/days/{iso()}", goal("Auto")
    client.post(f"{url}/close", headers=h, json={"choice": "save", "target": f"goal:{gid}"})
    client.put(f"/api/goals/{gid}", headers=h, json={"current_amount": 0})
    assert client.post(f"{url}/reopen", headers=h).status_code == 200
    assert client.get("/api/goals", headers=h).json()[0]["current_amount"] == 0
    client.put("/api/surplus-rule", headers=h, json={"mode": "saving", "target": f"goal:{gid}"})
    client.delete(f"/api/goals/{gid}", headers=h)
    closed = client.post(f"{url}/close", headers=h, json={"choice": "auto"})
    assert closed.status_code == 200 and closed.json()["plan"]["savings_total"] == 36


# ---- 2, 3: what is free

def test_2_bills_cushion_goals_and_business_reserves(client):
    h = make_user(client, pro=True)
    bill(client, h, 2300)
    for name, kind, amount in (("Poduszka", "cushion", 1500), ("Wakacje", "holiday", 800)):
        client.post("/api/goals", headers=h, json={"name": name, "kind": kind, "target_amount": 5000, "current_amount": amount, "on_account": True})
    rid = client.post("/api/reserves", headers=h, json={"name": "VAT", "kind": "vat"}).json()["id"]
    client.post(f"/api/reserves/{rid}/move", headers=h, json={"amount": 1200, "op_id": op()})
    p = setup(client, h, 8500, days=18)
    assert (p["free"], p["per_day"]) == (2700, 150)
    parts = {s["key"]: s["amount"] for s in p["segments"]}
    assert parts == {"bills": 2300, "cushion": 1500, "goals": 800, "business": 1200, "free": 2700}


def test_3_irregular_income_without_payday(client):
    h = make_user(client)
    assert setup(client, h, 3000, days=30)["per_day"] == 100
    r = client.put("/api/plan", headers=h, json={"balance": 3000, "horizon": {"kind": "rolling", "days": 30}}).json()["plan"]
    assert (r["per_day"], r["days_left"], r["horizon"]) == (100, 30, "rolling")
    next_day(client, h)
    assert plan(client, h)["plan"]["days_left"] == 30  # the buffer never gets shorter


def test_3b_a_finished_plan_waits_for_a_new_one(client):
    h = make_user(client)
    setup(client, h, 3000, days=1)
    next_day(client, h)
    p = plan(client, h)["plan"]
    assert p["ended"] is True and p["per_day"] == 0 and p["current"] == 3000
    assert client.put("/api/plan", headers=h, json={"balance": 3000, "horizon": {"kind": "date", "until": iso()}}).status_code == 400
    assert setup(client, h, 3000, days=10)["ended"] is False


# ---- 4, 5, 16, 17: incomes

def payday_user(client, amount=5000, balance=1000):
    """Payday is today, the plan was made before it."""
    h = make_user(client)
    plan(client, h)
    rid = income(client, h, amount, days=1)
    assert client.put("/api/plan", headers=h, json={"balance": balance}).status_code == 200
    db(client, "recurring_payments.update_one", {"_id": server.ObjectId(rid)}, {"$set": {"next_date": insights.at_noon(TODAY()), "anchor_day": TODAY().day}})
    return h, rid


def test_4_expected_pay_is_not_money(client):
    h, rid = payday_user(client)
    p = plan(client, h)
    assert p["plan"]["current"] == 1000
    assert [(e["id"], e["amount"], e["match"]) for e in p["expected_income"]] == [(rid, 5000, None)]
    # Late pay: a week at a time, not everything today and not a whole month on what is left
    assert (p["plan"]["waiting"], p["plan"]["days_left"]) == (True, 7)


def test_4b_confirmed_with_another_amount_only_once(client):
    h, rid = payday_user(client)
    for _ in range(2):
        r = client.post(f"/api/income/{rid}/confirm", headers=h, json={"occurrence": iso(), "amount": 5200})
        assert r.status_code == 200 and r.json()["plan"]["current"] == 6200
    assert plan(client, h)["expected_income"] == []
    rec = client.get("/api/recurring", headers=h).json()
    assert str(insights.next_occurrence(TODAY(), "monthly", TODAY().day)) in str(rec)


def test_5_typed_in_and_then_confirmed_is_counted_once(client):
    h, rid = payday_user(client)
    client.post("/api/transactions", headers=h, json={"amount": 4950, "type": "income", "category": "Wypłata", "date": noon()})
    waiting = plan(client, h)["expected_income"][0]
    assert waiting["match"]["amount"] == 4950
    r = client.post(f"/api/income/{rid}/confirm", headers=h, json={"occurrence": iso(), "transaction_id": waiting["match"]["id"]}).json()
    assert r["plan"]["current"] == 5950
    assert len([t for t in client.get("/api/transactions", headers=h).json() if t["type"] == "income"]) == 1


def test_16_later_payday_adds_nothing(client):
    h, rid = payday_user(client)
    r = client.post(f"/api/income/{rid}/postpone", headers=h, json={"until": iso(4)}).json()
    assert (r["plan"]["current"], r["plan"]["days_left"], r["expected_income"]) == (1000, 4, [])
    assert client.post(f"/api/income/{rid}/postpone", headers=h, json={"until": iso(-1)}).status_code == 400
    skipped = client.post(f"/api/income/{rid}/skip", headers=h, json={"occurrence": iso()}).json()
    assert skipped["plan"]["current"] == 1000 and skipped["plan"]["days_left"] >= 28


def test_17_many_incomes_the_main_one_sets_the_horizon(client):
    h = make_user(client)
    plan(client, h)
    income(client, h, 4000, days=10)
    weekly = income(client, h, 300, days=2, frequency="weekly", name="Korepetycje")
    income(client, h, 800, days=6, frequency="semimonthly:10,25", name="Druga praca")
    client.put("/api/plan", headers=h, json={"balance": 1000})
    assert plan(client, h)["plan"]["days_left"] == 10
    assert client.put(f"/api/recurring/{weekly}", headers=h, json={"is_main": True}).status_code == 200
    assert plan(client, h)["plan"]["days_left"] == 2
    # Only one can be the main one
    client.put("/api/recurring/" + income(client, h, 100, days=5, frequency="biweekly", name="Inne"), headers=h, json={"is_main": True})
    mains = [r for r in everything(client, "recurring_payments", user_id(client, h)) if r.get("is_main")]
    assert len(mains) == 1 and plan(client, h)["plan"]["days_left"] == 5


def test_17b_income_without_a_known_amount(client):
    h = make_user(client)
    plan(client, h)
    rid = income(client, h, 0, days=5, variable=True, amount_min=3000, amount_max=4500)
    client.put("/api/plan", headers=h, json={"balance": 500})
    assert plan(client, h)["plan"]["per_day"] == 100
    assert client.post("/api/recurring", headers=h, json={"name": "x", "amount": 0, "category": "Dom i Rachunki", "next_date": noon()}).status_code == 422
    db(client, "recurring_payments.update_one", {"_id": server.ObjectId(rid)}, {"$set": {"next_date": insights.at_noon(TODAY())}})
    assert client.post(f"/api/income/{rid}/confirm", headers=h, json={"occurrence": iso()}).status_code == 400
    assert client.post(f"/api/income/{rid}/confirm", headers=h, json={"occurrence": iso(), "amount": 3600}).json()["plan"]["current"] == 4100


# ---- 6, 20: what is not savings

def test_6_silence_is_not_saving(client):
    h = make_user(client)
    setup(client, h, 3000, days=30)
    for _ in range(7):
        plan(client, h)
        next_day(client, h)
    r = client.get("/api/progress", headers=h).json()
    assert r["confirmed_days"] == 0 and not any(a["done"] for a in r["achievements"])
    assert r["week"]["put_aside"] == 0 and r["savings"]["put_aside"] == 0
    assert client.get("/api/reports/weekly?back=0", headers=h).json()["against_plan"] is None
    assert all(d["status"] == "estimated" for d in client.get("/api/days", headers=h).json())


def test_20_flexible_surplus_spent_next_day_is_no_saving(client):
    h = make_user(client)
    first(client, h)
    client.post(f"/api/days/{iso()}/close", headers=h, json={"choice": "keep"})
    next_day(client, h)
    spend(client, h, 99.27 + 36)
    p = plan(client, h)
    assert p["plan"]["over_today"] == 36 and p["plan"]["savings_total"] == 0
    r = client.get("/api/progress", headers=h).json()
    assert r["savings"]["put_aside"] == 0 and r["week"]["put_aside"] == 0
    assert {a["key"]: a["done"] for a in r["achievements"]}["first_surplus"] is True


# ---- 7: bills

def test_7_paid_bill_is_not_taken_twice(client):
    h = make_user(client)
    rid = bill(client, h, 500, days=4)
    before = setup(client, h, 2000, days=10)
    body = {"occurrence": iso(4), "amount": 500, "op_id": op()}
    for _ in range(2):
        after = client.post(f"/api/recurring/{rid}/pay", headers=h, json=body).json()["plan"]
        assert after["current"] == before["current"] - 500 and after["bills_total"] == 0
        assert (after["free"], after["per_day"], after["spent_today"]) == (before["free"], before["per_day"], 0)
    assert client.post(f"/api/recurring/{rid}/pay", headers=h, json={**body, "op_id": op()}).status_code == 409


def test_7b_part_of_a_bill_another_amount_and_skipping(client):
    h = make_user(client)
    rid = bill(client, h, 500, days=4)
    setup(client, h, 2000, days=10)
    p = client.post(f"/api/recurring/{rid}/pay", headers=h, json={"occurrence": iso(4), "amount": 200, "partly": True, "op_id": op()}).json()["plan"]
    assert (p["current"], p["bills_total"], p["free"]) == (1800, 300, 1500)
    p = client.post(f"/api/recurring/{rid}/pay", headers=h, json={"occurrence": iso(4), "amount": 350, "op_id": op()}).json()["plan"]
    assert (p["current"], p["bills_total"], p["free"]) == (1450, 0, 1450)  # 50 more than planned
    other = bill(client, h, 100, days=5)
    assert plan(client, h)["plan"]["free"] == 1350
    assert client.post(f"/api/recurring/{other}/skip", headers=h, json={"occurrence": iso(5)}).json()["plan"]["free"] == 1450


def test_7c_rest_of_a_partly_paid_bill_is_added_on_its_day(client):
    h = make_user(client)
    rid = bill(client, h, 500, days=1)
    setup(client, h, 2000, days=10)
    client.post(f"/api/recurring/{rid}/pay", headers=h, json={"occurrence": iso(1), "amount": 200, "partly": True, "op_id": op()})
    next_day(client, h)
    p = plan(client, h)["plan"]
    assert (p["current"], p["bills_total"], p["free"]) == (1500, 0, 1500)


def test_expense_typed_in_ahead_is_taken_once(client):
    h = make_user(client)
    setup(client, h, 1000, days=10)
    spend(client, h, 200, days_ago=-1)
    assert plan(client, h)["plan"]["free"] == 800
    next_day(client, h)
    p = plan(client, h)["plan"]
    assert (p["current"], p["free"], p["spent_today"]) == (800, 800, 0)


# ---- 8, 14, 15: limits, shortage, no setup

def test_8_used_up_budget_leaves_nothing_within_the_plan(client):
    h = make_user(client, pro=True)
    setup(client, h, 5000, days=10)
    client.post("/api/budget", headers=h, json={"monthly_limit": 1000})
    spend(client, h, 1000)
    p = plan(client, h)["plan"]
    assert p["left_today"] == 0 and p["current"] == 4000 and p["budget"]["left"] == 0
    client.post("/api/budget", headers=h, json={"monthly_limit": 999.99})
    p = plan(client, h)["plan"]
    assert p["left_today"] == 0 and p["budget"]["left"] == -0.01


def test_14_shortage(client):
    h = make_user(client)
    bill(client, h, 1500)
    p = setup(client, h, 1000, set_aside=100)
    assert (p["status"], p["per_day"], p["left_today"], p["free"], p["covers_bills"]) == ("short", 0, 0, -600, False)
    # Nothing is left, so nothing can be called a surplus
    assert client.post(f"/api/days/{iso()}/close", headers=h, json={"choice": "save"}).json()["plan"]["savings_total"] == 0


def test_15_expense_before_setup(client):
    h = make_user(client)
    spend(client, h, 45)
    p = plan(client, h)
    assert p["configured"] is False and p["plan"] is None and p["day"] is None


# ---- 9: balance

def test_9_corrected_balance_counts_nothing_twice(client):
    h = make_user(client)
    setup(client, h, 2000, days=10)
    spend(client, h, 150)
    body = {"balance": 1700, "reason": "unknown", "op_id": op()}
    for _ in range(2):
        p = client.post("/api/balance", headers=h, json=body).json()["plan"]
        assert (p["current"], p["spent_today"]) == (1700, 150)
    history = client.get("/api/balance/history", headers=h).json()
    assert [(x["difference"], x["reason"]) for x in history] == [(-150, "unknown")]
    assert len(client.get("/api/transactions", headers=h).json()) == 1  # a correction is no expense
    r = client.post("/api/balance", headers=h, json={"balance": 1650, "reason": "expense", "op_id": op()}).json()["plan"]
    assert (r["current"], r["spent_today"]) == (1650, 200)
    assert client.post("/api/balance", headers=h, json={"balance": 1650, "op_id": op()}).json()["plan"]["current"] == 1650
    assert client.get("/api/balance/history", headers=h).json()[0]["reason"] == "confirmed"


def test_9b_savings_of_earlier_paydays_survive_a_new_balance(client):
    h, rid = payday_user(client, amount=3000, balance=1000)
    me = server.ObjectId(user_id(client, h))
    db(client, "users.update_one", {"_id": me}, {"$set": {"money_plan.set_aside": 300}})
    p = client.post(f"/api/income/{rid}/confirm", headers=h, json={"occurrence": iso()}).json()["plan"]
    assert p["reserved"] == 600
    assert client.post("/api/balance", headers=h, json={"balance": 3900, "op_id": op()}).json()["plan"]["reserved"] == 600
    assert client.put("/api/plan", headers=h, json={"balance": 3900, "set_aside": 300}).json()["plan"]["reserved"] == 600
    assert client.put("/api/plan", headers=h, json={"balance": 3900, "set_aside": 300, "aside_extra": 0}).json()["plan"]["reserved"] == 300


# ---- 10, 12: changes after closing, double clicks, two phones

def test_10_historical_expense_corrects_the_day_and_its_reserve(client):
    h = make_user(client)
    first(client, h)
    client.post(f"/api/days/{iso()}/close", headers=h, json={"choice": "save"})
    tx = spend(client, h, 20)
    changed = plan(client, h)["day"]["changed"]["changed"]
    assert (changed["spent"], changed["surplus"]) == (80, 16)
    p = client.post(f"/api/days/{iso()}/close", headers=h, json={"choice": "save"}).json()
    assert (p["plan"]["savings_total"], p["day"]["today"]["start_plan"], p["day"]["changed"]) == (16, 96, None)
    client.delete(f"/api/transactions/{tx}", headers=h)
    assert client.post(f"/api/days/{iso()}/close", headers=h, json={"choice": "save"}).json()["plan"]["savings_total"] == 36
    spend(client, h, 50)
    p = client.post(f"/api/days/{iso()}/close", headers=h, json={"choice": "save"}).json()
    assert p["plan"]["savings_total"] == 0 and p["day"]["today"]["over"] == 14


def test_12_double_click_makes_one_reserve(client):
    h = make_user(client)
    first(client, h)
    for _ in range(3):
        p = client.post(f"/api/days/{iso()}/close", headers=h, json={"choice": "save"}).json()["plan"]
        assert p["savings_total"] == 36
    assert len(client.get("/api/reserves", headers=h).json()) == 1


def test_12a_two_phones_at_the_same_moment(client):
    h = make_user(client)
    first(client, h)
    plan(client, h)
    with ThreadPoolExecutor(6) as pool:
        answers = list(pool.map(lambda _: client.post(f"/api/days/{iso()}/close", headers=h, json={"choice": "save"}).status_code, range(6)))
    assert set(answers) == {200} and plan(client, h)["plan"]["savings_total"] == 36


def test_12b_interrupted_half_way_is_finished_later(client):
    h = make_user(client)
    first(client, h)
    plan(client, h)
    uid = user_id(client, h)
    # The server stopped after writing the day, before the reserve
    client.post(f"/api/days/{iso()}/close", headers=h, json={"choice": "save"})
    target = everything(client, "reserve_ops", uid)[0]["target"]
    db(client, "reserve_ops.delete_many", {"user_id": uid})
    db(client, "days.update_one", {"user_id": uid, "day": iso()}, {"$set": {"synced": False, "target": target}})
    for _ in range(2):
        assert plan(client, h)["plan"]["savings_total"] == 36
    # The same for a goal: the operation was written, the goal wasn't changed yet
    gid = client.post("/api/goals", headers=h, json={"name": "Auto", "target_amount": 900, "on_account": True}).json()["id"]
    db(client, "reserve_ops.insert_one", {"user_id": uid, "op_id": op(), "target": f"goal:{gid}", "cents": 500, "kind": "manual", "at": datetime.utcnow(), "applied": False})
    for _ in range(2):
        plan(client, h)
        assert client.get("/api/goals", headers=h).json()[0]["current_amount"] == 5


def test_same_form_sent_twice_adds_one_transaction(client):
    h = make_user(client)
    setup(client, h, 1000, days=10)
    key = op()
    assert spend(client, h, 30, op_id=key) == spend(client, h, 30, op_id=key)
    assert plan(client, h)["plan"]["current"] == 970


# ---- 11: accounts

def test_11_transfer_between_own_accounts(client):
    h = make_user(client)
    setup(client, h, 5000, days=10)
    add = lambda **b: client.post("/api/accounts", headers=h, json=b).json()["id"]  # noqa: E731
    savings = add(name="Oszczędnościowe", kind="savings", purpose="savings", balance=1000)
    cash = add(name="Gotówka", kind="cash", purpose="spend", balance=200)
    add(name="Inne", kind="other", purpose="excluded", balance=7777)
    before = plan(client, h)["plan"]
    assert (before["total"], before["spendable"], before["per_day"]) == (6200, 5200, 520)
    key = op()
    for _ in range(2):
        assert client.post("/api/transfers", headers=h, json={"amount": 500, "to_account": savings, "op_id": key}).status_code == 200
    after = plan(client, h)["plan"]
    assert (after["total"], after["current"], after["free"], after["spent_today"]) == (6200, 4500, 4700, 0)
    assert client.get("/api/transactions", headers=h).json() == []
    spend(client, h, 50, account_id=cash)
    p = plan(client, h)["plan"]
    assert (p["current"], p["total"], p["spent_today"]) == (4500, 6150, 50)
    assert client.get("/api/progress", headers=h).json()["savings"]["transferred"] == 500
    moved = client.get("/api/transfers", headers=h).json()[0]["id"]
    client.delete(f"/api/transfers/{moved}", headers=h)
    assert plan(client, h)["plan"]["current"] == 5000
    assert client.post("/api/transfers", headers=h, json={"amount": 5, "to_account": "0" * 24, "op_id": op()}).status_code == 404


def test_other_people_s_accounts_are_closed(client):
    h, other = make_user(client), make_user(client)
    a = client.post("/api/accounts", headers=other, json={"name": "X", "balance": 1}).json()["id"]
    r = client.post("/api/reserves", headers=other, json={"name": "X"}).json()["id"]
    assert client.put(f"/api/accounts/{a}", headers=h, json={"balance": 5}).status_code == 404
    assert client.delete(f"/api/accounts/{a}", headers=h).status_code == 404
    assert client.post(f"/api/reserves/{r}/move", headers=h, json={"amount": 5, "op_id": op()}).status_code == 404
    assert client.post("/api/transactions", headers=h, json={"amount": 5, "type": "expense", "category": "Zakupy", "date": noon(), "account_id": a}).status_code == 404


# ---- 13: without Pro

def test_13_losing_pro_deletes_nothing(client):
    h = make_user(client, pro=True)
    bill(client, h, 400)
    rid = client.post("/api/reserves", headers=h, json={"name": "Podatek", "kind": "income_tax", "rule": {"type": "percent", "value": 19}}).json()["id"]
    client.post(f"/api/reserves/{rid}/move", headers=h, json={"amount": 600, "op_id": op()})
    client.put("/api/surplus-rule", headers=h, json={"mode": "saving"})
    before = setup(client, h, 3000, days=10, set_aside=200)
    db(client, "users.update_one", {"_id": server.ObjectId(user_id(client, h))}, {"$set": {"is_pro": False, "trial_until": datetime.utcnow() - timedelta(days=1)}})
    after = plan(client, h)
    assert after["plan"]["free"] == before["free"] == 1800
    assert after["plan"]["business_total"] == 600 and after["plan"]["reserved"] == 200
    # Automatic division waits, doing it by hand still works
    assert client.post(f"/api/days/{iso()}/close", headers=h, json={"choice": "auto"}).json()["plan"]["savings_total"] == 0
    assert client.post(f"/api/days/{iso()}/close", headers=h, json={"choice": "save"}).json()["plan"]["savings_total"] == 180
    assert client.post(f"/api/days/{iso()}/close", headers=h, json={"choice": "split", "percent": 70}).status_code == 403
    assert client.put("/api/surplus-rule", headers=h, json={"mode": "saving"}).status_code == 403
    assert client.post("/api/simulate", headers=h, json={"amount": 10}).status_code == 403


# ---- 18: calendar

def test_18_calendar_edges():
    nxt = insights.next_occurrence
    assert nxt(date(2027, 1, 31), "monthly", 31) == date(2027, 2, 28)
    assert nxt(date(2028, 1, 31), "monthly", 31) == date(2028, 2, 29)
    assert nxt(date(2028, 2, 29), "monthly", 31) == date(2028, 3, 31)
    assert nxt(date(2027, 12, 31), "monthly", 31) == date(2028, 1, 31)
    assert nxt(date(2028, 2, 29), "yearly", 29) == date(2029, 2, 28)
    assert nxt(date(2027, 12, 25), "semimonthly:10,25", None) == date(2028, 1, 10)
    assert nxt(date(2027, 2, 15), "semimonthly:15,31", None) == date(2027, 2, 28)


def test_18b_time_zones():
    base = {"balance": 1000, "balance_at": datetime(2027, 3, 27, 12), "balance_day": "2027-03-27", "set_aside": 0, "payday": "2027-03-31"}
    user = {"timezone": "Europe/Warsaw"}
    # Summer time starts on 28 March: the same hour in UTC is another hour on the wall
    assert server.local_time(datetime(2027, 3, 27, 22, 30), user, 0) == datetime(2027, 3, 27, 23, 30)
    assert server.local_time(datetime(2027, 3, 28, 22, 30), user, 0) == datetime(2027, 3, 29, 0, 30)
    assert server.local_time(datetime(2027, 1, 1, 3), {"timezone": "America/New_York"}, 0).date() == date(2026, 12, 31)
    assert server.local_time(datetime(2027, 1, 1, 3), {}, -300).date() == date(2026, 12, 31)
    assert spending.build_plan(base, [], [], date(2027, 3, 28))["days_left"] == 3


def test_18c_travel_does_not_move_an_expense_to_another_day(client):
    h = make_user(client)
    setup(client, h, 1000, days=10)
    late = datetime.combine(TODAY(), datetime.min.time()).isoformat() + "Z"
    r = client.post("/api/transactions", headers=h, json={"amount": 40, "type": "expense", "category": "Zakupy", "date": late, "local_day": iso()})
    assert r.json()["local_day"] == iso()
    client.get("/api/plan?v=2&tz=America/Los_Angeles", headers=h)
    days = [t["local_day"] for t in client.get("/api/transactions", headers=h).json()]
    assert days == [iso()]
    r = client.post("/api/transactions", headers=h, json={"amount": 40, "type": "expense", "category": "Zakupy", "date": noon(), "local_day": iso(-9)})
    assert r.json()["local_day"] is None


# ---- 19: business

def business_user(client):
    h = make_user(client, pro=True)
    setup(client, h, 1000, days=10)
    ids = {}
    for name, rule in (("VAT", {"type": "percent", "value": 23}), ("Podatek", {"type": "percent", "value": 12.5}), ("ZUS", {"type": "fixed", "value": 300})):
        r = client.post("/api/reserves", headers=h, json={"name": name, "rule": rule})
        assert r.status_code == 200, r.text
        ids[name] = r.json()["id"]
    return h, ids


def test_19_business_income_divided_by_own_rules(client):
    h, ids = business_user(client)
    assert client.post("/api/reserves", headers=h, json={"name": "Za dużo", "rule": {"type": "percent", "value": 64.6}}).status_code == 400
    assert client.post("/api/reserves", headers=h, json={"name": "x", "rule": {"type": "percent", "value": 101}}).status_code == 422
    tx = client.post("/api/transactions", headers=h, json={"amount": 999.99, "type": "income", "category": "Inne przychody", "date": noon(), "business": True}).json()["id"]
    p = plan(client, h)["plan"]
    assert (p["current"], p["undivided"], p["free"]) == (1999.99, 999.99, 1000)  # not private before it is divided
    d = client.get(f"/api/income/{tx}/division", headers=h).json()
    parts = {x["name"]: x["amount"] for x in d["parts"]}
    assert parts == {"ZUS": 300, "VAT": 229.99, "Podatek": 124.99} and d["left"] == 345.01
    body = {"parts": [{"reserve_id": x["reserve_id"], "amount": x["amount"]} for x in d["parts"]]}
    for _ in range(2):
        p = client.post(f"/api/income/{tx}/division", headers=h, json=body).json()["plan"]
        assert (p["undivided"], p["business_total"], p["free"]) == (0, 654.98, 1345.01)
    # Paying the tax takes the balance and the reserve, not the money for living
    key = op()
    for _ in range(2):
        p = client.post(f"/api/reserves/{ids['VAT']}/pay", headers=h, json={"amount": 229.99, "op_id": key}).json()["plan"]
        assert (p["current"], p["business_total"], p["free"], p["spent_today"]) == (1770, 424.99, 1345.01, 0)
    # The income was smaller: it has to be divided again, and deleting it takes its parts away
    client.put(f"/api/transactions/{tx}", headers=h, json={"amount": 500})
    assert client.get(f"/api/income/{tx}/division", headers=h).json()["divided"] is False


def test_19b_too_much_or_twice_the_same_reserve(client):
    h, ids = business_user(client)
    tx = client.post("/api/transactions", headers=h, json={"amount": 100, "type": "income", "category": "Inne przychody", "date": noon(), "business": True}).json()["id"]
    d = client.get(f"/api/income/{tx}/division", headers=h).json()
    assert d["left"] == 0 and next(x for x in d["parts"] if x["name"] == "ZUS") | {"reserve_id": ""} == {"reserve_id": "", "name": "ZUS", "amount": 100, "cut": True}
    url = f"/api/income/{tx}/division"
    assert client.post(url, headers=h, json={"parts": [{"reserve_id": ids["ZUS"], "amount": 100.01}]}).status_code == 400
    assert client.post(url, headers=h, json={"parts": [{"reserve_id": ids["ZUS"], "amount": 10}] * 2}).status_code == 400
    client.post(url, headers=h, json={"parts": [{"reserve_id": ids["ZUS"], "amount": 60}]})
    client.delete(f"/api/transactions/{tx}", headers=h)
    assert plan(client, h)["plan"]["business_total"] == 0


# ---- simulation, reports, currency, account data

def test_simulation_uses_the_same_calculation(client):
    h = make_user(client, pro=True)
    bill(client, h, 1188)
    setup(client, h, 2640, set_aside=300)
    s = client.post("/api/simulate", headers=h, json={"amount": 499}).json()
    assert s["without"]["per_day"] == 96 and s["with"]["per_day"] == 54.41 and s["verdict"] == "tight"
    assert client.post("/api/simulate", headers=h, json={"amount": 60}).json()["verdict"] == "fits"
    saving = client.post("/api/simulate", headers=h, json={"amount": 1352}).json()
    assert (saving["verdict"], saving["from_savings"], saving["missing"]) == ("tight", 200, 0)
    short = client.post("/api/simulate", headers=h, json={"amount": 1500}).json()
    assert (short["verdict"], short["from_savings"], short["missing"]) == ("short", 300, 48)
    assert plan(client, h)["plan"]["current"] == 2640  # nothing was saved


def test_currency_is_closed_once_there_are_amounts(client):
    h = make_user(client)
    assert client.put("/api/auth/preferences", headers=h, json={"currency": "EUR"}).status_code == 200
    spend(client, h, 5)
    assert client.put("/api/auth/preferences", headers=h, json={"currency": "PLN"}).status_code == 409
    assert client.put("/api/auth/preferences", headers=h, json={"currency": "EUR"}).status_code == 200


def test_simulation_on_a_closed_day_starts_from_tomorrow(client):
    h = make_user(client, pro=True)
    first(client, h)
    client.post(f"/api/days/{iso()}/close", headers=h, json={"choice": "split"})
    s = client.post("/api/simulate", headers=h, json={"amount": 499}).json()
    assert (s["without"]["per_day"], s["with"]["per_day"]) == (97.63, 52.27)


def test_bills_added_during_setup_are_no_correction(client):
    h = make_user(client)
    setup(client, h, 2640)
    bill(client, h, 1200)
    d = plan(client, h)["day"]["today"]
    assert d["start_plan"] == d["plan"] == 120
    spend(client, h, 10)
    bill(client, h, 120, name="Inny")
    d = plan(client, h)["day"]["today"]
    assert (d["start_plan"], d["plan"]) == (120, 110)


def test_weekly_report(client):
    h = make_user(client)
    first(client, h)
    client.post(f"/api/days/{iso()}/close", headers=h, json={"choice": "save"})
    r = client.get("/api/reports/weekly?back=0", headers=h).json()
    assert (r["expenses"], r["confirmed_days"], r["against_plan"], r["put_aside"]) == (60, 1, 36, 36)


def test_new_data_goes_with_the_account(client):
    for name in ("accounts", "transfers", "balance_history", "reserves", "reserve_ops", "days"):
        assert name in server.USER_DATA_COLLECTIONS
