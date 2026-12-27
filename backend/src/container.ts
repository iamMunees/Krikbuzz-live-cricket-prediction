import type { PrismaClient } from '@prisma/client';
import type { ConnectionOptions } from 'bullmq';
import { Router } from 'express';
import { AdminApplicationService } from './application/services/AdminApplicationService';
import { AskMatchApplicationService } from './application/services/AskMatchApplicationService';
import { AuthApplicationService } from './application/services/AuthApplicationService';
import { ChatApplicationService } from './application/services/ChatApplicationService';
import { CommentaryApplicationService } from './application/services/CommentaryApplicationService';
import { FeedIngestionApplicationService } from './application/services/FeedIngestionApplicationService';
import { InningsSummaryApplicationService } from './application/services/InningsSummaryApplicationService';
import { PredictionApplicationService } from './application/services/PredictionApplicationService';
import { ProfileApplicationService } from './application/services/ProfileApplicationService';
import { SimulatorApplicationService } from './application/services/SimulatorApplicationService';
import { VoiceCommentaryService } from './application/services/VoiceCommentaryService';
import { getEnv, type EnvConfig } from './config/env';
import { getFeatureFlags } from './config/features';
import { getConfiguredLiveMatchIds } from './config/matches';
import { ChatModerator } from './domain/ChatModerator';
import { FreeAIProviderChain } from './infrastructure/ai/providers/FreeAIProviderChain';
import { EventBus } from './infrastructure/events/EventBus';
import { OutboxRelay } from './infrastructure/events/OutboxRelay';
import { RedisEventBridge } from './infrastructure/events/RedisEventBridge';
import { ExternalFeedPoller } from './infrastructure/feeds/ExternalFeedPoller';
import { PushNotificationChannel } from './infrastructure/notification/push/PushNotificationChannel';
import { WebSocketNotificationChannel } from './infrastructure/notification/websocket/WebSocketNotificationChannel';
import { MetricsRegistry } from './infrastructure/observability/metrics';
import { AuditCommandRepository } from './infrastructure/repositories/AuditCommandRepository';
import { BallCommandRepository } from './infrastructure/repositories/BallCommandRepository';
import { BallQueryRepository } from './infrastructure/repositories/BallQueryRepository';
import {
  ChatCommandRepository,
  ChatQueryRepository,
} from './infrastructure/repositories/ChatRepository';
import {
  LeaderboardCommandRepository,
  LeaderboardQueryRepository,
} from './infrastructure/repositories/LeaderboardRepository';
import { MatchCommandRepository } from './infrastructure/repositories/MatchCommandRepository';
import { MatchQueryRepository } from './infrastructure/repositories/MatchQueryRepository';
import {
  PredictionCommandRepository,
  PredictionQueryRepository,
} from './infrastructure/repositories/PredictionRepository';
import { PushSubscriptionRepository } from './infrastructure/repositories/PushSubscriptionRepository';
import { UserCommandRepository } from './infrastructure/repositories/UserCommandRepository';
import { UserQueryRepository } from './infrastructure/repositories/UserQueryRepository';
import {
  CacheScheduler,
  CleanupScheduler,
  RetryScheduler,
} from './infrastructure/scheduler/MaintenanceSchedulers';
import { MatchScheduler } from './infrastructure/scheduler/MatchScheduler';
import { JwtBlacklistStore } from './infrastructure/security/JwtBlacklistStore';
import { SlidingWindowRateLimiter } from './infrastructure/security/SlidingWindowRateLimiter';
import { createAdminController } from './interfaces/http/controllers/admin.controller';
import { createAskController } from './interfaces/http/controllers/ask.controller';
import { authenticate, authorize } from './interfaces/http/middlewares/auth.middleware';
import { validateBody } from './interfaces/http/middlewares/validate.middleware';
import { createAdminRouter } from './interfaces/http/routes/v1/admin.routes';
import { createAuthRouter } from './interfaces/http/routes/v1/auth.routes';
import { createChatRouter } from './interfaces/http/routes/v1/chat.routes';
import { createMatchRouter } from './interfaces/http/routes/v1/match.routes';
import { createNotificationRouter } from './interfaces/http/routes/v1/notification.routes';
import {
  createLeaderboardRouter,
  createPredictionRouter,
} from './interfaces/http/routes/v1/prediction.routes';
import { createProfileRouter } from './interfaces/http/routes/v1/profile.routes';
import { adminSimulateSchema } from './interfaces/http/validators/admin.validator';
import { validateAskBody } from './interfaces/http/validators/ask.validator';
import { WebSocketHub } from './interfaces/ws/WebSocketHub';

export interface AppContainer {
  eventBus: EventBus;
  redisBridge: RedisEventBridge;
  outboxRelay: OutboxRelay;
  metrics: MetricsRegistry;
  wsHub: WebSocketHub;
  matchScheduler: MatchScheduler;
  maintenanceSchedulers: {
    retry: RetryScheduler;
    cleanup: CleanupScheduler;
    cache: CacheScheduler;
  };
  simulatorService: SimulatorApplicationService;
  feedIngestionService: FeedIngestionApplicationService;
  externalFeedPoller: ExternalFeedPoller | null;
  commentaryService: CommentaryApplicationService;
  v1Router: Router;
  mountCompatibilityRoutes: (app: import('express').Express) => void;
}

function toBullMqConnection(redisUrl?: string): ConnectionOptions | null {
  if (!redisUrl) return null;
  try {
    const parsed = new URL(redisUrl);
    return {
      host: parsed.hostname || '127.0.0.1',
      port: parsed.port ? Number(parsed.port) : 6379,
      ...(parsed.username ? { username: decodeURIComponent(parsed.username) } : {}),
      ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
      ...(parsed.pathname && parsed.pathname !== '/'
        ? { db: Number(parsed.pathname.slice(1)) || 0 }
        : {}),
      ...(parsed.protocol === 'rediss:' ? { tls: {} } : {}),
      maxRetriesPerRequest: null,
    };
  } catch {
    return null;
  }
}

/**
 * Composes the full Clean Architecture dependency graph using Prisma CQRS repositories.
 */
export function buildApplicationContainer(
  prisma: PrismaClient,
  env: EnvConfig = getEnv(),
): AppContainer {
  const features = getFeatureFlags();
  const eventBus = new EventBus();
  const redisBridge = new RedisEventBridge(env.REDIS_URL, {
    multiInstanceRequired: env.MULTI_INSTANCE,
  });
  const metrics = new MetricsRegistry();

  // CQRS Repositories
  const userQueryRepo = new UserQueryRepository(prisma);
  const userCommandRepo = new UserCommandRepository(prisma);
  const matchQueryRepo = new MatchQueryRepository(prisma);
  const matchCommandRepo = new MatchCommandRepository(prisma);
  const outboxRelay = new OutboxRelay(matchCommandRepo, eventBus);
  const ballQueryRepo = new BallQueryRepository(prisma);
  const ballCommandRepo = new BallCommandRepository(prisma);
  const predictionQueryRepo = new PredictionQueryRepository(prisma);
  const predictionCommandRepo = new PredictionCommandRepository(prisma);
  const leaderboardQueryRepo = new LeaderboardQueryRepository(prisma);
  const leaderboardCommandRepo = new LeaderboardCommandRepository(prisma);
  const chatQueryRepo = new ChatQueryRepository(prisma);
  const chatCommandRepo = new ChatCommandRepository(prisma);
  const auditRepo = new AuditCommandRepository(prisma);

  const getRedisClient = () => redisBridge.getClient();
  const jwtBlacklist = new JwtBlacklistStore(getRedisClient);
  const chatRateLimiter = new SlidingWindowRateLimiter(5, 10000, getRedisClient);

  const aiProvider = new FreeAIProviderChain({
    primaryProvider: env.AI_PROVIDER,
    modelOverride: env.AI_MODEL,
    groqApiKey: env.GROQ_API_KEY,
    geminiApiKey: env.GEMINI_API_KEY,
    cerebrasApiKey: env.CEREBRAS_API_KEY,
    openRouterApiKey: env.OPENROUTER_API_KEY,
    ollamaBaseUrl: env.OLLAMA_BASE_URL,
    maxRetries: 1,
  });

  // Application Services
  const authService = new AuthApplicationService(userQueryRepo, userCommandRepo, jwtBlacklist, {
    jwtSecret: env.JWT_SECRET,
    jwtExpires: env.JWT_EXPIRES,
    refreshTokenDays: env.REFRESH_TOKEN_EXPIRES_DAYS,
  });

  const simulatorService = new SimulatorApplicationService(
    matchQueryRepo,
    matchCommandRepo,
    eventBus,
    {
      maxOvers: env.MATCH_MAX_OVERS,
      maxWickets: env.MATCH_MAX_WICKETS,
      outboxRelay,
      autoRestartOnFinish: env.AUTO_RESTART_ON_FINISH,
    },
  );

  const feedIngestionService = new FeedIngestionApplicationService(
    matchQueryRepo,
    matchCommandRepo,
    eventBus,
    { outboxRelay },
  );

  const predictionService = new PredictionApplicationService(
    matchQueryRepo,
    predictionQueryRepo,
    predictionCommandRepo,
    leaderboardQueryRepo,
    leaderboardCommandRepo,
    eventBus,
  );
  predictionService.registerEventHandlers();

  const chatModerator = new ChatModerator(
    aiProvider,
    1000,
    undefined,
    env.CHAT_MODERATION_FAIL_MODE,
  );
  const chatService = new ChatApplicationService(
    matchQueryRepo,
    userQueryRepo,
    chatQueryRepo,
    chatCommandRepo,
    chatRateLimiter,
    chatModerator,
    eventBus,
    { chatEnabled: features.chat, aiEnabled: features.ai },
    userCommandRepo,
  );

  const commentaryService = new CommentaryApplicationService(
    ballCommandRepo,
    aiProvider,
    eventBus,
    {
      enabled: features.commentary && features.ai,
      timeoutMs: env.AI_TIMEOUT_MS,
      mode: env.COMMENTARY_MODE,
      redisConnection: toBullMqConnection(env.REDIS_URL),
    },
  );
  commentaryService.registerEventHandlers();

  const askService = new AskMatchApplicationService(matchQueryRepo, aiProvider, eventBus, {
    timeoutMs: env.AI_TIMEOUT_MS,
    ballQueryRepo,
  });
  askService.registerEventHandlers();

  const summaryService = new InningsSummaryApplicationService(
    matchQueryRepo,
    matchCommandRepo,
    aiProvider,
    eventBus,
    { enabled: features.ai, timeoutMs: env.AI_TIMEOUT_MS },
  );
  summaryService.registerEventHandlers();

  const adminService = new AdminApplicationService(simulatorService, matchCommandRepo, auditRepo);
  const profileService = new ProfileApplicationService(
    userQueryRepo,
    userCommandRepo,
    predictionQueryRepo,
    chatQueryRepo,
  );
  const voiceCommentaryService = new VoiceCommentaryService(aiProvider, {
    timeoutMs: Math.min(3500, env.AI_TIMEOUT_MS),
    maxCacheEntries: 800,
  });

  // WebSocket Gateway + Notification Channel
  const wsHub = new WebSocketHub(matchQueryRepo, matchCommandRepo, ballQueryRepo, {
    path: '/ws',
    heartbeatMs: env.WS_HEARTBEAT_MS,
    allowedOrigin: env.CORS_ORIGIN,
    jwtSecret: env.JWT_SECRET,
    maxConnections: env.WS_MAX_CONNECTIONS,
    maxBufferedBytes: env.WS_MAX_BUFFERED_BYTES,
  });
  const wsChannel = new WebSocketNotificationChannel(wsHub);
  wsChannel.registerEventHandlers(eventBus);

  const pushRepo = new PushSubscriptionRepository(prisma);
  const pushChannel = new PushNotificationChannel({
    vapidPublicKey: env.VAPID_PUBLIC_KEY,
    vapidPrivateKey: env.VAPID_PRIVATE_KEY,
    vapidSubject: env.VAPID_SUBJECT,
    isProduction: env.NODE_ENV === 'production',
    enabled: features.notification,
    repo: pushRepo,
  });
  pushChannel.registerEventHandlers(eventBus);

  const externalFeedPoller =
    env.MATCH_SOURCE_MODE === 'feed' && env.LIVE_FEED_URL
      ? new ExternalFeedPoller(feedIngestionService, {
          feedUrl: env.LIVE_FEED_URL,
          matchId: env.LIVE_FEED_MATCH_ID,
          provider: env.LIVE_FEED_PROVIDER,
          apiKey: env.LIVE_FEED_API_KEY,
          staleThresholdMs: env.LIVE_FEED_STALE_MS,
        })
      : null;

  // Schedulers
  const matchScheduler = new MatchScheduler(
    simulatorService,
    env.BALL_INTERVAL_MS,
    (key, ttl) => redisBridge.acquireLock(key, ttl),
    getConfiguredLiveMatchIds(env),
    {
      matchCommandRepo,
      simulatorEnabled: env.SIMULATOR_ENABLED && env.MATCH_SOURCE_MODE === 'simulator',
      externalFeedPoller,
      feedMatchId: env.LIVE_FEED_MATCH_ID,
    },
  );
  const retryScheduler = new RetryScheduler(async () => {
    await outboxRelay.drainOnce();
    const feedStatus = externalFeedPoller?.getStatus();
    metrics.syncRuntimeGauges({
      ws: wsHub.getMetrics(),
      aiQueueLength: commentaryService.getQueueLength(),
      ...(feedStatus
        ? {
            feedStale: feedStatus.stale,
            feedConsecutiveFailures: feedStatus.consecutiveFailures,
          }
        : {}),
    });
  }, 5000);
  const cleanupScheduler = new CleanupScheduler(async () => {
    await prisma.refreshTokens.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  }, 300000);
  const cacheScheduler = new CacheScheduler(async () => {
    predictionService.invalidateLeaderboardCache();
  }, 30000);

  // HTTP Routers
  const requireAuth = authenticate({ jwtSecret: env.JWT_SECRET, jwtBlacklist });
  const requireAdmin = authorize('admin');
  const askController = createAskController(askService, { matchQueryRepo, ballQueryRepo });

  const authRouter = createAuthRouter(authService, requireAuth, {
    corsOrigin: env.CORS_ORIGIN,
    isProduction: env.NODE_ENV === 'production',
    refreshTokenDays: env.REFRESH_TOKEN_EXPIRES_DAYS,
  });
  const matchRouter = createMatchRouter({
    matchQueryRepo,
    matchCommandRepo,
    ballQueryRepo,
    voiceCommentaryService,
    askHandler: [validateAskBody, askController.askMatch],
    getOnlineFans: () => wsHub.getMetrics().connectedUsers,
    ballIntervalMs: env.BALL_INTERVAL_MS,
  });
  const predictionRouter = createPredictionRouter(predictionService, requireAuth);
  const leaderboardRouter = createLeaderboardRouter(predictionService);
  const chatRouter = createChatRouter(chatService, requireAuth, requireAdmin);
  const notificationRouter = createNotificationRouter({ pushRepo, pushChannel });
  const adminRouter = createAdminRouter({
    adminService,
    feedIngestionService,
    requireAuth,
    requireAdmin,
    wsHub,
    commentaryService,
    metrics,
  });
  const profileRouter = createProfileRouter(profileService, requireAuth);
  const adminController = createAdminController({
    adminService,
    feedIngestionService,
    wsHub,
    commentaryService,
    metrics,
  });

  const v1Router = Router();
  v1Router.use('/auth', authRouter);
  v1Router.use('/matches', matchRouter);
  v1Router.use('/predictions', predictionRouter);
  v1Router.use('/leaderboard', leaderboardRouter);
  v1Router.use('/chat', chatRouter);
  v1Router.use('/notifications', notificationRouter);
  v1Router.use('/admin', adminRouter);
  v1Router.use('/profile', profileRouter);
  v1Router.post(
    '/simulate',
    requireAuth,
    requireAdmin,
    validateBody(adminSimulateSchema),
    adminController.simulate,
  );

  const mountCompatibilityRoutes = (expressApp: import('express').Express): void => {
    expressApp.use('/api/auth', authRouter);
    expressApp.use('/api/matches', matchRouter);
    expressApp.use('/api/predictions', predictionRouter);
    expressApp.use('/api/prediction', predictionRouter);
    expressApp.use('/api/leaderboard', leaderboardRouter);
    expressApp.use('/api/chat', chatRouter);
    expressApp.post(
      '/api/simulate',
      requireAuth,
      requireAdmin,
      validateBody(adminSimulateSchema),
      adminController.simulate,
    );
    expressApp.post(
      '/simulate',
      requireAuth,
      requireAdmin,
      validateBody(adminSimulateSchema),
      adminController.simulate,
    );
  };

  return {
    eventBus,
    redisBridge,
    outboxRelay,
    metrics,
    wsHub,
    matchScheduler,
    maintenanceSchedulers: {
      retry: retryScheduler,
      cleanup: cleanupScheduler,
      cache: cacheScheduler,
    },
    simulatorService,
    feedIngestionService,
    externalFeedPoller,
    commentaryService,
    v1Router,
    mountCompatibilityRoutes,
  };
}
