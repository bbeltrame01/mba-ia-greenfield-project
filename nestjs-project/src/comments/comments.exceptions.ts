import { DomainException } from '../common/exceptions/domain.exception';

export class CommentNotFoundException extends DomainException {
  constructor() {
    super('COMMENT_NOT_FOUND', 404, 'Comment not found');
  }
}

export class CommentAccessDeniedException extends DomainException {
  constructor() {
    super(
      'COMMENT_ACCESS_DENIED',
      403,
      'Only the author can delete this comment',
    );
  }
}

export class ReplyToReplyException extends DomainException {
  constructor() {
    super('CANNOT_REPLY_TO_REPLY', 400, 'A reply cannot be replied to');
  }
}
