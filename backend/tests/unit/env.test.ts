import { parseEnv } from '../../src/config/env';

describe('Environment validation (Stage 1 Test 6)', () => {
  const validEnv: NodeJS.ProcessEnv = {
    DATABASE_URL: 'postgresql://postgres:secret@localhost:5432/livecricket?schema=public',
    JWT_SECRET: 'super-secret-jwt-key',
    PORT: '5000',
  };

  it('parses valid required environment variables with defaults', () => {
    const parsed = parseEnv(validEnv);
    expect(parsed.DATABASE_URL).toBe(validEnv.DATABASE_URL);
    expect(parsed.JWT_SECRET).toBe(validEnv.JWT_SECRET);
    expect(parsed.PORT).toBe(5000);
    expect(parsed.FEATURE_AI).toBe(true);
  });

  it('fails fast with a clear error when JWT_SECRET is missing', () => {
    const envWithoutJwt = { ...validEnv };
    delete envWithoutJwt.JWT_SECRET;

    expect(() => parseEnv(envWithoutJwt)).toThrow(/JWT_SECRET/);
  });

  it('fails fast with a clear error when DATABASE_URL is missing', () => {
    const envWithoutDb = { ...validEnv };
    delete envWithoutDb.DATABASE_URL;

    expect(() => parseEnv(envWithoutDb)).toThrow(/DATABASE_URL/);
  });

  it('rejects non-numeric PORT values', () => {
    expect(() => parseEnv({ ...validEnv, PORT: 'not-a-port' })).toThrow(/PORT/);
  });

  it('rejects weak/sample JWT secrets, wildcard CORS, missing Redis in multi-instance, and missing AI keys in production', () => {
    expect(() =>
      parseEnv({
        ...validEnv,
        NODE_ENV: 'production',
        JWT_SECRET: 'replace-with-a-strong-random-secret',
        CORS_ORIGIN: 'https://livecricket.example',
        AI_PROVIDER: 'mock',
      }),
    ).toThrow(/JWT_SECRET/);

    expect(() =>
      parseEnv({
        ...validEnv,
        NODE_ENV: 'production',
        JWT_SECRET: 'a-very-strong-production-secret-at-least-32-chars',
        CORS_ORIGIN: '*',
        AI_PROVIDER: 'mock',
      }),
    ).toThrow(/CORS_ORIGIN/);

    expect(() =>
      parseEnv({
        ...validEnv,
        NODE_ENV: 'production',
        JWT_SECRET: 'a-very-strong-production-secret-at-least-32-chars',
        CORS_ORIGIN: 'https://livecricket.example',
        MULTI_INSTANCE: 'true',
        AI_PROVIDER: 'mock',
      }),
    ).toThrow(/REDIS_URL/);

    expect(() =>
      parseEnv({
        ...validEnv,
        NODE_ENV: 'production',
        JWT_SECRET: 'a-very-strong-production-secret-at-least-32-chars',
        CORS_ORIGIN: 'https://livecricket.example',
        AI_PROVIDER: 'groq',
        FEATURE_AI: 'true',
      }),
    ).toThrow(/AI_PROVIDER/);

    expect(() =>
      parseEnv({
        ...validEnv,
        NODE_ENV: 'production',
        JWT_SECRET: 'a-very-strong-production-secret-at-least-32-chars',
        CORS_ORIGIN: 'https://livecricket.example',
        AI_PROVIDER: 'mock',
        FEATURE_NOTIFICATION: 'true',
      }),
    ).toThrow(/VAPID_PUBLIC_KEY/);

    const okProd = parseEnv({
      ...validEnv,
      NODE_ENV: 'production',
      JWT_SECRET: 'a-very-strong-production-secret-at-least-32-chars',
      CORS_ORIGIN: 'https://livecricket.example',
      MULTI_INSTANCE: 'true',
      REDIS_URL: 'redis://redis:6379',
      AI_PROVIDER: 'groq',
      GROQ_API_KEY: 'gsk_test_123',
      VAPID_PUBLIC_KEY:
        'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U',
      VAPID_PRIVATE_KEY: 'prod-vapid-private-key-secret',
    });
    expect(okProd.MULTI_INSTANCE).toBe(true);
    expect(okProd.NODE_ENV).toBe('production');
    expect(okProd.CHAT_MODERATION_FAIL_MODE).toBe('closed');
  });
});
