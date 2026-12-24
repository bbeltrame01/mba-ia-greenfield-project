/** Builders of the headers of a fragmented MP4, for tests without FFmpeg. */

export const uint32 = (...values: number[]): Buffer => {
  const bytes = Buffer.alloc(values.length * 4);
  values.forEach((value, i) => bytes.writeUInt32BE(value, i * 4));
  return bytes;
};
export const box = (type: string, ...content: Buffer[]): Buffer => {
  const body = Buffer.concat(content);
  return Buffer.concat([
    uint32(body.length + 8),
    Buffer.from(type, 'latin1'),
    body,
  ]);
};
/** Version in the first byte and flags in the other three. */
export const head = (version: 0 | 1, flags = 0): Buffer =>
  uint32(version * 2 ** 24 + flags);

export const VIDEO = 1;
export const AUDIO = 2;
/** `tkhd` has the id and `mdhd` the timescale, both after two dates. */
export const track = (
  id: number,
  timescale: number,
  version: 0 | 1 = 0,
): Buffer => {
  const dates = Buffer.alloc(version === 1 ? 16 : 8);
  return box(
    'trak',
    box('tkhd', head(version), dates, uint32(id, 0)),
    box('mdia', box('mdhd', head(version), dates, uint32(timescale, 0))),
  );
};
export const defaults = (id: number, duration: number): Buffer =>
  box('trex', head(0), uint32(id, 1, duration, 0, 0));
export const MOOV = box(
  'moov',
  track(VIDEO, 1_000),
  track(AUDIO, 48_000),
  box('mvex', defaults(VIDEO, 100), defaults(AUDIO, 1_024)),
);

export const at = (time: number): Buffer => box('tfdt', head(0), uint32(time));
/** Samples with the default duration. */
export const samples = (count: number): Buffer =>
  box('trun', head(0), uint32(count));
export const fragment = (id: number, ...content: Buffer[]): Buffer =>
  box('moof', box('traf', box('tfhd', head(0), uint32(id)), ...content));
