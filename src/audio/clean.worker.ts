import * as ort from 'onnxruntime-web/wasm';
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import { denoisePiece } from './denoise.ts';
import { loadDenoiseNet, loadRestoreNet } from './nets.ts';
import { restorePiece } from './restore.ts';
import type { Method } from '../types.ts';

export type ToWorker =
  | { type: 'load'; method: Method; model: Uint8Array; start: Float32Array | null }
  | { type: 'piece'; piece: Float32Array; gain: number };
export type FromWorker =
  | { type: 'ready' }
  | { type: 'progress'; fraction: number }
  | { type: 'done'; piece: Float32Array<ArrayBuffer> }
  | { type: 'error'; message: string };

type Work = (piece: Float32Array, gain: number) => Promise<Float32Array>;

ort.env.wasm.numThreads = 1; // Several of these workers run side by side instead.
ort.env.wasm.wasmPaths = { wasm: new URL(wasmUrl, self.location.href).href };

const send = (message: FromWorker, transfer: Transferable[] = []) => self.postMessage(message, { transfer });
let work: Work;

async function load(method: Method, model: Uint8Array, start: Float32Array | null): Promise<Work> {
  if (method === 'rebuild') {
    const net = await loadRestoreNet(ort, model);
    return (piece, gain) => restorePiece(piece, gain, net);
  }
  const { net, initialState } = await loadDenoiseNet(ort, model, start!);
  return (piece) => denoisePiece(piece, net, initialState, (fraction) => send({ type: 'progress', fraction }));
}

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  try {
    if (data.type === 'load') {
      work = await load(data.method, data.model, data.start);
      send({ type: 'ready' });
    } else {
      const piece = (await work(data.piece, data.gain)) as Float32Array<ArrayBuffer>;
      send({ type: 'done', piece }, [piece.buffer]);
    }
  } catch (error) {
    send({ type: 'error', message: String(error) });
  }
};
