/**
 * Data of the load test (see README.md in this folder).
 *   ts-node test/load/data.ts seed    creates the users, their tokens and a small video
 *   ts-node test/load/data.ts clean   removes all of it, files in storage included
 */
import 'dotenv/config';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DeleteObjectsCommand,
  ListObjectsV2Command,
  S3Client,
} from '@aws-sdk/client-s3';
import { JwtService } from '@nestjs/jwt';
import { In, Like } from 'typeorm';
import { Channel } from '../../src/channels/entities/channel.entity';
import authConfig from '../../src/config/auth.config';
import storageConfig from '../../src/config/storage.config';
import { AppDataSource } from '../../src/database/data-source';
import { User } from '../../src/users/entities/user.entity';
import { Video } from '../../src/videos/entities/video.entity';

const USERS = 20;
const EMAIL_PREFIX = 'load-test-';
const DATA_DIR = join(__dirname, '.data');

async function seed(): Promise<void> {
  const jwt = new JwtService({ secret: authConfig().jwtSecret });
  const tokens: string[] = [];

  // One user more than the load needs, for the large upload.
  for (let i = 0; i <= USERS; i++) {
    const email = `${EMAIL_PREFIX}${i}@example.com`;
    const user = await AppDataSource.getRepository(User).save({
      email,
      password: 'cannot-log-in',
      is_confirmed: true,
    });
    await AppDataSource.getRepository(Channel).save({
      name: `${EMAIL_PREFIX}${i}`,
      nickname: `${EMAIL_PREFIX}${i}`,
      user_id: user.id,
    });
    tokens.push(jwt.sign({ sub: user.id, email }, { expiresIn: '2h' }));
  }

  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(join(DATA_DIR, 'tokens.json'), JSON.stringify(tokens));
  execFileSync('ffmpeg', [
    ...['-v', 'error', '-y', '-f', 'lavfi'],
    ...['-i', 'testsrc=duration=2:size=320x240:rate=10'],
    ...['-c:v', 'libx264', '-pix_fmt', 'yuv420p'],
    join(DATA_DIR, 'small.mp4'),
  ]);
}

async function clean(): Promise<void> {
  const users = await AppDataSource.getRepository(User).findBy({
    email: Like(`${EMAIL_PREFIX}%`),
  });
  const channels = await AppDataSource.getRepository(Channel).findBy({
    user_id: In(users.map((user) => user.id)),
  });
  const videos = await AppDataSource.getRepository(Video).findBy({
    channel_id: In(channels.map((channel) => channel.id)),
  });

  for (const video of videos) await deleteFiles(`videos/${video.id}/`);
  if (videos.length) await AppDataSource.getRepository(Video).remove(videos);
  if (channels.length)
    await AppDataSource.getRepository(Channel).remove(channels);
  if (users.length) await AppDataSource.getRepository(User).remove(users);
  rmSync(DATA_DIR, { recursive: true, force: true });
  console.log(`Removed ${users.length} users and ${videos.length} videos`);
}

const storage = storageConfig();
const s3 = new S3Client({
  endpoint: storage.endpoint,
  region: storage.region,
  credentials: {
    accessKeyId: storage.accessKey,
    secretAccessKey: storage.secretKey,
  },
  forcePathStyle: true,
});

async function deleteFiles(prefix: string): Promise<void> {
  const { Contents = [] } = await s3.send(
    new ListObjectsV2Command({ Bucket: storage.bucket, Prefix: prefix }),
  );
  if (Contents.length === 0) return;
  await s3.send(
    new DeleteObjectsCommand({
      Bucket: storage.bucket,
      Delete: { Objects: Contents.map(({ Key }) => ({ Key })) },
    }),
  );
}

async function main(): Promise<void> {
  await AppDataSource.initialize();
  try {
    await (process.argv[2] === 'clean' ? clean() : seed());
  } finally {
    await AppDataSource.destroy();
    s3.destroy();
  }
}
void main();
