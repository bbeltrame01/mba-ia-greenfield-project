import { InvalidMediaError } from './media.errors';
import { parseProbe, type ProbeOutput } from './probe-parser.util';

const MP4_FORMAT = 'mov,mp4,m4a,3gp,3g2,mj2';
const WEBM_FORMAT = 'matroska,webm';

const h264 = {
  codec_type: 'video',
  codec_name: 'h264',
  width: 1920,
  height: 1080,
  avg_frame_rate: '30000/1001',
};
const vp9 = { ...h264, codec_name: 'vp9' };
const aac = { codec_type: 'audio', codec_name: 'aac' };
const opus = { codec_type: 'audio', codec_name: 'opus' };

const mp4 = (overrides: ProbeOutput = {}): ProbeOutput => ({
  streams: [h264, aac],
  format: {
    format_name: MP4_FORMAT,
    duration: '12.5',
    bit_rate: '4500000',
    tags: { major_brand: 'isom' },
  },
  ...overrides,
});
const webm = (...streams: ProbeOutput['streams'] & object): ProbeOutput => ({
  streams,
  format: { format_name: WEBM_FORMAT, duration: '3' },
});

describe('parseProbe', () => {
  it('should read duration and metadata of an MP4', () => {
    expect(parseProbe(mp4(), 'video/mp4')).toEqual({
      durationSeconds: 12.5,
      metadata: {
        container: 'mp4',
        video_codec: 'h264',
        audio_codec: 'aac',
        width: 1920,
        height: 1080,
        frame_rate: 29.97,
        bit_rate: 4500000,
      },
    });
  });

  it('should accept a WebM without audio', () => {
    const { metadata } = parseProbe(webm(vp9), 'video/webm');

    expect(metadata).toMatchObject({ container: 'webm', audio_codec: null });
  });

  it('should return null for what the header does not say', () => {
    const { durationSeconds, metadata } = parseProbe(
      {
        streams: [{ ...vp9, avg_frame_rate: '0/0' }],
        format: { format_name: WEBM_FORMAT },
      },
      'video/webm',
    );

    expect(durationSeconds).toBeNull();
    expect(metadata).toMatchObject({ frame_rate: null, bit_rate: null });
  });

  it.each([
    ['a WebM declared as MP4', webm(vp9, opus), 'video/mp4'],
    ['an MP4 declared as WebM', mp4(), 'video/webm'],
    [
      'a QuickTime file declared as MP4',
      mp4({
        format: { format_name: MP4_FORMAT, tags: { major_brand: 'qt  ' } },
      }),
      'video/mp4',
    ],
    ['a Matroska file with H.264', webm(h264, opus), 'video/webm'],
    ['a Matroska file with AAC', webm(vp9, aac), 'video/webm'],
    ['a file with audio only', mp4({ streams: [aac] }), 'video/mp4'],
    [
      'an audio file with cover art',
      mp4({ streams: [aac, { ...h264, disposition: { attached_pic: 1 } }] }),
      'video/mp4',
    ],
    ['an empty output', {}, 'video/mp4'],
  ])('should reject %s', (_name, output, contentType) => {
    expect(() => parseProbe(output, contentType)).toThrow(InvalidMediaError);
  });
});
