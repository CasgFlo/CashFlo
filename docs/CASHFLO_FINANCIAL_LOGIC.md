# Cashflo: jak liczymy pieniądze

Jedno źródło obliczeń: `backend/spending.py` (`build_plan`, `fit_budget`), wywoływane przez `calculate()` w `backend/server.py`. Aplikacja niczego nie liczy sama, tylko pokazuje wynik. Z tego samego miejsca korzystają ekran główny, „Moje pieniądze”, zamykanie dnia, Asystent i symulator.

## Wzór

```
do wykorzystania = saldo główne + konta „na bieżące wydatki”
                 − rachunki do końca planu
                 − kwota odkładana z wypłaty
                 − cele trzymane na głównym koncie
                 − odłożone nadwyżki bez celu
                 − rezerwy firmowe niepokryte kontem firmowym
                 − wpływy firmowe czekające na podział

plan dnia = (do wykorzystania + wydane dzisiaj) ÷ dni do końca planu
```

- Dodajemy liczby w groszach. Plan dnia zaokrąglamy **w dół**, reszta groszy zostaje na ostatnie dni. Dlatego po zakupie za 499 zł wychodzi 54,41 zł, a nie 54,42 zł (1 152 − 499 = 653, 653 ÷ 12 = 54,4166…).
- „Wydane dzisiaj” dodajemy z powrotem, żeby plan dnia nie zmieniał się po każdym zakupie.
- Wynik ujemny to niedobór. Plan dnia wynosi wtedy 0 zł, a aplikacja podaje, ile brakuje.

## Koniec planu (`settings.horizon`)

| Rodzaj | Zachowanie |
|---|---|
| `payday` | do następnej wypłaty z głównego źródła |
| `date` | do wybranego dnia; po nim plan się kończy i **sam się nie przedłuża** |
| `rolling` | zawsze tyle samo dni do przodu, stały zapas |

Wypłata, której dzień minął i której nikt nie potwierdził: liczymy na 7 dni (`WAITING_DAYS`). Nie zakładamy, że wpłynie jutro, ani że dopiero za miesiąc.

## Co się nie liczy dwa razy

- **Rachunek:** jest w „rachunkach”, dopóki nie zostanie zapłacony. Po zapłacie spada saldo i rezerwa, a kwota do wykorzystania zostaje bez zmian. Część zapłacona (`paid_part`) zmniejsza oba. Wydatki z rachunków nie obciążają planu dnia.
- **Wydatek wpisany z przyszłą datą:** odejmowany od razu jak rachunek, a w swoim dniu nie obciąża planu drugi raz.
- **Nowe saldo:** wszystko wpisane wcześniej jest już w nim zawarte (`balance_at`). Import z tego samego dnia też uznajemy za zawarty.
- **Przelew między kontami:** jeden zapis w `transfers`, bez przychodu i wydatku.
- **Cel:** liczy się tylko, gdy pieniądze są na głównym koncie.

## Budżet miesięczny

Budżet to limit użytkownika, saldo to fakt. Liczy się niższy. Budżet wykorzystany w 100% daje **0 zł w ramach planu**, a obok aplikacja pokazuje, ile jest jeszcze na koncie.

## Czas

Aplikacja wysyła nazwę strefy czasowej. Wydatek ma zapisany dzień z telefonu (`local_day`), więc podróż ani zmiana czasu nie przenosi go na inny dzień. Wypłata ustawiona na 31. wypada w ostatnim dniu krótszych miesięcy i wraca na 31.

## Bezpieczne powtórzenia

Każda operacja, która zmienia dwa miejsca, ma stały identyfikator (`op_id`, `occurrence` albo `rev` dnia) i indeks unikalny. Ponowne wysłanie nic nie dodaje. Operacja przerwana w połowie dokończy się przy następnym odczycie planu (`finish_interrupted`).

## Zwroty

Zwrot wpisuje się jako przychód. Zwiększa kwotę do wykorzystania, ale nie zmienia wyniku dnia, w którym był zakup. Aby zmienić wynik tamtego dnia, trzeba poprawić wydatek.

## Pokazywanie kwot

Kwot nie zaokrąglamy do pełnych złotych. Grosze znikają tylko wtedy, gdy jest ich równo zero (96 zł, ale 97,63 zł).
