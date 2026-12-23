from app.models import Dish, Restaurant
from tests.test_auth import header, remove
from tests.test_cart import client, pick


def test_addresses_and_delivery_city():
    body = {"diet": "nonveg", "allergens": [], "city": "Pune"}
    a, b = (client.post("/api/eval/token", json=body).json()["token"] for _ in range(2))
    new = {"label": "Work", "line": "12 MG Road", "city": "Delhi"}
    rows = client.post("/api/addresses", json=new, headers=header(a)).json()
    assert client.put(f"/api/addresses/{rows[0]['id']}", json=new, headers=header(b)).status_code == 404
    assert client.get("/api/me", headers=header(a)).json()["city"] == "Delhi"  # first one becomes default
    client.put(f"/api/cart/items/{pick(Restaurant.is_open, Restaurant.city == 'Pune')}", json={"quantity": 1}, headers=header(a))
    preview = client.post("/api/orders/preview", json={"address_id": rows[0]["id"]}, headers=header(a))
    assert preview.status_code == 422
    remove(a)
    remove(b)
