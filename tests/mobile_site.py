"""Run node pilot/build.cjs before this isolated mobile test."""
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
from api.index import app
from routes.admin_routes import DEFAULT_RULES


def click(page, text):
    page.get_by_text(text, exact=True).first.click()


def exercise(client, browser):
    context = browser.new_context(viewport={"width":360,"height":780},service_workers="block")
    def login(role,n,width):
        page=context.new_page()
        page.set_viewport_size({"width":width,"height":780})
        page.set_default_timeout(5000)
        page.on("pageerror",lambda e:print(e))
        origin="https://pilot.test"
        root=Path("dist").resolve()
        def handle(route):
            req = route.request
            if not req.url.startswith(origin+"/"):
                return route.abort()
            path = req.url[len(origin):]
            if path.startswith("/api/"):
                response = client.request(req.method,path,headers={
                    "x-pilot":req.headers.get("x-pilot",""),"authorization":req.headers.get("authorization",""),"content-type":"application/json"
                }, content=req.post_data)
                print(path,response.status_code, response.text[:120] if response.status_code>=400 else "")
                return route.fulfill(status=response.status_code,body=response.content,
                                     content_type=response.headers["content-type"])
            target = (root/urlsplit(path).path.lstrip("/")).resolve()
            if not target.is_relative_to(root):
                return route.abort()
            route.fulfill(path=str(target if target.is_file() else root/role/"index.html"))

        page.route("**/*",handle)
        page.goto(origin+"/"+role+"/")
        page.wait_for_timeout(650)
        print(page.url,page.locator("body").inner_text()[:240])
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
        assert client.portal.call(db._db[client.portal.call(db._db.sessions.find_one,{})["scope"]+"_"+collection].count_documents,{})==1
    print("PASS: mobile COD, GPS, delivery, invoice and earnings")


if __name__ == "__main__":
    db._db = AsyncMongoMockClient().pilot
    with TestClient(app) as client, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        try:
            exercise(client,browser)
        finally:
            browser.close()
