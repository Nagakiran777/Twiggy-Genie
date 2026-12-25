from app.models import Dish, Restaurant
from tests.test_auth import header, remove
from tests.test_cart import client, pick


def test_each_person_keeps_their_own_rules():
    host, friend = (client.post("/api/eval/token", json={"diet": d, "allergens": [], "city": "Pune"}).json()["token"] for d in ("nonveg", "veg"))
    code = client.post("/api/groups", headers=header(host)).json()["code"]
    here = (Restaurant.is_open, Restaurant.city == "Pune")
    meat = pick(*here, Dish.veg_type == "nonveg")
    add = lambda dish, who: client.put(f"/api/groups/{code}/items/{dish}", json={"quantity": 1}, headers=header(who))
    assert add(meat, friend).status_code == 422 and add(meat, host).status_code == 200
    assert add(pick(*here, Dish.veg_type == "veg"), friend).status_code == 200
    assert client.post(f"/api/groups/{code}/preview", headers=header(friend)).status_code == 403
    cid = client.post(f"/api/groups/{code}/preview", headers=header(host)).json()["confirmation_id"]
    body = {"confirmation_id": cid, "confirm_large": True}
    assert client.post(f"/api/groups/{code}/place", json=body, headers=header(host)).status_code == 200
    assert client.post(f"/api/groups/{code}/place", json=body, headers=header(host)).status_code == 403
    remove(friend)
    remove(host)
