# Cashflo: stan wdrożenia 18 etapów

2 stycznia 2027, gałąź `odswiezenie`. **Nic nie jest wdrożone ani opublikowane.** „W kodzie” znaczy: działa, ma testy serwera albo przeszło w przeglądarce. Telefonu jeszcze nie było.

| Etap | Stan | Uwagi |
|---|---|---|
| 0 Audyt | zrobione | znalezione problemy naprawione w etapach 1–5 |
| 1 Silnik finansowy | w kodzie | [CASHFLO_FINANCIAL_LOGIC.md](CASHFLO_FINANCIAL_LOGIC.md) |
| 2 Dochody | w kodzie | [CASHFLO_INCOME_SYSTEM.md](CASHFLO_INCOME_SYSTEM.md) |
| 3 Saldo i konta | w kodzie | przelewy są na własnej liście, nie w Historii |
| 4 Konfiguracja | w kodzie | czas 60 s do zmierzenia na telefonie |
| 5 Nadwyżki | w kodzie | [CASHFLO_SURPLUS_SYSTEM.md](CASHFLO_SURPLUS_SYSTEM.md); inne proporcje w Pro: 25, 50, 75% |
| 6 Ekran główny | w kodzie | wydatek jednym dotknięciem, reszta pod trzema kropkami |
| 7 Cele | w kodzie | prognoza po 3 wpłatach w co najmniej 30 dni |
| 8 Asystent | w kodzie | wszystkie 11 pytań; ostrzeżenia o pieniądzach poza limitem Pro |
| 9 Symulator | w kodzie | wpływ na termin konkretnego celu nie jest liczony; widać tylko kwotę zabraną z oszczędności |
| 10 Osiągnięcia | w kodzie | 9, można wyłączyć |
| 11 Powiadomienia | **częściowo** | 8 rodzajów, tryb prywatny, otwieranie właściwego ekranu. Osiągnięcie celu tylko w aplikacji. Plan powiadomień sprawdzony w przeglądarce z podstawionym modułem; **na telefonie nie** |
| 12 Raporty | w kodzie | tygodniowy za darmo, pełny miesięczny w Pro |
| 13 Free i Pro | w kodzie | zakup czeka na konta w sklepach |
| 14 Wygląd | w kodzie | jasny i ciemny, polski i angielski; duża czcionka i czytnik ekranu do testu na telefonie |
| 15 Języki i waluty | w kodzie | waluty nie można zmienić, gdy są transakcje |
| 16 Bezpieczeństwo | w kodzie | powtórzenia, dostęp do cudzych danych i przerwane operacje mają testy; testu obciążenia nie było |
| 17 Testy | zrobione | [CASHFLO_TEST_REPORT.md](CASHFLO_TEST_REPORT.md); brak testów komponentów |
| 18 Dokumentacja | zrobione | 21 zrzutów w [ekrany/](ekrany/) |

## Zmiany w bazie

Nowe kolekcje: `accounts`, `transfers`, `balance_history`, `reserves`, `reserve_ops`, `days`. Usuwają się razem z kontem użytkownika.

Nowe pola: użytkownik (`income_kind`, `confirm_income`, `timezone`, `surplus_rule`, `achievements_off`, więcej w `money_plan`), transakcje (`local_day`, `account_id`, `business`, `divided`, `reserve_id`, `op_id`, `occurrence`), stałe płatności (`is_main`, `variable`, `amount_min/max`, `business`, `remind`, `paid_part`, `postponed_to`), cele (`kind`, `priority`, `applied`). Starych danych nie zmieniamy i nie kasujemy.

## Decyzje podjęte po drodze

- Kwota dnia zaokrąglana w dół (54,41 zł zamiast 54,42 zł z przykładu), żeby suma dni nie przekroczyła pieniędzy.
- Spóźniona wypłata: pieniądze liczone na 7 dni.
- Odłożone z poprzednich wypłat zostaje po zmianie salda; można to wyzerować w ustawieniach planu.
- Ceny nie pokazujemy w aplikacji, dopóki nie przyjdzie ze sklepu.

## Blokady

Adres w dokumentach prawnych, rodzaj konta Google Play, konto Apple Developer, `BETA_PRO_UNTIL`, zgoda na wdrożenie. Szczegóły: [CASHFLO_RELEASE_CHECKLIST.md](CASHFLO_RELEASE_CHECKLIST.md).
