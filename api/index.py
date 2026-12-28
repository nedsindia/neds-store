"""Temporary COD sandbox. Only deploy with a dedicated pilot database credential."""
import hashlib, os, re, sys
from pathlib import Path
from uuid import UUID
from typing import Literal
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"backend"))
os.environ.update(DB_NAME="neds_store_pilot", NEDS_DB_CHECK_ONLY="0", NEDS_ENABLE_SEED="0")
from fastapi import FastAPI, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel, UUID4
from server import api_router
from db import get_db, pilot_scope
from auth import create_access_token
from routes.admin_routes import DEFAULT_RULES

app=FastAPI(docs_url=None,redoc_url=None,openapi_url=None)
app.include_router(api_router)
allowed={
 "GET":r"auth/me|categories|products|public/(nearby|products|product/[\w-]+)|customer/(addresses|orders(?:/[\w-]+)?)|orders(?:/[\w-]+)?|deliveries",
 "POST":r"checkout/preview|orders|deliveries/[\w-]+/(location|verify|decision)",
 "PATCH":r"orders/[\w-]+/status"
}

def prefix(key):
    return "p"+hashlib.sha256(UUID(str(key)).bytes).hexdigest()[:24]

@app.middleware("http")
async def isolate(request,call_next):
    path=request.url.path
    if int(request.headers.get("content-length") or 0)>8192:
        return JSONResponse({},413)
    if path=="/api/pilot/start" and request.method=="POST":
        return await call_next(request)
    if not re.fullmatch("/api/(?:"+allowed.get(request.method,"(?!)")+")",path):
        return JSONResponse({"detail":"Unavailable in test mode"},403)
    try:
        scope=prefix(request.headers.get("x-pilot",""))
    except ValueError:
        return JSONResponse({},403)
    if not await get_db().sessions.find_one({"scope":scope,"ready":True}):
        return JSONResponse({},403)
    if path=="/api/orders" and request.method=="POST":
        data=await request.json()
        if data.get("payment_method")!="cod" or data.get("delivery_address")!="Test street, Bettiah, Bihar, 845438":
            return JSONResponse({},400)
    token=pilot_scope.set(scope)
    try:
        response=await call_next(request)
        if response.status_code==200 and path.endswith("/status"):
            db=get_db()
            oid=path.split("/")[-2]
            if await db.orders.find_one({"id":oid,"status":"packed"}):
                await db.deliveries.update_one({"order_id":oid,"status":"pending_assignment"},
                    {"$set":{"rider_id":scope+"rider","status":"assigned"}})
        response.headers["Cache-Control"]="private, no-store"
        return response
    finally:
        pilot_scope.reset(token)

class Start(BaseModel):
    key: UUID4
    role: Literal["customer","seller","rider"]

@app.post("/api/pilot/start")
async def start(body:Start):
    scope=prefix(body.key)
    sessions=get_db().sessions
    if not await sessions.find_one({"scope":scope}):
        for slot in range(12):
            result=await sessions.update_one({"_id":slot},{"$setOnInsert":{"scope":scope}},upsert=True)
            if result.upserted_id is not None:
                break
        else:
            raise HTTPException(429,"Pilot full")
    token=pilot_scope.set(scope)
    try:
        db=get_db()
        if not await sessions.find_one({"scope":scope,"ready":True}):
            for name,field in [('deliveries','order_id'),('delivery_verifications','order_id'),('seller_earnings','order_id'),('rider_earnings','order_id')]:
                await db[name].create_index(field,unique=True)
            for n,role in enumerate(("customer","seller","rider")):
                user=dict(id=scope+role,role=role,name=role.title(),mobile=str(9000000001+n),active=True,
                    city_id="pilot",city="Bettiah",state="Bihar",terms={},address_lat=27.1,address_lng=84.4,
                    addresses=[dict(id="home",line1="Test street",city="Bettiah",state="Bihar",name="Test",
                        lat=27.101,lng=84.4,pincode="845438")])
                await db.users.update_one({"_id":role},{"$setOnInsert":user},upsert=True)
            rules=dict(DEFAULT_RULES,id="default",min_order_amount=0,cod_limit=0,phonepe_enabled=False,upi_intent_enabled=False)
            await db.business_rules.update_one({"_id":"default"},{"$setOnInsert":rules},upsert=True)
            for i,(name,price) in enumerate([("Mango pack",300),("Basmati rice",150),("Fresh milk",60)]):
                product=dict(id="p"+str(i),name=name,seller_id=scope+"seller",price=price,stock=25,active=True)
                await db.products.update_one({"_id":i},{"$setOnInsert":product},upsert=True)
            await sessions.update_one({"scope":scope},{"$set":{"ready":True}})
        user=await db.users.find_one({"_id":body.role})
        return {"token":create_access_token(user["id"],user["mobile"],body.role)}
    finally:
        pilot_scope.reset(token)
