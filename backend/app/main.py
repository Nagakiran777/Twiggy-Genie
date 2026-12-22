from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from .config import settings
from .db import get_db
from .models import Dish, Restaurant

app = FastAPI(title="Twiggy Genie API")
app.add_middleware(CORSMiddleware, allow_origins=[settings.frontend_origin], allow_methods=["*"], allow_headers=["*"])


@app.exception_handler(SQLAlchemyError)
def database_error(request, exc):
    return JSONResponse({"detail": "Database unavailable or not set up"}, status_code=503)


@app.get("/api/health")
def health(db: Session = Depends(get_db)):
    count = lambda model: db.scalar(select(func.count()).select_from(model))
    return {"status": "ok", "env": settings.app_env, "restaurants": count(Restaurant), "dishes": count(Dish)}


@app.get("/api/restaurants")
def restaurants(city: str = "Bengaluru", db: Session = Depends(get_db)):
    rows = db.scalars(select(Restaurant).where(Restaurant.city == city).order_by(Restaurant.rating.desc(), Restaurant.id))
    return [{k: getattr(r, k) for k in ("id", "name", "cuisine", "rating", "is_open", "price_band")} for r in rows]


@app.get("/api/restaurants/{restaurant_id}/menu")
def menu(restaurant_id: str, db: Session = Depends(get_db)):
    r = db.get(Restaurant, restaurant_id)
    if not r:
        raise HTTPException(404, "Restaurant not found")
    rows = db.scalars(select(Dish).where(Dish.restaurant_id == restaurant_id).order_by(Dish.id))
    fields = ("id", "name", "veg_type", "jain_friendly", "spice_level", "allergens", "price", "prep_minutes", "rating")
    info = {k: getattr(r, k) for k in ("id", "name", "cuisine", "city", "rating", "is_open", "open_hours", "price_band")}
    return {"restaurant": info, "dishes": [{k: getattr(d, k) for k in fields} for d in rows]}

from .auth import router as auth_router  # noqa: E402

app.include_router(auth_router)
