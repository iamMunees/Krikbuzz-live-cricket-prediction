# LiveCricket — Real-Time Match & Prediction Hub

Full-stack real-time cricket streaming, prediction, fan chat, grounded AI analytics, multi-language voice commentary, and offline PWA platform built with TypeScript, Express 5, PostgreSQL + Prisma 7, native WebSockets (`ws`), Redis Pub/Sub, BullMQ, and Next.js 16 App Router.

- `backend/` — Clean Architecture TypeScript Express API, Cricket Engine, Match Intelligence Engine, Multi-Language Voice & Translation Pipeline, WebSocket Gateway, AI Workers, and Prisma schema
- `frontend/` — Responsive, accessible Next.js 16 App Router PWA (Live Match Hub, Analytics & PDF Match Report, Predictions, Leaderboard, Fan Chat, Fan Profile & Achievements, Admin & Moderator Dashboard)
- `ml/` — Python/NumPy training pipeline (`train_models.py`) exporting pure TypeScript inference weights from IPL dataset (`data.csv`)
- `infra/` — Prometheus scrape configuration (`infra/prometheus.yml`)
- `scripts/` — Live soak & release gate verification (`scripts/release-gate.mjs`)
- `docker-compose.yml` — Multi-instance backend + migration runner + PostgreSQL + Redis + Frontend + Prometheus + Grafana stack

---

## 1. Setup & Running Locally

### Prerequisites

- **Node.js** `22.x+` (required by CI and `node --experimental-strip-types` frontend unit tests)
- **PostgreSQL** `18+` (database `livecricket`)
- **Redis** `7+` *(optional for single-node local dev; required when `MULTI_INSTANCE=true` for G1 Pub/Sub, distributed simulator lock, and BullMQ commentary queue)*
- **Docker Desktop** *(optional, for running the full 8-service multi-instance stack)*

### Backend Setup (`http://localhost:5000`)

```bash
cd backend
npm install
cp .env.example .env
# Set DATABASE_URL, JWT_SECRET, and optional REDIS_URL / AI keys / VAPID keys in backend/.env

npx prisma generate
npx prisma migrate deploy     # Applies all 6 migrations (use `npx prisma migrate dev` when authoring new ones)
npx tsx prisma/seed.ts        # Idempotently seeds admin@test.com / Password@123 + catalog matches & players

npm run dev                   # Hot-reload development server (tsx watch)
# OR compiled production run:
npm run build && npm start    # Runs dist/server.js on port 5000
```

Key backend endpoints:
- **Swagger / OpenAPI**: `http://localhost:5000/api/docs` (`GET /api/docs.json`)
- **Health & Readiness**: `GET /health`, `GET /api/v1/health`, `GET /api/v1/health?details=true`, `GET /api/v1/health/ready`
- **Prometheus Metrics**: `GET /metrics`
- **WebSocket Stream**: `ws://localhost:5000/ws?matchId=demo&since=<seq>`
- **Match Intelligence & Report**: `GET /api/v1/matches/:id`, `GET /api/v1/matches/:id/report`, `GET /api/v1/matches/:id/ml-insights`
- **Match Replay**: `GET /api/v1/matches/:id/balls?cycle=current&order=asc&limit=240`
- **Multi-Language Commentary & Audio Cache**:
  - `GET /api/v1/matches/:id/commentary/config`
  - `GET /api/v1/matches/:id/commentary?lang=ta&style=energetic&personality=excited-presenter&limit=14`
  - `GET /api/v1/matches/:id/balls/:seq/audio?lang=ta&style=energetic&personality=excited-presenter&voice=female`
- **Profile & Achievements**: `GET /api/v1/profile/me`, `PATCH /api/v1/profile/me`
- **Moderator Dashboard**: `GET /api/v1/chat/moderation`, `POST /api/v1/chat/users/:userId/ban`

### Frontend Setup (`http://localhost:3000`)

```bash
cd frontend
npm install
cp .env.example .env.local

npm run dev                   # Development server on http://localhost:3000
```

To run the production standalone PWA bundle locally (recommended for static `/_next/static/*` Service Worker caching):

```bash
cd frontend
npm run build
# PowerShell:
Copy-Item -Recurse -Force .next\static .next\standalone\.next\static
Copy-Item -Recurse -Force public .next\standalone\public
$env:PORT="3000"; $env:HOSTNAME="localhost"; node .next\standalone\server.js
```

App Router pages (`11` prerendered routes):
- `/` — Live Match Hub (Hero Scoreboard, Momentum, Win Probability, Partnership, Player Form, Ball Comparison, Smart Timeline, Match Events, Replay Match, Multi-Language Voice Commentary, Predictions Hub, AI Match Coach & Explain, Fan Chat, Players Table)
- `/analytics` — Score Worm, Manhattan Bars, Match Statistics (`Dot %`, `Boundary %`, `Singles / 2s %`, `Strike Rotation %`, Run Rate Graph), Interactive Wagon Wheel, Bowling Pitch Heat Map, and printable AI Match Report (`Export PDF`)
- `/predictions` — Prediction submission window & history ledger
- `/leaderboard` — Live match-cycle leaderboard standings
- `/chat` — Real-time moderated fan chat room
- `/profile` — Fan Profile (`Prediction Accuracy`, `Total Points`, `Matches Watched`, `Favorite Team`) & Achievement System
- `/admin` — Simulator Controls, Runtime Telemetry & Moderator Dashboard (`Blocked Messages`, `Spam Users`, `Reported Messages`, `Ban` / `Unban`)
- `/login` & `/signup` — Auth pages

### Multi-Instance Docker Compose Stack

Set required secrets (`POSTGRES_PASSWORD`, `JWT_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`) before running:

```bash
# Generate VAPID keys once if needed:
cd backend && npx web-push generate-vapid-keys && cd ..

docker compose up --build
```

Services defined in [`docker-compose.yml`](./docker-compose.yml) (8 services):
- **postgres** (`postgres:18.1-alpine`): `localhost:5432`
- **redis** (`redis:7.4-alpine`): `localhost:6379`
- **migrate**: one-shot `npx prisma migrate deploy` container before backends start
- **backend-1** (`SIMULATOR_ENABLED=true`, `MULTI_INSTANCE=true`): `http://localhost:5000`
- **backend-2** (`SIMULATOR_ENABLED=false`, `MULTI_INSTANCE=true`): `http://localhost:5001`
- **frontend**: `http://localhost:3000`
- **prometheus** (`prom/prometheus:v3.2.1`): `http://localhost:9090` ([`infra/prometheus.yml`](./infra/prometheus.yml))
- **grafana** (`grafana/grafana:11.5.2`): `http://localhost:3001`

### Verification & Test Commands

```bash
# Backend checks & Jest suite (22 suites, 69 tests; set REQUIRE_DB_TESTS=true REQUIRE_REDIS_TESTS=true for mandatory DB/Redis)
cd backend
npm run typecheck
npm run lint
npm run format:check
npm run build
REQUIRE_DB_TESTS=true npm test

# Live 50-client soak & API release gate (against running backend/frontend)
node scripts/release-gate.mjs

# Frontend checks, unit tests (4 suites, 12 tests), & production build
cd frontend
npm run typecheck
npm run lint
npm test
npm run build
```

---

## 2. Environment Configuration (`.env.example`)

Templates live at [`backend/.env.example`](./backend/.env.example) and [`frontend/.env.example`](./frontend/.env.example) (mirrored together in [`.env.example`](./.env.example)). Startup fails fast via Zod validation ([`backend/src/config/env.ts`](./backend/src/config/env.ts)) if `DATABASE_URL` or `JWT_SECRET` is missing, and enforces strong secrets/explicit origins in production.

### Backend (`backend/.env.example`)

```env
# Server
NODE_ENV=development
PORT=5000
LOG_LEVEL=info
CORS_ORIGIN=http://localhost:3000

# PostgreSQL / Prisma
DATABASE_URL="postgresql://postgres:YOUR_PASSWORD@localhost:5432/livecricket?schema=public"
DB_POOL_MAX=10
DB_POOL_IDLE_TIMEOUT_MS=30000
DB_CONNECTION_TIMEOUT_MS=5000

# Authentication (use >=32 chars random secret and non-sample admin credentials in production)
JWT_SECRET="replace-with-a-strong-random-secret"
JWT_EXPIRES=1h
REFRESH_TOKEN_EXPIRES_DAYS=7
SEED_ALLOW_ADMIN=false
ADMIN_SEED_EMAIL=admin@test.com
ADMIN_SEED_PASSWORD=Password@123

# Redis (required when MULTI_INSTANCE=true for Pub/Sub, distributed locks, and BullMQ commentary queue)
REDIS_URL="redis://localhost:6379"
MULTI_INSTANCE=false

# WebSocket & Simulator / Feed Source
WS_HEARTBEAT_MS=30000
WS_MAX_CONNECTIONS=2000
WS_MAX_BUFFERED_BYTES=1048576
BALL_INTERVAL_MS=3000
MATCH_MAX_OVERS=20
MATCH_MAX_WICKETS=10
SIMULATOR_ENABLED=true
MATCH_SOURCE_MODE=simulator
LIVE_FEED_PROVIDER=generic
LIVE_FEED_URL=
LIVE_FEED_API_KEY=
LIVE_FEED_MATCH_ID=demo
LIVE_FEED_STALE_MS=60000
AUTO_RESTART_ON_FINISH=true
# Production defaults to closed (rejects chat on AI moderation outage unless intentionally set open for availability)
CHAT_MODERATION_FAIL_MODE=open
VAPID_PUBLIC_KEY=
VAPID_PRIVATE_KEY=
VAPID_SUBJECT=mailto:alerts@livecricket.local

# Match Context Configuration (override default match title, teams, venue, or full JSON catalog)
DEFAULT_MATCH_ID=demo
MATCH_TITLE=
MATCH_COMPETITION=
MATCH_VENUE=
MATCH_FORMAT=T20I
MATCH_HOME_CODE=IND
MATCH_HOME_NAME=India
MATCH_AWAY_CODE=AUS
MATCH_AWAY_NAME=Australia
MATCH_CATALOG_JSON=

# AI Providers (Free Tiers; set AI_PROVIDER=mock for offline/deterministic local runs)
AI_PROVIDER=groq
AI_MODEL=
AI_TIMEOUT_MS=5000
COMMENTARY_MODE=every_ball
GROQ_API_KEY=
GEMINI_API_KEY=
CEREBRAS_API_KEY=
OPENROUTER_API_KEY=
OLLAMA_BASE_URL=

# Feature Flags
FEATURE_COMMENTARY=true
FEATURE_CHAT=true
FEATURE_AI=true
FEATURE_NOTIFICATION=true
FEATURE_PWA=true
```

### Frontend (`frontend/.env.example`)

```env
NEXT_PUBLIC_API_URL=http://localhost:5000/api/v1
NEXT_PUBLIC_WS_URL=ws://localhost:5000/ws
```

---

## 3. Test Logins & Auth

### Seeded Administrator ([`backend/prisma/seed.ts`](./backend/prisma/seed.ts))

| Role | Email | Password | Capabilities |
| :--- | :--- | :--- | :--- |
| `admin` | `admin@test.com` | `Password@123` | Unlocks `/admin` (`POST /api/v1/admin/simulate`, `POST /api/v1/simulate`, `GET /api/v1/admin/metrics`), Moderator Dashboard (`GET /api/v1/chat/moderation`, `POST /api/v1/chat/users/:userId/ban`, `POST /api/v1/chat/:id/moderate`) |

> **Production Safety**: `backend/prisma/seed.ts` refuses to seed weak or default credentials (`Password@123`, `< 12` chars) when `NODE_ENV=production` unless `SEED_ALLOW_ADMIN=true` is explicitly set alongside a strong `ADMIN_SEED_PASSWORD`.

### Fan Account Signup

No default fan account is seeded in the database. Create a `fan` account via `/signup` or:

```bash
curl -X POST http://localhost:5000/api/v1/auth/signup \
  -H "Content-Type: application/json" \
  -d '{"name":"Munees","email":"munees@gmail.com","password":"Password@123"}'
```

- **Password Policy**: Minimum 8 characters including uppercase, lowercase, number, and special character (e.g. `Password@123`).
- **RBAC Enforcement**: Signing in as a `fan` returns `403 Forbidden` on `/api/v1/admin/*`, `/api/v1/chat/moderation`, and `/api/v1/chat/users/:userId/ban`.
- **Token Security**: Refresh tokens use `HttpOnly; SameSite=Lax` cookies with atomic rotation (`consumeRefreshToken`) and CSRF header checks (`X-Requested-With: LiveCricket`), while access JWTs stay in memory and are blacklisted on logout.

---

## 4. Feature Status

### Core Platform & Architecture

| Stage / ID | Feature | Status | Implementation & Verification Notes |
| :--- | :--- | :--- | :--- |
| **Stage 1** | Layered Architecture, Prisma Schema (6 migrations), Health & Errors | ✅ Complete | Clean Architecture + CQRS; `/health`, `/api/v1/health`, `/api/v1/health/ready` (returns `503` on DB loss), structured error envelopes |
| **M1** | Auth & RBAC (`fan` / `admin`, HttpOnly Cookie Refresh + Blacklist) | ✅ Complete | Bcrypt, Zod, atomic refresh rotation, logout blacklist, route rate limits, RBAC middleware |
| **M2** | Multi-Match Catalog, Simulator & External Scored Feed | ✅ Complete | Configured live & upcoming matches, `UPCOMING -> LIVE` scheduler promotion, `Players` squad rosters, legal/extras (`WIDE`, `NO_BALL`, `BYE`, `LEG_BYE`) + `RUN_OUT`, idempotent `sourceEventId` ingestion via `ExternalFeedPoller` (local dev runs simulator by default) |
| **M3** | WebSocket Hub & Gapless Sequence Replay | ✅ Complete | Native `ws` `/ws?matchId=<id>&since=<seq>`, `REPLAYING -> replayBuffer -> LIVE`, `resync_required`, `maxConnections`/`maxBufferedBytes` eviction, 30s ping/pong |
| **M4** | Next-Over Run Predictions (`0-5`, `6-10`, `11+`) & Leaderboard | ✅ Complete | Unique `(user, matchCycle, innings, over)`, PostgreSQL `FOR UPDATE` atomic Ball-1 lock, transactional `OutboxEvents` with worker leases, idempotent scoring |
| **M5** | Fan Chat (5 msgs / 10s Rate Limit + AI Moderation + Report/Mute) | ✅ Complete | Sliding-window 429 limiter, `CHAT_MODERATION_FAIL_MODE` (`open`/`closed`), `POST /api/v1/chat/:id/report`, `POST /api/v1/chat/:id/moderate`, separate `ModerationEvents` table |
| **Stage 7** | Async AI Ball Commentary & Grounded Ask the Match | ✅ Complete | BullMQ/in-process queue (`< 20` words), read-only DB context grounding, injection/SQL refusal, 10s cache, `503` on provider outage |
| **M7** | Accessible Responsive UI, Swagger Docs, Prometheus & CI | ✅ Complete | Mobile-first score-first layout, 3-column desktop / 2-column tablet grid, Swagger `/api/docs`, `/metrics`, `.github/workflows/ci.yml` |
| **G1** | Multi-Instance WS Scaling via Redis Pub/Sub | ✅ Tested (Mock Cluster) | `RedisEventBridge` + dual-scope `EventBus` (`subscribe` vs `subscribeFanout`); verified across 2 HTTP/WS servers in `g1RedisScaling.test.ts` (in-memory Redis double on Windows host without local `redis-server`) |
| **G2** | AI Innings Summary (Max 3 Grounded Highlights) | ✅ Complete | Triggered on `InningsFinished`, saved in `InningsSummaries`, broadcast over WS, deterministic 3-bullet fallback |
| **Bonus 1** | VAPID Web Push Notifications + Turning-Point Alerts | ✅ Complete | Persistent `PushSubscriptions`, `web-push` delivery with `404`/`410` cleanup, Service Worker `push` handler, `popover="manual"` UI toast |
| **Bonus 2** | Offline PWA Scorecard | ✅ Complete | `manifest.webmanifest`, `sw.js` offline API & shell caching, `localStorage` snapshot fallback & read-only offline banner |
| **Bonus 3** | Voice "Ask the Match" | ✅ Complete | Web Speech API mic input, interim transcript, `Escape` cancel, `SpeechSynthesis` answer playback |

### Match Intelligence, Fan Engagement & Multi-Language Voice Features

| # | Feature | Status | Location & Notes |
| :--- | :--- | :--- | :--- |
| **1** | AI Match Insights & Momentum | ✅ Complete | `Current Momentum` + `Winning Momentum` in [MatchInsightsEngine.ts](./backend/src/domain/MatchInsightsEngine.ts) & [ScoreboardCard.tsx](./frontend/components/ScoreboardCard.tsx) |
| **2** | Smart Timeline | ✅ Complete | Cricbuzz-style cards (`over.ball`, `FOUR`/`SIX!`/`WICKET`, batter vs bowler, commentary) in [BallFeedPanel.tsx](./frontend/components/BallFeedPanel.tsx) |
| **3** | Match Replay (`1x`, `2x`, `5x`) | ✅ Complete | Scrubber + play/pause + speed selector via `GET /api/v1/matches/:id/balls?cycle=current&order=asc` |
| **4** | AI Fan Assistant / Coach | ✅ Complete | Grounded `"Why did RR drop?"` / `"How can batting improve?"` via [CoachExplainHelper.ts](./backend/src/infrastructure/ai/context/CoachExplainHelper.ts) |
| **5** | Wagon Wheel (`Left`, `Right`, `Straight`, `Behind`) | ✅ Complete | Interactive SVG + click-to-highlight sectors on `/analytics` *(deterministically modeled from ball runs/sequence telemetry; no physical Hawkeye coordinates in feed)* |
| **6** | Partnership Tracker | ✅ Complete | Live `runs`, `balls`, and partnership RR inside [ScoreboardCard.tsx](./frontend/components/ScoreboardCard.tsx) |
| **7** | Player Form (Last 5 Balls) | ✅ Complete | Striker & non-striker form blocks + last-5 delivery labels |
| **8** | Match Events | ✅ Complete | `50 Partnership`, `Fifty`, `Century`, `Hat-trick Ball`, `Wicket`, `Big Over` tab inside [BallFeedPanel.tsx](./frontend/components/BallFeedPanel.tsx) |
| **9** | AI Turning-Point Notification | ✅ Complete | `"Big Turning Point!"` on RR drop below `7` or surge overs via [PushNotificationChannel.ts](./backend/src/infrastructure/notification/push/PushNotificationChannel.ts) & UI toast |
| **10** | Bowling Pitch Heat Map | ✅ Complete | 12-zone `Off Side` / `Middle` / `Leg Side` × `Yorker` / `Full` / `Good` / `Short` grid *(derived deterministically from ball outcome telemetry)* |
| **11** | AI Match Report + Export PDF | ✅ Complete | Summary, Key Moments, Top Batter/Bowler, Turning Point, Winning Reason via `GET /api/v1/matches/:id/report` + `window.print()` `@media print` stylesheet |
| **12** | Match Statistics Dashboard | ✅ Complete | `Dot %`, `Boundary %`, `Singles / 2s %`, `Strike Rotation %`, and `Run Rate Graph (RPO by Over)` on `/analytics` |
| **13** | Ball Comparison | ✅ Complete | `Current Over` vs `Previous Over` runs delta pill inside [ScoreboardCard.tsx](./frontend/components/ScoreboardCard.tsx) |
| **14** | Prediction History Strip | ✅ Complete | Inline `✓` / `✗` / `•` strip inside [PredictionPanel.tsx](./frontend/components/PredictionPanel.tsx) |
| **15** | Achievement System | ✅ Complete | 5 tracked badges (`Prediction Master`, `Chat Champion`, `5 Correct Predictions`, `100 Points`, `Hat-Trick Streak`) on `/profile` |
| **16** | AI Explain Cricket | ✅ Complete | Formula + live figure explanations (`Run Rate = Runs / Overs`, Strike Rate, Economy, RRR) via [CoachExplainHelper.ts](./backend/src/infrastructure/ai/context/CoachExplainHelper.ts) |
| **17** | Live Win Probability | ✅ Complete | Deterministic CRR/RRR/wickets/ML gauge bar & explanation on `/` and `/analytics` |
| **18** | Moderator Dashboard | ✅ Complete | `Blocked Messages`, `Spam Users`, `Reported Messages`, `Ban` / `Unban` controls on `/admin` ([ModeratorDashboardPanel.tsx](./frontend/components/ModeratorDashboardPanel.tsx)) |
| **19** | User Profile | ✅ Complete | `/profile` with `Prediction Accuracy`, `Total Points`, `Matches Watched`, and persistent `Favorite Team` selector |
| **20** | Multi-Language AI Voice Commentary | ✅ Complete | Single-base English → translate → cache pipeline across **6 languages** (`English`, `தமிழ்`, `हिन्दी`, `తెలుగు`, `ಕನ್ನಡ`, `മലയാളം`), **5 styles** (`Classic`, `Energetic`, `Funny`, `Professional`, `Kids`), **4 generic personalities** (`Classic Analyst`, `Excited Sports Presenter`, `Calm Radio Broadcaster`, `Energetic Play-by-Play`), **4 voice profiles** (`Male`, `Female`, `AI Commentator 1`, `AI Commentator 2`), **speed** (`0.75x`–`1.5x`), **auto locale detection** (`ta-IN`, `hi-IN`, etc.), **important-events-only speech** (`4`, `6`, `W`, `50 Partnership`, `50`, `100`, `Hat-trick`, `Last Over`, `Match Won`), and shared audio metadata caching (`X-Audio-Cache: HIT/MISS`) |

---

## 5. AI Usage Log

### A. Runtime AI & Deterministic Intelligence Subsystems

[`FreeAIProviderChain`](./backend/src/infrastructure/ai/providers/FreeAIProviderChain.ts) routes LLM calls across free tiers (`groq`, `gemini`, `cerebras`, `openrouter`, `ollama`, or `mock`) protected by per-provider [`CircuitBreaker`](./backend/src/infrastructure/ai/providers/CircuitBreaker.ts) and exponential backoff:

| Capability | Trigger | Pipeline / Context | Guardrails & Caching | Failure Fallback |
| :--- | :--- | :--- | :--- | :--- |
| **Chat Moderation** | `POST /api/v1/chat` | Local blocklist → `ALLOW`/`BLOCK` LLM prompt (`maxTokens: 10`, `1000ms` timeout) | Logs blocked attempts in `ModerationEvents` without polluting `Chat` | Configurable `CHAT_MODERATION_FAIL_MODE` (`closed` in production, `open` default in dev) |
| **Base Ball Commentary** | `BallCreated` (async queue) | Minimal `{ runs, wicket, over, ball }` context via `CommentaryQueue` | Single line `< 20` words; `5000ms` timeout; non-blocking | Deterministic fallback line or skip; never stalls live feed |
| **Multi-Language Translation & Voice Cache** | `GET /matches/:id/commentary` & `/balls/:seq/audio` | **Single English base** → translate once into `ta`/`hi`/`te`/`kn`/`ml` → cache by `(seq, lang, style, personality, voice)` | Shared translation & audio caches (`X-Audio-Cache: HIT/MISS`); never imitates real commentators; key-events-only speech gate | Native-script deterministic templates in all 6 languages & 5 styles + browser `SpeechSynthesis` |
| **Ask the Match + Coach & Explain** | `POST /api/v1/matches/:id/ask` | Intent router (`CoachExplainHelper` + `AskContextBuilder`) over read-only DB stats | SQL/prompt-injection & unrecorded-metric refusal; `10s` Q&A cache cleared on new ball | Safe refusal (`200`) or `503 ERR_AI_UNAVAILABLE` on LLM outage |
| **Innings Summary (G2)** | `InningsFinished` | Completed innings score, top 3 batters, top 2 bowlers | Strictly `<= 3` bullets; stored in `InningsSummaries` | Deterministic 3-bullet scorecard summary |
| **Local Cricket ML (`ml/train_models.py`)** | `GET /matches/:id`, `/ml-insights`, `MatchEngine` | Live score, wickets, overs, last 5 overs, crease batters | Pure TypeScript MLP weights trained on `data.csv` (`617` IPL matches / `76,014` rows, `12.86` MAE overs 5+, `45.88%` bucket accuracy) | Clamped score bounds & normalized 100% bucket probabilities |

> **Cost Optimization**: Generating English commentary once and translating/caching per `(seq, lang, style, personality)` avoids running 6 separate LLM generations per ball, and caching audio entries per `(seq, lang, style, personality, voice)` lets 100 concurrent listeners share one cached artifact.

> **Voice Ethics**: Commentary personalities use strictly generic broadcast styles (`Classic Analyst`, `Excited Sports Presenter`, `Calm Radio Broadcaster`, `Energetic Play-by-Play`) and never imitate or clone real commentators' voices.

### B. Engineering AI Assistance Log (Build History)

- **AI Assistant Used**: Google Antigravity coding agent across architecture design, full-stack implementation, debugging, documentation, and verification.
- **What AI Helped Produce & Fix**:
  - Designed and built the Clean Architecture + CQRS backend, Prisma schema (6 migrations), Express 5 API, native WebSocket replay gateway, transactional outbox relay, multi-match catalog, and external feed ingestion poller.
  - Built the 20 match-intelligence, fan engagement, profile/achievements, and moderator dashboard features plus the single-base multi-language commentary & important-events-only voice pipeline.
  - Applied **Modern Web Guidance** UI patterns (`popover`, underline tabs, semantic `<article>` / `<progress>`, focus-visible states, print stylesheets, `aria-live`, and responsive mobile-first ordering).
  - Caught and fixed concurrency & visualization bugs during live verification: atomic `FOR UPDATE` prediction locks, race-free WebSocket `REPLAYING -> replayBuffer -> LIVE` handover, dual-scope `EventBus` G1 isolation, and a modular arithmetic phase-lock in the Pitch Heat Map hash where multi-match global `seq` stride locked `ipl-mi-csk` into `Off Side`.
- **Verification**: Validated via `tsc --noEmit`, ESLint, Prettier, `next build`, Prisma migrations & seeding, backend Jest suite (with `REQUIRE_DB_TESTS=true`), frontend Node test suite, live API checks, and headless browser visual/console checks (`0` console errors, `0` hydration mismatches).
