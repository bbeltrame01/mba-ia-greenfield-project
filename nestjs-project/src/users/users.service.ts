import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ChannelsService } from '../channels/channels.service';
import { isPgUniqueViolationOnColumn } from '../common/database/pg-errors.util';
import { EmailAlreadyExistsException } from '../common/exceptions/domain.exception';
import { User } from './entities/user.entity';
import { normalizeEmail } from './normalize-email.util';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly userRepository: Repository<User>,
    private readonly channelsService: ChannelsService,
  ) {}

  async createUserWithChannel(
    email: string,
    hashedPassword: string,
  ): Promise<User> {
    const savedUser = await this.insertUser(email, hashedPassword);

    try {
      const channel = await this.channelsService.createChannel(
        savedUser.id,
        email,
      );
      savedUser.channel = channel;
      return savedUser;
    } catch (err) {
      await this.userRepository.delete(savedUser.id);
      throw err;
    }
  }

  async deleteUserWithChannel(userId: string): Promise<void> {
    await this.channelsService.deleteByUserId(userId);
    await this.userRepository.delete(userId);
  }

  private async insertUser(email: string, password: string): Promise<User> {
    try {
      return await this.userRepository.save(
        this.userRepository.create({ email: normalizeEmail(email), password }),
      );
    } catch (err) {
      // A simultaneous registration can take the email after it was checked.
      if (isPgUniqueViolationOnColumn(err, 'email'))
        throw new EmailAlreadyExistsException();
      throw err;
    }
  }

  async findByEmail(email: string): Promise<User | null> {
    return this.userRepository
      .createQueryBuilder('user')
      .addSelect('user.password')
      .where('user.email = :email', { email: normalizeEmail(email) })
      .getOne();
  }

  async findByEmailWithChannel(email: string): Promise<User | null> {
    return this.userRepository.findOne({
      where: { email: normalizeEmail(email) },
      relations: ['channel'],
    });
  }

  async save(user: User): Promise<User> {
    return this.userRepository.save(user);
  }
}
