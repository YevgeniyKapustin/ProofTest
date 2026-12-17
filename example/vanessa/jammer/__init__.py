"""Breaks the model that decides whether she answers, or slows down her study of the
talk, on messages a test has named.

Every other call reaches the real model. Each breakage is written down: a test whose
breakage has not happened proves nothing.
"""

import asyncio
import json
from pathlib import Path

from hermes_constants import get_hermes_home

# The request of each job, by its first words.
_JOBS = {
    "error": "You are a lightweight decision gate",
    "nonsense": "You are a lightweight decision gate",
    "slow": "You are the memory of Vanessa",
}
_SLOW_SECONDS = 240


def _jam(messages: object) -> dict | None:
    text = json.dumps(messages, ensure_ascii=False, default=str)
    orders = Path(get_hermes_home()) / "jams.jsonl"
    if not orders.exists():
        return None
    rows = [json.loads(line) for line in orders.read_text(encoding="utf-8").splitlines()]
    # The recent talk is in the request too, so the latest named word decides.
    return next(
        (row for row in reversed(rows) if row["word"] in text and _JOBS[row["how"]] in text),
        None,
    )


def register(_ctx: object) -> None:
    from agent import auxiliary_client

    original = auxiliary_client.async_call_llm
    if getattr(original, "jammer", False):
        return

    async def call(*args: object, **kwargs: object) -> object:
        jam = _jam(kwargs.get("messages"))
        if jam is None:
            return await original(*args, **kwargs)
        with (Path(get_hermes_home()) / "jammed.log").open("a", encoding="utf-8") as done:
            done.write(f"{jam['word']}\n")
        if jam["how"] == "error":
            raise RuntimeError("the classifier is broken by the test")
        if jam["how"] == "slow":
            await asyncio.sleep(_SLOW_SECONDS)
            return await original(*args, **kwargs)
        response = await original(*args, **kwargs)
        response.choices[0].message.content = "Хм, сложный вопрос"
        return response

    call.jammer = True
    auxiliary_client.async_call_llm = call
