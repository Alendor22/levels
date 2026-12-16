# Levels BAE App

Mobile-first Focus Audio Engine with original experimental binaural presets 1–35, Web Audio synthesis, guided narration, session timers, local analytics, and optional Supabase email authentication and cloud history sync. Not affiliated with or endorsed by Hemi-Sync.

## Develop

Use Node.js 22 or later and Python 3 for the local static server.

```bash
npm ci
npm test
npm run dev
```

Open http://localhost:8080. The dev command builds once before serving. Run `npm run build` again after changing TypeScript sources.

## TypeScript sources

- `src/client/app.ts` contains the browser player and session history.
- `src/client/studio.ts` and `src/client/narration-scripts.ts` contain the narration studio and scripts.
- `src/client/sw.ts` is the service worker.
- `skills/audio/engine.ts` and `skills/orchestrator/orchestrator.ts` contain shared presets and recommendations.
- `api/` contains the Vercel functions and their shared helpers.
- `tests/` contains TypeScript tests.

`npm run typecheck` checks the API, browser, and worker configurations. `npm run build` emits browser modules to `public/build` and the service worker to `public/sw.js`. These generated files are ignored by Git. `npm test` builds and runs the automated tests.

## Deploy to Vercel

Import this repository with framework **Other**, root **./**, build command `npm run build`, and output directory **public**. The checked-in Vercel configuration supplies the build and output settings. The public player needs no environment variables for tone playback. After deploying over HTTPS, open the site in iPhone Safari and choose **Share → Add to Home Screen**.

## Optional Supabase

Use a fresh Supabase project, run `supabase/supabase_setup.sql` in its SQL editor, enable email authentication, and enter the project URL and **public anon key** in the app. Never use the service role key in the browser. If reusing a database with old anonymous policies, review and remove them first. Local session history is scoped to guest or signed-in user. Manual cloud push and pull merge records; audio is not uploaded. Session tokens expire and need refresh.

## Limitations

Use stereo headphones at low volume, never when driving. Focus names and frequencies are experimental presets and have no clinically proven entrainment claims. Narration playback is available for administrator testing. Audio export is currently disabled. Background playback requires device testing on iOS Safari.
