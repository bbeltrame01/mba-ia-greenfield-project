export interface FileRange {
  bytes: Buffer;
  /** Size of the whole file, not of the range. */
  fileSize: number;
}
export type ReadRange = (offset: number, length: number) => Promise<FileRange>;

/** A normal file has a few boxes; a hostile one could have a billion. */
const MAX_BOXES = 100;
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
 * Tells whether the file ends before the media its header announces. FFmpeg
 * accepts such a file and reports the original duration. Only sizes are
 * compared, so a dropped connection is never mistaken for a missing end.
 */
export function endsBeforeAnnounced(
  contentType: string,
  read: ReadRange,
): Promise<boolean> {
  return contentType === 'video/webm' ? isWebmCut(read) : isMp4Cut(read);
}

/** An MP4 is a sequence of boxes, and `mdat` is the one that has the media. */
async function isMp4Cut(read: ReadRange): Promise<boolean> {
  let offset = 0;
  for (let i = 0; i < MAX_BOXES; i++) {
    const { bytes, fileSize } = await read(offset, LARGE_BOX_HEADER_LENGTH);
    if (bytes.length < BOX_HEADER_LENGTH) return false;

    const type = bytes.toString('latin1', 4, 8);
    // Fragments without an index announce no total: FFmpeg measures the ones
    // that exist.
    if (type === 'moof') return false;

    let size = bytes.readUInt32BE(0);
    if (size === 1) {
      if (bytes.length < LARGE_BOX_HEADER_LENGTH) return type === 'mdat';
      size = Number(bytes.readBigUInt64BE(BOX_HEADER_LENGTH));
    }
    // Zero means "up to the end of the file"; other values are not boxes.
    if (size < BOX_HEADER_LENGTH) return false;

    if (type === 'sidx') {
      const index = await read(offset, Math.min(size, MAX_INDEX_LENGTH));
      if (offset + size + indexedLength(index.bytes) > fileSize) return true;
    }

    offset += size;
    // Some programs leave loose bytes at the end, so only the media counts.
    if (offset > fileSize) return type === 'mdat';
    if (offset === fileSize) return false;
  }
  return false;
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
