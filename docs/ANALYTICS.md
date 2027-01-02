# Pomiar

Stan: **wyłączony**. Strona nic nie wysyła i nie ma żadnych trackerów. Podgląd zdarzeń: `?debug=pomiar` i konsola przeglądarki.

## Włączenie

1. Wybierz dostawcę. Najprościej taki bez cookies. Porównaj umowę powierzenia, miejsce danych i cenę.
2. Zaktualizuj politykę prywatności (dziś mówi, że nie używamy zewnętrznych narzędzi analitycznych) i ustal, czy potrzebna jest zgoda.
3. Dodaj plik z funkcją łączącą, załaduj go w `build.py` **przed** `site.js`:

       window.cashfloAnalytics = (nazwa, pola) => dostawca.track(nazwa, pola);

4. Ustaw `ANALYTICS_ENABLED: true` i zbuduj stronę. Dopisz adres narzędzia do `Content-Security-Policy` w `site/Caddyfile`, inaczej przeglądarka je zablokuje.

## Zdarzenia

`landing_view`, `hero_cta_click`, `calculator_start`, `calculator_complete`, `calculator_to_app_click`, `demo_start`, `demo_interaction`, `demo_complete`, `demo_to_app_click`, `article_view`, `article_complete`, `article_to_app_click`, `waitlist_open`, `waitlist_submit_success`, `app_store_click`, `google_play_click`, `assistant_question`, `assistant_to_app_click`, `purchase_example`, `pro_view`, `pro_to_app_click`, `pricing_view`, `subscription_cta_click`

Pola: `miejsce`, `strona`, `akcja`, `sciezka`, `wersja`, `test`, `wariant`, `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`. Inne `site.js` odrzuca. Kwoty, wynik i scenariusz kalkulatora nie są przekazywane. Nie wpisuj danych osobowych do UTM.

UTM nie przechodzi na kolejne podstrony, bo strona niczego nie zapamiętuje. Źródło wizyty połączy dostawca analityki.

## Zapis na listę

`waitlist_open` to tylko otwarcie formularza. Żeby liczyć udane zapisy, ustaw w Tally przekierowanie po wysłaniu na `https://cashflo.cash/dziekujemy`. Ta strona zgłasza `waitlist_submit_success`. Wejście wprost na adres też się policzy, więc porównuj z liczbą zgłoszeń w Tally.

## Instalacje i płatności (do zrobienia)

Kliknięcie sklepu nie jest instalacją. Pełny obraz da połączenie:

| Etap | Źródło |
|---|---|
| Instalacja | Google Play Console (parametr `referrer`), App Store Connect (`ct`, wymaga też `pt`, identyfikatora dostawcy) |
| Aktywacja | backend: konto i pierwsza kwota na dziś |
| Zakup, odnowienie, rezygnacja | RevenueCat (webhook już działa w backendzie) |

Strona dodaje kampanię do linków sklepów, gdy wejście miało UTM. W Google Play to `referrer`, w App Store `ct` z nazwą kampanii. Apple pokaże kampanię dopiero po dopisaniu `pt` do `APP_STORE_URL`.
