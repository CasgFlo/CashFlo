# Strona cashflo.cash

Statyczna strona bez frameworka. `site/build.py` składa ją z `site/src` do `site/public`, a Caddy ją serwuje. Gotowe pliki są w repozytorium, więc wdrożenie nie wymaga budowania.

## Uruchomienie lokalne

    python3 site/build.py
    python3 -m http.server 8080 -d site/public      # http://localhost:8080

Przy zwykłym `http.server` angielskie skróty (`/privacy`, `/terms`, `/delete-account`) nie działają, bo przepisuje je dopiero Caddy. Tak samo jak na produkcji: `docker build -t www site && docker run -p 8080:8080 www`.

## Co gdzie jest

| Plik | Do czego |
|---|---|
| `site/config.json` | wszystkie przełączniki strony |
| `site/src/home.html` | treść strony głównej |
| `site/src/pytania.html` | szybkie odpowiedzi; na głównej są wiersze 1, 3 i 4 |
| `site/src/poradnik/*.html` | artykuły |
| `site/src/lp/*.html` | strony kampanii, patrz `site/src/lp/README.md` |
| `site/src/asystent.json` | rozmowy z Asystentem. Nie pisz ich ręcznie: `python3 site/tests/asystent.py --zapisz` |
| `site/src/testy.json` | warianty testów A/B |
| `site/src/opinie.json` | prawdziwe opinie (puste) |
| `site/public/logika.js` | obliczenia kalkulatora i demo |
| `site/public/kalkulator.js`, `demo.js`, `site.js` | obsługa ekranu, pomiar, menu |
| `site/public/regulamin`, `terms-en` | powstają z `frontend/locales/legal.ts` przez `node frontend/scripts/build-terms.js` |

Pliki `index.html` strony głównej, `/poradnik` i `/dziekujemy` nadpisuje `build.py`. Zmieniaj źródła.

## Ustawienia (`site/config.json`)

| Nazwa | Znaczenie |
|---|---|
| `APP_STATUS` | `prelaunch`: zapis na premierę. `live`: pobieranie ze sklepów |
| `WAITLIST_URL` | formularz Tally |
| `APP_STORE_URL`, `GOOGLE_PLAY_URL` | pusty adres oznacza brak przycisku. W trybie `live` potrzebny jest co najmniej jeden |
| `MONTHLY_PRICE`, `YEARLY_PRICE` | np. `"19,99"`. Oszczędność planu rocznego liczy się sama |
| `PRICING_ENABLED` | pokazuje cennik; bez cen budowa się zatrzyma |
| `TRIAL_DAYS` | musi być takie jak `TRIAL_DAYS` w `backend/server.py`; `0` usuwa wzmianki |
| `TRIAL_CONFIRMED` | `false`: „Na start planujemy…”. `true` dopiero, gdy okres próbny działa u użytkowników |
| `TESTIMONIALS_ENABLED` | wymaga wpisów w `opinie.json` z polami `tekst`, `autor`, `zrodlo` |
| `ANALYTICS_ENABLED` | patrz `ANALYTICS.md` |
| `EXPERIMENT` | nazwa jednego testu z `testy.json` albo pusty tekst |
| `SITE_VERSION` | trafia do zdarzeń pomiaru |

Próba bez zmiany plików: `python3 site/build.py --out /tmp/proba --set APP_STATUS=live --set GOOGLE_PLAY_URL=https://...`

## Sekcje oparte na aplikacji

- **Asystent:** odpowiedzi liczy wcześniej `backend/advisor.py` na danych przykładowych. Strona nie łączy się z Asystentem.
- **„Czy mogę to kupić?”:** trzy gotowe ceny, średnia na dzień do wypłaty (`zakup` w `logika.js`). Aplikacja podaje kwotę „od jutra”, czyli na liczbę dni mniejszą o jeden.
- **Plan darmowy i Pro:** tabela `PLANY` w `build.py`, odpowiednik `frontend/utils/pro.ts`.
- **Kwoty:** wszędzie co do grosza. Kwota do wydania jest ucinana w dół do grosza, brakująca podnoszona w górę, a reszta z dzielenia jest pokazana.
- **Nazwa:** strona pisze CashFlo. Regulamin powstaje z tekstów aplikacji, a `build-terms.js` zmienia tylko zapis nazwy.

## Nowy artykuł

Skopiuj dowolny plik z `src/poradnik`, zmień nagłówek i treść, uruchom `build.py`. Kategorie: Budżet domowy, Oszczędzanie, Codzienne wydatki, Nawyki finansowe, Planowanie finansów. `ekran` to nazwa obrazu z `public/img`. Artykuł sam trafia do centrum wiedzy, mapy strony i linków „Czytaj dalej”. O stronie głównej decyduje lista `GLOWNE` w `build.py` (najwyżej 4).

## Testy

    node --test site/tests/logika.test.js                 # obliczenia, w tym zgodność demo z backend/spending.py
    python3 site/tests/asystent.py                        # odpowiedzi Asystenta i limity planów zgodne z aplikacją
    pip install playwright && playwright install chromium
    python3 site/tests/przegladarka.py                    # 9 szerokości, linki, kalkulator, demo, pomiar

Test w przeglądarce blokuje połączenia zewnętrzne, więc nic nie trafia do listy oczekujących.
