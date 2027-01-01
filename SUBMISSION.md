# IRIS 5 Hackathon submission — SignMinutes (paste-ready)

Entrant: Juni Hendrawan, Indonesia, solo. Deadline Dec 31, 2026 11:59 PM ET
(= Jan 1, 2027 11:59 WIB). One entry, final once submitted — check every link
before pressing submit.

- **Project name:** SignMinutes
- **Short description:** Paste a link to a video of someone signing ASL and get
  timed English captions synced to the video, a searchable transcript, and
  SRT/VTT/notes downloads — powered by Sign-Speak IRIS 5.
- **What problem does it solve, and who is it for?** (under 1000 chars)
  Recorded signing is where Deaf people's words disappear: a signed class,
  meeting or video has no text to search, quote, caption or share, so the
  signer is excluded from the record of their own conversation. SignMinutes
  turns a public ASL video link into timed English captions anyone can read
  along with, search, download as SRT/VTT, keep as meeting or class notes, or
  hear read aloud. It is for Deaf and hard-of-hearing people, students, teams
  and creators everywhere who record signing and need it in text.
- **Which parts are new?** All of it, built during the Submission Period:
  the product, the single-file Node.js server, the accessible caption UI, the
  IRIS 5 translation-job adapter with polling, caption sync, transcript
  search, SRT/VTT/notes export, speech read-back, and the labelled demo mode.
- **Working prototype:** https://junnn26.github.io/signminutes/ (static demo
  with labelled sample captions, free through Jan 5, 2027) plus install steps
  in README (`SIGN_SPEAK_API_KEY=... node server.js`) and one-click free
  deploy of the live Node server (Render blueprint / Vercel import, key set
  as the `SIGN_SPEAK_API_KEY` hosting environment variable).
- **Demo video:** <YouTube/Vimeo unlisted link, 3 minutes or less — fill after upload>
- **How is Sign-Speak's technology integrated?** (under 1000 chars)
  The server calls POST /v1/sign/translations with model iris.5.glance
  (selectable: glimpse/glance/view/gaze), input.url set to the pasted video,
  sign_language "ase", language "en", then polls the background job and
  normalizes the timed segments into synced captions, SRT/VTT and notes.
  "Listen to captions" calls POST /v1/audio/speech. The API key stays in the
  server environment and is never exposed to the browser; without a key the
  app runs a clearly labelled demo mode instead of faking results.
- **Technical verification:** Public repository
  https://github.com/JUNNN26/signminutes with the full source (one file, zero
  dependencies) and README install steps; API usage on the entrant account
  matches the demo.
- **Product feedback:** The v1 shape (one endpoint, 202 + poll, timed segments)
  was easy to build against. Clearer docs for the exact polling response shape
  and a public sample ASL clip for testing would help first-time builders.
