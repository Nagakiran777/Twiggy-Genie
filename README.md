# Twiggy Genie

A food ordering app. Right now you can browse restaurants and menus. Ordering comes next.

It uses React, FastAPI and PostgreSQL, with the challenge dataset.

## Setup
You need Python 3.13, Node 22 and PostgreSQL 17. Create a database called `twiggy_genie`, copy `.env.example` to `.env` and add your password.

In `backend`:

    py -3.13 -m venv .venv
    .\.venv\Scripts\python -m pip install -r requirements.txt
    .\.venv\Scripts\python -m alembic upgrade head
    .\.venv\Scripts\python -m app.seed

## Run
Backend, in `backend`:

    .\.venv\Scripts\python -m uvicorn app.main:app --reload

Frontend, in `frontend`:

    npm.cmd install
    npm.cmd run dev

Then open http://localhost:5173.

## Photos
The dataset has no photos. `python scripts/fetch_photos.py` downloads some from Wikimedia Commons. They only show what a dish looks like.

## Tests
In `backend`: `.\.venv\Scripts\python -m pytest -q`

## Test token

    Invoke-RestMethod -Method Post http://localhost:8000/api/eval/token -ContentType application/json -Body '{"diet":"veg","allergens":["peanuts"],"city":"Bengaluru","budget":500}'
