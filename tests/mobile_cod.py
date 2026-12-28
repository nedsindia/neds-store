"""Run from repo root after all three npm run build commands with Playwright Chromium installed."""
import os
import re
import secrets
import sys
from pathlib import Path
from urllib.parse import urlsplit

from fastapi.testclient import TestClient
from mongomock_motor import AsyncMongoMockClient
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
os.environ.update(JWT_SECRET_KEY=secrets.token_hex(32), NEDS_DB_CHECK_ONLY="0", NEDS_ENABLE_SEED="0")
import db
from auth import hash_password, create_access_token
from server import app
from routes.admin_routes import DEFAULT_RULES


def click(page, text):
    page.get_by_text(text, exact=True).first.click()


def exercise(client, browser):
    password = secrets.token_hex(10)
    digest = hash_password(password)

    def insert(table, document):
        client.portal.call(db._db[table].insert_one, document)

    for i, role in enumerate(("customer", "seller", "rider", "city_partner")):
        insert("users", dict(id=role, role=role, name=role.title(), mobile=str(9000000001+i),
               password_hash=digest, active=True, city_id="pilot", city="Bettiah", state="Bihar",
               terms={}, address_lat=27.1, address_lng=84.4,
               addresses=[dict(id="home", line1="Test street", city="Bettiah", state="Bihar",
                               name="Test", lat=27.101, lng=84.4, pincode="845438")]))
    insert("business_rules", dict(DEFAULT_RULES, id="default", min_order_amount=0, cod_limit=0))
    insert("products", dict(id="p", name="Mango pack", seller_id="seller", price=300, stock=5, active=True))
    auth = {"authorization": "Bearer " + create_access_token("city_partner","9000000004","city_partner")}

    def login(role, n, width):
        context = browser.new_context(viewport={"width":width,"height":780}, service_workers="block",
            geolocation={"latitude":27.101,"longitude":84.4}, permissions=["geolocation"])
        page = context.new_page()
        page.set_default_timeout(8000)
        origin = "https://"+role+".test"
        root = (Path("apps")/(role+"-app")/"dist").resolve()

        def handle(route):
            req = route.request
            if not req.url.startswith(origin+"/"):
                return route.abort()
            path = req.url[len(origin):]
            if path.startswith("/api/"):
                response = client.request(req.method,path,headers={
                    "authorization":req.headers.get("authorization",""),"content-type":"application/json"
                }, content=req.post_data)
                return route.fulfill(status=response.status_code,body=response.content,
                                     content_type=response.headers["content-type"])
            target = (root/urlsplit(path).path.lstrip("/")).resolve()
            if not target.is_relative_to(root):
                return route.abort()
            route.fulfill(path=str(target if target.is_file() else root/"index.html"))

        page.route("**/*",handle)
        page.goto(origin+"/login")
        page.locator("input").first.fill(str(9000000001+n))
        page.locator("input").nth(1).fill(password)
        click(page,"Login")
        page.wait_for_url(origin+"/")
        return page

    customer = login("customer",0,360)
    customer.get_by_text("Use GPS").click()
    customer.get_by_text("Seller",exact=True).wait_for()
    click(customer,"Mango pack")
    click(customer,"Add to Cart")
    click(customer,"Checkout")
    click(customer,"Place COD order")
    customer.get_by_text("Order received",exact=True).wait_for()
    seller = login("seller",1,390)
    click(seller,"Accept order")
    click(seller,"Ready for pickup")
    seller.get_by_text("Ready for pickup",exact=True).wait_for()
    overview = client.get("/api/partner/overview",headers=auth).json()
    delivery = overview["orders"][0]["assignable"]
    assert client.post("/api/deliveries/"+delivery+"/assign",headers=auth,json={"rider_id":"rider"}).status_code==200
    rider = login("rider",2,412)
    for label in ("View offer","Accept delivery","Confirm pickup","Start GPS"):
        click(rider,label)
    rider.get_by_text(re.compile("OTP available")).wait_for()
    customer.reload()
    otp = customer.get_by_text(re.compile("^[0-9]{4}$")).inner_text()
    rider.get_by_text(re.compile("Confirm cash")).click()
    rider.get_by_placeholder("Delivery OTP").fill(otp)
    click(rider,"Complete delivery")
    rider.get_by_text("Delivery completed",exact=True).wait_for()
    customer.reload()
    customer.get_by_text("Delivered",exact=True).wait_for()
    for page in (customer,seller,rider):
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    for collection in ("seller_earnings","rider_earnings","invoices"):
        assert client.portal.call(db._db[collection].count_documents,{})==1
    print("PASS: mobile COD, GPS, delivery, invoice and earnings")


if __name__ == "__main__":
    db._db = AsyncMongoMockClient().pilot
    with TestClient(app) as client, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        try:
            exercise(client,browser)
        finally:
            browser.close()
