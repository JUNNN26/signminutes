# SignMinutes

ASL video in, timed English captions + searchable transcript + SRT/VTT/notes out.
Built for the Sign-Speak IRIS 5 Hackathon (deadline Dec 31, 2026, 11:59 PM ET).

Recorded signing is where Deaf people's words get lost: a signed class, meeting
or video has no text to search, quote or share. SignMinutes fixes that one step
for anyone, anywhere: paste a public video link, get English captions synced to
the video, download them, keep them as notes, or listen to them read aloud.

## Live demo

- Static demo (labelled sample captions, no server): https://junnn26.github.io/signminutes/
- Repository: https://github.com/JUNNN26/signminutes

## Deploy the live API version (free)

The Node server is the live version. It needs one environment variable,
`SIGN_SPEAK_API_KEY`, set in the hosting dashboard (never in this repo).

- Render (free web service, blueprint in `render.yaml`):
  https://render.com/deploy?repo=https://github.com/JUNNN26/signminutes
  Sign in with GitHub, paste the key when Render asks for
  `SIGN_SPEAK_API_KEY`, then Apply. Health check: `/health`.
- Vercel (Hobby): import this repository at https://vercel.com/new
  (Vercel detects `server.js`), add environment variable
  `SIGN_SPEAK_API_KEY` in Project Settings → Environment Variables, deploy.
  Note: long translation jobs poll for minutes, so Render is the safer host
  for long clips; use `iris.5.glimpse` for short ones on Vercel.

Without the key the server still runs in clearly labelled demo mode;
`/health` reports `liveApiConfigured:false` until the key is set.

## Run it (judges)

No dependencies. Node.js 18+ only.

```bash
SIGN_SPEAK_API_KEY=your_key node server.js   # http://localhost:8080
```

Without a key it still runs, in a clearly labelled demo mode with sample
captions, so the interface can be explored. Live translation needs the key.

## How Sign-Speak is integrated

- `POST https://api.sign-speak.com/v1/sign/translations` with
  `{"model":"iris.5.glance","input":{"url":...},"sign_language":"ase","language":"en"}`
  (model selectable: glimpse / glance / view / gaze). The 202 background job is
  polled until timed segments return; segment shapes are normalized defensively.
- `POST /v1/audio/speech` powers "Listen to captions".
- The API key is read only from the server environment and never sent to the
  browser. Video URLs are validated (public http/https only, no private or
  localhost addresses), request bodies are size-capped, and API calls are
  rate-limited per IP.

## What is new

Everything: product, single-file Node server, accessible UI (large captions,
keyboard-seekable transcript, aria-live status), IRIS 5 job adapter, caption
sync, search, SRT/VTT/notes export, speech read-back, demo fallback.

## Files

- `server.js` — the whole app (server + inline page).
- `index.html` + `health` — static GitHub Pages demo copy (sample captions).
- `render.yaml`, `package.json` — free deploy config (Render / Vercel).
- `SUBMISSION.md` — hackathon form answers, ready to paste.
