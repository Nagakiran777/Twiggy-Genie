# Twiggy Genie

Order food on the web, by talking to Genie, or from any MCP client.

- Website: https://twiggy-genie-22o.pages.dev
- API: https://twiggy-genie-yget.onrender.com
- MCP: https://twiggy-genie-yget.onrender.com/mcp

The backend runs on a free plan. If it has been idle, the first request can take about a minute.

## Test login
Email `judge@twiggygenie.test`, password `TryGenie2027!`

## Built with
React, TypeScript, Vite and Tailwind. FastAPI, SQLAlchemy and PostgreSQL. The official MCP Python SDK. Groq for the model and speech to text. Hosted on Cloudflare Pages, Render and Neon.

## Setup (Windows)
Needs Python 3.13, Node 22 and PostgreSQL 17. Create a database called `twiggy_genie`, copy `.env.example` to `.env`, then add your database password and Groq key.

    cd backend
    py -3.13 -m venv .venv
    .\.venv\Scripts\python -m pip install -r requirements.txt
    .\.venv\Scripts\python -m alembic upgrade head
    .\.venv\Scripts\python -m app.seed

## Run
In `backend`:

    .\.venv\Scripts\python -m uvicorn app.main:app --reload

In `frontend`:

    npm.cmd install
    npm.cmd run dev

Open http://localhost:5173.

## Get a test token
    $api = "https://twiggy-genie-yget.onrender.com"
    $t = (Invoke-RestMethod -Method Post "$api/api/eval/token" -ContentType application/json -Body '{"diet":"veg","allergens":["peanuts"],"city":"Bengaluru","budget":500}').token

Diet is `veg`, `jain`, `eggetarian` or `nonveg`.

## Use it over MCP
Streamable HTTP with the header `Authorization: Bearer <token>`.

    npx @modelcontextprotocol/inspector --cli "$api/mcp" --transport http --header "Authorization: Bearer $t" --method tools/list

Tools: search_restaurants, get_menu, add_to_cart, view_cart, preview_order, place_order, track_order, cancel_order.

## Tests
In `backend`, with `.env` pointing at your local database:

    .\.venv\Scripts\python -m pytest -q

## Evals
From the project folder, with a server running:

    backend\.venv\Scripts\python eval\run_evals.py --limit 40 --fresh

Add `--base https://twiggy-genie-yget.onrender.com` to test the live site.

<!-- evals -->
Completed 40 of 40 intents.

- Task success: 33/40
- Intents with a constraint violation: 0
- Average tool calls: 1.6
- Average latency: 25.1 s
- Estimated cost per intent: $0.00074

| # | Intent | Result | Notes |
|---|---|---|---|
| 1 | order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | pass |  |
| 2 | get me a light jain lunch | pass |  |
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
| 9 | jain food, gluten free | fail |  |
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
| 26 | egg fried rice please | pass |  |
| 27 | a dessert under 150 | pass |  |
| 28 | a vegetarian dinner without dairy under 350 | pass |  |
| 29 | chicken biryani for two | fail |  |
| 30 | jain food, gluten free | pass |  |
| 31 | chinese food, I am allergic to soy | pass |  |
| 32 | make it two | pass |  |
| 33 | egg fried rice please | pass |  |
<!-- /evals -->

### What the failures mean
The script marks a request as failed when no food ends up in the cart.

- 5, 15, 20, 29 and 34 cannot be met. No open restaurant in that city has a matching dish for that diet and allergy, and Genie said so.
- 9 and 37 ("jain food, gluten free") are real misses. Genie asked a question when it should have searched.
- Average latency includes waiting for the free model limit.

One failure we fixed: words like "dessert" were searched as dish names, found nothing, and the model made dishes up. The search now understands meal words, and a check stops priced suggestions when nothing was found.

## Features
| Feature | Status |
|---|---|
| Signup, login, profile, saved addresses | Working |
| Search, menus, cart, ordering, tracking, cancel | Working |
| MCP server with eight tools | Working |
| Genie chat with visible tool steps | Working, some replies appear all at once |
| Allergy, diet and confirmation rules in code | Working |
| Voice, wake word and Hinglish (bonus) | Working, depends on browser and microphone |
| Group orders (bonus) | Working |
| Time and weather suggestions (bonus) | Working |
| Usuals by address, status updates in chat | Working |

## Limits
- Order status is simulated and reaches Delivered in three minutes.
- The free model has daily and per minute limits.
- Delivery time is an estimate from the city centre.
- Photos are from Wikimedia Commons and only illustrate a dish. They are not from the real restaurants.

## AI usage log
I used Claude (Anthropic) as my coding assistant.

| Area | What Claude did | What I did |
|---|---|---|
| Planning | Proposed the architecture and data model | Set the requirements and approved the plan |
| Code | Wrote most of the backend, frontend, tests and eval script | Ran it, reported errors and asked for changes |
| Design | Built the screens and animations | Rejected the first colours and layout, and chose the changes |
| Testing | Wrote automated tests | Tested on my laptop and phone, ran the evals |
| Deployment | Gave the steps | Set up Neon, Render and Cloudflare |
| Docs | Drafted these files | Reviewed them |
