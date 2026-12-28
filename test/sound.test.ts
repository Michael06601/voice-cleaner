import { describe, expect, it } from 'vitest';
import { denoisePiece } from '../src/audio/denoise.ts';
import { Fft } from '../src/audio/fft.ts';
import { blend, level, levelGain } from '../src/audio/finish.ts';
import { soundsMuffled } from '../src/audio/listen.ts';
import { inPieces } from '../src/audio/pieces.ts';
import { restoreGain, restorePiece } from '../src/audio/restore.ts';
import { add, closeness, lowpass, noise, rms, speech } from './signals.ts';

describe('Fft', () => {
  it.each([960, 2048])('matches the definition and undoes itself at size %i', (size) => {
    const x = noise(size, 1);
    const fft = new Fft(size);
    fft.forward(x);
    const re = fft.re.slice(0, size / 2 + 1);
    const im = fft.im.slice(0, size / 2 + 1);
    for (const k of [0, 1, 7, 100, size / 2]) {
      let a = 0;
      let b = 0;
      for (let i = 0; i < size; i++) {
        a += x[i] * Math.cos((2 * Math.PI * k * i) / size);
        b -= x[i] * Math.sin((2 * Math.PI * k * i) / size);
      }
      expect(re[k]).toBeCloseTo(a, 6);
      expect(im[k]).toBeCloseTo(b, 6);
    }
    fft.inverse(re, im);
    const back = Float32Array.from(fft.re, (v) => v / size);
    expect(closeness(x, back)).toBeGreaterThan(120);
  });
});

describe('around the networks', () => {
  it('restorePiece gives the input back when the network changes nothing', async () => {
    const x = speech();
    const y = await restorePiece(x, restoreGain(x), async (spec) => spec);
    expect(y.length).toBe(x.length);
    expect(closeness(x, y)).toBeGreaterThan(90);
  });

  it('leaves silence silent', async () => {
    const x = new Float32Array(5000);
    expect(restoreGain(x)).toBe(0);
    expect(rms(await restorePiece(x, 0, async (spec) => spec))).toBe(0);
  });

  it('denoisePiece lines its result up with the input', async () => {
    // A stand-in for the network that only does its delay: two windows, or four steps.
    const past: Float32Array[] = [];
    const late = async (spec: Float32Array, state: Float32Array) => {
      past.push(spec.slice());
      return { spec: past[past.length - 5] ?? new Float32Array(spec.length), state };
    };
    const x = speech();
    const y = await denoisePiece(x, late, new Float32Array(1));
    expect(y.length).toBe(x.length);
    expect(closeness(x, y)).toBeGreaterThan(90);
  });
});

describe('inPieces', () => {
  const cut = { length: 1000, overlap: 300, fade: 100 };
  it.each([1, 299, 1000, 1001, 1700, 1701, 7777])('joins %i samples without a seam', async (length) => {
    const x = noise(length, 1);
    const seen: number[] = [];
    const y = await inPieces(x, cut, 3, async (piece) => piece.slice(), (f) => seen.push(f));
    expect(y.length).toBe(length);
    expect(closeness(x, y)).toBeGreaterThan(100);
    expect(seen.at(-1)).toBeCloseTo(1);
  });

  it('never uses the start of a later piece, where the network is still settling', async () => {
    const x = new Float32Array(3000).fill(1);
    let first = true;
    const y = await inPieces(x, cut, 1, async (piece) => {
      const done = piece.slice();
      if (!first) done.fill(99, 0, cut.overlap - cut.fade);
      first = false;
      return done;
    });
    expect(Math.max(...y)).toBeLessThan(1.001);
  });

  it('stops when told to', async () => {
    const stop = new AbortController();
    const work = async (piece: Float32Array) => {
      stop.abort();
      return piece;
    };
    await expect(inPieces(noise(9000, 1), cut, 2, work, undefined, stop.signal)).rejects.toThrow();
  });
});

describe('soundsMuffled', () => {
  const clear = speech();
  it('tells muffled speech from clear and noisy speech', () => {
    expect(soundsMuffled(clear)).toBe(false);
    expect(soundsMuffled(add(clear, noise(clear.length, 0.03)))).toBe(false);
    expect(soundsMuffled(lowpass(clear, 2800))).toBe(true);
    expect(soundsMuffled(new Float32Array(10))).toBe(false);
  });
});

describe('finishing', () => {
  it('brings quiet and loud speech to the same loudness, within limits', () => {
    const x = speech();
    const outs = [0.05, 1].map((size) => {
      const y = x.map((v) => v * size);
      return level(y, levelGain(y));
    });
    expect(rms(outs[0]) / rms(outs[1])).toBeCloseTo(1, 2);
    for (const y of outs) expect(y.reduce((m, v) => Math.max(m, Math.abs(v)), 0)).toBeLessThan(0.9);
    expect(levelGain(new Float32Array(100))).toBe(1);
  });

  it('blends between the original and the cleaned version', () => {
    const [a, b] = [new Float32Array([0, 1]), new Float32Array([1, 0])];
    expect([...blend(a, b, 1)]).toEqual([1, 0]);
    expect([...blend(a, b, 0)]).toEqual([0, 1]);
    expect([...blend(a, b, 0.5)]).toEqual([0.5, 0.5]);
  });
});
