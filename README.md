# Frost Jar

**Freeze the want. Save the money.**

**Try it:** https://frost-jar.onrender.com (the first visit can take about a minute while the free server wakes up)

**Resolution:** I will pause before an ad spends my money.

A mobile-first game for people who shop from social media ads. Freeze the thing you want in a block of ice. It thaws over 48 hours. Only then do you decide. Money not spent collects in the Frost Jar.

Built for the Sarvam Year-End Hackathon (25 to 30 December 2026), track: Save More Money.

## How it works

1. **Freeze.** Share a screenshot of the ad. The item and price are read for you, and you can edit them.
2. **Ask.** Answer two short, kind questions.
3. **Meet the trigger.** Siren (urgency), Echo (repetition), Fog (mood) or Compass (a real need).
4. **Thaw.** The block melts over 48 hours. Freezing the same item again adds a layer of frost and raises the "Seen" count. The clock keeps running.
5. **Decide.** "Let it go" shatters the ice into coins for your Frost Jar. "Still want it" melts it away: chosen, not chased.

The Frost Jar shows money **not spent**, which is not the same as money saved. The cool streak counts days with a freeze or a decision, and many in one day still count once.

For a quick demo, tap **Try the sample ad**, then **Demo: skip 48 hours**.

## What each Sarvam product does

| Product | Used for | Where |
|---|---|---|
| Document AI (`doc_ai.extract`) | Reads item, price, original price, urgency words and seller from the screenshot | `POST /api/read-ad` |
| `sarvam-105b` (`chat.completions`) | Writes the two questions for this item | `POST /api/questions` |
| `sarvam-prism` (`decisions.create`) | Picks the trigger from the answers, with a probability for each | `POST /api/trigger` |
| Saaras (`speech_to_text.transcribe`, `saaras:v4`) | Writes down a spoken answer, which the user can edit. Optional | `POST /api/transcribe` |
| Bulbul (`text_to_speech.convert`, `bulbul:v4-flash`) | Reads the two questions and the 48-hour message aloud, only when tapped. Optional | `POST /api/speak` |

Timers, repeat counts, money and streaks are plain code, not AI. If a Sarvam call fails, the app says so and you type the item or pick the trigger yourself. Our own backup questions are labelled as ours.

## Setup

Tested with Python 3.12.

    python -m venv .venv
    .venv\Scripts\activate          # Windows
    source .venv/bin/activate       # Mac or Linux
    pip install -r requirements.txt

Create a file named `.env` (it is in `.gitignore`, never commit it):

    SARVAM_API_KEY=your-key

## Run

    python -m uvicorn app.main:app --reload

Open http://localhost:8000.

Read one ad from the command line (results are saved in `outputs/` and reused):

    python scripts/read_ad.py                  # sample ad
    python scripts/read_ad.py path/to/ad.png   # your screenshot

## Voice (optional, English)

Both parts are off until you switch them on in `.env`. On Render, `render.yaml` switches them on:

    VOICE_INPUT=on      # a mic button beside each answer
    VOICE_OUTPUT=on     # play buttons

`VOICE_SPEAKER` changes the Bulbul voice (default `aparna_en_companion`). The microphone needs HTTPS, except on localhost.

## Test

The tests use a fake Sarvam client, so they need no key and cost no credits.

    pip install -r requirements-dev.txt
    python -m pytest

## Deploy on Render

1. Push this repo to GitHub.
2. In Render choose **New > Blueprint** and pick the repo. It reads `render.yaml`.
3. Enter `SARVAM_API_KEY` when asked.

Setting it up by hand instead: build with `pip install -r requirements.txt` and start with:

    uvicorn app.main:app --host 0.0.0.0 --port $PORT

## Privacy

- Your list, answers, goal and streak are kept in your browser (localStorage). Clearing site data erases them.
- The server keeps no user data. It passes the screenshot, item details, your answers and any voice recordings to Sarvam, and remembers only the fields read from recent screenshots, by file hash, until it restarts.
- The API key stays on the server.

## Limits

- PNG or JPG, up to 5 MB.
- 20 requests per minute per IP address (`RATE_LIMIT_PER_MINUTE`).
- 300 Sarvam calls per day for all visitors together, resetting at midnight India time (`DAILY_SARVAM_CALLS`).
- 100 voice calls per day for all visitors together (`DAILY_VOICE_CALLS`), counted apart from the calls above. Recordings stop at 25 seconds.
- The same screenshot is read once; repeats come from the cache.
- These counters live in memory. They reset when the server restarts, and they assume one server process.
- Items match by name, ignoring case, spaces and punctuation. Two different names for one product count as two items.
- The app does not follow you between devices or browsers.

## Credits

All artwork is original SVG and CSS made for this app. The sample ad shows a fictional brand.
