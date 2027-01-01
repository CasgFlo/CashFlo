"""Product statistics: which steps people take, never what is in their budget.

An event is a name, a time and at most one of the short properties listed below. Amounts,
questions, transactions and e-mail addresses are never part of it. Everything stays in our own
database, disappears with the account and after KEEP_DAYS, and can be switched off in the app.

Plain Python without the database, so the sums can be tested on their own.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from statistics import median
from typing import Dict, List, Optional, Sequence

KEEP_DAYS = 395

# Sent by the app; everything else is recorded by the server, where it can't be made up
APP_EVENTS = {
    "onboarding_started", "onboarding_completed", "onboarding_skipped",
    "purchase_simulation_used", "trial_summary_viewed", "paywall_viewed", "notification_enabled",
}
# These can happen many times; the others count once per person
REPEATED = {"purchase_simulation_used", "trial_summary_viewed", "paywall_viewed"}

# Where the Pro screen was opened from
PAYWALL_SOURCES = {
    "other", "home", "more", "trial", "purchase", "assistant", "import", "recurring",
    "goals", "categories", "budget", "report", "export", "week",
}

REVENUECAT_EVENTS = {
    "INITIAL_PURCHASE": "subscription_started",
    "NON_RENEWING_PURCHASE": "subscription_started",
    "RENEWAL": "subscription_renewed",
    "CANCELLATION": "subscription_cancelled",
    "EXPIRATION": "subscription_expired",
}


def percent(part: int, whole: int) -> Optional[float]:
    """None when there is nobody to count yet, so an empty group isn't shown as 0%."""
    return round(100 * part / whole, 1) if whole else None


def build_metrics(users: Sequence[dict], events: Sequence[dict], now: datetime) -> dict:
    """`users`: id, created_at, trial_until. `events`: user_id, name, key, at, source."""
    by_user: Dict[str, Dict[str, List[dict]]] = {}
    for e in events:
        by_user.setdefault(e["user_id"], {}).setdefault(e["name"], []).append(e)
    # People from before the statistics, or who switched them off, would only blur the picture
    people = [(u, by_user[u["id"]]) for u in users if "registration_completed" in by_user.get(u["id"], {})]

    def first(mine: dict, name: str) -> Optional[datetime]:
        return min((e["at"] for e in mine.get(name, [])), default=None)

    def having(name: str) -> int:
        return sum(1 for _, mine in people if name in mine)

    minutes = [
        (first(mine, "first_daily_budget_calculated") - u["created_at"]).total_seconds() / 60
        for u, mine in people if "first_daily_budget_calculated" in mine
    ]

    retention = {}
    for n in (1, 7, 30):
        # Only people whose day n is already over
        due = [(u, mine) for u, mine in people if (now.date() - u["created_at"].date()).days > n]
        back = sum(
            1 for u, mine in due
            if (u["created_at"].date() + timedelta(days=n)).isoformat() in {e["key"] for e in mine.get("active_day", [])}
        )
        retention[f"d{n}"] = {"people": len(due), "percent": percent(back, len(due))}

    # Everyone whose free days are over, or who paid before that
    in_trial = after_trial = decided = still_free = 0
    for u, mine in people:
        paid, end = first(mine, "subscription_started"), u.get("trial_until")
        if end is None:
            continue
        if paid and paid <= end:
            in_trial, decided = in_trial + 1, decided + 1
        elif end <= now:
            decided, still_free = decided + 1, still_free + 1
            after_trial += 1 if paid else 0

    viewed = bought = 0
    sources: Dict[str, int] = {}
    for _, mine in people:
        views = mine.get("paywall_viewed", [])
        if not views:
            continue
        viewed += 1
        paid = first(mine, "subscription_started")
        bought += 1 if paid and paid >= first(mine, "paywall_viewed") else 0
        for source in {v.get("source") or "other" for v in views}:
            sources[source] = sources.get(source, 0) + 1

    total = len(people)
    started = having("subscription_started")
    return {
        "people": total,
        "activated": {"count": having("first_daily_budget_calculated"), "percent": percent(having("first_daily_budget_calculated"), total)},
        "onboarding": {name: having(f"onboarding_{name}") for name in ("started", "completed", "skipped")},
        "first_transaction": having("first_transaction_added"),
        "minutes_to_budget": round(median(minutes), 1) if minutes else None,
        "retention": retention,
        "trial_to_pro": {"people": decided, "count": in_trial, "percent": percent(in_trial, decided)},
        "free_to_pro": {"people": still_free, "count": after_trial, "percent": percent(after_trial, still_free)},
        "paywall": {"people": viewed, "count": bought, "percent": percent(bought, viewed),
                    "sources": dict(sorted(sources.items(), key=lambda s: -s[1]))},
        "features": {
            "assistant": having("assistant_first_use"),
            "purchase_check": having("purchase_simulation_used"),
            "import": having("first_import_completed"),
            "reminder": having("notification_enabled"),
        },
        "subscriptions": {"started": started, "cancelled": having("subscription_cancelled"),
                          "percent": percent(having("subscription_cancelled"), started)},
    }


# ---------------------------------------------------------------------------
# One tip at a time during the free days
# ---------------------------------------------------------------------------

def trial_tip(day: int, days_left: int, used: dict, hidden: Sequence[str] = ()) -> Optional[str]:
    """What is worth trying next, judged by what this person has already done.

    Nothing is tied to a fixed day: the later features only wait until there is something to use
    them on. A tip disappears once its feature was used or when it was closed.
    """
    tips = []
    if days_left <= 2:
        tips.append("ending")
    if used["plan"]:
        if day >= 2 and not used["purchases"]:
            tips.append("purchase")
        if day >= 2 and not used["questions"]:
            tips.append("ask")
    if day >= 3 and not used["imports"] and used["transactions"] < 20:
        tips.append("import")
    if day >= 3 and not used["recurring"]:
        tips.append("recurring")
    if day >= 4 and not used["goals"]:
        tips.append("goal")
    return next((t for t in tips if t not in hidden), None)
