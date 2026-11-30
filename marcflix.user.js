// ==UserScript==
// @name         mflix
// @namespace    http://mflix
// @version      3.14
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

    // ═══ PORTAL (Serien-Suche & Zuletzt geschaut) ══════════════
    // Overlay auf jeder unterstützten Serie-Seite; Taste M oder Klick aufs
    // Logo öffnet/schließt. Suche nutzt die Seitensuche, "Zuletzt geschaut"
    // liest die mf-pos-<slug>-Einträge aus localStorage.
    function initPortal() {
        if (window.__mflixPortal || document.getElementById('mf-portal')) return;
        window.__mflixPortal = true;

        var STSLUG = 'mf-slug-titles';

        function slugTitle() {
            try { return JSON.parse(localStorage.getItem(STSLUG)) || {}; } catch(_) { return {}; }
        }
        function remember(slug, title) {
            if (!slug) return;
            try {
                var m = slugTitle();
                m[slug] = { title: title || slug.replace(/-/g, ' '), at: Date.now() };
                localStorage.setItem(STSLUG, JSON.stringify(m));
            } catch(_) {}
        }
        function allSlugs() {
            var keys = [];
            try {
                for (var i = 0; i < localStorage.length; i++) {
                    var k = localStorage.key(i);
                    if (k && k.indexOf('mf-pos-') === 0) keys.push(k.slice(7));
                }
            } catch(_) {}
            return keys;
        }
        // "Zuletzt geschaut": letzte unfertige Folge je Serie, sortiert nach
        // zuletzt geöffnet (mf-slug-titles.at).
        function lastWatched() {
            var out = [], titles = slugTitle();
            allSlugs().forEach(function(slug) {
                var map, newest = null;
                try { map = JSON.parse(localStorage.getItem('mf-pos-' + slug)) || {}; } catch(_) { map = {}; }
                Object.keys(map).forEach(function(epk) {
                    var v = map[epk] || {};
                    var parts = epk.split('-');
                    var s = +parts[0], e = +parts[1];
                    var cand = { s: s, e: e, t: v.t || 0, d: v.d || 0, pct: v.d && v.t ? v.t / v.d : 0, slug: slug };
                    if (!newest || s > newest.s || (s === newest.s && e > newest.e)) newest = cand;
                });
                if (newest) out.push(newest);
            });
            out.forEach(function(o) {
                o.title = (titles[o.slug] && titles[o.slug].title) || o.slug.replace(/-/g, ' ');
                o.at = (titles[o.slug] && titles[o.slug].at) || 0;
            });
            out.sort(function(a, b) { return b.at - a.at; });
            return out;
        }
        // Favoriten: alle mf-fav-<slug> mit >=1 Eintrag.
        function favorites() {
            var out = [], titles = slugTitle();
            allSlugs().forEach(function(slug) {
                var f;
                try { f = JSON.parse(localStorage.getItem('mf-fav-' + slug)); } catch(_) { f = null; }
                if (!f || !Object.keys(f).length) return;
                var eps = Object.keys(f).map(function(epk) {
                    var p = epk.split('-'); return { s: +p[0], e: +p[1] };
                }).sort(function(a, b) { return a.s - b.s || a.e - b.e; });
                out.push({ slug: slug, eps: eps, title: (titles[slug] && titles[slug].title) || slug.replace(/-/g, ' '), at: (titles[slug] && titles[slug].at) || 0 });
            });
            out.sort(function(a, b) { return b.at - a.at; });
            return out;
        }

        function epUrl(slug, s, e) {
            return location.origin + '/serie/' + slug + '/staffel-' + s + '/episode-' + e + '/';
        }

        // ── Cover (lazy pro Slug, einmal gecacht) ────────────────
        var coverCache = {}, coverLoading = {};
        var COVER_KEY = 'mf-cover-';
        function storedCover(slug) {
            try { return localStorage.getItem(COVER_KEY + slug) || ''; } catch(_) { return ''; }
        }
        function saveCover(slug, url) {
            try { if (url) localStorage.setItem(COVER_KEY + slug, url); } catch(_) {}
        }
        function coverFor(slug, cb) {
            var cached = coverCache[slug] || storedCover(slug);
            if (cached) { coverCache[slug] = cached; cb(cached); return; }
            if (coverLoading[slug]) { coverLoading[slug].push(cb); return; }
            coverLoading[slug] = [cb];
            var done = function(url) {
                coverCache[slug] = url || '';
                if (url) saveCover(slug, url);
                var cbs = coverLoading[slug] || [];
                delete coverLoading[slug];
                cbs.forEach(function(c) { c(coverCache[slug] || ''); });
            };
            var cands = [
                location.origin + '/serie/' + slug + '/',
                location.origin + '/anime/stream/' + slug + '/'
            ];
            var tried = 0;
            cands.forEach(function(url) {
                fetch(url, { credentials:'include' })
                    .then(function(r) { return r.text(); })
                    .then(function(html) {
                        tried++;
                        if (coverCache[slug]) return;
                        var doc = new DOMParser().parseFromString(html, 'text/html');
                        var m = doc.querySelector('meta[property="og:image"]');
                        var u = m ? (m.getAttribute('content') || '') : '';
                        if (u) done(u);
                        else if (tried >= cands.length) done('');
                    })
                    .catch(function() {
                        tried++;
                        if (tried >= cands.length && !coverCache[slug]) done('');
                    });
            });
        }
        function placeholderColor(slug) {
            var h = 0;
            for (var i = 0; i < slug.length; i++) h = ((h << 5) - h + slug.charCodeAt(i)) | 0;
            return 'hsl(' + (Math.abs(h) % 360) + ', 60%, 20%)';
        }

        // ── Panel (Mediathek-Startseite als Overlay) ─────────────
        var panel = document.createElement('div');
        panel.id = 'mf-portal';
        Object.assign(panel.style, {
            position:'fixed', inset:'0', zIndex:'100050', background:'#0b0b0b',
            color:'#fff', fontFamily:'Arial,sans-serif', boxSizing:'border-box',
            display:'none', flexDirection:'column', overflowY:'auto'
        });
        document.body.appendChild(panel);

        var head = document.createElement('div');
        Object.assign(head.style, { padding:'20px 24px 12px', display:'flex', alignItems:'center', gap:'10px', position:'sticky', top:'0', background:'linear-gradient(#0b0b0b,#0b0b0be6)', zIndex:'2' });
        var brand = document.createElement('span');
        brand.textContent = 'mflix';
        Object.assign(brand.style, { fontFamily:'"Arial Black",Arial,sans-serif', fontWeight:'900', fontSize:'32px', color:'#e50914', letterSpacing:'-1px' });
        var close = document.createElement('button');
        close.textContent = '✕';
        Object.assign(close.style, { marginLeft:'auto', background:'transparent', color:'#888', border:'none', fontSize:'28px', cursor:'pointer', lineHeight:'1' });
        head.appendChild(brand); head.appendChild(close);
        panel.appendChild(head);

        var searchWrap = document.createElement('div');
        Object.assign(searchWrap.style, { padding:'0 24px 18px', display:'flex', gap:'8px', position:'sticky', top:'64px', background:'#0b0b0b', zIndex:'1' });
        var input = document.createElement('input');
        input.type = 'text';
        input.placeholder = 'Serie, Film suchen…';
        Object.assign(input.style, {
            flex:'1', padding:'13px 18px', borderRadius:'999px', border:'1px solid #333',
            background:'#161616', color:'#fff', fontSize:'16px', outline:'none'
        });
        var searchBtn = document.createElement('button');
        searchBtn.textContent = 'Suchen';
        Object.assign(searchBtn.style, { padding:'13px 26px', background:'#e50914', color:'#fff', border:'none', borderRadius:'999px', cursor:'pointer', fontSize:'15px', fontWeight:'700' });
        searchWrap.appendChild(input); searchWrap.appendChild(searchBtn);
        panel.appendChild(searchWrap);

        var searchInfo = document.createElement('div');
        Object.assign(searchInfo.style, { padding:'0 24px 14px', fontSize:'13px', color:'#888', display:'none' });
        panel.appendChild(searchInfo);

        var resultsWrap = document.createElement('div');
        Object.assign(resultsWrap.style, { padding:'0 24px 8px', display:'none' });
        var resultsHeader = document.createElement('div');
        Object.assign(resultsHeader.style, { fontSize:'13px', fontWeight:'700', color:'#bbb', letterSpacing:'0.5px', textTransform:'uppercase', marginBottom:'10px' });
        var resultsGrid = document.createElement('div');
        Object.assign(resultsGrid.style, gridStyle());
        resultsWrap.appendChild(resultsHeader); resultsWrap.appendChild(resultsGrid);
        panel.appendChild(resultsWrap);

        function gridStyle() {
            return { display:'grid', gridTemplateColumns:'repeat(auto-fill, minmax(150px, 1fr))', gap:'16px' };
        }
        function sectionHeader(title) {
            var h = document.createElement('div');
            Object.assign(h.style, { padding:'18px 24px 8px', fontSize:'13px', fontWeight:'700', color:'#bbb', letterSpacing:'0.5px', textTransform:'uppercase' });
            h.textContent = title;
            return h;
        }
        function grid() {
            var g = document.createElement('div');
            Object.assign(g.style, gridStyle());
            Object.assign(g.style, { padding:'0 24px 26px' });
            return g;
        }
        var gridLw = grid();
        panel.appendChild(sectionHeader('Weiter schauen'));
        panel.appendChild(gridLw);
        var gridFav = grid();
        panel.appendChild(sectionHeader('Favoriten'));
        panel.appendChild(gridFav);

        function fmtTime(sec) {
            sec = Math.max(0, Math.round(sec || 0));
            var m = Math.floor(sec / 60), s = sec % 60;
            return m + ':' + (s < 10 ? '0' : '') + s;
        }

        // ── Karte mit Cover ──────────────────────────────────────
        function makeCard(slug, title, sub, onClick) {
            var c = document.createElement('a');
            c.href = '#';
            Object.assign(c.style, { display:'flex', flexDirection:'column', gap:'7px', textDecoration:'none', color:'#fff', borderRadius:'10px', overflow:'hidden', background:'rgba(255,255,255,0.04)', transition:'transform 0.15s, background 0.15s' });
            c.onmouseenter = function() { c.style.background = 'rgba(255,255,255,0.09)'; c.style.transform = 'translateY(-3px)'; };
            c.onmouseleave = function() { c.style.background = 'rgba(255,255,255,0.04)'; c.style.transform = 'translateY(0)'; };
            c.onclick = function(ev) { ev.preventDefault(); onClick(); };
            var wrap = document.createElement('div');
            Object.assign(wrap.style, { position:'relative', width:'100%', paddingTop:'150%', overflow:'hidden', background: placeholderColor(slug) });
            var img = document.createElement('img');
            Object.assign(img.style, { position:'absolute', inset:'0', width:'100%', height:'100%', objectFit:'cover', opacity:'0', transition:'opacity 0.3s' });
            img.onload = function() { img.style.opacity = '1'; };
            img.onerror = function() { img.style.display = 'none'; };
            wrap.appendChild(img);
            c.appendChild(wrap);
            var t = document.createElement('div');
            t.textContent = title;
            Object.assign(t.style, { fontSize:'14px', fontWeight:'700', padding:'0 4px', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' });
            c.appendChild(t);
            if (sub) {
                var s = document.createElement('div');
                s.textContent = sub;
                Object.assign(s.style, { fontSize:'12px', color:'#aaa', padding:'0 4px 6px', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' });
                c.appendChild(s);
            }
            coverFor(slug, function(url) { if (url) { img.src = url; wrap.style.background = '#1a1a1a'; } });
            return c;
        }

        function renderList() {
            gridLw.innerHTML = '';
            gridFav.innerHTML = '';
            resultsWrap.style.display = 'none';
            searchInfo.style.display = 'none';

            var items = lastWatched();
            if (!items.length) {
                var empty = document.createElement('div');
                empty.textContent = 'Noch nichts angesehen.';
                Object.assign(empty.style, { color:'#777', fontSize:'14px', gridColumn:'1 / -1' });
                gridLw.appendChild(empty);
            } else {
                items.slice(0, 24).forEach(function(it) {
                    gridLw.appendChild(makeCard(it.slug, it.title, 'S' + it.s + 'E' + it.e + ' · bei ' + fmtTime(it.t), function() {
                        location.href = epUrl(it.slug, it.s, it.e);
                    }));
                });
            }

            var favs = favorites();
            if (!favs.length) {
                var fe = document.createElement('div');
                fe.textContent = 'Noch keine Favoriten.';
                Object.assign(fe.style, { color:'#777', fontSize:'14px', gridColumn:'1 / -1' });
                gridFav.appendChild(fe);
            } else {
                favs.slice(0, 24).forEach(function(f) {
                    gridFav.appendChild(makeCard(f.slug, f.title, f.eps.map(function(e) { return 'S' + e.s + 'E' + e.e; }).join(' · '), function() {
                        location.href = epUrl(f.slug, f.eps[0].s, f.eps[0].e);
                    }));
                });
            }
        }

        // ── Suche (bleibt im Overlay) ────────────────────────────
        function doSearch() {
            var q = input.value.trim();
            if (!q) { resultsWrap.style.display = 'none'; searchInfo.style.display = 'none'; return; }
            resultsWrap.style.display = 'block';
            resultsHeader.textContent = 'Suchergebnisse für "' + q + '"';
            resultsGrid.innerHTML = '';
            searchInfo.textContent = 'Suche läuft…';
            searchInfo.style.display = 'block';
            var url = location.origin + '/?s=' + encodeURIComponent(q);
            fetch(url, { credentials:'include' })
                .then(function(r) { return r.text(); })
                .then(function(html) {
                    var doc = new DOMParser().parseFromString(html, 'text/html');
                    var links = doc.querySelectorAll('a[href]');
                    var found = [], seen = {};
                    Array.prototype.forEach.call(links, function(a) {
                        var href = a.getAttribute('href') || '';
                        var txt = a.textContent.trim();
                        if (!href || seen[href] || txt.length < 3) return;
                        if (!/(serie|anime|stream|staffel)/i.test(href)) return;
                        seen[href] = 1;
                        found.push({ href: href, title: txt });
                    });
                    searchInfo.style.display = 'none';
                    if (!found.length) {
                        resultsGrid.innerHTML = '<div style="color:#777;grid-column:1/-1">Keine Treffer.</div>';
                        return;
                    }
                    found.slice(0, 30).forEach(function(item) {
                        var sm = item.href.match(/(?:serie|anime\/stream)\/([^/]+)/i);
                        var slug = sm ? decodeURIComponent(sm[1]) : item.title.replace(/\s+/g, '-').toLowerCase();
                        var c = makeCard(slug, item.title, null, function() { location.href = item.href; });
                        resultsGrid.appendChild(c);
                    });
                })
                .catch(function() {
                    searchInfo.textContent = 'Suche auf dieser Seite nur direkt aufrufbar.';
                    searchInfo.style.display = 'block';
                    resultsGrid.innerHTML = '';
                    var btn = document.createElement('button');
                    btn.textContent = 'Hoster-Suche öffnen';
                    Object.assign(btn.style, { padding:'10px 20px', background:'#e50914', color:'#fff', border:'none', borderRadius:'8px', cursor:'pointer', gridColumn:'1 / -1', justifySelf:'start' });
                    btn.onclick = function() { location.href = url; };
                    resultsGrid.appendChild(btn);
                });
        }
        searchBtn.onclick = doSearch;
        input.addEventListener('keydown', function(e) { if (e.key === 'Enter') { e.preventDefault(); doSearch(); } });

        function open() {
            renderList();
            panel.style.display = 'flex';
            document.documentElement.style.overflow = 'hidden';
            setTimeout(function() { try { input.focus(); } catch(_) {} }, 30);
        }
        function closePanel() {
            panel.style.display = 'none';
            document.documentElement.style.overflow = '';
        }
        function toggle() { panel.style.display === 'flex' ? closePanel() : open(); }

        close.onclick = closePanel;
        window.__mflixTogglePortal = toggle;
        window.__mflixShowPortal = open;

        // Taste P (*ohne* Modifier, nicht in einem Eingabefeld) öffnet das Portal.
        document.addEventListener('keydown', function(e) {
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            var t = e.target;
            if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) {
                if (e.key === 'Escape' && panel.style.display === 'flex') { e.preventDefault(); closePanel(); }
                return;
            }
            if (e.key === 'p' || e.key === 'P') {
                e.preventDefault(); e.stopImmediatePropagation(); open();
            } else if (e.key === 'Escape' && panel.style.display === 'flex') {
                e.preventDefault(); closePanel();
            }
        }, true);

        // Auto-Start: Portal als Startseite öffnen, außer auf einer laufenden Episode.
        if (!/\/staffel-\d+\/episode-\d+/.test(location.pathname)) {
            open();
        }

        // Aktuelle Serie aus dem URL-Pfad merken (Titel setzt initMain).
        var sm = location.pathname.match(/\/serie\/([^/]+)/);
        if (sm) {
            var st = document.querySelector('h1, .series-title, [itemprop="name"]');
            remember(decodeURIComponent(sm[1]), st ? st.textContent.trim() : null);
        }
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
