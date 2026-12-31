import { DomainException } from '../common/exceptions/domain.exception';

export class UnknownChannelException extends DomainException {
  constructor() {
    super('CHANNEL_NOT_FOUND', 404, 'Channel not found');
  }
}

export class NicknameTakenException extends DomainException {
  constructor() {
    super('NICKNAME_TAKEN', 409, 'This nickname is already in use');
  }
}
