// ==UserScript==
// @name         SerienStream Autoplay + Kino-Modus
// @namespace    http://serienstream.to
// @version      16.0
// @description  Automatisch nächste Folge + Kino-Modus + Netflix-Countdown für serienstream.to, s.to, aniworld.to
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
        var countdownSec = settings.countdownSec || 7;
        var kinoAuto = settings.kinoAuto || false;
        var kinoActive = false;
        var savedStyles = new Map();
        var timerData = null;
        var ended = false;
        var cdRunning = false;
        var cdInterval = null;

        // ═══ TOOLBAR ═══════════════════════════════════════════
        var toolbar = document.createElement('div');
        toolbar.id = 'ss-toolbar';
        Object.assign(toolbar.style, {
            position:'fixed', top:'8px', right:'8px', zIndex:'100001',
            display:'flex', alignItems:'center', gap:'4px',
            opacity:'0.35', transition:'opacity 0.3s ease',
            fontFamily:'Arial,sans-serif'
        });
        toolbar.onmouseenter = function() { toolbar.style.opacity = '1'; };
        toolbar.onmouseleave = function() { toolbar.style.opacity = '0.35'; };
        document.body.appendChild(toolbar);

        function makeToolBtn(text) {
            var b = document.createElement('button');
            b.textContent = text;
            Object.assign(b.style, {
                background:'rgba(0,0,0,0.55)', color:'#fff', border:'none',
                borderRadius:'3px', padding:'3px 8px', cursor:'pointer',
                fontSize:'11px', lineHeight:'1.4', whiteSpace:'nowrap',
                transition:'background 0.15s ease'
            });
            b.onmouseenter = function() { b.style.background = 'rgba(229,9,20,0.75)'; };
            b.onmouseleave = function() { b.style.background = 'rgba(0,0,0,0.55)'; };
            toolbar.appendChild(b);
            return b;
        }

        var kinoBtn = makeToolBtn('⬜ Kino');
        var gear = makeToolBtn('⚙');

        // ═══ TIMER DISPLAY (bottom left) ═══════════════════════
        var timerDisp = document.createElement('div');
        timerDisp.id = 'ss-timer-disp';
        Object.assign(timerDisp.style, {
            position:'fixed', bottom:'8px', left:'8px', zIndex:'100001',
            background:'rgba(0,0,0,0.45)', color:'#fff', padding:'3px 8px',
            borderRadius:'3px', fontFamily:'Arial,sans-serif', fontSize:'11px',
            cursor:'pointer', userSelect:'none', opacity:'0.5',
            transition:'opacity 0.3s ease'
        });
        timerDisp.onmouseenter = function() { timerDisp.style.opacity = '1'; };
        timerDisp.onmouseleave = function() { timerDisp.style.opacity = '0.5'; };
        timerDisp.onclick = function() {
            if (timerData) {
                if (timerData.paused) timerData._resume();
                else timerData._pause();
            }
        };
        document.body.appendChild(timerDisp);

        // ═══ NETFLIX-OVERLAY ═══════════════════════════════════
        var cdOverlay = document.createElement('div');
        cdOverlay.id = 'ss-cd-overlay';
        Object.assign(cdOverlay.style, {
            position:'fixed', top:'0', left:'0', width:'100%', height:'100%',
            zIndex:'100010', background:'rgba(0,0,0,0.88)',
            display:'none', flexDirection:'column', alignItems:'center', justifyContent:'center',
            fontFamily:'Arial,sans-serif', color:'#fff',
            transition:'opacity 0.3s ease'
        });

        var cdNextLabel = document.createElement('div');
        cdNextLabel.textContent = 'Nächste Folge';
        Object.assign(cdNextLabel.style, { fontSize:'14px', opacity:'0.65', marginBottom:'6px', letterSpacing:'1px', textTransform:'uppercase' });
        cdOverlay.appendChild(cdNextLabel);

        var cdEpInfo = document.createElement('div');
        cdEpInfo.id = 'ss-cd-epinfo';
        Object.assign(cdEpInfo.style, { fontSize:'18px', fontWeight:'600', marginBottom:'24px' });
        cdOverlay.appendChild(cdEpInfo);

        var cdNumber = document.createElement('div');
        cdNumber.id = 'ss-cd-number';
        Object.assign(cdNumber.style, { fontSize:'72px', fontWeight:'700', marginBottom:'6px', lineHeight:'1' });
        cdOverlay.appendChild(cdNumber);

        var cdSub = document.createElement('div');
        cdSub.textContent = 'startet in ...';
        Object.assign(cdSub.style, { fontSize:'12px', opacity:'0.5', marginBottom:'32px' });
        cdOverlay.appendChild(cdSub);

        var cdBtnRow = document.createElement('div');
        Object.assign(cdBtnRow.style, { display:'flex', gap:'12px' });
        var cdPlayBtn = document.createElement('button');
        cdPlayBtn.textContent = '▶  Jetzt starten';
        Object.assign(cdPlayBtn.style, {
            padding:'10px 28px', fontSize:'13px', border:'none',
            borderRadius:'4px', cursor:'pointer', fontWeight:'600',
            background:'#e50914', color:'#fff', letterSpacing:'0.5px',
            transition:'background 0.15s ease'
        });
        cdPlayBtn.onmouseenter = function() { cdPlayBtn.style.background = '#f40612'; };
        cdPlayBtn.onmouseleave = function() { cdPlayBtn.style.background = '#e50914'; };
        var cdCancelBtn = document.createElement('button');
        cdCancelBtn.textContent = 'Abbrechen';
        Object.assign(cdCancelBtn.style, {
            padding:'10px 24px', fontSize:'13px', border:'1px solid rgba(255,255,255,0.35)',
            borderRadius:'4px', cursor:'pointer', fontWeight:'400',
            background:'transparent', color:'#fff',
            transition:'all 0.15s ease'
        });
        cdCancelBtn.onmouseenter = function() { cdCancelBtn.style.borderColor = '#fff'; cdCancelBtn.style.color = '#fff'; };
        cdCancelBtn.onmouseleave = function() { cdCancelBtn.style.borderColor = 'rgba(255,255,255,0.35)'; };
        cdBtnRow.appendChild(cdPlayBtn);
        cdBtnRow.appendChild(cdCancelBtn);
        cdOverlay.appendChild(cdBtnRow);

        cdPlayBtn.onclick = function() { cancelCountdown(true); };
        cdCancelBtn.onclick = function() { cancelCountdown(false); };

        document.body.appendChild(cdOverlay);

        // ═══ COUNTDOWN LOGIC ═══════════════════════════════════
        function showCountdown(nextUrl) {
            if (cdRunning) return;
            cdRunning = true;
            stopTimer();
            ended = true;
            timerDisp.style.display = 'none';

            var nextEp = getNextEpInfo(nextUrl);
            cdEpInfo.textContent = nextEp;
            var remain = countdownSec;
            cdNumber.textContent = remain;
            cdOverlay.style.display = 'flex';

            cdInterval = setInterval(function() {
                remain--;
                if (remain <= 0) {
                    clearInterval(cdInterval);
                    cdInterval = null;
                    cancelCountdown(true);
                    return;
                }
                cdNumber.textContent = remain;
            }, 1000);
        }

        function cancelCountdown(doSwitch) {
            if (cdInterval) { clearInterval(cdInterval); cdInterval = null; }
            cdOverlay.style.display = 'none';
            cdRunning = false;
            timerDisp.style.display = 'block';
            if (doSwitch && cdOverlay._nextUrl) {
                switchEpisode(cdOverlay._nextUrl, true);
            }
            cdOverlay._nextUrl = null;
        }

        function getNextEpInfo(url) {
            try {
                var m = url.match(/\/staffel-(\d+)\/episode-(\d+)/i);
                if (m) return 'Staffel ' + m[1] + ', Episode ' + m[2];
            } catch(_) {}
            return 'Nächste Episode';
        }

        // ═══ SETTINGS PANEL ════════════════════════════════════
        var settingsPanel = document.createElement('div');
        settingsPanel.id = 'ss-settings';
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
            desc.textContent = 'Timer startet bei Play, zählt runter, bei 0 → Countdown → nächste Folge';
            Object.assign(desc.style, { marginBottom:'8px', opacity:'0.7', fontSize:'11px' });
            settingsPanel.appendChild(desc);

            var tLabel = document.createElement('div');
            tLabel.textContent = 'Timer-Dauer (Minuten):';
            Object.assign(tLabel.style, { marginBottom:'4px' });
            settingsPanel.appendChild(tLabel);

            var sliderRow = document.createElement('div');
            Object.assign(sliderRow.style, { display:'flex', alignItems:'center', gap:'8px' });
            var slider = document.createElement('input');
            slider.type = 'range';
            slider.min = '0.5';
            slider.max = '999';
            slider.step = '0.5';
            slider.value = String(timerMin);
            Object.assign(slider.style, { flex:'1' });
            sliderRow.appendChild(slider);
            var valDisplay = document.createElement('span');
            Object.assign(valDisplay.style, { fontWeight:'600', minWidth:'52px' });
            sliderRow.appendChild(valDisplay);
            settingsPanel.appendChild(sliderRow);

            function fmtTimer(val) { var mins=Math.floor(val); var secs=Math.round((val-mins)*60); if(val<1)return secs+' s'; if(secs>0)return mins+':'+(secs<10?'0':'')+secs+' min'; return mins+' min'; }
            valDisplay.textContent = fmtTimer(timerMin);

            slider.oninput = function() {
                timerMin = parseFloat(slider.value);
                valDisplay.textContent = fmtTimer(timerMin);
                var s = loadSet(); s.timerMin = timerMin; saveSet(s);
            };

            var cdLabel = document.createElement('div');
            cdLabel.textContent = 'Netflix-Countdown (Sekunden):';
            Object.assign(cdLabel.style, { marginTop:'8px', marginBottom:'4px' });
            settingsPanel.appendChild(cdLabel);

            var cdSliderRow = document.createElement('div');
            Object.assign(cdSliderRow.style, { display:'flex', alignItems:'center', gap:'8px' });
            var cdSlider = document.createElement('input');
            cdSlider.type = 'range';
            cdSlider.min = '3';
            cdSlider.max = '15';
            cdSlider.value = String(countdownSec);
            Object.assign(cdSlider.style, { flex:'1' });
            cdSliderRow.appendChild(cdSlider);
            var cdVal = document.createElement('span');
            cdVal.textContent = countdownSec + ' s';
            Object.assign(cdVal.style, { fontWeight:'600', minWidth:'36px' });
            cdSliderRow.appendChild(cdVal);
            settingsPanel.appendChild(cdSliderRow);
            cdSlider.oninput = function() {
                countdownSec = parseInt(cdSlider.value, 10);
                cdVal.textContent = countdownSec + ' s';
                var s = loadSet(); s.countdownSec = countdownSec; saveSet(s);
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

        // ═══ KINO ══════════════════════════════════════════════
        kinoBtn.onclick = function() {
            if (kinoActive) {
                unapplyKino();
                kinoActive = false;
                kinoBtn.textContent = '⬜ Kino';
            } else {
                applyKino();
                kinoActive = true;
                kinoBtn.textContent = '⬛ Verlassen';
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

        setInterval(function() { if (kinoActive) applyKino(); }, 2000);

        if (kinoAuto) setTimeout(function() { kinoBtn.click(); }, 1500);

        // ═══ MESSAGE HANDLER ══════════════════════════════════
        window.addEventListener('message', function(e) {
            if (typeof e.data !== 'string') return;
            var a = e.data.split('$');
            if (a[0] !== PREFIX) return;
            if (a[1] === 'url') { log('Iframe geladen'); ended = false; }
            if (a[1] === 'ended' && !ended && !cdRunning) {
                ended = true;
                stopTimer();
                startCountdownSeq();
            }
            if (a[1] === 'play' && !timerData && !ended && !cdRunning) startTimer();
            if (a[1] === 'pause' && timerData && !timerData.paused) timerData._pause();
            if (a[1] === 'resume' && timerData && timerData.paused) timerData._resume();
        });

        function startCountdownSeq() {
            var n = getNext();
            if (!n) return;
            cdOverlay._nextUrl = n;
            showCountdown(n);
        }

        // ═══ TIMER ════════════════════════════════════════════
        function startTimer() {
            if (timerData || cdRunning) return;
            log('Timer start: ' + timerMin + ' min');
            timerDisp.style.opacity = '0.5';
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
                    startCountdownSeq();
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
