#!/usr/bin/env python3
"""Odpowiedzi Asystenta pokazywane na stronie pochodzą z prawdziwego kodu aplikacji (backend/advisor.py).

  python3 site/tests/asystent.py            sprawdza, czy strona pokazuje to samo, co policzy aplikacja
  python3 site/tests/asystent.py --zapisz   zapisuje odpowiedzi od nowa do site/src/asystent.json
"""
import json, re, sys
from datetime import date, datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).parents[2]
sys.path.insert(0, str(ROOT / "backend"))
import advisor, spending  # noqa: E402

PYTANIA = ["Ile mogę dzisiaj wydać?", "Czy mogę kupić buty za 382 zł?", "Ile poszło na jedzenie w zeszłym miesiącu?", "Ile kosztują mnie wszystkie subskrypcje?"]
DZIS, TERAZ = date(2027, 1, 1), datetime(2027, 1, 1, 8)


def odpowiedzi():
    """Ta sama przykładowa osoba, co w kalkulatorze i demo: 2640 zł, rachunki 1188 zł, 300 zł oszczędności, 12 dni."""
    tx = []
    def dodaj(m, d, kwota, kat, opis, typ="expense"):
        tx.append(dict(date=datetime(2026, m, d, 12), created_at=datetime(2026, m, d, 12), amount=kwota, type=typ, category=kat, description=opis))
    for m in (10, 11, 12):
        dodaj(m, 1, 5200, "Wypłata", "Wynagrodzenie", "income")
        for d in range(1, 29):
            dodaj(m, d, 48, "Jedzenie i Picie", "Sklep spożywczy")
        for d in (3, 10, 17, 24):
            dodaj(m, d, 110, "Transport", "Paliwo")
        dodaj(m, 5, 980, "Dom i Rachunki", "Czynsz")
    stale = [dict(id=str(i), name=n, amount=a, category=k, type="expense", active=True, frequency="monthly", next_date=datetime(2027, 1, d), anchor_day=d, is_subscription=s)
             for i, (n, a, k, d, s) in enumerate([("Czynsz", 980, "Dom i Rachunki", 5, False), ("Prąd", 149, "Dom i Rachunki", 8, False), ("Telefon", 59, "Dom i Rachunki", 9, False),
                                                  ("Serwis filmowy", 43, "Rozrywka", 18, True), ("Muzyka", 24, "Rozrywka", 21, True), ("Siłownia", 119, "Zdrowie", 24, True)])]
    plan = spending.build_plan(dict(balance=2640, balance_day="2027-01-01", balance_at=TERAZ, set_aside=300, payday="2027-01-13"), tx, stale, DZIS)
    plan = spending.fit_budget(plan, None)
    fakty = advisor.build_facts(tx, stale, [], None, plan, 300, [], [], DZIS)
    czysto = lambda s: re.sub(r"[\u202f ](?=\d{3}\b)", "\u00a0", s)
    wynik = []
    for p in PYTANIA:
        r = advisor.answer(p, fakty)
        assert r.get("intent") != "unknown", p
        wynik.append({"pytanie": p, "tytul": czysto(r["title"]), "wiersze": [czysto(x) for x in r["lines"]]})
    return wynik


plik = ROOT / "site/src/asystent.json"
nowe = odpowiedzi()
if "--zapisz" in sys.argv:
    plik.write_text(json.dumps(nowe, ensure_ascii=False, indent=2) + "\n", "utf-8")
    print("Zapisano", plik)
elif json.loads(plik.read_text("utf-8")) != nowe:
    sys.exit("Strona pokazuje inne odpowiedzi niż aplikacja. Uruchom z --zapisz i sprawdź zmiany.")
else:
    print("Odpowiedzi Asystenta zgodne z aplikacją")

# Limity w tabeli planów
t = (ROOT / "frontend/utils/types.ts").read_text("utf-8")
s = (ROOT / "backend/server.py").read_text("utf-8")
l = lambda n, z=s: int(re.search(rf"{n} = (\d+)", z)[1])
jest = dict(cele=l("FREE_GOAL_LIMIT"), kategorie=l("FREE_CUSTOM_CATEGORY_LIMIT"), import_=l("FREE_IMPORT_LIMIT"), stale=l("FREE_RECURRING_LIMIT"), kroki=l("FREE_ADVISOR_STEPS"), pytania=l("FREE_ADVISOR_QUESTIONS"), proba=l("TRIAL_DAYS"))
if jest != dict(cele=1, kategorie=3, import_=1, stale=3, kroki=1, pytania=5, proba=10):
    sys.exit(f"Limity aplikacji się zmieniły: {jest}. Popraw PLANY w site/build.py i TRIAL_DAYS w site/config.json.")
if json.loads((ROOT / "site/config.json").read_text())["TRIAL_DAYS"] != jest["proba"]:
    sys.exit("TRIAL_DAYS strony różni się od aplikacji")
print("Limity planów zgodne z aplikacją")
