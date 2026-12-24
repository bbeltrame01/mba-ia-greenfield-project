import type { VideoMetadata } from '../videos.types';
import { InvalidMediaError } from './media.errors';

export interface ProbeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  avg_frame_rate?: string;
  disposition?: { attached_pic?: number };
}

export interface ProbeOutput {
  streams?: ProbeStream[];
  format?: {
    format_name?: string;
    duration?: string;
    bit_rate?: string;
    tags?: { major_brand?: string };
  };
}

export interface ParsedProbe {
  /** Null when the header does not say, as in WebM recorded by a browser. */
  durationSeconds: number | null;
  metadata: VideoMetadata;
}

const QUICKTIME_BRAND = 'qt';
const WEBM_VIDEO_CODECS = ['vp8', 'vp9', 'av1'];
const WEBM_AUDIO_CODECS = ['vorbis', 'opus'];

/** Checks that the real content matches the declared type and reads it. */
export function parseProbe(
  output: ProbeOutput,
  contentType: string,
): ParsedProbe {
  const { streams = [], format = {} } = output;
  const container = contentType === 'video/webm' ? 'webm' : 'mp4';

  // `matroska,webm` or `mov,mp4,m4a,3gp,3g2,mj2`
  if (!format.format_name?.split(',').includes(container))
    throw new InvalidMediaError(`File is not a valid ${container}`);
  if (
    container === 'mp4' &&
    format.tags?.major_brand?.trim() === QUICKTIME_BRAND
  )
    throw new InvalidMediaError('QuickTime file declared as mp4');

  // An attached picture is cover art, not video.
  const video = streams.find(
    (s) => s.codec_type === 'video' && !s.disposition?.attached_pic,
  );
  if (!video?.codec_name || !video.width || !video.height)
    throw new InvalidMediaError('File has no video stream');
  const audio = streams.find((s) => s.codec_type === 'audio');

  // FFmpeg names Matroska and WebM alike; the codecs tell them apart.
  if (
    container === 'webm' &&
    (!WEBM_VIDEO_CODECS.includes(video.codec_name) ||
      (audio && !WEBM_AUDIO_CODECS.includes(audio.codec_name ?? '')))
  )
    throw new InvalidMediaError('File has codecs that WebM does not allow');

  return {
    durationSeconds: toPositiveNumber(format.duration),
    metadata: {
      container,
      video_codec: video.codec_name,
      audio_codec: audio?.codec_name ?? null,
      width: video.width,
      height: video.height,
      frame_rate: parseFrameRate(video.avg_frame_rate),
      bit_rate: toPositiveNumber(format.bit_rate),
    },
  };
}

function toPositiveNumber(value: string | undefined): number | null {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

/** `30000/1001` becomes 29.97; `0/0` means unknown. */
function parseFrameRate(value: string | undefined): number | null {
  const [numerator, denominator] = (value ?? '').split('/').map(Number);
  const rate = numerator / denominator;
  return Number.isFinite(rate) && rate > 0
    ? Math.round(rate * 100) / 100
    : null;
}
