import { level } from './finish.ts';
import { RATE } from './restore.ts';

/** Signals are brought down by this much so that loud peaks fit through the limiter's curve. */
const HEADROOM = 16;

/**
 * Plays the original and the cleaned version in step, so that switching between them,
 * or moving the strength slider, is heard at once.
 */
export class Player {
  onEnd: () => void = () => {};
  private context: AudioContext | null = null;
  private mixer!: { original: GainNode; clean: GainNode };
  private buffers: { original: AudioBuffer; clean: AudioBuffer | null } | null = null;
  private sources: AudioBufferSourceNode[] = [];
  private startedAt = 0;
  private offset = 0;
  private gains = { original: 1, clean: 0 };

  get playing(): boolean {
    return this.sources.length > 0;
  }

  get length(): number {
    return this.buffers?.original.duration ?? 0;
  }

  get position(): number {
    const now = this.playing ? this.offset + this.context!.currentTime - this.startedAt : this.offset;
    return Math.min(this.length, Math.max(0, now));
  }

  load(original: Float32Array<ArrayBuffer>, clean: Float32Array<ArrayBuffer> | null): void {
    const { position, playing } = this;
    this.halt();
    const wrap = (samples: Float32Array<ArrayBuffer>) => {
      const buffer = new AudioBuffer({ length: samples.length, sampleRate: RATE });
      buffer.copyToChannel(samples, 0);
      return buffer;
    };
    const sameClip = this.buffers?.original.length === original.length;
    this.buffers = { original: wrap(original), clean: clean && wrap(clean) };
    this.offset = sameClip ? position : 0;
    if (playing && sameClip) void this.play();
  }

  /** `amount` is how much of the cleaned version is heard, `gain` how much it is turned up. */
  mix(amount: number, gain: number): void {
    this.gains = { original: (1 - amount) * gain, clean: amount * gain };
    if (!this.context) return;
    const soon = this.context.currentTime + 0.02;
    this.mixer.original.gain.linearRampToValueAtTime(this.gains.original / HEADROOM, soon);
    this.mixer.clean.gain.linearRampToValueAtTime(this.gains.clean / HEADROOM, soon);
  }

  async play(): Promise<void> {
    if (!this.buffers || this.playing) return;
    const context = (this.context ??= this.open());
    await context.resume();
    if (this.playing) return;
    if (this.offset >= this.length - 0.05) this.offset = 0;
    const { original, clean } = this.buffers;
    const at = context.currentTime + 0.03;
    const start = (buffer: AudioBuffer, into: GainNode) => {
      const source = new AudioBufferSourceNode(context, { buffer });
      source.connect(into);
      source.start(at, this.offset);
      return source;
    };
    this.sources = [start(original, this.mixer.original)];
    if (clean) this.sources.push(start(clean, this.mixer.clean));
    this.startedAt = at;
    this.sources[0].onended = () => {
      this.halt();
      this.offset = 0;
      this.onEnd();
    };
  }

  pause(): void {
    this.offset = this.position;
    this.halt();
  }

  seek(seconds: number): void {
    const { playing } = this;
    this.halt();
    this.offset = Math.min(this.length, Math.max(0, seconds));
    if (playing) void this.play();
  }

  private halt(): void {
    for (const source of this.sources) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }
    this.sources = [];
  }

  private open(): AudioContext {
    const context = new AudioContext();
    // The same soft limit that saved files get.
    const steps = 8193;
    const line = Float32Array.from({ length: steps }, (_, i) => (i / (steps - 1)) * 2 * HEADROOM - HEADROOM);
    const limiter = new WaveShaperNode(context, { curve: level(line, 1) });
    limiter.connect(context.destination);
    const into = (gain: number) => {
      const node = new GainNode(context, { gain: gain / HEADROOM });
      node.connect(limiter);
      return node;
    };
    this.mixer = { original: into(this.gains.original), clean: into(this.gains.clean) };
    return context;
  }
}
