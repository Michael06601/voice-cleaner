import { Mp3Encoder } from '@breezystack/lamejs';
import { toInt16 } from './wav.ts';

const KBPS = 128;
const FRAME = 1152;

/** The MP3 rates that allow 128 kbps in mono and play everywhere. */
const RATES = [32000, 44100, 48000];

/** The rate to encode at: the same one if MP3 has it, else the next one up. */
export function mp3Rate(sampleRate: number): number {
  return RATES.find((rate) => rate >= sampleRate) ?? 48000;
}

export function encodeMp3(samples: Float32Array, sampleRate: number): Uint8Array<ArrayBuffer> {
  const rate = mp3Rate(sampleRate);
  const pcm = toInt16(resample(samples, sampleRate, rate));
  const encoder = new Mp3Encoder(1, rate, KBPS);
  const parts: Uint8Array[] = [];
  let size = 0;
  const keep = (part: Uint8Array) => {
    if (part.length === 0) return;
    parts.push(part);
    size += part.length;
  };
  for (let at = 0; at < pcm.length; at += FRAME) keep(encoder.encodeBuffer(pcm.subarray(at, at + FRAME)));
  keep(encoder.flush());

  const bytes = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  return bytes;
}

const CROSSINGS = 32;
const STEPS = 512;
const BETA = 9;
// The filter needs some room to fall; this puts the end of its slope at the half-rate limit.
const CUTOFF = 0.91;

/** Changes the sample rate with a Kaiser-windowed sinc filter, so nothing folds back as an alias. */
export function resample(samples: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return samples;
  const cutoff = Math.min(1, to / from) * CUTOFF;
  const reach = CROSSINGS / cutoff;
  const table = sincTable();
  const scale = cutoff * STEPS;
  const step = from / to;
  const out = new Float32Array(Math.round(samples.length / step));

  for (let i = 0; i < out.length; i++) {
    const centre = i * step;
    const first = Math.max(0, Math.ceil(centre - reach));
    const last = Math.min(samples.length - 1, Math.floor(centre + reach));
    let sum = 0;
    for (let n = first; n <= last; n++) {
      const position = Math.abs(n - centre) * scale;
      const index = position | 0;
      const low = table[index];
      sum += samples[n] * (low + (table[index + 1] - low) * (position - index));
    }
    out[i] = sum * cutoff;
  }
  return out;
}

/** One half of the filter, finely sampled; the resampler reads between the points. */
function sincTable(): Float64Array {
  const length = CROSSINGS * STEPS;
  const table = new Float64Array(length + 2);
  table[0] = 1;
  for (let i = 1; i < length; i++) {
    const x = (Math.PI * i) / STEPS;
    const r = i / length;
    table[i] = (Math.sin(x) / x) * (bessel(BETA * Math.sqrt(1 - r * r)) / bessel(BETA));
  }
  return table;
}

/** Modified Bessel function of order zero, for the Kaiser window. */
function bessel(x: number): number {
  let sum = 1;
  let term = 1;
  for (let k = 1; term > sum * 1e-12; k++) {
    term *= (x / (2 * k)) ** 2;
    sum += term;
  }
  return sum;
}
