"""Excel export of a user's transactions (Pro)."""

from __future__ import annotations

import io
from collections import defaultdict
from datetime import datetime
from typing import Iterable, List

from insights import MONTHS_NOMINATIVE
from localization import MONTHS_EN

MONEY_FORMAT = '#,##0.00 "zł";-#,##0.00 "zł"'


def build_workbook(transactions: Iterable[dict], user_name: str = "", lang: str = "pl", currency: str = "PLN") -> bytes:
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter

    rows: List[dict] = sorted(transactions, key=lambda t: t["date"], reverse=True)
    en = lang == "en"

    def T(polish, english):
        return english if en else polish

    def month_label(year, month):
        return f"{MONTHS_EN[month - 1]} {year}" if en else f"{MONTHS_NOMINATIVE[month - 1].capitalize()} {year}"

    money_format = MONEY_FORMAT if currency == "PLN" else f'#,##0.00 "{currency}";-#,##0.00 "{currency}"'

    wb = Workbook()
    header_font = Font(bold=True, color="FFFFFF")
    header_fill = PatternFill("solid", fgColor="0F6B54")

    def style_header(ws, widths):
        for col, width in enumerate(widths, start=1):
            cell = ws.cell(row=1, column=col)
            cell.font = header_font
            cell.fill = header_fill
            cell.alignment = Alignment(vertical="center")
            ws.column_dimensions[get_column_letter(col)].width = width
        ws.freeze_panes = "A2"
        ws.row_dimensions[1].height = 22

    # Sheet 1: every transaction
    ws = wb.active
    ws.title = T("Transakcje", "Transactions")
    ws.append(T(["Data", "Typ", "Kategoria", "Opis", "Kwota"], ["Date", "Type", "Category", "Description", "Amount"]))
    for t in rows:
        signed = t["amount"] if t["type"] == "income" else -t["amount"]
        ws.append([
            t["date"].date() if isinstance(t["date"], datetime) else t["date"],
            T("Przychód", "Income") if t["type"] == "income" else T("Wydatek", "Expense"),
            t.get("category") or "",
            t.get("description") or "",
            round(signed, 2),
        ])
    for row in ws.iter_rows(min_row=2, min_col=1, max_col=1):
        row[0].number_format = "YYYY-MM-DD" if en else "DD.MM.YYYY"
    for row in ws.iter_rows(min_row=2, min_col=5, max_col=5):
        row[0].number_format = money_format
    style_header(ws, [12, 11, 22, 48, 14])
    if rows:
        ws.auto_filter.ref = f"A1:E{len(rows) + 1}"

    # Sheet 2: months
    months = defaultdict(lambda: {"income": 0.0, "expenses": 0.0})
    categories = defaultdict(lambda: defaultdict(float))
    for t in rows:
        key = (t["date"].year, t["date"].month)
        if t["type"] == "income":
            months[key]["income"] += t["amount"]
        else:
            months[key]["expenses"] += t["amount"]
            categories[key][t.get("category") or T("Inne", "Other")] += t["amount"]

    ms = wb.create_sheet(T("Miesiące", "Months"))
    ms.append(T(["Miesiąc", "Przychody", "Wydatki", "Bilans", "Odłożono"], ["Month", "Income", "Expenses", "Balance", "Saved"]))
    for (year, month) in sorted(months, reverse=True):
        m = months[(year, month)]
        balance = m["income"] - m["expenses"]
        rate = balance / m["income"] if m["income"] > 0 else None
        ms.append([month_label(year, month), round(m["income"], 2), round(m["expenses"], 2), round(balance, 2), rate])
    for row in ms.iter_rows(min_row=2, min_col=2, max_col=4):
        for cell in row:
            cell.number_format = money_format
    for row in ms.iter_rows(min_row=2, min_col=5, max_col=5):
        row[0].number_format = "0%"
    style_header(ms, [20, 14, 14, 14, 11])

    # Sheet 3: spending by category per month
    cs = wb.create_sheet(T("Kategorie", "Categories"))
    cs.append(T(["Miesiąc", "Kategoria", "Wydatki", "Udział"], ["Month", "Category", "Expenses", "Share"]))
    for (year, month) in sorted(categories, reverse=True):
        total = sum(categories[(year, month)].values()) or 1
        for name, amount in sorted(categories[(year, month)].items(), key=lambda kv: -kv[1]):
            cs.append([month_label(year, month), name, round(amount, 2), amount / total])
    for row in cs.iter_rows(min_row=2, min_col=3, max_col=3):
        row[0].number_format = money_format
    for row in cs.iter_rows(min_row=2, min_col=4, max_col=4):
        row[0].number_format = "0%"
    style_header(cs, [20, 22, 14, 10])

    wb.properties.creator = "CashFlo"
    wb.properties.title = f"CashFlo – {T('transakcje', 'transactions')} {user_name}".strip()
    buffer = io.BytesIO()
    wb.save(buffer)
    return buffer.getvalue()
