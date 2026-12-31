import { DataSource } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { Channel } from '../channels/entities/channel.entity';
import { RefreshToken } from '../auth/entities/refresh-token.entity';
import { VerificationToken } from '../auth/entities/verification-token.entity';
import { CreateUsersAndChannels1775687773260 } from './migrations/1775687773260-CreateUsersAndChannels';
import { CreateAuthTokens1777579850478 } from './migrations/1777579850478-CreateAuthTokens';
import { CreateVideos1798138911914 } from './migrations/1798138911914-CreateVideos';
import { LowercaseUserEmails1798402220317 } from './migrations/1798402220317-LowercaseUserEmails';
import { AddVideoPublication1798700000000 } from './migrations/1798700000000-AddVideoPublication';
import { AddSocialInteractions1798753109508 } from './migrations/1798753109508-AddSocialInteractions';
import { CommentReaction } from '../comments/entities/comment-reaction.entity';
import { Comment } from '../comments/entities/comment.entity';
import { VideoReaction } from '../reactions/entities/video-reaction.entity';
import { Subscription } from '../subscriptions/entities/subscription.entity';
import { Video } from '../videos/entities/video.entity';
import { createTestDataSource } from '../test/create-test-data-source';

const MANAGED_TABLES = [
  'users',
  'channels',
  'refresh_tokens',
  'verification_tokens',
  'videos',
  'video_reactions',
  'comments',
  'comment_reactions',
  'subscriptions',
];

// Types outlive the tables that use them, so they are dropped on their own.
const MANAGED_ENUMS = [
  'verification_tokens_type_enum',
  'videos_status_enum',
  'videos_visibility_enum',
  'video_reactions_type_enum',
  'comment_reactions_type_enum',
];

describe('Database migrations (integration)', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    dataSource = createTestDataSource(
      [
        User,
        Channel,
        RefreshToken,
        VerificationToken,
        Video,
        VideoReaction,
        Comment,
        CommentReaction,
        Subscription,
      ],
      {
        synchronize: false,
        migrations: [
          CreateUsersAndChannels1775687773260,
          CreateAuthTokens1777579850478,
          CreateVideos1798138911914,
          LowercaseUserEmails1798402220317,
          AddVideoPublication1798700000000,
          AddSocialInteractions1798753109508,
        ],
      },
    );

    await dataSource.initialize();

    // One statement per kind: parallel cascades over linked tables deadlock.
    await dataSource.query(
      `DROP TABLE IF EXISTS "migrations", "${MANAGED_TABLES.join('", "')}" CASCADE`,
    );
    await dataSource.query(
      `DROP TYPE IF EXISTS "${MANAGED_ENUMS.join('", "')}"`,
    );
  });

  afterAll(async () => {
    // The last test undoes migrations, leaving the videos table missing.
    // Re-apply so the shared DB is fully migrated when subsequent suites run.
    await dataSource.runMigrations();
    await dataSource.destroy();
  });

  it('should apply all migrations and create all nine tables', async () => {
    const ranMigrations = await dataSource.runMigrations();

    expect(ranMigrations).toHaveLength(6);

    const result = await dataSource.query<{ table_name: string }[]>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public'
         AND table_name = ANY($1::text[])
       ORDER BY table_name`,
      [MANAGED_TABLES],
    );
    const tableNames = result.map((r) => r.table_name);
    expect(tableNames).toEqual([
      'channels',
      'comment_reactions',
      'comments',
      'refresh_tokens',
      'subscriptions',
      'users',
      'verification_tokens',
      'video_reactions',
      'videos',
    ]);
  });

  it('should build exactly the schema that the entities describe', async () => {
    const { upQueries } = await dataSource.driver.createSchemaBuilder().log();

    expect(upQueries.map(({ query }) => query)).toEqual([]);
  });

  it('should link videos to channels', async () => {
    const foreignKeys = await dataSource.query<{ definition: string }[]>(
      `SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint
       WHERE conrelid = 'videos'::regclass AND contype = 'f'`,
    );
    expect(foreignKeys).toEqual([
      {
        definition: expect.stringContaining(
          'FOREIGN KEY (channel_id) REFERENCES channels(id)',
        ) as string,
      },
    ]);
  });

  describe('existing emails in mixed case', () => {
    const insertUser = (email: string) =>
      dataSource.query(
        `INSERT INTO "users" ("email", "password") VALUES ($1, 'hash')`,
        [email],
      );
    const storedEmails = async () => {
      const users = await dataSource.query<{ email: string }[]>(
        `SELECT "email" FROM "users" ORDER BY "email" COLLATE "C"`,
      );
      return users.map(({ email }) => email);
    };

    beforeEach(async () => {
      // Back to before the lowercase migration, the third newest.
      await dataSource.undoLastMigration();
      await dataSource.undoLastMigration();
      await dataSource.undoLastMigration();
    });

    afterEach(async () => {
      await dataSource.query('DELETE FROM "users"');
      await dataSource.runMigrations();
    });

    it('should make them lowercase', async () => {
      await insertUser('Ana@Example.com');
      await insertUser('bia@example.com');

      await dataSource.runMigrations();

      expect(await storedEmails()).toEqual([
        'ana@example.com',
        'bia@example.com',
      ]);
    });

    it('should stop without changing any account when two would share an email', async () => {
      await insertUser('Ana@Example.com');
      await insertUser('ana@example.com');
      await insertUser('Bia@example.com');

      await expect(dataSource.runMigrations()).rejects.toThrow(
        '1 email(s) belong to more than one account',
      );

      expect(await storedEmails()).toEqual([
        'Ana@Example.com',
        'Bia@example.com',
        'ana@example.com',
      ]);
    });
  });

  it('should revert the social migration and keep the videos', async () => {
    await dataSource.undoLastMigration();

    const [result] = await dataSource.query<
      { comments: string | null; videos: string | null }[]
    >(
      `SELECT to_regclass('comments')::text AS comments,
              to_regclass('videos')::text AS videos`,
    );
    expect(result).toEqual({ comments: null, videos: 'videos' });
  });

  it('should revert the videos migration and remove the table and its type', async () => {
    await dataSource.undoLastMigration();
    await dataSource.undoLastMigration();
    await dataSource.undoLastMigration();

    const [result] = await dataSource.query<
      { videos: string | null; status_enum: string | null }[]
    >(
      `SELECT to_regclass('videos')::text AS videos,
              to_regtype('videos_status_enum')::text AS status_enum`,
    );
    expect(result).toEqual({ videos: null, status_enum: null });
  });
});
