# Cashflo: funkcje, limity i trial

Źródło informacji dla marketingu i strony. Stan: wersja 1.2.0, gałąź `odswiezenie`, 2 stycznia 2027.

**Statusy**

- **Gotowe:** działa w kodzie i przeszło testy automatyczne. Użytkownicy jeszcze tego nie mają, bo wersja 1.2.0 nie jest wdrożona.
- **Do testu na telefonie:** kod jest gotowy, ale nie był uruchomiony na prawdziwym urządzeniu.
- **Wymaga konfiguracji:** potrzebne jest konto albo klucz.
- **Brak:** nie obiecujemy tego.

## Funkcje

| Funkcja | Darmowy | Pro | Status |
|---|---|---|---|
| Kwota na dziś: stan konta minus rachunki i oszczędności, podzielony na dni do wypłaty | tak | tak | Gotowe |
| Pierwsza konfiguracja w 6 krokach, ok. minuty | tak | tak | Gotowe |
| Ostrzeżenie, że w tym tempie zabraknie pieniędzy | tak | tak | Gotowe |
| Plan bez stałej wypłaty: do wybranego dnia albo stały zapas na kilka dni | tak | tak | Gotowe |
| Kilka źródeł dochodu, potwierdzanie wypłaty | tak | tak | Gotowe |
| „Moje pieniądze”: na co jest każda część salda i rozpisany rachunek | tak | tak | Gotowe |
| Kilka kont i przelewy między nimi (zapis, nie przesyłanie pieniędzy) | tak | tak | Gotowe |
| Aktualizacja salda z powodem różnicy i historią | tak | tak | Gotowe |
| Zamykanie dnia i odkładanie nadwyżki | ręcznie | automatycznie, własne proporcje | Gotowe |
| Rezerwy na podatki i koszty (bez obliczania podatków) | ręcznie, stała kwota | także procent wpływu | Gotowe |
| Postępy i osiągnięcia | 14 dni historii | cała historia | Gotowe |
| Raport tygodniowy | tak | tak | Gotowe |
| Dodawanie transakcji ręcznie, zdjęcie paragonu | bez limitu | bez limitu | Gotowe; aparat do testu na telefonie |
| Budżet miesięczny | tak | tak | Gotowe |
| Limity dla kategorii | nie | tak | Gotowe |
| „Czy mogę to kupić?”: kwota dzienna, budżet i oszczędności przed i po zakupie | nie | tak | Gotowe |
| Asystent: pytania o własne finanse | 5 dziennie | bez limitu | Gotowe |
| Asystent: kolejne kroki | ostrzeżenia o pieniądzach i 1 rada | wszystkie | Gotowe |
| Import z banku (CSV) i Excela | 1 plik | bez limitu | Gotowe; wybór pliku do testu na telefonie |
| Stałe płatności i subskrypcje | 3 aktywne | bez limitu | Gotowe |
| Podsumowanie miesiąca | sumy, kategorie, 1 wniosek | porównania, wszystkie wnioski, porada | Gotowe |
| Wykres 6 miesięcy | tak | tak | Gotowe |
| Porównanie tygodnia | kwoty | także kategoria, która wzrosła | Gotowe |
| Pytania o nietypowe wydatki | 1 naraz | 3 naraz | Gotowe |
| Cele oszczędnościowe | 1 | bez limitu | Gotowe |
| Własne kategorie | 3 | bez limitu | Gotowe |
| Eksport do Excela | nie | tak | Gotowe |
| Wieczorne przypomnienie o wybranej godzinie | tak | tak | Do testu na telefonie |
| Przypomnienia: rachunek, wypłata, zamknięcie dnia, saldo, podsumowania, ryzyko braku pieniędzy | tak | tak | Do testu na telefonie |
| Blokada odciskiem palca, twarzą lub PIN-em | tak | tak | Do testu na telefonie |
| Ukrywanie kwot, ciemny motyw | tak | tak | Gotowe |
| Język polski i angielski, 12 walut (bez przeliczania, do wyboru przed pierwszą transakcją) | tak | tak | Gotowe |
| Zakup Pro w Google Play | – | – | Wymaga konfiguracji |
| Zakup Pro w App Store | – | – | Wymaga konfiguracji |
| Zakup Pro przez Stripe (wersja przeglądarkowa) | – | – | Wymaga konfiguracji |
| Połączenie z bankiem, inwestycje, konto wspólne, widżet | – | – | Brak |

Po utracie Pro nic nie znika. Dodane wcześniej cele, płatności i kategorie zostają, ale nowych ponad limit nie można dodać.

## Trial

- **10 dni pełnej wersji od rejestracji**, bez karty. Nic nie pobiera się samo.
- Po 10 dniach konto przechodzi na plan darmowy, chyba że użytkownik kupi Pro.
- Konta założone przed wersją 1.2.0 dostają te 10 dni raz, od wdrożenia nowego serwera.
- Zakup w trakcie triala działa i jest płatny od razu.
- Osobnego okresu próbnego w sklepie nie włączamy.

## Ceny

Aplikacja pokazuje tylko cenę z Google Play, App Store albo Stripe. W tym dokumencie ceny nie podajemy: na stronie należy wpisać kwotę ustawioną w sklepie.

## Co wolno, a czego nie wolno pisać

**Wolno**

- „Wiesz, ile możesz dziś wydać”
- „Sprawdź zakup, zanim zapłacisz”
- „10 dni pełnej wersji, bez karty”
- „Nie łączymy się z Twoim bankiem”
- „Liczy na Twoich wpisach, bez zewnętrznej AI”

**Nie wolno**

- „AI doradza, w co inwestować”, „doradca finansowy”: aplikacja tego nie robi.
- „Automatycznie pobiera transakcje z banku”: użytkownik sam wgrywa plik.
- „Zaoszczędzisz X zł”: nie mamy takich danych.
- „Dostępne w App Store” ani „Dostępne w Google Play” przed publikacją.
- Liczba użytkowników, oceny i opinie, których nie ma.
