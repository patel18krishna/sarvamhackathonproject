"""The real app with the fake Sarvam client, for browser tests. No credits are used."""
import os
import sys

import uvicorn
from fastapi import Request

os.environ.update(RATE_LIMIT_PER_MINUTE="1000", DAILY_SARVAM_CALLS="1000", DAILY_VOICE_CALLS="1000", DAILY_CALLS_PER_PERSON="1000", VOICE_INPUT="on", VOICE_OUTPUT="on")
from app import main, sarvam  # noqa: E402
from tests.test_api import FakeSarvam  # noqa: E402

sarvam.POLL_SECONDS = 0
fake = FakeSarvam()
fake.result = {"item_name": "SoundNest Wireless Earbuds", "price_inr": 2499, "original_price_inr": 4999, "urgency_text": "Only today!"}
main.app.dependency_overrides[main.get_client] = lambda: fake


async def switch(request: Request):
    fake.error = RuntimeError("simulated outage") if (await request.json())["down"] else None
    return {}


main.app.post("/test/sarvam")(switch)
main.app.router.routes.insert(0, main.app.router.routes.pop())  # before the static files
uvicorn.run(main.app, port=int(sys.argv[1]), log_level="warning")
