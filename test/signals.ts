import { readFileSync } from 'node:fs';

/** Four seconds of real speech at 48 kHz (see fixtures/README.md). */
export function speech(): Float32Array {
  const bytes = readFileSync(new URL('./fixtures/speech.wav', import.meta.url));
  return Float32Array.from({ length: (bytes.length - 44) / 2 }, (_, i) => bytes.readInt16LE(44 + i * 2) / 32768);
}

/** Repeatable white noise. */
export function noise(length: number, size: number): Float32Array {
  let seed = 12345;
  return Float32Array.from({ length }, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return (seed / 2 ** 31) * size;
  });
}

export function add(a: Float32Array, b: Float32Array): Float32Array {
  return a.map((v, i) => v + b[i]);
}

/** Takes away everything above `hz`. */
export function lowpass(x: Float32Array, hz: number): Float32Array {
  const taps = 201;
  const middle = 100;
  const c = (2 * hz) / 48000;
  const h = Array.from({ length: taps }, (_, i) => {
    const t = i - middle;
    const sinc = t === 0 ? c : Math.sin(Math.PI * c * t) / (Math.PI * t);
    return sinc * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (taps - 1)));
  });
  return x.map((_, n) => h.reduce((sum, v, k) => sum + v * (x[n - k + middle] ?? 0), 0));
}

/** How far `y` is from `reference`, in dB; higher is closer. */
export function closeness(reference: Float32Array, y: Float32Array, from = 0, to = reference.length): number {
  let signal = 0;
  let error = 0;
  for (let i = from; i < to; i++) {
    signal += reference[i] ** 2;
    error += (reference[i] - y[i]) ** 2;
  }
  return 10 * Math.log10(signal / (error + 1e-20));
}

export const rms = (x: Float32Array) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);
