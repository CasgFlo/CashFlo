# Cashflo: raport z testów (2 stycznia 2027, gałąź `odswiezenie`)

## Wyniki

| Sprawdzenie | Wynik |
|---|---|
| Testy serwera | 231 przeszło, 0 błędów |
| Testy serwera na prawdziwym MongoDB 7 (GitHub Actions) | przeszły; wynik ostatniej zmiany w zakładce Actions |
| TypeScript | bez błędów |
| Lint | 0 błędów, ok. 30 ostrzeżeń (głównie zależności w hookach React) |
| Tłumaczenia | 1301 z 1301 tekstów, bez brakujących |
| Regulamin na stronie zgodny z aplikacją | tak |
| Eksport kodu JavaScript Android i iOS | udany. **To nie jest podpisana aplikacja** |
| Przejście w przeglądarce: stała wypłata, nieregularne dochody, firma, konto z historią | przeszło, bez błędów strony i serwera |
| Testy komponentów | **brak**: w projekcie nie ma do nich narzędzi; zastępuje je przejście w przeglądarce |
| Telefon z Androidem, iPhone | **nie wykonano** |
| Obciążenie i wydajność pod ruchem | **nie wykonano** |

## 20 scenariuszy

`backend/tests/test_money_system.py`, przez prawdziwe API.

| Nr | Scenariusz | Test | Wynik |
|---|---|---|---|
| 1 | 96 zł; 99,27 / 96 / 97,63 zł | `test_1_…` | OK |
| 2 | 2 700 zł i 150 zł dziennie | `test_2_…` | OK |
| 3 | Nieregularny dochód, 100 zł | `test_3_…`, `test_3b_…` | OK |
| 4 | Przewidywana wypłata nie zwiększa salda | `test_4_…`, `test_4b_…` | OK |
| 5 | Wypłata wpisana i potwierdzona liczy się raz | `test_5_…` | OK |
| 6 | 7 dni ciszy to nie oszczędności | `test_6_…` | OK |
| 7 | Zapłacony rachunek, także częściowo i z inną kwotą | `test_7_…`, `7b`, `7c` | OK |
| 8 | Budżet wykorzystany w 100% → 0 zł | `test_8_…` | OK |
| 9 | Korekta salda bez podwójnych wpisów | `test_9_…`, `test_9b_…` | OK |
| 10 | Historyczny wydatek po zamknięciu dnia | `test_10_…` | OK |
| 11 | Przelew między kontami | `test_11_…` | OK |
| 12 | Podwójne kliknięcie, sześć naraz, przerwana operacja | `test_12_…`, `12a`, `12b` | OK |
| 13 | Utrata Pro | `test_13_…` | OK |
| 14 | Niedobór | `test_14_…` | OK |
| 15 | Wydatek bez salda | `test_15_…` | OK |
| 16 | Przesunięta wypłata | `test_16_…` | OK |
| 17 | Wiele źródeł i częstotliwości | `test_17_…`, `test_17b_…` | OK |
| 18 | 29 lutego, 31. dzień, zmiana czasu, podróż | `test_18_…`, `18b`, `18c` | OK |
| 19 | Podział wpływu firmowego | `test_19_…`, `test_19b_…` | OK |
| 20 | Nadwyżka wydana następnego dnia | `test_20_…` | OK |

Własne przypadki: cel usunięty albo opróżniony przed cofnięciem dnia, ten sam formularz wysłany dwa razy, wydatek z przyszłą datą, cudze konta i rezerwy, zmiana waluty, symulacja po zamknięciu dnia, rachunek wpisany ręcznie w raporcie miesiąca.

## Co testy znalazły i co zostało poprawione

- Czynsz wpisany ręcznie trafiał do wydatków zmiennych, więc propozycja na kolejny miesiąc liczyła go dwa razy.
- Po zamknięciu dnia symulator porównywał zakup z nieaktualną kwotą dnia.
- Spóźniona wypłata rozciągała pieniądze na cały następny miesiąc.
- Rachunki dodane w trakcie konfiguracji wyglądały jak korekta planu.
- Usunięty cel blokował automatyczne zamknięcie dnia.
