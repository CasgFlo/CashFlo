#!/usr/bin/env python3
"""Składa stronę cashflo.cash z src/ do public/. Bez zależności (segno tylko dla kodu QR po premierze).

  python3 site/build.py                       zwykła budowa według site/config.json
  python3 site/build.py --out /tmp/x --set APP_STATUS=live --set GOOGLE_PLAY_URL=https://...   próba bez zmiany plików

Nowy poradnik: dodaj src/poradnik/<adres>.html z nagłówkiem jak w pozostałych. Kolejność: pole data, potem lista GLOWNE.
Opis wszystkich ustawień: docs/LANDING_PAGE.md
"""
import argparse, html, json, re, shutil, sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).parent
SRC, URL = ROOT / "src", "https://cashflo.cash"
REGULAMIN = (ROOT / "public" / "regulamin" / "index.html").exists()  # pojawi się razem z wydaniem aplikacji 1.2.0
GLOWNE = ["jak-zaczac-oszczedzac", "ile-wydac-do-wyplaty", "male-wydatki", "budzet-domowy-w-excelu"]  # najwyżej 4 na stronie głównej
KATEGORIE = ["Budżet domowy", "Oszczędzanie", "Codzienne wydatki", "Nawyki finansowe", "Planowanie finansów"]
MIESIACE = "stycznia lutego marca kwietnia maja czerwca lipca sierpnia września października listopada grudnia".split()
MARK = "M216 148H590L568 247H317V307H492V399H317V539L216 602Z"  # ten sam znak co ikona aplikacji (frontend/components/brand.tsx)
LOGO = f'<svg viewBox="0 0 750 750" aria-hidden="true"><rect width="750" height="750" rx="210" fill="#fff"/><path fill="#0d6a54" d="{MARK}"/></svg>'
LOGO_F = LOGO.replace('#fff', '#0D6A54', 1).replace('#0d6a54', '#fff', 1)  # odwrócone kolory na jasnym tle
IKONY = {
    "kawa": "M4 9h12v6a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4zM16 10h2a2.5 2.5 0 0 1 0 5h-2M8 3v3M12 3v3",
    "koszyk": "M3 4h2l2.4 11h10.2L20 7H6M9 20h.01M16 20h.01",
    "plus": "M12 5v14M5 12h14",
    "rachunek": "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6",
    "paragon": "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6",
    "klucz": "M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3M12 15v2",
    "telefon": "M7 2.500h10v19H7zM11 18.500h2",
    "olowek": "M4 20l1-4L16 5l3 3L8 19zM14 7l3 3",
    "kosz": "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5",
    "strzalka": "M4 12h15M13 6l6 6-6 6",
    "dokument": "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6",
}
e = html.escape

# Plan darmowy i Pro tak jak na ekranie Pro w aplikacji (frontend/utils/pro.ts). Liczby pilnuje site/tests/asystent.py
PLANY = [
    ("Kwota na dziś i zapisywanie wydatków", "Tak", "Tak"),
    ("Prywatny Asystent", "1 krok, 5 pytań dziennie", "Bez limitu"),
    ("„Czy mogę to kupić?”", "–", "Tak"),
    ("Import z banku i Excela", "1 plik", "Bez limitu"),
    ("Stałe płatności i subskrypcje", "3", "Bez limitu"),
    ("Podsumowanie miesiąca", "Skrót", "Pełne"),
    ("Cele oszczędnościowe", "1", "Bez limitu"),
    ("Limity dla kategorii", "–", "Tak"),
    ("Eksport do Excela", "–", "Tak"),
]


def ikona(nazwa):
    return f'<svg class="ik" viewBox="0 0 24 24" aria-hidden="true"><path d="{IKONY[nazwa]}"/></svg>'


class Strona:
    def __init__(self, cfg, out):
        self.cfg, self.out = cfg, out
        self.sklepy = {k: cfg[v] for k, v in (("ios", "APP_STORE_URL"), ("android", "GOOGLE_PLAY_URL")) if cfg[v]}
        if cfg["APP_STATUS"] not in ("prelaunch", "live"):
            sys.exit("APP_STATUS musi mieć wartość prelaunch albo live")
        for u in [cfg["WAITLIST_URL"], *self.sklepy.values()]:
            if not u.startswith("https://"):
                sys.exit(f"Adres musi zaczynać się od https:// ({u!r})")
        self.live = cfg["APP_STATUS"] == "live"
        if self.live and not self.sklepy:
            sys.exit("APP_STATUS=live wymaga APP_STORE_URL albo GOOGLE_PLAY_URL. Strona nie może mieć niedziałających przycisków.")
        if cfg["PRICING_ENABLED"] and not (kwota(cfg["MONTHLY_PRICE"]) and kwota(cfg["YEARLY_PRICE"])):
            sys.exit("PRICING_ENABLED wymaga MONTHLY_PRICE i YEARLY_PRICE, np. \"19,99\"")
        self.testy = json.loads((SRC / "testy.json").read_text("utf-8"))
        if cfg["EXPERIMENT"] and cfg["EXPERIMENT"] not in self.testy:
            sys.exit(f"Nie ma testu {cfg['EXPERIMENT']!r} w src/testy.json")

    # --- przyciski
    def cta(self, miejsce, label=None, cls="btn"):
        if self.live:
            return f'<a class="{cls}" data-cta="{miejsce}" href="/pobierz">{label or "Pobierz CashFlo"}</a>'
        return f'<a class="{cls}" data-cta="{miejsce}" href="{e(self.cfg["WAITLIST_URL"])}" target="_blank" rel="noopener">{label or "Powiadom mnie o premierze"}</a>'

    def przyciski_sklepow(self, miejsce):
        nazwy = {"ios": "Pobierz z App Store", "android": "Pobierz z Google Play"}
        return '<div class="row">' + "".join(f'<a class="btn solid" data-cta="{miejsce}" data-sklep="{k}" href="{e(u)}">{nazwy[k]}</a>' for k, u in self.sklepy.items()) + "</div>"

    def koniec(self):
        if self.live:
            srodek = f"<p>Wybierz swój sklep albo zeskanuj kod telefonem.</p>{self.przyciski_sklepow('koniec')}"
            return f'<section class="end band"><div class="in qrowo"><div><h2>Zacznij od jednej kwoty na dziś.</h2>{srodek}</div>{self.qr()}</div></section>'
        return (f'<section class="end band"><div class="in"><h2>Dowiedz się pierwszy, gdy wystartujemy.</h2><p>Aplikacja jest przed premierą. Zapis jest bezpłatny, '
                f'do niczego nie zobowiązuje i zajmuje około minuty.</p>{self.cta("koniec", cls="btn solid")}</div></section>')

    def qr(self):
        try:
            import segno
        except ImportError:
            sys.exit("Kod QR potrzebuje pakietu segno: pip install segno")
        svg = segno.make(f"{URL}/pobierz?utm_source=strona&utm_medium=qr", error="m").svg_inline(scale=5, border=2, dark="#15201b", light="#fff", omitsize=True)
        return f'<figure class="qr" role="img" aria-label="Kod QR do pobrania aplikacji">{svg}</figure>'

    # --- szkielet
    def page(self, path, title, desc, main, kind="start", ld=None, og="website", scripts=(), noindex=False):
        here = lambda p: ' aria-current="page"' if path == p else ""
        menu = f'<a href="/#kalkulator">Kalkulator</a><a href="/#demo">Jak to działa</a><a href="/#asystent">Asystent</a><a href="/#pro">CashFlo Pro</a><a href="/poradnik"{here("/poradnik")}>Poradnik</a><a href="/#faq">FAQ</a>'
        konf = {k: self.cfg[k] for k in ("APP_STATUS", "WAITLIST_URL", "ANALYTICS_ENABLED", "SITE_VERSION", "EXPERIMENT")}
        konf["testy"] = {k: {x: v[x] for x in ("tekst", "klasa") if x in v} for k, v in self.testy.items()}
        js = lambda o: json.dumps(o, ensure_ascii=False).replace("<", "\\u003c")
        pasek = "" if kind in ("pobierz", "dziekujemy") else (
            f'<div class="pasek" id="pasek" inert>{self.cta("pasek", cls="btn")}<button type="button" aria-label="Zamknij pasek"><svg class="ik" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>')
        return f"""<!doctype html>
<!-- Plik składa site/build.py z site/src. Nie edytuj go ręcznie. -->
<html lang="pl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>{e(title)}</title>
<meta name="description" content="{e(desc)}">
{'<meta name="robots" content="noindex">' if noindex else f'<link rel="canonical" href="{URL}{path}">'}
<meta property="og:type" content="{og}">
<meta property="og:site_name" content="CashFlo">
<meta property="og:url" content="{URL}{path}">
<meta property="og:title" content="{e(title)}">
<meta property="og:description" content="{e(desc)}">
<meta property="og:image" content="{URL}/img/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:locale" content="pl_PL">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#0d6a54">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml" sizes="any">
<link rel="icon" href="/icon-192.png" type="image/png" sizes="192x192">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preload" href="/fonts/bricolage-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/onest-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/site.css">
{"".join(f'<script type="application/ld+json">{js(x)}</script>{chr(10)}' for x in ld or [])}</head>
<body data-strona="{kind}">
<a class="skip" href="#tresc">Przejdź do treści</a>
<header class="top"><div class="in">
<a class="brand" href="/">{LOGO}CashFlo</a>
<nav class="szeroka" aria-label="Główna">{menu}</nav>
{self.cta("menu", "Pobierz" if self.live else "Powiadom mnie", cls="btn small")}
<details class="menu"><summary aria-label="Menu"><svg class="ik" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></summary><nav aria-label="Menu">{menu}</nav></details>
</div></header>
<main id="tresc">
{main}
</main>
<footer class="foot"><div class="in">
<a class="brand" href="/">{LOGO}CashFlo</a>
<ul><li><a href="/#kalkulator">Kalkulator</a></li><li><a href="/poradnik">Poradnik</a></li>{"<li><a href='/regulamin'>Regulamin</a></li>" if REGULAMIN else ""}<li><a href="/prywatnosc">Polityka prywatności</a></li><li><a href="/#rodo">Dane z formularza</a></li><li><a href="/usun-konto">Usuń konto</a></li><li><a href="/privacy" lang="en" hreflang="en">Privacy policy</a></li></ul>
<p>Aplikację tworzy Dawid Trzeciak. Kontakt: <a href="mailto:cashflo2026@gmail.com">cashflo2026@gmail.com</a></p>
<p>© 2027 CashFlo. CashFlo nie jest bankiem i nie udziela porad inwestycyjnych, podatkowych ani prawnych.</p>
</div></footer>
{pasek}
<script type="application/json" id="konfiguracja">{js(konf)}</script>
{"".join(f'<script src="/{s}"></script>{chr(10)}' for s in ("site.js", *scripts))}</body>
</html>
"""

    def write(self, path, text):
        f = self.out / path
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(text, "utf-8")

    # --- części
    def karty(self, items, h="h3"):
        return '<ul class="guides">' + "".join(
            f'<li><a href="/poradnik/{g["slug"]}"><{h}>{g["title"]}</{h}><p>{g["short"]}</p><small>{g["kat"]}, {g["min"]} min czytania</small></a></li>' for g in items) + "</ul>"

    def proba(self):
        """Zdanie o okresie próbnym. Dopóki TRIAL_CONFIRMED jest wyłączone, mówi o planach."""
        n = self.cfg["TRIAL_DAYS"]
        if not n:
            return ""
        if self.cfg["TRIAL_CONFIRMED"]:
            return f"<strong>{n} dni CashFlo Pro za darmo.</strong> Bez karty. Bez automatycznych opłat po okresie próbnym."
        return f"<strong>Na start planujemy {n} dni CashFlo Pro.</strong> Bez karty. Bez automatycznych opłat."

    def proba_hero(self):
        n = self.cfg["TRIAL_DAYS"]
        znaki = ([f"{n} dni Pro bezpłatnie", "Bez podawania karty"] if n else []) + ["Dostępny plan darmowy"]
        return f'<div class="proba"><p>{self.proba()}</p><ul>' + "".join(f"<li>{z}</li>" for z in znaki) + "</ul></div>"

    def pro(self):
        n = self.cfg["TRIAL_DAYS"]
        wiersze = "".join(f'<tr><th scope="row">{a}</th><td>{b if b != "–" else "<span aria-label=\"Nie\">–</span>"}</td><td>{c}</td></tr>' for a, b, c in PLANY)
        proba = "" if not n else f"""<div class="bilet"><p class="dni"><b>{n}</b> dni Pro{"" if self.cfg["TRIAL_CONFIRMED"] else " na start"}</p>
<ul><li>Zaczynasz bez podawania karty.</li><li>Po {n} dniach nic nie pobieramy.</li><li>Twoje dane zostają na koncie.</li><li>Dalej korzystasz z planu darmowego albo wybierasz Pro. Zakup jest dobrowolny.</li></ul>
{"" if self.cfg["TRIAL_CONFIRMED"] else '<p class="note">Tak planujemy start aplikacji. Cenę Pro podamy przed premierą.</p>'}{self.cta("pro", cls="btn solid")}</div>"""
        return f"""<section class="band field" id="pro"><div class="in">
<div class="head"><h2>Więcej odpowiedzi. Mniej zgadywania.</h2><p>Plan darmowy pilnuje kwoty na dziś. CashFlo Pro odpowiada na resztę pytań: czy stać Cię na zakup, ile naprawdę kosztują subskrypcje i co zmieniło się w tym miesiącu.</p></div>
<div class="pro-siatka">{proba}<div class="tabela"><table class="plan"><thead><tr><th scope="col">Funkcja</th><th scope="col">Darmowy</th><th scope="col">Pro</th></tr></thead><tbody>{wiersze}</tbody></table></div></div>
</div></section>
"""

    def faq(self):
        proba = re.sub("<[^>]+>", "", self.proba())
        pytania = [
            ("Czym jest CashFlo?", "To aplikacja na telefon do codziennego budżetu. Pamięta stan konta, rachunki i dzień wypłaty, a po każdym zapisanym wydatku pokazuje, ile możesz jeszcze dziś wydać."),
            ("Od czego zaczyna się w aplikacji?", "Od stanu konta i dnia wypłaty. To wystarczy, żeby zobaczyć pierwszą kwotę. Potem dodajesz stałe rachunki i zapisujesz wydatki na bieżąco."),
            ("Ile to kosztuje?" if self.live else "Ile to będzie kosztować?", ("Plan darmowy nic nie kosztuje. Cenę Pro widzisz w aplikacji przed zakupem. " if self.live else "Plan darmowy nic nie będzie kosztować. Pro będzie płatną subskrypcją, a cenę podamy przed premierą. Zapis na powiadomienie jest bezpłatny i do niczego nie zobowiązuje. ") + proba),
            ("Czy Asystent to sztuczna inteligencja?", "Nie. Asystent rozpoznaje pytanie i liczy odpowiedź według stałych zasad na podstawie Twoich wpisów. Nie wysyłamy pytań do zewnętrznej AI i nie zapisujemy ich treści."),
            ("Czy muszę wpisywać każdy wydatek?", "Nie. Możesz co jakiś czas wgrać historię rachunku albo własny arkusz w pliku CSV lub Excel. W planie darmowym wgrasz jeden plik, w Pro dowolnie wiele."),
            ("Na jaki telefon jest aplikacja?", ("Na " + " i ".join({"ios": "iPhone’a", "android": "Androida"}[k] for k in self.sklepy) + ".") if self.live else "Przygotowujemy wersje na Androida i iPhone’a. Gdy będą gotowe, napiszemy do osób z listy."),
        ]
        ld = {"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in pytania]}
        return "\n".join(f'<details{" open" if i == 0 else ""}><summary>{q}</summary><p>{a}</p></details>' for i, (q, a) in enumerate(pytania)), ld

    def cennik(self):
        c = self.cfg
        if not c["PRICING_ENABLED"]:
            return ""
        m, r = kwota(c["MONTHLY_PRICE"]), kwota(c["YEARLY_PRICE"])
        taniej = round(m * 12 - r, 2)
        zl = lambda n: f"{n:.2f}".replace(".", ",") + "&nbsp;zł"
        oszcz = f"<p>Rocznie o {zl(taniej)} mniej niż przy płatności co miesiąc.</p>" if taniej > 0 else ""
        return f"""
<section class="band" id="cennik"><div class="in">
<div class="head"><h2>Jedna subskrypcja, każdy miesiąc pod kontrolą</h2><p>Pro wybierasz w aplikacji, kiedy chcesz.</p></div>
<div class="plany"><div><h3>Miesięcznie</h3><b>{zl(m)}</b><p>Płatność co miesiąc.</p></div><div class="app"><h3>Rocznie</h3><b>{zl(r)}</b><p>To {zl(int(r / 12 * 100 + .999) / 100)} miesięcznie.</p>{oszcz}</div></div>
<p class="note">Subskrypcja odnawia się automatycznie, dopóki jej nie anulujesz. Zrezygnujesz w każdej chwili w ustawieniach subskrypcji App Store lub Google Play; dostęp działa do końca opłaconego okresu.</p>
{self.cta("cennik", cls="btn solid")}</div></section>
"""

    def opinie(self):
        if not self.cfg["TESTIMONIALS_ENABLED"]:
            return ""
        lista = json.loads((SRC / "opinie.json").read_text("utf-8"))
        if not lista or any(not (o.get("tekst") and o.get("autor") and o.get("zrodlo")) for o in lista):
            sys.exit("TESTIMONIALS_ENABLED wymaga prawdziwych opinii w src/opinie.json (pola: tekst, autor, zrodlo)")
        return '<section class="band" id="opinie"><div class="in"><div class="head"><h2>Co mówią użytkownicy</h2></div><div class="opinie">' + "".join(
            f'<blockquote><p>{e(o["tekst"])}</p><footer>{e(o["autor"])}, {e(o["zrodlo"])}</footer></blockquote>' for o in lista) + "</div></div></section>"

    # --- całość
    def build(self):
        guides = sorted((read(f) for f in (SRC / "poradnik").glob("*.html")), key=lambda g: (g["slug"] not in GLOWNE, GLOWNE.index(g["slug"]) if g["slug"] in GLOWNE else 0))
        for g in guides:
            if g["kat"] not in KATEGORIE:
                sys.exit(f"{g['slug']}: nieznana kategoria {g['kat']!r}")
        qa = (SRC / "pytania.html").read_text("utf-8")
        rows = qa.splitlines(keepends=True)
        faq, faq_ld = self.faq()
        asy = json.loads((SRC / "asystent.json").read_text("utf-8"))
        home = (SRC / "home.html").read_text("utf-8")
        for k, v in {"CTA_KALKULATOR": self.cta("kalkulator", "Chcę mieć CashFlo w telefonie"), "CTA_DEMO": self.cta("demo"), "GUIDES": self.karty(guides[:4]),
                     "QA": "".join(rows[i] for i in (0, 2, 3)), "FAQ": faq, "CENNIK": self.cennik(), "PRO": self.pro(), "PROBA_HERO": self.proba_hero(), "CTA_ASYSTENT": self.cta("asystent"), "LOGO_F": LOGO_F,
                     "ASY_PYTANIA": "".join(f'<button type="button" data-pytanie="{i}" aria-pressed="{"true" if i == 0 else "false"}">{a["pytanie"]}</button>' for i, a in enumerate(asy)), "ASY_START": rozmowa(asy[0]), "OPINIE": self.opinie()}.items():
            home = home.replace("{{" + k + "}}", v)
        home = re.sub(r"\{\{I:(\w+)\}\}", lambda m: ikona(m[1]), home)
        ld = [{"@context": "https://schema.org", "@type": "WebSite", "name": "CashFlo", "url": URL + "/", "inLanguage": "pl"}, faq_ld]
        if self.live:
            ld.append({"@context": "https://schema.org", "@type": "MobileApplication", "name": "CashFlo", "applicationCategory": "FinanceApplication", "url": URL + "/",
                       "operatingSystem": ", ".join({"ios": "iOS", "android": "Android"}[k] for k in self.sklepy), "installUrl": list(self.sklepy.values())})
        self.write("index.html", self.page("/", "CashFlo – aplikacja do budżetu domowego i kalkulator do wypłaty",
            "Sprawdź, ile możesz wydać dziennie, żeby wystarczyło do wypłaty. Darmowy kalkulator i aplikacja CashFlo do kontrolowania codziennych wydatków.",
            home + f'<script type="application/json" id="asystent-dane">{json.dumps(asy, ensure_ascii=False)}</script>' + self.koniec(), ld=ld, scripts=("logika.js", "kalkulator.js", "demo.js")))

        sekcje = "".join(f'<section class="kat"><h2>{k}</h2>{self.karty([g for g in guides if g["kat"] == k])}</section>' for k in KATEGORIE if any(g["kat"] == k for g in guides))
        self.write("poradnik/index.html", self.page("/poradnik", "Jak zarządzać budżetem domowym – poradnik CashFlo",
            "Jak oszczędzać, kontrolować wydatki i dotrwać do wypłaty. Krótkie poradniki z przykładami na liczbach i darmowym szablonem Excel.",
            f'<section class="field band art-top"><div class="in wide"><h1>Centrum wiedzy o domowym budżecie</h1><p>Jak planować, oszczędzać i wiedzieć, na co idą pieniądze. Konkretnie i z liczbami.</p></div></section>'
            f'<div class="band"><div class="in">{sekcje}</div></div><section class="band soft"><div class="in split"><h2>Szybkie odpowiedzi</h2><div>{qa}</div></div></section>{self.koniec()}', kind="poradnik"))
        for i, g in enumerate(guides):
            self.artykul(g, [guides[(i + k) % len(guides)] for k in range(1, min(4, len(guides)))])

        for f in sorted((SRC / "lp").glob("[!_]*.html")):
            g = read(f)
            self.write(f"lp/{g['slug']}/index.html", self.page(f"/lp/{g['slug']}", f"{g['title']} – CashFlo", g["lead"],
                f'<section class="field band art-top"><div class="in"><h1>{g["title"]}</h1><p>{g["lead"]}</p><a class="btn" data-hero="kalkulator" href="/#kalkulator">{g["cta"]}</a></div></section>'
                f'<div class="band"><div class="art">{g["body"]}</div></div>{self.koniec()}', kind="lp", noindex=True))

        self.write("dziekujemy/index.html", self.page("/dziekujemy", "Dziękujemy za zapis – CashFlo", "Zapis przyjęty.",
            '<section class="field band art-top"><div class="in"><h1>Dziękujemy, jesteś na liście</h1><p>Napiszemy, gdy aplikacja będzie gotowa. W międzyczasie sprawdź, jak zacząć.</p>'
            '<a class="btn" href="/poradnik/jak-zaczac-oszczedzac">Jak zacząć oszczędzać</a></div></section>', kind="dziekujemy", noindex=True))
        if self.live:
            self.write("pobierz/index.html", self.page("/pobierz", "Pobierz CashFlo", "Pobierz aplikację CashFlo na swój telefon.",
                f'<section class="end band"><div class="in qrowo"><div><h1>Pobierz CashFlo</h1><p>Wybierz swój sklep. Na komputerze zeskanuj kod telefonem.</p>{self.przyciski_sklepow("pobierz")}</div>{self.qr()}</div></section>', kind="pobierz"))
        else:
            shutil.rmtree(self.out / "pobierz", ignore_errors=True)

        dzis = date.today().isoformat()
        urls = [("/", None), ("/poradnik", None)] + [(f'/poradnik/{g["slug"]}', g["data"]) for g in guides] + ([("/pobierz", None)] if self.live else []) + [("/prywatnosc", None)] + ([("/regulamin", None)] if REGULAMIN else [])
        self.write("sitemap.xml", '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
                   + "".join(f"<url><loc>{URL}{u}</loc>{f'<lastmod>{d}</lastmod>' if d else ''}</url>\n" for u, d in urls) + "</urlset>\n")
        self.write("robots.txt", f"User-agent: *\nAllow: /\nSitemap: {URL}/sitemap.xml\n")

    def artykul(self, g, inne):
        path = f'/poradnik/{g["slug"]}'
        d = date.fromisoformat(g["data"])
        body = g["body"].replace("{{FILE}}", '<a class="btn solid" href="/pliki/budzet-domowy-cashflo.xlsx" download>Pobierz szablon Excel</a>')
        links = "".join(f'<li><a href="/poradnik/{o["slug"]}">{o["title"]}</a></li>' for o in inne)
        main = (f'<article><header class="field band art-top"><div class="in"><p class="okruszki"><a href="/poradnik">Poradnik</a> / {g["kat"]}</p><h1>{g["title"]}</h1><p>{g["lead"]}</p>'
                f'<small>{d.day} {MIESIACE[d.month - 1]} {d.year}, {g["min"]} min czytania</small></div></header>'
                f'<div class="band"><div class="art">{body}<div id="koniec-artykulu"></div><aside class="next"><div><h2>{g["cta"]}</h2><p>{g["ctatext"]}</p>{self.cta("artykul")}</div>'
                f'<div class="phone"><img loading="lazy" src="/img/{g["ekran"]}.webp" width="640" height="1296" alt="Ekran aplikacji CashFlo na przykładowych danych"></div></aside>'
                f'<p class="note">Tekst ma charakter edukacyjny i nie zastępuje indywidualnej porady.</p><h2>Czytaj dalej</h2><ul>{links}</ul></div></div></article>')
        ld = [{"@context": "https://schema.org", "@type": "Article", "headline": g["title"], "description": g["lead"], "datePublished": g["data"], "inLanguage": "pl", "articleSection": g["kat"],
               "mainEntityOfPage": URL + path, "image": URL + "/img/og.png", "author": {"@type": "Organization", "name": "CashFlo", "url": URL + "/"}},
              {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
                  {"@type": "ListItem", "position": 1, "name": "Poradnik", "item": URL + "/poradnik"}, {"@type": "ListItem", "position": 2, "name": g["title"], "item": URL + path}]}]
        self.write(f'poradnik/{g["slug"]}/index.html', self.page(path, f'{g["title"]} – CashFlo', g["lead"], main, kind="artykul", ld=ld, og="article"))


def rozmowa(a):
    return f'<p class="ja">{a["pytanie"]}</p><div class="on"><b>{a["tytul"]}</b>' + "".join(f"<p>{w}</p>" for w in a["wiersze"]) + "</div>"


def kwota(text):
    try:
        return float(str(text).replace(",", "."))
    except ValueError:
        return 0


def read(f):
    meta, body = re.match(r"<!--\n(.*?)\n-->\n(.*)", f.read_text("utf-8"), re.S).groups()
    return {**dict(line.split(": ", 1) for line in meta.splitlines()), "slug": f.stem, "body": body}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, default=ROOT / "public")
    ap.add_argument("--set", action="append", default=[], metavar="NAZWA=WARTOŚĆ")
    a = ap.parse_args()
    cfg = json.loads((ROOT / "config.json").read_text("utf-8"))
    for s in a.set:
        k, v = s.split("=", 1)
        if k not in cfg:
            sys.exit(f"Nieznane ustawienie {k}")
        cfg[k] = json.loads(v) if isinstance(cfg[k], (bool, int)) else v
    if a.out.resolve() != (ROOT / "public").resolve():
        shutil.copytree(ROOT / "public", a.out, dirs_exist_ok=True)
    Strona(cfg, a.out).build()
    print(f"Gotowe: {a.out} (tryb {cfg['APP_STATUS']})")


if __name__ == "__main__":
    main()
