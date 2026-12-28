import { clean, type Stage } from '../audio/clean.ts';
import type { ExportJob } from '../audio/export.worker.ts';
import { levelGain } from '../audio/finish.ts';
import { decode, MAX_MINUTES, record, type Recording } from '../audio/input.ts';
import { soundsMuffled } from '../audio/listen.ts';
import { megabytes } from '../audio/models.ts';
import { Player } from '../audio/player.ts';
import { RATE } from '../audio/restore.ts';
import { AppError, type Clip, type Format, type Method } from '../types.ts';
import { clockTime, cleanName, problemText, recordingName } from './text.ts';
import { Waveform } from './waveform.ts';

type Samples = Float32Array<ArrayBuffer>;
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export function startApp(): void {
  let name = '';
  let original: Samples | null = null;
  /** Finished versions, so that going back to a method is instant. */
  let results: Partial<Record<Method, { samples: Samples; clip: Clip; gain: number }>> = {};
  let originalClip: Clip | null = null;
  let suggested: Method = 'noise';
  let method: Method = 'noise';
  let hearing: 'before' | 'after' = 'after';
  let job: AbortController | null = null;
  let recording: Recording | null = null;
  let busy = false;
  let unsaved = false;

  const player = new Player();
  const status = el('status');
  const progress = el<HTMLProgressElement>('progress');
  const play = el('play');
  const strength = el<HTMLInputElement>('strength');
  const loudness = el<HTMLInputElement>('loudness');
  const fileInput = el<HTMLInputElement>('file-input');
  const methodInputs = [...document.querySelectorAll<HTMLInputElement>('input[name=method]')];

  const wave = new Waveform(el<HTMLCanvasElement>('waveform'), {
    seek: (seconds) => {
      player.seek(seconds);
      showTime();
    },
    preview: (seconds) => showTime(seconds),
    toggle: () => togglePlay(),
  });

  const result = () => results[method];
  const amount = () => Number(strength.value) / 100;
  const gain = () => (loudness.checked ? (result()?.gain ?? 1) : 1);

  function say(text: string, kind: 'info' | 'problem' = 'info'): void {
    status.textContent = text;
    status.dataset.kind = kind;
  }

  function sayProblem(error: unknown): void {
    console.error(error);
    say(problemText(error instanceof AppError ? error.problem : 'failed'), 'problem');
  }

  function showTime(seconds = player.position): void {
    el('time').textContent = `${clockTime(seconds)} / ${clockTime(player.length)}`;
  }

  /** Puts everything on the page in line with the state above. */
  function show(): void {
    const state = recording ? 'recording' : original ? 'clip' : 'empty';
    document.body.dataset.state = state;
    el('empty').hidden = state !== 'empty';
    el('recording').hidden = state !== 'recording';
    el('player').hidden = state !== 'clip';
    el('options').hidden = state !== 'clip';
    el('source').hidden = state === 'recording';
    el('record-label').textContent = original ? 'Record again' : 'Record';
    el('choose').textContent = original ? 'Choose another file' : 'Choose a sound or video';
    for (const id of ['record', 'choose']) el<HTMLButtonElement>(id).disabled = busy;

    const ready = !!result();
    const after = ready && hearing === 'after';
    el('view-before').setAttribute('aria-pressed', String(!after));
    el('view-after').setAttribute('aria-pressed', String(after));
    el<HTMLButtonElement>('view-after').disabled = !ready;
    el('keep').hidden = !ready;
    el('tuning').hidden = !ready;
    el('cancel').hidden = !job;
    el('retry').hidden = state !== 'clip' || ready || !!job;
    progress.hidden = !job;
    for (const input of methodInputs) {
      input.checked = input.value === method;
      el(`suggest-${input.value}`).hidden = input.value !== suggested;
    }
    el('strength-value').textContent = `${strength.value}%`;

    wave.show(after ? result()!.clip : originalClip);
    if (after) player.mix(amount(), gain());
    else player.mix(0, 1);
    showPlaying();
  }

  function showPlaying(): void {
    play.classList.toggle('on', player.playing);
    play.setAttribute('aria-label', player.playing ? 'Pause' : 'Play');
    showTime();
  }

  function tick(): void {
    if (!player.playing) return;
    wave.follow(player.position);
    showTime();
    requestAnimationFrame(tick);
  }

  async function togglePlay(): Promise<void> {
    if (player.playing) player.pause();
    else await player.play();
    showPlaying();
    tick();
  }
  player.onEnd = () => {
    wave.follow(0);
    showPlaying();
  };

  // ---- Getting a recording ----

  /** Work that was never saved is only thrown away if the user agrees. */
  const mayReplace = () => !unsaved || confirm('You haven’t downloaded this one yet. Replace it?');

  async function open(file: Blob, title: string, recorded = false): Promise<void> {
    if (busy || (!recorded && !mayReplace())) return;
    busy = true;
    job?.abort();
    player.pause();
    say('Opening…');
    show();
    try {
      const samples = await decode(file);
      name = title;
      original = samples;
      originalClip = { samples, sampleRate: RATE };
      results = {};
      hearing = 'after';
      unsaved = recorded;
      suggested = method = soundsMuffled(samples) ? 'rebuild' : 'noise';
      player.load(samples, null);
      wave.follow(0);
      busy = false;
      void run();
    } catch (error) {
      busy = false;
      show();
      sayProblem(error);
    }
  }

  async function startRecording(): Promise<void> {
    if (busy || recording || !mayReplace()) return;
    busy = true;
    player.pause();
    show();
    try {
      let clock = 0;
      recording = await record(() => {
        clearInterval(clock);
        void finishRecording();
      });
      job?.abort();
      const began = Date.now();
      el('clock').textContent = '0:00';
      say('');
      clock = window.setInterval(() => {
        const seconds = (Date.now() - began) / 1000;
        el('clock').textContent = clockTime(seconds);
        if (seconds >= MAX_MINUTES * 60) void recording?.stop();
      }, 200);
      show();
      el('stop').focus();
    } catch (error) {
      sayProblem(error);
    }
    busy = false;
    show();
  }

  async function finishRecording(): Promise<void> {
    const blob = await recording!.stop();
    recording = null;
    await open(blob, recordingName(), true);
  }

  // ---- Cleaning ----

  function onProgress(stage: Stage, fraction: number): void {
    progress.value = fraction;
    const percent = `${Math.round(fraction * 100)}%`;
    say(stage === 'download' ? `Getting the cleaning tool (${megabytes(method)} MB, downloads once)… ${percent}` : `Cleaning… ${percent}`);
  }

  async function run(): Promise<void> {
    job?.abort();
    job = null;
    if (!original) return;
    if (result()) {
      player.load(original, result()!.samples);
      say('');
      show();
      return;
    }
    const mine = (job = new AbortController());
    const source = original;
    const wanted = method;
    player.load(source, null);
    progress.value = 0;
    say('Starting…');
    show();
    try {
      const samples = (await clean(source, wanted, (s, f) => job === mine && onProgress(s, f), mine.signal)) as Samples;
      if (job !== mine) return;
      job = null;
      results[wanted] = { samples, clip: { samples, sampleRate: RATE }, gain: levelGain(samples) };
      hearing = 'after';
      unsaved = true;
      player.load(source, samples);
      say('Done. Switch between Before and After to compare.');
    } catch (error) {
      if (job !== mine) return;
      job = null;
      if (mine.signal.aborted) say('Cleaning stopped.');
      else sayProblem(error);
    }
    show();
  }

  // ---- Saving ----

  async function save(format: Format): Promise<void> {
    const ready = result();
    if (!original || !ready || busy) return;
    busy = true;
    say('Saving…');
    show();
    try {
      const bytes = await encode({ original, clean: ready.samples, amount: amount(), gain: gain(), rate: RATE, format });
      const file = cleanName(name, format);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([bytes], { type: format === 'mp3' ? 'audio/mpeg' : 'audio/wav' }));
      link.download = file;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
      unsaved = false;
      say(`Downloaded ${file}`);
    } catch (error) {
      console.error(error);
      say('The file couldn’t be saved. Close other tabs to free up memory, then try again.', 'problem');
    }
    busy = false;
    show();
  }

  // ---- Controls ----

  play.addEventListener('click', () => void togglePlay());
  el('record').addEventListener('click', () => void startRecording());
  el('stop').addEventListener('click', () => void recording?.stop());
  el('choose').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (file) void open(file, file.name);
  });
  el('cancel').addEventListener('click', () => job?.abort());
  el('retry').addEventListener('click', () => void run());
  for (const input of methodInputs) {
    input.addEventListener('change', () => {
      method = input.value as Method;
      void run();
    });
  }
  for (const which of ['before', 'after'] as const) {
    el(`view-${which}`).addEventListener('click', () => {
      hearing = which;
      show();
    });
  }
  strength.addEventListener('input', () => {
    hearing = 'after';
    unsaved = true;
    show();
  });
  loudness.addEventListener('change', () => {
    hearing = 'after';
    unsaved = true;
    show();
  });
  el('download-mp3').addEventListener('click', () => void save('mp3'));
  el('download-wav').addEventListener('click', () => void save('wav'));

  const stage = el('stage');
  document.addEventListener('dragover', (event) => {
    event.preventDefault();
    stage.classList.add('dropping');
  });
  document.addEventListener('dragleave', (event) => {
    if (!event.relatedTarget) stage.classList.remove('dropping');
  });
  document.addEventListener('drop', (event) => {
    event.preventDefault();
    stage.classList.remove('dropping');
    const file = event.dataTransfer?.files[0];
    if (file && !recording) void open(file, file.name);
  });
  window.addEventListener('beforeunload', (event) => {
    if (unsaved || recording) event.preventDefault();
  });

  if (!navigator.mediaDevices || !('MediaRecorder' in window)) el('record').hidden = true;
  el('app').hidden = false;
  show();
}

function encode(job: ExportJob): Promise<Uint8Array<ArrayBuffer>> {
  const worker = new Worker(new URL('../audio/export.worker.ts', import.meta.url), { type: 'module' });
  return new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
    worker.onmessage = (event) => resolve(event.data);
    worker.onerror = (event) => reject(new Error(event.message));
    worker.postMessage(job);
  }).finally(() => worker.terminate());
}
