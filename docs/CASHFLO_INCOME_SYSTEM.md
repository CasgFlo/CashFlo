# Cashflo: dochody

Ekrany: `app/income/` (lista, źródło, potwierdzenie, podział). Serwer: `backend/money_routes.py`.

## Sześć odpowiedzi na „Jak otrzymujesz pieniądze?”

| Odpowiedź | Plan liczony | Co podaje użytkownik |
|---|---|---|
| Regularna wypłata, stała | do wypłaty | data, kwota, częstotliwość |
| Regularna wypłata, zmienna | do wypłaty | data; kwota i zakres opcjonalnie |
| Nieregularne dochody | liczba dni albo data | nic o wypłacie |
| Działalność gospodarcza | liczba dni albo data | rezerwy |
| Kilka źródeł | do wypłaty ze źródła głównego | każde źródło osobno |
| Brak stałych dochodów | liczba dni albo data | nic |

Odpowiedź można zmienić w każdej chwili. Aplikacja nie przełącza planu sama, tylko otwiera ustawienia.

Częstotliwości: co tydzień, co 2 tygodnie, dwa razy w miesiącu (`semimonthly:10,25`), co miesiąc, co wybraną liczbę dni (`days:45`).

## Potwierdzanie wpływu

Przewidywana wypłata **nigdy nie zwiększa salda**. W jej dniu aplikacja pyta, czy wpłynęła: tak, inna kwota, jeszcze nie, zmień termin, pomiń. Jeśli podobny przychód jest już w Historii (do 6 dni i 30% różnicy), proponuje połączenie. Jeden termin można zaksięgować tylko raz.

Starsze wersje aplikacji nadal dopisują wypłatę same. Konto przechodzi na pytanie, gdy otworzy je nowa wersja (`confirm_income`).

## Działalność

- Rezerwa: podatek, VAT, ZUS, koszty, pracownicy, inne. Stała kwota albo procent wpływu, opcjonalny termin.
- Wpływ firmowy nie jest prywatnym pieniądzem, dopóki nie zostanie podzielony. Najpierw kwoty stałe, potem procenty, zaokrąglone w dół. Razem najwyżej tyle, ile wpłynęło. Suma procentów nie może przekroczyć 100.
- Zmniejszenie wpływu poniżej podzielonej kwoty cofa podział. Usunięcie wpływu usuwa jego części.
- Zapłata zmniejsza saldo i rezerwę razem.

„CashFlo pomaga rezerwować środki według Twoich ustawień. Nie oblicza należnych podatków.” Stawek nie podpowiadamy.
