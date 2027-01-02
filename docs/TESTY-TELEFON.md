# Testy na prawdziwym telefonie (wersja 1.2.0)

Przed testem: serwer testowy działa (`/api/health`). Android: kompilacja `test` (plik APK, serwer testowy z osobną bazą). Najpierw odinstaluj Cashflo ze sklepu Play, bo obie wersje mają ten sam identyfikator. iPhone: możliwości w [SKLEPY.md](SKLEPY.md), Expo Go już nie działa z tą wersją. Zapisz model telefonu i wersję systemu.

## 1. Nowa osoba (zmierz czas)

- [ ] Rejestracja → konfiguracja otwiera się sama.
- [ ] Klawiatura liczbowa nie zasłania pola ani przycisku „Dalej”.
- [ ] Saldo 2640, wypłata 5000 za 12 dni, rachunki 1188, oszczędności 300 → **96 zł dziennie przez 12 dni**.
- [ ] Od pierwszego kroku do wyniku poniżej 60 sekund.
- [ ] „Później” w połowie, zamknięcie aplikacji i powrót → nic nie trzeba wpisywać drugi raz.
- [ ] Przycisk wstecz na Androidzie cofa o krok.
- [ ] Konto „na minusie” → aplikacja mówi, ile brakuje.

- [ ] Nieregularne dochody, saldo 3000, 30 dni → **100 zł dziennie**, bez pytania o wypłatę.

## 2. Pieniądze, dzień i zakup

- [ ] Wydatek 60 → „36 zł” i „Wydano 60 zł z 96 zł”.
- [ ] „Moje pieniądze”: każda część paska otwiera szczegóły. Cienkie części da się trafić palcem.
- [ ] Zakończ dzień → gratulacje i 36 zł → „Podziel pół na pół” → od jutra **97,63 zł**. Cofnięcie przywraca 36 zł.
- [ ] Zamknięcie dnia na dwóch telefonach naraz → jedna odłożona kwota.
- [ ] „Zaktualizuj saldo” z inną kwotą → pytanie o powód, wpis w historii zmian.
- [ ] Gotówka jako drugie konto, przelew między kontami → suma bez zmian, brak wydatku.
- [ ] Dzień wypłaty: pytanie, „inna kwota”, „zmień termin”. Saldo rośnie dopiero po potwierdzeniu.
- [ ] „Czy mogę to kupić?” z ceną 499 (przed zamknięciem dnia, bez wydatków) → **54,41 zł dziennie**. Bez potwierdzenia nic nie pojawia się w Historii.

## 3. Przypomnienia

- [ ] Po pierwszym wydatku pojawia się propozycja. „Nie, dziękuję” zamyka ją na stałe.
- [ ] Odmowa zgody w systemie → jasny komunikat, przełącznik wyłączony.
- [ ] Ustaw najbliższą godzinę → przychodzi jedno powiadomienie, nie dwa.
- [ ] Dodaj wydatek przed tą godziną, zamknij aplikację → powiadomienie nie przychodzi.
- [ ] Uruchom telefon ponownie → powiadomienie nadal przychodzi.
- [ ] Zmień strefę czasową, otwórz aplikację → godzina według nowej strefy. Bez otwarcia aplikacji zostaje stara.
- [ ] Wyłącz → nic nie przychodzi.
- [ ] Wyloguj się, zaloguj na inne konto → brak przypomnień poprzedniej osoby.
- [ ] W trybie prywatnym żadne przypomnienie nie pokazuje kwoty na ekranie blokady.
- [ ] Dotknięcie przypomnienia otwiera właściwy ekran, także gdy aplikacja była zamknięta.
- [ ] „Dopisz wydatki” i „Zamknij dzień” włączone razem → jedno powiadomienie wieczorem.
- [ ] Android z oszczędzaniem baterii (Xiaomi, Samsung): czy powiadomienie przychodzi na czas.

## 4. Trial i Pro

- [ ] Nowe konto: „PRO · 10 dni”.
- [ ] Przestaw zegar telefonu o miesiąc → liczba dni się nie zmienia.
- [ ] Ta sama osoba na drugim telefonie i po ponownej instalacji → tyle samo dni.
- [ ] Koniec triala (data w bazie testowej) → podsumowanie pokazuje się raz, dane zostają.
- [ ] Zakup testowy, anulowanie, wygaśnięcie i „Przywróć zakupy” w Google Play (konto testera licencji).

## 5. Reszta

- [ ] Tryb samolotowy: aplikacja się otwiera, nie wylogowuje i mówi, że nie ma danych.
- [ ] Blokada: odcisk palca, twarz, PIN, powrót z tła.
- [ ] Zdjęcie paragonu aparatem i z galerii.
- [ ] Import pliku z banku, eksport do Excela.
- [ ] Duża czcionka w telefonie i ciemny motyw.
- [ ] Czytnik ekranu (TalkBack lub VoiceOver) na konfiguracji i ekranie głównym.
