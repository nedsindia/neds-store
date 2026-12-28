"""MongoDB connection module — single AsyncIOMotorClient shared across app."""
import os
from motor.motor_asyncio import AsyncIOMotorClient

_client: AsyncIOMotorClient | None = None
_db = None


def get_client() -> AsyncIOMotorClient:
    global _client
    if _client is None:
        _client = AsyncIOMotorClient(
            os.environ["MONGO_URL"], serverSelectionTimeoutMS=5000,
            connectTimeoutMS=5000, socketTimeoutMS=15000, maxPoolSize=10,
        )
    return _client


from contextvars import ContextVar
pilot_scope = ContextVar("pilot_scope", default=None)

class ScopedDatabase:
    def __init__(self, raw, prefix):
        self.raw, self.prefix = raw, prefix
    def __getitem__(self, name):
        return self.raw[self.prefix + "_" + name]
    __getattr__ = __getitem__

def get_db():
    global _db
    if _db is None:
        _db = get_client()[os.environ["DB_NAME"]]
    prefix = pilot_scope.get()
    return ScopedDatabase(_db, prefix) if prefix else _db


async def create_indexes():
    db = get_db()
    await db.users.create_index("mobile", unique=True)
    await db.users.create_index("role")
    await db.categories.create_index("name")
    await db.products.create_index("seller_id")
    await db.products.create_index("category_id")
    await db.orders.create_index("customer_id")
    await db.orders.create_index("status")
    await db.orders.create_index("created_at")
    await db.deliveries.create_index("order_id", unique=True)
    await db.deliveries.create_index("rider_id")
    await db.audit_logs.create_index("created_at")
    await db.delivery_verifications.create_index("order_id", unique=True)
    # Payment (Point 2 + 24)
    await db.payment_accounts.create_index([("type", 1), ("is_primary", 1)])
    await db.payment_transactions.create_index("merchant_order_id", unique=True)
    await db.payment_transactions.create_index([("gateway", 1), ("idempotency_key", 1)])
    await db.payment_transactions.create_index("linked_order_id")
    # Settlements (Points 3 & 4)
    await db.seller_earnings.create_index("seller_id")
    await db.seller_earnings.create_index("order_id", unique=True)
    await db.seller_earnings.create_index([("seller_id", 1), ("status", 1)])
    await db.rider_earnings.create_index("rider_id")
    await db.rider_earnings.create_index("order_id", unique=True)
    await db.rider_earnings.create_index([("rider_id", 1), ("status", 1)])
    await db.seller_settlements.create_index("entity_id")
    await db.rider_settlements.create_index("entity_id")
    # Inventory (Point 17)
    await db.stock_movements.create_index("product_id")
    await db.stock_movements.create_index("created_at")
    await db.stock_movements.create_index("movement_type")
    # Returns/Refunds (Point 12)
    await db.return_requests.create_index("order_id")
    await db.return_requests.create_index("customer_id")
    await db.return_requests.create_index("status")
    await db.cancellation_requests.create_index("order_id")
    await db.refund_transactions.create_index("order_id")
    # RBAC (Point 10)
    await db.roles.create_index("id", unique=True)
    # Invoices (Point 19)
    await db.invoices.create_index("order_id", unique=True)
    await db.invoices.create_index("invoice_number", unique=True)
    await db.invoices.create_index("issued_at")
    # Coupons (Point 21)
    await db.coupons.create_index("code", unique=True)
    await db.coupon_usage.create_index([("coupon_id", 1), ("customer_id", 1)])
    # Delivery zones (Point 11)
    await db.delivery_zones.create_index("name")
    # Support tickets (Point 20)
    await db.support_tickets.create_index("status")
    await db.support_tickets.create_index("customer_id")


def close_client():
    global _client, _db
    _db = None
    if _client is not None:
        _client.close()
        _client = None
