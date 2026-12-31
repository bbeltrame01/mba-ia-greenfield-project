import { Throttle } from '@nestjs/throttler';
import type { JwtPayload } from '../../auth/auth.types';

const MINUTE_MS = 60_000;

const perUser = (limit: number) =>
  Throttle({
    default: {
      limit,
      ttl: MINUTE_MS,
      getTracker: (req: { user: JwtPayload }) => req.user.sub,
    },
  });

/** Reactions, comments and subscriptions: writes counted per user. */
export const ThrottleInteraction = () => perUser(60);

/** Lists of the signed-in person, counted per user. */
export const ThrottleOwnRead = () => perUser(600);
