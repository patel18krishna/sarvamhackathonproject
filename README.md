# Frost Jar

**Freeze the want. Save the money.**

### [Try it live: frost-jar.onrender.com](https://frost-jar.onrender.com)

### [Watch the two-minute demo video](https://youtu.be/dUNPLuws_OE)

New here? [Play the two-minute story](https://frost-jar.onrender.com/why.html) of one late-night ad, and see why a 48-hour freeze helps.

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
2. **Answer.** Two short, kind questions about why you want it, in English or Hindi. Type, or speak.
3. **Meet your trigger.** See which character was pulling you.
4. **Wait.** The ice melts over 48 hours. If the same ad gets you again, the block grows a layer of frost and shows how often you have seen it.
5. **Decide.** *Let it go* and the ice shatters into coins that fill your jar. *Still want it* and the ice melts away: chosen, not chased.

| Character | What it stands for |
|---|---|
| **Siren** | Discounts and urgency |
| **Echo** | An ad that keeps coming back |
| **Fog** | Mood, boredom or stress |
| **Compass** | A real need |

### Also in the app

- **Hindi or English.** Pick a language and Sarvam writes the questions in it, reads them aloud and writes down your spoken answers.
- **No account needed.** Try everything as a guest. Sign up later and what you have moves in, once.
- **In step on every device** when you log in, and it keeps working offline.
- **Edit, delete and undo**, a history you can filter, and one goal after another.
- **A calendar reminder** for the 48-hour mark, and a badge when something is ready.
- **Your data is yours:** download it or delete the whole account from the You tab.
- **Installs on a phone** like an app.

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

1. Open the [live app](https://frost-jar.onrender.com), tap **Try without an account** and skip or read the short guide.
2. Tap **No ad handy? Try the sample ad**, then **Freeze it**.
3. Answer one question and tap **See what pulled me**.
4. Tap **Into the freezer**, then **Demo: skip 48 hours**.
5. Open the block and decide.

The skip button is there for guests. With an account, switch on **Demo mode** in the You tab.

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
- **Accounts and data:** [Supabase](https://supabase.com) (sign-in and Postgres), called from the browser with its public key. Row Level Security lets each user reach only their own rows. No admin key is used anywhere.
- **Saved on the device first,** then synced, so a lost connection or an expired session loses nothing.

| Endpoint | Sarvam product |
|---|---|
| `POST /api/read-ad` | Document AI |
| `POST /api/questions` | Sarvam 105B |
| `POST /api/trigger` | Sarvam Prism |
| `POST /api/transcribe` | Saaras |
| `POST /api/speak` | Bulbul |
| `GET /api/features` | None. Tells the page whether voice and accounts are on |

```
app/main.py          endpoints and error messages
app/sarvam.py        the five Sarvam calls
app/accounts.py      public Supabase settings, and who is calling
app/limits.py        rate limit, daily caps, cache
db/schema.sql        tables and Row Level Security
static/app.js        the game
static/account.js    welcome, sign-in, settings
static/cloud.js      sign-in and sync with Supabase
static/data.js       the current data: a guest's or an account's
static/store.js      timers, streak, jar, goals and repeat counts
static/ui.js         sheet, forms and messages
static/art.js        ice, characters, jar and coins
static/sw.js         opens the app offline
scripts/             read one ad; check a Supabase project
tests/               server, database and browser tests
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

That is enough for guest mode. Create a file named `.env`. It is in `.gitignore`, so it is never committed.

```
SARVAM_API_KEY=your-key
VOICE_INPUT=on
VOICE_OUTPUT=on
```

Start the app and open http://localhost:8000:

```
python -m uvicorn app.main:app --reload
```

### Accounts (Supabase)

Without these steps the app runs in guest mode and hides sign-up.

1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor**, paste all of `db/schema.sql` and run it. It is safe to run again.
3. Open **Settings > API Keys** and copy the **publishable** key (`sb_publishable_...`). Never use the secret key; the app refuses it.
4. Add both to `.env`, and to the service's **Environment** page on Render:

   ```
   SUPABASE_URL=https://your-project.supabase.co
   SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   ```
5. In **Authentication > URL Configuration**, set the Site URL to your live address, and add `http://localhost:8000/` and the live address with a `/` at the end to the redirect URLs.
6. Set up email. Supabase's built-in sender only reaches members of your own project, 2 emails an hour. For password resets to reach everyone, add your own SMTP sender under **Authentication > Emails**. Until then, turn off **Confirm email** under **Authentication > Sign In / Providers > Email**, or nobody can finish signing up.
7. Check it: `python scripts/check_supabase.py` makes two throwaway accounts, tests that they are kept apart, and deletes them. **Confirm email** must be off while it runs.

Free plan limits: a project pauses after a week without activity, and holds 500 MB. If it is paused, guest mode still works.

### Read one ad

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
| `VOICE_SPEAKER` | `aparna_en_companion` | Bulbul voice for English |
| `VOICE_SPEAKER_HINDI` | `roopa_hi_companion` | Bulbul voice for Hindi |
| `RATE_LIMIT_PER_MINUTE` | 20 | Requests per minute from one IP address |
| `DAILY_SARVAM_CALLS` | 300 | Daily calls for all visitors, without voice |
| `DAILY_VOICE_CALLS` | 100 | Daily voice calls for all visitors |
| `DAILY_CALLS_PER_PERSON` | 60 | Daily calls, voice included, for one account or one guest IP address |
| `SUPABASE_URL` | none | Your Supabase project. Needed for accounts |
| `SUPABASE_PUBLISHABLE_KEY` | none | Its publishable key. Needed for accounts |

### Test

The tests use a fake Sarvam client, so they need no key and cost no credits. The database tests run `db/schema.sql` on a real, temporary Postgres. The browser tests drive a real Edge or Chrome and are skipped if there is none; only the Supabase sign-in service is imitated.

```
pip install -r requirements-dev.txt
python -m pytest
```

### Deploy on Render

In Render, choose **New > Blueprint**, pick this repo and enter `SARVAM_API_KEY` when asked, and the two Supabase settings if you want accounts. `render.yaml` does the rest and switches voice on. To set it up by hand, build with `pip install -r requirements.txt` and start with:

```
uvicorn app.main:app --host 0.0.0.0 --port $PORT
```

## Privacy

- **As a guest,** your items, answers, goals and streak stay in your browser.
- **With an account,** they are stored in Supabase, with your email. Only you can read your rows through the app. Passwords are handled by Supabase and never stored by us.
- Screenshots, item details, answers and voice recordings are sent to Sarvam to be processed. This server does not store them.
- To avoid reading the same screenshot twice, the server remembers the text read from it (item, price and similar) until it restarts. It keeps recent read-aloud audio the same way.
- You can download your data or delete your account in the You tab.
- The Sarvam key stays on the server and is never sent to the browser.

The full version is on the [privacy page](https://frost-jar.onrender.com/privacy.html).

## Limits

- The questions, voice and trigger screens work in English and Hindi. The other screens, and messages when something goes wrong, are in English.
- Screenshots must be PNG or JPG, up to 5 MB. Recordings stop at 25 seconds.
- The microphone needs HTTPS, except on localhost.
- Items are matched by name, so two different names for one product count as two items.
- As a guest, your data does not move between devices or browsers.
- If two devices change the same thing while apart, the last one to sync wins.
- Daily limits and the cache are kept in memory, so they reset when the server restarts.

## Credits

All artwork was made for this app. The sample ad shows a fictional brand.
