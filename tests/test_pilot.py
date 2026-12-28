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
    call("r","PATCH",path+"/status",{"status":"out_for_delivery"})
    call("r","POST",d+"/location",{"lat":27.101,"lng":84.4})
    assert "verification_code" not in call("r","GET","deliveries")["items"][0]
    code=call("c","GET",path)["delivery"]["verification_code"]
    body=dict(code=code,rider_lat=27.101,rider_lng=84.4)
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
