# Testy na prawdziwym telefonie (wersja 1.2.0)

Przed testem: serwer w wersji 1.2.0. Android: kompilacja `preview` (plik APK). iPhone bez konta Apple: Expo Go, kroki w [SKLEPY.md](SKLEPY.md). Zapisz model telefonu i wersję systemu.

## 1. Nowa osoba (zmierz czas)

- [ ] Rejestracja → konfiguracja otwiera się sama.
- [ ] Klawiatura liczbowa nie zasłania pola ani przycisku „Dalej”.
- [ ] Stan konta 2000, wypłata za 12 dni, rachunki 500 i 48, oszczędności 300 → **96 zł dziennie przez 12 dni**.
- [ ] Od pierwszego kroku do wyniku poniżej 60 sekund.
- [ ] „Później” w połowie, zamknięcie aplikacji i powrót → nic nie trzeba wpisywać drugi raz.
- [ ] Przycisk wstecz na Androidzie cofa o krok.
- [ ] Konto „na minusie” → aplikacja mówi, ile brakuje.

## 2. Zakup

- [ ] „Czy mogę to kupić?” z ceną 499 → **54,42 zł dziennie**, różnica 41,58 zł.
- [ ] Bez zapisania nic nie pojawia się w Historii.
- [ ] „Kupione? Zapisz wydatek” → formularz z kwotą, zapis dopiero po przycisku.

## 3. Przypomnienia

- [ ] Po pierwszym wydatku pojawia się propozycja. „Nie, dziękuję” zamyka ją na stałe.
- [ ] Odmowa zgody w systemie → jasny komunikat, przełącznik wyłączony.
- [ ] Ustaw najbliższą godzinę → przychodzi jedno powiadomienie, nie dwa.
- [ ] Dodaj wydatek przed tą godziną, zamknij aplikację → powiadomienie nie przychodzi.
- [ ] Uruchom telefon ponownie → powiadomienie nadal przychodzi.
- [ ] Zmień strefę czasową, otwórz aplikację → godzina według nowej strefy. Bez otwarcia aplikacji zostaje stara.
- [ ] Wyłącz → nic nie przychodzi.
- [ ] Wyloguj się, zaloguj na inne konto → brak przypomnień poprzedniej osoby.
- [ ] Przypomnienie o rachunku nie pokazuje kwoty na ekranie blokady.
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
