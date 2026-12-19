# Zenkraft

A calm, adaptive tutor for people who freeze up when they are tested. Tell it what you want to learn, add your own notes, packets, slides, screenshots, web pages or videos,
and it builds an editable plan, teaches each idea before it asks anything, and adapts what comes next to how you are actually doing. No timers, streaks, leaderboards or penalties.

Live static site: https://eshunburge.github.io/Zenkraft/ (needs an API deployment to build plans; see [docs/SETUP.md](docs/SETUP.md)).

## How it works
- **Materials in, real text out.** PDF, Word, PowerPoint, text, images (OCR), web pages, YouTube transcripts, and audio/video (transcription). If something cannot be read, the app says why and offers a way forward. It never pretends a file was analysed.
- **Plan.** A model reads the extracted text and proposes units, lessons and concepts with prerequisites and citations (page, slide or timestamp). You can rename, reorder, remove and extend.
- **Teach, then practise.** Idea, interactive explanation, worked example, guided practice, independent practice, review. Every section can be skipped.
- **Adaptive engine (`js/adaptive/`, no AI inside).** A per-concept learner model chooses the next activity; the model only writes content. Slow answers are never penalised. See [docs/ALGORITHM.md](docs/ALGORITHM.md).
- **Tutor.** A side panel that knows the current objective, question, your earlier answers and which explanations you have already seen. It does not give away an answer you are still working on.
- **Progress.** A cairn of balancing stones. Earned stones stay.
- **Accessibility.** Text size, reduced motion, high contrast, keyboard navigation, screen-reader labels, focus mode, optional reset space, mascot can be turned off.

## Layout
`index.html`, `js/`, `css/`, `vendor/` (KaTeX, fonts, icons, Firebase bundle, all vendored; no build step) · `api/` (Vercel Python functions) · `firestore.rules`, `storage.rules` · `tests/` · `docs/`

## Status: what is verified and what is not
**Verified by automated tests (all run in this repository)**
- Python API: request validation, auth, rate limits, retry and repair logic, answer-leak guard, math answer recomputation, source-quote checking, extraction of real PDF/DOCX/PPTX files, real Tesseract OCR, URL extraction (including SSRF blocking), Whisper-compatible transcription against a local stub server. (`tests/py`, 53 tests)
- Adaptive engine: different response patterns produce different paths, prerequisite detours, assistance fading, determinism, persistence round trip, monotonic stones, no time signal. (`tests/js`, 22 tests)
- Browser, end to end, with a stand-in model: AP Calculus PDF to lesson, chemistry screenshot through OCR, history article by URL, two students diverging, account to partial lesson to sign back in at the same question, invalid uploads, unreachable URL, network failure, server error, missing API key, empty states, every practice control, tutor context and persistence, focus, reset space, pause with an unfinished answer, accessibility settings, phone and tablet layouts. (`tests/e2e`)
- Firestore and Storage security rules in the Firebase emulators: owner-only access, no cross-user reads or writes, signed-out access denied, size limit. (`tests/rules`)

**Not verified: needs your credentials or live services**
- Output quality of a real model (lesson accuracy, question quality, tutor tone). The server cross-checks numeric and math answers and drops unsupported source quotes, but nobody has read real lessons from this build yet. Please try a real subject and read the lessons critically.
- Live Firebase sign-in (email/password, Google, password reset), against a real project. Only the on-device account path and the rules were exercised.
- Real YouTube transcripts and real Whisper transcription (tested against a fake client and a local stub), and model-vision OCR (Tesseract was tested for real).
- The adaptive parameters are reasoned defaults, not fitted to real learners.
- Per-instance rate limits reset when a serverless instance is recycled; use a shared store if you need hard limits.
