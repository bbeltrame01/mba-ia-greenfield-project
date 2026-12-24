import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Generates a small real video with FFmpeg and returns its bytes. */
function generate(extension: string, outputArgs: string[]): Buffer {
  const dir = mkdtempSync(join(tmpdir(), 'streamtube-media-'));
  const file = join(dir, `video.${extension}`);
  try {
    execFileSync('ffmpeg', ['-v', 'error', ...outputArgs, file]);
    return readFileSync(file);
  } finally {
    rmSync(dir, { recursive: true });
  }
}

const picture = (seconds: number, size = '320x240') => [
  '-f',
  'lavfi',
  '-i',
  `testsrc=duration=${seconds}:size=${size}:rate=10`,
];
const sound = (seconds: number) => [
  '-f',
  'lavfi',
  '-i',
  `sine=duration=${seconds}`,
];
const H264 = ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p'];

export const createMp4 = (seconds = 2, size?: string): Buffer =>
  generate('mp4', [
    ...picture(seconds, size),
    ...sound(seconds),
    ...H264,
    '-c:a',
    'aac',
  ]);

/** For the less common ways of writing an MP4. */
export const createMp4With = (outputArgs: string[]): Buffer =>
  generate('mp4', [...picture(3), ...sound(3), ...H264, ...outputArgs]);

/** Incompressible picture, to get a file larger than one upload part. */
export const createLargeMp4 = (): Buffer =>
  generate('mp4', [
    '-f',
    'lavfi',
    '-i',
    'nullsrc=duration=2:size=1920x1080:rate=30,geq=random(1)*255:128:128',
    ...H264,
    '-b:v',
    '300M',
    '-minrate',
    '300M',
    '-maxrate',
    '300M',
    '-bufsize',
    '300M',
  ]);

/** `live` leaves the duration out of the header, as browser recordings do. */
export const createWebm = (seconds = 2, { live = false } = {}): Buffer =>
  generate('webm', [
    ...picture(seconds),
    ...sound(seconds),
    '-c:v',
    'libvpx',
    '-deadline',
    'realtime',
    '-c:a',
    'libopus',
    ...(live ? ['-live', '1'] : []),
  ]);

/** Header first, as sites ask for. `outputArgs` replaces the encoder. */
export const createFaststartMp4 = (
  seconds = 2,
  size?: string,
  outputArgs = H264,
): Buffer =>
  generate('mp4', [
    ...picture(seconds, size),
    ...outputArgs,
    '-movflags',
    '+faststart',
  ]);

/**
 * Header split along the file, as live recorders write. `indexed` lists the
 * fragments at the start, as streaming services do.
 */
export const createFragmentedMp4 = (
  seconds = 2,
  { indexed = false, size }: { indexed?: boolean; size?: string } = {},
): Buffer =>
  generate('mp4', [
    ...picture(seconds, size),
    ...H264,
    '-g',
    '10',
    '-movflags',
    `+frag_keyframe+empty_moov${indexed ? '+global_sidx+default_base_moof' : ''}`,
  ]);

export const createHevcMp4 = (): Buffer =>
  createFaststartMp4(1, undefined, [
    '-c:v',
    'libx265',
    '-x265-params',
    'log-level=none',
  ]);

export const createSingleFrameMp4 = (): Buffer =>
  generate('mp4', [...picture(1), '-frames:v', '1', ...H264]);

export const createAudioOnlyMp4 = (): Buffer =>
  generate('mp4', [...sound(1), '-c:a', 'aac']);

export const createQuickTime = (): Buffer =>
  generate('mov', [...picture(1), ...H264]);

export const createMatroskaH264 = (): Buffer =>
  generate('mkv', [...picture(1), ...H264]);
