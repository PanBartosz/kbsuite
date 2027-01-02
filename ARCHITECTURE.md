# KB Suite — Architecture

This is a living document. Update it whenever you change data flow, storage, routes, shared components, or cross-cutting behavior.

## Purpose

KB Suite is a SvelteKit app for planning workouts, running timed sessions (with optional audio/TTS/metronome), counting reps via camera-based pose detection, and logging/reviewing completed sessions (including optional HR file attachment and “AI insights”).

## Tech Stack

- SvelteKit 3, Svelte 5, Vite 8 and TypeScript 6. The Kit plugin options and import aliases live in `vite.config.ts`. Use Node 22.17 or newer. CI and the container use Node 24.
- `npm run check` syncs Kit, type-checks the service worker separately and runs Svelte diagnostics for the app. CI fails on new warnings.
- Components use Svelte 5 runes, snippets and typed callback props. Timer and planner editors share the edit payloads in `src/lib/timer/lib/editorTypes.ts`. Data passed to the timer worker or Chart.js stays outside deep reactive proxies.
- Backend: SvelteKit server routes (`src/routes/api/**`) using `better-sqlite3` (SQLite file database).
- Data formats:
  - Workout plans are YAML (parsed with `yaml`) and also stored as JSON (`plan_json`) for convenience.
  - `src/lib/server/hr.ts` reads FIT with `fit-file-parser`, extracts time and heart rate from TCX trackpoints, and supports ZIP via `adm-zip`. Full-resolution samples and previews use the same downsampling helper in `src/lib/hr/samples.ts`.
- Home charts use Chart.js. Interval views load the ECharts line, annotation, zoom and canvas modules through `src/lib/hr/echarts.ts` on demand.
- AI (client-side):
  - Chat Completions for insights/workout generation (browser fetch to OpenAI).
  - OpenAI TTS (used by the timer) via client fetch.
- The browser runs MoveNet from `@tensorflow-models/pose-detection` using the TensorFlow.js core and converter packages.
- PWA: service worker caching of build + static assets.

## High-Level Module Map

Routes (UI):

- `/` (`src/routes/+page.svelte`): dashboard “home” + quick entry points.
- `/wod` (`src/routes/wod` and `src/lib/wod/ui/Builder.svelte`) builds, adjusts and reopens WODs. A query change remounts the builder to isolate a plan, library template or history item from the current draft.
- `/plan` (`src/routes/plan/+page.svelte`): planner/calendar for `planned_workouts`, YAML editing, duplicating, and sharing.
- `/timer` (`src/routes/timer/+page.svelte`): timer-only session runner (work/rest phases, audio cues, TTS announcements, metronome).
- `/counter` (`src/routes/counter/+page.svelte`): rep-counter-only (camera + pose overlay + rep counting).
- `/big-picture` (`src/routes/big-picture/+page.svelte`): combined timer + rep counter; timer drives rep-counter directives per phase.
- `/workouts` (`src/routes/workouts/+page.svelte`): workout library (user workouts + seeded templates) and “start in timer”.
- `/history` (`src/routes/history/+page.svelte`): completed workouts list/calendar, editing, comparisons, HR attachment, exports/sharing, AI insights.
- `/auth` (`src/routes/auth/+page.svelte`): username/password register/login to enable sharing.

API (server):

- Session: `GET /api/session` (ensures a session cookie and returns user identity).
- Settings: `GET/PUT /api/settings` (server-stored settings excluding local-only API key).
- `GET/PUT /api/wod-profile` reads and validates the current user’s profile and revision. Stale writes return 409.
- Planned workouts: `GET/POST /api/planned-workouts`, `GET/PUT/DELETE /api/planned-workouts/[id]`.
- Sharing planned workouts: `POST /api/planned-workouts/[id]/share`, `GET /api/shared-workouts`, `PATCH /api/shared-workouts/[id]`.
- Workouts library: `GET/POST /api/workouts`, `GET/DELETE /api/workouts/[id]`.
- Completed workouts: `GET/POST /api/completed-workouts`, `GET/PUT/DELETE /api/completed-workouts/[id]`.
- Similarity search: `GET /api/completed-workouts/[id]/similar`.
- HR files: `GET/POST/DELETE /api/completed-workouts/[id]/hr`.
- Auth: `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`.
- API tokens: `GET/POST /api/api-tokens`, `DELETE /api/api-tokens/[id]`.

External API (server):

- V1 base path: `/api/v1/**`.
- Account data requires `Authorization: Bearer <token>`. The three discovery routes are public.
- Tokens are generated per registered user from `/auth` and stored hashed in `api_tokens`.
- Identity: generated tokens operate as the user who created them; revoked tokens stop working immediately.
- Optional fallback: `KB_SUITE_API_TOKEN` with `KB_SUITE_API_USERNAME` or `KB_SUITE_API_USER_ID` is still supported for deployments that want a single configured token.
- `GET /api/v1` lists operations. `GET /api/v1/openapi.json` and `GET /api/v1/openapi` serve the OpenAPI contract. Both documents use the [operation list](src/lib/server/v1/registry.ts).
- The [v1 handlers](src/lib/server/v1/) provide identity, preferences, WOD profiles, generation, editing, library, planned and completed workouts, invitations, programs, HR files and saved analyses. See the [API guide](docs/api.md).
- The editor and server share the WOD engine, training history projection and final validation. API previews carry the context used to generate them. Saving a preview checks this context inside the same SQLite transaction that stores the selected YAML and the optional retry result.
- Single-resource reads return an ETag for conditional edits. Errors contain `error`, `code`, `request_id` and optional field details. Server-side preferences exclude local provider keys.
- Browser/UI routes under `/api/**` continue using the `kb_session` cookie and are intentionally separate from `/api/v1/**`.

Shared UI/state:

- Settings modal: `src/lib/components/SettingsModal.svelte` + `src/lib/stores/settings.ts`
- Planner share modal: `src/lib/components/SharePlanModal.svelte`
- Workout summary modal: `src/lib/stats/WorkoutSummaryModal.svelte` + `src/lib/stats/summaryStore.ts`
- Sharing state: `src/lib/stores/shares.ts`

## Runtime Model (Client/Server)

- Most UI is client-rendered; several routes explicitly disable SSR (`export const ssr = false`) because they rely on browser-only APIs (camera, TFJS, AudioContext, Web Workers, clipboard, etc.).
- The backend is “API only”: SvelteKit server routes read/write SQLite and the `data/` directory.
- A session cookie (`kb_session`) is the primary identity mechanism. If absent/expired, the server creates an anonymous user and session automatically.

## Persistence

### SQLite database

Location:

- `data/kb_suite.db` (created at runtime; directory is created if missing).
- In Docker, `docker-compose.yml` mounts a volume to `/app/data` to persist the DB and HR files.

Initialization and migrations:

- `src/lib/server/db.ts` opens the DB, enables foreign keys, creates tables if missing, and performs lightweight column/table migrations.
- Template workouts are seeded into the `workouts` table from `src/lib/timer/library/*` YAML sources.

Core tables (simplified):

- `users`: anonymous + registered accounts (`username`, salted password hash, `is_anonymous`).
- `sessions`: session tokens with expiry.
- `settings`: per-user JSON blob (server-synced; API key remains local-only).
- `workouts`: user workouts + seeded templates (`is_template`), stores YAML + `plan_json`.
- `planned_workouts`: scheduled sessions for a date/time, stores YAML + `plan_json`, `notes`, `tags`.
- `completed_workouts`: completed session metadata (title, timestamps, duration, notes, rpe, tags).
- `completed_sets` holds per-workout rows with phase index, position, labels, reps, weight, duration, type, RPE and auto-filled flag. The additive `prescription_json` column keeps a versioned WOD’s structured target separate from the result.
- `completed_wods` stores a session’s optional YAML snapshot by completed workout ID. Deleting its parent cascades to it. Only the owner can fetch the snapshot through the browser API.
- `wod_profiles` stores one validated configuration per user with an optimistic revision. The application stores no biometric data or external key in these profiles.
- `shared_workout_invites`: planned workouts shared between users; accepting clones into `planned_workouts`.

### Filesystem storage (HR attachments)

- HR files are stored under `data/hr/<completed_workout_id>/`.
- Upload supports `.fit`, `.tcx`, or `.zip` containing a single `.fit`/`.tcx`.
- A parsed `summary.json` is cached next to the upload for quick reads.

## Settings and Theming

- `src/lib/stores/settings.ts` is the canonical client store.
  - Persists to `localStorage` (theme, timer/counter settings, local-only OpenAI API key, and insights prompt).
  - Syncs non-secret settings to `PUT /api/settings` (API key is intentionally not sent).
  - The root layout starts `GET /api/settings` on mount, after the session cookie is set. On the client-only Timer, Big Picture and Counter routes, loading settings at module import time would race the layout data and could create two guest accounts on a first visit. The local theme and settings remain available immediately.
- The six palettes live in `src/app.css`. The head script in `src/app.html` reads the saved local theme before hydration. The settings dialog previews a draft palette locally and applies it to the document on save.

## WOD builder

1. The root layout sets the session cookie before the first parallel reads and exposes `sessionUserId` to the browser. The page response uses `private, no-store`. `client.ts` fetches the profile and a restricted training view via `?training=1`. Completed history covers at most 1,000 sessions through the selected day, ignores future results, and contains only work rows. Calendar hints cover adjacent dates. Neither endpoint includes HR attachments or notes. The account ID guards navigation between sessions. Explicit edits to a plan include its last known modification time.
2. `model.ts` and `profile.ts` use Valibot to check the profile, catalog, progression and sheet. `movements.json`, `formats.json` and `presets.json` supply defaults. Profiles can replace these rules through YAML. The editor keeps individual working loads and name mappings separate from shared exercise definitions.
3. `history.ts` resolves exact movement IDs and normalized labels. Ambiguous names only contribute common patterns. A session contributes at most one median per lift and measure. The cross-session median weights recency and source. New WOD loads are already scaled. The model tracks them separately from an unscaled reference. Explicit RPE and logged work drive progression, at most once per calendar day. Nearby plans influence overlap only.
4. `prescribe.ts` combines progression, readiness, scale and feedback. The per-editor analysis cache keys on profile, history and date. `generate.ts` ranks feasible blocks for each goal, respecting equipment, focus, locks and the actual time limit. Its bounded search retains up to 16 distinct partial schedules plus the shortest feasible one. A deterministic seed breaks ties and drives variations. The engine does not call an external model.
5. `edit.ts` handles one-block regeneration, substitution, scaling and reopening. `adapt.ts` previews a recipient’s weights, targets and compatible movement swaps while preserving the original interval structure. `plan.ts` expands sides, time ladders, rep steps and circuits. It checks the sheet duration against the actual timer totals. The generated plan also passes the shared Ajv validator before publication. `portable.ts` embeds only necessary custom definitions. Reopening checks a round trip, so a hand-edited session outside the builder’s representation can still run through YAML without losing fields.
6. `import.ts` previews an uploaded or pasted document locally. It checks timer totals and the builder round trip. Custom timer plans have a direct launch path. `?imported=` points to an opaque ID for the last imported file in a separate tab-local slot, scoped to the current account. Tab-local drafts are keyed by user and date. The profile revision and today’s date scope draft reuse. The server sends a digest of the training view in `X-Training-Revision`. Corrections to work results regenerate the suggestion on re-entry, with one Undo for a compatible previous draft. Changes to private notes alone do not change the digest. `sessionPlan.ts` stages a single unsaved YAML source and optional planner ID for a one-off launch via `?wod=`. Saved launches use `?planned=` or `?workout=`. Starting a modified plan for its current date can still link its result without updating the plan.
7. `TrainingWeek.svelte` links the dashboard to planner dates, the generator and completed work. History’s **Open as WOD** reads the session snapshot. **Build next WOD** loads fresh feedback. WOD generation leaves program runs and their progression rules untouched.

See [usage](docs/wod.md) and [training rationale](docs/wod-methodology.md).

## Workout Plan Format (YAML → Timeline)

Primary representation:

- YAML editor content is parsed with `yaml` and normalized into a `plan` object with:
  - `title`, optional `description`
  - optional `preStartSeconds`/`preStartLabel`
  - `rounds[]`, each with `label`, `repetitions`, `restAfterSeconds`, and `sets[]`
  - `sets[]` include `workSeconds`, `restSeconds`, `transitionSeconds`, `repetitions`, optional `targetRpm`, and optional announcement blocks
  - rep-counter directives in plan/set metadata (`defaultRepCounterMode`, `enableRepCounter`, `enableModeChanging`, and per-set overrides).

Home, Planner and Timer share `workoutPlan.ts` and `workoutTargets.ts`. An optional `wod.version` of 1 enables the additional contract. `weight` is the combined load in kg and `bells` records the implement count. `plannedReps` and `targetRpm` describe the executable target after whole-rep and side balancing. `requestedRpm` retains the input. Continuous one-arm intervals and unilateral timed mobility work signal the side change halfway through the window using the unrounded clock. Rep splits in EMOMs remain rep-based. Mixed circuits and complexes use one timed set with ordered `tasks` and manual scoring.

Timeline:

- `src/lib/timer/lib/timeline.js` converts the plan into a flattened list of phases:
  - `prep`, `work`, `rest`, `transition`, `roundRest`, `roundTransition`
  - Each phase includes `duration`/`durationSeconds`, labels, indices, and metadata for display and rep-counter behavior.
- `src/lib/timer/lib/planTotals.ts` computes duration and work totals from rounds and sets without expanding repeated phases. Timeline generation and totals share repetition and transition rules.

Validation/editor experience:

- The YAML editor and Markdown notes load `src/lib/editor/monaco.ts` on demand. They share the editor worker, syntax modules and optional Vim bindings.
- `src/lib/timer/lib/validateWorkout.ts` compiles the Ajv schema once for the editor and timer. The source of truth is still `src/lib/timer/config/workout-schema.json`.

## Timer Architecture

- Main UI: `src/lib/timer/TimerApp.svelte`
  - Owns the active plan, timeline, preview parser, and session state (running/paused/stopped/completed).
  - Exposes imperative methods (`start`, `pause`, `resume`, `stop`) and calls `onStart`, `onPause`, `onResume`, `onStop` and `onPhaseChange` directly.
  - Integrates:
    - Audio cues/metronome (`src/lib/timer/lib/audio.js`)
    - Announcement scheduling (`src/lib/timer/lib/ttsScheduler.js`)
    - OpenAI TTS (`src/lib/timer/lib/openaiTts.js`)
    - Workout summary logging (`src/lib/stats/summaryStore.ts`)
- Timing:
  - High precision ticking is handled by a Web Worker: `src/lib/timer/workers/timerWorker.js`.
  - The active session in `sessionStorage` keeps the clock snapshot, phase index, rep count and summary draft. Pause and resume update the checkpoint immediately. An older worker tick cannot overwrite a change of state while a page unloads.
  - The worker receives the timeline and emits `started`, `phaseStarted`, `tick`, `paused`, `resumed`, `completed`, `stopped`.

## Rep Counter Architecture

- Main UI: `src/lib/counter/CounterApp.svelte` + `src/lib/counter/components/PoseSession.svelte`.
- State: `src/lib/counter/stores/session.ts` stores run state, rep count, pose stats, and selected mode.
- Core logic: `src/lib/counter/pose/*` (repCounter, tracking, calibration, gestures).
- `src/lib/counter/pose/pose.worker.ts` loads the versioned MoveNet Lightning graph and weights from `static/models` once per worker. It tries WebGPU, WebGL and WASM, starting with the previous backend on resume. It warms each candidate, then measures two inferences. A result within 35 ms leaves room in the 50 ms frame budget. Slower backends are compared with the remaining options.
- `exercises/settings.ts` supplies the calibration defaults for Settings, live sessions and recording checks. The main thread shares one keypoint index across measurement, gestures and drawing. Recalibration keeps the count.
- `repCounter.ts` uses sample timestamps for smoothing, minimum intervals and resetting after a low position. Swing requires a supported rise and a standing pose. Each lockout requires an upright hip angle, so the free arm in a backswing is excluded. A small release margin at the height threshold reduces flicker. Two agreeing wrists can sustain a hold through up to 110 ms of noisy tracking. They cannot start or confirm a rep on weak evidence alone. A T-pose requires separated wrists.
- In Lockout mode, `overhead.ts` can confirm a held overhead object when the wrists coincide in profile. The worker compares a small region to a recent hands-down image, rejecting large background changes. It shares a single count and release with wrist detection. The image stays in worker memory and is discarded on reset. See [recording checks and limitations](docs/detector.md).
- `PoseClient` owns one frame slot through capture and inference; the protocol carries frame ID, capture timestamp and session/phase generation. Late responses cannot update another phase. Backend selection includes detector warm-up and fallback.
- `PoseSession` requests 640×480 video at up to 30 FPS, transfers proportionally resized frames (640-pixel long edge), and retains the existing 20/10 FPS inference ceilings. The scheduler carries the remaining frame interval across callbacks, with an animation-frame fallback.
- Pause, hidden documents and inactive phase directives suspend inference. Stop, natural completion and route teardown release camera, worker and voice buffers. Observation gaps preserve counts but require motion to rearm.
- Mobile Big Picture uses `mobile-workout.css` and shared TimerDisplay stats/controls, retaining a single mounted camera across rotation/fullscreen changes. The shared navigation collapses on narrow or short landscape viewports. Desktop overlay settings remain supported.
- Voice packs use bounded look-ahead decoding; editor dialogs load on demand. See `docs/mobile-refinement.md` for the physical A35 test plan.
- In “Big Picture”, the timer controls the rep counter per phase (enable/disable, allow gestures, set mode).

## Completed Workouts and Summary Logging

- The summary modal is global (mounted in `src/routes/+layout.svelte`) and driven by `src/lib/stats/summaryStore.ts`.
- `TimerApp` builds “summary entries” from the timeline and writes rep counts into them (auto-fill) based on the live rep counter.
- When available, the account ID scopes the Timer library cache, staged plan, active session and summary. Library, Planner and completion saves from WOD include `expectedUserId`. A stale page gets a 409 after the user switches accounts. Pre-upgrade library entries with no owner require an explicit “Load a copy” action before saving, and keep their original local copy. Linked workouts prefer the server result, falling back to local data on failure. Unconfirmed edits remain marked “Device only” until saved again.
- `WorkoutLoads.svelte` edits per-bell weights for this launch only. Untouched groups retain distinct loads. The timer tracks elapsed work separately from the scheduled interval and excludes pauses. Skips and interrupted sessions retain the actual elapsed time.
- `src/lib/stats/circuit.ts` expands scored rounds plus extra reps into station results. The parent records the clock once. `totals.ts` counts full and partial station visits without also counting the parent. Untouched prescriptions do not become completed repetitions or weights. A timed hold requires confirmation. Session RPE is optional.
- Saving the summary creates a `completed_workouts` + `completed_sets` record via `POST /api/completed-workouts`.
- The summary stays open during saving, blocks repeated submissions, and only clears its draft after the server returns a saved session ID. Errors remain in the dialog with editable values and a retry action.
- `/history` provides editing of existing completed workouts via `PUT /api/completed-workouts/[id]` and supports HR attachment via `/hr`.
- `GET /api/completed-workouts` reads up to 200 sessions, fetches ordered sets in one query and attaches cached HR metadata in batches. History requests sample arrays via `/hr?details=1`. The bounded cache in `src/lib/hr/detailCache.ts` deduplicates concurrent requests.
- History list and calendar share a session card. A WeakMap keyed by the session object caches search fields, totals and summaries until a saved edit replaces the object. `src/lib/stats/SessionBlocks.svelte` also renders summaries in Home and Planner.
- `src/lib/stats/shareCard.ts` prepares a separate sequence with adjacent breaks merged. The picker and drawing use the same row indices. The visible canvas includes all sets, scales to fit mobile limits and encodes a PNG blob only on save.
- HR backfill uses `readHrAttachment(..., { details: true, cachedOnly: true })` to distinguish existing samples from newly rebuilt samples. Normal detail reads can recover samples from originals; list metadata reads never parse FIT/TCX files.

## Sharing Planned Workouts

- Invites require a registered user. Guests can download an unweighted copy. Registration defaults to a separate account. With explicit opt-in, `keepGuestId` must identify the anonymous owner of the verified current session. Upgrading that user and replacing the session happen in a single transaction. Returning to `/plan?share=…` reopens the sharing form after loading the owned plan. No invitation is sent until the user submits it.
- `POST /api/planned-workouts/[id]/share` creates an invite for a recipient username.
- Recipient sees pending invites via `GET /api/shared-workouts?scope=incoming&status=pending`.
- Accept/reject/seen is done via `PATCH /api/shared-workouts/[id]`.
- Accept clones the planned workout into recipient’s `planned_workouts`. With `omitLoads` enabled, `workoutLoads.ts` removes structured weights from sets and nested tasks on the server before creating the invitation. Free text remains unchanged. This option starts enabled for generated WODs. The original source and the sender’s history stay unchanged.

## PWA / Service Worker

- `src/service-worker/index.ts` precaches entry scripts, CSS and basic static assets. Other build assets, model files and voice audio are cached on request, avoiding a full editor/ML/voice download on install. It handles only known same-origin asset GET requests and removes only obsolete KB Suite caches.
- Manifest: `static/manifest.webmanifest` (see `src/app.html`).

## Shared interface behavior

- `src/lib/components/ActionMenu.svelte` provides the native disclosure used by card actions and the Train navigation group. It retains ordinary button/link keyboard behavior, dismisses on selection/Escape/outside click, and positions its options within the viewport.
- Planner loads its library and editor/dialog bundles on demand. Its desktop grid keeps the calendar beside the selected-day detail while phones use a selected-day scroll target.
- Navigation exposes the active route; the summary draft is available contextually from the timer or Train group.
- `WorkoutSummaryModal` uses a scrolling table on desktop and labeled set cards with a persistent footer on phones. `actions/modal.ts` gives only the top modal ownership of focus trapping.
- Programs secondary-work forms use responsive labeled grids; Home session details and movement analysis, and TimerApp editing/timeline, use native disclosures. Collapsing the timer editor does not unmount it or the timer/camera.
- `src/app.css` owns shared font/focus behavior, locally served Inter and Space Grotesk, and separate accent foreground tokens. Remix Icon assets live in `static/icons`. `src/lib/format/date.ts` formats readable timestamps without seconds.
- See `docs/interface-refinement.md` and `tests/browser/design.spec.ts` for the workflow and responsive checks.

## Deployment

- Pushes to `main` and manual runs start [the image workflow](.github/workflows/docker-build-push.yml). It checks types and runs unit tests on Node 24, then builds the production app once in Docker. GitHub Actions caches npm downloads and BuildKit layers. A newer run on the same ref cancels the previous one.
- A disposable container runs the resulting image on loopback. `scripts/smoke-container.mjs` checks startup, SQLite, WOD profiles and workout history. Playwright exercises that same container, including the real pose model. Failed browser tests retain their error context, screenshots and traces for three days. [Local instructions](README.md#check-a-change) cover both checks.
- After tests pass on `main`, the GHCR login step uses the repository secret `GHCR_TOKEN` with write access to the existing package. The workflow token only needs read access to repository contents. The workflow pushes the full commit SHA tag and checks the registry digest and OCI revision label. It updates `latest` only if the commit still heads `main`, then verifies that both tags resolve to the same digest.
- The Docker build uses the Linux binary bundled with the locked `better-sqlite3` dependency. It skips dependency install scripts and explicitly runs SvelteKit preparation and the production build. Vite preview listens on port 4173.
- `.dockerignore` excludes local databases and browser artifacts. `docker-compose.yml` mounts the external volume `kb_suite_data` to `/app/data`.
- External API env:
  - `KB_SUITE_API_TOKEN`: optional single fallback bearer token.
  - `KB_SUITE_API_USERNAME`: preferred configured user for the fallback token.
  - `KB_SUITE_API_USER_ID`: fallback configured user when username is not set.
  - `KB_SUITE_DATA_DIR`: optional data directory override used by SQLite and v1 HR attachment storage.

## Commands

- Dev server: `npm run dev`
- Typecheck: `npm run check`
- Build: `npm run build`
- Preview: `npm run preview`
