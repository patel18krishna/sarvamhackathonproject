"""Frost Jar: serves the page and makes the Sarvam calls. Stores no user data itself:
accounts and their data live in Supabase, which the browser talks to directly."""
import hashlib
import logging
import os
from functools import lru_cache
from pathlib import Path
from typing import List, Literal, Optional

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, File, Form, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app import accounts, sarvam
from app.limits import Cache, DailyCap, DailyCapEach, RateLimit

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")
log = logging.getLogger("frostjar")

MAX_IMAGE_BYTES = 5 * 1024 * 1024
MAX_AUDIO_BYTES = 1024 * 1024  # the page stops recording at 25 seconds, far below this
MAX_BODY_BYTES = MAX_IMAGE_BYTES + 64 * 1024  # room for the multipart wrapper

app = FastAPI(title="Frost Jar", docs_url=None, redoc_url=None, openapi_url=None)
app.state.rate = RateLimit(int(os.environ.get("RATE_LIMIT_PER_MINUTE", "20")))
app.state.cap = DailyCap(int(os.environ.get("DAILY_SARVAM_CALLS", "300")))
app.state.cache = Cache()
app.state.spoken = Cache(50)
# Voice has its own daily limit, so it cannot use up the calls the main flow needs.
app.state.voice_cap = DailyCap(int(os.environ.get("DAILY_VOICE_CALLS", "100")))
# And nobody can use up the day for everyone else. Voice and main calls count together here.
app.state.person_cap = DailyCapEach(int(os.environ.get("DAILY_CALLS_PER_PERSON", "60")))


class Problem(Exception):
    """An error with a message that is safe and useful to show the user."""

    def __init__(self, status: int, code: str, message: str):
        self.status, self.code, self.message = status, code, message


def problem_response(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse({"error": {"code": code, "message": message}}, status_code=status)


@app.exception_handler(Problem)
def on_problem(_: Request, error: Problem):
    return problem_response(error.status, error.code, error.message)


@app.exception_handler(RequestValidationError)
def on_invalid(_: Request, __: RequestValidationError):
    return problem_response(422, "invalid", "Something in that request was missing or too long.")


def client_ip(request: Request) -> str:
    # Render sits behind Cloudflare, so the socket address there is a proxy.
    # Elsewhere these headers are ignored, because a visitor could fake them.
    if os.environ.get("RENDER"):
        forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
        ip = request.headers.get("cf-connecting-ip") or forwarded
        if ip:
            return ip
    return request.client.host if request.client else "unknown"


@app.middleware("http")
async def guard(request: Request, call_next):
    if request.method == "POST" and request.url.path.startswith("/api/"):
        if not app.state.rate.allow(client_ip(request)):
            return problem_response(429, "slow_down", "That was a lot of requests. Wait a minute, then try again.")
        length = request.headers.get("content-length", "")
        if not length.isdigit():
            return problem_response(411, "invalid", "That upload has no size.")
        if int(length) > MAX_BODY_BYTES:
            return problem_response(413, "too_big", "That picture is over 5 MB. Try a smaller one.")
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store" if request.url.path.startswith("/api/") else "no-cache"
    response.headers["X-App"] = "frost-jar"  # sw.js keeps only files that carry this
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    supabase = accounts.settings()
    response.headers["Content-Security-Policy"] = (
        f"default-src 'self'; connect-src 'self'{' ' + supabase['url'] if supabase else ''}; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; "
        "frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
    )
    return response


@lru_cache(maxsize=1)
def make_client(key: str):
    from sarvamai import SarvamAI

    return SarvamAI(api_subscription_key=key)


def get_client():
    key = os.environ.get("SARVAM_API_KEY")
    if not key:
        raise Problem(503, "no_key", "Sarvam is not set up on this server, so please fill this in yourself.")
    return make_client(key)


def switched_on(name: str) -> bool:
    return os.environ.get(name, "").strip().lower() == "on"


def needs(name: str):
    """Hide an endpoint while its switch is off."""

    def check():
        if not switched_on(name):
            raise Problem(404, "off", "This feature is switched off.")

    return Depends(check)


def person(request: Request) -> str:
    """Who to count a call against: the signed-in user, or a guest's IP address."""
    user = accounts.user_id(request.headers.get("authorization", ""))
    return f"user:{user}" if user else f"ip:{client_ip(request)}"


def call_sarvam(who: str, work, fallback: str, cap: Optional[DailyCap] = None):
    """Count the call, run it, and turn any failure into an honest message."""
    if not app.state.person_cap.take(who):
        raise Problem(503, "person_cap", f"You have used your Sarvam calls for today. {fallback}")
    if not (cap or app.state.cap).take():
        raise Problem(503, "daily_cap", f"Today's shared Sarvam limit is used up. {fallback}")
    try:
        return work()
    except Exception as error:  # SDK, network or unusable answer: the user carries on by hand
        # Type and status only: SDK errors can carry request details.
        log.warning("Sarvam call failed: %s %s", type(error).__name__, getattr(error, "status_code", None) or "")
        raise Problem(502, "sarvam_failed", fallback) from None


Language = Literal["en", "hi"]


class Ad(BaseModel):
    item: str = Field(min_length=1, max_length=120)
    price: float = Field(gt=0, lt=1e9)
    urgency_text: Optional[str] = Field(default=None, max_length=200)
    seen_count: int = Field(default=1, ge=1, le=9999)
    language: Language = "en"  # for the questions

    def facts(self) -> dict:
        return {
            "item": self.item,
            "price_in_rupees": self.price,
            "urgency_words_in_ad": self.urgency_text or "none",
            "times_seen": self.seen_count,
        }


class Answer(BaseModel):
    question: str = Field(min_length=1, max_length=200)
    answer: str = Field(max_length=500)


class Reasons(Ad):
    answers: List[Answer] = Field(min_length=1, max_length=2)


@app.get("/api/features")
def features():
    return {"listen": switched_on("VOICE_INPUT"), "speak": switched_on("VOICE_OUTPUT"), "accounts": accounts.settings()}


@app.post("/api/read-ad")
def read_ad(file: UploadFile = File(...), who: str = Depends(person), client=Depends(get_client)):
    data = file.file.read(MAX_IMAGE_BYTES + 1)
    if len(data) > MAX_IMAGE_BYTES:
        raise Problem(413, "too_big", "That picture is over 5 MB. Try a smaller one.")
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        mime = "image/png"
    elif data.startswith(b"\xff\xd8\xff"):
        mime = "image/jpeg"
    else:
        raise Problem(415, "not_image", "Please use a PNG or JPG picture.")

    key = hashlib.sha256(data).hexdigest()
    ad = app.state.cache.get(key)
    if ad is None:
        ad = call_sarvam(
            who,
            lambda: sarvam.read_ad(client, data, mime),
            "Sarvam could not read this ad. Please type the item and price.",
        )
        app.state.cache.put(key, ad)
    return ad


@app.post("/api/questions")
def questions(ad: Ad, who: str = Depends(person), client=Depends(get_client)):
    result = call_sarvam(
        who,
        lambda: sarvam.ask_questions(client, ad.facts(), ad.language),
        "Sarvam could not write questions just now. Here are two of our own.",
    )
    return {"questions": result}


@app.post("/api/trigger")
def trigger(reasons: Reasons, who: str = Depends(person), client=Depends(get_client)):
    state = reasons.facts()
    state["their_answers"] = [a.model_dump() for a in reasons.answers]
    return call_sarvam(
        who,
        lambda: sarvam.find_trigger(client, state),
        "Sarvam could not name the trigger just now. Which one feels closest?",
    )


@app.post("/api/transcribe", dependencies=[needs("VOICE_INPUT")])
def transcribe(file: UploadFile = File(...), language: Language = Form("en"), who: str = Depends(person), client=Depends(get_client)):
    audio = file.file.read(MAX_AUDIO_BYTES + 1)
    if len(audio) > MAX_AUDIO_BYTES:
        raise Problem(413, "too_big", "That recording is too long. Try a shorter one, or type.")
    if audio.startswith(b"\x1a\x45\xdf\xa3"):
        mime = "audio/webm"
    elif audio[4:8] == b"ftyp":
        mime = "audio/mp4"
    else:
        raise Problem(415, "not_audio", "We could not use that recording. Please type your answer.")
    words = call_sarvam(
        who,
        lambda: sarvam.hear(client, audio, mime, language),
        "Sarvam could not hear that just now. Please type your answer.",
        app.state.voice_cap,
    )
    return {"transcript": words}


class Speech(BaseModel):
    text: str = Field(min_length=1, max_length=450)  # two questions; too short to be a free voice service
    language: Language = "en"


@app.post("/api/speak", dependencies=[needs("VOICE_OUTPUT")])
def speak(speech: Speech, who: str = Depends(person), client=Depends(get_client)):
    audio = app.state.spoken.get((speech.language, speech.text))
    if audio is None:
        hindi = speech.language == "hi"
        speaker = os.environ.get("VOICE_SPEAKER_HINDI" if hindi else "VOICE_SPEAKER") or ("roopa_hi_companion" if hindi else "aparna_en_companion")
        audio = call_sarvam(
            who,
            lambda: sarvam.speak(client, speech.text, speaker, speech.language),
            "Sarvam could not read this aloud just now.",
            app.state.voice_cap,
        )
        app.state.spoken.put((speech.language, speech.text), audio)
    return Response(audio, media_type="audio/mpeg")


@app.get("/sample-ad.png")
def sample_ad():
    return FileResponse(ROOT / "samples" / "sample_ad.png")


app.mount("/", StaticFiles(directory=ROOT / "static", html=True), name="static")
