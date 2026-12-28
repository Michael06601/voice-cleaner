import type { Clip } from '../types.ts';
import { bar, fit, repaintWhenNeeded } from './canvas.ts';
import { spokenLength } from './text.ts';

const STEP = 5;

/** The recording drawn as bars. It is also the seek bar, by pointer and by keyboard. */
export class Waveform {
  private clip: Clip | null = null;
  private peaks: number[] = [];
  private seconds = 0;
  private dragging = false;
  private beforeDrag = 0;

  constructor(
    private canvas: HTMLCanvasElement,
    private on: { seek(seconds: number): void; preview(seconds: number): void; toggle(): void },
  ) {
    repaintWhenNeeded(canvas, () => this.draw());

    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !this.clip) return;
      this.dragging = true;
      this.beforeDrag = this.seconds;
      canvas.setPointerCapture(e.pointerId);
      this.drag(e);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (this.dragging) this.drag(e);
    });
    canvas.addEventListener('pointerup', (e) => {
      if (!this.dragging) return;
      this.drag(e);
      this.dragging = false;
      this.on.seek(this.seconds);
    });
    // The browser took the touch over to scroll the page.
    canvas.addEventListener('pointercancel', () => {
      if (!this.dragging) return;
      this.dragging = false;
      this.move(this.beforeDrag);
      this.on.preview(this.beforeDrag);
    });
    canvas.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const long = this.length;
      const small = Math.max(0.1, Math.min(1, long / 20));
      const target: Record<string, number> = {
        ArrowRight: this.seconds + small,
        ArrowUp: this.seconds + small,
        ArrowLeft: this.seconds - small,
        ArrowDown: this.seconds - small,
        PageUp: this.seconds + small * 5,
        PageDown: this.seconds - small * 5,
        Home: 0,
        End: long,
      };
      if (e.key === ' ' || e.key === 'Enter') {
        if (!e.repeat) this.on.toggle();
      } else if (e.key in target) {
        this.move(target[e.key]);
        this.on.seek(this.seconds);
      } else return;
      e.preventDefault();
    });
  }

  get length(): number {
    return this.clip ? this.clip.samples.length / this.clip.sampleRate : 0;
  }

  show(clip: Clip | null): void {
    if (clip === this.clip) return;
    this.clip = clip;
    this.peaks = [];
    this.canvas.setAttribute('aria-valuemin', '0');
    this.canvas.setAttribute('aria-valuemax', this.length.toFixed(1));
    this.move(this.seconds);
  }

  /** Playback progress; ignored while a finger or mouse is choosing a place. */
  follow(seconds: number): void {
    if (!this.dragging) this.move(seconds);
  }

  private drag(e: PointerEvent): void {
    const box = this.canvas.getBoundingClientRect();
    this.move(((e.clientX - box.left) / box.width) * this.length);
    this.on.preview(this.seconds);
  }

  private move(seconds: number): void {
    this.seconds = Math.min(this.length, Math.max(0, seconds));
    const words = `${spokenLength(this.seconds)} of ${spokenLength(this.length)}`;
    if (this.canvas.getAttribute('aria-valuetext') !== words) this.canvas.setAttribute('aria-valuetext', words);
    const now = this.seconds.toFixed(1);
    if (this.canvas.getAttribute('aria-valuenow') !== now) this.canvas.setAttribute('aria-valuenow', now);
    this.draw();
  }

  private measure(count: number): void {
    const samples = this.clip!.samples;
    const peaks: number[] = [];
    let loudest = 0.2; // Near-silence should look near-silent, not be blown up to full height.
    for (let i = 0; i < count; i++) {
      const end = Math.floor(((i + 1) * samples.length) / count);
      let peak = 0;
      for (let j = Math.floor((i * samples.length) / count); j < end; j++) {
        const size = Math.abs(samples[j]);
        if (size > peak) peak = size;
      }
      peaks.push(peak);
      if (peak > loudest) loudest = peak;
    }
    this.peaks = peaks.map((p) => p / loudest);
  }

  private draw(): void {
    const area = fit(this.canvas);
    if (!area || !this.clip) return;
    const { g, width, height } = area;
    const count = Math.floor((width + 2) / STEP);
    if (this.peaks.length !== count) this.measure(count);
    const style = getComputedStyle(this.canvas);
    const played = style.color;
    const rest = style.getPropertyValue('--wave-rest');
    const x = this.length ? (this.seconds / this.length) * width : 0;
    this.peaks.forEach((peak, i) => {
      g.fillStyle = i * STEP + 1.5 < x ? played : rest;
      bar(g, i * STEP, height / 2, 3, Math.max(3, peak * (height - 8)));
    });
    g.fillStyle = played;
    g.fillRect(Math.min(width - 2, Math.max(0, x - 1)), 0, 2, height);
  }
}
