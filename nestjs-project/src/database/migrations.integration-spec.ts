import { DataSource } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { Channel } from '../channels/entities/channel.entity';
import { RefreshToken } from '../auth/entities/refresh-token.entity';
import { VerificationToken } from '../auth/entities/verification-token.entity';
import { CreateUsersAndChannels1775687773260 } from './migrations/1775687773260-CreateUsersAndChannels';
import { CreateAuthTokens1777579850478 } from './migrations/1777579850478-CreateAuthTokens';
import { CreateVideos1798138911914 } from './migrations/1798138911914-CreateVideos';
import { Video } from '../videos/entities/video.entity';
import { createTestDataSource } from '../test/create-test-data-source';

const MANAGED_TABLES = [
  'users',
  'channels',
  'refresh_tokens',
  'verification_tokens',
  'videos',
];

// Types outlive the tables that use them, so they are dropped on their own.
const MANAGED_ENUMS = ['verification_tokens_type_enum', 'videos_status_enum'];

describe('Database migrations (integration)', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    dataSource = createTestDataSource(
      [User, Channel, RefreshToken, VerificationToken, Video],
      {
        synchronize: false,
        migrations: [
          CreateUsersAndChannels1775687773260,
          CreateAuthTokens1777579850478,
          CreateVideos1798138911914,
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
    // The second test undoes the last migration, leaving the videos table missing.
    // Re-apply so the shared DB is fully migrated when subsequent suites run.
    await dataSource.runMigrations();
    await dataSource.destroy();
  });

  it('should apply all migrations and create all five tables', async () => {
    const ranMigrations = await dataSource.runMigrations();

    expect(ranMigrations).toHaveLength(3);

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
      'refresh_tokens',
      'users',
      'verification_tokens',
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

  it('should revert the last migration and remove the videos table and its type', async () => {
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
