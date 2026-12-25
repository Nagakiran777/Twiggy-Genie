import asyncio
import json

from sqlalchemy.orm import Session

from app import agent
from app.db import engine
from app.models import AuthToken, Dish, Restaurant, User
from app.auth import digest
from tests.test_auth import remove
from tests.test_cart import client, pick


def test_order_needs_a_yes(monkeypatch):
    token = client.post("/api/eval/token", json={"diet": "nonveg", "allergens": [], "city": "Pune"}).json()["token"]
    dish = pick(Restaurant.is_open, Restaurant.city == "Pune")
    steps = [("add_to_cart", {"dish_id": dish}), None]  # the server previews by itself

    async def fake(messages, tools):
        assert "place_order" not in [t["function"]["name"] for t in tools]
        step = steps.pop(0)
        if not step:
            yield "message", {"content": "Reply yes to order."}
            return
        yield "message", {"tool_calls": [{"id": step[0], "type": "function", "function": {"name": step[0], "arguments": json.dumps(step[1])}}]}

    monkeypatch.setattr(agent, "llm", fake)
    with Session(engine) as db:
        user = db.get(User, db.get(AuthToken, digest(token)).user_id)

        async def talk(text, pending=None):
            chat = agent.Chat(messages=[{"role": "user", "content": text}], pending=pending)
            return [e async for e in agent.run(user, chat)][-1]

        first = asyncio.run(talk("order it"))
        assert first["pending"]["confirmation_id"]
        assert asyncio.run(talk("yes", first["pending"]))["ordered"]
    remove(token)


def test_clear_cart_in_hinglish():
    token = client.post("/api/eval/token", json={"diet": "nonveg", "allergens": [], "city": "Pune"}).json()["token"]
    client.put(f"/api/cart/items/{pick(Restaurant.is_open, Restaurant.city == 'Pune')}", json={"quantity": 2}, headers={"Authorization": f"Bearer {token}"})
    with Session(engine) as db:
        user = db.get(User, db.get(AuthToken, digest(token)).user_id)

        async def talk():
            chat = agent.Chat(messages=[{"role": "user", "content": "mera cart khali karo"}])
            return [e async for e in agent.run(user, chat)][-1]

        assert "khali" in asyncio.run(talk())["reply"]
    assert client.get("/api/cart", headers={"Authorization": f"Bearer {token}"}).json()["items"] == []
    remove(token)
