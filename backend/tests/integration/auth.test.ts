import bcrypt from 'bcrypt';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { AuthApplicationService } from '../../src/application/services/AuthApplicationService';
import { createApp } from '../../src/app';
import { InMemoryUserRepository } from '../../src/infrastructure/repositories/inMemory/InMemoryUserRepository';
import { JwtBlacklistStore } from '../../src/infrastructure/security/JwtBlacklistStore';
import { authenticate, authorize } from '../../src/interfaces/http/middlewares/auth.middleware';
import { createAuthRouter } from '../../src/interfaces/http/routes/v1/auth.routes';

const JWT_SECRET = 'test-auth-secret';

function createAuthTestApp() {
  const userRepo = new InMemoryUserRepository();
  const blacklist = new JwtBlacklistStore();
  const authService = new AuthApplicationService(userRepo, userRepo, blacklist, {
    jwtSecret: JWT_SECRET,
    jwtExpires: '1h',
    refreshTokenDays: 7,
    bcryptRounds: 4, // fast rounds for test speed; still outputs $2b$ bcrypt hash
  });

  const requireAuth = authenticate({ jwtSecret: JWT_SECRET, jwtBlacklist: blacklist });
  const authRouter = createAuthRouter(authService, requireAuth);

  const testRouter = express.Router();
  testRouter.use('/auth', authRouter);
  testRouter.post('/simulate', requireAuth, authorize('admin'), (_req, res) => {
    res.status(200).json({ status: 'ok', message: 'Simulation triggered' });
  });

  const app = createApp({
    enableHttpLogger: false,
    extraApiRouter: testRouter,
    mountBeforeErrorHandlers: (expressApp) => {
      expressApp.use('/api/auth', authRouter);
      expressApp.post('/simulate', requireAuth, authorize('admin'), (_req, res) => {
        res.status(200).json({ status: 'ok' });
      });
    },
  });

  return { app, userRepo };
}

describe('Auth & RBAC (M1 TC-1 through TC-16 + refresh/logout)', () => {
  it('TC-1..TC-5: handles valid signup, duplicate 409, invalid email, weak password, missing fields', async () => {
    const { app, userRepo } = createAuthTestApp();

    // TC-1 Valid signup
    const res1 = await request(app).post('/api/auth/signup').send({
      name: 'Munees',
      email: 'm@gmail.com',
      password: 'Password@123',
    });
    expect(res1.status).toBe(201);
    expect(typeof res1.body.token).toBe('string');
    expect(res1.body.user).toMatchObject({
      name: 'Munees',
      email: 'm@gmail.com',
      role: 'fan',
    });

    // TC-14 Password stored as bcrypt hash, never plain text
    const stored = await userRepo.findByEmail('m@gmail.com');
    expect(stored?.passwordHash).toMatch(/^\$2[ab]\$/);
    expect(stored?.passwordHash).not.toBe('Password@123');

    // TC-2 Duplicate email -> 409
    const res2 = await request(app).post('/api/auth/signup').send({
      name: 'Munees',
      email: 'm@gmail.com',
      password: 'Password@123',
    });
    expect(res2.status).toBe(409);
    expect(res2.body.success).toBe(false);

    // TC-3 Invalid email -> 400
    const res3 = await request(app).post('/api/auth/signup').send({
      name: 'Munees',
      email: 'abc',
      password: 'Password@123',
    });
    expect(res3.status).toBe(400);

    // TC-4 Weak password -> 400
    const res4 = await request(app).post('/api/auth/signup').send({
      name: 'Munees',
      email: 'weak@gmail.com',
      password: '12345',
    });
    expect(res4.status).toBe(400);

    // TC-5 Missing email -> 400
    const res5 = await request(app).post('/api/auth/signup').send({
      name: 'Munees',
      password: 'Password@123',
    });
    expect(res5.status).toBe(400);
  });

  it('TC-6..TC-11 & TC-15: handles login, wrong password, unknown email, JWT checks, SQLi', async () => {
    const { app } = createAuthTestApp();

    await request(app).post('/api/v1/auth/signup').send({
      name: 'Munees',
      email: 'munees@gmail.com',
      password: 'Password@123',
    });

    // TC-6 Valid login
    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email: 'munees@gmail.com',
      password: 'Password@123',
    });
    expect(loginRes.status).toBe(200);
    expect(typeof loginRes.body.token).toBe('string');
    expect(loginRes.body.user.role).toBe('fan');

    // TC-7 Wrong password -> 401
    const wrongPass = await request(app).post('/api/v1/auth/login').send({
      email: 'munees@gmail.com',
      password: 'WrongPassword@1',
    });
    expect(wrongPass.status).toBe(401);

    // TC-8 Unknown email -> 401
    const unknownEmail = await request(app).post('/api/v1/auth/login').send({
      email: 'nobody@gmail.com',
      password: 'Password@123',
    });
    expect(unknownEmail.status).toBe(401);

    // TC-15 SQL injection attempt -> 401, no crash
    const sqli = await request(app).post('/api/v1/auth/login').send({
      email: "' OR 1=1 --",
      password: 'anything',
    });
    expect(sqli.status).toBe(401);

    // TC-9 Missing token -> 401
    const missingToken = await request(app).post('/api/v1/simulate');
    expect(missingToken.status).toBe(401);

    // TC-10 Invalid JWT -> 401
    const invalidToken = await request(app)
      .post('/api/v1/simulate')
      .set('Authorization', 'Bearer invalid.jwt.token');
    expect(invalidToken.status).toBe(401);

    // TC-11 Expired JWT -> 401
    const expired = jwt.sign({ email: 'munees@gmail.com', role: 'admin' }, JWT_SECRET, {
      subject: 'user-1',
      expiresIn: -10,
    });
    const expiredRes = await request(app)
      .post('/api/v1/simulate')
      .set('Authorization', `Bearer ${expired}`);
    expect(expiredRes.status).toBe(401);
  });

  it('TC-12, TC-13 & TC-16 + rotation/logout: enforces admin RBAC, XSS-safe name, token rotation & revocation', async () => {
    const { app, userRepo } = createAuthTestApp();

    // TC-16 XSS payload stored safely without throwing/executing
    const fanRes = await request(app).post('/api/auth/signup').send({
      name: '<script>alert(1)</script>',
      email: 'fan@gmail.com',
      password: 'Password@123',
    });
    expect(fanRes.status).toBe(201);
    expect(fanRes.body.user.name).toBe('<script>alert(1)</script>');

    // TC-12 Fan accessing admin route -> 403 Forbidden
    const fanSimulate = await request(app)
      .post('/simulate')
      .set('Authorization', `Bearer ${fanRes.body.token}`);
    expect(fanSimulate.status).toBe(403);

    // Seed admin user and login
    const passwordHash = await bcrypt.hash('Password@123', 4);
    await userRepo.createUser({
      name: 'Admin',
      email: 'admin@test.com',
      passwordHash,
      role: 'admin',
    });

    const adminLogin = await request(app).post('/api/auth/login').send({
      email: 'admin@test.com',
      password: 'Password@123',
    });
    expect(adminLogin.status).toBe(200);
    expect(adminLogin.body.user.role).toBe('admin');

    // TC-13 Admin accessing admin route -> 200 OK
    const adminSimulate = await request(app)
      .post('/api/v1/simulate')
      .set('Authorization', `Bearer ${adminLogin.body.token}`);
    expect(adminSimulate.status).toBe(200);

    // Refresh token rotation
    const refreshRes = await request(app).post('/api/v1/auth/refresh').send({
      refreshToken: adminLogin.body.refreshToken,
    });
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.token).not.toBe(adminLogin.body.token);

    // Logout revokes access token
    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${refreshRes.body.token}`)
      .send({ refreshToken: refreshRes.body.refreshToken });
    expect(logoutRes.status).toBe(200);

    const revokedUse = await request(app)
      .post('/api/v1/simulate')
      .set('Authorization', `Bearer ${refreshRes.body.token}`);
    expect(revokedUse.status).toBe(401);
  });
});
