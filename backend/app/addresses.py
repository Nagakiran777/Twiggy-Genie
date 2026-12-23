"""Saved addresses. The default one is copied to the user's address and city."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from .auth import Profile, current_user
from .db import get_db
from .models import Address, User

router = APIRouter(prefix="/api/addresses")


class AddressIn(BaseModel):
    label: str = Field(min_length=1, max_length=30)
    line: str = Field(min_length=5, max_length=250)
    city: str
    make_default: bool = False

    @field_validator("city")
    @classmethod
    def known_city(cls, value):
        return Profile.clean_city(value)


def own(db: Session, user: User, address_id: int) -> Address:
    row = db.get(Address, address_id)
    if not row or row.user_id != user.id:
        raise HTTPException(404, "Address not found")
    return row


def listing(db: Session, user: User) -> list[dict]:
    rows = db.scalars(select(Address).where(Address.user_id == user.id).order_by(Address.id)).all()
    if not rows and user.address:  # address saved before this screen existed
        rows = [Address(user_id=user.id, label="Home", line=user.address, city=user.city)]
        db.add(rows[0])
        db.commit()
    return [{"id": a.id, "label": a.label, "line": a.line, "city": a.city,
             "is_default": (a.line, a.city) == (user.address, user.city)} for a in rows]


def save(db: Session, user: User, row: Address, body: AddressIn) -> list[dict]:
    was_default = (row.line, row.city) == (user.address, user.city)
    row.label, row.line, row.city = body.label, body.line, body.city
    if body.make_default or was_default or not user.address:
        user.address, user.city = body.line, body.city
    db.add(row)
    db.commit()
    return listing(db, user)


@router.get("")
def all_addresses(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return listing(db, user)


@router.post("")
def add(body: AddressIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return save(db, user, Address(user_id=user.id), body)


@router.put("/{address_id}")
def edit(address_id: int, body: AddressIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return save(db, user, own(db, user, address_id), body)


@router.delete("/{address_id}")
def remove_address(address_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    row = own(db, user, address_id)
    if (row.line, row.city) == (user.address, user.city):
        user.address = ""
    db.delete(row)
    db.commit()
    return listing(db, user)
