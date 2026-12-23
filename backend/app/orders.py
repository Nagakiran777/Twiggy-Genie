"""Order rules. A confirmation id is tied to one user and one exact cart, and works once."""
import hashlib
import json
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .addresses import own
from .auth import current_user
from .db import get_db
from .models import CartItem, Confirmation, Dish, Order, Restaurant, User
from .shop import view_cart

router = APIRouter(prefix="/api/orders")
LARGE_ORDER = 2000
STAGES = [(0, "PLACED"), (30, "ACCEPTED"), (60, "PREPARING"), (120, "OUT_FOR_DELIVERY"), (180, "DELIVERED")]  # demo seconds


def now() -> datetime:
    return datetime.now(timezone.utc)


def checkout(db: Session, user: User, address_id: int | None = None, dish_ids: list[str] | None = None):
    """The chosen cart items (all if none are named), checked again, with the address and a fingerprint."""
    cart = view_cart(db, user)
    items = [i for i in cart["items"] if dish_ids is None or i["dish_id"] in dish_ids]
    if not items:
        raise HTTPException(409, "Choose at least one dish from your cart")
    if dish_ids is not None and len(items) != len(set(dish_ids)):
        raise HTTPException(409, "Your cart changed. Preview the order again.")
    address, city = user.address or f"{user.city} city centre", user.city
    if address_id:
        chosen = own(db, user, address_id)
        address, city = chosen.line, chosen.city
    for item in items:
        if item["blocked"]:
            raise HTTPException(422, f"{item['name']}: {item['blocked']}")
        food_city = db.get(Restaurant, item["restaurant_id"]).city
        if food_city != city:
            raise HTTPException(422, f"{item['restaurant']} is in {food_city}. Choose an address there or untick its dishes.")
    total = sum(i["price"] * i["quantity"] for i in items)
    picked = {"items": items, "restaurant": ", ".join(sorted({i["restaurant"] for i in items})), "subtotal": total,
              "eta_minutes": max(i["eta_minutes"] for i in items), "over_budget": bool(user.budget and total > user.budget)}
    key = json.dumps([[(i["dish_id"], i["quantity"], i["price"]) for i in items], address])
    return picked, address, hashlib.sha256(key.encode()).hexdigest()


def preview_order(db: Session, user: User, address_id: int | None = None, dish_ids: list[str] | None = None) -> dict:
    cart, address, digest = checkout(db, user, address_id, dish_ids)
    row = Confirmation(id=secrets.token_hex(16), user_id=user.id, cart_hash=digest, address_id=address_id,
                       dish_ids=[i["dish_id"] for i in cart["items"]], expires_at=now() + timedelta(minutes=10))
    db.add(row)
    db.commit()
    return {"confirmation_id": row.id, "expires_at": row.expires_at, "restaurant": cart["restaurant"],
            "items": cart["items"], "total": cart["subtotal"], "address": address, "eta_minutes": cart["eta_minutes"],
            "needs_large_order_confirmation": cart["subtotal"] > LARGE_ORDER, "over_budget": cart["over_budget"]}


def place_order(db: Session, user: User, confirmation_id: str, confirm_large: bool = False) -> dict:
    db.get(User, user.id, with_for_update=True)  # stops two orders from one confirmation
    row = db.get(Confirmation, confirmation_id, populate_existing=True)
    if not row or row.user_id != user.id or row.used or row.expires_at <= now():
        raise HTTPException(409, "Preview the order again. That confirmation isn't valid.")
    cart, address, digest = checkout(db, user, row.address_id, row.dish_ids)
    if digest != row.cart_hash:
        raise HTTPException(409, "Your cart changed. Preview the order again.")
    if cart["subtotal"] > LARGE_ORDER and not confirm_large:
        raise HTTPException(409, f"This order is above ₹{LARGE_ORDER}. Confirm the large order to continue.")
    placed = []
    for place in dict.fromkeys(i["restaurant_id"] for i in cart["items"]):  # one delivery per restaurant
        items = [i for i in cart["items"] if i["restaurant_id"] == place]
        placed.append(Order(user_id=user.id, restaurant=items[0]["restaurant"], address=address, placed_at=now(),
                            items=[{k: i[k] for k in ("dish_id", "name", "price", "quantity")} for i in items],
                            total=sum(i["price"] * i["quantity"] for i in items),
                            eta_minutes=max(i["eta_minutes"] for i in items)))
    row.used = True
    db.add_all(placed)
    db.execute(delete(CartItem).where(CartItem.user_id == user.id, CartItem.dish_id.in_(row.dish_ids)))
    db.commit()
    return {**show(placed[0]), "order_ids": [o.id for o in placed]}


def show(order: Order) -> dict:
    seconds = (now() - order.placed_at).total_seconds()
    status = "CANCELLED" if order.cancelled else [name for start, name in STAGES if seconds >= start or start == 0][-1]
    fields = ("id", "restaurant", "items", "total", "address", "eta_minutes", "placed_at")
    return {**{k: getattr(order, k) for k in fields}, "status": status, "can_cancel": status in ("PLACED", "ACCEPTED")}


def own_order(db: Session, user: User, order_id: int) -> Order:
    order = db.get(Order, order_id)
    if not order or order.user_id != user.id:
        raise HTTPException(404, "Order not found")
    return order


def cancel_order(db: Session, user: User, order_id: int) -> dict:
    order = own_order(db, user, order_id)
    if not show(order)["can_cancel"]:
        raise HTTPException(409, "This order can't be cancelled now")
    order.cancelled = True
    db.commit()
    return show(order)


class Preview(BaseModel):
    address_id: int | None = None
    dish_ids: list[str] | None = None


class Place(BaseModel):
    confirmation_id: str
    confirm_large: bool = False


@router.post("/preview")
def preview(body: Preview | None = None, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return preview_order(db, user, body.address_id if body else None, body.dish_ids if body else None)


@router.post("")
def place(body: Place, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return place_order(db, user, body.confirmation_id, body.confirm_large)


@router.get("")
def history(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return [show(o) for o in db.scalars(select(Order).where(Order.user_id == user.id).order_by(Order.id.desc()).limit(20))]


@router.get("/{order_id}")
def track(order_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return show(own_order(db, user, order_id))


@router.post("/{order_id}/cancel")
def cancel(order_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return cancel_order(db, user, order_id)
