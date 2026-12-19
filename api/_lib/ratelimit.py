"""Best-effort per-learner limits. Serverless instances do not share memory, so treat this as a safety net,
not a quota system. For hard quotas put Upstash/Redis or a Firestore counter behind it (see docs/SETUP.md)."""
import os
import time

from .http import ApiError

def limits():  # bucket -> (requests, window seconds); read per call so configuration changes apply immediately
    return {"ai": (int(os.environ.get("RATE_AI_PER_HOUR", 120)), 3600),
            "extract": (int(os.environ.get("RATE_EXTRACT_PER_HOUR", 60)), 3600)}


_hits = {}


def check(uid, bucket):
    table = limits()
    limit, window = table.get(bucket, table["ai"])
    now, key = time.time(), (uid, bucket)
    hits = [t for t in _hits.get(key, []) if now - t < window]
    if len(hits) >= limit:
        _hits[key] = hits
        raise ApiError("rate_limited", "That's a lot of requests in a short time. Please wait a few minutes.", 429, retryable=True,
                       extra={"retryAfterSeconds": int(window - (now - hits[0]))})
    hits.append(now)
    _hits[key] = hits
    if len(_hits) > 5000:
        _hits.clear()
