/**
 * Stops `Date` at the current instant and keeps every timer real, so that a
 * jump of the machine clock cannot change what a test sees as expired.
 */
export function freezeClock(): void {
  jest.useFakeTimers({
    doNotFake: [
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
    ],
  });
}

export function unfreezeClock(): void {
  jest.useRealTimers();
}
