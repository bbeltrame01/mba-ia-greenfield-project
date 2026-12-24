interface Track {
  timescale: number;
  defaultDuration: number;
  start: number;
  end: number;
}

interface Box {
  type: string;
  start: number;
  end: number;
}

const BOX_HEADER_LENGTH = 8;

/** Optional fields of `tfhd` and `trun`, told by the bits of their flags. */
const TFHD_BASE_OFFSET = 0x1;
const TFHD_DESCRIPTION = 0x2;
const TFHD_DURATION = 0x8;
const TRUN_DATA_OFFSET = 0x1;
const TRUN_FIRST_FLAGS = 0x4;
const TRUN_DURATION = 0x100;
const TRUN_SAMPLE_FIELDS = [TRUN_DURATION, 0x200, 0x400, 0x800];

/**
 * Adds up the duration of the fragments of an MP4 from their own headers, since
 * FFmpeg also counts a fragment whose media is missing. The bytes come from a
 * user: a field outside the box is read as zero.
 */
export class FragmentTimeline {
  private readonly tracks = new Map<number, Track>();

  /** `moov` is the whole box, with its header. */
  constructor(
    private readonly moov: Buffer,
    /** Some files keep the first part in the main header, before fragments. */
    private readonly startsAtZero: boolean,
  ) {
    for (const box of childrenOf(moov)) {
      if (box.type === 'trak') this.addTrack(box);
      if (box.type === 'mvex') this.readDefaults(box);
    }
  }

  /** `moof` is the whole box, with its header. */
  add(moof: Buffer): void {
    for (const traf of childrenOf(moof)) {
      if (traf.type === 'traf') this.addRun(moof, traf);
    }
  }

  get seconds(): number {
    const used = [...this.tracks.values()].filter((t) => t.end > t.start);
    if (used.length === 0) return 0;

    const start = Math.min(...used.map((t) => t.start / t.timescale));
    const end = Math.max(...used.map((t) => t.end / t.timescale));
    return this.startsAtZero ? end : end - start;
  }

  private addTrack(trak: Box): void {
    const { moov } = this;
    const tkhd = find(moov, trak, 'tkhd');
    const mdia = find(moov, trak, 'mdia');
    const mdhd = mdia && find(moov, mdia, 'mdhd');
    if (!tkhd || !mdhd) return;

    // Version 1 has two 64-bit dates before these fields.
    const id = uint32(moov, tkhd, moov[tkhd.start] === 1 ? 20 : 12);
    const timescale = uint32(moov, mdhd, moov[mdhd.start] === 1 ? 20 : 12);
    if (timescale > 0)
      this.tracks.set(id, {
        timescale,
        defaultDuration: 0,
        start: Infinity,
        end: 0,
      });
  }

  private readDefaults(mvex: Box): void {
    for (const trex of childrenOf(this.moov, mvex)) {
      if (trex.type !== 'trex') continue;
      const track = this.tracks.get(uint32(this.moov, trex, 4));
      if (track) track.defaultDuration = uint32(this.moov, trex, 12);
    }
  }

  private addRun(moof: Buffer, traf: Box): void {
    const tfhd = find(moof, traf, 'tfhd');
    const track = tfhd && this.tracks.get(uint32(moof, tfhd, 4));
    if (!track) return;

    const flags = uint32(moof, tfhd, 0);
    let position = 8;
    if (flags & TFHD_BASE_OFFSET) position += 8;
    if (flags & TFHD_DESCRIPTION) position += 4;
    const sampleDuration =
      flags & TFHD_DURATION
        ? uint32(moof, tfhd, position)
        : track.defaultDuration;

    // Without a time of its own, a fragment continues the previous one.
    let time = track.end;
    const tfdt = find(moof, traf, 'tfdt');
    if (tfdt)
      time =
        moof[tfdt.start] === 1
          ? uint32(moof, tfdt, 4) * 2 ** 32 + uint32(moof, tfdt, 8)
          : uint32(moof, tfdt, 4);
    track.start = Math.min(track.start, time);

    for (const trun of childrenOf(moof, traf)) {
      if (trun.type === 'trun') time += runDuration(moof, trun, sampleDuration);
    }
    track.end = Math.max(track.end, time);
  }
}

function runDuration(moof: Buffer, trun: Box, sampleDuration: number): number {
  const flags = uint32(moof, trun, 0);
  const count = uint32(moof, trun, 4);
  if (!(flags & TRUN_DURATION)) return count * sampleDuration;

  let position = 8;
  if (flags & TRUN_DATA_OFFSET) position += 4;
  if (flags & TRUN_FIRST_FLAGS) position += 4;
  const length = TRUN_SAMPLE_FIELDS.filter((field) => flags & field).length * 4;
  // The count is only a claim: the box ends where its samples end.
  const last = Math.min(position + count * length, trun.end - trun.start);
  let total = 0;
  for (; position < last; position += length)
    total += uint32(moof, trun, position);
  return total;
}

function* childrenOf(
  bytes: Buffer,
  parent: Pick<Box, 'start' | 'end'> = {
    start: BOX_HEADER_LENGTH,
    end: bytes.length,
  },
): Generator<Box> {
  let offset = parent.start;
  while (offset + BOX_HEADER_LENGTH <= parent.end) {
    const end = offset + bytes.readUInt32BE(offset);
    const start = offset + BOX_HEADER_LENGTH;
    if (end < start || end > parent.end) return;
    yield { type: bytes.toString('latin1', offset + 4, start), start, end };
    offset = end;
  }
}

function find(bytes: Buffer, parent: Box, type: string): Box | undefined {
  for (const box of childrenOf(bytes, parent)) {
    if (box.type === type) return box;
  }
  return undefined;
}

function uint32(bytes: Buffer, box: Box, position: number): number {
  const offset = box.start + position;
  return offset + 4 <= box.end ? bytes.readUInt32BE(offset) : 0;
}
