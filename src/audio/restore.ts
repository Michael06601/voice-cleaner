import { Fft } from './fft.ts';
import type { Cut } from './pieces.ts';

/** Runs the network on a [1, 2, bins, frames] spectrum and returns one of the same shape. */
export type RestoreNet = (spec: Float32Array, frames: number) => Promise<Float32Array>;

export const RATE = 48000;
export const BINS = 1025;
const N = 2048;
const HOP = 512;
/** The network hears ten seconds at a time. */
export const RESTORE_CUT: Cut = { length: 10 * RATE, overlap: RATE, fade: RATE };
/** The loudness the network was trained to hear, dBFS RMS. */
const LEVEL_DB = -20;

const fft = new Fft(N);
const hann = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));

function mirror(i: number, n: number): number {
  if (n === 1) return 0;
  const period = 2 * (n - 1);
  const p = ((i % period) + period) % period;
  return p < n ? p : period - p;
}

function toSpectrum(x: Float32Array): { spec: Float32Array; frames: number } {
  const frames = 1 + Math.floor(x.length / HOP);
  const spec = new Float32Array(2 * BINS * frames);
  const frame = new Float64Array(N);
  for (let t = 0; t < frames; t++) {
    const at = t * HOP - N / 2;
    for (let i = 0; i < N; i++) {
      const j = at + i;
      frame[i] = x[j >= 0 && j < x.length ? j : mirror(j, x.length)] * hann[i];
    }
    fft.forward(frame);
    for (let k = 0; k < BINS; k++) {
      spec[k * frames + t] = fft.re[k];
      spec[(BINS + k) * frames + t] = fft.im[k];
    }
  }
  return { spec, frames };
}

function toSamples(spec: Float32Array, frames: number, length: number): Float32Array {
  const sum = new Float64Array((frames - 1) * HOP + N);
  const weight = new Float64Array(sum.length);
  const re = new Float64Array(BINS);
  const im = new Float64Array(BINS);
  for (let t = 0; t < frames; t++) {
    for (let k = 0; k < BINS; k++) {
      re[k] = spec[k * frames + t];
      im[k] = spec[(BINS + k) * frames + t];
    }
    fft.inverse(re, im);
    const at = t * HOP;
    for (let i = 0; i < N; i++) {
      sum[at + i] += (fft.re[i] / N) * hann[i];
      weight[at + i] += hann[i] * hann[i];
    }
  }
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const j = i + N / 2;
    if (j < sum.length && weight[j] > 1e-11) out[i] = sum[j] / weight[j];
  }
  return out;
}

/** The gain that brings a recording to the loudness the network expects; 0 for silence. */
export function restoreGain(x: Float32Array): number {
  let energy = 0;
  for (let i = 0; i < x.length; i++) energy += x[i] * x[i];
  const mean = energy / Math.max(1, x.length);
  return mean < 1e-10 ? 0 : 10 ** ((LEVEL_DB - 10 * Math.log10(mean)) / 20);
}

/**
 * Rebuilds a voice: takes away noise and room echo and fills in the treble a poor
 * recording lost. 48 kHz mono in and out, same length, up to about ten seconds.
 */
export async function restorePiece(piece: Float32Array, gain: number, net: RestoreNet): Promise<Float32Array> {
  if (gain === 0) return new Float32Array(piece.length);
  const { spec, frames } = toSpectrum(piece.map((v) => v * gain));
  const clean = toSamples(await net(spec, frames), frames, piece.length);
  for (let i = 0; i < clean.length; i++) clean[i] /= gain;
  return clean;
}
