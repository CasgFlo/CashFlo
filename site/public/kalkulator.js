// Kalkulator na stronie głównej. Kwoty zostają w tej karcie: nic ich nie wysyła ani nie zapisuje.
(() => {
  'use strict';
  const C = window.CashFlo, $ = (id) => document.getElementById(id);
  const form = $('kalkulator-form');
  if (!form) return;
  const POLA = { stan: 'k-stan', rachunki: 'k-rachunki', oszczednosci: 'k-odkladam', dzienne: 'k-zwykle' };
  const PRZYKLAD = { stan: 2640, rachunki: 1188, oszczednosci: 300, dzienne: 110 };
  const track = window.cashfloTrack || (() => {});
  const dzis = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
  const dzienMiesiaca = (d) => d.toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' });
  const { zl, slowoDni } = C;

  // tytuł, wyjaśnienie, wskazówka, pytanie o aplikację, dlaczego aplikacja
  const TEKSTY = {
    niedobor: (w) => [`Przy obecnym tempie wydatków zabraknie Ci ${zl(w.brakuje)}.`,
      `Wystarczy ograniczyć wydatki średnio o ${zl(w.ogranicz)} dziennie, aby zmieścić się w planie. Bez zmian pieniądze skończą się około ${dzienMiesiaca(w.koniec)}.`,
      'Wybierz jedną rzecz, z której łatwo zrezygnować do wypłaty, np. jedzenie na wynos. Jedna zmiana jest łatwiejsza niż pięć.',
      'A co, jeśli jutro wydasz więcej?', 'CashFlo pamięta rachunki i przelicza kwotę po każdym zapisanym wydatku. Gdy tempo jest za szybkie, uprzedzi Cię wcześniej.'],
    granica: (w) => ['Twój budżet się domyka, ale margines jest niewielki.',
      `Do wypłaty może zostać Ci ${zl(w.prognoza)}. Jeden niespodziewany wydatek wystarczy, żeby to zmienić.`,
      'Sprawdź, czy o żadnym rachunku nie zapomnieliśmy. To najczęstszy powód, dla którego domknięty budżet się rozjeżdża.',
      'Nie licz tego codziennie od nowa.', 'Przy małym marginesie liczy się każdy dzień. CashFlo po każdym wydatku pokaże, ile naprawdę zostało.'],
    nadwyzka: (w) => [`Do wypłaty może zostać Ci dodatkowe ${zl(w.prognoza)}.`,
      `Tyle zostanie, jeśli utrzymasz obecne tempo wydatków.${w.oszczednosci ? ' To kwota ponad to, co już planujesz odłożyć.' : ''}`,
      'Przelej część tej kwoty na oszczędności już dziś. Odłożone na końcu miesiąca zwykle znika wcześniej.',
      'Twój budżet może aktualizować się razem z Tobą.', 'W CashFlo ustawiasz, ile chcesz odłożyć, a kwota na dziś od razu to uwzględnia.'],
    'bez-prognozy': (w) => [w.dziennie ? `Masz ${zl(w.dostepne)} na ${slowoDni(w.dni)}.` : 'Te pieniądze mają już swoje przeznaczenie.',
      w.dziennie ? `To ${zl(w.dziennie)} dziennie, już po odjęciu rachunków${w.oszczednosci ? ' i oszczędności' : ''}.` : 'Po opłaceniu rachunków nie zostaje kwota na codzienne wydatki. Sprawdź, czy coś można przesunąć za wypłatę.',
      w.dziennie ? 'Dodaj w formularzu, ile zwykle wydajesz dziennie. Zobaczysz, czy wystarczy do wypłaty.' : 'Zacznij od rachunku z najpóźniejszym terminem. Zwykle najłatwiej go przesunąć.',
      'Miej tę kwotę zawsze pod ręką.', 'Jutro będzie inna, bo zmieni się stan konta i liczba dni. CashFlo przelicza ją za Ciebie.'],
    oszczednosci: (w) => ['Na rachunki wystarczy, ale nie na całe oszczędności.',
      w.mozeOdlozyc ? `Żeby wszystko się zmieściło, odłóż najwyżej ${zl(w.mozeOdlozyc)}, a lepiej mniej, bo z tej kwoty opłacisz też jedzenie i dojazdy.` : 'Po opłaceniu rachunków nic nie zostaje, więc odkładanie może poczekać do wypłaty.',
      'Mniejsza kwota w tym miesiącu to korekta planu, a nie porażka. Po wypłacie możesz wrócić do poprzedniej.',
      'Plan, który dopasowuje się do miesiąca.', 'W CashFlo zmieniasz kwotę oszczędności i od razu widzisz, ile zostaje na każdy dzień.'],
    rachunki: (w) => [`Na rachunki do wypłaty brakuje ${zl(w.brakuje)}.`,
      'To trudna sytuacja, ale wiesz o niej przed terminami, więc masz jeszcze możliwości:',
      ['Najpierw zabezpiecz mieszkanie, prąd i jedzenie.', 'Zadzwoń do dostawcy przed terminem i poproś o późniejszą datę albo raty.', 'Na chwilę wstrzymaj odkładanie i subskrypcje.'], null, null],
  };

  const ring = (id, od, ile) => { const s = $(id).style; s.strokeDasharray = `${Math.max(ile, 0)} 100`; s.strokeDashoffset = -od; };
  let zaczete = false, skonczone = false, czytaj;

  function pokaz(w, przyklad) {
    const calosc = Math.max(w.konto, w.rachunki + w.oszczednosci, 1);
    const a = (w.rachunki / calosc) * 100, b = (w.oszczednosci / calosc) * 100;
    ring('r-rachunki', 0, a); ring('r-odkladam', a, b); ring('r-zycie', a + b, 100 - a - b);
    // Przy niedoborze moneta pokazuje, ile brakuje, a nie mylące „0 zł dziennie”
    const brak = w.scenariusz === 'rachunki' || w.scenariusz === 'oszczednosci';
    $('k-moneta').classList.toggle('none', brak || !w.dziennie);
    const duza = brak ? zl(w.brakuje) : zl(w.dziennie);
    $('k-nad').textContent = brak ? 'Brakuje' : 'Możesz wydawać';
    $('k-kwota').textContent = duza;
    $('k-kwota').className = duza.length > 11 ? 'xl' : duza.length > 7 ? 'long' : '';
    $('k-opis').textContent = brak ? (w.scenariusz === 'rachunki' ? 'na rachunki do wypłaty' : 'do planowanych oszczędności') : `dziennie, ${slowoDni(w.dni)} do wypłaty`;
    $('k-w-stan').textContent = zl(w.konto);
    $('k-w-rachunki').textContent = zl(w.rachunki);
    $('k-wiersz-odkladam').hidden = !w.oszczednosci;
    $('k-w-odkladam').textContent = zl(w.oszczednosci);
    $('k-w-dostepne-nazwa').textContent = w.dostepne < 0 ? 'Brakuje łącznie' : 'Zostaje na życie';
    $('k-w-dostepne').textContent = w.dostepne < 0 ? zl(-w.dostepne) : zl(w.dostepne);

    // Całe działanie, razem z groszami, których nie da się podzielić
    $('k-dzialanie').hidden = w.dostepne <= 0;
    $('k-dzialanie').textContent = `${zl(w.dostepne)} ÷ ${slowoDni(w.dni)} = ${zl(w.dziennie)}${w.reszta ? `, zostaje ${zl(w.reszta)}` : ''}`;

    // Porównanie tempa tylko wtedy, gdy ktoś podał zwykłe wydatki i jest co porównać
    const tempo = w.prognoza !== null && w.dziennie > 0;
    $('k-tempo').hidden = !tempo;
    if (tempo) {
      const naj = Math.max(w.dzienne, w.dziennie, 1);
      $('k-t-zwykle').textContent = zl(w.dzienne); $('k-t-moze').textContent = zl(w.dziennie);
      $('k-t-zwykle-pasek').style.setProperty('--w', (w.dzienne / naj) * 100); $('k-t-moze-pasek').style.setProperty('--w', (w.dziennie / naj) * 100);
    }

    const [tytul, opis, wskazowka, pytanie, dlaczego] = TEKSTY[w.scenariusz](w);
    $('k-tytul').textContent = tytul; $('k-wyjasnienie').textContent = opis;
    // W dokumencie jest tylko porada pasująca do wyniku
    const kroki = Array.isArray(wskazowka), porada = document.createElement(kroki ? 'ol' : 'p');
    if (kroki) porada.append(...wskazowka.map((x) => Object.assign(document.createElement('li'), { textContent: x })));
    else porada.append(Object.assign(document.createElement('strong'), { textContent: 'Wskazówka: ' }), wskazowka);
    $('k-porada').replaceChildren(porada);
    $('k-most').hidden = !pytanie;
    $('k-most-tytul').textContent = pytanie || ''; $('k-most-opis').textContent = dlaczego || '';
    $('k-przyklad').hidden = !przyklad;
  }

  function licz() {
    const pola = Object.fromEntries(Object.entries(POLA).map(([k, id]) => [k, C.kwota($(id).value)]));
    pola.wyplata = C.data($('k-wyplata').value);
    const w = C.oblicz(pola, dzis());
    for (const [k, id] of [...Object.entries(POLA), ['wyplata', 'k-wyplata']]) {
      const blad = w.bledy && w.bledy[k];
      $(id).setAttribute('aria-invalid', blad ? 'true' : 'false');
      $(id + '-blad').textContent = blad || '';
    }
    if (w.bledy) return;
    const czesc = pola.stan !== null && !pola.wyplata;
    $('k-nastepny').textContent = czesc ? 'Jeszcze dzień wypłaty i gotowe.' : pola.stan === null && pola.wyplata ? 'Jeszcze stan konta i gotowe.' : '';
    if (w.stan === 'brak') return pokaz(C.oblicz({ ...PRZYKLAD, wyplata: C.plus(dzis(), 12) }, dzis()), true);
    pokaz(w, false);
    if (!skonczone) { skonczone = true; track('calculator_complete'); }
    // Czytnik ekranu dostaje jedno zdanie, gdy ktoś przestanie pisać
    clearTimeout(czytaj);
    czytaj = setTimeout(() => { $('k-glos').textContent = `${$('k-nad').textContent} ${$('k-kwota').textContent} ${$('k-opis').textContent}. ${$('k-tytul').textContent}`; }, 900);
  }

  $('k-wyplata').min = C.iso(C.plus(dzis(), 1));
  form.addEventListener('submit', (e) => { e.preventDefault(); $('wynik').scrollIntoView({ block: 'start' }); });
  form.addEventListener('input', () => { if (!zaczete) { zaczete = true; track('calculator_start'); } licz(); });
  form.addEventListener('reset', () => setTimeout(licz));
  form.querySelectorAll('[data-dzien]').forEach((b) => b.addEventListener('click', () => {
    $('k-wyplata').value = C.iso(C.najblizszy(+b.dataset.dzien, dzis()));
    form.dispatchEvent(new Event('input'));
  }));
  licz();
})();
