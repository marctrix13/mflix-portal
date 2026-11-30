# mflix-portal

Fork von [marcflix](https://github.com/marctrix13/marcflix) (Userscript für
serienstream.to &amp; Co.). Ziel hier: ein **eigenes Serienportal** — am Ende ein
eigenes Netflix, erstmal nur Serien.

## Was das Userscript kann (bleibt Basis)

Autoplay, Netflix-Countdown, Kino-Modus, Sleep-Timer, Intro/Outro-Cut,
Folgenliste, Resume, Favoriten, Warteschlange — alles in `marcflix.user.js`.

## Was das Portal braucht (noch offen)

- **Startseite** mit Suche und „Zuletzt geschaut“
- **Serien-Datenbank** (eigene oder API, z. B. TMDB)
- **Player** (iframe auf die Hoster-URLs) + Resume/Autoplay aus dem Userscript
- **Speicher** für Verlauf/Favoriten (localStorage oder Konto)

## Setup

Kein Build. Userscript direkt in Tampermonkey/Violentmonkey installieren
(`marcflix.user.js`). Portal folgt.