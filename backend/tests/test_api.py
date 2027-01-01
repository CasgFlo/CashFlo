"""End-to-end tests of the API against a real MongoDB (runs in GitHub Actions).

Needs MONGO_URL; skipped when it isn't set. Uses a throwaway database.
"""

import os
import sys
import uuid
from datetime import datetime, timedelta

import pytest

if not os.environ.get("MONGO_URL"):
    pytest.skip("MONGO_URL not set", allow_module_level=True)

os.environ["DB_NAME"] = f"cashflo_test_{uuid.uuid4().hex[:8]}"
os.environ.setdefault("JWT_SECRET_KEY", "test-secret-key")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi.testclient import TestClient  # noqa: E402

import server  # noqa: E402


@pytest.fixture(scope="module")
def client():
    with TestClient(server.app) as c:
        yield c
        c.portal.call(server.client.drop_database, os.environ["DB_NAME"])


def make_user(client, pro=False):
    email = f"test-{uuid.uuid4().hex[:8]}@example.com"
    r = client.post("/api/auth/register", json={"email": email, "password": "haslo123", "name": "Test"})
    assert r.status_code == 200, r.text
    token = r.json()["access_token"]
    # Without Pro means after the free first days
    change = {"is_pro": True} if pro else {"trial_until": datetime.utcnow() - timedelta(days=1)}
    client.portal.call(server.db.users.update_one, {"email": email}, {"$set": change})
    return {"Authorization": f"Bearer {token}"}


def noon(days_ago=0):
    d = datetime.utcnow() - timedelta(days=days_ago)
    return datetime(d.year, d.month, d.day, 12).isoformat() + "Z"


MBANK = (
    "#Data operacji;#Opis operacji;#Rachunek;#Kategoria;#Kwota;\n"
    "{d1};\"BIEDRONKA WARSZAWA\";\"eKonto\";\"Żywność i chemia domowa\";\"-45,99 PLN\";\n"
    "{d2};\"WYNAGRODZENIE ACME\";\"eKonto\";\"Wpływy\";\"5 200,00 PLN\";\n"
    "{d3};\"NETFLIX.COM\";\"eKonto\";\"Multimedia\";\"-43,00 PLN\";\n"
)


def mbank_file():
    today = datetime.utcnow().date()
    text = MBANK.format(d1=today - timedelta(days=1), d2=today - timedelta(days=2), d3=today - timedelta(days=3))
    return {"file": ("historia.csv", text.encode("cp1250"), "text/csv")}


def test_health(client):
    assert client.get("/api/health").json() == {"status": "ok"}


def test_repeat_monthly_creates_a_recurring_payment(client):
    h = make_user(client)
    r = client.post("/api/transactions", headers=h, json={
        "amount": 1800, "type": "expense", "category": "Dom i Rachunki", "description": "Czynsz",
        "date": noon(), "is_recurring": True, "recurring_day": datetime.utcnow().day,
    })
    assert r.status_code == 200, r.text
    assert r.json()["recurring_id"] and r.json()["is_recurring"] is True
    data = client.get("/api/recurring", headers=h).json()
    assert len(data["items"]) == 1
    item = data["items"][0]
    assert item["name"] == "Czynsz" and item["frequency"] == "monthly"
    assert item["next_date"][:10] > noon()[:10]  # next month, not today again
    # Only one transaction so far
    assert len(client.get("/api/transactions", headers=h).json()) == 1


def test_repeated_transaction_can_be_a_subscription(client):
    h = make_user(client, pro=True)
    base = {"type": "expense", "date": noon(), "is_recurring": True, "recurring_day": datetime.utcnow().day}
    # Known service: marked as a subscription without asking
    client.post("/api/transactions", headers=h, json={**base, "amount": 43, "category": "Rozrywka", "description": "Netflix"})
    # The user's own choice wins
    client.post("/api/transactions", headers=h, json={**base, "amount": 120, "category": "Zdrowie",
                                                      "description": "Siłownia", "is_subscription": True})
    client.post("/api/transactions", headers=h, json={**base, "amount": 60, "category": "Dom i Rachunki",
                                                      "description": "Spotify rodzinne", "is_subscription": False})
    client.post("/api/transactions", headers=h, json={**base, "amount": 1800, "category": "Dom i Rachunki", "description": "Czynsz"})
    data = client.get("/api/recurring", headers=h).json()
    subs = {i["name"]: i["is_subscription"] for i in data["items"]}
    assert subs == {"Netflix": True, "Siłownia": True, "Spotify rodzinne": False, "Czynsz": False}
    assert data["summary"]["subscriptions_monthly"] == 163
    assert data["summary"]["monthly_expenses"] == 2023 and data["summary"]["yearly_expenses"] == 24276


def test_due_payment_is_added_and_free_limit(client):
    h = make_user(client)
    r = client.post("/api/recurring", headers=h, json={
        "name": "Netflix", "amount": 49, "category": "Rozrywka", "next_date": noon(), "is_subscription": True,
    })
    assert r.status_code == 200, r.text
    txs = client.get("/api/transactions", headers=h).json()
    assert [(t["description"], t["amount"], t["is_recurring"]) for t in txs] == [("Netflix", 49, True)]
    # Calling again does not add it twice
    assert len(client.get("/api/transactions", headers=h).json()) == 1

    for name in ("Telefon", "Siłownia"):
        assert client.post("/api/recurring", headers=h, json={
            "name": name, "amount": 60, "category": "Inne", "next_date": noon(-10),
        }).status_code == 200
    r = client.post("/api/recurring", headers=h, json={"name": "Czwarta", "amount": 10, "category": "Inne", "next_date": noon(-5)})
    assert r.status_code == 403
    summary = client.get("/api/recurring", headers=h).json()
    assert summary["can_add"] is False and summary["limit"] == 3
    assert summary["summary"]["subscriptions_monthly"] == 49

    # Missed payments are caught up: a weekly payment started 3 weeks ago adds 4 payments
    pro = make_user(client, pro=True)
    client.post("/api/recurring", headers=pro, json={
        "name": "Lekcje", "amount": 20, "category": "Edukacja", "frequency": "weekly", "next_date": noon(21),
    })
    lessons = [t for t in client.get("/api/transactions", headers=pro).json() if t["description"] == "Lekcje"]
    assert len(lessons) == 4


def test_import_flow_duplicates_limit_and_undo(client):
    h = make_user(client)
    r = client.post("/api/import/preview", headers=h, files=mbank_file())
    assert r.status_code == 200, r.text
    preview = r.json()
    assert preview["source"] == "mBank"
    assert preview["summary"]["count"] == 3
    cats = {row["description"]: row["category"] for row in preview["rows"]}
    assert cats == {"Biedronka Warszawa": "Jedzenie i Picie", "Wynagrodzenie Acme": "Wypłata", "Netflix.com": "Rozrywka"}
    assert preview["can_commit"] is True

    netflix = next(row for row in preview["rows"] if row["description"] == "Netflix.com")
    r = client.post("/api/import/commit", headers=h, json={
        "session_id": preview["session_id"],
        "changes": {str(netflix["i"]): {"category": "Inne"}},
    })
    assert r.status_code == 200, r.text
    assert r.json()["imported"] == 3
    txs = client.get("/api/transactions", headers=h).json()
    assert len(txs) == 3 and all(t["imported"] for t in txs)
    assert next(t for t in txs if t["description"] == "Netflix.com")["category"] == "Inne"

    # Same file again: everything is already there, and the free import is used up
    again = client.post("/api/import/preview", headers=h, files=mbank_file()).json()
    assert again["summary"]["count"] == 0 and again["summary"]["duplicates_exact"] == 3
    assert again["can_commit"] is False
    r = client.post("/api/import/commit", headers=h, json={"session_id": again["session_id"]})
    assert r.status_code == 403

    history = client.get("/api/import/history", headers=h).json()
    assert history["imports_used"] == 1 and history["can_import"] is False
    r = client.delete(f"/api/import/{history['imports'][0]['id']}", headers=h)
    assert r.json()["removed"] == 3
    assert client.get("/api/transactions", headers=h).json() == []
    assert client.get("/api/import/history", headers=h).json()["can_import"] is True


def test_import_possible_duplicate_of_manual_entry_and_bad_files(client):
    h = make_user(client)
    yesterday = (datetime.utcnow() - timedelta(days=1)).date()
    client.post("/api/transactions", headers=h, json={
        "amount": 45.99, "type": "expense", "category": "Jedzenie i Picie", "description": "zakupy",
        "date": f"{yesterday.isoformat()}T10:00:00Z",
    })
    preview = client.post("/api/import/preview", headers=h, files=mbank_file()).json()
    marks = {row["description"]: row["duplicate"] for row in preview["rows"]}
    assert marks["Biedronka Warszawa"] == "possible"

    r = client.post("/api/import/preview", headers=h, files={"file": ("a.pdf", b"%PDF-1.4 xxx", "application/pdf")})
    assert r.status_code == 400 and r.json()["detail"] == "Import error: pdf"


def test_import_remap_columns(client):
    h = make_user(client)
    text = "a;b;c\nx;2026-09-01;12,50\ny;2026-09-02;7,00\n"
    preview = client.post("/api/import/preview", headers=h, files={"file": ("d.csv", text.encode(), "text/csv")}).json()
    r = client.post("/api/import/remap", headers=h, json={
        "session_id": preview["session_id"],
        "mapping": {"date": 1, "amount": 2, "description": [0], "first_row_is_header": True},
    })
    assert r.status_code == 200, r.text
    assert r.json()["summary"]["count"] == 2


def test_suggestions_report_budget_export(client):
    h = make_user(client, pro=True)
    today = datetime.utcnow().date()
    for months_back in (0, 1, 2):
        month = today.month - months_back
        year = today.year
        while month < 1:
            month += 12
            year -= 1
        client.post("/api/transactions", headers=h, json={
            "amount": 43, "type": "expense", "category": "Rozrywka", "description": "NETFLIX.COM",
            "date": f"{year}-{month:02d}-01T12:00:00Z",
        })
    found = client.get("/api/recurring/suggestions", headers=h).json()["suggestions"]
    assert [s["name"] for s in found] == ["Netflix"]
    s = found[0]
    r = client.post("/api/recurring", headers=h, json={
        "name": s["name"], "amount": s["amount"], "category": s["category"], "frequency": s["frequency"],
        "next_date": s["next_date"] + "T12:00:00Z", "is_subscription": True,
        "suggestion_key": s["key"], "link_transaction_ids": s["transaction_ids"],
    })
    assert r.status_code == 200, r.text
    assert client.get("/api/recurring/suggestions", headers=h).json()["suggestions"] == []

    # Budget with a category limit (Pro)
    r = client.post("/api/budget", headers=h, json={"monthly_limit": 3000, "category_limits": {"Rozrywka": 100}})
    assert r.status_code == 200, r.text
    assert r.json()["category_limits"] == {"Rozrywka": 100} and "Rozrywka" in r.json()["category_spending"]

    report = client.get(f"/api/reports/monthly?year={today.year}&month={today.month}", headers=h).json()
    assert report["locked"] is False and report["month"] == today.month
    assert report["subscriptions_monthly"] == 43

    link = client.post("/api/export/link", headers=h).json()["url"]
    path = link[link.index("/api/"):]
    r = client.get(path)
    assert r.status_code == 200 and r.content[:2] == b"PK"
    assert "attachment" in r.headers["content-disposition"]
    assert client.get("/api/export/download?token=not-a-real-token").status_code == 401


def test_free_plan_gates(client):
    h = make_user(client)
    assert client.post("/api/export/link", headers=h).status_code == 403
    r = client.post("/api/budget", headers=h, json={"monthly_limit": 2000, "category_limits": {"Rozrywka": 100}})
    assert r.status_code == 403
    r = client.post("/api/budget", headers=h, json={"monthly_limit": 2000, "category_limits": {}})
    assert r.status_code == 200 and r.json()["category_limits_active"] is False
    for days_ago, amount in ((1, 100), (2, 50)):
        client.post("/api/transactions", headers=h, json={
            "amount": amount, "type": "expense", "category": "Zakupy", "description": "x", "date": noon(days_ago),
        })
    today = datetime.utcnow().date()
    report = client.get(f"/api/reports/monthly?year={today.year}&month={today.month}", headers=h).json()
    assert report["locked"] is True and len(report["insights"]) <= 1


def test_beta_period_gives_everyone_pro(client, monkeypatch):
    h = make_user(client)
    today = datetime.utcnow().date()
    monkeypatch.setattr(server, "BETA_PRO_UNTIL", today)  # the last day still counts
    me = client.get("/api/auth/me", headers=h).json()
    assert me["is_pro"] is True and me["pro_source"] == "beta" and me["beta_pro_until"] == today.isoformat()
    assert client.post("/api/export/link", headers=h).status_code == 200

    monkeypatch.setattr(server, "BETA_PRO_UNTIL", today - timedelta(days=1))
    me = client.get("/api/auth/me", headers=h).json()
    assert me["is_pro"] is False and me["pro_source"] is None and me["beta_pro_until"] is None
    assert client.post("/api/export/link", headers=h).status_code == 403


def test_read_date_setting(monkeypatch):
    monkeypatch.setenv("SOME_DAY", "2026-12-31")
    assert server.read_date_setting("SOME_DAY").isoformat() == "2026-12-31"
    monkeypatch.setenv("SOME_DAY", "31.12.2026")
    assert server.read_date_setting("SOME_DAY") is None
    monkeypatch.delenv("SOME_DAY")
    assert server.read_date_setting("SOME_DAY") is None


def test_deletion_page_on_the_site_can_call_the_api(client):
    r = client.options("/api/auth/delete-account", headers={
        "Origin": "https://cashflo.cash",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,content-type",
    })
    assert r.status_code == 200
    assert r.headers["access-control-allow-origin"] in ("*", "https://cashflo.cash")


def test_stats_and_account_deletion_remove_everything(client):
    h = make_user(client)
    client.post("/api/transactions", headers=h, json={"amount": 5000, "type": "income", "category": "Wypłata", "date": noon()})
    client.post("/api/transactions", headers=h, json={"amount": 120.5, "type": "expense", "category": "Zakupy", "date": noon()})
    stats = client.get("/api/transactions/stats/monthly", headers=h).json()
    assert stats["total_income"] == 5000 and stats["total_expenses"] == 120.5
    assert stats["balance"] == 4879.5 and stats["expenses_by_category"] == {"Zakupy": 120.5}

    client.post("/api/recurring", headers=h, json={"name": "Abonament", "amount": 50, "category": "Inne", "next_date": noon(-3)})
    client.post("/api/import/preview", headers=h, files=mbank_file())
    me = client.get("/api/auth/me", headers=h).json()
    r = client.post("/api/auth/delete-account", headers=h, json={"password": "haslo123"})
    assert r.status_code == 200
    for name in server.USER_DATA_COLLECTIONS:
        assert client.portal.call(server.db[name].count_documents, {"user_id": me["id"]}) == 0


def test_tally_waitlist_webhook_sends_one_thank_you(client, monkeypatch):
    import base64
    import hashlib
    import hmac
    import json

    sent = []
    monkeypatch.setattr(server, "TALLY_SIGNING_SECRET", "tally-test-secret")
    monkeypatch.setattr(server, "smtp_ready", lambda: True)
    monkeypatch.setattr(server, "send_email", lambda to, subject, body, reply_to=None: sent.append((to, subject)))

    payload = {
        "eventId": "evt-1",
        "eventType": "FORM_RESPONSE",
        "createdAt": "2026-10-15T00:00:00.000Z",
        "data": {
            "responseId": f"resp-{uuid.uuid4().hex[:6]}",
            "formId": "PdMV1d",
            "fields": [
                {"key": "question_1", "label": "Twój adres e-mail", "type": "INPUT_EMAIL", "value": "tester@example.com"},
                {"key": "question_2", "label": "Zgoda", "type": "CHECKBOXES", "value": ["ok"]},
            ],
        },
    }
    body = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode()
    signature = base64.b64encode(hmac.new(b"tally-test-secret", body, hashlib.sha256).digest()).decode()
    headers = {"Tally-Signature": signature, "Content-Type": "application/json"}

    assert client.post("/api/webhook/tally", content=body, headers={"Tally-Signature": "wrong"}).status_code == 401
    r = client.post("/api/webhook/tally", content=body, headers=headers)
    assert r.status_code == 200 and r.json()["status"] == "sent"
    assert sent == [("tester@example.com", "Jesteś na liście Cashflo")]
    # Tally retried the same delivery: no second e-mail
    r = client.post("/api/webhook/tally", content=body, headers=headers)
    assert r.json()["status"] == "already_sent" and len(sent) == 1


def test_coach_asks_about_subscriptions_and_counts_only_cancelled_ones(client):
    h = make_user(client, pro=True)
    r = client.post("/api/recurring", headers=h, json={
        "name": "Netflix", "amount": 43, "category": "Rozrywka", "frequency": "monthly",
        "next_date": noon(-10), "is_subscription": True,
    })
    assert r.status_code == 200, r.text

    overview = client.get("/api/coach", headers=h).json()
    assert [q["kind"] for q in overview["questions"]] == ["sub"]
    q = overview["questions"][0]
    assert q["yearly_amount"] == 516
    assert overview["savings"]["saved_yearly"] == 0

    # Nothing is counted until the user says it was cancelled
    r = client.post("/api/coach/answer", headers=h, json={"key": q["key"], "answer": "unused"})
    assert r.status_code == 200, r.text
    assert r.json()["savings"]["saved_yearly"] == 0 and r.json()["savings"]["potential_yearly"] == 516
    assert client.get("/api/coach", headers=h).json()["questions"] == []

    r = client.post("/api/coach/answer", headers=h, json={"key": q["key"], "answer": "cancelled"})
    assert r.json()["savings"]["saved_yearly"] == 516
    assert r.json()["savings"]["potential_yearly"] == 0

    # Made-up keys and answers are refused
    assert client.post("/api/coach/answer", headers=h, json={"key": "sub:nope", "answer": "uses"}).status_code == 404
    assert client.post("/api/coach/answer", headers=h, json={"key": q["key"], "answer": "banana"}).status_code == 400


def test_free_plan_sees_one_coach_question(client, monkeypatch):
    monkeypatch.setattr(server, "BETA_PRO_UNTIL", None)
    h = make_user(client)
    for name in ("Netflix", "Spotify"):
        client.post("/api/recurring", headers=h, json={
            "name": name, "amount": 30, "category": "Rozrywka", "frequency": "monthly",
            "next_date": noon(-10), "is_subscription": True,
        })
    overview = client.get("/api/coach", headers=h).json()
    assert len(overview["questions"]) == 1
    assert overview["locked_count"] == 1


def test_english_account_gets_english_categories_and_texts(client):
    email = f"test-{uuid.uuid4().hex[:8]}@example.com"
    r = client.post("/api/auth/register", json={
        "email": email, "password": "haslo123", "name": "Ann", "language": "en", "currency": "usd",
    })
    assert r.status_code == 200, r.text
    assert r.json()["user"]["language"] == "en" and r.json()["user"]["currency"] == "USD"
    h = {"Authorization": f"Bearer {r.json()['access_token']}"}
    names = {c["name"] for c in client.get("/api/categories", headers=h).json()}
    assert {"Food & Drinks", "Salary", "Other"} <= names and "Inne" not in names

    client.post("/api/recurring", headers=h, json={
        "name": "Netflix", "amount": 15.49, "category": "Entertainment", "frequency": "monthly",
        "next_date": noon(-10), "is_subscription": True,
    })
    q = client.get("/api/coach", headers=h).json()["questions"][0]
    assert q["title"] == "Netflix: $15 a month"

    # Changing the settings later
    r = client.put("/api/auth/preferences", headers=h, json={"language": "pl", "currency": "EUR"})
    assert r.status_code == 200 and r.json()["language"] == "pl" and r.json()["currency"] == "EUR"
    assert client.put("/api/auth/preferences", headers=h, json={"currency": "XYZ"}).status_code == 400


def test_old_accounts_stay_polish(client):
    h = make_user(client)
    me = client.get("/api/auth/me", headers=h).json()
    assert me["language"] == "pl" and me["currency"] == "PLN"


def test_store_purchase_turns_pro_on_and_off(client, monkeypatch):
    monkeypatch.setattr(server, "BETA_PRO_UNTIL", None)
    monkeypatch.setattr(server, "REVENUECAT_SECRET_KEY", "sk_test")
    monkeypatch.setattr(server, "REVENUECAT_WEBHOOK_AUTH", "Bearer hook-secret")
    h = make_user(client)
    user_id = client.get("/api/auth/me", headers=h).json()["id"]
    future = (datetime.utcnow() + timedelta(days=365)).strftime("%Y-%m-%dT%H:%M:%SZ")
    answer = {"subscriber": {
        "entitlements": {"pro": {"expires_date": future, "product_identifier": "cashflo_pro_yearly", "purchase_date": "2026-12-01T10:00:00Z"}},
        "subscriptions": {"cashflo_pro_yearly": {"store": "play_store"}},
    }}
    asked = []
    monkeypatch.setattr(server, "fetch_revenuecat_subscriber", lambda uid: asked.append(uid) or answer)

    me = client.post("/api/payments/store/sync", headers=h).json()
    assert asked == [user_id]
    assert me["is_pro"] is True and me["pro_source"] == "store" and me["pro_plan"] == "yearly"

    # The subscription ran out: RevenueCat's webhook turns Pro off
    answer["subscriber"]["entitlements"] = {}
    assert client.post("/api/webhook/revenuecat", json={"event": {"app_user_id": user_id}}).status_code == 401
    r = client.post("/api/webhook/revenuecat", headers={"Authorization": "Bearer hook-secret"},
                    json={"event": {"type": "EXPIRATION", "app_user_id": user_id}})
    assert r.status_code == 200
    assert client.get("/api/auth/me", headers=h).json()["is_pro"] is False


def test_plan_for_today(client):
    h = make_user(client)
    empty = client.get("/api/plan", headers=h).json()
    assert empty["configured"] is False and empty["plan"] is None
    assert client.put("/api/plan", headers=h, json={"balance": 1000}).status_code == 400  # no payday yet

    client.post("/api/transactions", headers=h, json={
        "amount": 300, "type": "expense", "category": "Zakupy", "date": noon(),
    })
    payday = (datetime.utcnow() + timedelta(days=10)).date()
    saved = client.put("/api/plan", headers=h, json={"balance": 1000, "payday": payday.isoformat()})
    assert saved.status_code == 200, saved.text
    # The earlier expense is already in the balance
    assert saved.json()["plan"]["left_today"] == 100

    client.post("/api/transactions", headers=h, json={
        "amount": 40, "type": "expense", "category": "Zakupy", "date": noon(),
    })
    client.post("/api/recurring", headers=h, json={
        "name": "Telefon", "amount": 200, "category": "Dom i Rachunki", "next_date": noon(-3),
    })
    plan = client.get("/api/plan", headers=h).json()["plan"]
    assert (plan["current"], plan["bills_total"], plan["per_day"], plan["left_today"]) == (960, 200, 80, 40)


def test_plan_takes_payday_from_regular_income(client):
    h = make_user(client)
    client.post("/api/recurring", headers=h, json={
        "name": "Pensja", "amount": 5000, "type": "income", "category": "Wypłata", "next_date": noon(-5),
    })
    assert client.get("/api/plan", headers=h).json()["settings"]["payday_from"] == "Pensja"
    body = client.put("/api/plan?offset=0", headers=h, json={"balance": 1500, "set_aside": 500}).json()
    assert (body["plan"]["days_left"], body["plan"]["left_today"]) == (5, 200)


def test_budget_plan_entitlement(client):
    for pro in (False, True):
        h = make_user(client, pro=pro)
        assert client.post("/api/budget", headers=h, json={"monthly_limit": 3000}).status_code == 200
        plan = client.get("/api/budget", headers=h).json()["plan"]
        if pro:
            assert plan["left"] == 300000
        else:
            assert plan is None


def test_import_expires_before_ttl_sweep(client):
    h = make_user(client)
    sid = client.post("/api/import/preview", headers=h, files=mbank_file()).json()["session_id"]
    client.portal.call(server.db.import_sessions.update_one, {"_id": server.ObjectId(sid)},
                       {"$set": {"created_at": datetime.utcnow() - timedelta(hours=3)}})
    assert client.post("/api/import/commit", headers=h, json={"session_id": sid}).status_code == 404


def test_import_currency_changed(client):
    h = make_user(client)
    sid = client.post("/api/import/preview", headers=h, files=mbank_file()).json()["session_id"]
    client.put("/api/auth/preferences", headers=h, json={"currency": "EUR"})
    assert client.post("/api/import/commit", headers=h, json={"session_id": sid}).status_code == 409


def test_delete_clears_user_budget_and_import_preview(client):
    h = make_user(client)
    uid = client.get("/api/auth/me", headers=h).json()["id"]
    assert client.post("/api/budget", headers=h, json={"monthly_limit": 1500}).status_code == 200
    assert client.post("/api/import/preview", headers=h, files=mbank_file()).status_code == 200
    assert client.post("/api/auth/delete-account", headers=h, json={"password": "haslo123"}).json()["status"] == "deleted"
    for name in server.USER_DATA_COLLECTIONS:
        assert client.portal.call(server.db[name].count_documents, {"user_id": uid}) == 0
    assert client.portal.call(server.db.users.find_one, {"_id": server.ObjectId(uid)}) is None


def test_password_reset_flow(client, monkeypatch):
    import re
    h = make_user(client)
    email = client.get("/api/auth/me", headers=h).json()["email"]
    mail = []
    monkeypatch.setattr(server, "smtp_ready", lambda: True)
    monkeypatch.setattr(server, "send_email", lambda address, subject, body: mail.append(body))
    assert client.post("/api/auth/forgot-password", json={"email": email}).status_code == 200
    code = re.search(r"\b\d{6}\b", mail[0]).group()
    payload = {"email": email, "code": code, "new_password": "updated-password-75"}
    assert client.post("/api/auth/reset-password", json=payload).status_code == 200
    assert client.post("/api/auth/reset-password", json=payload).status_code == 400
    assert client.post("/api/auth/login", json={"email": email, "password": payload["new_password"]}).status_code == 200


def test_daily_plan_reserves_remaining_weekly_bills_once(client, monkeypatch):
    monkeypatch.setattr(server, "budget_today", lambda: datetime(2026, 12, 14).date())
    h = make_user(client, pro=True)
    assert client.post("/api/budget", headers=h, json={"monthly_limit": 4500}).status_code == 200
    for name, kind, day in [("Bus", "expense", 14), ("Income", "income", 15)]:
        result = client.post("/api/recurring", headers=h, json={
            "name": name, "type": kind, "category": "Inne", "amount": 20.25,
            "frequency": "weekly", "next_date": f"2026-12-{day}T12:00:00Z",
        })
        assert result.status_code == 200, result.text
    for _ in range(2):
        data = client.get("/api/budget", headers=h).json()
        assert data["current_month_spending"] == 20.25
        assert data["plan"]["count"] == 2
        assert data["plan"]["reserved"] == 4050
        assert data["plan"]["left"] == 443925


def test_amount_for_today_stays_within_the_budget(client):
    h = make_user(client)
    in_ten_days = (datetime.utcnow() + timedelta(days=10)).date().isoformat()
    client.put("/api/plan", headers=h, json={"balance": 100000, "payday": in_ten_days})
    assert client.get("/api/plan", headers=h).json()["plan"]["budget"] is None
    client.post("/api/budget", headers=h, json={"monthly_limit": 310})
    plan = client.get("/api/plan", headers=h).json()["plan"]
    assert plan["budget"]["limits_today"] is True
    assert plan["left_today"] <= 310 < plan["budget"]["by_balance"]


def test_advisor_steps_questions_and_limits(client):
    h = make_user(client)
    first = client.get("/api/advisor", headers=h).json()
    assert [c["key"] for c in first["checks"]] == ["surplus", "cushion", "fixed", "budget"]
    assert [s["key"] for s in first["steps"]] == ["import"]
    assert first["questions_left"] == 5

    assert client.post("/api/advisor/dismiss", headers=h, json={"key": "import"}).status_code == 200
    assert client.get("/api/advisor", headers=h).json()["steps"] == []

    # A question that can't be answered is free; the sixth answered one needs Pro
    assert client.post("/api/advisor/ask", headers=h, json={"question": "Jaka pogoda?"}).json()["questions_left"] == 5
    buying = client.post("/api/advisor/ask", headers=h, json={"question": "Czy stać mnie na 400 zł?"}).json()
    assert (buying["intent"], buying["action"]["to"], buying["questions_left"]) == ("pro", "/pro/upgrade", 5)
    for left in (4, 3, 2, 1, 0):
        assert client.post("/api/advisor/ask", headers=h, json={"question": "Ile kosztują subskrypcje?"}).json()["questions_left"] == left
    assert client.post("/api/advisor/ask", headers=h, json={"question": "Ile kosztują subskrypcje?"}).status_code == 403


def test_advisor_suggests_cancelling_an_unused_subscription(client):
    h = make_user(client, pro=True)
    next_week = (datetime.utcnow() + timedelta(days=7)).isoformat() + "Z"
    client.post("/api/transactions", headers=h, json={"amount": 10, "type": "expense", "category": "Inne", "date": datetime.utcnow().isoformat() + "Z"})
    sub = client.post("/api/recurring", headers=h, json={
        "name": "HBO Max", "amount": 30, "category": "Rozrywka", "next_date": next_week, "is_subscription": True}).json()
    key = f"sub:{sub['id']}"
    client.post("/api/coach/answer", headers=h, json={"key": key, "answer": "unused"})
    step = client.get("/api/advisor", headers=h).json()["steps"][0]
    assert (step["key"], step["yearly"]) == (f"cancel:{key}", 360)
    client.post("/api/coach/answer", headers=h, json={"key": step["action"]["key"], "answer": step["action"]["answer"]})
    assert all(not s["key"].startswith("cancel:") for s in client.get("/api/advisor", headers=h).json()["steps"])
    assert client.post("/api/advisor/ask", headers=h, json={"question": "Ile kosztują subskrypcje?"}).json()["questions_left"] is None


def test_trend_covers_the_asked_months(client):
    h = make_user(client)
    for day, kind, amount in (("2026-09-30", "expense", 10), ("2026-10-02", "expense", 40), ("2026-10-05", "income", 100), ("2026-12-01", "expense", 7)):
        client.post("/api/transactions", headers=h, json={"amount": amount, "type": kind, "category": "Inne", "date": f"{day}T12:00:00Z"})
    rows = client.get("/api/transactions/stats/trend?year=2026&month=12&months=3", headers=h).json()
    assert [(r["month"], r["income"], r["expenses"]) for r in rows] == [(10, 100, 40), (11, 0, 0), (12, 0, 7)]


def test_guessing_a_password_is_stopped(client):
    email = f"test-{uuid.uuid4().hex[:8]}@example.com"
    account = {"email": email, "password": "haslo123"}
    client.post("/api/auth/register", json={**account, "name": "Test"})
    wrong = {"email": email.upper(), "password": "zgadywane"}
    assert [client.post("/api/auth/login", json=wrong).status_code for _ in range(10)] == [401] * 10
    assert client.post("/api/auth/login", json=wrong).status_code == 429
    assert client.post("/api/auth/login", json=account).status_code == 429
    # Other people are not affected, and it ends on its own
    make_user(client)
    client.portal.call(server.db.rate_limits.update_many, {}, {"$set": {"until": datetime.utcnow() - timedelta(minutes=1)}})
    assert client.post("/api/auth/login", json=account).status_code == 200


def test_one_address_cannot_open_accounts_without_end(client):
    def register():
        body = {"email": f"test-{uuid.uuid4().hex[:8]}@example.com", "password": "haslo123", "name": "Test"}
        # A made-up X-Forwarded-For doesn't help
        headers = {"X-Real-IP": "203.0.113.7", "X-Forwarded-For": uuid.uuid4().hex}
        return client.post("/api/auth/register", json=body, headers=headers).status_code
    assert [register() for _ in range(21)] == [200] * 20 + [429]


def test_export_link_is_not_a_login(client):
    h = make_user(client, pro=True)
    url = client.post("/api/export/link", headers=h).json()["url"]
    token = url.split("token=")[1]
    assert client.get("/api/export/download", params={"token": token}).status_code == 200
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401


def test_short_new_password_and_hidden_docs(client):
    body = {"email": "krotkie@example.com", "password": "haslo12", "name": "Test"}
    assert client.post("/api/auth/register", json=body).status_code == 422
    assert client.get("/openapi.json").status_code == 404
    r = client.get("/api/health")
    assert r.headers["cache-control"] == "no-store" and "strict-transport-security" in r.headers


def test_users_cannot_reach_each_others_data(client):
    mine, other = make_user(client, pro=True), make_user(client, pro=True)
    tx = client.post("/api/transactions", headers=mine, json={"amount": 10, "type": "expense", "category": "Inne", "date": noon()}).json()
    goal = client.post("/api/goals", headers=mine, json={"name": "Rower", "target_amount": 100}).json()
    for path in (f"/api/transactions/{tx['id']}", f"/api/goals/{goal['id']}"):
        assert client.delete(path, headers=other).status_code == 404
    assert client.get(f"/api/transactions/{tx['id']}", headers=other).status_code == 404
    assert client.get("/api/admin/users", headers=other).status_code == 403
    assert client.get(f"/api/transactions/{tx['id']}", headers=mine).status_code == 200


def test_new_account_has_ten_days_of_pro_then_the_free_plan(client, monkeypatch):
    monkeypatch.setattr(server, "BETA_PRO_UNTIL", None)
    email = f"test-{uuid.uuid4().hex[:8]}@example.com"
    r = client.post("/api/auth/register", json={"email": email, "password": "haslo123", "name": "Test"}).json()
    h = {"Authorization": f"Bearer {r['access_token']}"}
    me = client.get("/api/auth/me", headers=h).json()
    assert (me["is_pro"], me["pro_source"]) == (True, "trial")
    left = datetime.fromisoformat(me["trial_until"].replace("Z", "")) - datetime.utcnow()
    assert timedelta(days=9, hours=23) < left <= timedelta(days=10)
    goals = [client.post("/api/goals", headers=h, json={"name": n, "target_amount": 100}).status_code for n in ("A", "B")]
    assert goals == [200, 200]

    # After the trial: nothing is deleted, but the free limits apply
    client.portal.call(server.db.users.update_one, {"email": email}, {"$set": {"trial_until": datetime.utcnow() - timedelta(minutes=1)}})
    me = client.get("/api/auth/me", headers=h).json()
    assert (me["is_pro"], me["pro_source"]) == (False, None) and me["trial_until"]
    assert len(client.get("/api/goals", headers=h).json()) == 2
    assert client.post("/api/goals", headers=h, json={"name": "C", "target_amount": 100}).status_code == 403
    assert client.post("/api/export/link", headers=h).status_code == 403

    # Paying brings Pro back
    client.portal.call(server.db.users.update_one, {"email": email}, {"$set": {"store_pro_until": datetime.utcnow() + timedelta(days=30)}})
    assert client.get("/api/auth/me", headers=h).json()["pro_source"] == "store"


def test_trial_starts_after_the_test_period(monkeypatch):
    now = datetime.utcnow()
    monkeypatch.setattr(server, "BETA_PRO_UNTIL", now.date() + timedelta(days=3))
    assert server.trial_end(now).date() == now.date() + timedelta(days=14)
    monkeypatch.setattr(server, "BETA_PRO_UNTIL", now.date() - timedelta(days=3))
    assert server.trial_end(now) == now + timedelta(days=10)


def new_account(client):
    email = f"test-{uuid.uuid4().hex[:8]}@example.com"
    r = client.post("/api/auth/register", json={"email": email, "password": "haslo123", "name": "Test"}).json()
    return {"Authorization": f"Bearer {r['access_token']}"}, r["user"]["id"]


def change_user(client, user_id, **fields):
    client.portal.call(server.db.users.update_one, {"_id": server.ObjectId(user_id)}, {"$set": fields})


def events_of(client, user_id):
    async def read():
        return await server.db.events.find({"user_id": user_id}).to_list(None)
    return client.portal.call(read)


def test_statistics_hold_steps_and_nothing_about_money(client, monkeypatch):
    monkeypatch.setattr(server, "BETA_PRO_UNTIL", None)
    h, user_id = new_account(client)
    client.get("/api/auth/me", headers=h)
    client.post("/api/transactions", headers=h, json={"amount": 123.45, "type": "expense", "category": "Zakupy", "description": "Sekret", "date": noon()})
    client.put("/api/plan", headers=h, json={"balance": 4321, "payday": "2027-01-10"})
    for _ in range(3):
        client.put("/api/plan", headers=h, json={"balance": 4000, "payday": "2027-01-10"})
    assert client.post("/api/advisor/ask", headers=h, json={"question": "Ile mogę dziś wydać?"}).status_code == 200
    assert client.post("/api/events", headers=h, json={"name": "paywall_viewed", "source": "purchase"}).status_code == 200
    assert client.post("/api/events", headers=h, json={"name": "paywall_viewed", "source": "Lidl 50 zł"}).status_code == 200
    # Sales and other facts can't be sent by the app
    assert client.post("/api/events", headers=h, json={"name": "subscription_started"}).status_code == 400

    rows = events_of(client, user_id)
    names = [r["name"] for r in rows]
    for name in ("registration_completed", "trial_started", "active_day", "trial_day_reached", "first_transaction_added",
                 "first_daily_budget_calculated", "assistant_first_use", "paywall_viewed"):
        assert name in names
    assert names.count("first_daily_budget_calculated") == 1
    assert all(set(r) <= {"_id", "user_id", "name", "key", "at", "source"} for r in rows)
    assert {r.get("source") for r in rows} <= {None, "purchase", "other"}
    assert not any(secret in str(rows) for secret in ("4321", "123.45", "Sekret", "wydać", "example.com"))

    # Switched off: what was there is gone and nothing new is added
    me = client.put("/api/auth/preferences", headers=h, json={"usage_stats": False}).json()
    assert me["usage_stats"] is False
    client.post("/api/events", headers=h, json={"name": "onboarding_started"})
    client.get("/api/auth/me", headers=h)
    assert events_of(client, user_id) == []


def test_summary_of_the_free_days_counts_real_activity(client, monkeypatch):
    monkeypatch.setattr(server, "BETA_PRO_UNTIL", None)
    h, user_id = new_account(client)
    empty = client.get("/api/trial", headers=h).json()
    assert empty == {"active": True, "ended": False, "days_left": 10, "used": {}, "tip": None}
    for _ in range(3):
        client.post("/api/transactions", headers=h, json={"amount": 10, "type": "expense", "category": "Zakupy", "description": "", "date": noon()})
    client.post("/api/goals", headers=h, json={"name": "Wakacje", "target_amount": 100})
    client.post("/api/recurring", headers=h, json={
        "name": "Czynsz", "amount": 1000, "type": "expense", "category": "Dom i Rachunki", "frequency": "monthly",
        "next_date": (datetime.utcnow() + timedelta(days=3)).isoformat() + "Z"})
    client.post("/api/advisor/ask", headers=h, json={"question": "Ile mogę dziś wydać?"})
    client.post("/api/advisor/ask", headers=h, json={"question": "Jaka będzie pogoda?"})  # not answered, not counted
    client.post("/api/events", headers=h, json={"name": "purchase_simulation_used"})
    used = client.get("/api/trial", headers=h).json()["used"]
    assert used == {"transactions": 3, "goals": 1, "recurring": 1, "questions": 1, "purchases": 1}

    # The free days end: the same numbers stay, later activity isn't added, and it is shown once
    change_user(client, user_id, trial_until=datetime.utcnow())
    client.post("/api/events", headers=h, json={"name": "purchase_simulation_used"})
    client.post("/api/transactions", headers=h, json={"amount": 10, "type": "expense", "category": "Zakupy", "description": "", "date": noon()})
    after = client.get("/api/trial", headers=h).json()
    assert after["ended"] and not after["active"] and after["tip"] is None and after["used"] == used
    me = client.get("/api/auth/me", headers=h).json()
    assert me["trial_ended"] and not me["trial_summary_seen"] and me["trial_days_left"] is None
    client.post("/api/events", headers=h, json={"name": "trial_summary_viewed"})
    assert client.get("/api/auth/me", headers=h).json()["trial_summary_seen"] is True
    assert "trial_expired" in [e["name"] for e in events_of(client, user_id)]


def test_a_tip_can_be_closed(client, monkeypatch):
    monkeypatch.setattr(server, "BETA_PRO_UNTIL", None)
    h, user_id = new_account(client)
    change_user(client, user_id, trial_until=datetime.utcnow() + timedelta(days=5))
    assert client.get("/api/trial", headers=h).json()["tip"] == "import"
    client.post("/api/advisor/dismiss", headers=h, json={"key": "trial:import"})
    assert client.get("/api/trial", headers=h).json()["tip"] == "recurring"


def test_older_accounts_get_the_trial_once(client, monkeypatch):
    monkeypatch.setattr(server, "BETA_PRO_UNTIL", None)
    h, user_id = new_account(client)
    paid_h, paid_id = new_account(client)
    until = datetime.utcnow() + timedelta(days=200)
    change_user(client, paid_id, store_pro_until=until)

    async def forget():
        await server.db.users.update_many({}, {"$unset": {"trial_until": ""}})
    client.portal.call(forget)
    assert client.portal.call(server.give_missing_trials) >= 2
    first = client.get("/api/auth/me", headers=h).json()["trial_until"]
    assert client.get("/api/auth/me", headers=h).json()["trial_days_left"] == 10
    # Any number of restarts changes nothing, also once the days are over
    assert client.portal.call(server.give_missing_trials) == 0
    client.portal.call(server.prepare_database)
    assert client.get("/api/auth/me", headers=h).json()["trial_until"] == first
    change_user(client, user_id, trial_until=datetime.utcnow() - timedelta(days=1))
    client.portal.call(server.prepare_database)
    assert client.get("/api/auth/me", headers=h).json()["is_pro"] is False
    # A paid subscription is neither shortened nor replaced
    paid = client.get("/api/auth/me", headers=paid_h).json()
    assert paid["pro_source"] == "store" and paid["store_pro_until"][:10] == until.isoformat()[:10] and paid["trial_days_left"] is None


def store_answer(until):
    return {"subscriber": {"entitlements": {server.REVENUECAT_ENTITLEMENT: {
        "product_identifier": "cashflo_monthly", "expires_date": until.isoformat() + "Z", "purchase_date": "2027-01-01T00:00:00Z"}},
        "subscriptions": {"cashflo_monthly": {"store": "play_store"}}}}


def test_subscription_from_purchase_to_expiry(client, monkeypatch):
    monkeypatch.setattr(server, "BETA_PRO_UNTIL", None)
    monkeypatch.setattr(server, "REVENUECAT_SECRET_KEY", "sk")
    monkeypatch.setattr(server, "REVENUECAT_WEBHOOK_AUTH", "hook")
    h, user_id = new_account(client)
    change_user(client, user_id, trial_until=datetime.utcnow() - timedelta(days=1))
    store = {"until": datetime.utcnow() + timedelta(days=30)}
    monkeypatch.setattr(server, "fetch_revenuecat_subscriber", lambda _: store_answer(store["until"]))

    def hook(kind, id_, **extra):
        r = client.post("/api/webhook/revenuecat", headers={"Authorization": "hook"}, json={"event": {"type": kind, "id": id_, "app_user_id": user_id, **extra}})
        assert r.status_code == 200
    kinds = lambda: sorted(e["name"] for e in events_of(client, user_id) if e["name"].startswith("subscription"))  # noqa: E731
    me = lambda: client.get("/api/auth/me", headers=h).json()  # noqa: E731

    hook("INITIAL_PURCHASE", "0", environment="SANDBOX")
    assert me()["pro_source"] == "store" and kinds() == []  # a test purchase works but isn't a sale
    hook("INITIAL_PURCHASE", "1")
    hook("INITIAL_PURCHASE", "1")  # the same message twice
    assert kinds() == ["subscription_started"]
    hook("CANCELLATION", "2")
    assert me()["pro_source"] == "store"  # paid until the end of the period
    store["until"] = datetime.utcnow() - timedelta(minutes=1)
    hook("EXPIRATION", "3")
    assert me()["is_pro"] is False
    assert kinds() == ["subscription_cancelled", "subscription_expired", "subscription_started"]

    # A renewal whose message is late: the server asks before taking Pro away
    store["until"] = datetime.utcnow() + timedelta(days=30)
    change_user(client, user_id, store_pro_until=datetime.utcnow() - timedelta(hours=1), store_checked_at=datetime.utcnow() - timedelta(days=1))
    assert me()["pro_source"] == "store"


def test_metrics_are_for_the_administrator_only(client):
    h = make_user(client)
    assert client.get("/api/admin/metrics", headers=h).status_code == 403
    admin = make_user(client)
    me = client.get("/api/auth/me", headers=admin).json()
    change_user(client, me["id"], is_admin=True)
    assert client.post("/api/events/registration-started").status_code == 200
    data = client.get("/api/admin/metrics", headers=admin).json()
    assert data["registration_started"] >= 1 and data["people"] >= 1 and set(data["retention"]) == {"d1", "d7", "d30"}


def test_bill_due_today_is_taken_off_the_balance(client):
    """The order the first setup uses: balance first, bills after it."""
    h = make_user(client, pro=True)
    payday = (datetime.utcnow() + timedelta(days=12)).date().isoformat()
    client.put("/api/plan", headers=h, json={"balance": 2000, "set_aside": 300, "payday": payday})
    for days, amount in ((0, 200), (3, 348)):
        r = client.post("/api/recurring", headers=h, json={
            "name": "Rachunek", "amount": amount, "type": "expense", "category": "Dom i Rachunki", "frequency": "monthly", "next_date": noon(-days)})
        assert r.status_code == 200
    plan = client.get("/api/plan", headers=h).json()["plan"]
    assert (plan["current"], plan["bills_total"], plan["reserved"], plan["free"]) == (1800, 348, 300, 1152)
    assert (plan["days_left"], plan["per_day"]) == (12, 96)


def plan_of(client, h):
    return client.get("/api/plan", headers=h).json()["plan"]


def test_every_part_of_the_balance_has_a_purpose(client):
    """The owner's example: 13 000 in the account, 4 000 of it a cushion and 4 000 for holidays."""
    h = make_user(client, pro=True)
    payday = (datetime.utcnow() + timedelta(days=10)).date().isoformat()
    client.put("/api/plan", headers=h, json={"balance": 13000, "set_aside": 300, "payday": payday, "income_amount": 5200})
    for name in ("Poduszka", "Wakacje"):
        client.post("/api/goals", headers=h, json={"name": name, "target_amount": 6000, "current_amount": 4000, "on_account": True})
    client.post("/api/goals", headers=h, json={"name": "Auto", "target_amount": 9000, "current_amount": 2000, "on_account": False})
    client.post("/api/goals", headers=h, json={"name": "Stary", "target_amount": 9000, "current_amount": 1000})  # not said where
    plan = plan_of(client, h)
    assert [(g["name"], g["amount"]) for g in plan["goals"]] == [("Poduszka", 4000), ("Wakacje", 4000)]
    assert (plan["current"], plan["goals_total"], plan["reserved"], plan["free"], plan["per_day"]) == (13000, 8000, 300, 4700, 470)
    assert plan["current"] == plan["bills_total"] + plan["reserved"] + plan["goals_total"] + plan["free"]

    # Putting this month's 300 on a goal changes nothing in what can be spent; more than that does
    goals = {g["name"]: g for g in client.get("/api/goals", headers=h).json()}
    put = lambda name, amount: client.put(f"/api/goals/{goals[name]['id']}", headers=h, json={"current_amount": amount})  # noqa: E731
    assert put("Wakacje", 4300).status_code == 200
    plan = plan_of(client, h)
    assert (plan["goals_total"], plan["reserved"], plan["free"]) == (8300, 0, 4700)
    put("Wakacje", 4500)
    assert plan_of(client, h)["free"] == 4500
    # A goal kept elsewhere: the money really leaves this account
    put("Auto", 2500)
    plan = plan_of(client, h)
    assert (plan["current"], plan["free"]) == (12500, 4000)
    # Taken back for a purchase, then spent: counted once
    put("Wakacje", 3500)
    assert plan_of(client, h)["free"] == 5000
    client.post("/api/transactions", headers=h, json={"amount": 1000, "type": "expense", "category": "Zakupy", "description": "Hotel", "date": noon()})
    plan = plan_of(client, h)
    assert (plan["current"], plan["goals_total"], plan["free"]) == (11500, 7500, 4000)
    # A new balance from the bank doesn't ask for the same 300 again
    client.put("/api/plan", headers=h, json={"balance": 11500, "set_aside": 300})
    assert plan_of(client, h)["free"] == 4000
    said = client.post("/api/advisor/ask", headers=h, json={"question": "Na co mam te pieniądze?"}).json()
    text = " ".join([said["title"], *said["lines"]]).replace("\u00a0", " ")
    assert "Poduszka: 4 000 zł" in text and "Wakacje: 3 500 zł" in text and "Wolne jest 4 000 zł" in text


def test_goals_bigger_than_the_account_are_said_plainly(client):
    h = make_user(client, pro=True)
    client.put("/api/plan", headers=h, json={"balance": 1000, "payday": (datetime.utcnow() + timedelta(days=10)).date().isoformat()})
    client.post("/api/goals", headers=h, json={"name": "Wakacje", "target_amount": 4000, "current_amount": 1500, "on_account": True})
    plan = plan_of(client, h)
    assert plan["status"] == "short" and plan["free"] == -500 and plan["covers_bills"]
    step = next(s for s in client.get("/api/advisor", headers=h).json()["steps"] if s["key"].startswith("short"))
    assert "Cele" in step["title"] and step["action"]["to"] == "/goals"


def test_payday_comes_with_its_amount(client):
    h = make_user(client)  # free plan
    day = (datetime.utcnow() + timedelta(days=10)).date()
    body = {"balance": 2000, "payday": day.isoformat(), "income_amount": 5200}
    data = client.put("/api/plan", headers=h, json=body).json()
    assert data["plan"]["payday_amount"] == 5200 and data["plan"]["payday"] == day.isoformat() and data["plan"]["current"] == 2000
    assert data["settings"]["payday_amount"] == 5200 and data["settings"]["payday_id"]
    client.put("/api/plan", headers=h, json=body)  # saving again doesn't add a second salary
    items = client.get("/api/recurring", headers=h).json()
    assert [(i["type"], i["amount"]) for i in items["items"]] == [("income", 5200)]
    # The salary doesn't take a place from the three bills of the free plan
    for n in range(3):
        assert client.post("/api/recurring", headers=h, json={
            "name": f"R{n}", "amount": 10, "type": "expense", "category": "Inne", "frequency": "monthly", "next_date": noon(-20)}).status_code == 200
    assert client.get("/api/recurring", headers=h).json()["can_add"] is False

    # On payday the money comes in by itself
    async def arrive():
        await server.db.recurring_payments.update_many({"name": "Wypłata", "amount": 5200}, {"$set": {"next_date": datetime.utcnow()}})
    client.portal.call(arrive)
    assert plan_of(client, h)["current"] == 7200
