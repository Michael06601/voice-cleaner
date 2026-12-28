/** The usual level for a voice in a video or podcast, measured over the parts with speech. */
const TARGET_DB = -18;
const PEAK = 0.89; // -1 dBFS
const MOST_GAIN = 10 ** (30 / 20);
const BLOCK = 4800;

/** Mixes the cleaned voice with some of the original: `amount` 1 is all clean, 0 untouched. */
export function blend(original: Float32Array, clean: Float32Array, amount: number): Float32Array {
  if (amount >= 1) return clean.slice();
  const out = new Float32Array(clean.length);
  for (let i = 0; i < out.length; i++) out[i] = original[i] + (clean[i] - original[i]) * amount;
  return out;
}

/** How much to turn a voice up or down so that it plays at a normal loudness. */
export function levelGain(x: Float32Array): number {
  const blocks: number[] = [];
  for (let at = 0; at < x.length; at += BLOCK) {
    const end = Math.min(x.length, at + BLOCK);
    let sum = 0;
    for (let i = at; i < end; i++) sum += x[i] * x[i];
    blocks.push(sum / (end - at));
  }
  const top = blocks.reduce((most, v) => Math.max(most, v), 0);
  if (top < 1e-9) return 1;
  // Pauses would make a slow talker come out louder, so only blocks near the loudest count.
  const speech = blocks.filter((v) => v > top / 100);
  const level = Math.sqrt(speech.reduce((sum, v) => sum + v, 0) / speech.length);
  return Math.min(MOST_GAIN, 10 ** (TARGET_DB / 20) / level);
}

/** Applies a gain, and rounds off any peak that would go over the limit instead of clipping it. */
export function level(x: Float32Array, gain: number): Float32Array {
  const knee = 0.6;
  const room = PEAK - knee;
  return x.map((v) => {
    const y = v * gain;
    const size = Math.abs(y);
    return size <= knee ? y : Math.sign(y) * (knee + room * Math.tanh((size - knee) / room));
  });
}
