import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import type { Channel } from '../../src/channels/entities/channel.entity';
import { DomainExceptionFilter } from '../../src/common/filters/domain-exception.filter';
import { ValidationExceptionFilter } from '../../src/common/filters/validation-exception.filter';
import { createChannel } from '../../src/test/video-fixtures';
import type {
  CreateVideoResponseDto,
  UploadResponseDto,
} from '../../src/videos/dto/upload-response.dto';
import { SILENT_LOGGER } from '../../src/test/silent-logger';

export interface Owner {
  channel: Channel;
  authorization: string;
}

/** The API with the same global configuration as `main.ts`. */
export async function createApi(): Promise<INestApplication<App>> {
  const moduleFixture = await Test.createTestingModule({
    imports: [AppModule],
  })
    .setLogger(SILENT_LOGGER)
    .compile();
  const app = moduleFixture.createNestApplication<INestApplication<App>>();
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(
    new DomainExceptionFilter(),
    new ValidationExceptionFilter(),
  );
  await app.init();
  return app;
}

export async function createOwner(app: INestApplication): Promise<Owner> {
  const channel = await createChannel(app.get(DataSource));
  const token = await app
    .get(JwtService, { strict: false })
    .signAsync({ sub: channel.user_id, email: 'owner@example.com' });
  return { channel, authorization: `Bearer ${token}` };
}

export async function startUpload(
  app: INestApplication<App>,
  owner: Owner,
  file: Buffer,
  { name = 'my video.mp4', type = 'video/mp4' } = {},
): Promise<CreateVideoResponseDto> {
  const response = await request(app.getHttpServer())
    .post('/videos')
    .set('Authorization', owner.authorization)
    .send({
      title: 'My video',
      file_name: name,
      content_type: type,
      size_bytes: file.length,
    })
    .expect(201);
  return response.body as CreateVideoResponseDto;
}

/** Sends parts straight to storage, as a client does. */
export async function sendParts(
  file: Buffer,
  upload: UploadResponseDto,
  parts = upload.pending_parts,
): Promise<void> {
  for (const part of parts) {
    const start = (part.part_number - 1) * upload.part_size_bytes;
    const response = await fetch(part.url, {
      method: 'PUT',
      body: new Uint8Array(file.subarray(start, start + part.size_bytes)),
    });
    expect(response.status).toBe(200);
  }
}
