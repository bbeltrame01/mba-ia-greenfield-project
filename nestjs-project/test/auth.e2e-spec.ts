import * as crypto from 'crypto';
import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource, Repository } from 'typeorm';
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import { AppModule } from '../src/app.module';
import { AuthService } from '../src/auth/auth.service';
import { RefreshToken } from '../src/auth/entities/refresh-token.entity';
import { VerificationToken } from '../src/auth/entities/verification-token.entity';
import { DomainExceptionFilter } from '../src/common/filters/domain-exception.filter';
import { ValidationExceptionFilter } from '../src/common/filters/validation-exception.filter';
import { cleanAllTables } from '../src/test/create-test-data-source';
import { freezeClock, unfreezeClock } from '../src/test/frozen-clock';
import { MailService } from '../src/mail/mail.service';
import { UsersService } from '../src/users/users.service';

describe('Auth (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let verificationTokenRepository: Repository<VerificationToken>;
  let refreshTokenRepository: Repository<RefreshToken>;
  let throttlerStorage: ThrottlerStorageService;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(
      new DomainExceptionFilter(),
      new ValidationExceptionFilter(),
    );
    await app.init();

    dataSource = moduleFixture.get(DataSource);
    verificationTokenRepository = dataSource.getRepository(VerificationToken);
    refreshTokenRepository = dataSource.getRepository(RefreshToken);
    throttlerStorage =
      moduleFixture.get<ThrottlerStorageService>(ThrottlerStorage);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
    throttlerStorage.storage.clear();
  });

  afterEach(unfreezeClock);

  async function captureConfirmationToken(
    email: string,
    password = 'password123',
  ): Promise<string> {
    const authService = app.get(AuthService);
    const mailServiceInstance = (authService as any).mailService;
    let capturedToken = '';
    jest
      .spyOn(mailServiceInstance, 'sendConfirmationEmail')
      .mockImplementationOnce(async (_e: string, _n: string, t: string) => {
        capturedToken = t;
      });
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email, password });
    return capturedToken;
  }

  async function registerConfirmAndLogin(
    email: string,
    password = 'password123',
  ): Promise<{ access_token: string; refresh_token: string }> {
    const token = await captureConfirmationToken(email, password);
    await request(app.getHttpServer())
      .get('/auth/confirm-email')
      .query({ token });
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password });
    return {
      access_token: res.body.access_token,
      refresh_token: res.body.refresh_token,
    };
  }

  describe('POST /auth/register', () => {
    it('returns 201 with { id, email } on valid registration', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: 'user@example.com', password: 'password123' })
        .expect(201);

      expect(res.body.id).toBeDefined();
      expect(res.body.email).toBe('user@example.com');
    });

    it('returns 409 with EMAIL_ALREADY_EXISTS on duplicate email', async () => {
      await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: 'dup@example.com', password: 'password123' });

      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: 'dup@example.com', password: 'password456' })
        .expect(409);

      expect(res.body.error).toBe('EMAIL_ALREADY_EXISTS');
    });

    it('returns 409 when the email differs from a registered one only in case', async () => {
      await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: 'dup@example.com', password: 'password123' });

      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: 'DUP@Example.com', password: 'password456' })
        .expect(409);

      expect(res.body.error).toBe('EMAIL_ALREADY_EXISTS');
    });

    it('accepts the same email again after the confirmation email failed', async () => {
      jest
        .spyOn(app.get(MailService), 'sendConfirmationEmail')
        .mockRejectedValueOnce(new Error('mail server is down'));
      const registration = {
        email: 'retry@example.com',
        password: 'password123',
      };

      await request(app.getHttpServer())
        .post('/auth/register')
        .send(registration)
        .expect(500);

      await request(app.getHttpServer())
        .post('/auth/register')
        .send(registration)
        .expect(201);
    });

    it('returns 400 with VALIDATION_ERROR on missing email', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ password: 'password123' })
        .expect(400);

      expect(res.body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 with VALIDATION_ERROR on invalid email format', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: 'not-an-email', password: 'password123' })
        .expect(400);

      expect(res.body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 with VALIDATION_ERROR when password is too short', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: 'user@example.com', password: 'short' })
        .expect(400);

      expect(res.body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 with VALIDATION_ERROR on unknown extra fields', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .send({
          email: 'user@example.com',
          password: 'password123',
          admin: true,
        })
        .expect(400);

      expect(res.body.error).toBe('VALIDATION_ERROR');
    });
  });

  describe('simultaneous registrations', () => {
    // Otherwise supertest opens and closes a server for each request, which
    // breaks the requests that run at the same time.
    beforeAll(async () => {
      await app.listen(0);
    });

    const register = (email: string) =>
      request(app.getHttpServer())
        .post('/auth/register')
        .send({ email, password: 'password123' });

    it('creates a single user when the same email is sent twice at once', async () => {
      const responses = await Promise.all([
        register('twice@example.com'),
        register('twice@example.com'),
      ]);

      expect(responses.filter(({ status }) => status === 201)).toHaveLength(1);
      const [{ users, channels }] = await dataSource.query<
        { users: string; channels: string }[]
      >(
        `SELECT (SELECT count(*) FROM users) AS users,
                (SELECT count(*) FROM channels) AS channels`,
      );
      expect({ users, channels }).toEqual({ users: '1', channels: '1' });
    });

    it('returns 409 when the email is registered between the check and the insert', async () => {
      await register('twice@example.com');
      // What the second request sees when both check at the same time.
      jest
        .spyOn(app.get(UsersService, { strict: false }), 'findByEmail')
        .mockResolvedValueOnce(null);

      const { status } = await register('twice@example.com');

      expect(status).toBe(409);
    });
  });

  describe('GET /auth/confirm-email', () => {
    it('returns 204 with a valid, unused, non-expired token', async () => {
      const token = await captureConfirmationToken('toconfirm@example.com');

      await request(app.getHttpServer())
        .get('/auth/confirm-email')
        .query({ token })
        .expect(204);
    });

    it('returns 401 with INVALID_TOKEN on an already-used token', async () => {
      const token = await captureConfirmationToken('usedtoken@example.com');

      await request(app.getHttpServer())
        .get('/auth/confirm-email')
        .query({ token })
        .expect(204);

      const res = await request(app.getHttpServer())
        .get('/auth/confirm-email')
        .query({ token })
        .expect(401);

      expect(res.body.error).toBe('INVALID_TOKEN');
    });

    it('returns 401 with TOKEN_EXPIRED on an expired token', async () => {
      const token = await captureConfirmationToken('expired@example.com');
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      await verificationTokenRepository.update(
        { token_hash: tokenHash },
        { expires_at: new Date(0) },
      );

      const res = await request(app.getHttpServer())
        .get('/auth/confirm-email')
        .query({ token })
        .expect(401);

      expect(res.body.error).toBe('TOKEN_EXPIRED');
    });

    it('returns 400 with VALIDATION_ERROR on missing token query param', async () => {
      const res = await request(app.getHttpServer())
        .get('/auth/confirm-email')
        .expect(400);

      expect(res.body.error).toBe('VALIDATION_ERROR');
    });
  });

  describe('POST /auth/resend-confirmation', () => {
    it('returns 204 for a registered, unconfirmed email', async () => {
      await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: 'resend@example.com', password: 'password123' });

      await request(app.getHttpServer())
        .post('/auth/resend-confirmation')
        .send({ email: 'resend@example.com' })
        .expect(204);
    });

    it('returns 204 for a non-existent email (no leak)', async () => {
      await request(app.getHttpServer())
        .post('/auth/resend-confirmation')
        .send({ email: 'nobody@example.com' })
        .expect(204);
    });

    it('returns 204 for an unconfirmed email when the mail server is down (no leak)', async () => {
      await captureConfirmationToken('resend@example.com');
      jest
        .spyOn(app.get(MailService), 'sendConfirmationEmail')
        .mockRejectedValueOnce(new Error('mail server is down'));
      const logError = jest.spyOn(Logger.prototype, 'error');
      logError.mockImplementationOnce(() => undefined);

      await request(app.getHttpServer())
        .post('/auth/resend-confirmation')
        .send({ email: 'resend@example.com' })
        .expect(204);

      expect(logError).toHaveBeenCalledWith(
        expect.objectContaining({ event: 'confirmation_email_failed' }),
      );
      logError.mockRestore();
    });

    it('does not wait for a mail server that never answers (no leak)', async () => {
      await captureConfirmationToken('resend@example.com');
      jest
        .spyOn(app.get(MailService), 'sendConfirmationEmail')
        .mockReturnValueOnce(new Promise(() => undefined));

      await request(app.getHttpServer())
        .post('/auth/resend-confirmation')
        .send({ email: 'resend@example.com' })
        .expect(204);
    });

    it('returns 204 for an already-confirmed email (no leak)', async () => {
      const token = await captureConfirmationToken(
        'alreadyconfirmed@example.com',
      );

      await request(app.getHttpServer())
        .get('/auth/confirm-email')
        .query({ token });

      await request(app.getHttpServer())
        .post('/auth/resend-confirmation')
        .send({ email: 'alreadyconfirmed@example.com' })
        .expect(204);
    });

    it('returns 400 with VALIDATION_ERROR on invalid email format', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/resend-confirmation')
        .send({ email: 'not-an-email' })
        .expect(400);

      expect(res.body.error).toBe('VALIDATION_ERROR');
    });
  });

  describe('JWT Guard', () => {
    it('returns 401 on GET /auth/me without Authorization header', async () => {
      await request(app.getHttpServer()).get('/auth/me').expect(401);
    });

    it('returns 401 on GET /auth/me with an invalid token', async () => {
      await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', 'Bearer not-a-valid-jwt')
        .expect(401);
    });

    it('returns 200 on GET /auth/me with a valid access token', async () => {
      const { access_token } = await registerConfirmAndLogin('me@example.com');

      const res = await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', `Bearer ${access_token}`)
        .expect(200);

      expect(res.body.sub).toBeDefined();
      expect(res.body.email).toBe('me@example.com');
    });

    it('GET / is accessible without any Authorization header (@Public)', async () => {
      await request(app.getHttpServer()).get('/').expect(200);
    });

    it('POST /auth/register is accessible without Authorization header (@Public)', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: 'guardtest@example.com', password: 'password123' });
      expect(res.status).toBe(201);
    });
  });

  describe('POST /auth/login', () => {
    async function registerAndConfirmUser(
      email: string,
      password: string,
    ): Promise<void> {
      const token = await captureConfirmationToken(email, password);
      await request(app.getHttpServer())
        .get('/auth/confirm-email')
        .query({ token });
    }

    it('returns 200 with access_token and refresh_token on valid credentials', async () => {
      await registerAndConfirmUser('login@example.com', 'password123');

      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'login@example.com', password: 'password123' })
        .expect(200);

      expect(res.body.access_token).toBeDefined();
      expect(res.body.refresh_token).toBeDefined();
      expect(typeof res.body.access_token).toBe('string');
      expect(typeof res.body.refresh_token).toBe('string');
    });

    it('accepts the email in a case other than the registered one', async () => {
      await registerConfirmAndLogin('Mixed.Case@example.com');

      for (const email of ['mixed.case@example.com', 'MIXED.CASE@EXAMPLE.COM'])
        await request(app.getHttpServer())
          .post('/auth/login')
          .send({ email, password: 'password123' })
          .expect(200);
    });

    it('returns 401 with INVALID_CREDENTIALS on wrong password', async () => {
      await registerAndConfirmUser('wrongpass@example.com', 'password123');

      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'wrongpass@example.com', password: 'incorrect' })
        .expect(401);

      expect(res.body.error).toBe('INVALID_CREDENTIALS');
    });

    it('returns 401 with INVALID_CREDENTIALS on unknown email', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'nobody@example.com', password: 'password123' })
        .expect(401);

      expect(res.body.error).toBe('INVALID_CREDENTIALS');
    });

    it('returns 403 with EMAIL_NOT_CONFIRMED when user is not confirmed', async () => {
      await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: 'unconfirmed@example.com', password: 'password123' });

      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'unconfirmed@example.com', password: 'password123' })
        .expect(403);

      expect(res.body.error).toBe('EMAIL_NOT_CONFIRMED');
    });

    it('returns 400 with VALIDATION_ERROR on missing password', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'user@example.com' })
        .expect(400);

      expect(res.body.error).toBe('VALIDATION_ERROR');
    });
  });

  describe('POST /auth/refresh', () => {
    it('returns 200 with new access_token and refresh_token on valid refresh token', async () => {
      const { refresh_token } = await registerConfirmAndLogin(
        'refresh@example.com',
      );

      const res = await request(app.getHttpServer())
        .post('/auth/refresh')
        .send({ refresh_token })
        .expect(200);

      expect(res.body.access_token).toBeDefined();
      expect(res.body.refresh_token).toBeDefined();
      expect(res.body.refresh_token).not.toBe(refresh_token);
    });

    it('returns 401 with INVALID_TOKEN on an unknown refresh token', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/refresh')
        .send({ refresh_token: 'not-a-real-token' })
        .expect(401);

      expect(res.body.error).toBe('INVALID_TOKEN');
    });

    it('returns 401 with TOKEN_EXPIRED on an expired refresh token', async () => {
      const { refresh_token } = await registerConfirmAndLogin(
        'refreshexp@example.com',
      );
      const tokenHash = crypto
        .createHash('sha256')
        .update(refresh_token)
        .digest('hex');
      await refreshTokenRepository.update(
        { token_hash: tokenHash },
        { expires_at: new Date(0) },
      );

      const res = await request(app.getHttpServer())
        .post('/auth/refresh')
        .send({ refresh_token })
        .expect(401);

      expect(res.body.error).toBe('TOKEN_EXPIRED');
    });

    it('returns 200 with the just-issued token when reuse is within grace period', async () => {
      freezeClock();
      const { refresh_token: token1 } =
        await registerConfirmAndLogin('grace2@example.com');

      const first = await request(app.getHttpServer())
        .post('/auth/refresh')
        .send({ refresh_token: token1 })
        .expect(200);
      const second = await request(app.getHttpServer())
        .post('/auth/refresh')
        .send({ refresh_token: token1 })
        .expect(200);

      expect(second.body.access_token).toBeDefined();
      expect(second.body.refresh_token).toBe(first.body.refresh_token);
    });

    it('returns 401 with TOKEN_REUSE_DETECTED when reuse is beyond grace period', async () => {
      const { refresh_token: token1 } =
        await registerConfirmAndLogin('reuse2@example.com');

      await request(app.getHttpServer())
        .post('/auth/refresh')
        .send({ refresh_token: token1 });

      const tokenHash = crypto
        .createHash('sha256')
        .update(token1)
        .digest('hex');
      await refreshTokenRepository.update(
        { token_hash: tokenHash },
        { revoked_at: new Date(0) },
      );

      const res = await request(app.getHttpServer())
        .post('/auth/refresh')
        .send({ refresh_token: token1 })
        .expect(401);

      expect(res.body.error).toBe('TOKEN_REUSE_DETECTED');

      const revokedRecord = await refreshTokenRepository.findOneBy({
        token_hash: tokenHash,
      });
      const allInFamily = await refreshTokenRepository.findBy({
        family: revokedRecord!.family,
      });
      const anyActive = allInFamily.some((t) => t.revoked_at === null);
      expect(anyActive).toBe(false);
    });

    it('returns 400 with VALIDATION_ERROR on missing refresh_token field', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/refresh')
        .send({})
        .expect(400);

      expect(res.body.error).toBe('VALIDATION_ERROR');
    });
  });

  describe('POST /auth/logout', () => {
    it('returns 204 with a valid access token', async () => {
      const { access_token } =
        await registerConfirmAndLogin('logout@example.com');

      await request(app.getHttpServer())
        .post('/auth/logout')
        .set('Authorization', `Bearer ${access_token}`)
        .expect(204);
    });

    it('returns 401 without an Authorization header', async () => {
      await request(app.getHttpServer()).post('/auth/logout').expect(401);
    });

    it('revokes all refresh tokens so subsequent refresh calls return 401', async () => {
      const { access_token, refresh_token } = await registerConfirmAndLogin(
        'logoutrefresh@example.com',
      );

      await request(app.getHttpServer())
        .post('/auth/logout')
        .set('Authorization', `Bearer ${access_token}`)
        .expect(204);

      const res = await request(app.getHttpServer())
        .post('/auth/refresh')
        .send({ refresh_token })
        .expect(401);

      expect(['INVALID_TOKEN', 'TOKEN_REUSE_DETECTED']).toContain(
        res.body.error,
      );
    });
  });

  async function capturePasswordResetToken(email: string): Promise<string> {
    const authService = app.get(AuthService);
    const mailServiceInstance = (authService as any).mailService;
    let captured = '';
    jest
      .spyOn(mailServiceInstance, 'sendPasswordResetEmail')
      .mockImplementationOnce(async (_e: string, _n: string, t: string) => {
        captured = t;
      });
    await request(app.getHttpServer())
      .post('/auth/forgot-password')
      .send({ email });
    return captured;
  }

  describe('POST /auth/forgot-password', () => {
    it('returns 204 for a registered email', async () => {
      await registerConfirmAndLogin('forgot@example.com');

      await request(app.getHttpServer())
        .post('/auth/forgot-password')
        .send({ email: 'forgot@example.com' })
        .expect(204);
    });

    it('returns 204 for a non-existent email (no leak)', async () => {
      await request(app.getHttpServer())
        .post('/auth/forgot-password')
        .send({ email: 'nobody@example.com' })
        .expect(204);
    });

    it('returns 204 for a registered email when the mail server is down (no leak)', async () => {
      await registerConfirmAndLogin('forgot@example.com');
      jest
        .spyOn(app.get(MailService), 'sendPasswordResetEmail')
        .mockRejectedValueOnce(new Error('mail server is down'));
      const logError = jest.spyOn(Logger.prototype, 'error');
      logError.mockImplementationOnce(() => undefined);

      await request(app.getHttpServer())
        .post('/auth/forgot-password')
        .send({ email: 'forgot@example.com' })
        .expect(204);

      expect(logError).toHaveBeenCalledWith(
        expect.objectContaining({ event: 'password_reset_email_failed' }),
      );
      logError.mockRestore();
    });

    it('does not wait for a mail server that never answers (no leak)', async () => {
      await registerConfirmAndLogin('forgot@example.com');
      jest
        .spyOn(app.get(MailService), 'sendPasswordResetEmail')
        .mockReturnValueOnce(new Promise(() => undefined));

      await request(app.getHttpServer())
        .post('/auth/forgot-password')
        .send({ email: 'forgot@example.com' })
        .expect(204);
    });

    it('returns 400 with VALIDATION_ERROR on invalid email format', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/forgot-password')
        .send({ email: 'not-an-email' })
        .expect(400);

      expect(res.body.error).toBe('VALIDATION_ERROR');
    });
  });

  describe('POST /auth/reset-password', () => {
    it('returns 204 with a valid token and updates the password', async () => {
      await registerConfirmAndLogin('resetok@example.com', 'oldpassword');
      const token = await capturePasswordResetToken('resetok@example.com');

      await request(app.getHttpServer())
        .post('/auth/reset-password')
        .send({ token, new_password: 'newpassword' })
        .expect(204);

      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'resetok@example.com', password: 'oldpassword' })
        .expect(401);

      const loginRes = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'resetok@example.com', password: 'newpassword' })
        .expect(200);
      expect(loginRes.body.access_token).toBeDefined();
    });

    it('revokes all refresh tokens after reset', async () => {
      const { refresh_token } = await registerConfirmAndLogin(
        'resetrevoke@example.com',
        'oldpassword',
      );
      const token = await capturePasswordResetToken('resetrevoke@example.com');

      await request(app.getHttpServer())
        .post('/auth/reset-password')
        .send({ token, new_password: 'newpassword' })
        .expect(204);

      const res = await request(app.getHttpServer())
        .post('/auth/refresh')
        .send({ refresh_token })
        .expect(401);
      expect(['INVALID_TOKEN', 'TOKEN_REUSE_DETECTED']).toContain(
        res.body.error,
      );
    });

    it('returns 401 with INVALID_TOKEN on an unknown token', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/reset-password')
        .send({ token: 'unknown', new_password: 'newpassword' })
        .expect(401);

      expect(res.body.error).toBe('INVALID_TOKEN');
    });

    it('returns 401 with INVALID_TOKEN on a reused token', async () => {
      await registerConfirmAndLogin('resetreuse@example.com', 'oldpassword');
      const token = await capturePasswordResetToken('resetreuse@example.com');

      await request(app.getHttpServer())
        .post('/auth/reset-password')
        .send({ token, new_password: 'newpassword' })
        .expect(204);

      const res = await request(app.getHttpServer())
        .post('/auth/reset-password')
        .send({ token, new_password: 'anotherpass' })
        .expect(401);

      expect(res.body.error).toBe('INVALID_TOKEN');
    });

    it('returns 401 with TOKEN_EXPIRED on an expired token', async () => {
      await registerConfirmAndLogin('resetexp@example.com', 'oldpassword');
      const token = await capturePasswordResetToken('resetexp@example.com');
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      await verificationTokenRepository.update(
        { token_hash: tokenHash },
        { expires_at: new Date(0) },
      );

      const res = await request(app.getHttpServer())
        .post('/auth/reset-password')
        .send({ token, new_password: 'newpassword' })
        .expect(401);

      expect(res.body.error).toBe('TOKEN_EXPIRED');
    });

    it('returns 400 with VALIDATION_ERROR on missing token', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/reset-password')
        .send({ new_password: 'newpassword' })
        .expect(400);

      expect(res.body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 400 with VALIDATION_ERROR on short new_password', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/reset-password')
        .send({ token: 'abc', new_password: 'short' })
        .expect(400);

      expect(res.body.error).toBe('VALIDATION_ERROR');
    });
  });
});

describe('Rate Limiting (e2e)', () => {
  let app: NestExpressApplication;
  let dataSource: DataSource;
  let throttlerStorage: ThrottlerStorageService;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication<NestExpressApplication>();
    app.set('trust proxy', 'loopback');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(
      new DomainExceptionFilter(),
      new ValidationExceptionFilter(),
    );
    await app.init();

    dataSource = moduleFixture.get(DataSource);
    throttlerStorage =
      moduleFixture.get<ThrottlerStorageService>(ThrottlerStorage);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
    throttlerStorage.storage.clear();
  });

  it('returns 429 on the 11th request to an auth endpoint within the ttl window', async () => {
    for (let i = 0; i < 10; i++) {
      await request(app.getHttpServer())
        .post('/auth/forgot-password')
        .send({ email: 'throttle@example.com' })
        .expect(204);
    }

    await request(app.getHttpServer())
      .post('/auth/forgot-password')
      .send({ email: 'throttle@example.com' })
      .expect(429);
  });

  function forgotPassword(forwardedFor: string) {
    return request(app.getHttpServer())
      .post('/auth/forgot-password')
      .set('X-Forwarded-For', forwardedFor)
      .send({ email: 'throttle@example.com' });
  }

  it('counts each person behind a trusted proxy separately', async () => {
    for (let i = 0; i < 10; i++) {
      await forgotPassword('203.0.113.1').expect(204);
    }

    await forgotPassword('203.0.113.1').expect(429);
    await forgotPassword('203.0.113.2').expect(204);
  });

  it('ignores addresses that the person adds before the one the proxy saw', async () => {
    for (let i = 0; i < 10; i++) {
      await forgotPassword(`198.51.100.${i}, 203.0.113.1`).expect(204);
    }

    await forgotPassword('198.51.100.99, 203.0.113.1').expect(429);
  });

  it('ignores the forwarded address when the sender is not a trusted proxy', async () => {
    app.set('trust proxy', false);
    try {
      for (let i = 0; i < 10; i++) {
        await forgotPassword(`203.0.113.${i}`).expect(204);
      }

      await forgotPassword('203.0.113.99').expect(429);
    } finally {
      app.set('trust proxy', 'loopback');
    }
  });

  it('does not rate-limit the non-auth GET / endpoint', async () => {
    for (let i = 0; i < 11; i++) {
      await request(app.getHttpServer()).get('/').expect(200);
    }
  });
});
