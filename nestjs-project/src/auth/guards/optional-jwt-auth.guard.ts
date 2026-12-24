import { type ExecutionContext, Injectable } from '@nestjs/common';
import { type AuthenticableRequest, JwtAuthGuard } from './jwt-auth.guard';

/**
 * For `@Public()` routes whose answer depends on who is asking. No token means
 * an anonymous request; a token that was sent must be valid.
 */
@Injectable()
export class OptionalJwtAuthGuard extends JwtAuthGuard {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticableRequest>();
    if (!request.headers?.authorization) return true;
    return this.authenticate(request);
  }
}
