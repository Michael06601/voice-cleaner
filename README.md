# Voice Cleaner

Turns a noisy or muffled voice recording into a clear one. It runs in the browser on a phone or a computer. Everything happens on your device: no recording is ever uploaded.

**[Try it now](https://voicecleaner.melvindynamic.workers.dev/)**, with nothing to install.

![The app on a laptop](docs/laptop.png)

<img src="docs/phone.png" alt="The app on a phone" width="260">

## What it does

- **Opens** a sound or video file, or records from the microphone, up to 30 minutes. From a video it takes the sound only.
- **Listens first**, then picks the right treatment. You can switch and compare:
  - **Background noise**: takes away traffic, generators, rain and fans, and leaves the voice as it is.
  - **Muffled or echoing**: also takes away noise and echo, and rebuilds the sharpness a poor recording lost.
- **Before and After**, switched while it plays.
- **Cleaning strength**, to leave some of the original sound in, and an even, normal loudness.
- **Saves** as MP3 or WAV, in mono.
- **Works offline** once it has been used. The first use downloads the cleaning tool: 10 MB for noise, 36 MB for muffled voices, and 15 MB for the engine that runs them.

## Start it on Windows

Install [Node.js](https://nodejs.org) 22.12 or newer (an even-numbered version), then double-click **Voice Cleaner.cmd**. The first start takes a minute.

On any system: `npm install`, then `npm run dev`, and open the address it prints.

## Put it online

`npm run build` makes a `dist` folder of plain files. Upload it to any static host, such as Cloudflare, Netlify or GitHub Pages. The networks are cut into parts because Cloudflare refuses files over 25 MB. No server or account is needed behind it.

## How well it works

Eight sentences of real Nigerian English ([OpenSLR 70](https://www.openslr.org/70/)) were spoiled in three ways, cleaned, and given to a speech recogniser (Whisper base). The table shows how many words it got wrong, and the overall quality score from Microsoft's DNSMOS, out of 5.

| Recording | Treatment | Wrong words, before → after | Quality, before → after |
| --- | --- | --- | --- |
| Rain, engines, wind and so on | Background noise | 44% → 32% | 2.1 → 3.1 |
| Muffled, in an echoing room | Muffled or echoing | 48% → 40% | 2.9 → 3.2 |
| Muffled, echoing and noisy | Muffled or echoing | 74% → 70% | 2.0 → 3.0 |

This is a small test (91 words), so read it as a direction and not a promise. Even the clean originals scored 22% wrong words with this recogniser.

What it can't do: bring back words that can't be heard at all, or separate two people who talk at once. The sharpness it adds to a muffled voice is a good guess, not the original sound, so don't use a rebuilt recording as evidence.

On a Ryzen 5 PRO 5675U laptop, a 52-second recording took about 23 seconds for noise and 9 seconds for a muffled voice.

## Tests

```
npm test            # the sound processing, with the real networks on real speech
npm run test:e2e    # the whole app, in Microsoft Edge
```

Set `E2E_BROWSER=chrome` to use Chrome instead.

## How it is built

TypeScript and Vite, without a framework. The networks run with [ONNX Runtime Web](https://onnxruntime.ai).

| Where | What |
| --- | --- |
| `src/audio/clean.ts`, `clean.worker.ts` | Shares a recording out over background workers |
| `src/audio/denoise.ts`, `restore.ts` | What goes into and comes out of each network |
| `src/audio/listen.ts` | Decides whether a recording is muffled |
| `src/audio/player.ts` | Before and After, played in step |
| `src/ui/` | The page |
| `public/models/` | The networks |

## Licences

The app's own code is under the [MIT licence](LICENSE). The parts it is built on have their own:

- **Noise**: [DPDFNet](https://github.com/ceva-ip/DPDFNet) by Ceva, model `dpdfnet2_48khz_hr`, [Apache 2.0](public/models/DENOISE-LICENSE.txt).
- **Muffled voices**: [restore](https://huggingface.co/audiojs/restore) by audiojs, [OpenRAIL](public/models/RESTORE-LICENSE.md). Commercial use is allowed. Section 2 of that licence forbids some uses, such as harming or deceiving people, medical advice, and law enforcement, and it applies to everyone who uses this app and to the audio it makes.
- **MP3 files**: [lamejs](https://www.npmjs.com/package/@breezystack/lamejs), LGPL.
- **The test sentence** in `test/fixtures`: Google, CC BY-SA 4.0.
