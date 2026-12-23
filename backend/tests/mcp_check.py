"""Real MCP client check. Start the backend first, then: python -m tests.mcp_check"""
import asyncio

import httpx
import httpx2
from mcp import Client
from mcp.client.streamable_http import streamable_http_client

BASE = "http://127.0.0.1:8000"


async def main():
    token = httpx.post(f"{BASE}/api/eval/token", json={"diet": "nonveg", "allergens": [], "city": "Pune"}).json()["token"]
    assert httpx.post(f"{BASE}/mcp", json={}).status_code == 401
    async with httpx2.AsyncClient(headers={"Authorization": f"Bearer {token}"}) as http:
        async with Client(streamable_http_client(f"{BASE}/mcp", http_client=http)) as client:
            tools = (await client.list_tools()).tools
            print(len(tools), "tools:", ", ".join(t.name for t in tools))

            async def call(tool, **args):
                result = await client.call_tool(tool, args)
                print(tool, "error:" if result.is_error else "ok", result.content[0].text if result.is_error else "")
                return result.structured_content

            found = (await call("search_restaurants"))["result"]
            place = next(r for r in found if r["is_open"])
            dish = (await call("get_menu", restaurant_id=place["id"]))["dishes"][0]
            await call("add_to_cart", dish_id=dish["id"])
            await call("view_cart")
            await call("place_order", confirmation_id="made-up")
            preview = await call("preview_order")
            order = await call("place_order", confirmation_id=preview["confirmation_id"])
            await call("track_order", order_id=order["id"])
            await call("cancel_order", order_id=order["id"])


asyncio.run(main())
