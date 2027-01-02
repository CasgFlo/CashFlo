# Cashflo

**Dokumentacja:** [stan prac](docs/CASHFLO_IMPLEMENTATION_STATUS.md) · [jak liczymy pieniądze](docs/CASHFLO_FINANCIAL_LOGIC.md) · [dochody](docs/CASHFLO_INCOME_SYSTEM.md) · [nadwyżki](docs/CASHFLO_SURPLUS_SYSTEM.md) · [testy](docs/CASHFLO_TEST_REPORT.md) · [lista przed publikacją](docs/CASHFLO_RELEASE_CHECKLIST.md)

Aplikacja mobilna do śledzenia wydatków, budżetu i celów oszczędnościowych.

- `frontend/` – aplikacja na telefon (Expo / React Native, Expo Router)
- `backend/` – serwer API (FastAPI + MongoDB)
- `site/` – strona cashflo.cash z formularzem zapisów (Tally) i `cashflo.cash/ankieta`; osobna usługa `www`
  (budowa: `python3 site/build.py`, opis: [docs/LANDING_PAGE.md](docs/LANDING_PAGE.md), lista przed publikacją: [docs/LAUNCH_CHECKLIST.md](docs/LAUNCH_CHECKLIST.md))
  na Railway (Caddy w Dockerze), domena przez Cloudflare (CNAME z proxy, SSL/TLS „Full”)

## Uruchomienie lokalne

### Serwer

```bash
cd backend
cp .env.example .env        # uzupełnij co najmniej MONGO_URL, DB_NAME, JWT_SECRET_KEY
pip install -r requirements.txt
uvicorn server:app --reload --port 8000
```

### Aplikacja

```bash
cd frontend
cp .env.example .env        # EXPO_PUBLIC_BACKEND_URL=http://<adres-twojego-komputera>:8000
npm install
npx expo start
```

## Funkcje i plan darmowy / Pro

| Funkcja | Darmowy | Pro |
| --- | --- | --- |
| Kwota na dziś i ostrzeżenie przed brakiem pieniędzy | tak | tak |
| Dochody regularne i nieregularne, kilka kont, aktualizacja salda | tak | tak |
| Zamykanie dnia i odkładanie nadwyżki | ręcznie | automatycznie |
| Rezerwy na podatki i koszty | ręcznie, stała kwota | także procent wpływu |
| Asystent: kolejne kroki i pytania o własne finanse | 1 krok, 5 pytań dziennie | bez limitu |
| Symulacja zakupu, powód wzrostu wydatków w tygodniu | – | tak |
| Import historii z banku (CSV) i arkuszy Excel (.xlsx) | 1 import (podgląd zawsze) | bez limitu |
| Stałe płatności i wykrywanie subskrypcji | 3 aktywne | bez limitu |
| Podsumowanie miesiąca | sumy, kategorie, 1 wniosek | porównania, wszystkie wnioski, porada |
| Limity budżetu dla kategorii | – | tak |
| Eksport do Excela | – | tak |
| Cele / własne kategorie | 1 / 3 | bez limitu |

Limity są sprawdzane na serwerze (`FREE_*` w `backend/server.py`).

- **Asystent** (`backend/advisor.py`): `GET /api/advisor`, `POST /api/advisor/ask` i `/dismiss`. Stałe reguły liczone na wpisach
  użytkownika, bez zewnętrznej AI i bez porad inwestycyjnych. Treść pytań nie jest zapisywana.
- **Pierwsza konfiguracja** (`frontend/app/setup.tsx`): saldo, rodzaj dochodów, wypłata albo liczba dni, rachunki, oszczędności i wynik na dzień.
- **Pieniądze** (`backend/spending.py`, `backend/money_routes.py`): plan, konta, przelewy, rezerwy, dochody, zamykanie dnia i symulacja.
- **Statystyki użycia** (`backend/events.py`, `POST /api/events`, `GET /api/admin/metrics`): nazwa kroku i data, bez kwot i treści.
  Tylko w naszej bazie, do wyłączenia w Więcej. Wyniki: Panel administratora.
- **Podsumowanie 10 dni Pro** (`GET /api/trial`): liczby z prawdziwej aktywności i jedna wskazówka naraz.
- **Przypomnienia i blokada** (`frontend/utils/reminders.ts`, `lock.ts`): działają tylko w telefonie, domyślnie wyłączone.
- **Import** (`backend/importer.py`): rozpoznaje kolumny po nagłówkach (mBank, ING, PKO BP, Pekao, Millennium,
  Revolut i własne arkusze), a bez nagłówków po zawartości. Kategorie dobiera z nazw sklepów, duplikaty
  pomija. Podgląd wygasa po 2 godzinach, a usuwanie przebiega asynchronicznie (`import_sessions`, indeks TTL). Import można cofnąć.
- **Stałe płatności** (`recurring_payments`): należne rachunki dodają się jako transakcje przy każdym
  pobraniu danych przez aplikację (bez zadań w tle). O wypłatę nowa wersja aplikacji zawsze pyta. Wykrywanie subskrypcji: `backend/insights.py`.
- **Podsumowanie miesiąca**: `GET /api/reports/monthly?year=&month=`, teksty w `backend/insights.py`.
- **Eksport**: `POST /api/export/link` daje link ważny 10 minut, telefon pobiera plik w przeglądarce.

## Testy i automatyczne sprawdzanie

```bash
cd backend
pip install -r requirements-dev.txt
MONGO_URL=mongodb://localhost:27017 JWT_SECRET_KEY=test python -m pytest tests
```

Testy API (`test_api.py`, `test_money_system.py`, `test_watch.py`) potrzebują MongoDB i bez `MONGO_URL` są pomijane.

Na GitHubie przy każdym pushu (`.github/workflows/ci.yml`): testy serwera z prawdziwą bazą,
kontrola typów aplikacji i zbudowanie paczki na Androida. Gdy zmienia się `package.json`, bot sam
odświeża `yarn.lock`. Workflow `screenshots.yml` (gałąź `pro-features`) robi zrzuty ekranów wersji
web z przykładowymi danymi i zapisuje je na gałęzi `ci-screenshots`.

## Konto administratora

Uprawnienia admina są zapisane tylko w bazie danych. Zarejestruj się w aplikacji, potem:

```bash
cd backend
python scripts/make_admin.py twoj@email.pl
```

## Płatności Pro (Stripe)

Aplikacja tworzy sesję Stripe Checkout powiązaną z kontem użytkownika. Pro włącza się po
sprawdzeniu płatności przez aplikację albo po podpisanym webhooku (cokolwiek przyjdzie pierwsze).

1. W `backend/.env` ustaw `STRIPE_API_KEY`, `PUBLIC_API_URL` i trzy ceny `STRIPE_PRICE_*`
   (wartości dla konta Cashflo są w `.env.example`).
2. W Stripe: Developers → Webhooks → dodaj endpoint `<PUBLIC_API_URL>/api/webhook/stripe` ze zdarzeniami
   `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
   `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid` (odnowienia w statystykach). Sekret podpisu wpisz jako `STRIPE_WEBHOOK_SECRET`.
3. W Stripe: Settings → Billing → Customer portal → zapisz ustawienia portalu (pozwól anulować subskrypcję).
   Z tego portalu korzysta przycisk „Zarządzaj subskrypcją”.
4. Wersja przeglądarkowa aplikacji: wpisz jej adres w `ALLOWED_RETURN_ORIGINS`.

Uwaga: przed publikacją w App Store sprzedaż Pro na iPhonie trzeba dostosować do zasad Apple
(zakupy w aplikacji albo zgłoszony u Apple link do płatności zewnętrznej w UE).

## Google Play

- Paczkę do Sklepu Play (AAB) buduje profil `production` w `eas.json`. Ma ustawione `EXPO_PUBLIC_STORE=play`,
  więc ukrywa zakup Pro przez Stripe i zarządzanie subskrypcją (Google wymaga swoich płatności w aplikacji).
  Przy każdej nowej paczce podnieś `android.versionCode` w `app.json`.
- Okres próbny: każde nowe konto ma Pro przez 10 dni od rejestracji (`TRIAL_DAYS` w `backend/server.py`), bez karty. Potem działa plan darmowy albo kupione Pro. Starsze konta dostają te 10 dni raz, przy pierwszym uruchomieniu nowej wersji serwera; przy włączonym `BETA_PRO_UNTIL` liczą się po jego zakończeniu.
- Okres testów: `BETA_PRO_UNTIL=2026-12-31` na serwerze daje wszystkim Pro za darmo do tego dnia włącznie
  (`pro_source: "beta"` w `/api/auth/me`). Usuń zmienną, gdy będą płatności w Sklepie Play.
- Wymagane adresy: polityka prywatności `https://cashflo.cash/prywatnosc`,
  usuwanie konta `https://cashflo.cash/usun-konto` (formularz woła `/api/auth/login` i `/api/auth/delete-account`).

## Reset hasła

Kody do zmiany hasła są wysyłane e-mailem przez SMTP (`SMTP_*` w `backend/.env`).
Dla Gmaila: włącz weryfikację dwuetapową i utwórz „hasło do aplikacji” w ustawieniach konta Google.
Bez tej konfiguracji przycisk „Nie pamiętasz hasła?” pokaże komunikat, że reset jest chwilowo niedostępny.
