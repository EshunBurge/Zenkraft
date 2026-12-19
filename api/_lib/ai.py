"""Anthropic Messages API client: structured output through a forced tool call, schema validation,
repair round, retry with backoff, deadline awareness. Private keys never leave the server."""
import json
import os
import time
import urllib.error
import urllib.request

import jsonschema

from .http import ApiError

API_VERSION = "2023-06-01"
RETRY_STATUS = {408, 409, 429, 500, 502, 503, 504, 529}


def model(fast=False):
    if fast and os.environ.get("ZENKRAFT_FAST_MODEL"):
        return os.environ["ZENKRAFT_FAST_MODEL"]
    return os.environ.get("ZENKRAFT_MODEL", "claude-sonnet-5-5")


def configured():
    return bool(os.environ.get("ANTHROPIC_API_KEY"))


class Deadline:
    def __init__(self, seconds=None):
        self.end = time.time() + float(seconds or os.environ.get("ZENKRAFT_DEADLINE_SECONDS", 52))

    def left(self):
        return self.end - time.time()


def transport(payload, timeout):
    """One HTTPS call. Replaced in tests; everything above it (retries, validation) stays real."""
    key = os.environ.get("ANTHROPIC_API_KEY")
    base = os.environ.get("ANTHROPIC_BASE_URL", "https://api.anthropic.com").rstrip("/")
    req = urllib.request.Request(base + "/v1/messages", data=json.dumps(payload).encode(), method="POST",
                                 headers={"content-type": "application/json", "x-api-key": key, "anthropic-version": API_VERSION})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read())


def _post(payload, deadline, attempts=3):
    last = None
    for i in range(attempts):
        left = deadline.left()
        if left < 4:
            break
        try:
            return transport(payload, timeout=min(left - 1, 55))
        except urllib.error.HTTPError as e:
            detail = ""
            try:
                detail = json.loads(e.read()).get("error", {}).get("message", "")
            except Exception:
                pass
            if e.code in (401, 403):
                raise ApiError("ai_auth_failed", "The AI provider rejected the server's API key.", 502,
                               recovery="Check ANTHROPIC_API_KEY in the server environment.")
            if e.code == 400:
                raise ApiError("ai_bad_request", "The AI provider could not process this request. " + detail[:200], 502)
            if e.code not in RETRY_STATUS:
                raise ApiError("ai_error", f"The AI provider returned an error ({e.code}).", 502, retryable=True)
            last = e
            wait = float(e.headers.get("retry-after") or 0) if e.headers else 0
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            last, wait = e, 0
        time.sleep(min(max(wait, 1.5 ** i), max(0, deadline.left() - 5)))
    raise ApiError("ai_unavailable", "The AI service did not respond in time.", 503, retryable=True,
                   recovery="Wait a moment and try again. Your materials and progress are safe.")


def call_structured(*, system, user_blocks, tool_name, tool_description, schema, max_tokens=6000, temperature=0.3,
                    fast=False, validate=None, deadline=None, cache_user_prefix=0):
    """Returns the validated tool input (dict).

    validate(output) -> output may raise ValueError("...") listing semantic problems; one repair round is attempted.
    cache_user_prefix: number of leading user blocks to mark for prompt caching (reused study materials).
    """
    if not configured():
        raise ApiError("ai_not_configured", "The AI service is not configured on the server.", 503,
                       recovery="Add ANTHROPIC_API_KEY to the server environment (see docs/SETUP.md).")
    deadline = deadline or Deadline()
    blocks = [dict(b) for b in user_blocks]
    for b in blocks[:cache_user_prefix]:
        b["cache_control"] = {"type": "ephemeral"}
    messages = [{"role": "user", "content": blocks}]
    tool = {"name": tool_name, "description": tool_description, "input_schema": schema}
    problems = None
    for attempt in range(2):
        if problems:
            messages = [messages[0], {"role": "assistant", "content": [{"type": "text", "text": "(previous attempt)"}]},
                        {"role": "user", "content": [{"type": "text", "text": "Your previous output had these problems. Return a corrected complete result:\n- " + "\n- ".join(problems[:12])}]}]
        payload = {"model": model(fast), "max_tokens": max_tokens, "temperature": temperature,
                   "system": [{"type": "text", "text": system}], "messages": messages, "tools": [tool],
                   "tool_choice": {"type": "tool", "name": tool_name}}
        resp = _post(payload, deadline)
        if resp.get("stop_reason") == "max_tokens":
            raise ApiError("ai_truncated", "The AI's answer was cut off because it was too long.", 502, retryable=True,
                           recovery="Try a smaller request, such as fewer concepts at once.")
        out = next((b.get("input") for b in resp.get("content", []) if b.get("type") == "tool_use"), None)
        if not isinstance(out, dict):
            problems = ["No structured result was returned."]
            continue
        try:
            jsonschema.validate(out, schema)
            if validate:
                out = validate(out)
            return out
        except jsonschema.ValidationError as e:
            problems = ["Schema: " + e.message[:200] + " at " + "/".join(str(p) for p in e.absolute_path)]
        except ValueError as e:
            problems = [p for p in str(e).split("\n") if p.strip()]
        if deadline.left() < 12:
            break
    raise ApiError("ai_invalid_output", "The AI produced content that failed validation, so it was not used.", 502, retryable=True,
                   recovery="Try again. If it keeps happening, simplify the request.", extra={"details": (problems or [])[:6]})


def text_block(t):
    return {"type": "text", "text": t}


def call_text(*, system, user_blocks, max_tokens=4000, temperature=0.0, fast=True, deadline=None):
    """Plain-text completion (used for OCR/transcription of images and scanned PDFs)."""
    if not configured():
        raise ApiError("ai_not_configured", "The AI service is not configured on the server.", 503,
                       recovery="Add ANTHROPIC_API_KEY to the server environment (see docs/SETUP.md).")
    payload = {"model": model(fast), "max_tokens": max_tokens, "temperature": temperature,
               "system": [{"type": "text", "text": system}], "messages": [{"role": "user", "content": user_blocks}]}
    resp = _post(payload, deadline or Deadline())
    return "".join(b.get("text", "") for b in resp.get("content", []) if b.get("type") == "text").strip()
