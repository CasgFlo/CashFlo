> **Wymagania sklepów, iOS i odpowiedzi do formularzy: [SKLEPY.md](SKLEPY.md)** (wersja 1.2.0).
>
> Dla testów w Polsce obowiązuje [checklista wersji 1.1.1](BETA-PL.md). Poniżej informacje o konfiguracji. Ceny poza miesięczną ceną w Polsce to propozycje.

# Wydanie Cashflo dla wszystkich (Polska + świat)

Co jest gotowe w kodzie, a co trzeba kliknąć w panelach. Kolejność ma znaczenie.

## Gotowe w kodzie (grudzień 2026)

- Aplikacja po polsku i angielsku. Język wybiera się sam z ustawień telefonu, można go zmienić w Więcej → Język.
- Waluta konta (PLN, EUR, USD, GBP, CHF, CZK, SEK, NOK, DKK, CAD, AUD, UAH) w Więcej → Waluta. Kwot nie przelicza, więc po pierwszej transakcji jest zablokowana.
- Nowe konta po angielsku dostają angielskie kategorie, podsumowania, pytania, eksport do Excela i e-mail z kodem.
- Pytania o wydatki i licznik „Zaoszczędzone dzięki Cashflo”.
- Zakup Pro przez Google Play (RevenueCat): plany i ceny ze sklepu, okres próbny, „Przywróć zakupy”, „Zarządzaj subskrypcją”.
- Serwer sprawdza każdy zakup w RevenueCat (`POST /api/payments/store/sync`) i dostaje webhooki (`POST /api/webhook/revenuecat`).
- Regulamin i polityka prywatności w aplikacji i na stronie, po polsku i angielsku. `cashflo.cash/privacy` i `cashflo.cash/delete-account` są teraz po angielsku.
- Bez klucza RevenueCat ekran Pro pokazuje „Zakup Pro pojawi się wkrótce”, więc aplikacja działa także przed konfiguracją sklepu.

- „Ile możesz dziś wydać”: stan konta minus rachunki i oszczędności, podzielone na dni do wypłaty; ostrzeżenie, gdy w tym tempie zabraknie pieniędzy, i porównanie tygodnia. Obliczenia: `backend/spending.py`, API: `GET/PUT /api/plan`.

## Hasło i opis po polsku

W sklepie reklamujemy Cashflo jako **asystenta budżetu**. Od wersji 1.2.0 w aplikacji jest zakładka „Asystent”, więc w deklaracji funkcji finansowych Google Play trzeba zaznaczyć także „Financial advice” (doradztwo finansowe) i opisać ją zgodnie z prawdą: automatyczne wyliczenia z wpisów użytkownika, bez porad inwestycyjnych.

**Nazwa (30 znaków):** Cashflo: asystent budżetu

**Krótki opis (80 znaków):** Zobacz, ile możesz dziś wydać, żeby starczyło na rachunki i oszczędności.

**Pierwszy akapit pełnego opisu (reszta bez zmian):** Cashflo mówi Ci, ile możesz dziś wydać. Podajesz stan konta, a aplikacja odejmuje rachunki i to, co chcesz odłożyć. Gdy wydajesz za szybko, ostrzega, że zabraknie Ci do wypłaty. Bez logowania do banku.

## Do zrobienia przez Dawida

### 1. RevenueCat (ok. 20 minut)

1. Załóż darmowe konto na revenuecat.com i projekt „Cashflo”.
2. Dodaj aplikację **Google Play**, nazwa pakietu `cash.cashflo.mobile`.
3. Połącz RevenueCat z Google Play (konto usługi Google Cloud z dostępem do Play Console). RevenueCat prowadzi przez to krok po kroku w ustawieniach aplikacji („Service Account credentials”).
4. **Entitlements** → dodaj `pro`.
5. **Integrations → Webhooks** → dodaj:
   - URL: `https://api-production-affb.up.railway.app/api/webhook/revenuecat`
   - Authorization header value: wartość zgodna z `REVENUECAT_WEBHOOK_AUTH` w Railway.
6. Skopiuj dwa klucze z **Project settings → API keys**:
   - publiczny klucz Google Play (`goog_…`): ustaw w środowisku EAS production jako `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY`,
   - klucz tajny (`sk_…`): wpisz sam na Railway w serwisie **api** jako `REVENUECAT_SECRET_KEY`.

### 2. Produkty w Play Console

Najpierw musi być wgrana wersja aplikacji z RevenueCat (versionCode 5 albo nowsza), bo Play wymaga uprawnienia do płatności.

1. **Zarabianie → Produkty → Subskrypcje → Utwórz**: identyfikator `cashflo_pro`, nazwa „Cashflo Pro”.
2. Dwa abonamenty podstawowe (automatyczne odnawianie):
   - `monthly`, okres 1 miesiąc,
   - `yearly`, okres 1 rok. **Bez** okresu próbnego w sklepie: 10 dni Pro daje już sama aplikacja od rejestracji, a dwa okresy pod rząd myliłyby klientów.
3. Ceny (Play przeliczy resztę krajów, potem można poprawić):
   - Polska: 19,99 zł miesięcznie, cena roczna do decyzji,
   - strefa euro: 7,99 € / 59,99 €,
   - USA: 7,99 $ / 59,99 $, Wielka Brytania: 6,99 £ / 49,99 £,
   - kraje o niższych zarobkach: ok. 50–60% tych kwot.
4. Aktywuj oba abonamenty.
5. W RevenueCat: **Products** → zaimportuj oba plany, podepnij je pod `pro`, a w **Offerings** ustaw domyślną ofertę (`default`) z pakietami „Monthly” i „Annual”.

### 3. Play Console: treść aplikacji

- **Bezpieczeństwo danych**: dodaj „Informacje finansowe → Historia zakupów” (zbierane, nieudostępniane, do działania aplikacji). Reszta bez zmian.
- **Strona sklepu → Dodaj tłumaczenie → English (United States/UK)**: tekst niżej.
- **Kraje i regiony**: włącz kraje, w których chcesz sprzedawać.

### 4. Okres testów

`BETA_PRO_UNTIL=2026-12-31` na Railway daje wszystkim Pro za darmo do końca roku. Jeśli wydanie będzie w styczniu, przedłuż tę datę do dnia wydania, inaczej testerzy stracą Pro 1 stycznia.

### 5. Nowa wersja do Play

Zbuduj podpisany AAB zgodnie z BETA-PL.md i sprawdź go na wewnętrznej ścieżce Play.

### 6. Test zakupu

W Play Console → **Ustawienia → Testowanie licencji** dodaj swój adres Gmail. Zakupy z tego konta są testowe i nic nie kosztują. Kup plan w aplikacji, sprawdź, że Pro się włączyło, potem anuluj w Sklepie Play.

## Opis sklepu po angielsku

**Nazwa (30 znaków):** Cashflo: Budget Assistant

**Krótki opis (80 znaków):** See how much you can spend today and still cover your bills and savings.

**Pełny opis:**

Cashflo tells you how much you can spend today, without bank logins or spreadsheets.

• One number a day. Enter your balance, and Cashflo takes off your bills and savings and splits the rest until payday.
• A warning in time. If you spend too fast, you'll know you're going to run short before it happens.
• Import your bank history in a minute. Upload a CSV or Excel file from your bank and Cashflo sorts it into categories for you.
• See what subscriptions really cost. Netflix, Spotify, the gym, your phone plan: Cashflo adds them up for the whole year and spots payments that repeat.
• Answer a few smart questions. When a category suddenly costs more, or you pay for four streaming services, Cashflo asks about it. Cancel what you don't use and watch the "Saved with Cashflo" counter grow.
• A monthly summary in plain words: what went up, what went down and where you could save.
• Budgets, category limits and savings goals.
• Your currency and your language: English or Polish, pounds, euros, dollars, złoty and more.
• Private by design. Cashflo never connects to your bank account, shows no ads and doesn't sell your data.

Cashflo is free to use. Cashflo Pro unlocks unlimited imports, the full monthly summary, category limits, Excel export, unlimited goals and more questions about your spending. Pro is a monthly or yearly subscription and every new account gets 10 days of Pro free, no card needed; cancel anytime in Google Play.

Questions? cashflo2026@gmail.com
