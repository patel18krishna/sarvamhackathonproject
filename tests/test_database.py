"""Data isolation, tested on a real Postgres with the real db/schema.sql and two accounts."""
import psycopg
import pytest

from tests.fake_supabase import Database

TABLES = ["profiles", "items", "meetings", "goals", "activity_days"]


@pytest.fixture(scope="module")
def db():
    database = Database()
    yield database
    database.close()


@pytest.fixture
def people(db):
    db.admin("delete from auth.users")
    ids = [str(db.admin("insert into auth.users (email) values (%s) returning id", (e,))[0][0]) for e in ("asha@example.com", "ben@example.com")]
    for uid in ids:
        fill(db, uid)
    return ids


def fill(db, uid):
    db.run_as(uid, "insert into profiles (name) values ('me')")
    db.run_as(uid, "insert into items (id, name, price, status, frozen_at, layers, seen) values ('a-1', 'Lamp', 899, 'frozen', now(), 1, 1)")
    db.run_as(uid, "insert into meetings (id, item_id, at, answers) values ('a-1-0', 'a-1', now(), '[]')")
    db.run_as(uid, "insert into goals (id, name, amount, created_at) values ('g-1', 'Trip', 15000, now())")
    db.run_as(uid, "insert into activity_days (day) values ('2026-12-26')")


@pytest.mark.parametrize("table", TABLES)
def test_each_user_sees_only_their_own_rows(db, people, table):
    for uid in people:
        rows = db.run_as(uid, f"select * from {table}")
        assert len(rows) == 1 and str(rows[0]["user_id"]) == uid


@pytest.mark.parametrize("table", TABLES)
def test_nobody_can_change_or_delete_another_users_rows(db, people, table):
    asha, ben = people
    assert db.run_as(asha, f"update {table} set user_id = user_id where user_id = %s", (ben,)) == 0
    assert db.run_as(asha, f"delete from {table} where user_id = %s", (ben,)) == 0
    assert len(db.run_as(ben, f"select * from {table}")) == 1


def test_nobody_can_write_a_row_for_someone_else(db, people):
    asha, ben = people
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.run_as(asha, "insert into goals (user_id, id, name, amount, created_at) values (%s, 'x', 'x', 1, now())", (ben,))
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.run_as(asha, "update goals set user_id = %s", (ben,))


@pytest.mark.parametrize("table", TABLES)
def test_visitors_without_an_account_get_nothing(db, people, table):
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.run_as(None, f"select * from {table}")


def test_delete_account_removes_only_the_caller(db, people):
    asha, ben = people
    db.run_as(asha, "select public.delete_my_account()")
    for table in TABLES:
        assert [str(r[0]) for r in db.admin(f"select user_id from public.{table}")] == [ben]
    assert db.admin("select email from auth.users") == [("ben@example.com",)]
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        db.run_as(None, "select public.delete_my_account()")


def test_bad_rows_are_refused(db, people):
    for change in ("price = -1", "status = 'stolen'", "thumb = 'https://example.com/x.jpg'", "name = ''"):
        with pytest.raises(psycopg.errors.CheckViolation):
            db.run_as(people[0], f"update items set {change}")


def test_one_account_cannot_fill_the_database(db, people):
    add = "insert into goals (id, name, amount, created_at) select 'n-' || n, 'x', 1, now() from generate_series(1, %s) n"
    with pytest.raises(psycopg.errors.RaiseException):
        db.run_as(people[0], add, (600,))
