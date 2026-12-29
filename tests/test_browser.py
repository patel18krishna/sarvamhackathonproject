"""The whole app in a real browser, against a fake Sarvam and a local Supabase stand-in."""
import asyncio
import json
import os
import subprocess
import sys
import time
from pathlib import Path

import pytest

from tests.browser import BROWSER, ROOT, Page, free_port, get, post, stop
from tests.fake_supabase import KEY

pytestmark = pytest.mark.skipif(not BROWSER, reason="needs Edge or Chrome")
AD = ROOT / "samples" / "sample_ad.png"


class World:
    """The app, the stand-in, and shortcuts for things people do."""

    def __init__(self, app, cloud):
        self.app, self.cloud = app, cloud

    def set(self, **values):
        post(self.cloud + "/test/set", **values)

    def sarvam(self, down):
        post(self.app + "/test/sarvam", down=down)

    def link(self, kind):
        return self.cloud + [m for m in get(self.cloud + "/test/mail") if m["type"] == kind][-1]["path"]


@pytest.fixture(scope="module")
def world():
    app, cloud = free_port(), free_port()
    url = f"http://127.0.0.1:{cloud}"
    env = {**os.environ, "SUPABASE_URL": url, "SUPABASE_PUBLISHABLE_KEY": KEY}
    running = [subprocess.Popen([sys.executable, "-m", module, str(port)], cwd=ROOT, env=env) for module, port in (("tests.fake_supabase", cloud), ("tests.run_app", app))]
    try:
        for address in (f"{url}/test/mail", f"http://localhost:{app}/api/features"):
            for _ in range(150):
                try:
                    get(address)
                    break
                except OSError:
                    time.sleep(0.2)
        yield World(f"http://localhost:{app}", url)
    finally:
        for process in running:
            stop(process)


@pytest.fixture(autouse=True)
def calm_world(world):
    world.set(confirm=False, down=False, lifetime=3600)
    world.sarvam(down=False)


def run(test):
    """Lets a test be written as a coroutine."""
    def wrapped(world):
        asyncio.run(test(world))
    wrapped.__name__, wrapped.__doc__ = test.__name__, test.__doc__
    return wrapped


PASSWORD = "cold-winter-9"


async def guest(p, world):
    await p.open(world.app)
    await p.click("Try without an account")
    await p.click("Skip")


async def freeze(p, name, price, who="Siren"):
    await p.click("[data-tab=freezer]")
    await p.click("Freeze a want")
    await p.click("Type it instead")
    await p.fill("#item-name", name)
    await p.fill("#item-price", str(price))
    await p.click("Freeze it")
    await p.title("Two quick questions")
    await p.click("Skip and pick")
    await p.click(who)
    await p.click("Into the freezer")


async def skip_time(p):
    await p.click("[data-tab=freezer]")
    await p.click("Demo: skip 48 hours")
    await p.sees("48 hours skipped")


async def decide(p, name, choice):
    await p.click("[data-tab=freezer]")
    await p.click(name)
    await p.click(choice)
    await p.sees("not spent" if choice == "Let it go" else "Chosen, not chased", "dialog .result")
    await p.click("Done")


async def goal(p, name, amount):
    await p.click("[data-tab=jar]")
    await p.fill("#goal-name", name)
    await p.fill("#goal-amount", str(amount))
    await p.click("Set my goal")


async def sign_up(p, email):
    await p.click("Sign up")
    await p.fill("#email", email)
    await p.fill("#password", PASSWORD)
    await p.click("Create my account")


async def log_in(p, email, password=PASSWORD):
    await p.click("Log in")
    await p.fill("#email", email)
    await p.fill("#password", password)
    await p.click("#sheet button[type=submit]")


async def synced(p):
    await p.click("[data-tab=you]")
    await asyncio.sleep(1)
    await p.sees("Everything is synced.")


async def cards(p):
    await p.click("[data-tab=freezer]")
    return await p.js("return [...document.querySelectorAll('.card strong')].map(e=>e.textContent)")


@run
async def test_guest_flow(world):
    """The original game, start to finish, without an account."""
    async with Page() as p:
        await p.open(world.app)
        await p.sees("Try without an account")
        await p.click("Try without an account")
        for word in ("Next", "Next", "Got it"):
            await p.click(word)
        await p.click("Freeze a want")
        await p.upload(AD)
        await p.title("Is this right?")
        assert await p.js("return [document.querySelector('#item-name').value, document.querySelector('#item-price').value]") == ["SoundNest Wireless Earbuds", "2499"]
        await p.fill("#item-price", "2399")
        await p.click("Freeze it")
        await p.title("Two quick questions")
        assert "written by Sarvam" in await p.text("dialog")
        await p.fill("#answer-0", "The sale ends tonight")
        await p.click("See what pulled me")
        await p.title("Meet Siren")
        await p.click("Into the freezer")
        await freeze(p, "Desk lamp", 899, "Compass")
        await p.click("Desk lamp")
        await p.sees("Still thawing", "dialog")
        await p.click("[aria-label=Close]")
        await skip_time(p)
        assert (await p.text("nav .badge")).startswith("2")
        await goal(p, "Trip", 15000)
        await decide(p, "SoundNest", "Let it go")
        await decide(p, "Desk lamp", "Still want it")
        await p.click("[data-tab=jar]")
        text = await p.text("main")
        assert "₹2,399 not spent" in text and "15% of ₹15,000" in text
        await p.click("[data-tab=freezer]")
        await p.click("Freeze a want")
        await p.upload(AD)
        await p.sees("time number 2", "dialog")
        await p.click("Freeze it")
        await p.title("Two quick questions")
        await p.key("Escape", 27)
        await p.sees("Seen 2 times")
        await p.reload()
        await p.sees("Seen 2 times")
        assert await p.js("return document.documentElement.scrollWidth") == 390
        assert p.errors == []


@run
async def test_a_stranger_is_never_stuck(world):
    """No screenshot at hand, no explanation: every screen offers the next step."""
    async with Page(360, 740) as p:
        await guest(p, world)
        await p.click("No ad handy? Try the sample ad")
        await p.title("Is this right?")
        await p.click("Freeze it")
        await p.sees("one is enough", "dialog")
        await p.fill("#answer-1", "Nothing yet")
        await p.click("See what pulled me")
        await p.title("Meet Siren")
        await p.click("Into the freezer")
        await p.sees("Come back then to decide", "main")
        await skip_time(p)
        assert "Come back then" not in await p.text("main")
        await p.click("SoundNest")
        await p.click("Let it go")
        await p.click("Name my goal")
        await p.until("return !document.querySelector('#sheet').open && document.activeElement.id === 'goal-name'")
        await p.fill("#goal-name", "Trip")
        await p.fill("#goal-amount", "10000")
        await p.click("Set my goal")
        await p.sees("24% of", "main")
        assert p.errors == []


@run
async def test_old_guest_data_still_opens(world):
    """People who used the app before accounts existed keep their goal and items."""
    old = {"guideDone": True, "goal": {"name": "Trip", "amount": 1000}, "days": ["2026-12-20"], "items": [{
        "id": "1-old", "name": "Old shoes", "adName": None, "price": 500, "urgency": None, "thumb": None, "status": "let_go", "frozenAt": 1, "decidedAt": 2,
        "layers": 1, "seen": 1, "meetings": [{"at": 1, "trigger": "fog", "by": "you", "answers": []}]}]}
    async with Page() as p:
        await p.open(world.app)
        await p.js(f"localStorage.setItem('pause-before-you-buy.v1', {json.dumps(json.dumps(old))})")
        await p.reload()
        await p.click("[data-tab=jar]")
        text = await p.text("main")
        assert "Goal: Trip" in text and "50% of ₹1,000" in text and "Old shoes" in text
        assert p.errors == []


@run
async def test_new_user_brings_guest_data_once(world):
    async with Page() as p:
        await guest(p, world)
        await freeze(p, "Winter jacket", 3200)
        await goal(p, "Trip", 15000)
        await p.click("[data-tab=you]")
        await sign_up(p, "new@example.com")
        await p.sees("Your account is ready.")
        assert await cards(p) == ["Winter jacket"]
        await synced(p)
        await p.reload()
        assert await cards(p) == ["Winter jacket"]
        assert await p.js("return localStorage.getItem('pause-before-you-buy.v1')") is None
        await p.click("[data-tab=you]")
        await p.click("Log out")
        await p.sees("Try without an account")
        assert await p.js("return Object.keys(localStorage).filter(k => k.includes('user') || k.includes('session'))") == []
        await log_in(p, "new@example.com")
        assert await cards(p) == ["Winter jacket"]
        await p.click("[data-tab=jar]")
        await p.sees("Goal: Trip")
        assert p.errors == []


@run
async def test_returning_user_on_a_second_browser(world):
    async with Page() as a, Page() as b:
        await a.open(world.app)
        await sign_up(a, "two@example.com")
        await a.click("Skip")
        await freeze(a, "Desk lamp", 899, "Compass")
        await synced(a)
        await b.open(world.app)
        await log_in(b, "two@example.com")
        await b.sees("Desk lamp")
        assert not await b.js("return !!document.querySelector('dialog[open]')")  # no introduction again
        # Edit on the second device, delete on the first: both arrive.
        await b.click("Desk lamp")
        await b.click("Edit name or price")
        await b.fill("#item-price", "750")
        await b.click("Save")
        await b.click("[aria-label=Close]")
        await freeze(b, "Red mug", 250)
        await synced(b)
        await a.reload()
        await a.click("[data-tab=freezer]")
        await a.sees("₹750")
        await a.click("Red mug")
        await a.click("Delete this item")
        await a.click("Tap again to delete it")
        await synced(a)
        await b.reload()
        await b.click("[data-tab=freezer]")
        await b.until("return !document.body.innerText.includes('Red mug')")
        assert await cards(b) == ["Desk lamp"]
        assert a.errors == b.errors == []


@run
async def test_two_accounts_never_mix_on_one_browser(world):
    async with Page() as p:
        await p.open(world.app)
        await sign_up(p, "first@example.com")
        await p.click("Skip")
        await freeze(p, "Private thing", 100)
        await synced(p)
        await p.click("Log out")
        await sign_up(p, "second@example.com")
        await p.click("Skip")
        assert await cards(p) == []
        assert "Private thing" not in await p.js("return JSON.stringify({...localStorage})")


@run
async def test_forgot_password(world):
    async with Page() as p, Page() as phone:
        await p.open(world.app)
        await sign_up(p, "forgetful@example.com")
        await p.click("Skip")
        await p.click("[data-tab=you]")
        await p.click("Log out")
        await log_in(p, "forgetful@example.com", "wrong-password")
        await p.sees("do not match", "dialog")
        await p.click("Forgot your password?")
        await p.click("Email me a link")
        await p.sees("If there is an account", "dialog")
        link = world.link("recovery")
        await phone.open(link)  # opened on another device
        await phone.title("Choose a new password")
        assert "access_token" not in await phone.js("return location.href")
        await phone.fill("#new-password", "a-brand-new-one")
        await phone.click("Save password")
        await phone.sees("Your new password is saved.")
        await p.click("Done")
        await p.open(link)  # the link works once
        await p.sees("expired or was already used", "dialog")
        await p.click("Log in")
        await p.fill("#email", "forgetful@example.com")
        await p.fill("#password", "a-brand-new-one")
        await p.click("#sheet button[type=submit]")
        await p.until("return document.body.dataset.screen === 'app'")
        assert phone.errors == []


@run
async def test_change_password(world):
    async with Page() as p:
        await p.open(world.app)
        await sign_up(p, "changer@example.com")
        await p.click("Skip")
        await p.click("[data-tab=you]")
        await p.click("Change password")
        await p.fill("#password", "not-it-at-all")
        await p.fill("#new-password", "another-good-one")
        await p.click("Save password")
        await p.sees("do not match", "dialog")
        await p.fill("#password", PASSWORD)
        await p.click("Save password")
        await p.sees("Password changed.")
        await p.click("Log out")
        await log_in(p, "changer@example.com", "another-good-one")
        await p.until("return document.body.dataset.screen === 'app'")


@run
async def test_email_confirmation_when_it_is_switched_on(world):
    world.set(confirm=True)
    async with Page() as p:
        await guest(p, world)
        await freeze(p, "Blue scarf", 400)
        await p.click("[data-tab=you]")
        await sign_up(p, "confirm@example.com")
        await p.title("Check your email")
        await p.click("Log in")
        await p.fill("#password", PASSWORD)
        await p.click("#sheet button[type=submit]")
        await p.sees("confirm your email first", "dialog")
        await p.open(world.link("signup"))
        await p.sees("Blue scarf")
        await synced(p)
        assert await cards(p) == ["Blue scarf"]


@run
async def test_expired_session_loses_nothing(world):
    async with Page() as p:
        await p.open(world.app)
        await sign_up(p, "away@example.com")
        await p.click("Skip")
        await synced(p)
        world.set(lifetime=0)  # every session ends now
        await p.click("[data-tab=jar]")
        await p.fill("#goal-name", "Half typed")
        await p.js("window.dispatchEvent(new Event('online'))")  # sync finds out
        await p.sees("signed out for safety")
        assert await p.js("return document.querySelector('#goal-name').value") == "Half typed"
        await freeze(p, "Made while signed out", 500)
        await p.click("Log in again")
        assert await p.js("return document.querySelector('#email').value") == "away@example.com"
        await p.fill("#password", PASSWORD)
        await p.click("#sheet button[type=submit]")
        await p.until("return !document.querySelector('dialog[open]') && !document.querySelector('.banner')")
        await synced(p)
        assert await cards(p) == ["Made while signed out"]
        async with Page() as other:
            await other.open(world.app)
            await log_in(other, "away@example.com")
            await other.sees("Made while signed out")


@run
async def test_delete_account(world):
    async with Page() as p:
        await p.open(world.app)
        await sign_up(p, "leaving@example.com")
        await p.click("Skip")
        await freeze(p, "Going away", 100)
        await synced(p)
        await p.click("Delete my account")
        await p.fill("#password", "wrong-password")
        await p.click("Delete everything")
        await p.sees("do not match", "dialog")
        await p.fill("#password", PASSWORD)
        await p.click("Delete everything")
        await p.sees("account and all its data are deleted")
        assert "Going away" not in await p.js("return JSON.stringify({...localStorage})")
        await log_in(p, "leaving@example.com")
        await p.sees("do not match", "dialog")


@run
async def test_edit_delete_undo_and_history(world):
    async with Page() as p:
        await guest(p, world)
        await freeze(p, "Lamp", 900)
        await freeze(p, "Shoes", 2000, "Echo")
        await skip_time(p)
        await decide(p, "Lamp", "Let it go")
        await decide(p, "Shoes", "Still want it")
        await p.click("[data-tab=jar]")
        listed = "return [...document.querySelectorAll('.past strong')].map(e=>e.textContent).sort()"
        assert await p.js(listed) == ["Lamp", "Shoes"]
        await p.click("#filter-let_go")
        assert await p.js(listed) == ["Lamp"]
        await p.click("#filter-bought")
        assert await p.js(listed) == ["Shoes"]
        await p.click("#filter-all")
        await p.click(".past button")
        await p.click("Edit name or price")
        await p.click("Cancel")
        await p.click("[aria-label=Close]")
        await p.click("Lamp")
        await p.click("Edit name or price")
        await p.fill("#item-price", "1000")
        await p.click("Save")
        await p.click("[aria-label=Close]")
        await p.sees("₹1,000 not spent")
        await p.click("Lamp")
        await p.click("Delete this item")
        await p.click("Tap again to delete it")
        await p.sees("₹0 not spent")
        await p.click("Undo")
        await p.sees("₹1,000 not spent")
        assert p.errors == []


@run
async def test_goals(world):
    async with Page() as p:
        await guest(p, world)
        await goal(p, "Shoes", 1000)
        await p.click("Change goal")
        await p.fill("#goal-amount", "800")
        await p.click("Save goal")
        await freeze(p, "Watch", 1000)
        await skip_time(p)
        await decide(p, "Watch", "Let it go")
        await p.click("[data-tab=jar]")
        await p.sees("100% of ₹800")
        await p.click("Mark it reached and start the next")
        await p.sees("Goals reached")
        await goal(p, "Trip", 400)
        await p.sees("₹200 of ₹400 for this goal (50%)")  # 1,000 let go, 800 used
        await p.click("Change goal")
        await p.click("Delete this goal")
        await p.click("Tap again to delete it")
        await p.sees("What is next?")
        await p.click("Undo")
        await p.sees("Goal: Trip")
        assert p.errors == []


@run
async def test_calendar_file(world):
    async with Page() as p:
        await guest(p, world)
        await freeze(p, "Mug, blue; big हिन्दी " + "x" * 60, 300)
        await p.click(".card")
        await p.click("Add the 48-hour reminder")
        text = await p.download(".ics")
        assert all(len(line.encode()) <= 75 for line in text.replace("\r", "").split("\n"))
        whole = text.replace("\r", "").replace("\n ", "")
        assert "SUMMARY:Ready to decide: Mug\\, blue\\; big हिन्दी" in whole
        start = next(line for line in whole.split("\n") if line.startswith("DTSTART:"))
        frozen = await p.js("return JSON.parse(localStorage.getItem('pause-before-you-buy.v1')).items[0].frozenAt")
        assert start == "DTSTART:" + time.strftime("%Y%m%dT%H%M%SZ", time.gmtime(frozen / 1000 + 48 * 3600))


@run
async def test_settings_and_demo_mode(world):
    async with Page() as p:
        await p.open(world.app)
        await sign_up(p, "settings@example.com")
        await p.click("Skip")
        await freeze(p, "Lamp", 900)
        assert "Demo" not in await p.text("main")
        await p.click("[data-tab=you]")
        await p.fill("#your-name", "Asha")
        await p.click("Demo mode")
        await p.click("Less motion")
        await p.click("Voice")
        await synced(p)
        await p.click("[data-tab=freezer]")
        assert "Hello, Asha" in await p.text("main") and "Demo: skip 48 hours" in await p.text("main")
        await p.click("Lamp")
        await p.click("[aria-label=Close]")
        await p.click("Freeze a want")
        await p.click("Type it instead")
        await p.fill("#item-name", "Other")
        await p.fill("#item-price", "5")
        await p.click("Freeze it")
        await p.title("Two quick questions")
        assert "Hear" not in await p.text("dialog") and "Speak" not in await p.text("dialog")
        assert await p.js("return document.documentElement.classList.contains('calm')")
        async with Page() as other:
            await other.open(world.app)
            await log_in(other, "settings@example.com")
            await other.sees("Hello, Asha")


@run
async def test_export(world):
    async with Page() as p:
        await guest(p, world)
        await freeze(p, "Lamp", 900)
        await p.click("[data-tab=you]")
        await p.click("Download my data")
        data = json.loads(await p.download(".json"))
        assert data["items"][0]["name"] == "Lamp" and data["items"][0]["meetings"][0]["trigger"] == "siren"


@run
async def test_questions_in_hindi(world):
    async with Page(360, 740) as p:
        await guest(p, world)
        await p.click("Freeze a want")
        await p.upload(AD)
        await p.title("Is this right?")
        await p.click("#language-hi")
        assert await p.js("return document.querySelector('#language-hi').ariaPressed") == "true"
        await p.click("Freeze it")
        await p.title("दो छोटे सवाल")
        await p.sees("यह देखकर कैसा लगा?", "dialog")
        assert await p.js("return document.querySelector('#sheet').lang") == "hi"
        await p.click("Ask me in English")
        await p.title("Two quick questions")
        await p.sees("How did you feel?", "dialog")
        await p.click("हिन्दी में पूछें")
        await p.title("दो छोटे सवाल")
        await p.fill("#answer-0", "आज ही छूट ख़त्म हो रही है")
        await p.click("देखें, किसने खींचा")
        await p.title("मिलिए Siren से")
        await p.click("फ़्रीज़र में रखें")
        await skip_time(p)
        await p.reload()
        await p.click("SoundNest")
        await p.sees("दो दिन हो गए", "dialog")
        assert await p.js("return document.querySelector('#sheet').lang") == "en"
        await p.click("[aria-label=Close]")
        await p.click("Freeze a want")
        await p.upload(AD)
        await p.title("Is this right?")
        assert p.errors == []
        world.sarvam(down=True)
        await p.click("Freeze it")
        await p.sees("ये सवाल हमारे अपने हैं", "dialog")
        assert await p.js("return document.documentElement.scrollWidth") == 360


@run
async def test_sarvam_down_is_honest_and_can_be_retried(world):
    async with Page() as p:
        new_ad = Path(p.profile.name) / "ad.png"  # not one the server has read before
        new_ad.write_bytes(AD.read_bytes() + b"new")
        await guest(p, world)
        world.sarvam(down=True)
        await p.click("Freeze a want")
        await p.upload(new_ad)
        await p.sees("Sarvam could not read this ad", "dialog")
        world.sarvam(down=False)
        await p.click("Try reading it again")
        await p.title("Is this right?")
        world.sarvam(down=True)
        await p.click("Freeze it")
        await p.sees("not from Sarvam", "dialog")
        world.sarvam(down=False)
        await p.click("Ask Sarvam again")
        await p.sees("written by Sarvam", "dialog")
        await p.fill("#answer-0", "Bored")
        world.sarvam(down=True)
        await p.click("See what pulled me")
        await p.title("Which one feels closest?")
        world.sarvam(down=False)
        await p.click("Try Sarvam again")
        await p.title("Meet Siren")


@run
async def test_supabase_down(world):
    async with Page() as p:
        await p.open(world.app)
        await sign_up(p, "stormy@example.com")
        await p.click("Skip")
        await synced(p)
        world.set(down=True)
        await freeze(p, "Saved here first", 100)
        await p.sees("Not synced yet")
        async with Page() as other:
            await other.open(world.app)
            await log_in(other, "stormy@example.com")
            await other.sees("not answering right now", "dialog")
        world.set(down=False)
        await p.click("Try again")
        await synced(p)
        assert await cards(p) == ["Saved here first"]


@run
async def test_opens_offline_after_one_visit(world):
    port = free_port()
    server = subprocess.Popen([sys.executable, "-m", "tests.run_app", str(port)], cwd=ROOT, env=dict(os.environ))
    try:
        async with Page() as p:
            for _ in range(100):
                try:
                    get(f"http://localhost:{port}/api/features")
                    break
                except OSError:
                    await asyncio.sleep(0.2)
            await guest(p, World(f"http://localhost:{port}", None))
            await freeze(p, "Lamp", 900)
            await p.until("return (await navigator.serviceWorker.ready).active.state === 'activated'")
            kept = await p.js("const c = await caches.open('frostjar-1'); return (await c.keys()).map(r => new URL(r.url).pathname)")
            assert len(kept) == 18 and not any("api" in path for path in kept)
            assert "id" in await p.js("return await (await fetch('/manifest.webmanifest')).json()")
            stop(server)
            await p.reload()
            await p.sees("Lamp")
            await freeze(p, "Typed offline", 50)  # our own questions step in
            assert "Typed offline" in await cards(p)
    finally:
        if server.poll() is None:
            stop(server)


@run
async def test_keyboard_only(world):
    async with Page() as p:
        await p.open(world.app)
        async def press_on(words):
            for _ in range(40):
                if words in (await p.js("const e = document.activeElement; return e?.matches('button, a') ? e.innerText : ''")):
                    await asyncio.sleep(0.42)
                    await p.key("Enter", 13, text="\r")
                    return
                await p.key("Tab", 9)
            raise AssertionError(f"could not reach “{words}” with Tab")
        await press_on("Try without an account")
        await press_on("Skip")
        await press_on("Freeze a want")
        await press_on("Type it instead")
        await p.until("return !!document.querySelector('#item-name')")
        for text in ("Lamp", "900"):
            for _ in range(10):
                await p.key("Tab", 9)
                if await p.js("return document.activeElement.tagName") == "INPUT":
                    break
            await p.call("Input.insertText", text=text)
        await p.key("Enter", 13, text="\r")
        await p.title("Two quick questions")
        await p.key("Escape", 27)
        assert await cards(p) == ["Lamp"]


@run
async def test_every_control_has_a_name_and_fits_360_pixels(world):
    unnamed = """return [...document.querySelectorAll('button, a, input, textarea')].filter(e => e.offsetParent && !(e.labels?.length || e.ariaLabel || e.innerText?.trim())).map(e => e.outerHTML)"""
    low = """const lum = c => { const [r,g,b] = c.map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126*r + .7152*g + .0722*b; };
      const rgb = s => s.match(/[\\d.]+/g).map(Number); const bad = [];
      for (const e of document.querySelectorAll('main *, nav *, dialog *')) {
        if (!e.offsetParent || e.closest('svg, .visually-hidden') || ![...e.childNodes].some(n => n.nodeType === 3 && n.data.trim())) continue;
        let b = e, back; while (b && !(back = rgb(getComputedStyle(b).backgroundColor), (back[3] ?? 1) > .8)) b = b.parentElement;
        const [x, y] = [lum(rgb(getComputedStyle(e).color).slice(0,3)), lum(b ? back.slice(0,3) : [27, 55, 112])].sort((m, n) => n - m);
        if ((x + .05) / (y + .05) < 4.5) bad.push(e.innerText + ' ' + ((x + .05) / (y + .05)).toFixed(1));
      } return bad;"""
    async with Page(360, 740) as p:
        async def check(where):
            assert await p.js(unnamed) == [], where
            assert await p.js(low) == [], where
            assert await p.js("return document.documentElement.scrollWidth") == 360, where
        await p.open(world.app)
        await check("welcome")
        await p.click("Sign up")
        await check("sign up")
        await p.click("[aria-label=Close]")
        await p.click("Try without an account")
        await check("introduction")
        await p.click("Skip")
        await freeze(p, "A very long product name that somebody typed without any thought for small screens at all", 99999999)
        await freeze(p, "Lamp", 900)
        await p.click("Lamp")
        await check("item")
        await p.click("[aria-label=Close]")
        await skip_time(p)
        await decide(p, "very long", "Let it go")
        for tab in ("freezer", "jar", "triggers", "you"):
            await p.click(f"[data-tab={tab}]")
            await check(tab)
        for name in ("help", "privacy", "terms", "nothing-here"):
            await p.call("Page.navigate", url=f"{world.app}/{name}.html")
            await p.until("return document.readyState === 'complete' && !!document.querySelector('.page h1')")
            await check(name)
