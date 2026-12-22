import hashlib
import secrets
import time
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Literal

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .db import get_db
from .models import AuthToken, User

router = APIRouter(prefix="/api")
hasher = PasswordHasher()
bearer = HTTPBearer(auto_error=False)
TOKEN_DAYS = 60
CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"]
ALIASES = {"peanuts": ["peanut"], "tree_nuts": ["tree_nut"], "nuts": ["peanut", "tree_nut"],
           "eggs": ["egg"], "milk": ["dairy"], "wheat": ["gluten"], "soya": ["soy"]}
Diet = Literal["veg", "jain", "eggetarian", "nonveg"]


class Profile(BaseModel):
    diet: Diet
    allergens: list[str] = Field(default_factory=list, max_length=20)
    city: str
    budget: int | None = Field(default=None, gt=0, le=100000)
    name: str = Field(default="", max_length=80)
    address: str = Field(default="", max_length=250)

    @field_validator("allergens")
    @classmethod
    def clean_allergens(cls, values):
        keys = [v.strip().lower().replace(" ", "_").replace("-", "_") for v in values]
        return sorted({a for k in keys if k for a in ALIASES.get(k, [k])})

    @field_validator("city")
    @classmethod
    def clean_city(cls, value):
        city = {"bangalore": "bengaluru"}.get(value.strip().lower(), value.strip().lower())
        for known in CITIES:
            if known.lower() == city:
                return known
        raise ValueError(f"City must be one of: {', '.join(CITIES)}")


class Credentials(BaseModel):
    email: str = Field(pattern=r"^\s*[^@\s]+@[^@\s]+\.[^@\s]+\s*$", max_length=200)
    password: str = Field(min_length=8, max_length=128)


def digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def issue_token(db: Session, user: User) -> str:
    token = secrets.token_urlsafe(32)
    db.add(AuthToken(token_hash=digest(token), user_id=user.id,
                     expires_at=datetime.now(timezone.utc) + timedelta(days=TOKEN_DAYS)))
    db.commit()
    return token


def current_token(creds: HTTPAuthorizationCredentials | None = Depends(bearer), db: Session = Depends(get_db)) -> AuthToken:
    row = db.get(AuthToken, digest(creds.credentials)) if creds else None
    if not row or row.expires_at <= datetime.now(timezone.utc):
        raise HTTPException(401, "Please log in again")
    return row


def current_user(token: AuthToken = Depends(current_token), db: Session = Depends(get_db)) -> User:
    return db.get(User, token.user_id)


hits: dict[str, list[float]] = defaultdict(list)


def rate_limit(request: Request):
    key = f"{request.url.path}:{request.client.host}"
    now = time.monotonic()
    hits[key] = [t for t in hits[key] if now - t < 60]
    if len(hits[key]) >= 30:
        raise HTTPException(429, "Too many requests. Wait a minute.")
    hits[key].append(now)


def public(user: User) -> dict:
    return {k: getattr(user, k) for k in ("id", "email", "name", "address", "city", "diet", "allergens", "budget")}


@router.post("/auth/signup", dependencies=[Depends(rate_limit)])
def signup(body: Credentials, db: Session = Depends(get_db)):
    user = User(email=body.email.strip().lower(), password_hash=hasher.hash(body.password))
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        raise HTTPException(409, "That email already has an account")
    return {"token": issue_token(db, user)}


@router.post("/auth/login", dependencies=[Depends(rate_limit)])
def login(body: Credentials, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == body.email.strip().lower()))
    try:
        if not user:
            raise VerificationError
        hasher.verify(user.password_hash, body.password)
    except VerificationError:
        raise HTTPException(401, "Wrong email or password")
    return {"token": issue_token(db, user)}


@router.post("/auth/logout")
def logout(token: AuthToken = Depends(current_token), db: Session = Depends(get_db)):
    db.delete(token)
    db.commit()
    return {"ok": True}


@router.get("/me")
def me(user: User = Depends(current_user)):
    return public(user)


@router.put("/me")
def update_me(body: Profile, user: User = Depends(current_user), db: Session = Depends(get_db)):
    for key, value in body.model_dump().items():
        setattr(user, key, value)
    db.commit()
    return public(user)


@router.post("/eval/token", dependencies=[Depends(rate_limit)])
def eval_token(body: Profile, db: Session = Depends(get_db)):
    user = User(**body.model_dump())
    db.add(user)
    db.commit()
    return {"token": issue_token(db, user)}
