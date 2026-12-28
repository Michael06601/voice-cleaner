export interface Clip {
  samples: Float32Array;
  sampleRate: number;
}

/** `noise` takes the background away; `rebuild` also restores a muffled or echoing voice. */
export type Method = 'noise' | 'rebuild';
export type Format = 'mp3' | 'wav';

export type Problem = 'unreadable' | 'too-long' | 'too-big' | 'silent' | 'no-microphone' | 'microphone-blocked' | 'download' | 'failed';

export class AppError extends Error {
  readonly problem: Problem;
  constructor(problem: Problem, options?: ErrorOptions) {
    super(problem, options);
    this.problem = problem;
  }
}
