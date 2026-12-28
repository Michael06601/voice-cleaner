import { AppError, type Method } from '../types.ts';

interface Source {
  parts: string[];
  bytes: number;
}

const folder = `${import.meta.env.BASE_URL}models/`;
const SOURCES: Record<Method, Source> = {
  noise: { parts: ['denoise-1.bin'], bytes: 10493337 },
  rebuild: { parts: ['restore-1.bin', 'restore-2.bin', 'restore-3.bin'], bytes: 35929213 },
};

export const megabytes = (method: Method) => Math.round(SOURCES[method].bytes / 1e6);

const kept = new Map<Method, Uint8Array<ArrayBuffer>>();

/** The network's file, fetched once per visit. The service worker keeps it for later ones. */
export async function getModel(
  method: Method,
  onProgress: (fraction: number) => void,
  signal: AbortSignal,
): Promise<Uint8Array<ArrayBuffer>> {
  const have = kept.get(method);
  if (have) return have;
  const { parts, bytes } = SOURCES[method];
  const model = new Uint8Array(bytes);
  let at = 0;
  try {
    for (const part of parts) {
      const response = await fetch(folder + part, { signal });
      if (!response.ok || !response.body) throw new Error(`${part}: ${response.status}`);
      const reader = response.body.getReader();
      for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
        model.set(chunk.value, at);
        at += chunk.value.length;
        onProgress(at / bytes);
      }
    }
    if (at !== bytes) throw new Error(`Got ${at} of ${bytes} bytes`);
  } catch (cause) {
    signal.throwIfAborted();
    throw new AppError('download', { cause });
  }
  kept.set(method, model);
  return model;
}

export async function getDenoiseStart(signal: AbortSignal): Promise<Float32Array<ArrayBuffer>> {
  try {
    const response = await fetch(`${folder}denoise-start.bin`, { signal });
    if (!response.ok) throw new Error(String(response.status));
    return new Float32Array(await response.arrayBuffer());
  } catch (cause) {
    signal.throwIfAborted();
    throw new AppError('download', { cause });
  }
}
