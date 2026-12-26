# Frost Jar

**Freeze the want. Save the money.**

### [Try it live: frost-jar.onrender.com](https://frost-jar.onrender.com)

The first visit can take about a minute while the free server wakes up.

Built for the [Sarvam Year-End Hackathon 2026](https://sarvam.ai/year-end-hackathon), track **Save More Money**.
Resolution: *I will pause before an ad spends my money.*

<p>
  <img src="docs/freezer.png" width="32%" alt="Freezer with two items melting in blocks of ice, one with 21 hours left and one with 42">
  <img src="docs/trigger.png" width="32%" alt="Meet Siren, the character for discounts and urgency">
  <img src="docs/shatter.png" width="32%" alt="Gold coins falling into a jar after letting an item go">
</p>

## The problem

"Only today!" "Hurry, few left!" Social media ads are built to make you buy before you think. Budget apps show the damage after the money is gone. Frost Jar steps in earlier, at the moment you want the thing.

## How it works

1. **Freeze.** Share a screenshot of the ad. The item and price are read for you, and you can correct them. The item is frozen in a block of ice.
2. **Answer.** Two short, kind questions about why you want it. Type, or speak.
3. **Meet your trigger.** See which character was pulling you.
4. **Wait.** The ice melts over 48 hours. If the same ad gets you again, the block grows a layer of frost and shows how often you have seen it.
5. **Decide.** *Let it go* and the ice shatters into coins that fill your jar. *Still want it* and the ice melts away: chosen, not chased.

| Character | What it stands for |
|---|---|
| **Siren** | Discounts and urgency |
| **Echo** | An ad that keeps coming back |
| **Fog** | Mood, boredom or stress |
| **Compass** | A real need |

### What makes it different

- **It starts from the ad itself.** No forms to fill in, just a screenshot.
- **It shows you why, not only how much.** Over time, the Triggers tab shows what catches you most.
- **It never shames you for buying.** Buying after a pause counts as a good outcome and costs you nothing in the game.
- **It is honest about money.** The jar says "not spent", because letting something go does not move money into savings.

<p>
  <img src="docs/questions.png" width="32%" alt="Two questions with buttons to hear them and to speak an answer">
  <img src="docs/jar.png" width="32%" alt="Jar showing 5,699 rupees not spent, 37 percent of a 15,000 rupee trip goal">
  <img src="docs/triggers.png" width="32%" alt="Bar chart of how often each trigger showed up, with a tip for each character">
</p>

## Try it in one minute

1. Open the [live app](https://frost-jar.onrender.com) and tap **Freeze a want**.
2. Tap **Try the sample ad**, then **Freeze it**.
3. Answer a question and tap **Meet the trigger**.
4. Tap **Into the freezer**, then **Demo: skip 48 hours**.
5. Open the block and decide.

## Where Sarvam is used

Five Sarvam products, all called from the server with the official `sarvamai` Python SDK.

| Sarvam product | What it does here | What the user sees |
|---|---|---|
| **Document AI** | Reads the item, price, original price and urgency words from the screenshot | The form is already filled in |
| **Sarvam 105B** | Writes two questions about this item | Questions that fit the item |
| **Saaras** (`saaras:v4`) | Turns a spoken answer into text | Words in the answer box, ready to edit |
| **Sarvam Prism** | Weighs the answers and gives a probability for each trigger | The character, with how sure Prism is |
| **Bulbul** (`bulbul:v4-flash`) | Reads the questions and the 48-hour message aloud | A play button. Nothing plays by itself |

Timers, repeat counts, money and streaks are plain code, not AI.

If a Sarvam call fails, the app says so, and you can type the item or pick the trigger yourself. Our own backup questions are labelled as ours. Nothing made up is ever shown as a Sarvam result.

## How it is built

- **Backend:** Python and FastAPI.
- **Frontend:** plain HTML, CSS and JavaScript, with no build step. All art is SVG and CSS made for this app.
- **Storage:** your browser only. There is no database and no account.

| Endpoint | Sarvam product |
|---|---|
| `POST /api/read-ad` | Document AI |
| `POST /api/questions` | Sarvam 105B |
| `POST /api/trigger` | Sarvam Prism |
| `POST /api/transcribe` | Saaras |
| `POST /api/speak` | Bulbul |
| `GET /api/features` | None. Tells the page whether voice is on |

```
app/main.py          endpoints and error messages
app/sarvam.py        the five Sarvam calls
app/limits.py        rate limit, daily caps, cache
static/app.js        screens and game flow
static/store.js      timers, streak, jar and repeat counts
static/art.js        ice, characters, jar and coins
scripts/read_ad.py   reads one ad from the command line
tests/test_api.py    tests with a fake Sarvam client
```

The app works from 360 px wide, can be used with a keyboard, and respects the reduced motion setting.

## Run it yourself

You need Python 3.12 and a [Sarvam API key](https://indus.sarvam.ai/key-management).

```
git clone https://github.com/patel18krishna/sarvamhackathonproject
cd sarvamhackathonproject
python -m venv .venv
.venv\Scripts\activate            # Windows
source .venv/bin/activate         # Mac or Linux
pip install -r requirements.txt
```

Create a file named `.env`. It is in `.gitignore`, so it is never committed.

```
SARVAM_API_KEY=your-key
VOICE_INPUT=on
VOICE_OUTPUT=on
```

Start the app and open http://localhost:8000:

```
python -m uvicorn app.main:app --reload
```

To read a single ad from the command line:

```
python scripts/read_ad.py path/to/ad.png
```

### Settings

| Name | Default | Meaning |
|---|---|---|
| `SARVAM_API_KEY` | none | Required for the Sarvam features |
| `VOICE_INPUT` | off | `on` shows the Speak buttons |
| `VOICE_OUTPUT` | off | `on` shows the play buttons |
| `VOICE_SPEAKER` | `aparna_en_companion` | Bulbul voice |
| `RATE_LIMIT_PER_MINUTE` | 20 | Requests per minute from one IP address |
| `DAILY_SARVAM_CALLS` | 300 | Daily calls for all visitors, without voice |
| `DAILY_VOICE_CALLS` | 100 | Daily voice calls for all visitors |

### Test

The tests use a fake Sarvam client, so they need no key and cost no credits.

```
pip install -r requirements-dev.txt
python -m pytest
```

### Deploy on Render

In Render, choose **New > Blueprint**, pick this repo and enter `SARVAM_API_KEY` when asked. `render.yaml` does the rest and switches voice on. To set it up by hand, build with `pip install -r requirements.txt` and start with:

```
uvicorn app.main:app --host 0.0.0.0 --port $PORT
```

## Privacy

- Your items, answers, goal and streak stay in your browser. Clearing the site's data erases them.
- Screenshots, item details, answers and voice recordings are sent to Sarvam to be processed. This server does not store them.
- To avoid reading the same screenshot twice, the server remembers the text read from it (item, price and similar) until it restarts. It keeps recent read-aloud audio the same way.
- The API key stays on the server and is never sent to the browser.

## Limits

- Voice and questions are in English only for now.
- Screenshots must be PNG or JPG, up to 5 MB. Recordings stop at 25 seconds.
- The microphone needs HTTPS, except on localhost.
- Items are matched by name, so two different names for one product count as two items.
- Your data does not move between devices or browsers.
- Daily limits and the cache are kept in memory, so they reset when the server restarts.

## Credits

All artwork was made for this app. The sample ad shows a fictional brand.
