// Demonstracja na stałych, przykładowych danych. Liczy tak samo jak aplikacja, niczego nie zapisuje.
(() => {
  'use strict';
  const C = window.CashFlo, $ = (id) => document.getElementById(id);
  if (!$('demo-telefon')) return;
  const track = window.cashfloTrack || (() => {});
  const { zl } = C, wDol = (n) => zl(C.wDol(n)), wGore = (n) => zl(C.wGore(n));
  const START = { konto: 2640, rachunki: 1188, odklada: 300, dni: 12, wydanoDzis: 0 };
  const AKCJE = {
    kawa: { nazwa: 'Kawa', kat: 'Jedzenie i Picie', kwota: -15 },
    zakupy: { nazwa: 'Zakupy spożywcze', kat: 'Jedzenie i Picie', kwota: -120 },
    przychod: { nazwa: 'Dodatkowy przychód', kat: 'Inne przychody', kwota: 500 },
    rachunek: { nazwa: 'Nowy rachunek', kat: 'Stała płatność przed wypłatą', kwota: -49, rachunek: true },
  };
  let stan, historia, animacja;
  const spokojnie = matchMedia('(prefers-reduced-motion: reduce)');

  function wyjasnij(id, przed, po) {
    const na = (p) => (p.status === 'ponad' ? `przekroczenie o ${wGore(p.ponad)}` : wDol(p.dzis));
    if (id === 'przychod') return `500 zł nie znika w jeden dzień: rozkłada się na ${START.dni} dni do wypłaty. Kwota na dziś: było ${na(przed)}, jest ${na(po)}.`;
    if (id === 'rachunek') return `Rachunek za 49 zł odjęliśmy od razu, zanim przyjdzie termin. Kwota na dziś: było ${na(przed)}, jest ${na(po)}.`;
    if (po.status === 'ponad') return `Dziś wydano ${wGore(po.ponad)} ponad plan. Spokojnie: od jutra ${wDol(po.jutro)} dziennie i wystarczy do wypłaty.`;
    return `${AKCJE[id].nazwa} za ${zl(-AKCJE[id].kwota)}: dziś zostaje Ci ${wDol(po.dzis)} zamiast ${wDol(przed.dzis)}.`;
  }

  function licznik(od, doKwoty, format) {
    cancelAnimationFrame(animacja);
    if (spokojnie.matches || od === doKwoty) { $('d-kwota').textContent = format(doKwoty); return; }
    const t0 = performance.now();
    const krok = (t) => {
      const x = Math.min((t - t0) / 450, 1), e = 1 - (1 - x) ** 3;
      $('d-kwota').textContent = x < 1 ? zl(Math.round(od + (doKwoty - od) * e)) : format(doKwoty);
      if (x < 1) animacja = requestAnimationFrame(krok);
    };
    animacja = requestAnimationFrame(krok);
  }

  function rysuj(przed) {
    const p = C.planDnia(stan), ponad = p.status === 'ponad';
    $('d-nazwa').textContent = ponad ? 'Dziś przekroczone o' : 'Możesz dziś wydać';
    const wartosc = (x) => (x.status === 'ponad' ? x.ponad : x.dzis);
    licznik(przed && przed.status === p.status ? wartosc(przed) : wartosc(p), wartosc(p), ponad ? wGore : wDol);
    $('d-szczegol').textContent = ponad ? `Od jutra ${wDol(p.jutro)} dziennie i wystarczy do wypłaty.`
      : (stan.wydanoDzis ? `Dziś wydano ${zl(stan.wydanoDzis)} z ${wDol(p.naDzien)} · ` : '') + `${stan.dni} dni do wypłaty`;
    $('d-stan').textContent = zl(stan.konto); $('d-rachunki').textContent = zl(stan.rachunki); $('d-odkladasz').textContent = zl(stan.odklada);
    $('d-historia').replaceChildren(...historia.map(({ nazwa, kat, kwota }) => {
      const li = document.createElement('li'), t = document.createElement('span'), m = document.createElement('small'), k = document.createElement('b');
      t.textContent = nazwa; m.textContent = kat; t.append(m);
      k.textContent = (kwota > 0 ? '+' : '−') + zl(Math.abs(kwota)); if (kwota > 0) k.className = 'plus';
      li.append(t, k); return li;
    }));
    $('d-pusto').hidden = historia.length > 0;
    return p;
  }

  function zacznij() {
    stan = { ...START }; historia = [];
    document.querySelectorAll('[data-akcja]').forEach((b) => { b.disabled = false; });
    $('d-wyjasnienie').textContent = 'Wybierz, co się dzisiaj wydarzyło, i patrz na kwotę w telefonie.';
    $('d-reset').hidden = true; $('d-cta').hidden = true;
    rysuj();
  }

  document.querySelectorAll('[data-akcja]').forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.akcja, a = AKCJE[id], przed = C.planDnia(stan);
    if (!historia.length) track('demo_start');
    track('demo_interaction', { akcja: id });
    if (a.rachunek) stan.rachunki -= a.kwota;
    else { stan.konto += a.kwota; if (a.kwota < 0) stan.wydanoDzis -= a.kwota; }
    historia.unshift(a);
    b.disabled = true;
    $('d-reset').hidden = false;
    $('d-wyjasnienie').textContent = wyjasnij(id, przed, rysuj(przed));
    if (historia.length === 2) { $('d-cta').hidden = false; track('demo_complete'); }
    if (document.activeElement === document.body || document.activeElement === b) $('d-wyjasnienie').focus({ preventScroll: true });
  }));
  $('d-reset').addEventListener('click', () => { zacznij(); document.querySelector('[data-akcja]').focus(); });
  zacznij();
})();

// Asystent: kilka gotowych rozmów z odpowiedziami policzonymi wcześniej przez kod aplikacji (site/tests/asystent.py)
(() => {
  'use strict';
  const dane = document.getElementById('asystent-dane'), okno = document.getElementById('a-rozmowa');
  if (!dane || !okno) return;
  const rozmowy = JSON.parse(dane.textContent), track = window.cashfloTrack || (() => {});
  const el = (tag, text, cls) => Object.assign(document.createElement(tag), { textContent: text, className: cls || '' });
  let czeka;
  document.querySelectorAll('[data-pytanie]').forEach((b) => b.addEventListener('click', () => {
    const r = rozmowy[b.dataset.pytanie];
    document.querySelectorAll('[data-pytanie]').forEach((x) => x.setAttribute('aria-pressed', x === b));
    const on = el('div', '', 'on');
    const pokaz = () => on.replaceChildren(el('b', r.tytul), ...r.wiersze.map((w) => el('p', w)));
    clearTimeout(czeka);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) pokaz();
    else { on.append(el('p', 'Liczę…')); czeka = setTimeout(pokaz, 450); }
    okno.replaceChildren(el('p', r.pytanie, 'ja'), on);
    track('assistant_question', { akcja: 'pytanie-' + b.dataset.pytanie });
  }));
})();

// „Czy mogę to kupić?”: trzy gotowe przykłady. Własne ceny sprawdza się w aplikacji.
(() => {
  'use strict';
  const C = window.CashFlo, $ = (id) => document.getElementById(id), track = window.cashfloTrack || (() => {});
  if (!$('z-moneta')) return;
  document.querySelectorAll('[data-zakup]').forEach((b) => b.addEventListener('click', () => {
    const w = C.zakup(1152, 12, +b.dataset.zakup), brak = w.brakuje > 0;
    document.querySelectorAll('[data-zakup]').forEach((x) => x.setAttribute('aria-pressed', x === b));
    $('z-moneta').classList.toggle('brak', brak);
    $('z-moneta').style.setProperty('--s', brak ? 0.753 : Math.sqrt(w.po / w.przed).toFixed(3));
    $('z-kwota').textContent = C.zl(brak ? w.brakuje : w.po);
    $('z-opis').textContent = brak ? 'zabraknie' : 'dziennie';
    $('z-wynik').textContent = brak ? `Lepiej poczekać do wypłaty: zabraknie ${C.zl(w.brakuje)}.` : `Jeden zakup zmniejszy Twój dzienny budżet o ${C.zl(w.mniej)}.`;
    $('z-dzialanie').textContent = brak ? '1152 zł − 1499 zł = −347 zł' : `(1152 zł − ${b.dataset.zakup} zł) ÷ 12 dni = ${C.zl(w.po)}${C.zakup(1152, 12, +b.dataset.zakup).zostaje - w.po * 12 > 0.004 ? `, zostaje ${C.zl(w.zostaje - w.po * 12)}` : ''}`;
    track('purchase_example', { akcja: 'zakup-' + b.dataset.zakup });
  }));
})();
