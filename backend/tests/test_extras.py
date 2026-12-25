from app import extras
from tests.test_auth import header, remove
from tests.test_cart import client


def test_suggestions_are_safe_and_usuals_start_empty(monkeypatch):
    monkeypatch.setattr(extras, "weather", lambda db, city: "hot")
    token = client.post("/api/eval/token", json={"diet": "veg", "allergens": ["dairy"], "city": "Pune"}).json()["token"]
    body = client.get("/api/suggestions", headers=header(token)).json()
    assert body["usuals"] == [] and "hot" in body["title"]
    assert not any("Lassi" in p["name"] for p in body["picks"])
    remove(token)
