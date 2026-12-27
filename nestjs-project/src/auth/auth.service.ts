import * as argon2 from 'argon2';
import * as crypto from 'crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import type { StringValue } from 'ms';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import authConfig from '../config/auth.config';
import {
  EmailAlreadyExistsException,
  EmailNotConfirmedException,
  InvalidCredentialsException,
  InvalidTokenException,
  TokenExpiredException,
  TokenReuseDetectedException,
} from '../common/exceptions/domain.exception';
import { errorMessage } from '../common/error-message.util';
import { MailService } from '../mail/mail.service';
import { User } from '../users/entities/user.entity';
import { UsersService } from '../users/users.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { TOKEN_REUSE_GRACE_PERIOD_MS } from './auth.constants';
import { RefreshToken } from './entities/refresh-token.entity';
import {
  VerificationToken,
  VerificationTokenType,
} from './entities/verification-token.entity';

function jwtExpirationToMs(exp: string): number {
  const match = exp.match(/^(\d+)([smhd])$/);
  if (!match) return 0;
  const n = parseInt(match[1], 10);
  const units: Record<string, number> = {
    s: 1000,
    m: 60_000,
    h: 3_600_000,
    d: 86_400_000,
  };
  return n * (units[match[2]] ?? 0);
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly mailService: MailService,
    private readonly jwtService: JwtService,
    @InjectRepository(VerificationToken)
    private readonly verificationTokenRepository: Repository<VerificationToken>,
    @InjectRepository(RefreshToken)
    private readonly refreshTokenRepository: Repository<RefreshToken>,
    private readonly dataSource: DataSource,
    @Inject(authConfig.KEY)
    private readonly authCfg: ConfigType<typeof authConfig>,
  ) {}

  async register(dto: RegisterDto): Promise<{ id: string; email: string }> {
    const existing = await this.usersService.findByEmail(dto.email);
    if (existing) {
      throw new EmailAlreadyExistsException();
    }

    const hashedPassword = await argon2.hash(dto.password);
    const user = await this.usersService.createUserWithChannel(
      dto.email,
      hashedPassword,
    );

    try {
      const rawToken = await this.createConfirmationToken(user.id);
      await this.mailService.sendConfirmationEmail(
        user.email,
        user.channel.name,
        rawToken,
      );
    } catch (err) {
      // The client is told that the registration failed: the email has to stay
      // free for the next attempt.
      await this.verificationTokenRepository.delete({ user_id: user.id });
      await this.usersService.deleteUserWithChannel(user.id);
      throw err;
    }

    return { id: user.id, email: user.email };
  }

  async login(
    dto: LoginDto,
  ): Promise<{ access_token: string; refresh_token: string }> {
    const user = await this.usersService.findByEmail(dto.email);
    if (!user) {
      throw new InvalidCredentialsException();
    }

    const isPasswordValid = await argon2.verify(user.password, dto.password);
    if (!isPasswordValid) {
      throw new InvalidCredentialsException();
    }

    if (!user.is_confirmed) {
      throw new EmailNotConfirmedException();
    }

    const refreshToken = this.buildRefreshToken(user.id, crypto.randomUUID());
    await this.refreshTokenRepository.insert(refreshToken);

    return {
      access_token: this.generateAccessToken(user.id, user.email),
      refresh_token: this.signRefreshToken(refreshToken),
    };
  }

  async confirm(token: string): Promise<void> {
    const user = await this.consumeVerificationToken(
      token,
      VerificationTokenType.EMAIL_CONFIRMATION,
    );
    user.is_confirmed = true;
    await this.usersService.save(user);
  }

  async resendConfirmation(email: string): Promise<void> {
    const user = await this.usersService.findByEmailWithChannel(email);
    if (!user || user.is_confirmed) {
      return;
    }

    await this.invalidateActiveVerificationTokens(
      user.id,
      VerificationTokenType.EMAIL_CONFIRMATION,
    );

    const rawToken = await this.createConfirmationToken(user.id);
    void this.deliverInBackground('confirmation_email_failed', user.id, () =>
      this.mailService.sendConfirmationEmail(
        user.email,
        user.channel.name,
        rawToken,
      ),
    );
  }

  async refresh(
    rawToken: string,
  ): Promise<{ access_token: string; refresh_token: string }> {
    const tokenHash = this.hashToken(rawToken);

    const record = await this.refreshTokenRepository.findOne({
      where: { token_hash: tokenHash },
      relations: ['user'],
    });

    if (!record) {
      throw new InvalidTokenException();
    }

    const now = new Date();

    if (record.expires_at < now) {
      throw new TokenExpiredException();
    }

    if (
      record.revoked_at !== null &&
      now.getTime() - record.revoked_at.getTime() > TOKEN_REUSE_GRACE_PERIOD_MS
    ) {
      await this.refreshTokenRepository
        .createQueryBuilder()
        .update(RefreshToken)
        .set({ revoked_at: now })
        .where('family = :family', { family: record.family })
        .andWhere('revoked_at IS NULL')
        .execute();
      throw new TokenReuseDetectedException();
    }

    return {
      access_token: this.generateAccessToken(record.user_id, record.user.email),
      refresh_token:
        (await this.rotateRefreshToken(record, now)) ??
        (await this.recoverActiveRefreshToken(record.family)),
    };
  }

  async forgotPassword(email: string): Promise<void> {
    const user = await this.usersService.findByEmailWithChannel(email);
    if (!user) {
      return;
    }

    await this.invalidateActiveVerificationTokens(
      user.id,
      VerificationTokenType.PASSWORD_RESET,
    );

    const rawToken = await this.createVerificationToken(
      user.id,
      VerificationTokenType.PASSWORD_RESET,
      this.authCfg.passwordResetTokenExpirationHours,
    );
    void this.deliverInBackground('password_reset_email_failed', user.id, () =>
      this.mailService.sendPasswordResetEmail(
        user.email,
        user.channel.name,
        rawToken,
      ),
    );
  }

  async resetPassword(token: string, newPassword: string): Promise<void> {
    const user = await this.consumeVerificationToken(
      token,
      VerificationTokenType.PASSWORD_RESET,
    );
    user.password = await argon2.hash(newPassword);
    await this.usersService.save(user);

    await this.logout(user.id);
  }

  async logout(userId: string): Promise<void> {
    await this.refreshTokenRepository
      .createQueryBuilder()
      .update(RefreshToken)
      .set({ revoked_at: new Date() })
      .where('user_id = :userId', { userId })
      .andWhere('revoked_at IS NULL')
      .execute();
  }

  private generateAccessToken(userId: string, email: string): string {
    return this.jwtService.sign(
      { sub: userId, email },
      { expiresIn: this.authCfg.jwtAccessExpiration as StringValue },
    );
  }

  /** Returns null when another request has already revoked the token. */
  private async rotateRefreshToken(
    current: RefreshToken,
    now: Date,
  ): Promise<string | null> {
    const next = this.buildRefreshToken(current.user_id, current.family);

    const rotated = await this.dataSource.transaction(async (manager) => {
      const { affected } = await manager.update(
        RefreshToken,
        { id: current.id, revoked_at: IsNull() },
        { revoked_at: now },
      );
      if (!affected) return false;
      await manager.insert(RefreshToken, next);
      return true;
    });

    return rotated ? this.signRefreshToken(next) : null;
  }

  /** Gives the just-issued token to a request that lost the race to rotate. */
  private async recoverActiveRefreshToken(family: string): Promise<string> {
    const active = await this.refreshTokenRepository.findOneBy({
      family,
      revoked_at: IsNull(),
    });
    if (!active) {
      throw new InvalidTokenException();
    }

    const token = this.signRefreshToken(active);
    // Differs only if the token was issued under another key or expiration.
    if (this.hashToken(token) !== active.token_hash) {
      throw new InvalidTokenException();
    }
    return token;
  }

  private buildRefreshToken(userId: string, family: string): RefreshToken {
    const issuedAtMs = Math.floor(Date.now() / 1000) * 1000;
    const record = this.refreshTokenRepository.create({
      id: crypto.randomUUID(),
      family,
      user_id: userId,
      expires_at: new Date(
        issuedAtMs + jwtExpirationToMs(this.authCfg.jwtRefreshExpiration),
      ),
      revoked_at: null,
    });
    record.token_hash = this.hashToken(this.signRefreshToken(record));
    return record;
  }

  /**
   * Every claim comes from the record, so signing it again gives the same token.
   * That is how it can be delivered twice while only its hash is stored.
   */
  private signRefreshToken(record: RefreshToken): string {
    const issuedAtMs =
      record.expires_at.getTime() -
      jwtExpirationToMs(this.authCfg.jwtRefreshExpiration);

    return this.jwtService.sign(
      {
        sub: record.user_id,
        family: record.family,
        jti: record.id,
        iat: issuedAtMs / 1000,
      },
      {
        secret: this.authCfg.jwtRefreshSecret,
        expiresIn: this.authCfg.jwtRefreshExpiration as StringValue,
      },
    );
  }

  private hashToken(raw: string): string {
    return crypto.createHash('sha256').update(raw).digest('hex');
  }

  private async consumeVerificationToken(
    token: string,
    type: VerificationTokenType,
  ): Promise<User> {
    const record = await this.verificationTokenRepository.findOne({
      where: { token_hash: this.hashToken(token), type, used_at: IsNull() },
      relations: ['user'],
    });

    if (!record) {
      throw new InvalidTokenException();
    }

    if (record.expires_at < new Date()) {
      throw new TokenExpiredException();
    }

    // Simultaneous requests can all find the token; only one gets to use it.
    const { affected } = await this.verificationTokenRepository.update(
      { id: record.id, used_at: IsNull() },
      { used_at: new Date() },
    );
    if (!affected) {
      throw new InvalidTokenException();
    }
    return record.user;
  }

  private async createConfirmationToken(userId: string): Promise<string> {
    return this.createVerificationToken(
      userId,
      VerificationTokenType.EMAIL_CONFIRMATION,
      this.authCfg.confirmationTokenExpirationHours,
    );
  }

  /**
   * For requests that answer the same whether the email is registered or not.
   * Never awaited: an error or a delay that only registered emails get would
   * reveal who has an account.
   */
  private async deliverInBackground(
    failureEvent: string,
    userId: string,
    send: () => Promise<void>,
  ): Promise<void> {
    try {
      await send();
    } catch (err) {
      this.logger.error({
        event: failureEvent,
        user_id: userId,
        error: errorMessage(err),
      });
    }
  }

  private async invalidateActiveVerificationTokens(
    userId: string,
    type: VerificationTokenType,
  ): Promise<void> {
    await this.verificationTokenRepository
      .createQueryBuilder()
      .update(VerificationToken)
      .set({ used_at: new Date() })
      .where('user_id = :userId', { userId })
      .andWhere('type = :type', { type })
      .andWhere('used_at IS NULL')
      .execute();
  }

  private async createVerificationToken(
    userId: string,
    type: VerificationTokenType,
    expirationHours: number,
  ): Promise<string> {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = this.hashToken(rawToken);
    const expiresAt = new Date(Date.now() + expirationHours * 60 * 60 * 1000);

    const verificationToken = this.verificationTokenRepository.create({
      token_hash: tokenHash,
      type,
      user_id: userId,
      expires_at: expiresAt,
    });
    await this.verificationTokenRepository.save(verificationToken);
    return rawToken;
  }
}
