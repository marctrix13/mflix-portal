// ==UserScript==
// @name         SerienStream Autoplay + Kino-Modus
// @namespace    http://serienstream.to
// @version      15.2
// @description  Automatisch nächste Folge + Kino-Modus für serienstream.to, s.to, aniworld.to
// @author       opencode
// @match        *://serienstream.to/*
// @match        *://s.to/*
// @match        *://serien.sx/*
// @match        *://aniworld.to/*
// @match        *://serienstream.io/*
// @match        *://*/*
// @icon         https://serienstream.to/favicon.ico
// @license      MIT
// @grant        none
// @run-at       document-start
// ==/UserScript==

(function () {
    'use strict';

    var MAIN = ['serienstream.to','s.to','serien.sx','aniworld.to','serienstream.io'];
    var PREFIX = 'ss-v7';

    function log(...a) { console.log('[SS]', ...a); }

    function isMain() {
        const h = location.hostname;
        return MAIN.some(d => h === d || h.endsWith('.' + d));
    }

    function onReady(cb) {
        if (document.readyState === 'loading')
            document.addEventListener('DOMContentLoaded', cb, { once: true });
        else cb();
    }

    var SETTINGS_KEY = 'ss-settings';
    function loadSet() {
        try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; } catch(_) { return {}; }
    }
    function saveSet(s) {
        try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch(_) {}
    }

    if (window.self === window.top && isMain()) {
        onReady(initMain);
        return;
    }

    if (window.self !== window.top) {
        onReady(initFrame);
        return;
    }

    // ═══ MAIN ═════════════════════════════════════════════════
    function initMain() {
        if (!/\/staffel-\d+\/episode-\d+/.test(location.pathname)) return;
        log('Main');

        var settings = loadSet();
        var timerMin = settings.timerMin || 22;
        var kinoAuto = settings.kinoAuto || false;
        var kinoActive = false;
        var savedStyles = new Map();
        var timerData = null;
        var ended = false;

        // UI-Elemente
        var kinoBtn = makeBtn('⬜ Kino', '10px', '10px');
        var gear = makeBtn('⚙', '10px', '55px');
        var settingsPanel = null;
        var timerDisp = makeTimerDisp();

        function makeBtn(text, top, right) {
            var b = document.createElement('button');
            b.textContent = text;
            Object.assign(b.style, {
                position:'fixed', top:top, right:right, zIndex:'100001',
                background:'rgba(0,0,0,0.5)', color:'#fff', border:'none',
                borderRadius:'4px', padding:'4px 10px', cursor:'pointer',
                fontSize:'12px', fontFamily:'Arial,sans-serif', display:'none'
            });
            b.onmouseenter = function() { b.style.background = 'rgba(0,0,0,0.8)'; };
            b.onmouseleave = function() { b.style.background = 'rgba(0,0,0,0.5)'; };
            document.body.appendChild(b);
            return b;
        }

        function makeTimerDisp() {
            var d = document.createElement('div');
            d.id = 'ss-timer-disp';
            Object.assign(d.style, {
                position:'fixed', bottom:'10px', left:'10px', zIndex:'100001',
                background:'rgba(0,0,0,0.6)', color:'#fff', padding:'4px 10px',
                borderRadius:'4px', fontFamily:'Arial,sans-serif', fontSize:'12px',
                display:'none', cursor:'pointer', userSelect:'none'
            });
            d.onclick = function() {
                if (timerData) {
                    if (timerData.paused) timerData._resume();
                    else timerData._pause();
                }
            };
            document.body.appendChild(d);
            return d;
        }

        // Buttons sichtbar nach 1s
        setTimeout(function() {
            kinoBtn.style.display = 'block';
            gear.style.display = 'block';
            timerDisp.style.display = 'block';
        }, 1000);

        // Kino-Button
        kinoBtn.onclick = function() {
            if (kinoActive) {
                unapplyKino();
                kinoActive = false;
                kinoBtn.textContent = '⬜ Kino';
                kinoBtn.style.background = 'rgba(0,0,0,0.5)';
                var s = loadSet(); s.kinoAuto = false; saveSet(s);
            } else {
                applyKino();
                kinoActive = true;
                kinoBtn.textContent = '⬛ Verlassen';
                kinoBtn.style.background = 'rgba(229,9,20,0.7)';
                var s = loadSet(); s.kinoAuto = true; saveSet(s);
            }
        };

        document.addEventListener('keydown', function(e) {
            if (e.key === 'f' && !e.ctrlKey && !e.metaKey) {
                var t = e.target.tagName;
                if (t === 'INPUT' || t === 'TEXTAREA') return;
                e.preventDefault();
                kinoBtn.click();
            }
        });

        function findPlayer() {
            var iframes = document.querySelectorAll('iframe');
            for (var i = 0; i < iframes.length; i++) {
                var s = (iframes[i].src||'').toLowerCase();
                if (s.includes('voe') || s.includes('player')) return iframes[i];
            }
            var best = null, bestW = 0;
            for (var i = 0; i < iframes.length; i++) {
                var w = iframes[i].offsetWidth;
                if (w > bestW) { bestW = w; best = iframes[i]; }
            }
            return (best && bestW > 200) ? best : null;
        }

        function applyKino() {
            var p = findPlayer();
            if (!p) { log('applyKino: kein Player'); return; }
            if (!savedStyles.size) {
                ['position','top','left','width','height','zIndex','border'].forEach(function(prop) {
                    savedStyles.set(prop, p.style[prop] || '');
                });
            }
            p.style.position = 'fixed';
            p.style.top = '0';
            p.style.left = '0';
            p.style.width = '100vw';
            p.style.height = '100vh';
            p.style.zIndex = '99999';
            p.style.border = 'none';
            log('Kino an');
        }

        function unapplyKino() {
            var p = findPlayer();
            if (p && savedStyles.size) {
                savedStyles.forEach(function(val, prop) {
                    p.style[prop] = val || '';
                });
            }
            savedStyles.clear();
            log('Kino aus');
        }

        // Kino regelmäßig neu anwenden
        setInterval(function() { if (kinoActive) applyKino(); }, 2000);

        // Automatisch Kino aktivieren
        if (kinoAuto) setTimeout(function() { kinoBtn.click(); }, 1500);

        // ═══ SETTINGS ══════════════════════════════════════════
        settingsPanel = document.createElement('div');
        settingsPanel.id = 'ss-settings';
        Object.assign(settingsPanel.style, {
            position:'fixed', top:'35px', right:'10px', zIndex:'100002',
            background:'rgba(20,20,20,0.95)', color:'#fff', padding:'12px 16px',
            borderRadius:'6px', fontFamily:'Arial,sans-serif', fontSize:'12px',
            display:'none', minWidth:'200px'
        });
        (function() {
            var title = document.createElement('div');
            title.textContent = 'Autoplay (während Folge)';
            Object.assign(title.style, { fontWeight:'700', marginBottom:'8px', fontSize:'13px' });
            settingsPanel.appendChild(title);

            var desc = document.createElement('div');
            desc.textContent = 'Timer startet bei Play, zählt runter, bei 0 → nächste Folge';
            Object.assign(desc.style, { marginBottom:'8px', opacity:'0.7', fontSize:'11px' });
            settingsPanel.appendChild(desc);

            var label = document.createElement('div');
            label.textContent = 'Timer-Dauer (Minuten):';
            Object.assign(label.style, { marginBottom:'4px' });
            settingsPanel.appendChild(label);

            var sliderRow = document.createElement('div');
            Object.assign(sliderRow.style, { display:'flex', alignItems:'center', gap:'8px' });
            var slider = document.createElement('input');
            slider.type = 'range';
            slider.min = '5';
            slider.max = '60';
            slider.value = String(timerMin);
            Object.assign(slider.style, { flex:'1' });
            sliderRow.appendChild(slider);
            var valDisplay = document.createElement('span');
            valDisplay.textContent = timerMin + ' min';
            Object.assign(valDisplay.style, { fontWeight:'600', minWidth:'40px' });
            sliderRow.appendChild(valDisplay);
            settingsPanel.appendChild(sliderRow);
            slider.oninput = function() {
                timerMin = parseInt(slider.value, 10);
                valDisplay.textContent = timerMin + ' min';
                var s = loadSet(); s.timerMin = timerMin; saveSet(s);
            };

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
        })();
        document.body.appendChild(settingsPanel);

        gear.onclick = function() {
            settingsPanel.style.display = settingsPanel.style.display === 'none' ? 'block' : 'none';
        };
        document.addEventListener('click', function(e) {
            if (settingsPanel.style.display !== 'none' && !settingsPanel.contains(e.target) && e.target !== gear) {
                settingsPanel.style.display = 'none';
            }
        });

        // ═══ MESSAGE HANDLER ══════════════════════════════════
        window.addEventListener('message', function(e) {
            if (typeof e.data !== 'string') return;
            var a = e.data.split('$');
            if (a[0] !== PREFIX) return;
            if (a[1] === 'url') { log('Iframe geladen'); ended = false; }
            if (a[1] === 'ended' && !ended) { ended = true; stopTimer(); var n = getNext(); if (n) switchEpisode(n, true); }
            if (a[1] === 'play' && !timerData) startTimer();
            if (a[1] === 'pause' && timerData && !timerData.paused) timerData._pause();
            if (a[1] === 'resume' && timerData && timerData.paused) timerData._resume();
        });

        // ═══ TIMER ════════════════════════════════════════════
        function startTimer() {
            if (timerData) return;
            log('Timer start: ' + timerMin + ' min');
            var total = timerMin * 60, remain = total, paused = false;
            var h = setInterval(tick, 1000);
            timerData = { remain: remain, paused: paused, h: h };
            timerData._pause = function() { if (!timerData || timerData.paused) return; timerData.paused = true; clearInterval(timerData.h); timerData.h = null; updateDisp(); };
            timerData._resume = function() { if (!timerData || !timerData.paused) return; timerData.paused = false; timerData.h = setInterval(tick, 1000); updateDisp(); };
            timerData._stop = function() { if (timerData) { clearInterval(timerData.h); timerData = null; timerDisp.textContent = ''; } };
            updateDisp();

            function tick() {
                remain--;
                timerData.remain = remain;
                updateDisp();
                if (remain <= 0) {
                    timerData._stop();
                    var n = getNext();
                    if (n) switchEpisode(n, true);
                }
            }

            function updateDisp() {
                var m = Math.floor(remain / 60);
                var s = remain % 60;
                timerDisp.textContent = (paused ? '⏸ ' : '⏱ ') + m + ':' + (s < 10 ? '0' : '') + s;
            }
        }

        function stopTimer() { if (timerData) timerData._stop(); }

        // ═══ NAVIGATION ═══════════════════════════════════════
        function getCurrent() {
            var m = location.pathname.match(/staffel-(\d+)\/episode-(\d+)/i);
            return m ? { s: +m[1], e: +m[2] } : null;
        }

        function getNext() {
            var cur = getCurrent();
            if (!cur) return null;
            var m = location.pathname.match(/\/serie\/([^/]+)/i);
            if (!m) return null;
            return location.origin + '/serie/' + m[1] + '/staffel-' + cur.s + '/episode-' + (cur.e + 1);
        }

        function nextSeasonUrl() {
            var cur = getCurrent();
            if (!cur) return null;
            var m = location.pathname.match(/\/serie\/([^/]+)/i);
            if (!m) return null;
            return location.origin + '/serie/' + m[1] + '/staffel-' + (cur.s + 1) + '/episode-1';
        }

        function switchEpisode(url, tryNextSeason) {
            if (!url) return;
            log('Switch:', url);
            stopTimer();
            ended = true;
            history.pushState(null, '', url);
            loadPlayer(url, tryNextSeason);
        }

        function loadPlayer(url, tryNextSeason) {
            fetch(url).then(function(r) { return r.text(); }).then(function(html) {
                var doc = new DOMParser().parseFromString(html, 'text/html');
                var iframe = doc.querySelector('iframe[src*="/r?"], iframe[src*="voe"], iframe[src*="player"], iframe[src*="embed"]');
                if (!iframe) {
                    // Episode existiert nicht -> nächste Staffel, Folge 1
                    if (tryNextSeason) {
                        var ns = nextSeasonUrl();
                        if (ns) { log('Kein Iframe, versuche Staffel: ' + ns); loadPlayer(ns, false); return; }
                    }
                    log('Kein Iframe und keine nächste Staffel – Stopp');
                    return;
                }
                var redirectUrl = iframe.src;
                if (redirectUrl.startsWith('/')) redirectUrl = location.origin + redirectUrl;
                fetch(redirectUrl, {redirect: 'manual'}).then(function(r) {
                    var loc = r.headers.get('Location');
                    var voeUrl = (loc && loc.includes('voe')) ? (loc.startsWith('http') ? loc : new URL(loc, redirectUrl).href) : null;
                    if (!voeUrl) { log('Keine VOE-URL'); location.href = url; return; }
                    log('VOE:', voeUrl);
                    var player = findPlayer();
                    if (player) {
                        try { player.contentWindow.postMessage(PREFIX + '$navigate$' + voeUrl, '*'); } catch(_) { location.href = url; }
                    } else { location.href = url; }
                }).catch(function() { location.href = url; });
            }).catch(function() { location.href = url; });
        }
    }

    // ═══ IFRAME ═══════════════════════════════════════════════
    function initFrame() {
        log('Frame');
        var code = [
            '(function(){',
            'var P="' + PREFIX + '";',
            'function send(m){window.top.postMessage(P+"$"+m,"*");}',
            'send("url");',
            'window.addEventListener("message",function(e){',
                'if(typeof e.data!=="string")return;',
                'var a=e.data.split("$");',
                'if(a[0]!==P||a[1]!=="navigate"||!a[2])return;',
                'window.location.href=a[2];',
            '});',
            'function tryPlay(){',
                'try{var p=jwplayer();if(p)p.play(true);}catch(_){}',
                'var v=document.querySelector("video");',
                'if(v&&v.paused){',
                    'v.play().catch(function(){',
                        'v.muted=true;v.play().then(function(){setTimeout(function(){v.muted=false},100);});',
                    '});',
                '}',
            '}',
            'function setupJW(){',
                'try{var p=jwplayer();if(p&&typeof p.on==="function"){',
                    'p.on("complete",function(){send("ended");});',
                    'p.on("play",function(){send("play");});',
                    'p.on("pause",function(){send("pause");});',
                    'p.on("ready",tryPlay);',
                    'tryPlay();',
                    'return true;',
                '}}catch(_){}',
                'return false;',
            '}',
            'setupJW();setTimeout(setupJW,2000);',
            '})()'
        ].join('');
        var el = document.createElement('script');
        el.textContent = code;
        var t = document.documentElement || document.head || document.body;
        if (t) { t.appendChild(el); el.remove(); }
    }
})();
