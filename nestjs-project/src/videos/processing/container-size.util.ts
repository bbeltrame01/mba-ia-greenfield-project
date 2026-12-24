import { FragmentTimeline } from './mp4-fragments.util';

export interface FileRange {
  bytes: Buffer;
  /** Size of the whole file, not of the range. */
  fileSize: number;
}
export type ReadRange = (offset: number, length: number) => Promise<FileRange>;

export interface ContainerCheck {
  /** The file ends before the media that its header announces. */
  isCut: boolean;
  /** For a fragmented MP4, the duration of the fragments that are complete. */
  fragmentsSeconds: number | null;
}

/**
 * Two for each fragment: enough for days of video. A hostile file could have a
 * billion.
 */
const MAX_BOXES = 200_000;
/** Brings the header of a fragment and of its media in one request. */
const READ_AHEAD_LENGTH = 16 * 1024;
/** Far more than a real header has; a hostile one could claim gigabytes. */
const MAX_HEADER_LENGTH = 32 * 1024 ** 2;
const BOX_HEADER_LENGTH = 8;
const LARGE_BOX_HEADER_LENGTH = 16;
const INDEX_ENTRY_LENGTH = 12;
/** 65,535 entries, the most that an index can have, and its fixed fields. */
const MAX_INDEX_LENGTH = 65_535 * INDEX_ENTRY_LENGTH + 40;
const EBML_ID = '1a45dfa3';
const SEGMENT_ID = '18538067';
const ELEMENT_ID_LENGTH = 4;
/** An id and a size of at most 8 bytes. */
const ELEMENT_HEADER_LENGTH = 12;

/**
 * Compares what the file announces with what it has. FFmpeg accepts a file
 * whose end is missing and reports the original duration. Only sizes and
 * headers are used, so a dropped connection fails instead of looking like a
 * missing end.
 */
export async function checkContainer(
  contentType: string,
  read: ReadRange,
): Promise<ContainerCheck> {
  if (contentType !== 'video/webm') return checkMp4(readAhead(read));
  return { isCut: await isWebmCut(read), fragmentsSeconds: null };
}

/** An MP4 is a sequence of boxes, and `mdat` is the one that has the media. */
async function checkMp4(read: ReadRange): Promise<ContainerCheck> {
  let hasMedia = false;
  let moov: { offset: number; size: number } | null = null;
  let timeline: FragmentTimeline | null = null;
  /** Header of a fragment whose media was not found yet. */
  let fragment: Buffer | null = null;

  const complete: ContainerCheck = { isCut: false, fragmentsSeconds: null };
  /** A cut fragmented file is still a video: it has the previous fragments. */
  const conclude = (isMediaCut: boolean): ContainerCheck => {
    const seconds = timeline?.seconds ?? 0;
    if (seconds > 0) return { isCut: false, fragmentsSeconds: seconds };
    return { isCut: isMediaCut || !hasMedia, fragmentsSeconds: null };
  };

  let offset = 0;
  for (let i = 0; i < MAX_BOXES; i++) {
    const { bytes, fileSize } = await read(offset, LARGE_BOX_HEADER_LENGTH);
    if (bytes.length < BOX_HEADER_LENGTH) return conclude(false);

    const type = bytes.toString('latin1', 4, 8);
    let size = bytes.readUInt32BE(0);
    if (size === 1) {
      if (bytes.length < LARGE_BOX_HEADER_LENGTH)
        return conclude(type === 'mdat');
      size = Number(bytes.readBigUInt64BE(BOX_HEADER_LENGTH));
    }
    // Zero means "up to the end of the file"; other values are not boxes.
    if (size === 0) size = fileSize - offset;
    if (size < BOX_HEADER_LENGTH) return conclude(false);

    const end = offset + size;
    if (type === 'sidx') {
      const index = await read(offset, Math.min(size, MAX_INDEX_LENGTH));
      if (end + indexedLength(index.bytes) > fileSize) return conclude(true);
    }
    // Some programs leave loose bytes at the end, so only the media counts.
    if (end > fileSize) return conclude(type === 'mdat');

    if (type === 'moov') moov = { offset, size };
    if (type === 'moof') {
      // Only here, because the header of a long plain file can be very large.
      if (moov && !timeline) {
        if (moov.size > MAX_HEADER_LENGTH) return complete;
        const header = await read(moov.offset, moov.size);
        timeline = new FragmentTimeline(header.bytes, hasMedia);
      }
      if (size > MAX_HEADER_LENGTH) return complete;
      fragment = (await read(offset, size)).bytes;
    }
    if (type === 'mdat') {
      hasMedia = true;
      if (fragment) timeline?.add(fragment);
      fragment = null;
    }

    offset = end;
    if (offset === fileSize) return conclude(false);
  }
  return complete;
}

/** Answers small consecutive reads with a single request. */
function readAhead(read: ReadRange): ReadRange {
  let start = 0;
  let range: FileRange | null = null;
  return async (offset, length) => {
    const loadedEnd = start + (range?.bytes.length ?? 0);
    const wantedEnd = Math.min(offset + length, range?.fileSize ?? Infinity);
    if (!range || offset < start || wantedEnd > loadedEnd) {
      range = await read(offset, Math.max(length, READ_AHEAD_LENGTH));
      start = offset;
    }
    const from = offset - start;
    return {
      bytes: range.bytes.subarray(from, from + length),
      fileSize: range.fileSize,
    };
  };
}

/** Bytes that a `sidx` box places after itself: a gap and the fragments. */
function indexedLength(box: Buffer): number {
  // Version 1 has 64-bit times and offsets.
  const isLarge = box[8] === 1;
  const entries = isLarge ? 40 : 32;
  if (box.length < entries) return 0;

  let length = isLarge ? Number(box.readBigUInt64BE(28)) : box.readUInt32BE(24);
  const count = box.readUInt16BE(entries - 2);
  for (let i = 0; i < count; i++) {
    const entry = entries + i * INDEX_ENTRY_LENGTH;
    if (entry + INDEX_ENTRY_LENGTH > box.length) break;
    // The first bit is the kind of the entry, not part of its size.
    length += box.readUInt32BE(entry) & 0x7fffffff;
  }
  return length;
}

/** A WebM is an EBML header followed by one segment with everything else. */
async function isWebmCut(read: ReadRange): Promise<boolean> {
  const header = await readElement(read, 0);
  if (header?.id !== EBML_ID || header.end === null) return false;

  const segment = await readElement(read, header.end);
  if (segment?.id !== SEGMENT_ID || segment.end === null) return false;
  return segment.end > segment.fileSize;
}

/** `end` is null when the size is unknown, as in live recordings. */
async function readElement(
  read: ReadRange,
  offset: number,
): Promise<{ id: string; end: number | null; fileSize: number } | null> {
  const { bytes, fileSize } = await read(offset, ELEMENT_HEADER_LENGTH);
  if (bytes.length <= ELEMENT_ID_LENGTH) return null;

  // The zeros before the first 1 tell how many bytes the size has.
  const sizeLength = Math.clz32(bytes[ELEMENT_ID_LENGTH]) - 24 + 1;
  const start = ELEMENT_ID_LENGTH + sizeLength;
  if (sizeLength > 8 || bytes.length < start) return null;

  const valueMask = (1n << BigInt(7 * sizeLength)) - 1n;
  const encoded = bytes.toString('hex', ELEMENT_ID_LENGTH, start);
  const value = BigInt(`0x${encoded}`) & valueMask;
  return {
    id: bytes.toString('hex', 0, ELEMENT_ID_LENGTH),
    end: value === valueMask ? null : offset + start + Number(value),
    fileSize,
  };
}
