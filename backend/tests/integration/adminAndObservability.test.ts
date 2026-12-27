import express from 'express';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { createApp } from '../../src/app';
import { AdminApplicationService } from '../../src/application/services/AdminApplicationService';
import { AuthApplicationService } from '../../src/application/services/AuthApplicationService';
import { SimulatorApplicationService } from '../../src/application/services/SimulatorApplicationService';
import { EventBus } from '../../src/infrastructure/events/EventBus';
import { MetricsRegistry } from '../../src/infrastructure/observability/metrics';
import { InMemoryAuditRepository } from '../../src/infrastructure/repositories/AuditCommandRepository';
import { InMemoryMatchRepository } from '../../src/infrastructure/repositories/inMemory/InMemoryMatchRepository';
import { InMemoryUserRepository } from '../../src/infrastructure/repositories/inMemory/InMemoryUserRepository';
import { JwtBlacklistStore } from '../../src/infrastructure/security/JwtBlacklistStore';
import { authenticate, authorize } from '../../src/interfaces/http/middlewares/auth.middleware';
import { createAdminRouter } from '../../src/interfaces/http/routes/v1/admin.routes';

const JWT_SECRET = 'test-admin-secret';

describe('Admin APIs, Audit Logs, Swagger, Prometheus & Multi-Instance EventBus (Stages 8-9)', () => {
  it('enforces admin RBAC, logs AdminAuditLogs, serves /api/docs.json, /metrics, and /health', async () => {
    const userRepo = new InMemoryUserRepository();
    const matchRepo = new InMemoryMatchRepository();
    const auditRepo = new InMemoryAuditRepository();
    const bus = new EventBus();
    const blacklist = new JwtBlacklistStore();
    const metrics = new MetricsRegistry();

    const authService = new AuthApplicationService(userRepo, userRepo, blacklist, {
      jwtSecret: JWT_SECRET,
      jwtExpires: '1h',
      refreshTokenDays: 7,
      bcryptRounds: 4,
    });
    const simulator = new SimulatorApplicationService(matchRepo, matchRepo, bus);
    await simulator.ensureDemoMatch();

    const adminService = new AdminApplicationService(simulator, matchRepo, auditRepo);
    const requireAuth = authenticate({ jwtSecret: JWT_SECRET, jwtBlacklist: blacklist });
    const requireAdmin = authorize('admin');

    const router = express.Router();
    router.use('/admin', createAdminRouter({ adminService, requireAuth, requireAdmin, metrics }));

    const app = createApp({
      enableHttpLogger: false,
      enableSecurityMiddleware: true,
      metrics,
      extraApiRouter: router,
      readinessProbe: async () => ({ databaseConnected: true, redisStatus: 'connected' }),
    });

    const fan = await authService.signup({
      name: 'Fan',
      email: 'fan@test.com',
      password: 'Password@123',
    });

    const passwordHash = await bcrypt.hash('Password@123', 4);
    await userRepo.createUser({
      name: 'Admin',
      email: 'admin@test.com',
      passwordHash,
      role: 'admin',
    });
    const admin = await authService.login({
      email: 'admin@test.com',
      password: 'Password@123',
    });

    // Fan blocked on admin simulate & metrics
    expect(
      (
        await request(app)
          .post('/api/v1/admin/simulate')
          .set('Authorization', `Bearer ${fan.token}`)
          .send({ action: 'step' })
      ).status,
    ).toBe(403);

    // Admin steps match and records audit log
    const simRes = await request(app)
      .post('/api/v1/admin/simulate')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ action: 'step', outcome: 6 });
    expect(simRes.status).toBe(200);
    expect(simRes.body.ballSeq).toBe(1);
    expect(auditRepo.logs).toHaveLength(1);
    expect(auditRepo.logs[0].action).toBe('simulate:step');

    // Extended /health + Stage 1 /api/health compatibility
    const extHealth = await request(app).get('/health');
    expect(extHealth.status).toBe(200);
    expect(extHealth.body).toMatchObject({
      status: 'ok',
      database: 'connected',
      redis: 'connected',
    });

    const stage1Health = await request(app).get('/api/health');
    expect(stage1Health.status).toBe(200);
    expect(stage1Health.body).toEqual({ status: 'ok' });

    // OpenAPI spec & Prometheus metrics + Security headers (Helmet)
    const specRes = await request(app).get('/api/docs.json');
    expect(specRes.status).toBe(200);
    expect(specRes.body.openapi).toBe('3.0.3');
    expect(specRes.headers['x-content-type-options']).toBe('nosniff');

    const promRes = await request(app).get('/metrics');
    expect(promRes.status).toBe(200);
    expect(promRes.text).toContain('livecricket_http_requests_total');
  });

  it('G1 TC-6 & TC-7: bridges events cleanly across two backend EventBus instances without duplicate self-delivery', async () => {
    const bus1 = new EventBus();
    const bus2 = new EventBus();

    const received1: number[] = [];
    const received2: number[] = [];

    bus1.subscribe('BallCreated', (ev) => {
      received1.push(ev.seq);
    });
    bus2.subscribe('BallCreated', (ev) => {
      received2.push(ev.seq);
    });

    // Simulate Redis Pub/Sub bridge forwarding bus1 -> bus2 (and bus2 -> bus1)
    bus1.setExternalPublisher(async (event, payload) => {
      await bus2.dispatchLocal(event, payload);
    });
    bus2.setExternalPublisher(async (event, payload) => {
      await bus1.dispatchLocal(event, payload);
    });

    await bus1.publish('BallCreated', {
      matchId: 'demo',
      matchCycle: 1,
      seq: 42,
      innings: 1,
      over: 6,
      ball: 6,
      runs: 4,
      extras: 0,
      wicket: false,
      batsmanName: 'Virat Kohli',
      bowlerName: 'Jasprit Bumrah',
      scoreRuns: 55,
      scoreWickets: 1,
      isOverFirstBall: false,
      isOverComplete: true,
      timestamp: new Date().toISOString(),
    });

    expect(received1).toEqual([42]);
    expect(received2).toEqual([42]);
  });
});
