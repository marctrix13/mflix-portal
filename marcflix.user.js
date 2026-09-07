// ==UserScript==
// @name         marcflix
// @namespace    http://marcflix
// @version      1.3
// @description  marcflix – Autoplay, Kino-Modus & Netflix-Countdown für serienstream.to, aniworld.to
// @author       opencode
// @match        *://serienstream.to/*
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

    var MAIN = ['serienstream.to','serien.sx','aniworld.to','serienstream.io'];
    var PREFIX = 'mf-v1';

    function log(...a) { console.log('[marcflix]', ...a); }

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
        var vLen = null;
        var vPos = 0;

        // ═══ TOOLBAR ═══════════════════════════════════════════
        var toolbar = document.createElement('div');
        toolbar.id = 'mf-toolbar';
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
        var skipBtn = makeToolBtn('⏭ Skip');
        var gear = makeToolBtn('⚙');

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

        // ═══ TIMER DISPLAY (bottom left) ═══════════════════════
        var timerDisp = document.createElement('div');
        timerDisp.id = 'mf-timer-disp';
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

        // ═══ NETFLIX-COUNTDOWN-LEISTE ═══════════════════════════
        var cdBar = document.createElement('div');
        cdBar.id = 'mf-cd-bar';
        Object.assign(cdBar.style, {
            position:'fixed', top:'0', left:'0', right:'0',
            zIndex:'100010', background:'rgba(0,0,0,0.88)',
            display:'none', alignItems:'center', justifyContent:'space-between',
            fontFamily:'Arial,sans-serif', color:'#fff',
            padding:'12px 16px', gap:'16px'
        });

        var cdLeft = document.createElement('div');
        Object.assign(cdLeft.style, { display:'flex', alignItems:'baseline', gap:'10px', flex:'1', minWidth:'0' });
        var cdEpLabel = document.createElement('span');
        Object.assign(cdEpLabel.style, { fontSize:'14px', opacity:'0.7', whiteSpace:'nowrap' });
        cdEpLabel.textContent = 'Nächste Folge:';
        var cdEpInfo = document.createElement('span');
        cdEpInfo.id = 'mf-cd-epinfo';
        Object.assign(cdEpInfo.style, { fontSize:'14px', fontWeight:'600', whiteSpace:'nowrap' });
        var cdSep = document.createElement('span');
        cdSep.textContent = '·';
        Object.assign(cdSep.style, { opacity:'0.4', fontSize:'14px' });
        var cdCount = document.createElement('span');
        cdCount.id = 'mf-cd-count';
        Object.assign(cdCount.style, { fontSize:'14px', fontWeight:'700', color:'#e50914', whiteSpace:'nowrap' });
        cdLeft.appendChild(cdEpLabel);
        cdLeft.appendChild(cdEpInfo);
        cdLeft.appendChild(cdSep);
        cdLeft.appendChild(cdCount);
        cdBar.appendChild(cdLeft);

        var cdRight = document.createElement('div');
        Object.assign(cdRight.style, { display:'flex', gap:'8px', flexShrink:'0' });

        var cdPlayBtn = document.createElement('button');
        cdPlayBtn.textContent = '▶ Jetzt';
        Object.assign(cdPlayBtn.style, {
            padding:'7px 16px', fontSize:'13px', border:'none',
            borderRadius:'4px', cursor:'pointer', fontWeight:'600',
            background:'#e50914', color:'#fff',
            transition:'background 0.15s ease'
        });
        cdPlayBtn.onmouseenter = function() { cdPlayBtn.style.background = '#f40612'; };
        cdPlayBtn.onmouseleave = function() { cdPlayBtn.style.background = '#e50914'; };

        var cdCancelBtn = document.createElement('button');
        cdCancelBtn.textContent = '✕';
        Object.assign(cdCancelBtn.style, {
            padding:'7px 12px', fontSize:'13px', border:'none',
            borderRadius:'4px', cursor:'pointer', fontWeight:'600',
            background:'transparent', color:'rgba(255,255,255,0.6)',
            transition:'color 0.15s ease'
        });
        cdCancelBtn.onmouseenter = function() { cdCancelBtn.style.color = '#fff'; };
        cdCancelBtn.onmouseleave = function() { cdCancelBtn.style.color = 'rgba(255,255,255,0.6)'; };

        cdRight.appendChild(cdPlayBtn);
        cdRight.appendChild(cdCancelBtn);
        cdBar.appendChild(cdRight);

        cdPlayBtn.onclick = function() { cancelCountdown(true); };
        cdCancelBtn.onclick = function() { cancelCountdown(false); };

        document.body.appendChild(cdBar);

        // ═══ COUNTDOWN LOGIC ═══════════════════════════════════
        function startEndedCountdown(nextUrl) {
            if (cdRunning) return;
            cdRunning = true;
            cdBar._nextUrl = nextUrl;
            cdEpInfo.textContent = getNextEpInfo(nextUrl);
            cdBar.style.display = 'flex';
            var remain = countdownSec;
            cdCount.textContent = 'startet in ' + remain + 's';

            cdInterval = setInterval(function() {
                remain--;
                if (remain <= 0) {
                    clearInterval(cdInterval);
                    cdInterval = null;
                    cancelCountdown(true);
                    return;
                }
                cdCount.textContent = 'startet in ' + remain + 's';
            }, 1000);
        }

        function cancelCountdown(doSwitch) {
            if (cdInterval) { clearInterval(cdInterval); cdInterval = null; }
            cdBar.style.display = 'none';
            cdRunning = false;
            stopTimer();
            if (doSwitch && cdBar._nextUrl) {
                var url = cdBar._nextUrl;
                cdBar._nextUrl = null;
                switchEpisode(url, true);
            } else {
                cdBar._nextUrl = null;
            }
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

        var listPanel = document.createElement('div');
        listPanel.id = 'mf-episode-list';
        Object.assign(listPanel.style, {
            position:'fixed', top:'32px', right:'8px', zIndex:'100002',
            background:'rgba(20,20,20,0.95)', color:'#fff', padding:'12px 16px',
            borderRadius:'6px', fontFamily:'Arial,sans-serif', fontSize:'12px',
            display:'none', minWidth:'220px', maxWidth:'320px', maxHeight:'70vh',
            overflowY:'auto', boxShadow:'0 4px 12px rgba(0,0,0,0.4)'
        });
        document.body.appendChild(listPanel);

        var listData = null; // { season: [ {s,e,url} ] }
        var selectedSeason = null;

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
        function toAbs(href) {
            if (href.indexOf('http') === 0) return href;
            if (href.charAt(0) === '/') return location.origin + href;
            return location.origin + '/' + href;
        }

        function collectSeasonNums(doc, nums, slug) {
            try {
                var links = doc.querySelectorAll('a[href]');
                for (var i = 0; i < links.length; i++) {
                    var h = links[i].getAttribute('href') || '';
                    if (slug && h.indexOf(slug) === -1) continue;
                    var m = h.match(/staffel-(\d+)/i);
                    if (m) nums[parseInt(m[1], 10)] = true;
                }
                var selects = doc.querySelectorAll('select');
                for (var s = 0; s < selects.length; s++) {
                    var meta = ((selects[s].id || '') + ' ' + (selects[s].className || '') + ' ' + (selects[s].getAttribute('name') || '')).toLowerCase();
                    if (meta.indexOf('season') === -1 && meta.indexOf('staffel') === -1) continue;
                    var opts = selects[s].querySelectorAll('option');
                    for (var o = 0; o < opts.length; o++) {
                        var v = opts[o].getAttribute('value');
                        if (v && /^\d+$/.test(v)) { nums[parseInt(v, 10)] = true; continue; }
                        var tm = (opts[o].textContent || '').match(/(\d+)/);
                        if (tm) nums[parseInt(tm[1], 10)] = true;
                    }
                }
            } catch(_) {}
        }

        function loadEpisodeList() {
            var slug = getSlug();
            if (!slug) return;
            listPanel.textContent = 'Lädt...';
            var seasons = {};
            var seen = {};
            var seasonNums = {};

            function parseEpisodes(doc) {
                collectSeasonNums(doc, seasonNums, slug);
                var links = doc.querySelectorAll('a[href]');
                for (var i = 0; i < links.length; i++) {
                    var href = links[i].getAttribute('href') || '';
                    if (href.indexOf(slug) === -1) continue;
                    var m = href.match(/staffel-(\d+)\/episode-(\d+)/i);
                    if (!m) continue;
                    var s = parseInt(m[1], 10);
                    var e = parseInt(m[2], 10);
                    var key = s + '-' + e;
                    if (seen[key]) continue;
                    seen[key] = true;
                    if (!seasons[s]) seasons[s] = [];
                    seasons[s].push({ s: s, e: e, url: toAbs(href) });
                }
            }

            function fetchSeason(n) {
                return fetch(location.origin + '/serie/' + slug + '/staffel-' + n)
                    .then(function(r) { return r.text(); })
                    .then(function(html) { parseEpisodes(new DOMParser().parseFromString(html, 'text/html')); })
                    .catch(function() {});
            }

            try { parseEpisodes(document); } catch(_) {}

            fetch(location.origin + '/serie/' + slug).then(function(r) { return r.text(); }).then(function(html) {
                parseEpisodes(new DOMParser().parseFromString(html, 'text/html'));
                var missing = Object.keys(seasonNums).map(Number).filter(function(s) { return !seasons[s]; });
                var LIMIT = 6, idx = 0;
                function worker() {
                    if (idx >= missing.length) return Promise.resolve();
                    return fetchSeason(missing[idx++]).then(worker);
                }
                var pool = [];
                for (var i = 0; i < Math.min(LIMIT, missing.length); i++) pool.push(worker());
                Promise.all(pool).then(function() {
                    listData = seasons;
                    var cur = getCurrent();
                    selectedSeason = (cur && listData[cur.s]) ? cur.s : null;
                    renderList();
                });
            }).catch(function() {
                listPanel.textContent = 'Fehler beim Laden';
            });
        }

        function renderList() {
            listPanel.innerHTML = '';
            if (!listData) return;
            var seasonKeys = Object.keys(listData).map(Number).sort(function(a, b) { return a - b; });
            if (seasonKeys.length === 0) {
                var empty = document.createElement('div');
                empty.textContent = 'Keine Folgen gefunden';
                Object.assign(empty.style, { opacity:'0.7', fontSize:'11px' });
                listPanel.appendChild(empty);
                return;
            }
            var cur = getCurrent();
            if (selectedSeason === null || !listData[selectedSeason]) {
                selectedSeason = (cur && listData[cur.s]) ? cur.s : seasonKeys[0];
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
                b.onclick = function(ev) { if (ev) ev.stopPropagation(); selectedSeason = s; renderList(); };
                selWrap.appendChild(b);
            });
            listPanel.appendChild(selWrap);

            var eps = listData[selectedSeason].slice().sort(function(a, b) { return a.e - b.e; });
            eps.forEach(function(ep) {
                var watched = isWatched(ep.s, ep.e);
                var isCur = cur && cur.s === ep.s && cur.e === ep.e;
                var row = document.createElement('button');
                row.textContent = (isCur ? '▶ ' : '') + 'E' + ep.e + (watched ? ' ✓' : '');
                Object.assign(row.style, {
                    display:'block', width:'100%', textAlign:'left',
                    padding:'4px 6px', marginBottom:'2px', fontSize:'11px',
                    border:'none', borderRadius:'3px', cursor:'pointer',
                    background: isCur ? 'rgba(229,9,20,0.4)' : 'rgba(255,255,255,0.06)',
                    color: watched ? '#7fd0c0' : '#fff',
                    transition:'background 0.15s ease'
                });
                row.onmouseenter = function() { row.style.background = 'rgba(229,9,20,0.75)'; row.style.color = '#fff'; };
                row.onmouseleave = function() { row.style.background = isCur ? 'rgba(229,9,20,0.4)' : 'rgba(255,255,255,0.06)'; row.style.color = watched ? '#7fd0c0' : '#fff'; };
                row.onclick = function() {
                    listPanel.style.display = 'none';
                    switchEpisode(ep.url, true);
                };
                listPanel.appendChild(row);
            });
        }

        listBtn.onclick = function(e) {
            e.stopPropagation();
            var open = listPanel.style.display !== 'none';
            listPanel.style.display = open ? 'none' : 'block';
            if (!open) {
                if (listData) {
                    var cur = getCurrent();
                    if (cur && listData[cur.s]) selectedSeason = cur.s;
                    renderList();
                } else loadEpisodeList();
                settingsPanel.style.display = 'none';
                sleepPop.style.display = 'none';
            }
        };
        document.addEventListener('click', function(e) {
            if (listPanel.style.display !== 'none' && !listPanel.contains(e.target) && e.target !== listBtn) {
                listPanel.style.display = 'none';
            }
        });

        // ═══ KINO ══════════════════════════════════════════════
        var kinoHidden = [];
        function hidePageChrome() {
            kinoHidden = [];
            var sel = 'header, nav, footer, .footer, .navbar, .sidebar, aside, #header, #footer, #nav, .site-header, .site-footer, .main-header, .main-footer';
            try {
                var els = document.querySelectorAll(sel);
                for (var i = 0; i < els.length; i++) {
                    if (els[i].style.display !== 'none') {
                        kinoHidden.push(els[i]);
                        els[i].style.display = 'none';
                    }
                }
            } catch(_) {}
        }
        function showPageChrome() {
            for (var i = 0; i < kinoHidden.length; i++) kinoHidden[i].style.display = '';
            kinoHidden = [];
        }

        skipBtn.onclick = function() {
            var n = getNext();
            if (n) switchEpisode(n, true);
            else log('Skip: keine nächste Folge gefunden');
        };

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
            p.style.zIndex = '2147483647';
            p.style.border = 'none';
            hidePageChrome();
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
            showPageChrome();
            log('Kino aus');
        }

        setInterval(function() { if (kinoActive) applyKino(); }, 2000);

        if (kinoAuto) setTimeout(function() { kinoBtn.click(); }, 1500);

        // ═══ MESSAGE HANDLER ══════════════════════════════════
        window.addEventListener('message', function(e) {
            if (typeof e.data !== 'string') return;
            var a = e.data.split('$');
            if (a[0] !== PREFIX) return;
            if (a[1] === 'url') { log('Iframe geladen'); ended = false; vLen = null; vPos = 0; pushCuts(); }
            if (a[1] === 'dur' && a[2]) {
                vLen = parseFloat(a[2]) || 0;
                if (vLen > 0) {
                    log('Videolänge: ' + vLen + 's');
                    var c = getCuts();
                    var rem = Math.round(vLen - vPos - c.outro);
                    if (rem < 5) rem = 5;
                    if (!timerData) startTimer(rem);
                    else if (!timerData.videoSynced && !cdRunning && !ended) { stopTimer(); startTimer(rem); }
                    else recalcTimer();
                }
            }
            if (a[1] === 'pos' && a[2]) { vPos = parseFloat(a[2]) || 0; recalcTimer(); }
            if (a[1] === 'ended' && !ended && !cdRunning) {
                ended = true;
                stopTimer();
                var cur = getCurrent();
                if (cur) markWatched(cur.s, cur.e);
                var n = getNext();
                if (n) startEndedCountdown(n);
            }
            if (a[1] === 'play' && !ended && !cdRunning) { if (timerData && timerData.paused) timerData._resume(); else if (!timerData) startTimer(); }
            if (a[1] === 'pause' && timerData && !timerData.paused) timerData._pause();
            if (a[1] === 'resume' && timerData && timerData.paused) timerData._resume();
        });

        // ═══ TIMER ════════════════════════════════════════════
        function startTimer(initRemain) {
            if (timerData || cdRunning) return;
            var synced = initRemain != null;
            var total = synced ? Math.max(5, Math.round(initRemain)) : Math.round(timerMin * 60);
            log('Timer start: ' + total + 's' + (synced ? ' (Videolänge)' : ''));
            timerDisp.style.opacity = '0.5';
            var h = setInterval(tick, 1000);
            timerData = { remain: total, paused: false, videoSynced: synced, h: h };
            timerData._pause = function() { if (!timerData || timerData.paused) return; timerData.paused = true; clearInterval(timerData.h); timerData.h = null; updateDisp(); };
            timerData._resume = function() { if (!timerData || !timerData.paused) return; timerData.paused = false; timerData.h = setInterval(tick, 1000); updateDisp(); };
            timerData._stop = function() { if (timerData) { clearInterval(timerData.h); timerData = null; timerDisp.textContent = ''; } };
            updateDisp();

            var barShown = false;
            function tick() {
                timerData.remain--;
                updateDisp();

                if (timerData.remain <= countdownSec && timerData.remain > 0) {
                    if (!barShown) {
                        var n = getNext();
                        if (n) {
                            barShown = true;
                            cdBar._nextUrl = n;
                            cdEpInfo.textContent = getNextEpInfo(n);
                            cdBar.style.display = 'flex';
                            cdRunning = true;
                        }
                    }
                    if (barShown) cdCount.textContent = 'startet in ' + timerData.remain + 's';
                }

                if (timerData.remain <= 0) {
                    timerData._stop();
                    cdBar.style.display = 'none';
                    cdRunning = false;
                    if (cdBar._nextUrl) {
                        var cur = getCurrent();
                        if (cur) markWatched(cur.s, cur.e);
                        switchEpisode(cdBar._nextUrl, true);
                    }
                    cdBar._nextUrl = null;
                }
            }

            function updateDisp() {
                if (!timerData) return;
                var r = timerData.remain;
                var m = Math.floor(r / 60);
                var s = r % 60;
                timerDisp.textContent = (timerData.paused ? '⏸ ' : '⏱ ') + m + ':' + (s < 10 ? '0' : '') + s;
            }
        }

        function stopTimer() { if (timerData) timerData._stop(); }

        // ═══ NAVIGATION ═══════════════════════════════════════
        function getSlug() {
            var m = location.pathname.match(/\/serie\/([^/]+)/i);
            return m ? m[1] : null;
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
            if (!vLen || !timerData || !timerData.videoSynced || cdRunning || ended) return;
            var c = getCuts();
            var rem = Math.round(vLen - vPos - c.outro);
            if (rem < 1) rem = 1;
            if (Math.abs(timerData.remain - rem) > 3) timerData.remain = rem;
        }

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
            'var cuts={i:0,o:0};',
            'function send(m){window.top.postMessage(P+"$"+m,"*");}',
            'send("url");',
            'window.addEventListener("message",function(e){',
                'if(typeof e.data!=="string")return;',
                'var a=e.data.split("$");',
                'if(a[0]!==P)return;',
                'if(a[1]==="navigate"&&a[2]){window.location.href=a[2];return;}',
                'if(a[1]==="cuts"){cuts.i=parseFloat(a[2])||0;cuts.o=parseFloat(a[3])||0;}',
                'if(a[1]==="sleep"){try{jwplayer().pause(true);}catch(_){}var sv=getV();if(sv){try{sv.pause();}catch(_){}}}',
            '});',
            'var lastDur=0;',
            'function getV(){try{return document.querySelector("video");}catch(_){return null;}}',
            'function sendDur(){var v=getV();if(v&&v.duration&&isFinite(v.duration)&&Math.abs(v.duration-lastDur)>0.5){lastDur=v.duration;send("dur$"+Math.round(v.duration));}}',
            'function onVPlay(){var v=getV();if(!v)return;if(cuts.i>0&&v.currentTime<cuts.i&&!v.__mfxSkip){v.__mfxSkip=true;try{v.currentTime=cuts.i;}catch(_){}}}',
            'function sendPos(){var v=getV();if(v&&v.currentTime)send("pos$"+Math.round(v.currentTime));}',
            'function hookV(){var v=getV();if(!v)return false;if(v.__mfx)return true;v.__mfx=true;',
                'v.addEventListener("durationchange",sendDur);',
                'v.addEventListener("loadedmetadata",sendDur);',
                'v.addEventListener("play",onVPlay);',
                'v.addEventListener("seeked",sendPos);',
                'v.addEventListener("seeking",sendPos);',
                'v.addEventListener("waiting",function(){send("pause");});',
                'v.addEventListener("playing",function(){send("resume");});',
                'sendDur();',
                'setInterval(function(){if(v.duration)sendDur();sendPos();},5000);',
                'return true;}',
            'var hvT=0;var hv=setInterval(function(){hvT++;if(hookV()||hvT>20)clearInterval(hv);},1000);',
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
