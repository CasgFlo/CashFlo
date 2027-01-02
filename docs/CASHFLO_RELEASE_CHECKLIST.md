# Cashflo: lista przed publikacją

Kolejność ma znaczenie. Punkty **[Dawid]** wymagają Twojej decyzji albo konta.

## 1. Przed wdrożeniem serwera

- [ ] **[Dawid]** Zgoda na wdrożenie. Dziś nic nie jest wdrożone.
- [ ] Kopia zapasowa produkcyjnej bazy i próba jej odtworzenia.
- [ ] **[Dawid]** Wartość `BETA_PRO_UNTIL` na Railway. Trial liczy się po tej dacie.
- [ ] **[Dawid]** Osobny serwer testowy z pustą bazą? Najbezpieczniejszy sposób na testy telefonu, może zwiększyć rachunek Railway.
- [ ] Zielone CI ostatniej zmiany.

## 2. Testy na telefonie

- [ ] Cała lista [TESTY-TELEFON.md](TESTY-TELEFON.md) na Androidzie (plik `preview`).
- [ ] iPhone: wersja w Safari albo TestFlight po założeniu Apple Developer (99 USD rocznie).

## 3. Sprawy formalne

- [ ] **[Dawid]** Adres usługodawcy w regulaminie i polityce prywatności.
- [ ] **[Dawid]** Rodzaj konta w Google Play. Aplikacje finansowe Google kieruje na konta organizacji (D-U-N-S); konto osobiste to główne ryzyko odrzucenia.
- [ ] **[Dawid]** Prawnik lub księgowa przed włączeniem płatności.
- [ ] Nowe odpowiedzi w formularzach sklepów ([SKLEPY.md](SKLEPY.md)): dochody, konta i rezerwy to nadal „inne informacje finansowe”.

## 4. Płatności

- [ ] **[Dawid]** RevenueCat i produkty w Google Play ([WYDANIE.md](WYDANIE.md)). Cena docelowa 19,99 zł miesięcznie.
- [ ] Zakup testowy, anulowanie, wygaśnięcie, przywrócenie.

## 5. Wydanie

- [ ] Połączenie `odswiezenie` z `main` po Twojej zgodzie.
- [ ] Najpierw serwer i strony prawne, potem aplikacja. Stara aplikacja działa z nowym serwerem.
- [ ] Nowe `versionCode` i `buildNumber`, podpisana paczka w EAS.
- [ ] Test zamknięty Google (12 osób przez 14 dni), jeśli konto jest osobiste i nowe.
- [ ] Nowe zrzuty do sklepu.

## Wycofanie

Zmiany bazy tylko dodają pola i kolekcje, więc poprzednia wersja serwera uruchomi się na tej samej bazie i nic nie zginie. Trzeba jednak wiedzieć:

- stary serwer nie zna kont, przelewów i rezerw, więc do powrotu nowej wersji kwota na dziś będzie wyższa o te pieniądze;
- plan z liczbą dni zamiast wypłaty pokaże się jako nieustawiony;
- niepotwierdzone wypłaty stary serwer dopisze sam;
- częstotliwości „co 2 tygodnie”, „dwa razy w miesiącu” i własną stary serwer potraktuje jak miesięczne.

Dlatego przed wycofaniem zrób kopię, a samo wycofanie wykonaj w ciągu pierwszych dni.


## Dane usługodawcy i serwer testowy (2 stycznia 2027)

- [x] Regulamin i polityka prywatności: Dawid Trzeciak, Mrowla 64a, 36-054 Mrowla, kontakt@cashflo.cash (aplikacja i strona na tej gałęzi).
- [ ] Sprawdzić, że skrzynka kontakt@cashflo.cash odbiera wiadomości.
- [x] Zmiany z `main` (poprawki bezpieczeństwa serwera i nowa strona) połączone z tą gałęzią.
- [x] Serwer testowy: projekt „CashFlo test” na Railway, adres https://api-test-test-7580e025.up.railway.app, osobna pusta baza, gałąź `odswiezenie`. Koszt ok. 3–5 USD miesięcznie. Usunąć po testach.
- [ ] Wersja testowa na Androida z adresem serwera testowego (profil `test` w `eas.json`).
