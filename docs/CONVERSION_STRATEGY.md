# Strategia konwersji strony

Strona rozwiązuje jeden problem za darmo. Aplikacja rozwiązuje go codziennie. Płatny plan oszczędza pracę i daje więcej odpowiedzi.

Najważniejszy wskaźnik: **płacący użytkownicy na 1000 odwiedzających**, potem ich utrzymanie.

| Krok klienta | Miejsce na stronie | Zdarzenie |
|---|---|---|
| Rozumie, co to jest | pierwszy ekran z prawdziwym ekranem aplikacji | `landing_view` |
| Dostaje pomoc | kalkulator bez rejestracji | `calculator_start`, `calculator_complete` |
| Widzi, że jutro wynik będzie inny | tekst pod wynikiem, zależny od sytuacji | `calculator_to_app_click` |
| Próbuje | demo na przykładowych danych | `demo_start`, `demo_complete`, `demo_to_app_click` |
| Widzi, co wie Asystent | 4 gotowe pytania | `assistant_question`, `assistant_to_app_click` |
| Sprawdza zakup | 3 gotowe przykłady | `purchase_example` |
| Rozumie Pro | 10 dni bez karty, tabela planów | `pro_view`, `pro_to_app_click` |
| Ufa | bezpieczeństwo, FAQ | – |
| Działa | zapis albo sklep | `waitlist_open`, `app_store_click`, `google_play_click` |

## Zasady

- Wynik kalkulatora nigdy nie wymaga e-maila.
- Gdy komuś brakuje na rachunki, strona pokazuje pomoc i **nie zachęca do aplikacji**.
- Bez liczników czasu, zmyślonych opinii i statystyk.
- Kalkulator nie zapamiętuje kwot ani historii. To rola aplikacji.

## Testy A/B

Jeden naraz: wpisz nazwę w `EXPERIMENT`. Podgląd: `?test=A-naglowek&wariant=b`.

| Test | Oceniaj po |
|---|---|
| `A-naglowek` | `calculator_start` / `landing_view` |
| `B-hero-cta` | `hero_cta_click` / `landing_view` |
| `C-demo-w-hero` | wszystkie kliknięcia do aplikacji / `landing_view` |
| `D-cta-pobierz` (tylko `live`) | kliknięcia sklepu z miejsca `koniec` |
| `E-cta-po-wyniku` | `calculator_to_app_click` / `calculator_complete` |

Kolejność: A, potem E. Zakończ test dopiero po z góry ustalonej liczbie wejść. Przy konwersji 10% i szukanej poprawie do 13% potrzeba około 1800 osób na wariant. Przy mniejszym ruchu więcej dadzą rozmowy z klientami.

Wybór wariantu zapisuje się w przeglądarce (`localStorage`), ale tylko gdy test jest włączony. Przed włączeniem dopisz to do polityki prywatności i sprawdź, czy potrzebna jest zgoda.
