import { describe, expect, it } from 'vitest';
import { encodeMp3, mp3Rate, resample } from '../src/audio/mp3';
import { encodeWav, toInt16 } from '../src/audio/wav';

function tone(frequency: number, sampleRate: number, seconds: number, level = 0.5): Float32Array {
  return Float32Array.from({ length: Math.round(sampleRate * seconds) }, (_, i) =>
    level * Math.sin((2 * Math.PI * frequency * i) / sampleRate),
  );
}

/** How strong one frequency is, where a sine of level 1 gives 1. The ends are left out. */
function strength(samples: Float32Array, frequency: number, sampleRate: number): number {
  const from = Math.floor(samples.length * 0.1);
  const to = Math.floor(samples.length * 0.9);
  let re = 0;
  let im = 0;
  let total = 0;
  for (let i = from; i < to; i++) {
    const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i - from)) / (to - from));
    const angle = (2 * Math.PI * frequency * i) / sampleRate;
    re += window * samples[i] * Math.cos(angle);
    im += window * samples[i] * Math.sin(angle);
    total += window;
  }
  return (2 * Math.hypot(re, im)) / total;
}

const peak = (samples: Float32Array) => samples.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);

/** Walks an MPEG-1 Layer III file frame by frame. */
function frames(bytes: Uint8Array): { rate: number; kbps: number; mono: boolean }[] {
  const kbps = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
  const rates = [44100, 48000, 32000];
  const found = [];
  let at = 0;
  while (at < bytes.length) {
    expect([bytes[at], bytes[at + 1] & 0xfe]).toEqual([0xff, 0xfa]);
    const frame = {
      kbps: kbps[bytes[at + 2] >> 4],
      rate: rates[(bytes[at + 2] >> 2) & 3],
      mono: bytes[at + 3] >> 6 === 3,
    };
    found.push(frame);
    at += Math.floor((144000 * frame.kbps) / frame.rate) + ((bytes[at + 2] >> 1) & 1);
  }
  expect(at).toBe(bytes.length);
  return found;
}

describe('wav', () => {
  it('writes a correct header', () => {
    const bytes = encodeWav(new Float32Array(1000), 44100);
    const view = new DataView(bytes.buffer);
    const text = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
    expect(bytes.length).toBe(2044);
    expect([text(0), text(8), text(12), text(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data']);
    expect([view.getUint32(4, true), view.getUint32(16, true), view.getUint32(40, true)]).toEqual([2036, 16, 2000]);
    expect([20, 22, 32, 34].map((at) => view.getUint16(at, true))).toEqual([1, 1, 2, 16]);
    expect([view.getUint32(24, true), view.getUint32(28, true)]).toEqual([44100, 88200]);
  });

  it('rounds, clamps and survives bad numbers', () => {
    const samples = Float32Array.of(0, 0.5, -0.5, 1, -1, 7, -7, 0.6 / 32768, -0.6 / 32768, NaN);
    const expected = [0, 16384, -16384, 32767, -32768, 32767, -32768, 1, -1, 0];
    expect([...toInt16(samples)]).toEqual(expected);
    const view = new DataView(encodeWav(samples, 8000).buffer);
    expect(expected.map((_, i) => view.getInt16(44 + i * 2, true))).toEqual(expected);
  });
});

describe('resample', () => {
  it.each([
    [96000, 48000],
    [88200, 48000],
    [8000, 32000],
    [22050, 32000],
    [16000, 32000],
  ])('keeps a tone from %i to %i Hz', (from, to) => {
    const out = resample(tone(1000, from, 0.5), from, to);
    expect(out.length).toBe(to / 2);
    const clean = tone(1000, to, 0.5);
    const middle = out.map((sample, i) => sample - clean[i]).subarray(to * 0.05, to * 0.45);
    expect(peak(middle)).toBeLessThan(0.0005);
  });

  it('removes what the lower rate cannot hold', () => {
    const out = resample(tone(30000, 96000, 0.5), 96000, 48000);
    expect(strength(out, 18000, 48000)).toBeLessThan(0.0001);
    expect(peak(out.subarray(2000, 22000))).toBeLessThan(0.0005);
  });

  it('adds no mirror image when going up', () => {
    const out = resample(tone(3000, 8000, 0.5), 8000, 32000);
    expect(strength(out, 3000, 32000)).toBeCloseTo(0.5, 3);
    expect(strength(out, 5000, 32000)).toBeLessThan(0.0001);
  });
});

describe('mp3', () => {
  it('picks a rate that mp3 has', () => {
    expect([8000, 16000, 32000, 44100, 48000, 96000].map(mp3Rate)).toEqual([32000, 32000, 32000, 44100, 48000, 48000]);
  });

  it.each([44100, 48000, 16000, 96000])('writes whole mono frames from %i Hz', (rate) => {
    const found = frames(encodeMp3(tone(440, rate, 1), rate));
    expect(new Set(found.map((frame) => JSON.stringify(frame)))).toEqual(
      new Set([JSON.stringify({ kbps: 128, rate: mp3Rate(rate), mono: true })]),
    );
    const seconds = (found.length * 1152) / mp3Rate(rate);
    expect(seconds).toBeGreaterThanOrEqual(1);
    expect(seconds).toBeLessThan(1.1);
  });

  it('handles clips shorter than a frame', () => {
    expect(frames(encodeMp3(new Float32Array(10), 48000)).length).toBeGreaterThan(0);
  });
});
