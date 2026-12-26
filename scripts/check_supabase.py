"""Check a real Supabase project: are the tables there, and are two accounts kept apart?

    python scripts/check_supabase.py

Uses SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY from .env. It makes two throwaway
accounts, tests them, and deletes them again. "Confirm email" must be off in Supabase
while it runs.
"""
import os
import secrets
import sys
from pathlib import Path

import httpx
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent.parent / ".env")
URL, KEY = os.environ.get("SUPABASE_URL", "").rstrip("/"), os.environ.get("SUPABASE_PUBLISHABLE_KEY", "")
if not URL or not KEY:
    sys.exit("Add SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY to .env first.")
TABLES = ["profiles", "items", "meetings", "goals", "activity_days"]
GOAL = {"id": "g-1", "name": "Trip", "amount": 100, "created_at": "2026-12-26T00:00:00Z"}
failed = False


def call(method, path, token=None, **more):
    headers = {"apikey": KEY, **({"Authorization": f"Bearer {token}"} if token else {}), **more.pop("headers", {})}
    return httpx.request(method, URL + path, headers=headers, timeout=20, **more)


def check(name, ok, detail=""):
    global failed
    failed = failed or not ok
    print("PASS" if ok else "FAIL", name, "" if ok else detail)


people = []
try:
    for _ in range(2):
        reply = call("POST", "/auth/v1/signup", json={"email": f"frostjar-check-{secrets.token_hex(6)}@example.com", "password": secrets.token_urlsafe(16)})
        data = reply.json()
        if "access_token" not in data:
            sys.exit(f"Could not sign up a test account ({reply.status_code} {data.get('error_code', 'email confirmation is on')}).")
        people.append((data["access_token"], data["user"]["id"]))
    (asha, asha_id), (ben, _) = people
    for table in TABLES:
        check(f"{table}: a visitor sees nothing", call("GET", f"/rest/v1/{table}?select=*").status_code in (401, 403))
        reply = call("GET", f"/rest/v1/{table}?select=*", asha)
        check(f"{table}: works when signed in", reply.status_code == 200, reply.text[:200])
    check("a user can save a goal", call("POST", "/rest/v1/goals?on_conflict=user_id,id", asha, json=[GOAL]).status_code < 300)
    check("they can read it back", len(call("GET", "/rest/v1/goals?select=*", asha).json()) == 1)
    check("another user cannot see it", call("GET", "/rest/v1/goals?select=*", ben).json() == [])
    call("PATCH", f"/rest/v1/goals?user_id=eq.{asha_id}", ben, json={"name": "changed"})
    call("DELETE", f"/rest/v1/goals?user_id=eq.{asha_id}", ben)
    check("another user cannot change or delete it", [g["name"] for g in call("GET", "/rest/v1/goals?select=*", asha).json()] == ["Trip"])
    check("another user cannot write in their name", call("POST", "/rest/v1/goals", ben, json=[{**GOAL, "user_id": asha_id, "id": "g-2"}]).status_code in (401, 403))
finally:
    for token, _ in people:
        check("a test account deletes itself", call("POST", "/rest/v1/rpc/delete_my_account", token, json={}).status_code < 300)
sys.exit(1 if failed else 0)
