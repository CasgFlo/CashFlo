// Wspólne dla wszystkich stron: pomiar (domyślnie wyłączony), testy A/B, menu, pasek na telefonie, linki do sklepów.
(() => {
  'use strict';
  const cfg = JSON.parse(document.getElementById('konfiguracja').textContent);
  const query = new URLSearchParams(location.search);
  const all = (s, el = document) => [...el.querySelectorAll(s)];

  // --- Testy A/B: najwyżej jeden naraz. Podgląd bez losowania: ?test=A-naglowek&wariant=b
  let test = query.has('test') ? query.get('test') : cfg.EXPERIMENT, wariant = query.get('wariant');
  if (!Object.hasOwn(cfg.testy, test)) test = '';
  if (test && !['a', 'b'].includes(wariant)) {
    try { wariant = localStorage.getItem('test-' + test); } catch { /* brak pamięci */ }
    if (!['a', 'b'].includes(wariant)) wariant = Math.random() < 0.5 ? 'a' : 'b';
    try { localStorage.setItem('test-' + test, wariant); } catch { /* brak pamięci */ }
  }
  if (test && wariant === 'b') {
    const t = cfg.testy[test];
    for (const [s, text] of Object.entries(t.tekst || {})) all(s).forEach((el) => { el.textContent = text; });
    if (t.klasa) document.documentElement.classList.add(t.klasa);
    if (t.klasa === 'demo-w-hero') {
      const demo = document.getElementById('demo-telefon'), miejsce = document.getElementById('hero-obraz');
      if (demo && miejsce) miejsce.replaceChildren(document.getElementById('demo-srodek'));
    }
  }

  // --- Pomiar. Przechodzą tylko nazwy i pola z list, więc kwoty ani adresy nie mogą tu trafić.
  const ZDARZENIA = new Set(['landing_view', 'hero_cta_click', 'calculator_start', 'calculator_complete', 'calculator_to_app_click', 'demo_start', 'demo_interaction', 'demo_complete', 'demo_to_app_click', 'article_view', 'article_complete', 'article_to_app_click', 'waitlist_open', 'waitlist_submit_success', 'app_store_click', 'google_play_click', 'assistant_question', 'assistant_to_app_click', 'purchase_example', 'pro_view', 'pro_to_app_click', 'pricing_view', 'subscription_cta_click']);
  const POLA = new Set(['miejsce', 'strona', 'akcja']);
  const utm = {};
  for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content']) {
    const v = (query.get(k) || '').slice(0, 60);
    if (/^[\w.\- ]+$/.test(v)) utm[k] = v;
  }
  const debug = query.get('debug') === 'pomiar';
  const track = (nazwa, pola = {}) => {
    if (!ZDARZENIA.has(nazwa)) return;
    const p = Object.fromEntries(Object.entries(pola).filter(([k, v]) => POLA.has(k) && /^[a-z0-9/-]{0,60}$/i.test(v)));
    const event = { ...p, ...utm, sciezka: location.pathname, wersja: cfg.SITE_VERSION, ...(test ? { test, wariant } : {}) };
    if (debug) console.log('pomiar:', nazwa, event);
    if (cfg.ANALYTICS_ENABLED && typeof window.cashfloAnalytics === 'function') window.cashfloAnalytics(nazwa, event);
  };
  window.cashfloTrack = track;

  const strona = document.body.dataset.strona;
  if (strona === 'start' || strona === 'lp') track('landing_view', { strona });
  if (strona === 'dziekujemy') track('waitlist_submit_success', { strona });
  if (strona === 'artykul') {
    track('article_view', { strona });
    const koniec = document.getElementById('koniec-artykulu');
    if (koniec) new IntersectionObserver((e, o) => { if (e[0].isIntersecting) { o.disconnect(); track('article_complete', { strona }); } }).observe(koniec);
  }
  for (const [id, nazwa] of [['cennik', 'pricing_view'], ['pro', 'pro_view']]) {
    const el = document.getElementById(id);
    if (el) new IntersectionObserver((e, o) => { if (e[0].isIntersecting) { o.disconnect(); track(nazwa); } }).observe(el);
  }

  // --- Przyciski
  const DO_APLIKACJI = { kalkulator: 'calculator_to_app_click', demo: 'demo_to_app_click', artykul: 'article_to_app_click', asystent: 'assistant_to_app_click', pro: 'pro_to_app_click', cennik: 'subscription_cta_click' };
  addEventListener('click', (e) => {
    const a = e.target.closest('a');
    if (!a) return;
    if (a.dataset.hero) track('hero_cta_click', { akcja: a.dataset.hero });
    const miejsce = a.dataset.cta;
    if (miejsce && DO_APLIKACJI[miejsce]) track(DO_APLIKACJI[miejsce], { miejsce });
    if (miejsce && a.href === cfg.WAITLIST_URL) track('waitlist_open', { miejsce });
    if (a.dataset.sklep) track(a.dataset.sklep === 'ios' ? 'app_store_click' : 'google_play_click', { miejsce });
  });

  // --- Sklepy: kampania trafia do linku, a strona /pobierz otwiera właściwy sklep
  const kampania = Object.keys(utm).length > 0;
  all('a[data-sklep]').forEach((a) => {
    if (!kampania) return;
    const u = new URL(a.href);
    if (a.dataset.sklep === 'android') u.searchParams.set('referrer', new URLSearchParams(utm).toString());
    else if (utm.utm_campaign) u.searchParams.set('ct', utm.utm_campaign.slice(0, 40));
    a.href = u;
  });
  if (kampania) all('a[href^="/pobierz"]').forEach((a) => { a.search = new URLSearchParams(utm); });
  if (strona === 'pobierz' && !query.has('wybierz')) {
    const system = /android/i.test(navigator.userAgent) ? 'android' : /iphone|ipad|ipod/i.test(navigator.userAgent) ? 'ios' : '';
    const a = system && document.querySelector(`main a[data-sklep=${system}]`);
    if (a) { track(system === 'ios' ? 'app_store_click' : 'google_play_click', { miejsce: 'pobierz' }); location.replace(a.href); }
  }

  // --- Menu na telefonie i otwieranie pytań z linku
  const menu = document.querySelector('.menu');
  if (menu) {
    menu.addEventListener('click', (e) => { if (e.target.closest('a')) menu.open = false; });
    addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu.open) { menu.open = false; menu.firstElementChild.focus(); } });
    addEventListener('click', (e) => { if (!menu.contains(e.target)) menu.open = false; });
  }
  const otworz = () => { const d = location.hash.length > 1 && document.getElementById(location.hash.slice(1)); if (d && d.tagName === 'DETAILS') d.open = true; };
  addEventListener('hashchange', otworz); otworz();

  // --- Pasek na dole telefonu: po pierwszym ekranie, nigdy obok innego przycisku ani przy wpisywaniu
  const pasek = document.getElementById('pasek');
  if (pasek) {
    let minal = false, zamkniety = false, pisze = false;
    const widoczne = new Set();
    const ustaw = () => { const on = minal && !zamkniety && !pisze && widoczne.size === 0; pasek.classList.toggle('on', on); pasek.inert = !on; };
    const gora = document.querySelector('main section, main header');
    new IntersectionObserver((e) => { minal = !e[0].isIntersecting; ustaw(); }).observe(gora);
    const io = new IntersectionObserver((es) => { es.forEach((e) => widoczne[e.isIntersecting ? 'add' : 'delete'](e.target)); ustaw(); });
    all('main a[data-cta], #kalkulator-form, #demo-srodek, .foot').forEach((el) => io.observe(el));
    addEventListener('focusin', (e) => { pisze = e.target.matches('input, textarea, select'); ustaw(); });
    addEventListener('focusout', () => { pisze = false; ustaw(); });
    pasek.querySelector('button').addEventListener('click', () => { zamkniety = true; ustaw(); });
  }
})();
