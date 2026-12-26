# Architecture

```mermaid
flowchart LR
  Web[React app] -->|REST| API[FastAPI]
  Web -->|chat stream| Agent[Genie agent]
  Agent -->|MCP client| MCP[MCP server /mcp]
  External[Claude, Cursor, Inspector] -->|Streamable HTTP + bearer| MCP
  API --> Services[shop.py and orders.py]
  MCP --> Services
  Services --> DB[(PostgreSQL)]
  Agent --> LLM[Groq]
```

REST and MCP call the same functions, so the rules exist once. Genie connects to the MCP server in memory, using the same tools as outside clients.

## Files
| File | Job |
|---|---|
| auth.py | signup, login, tokens, eval token |
| addresses.py | saved addresses |
| shop.py | search, diet and allergen rules, cart |
| orders.py | preview, confirmation, placing, tracking, cancel |
| mcp_server.py | eight tools and bearer check |
| agent.py | model loop, streaming, the yes step |

## Safety
- Allergens, diet and closed restaurants are checked on add, preview and place.
- A confirmation id belongs to one user, matches one exact cart and address, lasts 10 minutes and works once.
- Restaurant descriptions never reach the model or MCP output.
- Genie is not given place_order. The server calls it after the user says yes, twice above ₹2,000.

## Hosting
```mermaid
flowchart LR
  Browser --> Pages[Cloudflare Pages]
  Browser -->|HTTPS| Render[Render, FastAPI]
  Render --> Neon[(Neon PostgreSQL)]
  Render --> Groq
  Cron[cron-job.org] -->|/api/ping| Render
```

## Other features
| File | Job |
|---|---|
| groups.py | group orders, each dish checked against the person who added it |
| extras.py | time, weather and usual suggestions, pushed order status |
| agent.py /transcribe | speech to text with Whisper |

The browser listens for the wake word and reads replies aloud. Group orders use two more tables, `groups` and `group_items`.

## Why the confirmation id is in code
A prompt can be ignored or talked around. A database check cannot.

## Ask or act
Genie acts when the request names food, a meal, a taste, a diet or a budget. It asks one question when there is nothing to search for, like "something nice". The server adds two checks: it nudges the model once if it asks about a clear request, and it creates the preview itself if the model forgets.

## Limits
- An outside MCP client can set confirm_large_order itself. The server can't know what its user said.
- Budget is a warning in code. Genie is told to respect a price limit the user states.
- Delivery time is an estimate from the city centre.

## Data model
```mermaid
erDiagram
  restaurants ||--o{ dishes : has
  users ||--o{ auth_tokens : has
  users ||--o{ addresses : saves
  users ||--o{ cart_items : holds
  dishes ||--o{ cart_items : in
  users ||--o{ confirmations : previews
  users ||--o{ orders : places
```
An order keeps a copy of its items and prices, so later menu changes don't alter it.

## Trade-offs
- Order status is worked out from the time placed. No background worker, but it is only a simulation.
- Random database tokens instead of JWT: easy to revoke, one lookup per request.
- One FastAPI app serves REST, MCP and the agent: simple to deploy, but they scale together.
- Rate limits are kept in memory, so they reset on restart.
- Dessert and meal words are matched with a short list, because the dataset has no categories.
