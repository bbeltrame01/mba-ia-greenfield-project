import { type ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { OptionalJwtAuthGuard } from './optional-jwt-auth.guard';

const makeContext = (request: object) =>
  ({
    switchToHttp: () => ({ getRequest: () => request }),
  }) as unknown as ExecutionContext;

describe('OptionalJwtAuthGuard', () => {
  let guard: OptionalJwtAuthGuard;
  let jwtService: JwtService;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: 'test-secret' })],
      providers: [OptionalJwtAuthGuard],
    }).compile();

    guard = module.get(OptionalJwtAuthGuard);
    jwtService = module.get(JwtService);
  });

  it('should let an anonymous request through without a user', async () => {
    const request = { headers: {} };

    await expect(guard.canActivate(makeContext(request))).resolves.toBe(true);
    expect(request).not.toHaveProperty('user');
  });

  it('should identify the user of a valid token', async () => {
    const token = await jwtService.signAsync({ sub: 'user-1' });
    const request = { headers: { authorization: `Bearer ${token}` } };

    await expect(guard.canActivate(makeContext(request))).resolves.toBe(true);
    expect(request).toHaveProperty('user.sub', 'user-1');
  });

  it.each(['Bearer invalid', 'Basic dXNlcg=='])(
    'should reject "%s" instead of treating it as anonymous',
    async (authorization) => {
      const context = makeContext({ headers: { authorization } });

      await expect(guard.canActivate(context)).rejects.toThrow(
        UnauthorizedException,
      );
    },
  );
});
