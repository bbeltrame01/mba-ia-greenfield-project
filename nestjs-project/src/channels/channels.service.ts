import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { isPgUniqueViolationOnColumn } from '../common/database/pg-errors.util';
import { appendRandomSuffix, sanitizeNickname } from './nickname.util';
import { Channel } from './entities/channel.entity';

const NICKNAME_COLUMN = 'nickname';
const MAX_RETRIES = 5;

@Injectable()
export class ChannelsService {
  constructor(private readonly dataSource: DataSource) {}

  async createChannel(userId: string, email: string): Promise<Channel> {
    const baseNickname = sanitizeNickname(email.split('@')[0]);

    // No transaction around the attempts: PostgreSQL refuses every command that
    // follows a failed one in the same transaction, so a retry could never work.
    const { manager } = this.dataSource;
    let nickname = baseNickname;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      const existing = await manager.findOne(Channel, {
        where: { nickname },
      });
      if (existing) {
        nickname = appendRandomSuffix(baseNickname);
        continue;
      }

      try {
        return await manager.save(
          manager.create(Channel, {
            name: baseNickname,
            nickname,
            user_id: userId,
          }),
        );
      } catch (err) {
        if (isPgUniqueViolationOnColumn(err, NICKNAME_COLUMN)) {
          // Concurrent insert between pre-check and save — retry with new suffix
          nickname = appendRandomSuffix(baseNickname);
        } else {
          throw err;
        }
      }
    }

    throw new Error(
      'Nickname conflict could not be resolved after max retries',
    );
  }

  async findByUserId(userId: string): Promise<Channel | null> {
    return this.dataSource
      .getRepository(Channel)
      .findOneBy({ user_id: userId });
  }

  async deleteByUserId(userId: string): Promise<void> {
    await this.dataSource.getRepository(Channel).delete({ user_id: userId });
  }
}
