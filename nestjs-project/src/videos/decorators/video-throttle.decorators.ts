import { Throttle } from '@nestjs/throttler';
import type { JwtPayload } from '../../auth/auth.types';

const MINUTE_MS = 60_000;
const UPLOAD_REQUESTS_PER_MINUTE = 60;
const PUBLIC_READS_PER_MINUTE = 600;

/** Upload routes: counted per user, so people behind one IP do not compete. */
export const ThrottleUpload = () =>
  Throttle({
    default: {
      limit: UPLOAD_REQUESTS_PER_MINUTE,
      ttl: MINUTE_MS,
      getTracker: (req: { user: JwtPayload }) => req.user.sub,
    },
  });

/** Query, streaming and download: open to anonymous, so counted per IP. */
export const ThrottlePublicRead = () =>
  Throttle({ default: { limit: PUBLIC_READS_PER_MINUTE, ttl: MINUTE_MS } });
