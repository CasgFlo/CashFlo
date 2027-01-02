"""Tests for the private advisor: checks, next steps and answers."""

import os
import sys
from datetime import date, datetime

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import advisor  # noqa: E402
from advisor import answer, build_checks, build_facts, build_steps, suggested_questions  # noqa: E402

TODAY = date(2026, 12, 20)
NBSP = "\u00a0"


def tx(month, day, amount, category="Jedzenie i Picie", description="Lidl", kind="expense", year=2026):
    return {"date": datetime(year, month, day, 12), "amount": amount, "category": category, "description": description, "type": kind}


def history(income=5000, food=1200, rent=1800, months=(9, 10, 11)):
    rows = []
    for month in months:
        rows += [tx(month, 1, income, "Wypłata", "Pensja", "income"), tx(month, 3, rent, "Dom i Rachunki", "Czynsz"),
                 tx(month, 8, food / 2), tx(month, 25, food / 2, description="Biedronka")]
    return rows + [tx(12, 1, income, "Wypłata", "Pensja", "income"), tx(12, 3, rent, "Dom i Rachunki", "Czynsz"), tx(12, 5, 400)]


def rec(id_, name, amount, kind="expense", subscription=False, day=28):
    return {"id": id_, "name": name, "amount": amount, "type": kind, "frequency": "monthly", "is_subscription": subscription,
            "active": True, "category": "Rozrywka", "next_date": datetime(2026, 12, day, 12), "anchor_day": day}


PLAN = {"free": 900, "days_left": 10, "per_day": 90, "left_today": 90, "status": "ok", "budget": None,
        "spent_today": 0, "reserved": 0, "current": 2700, "bills_total": 1800, "payday": "2026-12-30", "tomorrow_per_day": 100, "forecast": None}


def facts(transactions=None, recurring=(), goals=(), budget=None, plan=None, set_aside=0, unused=(), answered=()):
    return build_facts(history() if transactions is None else transactions, recurring, goals, budget, plan, set_aside, unused, answered, TODAY)


def text_of(reply):
    return " ".join([reply["title"], *reply["lines"]]).replace(NBSP, " ")


def keys(steps):
    return [s["key"] for s in steps]


# ---------------------------------------------------------------- facts

def test_averages_use_full_months_only():
    f = facts()
    assert (f["months"], f["avg_income"], f["avg_expenses"], f["surplus"]) == (3, 5000, 3000, 2000)
    assert f["now_spent"] == 2200
    assert f["cushion_target"] == 9000


def test_the_month_someone_started_in_is_not_an_average_month():
    f = facts([tx(10, 20, 100), *history(months=(11,))])
    assert f["months"] == 1
    assert f["avg_expenses"] == 3000


def test_income_from_regular_payments_when_none_was_entered():
    rows = [t for t in history() if t["type"] == "expense"]
    assert facts(rows, [rec("1", "Pensja", 4000, "income")])["surplus"] == 1000


# ---------------------------------------------------------------- checks

def test_checks_for_a_healthy_budget():
    goal = {"name": "Poduszka", "target_amount": 9000, "current_amount": 9500}
    f = facts(recurring=[rec("1", "Czynsz", 1800)], goals=[goal], budget={"monthly_limit": 4500})
    assert [c["status"] for c in build_checks(f)] == ["good"] * 4


def test_checks_for_trouble_and_for_an_empty_account():
    f = facts(history(income=2500), [rec("1", "Czynsz", 1800)], budget={"monthly_limit": 2000})
    assert {c["key"]: c["status"] for c in build_checks(f)} == {"surplus": "act", "cushion": "act", "fixed": "act", "budget": "act"}
    empty = {c["key"]: c["status"] for c in build_checks(facts([]))}
    assert empty == {"surplus": "unknown", "cushion": "unknown", "fixed": "unknown", "budget": "unknown"}


def test_budget_check_compares_spending_with_the_calendar():
    status = lambda limit: build_checks(facts(budget={"monthly_limit": limit}))[3]["status"]  # noqa: E731
    assert status(4000) == "good"     # 55% spent, 65% of the month gone
    assert status(2500) == "watch"    # 88% spent
    assert status(2000) == "act"


# ---------------------------------------------------------------- steps

def test_new_account_starts_with_the_import():
    assert keys(build_steps(facts([]))) == ["import"]


def test_spending_above_income_comes_first():
    step = build_steps(facts(history(income=2500)))[0]
    assert step["key"] == "deficit" and step["yearly"] == 6000
    assert step["action"]["params"] == {"category": "Jedzenie i Picie", "limitFor": "1080"}


def test_unused_subscription_is_the_first_thing_to_cancel():
    unused = [{"key": "sub:7", "name": "HBO Max", "yearly_amount": 360}]
    step = build_steps(facts(unused=unused, plan=PLAN, budget={"monthly_limit": 3000}))[0]
    assert (step["key"], step["yearly"]) == ("cancel:sub:7", 360)
    assert step["action"] == {"type": "coach", "label": "Już anulowane", "key": "sub:7", "answer": "cancelled"}


def test_steps_follow_the_situation_and_can_be_put_off():
    f = facts(plan=PLAN, budget={"monthly_limit": 3000})
    assert keys(build_steps(f)) == ["cushion", "save", "limit:jedzenie i picie"]
    assert keys(build_steps(f, ["cushion"])) == ["save", "limit:jedzenie i picie"]
    done = facts(plan=PLAN, budget={"monthly_limit": 3000, "category_limits": {"Jedzenie i Picie": 1000}}, set_aside=1200,
                 goals=[{"name": "Poduszka", "target_amount": 9000, "current_amount": 10}])
    assert build_steps(done) == []


def test_suggested_saving_leaves_room_and_budget_is_realistic():
    f = facts()
    assert advisor.safe_saving(f) == 1200          # 60% of 2000
    assert advisor.suggested_budget(f) == 2800     # a little under the usual 3000
    assert advisor.suggested_budget(facts(history(income=2000))) >= 0.8 * 3000


def test_without_pro_the_steps_use_the_monthly_budget():
    f = build_facts(history(income=2500), [], [], None, PLAN, 0, [], [], TODAY, pro=False)
    steps = build_steps(f)
    assert steps[0]["action"]["params"] == {"limit": "2400"}
    assert not any(k.startswith("limit:") for k in keys(steps))
    assert "category" not in answer("Gdzie mogę zaoszczędzić?", f)["action"]["params"]


def test_checking_a_purchase_needs_pro():
    f = build_facts(history(income=5000), [], [], None, PLAN, 0, [], [], TODAY, pro=False)
    reply = answer("Czy stać mnie na 400 zł?", f)
    assert (reply["intent"], reply["action"]["to"]) == ("pro", "/pro/upgrade")
    assert "400" in reply["lines"][0]
    questions = suggested_questions(f)
    assert questions[0] == "Ile mogę jeszcze dzisiaj wydać?"
    assert answer(questions[0], f)["intent"] == "answer"


def test_running_out_before_payday_comes_first():
    plan = {**PLAN, "payday": "2026-12-30", "forecast": {"pace": 130, "left_at_payday": -400, "runs_out": "2026-12-27"}}
    steps = build_steps(facts(plan=plan))
    assert steps[0]["key"] == "pace:2026-12-30"
    assert steps[0]["title"].replace(NBSP, " ") == "Zwolnij do 90 zł dziennie"
    assert "27.12" in steps[0]["text"]
    assert "save" not in keys(steps)
    # Put off, it stays away until the next pay period
    assert "pace:2026-12-30" not in keys(build_steps(facts(plan=plan), ["pace:2026-12-30"]))


def test_when_the_bills_do_not_fit():
    plan = {**PLAN, "free": -250, "status": "short", "payday": "2026-12-30", "forecast": None, "covers_bills": False}
    assert build_steps(facts(plan=plan))[0]["action"]["to"] == "/recurring"
    step = build_steps(facts(plan={**plan, "covers_bills": True}, set_aside=300))[0]
    assert step["title"].replace(NBSP, " ") == "Odłóż w tym miesiącu o 250 zł mniej"


def test_a_category_with_a_limit_is_not_suggested_again():
    rows = history(income=2500) + [tx(m, 12, 300, "Transport", "Orlen") for m in (9, 10, 11)]
    f = facts(rows, budget={"monthly_limit": 3000, "category_limits": {"Jedzenie i Picie": 900}})
    assert advisor.easiest_cut(f)["category"] == "Transport"
    assert answer("Gdzie mogę zaoszczędzić?", f)["action"]["label"] == "Ustaw limit: Transport"


def test_a_goal_answer_shows_how_to_get_there_sooner():
    goal = {"id": "g", "name": "Wakacje", "target_amount": 6000, "current_amount": 0}
    reply = answer("Kiedy uzbieram na wakacje?", facts(goals=[goal], set_aside=300))
    assert "20 miesięcy" in text_of(reply) and "5 miesięcy" in text_of(reply)
    assert reply["action"]["params"] == {"aside": "1200"}


def test_a_category_over_its_limit_is_mentioned():
    spent = [{"amount": 300, "type": "expense", "category": "Rozrywka", "date": datetime.combine(TODAY, datetime.min.time())}]
    f = build_facts(history(income=5000) + spent, [], [], {"monthly_limit": 100000, "category_limits": {"Rozrywka": 200}}, PLAN, 0, [], [], TODAY)
    check = next(c for c in build_checks(f) if c["key"] == "budget")
    assert check["status"] == "watch" and "Rozrywka" in check["text"]


# ---------------------------------------------------------------- questions

@pytest.mark.parametrize("question, expected", [
    ("Czy stać mnie na 300 zł?", "Zmieści się w planie Zostanie 60 zł dziennie do wypłaty zamiast 90 zł."),
    ("mogę wydać 850 zł na buty?", "Zmieści się, ale będzie ciasno"),
    ("Czy stać mnie na 1 200 zł", "Przed wypłatą zabraknie 300 zł"),
    ("czy mogę kupić telefon za 2,5 tys?", "zabraknie 1 600 zł"),
    ("400 zł?", "Zmieści się, ale będzie ciasno"),
    ("Ile mogę odkładać?", "Bezpiecznie: 1 200 zł miesięcznie"),
    ("Gdzie mogę zaoszczędzić?", "Do odzyskania: ok. 1 440 zł rocznie"),
    ("Ile wydaję na jedzenie?", "Jedzenie i Picie: 400 zł"),
    ("ile wydałem w Biedronce w zeszłym miesiącu", "Biedronka: 600 zł"),
    ("Ile poszło w Lidlu?", "Lidl: 400 zł"),
    ("Dlaczego wydaję więcej?", "Wydajesz o 200 zł mniej niż zwykle"),
    ("Ile powinna mieć poduszka?", "Twoja poduszka to 9 000 zł"),
    ("Jaki był największy wydatek?", "Czynsz: 1 800 zł"),
    ("Ile wydałem w zeszłym miesiącu?", "Wydano 3 000 zł"),
    ("Ile mogę dziś wydać?", "Dziś możesz wydać 90 zł"),
    ("Jak spłacić długi?", "Zacznij od najdroższego długu"),
    ("Czy moje dane są bezpieczne i prywatne?", "Liczę tylko na Twoich danych"),
    ("Ile odłożę w 2027 roku?", "Bezpiecznie: 1 200 zł"),
])
def test_questions(question, expected):
    assert expected in text_of(answer(question, facts(plan=PLAN)))


OWNERS_QUESTIONS = [
    ("Ile mogę dzisiaj wydać?", "How much can I spend today?", "Dziś możesz wydać 90 zł"),
    ("Czy wystarczy mi do wypłaty?", "Will my money last until payday?", "Wystarczy, jeśli wydasz do 90 zł dziennie"),
    ("Ile zostało mi po odjęciu rachunków?", "How much is left after bills?", "Po rachunkach zostaje 900 zł"),
    ("Gdzie wydaję najwięcej?", "Where do I spend the most?", "Dom i Rachunki: 1 800 zł"),
    ("Ile kosztują mnie subskrypcje?", "How much do my subscriptions cost me?", "Subskrypcje kosztują 588 zł rocznie"),
    ("Jak zmieniły się moje wydatki?", "How has my spending changed?", "Wydajesz o 200 zł mniej niż zwykle"),
    ("Czy mogę pozwolić sobie na zakup za 300 zł?", "Can I afford a purchase of 300?", "Zmieści się w planie"),
    ("Ile mogę odłożyć przy aktualnym tempie wydatków?", "How much can I save at my current pace of spending?", "Bezpiecznie: 1 200 zł miesięcznie"),
]


@pytest.mark.parametrize("polish, english, expected", OWNERS_QUESTIONS)
def test_the_eight_main_questions(polish, english, expected):
    f = facts(plan=PLAN, recurring=[rec("1", "Netflix", 49, subscription=True)])
    assert expected in text_of(answer(polish, f))
    # Both languages lead to the same number
    digits = lambda reply: [c for c in reply["title"] if c.isdigit()]  # noqa: E731
    assert digits(answer(english, f, "en", "PLN")) == digits(answer(polish, f))


@pytest.mark.parametrize("polish, english, _", OWNERS_QUESTIONS)
def test_without_data_the_main_questions_ask_for_it(polish, english, _):
    for question, lang in ((polish, "pl"), (english, "en")):
        reply = answer(question, facts([]), lang)
        assert not any(c.isdigit() for c in reply["title"]), reply
        assert reply["intent"] == "answer" and reply["action"] and reply["lines"]


def test_will_it_last_uses_the_usual_pace():
    short = {**PLAN, "forecast": {"pace": 120, "left_at_payday": -300, "runs_out": "2026-12-28"}}
    said = text_of(answer("Czy wystarczy mi do wypłaty?", facts(plan=short)))
    assert "zabraknie 300 zł" in said and "28.12" in said and "Przy 90 zł dziennie wystarczy" in said
    fine = {**PLAN, "forecast": {"pace": 60, "left_at_payday": 300, "runs_out": None}}
    assert "Wystarczy, zostanie ok. 300 zł" in text_of(answer("Czy wystarczy do wypłaty?", facts(plan=fine)))


def test_a_purchase_shows_what_it_does_to_savings():
    plan = {**PLAN, "reserved": 500}
    assert "Zabierze 100 zł z odkładanych pieniędzy" in text_of(answer("Czy stać mnie na 1000 zł?", facts(plan=plan)))
    assert "Przed wypłatą zabraknie 100 zł" in text_of(answer("Czy stać mnie na 1500 zł?", facts(plan=plan)))


def test_daily_amount_after_a_purchase():
    plan = {**PLAN, "free": 1152, "days_left": 12, "per_day": 96}
    assert round(advisor.per_day_after(plan, 499), 2) == 54.41
    # What was already spent today belongs to today's amount, as on the home screen
    assert round(advisor.per_day_after({**plan, "free": 1122, "spent_today": 30}, 499), 2) == 54.41
    budget = {"left": 300, "used_up": False, "days": 10}
    assert advisor.per_day_after({**plan, "budget": budget}, 100) == 20


def test_no_investment_advice():
    for question in ("W co inwestować?", "Kupić bitcoina za 1000 zł?", "Czy warto w ETF?", "should I buy stocks"):
        assert answer(question, facts(plan=PLAN))["intent"] == "investing"


def test_unknown_question_is_admitted():
    assert answer("Jaka będzie pogoda?", facts(plan=PLAN))["intent"] == "unknown"


def test_goal_with_a_deadline():
    goal = {"name": "Wakacje", "target_amount": 4000, "current_amount": 400, "deadline": datetime(2027, 2, 20)}
    said = text_of(answer("Kiedy uzbieram na wakacje?", facts(goals=[goal])))
    assert "Wakacje: uzbierasz w marcu 2027" in said
    assert "Brakuje 3 600 zł z 4 000 zł" in said
    assert "odkładaj 1 765,16 zł miesięcznie" in said


def test_bills_and_subscriptions():
    recurring = [rec("1", "Netflix", 49, subscription=True), rec("2", "Spotify", 24, subscription=True, day=22), rec("3", "Czynsz", 1800, day=3)]
    recurring[2]["next_date"] = datetime(2027, 1, 3, 12)
    f = facts(recurring=recurring)
    said = text_of(answer("Jakie rachunki mnie czekają?", f))
    assert "W ciągu 30 dni: 1 873 zł" in said and "03.01 Czynsz" in said.replace("  ", " ")
    assert "Subskrypcje kosztują 876 zł rocznie" in text_of(answer("Ile kosztują moje subskrypcje?", f))


def test_purchase_past_the_budget_is_flagged():
    plan = {**PLAN, "budget": {"left": 200, "used_up": False, "days": 5, "limits_today": True}}
    assert "budżet pęknie o 200 zł" in text_of(answer("Czy stać mnie na 400 zł?", facts(plan=plan)))


def test_nothing_is_made_up_without_data():
    f = facts([])
    for question in ("Ile mogę odkładać?", "Gdzie mogę zaoszczędzić?", "Dlaczego wydaję więcej?", "Ile powinna mieć poduszka?"):
        assert "pełnego miesiąca" in answer(question, f)["title"]
    assert "stan konta" in answer("Czy stać mnie na 100 zł?", f)["title"]


def test_english():
    f = facts(plan=PLAN)
    assert text_of(answer("Can I afford 400?", f, "en", "GBP")) == (
        "It fits, but it will be tight £50 a day would be left until payday instead of £90. That equals about 4 days of everyday spending.")
    assert answer("Where can I save money?", f, "en", "GBP")["title"] == "You could get back about £1,440 a year"
    english = facts([tx(11, 3, 40, "Food & Drinks", "Tesco"), tx(11, 2, 60, "Food & Drinks", "Pret")])
    assert answer("How much did I spend on food last month?", english, "en", "GBP")["title"] == "Food & Drinks: £100"
    assert build_steps(f, lang="en", currency="GBP")[0]["title"] == "Set a budget of £2,800"
    assert all(q.endswith("?") for q in advisor.suggested_questions(f, "en", "GBP"))
