"""Run with pytest and mongomock-motor; no external storage or payment provider."""
import os
import secrets
import sys
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
os.environ.setdefault("JWT_SECRET_KEY", secrets.token_hex(32))
from fastapi.testclient import TestClient
from mongomock_motor import AsyncMongoMockClient
import db
from server import app
from auth import create_access_token
from routes.admin_routes import DEFAULT_RULES
import pytest


@pytest.fixture
def api():
    memory = AsyncMongoMockClient().pilot
    with patch.object(db, "_db", memory), patch.dict(os.environ, {"NEDS_ENABLE_SEED": "0"}), TestClient(app) as client:
        def run(fn, *args):
            return client.portal.call(fn, *args)
        actors = {}
        for n, (uid, role, city) in enumerate([
            ("c","customer","a"), ("c2","customer","a"), ("s","seller","a"),
            ("s2","seller","a"), ("r","rider","a"), ("r2","rider","b"),
            ("a","manager","a"), ("b","manager","b"), ("r3","rider","a"),
        ]):
            mobile = str(9000000000+n)
            run(memory.users.insert_one, dict(id=uid, mobile=mobile, role=role, active=True,
                city_id=city, address_lat=27.1, address_lng=84.4, name=uid))
            actors[uid] = {"Authorization":"Bearer "+create_access_token(uid,mobile,role)}
        run(memory.business_rules.insert_one, dict(DEFAULT_RULES, id="default", min_order_amount=0, cod_limit=0))
        for i in ["s", "s2"]:
            run(memory.products.insert_one,dict(id=i,name="Test",seller_id=i,price=500,stock=4,active=True))

        def call(actor, method, path, body=None, expected=200):
            res=client.request(method,"/api/"+path,headers=actors[actor],json=body)
            assert res.status_code==expected,(path,res.status_code,res.text)
            return res.json()
        yield call, memory, run


def payload(qty=2):
    return dict(items=[dict(product_id="s",qty=qty,price=1,seller_id="s2")], customer_id="c2",
                delivery_lat=27.101, delivery_lng=84.4, delivery_address="Test address", payment_method="cod")


def test_cod(api):
    call,db,run=api
    o=call("c","POST","orders",payload(),201)
    assert o["subtotal"]==1000 and o["customer_id"]=="c" and o["delivery_charge"]>0
    assert run(db.products.find_one, {"id":"s"})["stock"]==2
    path="orders/"+o["id"]
    for other in ["b","c2","s2","r"]:
        call(other,"GET",path,None,403)
    assert not call("b","GET","orders")["items"]
    call("c","GET","deliveries",None,403)
    call("s2","PATCH",path+"/status",{"status":"accepted"},403)
    call("s","PATCH",path+"/status",{"status":"packed"},409)
    for status in ("accepted","packed"):
        call("s","PATCH",path+"/status",{"status":status})
    d="deliveries/"+call("a","GET","deliveries")["items"][0]["id"]
    call("a","POST",d+"/assign",{"rider_id":"r2"},409)
    call("a","POST",d+"/assign",{"rider_id":"r"})
    call("r3","PATCH",path+"/status",{"status":"out_for_delivery"},403)
    call("r","PATCH",path+"/status",{"status":"out_for_delivery"},403)
    call("r3","POST",d+"/decision",{"decision":"accept"},409)
    call("r","POST",d+"/decision",{"decision":"decline"})
    call("r","GET",path,None,403)
    call("a","POST",d+"/assign",{"rider_id":"r"})
    call("r","POST",d+"/decision",{"decision":"accept"})
    call("r","POST",d+"/decision",{"decision":"decline"},409)
    call("r","PATCH",path+"/status",{"status":"out_for_delivery"})
    call("r","POST",d+"/location",{"lat":27.101,"lng":84.4})
    assert "verification_code" not in call("r","GET","deliveries")["items"][0]
    code=call("c","GET",path)["delivery"]["verification_code"]
    body=dict(code=code,rider_lat=27.101,rider_lng=84.4)
    call("r","POST",d+"/verify",body,409)
    body["cash_collected"]=True
    call("r","POST",d+"/verify",dict(body,rider_lat=28),409)
    call("r","POST",d+"/verify",body)
    call("r","POST",d+"/verify",body,409)
    assert call("c","GET",path)["status"]=="delivered"
    for collection in (db.seller_earnings, db.rider_earnings, db.invoices):
        assert run(collection.count_documents,{"order_id":o["id"]})==1


def test_limits(api):
    call,db,run=api
    p=payload()
    p["items"].append(dict(product_id="s2",qty=1))
    call("c","POST","orders",p,409)
    assert call("c","POST","orders",payload(3),201)["delivery_charge"]==0
    call("c","POST","orders",payload(),400)
    assert run(db.products.find_one,{"id":"s"})["stock"]==1


def test_city_operations(api):
    call, memory, run = api
    run(memory.users.update_one, {"id":"b"}, {"$set":{"role":"super_admin"}})
    # Fixture authenticates each new partner with the actual login route.
    pwd = secrets.token_hex(10)
    record = dict(name="Test Partner", mobile="8888888881", password=pwd, city="Bettiah", state="Bihar")
    route = "platform/partners"
    call("a", "POST", route, record, 403)
    first = call("b", "POST", route, record, 201)
    call("b","POST",route,dict(record,mobile="8888888882",city=" BETTIAH "),409)
    other = call("b","POST",route,dict(record,mobile="8888888882",city="Bagaha"),201)
    rows = call("b","GET",route)["items"]
    assert len(rows)==2 and "password" not in str(rows)
    assert rows[0]["terms"]["joining_fee"]==25000
    call("a","PATCH","users/"+first["id"], {"password":pwd},403)
    call("b","PUT",route+"/"+first["id"]+"/terms",{"platform_share":101},422)
    call("b","PUT",route+"/"+first["id"]+"/terms",{"platform_share":45})
    with TestClient(app) as client:
        def sign(mobile):
            res=client.post("/api/auth/login",json={"mobile":mobile,"password":pwd})
            assert res.status_code==200,res.text
            return {"Authorization":"Bearer "+res.json()["access_token"]}
        one,two=sign(record["mobile"]),sign("8888888882")
        for endpoint in ["users","orders","platform/partners","deliveries"]:
            assert client.get("/api/"+endpoint,headers=one).status_code==403
        member = dict(role="rider",name="Driver",mobile="8888888883",password=pwd)
        base="/api/partner/members"
        assert client.post(base,headers=one,json=dict(member,city_id=other["city_id"])).status_code==422
        r=client.post(base,headers=one,json=member)
        assert r.status_code==201,r.text
        uid=r.json()["id"]
        assert client.post("/api/auth/login",json={"mobile":member["mobile"],"password":pwd}).status_code==400
        for h,status in [(two,404),(one,200)]:
            assert client.patch(base+"/"+uid,headers=h,json={"active":True}).status_code==status
        assert sign(member["mobile"])
        run(memory.orders.insert_one,dict(id="o",city_id=first["city_id"],status="packed",total=230))
        run(memory.deliveries.insert_one,dict(id="d",order_id="o",city_id=first["city_id"],status="pending_assignment"))
        for h,count in [(one,1),(two,0)]:
            data=client.get("/api/partner/overview",headers=h).json()
            assert len(data["members"])==data["live_count"]==count
        for h,status in [(two,409),(one,200)]:
            assert client.post("/api/deliveries/d/assign",headers=h,json={"rider_id":uid}).status_code==status
        call("b","PATCH",route+"/"+first["id"]+"/active",{"active":False})
        assert client.get("/api/partner/overview",headers=one).status_code==403

def test_shop_and_rejection(api):
    call,db,run=api
    call("c","PATCH","seller/status",{"shop_open":False},403)
    call("s","PATCH","seller/status",{"shop_open":False})
    call("c","POST","orders",payload(),409)
    call("s","PATCH","seller/status",{"shop_open":True})
    order=call("c","POST","orders",payload(),201)
    path="orders/"+order["id"]+"/status"
    call("s2","PATCH",path,{"status":"cancelled"},403)
    call("s","PATCH",path,{"status":"cancelled"})
    call("s","PATCH",path,{"status":"cancelled"},409)
    assert run(db.products.find_one,{"id":"s"})["stock"]==4


def test_inventory_and_checkout(api):
    call,db,run=api
    run(db.categories.insert_one,dict(id="fruit",name="Fruit",active=True,min_commission=3,max_commission=7))
    product=call("s","POST","products",dict(name="Apple",category_id="fruit",price=100,stock=8,commission_percentage=0),201)
    assert product["commission_percentage"]==7
    assert call("c","GET","public/products?q=Apple")["total"]==1
    path="products/"+product["id"]
    call("s2","PATCH",path,dict(price=50),403)
    call("s","PATCH",path,dict(stock=3,expected_stock=4),409)
    call("s","PATCH",path,dict(stock=3,expected_stock=8))
    call("s","PATCH",path,dict(price=-1),422)
    call("s","PATCH",path,dict(commission_percentage=1),403)
    call("c","POST","orders",dict(payload(),expected_total=1),409)
    assert run(db.products.find_one,{"id":"s"})["stock"]==4
    call("s","PUT","seller/pickup",dict(address="Market road",lat=27.1,lng=84.4))
    nearby="public/nearby?lat=27.1&lng=84.4"
    assert "s" in [i["id"] for i in call("c","GET",nearby)["items"]]
    call("s","PATCH","seller/status",dict(shop_open=False))
    assert "s" not in [i["id"] for i in call("c","GET",nearby)["items"]]
