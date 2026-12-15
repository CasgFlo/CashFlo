# CashFlo 1.1.1 • test zamknięty w Polsce

Kandydat na Androida, pakiet `cash.cashflo.mobile`, versionCode 6. Przed budową sprawdź numer ostatniej paczki w Play Console. Jeśli 6 jest już zajęte, zwiększ numer. Nie uruchamiaj sprzedaży zanim pojawi się plan dzienny z nowego API.

## Za co klient płaci 19,99 zł miesięcznie

**Przed zakupem** ustawia budżet. CashFlo odejmuje wydane kwoty i wszystkie pozostałe zapisane opłaty w tym miesiącu, także tygodniowe. Kwotę dzieli przez liczbę dni z dzisiejszym i zaokrągla w dół do grosza. Wpisanie ceny pokazuje, jak zmieni się dzienny plan. Symulacja niczego nie księguje. Wyliczenie opiera się na wpisach i limicie, bez gwarancji dostępności pieniędzy na koncie.

**Przy aktualizacji historii** użytkownik Pro może importować kolejne wyciągi, poprawiać kategorie i śledzić więcej niż trzy stałe opłaty. **Na koniec miesiąca** sprawdza zmiany w wydatkach i ustala limity kategorii. W darmowej wersji pozostają ręczne wpisy, ogólny budżet, pierwszy import, trzy stałe płatności, jeden cel i skrót raportu.

### Cena i oferta

- Polska, Google Play, produkt cashflo_pro, plan monthly, cena dla klienta 19,99 zł co miesiąc. Potwierdź kwotę na ekranie systemowym z polskim kontem testowym. W aplikacji źródłem ceny i waluty jest sklep.
- 12 opłat to 239,88 zł. Proponowany test planu yearly za 159,99 zł daje 13,33 zł miesięcznie przy płatności z góry i 79,89 zł różnicy rocznie. To propozycja. W poprzednim dokumencie jest 129 zł, w widoku WWW 99,99 zł. Do decyzji można udostępnić wyłącznie pakiet monthly w domyślnej ofercie RevenueCat. Nie zmieniaj trwających umów. Przed sprzedażą WWW zweryfikuj zgodność Stripe i frontend/utils/payments.ts.
- Nie obiecuj wyniku finansowego. Sprawdź, czy tester umie wskazać decyzję, którą zmienił po symulacji. Po tygodniu zapytaj, czy wrócił do planu. Po miesiącu sprawdź, ilu ponownie zaimportowało dane oraz jak wielu płacących odnowiło miesięczny dostęp. Oddziel darmową betę od klientów płacących. Nie wysyłaj kwot, opisów transakcji ani wyciągów do analityki.

## Kolejność wydania

1. Na oddzielnej bazie testowej uruchom backend z backend/requirements.txt. Ustaw BUDGET_TIMEZONE=Europe/Warsaw. Sprawdź indeks TTL import_sessions.created_at (7200 s), kopię zapasową i próbne odtworzenie. TTL działa asynchronicznie. Uzgodnij z tym komunikat o maksymalnym czasie przechowywania w aplikacji, witrynie i polityce prywatności. Sprawdź SMTP prawdziwym resetem na własnym koncie testowym.
2. Przed połączeniem zmian z main sprawdź automatyczne wdrożenia Railway. Zanotuj poprzednią wersję. Wdróż API przed nową aplikacją. GET /api/budget dla Pro z dodatnim limitem powinien zwrócić plan. Stary klient ignoruje nowe pole. Zweryfikuj zgodność dnia i miesiąca tuż po północy.
3. W Play Console i RevenueCat połącz aplikację, entitlement pro, produkt i miesięczny pakiet w domyślnej ofercie. Na Railway ustaw REVENUECAT_SECRET_KEY i REVENUECAT_WEBHOOK_AUTH, a w RevenueCat webhook /api/webhook/revenuecat z pasującym nagłówkiem. W środowisku EAS production ustaw publiczny EXPO_PUBLIC_REVENUECAT_ANDROID_KEY. Sekrety serwera pozostają na serwerze. BETA_PRO_UNTIL daje dostęp wszystkim użytkownikom tego serwera. Na środowisku testów płatności wyłącz tę zmienną.
4. W frontend uruchom yarn install --frozen-lockfile, node scripts/check-translations.js i yarn tsc --noEmit. Na koncie Expo właściciela sprawdź projekt i klucz podpisu. Zbuduj przez npx eas-cli build --platform android --profile production. Profil production trafia do wskazanego w eas.json API. Wgraj podpisany AAB do testów wewnętrznych Google Play.
5. Na dwóch fizycznych telefonach przejdź scenariusze poniżej. Wypełnij deklaracje Play dotyczące danych, funkcji finansowych, dostępu recenzenta i usuwania konta zgodnie ze stanem faktycznym. Zweryfikuj aktualny wymagany poziom API i warunki testu zamkniętego na swoim koncie. Sprawdź linki do polityki i usuwania konta. Po zaliczeniu prób otwórz test zamknięty w Polsce.
6. Wstrzymaj rozszerzanie testów przy błędach kwot, duplikatach, utracie danych lub błędnym dostępie Pro. Przy błędzie serwera przywróć poprzednie wdrożenie. W Play przygotuj poprawkę z wyższym versionCode. Nie przywracaj starej bazy kosztem nowych wpisów.

## Próby odbiorcze

- Konto Free, jeden import i druga próba. Sprawdź wyciągi ze zanonimizowanymi danymi z mBanku, PKO BP i ING. Porównaj sumy z plikiem, wykonaj ponowny import i cofnięcie. Sprawdź zmianę waluty podczas podglądu.
- Zakup testowy monthly przez testera licencji Play, przywrócenie po reinstalacji, anulowanie, dostęp do końca okresu i wygaśnięcie. Po wygaśnięciu wpisy muszą pozostać. Sprawdź też przerwane połączenie po zakupie.
- Pro, limit 4500 zł, wydano 3260,94 zł, pozostałe opłaty 104 zł. Przy 18 dniach pozostaje 63,05 zł dziennie. Zakup 150 zł daje 54,72 zł dziennie. Zakup 1200 zł daje 64,94 zł niedoboru. Powrót do historii nie może dodać transakcji.
- Zweryfikuj jasny i ciemny motyw, PL i EN, większy tekst, klawiaturę, powrót z tła po zmianie dnia i zachowanie offline. Sprawdź usunięcie konta z importem i paragonem oraz odrębne anulowanie subskrypcji sklepowej.
