#!/usr/bin/env python3
"""Test strony w przeglądarce: python3 site/tests/przegladarka.py [katalog] [ścieżka do Chrome]

Nic nie wysyła do Tally: połączenia poza serwerem testowym są blokowane i liczone jako błąd.
"""
import http.server, re, sys, threading
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).parent.parent / "public").resolve()
CHROME = sys.argv[2] if len(sys.argv) > 2 else None
REWRITE = {"/privacy": "/privacy-en", "/terms": "/terms-en", "/delete-account": "/delete-account-en"}  # jak w Caddyfile


class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a):
        super().__init__(*a, directory=str(ROOT))

    def translate_path(self, path):
        p = path.split("?")[0].split("#")[0].rstrip("/")
        f = ROOT / REWRITE.get(p, p).lstrip("/")
        return str(f / "index.html" if f.is_dir() else f)

    def log_message(self, *a):
        pass


srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
threading.Thread(target=srv.serve_forever, daemon=True).start()
B = f"http://127.0.0.1:{srv.server_port}"
LIVE = (ROOT / "pobierz").exists()
STRONY = ["/", "/poradnik", "/prywatnosc", "/usun-konto", "/privacy", "/delete-account", "/dziekujemy"] + [
    f"/poradnik/{d.name}" for d in (ROOT / "poradnik").iterdir() if d.is_dir()] + (["/pobierz"] if LIVE else [])
STRONY += [u for u, d in (("/regulamin", "regulamin"), ("/terms", "terms-en")) if (ROOT / d).exists()]
bledy, obce = [], []


def ok(warunek, opis):
    print(("  ok   " if warunek else "  BŁĄD ") + opis)
    if not warunek:
        bledy.append(opis)


with sync_playwright() as p:
    br = p.chromium.launch(executable_path=CHROME)
    ctx = br.new_context(locale="pl-PL", timezone_id="Europe/Warsaw", reduced_motion="reduce")

    def trasa(r):
        if r.request.url.startswith(B):
            return r.continue_()
        obce.append(r.request.url)
        r.abort()
    ctx.route("**/*", trasa)
    konsola = []

    def karta(url, w=1280, h=800, c=ctx):
        q = c.new_page()
        q.set_viewport_size({"width": w, "height": h})
        q.on("pageerror", lambda e: konsola.append(f"{url}: {e}"))
        q.on("console", lambda m: konsola.append(f"{url}: {m.text}") if m.type == "error" else None)
        q.goto(B + url)
        return q

    print("Szerokości")
    for w in (320, 360, 375, 390, 430, 768, 1024, 1440, 1920):
        for u in STRONY if w in (320, 1440) else ["/", "/poradnik/budzet-domowy-w-excelu"]:
            q = karta(u, w)
            if q.evaluate("document.documentElement.scrollWidth - innerWidth") > 0:
                ok(False, f"{u} przewija się w bok przy {w}px")
            q.close()
    ok(True, "sprawdzono 9 szerokości")

    print("Linki")
    linki = set()
    for u in STRONY:
        q = karta(u)
        linki |= {a for a in q.evaluate("[...document.links].map(a => a.href)")}
        q.close()
    zew = sorted(a for a in linki if not a.startswith(B) and not a.startswith("mailto:"))
    for a in sorted(x for x in linki if x.startswith(B)):
        adres, _, kotwica = a.partition("#")
        r = ctx.request.get(adres)
        if r.status != 200:
            ok(False, f"{a} zwraca {r.status}")
        elif kotwica and "html" in r.headers["content-type"] and f'id="{kotwica}"' not in r.text():
            ok(False, f"{a}: brak miejsca #{kotwica}")
    ok(True, f"{len(linki)} adresów, zewnętrzne: {', '.join(zew)}")

    print("Kalkulator")
    q = karta("/?debug=pomiar&utm_source=test", 390, 844)
    pomiar = []
    q.on("console", lambda m: pomiar.append(m.text))
    ok(q.is_visible("#k-przyklad") and q.inner_text("#k-kwota") == "96\u00a0zł", "na start widoczny przykład, oznaczony jako przykład")
    q.fill("#k-stan", "3 210,50")
    ok("dzień wypłaty" in q.inner_text("#k-nastepny"), "podpowiada brakujące pole")
    q.click("[data-dzien='0']")
    ok(not q.is_visible("#k-przyklad") and q.input_value("#k-wyplata") != "", "skrót daty wypełnia pole i pokazuje własny wynik")
    dzien = lambda n: q.evaluate(f"CashFlo.iso(CashFlo.plus(new Date(), {n}))")
    q.fill("#k-wyplata", dzien(12)); q.fill("#k-stan", "2640"); q.fill("#k-rachunki", "1188")
    ok(q.inner_text("#k-kwota") == "121\u00a0zł" and "1\u00a0452" in q.inner_text("#k-tytul") and not q.is_visible("#k-tempo"), "bez dziennych wydatków nie ma prognozy")
    q.click("details.wiecej summary"); q.fill("#k-odkladam", "300"); q.fill("#k-zwykle", "110")
    ok("zabraknie Ci 168" in q.inner_text("#k-tytul") and "14\u00a0zł dziennie" in q.inner_text("#k-wyjasnienie"), "niedobór: 168 zł i 14 zł dziennie")
    ok(q.locator("#k-porada li").count() == 0 and "mieszkanie" not in q.inner_text("#wynik") and "mieszkanie, prąd" not in q.evaluate("document.getElementById('wynik').textContent"), "porady na trudną sytuację nie ma przy innych wynikach")
    q.fill("#k-zwykle", "92"); ok("margines" in q.inner_text("#k-tytul"), "granica")
    q.fill("#k-zwykle", "50"); ok("dodatkowe 552" in q.inner_text("#k-tytul"), "nadwyżka")
    q.fill("#k-stan", "900")
    ok(q.locator("#k-porada li").count() == 3 and not q.is_visible("#k-most") and q.inner_text("#k-kwota") == "288\u00a0zł" and q.inner_text("#k-nad") == "Brakuje", "brak na rachunki: kwota, 3 kroki i żadnej zachęty do zakupu")
    q.fill("#k-stan", "abc"); ok("cyframi" in q.inner_text("#k-stan-blad") and q.get_attribute("#k-stan", "aria-invalid") == "true", "błędna kwota ma komunikat")
    q.fill("#k-stan", "2640"); q.fill("#k-wyplata", dzien(0)); ok("dzisiaj" in q.inner_text("#k-wyplata-blad"), "wypłata dzisiaj")
    q.fill("#k-wyplata", dzien(1)); ok("1\u00a0dzień do wypłaty" in q.inner_text("#k-opis"), "wypłata jutro")
    q.fill("#k-stan", "999999999"); ok(q.evaluate("(()=>{const a=document.getElementById('k-kwota').getBoundingClientRect(),b=document.querySelector('.coin').getBoundingClientRect();return a.width<b.width*.76})()"), "bardzo duża kwota mieści się w monecie")
    q.fill("#k-wyplata", dzien(7)); q.fill("#k-stan", "1000"); q.fill("#k-rachunki", ""); q.fill("#k-odkladam", "")
    ok("142,85" in q.inner_text("#k-kwota") and "zostaje 0,05" in q.inner_text("#k-dzialanie"), "dokładnie co do grosza: 1000 zł ÷ 7 dni = 142,85 zł, zostaje 0,05 zł")
    q.click("button[type=reset]"); q.wait_for_timeout(50); ok(q.is_visible("#k-przyklad"), "Wyczyść wraca do przykładu")

    print("Pomiar")
    nazwy = [re.search(r"pomiar: (\w+)", t)[1] for t in pomiar if t.startswith("pomiar:")]
    ok(nazwy.count("calculator_start") == 1 and nazwy.count("calculator_complete") == 1, "start i ukończenie liczone raz")
    ok(not any(k in t for t in pomiar for k in ("2640", "1188", "3210", "168", "552")), "żadna kwota nie trafia do zdarzeń")
    q.evaluate("window.__x=[];window.cashfloAnalytics=(...a)=>window.__x.push(a);cashfloTrack('calculator_complete',{miejsce:'a',stan:'2640'})")
    ok(q.evaluate("window.__x.length") == 0, "wyłączona analityka nic nie wysyła")

    print("Demo")
    d = lambda i: q.inner_text(i)
    q.click("[data-akcja=kawa]"); ok(d("#d-kwota") == "81\u00a0zł", "kawa: 96 → 81 zł")
    q.click("[data-akcja=zakupy]"); ok(d("#d-nazwa") == "Dziś przekroczone o" and d("#d-kwota") == "39\u00a0zł" and "92,45\u00a0zł" in d("#d-szczegol"), "zakupy: przekroczenie o 39 zł, od jutra 92,45 zł")
    ok(q.is_visible("#d-cta"), "po dwóch działaniach pojawia się wezwanie")
    q.click("[data-akcja=przychod]"); ok(d("#d-nazwa") == "Możesz dziś wydać" and d("#d-kwota") == "2,66\u00a0zł", "przychód 500 zł: 2,66 zł na dziś")
    q.click("[data-akcja=rachunek]"); ok("49" in d("#d-wyjasnienie"), "rachunek z wyjaśnieniem")
    q.click("#d-reset"); ok(d("#d-kwota") == "96\u00a0zł" and not q.is_visible("#d-reset"), "reset")
    print("Asystent i zakup")
    import json
    asy = json.loads(q.evaluate("document.getElementById('asystent-dane').textContent"))
    for i, a in enumerate(asy):
        q.click(f"[data-pytanie='{i}']"); ok(a["pytanie"] in d("#a-rozmowa") and a["tytul"] in d("#a-rozmowa").replace("\u202f", "\u00a0"), a["pytanie"])
    ok(d("#z-kwota") == "54,41\u00a0zł" and "41,59\u00a0zł" in d("#z-wynik"), "słuchawki: 54,41 zł, mniej o 41,59 zł")
    q.click("[data-zakup='240']"); ok(d("#z-kwota") == "76\u00a0zł" and "20\u00a0zł" in d("#z-wynik"), "kurtka: 76 zł, mniej o 20 zł")
    q.click("[data-zakup='1499']"); ok(d("#z-kwota") == "347\u00a0zł" and "poczekać" in d("#z-wynik"), "telefon: zabraknie 347 zł")
    ok(q.locator("#zakup input, #asystent input").count() == 0, "bez własnych pytań i cen")
    q.close()

    print("Menu, pasek, testy A/B")
    q = karta("/", 375, 740)
    q.click(".menu summary"); q.click(".menu nav a >> text=FAQ"); q.wait_for_timeout(100)
    ok(q.evaluate("!document.querySelector('.menu').open && location.hash==='#faq'"), "menu na telefonie zamyka się po wyborze")
    q.evaluate("document.querySelector('#bezpieczenstwo .fakty').scrollIntoView()"); q.wait_for_timeout(300)
    ok(q.evaluate("document.getElementById('pasek').classList.contains('on')"), "pasek widoczny między przyciskami")
    q.evaluate("document.getElementById('kalkulator-form').scrollIntoView()"); q.wait_for_timeout(300)
    ok(not q.evaluate("document.getElementById('pasek').classList.contains('on')"), "pasek znika przy formularzu")
    q.evaluate("document.querySelector('#bezpieczenstwo .fakty').scrollIntoView()"); q.wait_for_timeout(300); q.click("#pasek button"); q.wait_for_timeout(100)
    ok(not q.evaluate("document.getElementById('pasek').classList.contains('on')"), "pasek można zamknąć"); q.close()
    q = karta("/?test=A-naglowek&wariant=b"); ok("do wypłaty" in q.inner_text("h1"), "test A, wariant b"); q.close()
    q = karta("/?test=C-demo-w-hero&wariant=b"); q.click("[data-akcja=kawa]"); ok(q.inner_text("#d-kwota") == "81\u00a0zł", "test C: demo działa na górze"); q.close()
    q = karta("/#rodo"); ok(q.evaluate("document.getElementById('rodo').open"), "link do danych z formularza otwiera odpowiedź")
    ok(q.evaluate("document.querySelectorAll('h1').length===1"), "jeden nagłówek H1")

    html = q.content()
    tresc = "".join(karta(u).inner_text("body") for u in STRONY)
    ok("Cashflo" not in tresc.replace("CashFlo", ""), "jeden zapis marki: CashFlo")
    ok("Senek" not in tresc, "bez cytatu Seneki")
    xlsx = ctx.request.get(B + "/pliki/budzet-domowy-cashflo.xlsx"); ok(xlsx.status == 200 and xlsx.body()[:2] == b"PK", "szablon Excel się pobiera")
    if LIVE:
        print("Tryb live")
        ok("tally.so" not in re.sub(r'<script type="application/json".*?</script>', "", html, flags=re.S), "brak przycisków zapisu")
        ok(q.locator("a[data-sklep]").count() == 2 and q.is_visible(".qr"), "oba sklepy i kod QR na komputerze")
        for ua, host in (("Mozilla/5.0 (Linux; Android 15)", "play.google.com"), ("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0)", "apps.apple.com")):
            c2 = br.new_context(user_agent=ua); cel = []
            c2.route("**/*", lambda r: r.continue_() if r.request.url.startswith(B) else (cel.append(r.request.url), r.fulfill(status=200, body="sklep")))
            z = c2.new_page(); z.goto(B + "/pobierz?utm_source=tiktok&utm_campaign=start"); z.wait_for_timeout(400)
            ok(any(host in x and "start" in x for x in cel), f"/pobierz otwiera {host} z kampanią"); c2.close()
    else:
        print("Tryb prelaunch")
        ok("play.google.com" not in html and "apps.apple.com" not in html and "/pobierz" not in html, "brak przycisków pobrania")
        ok(q.locator("a[data-cta][href='https://tally.so/r/PdMV1d']").count() >= 5, "przyciski prowadzą do formularza Tally")
    ok(not konsola, f"brak błędów w konsoli {konsola[:3]}")
    ok(not obce, f"strony nie łączą się z obcymi serwerami {sorted(set(obce))[:3]}")
    br.close()

print(f"\n{'WSZYSTKO OK' if not bledy else str(len(bledy)) + ' BŁĘDÓW: ' + '; '.join(bledy)}")
sys.exit(bool(bledy))
