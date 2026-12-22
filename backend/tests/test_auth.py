import uuid
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.auth import digest
from app.db import engine
from app.main import app
from app.models import AuthToken, User

client = TestClient(app)
PROFILE = {"diet": "veg", "allergens": ["Peanuts"], "city": "bangalore", "budget": 500}


def header(token):
    return {"Authorization": f"Bearer {token}"}


def remove(token):
    with Session(engine) as db:
        db.delete(db.get(User, db.get(AuthToken, digest(token)).user_id))
        db.commit()


def test_eval_tokens_are_separate_users_and_expire():
    a = client.post("/api/eval/token", json=PROFILE).json()["token"]
    b = client.post("/api/eval/token", json={**PROFILE, "diet": "jain"}).json()["token"]
    first = client.get("/api/me", headers=header(a)).json()
    second = client.get("/api/me", headers=header(b)).json()
    assert first["id"] != second["id"] and second["diet"] == "jain"
    assert first["allergens"] == ["peanut"] and first["city"] == "Bengaluru"
    with Session(engine) as db:
        db.get(AuthToken, digest(a)).expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        db.commit()
    assert client.get("/api/me", headers=header(a)).status_code == 401
    assert client.get("/api/me", headers=header("nope")).status_code == 401
    assert client.get("/api/me").status_code == 401
    remove(a)
    remove(b)


def test_signup_login_logout():
    body = {"email": f"{uuid.uuid4().hex}@example.com", "password": "password123"}
    token = client.post("/api/auth/signup", json=body).json()["token"]
    assert client.post("/api/auth/signup", json=body).status_code == 409
    assert client.post("/api/auth/login", json={**body, "password": "wrongpass1"}).status_code == 401
    second = client.post("/api/auth/login", json=body).json()["token"]
    assert client.post("/api/auth/logout", headers=header(second)).status_code == 200
    assert client.get("/api/me", headers=header(second)).status_code == 401
    remove(token)
