import { DomainException } from '../common/exceptions/domain.exception';

export class OwnChannelSubscriptionException extends DomainException {
  constructor() {
    super(
      'CANNOT_SUBSCRIBE_OWN_CHANNEL',
      403,
      'You cannot subscribe to your own channel',
    );
  }
}
