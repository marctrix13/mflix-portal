# AGENTS.md

## Overview

This repository contains a single-file userscript, **`marcflix.user.js`** (userscript name: **`mflix`**), that enhances German streaming sites (`serienstream.to`, `serien.sx`, `aniworld.to`, `serienstream.io`) with:

- **Autoplay**: a timer that switches to the next episode
- **Netflix-style countdown overlay** (bottom-right panel with series backdrop, title, progress bar, "Jetzt abspielen") shown before the switch
- **Kino mode**: fullscreen-ish player with the surrounding page chrome hidden
- **Sleep timer**: pauses the player after N minutes
- **Intro/Outro cut**: skip the intro and end before the outro
- **Episode list dropdown**: all seasons/episodes of the current series, per-episode thumbnail, watch progress bar, checkmarks on watched episodes; seasons load lazily when clicked
- **Resume (Weiterschauen)**: playback position per episode is stored and offered again ("Weiter bei 12:34?")
- **Keyboard**: Space = play/pause, ←/→ = ±10 s, M = mute, F = Kino (works in the top window and inside the player iframe)
- **Favorites**: per-series episode favorites (`☆`/`★` in the episode list) with a `★ Favoriten` toolbar button and list mode. Stored in `mf-fav-<slug>`.
- **Queue**: per-series episode queue (`＋` in the episode list). Autoplay, skip, and the ended event play the first queued episode before falling back to the next episode. Stored in `mf-queue-<slug>`.

There is **no build system, no package manager, no test runner, and no linter**. The only source file is the userscript itself. The `@version` field is bumped manually.

## Install / Run

The script is installed directly into a userscript manager (Tampermonkey, Violentmonkey, or Greasemonkey):

1. Open the raw `marcflix.user.js` in the manager's editor or click its install prompt.
2. Browse to an episode page matching `/serie/<slug>/staffel-<N>/episode-<M>/` on one of the supported sites.

There is nothing to build or test automatically. `git` is the only tooling.

## Architecture

The entire script is one IIFE with `'use strict'`. It self-selects one of two roles at load time based on window context:

```js
if (window.self === window.top && isMain()) { onReady(initMain); return; }
if (window.self !== window.top)              { onReady(initFrame); return; }
```

- **`initMain`** runs in the top window on a supported site **and only on episode pages** (`/staffel-\d+\/episode-\d+/`). It owns the toolbar, timer, countdown bar, settings UI, Kino mode, and episode navigation.
- **`initFrame`** runs inside the video iframe (usually a VOE embed). It cannot interact with the page directly, so it builds a JS string and injects it via a `<script>` element (then removes it). That injected code hooks the `<video>` element and `jwplayer()` to report playback state back to the parent.

The two sides communicate over `window.postMessage` using a `$`-delimited protocol keyed by `PREFIX = 'mf-v1'`:

| Direction | Message | Meaning |
|---|---|---|
| frame → main | `url` | iframe loaded (resets ended/length/pos state) |
| frame → main | `dur$<sec>` | video duration known |
| frame → main | `pos$<sec>` | current playback position |
| frame → main | `ended` | episode finished |
| frame → main | `play` / `pause` / `resume` | playback state changed |
| main → frame | `navigate$<url>` | switch the iframe to a new VOE URL |
| main → frame | `cuts$<intro>$<outro>` | set intro/outro cut values |
| main → frame | `sleep` | pause the player |

### Autoplay flow

1. `initMain` sets a timer (`timerMin` minutes by default) or a video-synced timer once the frame reports `dur`.
2. When the timer reaches `countdownSec` remaining, a top countdown bar appears (`mf-cd-bar`) showing the next episode.
3. At 0, `switchEpisode()` is called. `getNext()` consumes the first queue entry before falling back to the next episode; the entry is removed from the queue once the switch starts.
4. The `ended` event from the player is a second, independent trigger: it stops the timer and starts the countdown bar immediately.
5. `switchEpisode` uses `history.pushState` + `fetch` of the next episode page to extract the VOE iframe URL, then posts `navigate` to the existing iframe rather than doing a full page reload. On any failure it falls back to `location.href = url`.

## Persistence (localStorage)

All state is stored directly in `localStorage` (the script declares `@grant none`, so no `GM_*` APIs are available):

| Key | Shape | Purpose |
|---|---|---|
| `mf-settings` | JSON `{ timerMin, countdownSec, kinoAuto }` | settings panel |
| `mf-sleep-end` | epoch ms timestamp | sleep timer, survives reload |
| `mf-cuts-<slug>` | JSON `{ intro, outro }` | per-series intro/outro (seconds) |
| `mf-pos-<slug>` | JSON `{ "<s>-<e>": { t: sec, d: sec } }` | resume positions (Weiterschauen) |
| `mf-fav-<slug>` | JSON `{ "<s>-<e>": 1 }` | per-series episode favorites |
| `mf-queue-<slug>` | JSON `[ "<s>-<e>", ... ]` | per-series play queue (FIFO) |

The `slug` is the series part of the URL (`/serie/<slug>/`).

## Conventions

- **IDs and keys are prefixed `mf-`** (marcflix). The script was renamed from a "Global" project to "marcflix" (see commit `acc20d8`); `mf` and the `mf-v1` postMessage prefix reflect that rename. Do not change `PREFIX` casually — it is the protocol key both sides match on.
- **Defensive coding everywhere**: every `localStorage`, `querySelector`, `postMessage`, and fetch is wrapped in `try/catch`, because the target sites change their DOM/embed URLs often.
- **Inline styles** via `Object.assign(el.style, {...})`; there is no CSS file and no stylesheet injection.
- **UI text and comments are German**; commit messages are German too. Keep new UI strings German to match.
- **Mixed JS dialect**: mostly `var`/ES5 function style, but modern syntax (`const`, rest params, arrow-free) appears too. Follow the surrounding code; don't introduce a build step.
- Section dividers use `═══ NAME ═══` comments.

## Gotchas

- **The script runs on every site.** The userscript metadata ends with `@match *://*/*` as a catch-all. Top-window logic is gated by `isMain()` against the `MAIN` array, but the **iframe branch has no hostname check** — it activates in *any* iframe. Keep `MAIN` and the `@match` list (minus the catch-all) in sync when adding/removing a supported site.
- `@run-at document-start` means `document.body` does not exist yet; the `onReady()` helper defers work until `DOMContentLoaded`.
- `@grant none` runs the script in the page context, so it can reach page globals like `jwplayer()` — but the frame side still injects its code as a string `<script>` for reliability. That string is assembled from an array and `.join('')`; editing it means editing a JS string, not normal source.
- `findPlayer()` picks the iframe whose `src` contains `voe` or `player`, otherwise the widest iframe (>200px). It is called repeatedly, so it must stay idempotent.
- Kino mode has a `setInterval` every 2s that re-applies styles while active, because the host page may reset them. It saves original styles in a `Map` (`savedStyles`) and restores them on exit.
- The countdown bar has **two entry points**: the timer reaching `countdownSec` (inside `tick()`) and the player `ended` event (`startEndedCountdown()`). Both write `cdBar._nextUrl` and set `cdRunning`; keep that shared state in mind when editing either path.
- The timer has **two modes**: `videoSynced` (computed from `dur`/`pos` minus the outro cut) vs. a plain `timerMin` fallback. `recalcTimer()` only adjusts the video-synced mode.
- `loadPlayer()` resolves the VOE URL via a `fetch(..., {redirect:'manual'})` on the redirect target, reading the `Location` header. This is fragile and heavily wrapped in fallbacks that end in a full page reload.
- `@version` (currently `3.4`) is bumped manually; older commit messages may mention unrelated v15/v16 numbers from before the rename.

## Testing

No automated tests exist. Verification is manual: install in a userscript manager, open a supported episode page, and watch the browser console for `[marcflix]` log lines. Console logging is the only observable test signal (`log()` prefixes everything with `[marcflix]`).

## Repo notes

- Remote: `https://github.com/marctrix13/marcflix.git`, branch `master`.
- The `.crush/` directory is Crush's internal state (database, logs), not project source — ignore it in any tooling.
