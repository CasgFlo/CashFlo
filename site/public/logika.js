// Obliczenia kalkulatora i demo. Bez dostępu do strony, sieci i pamięci przeglądarki, więc można je testować osobno.
(function (root) {
  'use strict';
  const MAX = 1e9;

  /** "2 640,50 zł", "2.640,50", "2640.5" -> 2640.5; puste -> null; inne -> NaN */
  function kwota(text) {
    let s = String(text == null ? '' : text).replace(/[\s\u00a0\u202f]|zł|pln/gi, '').replace(/−/g, '-');
    if (s === '') return null;
    const comma = s.lastIndexOf(','), dot = s.lastIndexOf('.');
    if (comma >= 0 && dot >= 0) s = comma > dot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    else if (comma >= 0) s = s.replace(',', '.');
    else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
  }

  /** Liczba dni kalendarzowych między datami; zmiana czasu i lata przestępne nie mają znaczenia. */
  function dni(od, doDnia) {
    const d = (x) => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate());
    return Math.round((d(doDnia) - d(od)) / 864e5);
  }

  function data(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if (!m) return null;
    const d = new Date(+m[1], m[2] - 1, +m[3]);
    return d.getMonth() === m[2] - 1 ? d : null;
  }

  const iso = (d) => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  const plus = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

  /** Najbliższy po dzisiejszym dzień miesiąca; 0 to ostatni dzień miesiąca, a 31 w krótkim miesiącu też nim jest. */
  function najblizszy(dzien, dzis) {
    for (let i = 0; i < 3; i++) {
      const last = new Date(dzis.getFullYear(), dzis.getMonth() + i + 1, 0).getDate();
      const d = new Date(dzis.getFullYear(), dzis.getMonth() + i, dzien === 0 ? last : Math.min(dzien, last));
      if (dni(dzis, d) > 0) return d;
    }
  }

  const gr = (n) => Math.round(n * 100);
  // Grosza nie da się podzielić. Kwotę do wydania ucinamy w dół do grosza, żeby nigdy nie obiecać za dużo, a brakującą w górę.
  const wDol = (n) => Math.floor(n * 100 + 1e-6) / 100, wGore = (n) => Math.ceil(n * 100 - 1e-6) / 100;

  /**
   * pola: { stan, rachunki, oszczednosci, dzienne } jako liczby albo null (puste), wyplata i dzis jako Date.
   * Wynik: { bledy } albo { stan: 'brak' } albo pełne obliczenie ze scenariuszem:
   *   niedobor (A), granica (B), nadwyzka (C), rachunki (D), oszczednosci (D: rachunki się mieszczą), bez-prognozy (E)
   */
  function oblicz(pola, dzis) {
    const bledy = {};
    for (const k of ['stan', 'rachunki', 'oszczednosci', 'dzienne']) {
      const v = pola[k];
      if (v === null || v === undefined) continue;
      if (Number.isNaN(v)) bledy[k] = 'Wpisz kwotę cyframi, np. 2640 albo 2640,50.';
      else if (k !== 'stan' && v < 0) bledy[k] = 'Wpisz kwotę bez minusa.';
      else if (Math.abs(v) > MAX) bledy[k] = 'Ta kwota jest za duża. Sprawdź, czy nie ma w niej dodatkowych cyfr.';
    }
    const n = pola.wyplata ? dni(dzis, pola.wyplata) : null;
    if (n !== null && n === 0) bledy.wyplata = 'Wypłata jest dzisiaj? Wpisz dzień następnej i podaj stan konta już z wypłatą.';
    else if (n !== null && n < 0) bledy.wyplata = 'Ta data już minęła. Wybierz dzień następnej wypłaty.';
    else if (n > 366) bledy.wyplata = 'Wybierz datę w ciągu najbliższego roku.';
    if (Object.keys(bledy).length) return { bledy };
    if (pola.stan === null || pola.stan === undefined || n === null) return { stan: 'brak' };

    const stan = gr(pola.stan), rachunki = gr(pola.rachunki || 0), odklada = gr(pola.oszczednosci || 0);
    const wolne = stan - rachunki - odklada;
    const w = {
      dni: n, konto: stan / 100, rachunki: rachunki / 100, oszczednosci: odklada / 100, dostepne: wolne / 100,
      dziennie: Math.max(Math.floor(wolne / n), 0) / 100, reszta: wolne > 0 ? (wolne % n) / 100 : 0, prognoza: null,
    };
    if (wolne < 0) {
      if (stan - rachunki < 0) return { ...w, scenariusz: 'rachunki', brakuje: (rachunki - stan) / 100 };
      return { ...w, scenariusz: 'oszczednosci', brakuje: -wolne / 100, mozeOdlozyc: (stan - rachunki) / 100 };
    }
    if (pola.dzienne === null || pola.dzienne === undefined) return { ...w, scenariusz: 'bez-prognozy' };
    const dzienne = gr(pola.dzienne), zostanie = wolne - dzienne * n;
    w.prognoza = zostanie / 100;
    w.dzienne = dzienne / 100;
    if (zostanie < 0) {
      return { ...w, scenariusz: 'niedobor', brakuje: -zostanie / 100, ogranicz: Math.ceil(-zostanie / n) / 100, koniec: plus(dzis, Math.floor(wolne / dzienne)) };
    }
    return { ...w, scenariusz: zostanie <= wolne * 0.1 ? 'granica' : 'nadwyzka' };
  }

  /** Kwota na dziś tak, jak liczy ją aplikacja (backend/spending.py, build_plan). */
  function planDnia({ konto, rachunki, odklada, dni: n, wydanoDzis }) {
    const wolne = konto - rachunki - odklada;
    const naDzien = Math.max((wolne + wydanoDzis) / n, 0);
    const zostaje = naDzien - wydanoDzis;
    return {
      status: wolne < 0 ? 'brak' : zostaje < 0 ? 'ponad' : 'ok', wolne, naDzien,
      dzis: Math.max(zostaje, 0), ponad: Math.max(-zostaje, 0), jutro: n > 1 ? Math.max(wolne / (n - 1), 0) : null,
    };
  }

  /** Przykład „Czy mogę to kupić?”: średnia kwota na dzień do wypłaty przed zakupem i po nim. */
  function zakup(dostepne, n, cena) {
    const zostaje = dostepne - cena, przed = wDol(dostepne / n), po = wDol(Math.max(zostaje, 0) / n);
    return { przed, po, zostaje, mniej: gr(przed - po) / 100, brakuje: Math.max(-zostaje, 0) };
  }

  /** Zawsze dokładnie: "96 zł", "54,41 zł". Bez zaokrąglania do pełnych złotych. */
  const zl = (n) => {
    const k = gr(n);
    return (k / 100).toLocaleString('pl-PL', { useGrouping: 'always', minimumFractionDigits: k % 100 ? 2 : 0, maximumFractionDigits: 2 }).replace(/\s/g, '\u00a0') + '\u00a0zł';
  };
  const slowoDni = (n) => (n === 1 ? '1\u00a0dzień' : n + '\u00a0dni');

  const api = { kwota, dni, data, iso, plus, najblizszy, oblicz, planDnia, zakup, wDol, wGore, zl, slowoDni };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CashFlo = api;
})(typeof self !== 'undefined' ? self : this);
