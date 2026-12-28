import type { Problem } from '../types.ts';
import { MAX_MINUTES } from '../audio/input.ts';

export function clockTime(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds + 0.001));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

export function spokenLength(seconds: number): string {
  const whole = Math.round(seconds);
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  const parts: string[] = [];
  if (minutes) parts.push(`${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`);
  if (rest || !minutes) parts.push(`${rest} ${rest === 1 ? 'second' : 'seconds'}`);
  return parts.join(' ');
}

/** "interview.m4a" becomes "interview-clean.mp3". */
export function cleanName(original: string, extension: string): string {
  const base = original.replace(/\.[^.]*$/, '').trim() || 'recording';
  return `${base}-clean.${extension}`;
}

export function recordingName(when = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const day = `${when.getFullYear()}-${two(when.getMonth() + 1)}-${two(when.getDate())}`;
  return `recording-${day}-${two(when.getHours())}${two(when.getMinutes())}`;
}

const PROBLEMS: Record<Problem, string> = {
  unreadable: 'This file can’t be opened. Try an MP3, M4A, WAV or MP4 file.',
  'too-long': `This is longer than ${MAX_MINUTES} minutes. Cut it into shorter parts first.`,
  'too-big': 'This file is over 700 MB. Save only its sound, or cut it into shorter parts.',
  silent: 'There is no sound in this recording. Check the microphone, or choose another file.',
  'no-microphone': 'No microphone was found. Connect one, or choose a file instead.',
  'microphone-blocked': 'The microphone is blocked. Allow it in the browser’s site settings, then try again.',
  download: 'The cleaning tool didn’t finish downloading. Check your connection, then try again.',
  failed: 'Cleaning stopped before it finished. Close other tabs to free up memory, then try again.',
};
export const problemText = (problem: Problem) => PROBLEMS[problem];
