import { DataSource, Repository } from 'typeorm';
import { RefreshToken } from '../auth/entities/refresh-token.entity';
import { VerificationToken } from '../auth/entities/verification-token.entity';
import { Channel } from '../channels/entities/channel.entity';
import { ChannelsService } from '../channels/channels.service';
import { EmailAlreadyExistsException } from '../common/exceptions/domain.exception';
import {
  cleanAllTables,
  createTestDataSource,
} from '../test/create-test-data-source';
import { User } from './entities/user.entity';
import { UsersService } from './users.service';

const ALL_ENTITIES = [User, Channel, RefreshToken, VerificationToken];

describe('UsersService (integration)', () => {
  let dataSource: DataSource;
  let usersService: UsersService;
  let userRepository: Repository<User>;
  let channelRepository: Repository<Channel>;

  beforeAll(async () => {
    dataSource = createTestDataSource(ALL_ENTITIES);
    await dataSource.initialize();
    userRepository = dataSource.getRepository(User);
    channelRepository = dataSource.getRepository(Channel);
    const channelsService = new ChannelsService(dataSource);
    usersService = new UsersService(userRepository, channelsService);
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  beforeEach(async () => {
    await cleanAllTables(dataSource);
  });

  describe('createUserWithChannel', () => {
    it('creates a user and channel', async () => {
      const user = await usersService.createUserWithChannel(
        'test@example.com',
        'hashed',
      );

      expect(user.id).toBeDefined();
      expect(user.email).toBe('test@example.com');
      expect(user.channel).toBeDefined();
      expect(user.channel.nickname).toBe('test');
      expect(user.channel.name).toBe('test');

      const dbUser = await userRepository.findOneBy({ id: user.id });
      const dbChannel = await channelRepository.findOneBy({ user_id: user.id });
      expect(dbUser).not.toBeNull();
      expect(dbChannel).not.toBeNull();
    });

    it('derives nickname from email prefix', async () => {
      const user = await usersService.createUserWithChannel(
        'john.doe+tag@example.com',
        'hashed',
      );
      expect(user.channel.nickname).toBe('johndoetag');
    });

    it('stores the email in lowercase', async () => {
      const { id, email } = await usersService.createUserWithChannel(
        'Ana.Silva@Example.COM',
        'hashed',
      );

      const stored = await userRepository.findOneByOrFail({ id });
      expect(email).toBe('ana.silva@example.com');
      expect(stored.email).toBe('ana.silva@example.com');
    });

    it('refuses an email that differs from a registered one only in case', async () => {
      await usersService.createUserWithChannel('ana@example.com', 'hashed');

      await expect(
        usersService.createUserWithChannel('ANA@example.com', 'hashed'),
      ).rejects.toThrow(EmailAlreadyExistsException);
      expect(await userRepository.count()).toBe(1);
    });

    it('handles nickname collision by appending a random suffix', async () => {
      await usersService.createUserWithChannel('test@example.com', 'hashed');
      const user2 = await usersService.createUserWithChannel(
        'test@other.com',
        'hashed',
      );

      expect(user2.channel.nickname).toMatch(/^test_[a-z0-9]{3}$/);
    });

    it('compensates by deleting the user when channel creation fails irrecoverably', async () => {
      const failingChannelsService = new ChannelsService(dataSource);
      jest
        .spyOn(failingChannelsService, 'createChannel')
        .mockRejectedValue(new Error('channel creation failed'));

      const compensatingService = new UsersService(
        userRepository,
        failingChannelsService,
      );

      await expect(
        compensatingService.createUserWithChannel('orphan@example.com', 'hash'),
      ).rejects.toThrow('channel creation failed');

      const count = await userRepository.count({
        where: { email: 'orphan@example.com' },
      });
      expect(count).toBe(0);
    });
  });

  describe('deleteUserWithChannel', () => {
    it('removes only the given user and their channel', async () => {
      const user = await usersService.createUserWithChannel(
        'gone@example.com',
        'hashed',
      );
      const other = await usersService.createUserWithChannel(
        'kept@example.com',
        'hashed',
      );

      await usersService.deleteUserWithChannel(user.id);

      const users = await userRepository.find();
      const channels = await channelRepository.find();
      expect(users.map(({ id }) => id)).toEqual([other.id]);
      expect(channels.map(({ user_id }) => user_id)).toEqual([other.id]);
    });
  });

  describe('findByEmail', () => {
    it('returns null when user does not exist', async () => {
      const result = await usersService.findByEmail('nobody@example.com');
      expect(result).toBeNull();
    });

    it('returns the user with password selected', async () => {
      await userRepository.save(
        userRepository.create({
          email: 'user@example.com',
          password: 'secret_hash',
        }),
      );

      const result = await usersService.findByEmail('user@example.com');
      expect(result).not.toBeNull();
      expect(result!.email).toBe('user@example.com');
      expect(result!.password).toBe('secret_hash');
    });

    it('finds the user whatever the case of the email', async () => {
      const { id } = await usersService.createUserWithChannel(
        'user@example.com',
        'hashed',
      );

      const user = await usersService.findByEmail('USER@Example.com');
      expect(user?.id).toBe(id);
    });

    it('returns null for a different email', async () => {
      await userRepository.save(
        userRepository.create({ email: 'user@example.com', password: 'hash' }),
      );

      const result = await usersService.findByEmail('other@example.com');
      expect(result).toBeNull();
    });
  });

  describe('findByEmailWithChannel', () => {
    it('finds the user and the channel whatever the case of the email', async () => {
      const { id } = await usersService.createUserWithChannel(
        'user@example.com',
        'hashed',
      );

      const user =
        await usersService.findByEmailWithChannel('USER@Example.com');
      expect(user?.id).toBe(id);
      expect(user?.channel.nickname).toBe('user');
    });
  });
});
