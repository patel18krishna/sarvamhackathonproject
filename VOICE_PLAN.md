# Voice plan

Status: **built on 26 December 2026, both switches off.** Still to do: pick a voice by ear, and test on a real Android phone and iPhone.
Docs and SDK (`sarvamai` 0.1.52) checked on 26 December 2026. English first. Finish by 28 December.

## What the user gets

1. **Speak an answer (Saaras).** A mic button beside each of the two answer boxes. The words appear in the box, where the user can edit them. Nothing is sent on by itself. Typing stays.
2. **Hear the text (Bulbul).** A play button for the two questions, and one on a thawed item for the 48-hour message ("Two days on, how does it feel? Both answers are good ones."). Nothing plays until tapped.

The app has no notifications today. The "48-hour reminder" here means the message shown when the user opens a thawed item. This plan does not add notifications.

## Order of work

Each part is its own commit with its own switch. All switches start **off**.

| Part | Commit | Switch |
|---|---|---|
| 0 | `GET /api/features` tells the page which buttons to show, plus a separate daily limit for voice | – |
| 1 | Saaras: speak an answer | `VOICE_INPUT=on` |
| 2 | Bulbul: play the two questions | `VOICE_OUTPUT=on` |
| 3 | Bulbul: play the 48-hour message | `VOICE_OUTPUT=on` |

With a switch off, its button is hidden, its endpoint returns 404, and the app is exactly what it is today.

## Part 1: Saaras (speech to text)

| | |
|---|---|
| Our endpoint | `POST /api/transcribe`, one audio file in, `{"transcript": "..."}` out |
| Sarvam call | `client.speech_to_text.transcribe(file=..., model="saaras:v4", mode="transcribe", language_code="en-IN")`, which is `POST https://api.sarvam.ai/speech-to-text`. Read `.transcript` |
| Files to change | `app/main.py`, `app/sarvam.py`, `static/app.js` (`ask`), `static/art.js` (mic icon), `static/style.css`, `tests/test_api.py`, `README.md` |
| Browser audio | `MediaRecorder`, mono. `audio/webm;codecs=opus` where supported (Chrome, Edge, Android), otherwise `audio/mp4` (iPhone Safari). Send the plain type without the `codecs` part |
| Length limit | Sarvam allows 30 seconds. We stop at 25, with a visible countdown. Sarvam gives no file size limit, so we set 1 MB |
| Cost | ₹0.49 a minute, billed per second, before GST. A 20-second answer is about ₹0.16, both answers about ₹0.33 |

**Risk:** Sarvam's docs confirm WebM/Opus from a browser. They list MP4/M4A as a format but do not confirm Safari recordings. If a real iPhone test fails, hide the mic where only MP4 is available. Those users type, as now.

| Problem | What the user sees |
|---|---|
| Browser cannot record, or page is not HTTPS | No mic button |
| Permission refused | "The microphone is blocked. You can type instead, or allow it in your browser settings." |
| No microphone found | "We could not find a microphone. Please type your answer." |
| Empty or very short recording | "We did not catch that. Try again or type." Nothing is sent to Sarvam |
| Sarvam error, timeout or voice limit reached | "Sarvam could not hear that just now. Please type your answer." Any typed text stays |
| Sheet closed while recording | Recording stops, the mic is released, nothing is sent |

Ask for the microphone only when the button is tapped. Add new words after typed text, never over it, within the 500-character limit.

## Parts 2 and 3: Bulbul (text to speech)

| | |
|---|---|
| Our endpoint | `POST /api/speak`, `{"text": "..."}` in, MP3 audio out |
| Sarvam call | `client.text_to_speech.convert(text=..., language_code="en-IN", model="bulbul:v4-flash", speaker=..., output_audio_codec="mp3")`, which is `POST https://api.sarvam.ai/text-to-speech`. Decode the base64 in `.audios` |
| Voice | One calm English persona from the Voices page, picked by listening. Voices belong to one model, and a wrong name returns a 400 |
| Files to change | `app/main.py` (also add `media-src 'self' blob:` to the security header, or audio is blocked), `app/sarvam.py`, `static/app.js` (`ask`, `openItem`), `static/art.js` (play and stop icons), `static/style.css`, `tests/test_api.py`, `README.md` |
| Browser audio | MP3, which all current browsers play |
| Length limit | Sarvam allows 2,500 characters. We set 450, enough for two questions of up to 200 each, so the public link cannot be used as a free voice service |
| Cost | ₹2.00 per 1,000 characters, before GST. Two questions (about 120 characters) are about ₹0.24. The 48-hour message (about 60) is about ₹0.12, then comes from a small server cache |

| Problem | What the user sees |
|---|---|
| Sarvam error, timeout or voice limit reached | "Sarvam could not read this aloud just now." The text is still on screen |
| Browser refuses to play | Button returns to "Play" with the same message |
| Second tap, or sheet closed | Audio stops |

If our own backup questions are showing, the play button may read them aloud, but the label still says they are ours and not Sarvam's.

## Shared safety

- The API key stays on the server. The existing per-IP limit covers the new endpoints.
- A separate limit, `DAILY_VOICE_CALLS=100`, so voice cannot use up the calls the main flow needs. Worst case is about ₹90 a day before GST (100 readings of 450 characters).
- Audio is passed to Sarvam and never stored by us. A short line beside the mic says the recording goes to Sarvam. README gets the same.

## Time

Claude's working time, including automated tests:

| Part | Hours |
|---|---|
| 0. Switches and voice limit | 0.1 |
| 1. Saaras | 0.3 |
| 2. Bulbul questions | 0.2 |
| 3. Bulbul 48-hour message | 0.1 |
| **Total** | **about 0.7** |

Your time: about 1 hour, to pick a voice and test on a real Android phone and an iPhone.

## How to test

- **Fake client tests:** good reply, empty reply, error, wrong file type, file over 1 MB, text over 450 characters, switch off, voice limit reached.
- **Browser, no credits:** Edge's fake microphone, permission refused, closing mid-recording, double taps, 390 px width, keyboard only, no console errors, no sound without a tap.
- **Real calls:** at most 3 per product. Saaras: one spoken answer that ends in the right trigger. Bulbul: the two questions, then the 48-hour message.
- **Real phones:** Android Chrome and iPhone Safari on the deployed HTTPS link. The mic does not work over plain HTTP, except on localhost.
- **Main flow again** with both switches off, then on.

## Dates, and what to drop

| Day | Work |
|---|---|
| 26 December | Approval. Push the repo and deploy on Render, which gives the HTTPS link phones need |
| 27 December | Parts 0 to 3, automated tests, real calls, your phone tests |
| 28 December | Fixes only. At noon, any part that is not clean stays switched off |

It fits by 28 December if the site is deployed by 27 December. If time runs short, drop in this order:

1. The 48-hour message (part 3)
2. The iPhone mic, if Safari recordings are not accepted
3. All of Bulbul (part 2)

Keep Saaras longest: it changes what the user can do, while Bulbul repeats text already on screen.

## Sources

- [Saaras reference](https://docs.sarvam.ai/api-reference/speech-to-text/transcribe.md) and [FAQ](https://docs.sarvam.ai/api/speech-to-text/faq.md)
- [Bulbul reference](https://docs.sarvam.ai/api-reference/text-to-speech/convert.md)
- [Pricing](https://docs.sarvam.ai/api/getting-started/pricing.md) and [rate limits](https://docs.sarvam.ai/api/getting-started/rate-limits.md)
