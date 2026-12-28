import type * as Ort from 'onnxruntime-web/wasm';
import { BINS, type RestoreNet } from './restore.ts';
import { DENOISE_BINS, type DenoiseNet } from './denoise.ts';

type Runtime = typeof Ort;

const options: Ort.InferenceSession.SessionOptions = {
  executionProviders: ['wasm'],
  graphOptimizationLevel: 'all',
};

export async function loadRestoreNet(ort: Runtime, model: Uint8Array): Promise<RestoreNet> {
  const session = await ort.InferenceSession.create(model, options);
  return async (spec, frames) => {
    const input = new ort.Tensor('float32', spec, [1, 2, BINS, frames]);
    const result = await session.run({ spec: input });
    return result.spec_out.data as Float32Array;
  };
}


/** The length of the network's memory between steps. */
const STATE = 56436;

/** `header` holds the averages the network starts from; the rest of its memory starts at zero. */
export async function loadDenoiseNet(
  ort: Runtime,
  model: Uint8Array,
  header: Float32Array,
): Promise<{ net: DenoiseNet; initialState: Float32Array }> {
  const session = await ort.InferenceSession.create(model, options);
  const [specIn, stateIn] = session.inputNames;
  const [specOut, stateOut] = session.outputNames;
  const initialState = new Float32Array(STATE);
  initialState.set(header);
  return {
    initialState,
    net: async (spec, state) => {
      const result = await session.run({
        [specIn]: new ort.Tensor('float32', spec, [1, 1, DENOISE_BINS, 2]),
        [stateIn]: new ort.Tensor('float32', state, [STATE]),
      });
      return {
        spec: result[specOut].data as Float32Array,
        state: result[stateOut].data as Float32Array,
      };
    },
  };
}
