/** The file itself is the problem: trying again cannot help. */
export class InvalidMediaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = InvalidMediaError.name;
  }
}

/** FFmpeg could not do its work now (network, timeout): worth another attempt. */
export class MediaToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = MediaToolError.name;
  }
}
