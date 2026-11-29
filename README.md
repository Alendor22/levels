# Levels BAE App

Mobile-first Focus Audio Engine. Original binaural presets 1–35, Web Audio synthesis, guided browser narration, session timers, local analytics, and optional Supabase email authentication and cloud history sync. Not affiliated with or endorsed by Hemi-Sync.

## Develop
```bash
npm test
npm run dev
```
Open http://localhost:8080.

## Deploy to Vercel
Import this repository. Framework: **Other**, root: **./**, output directory: **public**, no build command required. Public static site needs no environment variables to play audio. After production HTTPS deployment, open in iPhone Safari and use **Share → Add to Home Screen**.

## Optional Supabase
Use a fresh Supabase project, run `supabase/supabase_setup.sql` in its SQL editor, enable email authentication, and enter project URL and **public anon key** in the app. Never use the service role key in the browser. If reusing a database with old anonymous policies, review and remove them first. Local session history is scoped to guest or signed-in user. Manual cloud push/pull merges records; audio is not uploaded. Session tokens expire and need refresh.

## Limitations
Use stereo headphones at low volume, never when driving. Focus names and frequencies are original experimental presets rather than official Hemi-Sync protocols or clinically proven entrainment. Recording depends on browser MediaRecorder support; narration is audible but not included in the exported audio. Background playback and audio export on iOS Safari require device testing. `npm test` performs syntax checks, not device or integration testing.
