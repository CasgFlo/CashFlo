// node --test site/tests/logika.test.js
const test = require('node:test'), assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const C = require('../public/logika.js');
const D = (y, m, d) => new Date(y, m - 1, d);
const pola = (o) => ({ stan: 2640, rachunki: 1188, oszczednosci: 300, dzienne: 110, wyplata: D(2027, 1, 13), ...o });
const licz = (o, dzis = D(2027, 1, 1)) => C.oblicz(pola(o), dzis);

test('A: niedobór z przykładu', () => {
  const w = licz();
  assert.deepEqual([w.scenariusz, w.dni, w.dostepne, w.dziennie, w.prognoza, w.brakuje, w.ogranicz], ['niedobor', 12, 1152, 96, -168, 168, 14]);
  assert.equal(C.iso(w.koniec), '2027-01-11');
});
test('ograniczenie o podaną kwotę zawsze wystarcza', () => {
  for (let d = 97; d < 400; d += 7) { const w = licz({ dzienne: d }); assert.ok((d - w.ogranicz) * w.dni <= w.dostepne + 1e-9); assert.ok(w.ogranicz <= d); }
});
test('B: granica, C: nadwyżka', () => {
  assert.equal(licz({ dzienne: 90 }).scenariusz, 'granica');
  assert.equal(licz({ dzienne: 96 }).scenariusz, 'granica');
  const w = licz({ dzienne: 60 }); assert.deepEqual([w.scenariusz, w.prognoza], ['nadwyzka', 432]);
});
test('D: brak na rachunki albo na całe oszczędności, bez ujemnej kwoty dziennej', () => {
  const r = licz({ stan: 1000 }); assert.deepEqual([r.scenariusz, r.brakuje, r.dziennie], ['rachunki', 188, 0]);
  const o = licz({ stan: 1300 }); assert.deepEqual([o.scenariusz, o.mozeOdlozyc, o.dziennie], ['oszczednosci', 112, 0]);
  assert.equal(licz({ stan: -50, rachunki: 0, oszczednosci: 0 }).scenariusz, 'rachunki');
});
test('E: bez dziennych wydatków nie ma prognozy; zero to nie to samo co puste', () => {
  const w = licz({ dzienne: null }); assert.deepEqual([w.scenariusz, w.prognoza], ['bez-prognozy', null]);
  const z = licz({ dzienne: 0 }); assert.deepEqual([z.scenariusz, z.prognoza], ['nadwyzka', 1152]);
  assert.equal(licz({ oszczednosci: null, rachunki: null, dzienne: null }).dostepne, 2640);
});
test('dostępne zero', () => { const w = licz({ stan: 1488, dzienne: null }); assert.deepEqual([w.dostepne, w.dziennie, w.scenariusz], [0, 0, 'bez-prognozy']); });
test('daty: dzisiaj, jutro, przeszłość, przełom roku, rok przestępny, zmiana czasu', () => {
  assert.ok(licz({ wyplata: D(2027, 1, 1) }).bledy.wyplata.includes('dzisiaj'));
  assert.equal(licz({ wyplata: D(2027, 1, 2) }).dni, 1);
  assert.ok(licz({ wyplata: D(2026, 12, 31) }).bledy.wyplata);
  assert.ok(licz({ wyplata: D(2029, 1, 1) }).bledy.wyplata);
  assert.equal(C.dni(D(2026, 12, 28), D(2027, 1, 10)), 13);
  assert.equal(C.dni(D(2028, 2, 28), D(2028, 3, 1)), 2);
  assert.equal(C.dni(D(2027, 2, 28), D(2027, 3, 1)), 1);
  assert.equal(C.dni(D(2027, 3, 27), D(2027, 3, 29)), 2);
  assert.equal(C.data('2027-02-29'), null); assert.ok(C.data('2028-02-29'));
});
test('najbliższy dzień wypłaty', () => {
  const f = (d, x) => C.iso(C.najblizszy(d, x));
  assert.equal(f(10, D(2027, 1, 1)), '2027-01-10'); assert.equal(f(10, D(2027, 1, 10)), '2027-02-10');
  assert.equal(f(25, D(2026, 12, 28)), '2027-01-25'); assert.equal(f(0, D(2028, 2, 1)), '2028-02-29'); assert.equal(f(0, D(2027, 1, 31)), '2027-02-28');
});
test('kwoty: puste, polski zapis, błędne, bardzo duże', () => {
  for (const [t, v] of [['', null], ['  ', null], ['2 640,50 zł', 2640.5], ['2.640,50', 2640.5], ['2,640.50', 2640.5], ['2.640', 2640], ['12.5', 12.5], ['-50', -50], ['1\u00a0000', 1000]]) assert.equal(C.kwota(t), v, t);
  for (const t of ['abc', '12a', '1,2,3', '-', '--5', '1e5']) assert.ok(Number.isNaN(C.kwota(t)), t);
  assert.ok(licz({ stan: NaN }).bledy.stan); assert.ok(licz({ rachunki: -1 }).bledy.rachunki); assert.ok(licz({ stan: 1e12 }).bledy.stan);
  assert.equal(licz({ stan: 999999999, dzienne: null }).dziennie, Math.floor((999999999 - 1488) / 12 * 100) / 100);
});
test('bez błędów zaokrągleń', () => assert.equal(licz({ stan: 0.3, rachunki: 0.1, oszczednosci: 0.2, dzienne: null }).dostepne, 0));
test('brak stanu konta lub daty to nie błąd', () => { assert.equal(licz({ stan: null }).stan, 'brak'); assert.equal(licz({ wyplata: null }).stan, 'brak'); });

test('co do grosza: nigdy więcej, niż jest, a reszta jest podana', () => {
  for (let stan = 1500; stan < 2600; stan += 13.37) for (const n of [1, 3, 7, 11, 12, 29, 30]) {
    const w = licz({ stan: Math.round(stan * 100) / 100, dzienne: null, wyplata: C.plus(D(2027, 1, 1), n) });
    const gr = (x) => Math.round(x * 100);
    assert.equal(gr(w.dziennie) * n + gr(w.reszta), gr(w.dostepne)); assert.ok(gr(w.reszta) < n);
  }
  const w = licz({ stan: 1000, rachunki: 0, oszczednosci: 0, dzienne: 145.99, wyplata: D(2027, 1, 8) });
  assert.deepEqual([w.dziennie, w.reszta, w.brakuje, w.ogranicz], [142.85, 0.05, 21.93, 3.14]);
  assert.deepEqual([C.zl(96), C.zl(1234.5), C.zl(0.05)].map((x) => x.replace(/\u00a0/g, ' ')), ['96 zł', '1 234,50 zł', '0,05 zł']);
});

test('zakup: przykłady ze strony', () => {
  const f = (c) => { const w = C.zakup(1152, 12, c); return [C.zl(w.przed), C.zl(w.po), C.zl(w.mniej), w.brakuje].map(String).map((x) => x.replace('\u00a0zł', '')); };
  assert.deepEqual(f(499), ['96', '54,41', '41,59', '0']); assert.deepEqual(f(240), ['96', '76', '20', '0']); assert.equal(f(1499)[3], '347');
});

const SPENDING = path.join(__dirname, '../../backend/spending.py'); // jest od wersji aplikacji 1.2.0
test('demo liczy tak samo jak aplikacja (backend/spending.py)', { skip: !require('node:fs').existsSync(SPENDING) }, () => {
  const kroki = [['kawa'], ['zakupy'], ['kawa', 'zakupy'], ['przychod'], ['rachunek'], ['kawa', 'zakupy', 'przychod', 'rachunek'], []];
  const py = `
import json,sys
from datetime import date,datetime,timedelta
sys.path.insert(0,sys.argv[1])
import spending
T=date(2027,1,1);N=datetime(2027,1,1,8);out=[]
for k in json.loads(sys.argv[2]):
    tx=[];rec=[dict(name='r',amount=1188,type='expense',active=True,next_date=datetime(2027,1,5),frequency='monthly',anchor_day=5)]
    for a in k:
        if a=='rachunek': rec.append(dict(name='n',amount=49,type='expense',active=True,next_date=datetime(2027,1,6),frequency='monthly',anchor_day=6))
        else: tx.append(dict(date=datetime(2027,1,1,12),created_at=N+timedelta(hours=2),amount=dict(kawa=15,zakupy=120,przychod=500)[a],type='income' if a=='przychod' else 'expense',category='Inne'))
    p=spending.build_plan(dict(balance=2640,balance_day='2027-01-01',balance_at=N,set_aside=300,payday='2027-01-13'),tx,rec,T)
    out.append([p['status'],p['left_today'],p['over_today'],p['per_day'],p['tomorrow_per_day']])
print(json.dumps(out))`;
  const app = JSON.parse(execFileSync('python3', ['-c', py, path.join(__dirname, '../../backend'), JSON.stringify(kroki)]));
  // Aplikacja zaokrągla do grosza: kwoty dzienne w dół, przekroczenie w górę
  const r = (n) => Math.floor(n * 100 + 1e-6) / 100, st = { ok: 'ok', over: 'ponad', short: 'brak' };
  kroki.forEach((k, i) => {
    const s = { konto: 2640, rachunki: 1188, odklada: 300, dni: 12, wydanoDzis: 0 };
    for (const a of k) { if (a === 'rachunek') s.rachunki += 49; else if (a === 'przychod') s.konto += 500; else { const q = a === 'kawa' ? 15 : 120; s.konto -= q; s.wydanoDzis += q; } }
    const p = C.planDnia(s), [status, dzis, ponad, nd, jutro] = app[i];
    assert.equal(p.status, st[status], k.join('+'));
    // Grosz różnicy to zaokrąglenie: aplikacja najpierw zaokrągla kwotę dnia, demo dopiero wynik
    [[r(p.dzis), dzis], [C.wGore(p.ponad), ponad], [r(p.naDzien), nd], [r(p.jutro), jutro]].forEach(([a, b]) => assert.ok(Math.abs(a - b) < 0.011, `${k.join('+')}: ${a} i ${b}`));
  });
});
