"""Shared order scope. Unmapped legacy orders require explicit migration for city staff."""
from fastapi import HTTPException


def scope(user):
    role = user["role"]
    if role == "super_admin":
        return {}
    if role in {"manager", "staff_admin", "city_partner"}:
        if not user.get("city_id"):
            raise HTTPException(403, "City mapping required")
        return {"city_id": user["city_id"]}
    if role in {"seller", "rider", "customer"}:
        return {}
    raise HTTPException(403, "Order access denied")


async def shop_context(db, items):
    ids = {item.get("seller_id") for item in items}
    if len(ids) != 1 or not all(ids):
        raise HTTPException(409, "Choose products from one shop per order")
    shop = await db.users.find_one({"id": ids.pop(), "role": "seller", "active": {"$ne": False}})
    if not shop or not shop.get("city_id"):
        raise HTTPException(409, "Shop is unavailable or awaiting city mapping")
    if shop.get("shop_open") is False:
        raise HTTPException(409, "Shop is closed")
    return shop


def authorize(user, order, delivery):
    role = user["role"]
    if any(order.get(k) != v for k, v in scope(user).items()):
        raise HTTPException(403, "Outside your city")
    if role in {"seller", "rider"} and (
        not user.get("city_id") or user["city_id"] != order.get("city_id")
    ):
        raise HTTPException(403, "Outside your city")
    if role == "seller" and {i.get("seller_id") for i in order["items"]} != {user["id"]}:
        raise HTTPException(403, "Not your shop")
    if role == "rider" and (not delivery or delivery.get("rider_id") != user["id"]):
        raise HTTPException(403, "Not your route")
    if role == "customer" and order["customer_id"] != user["id"]:
        raise HTTPException(403, "Not your order")


def transition(user, order, delivery, target):
    authorize(user, order, delivery)
    steps = {"placed": "accepted", "accepted": "packed", "packed": "out_for_delivery"}
    if steps.get(order["status"]) != target:
        raise HTTPException(409, "Invalid order transition")
    if target == "out_for_delivery":
        if user["role"] != "rider" or delivery.get("status") != "rider_accepted":
            raise HTTPException(403, "Assigned rider must confirm pickup")
    elif user["role"] not in {"seller", "manager", "staff_admin", "super_admin"}:
        raise HTTPException(403, "Seller confirmation required")
