# Cashflo 1.2.0: Google Play i App Store

Stan na 1 stycznia 2027. To lista praktyczna, nie opinia prawna.

## Zanim cokolwiek wyślesz

1. **Typ konta wydawcy.** Google wymaga konta organizacji od aplikacji z usługami finansowymi i zalicza do nich także spersonalizowane porady. Apple pisze, że aplikacje do zarządzania pieniędzmi powinna zgłaszać instytucja, która świadczy takie usługi, a branże regulowane: podmiot prawny, nie osoba prywatna. Budżetu domowego zwykle się tak nie traktuje, ale zakładka „Asystent” zwiększa ryzyko odrzucenia. Możliwości:
   - firma i konta organizacji (numer D-U-N-S jest bezpłatny). Apple nie przyjmuje jednoosobowej działalności jako organizacji, tylko jako konto indywidualne,
   - łagodniejsza nazwa, np. „Asystent”. Funkcje zostają, a w deklaracji nadal opisujemy je zgodnie z prawdą.
2. **Dane usługodawcy.** Regulamin i polityka muszą zawierać adres usługodawcy (oraz NIP i nazwę firmy, jeśli jest). Dopisz je w `frontend/locales/legal.ts` i w obu politykach na stronie, potem `node scripts/build-terms.js`. Apple wymaga w UE statusu przedsiębiorcy (DSA) i pokazuje adres, telefon i e-mail.
3. **Prawnik.** Przed włączeniem płatności daj mu regulamin i politykę. Zapytaj też o funkcję odstąpienia od umowy online przy sprzedaży przez stronę (Stripe).
4. **Konto dla recenzenta.** Załóż je w aplikacji, wpisz przykładowe dane i nadaj Pro. Login i hasło podaj tylko w panelach sklepów.
5. **Serwer przed aplikacją.** Najpierw wdrożenie `api` i `www`, potem sprawdzenie `/api/health`, `/regulamin`, `/terms`, `/privacy` i `/delete-account`.

## iPhone: test za darmo, tylko u siebie (Expo Go)

Bez konta Apple Developer. Działa, dopóki aplikacja jest na Expo SDK 54: nowszych wersji Expo Go z App Store nie otwiera. Komputer musi być włączony.

1. Na iPhonie zainstaluj **Expo Go** z App Store i zaloguj się na konto Expo.
2. Na komputerze, na gałęzi `odswiezenie`, w folderze `frontend`: zainstaluj pakiety i utwórz `.env` z `EXPO_PUBLIC_BACKEND_URL` (README, część o uruchomieniu).
3. `npx expo login` (to samo konto), potem `npx expo start --go`.
4. iPhone w tej samej sieci Wi-Fi: zeskanuj kod aparatem. Gdy się nie łączy, użyj `npx expo start --go --tunnel`.

W Expo Go nie sprawdzisz zakupów, ikony, ekranu startowego ani Face ID (blokada poprosi o kod). Serwer musi być w wersji 1.2.0, inaczej Asystent i okres próbny nie zadziałają.

## iPhone: wersja testowa dla innych (TestFlight)

Potrzebne jest płatne konto Apple Developer (99 USD rocznie).

1. Zapisz się na developer.apple.com/programs/enroll.
2. W App Store Connect utwórz aplikację: nazwa niżej, pakiet `cash.cashflo.mobile`, język główny polski.
3. Na komputerze, w folderze `frontend`, uruchom `npx eas-cli build --platform ios --profile production`. Przy pierwszym razie zaloguj się kontem Apple, a Expo utworzy certyfikaty.
4. `npx eas-cli submit --platform ios --latest` wysyła wersję do TestFlight.
5. W TestFlight dodaj siebie jako testera wewnętrznego i zainstaluj Cashflo z aplikacji TestFlight. Testerzy zewnętrzni czekają na krótką ocenę Apple.

Profil `ios-simulator` buduje wersję na symulator, bez konta Apple. Służy do sprawdzania, czy iOS się kompiluje; nie da się jej zainstalować na telefonie.

Zakupy na iOS wymagają aplikacji App Store w RevenueCat i klucza `EXPO_PUBLIC_REVENUECAT_IOS_KEY`. Bez niego ekran Pro informuje, że zakup pojawi się wkrótce. Taki ekran Apple może odrzucić jako niedokończony, więc przed publikacją w App Store włącz zakupy; do TestFlight wystarczy.

## Adresy do formularzy

| Pole | Adres |
|---|---|
| Polityka prywatności | https://cashflo.cash/privacy (PL: /prywatnosc) |
| Regulamin | https://cashflo.cash/terms (PL: /regulamin) |
| Usuwanie konta | https://cashflo.cash/delete-account (PL: /usun-konto) |
| Pomoc | https://cashflo.cash, cashflo2026@gmail.com |

## Google Play: bezpieczeństwo danych

Szyfrowanie w drodze: tak. Możliwość usunięcia danych: tak. Udostępnianie innym firmom: nie (Railway, MongoDB i RevenueCat przetwarzają dane w naszym imieniu).

| Dane | Zbierane | Wymagane | Cel |
|---|---|---|---|
| Imię, adres e-mail, identyfikator użytkownika | tak | tak | konto, działanie aplikacji |
| Inne informacje finansowe (wpisy, budżet, stan konta) | tak | nie | działanie aplikacji |
| Historia zakupów (Pro) | tak | nie | działanie aplikacji |
| Zdjęcia (paragony) | tak | nie | działanie aplikacji |
| Pliki i dokumenty (import) | tak | nie | działanie aplikacji |
| Interakcje z aplikacją (daty logowań, użyte funkcje) | tak | nie (statystyki można wyłączyć w Więcej) | bezpieczeństwo, analityka |
| Lokalizacja, kontakty, identyfikator reklamowy, dane biometryczne | nie | | |

- **Funkcje finansowe:** „Financial advice”. Opis: „Automatic budgeting tips calculated from the user's own entries. No investment advice, no loans, no trading, no bank connection, no money is held or moved.”
- **Grupa docelowa:** 18+. **Reklamy:** nie. **Wiadomości, zdrowie, VPN:** nie.
- **Dostęp do aplikacji:** podaj konto recenzenta.
- **Konto osobiste założone po 13 listopada 2023:** przed publikacją test zamknięty z co najmniej 12 testerami przez 14 kolejnych dni.

## App Store: prywatność aplikacji

Wszystko „powiązane z użytkownikiem”, nic „do śledzenia”:

- Dane kontaktowe: imię, adres e-mail. Identyfikatory: ID użytkownika.
- Informacje finansowe: inne informacje finansowe. Zakupy: historia zakupów.
- Treści użytkownika: zdjęcia, inne treści (opisy i import).
- Dane o użyciu: interakcje z produktem (daty logowań, użyte funkcje).
- Cel: działanie aplikacji; dane o użyciu dodatkowo „analityka”.

Szyfrowanie: tylko standardowe HTTPS, więc deklaracja eksportowa jest już ustawiona w aplikacji. Umowa licencyjna: w polu „License Agreement” wybierz własną i wklej treść z cashflo.cash/terms albo zostaw standardową Apple i dodaj link do regulaminu w opisie. Zrzuty: tylko iPhone (iPad wyłączony).

### Uwagi dla recenzenta (wklej w „App Review Information”)

> Cashflo is a manual budgeting app. Users type in or import their own expenses. It does not connect to banks, hold or move money, offer loans, trading or investment products, or give investment advice. The "Assistant" tab shows automatic calculations from the user's own entries (for example how much is left until payday). It runs on our own server and uses no third-party AI.
> Account deletion: More → Delete account.
> App lock and reminders are off by default: More → Privacy / Reminders. Notifications are local only.
> Demo account: see the sign-in fields above. It has sample data and Pro switched on.

### Teksty

- **Nazwa (30):** Cashflo: asystent budżetu / Cashflo: Budget Assistant
- **Podtytuł (30):** Wiesz, ile możesz dziś wydać / Know what you can spend today
- **Słowa kluczowe (100):** budżet,wydatki,oszczędzanie,finanse,subskrypcje,rachunki,wypłata,pieniądze,cele,planowanie
- **Keywords (100):** budget,expenses,savings,money,bills,subscriptions,payday,spending,tracker,planner,goals
- **Opis:** jak w Google Play (WYDANIE.md), bez słów „Google Play” i „Android”, a na końcu: „Cashflo Pro to subskrypcja odnawiana automatycznie. Anulujesz ją w ustawieniach konta Apple. Regulamin: cashflo.cash/regulamin. Prywatność: cashflo.cash/prywatnosc.”

## Zabezpieczenia w wersji 1.2.0

- Limit prób logowania, zmiany hasła, usuwania konta, rejestracji i importu.
- Nowe hasła mają co najmniej 8 znaków. Starsze, krótsze nadal działają.
- Link do eksportu nie może posłużyć do zalogowania.
- Dane logowania są w szyfrowanej pamięci telefonu, a kopia zapasowa Androida nie obejmuje aplikacji.
- Serwer: nagłówki bezpieczeństwa, ukryta dokumentacja API, zaktualizowane biblioteki ze znanymi lukami.
- Usunięcie konta kasuje też historię zakupów w RevenueCat.
- Do sprawdzenia w panelach: kopia zapasowa MongoDB i próba jej odtworzenia, lista adresów z dostępem do bazy, weryfikacja dwuetapowa na GitHub, Railway, MongoDB, Google, Expo i Apple.
