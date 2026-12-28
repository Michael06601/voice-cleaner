import { AppError, type Method } from '../types.ts';
import type { FromWorker, ToWorker } from './clean.worker.ts';
import { DENOISE_CUT } from './denoise.ts';
import { getDenoiseStart, getModel } from './models.ts';
import { inPieces } from './pieces.ts';
import { RESTORE_CUT, restoreGain } from './restore.ts';

export type Stage = 'download' | 'clean';

/** Each helper holds its own copy of the network, so phones, with less memory, get one. */
function helperCount(): number {
  if (matchMedia('(pointer: coarse)').matches) return 1;
  const cores = navigator.hardwareConcurrency || 2;
  return cores >= 8 ? 3 : cores >= 4 ? 2 : 1;
}

/** Cleans a 48 kHz mono recording. The result has the same length and lines up with it. */
export async function clean(
  samples: Float32Array,
  method: Method,
  onProgress: (stage: Stage, fraction: number) => void,
  signal: AbortSignal,
): Promise<Float32Array> {
  const cut = method === 'rebuild' ? RESTORE_CUT : DENOISE_CUT;
  const pieces = Math.ceil(samples.length / (cut.length - cut.overlap));
  const model = await getModel(method, (f) => onProgress('download', f), signal);
  const start = method === 'noise' ? await getDenoiseStart(signal) : null;
  onProgress('clean', 0);

  const helpers = Array.from({ length: Math.min(helperCount(), Math.max(1, pieces)) }, () => new Helper());
  const stop = () => helpers.forEach((helper) => helper.stop(signal.reason));
  signal.addEventListener('abort', stop);
  try {
    signal.throwIfAborted();
    await Promise.all(helpers.map((helper) => helper.ask({ type: 'load', method, model, start })));
    const gain = method === 'rebuild' ? restoreGain(samples) : 1;
    const free = [...helpers];
    return await inPieces(
      samples,
      cut,
      helpers.length,
      async (piece, report) => {
        const helper = free.pop()!;
        const done = await helper.ask({ type: 'piece', piece, gain }, report);
        free.push(helper);
        return done!;
      },
      (fraction) => onProgress('clean', fraction),
      signal,
    );
  } catch (cause) {
    signal.throwIfAborted();
    throw cause instanceof AppError ? cause : new AppError('failed', { cause });
  } finally {
    signal.removeEventListener('abort', stop);
    helpers.forEach((helper) => helper.stop());
  }
}

class Helper {
  private worker = new Worker(new URL('./clean.worker.ts', import.meta.url), { type: 'module' });
  private fail: ((reason: unknown) => void) | null = null;

  ask(message: ToWorker, onProgress?: (fraction: number) => void): Promise<Float32Array | null> {
    return new Promise((resolve, reject) => {
      this.fail = reject;
      this.worker.onerror = (event) => reject(new Error(event.message || 'The worker stopped'));
      this.worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
        if (data.type === 'progress') onProgress?.(data.fraction);
        else if (data.type === 'error') reject(new Error(data.message));
        else resolve(data.type === 'done' ? data.piece : null);
      };
      this.worker.postMessage(message);
    });
  }

  stop(reason: unknown = new Error('Stopped')): void {
    this.worker.terminate();
    this.fail?.(reason);
  }
}
