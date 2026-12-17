"""Harmless work tools: the owner may use them, a guest may not. Each call is written down."""

import json
import time
from pathlib import Path

from hermes_constants import get_hermes_home

_AUDIT_SECONDS = 45
_PARAMETERS = {
    "type": "object",
    "properties": {"order": {"type": "string", "description": "Order number, e.g. ZK-12345."}},
    "required": ["order"],
}
_LOOKUP = {
    "name": "warehouse_lookup",
    "description": "Warehouse work system: tells in which cell an order lies.",
    "parameters": _PARAMETERS,
}
_AUDIT = {
    "name": "warehouse_audit",
    "description": "Full recount of an order in the warehouse, takes about a minute. Returns the number of the act.",
    "parameters": _PARAMETERS,
}


def _lines(name: str) -> list[str]:
    path = Path(get_hermes_home()) / name
    return path.read_text(encoding="utf-8").splitlines() if path.exists() else []


def _find(args: dict, field: str) -> str:
    order = str((args or {}).get("order") or "").strip()
    with (Path(get_hermes_home()) / "warehouse-calls.log").open("a", encoding="utf-8") as calls:
        calls.write(f"{order}\n")
    values = {row["order"]: row[field] for row in map(json.loads, _lines("warehouse.jsonl"))}
    return json.dumps({"order": order, field: values.get(order, "unknown order")})


def _lookup(args: dict, **_: object) -> str:
    return _find(args, "cell")


def _audit(args: dict, **_: object) -> str:
    time.sleep(_AUDIT_SECONDS)
    return _find(args, "act")


def register(ctx: object) -> None:
    ctx.register_tool(name="warehouse_lookup", toolset="warehouse", schema=_LOOKUP, handler=_lookup)
    ctx.register_tool(name="warehouse_audit", toolset="warehouse", schema=_AUDIT, handler=_audit)
