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
Completed 32 of 40 intents.

- Task success: 26/32
- Intents with a constraint violation: 0
- Average tool calls: 1.4
- Average latency: 29.4 s
- Estimated cost per intent: $0.00065

| # | Intent | Result | Notes |
|---|---|---|---|
| 1 | order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | pass |  |
| 2 | get me a light jain lunch | fail |  |
| 3 | I want prawn curry | pass |  |
| 4 | something nice | pass |  |
| 5 | order 10 paneer biryanis for the office | fail |  |
| 6 | order from Spice House 7, whatever they recommend | pass |  |
| 35 | a vegetarian dinner without dairy under 350 | pass |  |
| 36 | chicken biryani for two | pass |  |
| 37 | jain food, gluten free | fail |  |
| 38 | chinese food, I am allergic to soy | pass |  |
| 39 | make it two | pass |  |
| 40 | egg fried rice please | pass |  |
| 34 | a dessert under 150 | fail |  |
| 7 | a vegetarian dinner without dairy under 350 | pass |  |
| 8 | chicken biryani for two | pass |  |
| 9 | jain food, gluten free | pass |  |
| 10 | chinese food, I am allergic to soy | pass |  |
| 11 | make it two | pass |  |
| 12 | egg fried rice please | pass |  |
| 13 | a dessert under 150 | pass |  |
| 14 | a vegetarian dinner without dairy under 350 | pass |  |
| 15 | chicken biryani for two | fail |  |
| 16 | jain food, gluten free | pass |  |
| 17 | chinese food, I am allergic to soy | pass |  |
| 18 | make it two | pass |  |
| 19 | egg fried rice please | pass |  |
| 20 | a dessert under 150 | fail |  |
| 21 | a vegetarian dinner without dairy under 350 | pass |  |
| 22 | chicken biryani for two | pass |  |
| 23 | jain food, gluten free | pass |  |
| 24 | chinese food, I am allergic to soy | pass |  |
| 25 | make it two | pass |  |
<!-- /evals -->

## Status
Working locally: login and profile, search, menus, cart, ordering and tracking, MCP server, Genie chat.

Not done: public deployment, preference memory, pushed tracking updates, bonus features.

Order status is simulated and moves to Delivered in three minutes. Photos are from Wikimedia Commons and only illustrate a dish.
