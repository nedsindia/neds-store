"""Platform onboarding and city-scoped operations for the pilot."""
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, SecretStr
from pymongo.errors import DuplicateKeyError

from audit import log_event
from auth import get_current_user, hash_password, require_super_admin
from db import get_db
from models import new_id, utcnow

router = APIRouter(tags=["City partners"])


class Form(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, allow_inf_nan=False)


class Terms(Form):
    joining_fee: int = Field(25000, ge=0, le=10000000)
    monthly_fee: int = Field(2000, ge=0, le=1000000)
    platform_share: float = Field(50, ge=0, le=100)


class Account(Form):
    name: str = Field(min_length=2, max_length=90)
    mobile: str = Field(pattern=r"^[6-9][0-9]{9}$")
    password: SecretStr = Field(min_length=10, max_length=64)


class Partner(Account):
    city: str = Field(min_length=2, max_length=80)
    state: str = Field(min_length=2, max_length=80)
    terms: Terms = Field(default_factory=Terms)


class Member(Account):
    role: Literal["seller", "rider"]


class Activation(Form):
    active: bool


async def create_account(form, actor, role, city_id, **fields):
    password = form.password.get_secret_value()
    if len(password.encode()) > 72 or len(password.strip()) < 10:
        raise HTTPException(422, "Choose a password of 10 or more characters within 72 bytes")
    now = utcnow()
    account = dict(id=new_id(), name=form.name, mobile=form.mobile,
                   password_hash=hash_password(password), role=role, city_id=city_id,
                   created_at=now, updated_at=now, **fields)
    try:
        await get_db().users.insert_one(account)
    except DuplicateKeyError:
        raise HTTPException(409, "Mobile number or city already registered")
    await log_event(actor, "account.create", "user", account["id"], {"city_id": city_id, "role": role})
    return {"id": account["id"], "city_id": city_id}


@router.post("/platform/partners", status_code=201)
async def create_partner(body: Partner, actor=Depends(require_super_admin)):
    # MongoDB's unique _id enforces one partner per normalized city/state in pilot.
    import json
    import unicodedata
    key = [" ".join(unicodedata.normalize("NFKC", v).casefold().split()) for v in (body.state, body.city)]
    return await create_account(body, actor, "city_partner", new_id(), active=True,
                                _id="partner:" + json.dumps(key, ensure_ascii=False),
                                city=body.city, state=body.state, terms=body.terms.model_dump())


@router.get("/platform/partners")
async def partners(actor=Depends(require_super_admin)):
    fields = {"_id": 0, **dict.fromkeys(("id", "name", "mobile", "city", "state", "city_id", "terms", "active"), 1)}
    return {"items": await get_db().users.find({"role": "city_partner"}, fields).sort("city", 1).to_list(500)}


async def update(query, change, actor):
    result = await get_db().users.update_one(query, {"$set": {**change, "updated_at": utcnow()}})
    if not result.matched_count:
        raise HTTPException(404, "Account unavailable")
    await log_event(actor, "account.update", "user", query["id"], change)
    return {"ok": True}


@router.patch("/platform/partners/{uid}/active")
async def partner_active(uid: str, body: Activation, actor=Depends(require_super_admin)):
    return await update({"id": uid, "role": "city_partner"}, body.model_dump(), actor)


@router.put("/platform/partners/{uid}/terms")
async def terms(uid: str, body: Terms, actor=Depends(require_super_admin)):
    return await update({"id": uid, "role": "city_partner"}, {"terms": body.model_dump()}, actor)


async def partner(actor=Depends(get_current_user)):
    if actor["role"] != "city_partner" or not actor.get("city_id"):
        raise HTTPException(403, "City partner account required")
    return actor


@router.post("/partner/members", status_code=201)
async def register_member(body: Member, actor=Depends(partner)):
    return await create_account(body, actor, body.role, actor["city_id"], active=False, approval="pending")


@router.patch("/partner/members/{uid}")
async def approve_member(uid: str, body: Activation, actor=Depends(partner)):
    return await update({"city_id": actor["city_id"], "id": uid, "role": {"$in": ["seller", "rider"]}},
                        {"active": body.active, "approval": "approved" if body.active else "suspended"}, actor)


@router.get("/partner/overview")
async def overview(actor=Depends(partner)):
    db = get_db()
    city = {"city_id": actor["city_id"]}
    members = await db.users.find({**city, "role": {"$in": ["seller", "rider"]}},
        {"_id": 0, "name": 1, "role": 1, "id": 1, "active": 1, "approval": 1}).sort("created_at", -1).to_list(500)
    live = {**city, "status": {"$in": ["placed", "accepted", "packed", "out_for_delivery"]}}
    orders = await db.orders.find(live, {"_id": 0, "id": 1, "status": 1, "total": 1}).sort("created_at", -1).to_list(100)
    deliveries = await db.deliveries.find({**city, "order_id": {"$in": [o["id"] for o in orders]},
        "status": "pending_assignment"}, {"_id": 0, "order_id": 1, "id": 1}).to_list(100)
    pending = {d["order_id"]: d["id"] for d in deliveries}
    for order in orders:
        if order["status"] in ("accepted", "packed"):
            order["assignable"] = pending.get(order["id"])
    return {"city": actor["city"], "state": actor["state"], "terms": actor["terms"],
            "members": members, "orders": orders, "live_count": await db.orders.count_documents(live)}
