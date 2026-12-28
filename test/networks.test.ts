// The real networks on real speech, through the same code the app runs.
import { readFileSync } from 'node:fs';
import * as ort from 'onnxruntime-web/wasm';
import { expect, it } from 'vitest';
import { denoisePiece } from '../src/audio/denoise.ts';
import { loadDenoiseNet, loadRestoreNet } from '../src/audio/nets.ts';
import { restoreGain, restorePiece } from '../src/audio/restore.ts';
import { add, closeness, lowpass, noise, rms, speech } from './signals.ts';

const file = (name: string) => readFileSync(new URL(`../public/models/${name}`, import.meta.url));
ort.env.wasm.numThreads = 1;

it('takes noise away and keeps the voice', async () => {
  const start = file('denoise-start.bin');
  const header = new Float32Array(start.buffer.slice(start.byteOffset, start.byteOffset + start.length));
  const { net, initialState } = await loadDenoiseNet(ort, file('denoise-1.bin'), header);
  const clear = speech();
  const noisy = add(clear, noise(clear.length, rms(clear)));
  const cleaned = await denoisePiece(noisy, net, initialState);
  const before = closeness(clear, noisy);
  const after = closeness(clear, cleaned);
  console.log(`noise: ${before.toFixed(1)} dB before, ${after.toFixed(1)} dB after`);
  expect(after).toBeGreaterThan(before + 6);
});

it('puts treble back into muffled speech', async () => {
  const model = Buffer.concat([1, 2, 3].map((n) => file(`restore-${n}.bin`)));
  const net = await loadRestoreNet(ort, model);
  const clear = speech();
  const muffled = lowpass(clear, 2800);
  const rebuilt = await restorePiece(muffled, restoreGain(muffled), net);
  const treble = (x: Float32Array) => {
    const low = lowpass(x, 4000);
    return 20 * Math.log10(rms(x.map((v, i) => v - low[i])) + 1e-9);
  };
  console.log(`treble: clear ${treble(clear).toFixed(0)}, muffled ${treble(muffled).toFixed(0)}, rebuilt ${treble(rebuilt).toFixed(0)} dB`);
  expect(treble(rebuilt)).toBeGreaterThan(treble(muffled) + 20);
  expect(Math.abs(treble(rebuilt) - treble(clear))).toBeLessThan(10);
});
