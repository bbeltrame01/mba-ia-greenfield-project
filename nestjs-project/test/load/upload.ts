/**
 * Uploads one large valid MP4 through the real flow, at a constant rate, and
 * waits until it is ready (see README.md in this folder).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type {
  CreateVideoResponseDto,
  PendingPartDto,
} from '../../src/videos/dto/upload-response.dto';
import type { VideoResponseDto } from '../../src/videos/dto/video-response.dto';

const BASE_URL = process.env.BASE_URL ?? 'http://nestjs-api:3000';
const SIZE_BYTES = Number(process.env.SIZE_GB ?? 10) * 1024 ** 3;
/** Default: a 10GB upload lasts longer than the 5 minutes of load. */
const MB_PER_SECOND = Number(process.env.MB_PER_SECOND ?? 30);
const CONCURRENCY = 4;
const BOX_HEADER_BYTES = 16;

const DATA_DIR = join(__dirname, '.data');
const video = readFileSync(join(DATA_DIR, 'small.mp4'));
const tokens = JSON.parse(
  readFileSync(join(DATA_DIR, 'tokens.json'), 'utf8'),
) as string[];
const authorization = `Bearer ${tokens.at(-1)}`;

/** The small video followed by a `free` box, which players skip. */
function readPart(start: number, length: number): Buffer {
  const part = Buffer.alloc(length);
  if (start === 0) {
    video.copy(part);
    // Size 1 means that the real size comes after the type, in 64 bits.
    part.writeUInt32BE(1, video.length);
    part.write('free', video.length + 4);
    part.writeBigUInt64BE(
      BigInt(SIZE_BYTES - video.length),
      video.length + BOX_HEADER_BYTES / 2,
    );
  }
  return part;
}

async function call<T>(method: string, path: string, body?: object) {
  const response = await fetch(BASE_URL + path, {
    method,
    headers: { authorization, 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  if (!response.ok)
    throw new Error(`${method} ${path}: ${await response.text()}`);
  return (await response.json()) as T;
}

async function main(): Promise<void> {
  const created = await call<CreateVideoResponseDto>('POST', '/videos', {
    title: 'Load test',
    file_name: 'large.mp4',
    content_type: 'video/mp4',
    size_bytes: SIZE_BYTES,
  });
  const { part_size_bytes, pending_parts } = created.upload;
  const path = `/videos/${created.video.public_id}`;
  const startedAt = performance.now();
  const seconds = () => Math.round((performance.now() - startedAt) / 1000);

  const queue = [...pending_parts];
  const send = async (part: PendingPartDto) => {
    const offset = (part.part_number - 1) * part_size_bytes;
    const due = startedAt + (offset / 1024 ** 2 / MB_PER_SECOND) * 1000;
    await sleep(Math.max(0, due - performance.now()));
    const response = await fetch(part.url, {
      method: 'PUT',
      body: new Uint8Array(readPart(offset, part.size_bytes)),
    });
    if (!response.ok) throw new Error(`Part refused: ${response.status}`);
  };
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (let part = queue.shift(); part; part = queue.shift())
        await send(part);
    }),
  );
  console.log(`Sent ${SIZE_BYTES} bytes in ${seconds()} s`);

  await call('POST', `${path}/upload/completion`);
  console.log(`Completed at ${seconds()} s`);
  let result: VideoResponseDto;
  do {
    await sleep(1000);
    result = await call<VideoResponseDto>('GET', path);
  } while (result.status === ('processing' as VideoResponseDto['status']));
  console.log(
    `Processed at ${seconds()} s: ${result.status}, ${result.duration_seconds} s of video`,
  );
}
void main();
