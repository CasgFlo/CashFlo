"""Accounts, expected incomes, reserves, closing the day, simulation and progress.

Amounts for spending are never worked out here: everything asks server.calculate(), which is
spending.build_plan() with the monthly budget. This file only changes what that calculation reads.

Operations that touch two records follow one rule: the intention is written first under a fixed id
(`op_id`, `occurrence` or the day's `rev`) and applied after it. Doing the same again changes nothing,
and what was cut off half way is finished the next time the plan is read (finish_interrupted).
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Dict, List, Literal, Optional

from bson import ObjectId
from fastapi import Depends, HTTPException, Query
from pydantic import BaseModel, Field, model_validator

import insights
import localization
import server as app
import spending
from importer import fold
from planner import cents

Money = Field(gt=0, lt=100_000_000)
OpId = Field(min_length=8, max_length=64)
User = Depends(app.get_current_user)
Offset = app.UtcOffset
GENERAL = "general"  # the reserve for savings without a goal
FREE_SPLIT = 50      # the only proportion of the free plan; others are part of Pro


def uid(user: dict) -> str:
    return str(user["_id"])


def need_pro(user: dict, what: str) -> None:
    if not app.is_pro_user(user):
        raise HTTPException(status_code=403, detail=f"{what} needs Pro")


async def today_of(user: dict, offset: int) -> date:
    return app.local_time(datetime.utcnow(), user, offset).date()


# ============= ACCOUNTS =============

class AccountBody(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    kind: Literal["personal", "cash", "savings", "business", "other"] = "personal"
    purpose: Literal["spend", "savings", "business", "excluded"] = "spend"
    balance: float = Field(gt=-100_000_000, lt=100_000_000)


async def own_account(user_id: str, account_id: str) -> dict:
    account = await app.db.accounts.find_one({"_id": app.to_object_id(account_id, "Account not found"), "user_id": user_id})
    if not account:
        raise HTTPException(status_code=404, detail="Account not found")
    return account


@app.api_router.get("/accounts")
async def list_accounts(offset: int = Offset, user: dict = User):
    """The main account (the balance of the plan) and the others, each with its balance now."""
    facts = await app.money_facts(user, offset)
    base = facts["settings"]
    balance = lambda a, key: spending.account_balance(a, key, facts["transactions"], facts["transfers"], facts["today"]) / 100  # noqa: E731
    main = None
    if base:
        plan = app.calculate(facts)
        main = {"balance": plan["current"] if plan else balance(base, None), "balance_at": base["balance_at"]}
    return {"main": main, "accounts": [
        {"id": a["id"], "name": a["name"], "kind": a["kind"], "purpose": a["purpose"], "balance": balance(a, a["id"]), "balance_at": a["balance_at"]}
        for a in facts["accounts"]
    ]}


@app.api_router.post("/accounts")
async def add_account(body: AccountBody, offset: int = Offset, user: dict = User):
    if await app.db.accounts.count_documents({"user_id": uid(user)}) >= 20:
        raise HTTPException(status_code=400, detail="Too many accounts")
    doc = {
        "user_id": uid(user), **body.model_dump(), "name": body.name.strip(), "balance": round(body.balance, 2),
        "balance_at": datetime.utcnow(), "balance_day": (await today_of(user, offset)).isoformat(),
    }
    return {"id": str((await app.db.accounts.insert_one(doc)).inserted_id)}


class AccountChange(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=40)
    purpose: Optional[Literal["spend", "savings", "business", "excluded"]] = None
    balance: Optional[float] = Field(default=None, gt=-100_000_000, lt=100_000_000)


@app.api_router.put("/accounts/{account_id}")
async def change_account(account_id: str, body: AccountChange, offset: int = Offset, user: dict = User):
    account = await own_account(uid(user), account_id)
    update = {k: v for k, v in body.model_dump().items() if v is not None}
    if "balance" in update:
        facts = await app.money_facts(user, offset)
        before = spending.account_balance({**account}, account_id, facts["transactions"], facts["transfers"], facts["today"]) / 100
        update.update(balance=round(update["balance"], 2), balance_at=datetime.utcnow(), balance_day=facts["today"].isoformat())
        await app.db.balance_history.insert_one({
            "user_id": uid(user), "account_id": account_id, "at": update["balance_at"], "before": before,
            "after": update["balance"], "difference": round(update["balance"] - before, 2), "reason": "correction",
        })
    if not update:
        raise HTTPException(status_code=400, detail="No data to update")
    await app.db.accounts.update_one({"_id": account["_id"]}, {"$set": update})
    return {"status": "ok"}


@app.api_router.delete("/accounts/{account_id}")
async def remove_account(account_id: str, user: dict = User):
    """Its entries stay in the history; the money simply isn't counted any more."""
    account = await own_account(uid(user), account_id)
    await app.db.accounts.delete_one({"_id": account["_id"]})
    return {"status": "ok"}


class Transfer(BaseModel):
    amount: float = Money
    from_account: Optional[str] = None  # None: the main account
    to_account: Optional[str] = None
    note: str = Field(default="", max_length=120)
    op_id: str = OpId

    @model_validator(mode="after")
    def two_accounts(self):
        if self.from_account == self.to_account:
            raise ValueError("Choose two different accounts")
        return self


@app.api_router.post("/transfers")
async def transfer(body: Transfer, user: dict = User):
    """Money between one's own accounts: one record, no income and no expense."""
    for account in (body.from_account, body.to_account):
        if account:
            await own_account(uid(user), account)
    await app.db.transfers.update_one(
        {"user_id": uid(user), "op_id": body.op_id},
        {"$setOnInsert": {"from": body.from_account, "to": body.to_account, "amount": round(body.amount, 2), "note": body.note.strip(), "at": datetime.utcnow()}},
        upsert=True,
    )
    return {"status": "ok"}


@app.api_router.get("/transfers")
async def list_transfers(user: dict = User):
    rows = await app.db.transfers.find({"user_id": uid(user)}).sort("at", -1).to_list(100)
    return [{"id": str(t["_id"]), "from": t["from"], "to": t["to"], "amount": t["amount"], "note": t.get("note", ""), "at": t["at"]} for t in rows]


@app.api_router.delete("/transfers/{transfer_id}")
async def undo_transfer(transfer_id: str, user: dict = User):
    result = await app.db.transfers.delete_one({"_id": app.to_object_id(transfer_id, "Transfer not found"), "user_id": uid(user)})
    if not result.deleted_count:
        raise HTTPException(status_code=404, detail="Transfer not found")
    return {"status": "ok"}


class BalanceUpdate(BaseModel):
    balance: float = Field(gt=-100_000_000, lt=100_000_000)
    reason: Literal["confirmed", "expense", "income", "transfer", "correction", "unknown"] = "unknown"
    account_id: Optional[str] = None  # for a transfer: the other account
    category: Optional[str] = Field(default=None, max_length=60)
    op_id: str = OpId


@app.api_router.post("/balance")
async def update_balance(body: BalanceUpdate, offset: int = Offset, user: dict = User):
    """A new balance from the bank. What caused the difference is noted, a correction is never spending."""
    facts = await app.money_facts(user, offset)
    plan = app.calculate(facts)
    if not facts["settings"] or plan is None:
        raise HTTPException(status_code=400, detail="Set up the plan first")
    user_id = uid(user)
    if await app.db.balance_history.find_one({"user_id": user_id, "op_id": body.op_id}):
        return await app.plan_response(user, offset)
    difference = (cents(body.balance) - cents(plan["current"])) / 100
    now = datetime.utcnow()
    if body.reason == "transfer" and difference and body.account_id:
        await own_account(user_id, body.account_id)
        ends = (body.account_id, None) if difference > 0 else (None, body.account_id)
        await app.db.transfers.update_one(
            {"user_id": user_id, "op_id": body.op_id},
            {"$setOnInsert": {"from": ends[0], "to": ends[1], "amount": abs(difference), "note": "", "at": now}}, upsert=True,
        )
    if (body.reason == "expense" and difference < 0) or (body.reason == "income" and difference > 0):
        kind = "income" if difference > 0 else "expense"
        default = localization.category_name("Inne przychody" if kind == "income" else "Inne", localization.language_of(user))
        await app.db.transactions.update_one({"user_id": user_id, "op_id": body.op_id}, {"$setOnInsert": {
            "amount": abs(difference), "type": kind, "category": (body.category or default).strip(), "description": "",
            "date": insights.at_noon(facts["today"]), "local_day": facts["today"].isoformat(), "created_at": now,
            "is_recurring": False, "recurring_day": None, "recurring_parent_id": None, "receipt_image": None,
        }}, upsert=True)
    # Everything entered until now is inside the new balance, so nothing is counted twice
    settings = {**user["money_plan"], "balance": round(body.balance, 2), "balance_at": now + timedelta(milliseconds=1), "balance_day": facts["today"].isoformat()}
    settings["aside_extra"] = app.carry_savings(facts, plan, settings)
    await app.db.users.update_one({"_id": user["_id"]}, {"$set": {"money_plan": settings}})
    user["money_plan"] = settings
    await app.db.balance_history.insert_one({
        "user_id": user_id, "op_id": body.op_id, "account_id": None, "at": now, "before": plan["current"], "after": settings["balance"],
        "difference": difference, "reason": body.reason if difference else "confirmed",
    })
    return await app.plan_response(user, offset)


@app.api_router.get("/balance/history")
async def balance_history(user: dict = User):
    rows = await app.db.balance_history.find({"user_id": uid(user)}).sort("at", -1).to_list(50)
    return [{k: r.get(k) for k in ("at", "before", "after", "difference", "reason", "account_id")} for r in rows]


# ============= EXPECTED INCOMES AND BILLS =============

MATCH_DAYS = 6


def expected_income(facts: dict) -> List[dict]:
    """Incomes whose day has come and that nobody confirmed yet, each with an entry it may already be."""
    waiting = []
    for r in facts["recurring"]:
        if r.get("type") != "income":
            continue
        day = r["next_date"].date()
        if day > facts["today"] or (spending.parse_day(r.get("postponed_to")) or day) > facts["today"]:
            continue
        amount = cents(r["amount"] or 0)
        alike = [
            t for t in facts["transactions"]
            if t["type"] == "income" and not t.get("recurring_id") and abs((t["date"].date() - day).days) <= MATCH_DAYS
            and (not amount or abs(cents(t["amount"]) - amount) <= amount * 0.3)
        ]
        match = min(alike, key=lambda t: (abs(cents(t["amount"]) - amount), abs((t["date"].date() - day).days)), default=None)
        waiting.append({
            "id": str(r["_id"]), "name": r.get("name") or r["category"], "amount": r["amount"] or None, "occurrence": day.isoformat(),
            "late_days": (facts["today"] - day).days, "business": bool(r.get("business")),
            "match": {"id": str(match["_id"]), "amount": match["amount"], "date": match["date"].date().isoformat(), "description": match.get("description") or ""} if match else None,
        })
    return waiting


async def own_recurring(user: dict, rec_id: str, kind: str) -> dict:
    rec = await app.db.recurring_payments.find_one({"_id": app.to_object_id(rec_id, "Payment not found"), "user_id": uid(user), "type": kind})
    if not rec:
        raise HTTPException(status_code=404, detail="Payment not found")
    return rec


async def move_on(rec: dict, occurrence: date) -> None:
    """To the next time, unless another request already did it."""
    following = insights.next_occurrence(occurrence, rec.get("frequency", "monthly"), rec.get("anchor_day"))
    await app.db.recurring_payments.update_one(
        {"_id": rec["_id"], "next_date": insights.at_noon(occurrence)},
        {"$set": {"next_date": insights.at_noon(following), "postponed_to": None, "paid_part": 0}},
    )


class Confirm(BaseModel):
    occurrence: date
    amount: Optional[float] = Field(default=None, gt=0, lt=100_000_000)
    # An income typed in or imported earlier that is this very payment
    transaction_id: Optional[str] = Field(default=None, max_length=40)


@app.api_router.post("/income/{rec_id}/confirm")
async def confirm_income(rec_id: str, body: Confirm, offset: int = Offset, user: dict = User):
    """The money is in the account. One occurrence can be booked once, whatever is clicked."""
    rec, user_id = await own_recurring(user, rec_id, "income"), uid(user)
    mark = {"user_id": user_id, "occurrence": f"{rec_id}:{body.occurrence.isoformat()}"}
    booked = await app.db.transactions.find_one(mark)
    if not booked and rec["next_date"].date() != body.occurrence:
        raise HTTPException(status_code=409, detail="This payment has changed")
    if not booked and body.transaction_id:
        result = await app.db.transactions.update_one(
            {"_id": app.to_object_id(body.transaction_id, "Transaction not found"), "user_id": user_id, "type": "income", "recurring_id": None},
            {"$set": {"recurring_id": rec_id, "occurrence": mark["occurrence"], "business": bool(rec.get("business"))}},
        )
        if not result.matched_count:
            raise HTTPException(status_code=404, detail="Transaction not found")
    elif not booked:
        amount = body.amount or rec["amount"]
        if not amount:
            raise HTTPException(status_code=400, detail="Amount is required")
        today = await today_of(user, offset)
        await app.db.transactions.update_one(mark, {"$setOnInsert": {
            "amount": round(amount, 2), "type": "income", "category": rec["category"], "description": rec.get("name", ""),
            "date": insights.at_noon(today), "local_day": today.isoformat(), "recurring_id": rec_id, "business": bool(rec.get("business")),
            "is_recurring": False, "recurring_day": None, "recurring_parent_id": None, "receipt_image": None, "created_at": datetime.utcnow(),
        }}, upsert=True)
    await move_on(rec, body.occurrence)
    booked = await app.db.transactions.find_one(mark)
    return {"transaction_id": str(booked["_id"]), "business": bool(booked.get("business")), **await app.plan_response(user, offset)}


class Postpone(BaseModel):
    until: date


@app.api_router.post("/income/{rec_id}/postpone")
async def postpone_income(rec_id: str, body: Postpone, offset: int = Offset, user: dict = User):
    """It comes later this time. The usual day stays, and nothing is added to the balance."""
    rec = await own_recurring(user, rec_id, "income")
    if not await today_of(user, offset) < body.until <= rec["next_date"].date() + timedelta(days=366):
        raise HTTPException(status_code=400, detail="Choose a later day")
    await app.db.recurring_payments.update_one({"_id": rec["_id"]}, {"$set": {"postponed_to": body.until.isoformat()}})
    return await app.plan_response(user, offset)


class Occurrence(BaseModel):
    occurrence: date


@app.api_router.post("/income/{rec_id}/skip")
async def skip_income(rec_id: str, body: Occurrence, offset: int = Offset, user: dict = User):
    await move_on(await own_recurring(user, rec_id, "income"), body.occurrence)
    return await app.plan_response(user, offset)


@app.api_router.post("/recurring/{rec_id}/skip")
async def skip_bill(rec_id: str, body: Occurrence, offset: int = Offset, user: dict = User):
    """This bill doesn't have to be paid this time: what was kept for it is free again."""
    await move_on(await own_recurring(user, rec_id, "expense"), body.occurrence)
    return await app.plan_response(user, offset)


class PayBill(BaseModel):
    occurrence: date
    amount: float = Money
    partly: bool = False  # the rest is still to pay
    op_id: str = OpId


@app.api_router.post("/recurring/{rec_id}/pay")
async def pay_bill(rec_id: str, body: PayBill, offset: int = Offset, user: dict = User):
    """Paid before its day, in part or with another amount. The balance and what was kept fall together."""
    rec, user_id = await own_recurring(user, rec_id, "expense"), uid(user)
    if await app.db.transactions.find_one({"user_id": user_id, "op_id": body.op_id}):
        return await app.plan_response(user, offset)
    if rec["next_date"].date() != body.occurrence:
        raise HTTPException(status_code=409, detail="This payment has changed")
    partly = body.partly and cents(body.amount) < spending.open_amount(rec)
    # Claimed first: two clicks can't pay the same bill twice
    if partly:
        claimed = await app.db.recurring_payments.update_one(
            {"_id": rec["_id"], "next_date": rec["next_date"], "paid_part": rec.get("paid_part")},
            {"$set": {"paid_part": (cents(rec.get("paid_part") or 0) + cents(body.amount)) / 100}},
        )
    else:
        following = insights.next_occurrence(body.occurrence, rec.get("frequency", "monthly"), rec.get("anchor_day"))
        claimed = await app.db.recurring_payments.update_one(
            {"_id": rec["_id"], "next_date": rec["next_date"]}, {"$set": {"next_date": insights.at_noon(following), "paid_part": 0}},
        )
    if not claimed.modified_count:
        raise HTTPException(status_code=409, detail="This payment has changed")
    today = await today_of(user, offset)
    await app.db.transactions.insert_one({
        "user_id": user_id, "op_id": body.op_id, "amount": round(body.amount, 2), "type": "expense", "category": rec["category"],
        "description": rec.get("name", ""), "date": insights.at_noon(today), "local_day": today.isoformat(), "recurring_id": rec_id,
        "occurrence": f"{rec_id}:{body.occurrence.isoformat()}", "business": bool(rec.get("business")),
        "is_recurring": False, "recurring_day": None, "recurring_parent_id": None, "receipt_image": None, "created_at": datetime.utcnow(),
    })
    return await app.plan_response(user, offset)


# ============= RESERVES =============
#
# The amount of a reserve is the sum of its operations, so it can't drift away from its history.

class Rule(BaseModel):
    type: Literal["fixed", "percent"]
    value: float = Field(gt=0, lt=100_000_000)

    @model_validator(mode="after")
    def percent_is_a_share(self):
        if self.type == "percent" and self.value > 100:
            raise ValueError("A share can't be more than 100%")
        return self


class ReserveBody(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    kind: Literal["income_tax", "vat", "social", "costs", "staff", "other"] = "other"
    group: Literal["business", "savings"] = "business"
    rule: Optional[Rule] = None
    due: Optional[date] = None
    frequency: Optional[str] = Field(default=None, pattern=insights.FREQUENCY_PATTERN)


async def reserves_of(user_id: str) -> List[dict]:
    reserves = await app.db.reserves.find({"user_id": user_id}).to_list(100)
    if not reserves:
        return []
    sums = await app.db.reserve_ops.aggregate([
        {"$match": {"user_id": user_id, "target": {"$in": [f"reserve:{r['_id']}" for r in reserves]}}},
        {"$group": {"_id": "$target", "total": {"$sum": "$cents"}}},
    ]).to_list(None)
    totals = {s["_id"]: s["total"] for s in sums}
    return [
        {"id": str(r["_id"]), "name": r["name"], "kind": r["kind"], "group": r["group"], "rule": r.get("rule"), "due": r.get("due"),
         "frequency": r.get("frequency"), "system": r.get("system"), "amount": totals.get(f"reserve:{r['_id']}", 0) / 100}
        for r in reserves
    ]


async def own_reserve(user: dict, reserve_id: str) -> dict:
    found = next((r for r in await reserves_of(uid(user)) if r["id"] == reserve_id), None)
    if not found:
        raise HTTPException(status_code=404, detail="Reserve not found")
    return found


async def general_reserve(user: dict) -> str:
    """Savings without a goal. Made when first needed."""
    name = localization.category_name("Oszczędności", localization.language_of(user))
    key = {"user_id": uid(user), "system": GENERAL}
    await app.db.reserves.update_one(key, {"$setOnInsert": {"name": name, "kind": "other", "group": "savings", "created_at": datetime.utcnow()}}, upsert=True)
    return f"reserve:{(await app.db.reserves.find_one(key))['_id']}"


async def add_operation(user_id: str, op_id: str, target: str, amount: int, kind: str, **more) -> None:
    """Writes the operation once and, for a goal, adds it to the goal once."""
    key = {"user_id": user_id, "op_id": op_id}
    await app.db.reserve_ops.update_one(
        key, {"$setOnInsert": {"target": target, "cents": amount, "kind": kind, "at": datetime.utcnow(), "applied": not target.startswith("goal:"), **more}}, upsert=True
    )
    await apply_to_goal(await app.db.reserve_ops.find_one(key))


async def apply_to_goal(op: dict) -> None:
    if op["applied"]:
        return
    await app.db.goals.update_one(
        {"_id": ObjectId(op["target"][5:]), "user_id": op["user_id"], "applied": {"$ne": op["op_id"]}},
        {"$inc": {"current_amount": op["cents"] / 100}, "$push": {"applied": {"$each": [op["op_id"]], "$slice": -400}}},
    )
    # Taking a surplus back from a goal that was emptied in the meantime: there is nothing below zero
    await app.db.goals.update_one({"_id": ObjectId(op["target"][5:]), "user_id": op["user_id"], "current_amount": {"$lt": 0}}, {"$set": {"current_amount": 0}})
    await app.db.reserve_ops.update_one({"_id": op["_id"]}, {"$set": {"applied": True}})


async def finish_interrupted(user_id: str) -> None:
    try:
        async for op in app.db.reserve_ops.find({"user_id": user_id, "applied": False}):
            await apply_to_goal(op)
        async for day in app.db.days.find({"user_id": user_id, "synced": False}):
            await settle(day)
    except Exception as e:
        app.logger.error(f"Unfinished money operations could not be completed: {e}")


async def check_shares(user: dict, body: ReserveBody, skip: Optional[str] = None) -> None:
    if not body.rule or body.rule.type != "percent":
        return
    need_pro(user, "Automatic division")
    shares = sum(r["rule"]["value"] for r in await reserves_of(uid(user)) if r["rule"] and r["rule"]["type"] == "percent" and r["id"] != skip)
    if shares + body.rule.value > 100:
        raise HTTPException(status_code=400, detail="Shares add up to more than 100%")


def reserve_fields(body: ReserveBody) -> dict:
    return {**body.model_dump(exclude={"due"}), "name": body.name.strip(), "due": body.due.isoformat() if body.due else None}


@app.api_router.get("/reserves")
async def list_reserves(user: dict = User):
    return await reserves_of(uid(user))


@app.api_router.post("/reserves")
async def add_reserve(body: ReserveBody, user: dict = User):
    await check_shares(user, body)
    if await app.db.reserves.count_documents({"user_id": uid(user)}) >= 30:
        raise HTTPException(status_code=400, detail="Too many reserves")
    result = await app.db.reserves.insert_one({"user_id": uid(user), **reserve_fields(body), "created_at": datetime.utcnow()})
    return {"id": str(result.inserted_id)}


@app.api_router.put("/reserves/{reserve_id}")
async def change_reserve(reserve_id: str, body: ReserveBody, user: dict = User):
    old = await own_reserve(user, reserve_id)
    # Without Pro an existing share can stay as it is, but not change
    if (body.rule.model_dump() if body.rule else None) != old["rule"]:
        await check_shares(user, body, reserve_id)
    await app.db.reserves.update_one({"_id": ObjectId(reserve_id)}, {"$set": reserve_fields(body)})
    return {"status": "ok"}


@app.api_router.delete("/reserves/{reserve_id}")
async def remove_reserve(reserve_id: str, user: dict = User):
    """The money it held is free again; the history of the reserve goes with it."""
    await own_reserve(user, reserve_id)
    await app.db.reserves.delete_one({"_id": ObjectId(reserve_id)})
    await app.db.reserve_ops.delete_many({"user_id": uid(user), "target": f"reserve:{reserve_id}"})
    return {"status": "ok"}


class ReserveMove(BaseModel):
    amount: float = Field(gt=-100_000_000, lt=100_000_000)  # below zero: take back
    op_id: str = OpId


@app.api_router.post("/reserves/{reserve_id}/move")
async def move_reserve(reserve_id: str, body: ReserveMove, offset: int = Offset, user: dict = User):
    reserve = await own_reserve(user, reserve_id)
    if cents(reserve["amount"]) + cents(body.amount) < 0 and not await app.db.reserve_ops.find_one({"user_id": uid(user), "op_id": body.op_id}):
        raise HTTPException(status_code=400, detail="There isn't that much in the reserve")
    await add_operation(uid(user), body.op_id, f"reserve:{reserve_id}", cents(body.amount), "manual")
    return await app.plan_response(user, offset)


class ReservePay(BaseModel):
    amount: float = Money
    account_id: Optional[str] = None
    op_id: str = OpId


@app.api_router.post("/reserves/{reserve_id}/pay")
async def pay_from_reserve(reserve_id: str, body: ReservePay, offset: int = Offset, user: dict = User):
    """The tax or bill is paid: the balance and the reserve fall, what can be spent doesn't."""
    reserve, user_id = await own_reserve(user, reserve_id), uid(user)
    if body.account_id:
        await own_account(user_id, body.account_id)
    today, first = await today_of(user, offset), not await app.db.transactions.find_one({"user_id": user_id, "op_id": body.op_id})
    await app.db.transactions.update_one({"user_id": user_id, "op_id": body.op_id}, {"$setOnInsert": {
        "amount": round(body.amount, 2), "type": "expense", "category": localization.category_name("Dom i Rachunki", localization.language_of(user)),
        "description": reserve["name"], "date": insights.at_noon(today), "local_day": today.isoformat(), "reserve_id": reserve_id,
        "business": reserve["group"] == "business", "account_id": body.account_id, "created_at": datetime.utcnow(),
        "is_recurring": False, "recurring_day": None, "recurring_parent_id": None, "receipt_image": None,
    }}, upsert=True)
    paid = await app.db.transactions.find_one({"user_id": user_id, "op_id": body.op_id})
    # More than was kept comes out of the free money
    held = min(cents(body.amount), max(cents(reserve["amount"]), 0))
    if held:
        await add_operation(user_id, f"pay:{body.op_id}", f"reserve:{reserve_id}", -held, "payment", tx_id=str(paid["_id"]))
    if first and reserve["due"] and reserve["frequency"]:
        following = insights.next_occurrence(date.fromisoformat(reserve["due"]), reserve["frequency"])
        await app.db.reserves.update_one({"_id": ObjectId(reserve_id)}, {"$set": {"due": following.isoformat()}})
    return await app.plan_response(user, offset)


def suggest_division(amount: int, reserves: List[dict]) -> dict:
    """How the user's own rules divide an income, in cents. Rounded down; fixed amounts first, never more than came in."""
    left, parts = amount, []
    for r in sorted((r for r in reserves if r["rule"]), key=lambda r: r["rule"]["type"] != "fixed"):
        wanted = cents(r["rule"]["value"]) if r["rule"]["type"] == "fixed" else amount * cents(r["rule"]["value"]) // 10_000
        part = min(wanted, left)
        left -= part
        parts.append({"reserve_id": r["id"], "name": r["name"], "amount": part / 100, "cut": part < wanted})
    return {"parts": parts, "left": left / 100}


async def own_income(user: dict, tx_id: str) -> dict:
    t = await app.db.transactions.find_one({"_id": app.to_object_id(tx_id, "Transaction not found"), "user_id": uid(user), "type": "income"})
    if not t:
        raise HTTPException(status_code=404, detail="Transaction not found")
    return t


@app.api_router.get("/income/{tx_id}/division")
async def division(tx_id: str, user: dict = User):
    t = await own_income(user, tx_id)
    reserves = [r for r in await reserves_of(uid(user)) if r["group"] == "business"]
    # Rules made in Pro are kept after it ends, but the amounts are then filled in by hand
    usable = reserves if app.is_pro_user(user) else [r for r in reserves if not r["rule"] or r["rule"]["type"] == "fixed"]
    return {"amount": t["amount"], "divided": bool(t.get("divided")), "paused": len(usable) < len(reserves),
            "reserves": [{"id": r["id"], "name": r["name"]} for r in reserves], **suggest_division(cents(t["amount"]), usable)}


class Part(BaseModel):
    reserve_id: str = Field(max_length=40)
    amount: float = Field(ge=0, lt=100_000_000)


class Division(BaseModel):
    parts: List[Part] = Field(max_length=30)


@app.api_router.post("/income/{tx_id}/division")
async def divide(tx_id: str, body: Division, offset: int = Offset, user: dict = User):
    """Puts parts of a business income into reserves. The rest becomes private money."""
    t, user_id = await own_income(user, tx_id), uid(user)
    if t.get("divided"):
        return await app.plan_response(user, offset)
    known = {r["id"] for r in await reserves_of(user_id)}
    if any(p.reserve_id not in known for p in body.parts) or len({p.reserve_id for p in body.parts}) != len(body.parts):
        raise HTTPException(status_code=400, detail="Unknown reserve")
    if sum(cents(p.amount) for p in body.parts) > cents(t["amount"]):
        raise HTTPException(status_code=400, detail="The parts are more than the income")
    for p in body.parts:
        if p.amount:
            await add_operation(user_id, f"divide:{tx_id}:{p.reserve_id}", f"reserve:{p.reserve_id}", cents(p.amount), "income", tx_id=tx_id)
    await app.db.transactions.update_one({"_id": t["_id"]}, {"$set": {"divided": True, "business": True}})
    return await app.plan_response(user, offset)


async def after_delete(user_id: str, tx_id: str) -> None:
    """What an entry did to reserves goes away with it."""
    await app.db.reserve_ops.delete_many({"user_id": user_id, "tx_id": tx_id})


async def after_edit(t: dict) -> None:
    """A smaller income than was divided has to be divided again; a smaller payment gives the rest back."""
    tx_id, key = str(t["_id"]), {"user_id": t["user_id"], "tx_id": str(t["_id"])}
    if t.get("divided"):
        parts = await app.db.reserve_ops.find(key).to_list(50)
        if sum(p["cents"] for p in parts) > cents(t["amount"]):
            await app.db.reserve_ops.delete_many(key)
            await app.db.transactions.update_one({"_id": t["_id"]}, {"$set": {"divided": False}})
    elif t.get("reserve_id"):
        op = await app.db.reserve_ops.find_one({**key, "kind": "payment"})
        if op and -op["cents"] > cents(t["amount"]):
            await app.db.reserve_ops.update_one({"_id": op["_id"], "tx_id": tx_id}, {"$set": {"cents": -cents(t["amount"])}})


# ============= GOALS: history and forecast =============

async def note_goal_change(user: dict, goal_id: str, delta: float) -> None:
    """A contribution typed in by hand, for the history. The goal itself was already changed."""
    now = datetime.utcnow()
    await app.db.reserve_ops.insert_one({
        "user_id": uid(user), "op_id": f"goal:{goal_id}:{ObjectId()}", "target": f"goal:{goal_id}", "cents": cents(delta),
        "kind": "manual", "at": now, "applied": True,
    })


FORECAST_DAYS = 120


async def add_forecasts(user_id: str, goals: List[dict]) -> None:
    """Months to go, only from at least three contributions spread over a month or more."""
    now = datetime.utcnow()
    ops = await app.db.reserve_ops.find({"user_id": user_id, "target": {"$regex": "^goal:"}, "at": {"$gte": now - timedelta(days=FORECAST_DAYS)}}).to_list(None)
    for g in goals:
        mine = [o for o in ops if o["target"] == f"goal:{g['_id']}"]
        put = sum(o["cents"] for o in mine)
        missing = cents(g["target_amount"]) - cents(g["current_amount"])
        days = (now - min((o["at"] for o in mine), default=now)).days
        if len(mine) >= 3 and days >= 30 and put > 0 and missing > 0:
            g["months_left"] = round(missing / (put / days * 365 / 12), 1)


@app.api_router.get("/goals/{goal_id}/history")
async def goal_history(goal_id: str, user: dict = User):
    rows = await app.db.reserve_ops.find({"user_id": uid(user), "target": f"goal:{goal_id}"}).sort("at", -1).to_list(200)
    return [{"at": o["at"], "amount": o["cents"] / 100, "kind": o["kind"], "day": o.get("day")} for o in rows]


# ============= CLOSING THE DAY =============
#
# `days` keeps one record per calendar day:
#   start_plan  what the plan said when the day was first seen; never changed
#   plan        the plan after corrections during that day (a new balance, a confirmed income)
#   status      "open" or "confirmed"; without a confirmation every result is an estimate
#   spent, surplus, saved, target  as confirmed
#   rev         grows with every confirmation or correction; `synced` is false until the reserve follows

LOOK_BACK = 14


async def snapshot(user: dict, day: date, plan: Optional[dict], starting: bool = False) -> Optional[dict]:
    """Remembers the plan of the day the first time it is seen and notes later changes of it.

    `starting`: the plan is being set up right now (bills are still being added), so the day has no history yet.
    """
    key = {"user_id": uid(user), "day": day.isoformat()}
    known = await app.db.days.find_one(key)
    if plan is None:
        return known
    amount = 0 if plan["status"] == "short" else cents(plan["per_day"])
    if known is None:
        await app.db.days.update_one(key, {"$setOnInsert": {
            "start_plan": amount, "plan": amount, "status": "open", "rev": 0, "synced": True,
            "timezone": user.get("timezone"), "corrections": [], "created_at": datetime.utcnow(),
        }}, upsert=True)
        return await app.db.days.find_one(key)
    if starting and known["status"] == "open" and known["start_plan"] != amount:
        await app.db.days.update_one({**key, "status": "open"}, {"$set": {"start_plan": amount, "plan": amount, "corrections": []}})
        return {**known, "start_plan": amount, "plan": amount, "corrections": []}
    if known["status"] == "open" and known["plan"] != amount:
        await app.db.days.update_one({**key, "status": "open"}, {
            "$set": {"plan": amount},
            "$push": {"corrections": {"$each": [{"at": datetime.utcnow(), "from": known["plan"], "to": amount}], "$slice": -20}},
        })
        known["plan"] = amount
    return known


def day_view(doc: dict, spent: int) -> dict:
    confirmed = doc["status"] == "confirmed"
    used = doc["spent"] if confirmed else spent
    result = doc["plan"] - used
    return {
        "day": doc["day"], "status": "confirmed" if confirmed else "estimated",
        "start_plan": doc["start_plan"] / 100, "plan": doc["plan"] / 100, "spent": used / 100,
        "surplus": max(result, 0) / 100, "over": max(-result, 0) / 100,
        "saved": (doc.get("saved") or 0) / 100, "target": doc.get("target"), "choice": doc.get("choice"),
        # An entry added, changed or removed after the day was closed
        "changed": {"spent": spent / 100, "surplus": max(doc["plan"] - spent, 0) / 100, "over": max(spent - doc["plan"], 0) / 100}
        if confirmed and spent != doc["spent"] else None,
    }


async def day_state(user: dict, facts: dict, plan: Optional[dict]) -> Optional[dict]:
    today = facts["today"]
    if plan is None:
        return None
    started = (facts["settings"] or {}).get("start_at")
    starting = bool(started) and app.local_time(started, user, 0).date() == today and plan["spent_today"] == 0
    await snapshot(user, today, plan, starting)
    docs = await app.db.days.find({"user_id": uid(user), "day": {"$gte": (today - timedelta(days=LOOK_BACK)).isoformat(), "$lte": today.isoformat()}}).sort("day", -1).to_list(None)
    views = [day_view(d, spending.spent_on(facts["transactions"], date.fromisoformat(d["day"]))) for d in docs]
    now = next((v for v in views if v["day"] == today.isoformat()), None)
    past = [v for v in views if v is not now]
    yesterday = (today - timedelta(days=1)).isoformat()
    return {
        "today": now,
        # Only yesterday: nobody remembers what was spent a week ago
        "to_confirm": next((v for v in past if v["day"] == yesterday and v["status"] == "estimated" and v["plan"] > 0), None),
        "changed": next((v for v in views if v["changed"]), None),
        "last": next((v for v in past if v["status"] == "confirmed"), None),
        "rule": user.get("surplus_rule") or {"mode": "flexible"},
    }


class CloseDay(BaseModel):
    # "auto" follows the saved rule (Pro); the others are a choice for this one day
    choice: Literal["keep", "save", "split", "auto"] = "keep"
    percent: int = Field(default=FREE_SPLIT, ge=1, le=99)
    target: Optional[str] = Field(default=None, max_length=60)  # "goal:<id>"; None: general savings


async def savings_target(user: dict, target: Optional[str]) -> str:
    if target and target.startswith("goal:"):
        goal = await app.db.goals.find_one({"_id": app.to_object_id(target[5:], "Goal not found"), "user_id": uid(user)})
        if not goal:
            raise HTTPException(status_code=404, detail="Goal not found")
        if goal.get("on_account") is False:
            raise HTTPException(status_code=400, detail="The money of this goal is in another account. Move it with a transfer.")
        return target
    return await general_reserve(user)


async def settle(doc: dict) -> None:
    """Brings the reserve in line with what was confirmed for the day. Running it again adds nothing."""
    user_id, day = doc["user_id"], doc["day"]
    ops = await app.db.reserve_ops.find({"user_id": user_id, "day": day, "kind": "surplus"}).to_list(None)
    have: Dict[str, int] = {}
    for o in ops:
        have[o["target"]] = have.get(o["target"], 0) + o["cents"]
    want = {doc["target"]: doc["saved"]} if doc.get("target") and doc.get("saved") else {}
    for target in {*have, *want}:
        difference = want.get(target, 0) - have.get(target, 0)
        if difference:
            await add_operation(user_id, f"surplus:{day}:{doc['rev']}:{target}", target, difference, "surplus", day=day)
    await app.db.days.update_one({"_id": doc["_id"], "rev": doc["rev"]}, {"$set": {"synced": True}})


@app.api_router.post("/days/{day}/close")
async def close_day(day: date, body: CloseDay, offset: int = Offset, user: dict = User):
    """All spending of the day is entered. Also used again after a correction: only the difference moves."""
    facts = await app.money_facts(user, offset)
    if not facts["today"] - timedelta(days=LOOK_BACK) <= day <= facts["today"]:
        raise HTTPException(status_code=400, detail="This day can't be closed any more")
    plan = app.calculate(facts)
    key = {"user_id": uid(user), "day": day.isoformat()}
    doc = await snapshot(user, day, plan) if day == facts["today"] else await app.db.days.find_one(key)
    if doc is None or plan is None:
        raise HTTPException(status_code=404, detail="There is no plan for this day")

    choice, percent, target = body.choice, body.percent, body.target
    if choice == "auto":
        rule = user.get("surplus_rule") or {"mode": "flexible"}
        automatic = app.is_pro_user(user) and rule["mode"] != "flexible"
        choice = {"saving": "save", "balanced": "split"}.get(rule["mode"], "keep") if automatic else "keep"
        percent, target = rule.get("percent") or FREE_SPLIT, rule.get("target")
        if target and not await app.db.goals.find_one({"_id": ObjectId(target[5:]), "user_id": uid(user), "on_account": {"$ne": False}}):
            target = None  # the goal of the rule is gone: the day can still be closed
    elif choice == "split" and percent != FREE_SPLIT:
        need_pro(user, "Another proportion")

    spent = spending.spent_on(facts["transactions"], day)
    surplus = max(doc["plan"] - spent, 0)
    saved = {"keep": 0, "save": surplus, "split": surplus * percent // 100}[choice]
    # Never more than there really is: a bill added since then comes first
    saved = max(min(saved, max(cents(plan["free"]), 0) + (doc.get("saved") or 0)), 0)
    wanted = {
        "status": "confirmed", "spent": spent, "surplus": surplus, "choice": choice, "saved": saved,
        "target": await savings_target(user, target) if saved else None,
    }
    if any(doc.get(k) != v for k, v in wanted.items()):
        # The revision makes two clicks, or two phones, one confirmation
        result = await app.db.days.update_one(
            {**key, "rev": doc["rev"]}, {"$set": {**wanted, "confirmed_at": datetime.utcnow(), "synced": False}, "$inc": {"rev": 1}}
        )
        if not result.modified_count:
            return await app.plan_response(user, offset)
        await settle(await app.db.days.find_one(key))
        await app.record_event(user, "first_day_closed")
    return await app.plan_response(user, offset)


@app.api_router.post("/days/{day}/reopen")
async def reopen_day(day: date, offset: int = Offset, user: dict = User):
    """Takes the confirmation back. Money put aside from that day is free again."""
    key = {"user_id": uid(user), "day": day.isoformat()}
    doc = await app.db.days.find_one(key)
    if not doc:
        raise HTTPException(status_code=404, detail="There is no plan for this day")
    if doc["status"] == "confirmed":
        await app.db.days.update_one({**key, "rev": doc["rev"]}, {
            "$set": {"status": "open", "saved": 0, "target": None, "choice": None, "synced": False}, "$inc": {"rev": 1}})
        await settle(await app.db.days.find_one(key))
    return await app.plan_response(user, offset)


@app.api_router.get("/days")
async def list_days(offset: int = Offset, limit: int = Query(default=30, ge=1, le=120), user: dict = User):
    facts = await app.money_facts(user, offset)
    days = LOOK_BACK if not app.is_pro_user(user) else limit  # the full history of progress is part of Pro
    docs = await app.db.days.find({"user_id": uid(user)}).sort("day", -1).to_list(min(days, limit))
    first = (facts["today"] - timedelta(days=app.PLAN_HISTORY_DAYS - 2)).isoformat()
    return [
        day_view(d, spending.spent_on(facts["transactions"], date.fromisoformat(d["day"])) if d["day"] >= first else d.get("spent") or 0)
        for d in docs
    ]


class SurplusRule(BaseModel):
    mode: Literal["flexible", "saving", "balanced"]
    percent: int = Field(default=FREE_SPLIT, ge=1, le=99)
    target: Optional[str] = Field(default=None, max_length=60)


@app.api_router.put("/surplus-rule")
async def save_rule(body: SurplusRule, user: dict = User):
    """For the days closed from now on; nothing that was already divided moves."""
    if body.mode != "flexible":
        need_pro(user, "Automatic division")
        if body.target:
            await savings_target(user, body.target)
    rule = {**body.model_dump(), "since": datetime.utcnow()}
    await app.db.users.update_one({"_id": user["_id"]}, {"$set": {"surplus_rule": rule}})
    return {"mode": rule["mode"], "percent": rule["percent"], "target": rule["target"]}


async def surplus_waiting(user_id: str, today: date) -> float:
    """Confirmed surpluses of this week that stayed in the budget, less what later days spent over their plan."""
    monday = today - timedelta(days=today.weekday())
    days = await app.db.days.find({"user_id": user_id, "status": "confirmed", "day": {"$gte": monday.isoformat()}}).sort("day", 1).to_list(None)
    left = 0
    for d in days:
        left = max(left + d["plan"] - d["spent"] - (d.get("saved") or 0), 0)
    return left / 100


# ============= "CAN I BUY THIS?" =============

class Purchase(BaseModel):
    amount: float = Money
    day: Optional[date] = None
    monthly: bool = False


def simulate(facts: dict, amount: float, day: Optional[date] = None, monthly: bool = False, closed: bool = False) -> Optional[dict]:
    """The same calculation twice, without and with the purchase. Nothing is saved.

    `closed`: today is already settled, so the daily amount is the one from tomorrow.
    """
    before = app.calculate(facts)
    if before is None:
        return None
    today = facts["today"]
    day = max(day or today, today)
    # Spread over the whole plan, like a bill: the question is what is left for the other days
    entry = {"type": "expense", "amount": amount, "date": insights.at_noon(day), "created_at": datetime.utcnow() + timedelta(seconds=1),
             "created_day": today, "category": "", "description": "", "recurring_id": "simulation"}
    bill = {"type": "expense", "amount": amount, "name": "", "category": "", "frequency": "monthly", "active": True, "anchor_day": day.day,
            "next_date": insights.at_noon(insights.next_occurrence(day, "monthly", day.day))}
    after = app.calculate({
        **facts, "transactions": [*facts["transactions"], entry], "recurring": [*facts["recurring"], bill] if monthly else facts["recurring"],
    })
    if closed and before["tomorrow_per_day"] is not None:
        before, after = ({**p, "per_day": p["tomorrow_per_day"]} for p in (before, after))
    saved = before["reserved"] + before["goals_total"] + before["savings_total"]
    lacking = max(-cents(after["free"]), 0) - max(-cents(before["free"]), 0)
    from_savings = min(lacking, cents(saved)) / 100
    missing = lacking / 100 - from_savings
    pace = lambda p: p["forecast"]["left_at_payday"] if p["forecast"] else None  # noqa: E731
    over = cents(before["budget"]["left"]) - cents(after["budget"]["left"]) if before["budget"] else 0
    over_budget = max(-cents(after["budget"]["left"]), 0) / 100 if over and not before["budget"]["used_up"] else 0
    tight = after["per_day"] < before["per_day"] * 0.6 or from_savings > 0 or over_budget >= 1 or (pace(after) is not None and pace(after) < 0 <= pace(before))
    side = lambda p: {"balance": p["current"], "free": max(p["free"], 0), "per_day": p["per_day"], "left_at_payday": pace(p)}  # noqa: E731
    return {
        "verdict": "short" if missing > 0 else "tight" if tight else "fits",
        "without": {**side(before), "saved": round(saved, 2)}, "with": {**side(after), "saved": round(saved - from_savings, 2)},
        "from_savings": round(from_savings, 2), "missing": round(missing, 2), "over_budget": over_budget,
        "monthly": amount if monthly else 0, "days_left": before["days_left"], "until": before["payday"],
    }


@app.api_router.post("/simulate")
async def simulate_purchase(body: Purchase, offset: int = Offset, user: dict = User):
    need_pro(user, "Checking a purchase")
    facts = await app.money_facts(user, offset)
    today = await app.db.days.find_one({"user_id": uid(user), "day": facts["today"].isoformat()}, {"status": 1})
    result = simulate(facts, body.amount, body.day, body.monthly, closed=(today or {}).get("status") == "confirmed")
    if result is None:
        raise HTTPException(status_code=400, detail="Set up the plan first")
    return result


# ============= PROGRESS =============

MILESTONES = (100, 500, 1000)


async def savings_of(user: dict, facts: dict, plan: Optional[dict], since: Optional[datetime] = None) -> dict:
    """Four kinds of saving that are easy to mix up, kept apart."""
    user_id = uid(user)
    put = {"user_id": user_id, "$or": [{"target": {"$regex": "^goal:"}}, {"kind": "surplus"}]}
    if since:
        put["at"] = {"$gte": since}
    ops = await app.db.reserve_ops.find(put).to_list(None)
    savings_accounts = {a["id"] for a in facts["accounts"] if a["purpose"] == "savings"}
    moved = sum(
        cents(t["amount"]) * ((t["to"] in savings_accounts) - (t["from"] in savings_accounts))
        for t in facts["transfers"] if not since or t["at"] >= since
    )
    return {
        "put_aside": sum(o["cents"] for o in ops) / 100,
        "from_surplus": sum(o["cents"] for o in ops if o["kind"] == "surplus") / 100,
        "transferred": moved / 100,
        "planned": plan["reserved"] if plan else 0,
        "virtual": round(plan["goals_total"] + plan["savings_total"], 2) if plan else 0,
        "separate": round(sum(a["balance"] for a in (plan or {}).get("accounts", []) if a["purpose"] == "savings"), 2),
    }


@app.api_router.get("/progress")
async def progress(offset: int = Offset, user: dict = User):
    """What was really achieved: from confirmed days and recorded contributions, never from missing data."""
    facts = await app.money_facts(user, offset)
    plan, user_id = app.calculate(facts), uid(user)
    confirmed = await app.db.days.find({"user_id": user_id, "status": "confirmed"}).sort("day", 1).to_list(None)
    savings = await savings_of(user, facts, plan)
    week = await savings_of(user, facts, plan, datetime.utcnow() - timedelta(days=7))
    total = savings["put_aside"] + max(savings["transferred"], 0)
    ops = await app.db.reserve_ops.find({"user_id": user_id, "cents": {"$gt": 0}, "$or": [{"target": {"$regex": "^goal:"}}, {"kind": "surplus"}]}, {"at": 1}).to_list(None)
    months = sorted({(o["at"].year, o["at"].month) for o in ops})
    in_a_row = any((a[0] * 12 + a[1] + 2) == (c[0] * 12 + c[1]) for a, c in zip(months, months[2:]))
    # A month counts when most of its days were confirmed and together they kept to the plan
    by_month: Dict[str, List[dict]] = {}
    for d in confirmed:
        by_month.setdefault(d["day"][:7], []).append(d)
    on_plan = any(len(ds) >= 20 and sum(d["plan"] - d["spent"] for d in ds) >= 0 for m, ds in by_month.items() if m < facts["today"].isoformat()[:7])
    first_month = insights.add_months(facts["today"].replace(day=1), -1)
    monthly = sum(t["amount"] for t in facts["transactions"] if t["type"] == "expense" and not t.get("business") and (t["date"].year, t["date"].month) == (first_month.year, first_month.month))
    cushion = sum(g["current_amount"] for g in facts["goals"] if spending.is_cushion(g))
    done = {
        "first_day": bool(confirmed),
        "first_surplus": any(d["surplus"] > 0 for d in confirmed),
        **{f"saved_{n}": total >= n for n in MILESTONES},
        "first_goal": any(cents(g["current_amount"]) >= cents(g["target_amount"]) for g in facts["goals"]),
        "month_on_plan": on_plan,
        "three_months": in_a_row,
        "month_covered": monthly > 0 and cushion >= monthly,
    }
    return {
        "achievements": [{"key": k, "done": v} for k, v in done.items()] if not user.get("achievements_off") else [],
        "confirmed_days": len(confirmed),
        "savings": savings,
        "week": {"put_aside": round(week["put_aside"] + max(week["transferred"], 0), 2)},
    }


# ============= WEEKLY SUMMARY =============

@app.api_router.get("/reports/weekly")
async def weekly_report(offset: int = Offset, back: int = Query(default=1, ge=0, le=5), user: dict = User):
    """Monday to Sunday. Cash flow, the result against the plan and savings are three different things here."""
    facts = await app.money_facts(user, offset)
    today = facts["today"]
    start = today - timedelta(days=today.weekday() + 7 * back)
    end = min(start + timedelta(days=6), today)
    rows = [t for t in facts["transactions"] if start <= t["date"].date() <= end and not t.get("business")]
    spent = [t for t in rows if t["type"] == "expense"]
    categories: Dict[str, int] = {}
    for t in spent:
        name = t.get("category") or "Inne"
        categories[name] = categories.get(name, 0) + cents(t["amount"])
    days = await app.db.days.find({"user_id": uid(user), "status": "confirmed", "day": {"$gte": start.isoformat(), "$lte": end.isoformat()}}).to_list(None)
    ops = await app.db.reserve_ops.find({
        "user_id": uid(user), "at": {"$gte": datetime.combine(start, datetime.min.time()), "$lt": datetime.combine(end + timedelta(days=1), datetime.min.time())},
        "$or": [{"target": {"$regex": "^goal:"}}, {"kind": "surplus"}],
    }).to_list(None)
    return {
        "from": start.isoformat(), "to": end.isoformat(), "unfinished": end < start + timedelta(days=6),
        "expenses": sum(cents(t["amount"]) for t in spent) / 100,
        "income": sum(cents(t["amount"]) for t in rows if t["type"] == "income") / 100,
        "confirmed_days": len(days), "days": (end - start).days + 1,
        # Only confirmed days; a surplus that was spent on the next day lowers that day's result
        "against_plan": sum(d["plan"] - d["spent"] for d in days) / 100 if days else None,
        "put_aside": sum(o["cents"] for o in ops) / 100,
        "categories": [{"category": k, "amount": v / 100} for k, v in sorted(categories.items(), key=lambda c: -c[1])[:3]],
    }


async def month_extras(user: dict, offset: int, year: int, month: int, rows: List[dict]) -> dict:
    """What the monthly summary adds: fixed and other spending, real savings, the cushion and the next month."""
    start, end = app.month_range(year, month)
    facts = await app.money_facts(user, offset)
    plan = app.calculate(facts)
    spent = [t for t in rows if t["type"] == "expense"]
    regular = [r for r in facts["recurring"] if r.get("type", "expense") == "expense"]
    # A bill typed in or imported by hand is the same bill as the one in regular payments
    names = {fold(r.get("name") or "").strip() for r in regular} - {""}
    fixed = sum(cents(t["amount"]) for t in spent if t.get("recurring_id") or fold(t.get("description") or "").strip() in names)
    ops = await app.db.reserve_ops.find({
        "user_id": uid(user), "at": {"$gte": start, "$lt": end}, "$or": [{"target": {"$regex": "^goal:"}}, {"kind": "surplus"}],
    }).to_list(None)
    savings_accounts = {a["id"] for a in facts["accounts"] if a["purpose"] == "savings"}
    moved = sum(cents(t["amount"]) * ((t["to"] in savings_accounts) - (t["from"] in savings_accounts)) for t in facts["transfers"] if start <= t["at"] < end)
    days = await app.db.days.find({"user_id": uid(user), "status": "confirmed", "day": {"$gte": start.date().isoformat(), "$lt": end.date().isoformat()}}).to_list(None)
    cushion = [g for g in facts["goals"] if spending.is_cushion(g)]
    other = sum(cents(t["amount"]) for t in spent) - fixed
    return {
        "fixed": fixed / 100, "variable": other / 100,
        "put_aside": sum(o["cents"] for o in ops) / 100, "transferred": moved / 100,
        "held_now": round(plan["reserved"] + plan["goals_total"] + plan["savings_total"] + plan["business_total"], 2) if plan else None,
        "goals_reached": [g["name"] for g in facts["goals"] if cents(g["current_amount"]) >= cents(g["target_amount"])],
        "cushion": {"amount": sum(g["current_amount"] for g in cushion), "target": sum(g["target_amount"] for g in cushion)} if cushion else None,
        "confirmed_days": len(days), "against_plan": sum(d["plan"] - d["spent"] for d in days) / 100 if days else None,
        "next_month": {
            "bills": round(sum(insights.monthly_equivalent(r["amount"], r.get("frequency", "monthly")) for r in regular), 2),
            "other": round(other / 100), "set_aside": (facts["settings"] or {}).get("set_aside") or 0,
        } if spent else None,
    }
