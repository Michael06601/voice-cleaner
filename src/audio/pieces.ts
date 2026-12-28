export interface Cut {
  /** Samples handed over at a time. */
  length: number;
  /** Samples each piece shares with the one before it. */
  overlap: number;
  /** How much of the end of that overlap is used to fade from one piece to the next. */
  fade: number;
}

/**
 * Runs `work` over a long recording in overlapping pieces, several at once, and joins
 * the results without a seam. Throws the signal's reason if it is aborted.
 */
export async function inPieces(
  x: Float32Array,
  cut: Cut,
  atOnce: number,
  work: (piece: Float32Array, report: (fraction: number) => void) => Promise<Float32Array>,
  onProgress: (fraction: number) => void = () => {},
  signal?: AbortSignal,
): Promise<Float32Array> {
  const out = new Float32Array(x.length);
  if (x.length === 0) return out;
  const step = cut.length - cut.overlap;
  const count = Math.max(1, Math.ceil((x.length - cut.overlap) / step));
  let next = 0;
  const progress = new Float32Array(count);
  const report = (index: number, fraction: number) => {
    progress[index] = fraction;
    onProgress(progress.reduce((sum, v) => sum + v, 0) / count);
  };

  const runner = async () => {
    while (next < count) {
      signal?.throwIfAborted();
      const index = next++;
      const from = index * step;
      const piece = x.slice(from, from + cut.length);
      const done = await work(piece, (fraction) => report(index, fraction));
      signal?.throwIfAborted();

      const skip = index === 0 ? 0 : cut.overlap - cut.fade;
      const fadeOutFrom = index === count - 1 ? Infinity : step + cut.overlap - cut.fade;
      for (let i = skip; i < done.length; i++) {
        let weight = 1;
        if (index > 0 && i < cut.overlap) weight = rise((i - skip) / cut.fade);
        if (i >= fadeOutFrom) weight = 1 - rise((i - fadeOutFrom) / cut.fade);
        out[from + i] += done[i] * weight;
      }
      report(index, 1);
    }
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, count) }, runner));
  return out;
}

const rise = (t: number) => 0.5 - 0.5 * Math.cos(Math.PI * t);
