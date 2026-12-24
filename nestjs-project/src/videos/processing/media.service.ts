import { spawn } from 'node:child_process';
import { Injectable } from '@nestjs/common';
import type { VideoMetadata } from '../videos.types';
import { checkContainer, type FileRange } from './container-size.util';
import { InvalidMediaError, MediaToolError } from './media.errors';
import { parseProbe, type ProbeOutput } from './probe-parser.util';

export interface MediaInfo {
  durationSeconds: number;
  metadata: VideoMetadata;
}

const PROBE_TIMEOUT_MS = 2 * 60_000;
const FRAME_TIMEOUT_MS = 5 * 60_000;
/** Reads the whole file, so it must fit a 10GB one. */
const PACKET_SCAN_TIMEOUT_MS = 30 * 60_000;
const NETWORK_TIMEOUT_MS = 30_000;

/** Position of the thumbnail: past openings and black first frames. */
const THUMBNAIL_POSITION = 0.1;
const THUMBNAIL_MAX_WIDTH = 1280;
const STDERR_LIMIT = 4_000;

/**
 * The file comes from a user, so only the accepted containers and network
 * protocols are enabled. Without this, a playlist disguised as a video would
 * make the worker open addresses chosen by its author.
 */
const INPUT_RESTRICTIONS = [
  '-protocol_whitelist',
  'http,https,tcp,tls,crypto',
  '-format_whitelist',
  'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm',
  '-rw_timeout',
  String(NETWORK_TIMEOUT_MS * 1_000),
];

const NETWORK_FAILURE =
  /connection (refused|reset|timed out)|server returned|http error|input\/output error|stream ends prematurely|failed to resolve|network is unreachable|timed out/i;
const INVALID_FILE =
  /invalid data found|format not on whitelist|moov atom not found|does not contain any stream|decoder .* not found|decoding requested, but no decoder|could not find codec parameters/i;
/** The header is valid but no media came after it. */
const NO_MEDIA = /cannot determine format of input stream/i;
/**
 * FFmpeg could not reach media that the header announces. A dropped connection
 * leaves no other trace, so the file cannot be blamed for `NO_MEDIA`.
 */
const UNREACHED_MEDIA = /partial file/i;

@Injectable()
export class MediaService {
  /** Validates the file and reads its duration and technical data. */
  async inspect(url: string, contentType: string): Promise<MediaInfo> {
    return confirmInvalid(() => this.readInfo(url, contentType));
  }

  /** Returns a JPEG. Any video with at least one frame has a thumbnail. */
  async extractFrame(url: string, durationSeconds: number): Promise<Buffer> {
    return confirmInvalid(() => this.readFrame(url, durationSeconds));
  }

  private async readInfo(url: string, contentType: string): Promise<MediaInfo> {
    const stdout = await run(
      'ffprobe',
      [
        '-v',
        'error',
        ...INPUT_RESTRICTIONS,
        '-show_entries',
        'format=format_name,duration,bit_rate:format_tags=major_brand:stream=codec_type,codec_name,width,height,avg_frame_rate:stream_disposition=attached_pic',
        '-of',
        'json',
        url,
      ],
      PROBE_TIMEOUT_MS,
    );
    const { durationSeconds, metadata } = parseProbe(
      JSON.parse(stdout.toString()) as ProbeOutput,
      contentType,
    );
    const { isCut, fragmentsSeconds } = await checkContainer(
      contentType,
      (offset, length) => readRange(url, offset, length),
    );
    if (isCut)
      throw new InvalidMediaError('File ends before the media it announces');

    return {
      metadata,
      durationSeconds:
        fragmentsSeconds ??
        durationSeconds ??
        (await this.measureDuration(url)),
    };
  }

  private async readFrame(
    url: string,
    durationSeconds: number,
  ): Promise<Buffer> {
    const frame = await this.frameAt(url, durationSeconds * THUMBNAIL_POSITION);
    if (frame.length > 0) return frame;

    // Seeking can pass the last frame of a very short or sparse video.
    const firstFrame = await this.frameAt(url, 0);
    if (firstFrame.length > 0) return firstFrame;
    throw new InvalidMediaError('File has no frame that can be decoded');
  }

  private async frameAt(url: string, seconds: number): Promise<Buffer> {
    return run(
      'ffmpeg',
      [
        '-v',
        'error',
        '-nostdin',
        ...INPUT_RESTRICTIONS,
        '-ss',
        seconds.toFixed(3),
        '-i',
        url,
        '-map',
        '0:V:0',
        '-frames:v',
        '1',
        '-vf',
        `scale='min(${THUMBNAIL_MAX_WIDTH},iw)':-2,format=yuvj420p`,
        '-q:v',
        '3',
        '-c:v',
        'mjpeg',
        '-f',
        'image2pipe',
        'pipe:1',
      ],
      FRAME_TIMEOUT_MS,
    );
  }

  /** For files whose header has no duration: the end of the last packet. */
  private async measureDuration(url: string): Promise<number> {
    let end = 0;
    let rest = '';
    await run(
      'ffprobe',
      [
        '-v',
        'error',
        ...INPUT_RESTRICTIONS,
        '-select_streams',
        'V:0',
        '-show_entries',
        'packet=pts_time,duration_time',
        '-of',
        'csv=p=0',
        url,
      ],
      PACKET_SCAN_TIMEOUT_MS,
      (chunk) => {
        const lines = (rest + chunk.toString()).split('\n');
        rest = lines.pop() ?? '';
        for (const line of lines) {
          const [pts, duration] = line.split(',').map(Number);
          if (Number.isFinite(pts)) end = Math.max(end, pts + (duration || 0));
        }
      },
    );
    if (end <= 0) throw new InvalidMediaError('File has no duration');
    return end;
  }
}

/**
 * Reads the file again before refusing it. A connection dropped halfway can
 * look exactly like a broken file, and an invalid file gets no other attempt.
 * With storage still away, the second reading fails as temporary.
 */
async function confirmInvalid<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (err) {
    if (!(err instanceof InvalidMediaError)) throw err;
    return read();
  }
}

/** Errors carry only the status or the cause: the URL gives access to the file. */
async function readRange(
  url: string,
  offset: number,
  length: number,
): Promise<FileRange> {
  let status: number;
  try {
    const response = await fetch(url, {
      headers: { Range: `bytes=${offset}-${offset + length - 1}` },
      signal: AbortSignal.timeout(NETWORK_TIMEOUT_MS),
    });
    status = response.status;
    const total = /\/(\d+)$/.exec(response.headers.get('content-range') ?? '');
    if (status === 206 && total)
      return {
        bytes: Buffer.from(await response.arrayBuffer()),
        fileSize: Number(total[1]),
      };
    await response.body?.cancel();
  } catch (err) {
    throw new MediaToolError(`Storage did not answer: ${(err as Error).name}`);
  }
  throw new MediaToolError(`Storage refused a range with status ${status}`);
}

/**
 * Runs a tool without a shell. Resolves with its output, or with nothing when
 * `onData` consumes it, so a long listing never piles up in memory.
 */
function run(
  command: 'ffprobe' | 'ffmpeg',
  args: string[],
  timeoutMs: number,
  onData?: (chunk: Buffer) => void,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const stdout: Buffer[] = [];
    let stderr = '';
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);

    child.stdout.on('data', onData ?? ((chunk: Buffer) => stdout.push(chunk)));
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-STDERR_LIMIT);
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(new MediaToolError(`${command} did not start: ${err.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut)
        reject(new MediaToolError(`${command} exceeded ${timeoutMs} ms`));
      else if (code === 0 && !NETWORK_FAILURE.test(stderr))
        resolve(Buffer.concat(stdout));
      else reject(toError(command, stderr));
    });
  });
}

function toError(command: string, stderr: string): Error {
  // Signed URLs give access to the file and must not reach logs or the queue.
  const detail = stderr.replace(/https?:\/\/\S+/g, '[url]').trim();
  const message = `${command} failed: ${detail || 'no details'}`;
  return isInvalidFile(stderr)
    ? new InvalidMediaError(message)
    : new MediaToolError(message);
}

/** A network failure can also look like broken data, so it is checked first. */
function isInvalidFile(stderr: string): boolean {
  if (NETWORK_FAILURE.test(stderr)) return false;
  if (INVALID_FILE.test(stderr)) return true;
  return NO_MEDIA.test(stderr) && !UNREACHED_MEDIA.test(stderr);
}
