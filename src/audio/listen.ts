import { Fft } from './fft.ts';

const SIZE = 960;
const HZ = 48000 / SIZE;

/**
 * Whether a 48 kHz recording has lost its treble: the crisp part of speech, above
 * 4.5 kHz, is then far weaker than the body of the voice even in the loudest moments.
 */
export function soundsMuffled(x: Float32Array): boolean {
  const fft = new Fft(SIZE);
  const window = Float64Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
  const frame = new Float64Array(SIZE);
  const count = Math.floor(x.length / SIZE);
  if (count === 0) return false;
  // Up to a minute's worth of moments, spread over the whole recording.
  const every = Math.max(1, Math.floor(count / 3000));
  const body: number[] = [];
  const treble: number[] = [];
  for (let n = 0; n < count; n += every) {
    for (let i = 0; i < SIZE; i++) frame[i] = x[n * SIZE + i] * window[i];
    fft.forward(frame);
    body.push(power(fft, 200, 2000));
    treble.push(power(fft, 4500, 9000));
  }
  return loudest(body) - loudest(treble) > MUFFLED_DB;
}

/** Ordinary speech measured 11 to 33 dB here, with or without noise; muffled speech over 80. */
const MUFFLED_DB = 45;

function power(fft: Fft, from: number, to: number): number {
  let sum = 0;
  for (let k = Math.round(from / HZ); k < to / HZ; k++) sum += fft.re[k] ** 2 + fft.im[k] ** 2;
  return 10 * Math.log10(sum + 1e-12);
}

const loudest = (levels: number[]) => levels.sort((a, b) => a - b)[Math.floor(levels.length * 0.95)];
