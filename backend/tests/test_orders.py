from datetime import timedelta

from sqlalchemy.orm import Session

from app.db import engine
from app.models import Confirmation, Dish, Order, Restaurant
from app.orders import now
from tests.test_auth import header, remove
from tests.test_cart import client, pick


def test_confirmation_and_lifecycle():
    profile = {"diet": "nonveg", "allergens": [], "city": "Pune"}
    a, b = (client.post("/api/eval/token", json=profile).json()["token"] for _ in range(2))
    dish = pick(Restaurant.is_open, Restaurant.city == "Pune", Dish.price >= 150)
    put = lambda n: client.put(f"/api/cart/items/{dish}", json={"quantity": n}, headers=header(a))
    preview = lambda: client.post("/api/orders/preview", headers=header(a)).json()
    place = lambda cid, token=a, **extra: client.post("/api/orders", json={"confirmation_id": cid, **extra}, headers=header(token))

    assert place("made-up").status_code == 409
    put(1)
    old = preview()["confirmation_id"]
    put(20)
    assert place(old).status_code == 409  # cart changed
    large = preview()
    assert large["needs_large_order_confirmation"] and place(large["confirmation_id"]).status_code == 409
    assert place(large["confirmation_id"], b, confirm_large=True).status_code == 409  # other user
    expired = preview()["confirmation_id"]
    with Session(engine) as db:
        db.get(Confirmation, expired).expires_at = now() - timedelta(seconds=1)
        db.commit()
    assert place(expired, confirm_large=True).status_code == 409
    order = place(large["confirmation_id"], confirm_large=True).json()
    assert order["status"] == "PLACED"
    assert place(large["confirmation_id"], confirm_large=True).status_code == 409  # used
    url = f"/api/orders/{order['id']}"
    assert client.get(url, headers=header(b)).status_code == 404
    with Session(engine) as db:
        db.get(Order, order["id"]).placed_at = now() - timedelta(seconds=90)
        db.commit()
    assert client.get(url, headers=header(a)).json()["status"] == "PREPARING"
    assert client.post(url + "/cancel", headers=header(a)).status_code == 409
    remove(a)
    remove(b)
