from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_health_counts():
    body = client.get("/api/health").json()
    assert (body["restaurants"], body["dishes"]) == (120, 3000)


def test_city_filter_hides_description():
    rows = client.get("/api/restaurants", params={"city": "Pune"}).json()
    assert len(rows) == 20 and "description" not in rows[0]


def test_menu():
    body = client.get("/api/restaurants/R001/menu").json()
    assert len(body["dishes"]) == 25 and "description" not in body["restaurant"]
    assert client.get("/api/restaurants/R999/menu").status_code == 404
