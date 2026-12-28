import { AppError } from '../types.ts';
import { RATE } from './restore.ts';

/** Both versions are kept in memory, so there has to be a limit. */
export const MAX_MINUTES = 30;
const MAX_FILE_BYTES = 700 * 1024 * 1024;

/** Reads any sound or video file the browser can play, as 48 kHz mono. */
export async function decode(file: Blob): Promise<Float32Array<ArrayBuffer>> {
  if (file.size > MAX_FILE_BYTES) throw new AppError('too-big');
  let buffer: AudioBuffer;
  try {
    buffer = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await file.arrayBuffer());
  } catch (cause) {
    throw new AppError('unreadable', { cause });
  }
  if (buffer.duration > MAX_MINUTES * 60 + 1) throw new AppError('too-long');

  const mono = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const channel = buffer.getChannelData(c);
    for (let i = 0; i < mono.length; i++) mono[i] += channel[i] / buffer.numberOfChannels;
  }
  if (!mono.some((v) => Math.abs(v) > 1e-4)) throw new AppError('silent');
  return mono;
}

export interface Recording {
  stop(): Promise<Blob>;
}

/** Records with the browser's own voice processing off: cleaning is this app's job. */
export async function record(onEnded: () => void): Promise<Recording> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  } catch (cause) {
    const name = (cause as DOMException | undefined)?.name;
    throw new AppError(name === 'NotAllowedError' ? 'microphone-blocked' : 'no-microphone', { cause });
  }
  const recorder = new MediaRecorder(stream, { audioBitsPerSecond: 192000 });
  const parts: Blob[] = [];
  const finished = new Promise<Blob>((resolve) => {
    recorder.ondataavailable = (event) => parts.push(event.data);
    recorder.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      resolve(new Blob(parts, { type: recorder.mimeType }));
      onEnded();
    };
  });
  recorder.start(1000);
  return {
    stop: () => {
      if (recorder.state !== 'inactive') recorder.stop();
      return finished;
    },
  };
}
