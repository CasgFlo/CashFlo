"""Calendar budget, not an estimate of the user's bank balance."""
import calendar
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from insights import next_occurrence


def cents(value):
    return int((Decimal(str(value)) * 100).quantize(Decimal(1), rounding=ROUND_HALF_UP))


def build_plan(today: date, limit, spent, bills):
    last = today.replace(day=calendar.monthrange(today.year, today.month)[1])
    days = last.day - today.day + 1
    reserved = 0
    count = 0
    for bill in bills:
        due = bill["next_date"].date()
        if due <= today:
            # An overdue item may still be in the process of being booked.
            return None
        paid = cents(bill.get("paid_part") or 0)
        while due <= last:
            reserved += max(cents(bill["amount"]) - paid, 0)
            paid = 0
            count += 1
            due = next_occurrence(due, bill["frequency"], bill.get("anchor_day"))
    left = cents(limit) - cents(spent) - reserved
    return dict(as_of=today.isoformat(), days=days, reserved=reserved,
                count=count, left=left, daily=max(0, left) // days)
