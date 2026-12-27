import dotenv from 'dotenv';
import { z } from 'zod';

const optionalNonEmpty = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().trim().optional(),
);

const booleanFlag = (defaultValue: boolean) =>
  z.preprocess((value) => {
    if (value === undefined || value === '') return defaultValue;
    if (value === 'true' || value === true) return true;
    if (value === 'false' || value === false) return false;
    return value;
  }, z.boolean());

const SAMPLE_SECRETS = new Set([
  'replace-with-a-strong-random-secret',
  'change-this-in-production',
  'secret',
  'jwt-secret',
  'super-secret',
  'password',
]);

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z.coerce
        .number({ message: 'PORT must be a valid integer between 1 and 65535' })
        .int()
        .min(1)
        .max(65535)
        .default(5000),
    ),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    CORS_ORIGIN: z.string().trim().default('*'),
    DATABASE_URL: z
      .string({ message: 'DATABASE_URL is required' })
      .trim()
      .min(1, 'DATABASE_URL is required'),
    DATABASE_URL_UNPOOLED: optionalNonEmpty,
    DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
    DB_POOL_IDLE_TIMEOUT_MS: z.coerce.number().int().min(1000).default(30000),
    DB_CONNECTION_TIMEOUT_MS: z.coerce.number().int().min(500).default(5000),
    JWT_SECRET: z
      .string({ message: 'JWT_SECRET is required' })
      .trim()
      .min(12, 'JWT_SECRET must be at least 12 characters'),
    JWT_EXPIRES: z.string().trim().min(1).default('1h'),
    REFRESH_TOKEN_EXPIRES_DAYS: z.coerce.number().int().min(1).max(90).default(7),
    REDIS_URL: optionalNonEmpty,
    MULTI_INSTANCE: booleanFlag(false),
    WS_HEARTBEAT_MS: z.coerce.number().int().min(1000).default(30000),
    WS_MAX_CONNECTIONS: z.coerce.number().int().min(10).max(50000).default(2000),
    WS_MAX_BUFFERED_BYTES: z.coerce.number().int().min(4096).max(16777216).default(1048576),
    BALL_INTERVAL_MS: z.coerce.number().int().min(100).default(3000),
    MATCH_MAX_OVERS: z.coerce.number().int().min(1).max(50).default(20),
    MATCH_MAX_WICKETS: z.coerce.number().int().min(1).max(10).default(10),
    SIMULATOR_ENABLED: booleanFlag(false),
    MATCH_SOURCE_MODE: z.enum(['simulator', 'feed']).default('simulator'),
    LIVE_FEED_PROVIDER: z.enum(['generic', 'cricapi']).default('generic'),
    LIVE_FEED_URL: optionalNonEmpty,
    LIVE_FEED_API_KEY: optionalNonEmpty,
    LIVE_FEED_MATCH_ID: z.string().trim().min(1).default('demo'),
    LIVE_FEED_STALE_MS: z.coerce.number().int().min(5000).default(60000),
    AUTO_RESTART_ON_FINISH: booleanFlag(true),
    CHAT_MODERATION_FAIL_MODE: z.enum(['open', 'closed']).optional(),
    SEED_ALLOW_ADMIN: booleanFlag(false),
    VAPID_PUBLIC_KEY: optionalNonEmpty,
    VAPID_PRIVATE_KEY: optionalNonEmpty,
    VAPID_SUBJECT: z.string().trim().default('mailto:alerts@livecricket.local'),
    DEFAULT_MATCH_ID: z.string().trim().min(1).default('demo'),
    MATCH_TITLE: optionalNonEmpty,
    MATCH_COMPETITION: optionalNonEmpty,
    MATCH_VENUE: optionalNonEmpty,
    MATCH_FORMAT: optionalNonEmpty,
    MATCH_HOME_CODE: optionalNonEmpty,
    MATCH_HOME_NAME: optionalNonEmpty,
    MATCH_AWAY_CODE: optionalNonEmpty,
    MATCH_AWAY_NAME: optionalNonEmpty,
    MATCH_CATALOG_JSON: optionalNonEmpty,
    AI_PROVIDER: z
      .enum(['groq', 'gemini', 'cerebras', 'openrouter', 'ollama', 'mock'])
      .default('groq'),
    AI_MODEL: optionalNonEmpty,
    AI_TIMEOUT_MS: z.coerce.number().int().min(500).max(30000).default(5000),
    COMMENTARY_MODE: z.enum(['every_ball', 'key_events']).default('every_ball'),
    GROQ_API_KEY: optionalNonEmpty,
    GEMINI_API_KEY: optionalNonEmpty,
    CEREBRAS_API_KEY: optionalNonEmpty,
    OPENROUTER_API_KEY: optionalNonEmpty,
    OLLAMA_BASE_URL: optionalNonEmpty,
    FEATURE_COMMENTARY: booleanFlag(true),
    FEATURE_CHAT: booleanFlag(true),
    FEATURE_AI: booleanFlag(true),
    FEATURE_NOTIFICATION: booleanFlag(true),
    FEATURE_PWA: booleanFlag(true),
  })
  .transform((val) => ({
    ...val,
    CHAT_MODERATION_FAIL_MODE:
      val.CHAT_MODERATION_FAIL_MODE ??
      (val.NODE_ENV === 'production' ? ('closed' as const) : ('open' as const)),
  }))
  .superRefine((val, ctx) => {
    if (val.NODE_ENV !== 'production') return;

    if (val.JWT_SECRET.length < 32 || SAMPLE_SECRETS.has(val.JWT_SECRET.toLowerCase())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_SECRET'],
        message: 'Production JWT_SECRET must be at least 32 characters and not a sample value',
      });
    }

    if (val.CORS_ORIGIN === '*') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['CORS_ORIGIN'],
        message: 'Production CORS_ORIGIN must specify explicit origin(s), not "*"',
      });
    }

    if (val.MULTI_INSTANCE && !val.REDIS_URL) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['REDIS_URL'],
        message: 'REDIS_URL is required when MULTI_INSTANCE=true',
      });
    }

    if (val.FEATURE_NOTIFICATION && (!val.VAPID_PUBLIC_KEY || !val.VAPID_PRIVATE_KEY)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['VAPID_PUBLIC_KEY'],
        message:
          'Production VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are required when FEATURE_NOTIFICATION=true',
      });
    }

    if (val.FEATURE_AI) {
      const keyMap: Record<string, string | undefined> = {
        groq: val.GROQ_API_KEY,
        gemini: val.GEMINI_API_KEY,
        cerebras: val.CEREBRAS_API_KEY,
        openrouter: val.OPENROUTER_API_KEY,
      };
      if (val.AI_PROVIDER in keyMap && !keyMap[val.AI_PROVIDER]) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['AI_PROVIDER'],
          message: `Missing API key for configured production AI_PROVIDER=${val.AI_PROVIDER}`,
        });
      }
    }
  });

export type EnvConfig = z.infer<typeof envSchema>;

let cachedEnv: EnvConfig | null = null;

/**
 * Validates raw environment variables against the strict application schema.
 */
export function parseEnv(rawEnv: NodeJS.ProcessEnv): EnvConfig {
  const result = envSchema.safeParse(rawEnv);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Environment validation failed: ${details}`);
  }
  return result.data;
}

/**
 * Loads `.env` once and validates required runtime environment variables.
 */
export function loadEnv(options?: { reload?: boolean }): EnvConfig {
  if (cachedEnv && !options?.reload) {
    return cachedEnv;
  }

  dotenv.config({ quiet: true });
  cachedEnv = parseEnv(process.env);
  return cachedEnv;
}

/**
 * Returns the validated environment config, loading on demand if needed.
 */
export function getEnv(): EnvConfig {
  return cachedEnv ?? loadEnv();
}
