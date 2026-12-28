import type { Format } from '../types.ts';
import { blend, level } from './finish.ts';
import { encodeMp3 } from './mp3.ts';
import { encodeWav } from './wav.ts';

export interface ExportJob {
  original: Float32Array;
  clean: Float32Array;
  amount: number;
  gain: number;
  rate: number;
  format: Format;
}

self.onmessage = ({ data }: MessageEvent<ExportJob>) => {
  const samples = level(blend(data.original, data.clean, data.amount), data.gain);
  const bytes = data.format === 'mp3' ? encodeMp3(samples, data.rate) : encodeWav(samples, data.rate);
  self.postMessage(bytes, { transfer: [bytes.buffer] });
};
