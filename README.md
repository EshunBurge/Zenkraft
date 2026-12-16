# Zenkraft

Calm, pressure-free AI learning. Learners say what they want to learn; Zenkraft shapes an adaptive plan and keeps it gentle.

## What's in the prototype

| Brief requirement | How it works here |
|---|---|
| No timers / streaks / penalties / leaderboards | None exist. Progress is a small "garden" that only grows (`engine.js`: growth never decreases). |
| Auto-adjusting difficulty, secretly scaled down | `Session.effectiveLevel()` lowers the served level after misses or "not sure" answers. The learner never sees a level. |
| Small chunks | Tiny (3), Small (5), Medium (8) questions per sitting, with "Rest here" at any time. |
| Instant feedback, subtle incorrect notice | Warm sand tone (never red), "Not quite yet. Here's the idea." and the explanation is always shown. |
| "I'm not sure yet" | Counts as a gentle signal, never as wrong. |
| Meditative character | A breathing orb, plus a "Take a breath" pause overlay. |
| Materials | Pasted notes, text files and links (links are read server-side by the API). |
| Storage | `localStorage` by default. Firebase (anonymous auth + Firestore) switches on if you create `firebase-config.js` (see below). |

## Run it

Static preview (no AI; sample plan and plans built from pasted notes):

    python3 -m http.server 8000     # then open http://localhost:8000

Full version with the AI plan builder:

    npm i -g vercel
    vercel env add ANTHROPIC_API_KEY
    vercel dev

## Firebase (optional)

Create `firebase-config.js` and add `<script src="firebase-config.js"></script>` before `storage.js`:

    window.ZENKRAFT_FIREBASE = { apiKey: "...", authDomain: "...", projectId: "...", appId: "..." };

Enable Anonymous sign-in, then use rules so each learner only reads their own document:

    match /learners/{uid} { allow read, write: if request.auth != null && request.auth.uid == uid; }

The Firebase path is written but has not been exercised against a live project.

## Notes

- `api/plan.py` blocks private/local addresses and redirects when reading links, caps input sizes, and treats all learner text as data.
- Learner text is always HTML-escaped before rendering.
- Not yet built: accounts beyond anonymous sign-in, video transcript import, spaced revisit across days.
