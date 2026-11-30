// ==UserScript==
// @name         mflix
// @namespace    http://mflix
// @version      3.15
// @description  mflix – Autoplay, Kino-Modus, Netflix-Countdown, Favoriten & Warteschlange für serienstream.to, aniworld.to
// @author       opencode
// @match        *://serienstream.to/*
// @match        *://serien.sx/*
// @match        *://s.to/*
// @match        *://aniworld.to/*
// @match        *://serienstream.io/*
// @match        *://serienstream.cloud/*
// @match        *://serienstream.cx/*
// @match        *://*/*
// @icon         https://serienstream.to/favicon.ico
// @license      MIT
// @grant        none
// @run-at       document-start
// ==/UserScript==

// ── Changelog ─────────────────────────────────────────────────────────────
// 3.15 Suche über /api/search/suggest (JSON), Cover = Poster aus /media/images/channel/…
//      (og:image war nur das Querformat-Hintergrundbild). Portal überarbeitet: öffnet automatisch nur noch auf der Startseite
//      (nicht auf jeder Serien-/Staffelseite). „Weiter schauen“ zeigt die
//      zuletzt geöffnete Folge je Serie – mit Fortschrittsbalken, bei fertig
//      gesehener Folge die nächste –, Einträge sind per ✕ entfernbar.
//      Favoriten erscheinen auch ohne Resume-Eintrag, Anime-Serien
//      (/anime/stream/…) werden korrekt verlinkt. Suche live mit Verzögerung,
//      nur echte Serienlinks mit Titel/Cover aus dem Treffer. Cover-Laden
//      begrenzt (3 parallel), 404-Seiten liefern kein Cover mehr. Beim
//      Öffnen über einer Folge wird der Player pausiert, Tastenkürzel der
//      Folgenseite ruhen solange das Portal offen ist. P schaltet um.
// 3.14 Mediathek-Startseite: Portal öffnet sich automatisch beim Seitenaufruf
//      (außer auf Episodenseiten), Netflix-Look mit Cover-Karten, Suche bleibt
//      komplett im Overlay. Taste P / Logo-Klick öffnen das Portal immer neu
//      (Startseite), Covers werden pro Slug in mf-cover-<slug> gecacht.
// 3.13 Portal als volle Startseite (Overylay): Suche im Panel (bei CORS direkt
//      auf Suchseite), Favoriten (mf-fav-<slug>) als zweite Sektion.
// 3.12 Portal-Overlay: Taste P öffnet eine linke Leiste mit Serien-Suche
//      (Seitensuche) und „Zuletzt geschaut“ (Resume-Einträge). Klick aufs
//      mflix-Logo öffnet das Portal ebenfalls.
// 3.11 Neue Einstellung „Intro, Outro & Zusammenfassung automatisch
//      überspringen“: bei gesetztem Haken springt mflix ohne Klick über
//      Intro, Credits (TheIntroDB) und Outro-Cut. Ohne Haken bleibt alles
//      beim manuellen Button.
// 3.10 Vollbild als separater Knopf in der Toolbar; Kino-Modus ruft kein
//      Vollbild mehr auf, sondern lässt nur den Player die Browserbreite
//      einnehmen. Escape beendet Kino und Vollbild.
// 3.9  Permanente Timer-Anzeige unten links entfernt.
// 3.8  Bestätigte Skips, Player-Vollbild, Ruhemodus und manuelle Marken.
// 3.7  Zusammenfassung separat überspringen; Vollbild und Scrollsperre.
// 3.6  Pause bleibt Pause: Tauscht der Player das <video>-Element aus
//      (Qualität, Werbung), startet mflix die Wiedergabe nicht mehr von
//      selbst. Tasten greifen vor dem Player und lösen nicht doppelt aus;
//      die „Weiter bei …?“-Leiste blockiert Play/Pause nicht mehr.
// 3.5  Community-Intro über TheIntroDB v4 mit IMDb-Erkennung, 30-Tage-Cache,
//      Skip-Button und Taste I. Player-Nachrichten und Zahlenprüfung abgesichert.
// 3.4  Shuffle entfernt. Favoriten pro Serie (☆/★ in der Folgenliste) und
//      Warteschlange pro Serie: Folgen per ＋ einreihen, die Autoplay-,
//      Skip- und Ended-Navigation spielt zuerst die Warteschlange ab.
// 3.3  Outro-sichere Wiederaufnahme mit Auswahl, vollständiger Staffelkatalog,
//      Shuffle ohne Wiederholungen, sichere Navigation und Player-Ereignisse,
//      pausierbarer Countdown und wiederherstellbarer Kino-Modus.
// 3.2  Staffel-Erkennung robust gemacht (Ursache "nicht alle Staffeln werden
//      geladen"): Staffel-Pills der Seite (#season-nav, data-season-pill,
//      Linktext) werden gelesen, nicht mehr nur "/staffel-N" im href;
//      zusätzlich Link- und <select>-Fallbacks. Fehlende Staffeln hinter der
//      höchsten bekannten Nummer werden per fetch-Probe nachgeladen (gedeckelt,
//      einmal pro Serie und Tab-Session). Staffel-Fehler sind nicht mehr still:
//      Panel zeigt einen Hinweis, erneutes Antippen versucht es nochmal.
// 3.1  Doppelstart-Schutz (zwei parallele Tampermonkey-Instanzen), Logo/Buttons.
// 3.0  Episodenliste, Sleep-Timer, Intro-/Outro-Schnitt, Shuffle.

(function () {
    'use strict';

    var MAIN = ['serienstream.to','serien.sx','s.to','aniworld.to','serienstream.io','serienstream.cloud','serienstream.cx'];
    var PREFIX = 'mf-v1';

    function log(...a) { console.log('[mflix]', ...a); }

    function isMain() {
        const h = location.hostname;
        return MAIN.some(d => h === d || h.endsWith('.' + d));
    }

    function onReady(cb) {
        if (document.readyState === 'loading')
            document.addEventListener('DOMContentLoaded', cb, { once: true });
        else cb();
    }

    var SETTINGS_KEY = 'mf-settings';
    function loadSet() {
        try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; } catch(_) { return {}; }
    }
    function saveSet(s) {
        try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch(_) {}
    }

    if (window.self === window.top && isMain()) {
        onReady(function(){
            initPortal();
            if (/\/staffel-\d+\/episode-\d+/.test(location.pathname)) initMain();
        });
        return;
    }

    if (window.self !== window.top) {
        onReady(initFrame);
        return;
    }

    // ═══ PORTAL (Mediathek-Startseite) ═════════════════════════
    // Overlay auf jeder unterstützten Seite. Öffnet sich automatisch auf der
    // Startseite der Hoster-Seite; Taste P (Umschalten), Klick aufs mflix-Logo
    // und Escape (Schließen) funktionieren überall. Datenquellen sind rein
    // lokal: mf-slug-titles (Titel, Basispfad, letzte Folge), mf-pos-<slug>
    // (Resume), mf-watched-<slug> und mf-fav-<slug>.
    function initPortal() {
        if (window.__mflixPortal || document.getElementById('mf-portal')) return;
        window.__mflixPortal = true;

        var STSLUG = 'mf-slug-titles';
        var COVER_KEY = 'mf-cover2-';
        var isEpisodePage = /\/staffel-\d+\/episode-\d+/.test(location.pathname);

        // ── Speicher ─────────────────────────────────────────────
        function readJson(key, fallback) {
            try {
                var v = JSON.parse(localStorage.getItem(key));
                return v && typeof v === 'object' ? v : fallback;
            } catch(_) { return fallback; }
        }
        function titles() { return readJson(STSLUG, {}); }
        function writeTitles(m) { try { localStorage.setItem(STSLUG, JSON.stringify(m)); } catch(_) {} }
        function prettySlug(slug) {
            return String(slug).replace(/-/g, ' ').replace(/\b\w/g, function(c) { return c.toUpperCase(); });
        }

        // /serie/<slug>[/staffel-N[/episode-M]] oder /anime/stream/<slug>[…]
        function parsePath(path) {
            var m = String(path).match(/^(\/(?:serie|anime\/stream)\/([^\/?#]+))(?:\/staffel-(\d+)(?:\/episode-(\d+))?)?/i);
            if (!m) return null;
            return { base: m[1], slug: m[2], s: m[3] ? +m[3] : 0, e: m[4] ? +m[4] : 0 };
        }
        function cleanTitle(t) {
            t = String(t || '').replace(/\s+/g, ' ').trim();
            return t.length >= 2 && t.length <= 80 ? t : '';
        }
        // Serientitel: Link auf die Serienseite (Breadcrumb o. Ä.), sonst <h1>
        // der Serienseite. Auf Episodenseiten ist <h1> oft der Folgentitel.
        function pageTitle(p) {
            var found = '';
            try {
                var links = document.querySelectorAll('a[href]');
                for (var i = 0; i < links.length && !found; i++) {
                    var a = links[i];
                    if (a.closest && a.closest('#mf-portal')) continue;
                    if (a.pathname.replace(/\/$/, '') === p.base) found = cleanTitle(a.textContent);
                }
                if (!found && !p.s) {
                    var h = document.querySelector('h1');
                    if (h) found = cleanTitle(h.textContent);
                }
            } catch(_) {}
            return found;
        }
        // Merkt die aktuelle Serie. Auf Episodenseiten zählt das als „angesehen“
        // (letzte Folge + Zeitstempel); initMain ruft das nach jedem Folgenwechsel.
        function touch() {
            var p = parsePath(location.pathname);
            if (!p) return;
            var m = titles(), cur = m[p.slug] || {};
            cur.base = p.base;
            var t = pageTitle(p);
            if (t) cur.title = t; else if (!cur.title) cur.title = prettySlug(p.slug);
            if (p.s && p.e) {
                cur.last = { s: p.s, e: p.e };
                cur.at = Date.now();
                delete cur.hide;
            }
            m[p.slug] = cur;
            writeTitles(m);
        }
        window.__mflixTouch = touch;

        function allSlugs() {
            var seen = {}, out = [];
            function add(s) { if (s && !seen[s]) { seen[s] = 1; out.push(s); } }
            Object.keys(titles()).forEach(add);
            try {
                for (var i = 0; i < localStorage.length; i++) {
                    var k = localStorage.key(i) || '';
                    if (k.indexOf('mf-pos-') === 0) add(k.slice(7));
                    else if (k.indexOf('mf-fav-') === 0) add(k.slice(7));
                }
            } catch(_) {}
            return out;
        }
        function titleOf(slug) { var t = titles()[slug]; return (t && t.title) || prettySlug(slug); }
        function epUrl(slug, s, e) {
            var t = titles()[slug];
            var base = (t && t.base) || '/serie/' + slug;
            return location.origin + base + '/staffel-' + s + '/episode-' + e + '/';
        }
        function seriesUrl(slug) {
            var t = titles()[slug];
            return location.origin + ((t && t.base) || '/serie/' + slug) + '/';
        }

        // „Weiter schauen“: je Serie die zuletzt geöffnete Folge.
        //  • unfertig mit Position → Resume mit Fortschrittsbalken
        //  • fertig gesehen        → nächste Folge
        //  • sonst                 → Folge von vorn
        function continueItems() {
            var tm = titles(), out = [];
            Object.keys(tm).forEach(function(slug) {
                var t = tm[slug];
                if (!t || !t.last || t.hide) return;
                var key = t.last.s + '-' + t.last.e;
                var pos = readJson('mf-pos-' + slug, {})[key];
                var watched = readJson('mf-watched-' + slug, {})[key];
                var it = { slug: slug, title: titleOf(slug), at: t.at || 0, s: t.last.s, e: t.last.e, mode: 'start' };
                if (pos && pos.t > 0 && pos.d > 0 && pos.t / pos.d < 0.95) {
                    it.mode = 'resume'; it.t = pos.t; it.pct = Math.min(1, pos.t / pos.d);
                } else if (watched) {
                    it.mode = 'next';
                }
                out.push(it);
            });
            out.sort(function(a, b) { return b.at - a.at; });
            return out;
        }
        function favoriteItems() {
            var tm = titles(), out = [];
            allSlugs().forEach(function(slug) {
                var f = readJson('mf-fav-' + slug, null);
                if (!f) return;
                var eps = Object.keys(f).map(function(k) {
                    var p = k.split('-'); return { s: +p[0], e: +p[1] };
                }).filter(function(x) { return x.s > 0 && x.e > 0; })
                  .sort(function(a, b) { return a.s - b.s || a.e - b.e; });
                if (!eps.length) return;
                out.push({ slug: slug, title: titleOf(slug), eps: eps, at: (tm[slug] && tm[slug].at) || 0 });
            });
            out.sort(function(a, b) { return b.at - a.at || a.title.localeCompare(b.title); });
            return out;
        }
        // Nächste Folge prüfen: erst Folge+1, dann Staffel+1 Folge 1, sonst Serienseite.
        function goNext(slug, s, e) {
            var tries = [epUrl(slug, s, e + 1), epUrl(slug, s + 1, 1)];
            (function next(i) {
                if (i >= tries.length) { location.href = seriesUrl(slug); return; }
                fetch(tries[i], { credentials: 'include' }).then(function(r) {
                    if (r.ok) location.href = tries[i]; else next(i + 1);
                }, function() { next(i + 1); });
            })(0);
        }

        // ── Cover (lazy, höchstens 3 parallel, Treffer dauerhaft gecacht) ──
        var coverCache = {}, coverWaiters = {}, coverQueue = [], coverActive = 0;
        function storedCover(slug) {
            try { return localStorage.getItem(COVER_KEY + slug) || ''; } catch(_) { return ''; }
        }
        function saveCover(slug, url) {
            try { if (url) localStorage.setItem(COVER_KEY + slug, url); } catch(_) {}
        }
        function missed(slug) {
            try { return !!sessionStorage.getItem('mf-cover-miss-' + slug); } catch(_) { return false; }
        }
        function markMiss(slug) {
            try { sessionStorage.setItem('mf-cover-miss-' + slug, '1'); } catch(_) {}
        }
        function absUrl(u) {
            try { return new URL(u, location.origin).href; } catch(_) { return ''; }
        }
        function loadCover(slug, done) {
            var t = titles()[slug];
            var cands = t && t.base ? [t.base + '/'] : ['/serie/' + slug + '/', '/anime/stream/' + slug + '/'];
            (function next(i) {
                if (i >= cands.length) { done(''); return; }
                fetch(location.origin + cands[i], { credentials: 'include' })
                    .then(function(r) { if (!r.ok) throw new Error('http'); return r.text(); })
                    .then(function(html) {
                        // Poster (2:3) liegt unter /media/images/channel/…; og:image ist nur
                        // das Querformat-Hintergrundbild und nicht auf jeder Seite vorhanden.
                        var pm = html.match(/\/media\/images\/channel\/(?:mobile|tablet|desktop|thumb|2x-thumb)\/([\w.\-]+)/);
                        if (pm) return absUrl('/media/images/channel/desktop/' + pm[1]);
                        var doc = new DOMParser().parseFromString(html, 'text/html');
                        var m = doc.querySelector('meta[property="og:image"]');
                        return m ? absUrl(m.getAttribute('content') || '') : '';
                    })
                    .then(function(u) { if (u) done(u); else next(i + 1); },
                          function() { next(i + 1); });
            })(0);
        }
        function pumpCovers() {
            while (coverActive < 3 && coverQueue.length) {
                (function(slug) {
                    coverActive++;
                    loadCover(slug, function(url) {
                        coverActive--;
                        if (url) { coverCache[slug] = url; saveCover(slug, url); } else markMiss(slug);
                        var cbs = coverWaiters[slug] || [];
                        delete coverWaiters[slug];
                        cbs.forEach(function(c) { c(url); });
                        pumpCovers();
                    });
                })(coverQueue.shift());
            }
        }
        function coverFor(slug, cb) {
            var c = coverCache[slug] || storedCover(slug);
            if (c) { coverCache[slug] = c; cb(c); return; }
            if (missed(slug)) return;
            if (coverWaiters[slug]) { coverWaiters[slug].push(cb); return; }
            coverWaiters[slug] = [cb];
            coverQueue.push(slug);
            pumpCovers();
        }
        function placeholderColor(slug) {
            var h = 0;
            for (var i = 0; i < slug.length; i++) h = ((h << 5) - h + slug.charCodeAt(i)) | 0;
            return 'hsl(' + (Math.abs(h) % 360) + ', 55%, 18%)';
        }

        // ── Panel ────────────────────────────────────────────────
        var panel = document.createElement('div');
        panel.id = 'mf-portal';
        Object.assign(panel.style, {
            position:'fixed', inset:'0', zIndex:'100050', background:'#0b0b0b',
            color:'#fff', fontFamily:'Arial,sans-serif', boxSizing:'border-box',
            display:'none', flexDirection:'column', overflowY:'auto'
        });
        document.body.appendChild(panel);

        var bar = document.createElement('div');
        Object.assign(bar.style, {
            position:'sticky', top:'0', zIndex:'2', display:'flex', alignItems:'center',
            gap:'14px', padding:'14px 24px', background:'rgba(11,11,11,0.96)',
            borderBottom:'1px solid #1d1d1d'
        });
        var brand = document.createElement('span');
        brand.textContent = 'mflix';
        Object.assign(brand.style, { fontFamily:'"Arial Black",Arial,sans-serif', fontWeight:'900', fontSize:'30px', color:'#e50914', letterSpacing:'-1px', cursor:'pointer', userSelect:'none' });
        var input = document.createElement('input');
        input.type = 'search';
        input.placeholder = 'Serie suchen…';
        Object.assign(input.style, {
            flex:'1', minWidth:'0', padding:'11px 18px', borderRadius:'999px', border:'1px solid #333',
            background:'#161616', color:'#fff', fontSize:'16px', outline:'none'
        });
        var closeBtn = document.createElement('button');
        closeBtn.textContent = '✕';
        closeBtn.title = 'Schließen (Esc)';
        Object.assign(closeBtn.style, { background:'transparent', color:'#888', border:'none', fontSize:'26px', cursor:'pointer', lineHeight:'1', padding:'0 4px' });
        closeBtn.onmouseenter = function() { closeBtn.style.color = '#fff'; };
        closeBtn.onmouseleave = function() { closeBtn.style.color = '#888'; };
        bar.appendChild(brand); bar.appendChild(input); bar.appendChild(closeBtn);
        panel.appendChild(bar);

        var content = document.createElement('div');
        Object.assign(content.style, { padding:'6px 24px 40px' });
        panel.appendChild(content);

        function gridEl() {
            var g = document.createElement('div');
            Object.assign(g.style, { display:'grid', gridTemplateColumns:'repeat(auto-fill, minmax(150px, 1fr))', gap:'16px' });
            return g;
        }
        function sectionEl(title) {
            var wrap = document.createElement('div');
            var h = document.createElement('div');
            h.textContent = title;
            Object.assign(h.style, { padding:'18px 0 10px', fontSize:'13px', fontWeight:'700', color:'#bbb', letterSpacing:'0.5px', textTransform:'uppercase' });
            var g = gridEl();
            wrap.appendChild(h); wrap.appendChild(g);
            return { wrap: wrap, header: h, grid: g };
        }
        function hint(text) {
            var d = document.createElement('div');
            d.textContent = text;
            Object.assign(d.style, { color:'#777', fontSize:'14px', gridColumn:'1 / -1' });
            return d;
        }
        function fmtTime(sec) {
            sec = Math.max(0, Math.round(sec || 0));
            var m = Math.floor(sec / 60), s = sec % 60;
            return m + ':' + (s < 10 ? '0' : '') + s;
        }

        // ── Karte ────────────────────────────────────────────────
        // o: { slug, title, sub, pct, cover, onClick, onRemove }
        function makeCard(o) {
            var c = document.createElement('a');
            c.href = '#';
            c.title = o.title;
            Object.assign(c.style, { display:'flex', flexDirection:'column', gap:'7px', textDecoration:'none', color:'#fff', borderRadius:'10px', overflow:'hidden', background:'rgba(255,255,255,0.04)', transition:'transform 0.15s, background 0.15s', outline:'none' });
            function hi() { c.style.background = 'rgba(255,255,255,0.1)'; c.style.transform = 'translateY(-3px)'; }
            function lo() { c.style.background = 'rgba(255,255,255,0.04)'; c.style.transform = 'translateY(0)'; }
            c.onmouseenter = hi; c.onmouseleave = lo; c.onfocus = hi; c.onblur = lo;
            c.onclick = function(ev) { ev.preventDefault(); o.onClick(); };

            var wrap = document.createElement('div');
            Object.assign(wrap.style, { position:'relative', width:'100%', paddingTop:'150%', overflow:'hidden', background: placeholderColor(o.slug) });
            var initial = document.createElement('div');
            initial.textContent = (o.title.charAt(0) || '?').toUpperCase();
            Object.assign(initial.style, { position:'absolute', inset:'0', display:'flex', alignItems:'center', justifyContent:'center', fontSize:'46px', fontWeight:'900', color:'rgba(255,255,255,0.25)' });
            wrap.appendChild(initial);
            var img = document.createElement('img');
            img.alt = '';
            Object.assign(img.style, { position:'absolute', inset:'0', width:'100%', height:'100%', objectFit:'cover', opacity:'0', transition:'opacity 0.3s' });
            img.onload = function() { img.style.opacity = '1'; };
            img.onerror = function() { img.style.display = 'none'; };
            wrap.appendChild(img);

            if (o.pct > 0) {
                var track = document.createElement('div');
                Object.assign(track.style, { position:'absolute', left:'0', right:'0', bottom:'0', height:'4px', background:'rgba(255,255,255,0.25)' });
                var fill = document.createElement('div');
                Object.assign(fill.style, { height:'100%', width:Math.round(o.pct * 100) + '%', background:'#e50914' });
                track.appendChild(fill);
                wrap.appendChild(track);
            }
            if (o.onRemove) {
                var rm = document.createElement('button');
                rm.textContent = '✕';
                rm.title = 'Aus der Liste entfernen';
                Object.assign(rm.style, { position:'absolute', top:'6px', right:'6px', width:'26px', height:'26px', border:'none', borderRadius:'50%', background:'rgba(0,0,0,0.7)', color:'#fff', cursor:'pointer', fontSize:'13px', lineHeight:'26px', padding:'0' });
                rm.onmouseenter = function() { rm.style.background = '#e50914'; };
                rm.onmouseleave = function() { rm.style.background = 'rgba(0,0,0,0.7)'; };
                rm.onclick = function(ev) { ev.preventDefault(); ev.stopPropagation(); o.onRemove(); };
                wrap.appendChild(rm);
            }
            c.appendChild(wrap);

            var t = document.createElement('div');
            t.textContent = o.title;
            Object.assign(t.style, { fontSize:'14px', fontWeight:'700', padding:'0 8px', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' });
            c.appendChild(t);
            var s = document.createElement('div');
            s.textContent = o.sub || ' ';
            Object.assign(s.style, { fontSize:'12px', color:'#aaa', padding:'0 8px 9px', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' });
            c.appendChild(s);

            if (o.cover) { img.src = o.cover; }
            else coverFor(o.slug, function(url) { if (url) img.src = url; });
            return c;
        }

        // ── Startseite ───────────────────────────────────────────
        var home = document.createElement('div');
        var secCont = sectionEl('Weiter schauen');
        var secFav = sectionEl('Favoriten');
        home.appendChild(secCont.wrap); home.appendChild(secFav.wrap);
        content.appendChild(home);

        var results = sectionEl('');
        results.wrap.style.display = 'none';
        content.appendChild(results.wrap);

        function renderHome() {
            secCont.grid.innerHTML = '';
            secFav.grid.innerHTML = '';

            var items = continueItems();
            if (!items.length) {
                secCont.grid.appendChild(hint('Noch nichts angesehen. Sobald du eine Folge startest, erscheint sie hier.'));
            }
            items.slice(0, 24).forEach(function(it) {
                var ep = 'S' + it.s + 'E' + it.e;
                var sub = it.mode === 'resume' ? ep + ' · bei ' + fmtTime(it.t)
                        : it.mode === 'next' ? 'Nächste Folge nach ' + ep
                        : ep;
                secCont.grid.appendChild(makeCard({
                    slug: it.slug, title: it.title, sub: sub, pct: it.pct,
                    onClick: function() {
                        if (it.mode === 'next') goNext(it.slug, it.s, it.e);
                        else location.href = epUrl(it.slug, it.s, it.e);
                    },
                    onRemove: function() {
                        var m = titles();
                        if (m[it.slug]) { m[it.slug].hide = 1; writeTitles(m); }
                        renderHome();
                    }
                }));
            });

            var favs = favoriteItems();
            if (!favs.length) secFav.grid.appendChild(hint('Noch keine Favoriten. In der Folgenliste mit ☆ markieren.'));
            favs.slice(0, 24).forEach(function(f) {
                var n = f.eps.length;
                secFav.grid.appendChild(makeCard({
                    slug: f.slug, title: f.title,
                    sub: '★ ' + n + (n === 1 ? ' Folge' : ' Folgen') + ' · S' + f.eps[0].s + 'E' + f.eps[0].e,
                    onClick: function() { location.href = epUrl(f.slug, f.eps[0].s, f.eps[0].e); }
                }));
            });
        }

        // ── Suche (bleibt im Overlay, live mit Verzögerung) ──────
        var searchSeq = 0, searchTimer = null;
        function showHome(on) {
            home.style.display = on ? '' : 'none';
            results.wrap.style.display = on ? 'none' : '';
        }
        function failBox(text, url) {
            results.grid.innerHTML = '';
            results.grid.appendChild(hint(text));
            var btn = document.createElement('button');
            btn.textContent = 'Suche auf der Seite öffnen';
            Object.assign(btn.style, { padding:'10px 20px', background:'#e50914', color:'#fff', border:'none', borderRadius:'8px', cursor:'pointer', gridColumn:'1 / -1', justifySelf:'start' });
            btn.onclick = function() { location.href = url; };
            results.grid.appendChild(btn);
        }
        // Nur echte Serienlinks (/serie/<slug>, /anime/stream/<slug>), je Serie
        // einmal; Titel aus Überschrift, title-Attribut, Bild-alt oder Linktext.
        function parseResults(html) {
            var doc = new DOMParser().parseFromString(html, 'text/html');
            var by = {}, order = [];
            Array.prototype.forEach.call(doc.querySelectorAll('a[href]'), function(a) {
                var u;
                try { u = new URL(a.getAttribute('href'), location.origin); } catch(_) { return; }
                if (u.hostname !== location.hostname) return;
                var p = parsePath(u.pathname);
                if (!p) return;
                var e = by[p.slug];
                if (!e) { e = by[p.slug] = { slug: p.slug, base: p.base, title: '', cover: '' }; order.push(p.slug); }
                var img = a.querySelector('img');
                if (!e.title) {
                    var h = a.querySelector('h1,h2,h3,h4,h5');
                    e.title = cleanTitle(h && h.textContent) || cleanTitle(a.getAttribute('title')) ||
                              cleanTitle(img && img.getAttribute('alt')) || cleanTitle(a.textContent);
                }
                if (!e.cover && img) {
                    var src = img.getAttribute('data-src') || img.getAttribute('data-lazy-src') || img.getAttribute('src') || '';
                    if (src && src.indexOf('data:') !== 0) e.cover = absUrl(src);
                }
            });
            return order.map(function(s) { return by[s]; });
        }
        // serienstream: /api/search/suggest?term=… → { shows:[{name,url}] }.
        // Andere Hoster ohne diesen Endpoint fallen auf die HTML-Suche zurück.
        function searchShows(q) {
            return fetch(location.origin + '/api/search/suggest?term=' + encodeURIComponent(q), { credentials: 'include', headers: { 'Accept': 'application/json', 'X-Requested-With': 'XMLHttpRequest' } })
                .then(function(r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
                .then(function(j) {
                    var out = [];
                    ((j && j.shows) || []).forEach(function(x) {
                        var p = parsePath(String(x.url || ''));
                        if (p) out.push({ slug: p.slug, base: p.base, title: cleanTitle(x.name), cover: '' });
                    });
                    return out;
                })
                .catch(function() {
                    return fetch(location.origin + '/suche?term=' + encodeURIComponent(q), { credentials: 'include' })
                        .then(function(r) { if (!r.ok) throw new Error('http ' + r.status); return r.text(); })
                        .then(parseResults);
                });
        }
        function doSearch() {
            clearTimeout(searchTimer);
            var q = input.value.trim();
            var seq = ++searchSeq;
            if (q.length < 2) { showHome(true); return; }
            showHome(false);
            results.header.textContent = 'Suchergebnisse für „' + q + '“';
            results.grid.innerHTML = '';
            results.grid.appendChild(hint('Suche läuft…'));
            var url = location.origin + '/suche?term=' + encodeURIComponent(q);
            searchShows(q)
                .then(function(found) {
                    if (seq !== searchSeq) return;
                    if (!found.length) { failBox('Keine Treffer.', url); return; }
                    results.grid.innerHTML = '';
                    found.slice(0, 40).forEach(function(r) {
                        var known = titles()[r.slug];
                        if (r.cover && !storedCover(r.slug)) saveCover(r.slug, r.cover);
                        if (!known) {
                            var m = titles();
                            m[r.slug] = { title: r.title || prettySlug(r.slug), base: r.base, at: 0 };
                            writeTitles(m);
                        }
                        results.grid.appendChild(makeCard({
                            slug: r.slug, title: r.title || titleOf(r.slug), cover: r.cover,
                            onClick: function() { location.href = location.origin + r.base + '/'; }
                        }));
                    });
                })
                .catch(function() {
                    if (seq !== searchSeq) return;
                    failBox('Die Suche ist hier nicht erreichbar.', url);
                });
        }
        input.addEventListener('input', function() {
            clearTimeout(searchTimer);
            if (input.value.trim().length < 2) { searchSeq++; showHome(true); return; }
            searchTimer = setTimeout(doSearch, 450);
        });
        input.addEventListener('keydown', function(e) {
            if (e.key === 'Enter') { e.preventDefault(); doSearch(); }
        });

        // ── Öffnen / Schließen ───────────────────────────────────
        function isOpen() { return panel.style.display === 'flex'; }
        function open() {
            input.value = '';
            searchSeq++;
            showHome(true);
            renderHome();
            panel.scrollTop = 0;
            panel.style.display = 'flex';
            window.__mflixPortalOpen = true;
            document.documentElement.style.overflow = 'hidden';
            // Läuft im Hintergrund eine Folge, nicht weiterlaufen lassen.
            if (typeof window.__mflixPausePlayer === 'function') window.__mflixPausePlayer();
            if (floatLogo) floatLogo.style.display = 'none';
            setTimeout(function() { try { input.focus(); } catch(_) {} }, 30);
        }
        function closePanel() {
            if (!isOpen()) return;
            panel.style.display = 'none';
            window.__mflixPortalOpen = false;
            document.documentElement.style.overflow = '';
            if (floatLogo) floatLogo.style.display = '';
        }
        closeBtn.onclick = closePanel;
        brand.onclick = function() { input.value = ''; doSearch(); try { input.focus(); } catch(_) {} };
        window.__mflixTogglePortal = function() { isOpen() ? closePanel() : open(); };
        window.__mflixShowPortal = open;

        // Außerhalb von Episodenseiten gibt es kein Toolbar-Logo: eigenes, dezentes.
        var floatLogo = null;
        if (!isEpisodePage) {
            floatLogo = document.createElement('div');
            floatLogo.id = 'mf-portal-logo';
            floatLogo.textContent = 'mflix';
            floatLogo.title = 'Mediathek öffnen (P)';
            Object.assign(floatLogo.style, {
                position:'fixed', top:'6px', left:'10px', zIndex:'100001',
                fontFamily:'"Arial Black",Arial,sans-serif', fontWeight:'900', fontSize:'22px',
                letterSpacing:'-0.5px', color:'#e50914', cursor:'pointer', userSelect:'none',
                opacity:'0.5', transition:'opacity 0.3s ease', textShadow:'0 1px 4px rgba(0,0,0,0.6)'
            });
            floatLogo.onmouseenter = function() { floatLogo.style.opacity = '1'; };
            floatLogo.onmouseleave = function() { floatLogo.style.opacity = '0.5'; };
            floatLogo.onclick = open;
            document.body.appendChild(floatLogo);
        }

        // P schaltet um (nicht in Eingabefeldern), Escape schließt.
        document.addEventListener('keydown', function(e) {
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            if (e.key === 'Escape' && isOpen()) {
                e.preventDefault(); e.stopImmediatePropagation(); closePanel(); return;
            }
            var t = e.target;
            if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
            if ((e.key === 'p' || e.key === 'P') && !e.repeat) {
                e.preventDefault(); e.stopImmediatePropagation();
                isOpen() ? closePanel() : open();
            }
        }, true);

        // Serie/Folge merken, dann ggf. als Startseite öffnen. Automatisch nur
        // auf der Startseite der Hoster-Seite, nicht auf Serien- oder Staffelseiten.
        touch();
        if (/^\/(?:index\.php)?$/.test(location.pathname) && !location.search) open();
    }

    // ═══ MAIN ═════════════════════════════════════════════════
    function initMain() {
        if (!/\/staffel-\d+\/episode-\d+/.test(location.pathname)) return;
        if (window.__mflixInit || document.getElementById('mf-toolbar')) {
            log('Doppelstart erkannt (zweite Script-Instanz?) – übersprungen');
            return;
        }
        window.__mflixInit = true;
        log('Main');

        var settings = loadSet();
        var timerMin = settings.timerMin || 22;
        var countdownSec = settings.countdownSec || 7;
        var kinoAuto = settings.kinoAuto || false;
        var introDbEnabled = settings.introDb !== false;
        var autoSkipEnabled = settings.autoSkip === true;
        var kinoActive = false;
        var savedStyles = new Map();
        var timerData = null;
        var ended = false;
        var resumeChecked = false;
        var cdRunning = false;
        var cdInterval = null;
        var vLen = null;
        var vPos = 0;
        var navigationPending = false;
        var playbackPaused = false;
        var pendingResume = null;
        var nextRequest = 0;
        var autoplayCancelled = false;

        // ═══ TOOLBAR ═══════════════════════════════════════════
        var toolbar = document.createElement('div');
        toolbar.id = 'mf-toolbar';
        Object.assign(toolbar.style, {
            position:'fixed', top:'8px', right:'8px', zIndex:'100001',
            display:'flex', alignItems:'center', gap:'4px',
            opacity:'0.8', transition:'opacity 0.3s ease',
            fontFamily:'Arial,sans-serif'
        });
        toolbar.onmouseenter = function() { toolbar.style.opacity = '1'; };
        toolbar.onmouseleave = function() { toolbar.style.opacity = '0.8'; };
        document.body.appendChild(toolbar);

        // ═══ MFLIX-LOGO ════════════════════════════════════════
        var logo = document.createElement('div');
        logo.id = 'mf-logo';
        logo.textContent = 'mflix';
        Object.assign(logo.style, {
            position:'fixed', top:'6px', left:'10px', zIndex:'100001',
            fontFamily:'"Arial Black", Arial, sans-serif', fontWeight:'900',
            fontSize:'22px', letterSpacing:'-0.5px', color:'#e50914',
            cursor:'pointer', userSelect:'none', opacity:'0.4',
            transition:'opacity 0.3s ease', textShadow:'0 1px 4px rgba(0,0,0,0.6)'
        });
        logo.onclick = function() {
            // mflix-Logo führt immer zurück zur Mediathek-Startseite.
            if (typeof window.__mflixShowPortal === 'function') window.__mflixShowPortal();
            else if (typeof window.__mflixTogglePortal === 'function') window.__mflixTogglePortal();
        };
        logo.onmouseenter = function() { logo.style.opacity = '1'; };
        logo.onmouseleave = function() { logo.style.opacity = '0.4'; };
        document.body.appendChild(logo);

        function makeToolBtn(text) {
            var b = document.createElement('button');
            b.textContent = text;
            Object.assign(b.style, {
                background:'rgba(0,0,0,0.8)', color:'#fff', border:'none',
                borderRadius:'3px', padding:'3px 8px', cursor:'pointer',
                fontSize:'11px', lineHeight:'1.4', whiteSpace:'nowrap',
                transition:'background 0.15s ease'
            });
            b.onmouseenter = function() { b.style.background = 'rgba(229,9,20,0.85)'; };
            b.onmouseleave = function() { b.style.background = 'rgba(0,0,0,0.8)'; };
            toolbar.appendChild(b);
            return b;
        }

        var kinoBtn = makeToolBtn('⬜ Kino');
        var skipBtn = makeToolBtn('⏭ Skip');
        var gear = makeToolBtn('⚙');

        // ═══ VOLLBILD ══════════════════════════════════════════════
        var fsBtn = makeToolBtn('⤢ Vollbild');
        function updateFsBtn() {
            fsBtn.textContent = document.fullscreenElement ? '⤢ Vollbild verlassen' : '⤢ Vollbild';
        }
        fsBtn.onclick = function() {
            if (document.fullscreenElement) {
                if (document.exitFullscreen) document.exitFullscreen().catch(function() {});
            } else {
                var target = document.documentElement;
                try { if (target && target.requestFullscreen) target.requestFullscreen().catch(function() {}); } catch(_) {}
            }
        };
        document.addEventListener('fullscreenchange', updateFsBtn);

        // ═══ SLEEP TIMER ══════════════════════════════════════
        var sleepEnd = null;
        var sleepInt = null;
        try {
            var _se = parseInt(localStorage.getItem('mf-sleep-end'), 10);
            if (_se && _se > Date.now()) sleepEnd = _se;
        } catch(_) {}

        function sleepLabel() {
            if (!sleepEnd) return '💤';
            var r = Math.max(0, Math.round((sleepEnd - Date.now()) / 1000));
            var m = Math.floor(r / 60), s = r % 60;
            return '💤 ' + m + ':' + (s < 10 ? '0' : '') + s;
        }
        function armSleep() {
            if (sleepInt) clearInterval(sleepInt);
            sleepInt = setInterval(function() {
                sleepBtn.textContent = sleepLabel();
                if (sleepEnd && Date.now() >= sleepEnd) fireSleep();
            }, 1000);
            sleepBtn.textContent = sleepLabel();
        }
        function startSleep(min) {
            sleepEnd = Date.now() + Math.round(min * 60000);
            try { localStorage.setItem('mf-sleep-end', String(sleepEnd)); } catch(_) {}
            armSleep();
        }
        function stopSleep() {
            if (sleepInt) { clearInterval(sleepInt); sleepInt = null; }
            sleepEnd = null;
            try { localStorage.removeItem('mf-sleep-end'); } catch(_) {}
            sleepBtn.textContent = '💤';
        }
        function fireSleep() {
            stopSleep();
            cancelCountdown(false);
            playbackPaused = true;
            log('Sleep-Timer: Pause');
            var p = findPlayer();
            if (p) { try { p.contentWindow.postMessage(PREFIX + '$sleep$', '*'); } catch(_) {} }
        }

        var sleepBtn = makeToolBtn('💤');
        if (sleepEnd) armSleep();

        var sleepPop = document.createElement('div');
        Object.assign(sleepPop.style, {
            position:'fixed', top:'32px', right:'8px', zIndex:'100002',
            background:'rgba(20,20,20,0.95)', color:'#fff', padding:'12px 16px',
            borderRadius:'6px', fontFamily:'Arial,sans-serif', fontSize:'12px',
            display:'none', minWidth:'180px', boxShadow:'0 4px 12px rgba(0,0,0,0.4)'
        });
        var spTitle = document.createElement('div');
        spTitle.textContent = 'Sleep-Timer';
        Object.assign(spTitle.style, { fontWeight:'700', marginBottom:'8px', fontSize:'13px' });
        sleepPop.appendChild(spTitle);

        var spRow = document.createElement('div');
        Object.assign(spRow.style, { display:'flex', alignItems:'center', gap:'6px', marginBottom:'8px' });
        var spInput = document.createElement('input');
        spInput.type = 'number';
        spInput.min = '1';
        spInput.max = '999';
        spInput.value = '30';
        Object.assign(spInput.style, { width:'56px', textAlign:'center', fontSize:'11px', background:'rgba(255,255,255,0.08)', color:'#fff', border:'1px solid rgba(255,255,255,0.15)', borderRadius:'3px', padding:'2px 4px' });
        spRow.appendChild(spInput);
        var spUnit = document.createElement('span');
        spUnit.textContent = 'Minuten';
        Object.assign(spUnit.style, { fontSize:'11px', opacity:'0.6' });
        spRow.appendChild(spUnit);
        sleepPop.appendChild(spRow);

        var spPresets = document.createElement('div');
        Object.assign(spPresets.style, { display:'flex', gap:'4px', marginBottom:'8px' });
        [15, 30, 45, 60].forEach(function(mv) {
            var pb = document.createElement('button');
            pb.textContent = mv;
            Object.assign(pb.style, {
                flex:'1', padding:'4px 0', fontSize:'11px', border:'none',
                borderRadius:'3px', cursor:'pointer',
                background:'rgba(255,255,255,0.08)', color:'#fff',
                transition:'background 0.15s ease'
            });
            pb.onmouseenter = function() { pb.style.background = 'rgba(229,9,20,0.75)'; };
            pb.onmouseleave = function() { pb.style.background = 'rgba(255,255,255,0.08)'; };
            pb.onclick = function() { startSleep(mv); sleepPop.style.display = 'none'; };
            spPresets.appendChild(pb);
        });
        sleepPop.appendChild(spPresets);

        var spActions = document.createElement('div');
        Object.assign(spActions.style, { display:'flex', gap:'4px' });
        var spStart = document.createElement('button');
        spStart.textContent = 'Start';
        Object.assign(spStart.style, {
            flex:'1', padding:'5px 0', fontSize:'11px', border:'none',
            borderRadius:'3px', cursor:'pointer', fontWeight:'600',
            background:'#e50914', color:'#fff'
        });
        spStart.onclick = function() {
            var v = parseInt(spInput.value, 10);
            if (isNaN(v) || v < 1) v = 1;
            if (v > 999) v = 999;
            startSleep(v);
            sleepPop.style.display = 'none';
        };
        var spStop = document.createElement('button');
        spStop.textContent = 'Aus';
        Object.assign(spStop.style, {
            flex:'1', padding:'5px 0', fontSize:'11px', border:'none',
            borderRadius:'3px', cursor:'pointer', fontWeight:'600',
            background:'rgba(255,255,255,0.08)', color:'#fff'
        });
        spStop.onclick = function() { stopSleep(); sleepPop.style.display = 'none'; };
        spActions.appendChild(spStart);
        spActions.appendChild(spStop);
        sleepPop.appendChild(spActions);

        document.body.appendChild(sleepPop);

        sleepBtn.onclick = function(e) {
            e.stopPropagation();
            var open = sleepPop.style.display !== 'none';
            sleepPop.style.display = open ? 'none' : 'block';
            settingsPanel.style.display = 'none';
        };
        document.addEventListener('click', function(e) {
            if (sleepPop.style.display !== 'none' && !sleepPop.contains(e.target) && e.target !== sleepBtn) {
                sleepPop.style.display = 'none';
            }
        });

        // ═══ NETFLIX-COUNTDOWN (Overlay unten rechts) ══════════
        var coverUrl = (function() {
            try {
                var m = document.querySelector('meta[property="og:image"]');
                return m ? (m.getAttribute('content') || '') : '';
            } catch(_) { return ''; }
        })();

        var cdBar = document.createElement('div');
        cdBar.id = 'mf-cd-panel';
        Object.assign(cdBar.style, {
            position:'fixed', right:'24px', bottom:'24px', zIndex:'100010',
            width:'340px', maxWidth:'82vw', background:'#141414',
            display:'none', flexDirection:'column', overflow:'hidden',
            fontFamily:'Arial,sans-serif', color:'#fff',
            borderRadius:'8px', boxShadow:'0 10px 40px rgba(0,0,0,0.75)',
            border:'1px solid rgba(255,255,255,0.1)'
        });

        var cdCover = document.createElement('img');
        cdCover.id = 'mf-cd-cover';
        Object.assign(cdCover.style, { width:'100%', height:'160px', objectFit:'cover', display:'none', background:'#000' });
        cdCover.onerror = function() { cdCover.style.display = 'none'; };
        cdBar.appendChild(cdCover);

        var cdBody = document.createElement('div');
        Object.assign(cdBody.style, { padding:'12px 14px 14px' });

        var cdHead = document.createElement('div');
        Object.assign(cdHead.style, { display:'flex', alignItems:'center', justifyContent:'space-between', gap:'8px', marginBottom:'6px' });
        var cdEpLabel = document.createElement('span');
        Object.assign(cdEpLabel.style, { fontSize:'12px', opacity:'0.65', textTransform:'uppercase', letterSpacing:'0.5px' });
        cdEpLabel.textContent = 'Nächste Folge';
        var cdCount = document.createElement('span');
        cdCount.id = 'mf-cd-count';
        Object.assign(cdCount.style, { fontSize:'13px', fontWeight:'700', color:'#e50914', whiteSpace:'nowrap' });
        cdHead.appendChild(cdEpLabel);
        cdHead.appendChild(cdCount);
        cdBody.appendChild(cdHead);

        var cdEpInfo = document.createElement('div');
        cdEpInfo.id = 'mf-cd-epinfo';
        Object.assign(cdEpInfo.style, { fontSize:'14px', fontWeight:'600', lineHeight:'1.35', marginBottom:'10px' });
        cdBody.appendChild(cdEpInfo);

        var cdProgress = document.createElement('div');
        Object.assign(cdProgress.style, { height:'3px', background:'rgba(255,255,255,0.18)', borderRadius:'2px', overflow:'hidden', marginBottom:'12px' });
        var cdProgressFill = document.createElement('div');
        Object.assign(cdProgressFill.style, { height:'100%', width:'100%', background:'#e50914', transition:'width 1s linear' });
        cdProgress.appendChild(cdProgressFill);
        cdBody.appendChild(cdProgress);

        var cdRight = document.createElement('div');
        Object.assign(cdRight.style, { display:'flex', gap:'8px', alignItems:'center' });

        var cdPlayBtn = document.createElement('button');
        cdPlayBtn.textContent = '▶ Jetzt abspielen';
        Object.assign(cdPlayBtn.style, {
            flex:'1', padding:'9px 14px', fontSize:'13px', border:'none',
            borderRadius:'4px', cursor:'pointer', fontWeight:'700',
            background:'#fff', color:'#000', transition:'background 0.15s ease'
        });
        cdPlayBtn.onmouseenter = function() { cdPlayBtn.style.background = '#e6e6e6'; };
        cdPlayBtn.onmouseleave = function() { cdPlayBtn.style.background = '#fff'; };

        var cdCancelBtn = document.createElement('button');
        cdCancelBtn.textContent = '✕';
        Object.assign(cdCancelBtn.style, {
            padding:'9px 12px', fontSize:'13px', border:'none',
            borderRadius:'4px', cursor:'pointer', fontWeight:'600',
            background:'rgba(255,255,255,0.1)', color:'rgba(255,255,255,0.75)',
            transition:'background 0.15s ease'
        });
        cdCancelBtn.onmouseenter = function() { cdCancelBtn.style.background = 'rgba(255,255,255,0.2)'; };
        cdCancelBtn.onmouseleave = function() { cdCancelBtn.style.background = 'rgba(255,255,255,0.1)'; };

        cdRight.appendChild(cdPlayBtn);
        cdRight.appendChild(cdCancelBtn);
        cdBody.appendChild(cdRight);
        cdBar.appendChild(cdBody);

        cdPlayBtn.onclick = function() { cancelCountdown(true); };
        cdCancelBtn.onclick = function() { cancelCountdown(false); };

        document.body.appendChild(cdBar);

        function showCdCover() {
            if (!coverUrl) return;
            if (cdCover.getAttribute('src') !== coverUrl) cdCover.src = coverUrl;
            cdCover.style.display = 'block';
        }
        function setCdProgress(pct) {
            if (pct < 0) pct = 0;
            if (pct > 100) pct = 100;
            cdProgressFill.style.width = pct + '%';
        }

        // ═══ SENDEN AN DEN PLAYER ══════════════════════════════
        function sendToPlayer(msg) {
            var p = findPlayer();
            if (p) { try { p.contentWindow.postMessage(PREFIX + '$' + msg, '*'); } catch(_) {} }
        }

        // ═══ COMMUNITY-INTRO (THEINTRODB) ══════════════════════
        var pendingSkip = null;
        var skipSerial = 0;
        var autoSkipPart = '';
        var autoOutroDone = false;
        var manualRows = [];
        function manualKey() {
            var cur = getCurrent();
            return cur ? 'mf-segments-' + getSlug() + '-' + cur.s + '-' + cur.e : '';
        }
        function manualSegments() {
            try { return JSON.parse(localStorage.getItem(manualKey())) || {}; } catch(_) { return {}; }
        }
        var introState = null;
        var introGeneration = 0;
        var imdbPromises = {};
        var introRequests = {};
        var introBtn = document.createElement('button');
        introBtn.id = 'mf-intro-skip';
        introBtn.textContent = '⏭ Intro überspringen';
        Object.assign(introBtn.style, {
            position:'fixed', display:'none', zIndex:'100000',
            background:'rgba(20,20,20,0.9)', color:'#fff', border:'1px solid #aaa',
            borderRadius:'4px', padding:'10px 16px', cursor:'pointer',
            fontFamily:'Arial,sans-serif', fontSize:'14px'
        });
        // Feste Position ohne Eingriff in das Layout der Player-Umgebung.
        document.body.appendChild(introBtn);

        function parseIntro(data) {
            var parts = [];
            ['recap', 'intro'].forEach(function(type) {
                if (data && Array.isArray(data[type])) data[type].forEach(function(part) {
                    if (part) parts.push(Object.assign({}, part, { type:type }));
                });
            });
            return parts.reduce(function(result, part) {
                if (!part || typeof part.end_ms !== 'number' || !isFinite(part.end_ms)) return result;
                var start = part.start_ms == null ? 0 : part.start_ms;
                if (typeof start !== 'number' || !isFinite(start) || start < 0 || part.end_ms <= start) return result;
                result.push({ start: start / 1000, end: part.end_ms / 1000, type:part.type });
                return result;
            }, []);
        }
        // Credits (Outro) aus der TheIntroDB. Ein offenes Ende (null) heißt
        // „bis zum Schluss“; beides liefert die Startposition in Sekunden.
        function parseCredits(data) {
            try {
                if (!data || !Array.isArray(data.credits)) return null;
                for (var i = 0; i < data.credits.length; i++) {
                    var part = data.credits[i];
                    if (!part || typeof part.start_ms !== 'number' || !isFinite(part.start_ms) || part.start_ms < 0) continue;
                    if (part.end_ms == null) return part.start_ms / 1000;
                    if (typeof part.end_ms === 'number' && isFinite(part.end_ms) && part.end_ms > part.start_ms) return part.start_ms / 1000;
                }
            } catch(_) {}
            return null;
        }
        function currentIntro() {
            if (!introState || navigationPending || ended || pendingResume !== null) return null;
            var manual = manualSegments();
            var parts = parseIntro(manual).concat(introDbEnabled ? introState.parts.filter(function(part) { return !manual[part.type]; }) : []);
            for (var i = 0; i < parts.length; i++) {
                var part = parts[i];
                if (vPos >= part.start && vPos < part.end - 1 && (!vLen || part.end <= vLen)) return part;
            }
            return null;
        }
        function updateIntroButton() {
            introBtn.style.display = 'none';
            var part = currentIntro();
            sendToPlayer('segment$' + (part ? part.start + '$' + part.end + '$' + part.type : ''));
            introBtn.disabled = !!pendingSkip;
            if (!part) return;
            introBtn.textContent = part.type === 'recap' ? '⏭ Zusammenfassung überspringen' : '⏭ Intro überspringen';
            if (pendingSkip) introBtn.textContent = '⏳ Wird übersprungen…';
            try {
                var player = findPlayer();
                if (!player) return;
                if (document.fullscreenElement && document.fullscreenElement !== document.documentElement) return;
                var rect = player.getBoundingClientRect();
                var left = Math.max(0, rect.left), right = Math.min(window.innerWidth, rect.right);
                var top = Math.max(0, rect.top), bottom = Math.min(window.innerHeight, rect.bottom);
                if (right - left < 240 || bottom - top < 80) return;
                introBtn.style.left = (left + 16) + 'px';
                introBtn.style.top = (bottom - 110) + 'px';
                introBtn.style.display = 'block';
            } catch(_) {}
        }
        function requestSkip(end) {
            if (pendingSkip || !isFinite(end)) return;
            var request = { id:++skipSerial, end:end, tries:0, generation:introGeneration };
            pendingSkip = request;
            function attempt() {
                if (pendingSkip !== request || request.generation !== introGeneration) return;
                request.tries++;
                sendToPlayer('skipseek$' + request.id + '$' + Math.min(vLen || Infinity, request.end + 0.05));
                updateIntroButton();
                setTimeout(function() {
                    if (pendingSkip !== request) return;
                    if (request.tries < 2) attempt();
                    else { pendingSkip = null; updateIntroButton(); log('Skip nicht bestätigt – erneut versuchen.'); }
                }, 1800);
            }
            attempt();
        }
        function skipIntro() {
            var part = currentIntro();
            if (!part) return;
            requestSkip(part.end);
        }
        // ═══ AUTOMATISCHES ÜBERSPRINGEN ══════════════════════════
        // Start des Outros: Credits aus der TheIntroDB (Ende offen) oder
        // der manuelle Outro-Cut. null = kein Outro bekannt.
        function outroStart() {
            var cut = getCuts().outro;
            var credits = introState && typeof introState.outro === 'number' && isFinite(introState.outro) ? introState.outro : null;
            if (credits != null && cut > 0) return Math.min(credits, (vLen || credits) - cut);
            if (credits != null) return credits;
            if (cut > 0 && vLen) return Math.max(0, vLen - cut);
            return null;
        }
        function autoSkipCheck() {
            if (!autoSkipEnabled || pendingSkip || navigationPending || ended || pendingResume !== null) return;
            var os = vLen && vPos > 0 ? outroStart() : null;
            if (os != null && !autoOutroDone && vPos >= os - 0.25) {
                autoOutroDone = true;
                log('Outro automatisch übersprungen');
                requestSkip(Math.max(0, vLen - 0.15));
                return;
            }
            var part = currentIntro();
            if (!part) { autoSkipPart = ''; return; }
            var key = part.type + ':' + part.start + '-' + part.end;
            if (autoSkipPart === key) return;
            autoSkipPart = key;
            log('Automatisch übersprungen:', part.type);
            requestSkip(part.end);
        }
        introBtn.onclick = skipIntro;
        window.addEventListener('resize', updateIntroButton);
        window.addEventListener('scroll', updateIntroButton, { passive: true });

        function readImdb(doc) {
            try {
                var nodes = doc.querySelectorAll('[data-imdb], .imdb-link, a[href*="imdb.com/title/tt"]');
                for (var i = 0; i < nodes.length; i++) {
                    var match = ((nodes[i].getAttribute('data-imdb') || '') + ' ' +
                        (nodes[i].getAttribute('href') || '') + ' ' + nodes[i].textContent).match(/tt\d+/i);
                    if (match) return match[0].toLowerCase();
                }
            } catch(_) {}
            return null;
        }
        function seriesImdb(slug) {
            if (imdbPromises[slug]) return imdbPromises[slug];
            var id = readImdb(document);
            imdbPromises[slug] = id ? Promise.resolve(id) : Promise.resolve().then(function() {
                return fetchDocument(location.origin + getSeriesBase());
            }).then(function(result) {
                var doc = new DOMParser().parseFromString(result.html, 'text/html');
                var match = result.html.match(/tt\d+/i);
                return readImdb(doc) || (match ? match[0].toLowerCase() : null);
            }).catch(function(err) { log('IMDb-Erkennung fehlgeschlagen:', err.message); return null; });
            return imdbPromises[slug];
        }
        function readIntroCache(slug, key) {
            try {
                var cache = JSON.parse(localStorage.getItem('mf-introdb-' + slug));
                var entry = cache && cache[key];
                if (entry && typeof entry.at === 'number' && entry.at <= Date.now() &&
                    Date.now() - entry.at < 30 * 86400000 && Array.isArray(entry.intro) && Array.isArray(entry.recap)) return entry;
            } catch(_) {}
            return null;
        }
        function saveIntroCache(slug, key, data) {
            try {
                var cache = JSON.parse(localStorage.getItem('mf-introdb-' + slug));
                if (!cache || typeof cache !== 'object' || Array.isArray(cache)) cache = {};
                cache[key] = { at: Date.now(), intro: data.intro || [], recap: data.recap || [], credits: data.credits || [] };
                localStorage.setItem('mf-introdb-' + slug, JSON.stringify(cache));
            } catch(_) {}
        }
        function fetchIntro(url) {
            // Auch synchrone Fetch-Fehler gelangen in den Promise-Fehlerpfad.
            return Promise.resolve().then(function() {
                var controller = new AbortController();
                var timeout = setTimeout(function() { controller.abort(); }, 10000);
                return Promise.resolve().then(function() {
                    return fetch(url, { signal: controller.signal, credentials:'omit' });
                }).then(function(r) {
                    if (!r.ok) throw new Error('HTTP ' + r.status);
                    return r.json();
                }).then(function(data) { clearTimeout(timeout); return data; }, function(err) {
                    clearTimeout(timeout); throw err;
                });
            });
        }
        function resetIntro() {
            introGeneration++;
            pendingSkip = null;
            autoSkipPart = '';
            autoOutroDone = false;
            introBtn.style.display = 'none';
            refreshManualRows();
            var cur = getCurrent(), slug = getSlug();
            introState = cur && slug ? { slug:slug, key:cur.s + '-' + cur.e, s:cur.s, e:cur.e,
                parts:[], outro:null, skipped:false, started:false } : null;
            loadIntro();
        }
        function loadIntro() {
            var state = introState, generation = introGeneration;
            if (!introDbEnabled || !state || state.started) return;
            var cached = readIntroCache(state.slug, state.key);
            if (cached) {
                state.started = true;
                state.parts = parseIntro(cached);
                state.outro = parseCredits(cached);
                updateIntroButton();
                autoSkipCheck();
                return;
            }
            // Erst mit bekannter Dauer abfragen; pos-Ereignisse lösen keine Requests aus.
            if (!vLen) return;
            state.started = true;
            var requestKey = state.slug + '/' + state.key;
            if (!introRequests[requestKey]) {
                var durationMs = Math.round(vLen * 1000);
                introRequests[requestKey] = seriesImdb(state.slug).then(function(id) {
                    if (!id) return null;
                    var url = 'https://api.theintrodb.org/v4/media?imdb_id=' + encodeURIComponent(id) +
                        '&season=' + state.s + '&episode=' + state.e;
                    return fetchIntro(url + '&duration_ms=' + durationMs).catch(function() {
                        return fetchIntro(url);
                    });
                }).then(function(data) {
                    if (data && (Array.isArray(data.intro) || Array.isArray(data.recap))) saveIntroCache(state.slug, state.key, data);
                    return data;
                }).catch(function(err) { log('TheIntroDB nicht verfügbar:', err.message); return null; });
            }
            introRequests[requestKey].then(function(data) {
                if (generation !== introGeneration || state !== introState) return;
                state.parts = parseIntro(data);
                state.outro = parseCredits(data);
                updateIntroButton();
                autoSkipCheck();
            });
        }

        // ═══ WEITERSCHAUEN ═════════════════════════════════════
        function fmtTime(sec) {
            sec = Math.max(0, Math.round(sec || 0));
            var m = Math.floor(sec / 60), s = sec % 60;
            return m + ':' + (s < 10 ? '0' : '') + s;
        }
        function getPosMap() {
            var slug = getSlug();
            if (!slug) return {};
            try {
                var m = JSON.parse(localStorage.getItem('mf-pos-' + slug));
                if (m && typeof m === 'object') return m;
            } catch(_) {}
            return {};
        }
        function savePos(s, e, t, d) {
            var slug = getSlug();
            if (!slug || navigationPending || ended || pendingResume !== null || !isFinite(t) || t < 10 || !d) return;
            if (nearEnd(t, d)) { completeCurrent(); return; }
            try {
                var m = getPosMap();
                var previous = m[s + '-' + e];
                if (previous && Math.abs(previous.t - t) < 5 && previous.d === Math.round(d)) return;
                m[s + '-' + e] = { t: Math.round(t), d: Math.round(d || 0) };
                localStorage.setItem('mf-pos-' + slug, JSON.stringify(m));
            } catch(_) {}
        }
        function clearPos(s, e) {
            var slug = getSlug();
            if (!slug) return;
            try {
                var m = getPosMap();
                delete m[s + '-' + e];
                localStorage.setItem('mf-pos-' + slug, JSON.stringify(m));
            } catch(_) {}
        }

        var resumeBox = document.createElement('div');
        Object.assign(resumeBox.style, {
            position:'fixed', bottom:'16px', left:'50%', transform:'translateX(-50%)',
            zIndex:'100011', background:'rgba(20,20,20,0.95)', color:'#fff',
            fontFamily:'Arial,sans-serif', fontSize:'12px',
            padding:'8px 14px', borderRadius:'20px',
            display:'none', alignItems:'center', gap:'10px',
            boxShadow:'0 4px 16px rgba(0,0,0,0.5)', border:'1px solid rgba(255,255,255,0.12)'
        });
        var resumeMsg = document.createElement('span');
        var resumeContinueBtn = document.createElement('button');
        resumeContinueBtn.textContent = 'Fortsetzen';
        Object.assign(resumeContinueBtn.style, { border:'none', background:'#e50914', color:'#fff', fontSize:'11px', padding:'3px 10px', borderRadius:'12px', cursor:'pointer' });
        var resumeStartBtn = document.createElement('button');
        resumeStartBtn.textContent = 'Von Anfang';
        Object.assign(resumeStartBtn.style, {
            border:'none', background:'rgba(255,255,255,0.12)', color:'#fff',
            fontSize:'11px', padding:'3px 10px', borderRadius:'12px', cursor:'pointer'
        });
        resumeStartBtn.onmouseenter = function() { resumeStartBtn.style.background = 'rgba(229,9,20,0.8)'; };
        resumeStartBtn.onmouseleave = function() { resumeStartBtn.style.background = 'rgba(255,255,255,0.12)'; };
        resumeBox.appendChild(resumeMsg);
        resumeBox.appendChild(resumeContinueBtn);
        resumeBox.appendChild(resumeStartBtn);
        document.body.appendChild(resumeBox);

        function hideResume() {
            pendingResume = null;
            resumeBox.style.display = 'none';
        }
        function showResume(t) {
            pendingResume = t;
            sendToPlayer('sleep');
            resumeMsg.textContent = 'Weiter bei ' + fmtTime(t) + '?';
            resumeBox.style.display = 'flex';
            updateIntroButton();
        }
        resumeContinueBtn.onclick = function() {
            if (pendingResume === null) return;
            var t = pendingResume;
            pendingResume = null;
            sendToPlayer('seek$' + t);
            hideResume();
            sendToPlayer('play');
        };
        resumeStartBtn.onclick = function() {
            var cur = getCurrent();
            if (cur) clearPos(cur.s, cur.e);
            pendingResume = null;
            sendToPlayer('seek$0');
            hideResume();
            sendToPlayer('play');
        };

        // ═══ COUNTDOWN LOGIC ═══════════════════════════════════
        function startEndedCountdown(nextUrl) {
            if (cdRunning || autoplayCancelled || navigationPending) return;
            cdRunning = true;
            cdBar._nextUrl = nextUrl;
            cdEpLabel.textContent = isQueuedUrl(nextUrl) ? 'Aus der Warteschlange' : 'Nächste Folge';
            cdEpInfo.textContent = getNextEpInfo(nextUrl);
            showCdCover();
            cdBar.style.display = 'flex';
            var remain = countdownSec;
            cdCount.textContent = remain + 's';
            setCdProgress(100);

            cdInterval = setInterval(function() {
                if (playbackPaused) return;
                remain--;
                if (remain <= 0) {
                    clearInterval(cdInterval);
                    cdInterval = null;
                    cancelCountdown(true);
                    return;
                }
                cdCount.textContent = remain + 's';
                setCdProgress(Math.round(remain / countdownSec * 100));
            }, 1000);
        }

        function cancelCountdown(doSwitch) {
            nextRequest++;
            if (!doSwitch) autoplayCancelled = true;
            if (cdInterval) { clearInterval(cdInterval); cdInterval = null; }
            cdBar.style.display = 'none';
            cdRunning = false;
            skipBtn.textContent = '⏭ Skip';
            stopTimer();
            if (doSwitch && cdBar._nextUrl) {
                var url = cdBar._nextUrl;
                cdBar._nextUrl = null;
                completeCurrent();
                switchEpisode(url);
            } else {
                cdBar._nextUrl = null;
            }
        }

        function getNextEpInfo(url) {
            try {
                var m = url.match(/\/staffel-(\d+)\/episode-(\d+)/i);
                if (m) {
                    var s = +m[1], e = +m[2];
                    var label = 'Staffel ' + s + ', Episode ' + e;
                    try {
                        if (listData && listData[s]) {
                            for (var i = 0; i < listData[s].length; i++) {
                                if (listData[s][i].e === e && listData[s][i].name) return label + ': ' + listData[s][i].name;
                            }
                        }
                    } catch(_) {}
                    return label;
                }
            } catch(_) {}
            return 'Nächste Episode';
        }

        // ═══ SETTINGS PANEL ════════════════════════════════════
        var settingsPanel = document.createElement('div');
        settingsPanel.id = 'mf-settings';
        Object.assign(settingsPanel.style, {
            position:'fixed', top:'32px', right:'8px', zIndex:'100002',
            background:'rgba(20,20,20,0.95)', color:'#fff', padding:'12px 16px',
            borderRadius:'6px', fontFamily:'Arial,sans-serif', fontSize:'12px',
            display:'none', minWidth:'200px', boxShadow:'0 4px 12px rgba(0,0,0,0.4)'
        });
        (function() {
            var title = document.createElement('div');
            title.textContent = 'Autoplay (während Folge)';
            Object.assign(title.style, { fontWeight:'700', marginBottom:'8px', fontSize:'13px' });
            settingsPanel.appendChild(title);

            var desc = document.createElement('div');
            desc.textContent = 'Countdown-Leiste erscheint X Sek. vor Timer-Ende, bei 0 → nächste Folge';
            Object.assign(desc.style, { marginBottom:'8px', opacity:'0.7', fontSize:'11px' });
            settingsPanel.appendChild(desc);

            var tLabel = document.createElement('div');
            tLabel.textContent = 'Timer-Dauer (Minuten):';
            Object.assign(tLabel.style, { marginBottom:'4px' });
            settingsPanel.appendChild(tLabel);

            var sliderRow = document.createElement('div');
            Object.assign(sliderRow.style, { display:'flex', alignItems:'center', gap:'6px' });
            var slider = document.createElement('input');
            slider.type = 'range';
            slider.min = '0.5';
            slider.max = '999';
            slider.step = '0.5';
            slider.value = String(timerMin);
            Object.assign(slider.style, { flex:'1' });
            sliderRow.appendChild(slider);
            var timerNum = document.createElement('input');
            timerNum.type = 'number';
            timerNum.min = '0.5';
            timerNum.max = '999';
            timerNum.step = '0.5';
            timerNum.value = timerMin;
            Object.assign(timerNum.style, { width:'60px', textAlign:'center', fontSize:'11px', background:'rgba(255,255,255,0.08)', color:'#fff', border:'1px solid rgba(255,255,255,0.15)', borderRadius:'3px', padding:'2px 4px' });
            sliderRow.appendChild(timerNum);
            var timerUnit = document.createElement('span');
            timerUnit.textContent = 'min';
            Object.assign(timerUnit.style, { fontSize:'11px', opacity:'0.6' });
            sliderRow.appendChild(timerUnit);
            settingsPanel.appendChild(sliderRow);

            function saveTimerVal(v) {
                timerMin = v;
                slider.value = String(v);
                timerNum.value = v;
                var s = loadSet(); s.timerMin = v; saveSet(s);
            }
            slider.oninput = function() { saveTimerVal(parseFloat(slider.value)); };
            timerNum.onchange = function() { var v=parseFloat(timerNum.value); if(isNaN(v)||v<0.5)v=0.5; if(v>999)v=999; saveTimerVal(v); };

            var cdLabel = document.createElement('div');
            cdLabel.textContent = 'Netflix-Countdown (Sekunden):';
            Object.assign(cdLabel.style, { marginTop:'8px', marginBottom:'4px' });
            settingsPanel.appendChild(cdLabel);

            var cdSliderRow = document.createElement('div');
            Object.assign(cdSliderRow.style, { display:'flex', alignItems:'center', gap:'6px' });
            var cdSlider = document.createElement('input');
            cdSlider.type = 'range';
            cdSlider.min = '3';
            cdSlider.max = '15';
            cdSlider.value = String(countdownSec);
            Object.assign(cdSlider.style, { flex:'1' });
            cdSliderRow.appendChild(cdSlider);
            var cdNum = document.createElement('input');
            cdNum.type = 'number';
            cdNum.min = '3';
            cdNum.max = '15';
            cdNum.step = '1';
            cdNum.value = countdownSec;
            Object.assign(cdNum.style, { width:'46px', textAlign:'center', fontSize:'11px', background:'rgba(255,255,255,0.08)', color:'#fff', border:'1px solid rgba(255,255,255,0.15)', borderRadius:'3px', padding:'2px 4px' });
            cdSliderRow.appendChild(cdNum);
            var cdUnit = document.createElement('span');
            cdUnit.textContent = 's';
            Object.assign(cdUnit.style, { fontSize:'11px', opacity:'0.6' });
            cdSliderRow.appendChild(cdUnit);
            settingsPanel.appendChild(cdSliderRow);

            function saveCdVal(v) {
                countdownSec = v;
                cdSlider.value = String(v);
                cdNum.value = v;
                var s = loadSet(); s.countdownSec = v; saveSet(s);
            }
            cdSlider.oninput = function() { saveCdVal(parseInt(cdSlider.value, 10)); };
            cdNum.onchange = function() { var v=parseInt(cdNum.value,10); if(isNaN(v)||v<3)v=3; if(v>15)v=15; saveCdVal(v); };

            var toggleRow = document.createElement('div');
            Object.assign(toggleRow.style, { marginTop:'8px', display:'flex', alignItems:'center', gap:'6px' });
            var toggle = document.createElement('input');
            toggle.type = 'checkbox';
            toggle.checked = kinoAuto;
            toggleRow.appendChild(toggle);
            var toggleLabel = document.createElement('span');
            toggleLabel.textContent = 'Kino automatisch';
            toggleRow.appendChild(toggleLabel);
            settingsPanel.appendChild(toggleRow);
            toggle.onchange = function() {
                kinoAuto = toggle.checked;
                var s = loadSet(); s.kinoAuto = kinoAuto; saveSet(s);
            };

            var introRow = document.createElement('label');
            Object.assign(introRow.style, { marginTop:'8px', display:'flex', alignItems:'center', gap:'6px' });
            var introToggle = document.createElement('input');
            introToggle.type = 'checkbox';
            introToggle.checked = introDbEnabled;
            introRow.appendChild(introToggle);
            introRow.appendChild(document.createTextNode('Intro & Zusammenfassung (TheIntroDB)'));
            settingsPanel.appendChild(introRow);
            introToggle.onchange = function() {
                introDbEnabled = introToggle.checked;
                var s = loadSet(); s.introDb = introDbEnabled; saveSet(s);
                loadIntro();
                updateIntroButton();
            };

            var autoRow = document.createElement('label');
            Object.assign(autoRow.style, { marginTop:'8px', display:'flex', alignItems:'center', gap:'6px' });
            var autoToggle = document.createElement('input');
            autoToggle.type = 'checkbox';
            autoToggle.checked = autoSkipEnabled;
            autoRow.appendChild(autoToggle);
            autoRow.appendChild(document.createTextNode('Intro, Outro & Zusammenfassung automatisch überspringen'));
            settingsPanel.appendChild(autoRow);
            autoToggle.onchange = function() {
                autoSkipEnabled = autoToggle.checked;
                var s = loadSet(); s.autoSkip = autoSkipEnabled; saveSet(s);
                autoSkipPart = '';
                autoSkipCheck();
                log('Auto-Skip ' + (autoSkipEnabled ? 'an' : 'aus'));
            };

            var cutTitle = document.createElement('div');
            cutTitle.textContent = 'Intro/Outro-Cut (Videolänge-Timer)';
            Object.assign(cutTitle.style, { marginTop:'12px', fontWeight:'700', marginBottom:'6px', fontSize:'13px' });
            settingsPanel.appendChild(cutTitle);

            var cutDesc = document.createElement('div');
            cutDesc.textContent = 'Timer = Videolänge − Intro − Outro, gespeichert pro Serie';
            Object.assign(cutDesc.style, { marginBottom:'8px', opacity:'0.7', fontSize:'11px' });
            settingsPanel.appendChild(cutDesc);

            var slugRow = document.createElement('div');
            var slug = getSlug();
            slugRow.textContent = slug ? decodeURIComponent(slug).replace(/-/g, ' ') : 'unbekannte Serie';
            Object.assign(slugRow.style, { marginBottom:'8px', fontSize:'11px', fontStyle:'italic', opacity:'0.9' });
            settingsPanel.appendChild(slugRow);

            var curCuts = getCuts();
            function cutRow(labelText, val, onchange) {
                var row = document.createElement('div');
                Object.assign(row.style, { display:'flex', alignItems:'center', justifyContent:'space-between', gap:'8px', marginBottom:'4px' });
                var lab = document.createElement('span');
                lab.textContent = labelText;
                row.appendChild(lab);
                var inp = document.createElement('input');
                inp.type = 'number';
                inp.min = '0';
                inp.max = '1800';
                inp.step = '5';
                inp.value = val;
                Object.assign(inp.style, { width:'56px', textAlign:'center', fontSize:'11px', background:'rgba(255,255,255,0.08)', color:'#fff', border:'1px solid rgba(255,255,255,0.15)', borderRadius:'3px', padding:'2px 4px' });
                inp.onchange = function() {
                    var v = parseInt(inp.value, 10);
                    if (isNaN(v) || v < 0) v = 0;
                    if (v > 1800) v = 1800;
                    inp.value = v;
                    onchange(v);
                };
                row.appendChild(inp);
                settingsPanel.appendChild(row);
            }
            cutRow('Intro-Cut (Sek.):', curCuts.intro, function(v) {
                var c = getCuts(); c.intro = v; saveCuts(c); pushCuts(); recalcTimer();
            });
            cutRow('Outro-Cut (Sek.):', curCuts.outro, function(v) {
                var c = getCuts(); c.outro = v; saveCuts(c); pushCuts(); recalcTimer();
            });
        })();
        function refreshManualRows() {
            var data = manualSegments();
            manualRows.forEach(function(row) {
                var part = data[row.type] && data[row.type][0];
                row.start.value = part ? (part.start_ms || 0) / 1000 : '';
                row.end.value = part ? part.end_ms / 1000 : '';
            });
        }
        var manualTitle = document.createElement('p');
        manualTitle.textContent = 'Eigene Marken für diese Folge (Sekunden). Überschreiben Community-Daten.';
        settingsPanel.appendChild(manualTitle);
        ['recap', 'intro'].forEach(function(type) {
            var row = document.createElement('div');
            row.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin:10px 0;align-items:center';
            var label = document.createElement('span');
            label.textContent = type === 'recap' ? 'Zusammenfassung' : 'Intro';
            row.appendChild(label);
            var fields = [];
            ['Start', 'Ende'].forEach(function(name) {
                var input = document.createElement('input');
                input.type = 'number'; input.min = '0'; input.step = '0.1'; input.placeholder = name;
                input.setAttribute('aria-label', label.textContent + ' ' + name + ' in Sekunden');
                input.style.cssText = 'width:68px;color:#fff;background:#222;border:1px solid #777;padding:6px';
                row.appendChild(input); fields.push(input);
                var mark = document.createElement('button'); mark.textContent = name + ' jetzt';
                mark.onclick = function() { input.value = Math.round(vPos * 10) / 10; };
                row.appendChild(mark);
            });
            var save = document.createElement('button'); save.textContent = 'Speichern';
            var status = document.createElement('span'); status.setAttribute('role', 'status');
            save.onclick = function() {
                var start = Number(fields[0].value), end = Number(fields[1].value);
                if (!fields[0].value || !fields[1].value || !isFinite(start) || !isFinite(end) || start < 0 || end <= start || (vLen && end > vLen)) {
                    status.textContent = 'Gültigen Start und ein späteres Ende eintragen.'; return;
                }
                try {
                    var data = manualSegments(); data[type] = [{ start_ms:start * 1000, end_ms:end * 1000 }];
                    localStorage.setItem(manualKey(), JSON.stringify(data)); status.textContent = 'Gespeichert'; updateIntroButton();
                } catch(_) { status.textContent = 'Speichern fehlgeschlagen'; }
            };
            var remove = document.createElement('button'); remove.textContent = 'Zurücksetzen';
            remove.onclick = function() {
                try { var data = manualSegments(); delete data[type]; localStorage.setItem(manualKey(), JSON.stringify(data)); refreshManualRows(); updateIntroButton(); status.textContent = 'Community-Daten aktiv'; } catch(_) { status.textContent = 'Zurücksetzen fehlgeschlagen'; }
            };
            row.appendChild(save); row.appendChild(remove); row.appendChild(status); settingsPanel.appendChild(row);
            manualRows.push({ type:type, start:fields[0], end:fields[1] });
        });
        refreshManualRows();
        document.body.appendChild(settingsPanel);

        gear.onclick = function() {
            settingsPanel.style.display = settingsPanel.style.display === 'none' ? 'block' : 'none';
        };
        document.addEventListener('click', function(e) {
            if (settingsPanel.style.display !== 'none' && !settingsPanel.contains(e.target) && e.target !== gear) {
                settingsPanel.style.display = 'none';
            }
        });

        // ═══ EPISODEN-LISTE (Dropdown) ═════════════════════════
        var listBtn = makeToolBtn('📺 Folgen');
        toolbar.insertBefore(listBtn, kinoBtn);
        toolbar.insertBefore(fsBtn, kinoBtn);
        logo.onclick = function() { listBtn.click(); };

        var favBtn = makeToolBtn('★ Favoriten');
        favBtn.title = 'Favoriten dieser Serie anzeigen';
        toolbar.insertBefore(favBtn, kinoBtn);

        var listPanel = document.createElement('div');
        listPanel.id = 'mf-episode-list';
        Object.assign(listPanel.style, {
            position:'fixed', top:'32px', right:'8px', zIndex:'100002',
            background:'rgba(20,20,20,0.95)', color:'#fff', padding:'12px 16px',
            borderRadius:'6px', fontFamily:'Arial,sans-serif', fontSize:'12px',
            display:'none', minWidth:'240px', maxWidth:'380px', maxHeight:'70vh',
            overflowY:'auto', boxShadow:'0 4px 12px rgba(0,0,0,0.4)'
        });
        document.body.appendChild(listPanel);

        var listData = null; // { season: [ {s,e,url,name} ] }
        var selectedSeason = null;
        var listLoading = false;
        var fetchedSeasons = {};
        var fillSeason = null;
        var seasonLoading = {};
        var seasonFail = {};          // Staffel: letzter Ladeversuch fehlgeschlagen
        var catalogPromise = null;
        var catalogComplete = false;
        var showFavorites = false;

        function getWatched() {
            var slug = getSlug();
            if (!slug) return {};
            try {
                var w = JSON.parse(localStorage.getItem('mf-watched-' + slug));
                if (w && typeof w === 'object') return w;
            } catch(_) {}
            return {};
        }
        function markWatched(s, e) {
            var slug = getSlug();
            if (!slug) return;
            var w = getWatched();
            w[s + '-' + e] = 1;
            try { localStorage.setItem('mf-watched-' + slug, JSON.stringify(w)); } catch(_) {}
            renderList();
        }
        function isWatched(s, e) {
            return !!getWatched()[s + '-' + e];
        }

        function getFavorites() {
            var slug = getSlug();
            if (!slug) return {};
            try {
                var f = JSON.parse(localStorage.getItem('mf-fav-' + slug));
                if (f && typeof f === 'object' && !Array.isArray(f)) return f;
            } catch(_) {}
            return {};
        }
        function isFavorite(s, e) {
            return !!getFavorites()[s + '-' + e];
        }
        function toggleFavorite(s, e) {
            var slug = getSlug();
            if (!slug) return;
            var f = getFavorites();
            var key = s + '-' + e;
            if (f[key]) delete f[key];
            else f[key] = 1;
            try { localStorage.setItem('mf-fav-' + slug, JSON.stringify(f)); } catch(_) {}
            renderList();
        }

        function getQueue() {
            var slug = getSlug();
            if (!slug) return [];
            try {
                var q = JSON.parse(localStorage.getItem('mf-queue-' + slug));
                if (Array.isArray(q)) return q.filter(function(key) { return typeof key === 'string' && /^\d+-\d+$/.test(key); });
            } catch(_) {}
            return [];
        }
        function saveQueue(q) {
            var slug = getSlug();
            if (!slug) return;
            try { localStorage.setItem('mf-queue-' + slug, JSON.stringify(q)); } catch(_) {}
        }
        function queueKey(s, e) { return s + '-' + e; }
        function isQueued(s, e) { return getQueue().indexOf(queueKey(s, e)) !== -1; }
        function enqueueEp(s, e) {
            var cur = getCurrent();
            if (cur && cur.s === s && cur.e === e) return;
            var q = getQueue();
            var key = queueKey(s, e);
            if (q.indexOf(key) === -1) {
                q.push(key);
                saveQueue(q);
                log('Eingereiht: S' + s + ' E' + e);
            }
            renderList();
        }
        function dequeueEp(s, e) {
            dequeueKey(queueKey(s, e));
        }
        function dequeueKey(key) {
            var q = getQueue();
            var i = q.indexOf(key);
            if (i !== -1) {
                q.splice(i, 1);
                saveQueue(q);
            }
            renderList();
        }
        function dequeueUrl(url) {
            var ep = episodePath(url);
            if (!ep) return;
            var q = getQueue();
            var i = q.indexOf(queueKey(ep.s, ep.e));
            if (i !== -1) {
                q.splice(i, 1);
                saveQueue(q);
            }
        }
        function isQueuedUrl(url) {
            var ep = episodePath(url);
            return !!ep && getQueue().indexOf(queueKey(ep.s, ep.e)) !== -1;
        }
        function findEpByKey(key) {
            var m = String(key).match(/^(\d+)-(\d+)$/);
            if (!m) return null;
            var s = +m[1], e = +m[2];
            var list = listData && listData[s];
            if (list) {
                for (var i = 0; i < list.length; i++) {
                    if (list[i].e === e) return list[i];
                }
            }
            return null;
        }
        function epUrlByKey(key) {
            var ep = findEpByKey(key);
            if (ep && ep.url) return ep.url;
            var m = String(key).match(/^(\d+)-(\d+)$/);
            var base = getSeriesBase();
            if (!m || !base) return null;
            return location.origin + base + '/staffel-' + (+m[1]) + '/episode-' + (+m[2]);
        }
        function fetchDocument(url) {
            var controller = new AbortController();
            var timeout = setTimeout(function() { controller.abort(); }, 15000);
            return fetch(url, { credentials: 'same-origin', headers: { 'Accept': 'text/html' }, signal: controller.signal })
                .then(function(r) {
                    if (!r.ok) throw new Error('HTTP ' + r.status);
                    return r.text().then(function(html) { return { html: html, url: r.url || url }; });
                }).then(function(result) {
                    clearTimeout(timeout);
                    return result;
                }, function(err) {
                    clearTimeout(timeout);
                    throw err;
                });
        }

        function collectSeasonNums(doc, nums, pageUrl) {
            function addNum(v) {
                var n = parseInt(v, 10);
                if (n > 0 && n < 100) nums[n] = true;
            }
            try {
                // 1) Staffel-Navigation der Seite: "#season-nav"-Pills bzw. Elemente mit
                //    data-season-pill. Die Staffelnummer steht dort im Attribut oder im
                //    Linktext, nicht zwingend im href (Variante je nach Seitenlayout).
                var pills = doc.querySelectorAll('#season-nav a, [data-season-pill]');
                for (var p = 0; p < pills.length; p++) {
                    var attr = pills[p].getAttribute('data-season-pill') || pills[p].getAttribute('data-season') || '';
                    if (/^\d+$/.test(attr)) { addNum(attr); continue; }
                    var pt = (pills[p].textContent || '').trim().match(/^(?:staffel|season|s)?\s*(\d{1,2})$/i);
                    if (pt) addNum(pt[1]);
                }
                // 2) Links mit /staffel-N (alte und neue Seitenstruktur).
                var links = doc.querySelectorAll('a[href]');
                for (var i = 0; i < links.length; i++) {
                    var h = links[i].getAttribute('href') || '';
                    try {
                        var u = new URL(h, pageUrl || location.href);
                        if (u.origin !== location.origin || u.pathname.indexOf(getSeriesBase() + '/staffel-') !== 0) continue;
                        var m = u.pathname.match(/staffel-(\d+)/i);
                        if (m) addNum(m[1]);
                    } catch(_) {}
                }
                // 3) Fallback für ältere Varianten: <select> mit Staffel-/Season-Bezug.
                var selects = doc.querySelectorAll('select');
                for (var s = 0; s < selects.length; s++) {
                    var meta = ((selects[s].id || '') + ' ' + (selects[s].className || '') + ' ' + (selects[s].getAttribute('name') || '')).toLowerCase();
                    if (meta.indexOf('season') === -1 && meta.indexOf('staffel') === -1) continue;
                    var opts = selects[s].querySelectorAll('option');
                    for (var o = 0; o < opts.length; o++) {
                        var v = opts[o].getAttribute('value');
                        if (v && /^\d+$/.test(v)) { addNum(v); continue; }
                        var tm = (opts[o].textContent || '').match(/(\d+)/);
                        if (tm) addNum(tm[1]);
                    }
                }
            } catch(_) {}
        }

        function loadEpisodeList() {
            var slug = getSlug();
            if (!slug) return Promise.resolve(false);
            if (catalogPromise) return catalogPromise;
            if (catalogComplete) return Promise.resolve(true);
            listLoading = true;
            if (!listData) listPanel.textContent = 'Lädt...';
            var seasons = {};
            var seen = {};
            var seasonNums = {};
            var sampleHTML = '';
            // Vorhandene Daten bleiben bei einem erneuten Ladeversuch erhalten.
            Object.keys(listData || {}).forEach(function(n) {
                seasons[n] = listData[n].slice();
                seasons[n].forEach(function(ep) { seen[ep.s + '-' + ep.e] = true; });
                seasonNums[n] = true;
            });

            function cleanTitle(raw) {
                var t = (raw || '').replace(/[←→↔»«]/g, ' ').replace(/\s+/g, ' ').trim();
                if (!t) return '';
                if (/^(?:(?:staffel|season)\s*\d+\s*[-–—:·•]?\s*(?:episode|folge|e)?\s*\d+|s\s*\d+\s*e\s*\d+|folge\s*\d+|episode\s*\d+|\d+)$/i.test(t)) return '';
                t = t.replace(/^\s*(?:(?:staffel|season)\s*\d+\s*[-–—:·•]?\s*(?:episode|folge)\s*\d+|s\s*\d+\s*e\s*\d+|(?:folge|episode)\s*\d+)\s*[:\.\-–—·•]?\s*/i, '');
                // Klammerzusätze wie (Teil 2) gehören zum Episodentitel.
                return t.trim();
            }
            function extractEpName(a, s, e) {
                var candidates = [];
                try {
                    // Nur die zugehörige Zeile/Karte lesen, keine fremden Titel
                    // aus weit entfernten übergeordneten Seitenbereichen.
                    var row = a.closest('tr, .episode-row, .episode, .episodeItem, li') || a.parentElement || a;
                    if (row === document.body || row.tagName === 'BODY') row = a;
                    var ger = row.querySelector('.episode-title-ger, .episodeGermanTitle, .seasonEpisodeTitle strong');
                    if (ger) {
                        candidates.push(ger.textContent);
                        candidates.push(ger.getAttribute('title'));
                    }
                    var strong = a.querySelector('strong');
                    if (strong) candidates.push(strong.textContent);
                    var re = new RegExp('s\\s*0*' + s + '\\s*e\\s*0*' + e + '(?!\\d)', 'i');
                    var headings = row.querySelectorAll('h2, h3, h4');
                    for (var k = 0; k < headings.length; k++) {
                        if (re.test(headings[k].textContent || '')) candidates.push(headings[k].textContent);
                    }
                    candidates.push(a.getAttribute('title'));
                    candidates.push(a.textContent);
                } catch(_) {}
                for (var i = 0; i < candidates.length; i++) {
                    var name = cleanTitle(candidates[i]);
                    if (name && !/^(?:weiter|zurück|abspielen|ansehen|nächste folge|vorherige folge)$/i.test(name)) return name;
                }
                return '';
            }
            function addEp(s, e, url, name) {
                if (!s || s === 0 || !e) return;
                seasonNums[s] = true;
                var key = s + '-' + e;
                if (!seen[key]) {
                    seen[key] = true;
                    if (!seasons[s]) seasons[s] = [];
                    seasons[s].push({ s: s, e: e, url: url, name: name || '' });
                } else if (name) {
                    for (var j = 0; j < seasons[s].length; j++) {
                        if (seasons[s][j].e === e) {
                            if (!seasons[s][j].name) seasons[s][j].name = name;
                            break;
                        }
                    }
                }
            }
            function parseEpisodeRows(doc, pageUrl) {
                var rows = doc.querySelectorAll('tr.episode-row, tr[onclick*="staffel-"], tr.seasonEpisodeTitle, td.seasonEpisodeTitle');
                for (var i = 0; i < rows.length; i++) {
                    var row = rows[i];
                    var href = '';
                    var a = row.querySelector('a[href*="/staffel-"]');
                    if (a) href = a.getAttribute('href') || '';
                    if (!href) {
                        var om = (row.getAttribute('onclick') || '').match(/['"]([^'"]*staffel-\d+\/episode-\d+[^'"]*)['"]/i);
                        if (om) href = om[1];
                    }
                    var m = episodePath(href, pageUrl);
                    if (!m) continue;
                    var s = m.s, e = m.e;
                    var ger = row.querySelector('.episode-title-ger, .episodeGermanTitle, .seasonEpisodeTitle strong, strong.episode-title-ger, strong');
                    var name = '';
                    if (ger) {
                        name = cleanTitle(ger.textContent);
                        if (!name) name = cleanTitle(ger.getAttribute('title'));
                    }
                    addEp(s, e, m.url, name);
                }
            }
            function parseEpisodes(doc, pageUrl) {
                collectSeasonNums(doc, seasonNums, pageUrl);
                var scope = doc.querySelector('#episode-list, .seasonEpisodesList, .episodesList, .episode-list') || doc;
                parseEpisodeRows(scope, pageUrl);
                var links = scope.querySelectorAll('a[href]');
                for (var i = 0; i < links.length; i++) {
                    var href = links[i].getAttribute('href') || '';
                    var m = episodePath(href, pageUrl);
                    if (!m) continue;
                    var s = m.s, e = m.e;
                    var name = extractEpName(links[i], s, e);
                    if (!sampleHTML) {
                        var par = links[i].parentElement;
                        if (par && par.querySelector('h2, h3, h4, .episode-title-ger, .seasonEpisodeTitle')) sampleHTML = par.outerHTML;
                        else if (name || links[i].getAttribute('title') || links[i].querySelector('strong')) sampleHTML = links[i].outerHTML;
                    }
                    addEp(s, e, m.url, name);
                }
            }

            function fetchSeason(n) {
                var base = getSeriesBase();
                if (!base || fetchedSeasons[n]) return Promise.resolve(false);
                fetchedSeasons[n] = true;
                return fetchDocument(location.origin + base + '/staffel-' + n)
                    .then(function(result) {
                        var responseUrl = new URL(result.url);
                        if (responseUrl.origin !== location.origin || responseUrl.pathname.replace(/\/$/, '') !== base + '/staffel-' + n) throw new Error('Falsche Staffelseite');
                        // Die Staffelseite ersetzt vereinzelte Links aus der Navigation.
                        (seasons[n] || []).forEach(function(ep) { delete seen[ep.s + '-' + ep.e]; });
                        seasons[n] = [];
                        parseEpisodes(new DOMParser().parseFromString(result.html, 'text/html'), result.url);
                        if (!seasons[n] || !seasons[n].length) {
                            // Seite kam an, aber keine Folgen: Retry beim nächsten Antippen erlauben.
                            fetchedSeasons[n] = false;
                            seasonFail[n] = true;
                            return false;
                        }
                        seasonFail[n] = false;
                        return true;
                    })
                    .catch(function() {
                        fetchedSeasons[n] = false;   // Netzwerk-/HTTP-Fehler: nächster Klick versucht es erneut
                        seasonFail[n] = true;
                        return false;
                    });
            }

            function publishList() {
                Object.keys(seasonNums).forEach(function(n) {
                    if (!seasons[n]) seasons[n] = [];
                });
                listData = seasons;
                var cur = getCurrent();
                if (selectedSeason === null || !listData[selectedSeason]) {
                    selectedSeason = (cur && listData[cur.s]) ? cur.s : null;
                }
                var total = 0, named = 0, sample = '';
                Object.keys(seasons).forEach(function(s) {
                    seasons[s].forEach(function(ep) {
                        total++;
                        if (ep.name) { named++; if (!sample) sample = ep.name; }
                    });
                });
                log('Folgen geladen: ' + total + ', mit Titel: ' + named + (sample ? ' (' + sample + ')' : ''));
                log('Staffeln erkannt: ' + Object.keys(seasons).map(Number).sort(function(a, b) { return a - b; }).join(', '));
                if (named < total && sampleHTML) log('Beispiel-Episodenlink:', sampleHTML);
                renderList();
            }

            fillSeason = function() {
                if (!catalogComplete) loadEpisodeList();
            };

            try { parseEpisodes(document); } catch(_) {}
            publishList();
            // Jede bekannte Staffel wird ausdrücklich geladen, auch wenn schon
            // einzelne Links und Titel auf der Episodenseite vorhanden waren.
            catalogPromise = fetchDocument(location.origin + getSeriesBase())
                .then(function(result) {
                    var u = new URL(result.url);
                    if (u.origin !== location.origin || (u.pathname.replace(/\/$/, '') !== getSeriesBase() && u.pathname.indexOf(getSeriesBase() + '/staffel-') !== 0)) throw new Error('Falsche Serienseite');
                    parseEpisodes(new DOMParser().parseFromString(result.html, 'text/html'), result.url);
                    var cur = getCurrent();
                    if (cur) seasonNums[cur.s] = true;
                    publishList();
                    function loadBatch() {
                        var todo = Object.keys(seasonNums).filter(function(n) { return !fetchedSeasons[n] && !seasonLoading[n]; });
                        if (!todo.length) return Promise.resolve();
                        // Kleine Pakete vermeiden zu viele gleichzeitige Anfragen.
                        var batch = todo.slice(0, 3);
                        return Promise.all(batch.map(function(n) {
                            seasonLoading[n] = true;
                            return fetchSeason(n).then(function(ok) {
                                seasonLoading[n] = false;
                                publishList();
                                return ok;
                            });
                        })).then(function(results) {
                            if (results.some(function(ok) { return !ok; })) throw new Error('Staffel unvollständig');
                            return loadBatch();
                        });
                    }
                    return loadBatch();
                }).then(function() {
                    catalogComplete = Object.keys(seasonNums).length > 0;
                    return catalogComplete;
                }).catch(function(err) {
                    log('Folgenkatalog unvollständig:', err.message);
                    return false;
                }).then(function(ok) {
                    listLoading = false;
                    catalogPromise = null;
                    renderList();
                    return ok;
                });
            return catalogPromise;
        }

        function renderList() {
            var savedScroll = listPanel.scrollTop;
            function finish() { listPanel.scrollTop = savedScroll; }
            listPanel.innerHTML = '';
            if (!listData) return;
            if (!catalogComplete) {
                var status = document.createElement('button');
                status.textContent = listLoading ? 'Staffeln werden geladen…' : 'Folgenliste unvollständig – erneut laden';
                Object.assign(status.style, { color:'#fff', background:'transparent', border:'none', cursor:'pointer', marginBottom:'8px' });
                status.onclick = function(ev) { ev.stopPropagation(); loadEpisodeList(); };
                listPanel.appendChild(status);
            }
            var seasonKeys = Object.keys(listData).map(Number).sort(function(a, b) { return a - b; });
            if (seasonKeys.length === 0) {
                var empty = document.createElement('div');
                empty.textContent = 'Keine Folgen gefunden';
                Object.assign(empty.style, { opacity:'0.7', fontSize:'11px' });
                listPanel.appendChild(empty);
                finish();
                return;
            }
            var cur = getCurrent();
            if (selectedSeason === null || !listData[selectedSeason]) {
                selectedSeason = (cur && listData[cur.s]) ? cur.s : seasonKeys[0];
            }

            // Warteschlange
            var queue = getQueue();
            if (queue.length) {
                var qWrap = document.createElement('div');
                Object.assign(qWrap.style, {
                    marginBottom:'8px', paddingBottom:'8px',
                    borderBottom:'1px solid rgba(255,255,255,0.12)'
                });
                var qHead = document.createElement('div');
                qHead.textContent = 'Warteschlange (' + queue.length + ')';
                Object.assign(qHead.style, { fontWeight:'700', marginBottom:'4px', fontSize:'11px' });
                qWrap.appendChild(qHead);
                queue.forEach(function(key, idx) {
                    var qEp = findEpByKey(key);
                    var qUrl = epUrlByKey(key);
                    var qRow = document.createElement('div');
                    Object.assign(qRow.style, {
                        display:'flex', alignItems:'center', gap:'6px',
                        padding:'3px 4px', borderRadius:'3px',
                        cursor: qUrl ? 'pointer' : 'default'
                    });
                    qRow.onmouseenter = function() { qRow.style.background = 'rgba(255,255,255,0.08)'; };
                    qRow.onmouseleave = function() { qRow.style.background = 'transparent'; };
                    var qLabel = document.createElement('span');
                    Object.assign(qLabel.style, { flex:'1', minWidth:'0', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis', fontSize:'11px' });
                    var qParts = key.match(/^(\d+)-(\d+)$/) || [0, '?', '?'];
                    qLabel.textContent = (idx + 1) + '. S' + qParts[1] + ' E' + qParts[2] + (qEp && qEp.name ? '  ' + qEp.name : '');
                    qRow.appendChild(qLabel);
                    var qPlay = document.createElement('span');
                    qPlay.textContent = '▶';
                    qPlay.title = 'Jetzt abspielen';
                    Object.assign(qPlay.style, { flexShrink:'0', cursor:'pointer', fontSize:'11px', padding:'0 2px', opacity:'0.8' });
                    qPlay.onclick = function(ev) {
                        ev.stopPropagation();
                        if (!qUrl) return;
                        listPanel.style.display = 'none';
                        switchEpisode(qUrl);
                    };
                    qRow.appendChild(qPlay);
                    var qDel = document.createElement('span');
                    qDel.textContent = '✕';
                    qDel.title = 'Aus der Warteschlange entfernen';
                    Object.assign(qDel.style, { flexShrink:'0', cursor:'pointer', fontSize:'11px', padding:'0 2px', opacity:'0.65' });
                    qDel.onclick = function(ev) {
                        ev.stopPropagation();
                        dequeueKey(key);
                    };
                    qRow.appendChild(qDel);
                    if (qUrl) {
                        qRow.onclick = function() {
                            listPanel.style.display = 'none';
                            switchEpisode(qUrl);
                        };
                    }
                    qWrap.appendChild(qRow);
                });
                listPanel.appendChild(qWrap);
            }

            // Umschalter Staffeln / Favoriten
            var modeWrap = document.createElement('div');
            Object.assign(modeWrap.style, { display:'flex', gap:'4px', marginBottom:'8px' });
            function modeButton(label, active, onclick) {
                var b = document.createElement('button');
                b.textContent = label;
                Object.assign(b.style, {
                    flex:'1', padding:'3px 8px', fontSize:'11px', cursor:'pointer',
                    border:'none', borderRadius:'3px', color:'#fff',
                    background: active ? 'rgba(229,9,20,0.7)' : 'rgba(255,255,255,0.08)',
                    transition:'background 0.15s ease'
                });
                b.onclick = function(ev) {
                    if (ev) ev.stopPropagation();
                    onclick();
                };
                return b;
            }
            modeWrap.appendChild(modeButton('Staffeln', !showFavorites, function() {
                showFavorites = false;
                renderList();
            }));
            modeWrap.appendChild(modeButton('★ Favoriten', showFavorites, function() {
                showFavorites = true;
                renderList();
                if (!catalogComplete) loadEpisodeList();
            }));
            listPanel.appendChild(modeWrap);

            var posMap = getPosMap();
            var watchedMap = getWatched();

            function makeEpRow(ep) {
                var watched = !!watchedMap[ep.s + '-' + ep.e];
                var isCur = cur && cur.s === ep.s && cur.e === ep.e;
                var favorite = isFavorite(ep.s, ep.e);
                var queued = isQueued(ep.s, ep.e);
                var pRec = posMap[ep.s + '-' + ep.e];
                if (pRec && pRec.t < 20) pRec = null;
                var row = document.createElement('button');
                Object.assign(row.style, {
                    display:'flex', width:'100%', textAlign:'left', alignItems:'center', gap:'6px',
                    padding:'4px 6px', marginBottom:'2px', fontSize:'11px',
                    border:'none', borderRadius:'3px', cursor:'pointer',
                    background: isCur ? 'rgba(229,9,20,0.4)' : 'rgba(255,255,255,0.06)',
                    color: watched ? '#7fd0c0' : '#fff',
                    transition:'background 0.15s ease'
                });
                if (coverUrl) {
                    var th = document.createElement('img');
                    th.src = coverUrl;
                    th.loading = 'lazy';
                    th.onerror = function() { if (th.parentNode) th.parentNode.removeChild(th); };
                    Object.assign(th.style, { width:'46px', height:'26px', objectFit:'cover', borderRadius:'3px', flexShrink:'0', opacity:'0.85' });
                    row.appendChild(th);
                }
                var meta = document.createElement('div');
                Object.assign(meta.style, { flex:'1', minWidth:'0' });
                var line1 = document.createElement('div');
                Object.assign(line1.style, { whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' });
                line1.textContent = (isCur ? '▶ ' : '') + 'E' + ep.e + (ep.name ? '  ' + ep.name : '');
                meta.appendChild(line1);
                if (pRec) {
                    var tb = document.createElement('div');
                    Object.assign(tb.style, { height:'2px', background:'rgba(255,255,255,0.2)', borderRadius:'1px', marginTop:'3px', overflow:'hidden' });
                    var tf = document.createElement('div');
                    var tpct = pRec.d ? Math.min(100, Math.round(pRec.t / pRec.d * 100)) : 0;
                    Object.assign(tf.style, { height:'100%', width: tpct + '%', background:'#e50914' });
                    tb.appendChild(tf);
                    meta.appendChild(tb);
                }
                row.appendChild(meta);
                var tail = document.createElement('span');
                Object.assign(tail.style, { flexShrink:'0', opacity:'0.75', fontSize:'10px' });
                tail.textContent = (pRec ? fmtTime(pRec.t) : '') + (watched ? ' ✓' : '');
                row.appendChild(tail);
                var star = document.createElement('span');
                star.textContent = favorite ? '★' : '☆';
                star.title = favorite ? 'Favorit entfernen' : 'Als Favorit merken';
                Object.assign(star.style, {
                    flexShrink:'0', cursor:'pointer', fontSize:'14px', lineHeight:'1',
                    padding:'0 2px', color: favorite ? '#e5b80b' : 'rgba(255,255,255,0.4)'
                });
                star.onclick = function(ev) {
                    ev.stopPropagation();
                    toggleFavorite(ep.s, ep.e);
                };
                row.appendChild(star);
                var add = document.createElement('span');
                add.textContent = queued ? '✓' : '＋';
                add.title = queued ? 'Aus der Warteschlange entfernen' : 'In die Warteschlange einreihen';
                Object.assign(add.style, {
                    flexShrink:'0', cursor:'pointer', fontSize:'13px', lineHeight:'1',
                    padding:'0 2px', color: queued ? '#7fd0c0' : 'rgba(255,255,255,0.55)'
                });
                add.onclick = function(ev) {
                    ev.stopPropagation();
                    if (queued) dequeueEp(ep.s, ep.e);
                    else enqueueEp(ep.s, ep.e);
                };
                if (isCur) {
                    add.title = 'Läuft gerade';
                    add.style.opacity = '0.25';
                    add.style.cursor = 'default';
                }
                row.appendChild(add);
                row.onmouseenter = function() { row.style.background = 'rgba(229,9,20,0.75)'; row.style.color = '#fff'; };
                row.onmouseleave = function() { row.style.background = isCur ? 'rgba(229,9,20,0.4)' : 'rgba(255,255,255,0.06)'; row.style.color = watched ? '#7fd0c0' : '#fff'; };
                row.onclick = function() {
                    listPanel.style.display = 'none';
                    switchEpisode(ep.url);
                };
                return row;
            }

            if (showFavorites) {
                var favs = [];
                Object.keys(listData).forEach(function(s) {
                    (listData[s] || []).forEach(function(ep) {
                        if (isFavorite(ep.s, ep.e)) favs.push(ep);
                    });
                });
                favs.sort(function(a, b) { return a.s - b.s || a.e - b.e; });
                if (!favs.length) {
                    var noFav = document.createElement('div');
                    noFav.textContent = 'Noch keine Favoriten – in der Folgenliste ☆ antippen';
                    Object.assign(noFav.style, { opacity:'0.7', fontSize:'11px', padding:'2px 0' });
                    listPanel.appendChild(noFav);
                    finish();
                    return;
                }
                favs.forEach(function(ep) { listPanel.appendChild(makeEpRow(ep)); });
                finish();
                return;
            }

            // Staffel-Auswahl
            var selWrap = document.createElement('div');
            Object.assign(selWrap.style, {
                display:'flex', flexWrap:'wrap', gap:'4px', marginBottom:'8px',
                paddingBottom:'8px', borderBottom:'1px solid rgba(255,255,255,0.12)'
            });
            seasonKeys.forEach(function(s) {
                var b = document.createElement('button');
                b.textContent = 'Staffel ' + s;
                Object.assign(b.style, {
                    padding:'3px 8px', fontSize:'11px', cursor:'pointer',
                    border:'none', borderRadius:'3px',
                    background: s === selectedSeason ? 'rgba(229,9,20,0.7)' : 'rgba(255,255,255,0.08)',
                    color:'#fff', transition:'background 0.15s ease'
                });
                b.onmouseenter = function() { if (s !== selectedSeason) b.style.background = 'rgba(229,9,20,0.4)'; };
                b.onmouseleave = function() { if (s !== selectedSeason) b.style.background = 'rgba(255,255,255,0.08)'; };
                b.onclick = function(ev) {
                    if (ev) ev.stopPropagation();
                    selectedSeason = s;
                    renderList();
                    if (fillSeason) fillSeason(s);
                };
                selWrap.appendChild(b);
            });
            listPanel.appendChild(selWrap);

            if (!listData[selectedSeason] || !listData[selectedSeason].length) {
                var emptyEp = document.createElement('div');
                emptyEp.textContent = seasonLoading[selectedSeason] ? 'Staffel ' + selectedSeason + ' wird geladen…' : (seasonFail[selectedSeason] ? 'Staffel ' + selectedSeason + ': Laden fehlgeschlagen – erneut antippen' : 'Staffel ' + selectedSeason + ' antippen, um Folgen zu laden');
                Object.assign(emptyEp.style, { opacity:'0.7', fontSize:'11px', padding:'2px 0' });
                listPanel.appendChild(emptyEp);
                finish();
                return;
            }

            var eps = listData[selectedSeason].slice().sort(function(a, b) { return a.e - b.e; });
            eps.forEach(function(ep) { listPanel.appendChild(makeEpRow(ep)); });
            finish();
        }

        listBtn.onclick = function(e) {
            e.stopPropagation();
            var open = listPanel.style.display !== 'none';
            listPanel.style.display = open ? 'none' : 'block';
            if (!open) {
                showFavorites = false;
                if (listData) {
                    var cur = getCurrent();
                    if (cur && listData[cur.s]) selectedSeason = cur.s;
                    renderList();
                }
                if (!catalogComplete) loadEpisodeList();
                settingsPanel.style.display = 'none';
                sleepPop.style.display = 'none';
            }
        };
        document.addEventListener('click', function(e) {
            if (listPanel.style.display !== 'none' && !listPanel.contains(e.target) && e.target !== listBtn) {
                listPanel.style.display = 'none';
            }
        });

        favBtn.onclick = function(e) {
            e.stopPropagation();
            settingsPanel.style.display = 'none';
            sleepPop.style.display = 'none';
            showFavorites = true;
            listPanel.style.display = 'block';
            if (listData) renderList();
            if (!catalogComplete) loadEpisodeList();
        };

        // ═══ KINO ══════════════════════════════════════════════
        var kinoHidden = [];
        function hidePageChrome() {
            var sel = 'header, nav, footer, .footer, .navbar, .sidebar, aside, #header, #footer, #nav, .site-header, .site-footer, .main-header, .main-footer';
            try {
                var els = document.querySelectorAll(sel);
                for (var i = 0; i < els.length; i++) {
                    if (els[i].style.display !== 'none' && !els[i].contains(findPlayer())) {
                        if (!kinoHidden.some(function(entry) { return entry.el === els[i]; }))
                            kinoHidden.push({ el: els[i], display: els[i].style.getPropertyValue('display'), priority:els[i].style.getPropertyPriority('display') });
                        els[i].style.setProperty('display', 'none', 'important');
                    }
                }
            } catch(_) {}
        }
        function showPageChrome() {
            for (var i = 0; i < kinoHidden.length; i++) {
                var entry = kinoHidden[i];
                if (entry.display) entry.el.style.setProperty('display', entry.display, entry.priority);
                else entry.el.style.removeProperty('display');
            }
            kinoHidden = [];
        }

        skipBtn.onclick = function() {
            requestNext(function(n) { if (n) switchEpisode(n); });
        };

        kinoBtn.onclick = function() {
            if (kinoActive) {
                kinoActive = false;
                unapplyKino();
                kinoBtn.textContent = '⬜ Kino';
            } else {
                if (!applyKino()) return;
                kinoActive = true;
                kinoBtn.textContent = '⬛ Verlassen';
            }
        };

        document.addEventListener('keydown', function(e) {
            var tag = (e.target && e.target.tagName) || '';
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
            if (e.target && e.target.isContentEditable) return;
            if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
            if (window.__mflixPortalOpen) return;
            if ((e.key === 'i' || e.key === 'I') && introBtn.style.display !== 'none') {
                e.preventDefault(); skipIntro(); return;
            }
            if (e.key === 'Escape' && kinoActive && !document.fullscreenElement) { kinoBtn.click(); return; }
            if (e.key === 'f' || e.key === 'F') {
                e.preventDefault();
                kinoBtn.click();
                return;
            }
            if (e.key === ' ' || e.code === 'Space') {
                e.preventDefault();
                sendToPlayer('toggle');
                return;
            }
            if (e.key === 'ArrowLeft') {
                e.preventDefault();
                sendToPlayer('seekrel$-10');
                return;
            }
            if (e.key === 'ArrowRight') {
                e.preventDefault();
                sendToPlayer('seekrel$10');
                return;
            }
            if (e.key === 'm' || e.key === 'M') {
                sendToPlayer('mute');
            }
        });

        function findPlayerIn(doc) {
            try { return doc.querySelector('iframe#player-iframe, .inSiteWebStream iframe') ||
                doc.querySelector('iframe[src*="voe"], iframe[src*="/r?"]') ||
                doc.querySelector('iframe[src*="player"], iframe[src*="embed"]');
            } catch(_) { return null; }
        }

        function findPlayer() {
            try {
                var pick = findPlayerIn(document);
                if (pick) return pick;
                var iframes = document.querySelectorAll('iframe');
                var best = null, bestW = 0;
                for (var i = 0; i < iframes.length; i++) {
                    var s = (iframes[i].src || '').toLowerCase();
                    if (s.indexOf('facebook') !== -1 || s.indexOf('twitter') !== -1) continue;
                    var w = iframes[i].offsetWidth;
                    if (w > bestW) { bestW = w; best = iframes[i]; }
                }
                return (best && bestW > 200) ? best : null;
            } catch(_) { return null; }
        }

        var kinoLayout = [];
        var kinoScroll = null;
        var kinoPlayer = null;
        document.addEventListener('fullscreenchange', function() {
            if (!document.fullscreenElement && kinoActive) {
                kinoActive = false; unapplyKino(); kinoBtn.textContent = '⬜ Kino';
            }
            updateIntroButton();
        });
        function applyKino() {
            var p = findPlayer();
            if (!p) { log('applyKino: kein Player'); return false; }
            if (kinoPlayer && kinoPlayer !== p) unapplyKino();
            kinoPlayer = p;
            if (!kinoScroll) kinoScroll = { x:window.scrollX, y:window.scrollY };
            for (var el = p.parentElement; el; el = el.parentElement) {
                var root = el === document.body || el === document.documentElement;
                var props = root ? ['overflow', 'overscroll-behavior'] : ['transform', 'filter', 'perspective', 'contain', 'will-change', 'overflow', 'z-index'];
                if (!kinoLayout.some(function(entry) { return entry.el === el; })) {
                    var values = {};
                    props.forEach(function(prop) { values[prop] = [el.style.getPropertyValue(prop), el.style.getPropertyPriority(prop)]; });
                    kinoLayout.push({ el:el, values:values });
                }
                props.forEach(function(prop) {
                    var value = prop === 'overflow' ? (root ? 'hidden' : 'visible') : prop === 'z-index' ? 'auto' : 'none';
                    el.style.setProperty(prop, value, 'important');
                });
            }
            if (!savedStyles.size) savedStyles.set('cssText', p.style.cssText);
            var playerStyles = { position:'fixed', top:'0', left:'0', right:'auto', bottom:'auto',
                width:'100vw', height:window.CSS && CSS.supports('height', '100dvh') ? '100dvh' : '100vh',
                'max-width':'none', 'max-height':'none', 'min-width':'0', 'min-height':'0',
                margin:'0', 'box-sizing':'border-box', 'z-index':'99999', border:'none' };
            Object.keys(playerStyles).forEach(function(prop) { p.style.setProperty(prop, playerStyles[prop], 'important'); });
            hidePageChrome();
            updateIntroButton();
            return true;
        }

        function unapplyKino() {
            var p = kinoPlayer;
            if (p && savedStyles.size) {
                p.style.cssText = savedStyles.values().next().value;
            }
            savedStyles.clear();
            kinoLayout.forEach(function(entry) {
                Object.keys(entry.values).forEach(function(prop) {
                    var value = entry.values[prop];
                    if (value[0]) entry.el.style.setProperty(prop, value[0], value[1]);
                    else entry.el.style.removeProperty(prop);
                });
            });
            kinoLayout = []; kinoPlayer = null;
            showPageChrome();
            wakeControls();
            sendToPlayer('idle$0');
            if (kinoScroll) { window.scrollTo(kinoScroll.x, kinoScroll.y); kinoScroll = null; }
            updateIntroButton();
            log('Kino aus');
        }

        setInterval(function() { if (kinoActive) applyKino(); }, 2000);

        if (kinoAuto) setTimeout(function() { kinoBtn.click(); }, 1500);

        var controlsLastActive = Date.now();
        function wakeControls() {
            controlsLastActive = Date.now();
            document.documentElement.classList.remove('mf-idle');
        }
        ['pointermove', 'pointerdown', 'keydown', 'focusin'].forEach(function(name) {
            document.addEventListener(name, wakeControls, { passive:true });
        });
        var uiStyle = document.createElement('style');
        uiStyle.textContent = '\n.mf-idle #mf-toolbar,.mf-idle #mf-logo{opacity:0!important;pointer-events:none!important} .mf-idle{cursor:none!important} #mf-toolbar{max-width:calc(100vw - 20px);flex-wrap:wrap;justify-content:flex-end} #mf-intro-skip{max-width:calc(100vw - 32px)} #mf-settings{max-width:calc(100vw - 24px);max-height:calc(100dvh - 76px);overflow-y:auto;box-sizing:border-box}';
        document.head.appendChild(uiStyle);
        setInterval(function() {
            var panelOpen = [settingsPanel, listPanel, sleepPop].some(function(el) { return el && el.style.display !== 'none'; });
            var focused = toolbar.contains(document.activeElement) || toolbar.matches(':hover');
            var idle = kinoActive && !playbackPaused && !panelOpen && !focused && Date.now() - controlsLastActive > 3000;
            document.documentElement.classList.toggle('mf-idle', idle);
            sendToPlayer('idle$' + (idle ? '1' : '0'));
        }, 500);

        // ═══ MESSAGE HANDLER ══════════════════════════════════
        function resetPlayback() {
            stopTimer();
            nextRequest++;
            if (cdInterval) clearInterval(cdInterval);
            cdInterval = null;
            cdRunning = false;
            cdBar._nextUrl = null;
            cdBar.style.display = 'none';
            ended = false;
            vLen = null;
            vPos = 0;
            playbackPaused = false;
            resumeChecked = false;
            pendingResume = null;
            autoplayCancelled = false;
            hideResume();
            skipBtn.textContent = '⏭ Skip';
            resetIntro();
        }

        function nearEnd(t, d) {
            var end = Math.max(0, d - getCuts().outro);
            // Auch alte Positionen kurz vor dem Outro nicht erneut anbieten.
            return d > 0 && t >= Math.max(end * 0.9, end - 30);
        }

        function completeCurrent() {
            var cur = getCurrent();
            if (!cur) return;
            clearPos(cur.s, cur.e);
            if (!isWatched(cur.s, cur.e)) markWatched(cur.s, cur.e);
        }

        window.addEventListener('message', function(e) {
            var player = findPlayer();
            if (!player || e.source !== player.contentWindow || navigationPending || typeof e.data !== 'string') return;
            var a = e.data.split('$');
            if (a[0] !== PREFIX) return;
            if (a[1] === 'url') { resetPlayback(); pushCuts(); sendToPlayer('state'); }
            if (a[1] === 'dur') {
                var duration = Number(a[2]);
                if (!a[2] || !a[2].trim() || !isFinite(duration) || duration <= 0) return;
                vLen = duration;
                loadIntro();
                var cur = getCurrent();
                if (!resumeChecked && cur) {
                    resumeChecked = true;
                    var pr = getPosMap()[cur.s + '-' + cur.e];
                    if (pr && isFinite(pr.t) && pr.t > 30) {
                        if (nearEnd(pr.t, vLen)) clearPos(cur.s, cur.e);
                        else showResume(pr.t);
                    }
                }
                if (!timerData && !ended && !autoplayCancelled) startTimer(vLen - vPos - getCuts().outro);
                else if (timerData && !timerData.videoSynced && !cdRunning) {
                    stopTimer();
                    startTimer(vLen - vPos - getCuts().outro);
                } else recalcTimer();
            }
            if (a[1] === 'pos') {
                var position = Number(a[2]);
                if (!a[2] || !a[2].trim() || !isFinite(position) || position < 0) return;
                vPos = position;
                autoSkipCheck();
                updateIntroButton();
                recalcTimer();
                var curP = getCurrent();
                if (curP) savePos(curP.s, curP.e, vPos, vLen || 0);
            }
            if (a[1] === 'ended' && !ended && pendingResume === null) {
                ended = true;
                updateIntroButton();
                playbackPaused = false;
                stopTimer();
                completeCurrent();
                if (!cdRunning && !autoplayCancelled) requestNext(function(n) { if (n) startEndedCountdown(n); });
                else if (cdRunning && !cdInterval) {
                    var next = cdBar._nextUrl;
                    cdRunning = false;
                    startEndedCountdown(next);
                }
            }
            if (a[1] === 'pause' && !ended) {
                playbackPaused = true;
                if (timerData) timerData._pause();
            }
            if (a[1] === 'play' || a[1] === 'resume') {
                // Laeuft die Wiedergabe an, ist die Frage nach der Position
                // erledigt: die aktuelle Stelle gewinnt. Frueher wurde hier
                // pausiert, was jedes Play sofort wieder umgedreht hat,
                // solange die Leiste noch stand.
                if (pendingResume !== null) hideResume();
                playbackPaused = false;
                if (!ended && !autoplayCancelled) {
                    if (timerData) timerData._resume();
                    else if (!cdRunning) startTimer(vLen ? vLen - vPos - getCuts().outro : null);
                }
            }
            if (a[1] === 'activity') wakeControls();
            if (a[1] === 'skipack' && pendingSkip && Number(a[2]) === pendingSkip.id) {
                var actual = Number(a[3]);
                if (isFinite(actual) && actual >= pendingSkip.end - 0.1) { vPos = actual; pendingSkip = null; updateIntroButton(); autoSkipCheck(); }
            }
            if (a[1] === 'introskip') { skipIntro(); }
            if (a[1] === 'kinoexit' && kinoActive && !document.fullscreenElement) kinoBtn.click();
            if (a[1] === 'kinotoggle') { try { kinoBtn.click(); } catch(_) {} }
        });

        // ═══ TIMER ════════════════════════════════════════════
        function startTimer(initRemain) {
            if (timerData || cdRunning || navigationPending || autoplayCancelled || ended) return;
            var synced = initRemain != null;
            var total = synced ? Math.max(1, Math.round(initRemain)) : Math.round(timerMin * 60);
            log('Timer start: ' + total + 's' + (synced ? ' (Videolänge)' : ''));
            var selecting = false;
            var data = { remain: total, paused: false, videoSynced: synced, h: null };
            timerData = data;
            data._pause = function() { data.paused = true; };
            data._resume = function() { data.paused = false; };
            data._stop = function() {
                clearInterval(data.h);
                if (timerData === data) { timerData = null; }
            };
            data.h = setInterval(tick, 1000);
            if (playbackPaused || pendingResume !== null) data._pause();

            function tick() {
                if (data.paused || playbackPaused || pendingResume !== null || selecting || timerData !== data) return;
                data.remain = Math.max(0, data.remain - 1);
                    if (data.remain <= countdownSec && !cdRunning) {
                    selecting = true;
                    requestNext(function(n) {
                        selecting = false;
                        if (timerData !== data || data.remain > countdownSec) return;
                        if (!n) { stopTimer(); return; }
                        cdBar._nextUrl = n;
                        cdEpLabel.textContent = isQueuedUrl(n) ? 'Aus der Warteschlange' : 'Nächste Folge';
                        cdEpInfo.textContent = getNextEpInfo(n);
                        showCdCover();
                        cdBar.style.display = 'flex';
                        cdCount.textContent = data.remain + 's';
                        setCdProgress(data.remain / countdownSec * 100);
                        cdRunning = true;
                    });
                    return;
                }
                if (cdRunning) {
                    cdCount.textContent = data.remain + 's';
                    setCdProgress(data.remain / countdownSec * 100);
                }
                if (data.remain <= 0 && cdBar._nextUrl) cancelCountdown(true);
            }


        }

        function stopTimer() { if (timerData) timerData._stop(); }

        // ═══ NAVIGATION ═══════════════════════════════════════
        function getSeriesBase() {
            var m = location.pathname.match(/(.*)\/staffel-\d+(?:\/episode-\d+)?/i);
            return m ? m[1] : null;
        }

        function getSlug() {
            var base = getSeriesBase();
            if (!base) return null;
            var parts = base.split('/');
            return parts[parts.length - 1] || null;
        }

        function getCuts() {
            var slug = getSlug();
            if (!slug) return { intro: 0, outro: 0 };
            try {
                var c = JSON.parse(localStorage.getItem('mf-cuts-' + slug));
                if (c && typeof c.intro === 'number') return { intro: c.intro || 0, outro: c.outro || 0 };
            } catch(_) {}
            return { intro: 0, outro: 0 };
        }

        function saveCuts(c) {
            var slug = getSlug();
            if (!slug) return;
            try { localStorage.setItem('mf-cuts-' + slug, JSON.stringify(c)); } catch(_) {}
        }

        function pushCuts() {
            var c = getCuts();
            var p = findPlayer();
            if (p) { try { p.contentWindow.postMessage(PREFIX + '$cuts$' + c.intro + '$' + c.outro, '*'); } catch(_) {} }
        }

        function recalcTimer() {
            if (!vLen || !timerData || !timerData.videoSynced || ended) return;
            var rem = Math.max(0, Math.round(vLen - vPos - getCuts().outro));
            if (cdRunning && rem > countdownSec + 2) {
                // Zurückspulen nimmt die Vorschau zurück, Autoplay bleibt aktiv.
                nextRequest++;
                cdRunning = false;
                cdBar._nextUrl = null;
                cdBar.style.display = 'none';
            }
            timerData.remain = rem;
        }

        function episodePath(href, pageUrl) {
            if (typeof href !== 'string' || !href.trim() || /^[?#]/.test(href.trim())) return null;
            try {
                var u = new URL(href, pageUrl || location.href);
                var base = getSeriesBase();
                if (u.origin !== location.origin || !base || u.pathname.indexOf(base + '/staffel-') !== 0) return null;
                var m = u.pathname.slice(base.length).match(/^\/staffel-(\d+)\/episode-(\d+)\/?$/i);
                return m && +m[1] > 0 && +m[2] > 0 ? { s: +m[1], e: +m[2], url: u.href } : null;
            } catch(_) { return null; }
        }

        function getCurrent() {
            var m = location.pathname.match(/staffel-(\d+)\/episode-(\d+)/i);
            return m ? { s: +m[1], e: +m[2] } : null;
        }

        function getNext() {
            var q = getQueue();
            var now = getCurrent();
            while (q.length) {
                var qm = q[0].match(/^(\d+)-(\d+)$/);
                if (now && qm && +qm[1] === now.s && +qm[2] === now.e) {
                    q.shift();
                    saveQueue(q);
                    continue;
                }
                var queued = epUrlByKey(q[0]);
                if (queued) {
                    log('Warteschlange: ' + q[0]);
                    return Promise.resolve(queued);
                }
                q.shift();
                saveQueue(q);
            }
            return loadEpisodeList().then(function(complete) {
                if (!complete) {
                    log('Keine Folgenwahl: erst den vollständigen Katalog laden');
                    return null;
                }
                var cur = getCurrent();
                if (!cur) return null;
                var all = [];
                Object.keys(listData).forEach(function(n) { all = all.concat(listData[n]); });
                all.sort(function(a, b) { return a.s - b.s || a.e - b.e; });
                for (var i = 0; i < all.length; i++) {
                    if (all[i].s > cur.s || (all[i].s === cur.s && all[i].e > cur.e)) return all[i].url;
                }
                log('Letzte verfügbare Folge erreicht');
                return null;
            });
        }

        function requestNext(cb) {
            var request = ++nextRequest;
            var currentUrl = location.href;
            skipBtn.textContent = '⏳ Lädt…';
            return getNext().catch(function(err) { log('Folgenwahl fehlgeschlagen:', err); return null; }).then(function(url) {
                if (request !== nextRequest || currentUrl !== location.href || navigationPending) return;
                skipBtn.textContent = '⏭ Skip';
                cb(url);
            });
        }

        function switchEpisode(url) {
            if (!episodePath(url) || navigationPending) return;
            dequeueUrl(url);
            log('Switch:', url);
            navigationPending = true;
            nextRequest++;
            stopTimer();
            if (cdInterval) clearInterval(cdInterval);
            cdInterval = null;
            cdRunning = false;
            cdBar._nextUrl = null;
            cdBar.style.display = 'none';
            hideResume();
            introGeneration++;
            pendingSkip = null;
            introBtn.style.display = 'none';
            sendToPlayer('sleep');
            loadPlayer(url);
        }

        function loadPlayer(url) {
            // Die normale Redirect-Navigation im Iframe benötigt keinen Zugriff
            // auf einen bei Cross-Origin-Redirects verborgenen Location-Header.
            var timeout = setTimeout(function() { location.href = url; }, 20000);
            fetchDocument(url).then(function(result) {
                var actual = episodePath(result.url), expected = episodePath(url);
                if (!actual || actual.s !== expected.s || actual.e !== expected.e) throw new Error('Unerwartetes Weiterleitungsziel');
                var doc = new DOMParser().parseFromString(result.html, 'text/html');
                var iframe = findPlayerIn(doc);
                var target = iframe ? iframe.getAttribute('src') : '';
                if (!target) {
                    var host = doc.querySelector('a.watchEpisode[href*="/redirect/"][title*="VOE"], li[data-link-target*="/redirect/"] .icon.VOE, a.watchEpisode .icon.VOE');
                    if (host && host.tagName !== 'A') host = host.closest('a[href*="/redirect/"], li[data-link-target]');
                    if (host) target = host.getAttribute('href') || host.getAttribute('data-link-target');
                }
                if (!target) throw new Error('Kein unterstützter Player gefunden');
                var playerUrl = new URL(target, url);
                if (!/^https?:$/.test(playerUrl.protocol)) throw new Error('Ungültige Player-URL');
                var player = findPlayer();
                if (!player) throw new Error('Player nicht vorhanden');
                player.addEventListener('load', function() {
                    clearTimeout(timeout);
                    // Erst jetzt gehört die Wiedergabe zur neuen Folge.
                    history.pushState(null, '', url);
                    try { if (window.__mflixTouch) window.__mflixTouch(); } catch(_) {}
                    navigationPending = false;
                    resetPlayback();
                    renderList();
                    pushCuts();
                    sendToPlayer('state');
                    skipBtn.textContent = '⏭ Skip';
                }, { once: true });
                player.src = playerUrl.href;
            }).catch(function(err) {
                clearTimeout(timeout);
                log('Folgenwechsel mit Seitenreload:', err.message);
                location.href = url;
            });
        }

        // Portal darf die laufende Folge pausieren, wenn es sich darüber legt.
        window.__mflixPausePlayer = function() { sendToPlayer('sleep'); };

        window.addEventListener('popstate', function() { location.reload(); });
        // Der Katalog wird immer vollständig geladen, damit Favoriten und
        // Warteschlange auch nach einem Reload alle Staffeln kennen.
        loadEpisodeList();
        resetIntro();
        pushCuts();
        sendToPlayer('state');

    }

    // ═══ IFRAME ═══════════════════════════════════════════════
    function initFrame() {
        log('Frame');
        var code = [
            '(function(){',
            'if(window.__mflixFrame)return;window.__mflixFrame=true;',
            'var P="' + PREFIX + '";',
            'var cuts={i:0,o:0};var active=false;var pausedByUser=false;',
            'function activate(){if(active)return;active=true;hookV();setupJW();setInterval(function(){hookV();sendDur();sendPos();setupJW();},1000);}',
            'function send(m){try{window.top.postMessage(P+"$"+m,"*");}catch(_){}}',
            'send("url");',
            'window.addEventListener("message",function(e){',
                'if(e.source!==window.top||typeof e.data!=="string")return;',
                'var a=e.data.split("$");',
                'if(a[0]!==P)return;activate();',
                'if(a[1]==="state"){lastDur=0;hookV();sendDur();sendPos();var st=getV();if(st)send(st.paused?"pause":"play");return;}',
                'if(a[1]==="play"){var pv=getV();if(pv){try{pv.play().catch(function(){});}catch(_){}}}',
                'if(a[1]==="cuts"){cuts.i=parseFloat(a[2])||0;cuts.o=parseFloat(a[3])||0;onVPlay();}',
                'if(a[1]==="sleep"){try{jwplayer().pause(true);}catch(_){}var sv=getV();if(sv){try{sv.pause();}catch(_){}}}',
                'if(a[1]==="seek"&&a[2]!==undefined){var sk=getV();if(sk){try{sk.currentTime=Math.max(0,parseFloat(a[2])||0);}catch(_){}}}',
                'if(a[1]==="seekrel"&&a[2]!==undefined){var sr=getV();if(sr){try{sr.currentTime=Math.max(0,sr.currentTime+(parseFloat(a[2])||0));}catch(_){}}}',
                'if(a[1]==="toggle"){var tg=getV();if(tg){try{if(tg.paused){tg.play();}else{tg.pause();}}catch(_){}}}',
                'if(a[1]==="mute"){var mu=getV();if(mu){try{mu.muted=!mu.muted;}catch(_){}}}',
            '});',
            'window.addEventListener("keydown",function(e){if(!active||e.repeat)return;var tg=e.target&&e.target.tagName;if(tg==="INPUT"||tg==="TEXTAREA"||tg==="SELECT"||(e.target&&e.target.isContentEditable))return;if(e.ctrlKey||e.metaKey||e.altKey)return;',
                'function stop(){e.preventDefault();if(e.stopImmediatePropagation)e.stopImmediatePropagation();}',
                'if(e.key===" "||e.code==="Space"){stop();var v1=getV();if(v1){try{if(v1.paused){v1.play();}else{v1.pause();}}catch(_){}}return;}',
                'if(e.key==="ArrowLeft"){stop();var v2=getV();if(v2){try{v2.currentTime=Math.max(0,v2.currentTime-10);}catch(_){}}return;}',
                'if(e.key==="ArrowRight"){stop();var v3=getV();if(v3){try{v3.currentTime=Math.max(0,v3.currentTime+10);}catch(_){}}return;}',
                'if(e.key==="m"||e.key==="M"){stop();var v4=getV();if(v4){try{v4.muted=!v4.muted;}catch(_){}}return;}',
                'if(e.key==="i"||e.key==="I"){stop();send("introskip");return;}',
                'if(e.key==="Escape"&&!document.fullscreenElement){send("kinoexit");return;}',
                'if(e.key==="f"||e.key==="F"){stop();send("kinotoggle");return;}',
            '},true);',
            "(function frameUI() {\n",
            "    var segment = null, skip = null, button = null, lastActivity = 0, idleStyle = null, parentIdle = false;\n",
            "    function activity() {\n",
            "        if (Date.now() - lastActivity > 250) { send('activity'); lastActivity = Date.now(); }\n",
            "        document.documentElement.classList.remove('mf-frame-idle');\n",
            "    }\n",
            "    ['pointermove','pointerdown','keydown'].forEach(function(name) { document.addEventListener(name, activity, { passive:true }); });\n",
            "    function update() {\n",
            "        var v = getV(), fs = document.fullscreenElement;\n",
            "        if (!active || !v) return;\n",
            "        if (!idleStyle) {\n",
            "            idleStyle = document.createElement('style');\n",
            "            idleStyle.textContent = '.mf-frame-idle,.mf-frame-idle *{cursor:none!important}';\n",
            "            document.head.appendChild(idleStyle);\n",
            "        }\n",
            "        document.documentElement.classList.toggle('mf-frame-idle', !v.paused && (parentIdle || (!!fs && Date.now() - lastActivity > 3000)));\n",
            "        if (skip && Math.abs(v.currentTime - skip.target) < 1) { send('skipack$' + skip.id + '$' + v.currentTime); skip = null; }\n",
            "        if (!button) {\n",
            "            button = document.createElement('button');\n",
            "            button.style.cssText = 'position:fixed;left:max(16px,env(safe-area-inset-left));bottom:max(100px,env(safe-area-inset-bottom));z-index:2147483647;min-height:44px;max-width:calc(100vw - 32px);padding:12px 18px;background:#181818e8;color:white;border:1px solid #aaa;border-radius:5px;font:14px Arial;cursor:pointer';\n",
            "            button.onclick = function(e) { e.preventDefault(); e.stopPropagation(); send('introskip'); };\n",
            "        }\n",
            "        var host = fs && fs.tagName !== 'VIDEO' && fs.tagName !== 'IFRAME' ? fs : document.body;\n",
            "        if (button.parentNode !== host) host.appendChild(button);\n",
            "        button.style.display = fs && segment && v.currentTime >= segment.start && v.currentTime < segment.end - 1 ? 'block' : 'none';\n",
            "        button.disabled = !!skip;\n",
            "        button.textContent = skip ? '⏳ Wird übersprungen…' : segment && segment.type === 'recap' ? '⏭ Zusammenfassung überspringen' : '⏭ Intro überspringen';\n",
            "    }\n",
            "    window.addEventListener('message', function(e) {\n",
            "        if (e.source !== window.top || typeof e.data !== 'string') return;\n",
            "        var a = e.data.split('$'); if (a[0] !== P || !active) return;\n",
            "        if (a[1] === 'idle') parentIdle = a[2] === '1';\n",
            "        if (a[1] === 'segment') {\n",
            "            var start = Number(a[2]), end = Number(a[3]);\n",
            "            segment = a[2] && isFinite(start) && isFinite(end) && end > start ? { start:start, end:end, type:a[4] } : null;\n",
            "        }\n",
            "        if (a[1] === 'skipseek') {\n",
            "            var v = getV(), target = Number(a[3]);\n",
            "            if (v && isFinite(target) && target >= 0 && (!isFinite(v.duration) || target <= v.duration)) {\n",
            "                skip = { id:a[2], target:target };\n",
            "                try { v.currentTime = target; } catch(_) { skip = null; }\n",
            "                setTimeout(function() { skip = null; update(); }, 1600);\n",
            "            }\n",
            "        }\n",
            "        update();\n",
            "    });\n",
            "    var nativeFullscreen = HTMLVideoElement.prototype.requestFullscreen;\n",
            "    if (nativeFullscreen) {\n",
            "        HTMLVideoElement.prototype.requestFullscreen = function(options) {\n",
            "            if (!active) return nativeFullscreen.call(this, options);\n",
            "            var host = this.closest('.jwplayer, .video-js, .plyr') || this.parentElement;\n",
            "            return host && host.requestFullscreen ? host.requestFullscreen(options) : nativeFullscreen.call(this, options);\n",
            "        };\n",
            "    }\n",
            "    document.addEventListener('fullscreenchange', update);\n",
            "    setInterval(update, 250);\n",
            "})();",
            'var lastDur=0;',
            'function getV(){try{return document.querySelector("video");}catch(_){return null;}}',
            'function sendDur(){var v=getV();if(v&&v.duration&&isFinite(v.duration)&&Math.abs(v.duration-lastDur)>0.5){lastDur=v.duration;send("dur$"+v.duration);}}',
            'function onVPlay(){var v=getV();if(!v||v.paused)return;if(cuts.i>0&&v.currentTime<cuts.i&&!v.__mfxSkip){v.__mfxSkip=true;try{v.currentTime=cuts.i;}catch(_){}}}',
            'function sendPos(){var v=getV();if(v&&isFinite(v.currentTime))send("pos$"+v.currentTime);}',
            'function hookV(){var v=getV();if(!v)return false;if(v.__mfx)return true;v.__mfx=true;',
                'v.addEventListener("durationchange",sendDur);',
                'v.addEventListener("loadedmetadata",sendDur);',
                'v.addEventListener("play",function(){pausedByUser=false;onVPlay();send("play");});',
                'v.addEventListener("pause",function(){sendPos();if(!v.ended){pausedByUser=true;send("pause");}});',
                'v.addEventListener("ended",function(){send("ended");});',
                'v.addEventListener("seeked",sendPos);',
                'v.addEventListener("seeking",sendPos);',
                'v.addEventListener("waiting",function(){send("pause");});',
                'v.addEventListener("playing",function(){send("resume");});',
                'sendDur();tryPlay();',
                'return true;}',
            'function tryPlay(){',
                'if(pausedByUser)return;',
                'try{var p=jwplayer();if(p)p.play(true);}catch(_){}',
                'var v=document.querySelector("video");',
                'if(v&&v.paused){',
                    'try{v.play().catch(function(){',
                        'v.muted=true;v.play().then(function(){setTimeout(function(){v.muted=false;},100);}).catch(function(){});',
                    '});}catch(_){}',
                '}',
            '}',
            'function setupJW(){',
                'try{var p=jwplayer();if(p&&typeof p.on==="function"){if(p.__mflixHook)return true;p.__mflixHook=true;',
                    'p.on("complete",function(){send("ended");});',
                    'p.on("play",function(){send("play");});',
                    'p.on("pause",function(){var v=getV();if(!v||!v.ended)send("pause");});',
                    'p.on("ready",tryPlay);',
                    'tryPlay();',
                    'return true;',
                '}}catch(_){}',
                'return false;',
            '}',
            '})()'
        ].join('');
        var el = document.createElement('script');
        el.textContent = code;
        var t = document.documentElement || document.head || document.body;
        if (t) { t.appendChild(el); el.remove(); }
    }
})();
