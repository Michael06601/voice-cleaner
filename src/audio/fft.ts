/**
 * A mixed-radix FFT for the two frame sizes the models use (960 and 2048).
 * Transforms are unnormalised in both directions, so inverse(forward(x)) = n·x.
 */
export class Fft {
  readonly size: number;
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;
  private readonly factors: number[] = [];
  private readonly bufRe: Float64Array;
  private readonly bufIm: Float64Array;
  private readonly inRe: Float64Array;
  private readonly inIm: Float64Array;
  readonly re: Float64Array;
  readonly im: Float64Array;

  constructor(size: number) {
    this.size = size;
    this.cos = Float64Array.from({ length: size }, (_, i) => Math.cos((2 * Math.PI * i) / size));
    this.sin = Float64Array.from({ length: size }, (_, i) => -Math.sin((2 * Math.PI * i) / size));
    let rest = size;
    for (const p of [4, 2, 3, 5]) {
      while (rest % p === 0) {
        this.factors.push(p);
        rest /= p;
      }
    }
    if (rest !== 1) throw new Error(`Unsupported FFT size ${size}`);
    this.bufRe = new Float64Array(5);
    this.bufIm = new Float64Array(5);
    this.inRe = new Float64Array(size);
    this.inIm = new Float64Array(size);
    this.re = new Float64Array(size);
    this.im = new Float64Array(size);
  }

  /** Real input; the first size/2 + 1 bins of `re` and `im` are the spectrum. */
  forward(input: ArrayLike<number>): void {
    for (let i = 0; i < this.size; i++) this.inRe[i] = input[i];
    this.inIm.fill(0);
    this.step(0, 0, 1, this.size, 0);
  }

  /** Takes size/2 + 1 bins of a real signal's spectrum; the samples (times size) land in `re`. */
  inverse(re: ArrayLike<number>, im: ArrayLike<number>): void {
    const { size } = this;
    const half = size / 2;
    // The inverse of a real signal's spectrum is the forward transform of its conjugate.
    for (let k = 0; k <= half; k++) {
      const edge = k === 0 || k === half;
      this.inRe[k] = re[k];
      this.inIm[k] = edge ? 0 : -im[k];
      if (!edge) {
        this.inRe[size - k] = re[k];
        this.inIm[size - k] = im[k];
      }
    }
    this.step(0, 0, 1, size, 0);
  }

  private step(out: number, at: number, stride: number, n: number, depth: number): void {
    const { re, im, cos, sin, size, bufRe, bufIm } = this;
    if (n === 1) {
      re[out] = this.inRe[at];
      im[out] = this.inIm[at];
      return;
    }
    const p = this.factors[depth];
    const m = n / p;
    for (let q = 0; q < p; q++) this.step(out + q * m, at + q * stride, stride * p, m, depth + 1);

    for (let k = 0; k < m; k++) {
      for (let q = 0; q < p; q++) {
        const i = out + k + q * m;
        const t = q * k * stride;
        const c = cos[t];
        const s = sin[t];
        bufRe[q] = re[i] * c - im[i] * s;
        bufIm[q] = re[i] * s + im[i] * c;
      }
      if (p === 4) {
        const ar = bufRe[0] + bufRe[2], ai = bufIm[0] + bufIm[2];
        const br = bufRe[0] - bufRe[2], bi = bufIm[0] - bufIm[2];
        const cr = bufRe[1] + bufRe[3], ci = bufIm[1] + bufIm[3];
        const dr = bufRe[1] - bufRe[3], di = bufIm[1] - bufIm[3];
        const i = out + k;
        re[i] = ar + cr;
        im[i] = ai + ci;
        re[i + m] = br + di;
        im[i + m] = bi - dr;
        re[i + 2 * m] = ar - cr;
        im[i + 2 * m] = ai - ci;
        re[i + 3 * m] = br - di;
        im[i + 3 * m] = bi + dr;
        continue;
      }
      for (let r = 0; r < p; r++) {
        let sumRe = 0;
        let sumIm = 0;
        for (let q = 0; q < p; q++) {
          const t = ((q * r) % p) * (size / p);
          sumRe += bufRe[q] * cos[t] - bufIm[q] * sin[t];
          sumIm += bufRe[q] * sin[t] + bufIm[q] * cos[t];
        }
        re[out + k + r * m] = sumRe;
        im[out + k + r * m] = sumIm;
      }
    }
  }
}
