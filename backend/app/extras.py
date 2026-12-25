"""Suggestions (time, weather, usuals) and pushed order tracking."""
import asyncio
import json
import time
from collections import Counter
from datetime import datetime, timedelta, timezone

import httpx
from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from .addresses import own
from .auth import current_user
from .db import engine, get_db
from .models import Dish, Order, Restaurant, User
from .orders import show
from .shop import blocked_reason

router = APIRouter(prefix="/api")
IST = timezone(timedelta(hours=5, minutes=30))
SLOTS = [(5, "Breakfast", ["Dosa", "Idli", "Upma", "Paratha", "Poha"]), (11, "Lunch", ["Biryani", "Thali", "Dal", "Curry", "Rice"]),
         (16, "Evening snacks", ["Chaat", "Pav Bhaji", "Samosa", "Puri", "Roll"]), (19, "Dinner", ["Biryani", "Paneer", "Butter", "Noodles"])]
_weather: dict[str, tuple[float, str | None]] = {}


def weather(db: Session, city: str) -> str | None:
    """'rainy', 'hot' or None. A weather failure never breaks the page."""
    if city in _weather and time.time() - _weather[city][0] < 900:
        return _weather[city][1]
    kind = None
    try:
        lat, lng = db.execute(select(func.avg(Restaurant.lat), func.avg(Restaurant.lng)).where(Restaurant.city == city)).one()
        now = httpx.get("https://api.open-meteo.com/v1/forecast", timeout=4, params={
            "latitude": lat, "longitude": lng, "current": "temperature_2m,precipitation"}).json()["current"]
        kind = "rainy" if now["precipitation"] > 0.2 else "hot" if now["temperature_2m"] >= 31 else None
    except Exception:
        pass
    _weather[city] = (time.time(), kind)
    return kind


def card(d: Dish, r: Restaurant) -> dict:
    return {"id": d.id, "name": d.name, "price": d.price, "restaurant": r.name}


def usuals(db: Session, user: User, address: str) -> list[dict]:
    """Dishes ordered most often to this address, still safe for the user."""
    counts = Counter()
    for order in db.scalars(select(Order).where(Order.user_id == user.id, Order.address == address, ~Order.cancelled)):
        counts.update({i["dish_id"]: i["quantity"] for i in order.items})
    found = []
    for dish_id, _ in counts.most_common():
        d = db.get(Dish, dish_id)
        r = db.get(Restaurant, d.restaurant_id)
        if not blocked_reason(user, d, r):
            found.append(card(d, r))
    return found[:3]


@router.get("/suggestions")
def suggestions(address_id: int | None = None, user: User = Depends(current_user), db: Session = Depends(get_db)):
    address, city = user.address or f"{user.city} city centre", user.city
    if address_id:
        chosen = own(db, user, address_id)
        address, city = chosen.line, chosen.city
    hour = datetime.now(IST).hour
    _, title, names = ([s for s in SLOTS if hour >= s[0]] or [SLOTS[-1]])[-1]
    sky = weather(db, city)
    names = {"rainy": ["Soup", "Samosa", "Noodles"], "hot": ["Lassi", "Kulfi", "Salad", "Ice Cream"]}.get(sky, names)
    query = (select(Dish, Restaurant).join(Restaurant).where(Restaurant.city == city, Restaurant.is_open,
             or_(*[Dish.name.icontains(n) for n in names])).order_by(Restaurant.rating.desc(), Dish.rating.desc(), Dish.id))
    picks = {}
    for d, r in db.execute(query):
        if not blocked_reason(user, d, r):
            picks.setdefault(d.name.split(" (")[0], card(d, r))
        if len(picks) == 4:
            break
    return {"title": f"{title} picks" + (f" for a {sky} day" if sky else ""), "picks": list(picks.values()),
            "usuals": usuals(db, user, address)}


@router.get("/tracking/stream")
async def tracking(user: User = Depends(current_user)):
    """One line each time an active order changes status."""
    user_id = user.id

    async def lines():
        seen: dict[int, str] = {}
        for _ in range(150):
            with Session(engine) as db:
                rows = [show(o) for o in db.scalars(select(Order).where(Order.user_id == user_id).order_by(Order.id.desc()).limit(5))]
            for o in rows:
                before = seen.get(o["id"])
                if before and before != o["status"]:
                    yield json.dumps({"id": o["id"], "status": o["status"], "restaurant": o["restaurant"]}) + "\n"
                seen[o["id"]] = o["status"]
            if all(s in ("DELIVERED", "CANCELLED") for s in seen.values()):
                return
            await asyncio.sleep(2)

    return StreamingResponse(lines(), media_type="application/x-ndjson")
