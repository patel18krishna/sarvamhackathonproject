"""Read the item and price from an ad screenshot with Sarvam Document AI.

Usage: python scripts/read_ad.py [screenshot.png]
"""
import json
import os
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

SCHEMA = {
    "type": "object",
    "properties": {
        "item_name": {"type": "string", "description": "Product being advertised"},
        "price_inr": {"type": "number", "description": "Current selling price in rupees"},
        "original_price_inr": {"type": "number", "description": "Struck-through or MRP price in rupees, if shown"},
        "urgency_text": {"type": "string", "description": "Words pushing the viewer to buy now, if any"},
        "seller": {"type": "string", "description": "Brand or seller name"},
    },
}

DONE = {"completed", "partially_completed", "failed", "rejected"}


def extract(path: Path) -> dict:
    from dotenv import load_dotenv
    from sarvamai import SarvamAI

    load_dotenv(ROOT / ".env")
    key = os.environ.get("SARVAM_API_KEY")
    if not key:
        sys.exit("Set SARVAM_API_KEY first (see README).")
    client = SarvamAI(api_subscription_key=key)
    with path.open("rb") as f:
        job = client.doc_ai.extract(
            file=[f], schema=json.dumps(SCHEMA), language="en-IN", output_format="json"
        )
    print("Job started:", job.job_id)
    for _ in range(100):
        status = client.doc_ai.get_status(job.job_id).status
        if status in DONE:
            break
        time.sleep(3)
    else:
        sys.exit("Timed out waiting for the job.")
    if status in {"failed", "rejected"}:
        sys.exit(f"Job {status}.")
    return client.doc_ai.get_results(job.job_id).model_dump(mode="json")


def main() -> None:
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "samples" / "sample_ad.png"
    cache = ROOT / "outputs" / f"{path.name}.json"
    if cache.exists():
        print("Using saved result:", cache)
        data = json.loads(cache.read_text(encoding="utf-8"))
    else:
        data = extract(path)
        cache.parent.mkdir(exist_ok=True)
        cache.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(data.get("result") or {}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
