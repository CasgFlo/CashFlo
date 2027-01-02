# Cashflo: nadwyżki dni

Ekran: `app/day.tsx`. Serwer: „CLOSING THE DAY” w `backend/money_routes.py`.

## Zapis dnia (kolekcja `days`, jeden na dzień)

| Pole | Znaczenie |
|---|---|
| `start_plan` | plan z początku dnia; nie zmienia się (wyjątek: dzień pierwszej konfiguracji, zanim pojawi się wydatek) |
| `plan`, `corrections` | plan po korekcie salda, rachunku albo wpływie, z historią |
| `status` | `open` (szacunek) albo `confirmed` |
| `spent`, `surplus`, `choice`, `saved`, `target` | wynik potwierdzony przez użytkownika |
| `rev`, `synced` | numer wersji i znak, że rezerwa jest z nią zgodna |

**Nadwyżka to nie oszczędność.** To część planu, której nie wydano. Oszczędnością staje się po odłożeniu.

## Trzy tryby (plan 96 zł, wydatki 60 zł, 12 dni)

| Tryb | Odłożone | Następny dzień |
|---|---|---|
| Elastyczny (domyślny) | 0 zł | 99,27 zł |
| Oszczędny | 36 zł | 96 zł |
| Po równo | 18 zł | 97,63 zł |

Wybór po każdym dniu jest darmowy. Automatyczny podział i inne proporcje są w Pro. Zmiana trybu nie rusza wcześniejszych pieniędzy. Odkładanie nie zmienia salda.

## Zasady

- Bez potwierdzenia wynik jest szacunkiem i nie daje osiągnięć ani gratulacji.
- Dzień można zamknąć do 14 dni wstecz.
- Zmiana wpisu po zamknięciu: aplikacja pokazuje różnicę i czeka na decyzję. Przenosi tylko różnicę.
- Dwa kliknięcia albo dwa telefony dają jedno potwierdzenie (porównanie `rev`).
- Odkładamy najwyżej tyle, ile naprawdę jest wolne.
- Cel trzymany na innym koncie nie przyjmie nadwyżki. Potrzebny jest przelew.
- Przekroczenie: spokojny komunikat, ile mniej dziennie wystarczy. Gdy pieniędzy brakuje, zamiast rady pokazujemy niedobór.
