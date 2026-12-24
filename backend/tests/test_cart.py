from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import engine
from app.main import app
from app.models import Dish, Restaurant
from tests.test_auth import header, remove

client = TestClient(app)


def pick(*where):
    with Session(engine) as db:
        return db.scalar(select(Dish.id).join(Restaurant).where(*where).order_by(Dish.id).limit(1))


def test_cart_rules_and_isolation():
    profile = {"diet": "veg", "allergens": ["peanuts"], "city": "Pune", "budget": 500}
    a, b = (client.post("/api/eval/token", json=profile).json()["token"] for _ in range(2))
    put = lambda dish, n: client.put(f"/api/cart/items/{dish}", json={"quantity": n}, headers=header(a))
    safe = (Dish.veg_type == "veg", ~Dish.allergens.any("peanut"), Restaurant.is_open)
    first_here = (*safe, Restaurant.city == "Pune")
    first = pick(*first_here)
    assert put(first, 2).json()["items"][0]["quantity"] == 2
    assert put(pick(Dish.allergens.any("peanut")), 1).status_code == 422
    assert put(pick(Dish.veg_type == "nonveg"), 1).status_code == 422
    assert put(pick(*safe[:2], ~Restaurant.is_open), 1).status_code == 422
    with Session(engine) as db:
        home = db.get(Dish, first).restaurant_id
    other = pick(*safe, Restaurant.id != home, Restaurant.city == "Pune")
    assert len(put(other, 1).json()["items"]) == 2
    both = client.post("/api/orders/preview", headers=header(a)).json()
    placed = client.post("/api/orders", json={"confirmation_id": both["confirmation_id"], "confirm_large": True}, headers=header(a)).json()
    assert len(placed["order_ids"]) == 2  # one button, one order per restaurant
    put(first, 1)
    put(other, 1)
    one = client.post("/api/orders/preview", json={"dish_ids": [first]}, headers=header(a)).json()
    client.post("/api/orders", json={"confirmation_id": one["confirmation_id"]}, headers=header(a))
    assert [i["dish_id"] for i in client.get("/api/cart", headers=header(a)).json()["items"]] == [other]
    put(other, 0)
    assert client.get("/api/cart", headers=header(b)).json()["items"] == []
    assert put(first, 0).json()["subtotal"] == 0
    remove(a)
    remove(b)


def test_search_filters():
    rows = client.get("/api/restaurants", params={"city": "Pune", "max_eta": 30, "min_rating": 4}).json()
    assert all(r["eta_minutes"] <= 30 and r["rating"] >= 4 for r in rows)


def test_request_diet_narrows_search():
    from app.shop import search_dishes
    with Session(engine) as db:
        hits = search_dishes(db, "Pune", diet="jain", limit=50)
        assert hits and all(db.get(Dish, h["id"]).jain_friendly for h in hits)


def test_meal_words_are_not_dish_names():
    from app.shop import search_dishes
    with Session(engine) as db:
        assert search_dishes(db, "Bengaluru", "dessert", max_price=150, veg=True)
        assert search_dishes(db, "Pune", "light lunch", diet="jain")
