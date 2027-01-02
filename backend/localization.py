"""Language and currency for texts the server writes (monthly summary, questions, categories, e-mails).

Users have `language` ("pl" or "en") and `currency` (ISO code, e.g. "PLN", "EUR").
Accounts created before these settings existed are Polish and in złoty.
"""

from __future__ import annotations

from typing import Optional

from importer import fold

LANGUAGES = ("pl", "en")
CURRENCIES = ("PLN", "EUR", "USD", "GBP", "CHF", "CZK", "SEK", "NOK", "DKK", "CAD", "AUD", "UAH")

NBSP = " "
_SYMBOLS = {"PLN": "zł", "EUR": "€", "USD": "$", "GBP": "£", "CAD": "CA$", "AUD": "A$", "UAH": "₴"}
_PREFIX_IN_ENGLISH = {"EUR", "USD", "GBP", "CAD", "AUD"}

MONTHS_EN = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
]

# Built-in categories: Polish name -> English name
CATEGORY_EN = {
    "Wypłata": "Salary",
    "Premia": "Bonus",
    "Inne przychody": "Other income",
    "Jedzenie i Picie": "Food & Drinks",
    "Transport": "Transport",
    "Dom i Rachunki": "Home & Bills",
    "Rozrywka": "Entertainment",
    "Zakupy": "Shopping",
    "Zdrowie": "Health",
    "Edukacja": "Education",
    "Inne": "Other",
    "Oszczędności": "Savings",
}

# Folded names of categories people can't easily cut down on (no savings tips, no questions)
ESSENTIAL = (
    "dom i rachunki", "zdrowie", "edukacja", "czynsz", "kredyt", "rachunki", "oplaty",
    "home & bills", "health", "education", "rent", "mortgage", "bills", "utilities",
)
ENTERTAINMENT = ("rozrywka", "entertainment")


def language_of(user: Optional[dict]) -> str:
    lang = (user or {}).get("language")
    return lang if lang in LANGUAGES else "pl"


def currency_of(user: Optional[dict]) -> str:
    code = (user or {}).get("currency")
    return code if code in CURRENCIES else "PLN"


def is_essential(category: str) -> bool:
    folded = fold(category or "")
    return any(e in folded for e in ESSENTIAL)


def is_entertainment(category: str) -> bool:
    return fold(category or "") in ENTERTAINMENT


def category_name(polish_name: str, lang: str) -> str:
    return CATEGORY_EN.get(polish_name, polish_name) if lang == "en" else polish_name


def category_aliases(polish_name: str) -> set:
    """Folded names a built-in category can have in either language."""
    return {fold(polish_name), fold(CATEGORY_EN.get(polish_name, polish_name))}


def money(amount: float, currency: str = "PLN", lang: str = "pl", decimals: Optional[bool] = None) -> str:
    """1234.5 -> '1 234,50 zł' (Polish), '€1,234.50' (English). Never rounded to whole units; 1200 is '1 200 zł'."""
    value = round(abs(amount), 2)
    if decimals is None:
        decimals = value != int(value)
    english = lang == "en"
    whole, frac = f"{value:.2f}".split(".") if decimals else (str(round(value)), "")
    grouped = f"{int(whole):,}".replace(",", "," if english else NBSP)
    number = grouped + (("." if english else ",") + frac if decimals else "")
    symbol = _SYMBOLS.get(currency, currency)
    sign = "−" if amount < 0 else ""
    if english and currency in _PREFIX_IN_ENGLISH:
        return f"{sign}{symbol}{number}"
    return f"{sign}{number}{NBSP}{symbol}"
