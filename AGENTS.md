# AGENTS.md

## Overview

This repository contains a single-file userscript, **`marcflix.user.js`** (userscript name: **`mflix`**), that enhances German streaming sites (`serienstream.to`, `serien.sx`, `s.to`, `aniworld.to`, `serienstream.io`, `serienstream.cloud`, `serienstream.cx`) with:

- **Autoplay**: a timer that switches to the next episode
- **Netflix-style countdown overlay** (bottom-right panel with series backdrop, title, progress bar, "Jetzt abspielen") shown before the switch
- **Kino mode**: fullscreen-ish player with the surrounding page chrome hidden
- **Sleep timer**: pauses the player after N minutes
- **Intro/Outro cut**: skip the intro and end before the outro
- **Episode list dropdown**: all seasons/episodes of the current series, per-episode thumbnail, watch progress bar, checkmarks on watched episodes; seasons load lazily when clicked
- **Resume (Weiterschauen)**: playback position per episode is stored and offered again ("Weiter bei 12:34?")
- **Community-Intro (3.5)**: TheIntroDB v4 liefert Intro-Fenster; schwebender Skip-Button und Taste I, standardmäßig aktiviert. Manuelle Cuts bleiben unabhängig.
- **Keyboard**: Space = play/pause, ←/→ = ±10 s, M = mute, F = Kino, P = Portal (works in the top window and inside the player iframe)
- **Favorites**: per-series episode favorites (`☆`/`★` in the episode list) with a `★ Favoriten` toolbar button and list mode. Stored in `mf-fav-<slug>`.
- **Queue**: per-series episode queue (`＋` in the episode list). Autoplay, skip, and the ended event play the first queued episode before falling back to the next episode. Stored in `mf-queue-<slug>`.
- **Portal (3.12)**: Taste **P** oder Klick aufs mflix-Logo öffnet eine linke Leiste mit Serien-Suche (Seitensuche `/?s=…`) und „Zuletzt geschaut“ (Resume-Einträge). Läuft auf jeder unterstützten Seite, nicht nur auf Episodenseiten. Neuer Key `mf-slug-titles`.

There is **no build system, no package manager, no test runner, and no linter**. The only source file is the userscript itself. The `@version` field is bumped manually.

## Install / Run

The script is installed directly into a userscript manager (Tampermonkey, Violentmonkey, or Greasemonkey):

1. Open the raw `marcflix.user.js` in the manager's editor or click its install prompt.
2. Browse to an episode page matching `/serie/<slug>/staffel-<N>/episode-<M>/` on one of the supported sites.

There is nothing to build or test automatically. `git` is the only tooling.

## Architecture

The entire script is one IIFE with `'use strict'`. It self-selects one of two roles at load time based on window context:

```js
if (window.self === window.top && isMain()) { onReady(initPortal); onReady(function(){ if (/\/staffel-\d+\/episode-\d+/.test(location.pathname)) initMain(); }); return; }
if (window.self !== window.top)              { onReady(initFrame); return; }
```

- **`initPortal`** runs in the top window on every supported page and owns the portal overlay (search + last-watched). `initMain` additionally runs only on episode pages.
- **`initFrame`** runs inside the video iframe (usually a VOE embed). It cannot interact with the page directly, so it builds a JS string and injects it via a `<script>` element (then removes it). That injected code hooks the `<video>` element and `jwplayer()` to report playback state back to the parent.

The two sides communicate over `window.postMessage` using a `$`-delimited protocol keyed by `PREFIX = 'mf-v1'`:

| Direction | Message | Meaning |
|---|---|---|
| frame → main | `url` | iframe loaded (resets ended/length/pos state) |
| frame → main | `dur$<sec>` | video duration known |
| frame → main | `pos$<sec>` | current playback position |
| frame → main | `ended` | episode finished |
| frame → main | `play` / `pause` / `resume` | playback state changed |
| main → frame | `cuts$<intro>$<outro>` | set intro/outro cut values |
| frame → main | `introskip` | Taste I im aktiven Player löst denselben Intro-Skip aus |
| main → frame | `state` | Dauer, Position und Wiedergabestatus erneut melden |
| main → frame | `seek$<sec>` | absolute Wiedergabeposition setzen |
| main → frame | `sleep` | pause the player |

### Autoplay flow

1. `initMain` sets a timer (`timerMin` minutes by default) or a video-synced timer once the frame reports `dur`.
2. When the timer reaches `countdownSec` remaining, a top countdown bar appears (`mf-cd-bar`) showing the next episode.
3. At 0, `switchEpisode()` is called. `getNext()` consumes the first queue entry before falling back to the next episode; the entry is removed from the queue once the switch starts.
4. The `ended` event from the player is a second, independent trigger: it stops the timer and starts the countdown bar immediately.
5. `switchEpisode` uses `history.pushState` + `fetch` of the next episode page to extract the VOE iframe URL, then sets `src` on the existing iframe rather than doing a full page reload. On any failure it falls back to `location.href = url`.

## Persistence (localStorage)

All state is stored directly in `localStorage` (the script declares `@grant none`, so no `GM_*` APIs are available):

| Key | Shape | Purpose |
|---|---|---|
| `mf-settings` | JSON `{ timerMin, countdownSec, kinoAuto, introDb, autoSkip }` (`introDb`: boolean, Standard an; `autoSkip`: boolean, Standard aus) | settings panel |
| `mf-sleep-end` | epoch ms timestamp | sleep timer, survives reload |
| `mf-introdb-<slug>` | JSON `{ "<s>-<e>": { at: epochMs, intro: [{ start_ms, end_ms }] } }` | TheIntroDB-Cache, TTL 30 Tage |
| `mf-cuts-<slug>` | JSON `{ intro, outro }` | per-series intro/outro (seconds) |
| `mf-pos-<slug>` | JSON `{ "<s>-<e>": { t: sec, d: sec } }` | resume positions (Weiterschauen) |
| `mf-fav-<slug>` | JSON `{ "<s>-<e>": 1 }` | per-series episode favorites |
| `mf-queue-<slug>` | JSON `[ "<s>-<e>", ... ]` | per-series play queue (FIFO) |
| `mf-slug-titles` | JSON `{ "<slug>": { title, base, last:{s,e}, at, hide } }` | Portal: Titel, Serienpfad, zuletzt geöffnete Folge |
| `mf-cover2-<slug>` | URL-String | Portal: gecachtes Cover |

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
- `findPlayer()` bevorzugt `iframe#player-iframe` bzw. `.inSiteWebStream iframe`, danach VOE-/Redirect-, Player-/Embed-URLs, sonst das breiteste Iframe (>200px, ohne Facebook/Twitter). Die Suche ist idempotent und gegen DOM-Fehler abgesichert.
- Kino mode has a `setInterval` every 2s that re-applies styles while active, because the host page may reset them. It saves original styles in a `Map` (`savedStyles`) and restores them on exit.
- The countdown bar has **two entry points**: the timer reaching `countdownSec` (inside `tick()`) and the player `ended` event (`startEndedCountdown()`). Both write `cdBar._nextUrl` and set `cdRunning`; keep that shared state in mind when editing either path.
- The timer has **two modes**: `videoSynced` (computed from `dur`/`pos` minus the outro cut) vs. a plain `timerMin` fallback. `recalcTimer()` only adjusts the video-synced mode.
- `loadPlayer()` liest die Player- oder VOE-Redirect-URL aus der geladenen Folgenseite und setzt `iframe.src`. Erst beim Iframe-Load werden URL und Wiedergabezustand umgestellt; nach 20 Sekunden oder bei Fehler folgt ein voller Seitenreload.
- **Pause gehört dem Nutzer (3.6).** Der Frame merkt sich in `pausedByUser`, ob pausiert wurde, und `tryPlay()` startet dann nicht. Ohne diese Sperre hat `hookV()` jedes vom Player neu erzeugte `<video>` (Qualitätswechsel, Werbung, Quellenwechsel) sofort wieder abgespielt; die Pause war damit nach spätestens einer Sekunde weg.
- **Tasten im Frame greifen in der Capture-Phase** (`addEventListener('keydown', …, true)`) und rufen für behandelte Tasten `stopImmediatePropagation()`. Sonst lösen Space, ←/→ und M zusätzlich die Tastenkürzel des Players aus, und die Aktion passiert zweimal (Pause wird sofort wieder aufgehoben, Sprünge doppelt).
- Eine startende Wiedergabe beendet die „Weiter bei …?“-Leiste (`pendingResume = null`) und sendet kein `sleep` mehr. Das frühere Pausieren dort hat jedes Play sofort wieder umgedreht, solange die Leiste stand.
- `@version` (currently `3.15`) is bumped manually; older commit messages may mention unrelated v15/v16 numbers from before the rename.

## Community-Intro (3.5)

- IMDb-ID aus `[data-imdb]`, `.imdb-link` oder IMDb-Titellinks lesen; als Fallback die Serien-Basisseite same-origin laden. Die ermittelte ID bzw. das Lookup-Promise wird je Slug im Tab gehalten.
- Ohne frischen Cache startet die API-Abfrage beim ersten gültigen `dur` mit `duration_ms` (Millisekunden). So bleibt es bei einer logischen Abfrage pro Folge und Tab; bei Fehler folgt genau ein Versuch ohne Dauer. `pos` aktualisiert ausschließlich die Anzeige. Ohne Dauer bleibt der Button ohne frischen Cache aus.
- `url` und erfolgreicher Folgenwechsel setzen den Intro-Zustand zurück. Generation und Zustandsvergleich verhindern, dass verspätete Antworten die neue Folge verändern. Ein laufendes Lookup wird bei erneutem Laden derselben Folge geteilt; auch Fehler lösen keine Fetch-Schleife aus.
- Intro-Fenster werden in Sekunden umgerechnet (`start_ms: null` entspricht 0). Sichtbar bei `start <= vPos < end - 1`; Klick oder Taste I sendet `seek$<end + 0.3>` und blendet den Button bis zum nächsten Reset aus.
- Der Button liegt mit z-index 100000 über dem Kino-Iframe (99999) und unter der Toolbar (100001). Seine Position folgt dem sichtbaren Player-Rechteck bei Positionsmeldungen, Scrollen, Resize und Kino-Wechsel. Es werden keine Container-Layouts verändert.
- `mf-cuts-<slug>`, Outro-Timer, Favoriten und Warteschlange bleiben unabhängig von Community-Daten. Credits werden nicht automatisch angewendet.

## Testing

Für 3.5: `node --check marcflix.user.js` ausführen; zusätzlich den erzeugten Iframe-Code separat parsen (er liegt als String vor). API-Beispiel: `curl -fsS 'https://api.theintrodb.org/v4/media?imdb_id=tt0388629&season=1&episode=1'`. Null-/0-Start, Fenstergrenzen, TTL, Dauer-Fallback, deaktiviertes Setting und verspätete Antworten mit temporären Node-Snippets prüfen; keine Testdateien oder Abhängigkeiten im Repo anlegen.

No automated tests exist. Verification is manual: install in a userscript manager, open a supported episode page, and watch the browser console for `[marcflix]` log lines. Console logging is the only observable test signal (`log()` prefixes everything with `[mflix]`).

## Repo notes

- Remote: `https://github.com/marctrix13/marcflix.git`, branch `master`.
- The `.crush/` directory is Crush's internal state (database, logs), not project source — ignore it in any tooling.

## Portal (3.15)

- `initPortal()` hängt an `onReady` auf jeder `isMain()`-Seite; `initMain()` nur auf Episodenseiten (`/staffel-\d+\/episode-\d+/`).
- Das Portal (`#mf-portal`, z-index 100050, `inset:0`) ist eine Mediathek-Startseite als Overlay: Kopfzeile mit Logo, Suchfeld, Schließen; darunter „Weiter schauen" und „Favoriten" als Cover-Karten-Grid (2:3). Es öffnet sich **automatisch nur auf der Startseite** der Hoster-Seite (`/`, ohne Query), nicht auf Serien-/Staffel-/Episodenseiten.
- **P** schaltet um, **Escape** schließt, Klick aufs Logo öffnet (Episodenseiten: Toolbar-Logo, sonst schwebendes `#mf-portal-logo`). Solange das Portal offen ist, setzt es `window.__mflixPortalOpen`; der Tastenhandler von `initMain` tut dann nichts. Beim Öffnen pausiert `window.__mflixPausePlayer()` (sendet `sleep`) die laufende Folge.
- **Datenquellen:** `mf-slug-titles` = `{ slug: { title, base, last:{s,e}, at, hide } }`. `base` ist der Serienpfad (`/serie/<slug>` oder `/anime/stream/<slug>`), `last`/`at` setzt nur der Besuch einer Episodenseite (`touch()`, auch nach jedem Folgenwechsel via `window.__mflixTouch`). Slugs werden **roh** (nicht dekodiert) verwendet, damit sie zu `getSlug()` und den `mf-pos-`/`mf-fav-`-Keys passen.
- **Weiter schauen:** je Serie die letzte geöffnete Folge. Unfertig mit Position → Resume mit Fortschrittsbalken; in `mf-watched-<slug>` → „Nächste Folge" (Klick prüft per `fetch` Folge+1, dann Staffel+1/Folge 1, sonst Serienseite); sonst Folge von vorn. ✕ setzt `hide`, der nächste Besuch einer Folge hebt es auf.
- **Favoriten:** alle Slugs mit `mf-fav-<slug>`, auch ohne Resume-Eintrag.
- **Suche:** live mit 450 ms Verzögerung (ab 2 Zeichen), `GET /api/search/suggest?term=…` → JSON `{ shows:[{name,url}] }` (serienstream, geprüft); Rückfall `/suche?term=…` per `DOMParser` (nur Links auf `/serie/<slug>` bzw. `/anime/stream/<slug>`, je Serie einmal, Titel aus Überschrift/`title`/Bild-`alt`/Linktext, Cover aus dem Treffer-Bild. Veraltete Antworten verwirft ein Zähler (`searchSeq`). Bei Fehler/ohne Treffer: Button „Suche auf der Seite öffnen". `/?s=` ist **keine** Suche (liefert die Startseite).
- **Cover:** `coverFor` lädt lazy (max. 3 parallel) das Poster `/media/images/channel/desktop/<name>` (Name per Regex aus der Serienseite; `og:image` ist nur das Backdrop und Fallback), Treffer in `mf-cover2-<slug>`, Fehlschläge nur pro Tab-Sitzung (`sessionStorage`). Ohne Cover: Farbverlauf (Hash des Slugs) mit Anfangsbuchstabe.

## Verbesserungen 3.11

- Einstellung `autoSkip` („Intro, Outro & Zusammenfassung automatisch überspringen", Standard aus): Sobald gesetzt, löst `autoSkipCheck()` bei jeder Positionsmeldung den Skip ohne Klick aus — Intro/Recap über `requestSkip(part.end)`, Outro über `requestSkip(vLen - 0.15)`.
- Outro-Start = Credits aus TheIntroDB (`credits`, `end_ms: null` = bis zum Schluss) oder manueller Outro-Cut; `parseCredits()` liefert die Startposition, der Cache speichert `credits` mit.
- `autoSkipPart` (Abschnitt) und `autoOutroDone` (Outro) verhindern Retry-Schleifen nach zwei fehlgeschlagenen Versuchen; `resetIntro()` setzt beide zurück. Bei offener „Weiter bei …?"-Leiste, Pause-Ende oder laufendem Skip passiert nichts.

## Verbesserungen 3.8

- Intro und Recap werden getrennt behandelt. `mf-segments-<slug>-<s>-<e>` speichert manuelle Start-/Endmarken pro Folge; sie haben je Abschnitt Vorrang vor Community-Daten und funktionieren auch bei ausgeschaltetem Community-Lookup.
- `skipseek$<id>$<ziel>` wird mit `skipack$<id>$<position>` bestätigt. Ohne Bestätigung folgt nach 1,8 Sekunden ein weiterer Versuch; nach dem zweiten Fehlversuch wird der Button wieder freigegeben. Folgenwechsel verwerfen ausstehende Skips.
- `segment$<start>$<end>$<typ>` spiegelt den aktiven Abschnitt in den Frame. Dort erscheint ein eigener Button im Player-Vollbild. Standardmäßige Video-requestFullscreen-Aufrufe verwenden bei aktivem Script den Playercontainer; native Plattform-Videomodi können weiterhin keine HTML-Overlays darstellen.
- Toolbar und Logo verschwinden im Kino nach drei Sekunden Inaktivität, sofern kein Menü offen ist und weder Fokus noch Maus auf der Toolbar liegen. `activity` und `idle` synchronisieren Mausbewegungen und den Mauszeiger zwischen Frame und Hauptseite.
- Kino sichert die komplette Inline-Style-Deklaration des Iframes sowie Werte und Prioritäten geänderter Vorfahren-Eigenschaften. Scrollposition wird wiederhergestellt. Escape beendet auch den Kino-Fallback ohne Browser-Vollbild.
- Touch-Optimierungen sind auf Nutzerwunsch ausschließlich in TODO.md vorgemerkt.
- Geprüft mit temporären Node-VM-Simulationen: Frame-Syntax, Bestätigungen und verweigerte Skips, ungültige Zielpositionen, Nachrichtenquelle, Vollbildcontainer, Segmentgrenzen und wiederholter Kino-Einstieg mit vollständiger Style-/Prioritäts-/Scroll-Wiederherstellung. Ein realer Browser-/Hoster-Test bleibt erforderlich.
