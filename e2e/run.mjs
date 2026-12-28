// Drives the built app in Edge (or the browser in E2E_BROWSER, such as "chrome") with
// real speech that has been spoiled. Optional argument: a folder for screenshots.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { build, preview } from 'vite';
import { encodeWav } from '../src/audio/wav.ts';
import { add, closeness, lowpass, noise, rms, speech } from '../test/signals.ts';

const shots = process.argv[2];
const port = 4187;
const url = `http://localhost:${port}/`;
if (shots) await mkdir(shots, { recursive: true });
const temp = await mkdtemp(join(tmpdir(), 'cleaner-e2e-'));

const clear = speech();
const long = Float32Array.from({ length: clear.length * 12 }, (_, i) => clear[i % clear.length]);
const save = async (name, samples) => {
  await writeFile(join(temp, name), encodeWav(samples, 48000));
  return join(temp, name);
};
const noisy = await save('my interview.wav', add(clear, noise(clear.length, rms(clear) * 0.8)));
const muffled = await save('muffled.wav', lowpass(clear, 2800));
const longFile = await save('long.wav', add(long, noise(long.length, rms(clear) * 0.5)));
const silent = await save('silent.wav', new Float32Array(48000));
const broken = join(temp, 'broken.mp3');
await writeFile(broken, 'this is not sound');

await build({ logLevel: 'warn', build: { outDir: 'dist-test', emptyOutDir: true } });
const server = await preview({ logLevel: 'warn', build: { outDir: 'dist-test' }, preview: { port, strictPort: true } });
const browser = await chromium.launch({
  channel: process.env.E2E_BROWSER ?? 'msedge',
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${noisy}`],
});

const shot = async (page, name) => shots && page.screenshot({ path: join(shots, `${name}.png`), fullPage: true });
const status = (page, text, timeout = 90_000) => page.locator('#status').filter({ hasText: text }).waitFor({ timeout });
const pressed = (page, id) => page.locator(id).getAttribute('aria-pressed');

async function visit(options) {
  const context = await browser.newContext({ acceptDownloads: true, ...options });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(url);
  return { context, page, errors };
}

async function download(page, button) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.click(button)]);
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) };
}
const samplesOf = (wav) => Float32Array.from({ length: (wav.length - 44) / 2 }, (_, i) => wav.readInt16LE(44 + i * 2) / 32768);

/** Closeness when loudness is left out of it. */
function likeness(reference, y) {
  let ry = 0;
  let yy = 0;
  reference.forEach((v, i) => { ry += v * y[i]; yy += y[i] ** 2; });
  return closeness(reference, y.map((v) => (v * ry) / yy));
}

const checks = {
  async 'cleans a noisy file, compares and saves it'() {
    const { page, errors, context } = await visit({ viewport: { width: 1280, height: 800 } });
    await shot(page, 'laptop-empty');
    await page.setInputFiles('#file-input', noisy);
    await status(page, 'Done');
    assert.equal(await page.locator('input[value=noise]').isChecked(), true);
    assert.equal(await page.locator('#suggest-noise').isVisible(), true);
    assert.equal(await pressed(page, '#view-after'), 'true');
    await shot(page, 'laptop');

    await page.click('#play');
    await page.waitForFunction(() => Number(document.querySelector('#waveform').getAttribute('aria-valuenow')) > 0.3);
    await page.click('#view-before');
    assert.equal(await pressed(page, '#view-before'), 'true');
    assert.equal(await page.locator('#play').getAttribute('aria-label'), 'Pause');
    await page.click('#play');

    await page.uncheck('#loudness');
    const wav = await download(page, '#download-wav');
    assert.equal(wav.name, 'my interview-clean.wav');
    const before = likeness(clear, samplesOf(await readFile(noisy)));
    const after = likeness(clear, samplesOf(wav.bytes));
    console.log(`  noise: ${before.toFixed(1)} dB before, ${after.toFixed(1)} dB after`);
    assert.ok(after > before + 5);

    await page.locator('#strength').fill('0');
    const untouched = samplesOf((await download(page, '#download-wav')).bytes);
    assert.ok(closeness(samplesOf(await readFile(noisy)), untouched) > 40, 'strength 0 is the original');
    const mp3 = await download(page, '#download-mp3');
    assert.equal(mp3.name, 'my interview-clean.mp3');
    assert.equal(mp3.bytes[0], 0xff);
    assert.deepEqual(errors, []);
    await context.close();
  },

  async 'rebuilds a muffled file, on a phone'() {
    const { page, errors, context } = await visit({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
    await shot(page, 'phone-empty');
    await page.setInputFiles('#file-input', muffled);
    await status(page, 'Done');
    assert.equal(await page.locator('input[value=rebuild]').isChecked(), true);
    await shot(page, 'phone');
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    assert.equal(wide, false, 'nothing sticks out sideways');
    const { bytes } = await download(page, '#download-wav');
    const y = samplesOf(bytes);
    const low = lowpass(y, 4000);
    const treble = 20 * Math.log10(rms(y.map((v, i) => v - low[i])) / rms(y));
    console.log(`  treble after: ${treble.toFixed(0)} dB below the voice`);
    assert.ok(treble > -40);
    assert.deepEqual(errors, []);
    await context.close();
  },

  async 'handles a long file, cancelling and changing method'() {
    const { page, errors, context } = await visit({ viewport: { width: 1280, height: 800 } });
    await page.setInputFiles('#file-input', longFile);
    await status(page, 'Cleaning… ');
    await page.waitForFunction(() => document.querySelector('#progress').value > 0);
    await shot(page, 'laptop-working');
    await page.click('#cancel');
    await status(page, 'Cleaning stopped');
    assert.equal(await page.locator('#keep').isVisible(), false);

    const began = Date.now();
    await page.click('#retry');
    await status(page, 'Done');
    console.log(`  ${(long.length / 48000).toFixed(0)} s, noise: ${((Date.now() - began) / 1000).toFixed(1)} s`);
    const joined = samplesOf((await download(page, '#download-wav')).bytes);
    const before = likeness(long, samplesOf(await readFile(longFile)));
    const after = likeness(long, joined);
    console.log(`  long file: ${before.toFixed(1)} dB before, ${after.toFixed(1)} dB after`);
    assert.ok(after > before + 5);
    const again = Date.now();
    await page.locator('input[value=rebuild]').check({ force: true });
    await status(page, 'Cleaning… ');
    await status(page, 'Done');
    console.log(`  ${(long.length / 48000).toFixed(0)} s, rebuild: ${((Date.now() - again) / 1000).toFixed(1)} s`);
    await page.locator('input[value=noise]').check({ force: true });
    await page.waitForFunction(() => document.querySelector('#status').textContent === '');
    assert.equal(await page.locator('#keep').isVisible(), true, 'the first result was kept');
    assert.deepEqual(errors, []);
    await context.close();
  },

  async 'records, explains bad files, and works offline'() {
    const { page, context } = await visit({ viewport: { width: 1280, height: 800 } });
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    await page.setInputFiles('#file-input', broken);
    await status(page, 'can’t be opened');
    await page.setInputFiles('#file-input', silent);
    await status(page, 'no sound');
    await page.click('#record');
    await page.waitForTimeout(3000);
    await page.click('#stop');
    await status(page, 'Done');

    // The recording has not been saved, so replacing it has to be agreed to.
    const asked = [];
    page.on('dialog', (d) => { asked.push(d.type()); void (d.type() === 'beforeunload' ? d.accept() : d.dismiss()); });
    await page.setInputFiles('#file-input', noisy);
    await page.waitForTimeout(300);
    assert.deepEqual(asked, ['confirm']);
    const { name } = await download(page, '#download-mp3');
    assert.match(name, /^recording-\d{4}-\d\d-\d\d-\d{4}-clean\.mp3$/);

    await context.setOffline(true);
    await page.reload();
    await page.setInputFiles('#file-input', noisy);
    await status(page, 'Done');
    await context.close();
  },
};

let failed = 0;
for (const [name, check] of Object.entries(checks)) {
  try {
    await check();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed++;
    console.log(`FAIL ${name}\n`, error);
  }
}
await browser.close();
await server.close();
await rm(temp, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
