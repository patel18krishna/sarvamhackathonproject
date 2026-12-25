# Pause before you buy

A habit app for people who shop from social media ads: share the ad that tempts you, wait 48 hours, then decide, and see what triggers your spending.

**Resolution:** I will pause before an ad spends my money.

Built for the Sarvam Year-End Hackathon (25 to 30 December 2026), track: Save More Money.

## Status
- [x] Sample ad screenshot (fictional)
- [x] Script that reads item and price from an ad screenshot with Sarvam Document AI
- [ ] Save paused items, count repeat sightings
- [ ] Ask why, label the trigger
- [ ] 48 hour hold, money kept, streak, trigger chart
- [ ] Web app

## Setup
Needs Python 3.9 or later.

    pip install -r requirements.txt

Set your Sarvam API key (never commit it):

    # Mac or Linux
    export SARVAM_API_KEY="your-key"
    # Windows PowerShell
    $env:SARVAM_API_KEY="your-key"

## Run

    python scripts/read_ad.py                  # sample ad
    python scripts/read_ad.py path/to/ad.png   # your screenshot

Results are saved in `outputs/` and reused, so reruns cost no credits.
