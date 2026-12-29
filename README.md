# Lightsaber

A phone lightsaber: swing it, stop it dead or knock it, and the sound and light respond. It is a web app with no build step and no dependencies.

**Open it on a phone: https://numbawon.github.io/lightsaber/**

<p>
<img src="docs/idle.png" width="24%" alt="Blue blade switched on">
<img src="docs/clash.png" width="24%" alt="Sparks flying from a strike on the blade">
<img src="docs/unstable.png" width="24%" alt="Jagged red unstable blade">
<img src="docs/settings.png" width="24%" alt="Settings: colour, sound font, volume, sensitivity">
</p>

## Run locally

    python3 -m http.server 8080

Open http://localhost:8080 in Chrome on the phone. Motion sensors need localhost or HTTPS.

## Files

- `app.js`: sensors, touch, sound playback, settings
- `motion.js`: swing and impact detection (tuning values at the top)
- `visual.js`: WebGL blade, hilt and sparks
- `synth.js`: generated fallback sounds
- `fonts/`, `fonts.json`: recorded sound fonts
- `tools/import_font.py`: converts a Proffie-style sound font (needs ffmpeg)
- `test/check.js`, `test/browser.js`: run with `node`; each takes an output folder. The browser test needs Chromium.

When changing files, bump the cache name in `sw.js` and `test/browser.js`.

## Sound credits

From the [ProffieOS SD card pack](https://fredrik.hubbe.net/lightsaber/sound/). Converted to FLAC, trimmed and looped; playback levels adjusted.

- Smooth Jedi, Smooth Fuzz, Rogue Commander: by Thexter, free to use without restrictions
- Teensy: copyright KRSABERS.COM, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)
- Tythonian Crystal: by Dayad Jocen, [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/), non-commercial use only

Licence files are in each font folder. This is an unofficial fan project.
