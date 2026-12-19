# Zenkraft setup

Zenkraft is a static front end (`index.html`, `js/`, `css/`, no build step) plus Python serverless functions (`api/`).
Everything that needs a secret runs on the server. The browser only ever holds the public Firebase web config.

## What you must provide (checklist)

| Needed for | Variable / file | Where it goes |
|---|---|---|
| Every AI feature (plans, lessons, practice, tutor, free-response checking) | `ANTHROPIC_API_KEY` | Vercel env var |
| Knowing who is calling the API | `FIREBASE_WEB_API_KEY` | Vercel env var |
| Sign-in and cloud storage of learner data | Firebase web config | `config.js` (public values) |
| Audio and video transcription (optional) | `OPENAI_API_KEY`, or `STT_API_KEY` + `STT_BASE_URL` + `STT_MODEL` | Vercel env var |
| Static site on a different origin than the API (optional) | `ALLOWED_ORIGINS` and `apiBase` | Vercel env var and `config.js` |

Without `ANTHROPIC_API_KEY` the app still runs, says so in a banner, and refuses to generate anything. It never substitutes sample content.
Without Firebase configured, accounts and data live in the browser on that device only (IndexedDB), and the server cannot verify those users, so
**AI features need Firebase configured on any real deployment**. (`ZENKRAFT_AUTH_MODE=dev` lets local accounts call the API, and is for local development only.)

## 1. Firebase

1. Create a project at https://console.firebase.google.com.
2. **Authentication > Sign-in method**: enable *Email/Password* and *Google* (and *Anonymous* if you want server-verified guests; otherwise guests are on-device).
   Under *Settings > Authorized domains* add your Vercel domain and, if used, `eshunburge.github.io`.
3. **Firestore Database**: create in production mode. **Storage**: create a bucket.
4. **Project settings > General > Your apps > Web app**: copy the config into `config.js` as `firebase: { apiKey, authDomain, projectId, storageBucket, appId }`.
   The `apiKey` there is also your `FIREBASE_WEB_API_KEY`.
5. Deploy the rules in this repo (they restrict every document and file to its owner):
   ```
   npm i -g firebase-tools && firebase login
   firebase deploy --only firestore:rules,storage --project <your-project-id>
   ```
   (`firebase.json` already points at `firestore.rules` and `storage.rules`.)
6. Password reset uses Firebase's built-in email; customise the template under *Authentication > Templates*.

## 2. Vercel (recommended: one deployment serves site and API)

1. Import the GitHub repo into Vercel (framework preset: *Other*, no build command, no output directory).
2. Add the environment variables from `.env.example` (at least `ANTHROPIC_API_KEY` and `FIREBASE_WEB_API_KEY`). Do **not** set `ZENKRAFT_AUTH_MODE`.
3. Deploy. `vercel.json` sets a 60 s limit for each function and security headers.
4. Open `/api/health` on the deployment. It reports `ai.configured`, `auth.configured` and which extractors are available, and never returns a secret.

### Content-Security-Policy
`vercel.json` ships the CSP as **Report-Only** so a missing origin cannot break sign-in. After you have browsed the deployed app with the console open and seen no violations,
rename the header key `Content-Security-Policy-Report-Only` to `Content-Security-Policy`.

## 3. Keeping GitHub Pages as the front end (split deployment)

GitHub Pages cannot run Python: any POST to it returns 405. That is why the original site's `fetch("/api/plan")` failed there.
If you want to keep `https://eshunburge.github.io/Zenkraft/`:

1. Deploy to Vercel as above (this hosts the API).
2. On Vercel set `ALLOWED_ORIGINS=https://eshunburge.github.io`.
3. In `config.js` (the copy that Pages serves) set `apiBase: "https://<your-project>.vercel.app"`.
4. Add `eshunburge.github.io` to Firebase *Authorized domains*.

The app detects a static host with no API and shows a plain banner instead of failing silently.

## 4. Running locally

```
pip install -r requirements.txt
cp .env.example .env          # fill in ANTHROPIC_API_KEY; for local sign-in without Firebase also set ZENKRAFT_AUTH_MODE=dev
python3 tools/dev_server.py 8000
```
Open http://localhost:8000. Image OCR can use the model (default when a key is present) or Tesseract (`OCR_PROVIDER=tesseract`, needs the `tesseract` binary).

## 5. Tests

```
pip install -r requirements.txt pytest reportlab pillow playwright && playwright install chromium
python3 -m pytest tests/py                   # API and extraction tests
python3 -m pytest tests/e2e                  # browser tests (starts its own server; run separately from tests/py)
node --test tests/js/*.test.mjs               # adaptive engine and answer-checking tests
cd tests/rules && npm i && npm test           # Firestore and Storage rules, in the Firebase emulators (needs Java)
```
`tests/e2e` replaces the language model with `tests/e2e/fake_model.py`. It proves the mechanics (upload, extraction, plan, lessons, adaptive paths,
persistence, every control) but says nothing about the quality of real model output. See the README for what is and is not verified.

## Troubleshooting
- **Banner: "no AI key yet"**: `ANTHROPIC_API_KEY` is missing on the server. Check `/api/health`.
- **"Sign in" loops or the API answers `sign_in_required`**: Firebase is not configured in `config.js`, or `FIREBASE_WEB_API_KEY` is missing/wrong on the server.
- **CORS errors from GitHub Pages**: `ALLOWED_ORIGINS` must contain the exact origin (scheme and host, no path, no trailing slash).
- **Scanned PDF or image text unreadable**: with no Anthropic key, only Tesseract is available for images, and scanned PDFs are refused with an explanation.
- **YouTube transcript unavailable**: some videos disable transcripts. The app says so and suggests pasting the transcript or uploading the audio.
