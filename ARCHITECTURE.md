# LiveCricket — System Architecture

LiveCricket follows a **Clean Architecture + CQRS** backend paired with an **offline-capable Next.js 16 App Router PWA**. Mutating writes commit atomically in PostgreSQL alongside transactional `OutboxEvents` before dispatching post-commit domain events locally or across replicas via Redis Pub/Sub.

---

## 1. High-Level System Diagram

```mermaid
flowchart TD
  Client["Fan & Admin Browsers (Next.js 16 PWA, SW, Web Speech API, SpeechSynthesis)"]
  WS["WebSocket /ws?matchId=<id>&since=<seq>"]
  HTTP["REST API /api/v1/* (Matches, Intelligence, Commentary/Audio, Predictions, Chat, Profile, Admin)"]

  Client --> WS
  Client --> HTTP

  subgraph Cluster["Stateless Node.js Backend Cluster"]
    subgraph B1["Backend-1 (Simulator / Feed Leader via Redis SET NX PX Lock)"]
      Ctrl1["Controllers, Zod Validators, Auth/RBAC & CSRF Middleware"]
      App1["Application Services (Simulator, FeedIngestion, Prediction, Chat, Profile, Ask, OutboxRelay)"]
      Dom1["Domain Engines (MatchEngine, ScoreCalculator, MatchInsightsEngine, VoiceCommentaryPipeline, ChatModerator)"]
      Voice1["VoiceCommentaryService (Single-Base -> Translate -> Translation & Audio Cache)"]
      Bus1["EventBus (Local Workers vs. Fanout Channels)"]
      Hub1["WebSocketHub (Room Buffer, Replay, Backpressure Eviction)"]
      Push1["PushNotificationChannel (VAPID Web Push + Turning Points)"]
      Ctrl1 --> App1 --> Dom1 --> Bus1
      Ctrl1 --> Voice1
      Bus1 --> Hub1
      Bus1 --> Push1
    end

    subgraph B2["Backend-2 (Horizontal Replica)"]
      Hub2["WebSocketHub (Room Fans)"]
      Bus2["EventBus (dispatchRemote -> Fanout Only)"]
      Bus2 --> Hub2
    end
  end

  HTTP --> Ctrl1
  WS --> Hub1
  WS --> Hub2

  Feed["External Scored Cricket Feed (Generic Adapter / Optional)"]
  Redis["Redis 7 (Pub/Sub Fan-Out, Scheduler Lock, JWT Blacklist, Chat 5/10s Limiter, BullMQ)"]
  PG["PostgreSQL 18 (Prisma 7 CQRS, OutboxEvents Leases, Row Locking)"]
  AI["FreeAIProviderChain (Groq -> Gemini -> Cerebras -> OpenRouter -> Ollama -> Mock + CircuitBreaker)"]
  Prom["Prometheus (/metrics) & Grafana"]

  Feed -.->|"ExternalFeedPoller"| App1
  App1 --> PG
  Dom1 --> PG
  Bus1 <-->|"livecricket:domain-events (Fanout Only)"| Redis
  Redis <-->|"dispatchRemote()"| Bus2
  B1 -.->|"JWT Revoke / Rate Limit / Lock / BullMQ"| Redis
  B2 -.->|"JWT Revoke / Rate Limit"| Redis
  App1 -->|"1s Mod / 5s Commentary & Summary / Ask"| AI
  Voice1 -.->|"Optional Translation Pass (Cache Miss Only)"| AI
  Prom -.->|"Scrape 10s"| B1
  Prom -.->|"Scrape 10s"| B2
```

### Cross-Instance Scaling & Outbox Safety (G1)

[`EventBus`](./backend/src/infrastructure/events/EventBus.ts) separates subscriptions into two explicit scopes:
- `subscribe(...)` (**local-only workers**): Prediction scoring ([`PredictionApplicationService`](./backend/src/application/services/PredictionApplicationService.ts)), AI commentary queue ([`CommentaryApplicationService`](./backend/src/application/services/CommentaryApplicationService.ts)), innings summary generation ([`InningsSummaryApplicationService`](./backend/src/application/services/InningsSummaryApplicationService.ts)), and Web Push delivery ([`PushNotificationChannel`](./backend/src/infrastructure/notification/push/PushNotificationChannel.ts)).
- `subscribeFanout(...)` (**replica-safe fan-out**): WebSocket room notifications ([`WebSocketNotificationChannel`](./backend/src/infrastructure/notification/websocket/WebSocketNotificationChannel.ts)) and cache invalidation ([`AskMatchApplicationService`](./backend/src/application/services/AskMatchApplicationService.ts)).

Committed domain events are persisted inside the same database transaction into `OutboxEvents` and claimed atomically by [`OutboxRelay`](./backend/src/infrastructure/events/OutboxRelay.ts) using worker lease columns (`lockedBy`, `lockedUntil`) so multiple backend replicas never double-process pending events. Only fan-out events (`BallCreated`, `MatchRestarted`, `CommentaryGenerated`, `LeaderboardUpdated`, `ChatBroadcast`, `InningsSummaryGenerated`, `PredictionDistributionUpdated`) cross Redis Pub/Sub via [`RedisEventBridge`](./backend/src/infrastructure/events/RedisEventBridge.ts).

---

## 2. Core Sequence Flows

### A. Gapless WebSocket Replay & Live Stream (`since=<seq>`)

```mermaid
sequenceDiagram
  participant Fan as Browser Client
  participant Hub as WebSocketHub
  participant Repo as BallQueryRepository
  participant Room as Live Room Buffer

  Fan->>Hub: Upgrade /ws?matchId=demo&since=190
  Hub->>Hub: Initialize session (state=REPLAYING, replayBuffer=[])
  Hub->>Repo: getBallsSince('demo', 190, limit=500)
  Note over Hub,Room: New live balls arriving mid-query push into replayBuffer
  Repo-->>Hub: Balls seq 191..200 (or resync_required if gap > cap)
  Hub-->>Fan: Send 191..200 in order
  Hub->>Hub: Sort & flush replayBuffer where seq > lastSentSeq
  Hub->>Room: Switch state=LIVE
  Room-->>Fan: Broadcast 201+ (bounded buffer, slow-client eviction)
```

### B. Next-Over Prediction Window, Atomic Lock & Idempotent Scoring

```mermaid
sequenceDiagram
  participant Fan
  participant API as Predictions API
  participant DB as PostgreSQL Tx (Matches FOR UPDATE)
  participant Outbox as OutboxRelay
  participant Pred as PredictionApplicationService
  participant WS as WebSocketHub

  Fan->>API: POST /api/v1/predictions (overNumber=6, bucket='6-10')
  API->>DB: Insert prediction inside shared match lock check
  API-->>Fan: 201 Created (status=OPEN)
  Note over DB: Over 6 Ball 1 committed in MatchCommandRepository
  DB->>DB: Update OPEN -> LOCKED & write OutboxEvents (same tx)
  Fan->>API: POST /api/v1/predictions (overNumber=6)
  API-->>Fan: 423 Prediction Locked
  Note over DB: Over 6 Ball 6 committed -> OverFinished written to OutboxEvents
  Outbox->>Pred: Lease claim & dispatch OverFinished
  Pred->>DB: scoreOverAtomically (10 exact / 3 adjacent / 0 miss) + Leaderboard upsert
  Pred-->>WS: Publish LeaderboardUpdated -> broadcast to room
```

### C. Single-Base Multi-Language Commentary & Audio Cache Pipeline

```mermaid
sequenceDiagram
  participant Sim as Simulator / Feed
  participant Q as CommentaryQueue
  participant DB as PostgreSQL (Balls)
  participant Fans as 100 Fans (Browser Clients)
  participant VCS as VoiceCommentaryService
  participant AI as FreeAIProviderChain

  Sim->>DB: Commit Ball + PlayerStats + BowlerStats
  Sim-->>Q: Enqueue minimal {runs, wicket, over, ball}
  Q->>AI: Generate ONE English base commentary (< 20 words)
  Q->>DB: Save Ball.commentary & aiVersion
  Fans->>VCS: GET /matches/:id/commentary?lang=ta&style=energetic&personality=excited-presenter
  alt First request (translation cache MISS)
    VCS->>AI: Translate single English base -> Tamil (fallback: native template)
    VCS->>VCS: Store in translationCache[seq:lang:style:personality]
  else Next 99 fans (translation cache HIT)
    VCS-->>Fans: Serve cached Tamil line (0 AI calls)
  end
  Fans->>VCS: GET /matches/:id/balls/:seq/audio?lang=ta&style=energetic&voice=female
  VCS-->>Fans: X-Audio-Cache: HIT/MISS + shouldSpeak (key events only) + pitch/rateBias
```

Routine deliveries (`0`, `1`, `2`, `3`) stay text-only when **Key Events Only** mode is enabled; only broadcast moments (`FOUR`, `SIX`, `WICKET`, `50_PARTNERSHIP`, `FIFTY`, `HUNDRED`, `HAT_TRICK`, `LAST_OVER`, `MATCH_WON`) are flagged `shouldSpeak: true`.

### D. Grounded Ask the Match, Coach & Explain Cricket

```mermaid
sequenceDiagram
  participant User as Fan (Text or Web Speech Mic)
  participant API as POST /api/v1/matches/:id/ask
  participant Coach as CoachExplainHelper
  participant Ctx as AskContextBuilder
  participant AI as FreeAIProviderChain

  User->>API: { question }
  API->>Coach: Check Coach / Explain / Win Probability intents
  alt Matches Coach / Explain / Probability (non-injection)
    Coach-->>API: Exact formula + live ball/over reasoning
    API-->>User: 200 Grounded deterministic answer
  else Standard stat / general query
    API->>Ctx: Check 10s cache, injection/SQL & supported stat intent
    alt Injection or Unsupported Metric
      API-->>User: 200 "I don't have enough match data."
    else Valid Match Stat Intent
      Ctx->>AI: Answer ONLY from read-only DB context
      AI-->>API: 200 Grounded reply (or 503 ERR_AI_UNAVAILABLE on outage)
    end
  end
```

---

## 3. Data Model ([`backend/prisma/schema.prisma`](./backend/prisma/schema.prisma))

Core match state is isolated across restarts by `matchCycle`, while `Balls.seq` provides a globally monotonic delivery cursor. `ModerationEvents` is intentionally separate from `Chat` so rejected pre-send messages never pollute public chat history.

```mermaid
erDiagram
  Users ||--o{ RefreshTokens : "owns"
  Users ||--o{ Predictions : "submits"
  Users ||--o{ Leaderboard : "ranks in"
  Users ||--o{ Chat : "posts"
  Users ||--o{ AdminAuditLogs : "records"

  Matches ||--o{ Players : "rosters"
  Matches ||--o{ Balls : "records"
  Matches ||--o{ PlayerStats : "tracks"
  Matches ||--o{ BowlerStats : "tracks"
  Matches ||--o{ InningsSummaries : "summarizes"
  Matches ||--o{ Predictions : "accepts"
  Matches ||--o{ Leaderboard : "aggregates"
  Matches ||--o{ Chat : "hosts"

  Users {
    uuid id PK
    string name
    string email UK
    string passwordHash
    enum role "fan | admin"
    datetime mutedUntil
    string favoriteTeam
    int matchesWatched
  }
  RefreshTokens {
    uuid id PK
    uuid userId FK
    string tokenHash UK
    datetime expiresAt
    datetime revokedAt
  }
  AdminAuditLogs {
    uuid id PK
    uuid adminUserId FK
    string action
    json details
    string ipAddress
  }
  Matches {
    string id PK
    enum status "UPCOMING | LIVE | INNINGS_BREAK | FINISHED"
    string dataSource "SIMULATOR | OFFICIAL_FEED"
    datetime scheduledAt
    boolean simulatorPaused
    int matchCycle
    int innings
    int runs
    int wickets
    int overNumber
    int ballNumber
    int maxOvers
    int maxWickets
  }
  Players {
    uuid id PK
    string matchId FK
    string teamCode
    string teamName
    string playerName
    string role
    int battingOrder
    boolean isCaptain
  }
  Balls {
    uuid id PK
    string matchId FK
    int matchCycle
    int seq UK "Monotonic replay cursor"
    string sourceEventId
    datetime sourceTimestamp
    int innings
    int over
    int ball
    int runs
    int extras
    string extraType
    boolean isLegalDelivery
    boolean wicket
    string dismissalType
    string commentary
    string aiVersion
  }
  PlayerStats {
    uuid id PK
    string matchId FK
    int matchCycle
    int innings
    string playerName
    int runs
    int balls
    int fours
    int sixes
    boolean isOut
  }
  BowlerStats {
    uuid id PK
    string matchId FK
    int matchCycle
    int innings
    string bowlerName
    int legalBalls
    int runsConceded
    int wickets
  }
  InningsSummaries {
    uuid id PK
    string matchId FK
    int matchCycle
    int innings
    json highlights "Max 3 bullets"
    string summaryText
    string aiVersion
  }
  Predictions {
    uuid id PK
    uuid userId FK
    string matchId FK
    int matchCycle
    int innings
    int overNumber
    enum bucket "0-5 | 6-10 | 11+"
    enum status "OPEN | LOCKED | SCORED"
    int points
  }
  Leaderboard {
    uuid id PK
    string matchId FK
    int matchCycle
    uuid userId FK
    int totalPoints
    int correctPredictions
    datetime earliestPredictionAt
  }
  Chat {
    uuid id PK
    string matchId FK
    uuid userId FK
    string message
    enum moderationStatus "PENDING | APPROVED | REJECTED"
    int reportedCount
    string moderatedBy
  }
  OutboxEvents {
    uuid id PK
    string eventName
    json payload
    int attempts
    string lockedBy
    datetime lockedUntil
    datetime processedAt
  }
  PushSubscriptions {
    uuid id PK
    string userId
    string matchId
    string endpoint UK
    string p256dh
    string auth
  }
  ModerationEvents {
    uuid id PK
    string matchId
    string userId
    string userName
    string message
    string reason
    string eventType "BLOCKED_MESSAGE | SPAM_RATE_LIMIT | USER_BAN | USER_UNBAN"
    datetime createdAt
  }
```

### Key Indexes & Constraints

| Model | Constraint / Index | Purpose |
| :--- | :--- | :--- |
| `Balls` | `@unique seq`, `@@unique([matchId, sourceEventId])`, `@@index([matchId, seq])` | Gapless monotonic sequence numbering, idempotent external feed ingestion & fast `?since=<seq>` replay queries |
| `Players` | `@@unique([matchId, teamCode, playerName])` | Idempotent per-team squad roster syncing (`IND` vs `AUS`, etc.) |
| `Predictions` | `@@unique([userId, matchId, matchCycle, innings, overNumber])` | Prevents double predictions per over even under concurrent requests |
| `Predictions` | `@@index([matchId, matchCycle, innings, overNumber, status])` | Fast atomic `OPEN -> LOCKED` update on ball 1 & scoring at over end |
| `Leaderboard` | `@@unique([matchId, matchCycle, userId])`, sorted composite index | Deterministic ranked top-N reads ordered by `(totalPoints DESC, correctPredictions DESC, earliestPredictionAt ASC)` |
| `OutboxEvents` | `@@index([processedAt, lockedUntil, createdAt])` | Safe multi-replica lease claiming and retry draining |
| `PushSubscriptions` | `@unique endpoint`, `@@index([matchId])` | Deduplicated Web Push registrations and fast per-match fan-out |
| `ModerationEvents` | `@@index([createdAt(sort: Desc)])`, `@@index([userId, createdAt(sort: Desc)])` | Fast Moderator Dashboard reads for blocked messages, spam trends, and bans |

---

## 4. Architectural Trade-Offs & Rationale

| Decision | Choice Implemented | Alternative Rejected | Trade-Off & Rationale |
| :--- | :--- | :--- | :--- |
| **WebSocket Transport** | Native `ws` ([`WebSocketHub`](./backend/src/interfaces/ws/WebSocketHub.ts)) | `Socket.IO` | Minimal framing overhead, explicit `REPLAYING -> replayBuffer -> LIVE` state machine, bounded buffer slow-client eviction, and 30s ping/pong. Trade-off: no automatic HTTP long-polling fallback. |
| **Transactional Outbox + Dual-Scope EventBus** | `OutboxEvents` with worker leases + `subscribe` vs. `subscribeFanout` + Redis Pub/Sub | Direct post-commit publish without outbox | Eliminates lost scoring/commentary/broadcast events on crash and prevents duplicate processing across replicas. Trade-off: slight relay polling interval (5s drain fallback) and extra table write inside each ball transaction. |
| **Multi-Language Commentary Pipeline** | Single English base → translate once → cache (`(seq, lang, style, personality, voice)`) | Running 6 separate LLM generations per ball | Cuts LLM cost and latency sharply (100 listeners share 1 cached entry) and pairs cleanly with native-script deterministic fallback templates across `en`, `ta`, `hi`, `te`, `kn`, `ml`. Trade-off: current caches live in process memory (`maxCacheEntries: 800`); Redis-backed audio object storage (S3/CDN) is recommended for full MP3 multi-replica sharing. |
| **Voice Ethics & Broadcast UX** | Generic personalities + key-events-only speech gate + `SpeechSynthesis` | Cloning real commentators or speaking every dot ball | Avoids legal/ethical voice-cloning risk and keeps audio broadcast-like by speaking only `FOUR`, `SIX`, `WICKET`, milestones, hat-tricks, last over, and wins. Trade-off: browser TTS voice quality varies across OS/browser installs. |
| **Match Intelligence & Visualizations** | Server [`MatchInsightsEngine`](./backend/src/domain/MatchInsightsEngine.ts) + client mirror (`deriveLiveMatchIntelligence`) | Pure LLM-generated JSON stats or external Hawkeye service | Guarantees zero hallucinated numbers, zero-lag updates on every WebSocket delivery, and honest telemetry scope labels on Wagon Wheel and Pitch Heat Map (mixed prime hash avoiding multi-match `seq` stride phase-lock). Trade-off: shot sectors and pitch lengths are derived from recorded delivery telemetry rather than physical tracking cameras. |
| **AI Coach & Ask Grounding** | [`CoachExplainHelper`](./backend/src/infrastructure/ai/context/CoachExplainHelper.ts) + read-only [`AskContextBuilder`](./backend/src/infrastructure/ai/context/AskContext.ts) | Open-ended LLM SQL generation / unguarded RAG | Eliminates SQL injection and hallucinated stats while answering Coach/Explain/Win Probability formulas deterministically even offline. Trade-off: narrower supported intent set outside match/cricket domain. |
| **Moderation Audit Isolation** | Separate `ModerationEvents` table + configurable `CHAT_MODERATION_FAIL_MODE` | Inserting rejected messages into `Chat` | Preserves `Chat` table purity and pre-send `422` semantics while giving admins full visibility into blocked messages, rate-limit spam users, and ban/unban history. |
| **Match Report PDF Export** | Semantic report card + `window.print()` with `@media print` CSS | Server-side headless Chromium / PDF library | Zero heavy server dependencies or memory spikes and instant export across modern browsers. Trade-off: visual PDF margins depend slightly on the user's browser print dialog. |
| **Auth Token Storage** | `HttpOnly; SameSite=Lax` refresh cookies + in-memory access JWT + CSRF header | Storing refresh & access JWTs in `localStorage` | Protects long-lived credentials from XSS theft while atomic `consumeRefreshToken` prevents concurrent refresh races. |
| **Local Statistical ML Inference** | Python/NumPy offline trainer ([`ml/train_models.py`](./ml/train_models.py)) → JSON weights → pure TS [`CricketPredictorModel`](./backend/src/domain/ml/CricketPredictorModel.ts) | Separate Python FastAPI microservice | Zero cross-service hops and `< 1 ms` in-process inference inside Node (`617` IPL matches). Trade-off: retraining requires re-running `ml/train_models.py` and committing updated weights. |
| **Offline PWA & Web Push** | Service Worker (`sw.js`) + `localStorage` read-only snapshot + persistent VAPID `PushSubscriptions` | IndexedDB offline write-sync queue | Safe read-only offline viewing with real W3C Web Push support (no ephemeral keys in production). Trade-off: predictions and chat stay disabled offline to avoid stale conflict states. |

---

## 5. Error Response Standard

Every HTTP exception passes through [`errorHandler.middleware.ts`](./backend/src/interfaces/http/middlewares/errorHandler.middleware.ts) and returns:

```json
{
  "success": false,
  "code": "ERR_LOCKED",
  "message": "Prediction Locked",
  "requestId": "uuid"
}
```

| HTTP Status | Error Code | Trigger |
| :--- | :--- | :--- |
| `400` | `ERR_VALIDATION` / `ERR_BAD_REQUEST` | Zod payload validation error or malformed JSON |
| `401` | `ERR_UNAUTHORIZED` | Missing, invalid, expired, or blacklisted JWT |
| `403` | `ERR_FORBIDDEN` | Insufficient RBAC role or user currently muted/banned in chat |
| `404` | `ERR_NOT_FOUND` | Unknown route, match ID, or ball sequence |
| `409` | `ERR_CONFLICT` | Duplicate email signup or duplicate prediction for same `(matchCycle, innings, over)` |
| `413` | `ERR_PAYLOAD_TOO_LARGE` | Ask Match question > 500 characters |
| `422` | `ERR_UNPROCESSABLE` | Chat message blocked by local blocklist or AI moderation |
| `423` | `ERR_LOCKED` | Prediction submitted once ball 1 of that over has started |
| `429` | `ERR_RATE_LIMITED` | Fan chat exceeded 5 messages / 10s sliding window or route rate limiter |
| `503` | `ERR_AI_UNAVAILABLE` / `ERR_DATABASE_UNAVAILABLE` | Ask Match AI provider outage or PostgreSQL connection drop |
