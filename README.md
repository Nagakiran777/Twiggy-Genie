# Twiggy Genie

Order food on the web, by chatting with Genie, or from any MCP client.

React, FastAPI, PostgreSQL, the official MCP Python SDK and Groq.

## Setup
Needs Python 3.13, Node 22 and PostgreSQL 17. Create a database `twiggy_genie`, copy `.env.example` to `.env`, then add your database password and Groq key.

    cd backend
    py -3.13 -m venv .venv
    .\.venv\Scripts\python -m pip install -r requirements.txt
    .\.venv\Scripts\python -m alembic upgrade head
    .\.venv\Scripts\python -m app.seed

## Run
    .\.venv\Scripts\python -m uvicorn app.main:app --reload    # in backend
    npm.cmd install; npm.cmd run dev                           # in frontend

Open http://localhost:5173. Sign up from the Account page.

## Get a test token
    $t = (Invoke-RestMethod -Method Post http://localhost:8000/api/eval/token -ContentType application/json -Body '{"diet":"veg","allergens":["peanuts"],"city":"Bengaluru","budget":500}').token

## Use it over MCP
Endpoint: `http://localhost:8000/mcp`, Streamable HTTP, header `Authorization: Bearer <token>`.

    npx @modelcontextprotocol/inspector

Tools: search_restaurants, get_menu, add_to_cart, view_cart, preview_order, place_order, track_order, cancel_order.

## Photos
    pip install -r scripts/requirements.txt
    python scripts/fetch_all_images.py

They come from Wikimedia Commons and do not show the real restaurants.

## Tests
    .\.venv\Scripts\python -m pytest -q          # in backend
    .\.venv\Scripts\python -m tests.mcp_check    # with the backend running

## Evals
With the backend running, from the project folder:

    backend\.venv\Scripts\python eval\run_evals.py

<!-- evals -->
Completed 0 of 25 intents.

- Task success: 0/0
- Intents with a constraint violation: 0
- Average tool calls: 0.0
- Average latency: 0.0 s
- Estimated cost per intent: $0.00000

| # | Intent | Result | Notes |
|---|---|---|---|

<!-- /evals -->

## Status
Working locally: login and profile, search, menus, cart, ordering and tracking, MCP server, Genie chat.

Not done: public deployment, preference memory, pushed tracking updates, bonus features.

Order status is simulated and moves to Delivered in three minutes. Photos are from Wikimedia Commons and only illustrate a dish.
