import {
  at,
  AUDIO,
  box,
  defaults,
  fragment,
  head,
  MOOV,
  samples,
  track,
  uint32,
  VIDEO,
} from '../../test/mp4-boxes';
import { FragmentTimeline } from './mp4-fragments.util';

describe('FragmentTimeline', () => {
  const measure = (
    fragments: Buffer[],
    { moov = MOOV, startsAtZero = false } = {},
  ): number => {
    const timeline = new FragmentTimeline(moov, startsAtZero);
    fragments.forEach((moof) => timeline.add(moof));
    return timeline.seconds;
  };

  it('should be empty without fragments', () => {
    expect(measure([])).toBe(0);
  });

  it('should use the times of the fragments and the default duration', () => {
    const fragments = [
      fragment(VIDEO, at(0), samples(10)),
      fragment(VIDEO, at(1_000), samples(5)),
    ];

    expect(measure(fragments)).toBe(1.5);
  });

  it('should continue the previous fragment when there are no times', () => {
    const fragments = [
      fragment(VIDEO, samples(10)),
      fragment(VIDEO, samples(20)),
    ];

    expect(measure(fragments)).toBe(3);
  });

  it('should add up the runs of a fragment', () => {
    expect(measure([fragment(VIDEO, at(0), samples(10), samples(5))])).toBe(
      1.5,
    );
  });

  it('should use the longest track, each with its timescale', () => {
    const fragments = [
      fragment(VIDEO, at(0), samples(10)),
      fragment(AUDIO, at(0), samples(94)),
    ];

    expect(measure(fragments)).toBeCloseTo((94 * 1_024) / 48_000);
  });

  it('should measure from the first fragment in a piece of a live stream', () => {
    const fragments = [fragment(VIDEO, at(3_600_000), samples(20))];

    expect(measure(fragments)).toBe(2);
  });

  it('should count the part that comes before the fragments', () => {
    const fragments = [fragment(VIDEO, at(2_000), samples(10))];

    expect(measure(fragments, { startsAtZero: true })).toBe(3);
  });

  it('should read the duration of the fragment after its optional fields', () => {
    const BASE_OFFSET_DESCRIPTION_AND_DURATION = 0x1 | 0x2 | 0x8;
    const tfhd = box(
      'tfhd',
      head(0, BASE_OFFSET_DESCRIPTION_AND_DURATION),
      uint32(VIDEO, 0, 7, 7, 500),
    );

    expect(measure([box('moof', box('traf', tfhd, samples(4)))])).toBe(2);
  });

  it('should add up the durations of the samples among their other fields', () => {
    const OFFSET_DURATION_AND_SIZE = 0x1 | 0x100 | 0x200;
    const trun = box(
      'trun',
      head(0, OFFSET_DURATION_AND_SIZE),
      uint32(3, 99, 200, 9_999, 300, 9_999, 500, 9_999),
    );

    expect(measure([fragment(VIDEO, trun)])).toBe(1);
  });

  it('should read the 64-bit version of the headers', () => {
    const moov = box(
      'moov',
      track(VIDEO, 1_000, 1),
      box('mvex', defaults(VIDEO, 100)),
    );
    const late = box('tfdt', head(1), uint32(1, 0));

    expect(
      measure([fragment(VIDEO, at(0), samples(1)), fragment(VIDEO, late)], {
        moov,
      }),
    ).toBe(2 ** 32 / 1_000);
  });

  it('should not go past the end of a box that claims more samples', () => {
    const DURATION = 0x100;
    const trun = box('trun', head(0, DURATION), uint32(0xffffffff, 200, 300));

    expect(measure([fragment(VIDEO, trun)])).toBe(0.5);
  });

  it('should read as zero the fields that a short box leaves out', () => {
    const short = box('moof', box('traf', box('tfhd', head(0))));
    const moov = box('moov', track(VIDEO, 1_000), box('mvex', box('trex')));

    expect(measure([short, fragment(VIDEO, box('trun'))], { moov })).toBe(0);
  });

  it('should survive headers cut or altered at any byte', () => {
    const moof = fragment(VIDEO, at(1_000), samples(10));
    const alter = (header: Buffer, from: number): Buffer =>
      Buffer.from(header).fill(0xff, from, Math.min(from + 4, header.length));

    for (let i = 0; i < MOOV.length; i++) {
      for (const moov of [alter(MOOV, i), MOOV.subarray(0, i)])
        expect(measure([moof], { moov })).toBeGreaterThanOrEqual(0);
    }
    for (let i = 0; i < moof.length; i++) {
      const fragments = [alter(moof, i), moof.subarray(0, i)];
      expect(measure(fragments)).toBeGreaterThanOrEqual(0);
    }
  });
});
