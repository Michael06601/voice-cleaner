import { Fft } from './fft.ts';
import type { Cut } from './pieces.ts';

/** One 10 ms step: a [1, 1, 481, 2] spectrum and the network's memory in, the same out. */
export type DenoiseNet = (
  spec: Float32Array,
  state: Float32Array,
) => Promise<{ spec: Float32Array; state: Float32Array }>;

export const DENOISE_BINS = 481;
const WIN = 960;
const HOP = 480;
/** The network answers this many samples late. */
const DELAY = 2 * WIN;

/** The network needs a few seconds to get used to a room, so each piece starts early. */
export const DENOISE_CUT: Cut = { length: 30 * 48000, overlap: 4 * 48000, fade: 12000 };

const fft = new Fft(WIN);
// The Vorbis window: squared and overlapped by half, it adds up to exactly one.
const win = Float64Array.from({ length: WIN }, (_, i) =>
  Math.sin((Math.PI / 2) * Math.sin((Math.PI * (i + 0.5)) / WIN) ** 2),
);

/** Takes background noise off a 48 kHz mono recording and leaves the voice as it was. */
export async function denoisePiece(
  x: Float32Array,
  net: DenoiseNet,
  initialState: Float32Array,
  onProgress: (fraction: number) => void = () => {},
): Promise<Float32Array> {
  const out = new Float32Array(x.length);
  const frames = Math.ceil((x.length + DELAY + WIN) / HOP) + 1;
  const frame = new Float64Array(WIN);
  const spec = new Float32Array(DENOISE_BINS * 2);
  const re = new Float64Array(DENOISE_BINS);
  const im = new Float64Array(DENOISE_BINS);
  let state: Float32Array = initialState.slice();

  for (let t = 0; t < frames; t++) {
    const at = t * HOP - WIN / 2;
    for (let i = 0; i < WIN; i++) frame[i] = (x[at + i] ?? 0) * win[i];
    fft.forward(frame);
    for (let k = 0; k < DENOISE_BINS; k++) {
      spec[2 * k] = fft.re[k];
      spec[2 * k + 1] = fft.im[k];
    }
    if (t % 50 === 0) onProgress(t / frames);
    const answer = await net(spec, state);
    state = answer.state;
    for (let k = 0; k < DENOISE_BINS; k++) {
      re[k] = answer.spec[2 * k];
      im[k] = answer.spec[2 * k + 1];
    }
    fft.inverse(re, im);
    for (let i = 0; i < WIN; i++) {
      const j = at + i - DELAY;
      if (j >= 0 && j < out.length) out[j] += (fft.re[i] / WIN) * win[i];
    }
  }
  return out;
}
