"""Group orders: friends add dishes from a shared link, the host places them. Each dish is checked against its adder."""
import hashlib
import json
import secrets
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from .addresses import own
from .auth import current_user
from .db import get_db
from .models import Confirmation, Dish, Group, GroupItem, Order, Restaurant, User
from .orders import LARGE_ORDER, Place, now
from .shop import Quantity, blocked_reason, search_dishes

router = APIRouter(prefix="/api/groups")


def find(db: Session, code: str) -> Group:
    group = db.get(Group, code, with_for_update=True)
    if not group:
        raise HTTPException(404, "Group not found")
    return group


def view(db: Session, group: Group, user: User) -> dict:
    items = []
    rows = select(GroupItem, Dish, Restaurant, User).join(Dish, Dish.id == GroupItem.dish_id).join(Restaurant).join(
        User, User.id == GroupItem.user_id).where(GroupItem.code == group.code).order_by(GroupItem.user_id, Dish.id)
    for item, d, r, who in db.execute(rows):
        items.append({"dish_id": d.id, "name": d.name, "price": d.price, "quantity": item.quantity, "restaurant": r.name,
                      "city": r.city, "mine": who.id == user.id, "who": who.name or (who.email or "Guest").split("@")[0],
                      "blocked": blocked_reason(who, d, r)})
    return {"code": group.code, "is_open": group.is_open, "host": group.host_id == user.id,
            "city": db.get(User, group.host_id).city, "items": items,
            "total": sum(i["price"] * i["quantity"] for i in items)}


def ready(db: Session, group: Group, user: User, address_id: int | None = None):
    """What the host is about to order, with a fingerprint of it."""
    if group.host_id != user.id or not group.is_open:
        raise HTTPException(403, "Only the host can order, once")
    data = view(db, group, user)
    if not data["items"]:
        raise HTTPException(409, "Nobody has added a dish yet")
    address, city = user.address or f"{user.city} city centre", user.city
    if address_id:
        chosen = own(db, user, address_id)
        address, city = chosen.line, chosen.city
    for i in data["items"]:
        if i["blocked"] or i["city"] != city:
            raise HTTPException(422, f"{i['who']}'s {i['name']}: {i['blocked'] or 'restaurant is in another city'}")
    key = json.dumps(["group", group.code, address, [(i["who"], i["dish_id"], i["quantity"], i["price"]) for i in data["items"]]])
    return data, address, hashlib.sha256(key.encode()).hexdigest()


@router.post("")
def start(user: User = Depends(current_user), db: Session = Depends(get_db)):
    group = Group(code=secrets.token_urlsafe(9), host_id=user.id)
    db.add(group)
    db.commit()
    return {"code": group.code}


@router.get("/{code}")
def show_group(code: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return view(db, find(db, code), user)


@router.put("/{code}/items/{dish_id}")
def set_item(code: str, dish_id: str, body: Quantity, user: User = Depends(current_user), db: Session = Depends(get_db)):
    group = find(db, code)
    if not group.is_open:
        raise HTTPException(409, "This group order is closed")
    item = db.get(GroupItem, (code, user.id, dish_id))
    if body.quantity:
        dish = db.get(Dish, dish_id)
        if not dish:
            raise HTTPException(404, "Dish not found")
        reason = blocked_reason(user, dish, db.get(Restaurant, dish.restaurant_id))
        if reason:
            raise HTTPException(422, reason)
        item = item or GroupItem(code=code, user_id=user.id, dish_id=dish_id)
        item.quantity = body.quantity
        db.add(item)
    elif item:
        db.delete(item)
    db.commit()
    return view(db, group, user)


@router.post("/{code}/preview")
def preview(code: str, address_id: int | None = None, user: User = Depends(current_user), db: Session = Depends(get_db)):
    data, address, digest = ready(db, find(db, code), user, address_id)
    row = Confirmation(id=secrets.token_hex(16), user_id=user.id, cart_hash=digest, address_id=address_id, expires_at=now() + timedelta(minutes=10))
    db.add(row)
    db.commit()
    return {"confirmation_id": row.id, "total": data["total"], "address": address, "large": data["total"] > LARGE_ORDER}


@router.post("/{code}/place")
def place(code: str, body: Place, user: User = Depends(current_user), db: Session = Depends(get_db)):
    group = find(db, code)
    row = db.get(Confirmation, body.confirmation_id)
    data, address, digest = ready(db, group, user, row.address_id if row else None)
    if not row or row.user_id != user.id or row.used or row.expires_at <= now() or row.cart_hash != digest:
        raise HTTPException(409, "Preview the group order again")
    if data["total"] > LARGE_ORDER and not body.confirm_large:
        raise HTTPException(409, "Confirm the large order to continue")
    for name in dict.fromkeys(i["restaurant"] for i in data["items"]):
        items = [i for i in data["items"] if i["restaurant"] == name]
        db.add(Order(user_id=user.id, restaurant=name, address=address, placed_at=now(), eta_minutes=45,
                     items=[{k: i[k] for k in ("dish_id", "name", "price", "quantity")} for i in items],
                     total=sum(i["price"] * i["quantity"] for i in items)))
    row.used, group.is_open = True, False
    db.commit()
    return {"ok": True}


@router.get("/{code}/search")
def group_search(code: str, q: str = "", user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Dishes in the host's city, each marked with why this person can't have it (if so)."""
    city = db.get(User, find(db, code).host_id).city
    hits = search_dishes(db, city, q[:60], limit=60)
    for hit in hits:
        dish = db.get(Dish, hit["id"])
        hit["blocked"] = blocked_reason(user, dish, db.get(Restaurant, dish.restaurant_id))
    return sorted(hits, key=lambda h: bool(h["blocked"]))[:12]


@router.post("/{code}/cancel")
def cancel(code: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    group = find(db, code)
    if group.host_id != user.id:
        raise HTTPException(403, "Only the host can cancel")
    group.is_open = False
    db.commit()
    return {"ok": True}
