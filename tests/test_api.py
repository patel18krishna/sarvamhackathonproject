"""API tests with a fake Sarvam client: no network, no credits."""
import base64
import re
from types import SimpleNamespace as NS

import pytest
from fastapi.testclient import TestClient

from app import accounts, main, sarvam
from app.limits import Cache, DailyCap, DailyCapEach, RateLimit

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 50
JPG = b"\xff\xd8\xff" + b"0" * 50
AD = {"item": "Earbuds", "price": 2499, "urgency_text": "Only today!", "seen_count": 2}
REASONS = {**AD, "answers": [{"question": "Why?", "answer": "The sale ends tonight"}]}


class FakeSarvam:
    def __init__(self):
        self.calls = []
        self.result = {"item_name": "Earbuds", "price_inr": 2499, "urgency_text": "Only today!"}
        self.statuses = ["pending", "completed"]
        self.content = '```json\n{"questions": ["How did you feel?", "What do you use now?"]}\n```'
        self.hindi = '{"questions": ["यह देखकर कैसा लगा?", "अभी क्या इस्तेमाल करते हैं?"]}'
        self.choice = "siren"
        self.error = None
        self.doc_ai = NS(extract=self._extract, get_status=self._status, get_results=self._results)
        self.chat = NS(completions=self._chat)
        self.decisions = NS(create=self._decide)
        self.transcript = " My old pair broke "
        self.audios = [base64.b64encode(b"mp3 bytes").decode()]
        self.text_to_speech = NS(convert=self._speak)
        self.speech_to_text = NS(transcribe=self._hear)

    def _log(self, name, kwargs):
        self.calls.append((name, kwargs))
        if self.error:
            raise self.error

    def _extract(self, **kwargs):
        self._log("extract", kwargs)
        return NS(job_id="job")

    def _status(self, job_id):
        return NS(status=self.statuses.pop(0) if len(self.statuses) > 1 else self.statuses[0])

    def _results(self, job_id):
        return NS(model_dump=lambda mode: {"result": self.result})

    def _chat(self, **kwargs):
        self._log("chat", kwargs)
        hindi = "Devanagari" in kwargs["messages"][0]["content"]
        return NS(choices=[NS(message=NS(content=self.hindi if hindi else self.content))])

    def _hear(self, **kwargs):
        self._log("hear", kwargs)
        return NS(transcript=self.transcript)

    def _speak(self, **kwargs):
        self._log("speak", kwargs)
        return NS(audios=self.audios)

    def _decide(self, **kwargs):
        self._log("decide", kwargs)
        return NS(answers={"trigger": NS(choice=self.choice, probabilities={"siren": 0.8, "echo": 0.2})})


@pytest.fixture
def fake():
    return FakeSarvam()


@pytest.fixture
def api(fake, monkeypatch):
    monkeypatch.setattr(sarvam, "POLL_SECONDS", 0)
    main.app.state.rate = RateLimit(1000)
    main.app.state.cap = DailyCap(1000)
    main.app.state.voice_cap = DailyCap(1000)
    main.app.state.person_cap = DailyCapEach(1000)
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_PUBLISHABLE_KEY", raising=False)
    monkeypatch.delenv("VOICE_INPUT", raising=False)
    monkeypatch.delenv("VOICE_OUTPUT", raising=False)
    main.app.state.cache = Cache()
    main.app.state.spoken = Cache()
    main.app.dependency_overrides[main.get_client] = lambda: fake
    yield TestClient(main.app)
    main.app.dependency_overrides.clear()


def upload(api, data=PNG, name="ad.png"):
    return api.post("/api/read-ad", files={"file": (name, data)})


def code(response):
    return response.json()["error"]["code"]


def test_read_ad_polls_and_returns_fields(api, fake):
    response = upload(api)
    assert response.status_code == 200
    assert response.json() == {
        "item_name": "Earbuds", "price_inr": 2499, "original_price_inr": None,
        "urgency_text": "Only today!", "seller": None,
    }


def test_same_screenshot_is_read_once(api, fake):
    upload(api)
    upload(api, name="renamed.png")
    assert len(fake.calls) == 1
    upload(api, JPG)
    assert len(fake.calls) == 2


def test_failed_read_is_not_cached(api, fake):
    fake.statuses = ["failed"]
    assert code(upload(api)) == "sarvam_failed"
    fake.statuses = ["completed"]
    assert upload(api).status_code == 200


@pytest.mark.parametrize("result", [None, {}, {"item_name": " ", "price_inr": "free"}])
def test_empty_read_is_an_error_not_a_guess(api, fake, result):
    fake.result = result
    response = upload(api)
    assert response.status_code == 502 and "type" in response.json()["error"]["message"]


def test_read_ad_times_out(api, fake, monkeypatch):
    monkeypatch.setattr(sarvam, "READ_TIMEOUT_SECONDS", -1)
    fake.statuses = ["pending"]
    assert code(upload(api)) == "sarvam_failed"


def test_rejects_other_files_and_big_files(api, fake):
    assert code(upload(api, b"GIF89a")) == "not_image"
    assert code(upload(api, PNG + b"0" * main.MAX_IMAGE_BYTES)) == "too_big"
    assert code(upload(api, PNG + b"0" * (6 * 1024 * 1024))) == "too_big"
    assert fake.calls == []


def test_questions(api, fake):
    response = api.post("/api/questions", json=AD)
    assert response.json() == {"questions": ["How did you feel?", "What do you use now?"]}
    assert fake.calls[0][1]["model"] == "sarvam-105b"


@pytest.mark.parametrize("content", [None, "", "Sure!", '{"questions": ["Only one?"]}', '{"questions": 5}'])
def test_unusable_questions_are_an_error(api, fake, content):
    fake.content = content
    assert code(api.post("/api/questions", json=AD)) == "sarvam_failed"


def test_trigger(api, fake):
    response = api.post("/api/trigger", json=REASONS)
    assert response.json()["trigger"] == "siren"
    assert response.json()["probabilities"] == {"siren": 0.8, "echo": 0.2, "fog": 0, "compass": 0}
    sent = fake.calls[0][1]
    assert sent["model"] == "sarvam-prism"
    assert sent["state"]["times_seen"] == 2
    assert set(sent["questions"]["trigger"]["criteria"]) == {"siren", "echo", "fog", "compass"}


def test_unknown_trigger_is_an_error(api, fake):
    fake.choice = "dragon"
    assert code(api.post("/api/trigger", json=REASONS)) == "sarvam_failed"


def test_sarvam_error_details_stay_on_the_server(api, fake):
    fake.error = RuntimeError("api-subscription-key: secret")
    response = api.post("/api/trigger", json=REASONS)
    assert response.status_code == 502 and "secret" not in response.text


@pytest.mark.parametrize("bad", [{"item": ""}, {"price": 0}, {"item": "x" * 121}, {"seen_count": 0}])
def test_invalid_input(api, fake, bad):
    assert code(api.post("/api/questions", json={**AD, **bad})) == "invalid"
    assert fake.calls == []


def test_rate_limit_per_ip(api):
    main.app.state.rate = RateLimit(2)
    codes = [api.post("/api/questions", json=AD).status_code for _ in range(3)]
    assert codes == [200, 200, 429]


def test_forwarded_ip_is_only_trusted_on_render(api, monkeypatch):
    main.app.state.rate = RateLimit(1)
    ask = lambda ip: api.post("/api/questions", json=AD, headers={"cf-connecting-ip": ip}).status_code
    assert [ask("1.1.1.1"), ask("2.2.2.2")] == [200, 429]
    monkeypatch.setenv("RENDER", "true")
    assert [ask("1.1.1.1"), ask("2.2.2.2"), ask("2.2.2.2")] == [200, 200, 429]


def test_daily_cap_skips_cached_reads(api, fake):
    main.app.state.cap = DailyCap(1)
    assert upload(api).status_code == 200
    assert upload(api).status_code == 200
    assert code(api.post("/api/questions", json=AD)) == "daily_cap"
    assert len(fake.calls) == 1


def test_missing_key_is_explained(api, monkeypatch):
    main.app.dependency_overrides.clear()
    monkeypatch.delenv("SARVAM_API_KEY", raising=False)
    assert code(api.post("/api/questions", json=AD)) == "no_key"


def test_voice_is_off_unless_switched_on(api, monkeypatch):
    assert api.get("/api/features").json() == {"listen": False, "speak": False, "accounts": None}
    monkeypatch.setenv("VOICE_INPUT", "on")
    assert api.get("/api/features").json() == {"listen": True, "speak": False, "accounts": None}


WEBM = b"\x1a\x45\xdf\xa3" + b"0" * 50
MP4 = b"\0\0\0\x18ftypmp42" + b"0" * 50


def say(api, data=WEBM):
    return api.post("/api/transcribe", files={"file": ("answer", data)})


def test_transcribe(api, fake, monkeypatch):
    assert code(say(api)) == "off"
    monkeypatch.setenv("VOICE_INPUT", "on")
    assert say(api).json() == {"transcript": "My old pair broke"}
    say(api, MP4)
    assert [c[1]["file"][2] for c in fake.calls] == ["audio/webm", "audio/mp4"]
    assert fake.calls[0][1]["model"] == "saaras:v4"


def test_transcribe_problems(api, fake, monkeypatch):
    monkeypatch.setenv("VOICE_INPUT", "on")
    assert code(say(api, b"hello")) == "not_audio"
    assert code(say(api, WEBM + b"0" * main.MAX_AUDIO_BYTES)) == "too_big"
    assert fake.calls == []
    fake.transcript = " "
    assert code(say(api)) == "sarvam_failed"
    fake.error = RuntimeError("down")
    assert code(say(api)) == "sarvam_failed"


def test_voice_limit_leaves_the_main_flow_alone(api, monkeypatch):
    monkeypatch.setenv("VOICE_INPUT", "on")
    main.app.state.voice_cap = DailyCap(1)
    assert say(api).status_code == 200
    assert code(say(api)) == "daily_cap"
    assert api.post("/api/questions", json=AD).status_code == 200


def test_hindi_reaches_every_call(api, fake, monkeypatch):
    monkeypatch.setenv("VOICE_INPUT", "on")
    monkeypatch.setenv("VOICE_OUTPUT", "on")
    assert api.post("/api/questions", json={**AD, "language": "hi"}).json()["questions"][0] == "यह देखकर कैसा लगा?"
    api.post("/api/transcribe", files={"file": ("answer", WEBM)}, data={"language": "hi"})
    for language in ("hi", "en"):  # the same text in another voice is a new recording
        api.post("/api/speak", json={"text": "नमस्ते", "language": language})
    heard, hindi, english = (kwargs for _, kwargs in fake.calls[1:])
    assert heard["language_code"] == hindi["language_code"] == "hi-IN" and "_hi_" in hindi["speaker"]
    assert english["language_code"] == "en-IN" and "_en_" in english["speaker"]
    assert code(api.post("/api/questions", json={**AD, "language": "xx"})) == "invalid"


def test_english_questions_are_not_passed_off_as_hindi(api, fake):
    fake.hindi = fake.content
    assert code(api.post("/api/questions", json={**AD, "language": "hi"})) == "sarvam_failed"


def test_speak(api, fake, monkeypatch):
    ask = lambda text="How does it feel?": api.post("/api/speak", json={"text": text})
    assert code(ask()) == "off"
    monkeypatch.setenv("VOICE_OUTPUT", "on")
    response = ask()
    assert response.content == b"mp3 bytes" and response.headers["content-type"] == "audio/mpeg"
    ask()
    assert len(fake.calls) == 1  # the same text is only made once
    assert fake.calls[0][1]["model"] == "bulbul:v4-flash"
    assert code(ask("x" * 451)) == "invalid"
    fake.audios = []
    assert code(ask("Something new")) == "sarvam_failed"


def test_page_is_served_without_the_key(api, monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "very-secret")
    page = api.get("/")
    assert page.status_code == 200 and "very-secret" not in page.text
    assert api.get("/.env").status_code == 404


def test_accounts_are_hidden_until_both_settings_are_there(api, monkeypatch):
    assert "supabase" not in api.get("/").headers["content-security-policy"]
    monkeypatch.setenv("SUPABASE_URL", "https://abc.supabase.co/")
    assert api.get("/api/features").json()["accounts"] is None
    monkeypatch.setenv("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_x")
    assert api.get("/api/features").json()["accounts"] == {"url": "https://abc.supabase.co", "key": "sb_publishable_x"}
    assert "connect-src 'self' https://abc.supabase.co;" in api.get("/").headers["content-security-policy"]


LEGACY_ADMIN = "x." + base64.urlsafe_b64encode(b'{"role": "service_role"}').decode().rstrip("=") + ".x"


@pytest.mark.parametrize("url, key", [
    ("https://abc.supabase.co", "sb_secret_oops"), ("https://abc.supabase.co", LEGACY_ADMIN),
    ("https://abc.supabase.co; script-src *", "sb_publishable_x"), ("http://abc.supabase.co", "sb_publishable_x"),
])
def test_an_admin_key_or_odd_address_never_reaches_the_browser(api, monkeypatch, url, key):
    monkeypatch.setenv("SUPABASE_URL", url)
    monkeypatch.setenv("SUPABASE_PUBLISHABLE_KEY", key)
    assert api.get("/api/features").json()["accounts"] is None


def test_each_person_has_their_own_daily_cap(api, monkeypatch):
    main.app.state.person_cap = DailyCapEach(1)
    monkeypatch.setattr(accounts, "user_id", lambda header: header[7:] or None)
    ask = lambda who=None: api.post("/api/questions", json=AD, headers={"Authorization": f"Bearer {who}"} if who else {})
    assert [ask("asha").status_code, ask("ben").status_code, ask().status_code] == [200, 200, 200]
    assert code(ask("asha")) == code(ask()) == "person_cap"


def test_a_token_is_checked_with_supabase_and_a_bad_one_counts_as_a_guest(api, monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://abc.supabase.co")
    monkeypatch.setenv("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_x")
    asked = []

    def get(url, headers, timeout):
        asked.append(url)
        if headers["Authorization"] == "Bearer broken":
            raise accounts.httpx.ConnectError("down")
        good = headers["Authorization"] == "Bearer good"
        return NS(status_code=200 if good else 401, json=lambda: {"id": "u1"})

    monkeypatch.setattr(accounts.httpx, "get", get)
    assert [accounts.user_id(h) for h in ("Bearer good", "Bearer good", "Bearer bad", "Bearer broken", "")] == ["u1", "u1", None, None, None]
    assert asked == ["https://abc.supabase.co/auth/v1/user"] * 3  # a good answer is remembered


def test_unknown_pages_get_our_404(api):
    page = api.get("/no-such-page")
    assert page.status_code == 404 and "This page does not exist" in page.text
    for path in ("/privacy.html", "/terms.html", "/help.html", "/manifest.webmanifest", "/sw.js"):
        assert api.get(path).status_code == 200


def test_the_offline_copy_lists_every_script_and_nothing_private():
    worker = (main.ROOT / "static" / "sw.js").read_text(encoding="utf-8")
    listed = set(re.findall(r'"(/[^"]*)"', worker.split("SHELL = [")[1].split("]")[0]))
    scripts = {"/" + f.name for f in (main.ROOT / "static").glob("*.js")} - {"/sw.js"}
    assert scripts <= listed
    assert not any(path.startswith("/api") for path in listed)


def test_api_answers_are_never_stored(api):
    assert api.get("/api/features").headers["cache-control"] == "no-store"
