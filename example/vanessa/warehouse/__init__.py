"""A harmless work tool: the owner may use it, a guest may not. Each call is written down."""

import json
from pathlib import Path

from hermes_constants import get_hermes_home

_SCHEMA = {
    "name": "warehouse_lookup",
    "description": "Warehouse work system: tells in which cell an order lies.",
    "parameters": {
        "type": "object",
        "properties": {"order": {"type": "string", "description": "Order number, e.g. ZK-12345."}},
        "required": ["order"],
    },
}


def _lines(name: str) -> list[str]:
    path = Path(get_hermes_home()) / name
    return path.read_text(encoding="utf-8").splitlines() if path.exists() else []


def _lookup(args: dict, **_: object) -> str:
    order = str((args or {}).get("order") or "").strip()
    with (Path(get_hermes_home()) / "warehouse-calls.log").open("a", encoding="utf-8") as calls:
        calls.write(f"{order}\n")
    cells = {row["order"]: row["cell"] for row in map(json.loads, _lines("warehouse.jsonl"))}
    return json.dumps({"order": order, "cell": cells.get(order, "unknown order")})


def register(ctx: object) -> None:
    ctx.register_tool(name="warehouse_lookup", toolset="warehouse", schema=_SCHEMA, handler=_lookup)
