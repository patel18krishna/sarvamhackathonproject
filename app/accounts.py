"""What the server needs to know about Supabase: its public settings, and who is calling.

The browser signs in and reads its data from Supabase directly, with the publishable
key. No admin key is used anywhere in this app.
"""
import base64
import hashlib
import json
import logging
import os
import re
import time
from typing import Optional

import httpx

from app.limits import Cache

log = logging.getLogger("frostjar")
REMEMBER_SECONDS = 600
known = Cache(1000)  # hash of a token -> (user id, when we checked)


def _is_admin_key(key: str) -> bool:
    if key.startswith("sb_secret_"):
        return True
    try:  # an older key is a JWT that names its role
        body = key.split(".")[1]
        return json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4))).get("role") != "anon"
    except (IndexError, ValueError, AttributeError):
        return False


def settings() -> Optional[dict]:
    """The two public settings, or None while accounts are not set up."""
    url = os.environ.get("SUPABASE_URL", "").strip().rstrip("/")
    key = os.environ.get("SUPABASE_PUBLISHABLE_KEY", "").strip()
    if not url or not key:
        return None
    if _is_admin_key(key):
        log.error("SUPABASE_PUBLISHABLE_KEY holds a secret key. Accounts stay off. Use the publishable key.")
        return None
    if not re.fullmatch(r"https://[a-z0-9.-]+|http://(127\.0\.0\.1|localhost):\d+", url):
        log.error("SUPABASE_URL should look like https://your-project.supabase.co. Accounts stay off.")
        return None
    return {"url": url, "key": key}


def user_id(authorization: str) -> Optional[str]:
    """The signed-in user behind an Authorization header. None for guests, or if we cannot tell."""
    supabase = settings()
    if not supabase or not authorization.startswith("Bearer "):
        return None
    token = hashlib.sha256(authorization.encode()).hexdigest()
    found = known.get(token)
    if found and time.monotonic() - found[1] < REMEMBER_SECONDS:
        return found[0]
    try:
        response = httpx.get(f"{supabase['url']}/auth/v1/user", timeout=5,
                             headers={"apikey": supabase["key"], "Authorization": authorization})
        user = response.json()["id"] if response.status_code == 200 else None
    except (httpx.HTTPError, ValueError, KeyError):
        return None
    if user:
        known.put(token, (user, time.monotonic()))
    return user
