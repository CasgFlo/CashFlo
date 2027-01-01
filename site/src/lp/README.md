# Strony kampanii

Każdy plik `.html` w tym katalogu staje się stroną `cashflo.cash/lp/<nazwa-pliku>` (bez indeksowania w Google).
Nagłówek wygląda tak jak w poradnikach, wystarczą pola `title`, `lead` i `cta`:

    <!--
    title: Wiesz, ile wydasz w ten weekend?
    lead: Jedno zdanie o problemie, z którym przychodzi ta osoba.
    cta: Sprawdź swój budżet
    -->
    <p>Treść strony.</p>

Pod treścią strona sama dodaje przycisk do kalkulatora i główne wezwanie. Pliki zaczynające się od `_` są pomijane.
