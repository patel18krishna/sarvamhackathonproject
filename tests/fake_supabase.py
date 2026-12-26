"""A small local stand-in for Supabase, for tests only.

The database is a real Postgres running the real db/schema.sql, and every data
request runs as the `authenticated` or `anon` role with the caller's id, the way
Supabase does it. So Row Level Security is truly tested. Only sign-in is imitated.
"""
import re
import secrets
import tempfile
import threading
import time
from pathlib import Path
from urllib.parse import quote

import pixeltable_pgserver
import psycopg
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, RedirectResponse, Response
from psycopg import sql
from psycopg.types.json import Jsonb

KEY = "sb_publishable_test"
SCHEMA = Path(__file__).resolve().parent.parent / "db" / "schema.sql"
SETUP = """
create role anon; create role authenticated;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, password text, confirmed boolean);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema public, auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
"""


class Database:
    def __init__(self):
        self.server = pixeltable_pgserver.get_server(tempfile.mkdtemp(prefix="frostjar"), cleanup_mode="delete")
        self.db = psycopg.connect(self.server.get_uri(), autocommit=True)
        self.lock = threading.Lock()
        self.db.execute(SETUP)
        for _ in range(2):  # running it twice must be safe
            self.db.execute(SCHEMA.read_text(encoding="utf-8"))

    def admin(self, query, args=()):
        with self.lock:
            cursor = self.db.execute(query, args)
            return cursor.fetchall() if cursor.description else cursor.rowcount

    def run_as(self, user_id, query, args=()):
        """Run one query as a signed-in user, or as a visitor when user_id is None."""
        with self.lock, self.db.transaction():
            self.db.execute("select set_config('request.jwt.claim.sub', %s, true)", (user_id or "",))
            self.db.execute("set local role " + ("authenticated" if user_id else "anon"))
            cursor = self.db.execute(query, args)
            if not cursor.description:
                return cursor.rowcount
            names = [c.name for c in cursor.description]
            return [dict(zip(names, row)) for row in cursor.fetchall()]

    def close(self):
        self.db.close()
        self.server.cleanup()


def create(database: Database) -> FastAPI:
    app = FastAPI()
    app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"], expose_headers=["Content-Range"])
    s = app.state
    s.confirm, s.lifetime, s.down, s.mail = False, 3600, False, []
    s.access, s.refresh, s.links = {}, {}, {}  # token -> (user id, expiry) / user id / (user id, type)

    def fail(status, code, message=""):
        return JSONResponse({"code": status, "error_code": code, "msg": message or code}, status)

    def user_json(uid):
        email, = database.admin("select email from auth.users where id = %s", (uid,))[0]
        return {"id": str(uid), "email": email}

    def session(uid):
        access, refresh = secrets.token_hex(12), secrets.token_hex(12)
        s.access[access], s.refresh[refresh] = (str(uid), time.time() + s.lifetime), str(uid)
        return {"access_token": access, "refresh_token": refresh, "expires_in": s.lifetime, "token_type": "bearer", "user": user_json(uid)}

    def caller(request):
        uid, expiry = s.access.get(request.headers.get("authorization", "")[7:], (None, 0))
        return uid if uid and time.time() < expiry and database.admin("select 1 from auth.users where id = %s", (uid,)) else None

    def send(uid, kind, redirect):
        token = secrets.token_hex(8)
        s.links[token] = (str(uid), kind)
        s.mail.append({"to": user_json(uid)["email"], "type": kind, "path": f"/auth/v1/verify?token={token}&type={kind}&redirect_to={quote(redirect, safe='')}"})

    @app.middleware("http")
    async def gate(request: Request, call_next):
        if request.method != "OPTIONS" and not request.url.path.startswith(("/test", "/auth/v1/verify")):
            if s.down:
                return Response(status_code=503, headers={"Access-Control-Allow-Origin": "*"})
            if request.headers.get("apikey") != KEY:
                return fail(401, "no_api_key")
        return await call_next(request)

    @app.post("/auth/v1/signup")
    async def signup(request: Request):
        body = await request.json()
        if len(body["password"]) < 6:
            return fail(422, "weak_password")
        if database.admin("select 1 from auth.users where email = %s", (body["email"],)):
            return {"id": secrets.token_hex(8), "email": body["email"], "identities": []} if s.confirm else fail(422, "user_already_exists")
        uid, = database.admin("insert into auth.users (email, password, confirmed) values (%s, %s, %s) returning id", (body["email"], body["password"], not s.confirm))[0]
        if s.confirm:
            send(uid, "signup", request.query_params.get("redirect_to", ""))
            return user_json(uid)
        return session(uid)

    @app.post("/auth/v1/token")
    async def token(request: Request, grant_type: str):
        body = await request.json()
        if grant_type == "refresh_token":
            uid = s.refresh.pop(body["refresh_token"], None)
            return session(uid) if uid else fail(400, "refresh_token_not_found")
        rows = database.admin("select id, confirmed from auth.users where email = %s and password = %s", (body["email"], body["password"]))
        if not rows:
            return fail(400, "invalid_credentials")
        return session(rows[0][0]) if rows[0][1] else fail(400, "email_not_confirmed")

    @app.post("/auth/v1/recover")
    async def recover(request: Request):
        rows = database.admin("select id from auth.users where email = %s", ((await request.json())["email"],))
        if rows:
            send(rows[0][0], "recovery", request.query_params.get("redirect_to", ""))
        return {}

    @app.get("/auth/v1/verify")
    def verify(token: str, type: str, redirect_to: str):
        uid, kind = s.links.pop(token, (None, None))
        if not uid:
            return RedirectResponse(redirect_to + "#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired", 303)
        database.admin("update auth.users set confirmed = true where id = %s", (uid,))
        data = session(uid)
        return RedirectResponse(f"{redirect_to}#access_token={data['access_token']}&expires_in={s.lifetime}&refresh_token={data['refresh_token']}&token_type=bearer&type={kind}", 303)

    @app.api_route("/auth/v1/user", methods=["GET", "PUT"])
    async def user(request: Request):
        uid = caller(request)
        if not uid:
            return fail(401, "bad_jwt")
        if request.method == "PUT":
            password = (await request.json())["password"]
            if database.admin("select 1 from auth.users where id = %s and password = %s", (uid, password)):
                return fail(422, "same_password")
            database.admin("update auth.users set password = %s where id = %s", (password, uid))
        return user_json(uid)

    @app.post("/auth/v1/logout")
    def logout(request: Request, scope: str = "global"):
        uid, mine = caller(request), request.headers.get("authorization", "")[7:]
        if scope == "local":
            s.access.pop(mine, None)
        for token in [t for t, u in s.refresh.items() if u == uid and scope != "local"]:
            del s.refresh[token]
        return Response(status_code=204)

    @app.api_route("/rest/v1/{table}", methods=["GET", "POST", "PATCH", "DELETE"])
    async def rest(table: str, request: Request):
        uid = caller(request)
        if not uid and request.headers.get("authorization"):
            return JSONResponse({"code": "PGRST303", "message": "JWT expired"}, 401)
        where, args = [], []
        for name, value in request.query_params.items():
            if value.startswith("eq."):
                where.append(sql.SQL("{}::text = %s").format(sql.Identifier(name)))
                args.append(value[3:])
            elif match := re.fullmatch(r"in\.\((.*)\)", value):
                where.append(sql.SQL("{}::text = any(%s)").format(sql.Identifier(name)))
                args.append(match[1].split(","))
        clause = sql.SQL(" where ") + sql.SQL(" and ").join(where) if where else sql.SQL("")
        name = sql.Identifier("public", table)
        value_of = lambda v: Jsonb(v) if isinstance(v, (list, dict)) else v
        try:
            if request.method == "GET":
                rows = database.run_as(uid, sql.SQL("select to_jsonb(t) as r from {} t{} order by {} limit %s offset %s").format(name, clause, sql.SQL(re.sub(r"[^a-z_,]", "", request.query_params.get("order", "user_id")))),
                                       (*args, int(request.query_params.get("limit", 1000)), int(request.query_params.get("offset", 0))))
                total = database.run_as(uid, sql.SQL("select count(*) as n from {}").format(name))[0]["n"]
                return JSONResponse([r["r"] for r in rows], headers={"Content-Range": f"0-{len(rows)}/{total}"})
            body = await request.json() if request.method in ("POST", "PATCH") else None
            if request.method == "POST":
                keys = [sql.Identifier(k) for k in request.query_params["on_conflict"].split(",")]
                for row in body:
                    cols = [sql.Identifier(c) for c in row]
                    database.run_as(uid, sql.SQL("insert into {} ({}) values ({}) on conflict ({}) do update set {}").format(
                        name, sql.SQL(",").join(cols), sql.SQL(",").join(sql.Placeholder() * len(cols)), sql.SQL(",").join(keys),
                        sql.SQL(",").join(sql.SQL("{0} = excluded.{0}").format(c) for c in cols)), [value_of(v) for v in row.values()])
            elif request.method == "PATCH":
                sets = sql.SQL(",").join(sql.SQL("{} = %s").format(sql.Identifier(c)) for c in body)
                database.run_as(uid, sql.SQL("update {} set {}{}").format(name, sets, clause), [value_of(v) for v in body.values()] + args)
            else:
                database.run_as(uid, sql.SQL("delete from {}{}").format(name, clause), args)
        except psycopg.Error as error:
            return JSONResponse({"code": error.sqlstate, "message": str(error).splitlines()[0]}, 403 if error.sqlstate == "42501" else 400)
        return Response(status_code=204)

    @app.post("/rest/v1/rpc/delete_my_account")
    def delete_account(request: Request):
        try:
            database.run_as(caller(request), "select public.delete_my_account()")
        except psycopg.Error as error:
            return JSONResponse({"code": error.sqlstate}, 403)
        return Response(status_code=204)

    @app.get("/test/mail")
    def mail():
        return s.mail

    @app.post("/test/set")
    async def change(request: Request):
        for name, value in (await request.json()).items():
            setattr(s, name, value)
        if (await request.json()).get("lifetime") == 0:  # end every session now
            s.access.clear()
            s.refresh.clear()
            s.lifetime = 3600
        return {}

    return app


if __name__ == "__main__":
    import sys

    import uvicorn

    data = Database()
    try:
        uvicorn.run(create(data), port=int(sys.argv[1]), log_level="warning")
    finally:
        data.close()
