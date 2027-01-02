# KB Suite

Plan kettlebell workouts in YAML, run interval sessions, count reps with a camera and review completed workouts with optional heart-rate data. The Planner, Timer and Big Picture share the same workout format.

## Run locally

Use Node.js 24 to match CI and Docker. The minimum supported version is 22.17.

```sh
npm ci
npm run dev
```

Open the local address printed by Vite. The camera needs localhost or an HTTPS origin and browser permission. The browser loads the bundled MoveNet model from the app on demand. Camera frames stay in a local worker during analysis.

The server creates the SQLite database and heart-rate attachments under `data/`. To try changes with a separate database, set `KB_SUITE_DATA_DIR` before starting the server.

```sh
KB_SUITE_DATA_DIR="$(mktemp -d)" npm run dev
```

## Use the API

The [API and CLI guide](docs/api.md) covers profile imports, WOD previews, editing, scheduling, sharing, history transfers, heart-rate files and settings. Public discovery lives at `/api/v1` and `/api/v1/openapi.json`. All account operations use the existing Bearer token from **Account → API tokens**.

Set `KB_URL` to the installation URL and `KB_TOKEN` to your token. Run `npm run --silent kb -- me` to verify the account. Run `node scripts/kb.mjs --help` for the available commands.

## Build a WOD

Open **WOD** or choose a date in **Planner → Build WOD**. Enter the available singles and pairs, choose a progression and check the suggested movements. You can start with bodyweight only. Individual working loads, limits, preferred movements and old exercise names belong in **Profile → Exercises**.

The builder runs in the browser with the current account’s results and nearby plans. It requires no API key. Pick a focus, swap exercises or lock blocks before generating another variation. **Why this session** shows the actual timer weights and explains each suggestion. Reopening a compatible draft after editing History keeps your work until you choose **Rebuild with updates**. **YAML** exports a regular timer workout.

In **Profile → Training**, choose a recurring sport lift, the number of sessions per week, and a mobility focus. Warm-up trials follow the working lifts and available bells. Use **Build separately** if a short workout leaves no time for mobility. **Profile → Mobility** lets you compare range checks with confirmed practice. In the timer summary, check counted reps, effort, technique and rest before saving.

To train together, share a planned WOD with weights omitted, or send an exported YAML file. **Open WOD** previews a file or pasted text and opens a separate copy. The recipient can preview **Match my profile**, keep the same clock and apply their own weights. **My loads** in Timer or Big Picture adjusts one session. Save actual results and optional session RPE in the summary to guide future suggestions.

The [usage guide](docs/wod.md), [WOD and GS overview](docs/wod-methodology.md) and [programming decisions, evidence and evaluation](docs/wod-programming.md) are in Polish. Run `npm run evaluate:wod` to simulate eight weeks across different schedules, equipment and feedback without accessing real accounts. Run `npm run evaluate:loads` to compare how changing the interval format can affect later load choices with a fixed set of bells. Run `npm run evaluate:edits` to check time limits, supported edits, YAML and partner clocks across goals and equipment profiles.

## Edit a workout

Open **Edit workout** in Timer or Big Picture, or use the advanced editor in Planner. The editor validates YAML against the [workout schema](src/lib/timer/config/workout-schema.json). The [built-in templates](src/lib/timer/library) include examples with rounds, transitions, announcements and counter settings.

## Check a change

```sh
npm run check
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

Browser tests use the production build. Set `KB_BROWSER_PORT` to a free port if another preview is running on 4173. The test server uses a temporary data directory. After building, `npm run test:api` runs the HTTP contract and CLI tests alone, without launching Chromium.

To repeat the CI checks against a running **disposable** container bound to `127.0.0.1:4180`, use the commands below. Both checks write data. Leave the training volume detached. With `KB_BROWSER_EXTERNAL=1`, Playwright connects directly to the container and never starts a local preview.

```sh
node scripts/smoke-container.mjs http://127.0.0.1:4180
KB_BROWSER_EXTERNAL=1 KB_BROWSER_PORT=4180 KB_REAL_POSE=1 npm run test:browser -- --workers=2
```

Two checks run the real detector on a simulated camera. The model and WASM files ship with the build. The profile defaults to 60 seconds and writes JSON to `/tmp/kb-suite-counter-profile.json`.

```sh
npm run test:pose
npm run profile:counter
```

To [check the timing of each rep](docs/detector.md), build the app and run Chromium on a local recording. The last two arguments select the frame rate and optional expected times in seconds.

```sh
npm run check:recording -- swing /path/to/set.webm 20
npm run check:recording -- lockout /path/to/set.webm 10 2.0,7.6,13.3
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for storage, session recovery, themes and deployment.
