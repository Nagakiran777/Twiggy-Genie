"""Search and cart logic. REST and (later) MCP tools both call these functions."""
import re
from math import asin, ceil, cos, radians, sin, sqrt

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import case, delete, func, or_, select, true
from sqlalchemy.orm import Session

from .auth import current_user
from .db import get_db
from .models import CartItem, Dish, Restaurant, User

router = APIRouter(prefix="/api")
SPEED_KMH = 20
DESSERTS = ("Gulab Jamun", "Rasmalai", "Brownie", "Custard", "Chikki", "Kheer", "Kulfi", "Halwa", "Ice Cream")
MEAL_WORDS = {"", "a", "light", "lunch", "dinner", "meal", "food", "dish", "breakfast", "spicy", "veg", "vegetarian",
              "jain", "gluten", "dairy", "free", "without", "something"}


def travel_minutes(db: Session, r: Restaurant) -> int:
    lat, lng = db.execute(select(func.avg(Restaurant.lat), func.avg(Restaurant.lng)).where(Restaurant.city == r.city)).one()
    a = sin(radians(r.lat - lat) / 2) ** 2 + cos(radians(lat)) * cos(radians(r.lat)) * sin(radians(r.lng - lng) / 2) ** 2
    return ceil(2 * 6371 * asin(sqrt(a)) / SPEED_KMH * 60)


def blocked_reason(user: User, dish: Dish, r: Restaurant) -> str | None:
    found = sorted(set(user.allergens) & set(dish.allergens))
    if found:
        return f"Contains {', '.join(found).replace('_', ' ')}, which you avoid"
    fits = {"veg": dish.veg_type == "veg", "jain": dish.jain_friendly, "eggetarian": dish.veg_type != "nonveg", "nonveg": True}
    if not fits[user.diet]:
        return f"Doesn't fit your {user.diet} diet"
    if not r.is_open:
        return "This restaurant is closed"
    return None


def search(db: Session, city: str, cuisine=None, veg=False, max_price=None, min_rating=None, max_eta=None) -> list[dict]:
    query = select(Restaurant, func.min(Dish.prep_minutes)).join(Dish).where(Restaurant.city == city)
    if cuisine:
        query = query.where(Restaurant.cuisine == cuisine)
    if veg:
        query = query.where(Dish.veg_type == "veg")
    if max_price:
        query = query.where(Dish.price <= max_price)
    if min_rating:
        query = query.where(Restaurant.rating >= min_rating)
    results = []
    for r, prep in db.execute(query.group_by(Restaurant.id).order_by(Restaurant.rating.desc(), Restaurant.id)):
        eta = prep + travel_minutes(db, r)
        if not max_eta or eta <= max_eta:
            fields = ("id", "name", "cuisine", "rating", "is_open", "price_band")
            results.append({**{k: getattr(r, k) for k in fields}, "eta_minutes": eta})
    return results


def view_cart(db: Session, user: User) -> dict:
    rows = db.execute(select(CartItem, Dish, Restaurant).join(Dish, Dish.id == CartItem.dish_id)
                      .join(Restaurant).where(CartItem.user_id == user.id).order_by(Dish.id)).all()
    items, travel = [], {}
    for c, d, r in rows:
        travel.setdefault(r.id, travel_minutes(db, r))
        items.append({"dish_id": d.id, "name": d.name, "price": d.price, "quantity": c.quantity,
                      "blocked": blocked_reason(user, d, r), "restaurant_id": r.id, "restaurant": r.name,
                      "veg_type": d.veg_type, "spice_level": d.spice_level, "allergens": d.allergens,
                      "eta_minutes": d.prep_minutes + travel[r.id]})
    subtotal = sum(i["price"] * i["quantity"] for i in items)
    return {"restaurant": ", ".join(sorted({i["restaurant"] for i in items})) or None, "items": items, "subtotal": subtotal,
            "eta_minutes": max((i["eta_minutes"] for i in items), default=None),
            "over_budget": bool(user.budget and subtotal > user.budget)}


def set_item(db: Session, user: User, dish_id: str, quantity: int) -> dict:
    db.get(User, user.id, with_for_update=True)  # one cart change at a time per user
    item = db.get(CartItem, (user.id, dish_id))
    if quantity == 0:
        if item:
            db.delete(item)
    else:
        dish = db.get(Dish, dish_id)
        if not dish:
            raise HTTPException(404, "Dish not found")
        r = db.get(Restaurant, dish.restaurant_id)
        reason = blocked_reason(user, dish, r)
        if reason:
            raise HTTPException(422, reason)
        if item:
            item.quantity = quantity
        else:
            db.add(CartItem(user_id=user.id, dish_id=dish_id, quantity=quantity))
    db.commit()
    return view_cart(db, user)


class Quantity(BaseModel):
    quantity: int = Field(ge=0, le=20)


@router.get("/cart")
def get_cart(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return view_cart(db, user)


@router.put("/cart/items/{dish_id}")
def put_item(dish_id: str, body: Quantity, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return set_item(db, user, dish_id, body.quantity)


@router.delete("/cart")
def clear_cart(user: User = Depends(current_user), db: Session = Depends(get_db)):
    db.execute(delete(CartItem).where(CartItem.user_id == user.id))
    db.commit()
    return view_cart(db, user)


def search_dishes(db: Session, city: str, q: str = "", max_price=None, min_spice=0, veg=False, user=None, limit=24, diet=None) -> list[dict]:
    """Dishes matching a dish or restaurant name. With a user, blocked dishes are left out."""
    q = q.strip()
    sweet = or_(*[Dish.name.icontains(n) for n in DESSERTS])
    words = set(re.findall(r"[a-z]*", q.lower()))
    if words & {"dessert", "desserts", "sweet", "sweets"}:
        name_match = place_match = sweet
    elif q and words <= MEAL_WORDS:  # a meal or diet word, not a dish name
        name_match = place_match = ~sweet
    else:
        name_match = Dish.name.icontains(q, autoescape=True) if q else true()
        place_match = Restaurant.name.icontains(q, autoescape=True)
    query = select(Dish, Restaurant).join(Restaurant).where(
        Restaurant.city == city, name_match | place_match, Dish.spice_level >= min_spice)
    if max_price:
        query = query.where(Dish.price <= max_price)
    if veg:
        query = query.where(Dish.veg_type == "veg")
    if diet == "jain":
        query = query.where(Dish.jain_friendly)
    elif diet:
        query = query.where(Dish.veg_type.in_(["veg"] if diet == "veg" else ["veg", "egg"]))
    query = query.order_by(Restaurant.is_open.desc(), case((name_match, 1), else_=0).desc(), Restaurant.rating.desc(), Dish.rating.desc(), Dish.id)
    hits, travel = [], {}
    for d, r in db.execute(query):
        if user and blocked_reason(user, d, r):
            continue
        travel.setdefault(r.id, travel_minutes(db, r))
        hits.append({"id": d.id, "name": d.name, "price": d.price, "spice_level": d.spice_level, "veg_type": d.veg_type,
                     "restaurant_id": r.id, "restaurant": r.name, "rating": r.rating, "is_open": r.is_open,
                     "eta_minutes": d.prep_minutes + travel[r.id]})
        if len(hits) == limit:
            break
    return hits


@router.get("/search/dishes")
def dish_search(q: str, city: str = "Bengaluru", db: Session = Depends(get_db)):
    return search_dishes(db, city, q[:60]) if len(q.strip()) >= 2 else []
