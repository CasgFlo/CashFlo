# Raport z wersji 1.2.0 (1 stycznia 2027)

> Raport sprzed ostatniego etapu. Aktualny stan: [CASHFLO_IMPLEMENTATION_STATUS.md](CASHFLO_IMPLEMENTATION_STATUS.md).

Gałąź `odswiezenie`. Nic nie jest połączone z `main`, wdrożone ani opublikowane.

## 1. Co było gotowe

Trial 10 dni bez karty, przejście na plan darmowy, licznik dni, propozycja przypomnienia, zakładka Asystent, prosta wersja „Czy mogę to kupić?”, kwota na dziś, zakupy przez RevenueCat i Stripe.

## 2. Co zostało poprawione

- Trzy z ośmiu głównych pytań do Asystenta trafiały w złą odpowiedź. Każde ma teraz test po polsku i angielsku.
- Nowy użytkownik widział ujemne „saldo” po pierwszym wydatku. Teraz widzi przycisk do wyliczenia kwoty, a suma wpisów jest podpisana jako suma wpisów.
- „Czy mogę to kupić?” i Asystent liczą tak samo i pokazują skutki, zamiast mówić „tak” albo „nie”.
- Licznik triala zależał od zegara telefonu. Przy zegarze przestawionym do przodu aplikacja mogła bez końca odpytywać serwer. Teraz dni liczy serwer.
- Bez internetu aplikacja odsyłała do logowania. Teraz zostaje zalogowana i mówi, że nie ma danych.
- Przypomnienia: brak podwójnych, cisza po dodaniu wydatku z dowolnego ekranu, czyszczenie po wygaśnięciu sesji, bez kwot na ekranie blokady.
- Spóźniona wiadomość o odnowieniu subskrypcji nie odbiera Pro: serwer najpierw pyta sklep.
- Ceny w wersji przeglądarkowej były wpisane w kod. Teraz pochodzą ze Stripe, a rabat jest z nich wyliczony.
- Przyznanie triala starszym kontom nie zależy już od innych zadań przy starcie serwera.

## 3. Co zostało dodane

Konfiguracja po rejestracji, tabela przed i po zakupie, zapis zakupu po potwierdzeniu, podsumowanie triala, jedna wskazówka naraz, nowy układ ekranu Pro, godzina przypomnienia, statystyki użycia z wyłącznikiem i zestawienie w panelu administratora.

## 4. Ścieżka nowego użytkownika

Ekran powitalny → rejestracja → stan konta → dzień wypłaty → rachunki → oszczędności (opcjonalnie) → „Możesz wydawać około 96 zł dziennie przez najbliższe 12 dni” → ekran główny → pierwszy wydatek → propozycja przypomnienia. Każdy krok można odłożyć i dokończyć później.

## 5. Trial

Datę końca zapisuje serwer przy rejestracji. W jego trakcie pojawia się najwyżej jedna wskazówka, dobrana do tego, czego dana osoba jeszcze nie użyła. Można ją zamknąć. Na 2 dni przed końcem pojawia się spokojna informacja.

## 6. Przejście na plan darmowy

Następuje samo, o wyznaczonej godzinie. Raz pokazuje się podsumowanie z prawdziwych liczb i dwa przyciski. Potem ekran Pro otwiera się tylko wtedy, gdy ktoś wybierze funkcję Pro albo sam go otworzy. Danych nie usuwamy.

## 7. Zakup Pro

Telefon: cena i płatność w sklepie, potwierdzenie przez RevenueCat na serwerze. Przeglądarka: Stripe. Aplikacja sama nie może włączyć Pro.

## 8. Free i Pro

Pełna tabela: [PRODUCT_FEATURES.md](PRODUCT_FEATURES.md).

## 9. Do sprawdzenia na telefonie

Lista: [TESTY-TELEFON.md](TESTY-TELEFON.md). Przypomnienia, blokada i zakupy nie były uruchomione na prawdziwym urządzeniu.

## 10. Integracje do skonfigurowania

- **RevenueCat i Google Play:** produkty, klucze i webhook ([WYDANIE.md](WYDANIE.md)). Bez webhooka nie powstają zdarzenia zakupu.
- **Stripe** (tylko przeglądarka): dodaj zdarzenie `invoice.paid`.
- **App Store:** konto Apple Developer.
- **`BETA_PRO_UNTIL` na Railway:** ustaw przed wdrożeniem. Trial liczy się po tej dacie. Późniejsze przesunięcie daty zjada część triala osób, które już go mają.

## 11. Przed publikacją

1. Wdrożenie serwera i stron prawnych, potem aplikacji.
2. Testy na telefonie.
3. Adres usługodawcy w regulaminie i polityce.
4. Typ konta w Google Play (główne ryzyko, [SKLEPY.md](SKLEPY.md)).
5. Prawnik lub księgowa przed włączeniem płatności.

Znane ograniczenie: kto usunie konto i założy je od nowa, dostanie trial jeszcze raz. Zablokowanie tego wymagałoby trzymania śladu po usuniętym koncie, więc tego nie robimy.

Odłożone: powiadomienia o limicie, podsumowaniu miesiąca i końcu triala. Najpierw sprawdzamy na telefonie obecne.

## 12. Dla zespołu strony

- Jedyne źródło funkcji i limitów: [PRODUCT_FEATURES.md](PRODUCT_FEATURES.md), razem z listą haseł, których nie wolno używać.
- Zakładka nazywa się „Asystent” (po angielsku „Assistant”).
- Polityka prywatności opisuje teraz statystyki użycia. Strony `/prywatnosc`, `/privacy`, `/regulamin` i `/terms` trzeba zachować, bo linkują do nich aplikacja i sklepy.

## Wyniki testów

Zob. ostatni przebieg CI na gałęzi: testy serwera na prawdziwej bazie MongoDB, sprawdzenie typów, tłumaczeń i regulaminu, budowa aplikacji.
