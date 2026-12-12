'use strict';
(function () {
  var ROUND_LEN = 10, FAST_MS = 4000, LS = 'nn_save_v1';
  var $ = function (s) { return document.querySelector(s); };
  var rnd = function (a, b) { return a + Math.floor(Math.random() * (b - a + 1)); };
  var pick = function (a) { return a[Math.floor(Math.random() * a.length)]; };
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function weekKey(d) { d = d || new Date(); var x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x.getFullYear() + '-' + pad2(x.getMonth() + 1) + '-' + pad2(x.getDate()); }
  function rid() { return (Date.now().toString(36) + Math.random().toString(36).slice(2, 8)).slice(0, 16); }
  function gbp(c) { return '£' + (c / rate()).toFixed(2); }
  function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }

  // ---------- save + server state ----------
  function freshSave() { return { v: 1, tag: 'Lij', muted: false, events: [], crowns: 0, xp: 0, bestStreak: 0, chests: 0, focus: 'mixed', fracFocus: 'mixed' }; }
  function load() { try { var s = JSON.parse(localStorage.getItem(LS)); if (s && s.v === 1) return Object.assign(freshSave(), s); } catch (e) {} return freshSave(); }
  var save = load();
  function persist() { try { localStorage.setItem(LS, JSON.stringify(save)); } catch (e) {} }
  var server = { week_starting: null, week_coins_earned: 0, current_unpaid_coins: 0, weekly_coin_cap: 500, coins_per_gbp: 100, skills: { fractions: { level: 1, correct: 0, attempts: 0 } }, tricky_facts: [], fast_facts: [], synced_session_ids: [] };
  var SKILLS = [['subitising', 'Dot spotting'], ['bonds_10', 'Bonds to 10'], ['bonds_20', 'Bonds to 20'], ['bonds_100', 'Bonds to 100'], ['bridging_10', 'Bridging 10'], ['doubles_near_doubles', 'Doubles'], ['times_tables', 'Times tables'], ['fractions', 'Fractions']];
  var MODE_LABELS = { bus: 'Battle Bus Drop', storm: 'Storm Surge', loot: 'Loot Chest Vault', shield: 'Shield Slicer', boss: 'Boss Battle' };
  function cap() { var c = Number(server.weekly_coin_cap); return c > 0 ? c : 500; }
  function rate() { var r = Number(server.coins_per_gbp); return r > 0 ? r : 100; }
  function syncedSet() { return new Set(server.synced_session_ids || []); }
  function unsynced() { var s = syncedSet(); return save.events.filter(function (e) { return !s.has(e.id); }); }
  function weekCoins() { var wk = weekKey(); var base = server.week_starting === wk ? (server.week_coins_earned || 0) : 0; var loc = unsynced().filter(function (e) { return e.week === wk; }).reduce(function (t, e) { return t + e.coins; }, 0); return Math.min(cap(), base + loc); }
  function unpaid() { return (server.current_unpaid_coins || 0) + unsynced().reduce(function (t, e) { return t + e.coins; }, 0); }
  function remaining() { return Math.max(0, cap() - weekCoins()); }
  function level(skill) { var s = server.skills && server.skills[skill]; return (s && s.level) || 1; }
  function prune() { var s = syncedSet(); var cut = Date.now() - 56 * 864e5; save.events = save.events.filter(function (e) { return !s.has(e.id) || Date.parse(e.ts) > cut; }); }
  function loadServer() {
    return fetch('state.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { if (j && typeof j === 'object') server = Object.assign(server, j); prune(); persist(); }).catch(function () {}).then(function () { renderHUD(); if (!round) renderLobby(); });
  }

  // ---------- sound ----------
  var actx = null;
  function tone(f, dur, type, vol, delay) {
    if (save.muted) return;
    try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume();
      var t = actx.currentTime + (delay || 0), o = actx.createOscillator(), g = actx.createGain();
      o.type = type || 'square'; o.frequency.setValueAtTime(f, t); g.gain.setValueAtTime(vol || 0.05, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + dur + 0.03); } catch (e) {}
  }
  var sfx = {
    tap: function () { tone(660, 0.05, 'square', 0.025); },
    good: function () { tone(880, 0.08, 'square', 0.05); tone(1320, 0.12, 'square', 0.05, 0.08); },
    coin: function () { tone(1568, 0.06, 'triangle', 0.07); tone(2093, 0.12, 'triangle', 0.07, 0.06); },
    soft: function () { tone(392, 0.12, 'sine', 0.06); tone(330, 0.16, 'sine', 0.05, 0.1); },
    win: function () { [523, 659, 784, 1047, 1319].forEach(function (f, i) { tone(f, 0.2, 'square', 0.05, i * 0.12); }); },
    chest: function () { [784, 988, 1175, 1568].forEach(function (f, i) { tone(f, 0.1, 'triangle', 0.07, i * 0.07); }); },
    zap: function () { tone(220, 0.08, 'sawtooth', 0.04); tone(660, 0.1, 'square', 0.04, 0.05); }
  };

  // ---------- visuals (inline SVG) ----------
  function tenFrame(n, extra, ghost) {
    var s = '<svg class="tf" viewBox="0 0 210 88" role="img" aria-label="ten frame with ' + n + ' dots">';
    for (var i = 0; i < 10; i++) { var x = 4 + (i % 5) * 41, y = 4 + Math.floor(i / 5) * 41;
      s += '<rect x="' + x + '" y="' + y + '" width="38" height="38" rx="7" class="cell"/>';
      if (i < n) s += '<circle cx="' + (x + 19) + '" cy="' + (y + 19) + '" r="13" class="dot"/>';
      else if (i < n + (extra || 0)) s += '<circle cx="' + (x + 19) + '" cy="' + (y + 19) + '" r="13" class="dot ' + (ghost ? 'ghost' : 'gold') + '"/>'; }
    return s + '</svg>';
  }
  var DICE = { 1: [[50, 50]], 2: [[28, 28], [72, 72]], 3: [[25, 25], [50, 50], [75, 75]], 4: [[28, 28], [72, 28], [28, 72], [72, 72]], 5: [[26, 26], [74, 26], [50, 50], [26, 74], [74, 74]], 6: [[30, 22], [70, 22], [30, 50], [70, 50], [30, 78], [70, 78]] };
  function dice(n) { var s = '<svg class="dice" viewBox="0 0 100 100" role="img" aria-label="dice pattern"><rect x="2" y="2" width="96" height="96" rx="18"/>'; DICE[n].forEach(function (p) { s += '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="9"/>'; }); return s + '</svg>'; }
  function hopLine(a, steps, showEnd, pointsOnly) {
    var pts = [a]; steps.forEach(function (st) { pts.push(pts[pts.length - 1] + st); });
    var min = a, max = pts[pts.length - 1], W = pointsOnly ? 440 : 340, P = 24, sc = (W - 2 * P) / Math.max(1, max - min);
    var s = '<svg class="hop" viewBox="0 0 ' + W + ' 120" role="img" aria-label="number line jumps"><line x1="' + (P - 12) + '" y1="88" x2="' + (W - P + 12) + '" y2="88" class="axis"/>';
    if (!pointsOnly) for (var v = min; v <= max; v++) { var xx = P + (v - min) * sc; s += '<line x1="' + xx + '" y1="82" x2="' + xx + '" y2="94" class="tick' + (v % 10 === 0 ? ' ten' : '') + '"/>'; }
    pts.forEach(function (v, i) { var x = P + (v - min) * sc; var lab = (i === pts.length - 1 && !showEnd) ? '?' : v; if (pointsOnly) s += '<line x1="' + x + '" y1="82" x2="' + x + '" y2="94" class="tick' + (v % 10 === 0 ? ' ten' : '') + '"/>'; s += '<text x="' + x + '" y="112" class="lbl' + (v % 10 === 0 ? ' ten' : '') + '"' + (pointsOnly && pts.length > 8 ? ' style="font-size:10px"' : '') + '>' + lab + '</text>'; });
    for (var k = 0; k < steps.length; k++) { var x1 = P + (pts[k] - min) * sc, x2 = P + (pts[k + 1] - min) * sc, mx = (x1 + x2) / 2, h = Math.min(30, 10 + (x2 - x1) * 0.35), c = 'a' + (pointsOnly ? k % 3 : Math.min(k, 2));
      s += '<path d="M' + x1 + ' 86 Q' + mx + ' ' + (86 - h * 2) + ' ' + x2 + ' 86" class="arc ' + c + '" style="animation-delay:' + (k * (pointsOnly ? 0.15 : 0.6)) + 's"/>';
      s += '<text x="' + mx + '" y="' + (80 - h) + '" class="hoplbl ' + c + '"' + (pointsOnly && steps.length > 8 ? ' style="font-size:11px"' : '') + '>+' + steps[k] + '</text>'; }
    return s + '</svg>';
  }
  function blocks(n, delta) {
    var total = n + Math.max(0, delta), cw = Math.min(28, 400 / total), w = total * cw + 10;
    var s = '<svg class="blocks" viewBox="0 0 ' + w + ' 72" role="img" aria-label="double blocks">';
    for (var r = 0; r < 2; r++) for (var i = 0; i < total; i++) { var cls = 'blk' + (r ? ' r2' : '');
      if (i >= n) { if (r === 1 && delta > 0) cls += ' gold'; else continue; }
      if (r === 1 && delta < 0 && i === n - 1) cls += ' minus';
      s += '<rect x="' + (5 + i * cw) + '" y="' + (5 + r * 33) + '" width="' + (cw - 3) + '" height="28" rx="5" class="' + cls + '"/>'; }
    return s + '</svg>';
  }
  function arrayDots(rows, cols) {
    var cell = Math.min(26, 340 / cols, 220 / rows), w = cols * cell + 8, h = rows * cell + 8, s = '<svg class="arr" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="' + rows + ' groups of ' + cols + '">';
    for (var r = 0; r < rows; r++) { s += '<rect x="2" y="' + (4 + r * cell - 1) + '" width="' + (w - 4) + '" height="' + (cell - 2) + '" rx="' + (cell / 2.5) + '"/>'; for (var c = 0; c < cols; c++) s += '<circle cx="' + (4 + c * cell + cell / 2) + '" cy="' + (4 + r * cell + cell / 2 - 2) + '" r="' + (cell * 0.3) + '"/>'; }
    return s + '</svg>';
  }
  function rods(on, need) {
    var s = '<svg class="rods" viewBox="0 0 312 110" role="img" aria-label="ten rods of ten">';
    for (var i = 0; i < 10; i++) s += '<rect x="' + (6 + i * 30.5) + '" y="6" width="24" height="98" rx="6" class="rod' + (i < on ? ' on' : (i < on + need ? ' need' : '')) + '"/>';
    return s + '</svg>';
  }
  function shieldBar(den, styleAt, labelAt, aria) {
    var gap = 4, H = 78, W = Math.max(260, Math.min(460, 24 + den * 44)), inner = W - 20, bw = (inner - gap * (den - 1)) / den, fs = bw < 34 ? 12 : bw < 46 ? 15 : 18;
    var s = '<svg class="shieldbar" viewBox="0 0 ' + W.toFixed(1) + ' ' + H + '" role="img" aria-label="' + esc(aria) + '"><rect x="2" y="2" width="' + (W - 4).toFixed(1) + '" height="62" rx="14" class="casing"/>';
    for (var i = 0; i < den; i++) {
      var x = 10 + i * (bw + gap), cls = styleAt(i);
      s += '<rect x="' + x.toFixed(2) + '" y="10" width="' + Math.max(1, bw).toFixed(2) + '" height="46" rx="7" class="seg ' + cls + '"/>';
      if (labelAt) {
        var lab = labelAt(i, cls);
        if (lab !== '' && lab != null) {
          var light = cls === 'empty' || cls === 'need' || cls === 'drain';
          s += '<text x="' + (x + bw / 2).toFixed(2) + '" y="33" class="seglbl' + (light ? ' light' : '') + '" dominant-baseline="middle" style="font-size:' + fs + 'px">' + lab + '</text>';
        }
      }
    }
    return s + '</svg>';
  }
  function equivBars(n1, d1, n2, d2) {
    var W = 440, gap = 4, barH = 42;
    function row(n, d, y, cls) {
      var inner = W - 20, bw = (inner - gap * (d - 1)) / d, s = '<rect x="2" y="' + (y - 6) + '" width="' + (W - 4) + '" height="' + (barH + 12) + '" rx="14" class="casing"/>';
      for (var i = 0; i < d; i++) {
        var x = 10 + i * (bw + gap);
        s += '<rect x="' + x.toFixed(2) + '" y="' + y + '" width="' + Math.max(1, bw).toFixed(2) + '" height="' + barH + '" rx="6" class="seg ' + (i < n ? cls : 'empty') + '"/>';
      }
      return s;
    }
    return '<svg class="shieldbar equiv" viewBox="0 0 ' + W + ' 184" role="img" aria-label="' + esc(n1 + ' out of ' + d1 + ' lines up with ' + n2 + ' out of ' + d2) + '">' +
      row(n1, d1, 14, 'on') + '<text x="' + (W / 2) + '" y="78" class="eqlbl">' + n1 + '/' + d1 + '</text>' +
      row(n2, d2, 100, 'gold') + '<text x="' + (W / 2) + '" y="168" class="eqlbl">' + n2 + '/' + d2 + '</text></svg>';
  }
  function shieldSlice(num, den) {
    var cx = 80, cy = 78, r = 62, s = '<svg class="slice" viewBox="0 0 160 160" role="img" aria-label="' + esc('shield split into ' + den + ' equal slices, ' + num + ' charged') + '">';
    for (var i = 0; i < den; i++) {
      var a0 = -Math.PI / 2 + (i / den) * 2 * Math.PI, a1 = -Math.PI / 2 + ((i + 1) / den) * 2 * Math.PI, large = (a1 - a0) > Math.PI + 1e-6 ? 1 : 0;
      var x0 = (cx + r * Math.cos(a0)).toFixed(2), y0 = (cy + r * Math.sin(a0)).toFixed(2), x1 = (cx + r * Math.cos(a1)).toFixed(2), y1 = (cy + r * Math.sin(a1)).toFixed(2);
      s += '<path d="M' + cx + ' ' + cy + ' L' + x0 + ' ' + y0 + ' A' + r + ' ' + r + ' 0 ' + large + ' 1 ' + x1 + ' ' + y1 + ' Z" class="wedge ' + (i < num ? 'on' : 'off') + '"/>';
    }
    return s + '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" class="rim"/><circle cx="' + cx + '" cy="' + cy + '" r="9" fill="#ffd23f" stroke="#1b0b3a" stroke-width="2"/></svg>';
  }
  var BOSS = '<svg viewBox="0 0 120 100" role="img" aria-label="cartoon Storm Boss cloud"><path d="M28 70c-14 0-22-9-22-20s9-20 21-19c3-13 15-22 29-22 13 0 24 8 28 20 2-1 5-1 7-1 13 0 23 10 23 22s-10 20-23 20z" fill="#7b2cff" stroke="#ff4fd8" stroke-width="4"/><circle cx="46" cy="44" r="9" fill="#fff"/><circle cx="76" cy="44" r="9" fill="#fff"/><circle cx="48" cy="46" r="4.5" fill="#1b0b3a"/><circle cx="74" cy="46" r="4.5" fill="#1b0b3a"/><path d="M36 32l16 6M86 32l-16 6" stroke="#1b0b3a" stroke-width="4" stroke-linecap="round"/><path d="M50 60q11 6 22 0" stroke="#1b0b3a" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M52 72l-8 14h8l-6 12 16-18h-8l6-8z" fill="#ffd23f"/></svg>';

  // ---------- question makers ----------
  function Q(o) { return o; }
  function mkSub(n) {
    var frames = n > 10 ? tenFrame(10) + tenFrame(n - 10) : (n <= 6 && Math.random() < 0.4 ? dice(n) : tenFrame(n));
    return Q({ key: 'sub:' + n, skill: 'subitising', flash: frames, text: 'How many?', sub: 'Quick! Spot the groups, no counting one by one.', answer: n,
      trick: function (rv) { var line = n > 10 ? 'A full frame is <b>10</b>, plus ' + (n - 10) + ' more' : n > 5 ? 'Top row is <b>5</b>, plus ' + (n - 5) + ' more' : (n === 5 ? 'One full row is <b>5</b>' : (5 - n) + ' gaps in a row of 5'); return '<div class="frames">' + (n > 10 ? tenFrame(10) + tenFrame(n - 10) : tenFrame(n)) + '</div><p>Ninja eyes see <b>groups</b>! ' + line + (rv ? ' = <b>' + n + '</b>' : '') + '</p>'; } });
  }
  function mkB10(a) { return Q({ key: 'b10:' + a, skill: 'bonds_10', text: a + ' + <span class="q">?</span> = 10', answer: 10 - a, sub: 'Number bond to 10',
    trick: function (rv) { return '<div class="frames">' + tenFrame(a, 10 - a, !rv) + '</div><p>' + a + ' dots need <b>' + (rv ? 10 - a : '?') + '</b> more to fill the frame.</p><p class="small">Ninja pairs: 1+9 · 2+8 · 3+7 · 4+6 · 5+5</p>'; } }); }
  function mkB20(a) { return Q({ key: 'b20:' + a, skill: 'bonds_20', text: a + ' + <span class="q">?</span> = 20', answer: 20 - a, sub: 'Number bond to 20',
    trick: function (rv) { var f = a <= 10 ? tenFrame(a, 10 - a, !rv) + tenFrame(0, 10, !rv) : tenFrame(10) + tenFrame(a - 10, 20 - a, !rv);
      var t = a <= 10 ? a + ' + ' + (10 - a) + ' fills the first 10, then <b>10</b> more fills the second' : 'First frame is full. ' + (a - 10) + ' needs ' + (20 - a) + ' to fill the second (like ' + (a - 10) + ' + ' + (20 - a) + ' = 10)';
      return '<div class="frames">' + f + '</div><p>' + t + (rv ? ': <b>' + (20 - a) + '</b>' : '') + '</p>'; } }); }
  function mkB100(a) { var need = 100 - a; return Q({ key: 'b100:' + a, skill: 'bonds_100', text: a + ' + <span class="q">?</span> = 100', answer: need, sub: 'Number bond to 100',
    trick: function (rv) { if (a % 10 === 0) return rods(a / 10, need / 10) + '<p>' + (a / 10) + ' tens + <b>' + (rv ? need / 10 : '?') + ' tens</b> = 10 tens. Same as ' + (a / 10) + ' + ' + (need / 10) + ' = 10!</p>';
      var up = 10 - (a % 10), nt = a + up; return hopLine(a, [up, 100 - nt], true, true) + '<p>Hop to the next ten: ' + a + ' + ' + up + ' = ' + nt + ', then ' + nt + ' + ' + (100 - nt) + ' = 100. So ' + up + ' + ' + (100 - nt) + ' = <b>' + (rv ? need : '?') + '</b></p>'; } }); }
  function mkBr(a, b) { var c = 10 - (a % 10), d = b - c, nt = a + c; return Q({ key: 'br:' + a + '+' + b, skill: 'bridging_10', text: a + ' + ' + b, answer: a + b, sub: 'Bridge through 10!',
    trick: function (rv) { return hopLine(a, [c, d], rv) + '<p>Split ' + b + ' into <b>' + c + '</b> and <b>' + d + '</b>.</p><p>' + a + ' + ' + c + ' = ' + nt + ' (jump to the ten!) then ' + nt + ' + ' + d + ' = <b>' + (rv ? a + b : '?') + '</b></p>'; } }); }
  function mkDb(n) { return Q({ key: 'db:' + n, skill: 'doubles_near_doubles', text: n + ' + ' + n, answer: 2 * n, sub: 'Double it!',
    trick: function (rv) { return blocks(n, 0) + '<p>Two matching towers of ' + n + '. Double ' + n + ' = <b>' + (rv ? 2 * n : '?') + '</b></p>' + (n > 5 ? '<p class="small">Tip: double ' + n + ' = double ' + (n - 5) + ' + 10</p>' : ''); } }); }
  function mkNd(s) { var flip = Math.random() < 0.5; return Q({ key: 'nd:' + s, skill: 'doubles_near_doubles', text: flip ? (s + 1) + ' + ' + s : s + ' + ' + (s + 1), answer: 2 * s + 1, sub: 'Near double!',
    trick: function (rv) { return blocks(s, 1) + '<p>Double ' + s + ' = ' + (2 * s) + ', plus the gold <b>1</b> extra = <b>' + (rv ? 2 * s + 1 : '?') + '</b></p><p class="small">Or: double ' + (s + 1) + ' = ' + (2 * s + 2) + ', take 1 away.</p>'; } }); }
  var TT_TIP = { 2: 'Times 2 is just doubling!', 5: 'Times 5 is half of times 10.', 10: 'Times 10: the digits slide one place left (add a zero).', 3: 'Times 3 = double it, then add one more group.', 4: 'Times 4 = double, then double again!', 8: 'Times 8 = double, double, double!', 6: 'Times 6 = times 5 plus one more group.', 7: 'Times 7 = times 5 plus times 2.', 9: 'Times 9 = times 10, take away one group.' };
  function mkTt(a, t) { return Q({ key: 'tt:' + a + 'x' + t, skill: 'times_tables', text: a + ' × ' + t, answer: a * t, sub: 'Times tables',
    trick: function (rv) { var steps = []; for (var i = 0; i < a; i++) steps.push(t);
      return (a * t <= 72 ? arrayDots(a, t) : '') + (a > 0 ? hopLine(0, steps, rv, true) : '') + '<p>' + a + ' groups of ' + t + '. Skip count in ' + t + 's' + (rv ? ' to <b>' + a * t + '</b>' : '') + '.</p><p class="small">' + (TT_TIP[t] || '') + '</p>'; } }); }

  // ---------- fractions (UK Year 3/4) ----------
  function fracHtml(n, d) { return '<span class="frac" role="img" aria-label="' + n + ' out of ' + d + '"><b>' + n + '</b><i></i><b>' + d + '</b></span>'; }
  function fracAsk(d) { return '<span class="frac ask" role="img" aria-label="how many out of ' + d + '"><b class="q">?</b><i></i><b>' + d + '</b></span>'; }
  function fracChoices(correctN, correctD, ban) {
    var correct = correctN + '/' + correctD, dist = [], seen = {};
    seen[correct] = 1;
    function banned(cn, cd) { for (var i = 0; i < ban.length; i++) if (cn * ban[i][1] === cd * ban[i][0]) return true; return false; }
    var cand = [[correctD - correctN, correctD], [1, correctD], [correctN + 1, correctD], [correctN, correctD + 1], [Math.max(1, correctN - 1), correctD], [1, 2], [1, 3], [2, 3], [1, 4], [3, 4], [2, 4], [1, 5], [2, 5], [3, 5], [4, 5], [1, 6], [5, 6], [2, 6], [4, 6], [1, 8], [3, 8], [5, 8], [7, 8], [2, 8], [6, 8], [1, 10], [3, 10], [7, 10], [9, 10], [4, 10], [5, 10]];
    for (var i = 0; i < cand.length && dist.length < 3; i++) {
      var cn = cand[i][0], cd = cand[i][1];
      if (cn < 1 || cd < 2 || cn >= cd || cd > 12) continue;
      var s = cn + '/' + cd;
      if (seen[s] || banned(cn, cd)) continue;
      seen[s] = 1; dist.push(s);
    }
    var pad = 2;
    while (dist.length < 3 && pad <= 12) {
      var s2 = '1/' + pad;
      if (!seen[s2] && !banned(1, pad)) { seen[s2] = 1; dist.push(s2); }
      pad++;
    }
    return shuffle([correct].concat(dist));
  }
  var OF_UNIT = [[1, 2, [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 24, 30]], [1, 3, [3, 6, 9, 12, 15, 18, 21, 24, 30]], [1, 4, [4, 8, 12, 16, 20, 24, 28, 32, 40]], [1, 5, [5, 10, 15, 20, 25, 30, 35, 40, 45, 50]], [1, 10, [10, 20, 30, 40, 50, 60]]];
  var OF_NON = [[2, 3, [6, 9, 12, 15, 18, 21, 24]], [3, 4, [8, 12, 16, 20, 24]], [2, 4, [8, 12, 16, 20, 24]], [2, 5, [10, 15, 20, 25, 30]], [3, 5, [10, 15, 20, 25]], [4, 5, [10, 15, 20]], [3, 10, [10, 20, 30]], [7, 10, [10, 20]], [9, 10, [10, 20]], [2, 10, [10, 20, 30, 40]]];
  var OF_L2 = [[1, 6, [6, 12, 18, 24, 30, 36]], [1, 8, [8, 16, 24, 32, 40]], [5, 6, [6, 12, 18, 24]], [2, 6, [6, 12, 18, 24, 30]], [4, 6, [6, 12, 18, 24]], [3, 6, [6, 12, 18, 24, 30]], [3, 8, [8, 16, 24, 32]], [5, 8, [8, 16, 24, 40]], [6, 8, [8, 16, 24]], [7, 8, [8, 16, 24]], [4, 8, [8, 16, 24, 32]], [2, 8, [8, 16, 24, 32, 40]], [3, 4, [28, 32, 36]], [4, 5, [25, 30, 35]], [7, 10, [30, 40, 50]], [9, 10, [30, 40]]];
  var VIS_FR = [[1, 2], [1, 3], [2, 3], [1, 4], [2, 4], [3, 4], [1, 5], [2, 5], [3, 5], [4, 5], [1, 6], [2, 6], [4, 6], [5, 6], [1, 8], [2, 8], [3, 8], [5, 8], [6, 8], [7, 8], [1, 10], [3, 10], [5, 10], [7, 10], [9, 10]];
  var EQ_PAIRS = [[2, 4, 1, 2], [3, 6, 1, 2], [4, 8, 1, 2], [5, 10, 1, 2], [2, 6, 1, 3], [4, 6, 2, 3], [2, 8, 1, 4], [6, 8, 3, 4], [2, 10, 1, 5], [4, 10, 2, 5], [6, 10, 3, 5], [8, 10, 4, 5], [4, 8, 2, 4], [3, 6, 2, 4]];
  function mkOf(n, d, amount) {
    var share = amount / d, ans = share * n;
    return Q({ key: 'fr:of:' + n + '/' + d + ':' + amount, skill: 'fractions', kind: 'of', frac: true, answer: ans, plain: n + '/' + d + ' of ' + amount,
      text: fracHtml(n, d) + '<span class="of">of</span><span class="amt">' + amount + '</span>',
      sub: n === 1 ? 'How many are in one equal slice?' : 'Take ' + n + ' of the ' + d + ' equal slices.',
      trick: function (rv) {
        return shieldBar(d, function (i) { return i < n ? 'gold' : 'on'; }, function () { return String(share); }, amount + ' split into ' + d + ' slices of ' + share + ', ' + n + ' highlighted') +
          '<p>Split <b>' + amount + '</b> into <b>' + d + '</b> equal shield slices.</p>' +
          '<p>' + amount + ' ÷ ' + d + ' = <b>' + share + '</b> in each slice.</p>' +
          '<p>Take <b>' + n + '</b> ' + (n === 1 ? 'slice' : 'slices') + ': ' + n + ' × ' + share + ' = <b>' + (rv ? ans : '?') + '</b></p>' +
          '<p class="small">Gold slices are the ones you take. Every slice is the same size.</p>';
      } });
  }
  function mkBond(n, d) {
    var ans = d - n;
    return Q({ key: 'fr:bond:' + n + '/' + d, skill: 'fractions', kind: 'bond', frac: true, answer: ans, plain: n + '/' + d + ' + ?/' + d + ' = 1',
      text: fracHtml(n, d) + '<span class="op">+</span>' + fracAsk(d) + '<span class="op">=</span><span class="whole">1</span>',
      sub: 'What numerator charges the rest of the shield?',
      trick: function (rv) {
        return shieldBar(d, function (i) { return i < n ? 'on' : (rv ? 'gold' : 'need'); }, null, n + ' of ' + d + ' charged, ' + ans + ' still needed') +
          '<p><b>' + n + '</b> of <b>' + d + '</b> slices are charged. A whole shield is <b>' + d + '/' + d + '</b>.</p>' +
          '<p>' + n + ' + <b>' + (rv ? ans : '?') + '</b> = ' + d + '. The missing numerator is <b>' + (rv ? ans : '?') + '</b>.</p>' +
          '<p class="small">Dashed slices are the gap. Count them to make 1 whole.</p>';
      } });
  }
  function mkAdd(a, b, d) {
    var ans = a + b;
    return Q({ key: 'fr:add:' + a + '/' + d + '+' + b + '/' + d, skill: 'fractions', kind: 'add', frac: true, answer: ans, plain: a + '/' + d + ' + ' + b + '/' + d + ' = ?/' + d,
      text: fracHtml(a, d) + '<span class="op">+</span>' + fracHtml(b, d) + '<span class="op">=</span>' + fracAsk(d),
      sub: 'Same denominator. Add the numerators.',
      trick: function (rv) {
        return shieldBar(d, function (i) { return i < a ? 'on' : (i < a + b ? 'gold' : 'empty'); }, null, a + ' slices plus ' + b + ' slices') +
          '<p>Cyan is <b>' + a + '/' + d + '</b>. Gold adds <b>' + b + '/' + d + '</b>.</p>' +
          '<p>The denominator stays <b>' + d + '</b>. ' + a + ' + ' + b + ' = <b>' + (rv ? ans : '?') + '</b>.</p>' +
          '<p class="small">Count every charged slice. That total is the numerator.</p>';
      } });
  }
  function mkFracSub(a, b, d) {
    var ans = a - b;
    return Q({ key: 'fr:sub:' + a + '/' + d + '-' + b + '/' + d, skill: 'fractions', kind: 'sub', frac: true, answer: ans, plain: a + '/' + d + ' − ' + b + '/' + d + ' = ?/' + d,
      text: fracHtml(a, d) + '<span class="op">−</span>' + fracHtml(b, d) + '<span class="op">=</span>' + fracAsk(d),
      sub: 'Same denominator. Take slices away.',
      trick: function (rv) {
        return shieldBar(d, function (i) { return i < ans ? 'on' : (i < a ? 'drain' : 'empty'); }, null, a + ' charged, drain ' + b + ', ' + ans + ' left') +
          '<p>Start with <b>' + a + '</b> charged slices, then drain <b>' + b + '</b> (the dashed ones).</p>' +
          '<p>The denominator stays <b>' + d + '</b>. ' + a + ' − ' + b + ' = <b>' + (rv ? ans : '?') + '</b>.</p>' +
          '<p class="small">Cyan slices stay. Count those.</p>';
      } });
  }
  function mkVis(n, d) {
    var ans = n + '/' + d;
    return Q({ key: 'fr:vis:' + ans, skill: 'fractions', kind: 'vis', frac: true, answer: ans, answerHtml: fracHtml(n, d), plain: 'What fraction is ' + ans + '?',
      visual: shieldSlice(n, d), choices: fracChoices(n, d, [[n, d]]),
      text: '<span class="prompt">What fraction is charged?</span>',
      sub: 'Count the cyan slices. The bottom number is how many equal slices there are.',
      trick: function (rv) {
        return shieldBar(d, function (i) { return i < n ? 'on' : 'empty'; }, null, n + ' of ' + d + ' slices charged') +
          '<p>The shield is split into <b>' + d + '</b> equal slices. <b>' + n + '</b> ' + (n === 1 ? 'is' : 'are') + ' charged.</p>' +
          '<p>Denominator = equal slices. Numerator = charged slices. That is <b>' + (rv ? ans : '?/' + d) + '</b>.</p>';
      } });
  }
  function mkEq(n1, d1, n2, d2) {
    var ans = n2 + '/' + d2;
    return Q({ key: 'fr:eq:' + n1 + '/' + d1 + '=' + ans, skill: 'fractions', kind: 'eq', frac: true, answer: ans, answerHtml: fracHtml(n2, d2), plain: 'Which matches ' + n1 + '/' + d1 + '?',
      visual: shieldBar(d1, function (i) { return i < n1 ? 'on' : 'empty'; }, null, n1 + ' of ' + d1 + ' charged'),
      choices: fracChoices(n2, d2, [[n1, d1]]),
      text: '<span class="prompt">Which matches</span>' + fracHtml(n1, d1) + '<span class="prompt">?</span>',
      sub: 'Tap the fraction that charges the same amount of shield.',
      trick: function (rv) {
        return equivBars(n1, d1, n2, d2) +
          '<p>Top shield: <b>' + n1 + '/' + d1 + '</b>. Bottom shield: <b>' + (rv ? ans : 'the match') + '</b>.</p>' +
          '<p>The charged parts line up, so <b>' + n1 + '/' + d1 + ' = ' + (rv ? ans : '?') + '</b>.</p>' +
          '<p class="small">Same length of colour means the fractions are equal.</p>';
      } });
  }

  function parseKey(k) {
    var m;
    if ((m = /^sub:(\d+)$/.exec(k)) && +m[1] >= 1 && +m[1] <= 20) return mkSub(+m[1]);
    if ((m = /^b10:(\d)$/.exec(k)) && +m[1] >= 1) return mkB10(+m[1]);
    if ((m = /^b20:(\d+)$/.exec(k)) && +m[1] >= 1 && +m[1] <= 19) return mkB20(+m[1]);
    if ((m = /^b100:(\d+)$/.exec(k)) && +m[1] > 0 && +m[1] < 100 && +m[1] % 5 === 0) return mkB100(+m[1]);
    if ((m = /^br:(\d+)\+(\d)$/.exec(k)) && (+m[1] % 10) + +m[2] > 10) return mkBr(+m[1], +m[2]);
    if ((m = /^db:(\d+)$/.exec(k)) && +m[1] <= 20) return mkDb(+m[1]);
    if ((m = /^nd:(\d+)$/.exec(k)) && +m[1] <= 20) return mkNd(+m[1]);
    if ((m = /^tt:(\d+)x(\d+)$/.exec(k)) && +m[1] <= 12 && +m[2] <= 12) return mkTt(+m[1], +m[2]);
    if ((m = /^fr:of:(\d+)\/(\d+):(\d+)$/.exec(k))) { var n = +m[1], d = +m[2], amt = +m[3]; if (d >= 2 && d <= 12 && n >= 1 && n < d && amt >= d && amt <= 80 && amt % d === 0) return mkOf(n, d, amt); }
    if ((m = /^fr:bond:(\d+)\/(\d+)$/.exec(k))) { var bn = +m[1], bd = +m[2]; if (bd >= 2 && bd <= 12 && bn >= 1 && bn < bd) return mkBond(bn, bd); }
    if ((m = /^fr:add:(\d+)\/(\d+)\+(\d+)\/(\d+)$/.exec(k))) { var a1 = +m[1], d1 = +m[2], a2 = +m[3], d2 = +m[4]; if (d1 === d2 && d1 >= 2 && d1 <= 12 && a1 >= 1 && a2 >= 1 && a1 < d1 && a2 < d1 && a1 + a2 <= d1) return mkAdd(a1, a2, d1); }
    if ((m = /^fr:sub:(\d+)\/(\d+)-(\d+)\/(\d+)$/.exec(k))) { var s1 = +m[1], sd = +m[2], s2 = +m[3], sd2 = +m[4]; if (sd === sd2 && sd >= 2 && sd <= 12 && s1 >= 2 && s1 <= sd && s2 >= 1 && s2 < s1) return mkFracSub(s1, s2, sd); }
    if ((m = /^fr:vis:(\d+)\/(\d+)$/.exec(k))) { var vn = +m[1], vd = +m[2]; if (vd >= 2 && vd <= 10 && vn >= 1 && vn < vd) return mkVis(vn, vd); }
    if ((m = /^fr:eq:(\d+)\/(\d+)=(\d+)\/(\d+)$/.exec(k))) { var e1 = +m[1], ed1 = +m[2], e2 = +m[3], ed2 = +m[4]; if (ed1 >= 2 && ed2 >= 2 && ed1 <= 10 && ed2 <= 10 && e1 >= 1 && e2 >= 1 && e1 < ed1 && e2 < ed2 && e1 * ed2 === ed1 * e2 && !(e1 === e2 && ed1 === ed2)) return mkEq(e1, ed1, e2, ed2); }
    return null;
  }
  var GEN = {
    sub: function () { var lv = level('subitising'); return mkSub(rnd(3, lv >= 3 ? 20 : lv >= 2 ? 15 : 10)); },
    b10: function () { return mkB10(rnd(1, 9)); },
    b20: function () { return mkB20(rnd(1, 19)); },
    b100: function () { return mkB100(level('bonds_100') >= 2 ? rnd(1, 19) * 5 : rnd(1, 9) * 10); },
    br: function () { var lv = level('bridging_10'); var tens = lv >= 3 ? pick([0, 10, 20, 30]) : lv >= 2 ? pick([0, 10]) : 0; var u = rnd(6, 9); return mkBr(tens + u, rnd(11 - u, 9)); },
    db: function () { return mkDb(rnd(2, level('doubles_near_doubles') >= 2 ? 15 : 10)); },
    nd: function () { return mkNd(rnd(3, level('doubles_near_doubles') >= 2 ? 12 : 9)); },
    tt: function (t) { var lv = level('times_tables'); var pool = [2, 3, 4, 5, 8, 10].concat(lv >= 3 ? [6, 7, 9] : []); var tt = (t === 'mixed' || !t) ? pick(pool) : +t; return mkTt(rnd(1, lv >= 2 ? 12 : 10), tt); },
    frOf: function () { var lv = level('fractions'), non = Math.random() < (lv >= 2 ? 0.55 : 0.45), pool = (non ? OF_NON : OF_UNIT).slice(); if (lv >= 2) pool = pool.concat(OF_L2.filter(function (r) { return non ? r[0] > 1 : r[0] === 1; })); var row = pick(pool); return mkOf(row[0], row[1], pick(row[2])); },
    frBond: function () { var d = pick(level('fractions') >= 2 ? [2, 3, 4, 5, 6, 7, 8, 10] : [2, 3, 4, 5, 8, 10]); return mkBond(rnd(1, d - 1), d); },
    frAdd: function () { var d = pick([3, 4, 5, 6, 7, 8, 10]), a = rnd(1, d - 2), b = rnd(1, d - a); return mkAdd(a, b, d); },
    frSub: function () { var d = pick([3, 4, 5, 6, 7, 8, 10]), a = rnd(2, d), b = rnd(1, a - 1); return mkFracSub(a, b, d); },
    frVis: function () { var row = pick(VIS_FR); return mkVis(row[0], row[1]); },
    frEq: function () { var row = pick(EQ_PAIRS); return Math.random() < 0.5 ? mkEq(row[2], row[3], row[0], row[1]) : mkEq(row[0], row[1], row[2], row[3]); },
    fr: function () { return GEN[pick(['frOf', 'frOf', 'frBond', 'frAdd', 'frSub', 'frVis', 'frEq'])](); }
  };
  var MODES = {
    bus: { name: 'Battle Bus Drop', emoji: '🚌', next: function () { return GEN[pick(['sub', 'sub', 'b10', 'b10', 'b20', 'b100'])](); } },
    storm: { name: 'Storm Surge', emoji: '🌪️', storm: true, next: function () { return GEN[pick(['br', 'br', 'br', 'db', 'nd', 'nd'])](); } },
    loot: { name: 'Loot Chest Vault', emoji: '🧰', next: function () { return GEN.tt(save.focus); } },
    shield: { name: 'Shield Slicer', emoji: '🛡️', next: function () { var f = save.fracFocus || 'mixed'; if (f === 'amounts') return GEN.frOf(); if (f === 'bonds') return GEN[pick(['frBond', 'frAdd', 'frSub'])](); if (f === 'visual') return GEN[pick(['frVis', 'frEq'])](); return GEN.fr(); } },
    boss: { name: 'Boss Battle', emoji: '⚡', boss: true, next: null }
  };
  function trickyKeys() {
    var score = {};
    (server.tricky_facts || []).forEach(function (k) { score[k] = (score[k] || 0) + 2; });
    unsynced().forEach(function (e) { (e.facts || []).forEach(function (f) { var k = f[0]; if (!f[1] || f[3] || f[2] > 9000) score[k] = (score[k] || 0) + 1; else if (f[2] < 3500) score[k] = (score[k] || 0) - 1; }); });
    return Object.keys(score).filter(function (k) { return score[k] > 0; }).sort(function (a, b) { return score[b] - score[a]; });
  }
  function bossQueue() {
    var qs = [], seen = {};
    trickyKeys().forEach(function (k) { if (qs.length < 6) { var q = parseKey(k); if (q && !seen[q.key]) { seen[q.key] = 1; qs.push(q); } } });
    var mix = ['br', 'nd', 'db', 'b10', 'b20', 'b100', 'tt', 'tt', 'sub', 'fr'], guard = 0;
    while (qs.length < ROUND_LEN && guard++ < 200) { var q = GEN[pick(mix)](); if (!seen[q.key]) { seen[q.key] = 1; qs.push(q); } }
    return shuffle(qs);
  }

  // ---------- HUD ----------
  function renderHUD() {
    var wc = weekCoins(), c = cap();
    $('#hudWeek').textContent = wc + ' / ' + c;
    $('#hudBar').style.width = Math.min(100, (wc / c) * 100) + '%';
    $('#hudWeekGbp').textContent = gbp(wc) + ' / ' + gbp(c);
    $('#hudUnpaid').textContent = gbp(unpaid());
    $('#hudStreak').textContent = round ? round.streak : save.bestStreak;
    $('#hudCrowns').textContent = save.crowns;
    var n = unsynced().length, pill = $('#bankPill'); pill.hidden = !n; pill.textContent = n;
    $('#muteBtn').textContent = save.muted ? '🔇' : '🔊';
  }
  function toast(msg) { var t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(function () { t.classList.remove('show'); }, 2400); }
  function confetti(n) { var box = $('#confetti'), cols = ['#22e6ff', '#a64dff', '#ffd23f', '#3d8bff', '#ff4fd8', '#3dff8f']; for (var i = 0; i < (n || 90); i++) { var p = document.createElement('i'); p.style.left = Math.random() * 100 + 'vw'; p.style.background = pick(cols); p.style.animationDuration = 1.8 + Math.random() * 1.8 + 's'; p.style.animationDelay = Math.random() * 0.5 + 's'; box.appendChild(p); } setTimeout(function () { box.innerHTML = ''; }, 4200); }

  // ---------- lobby ----------
  var round = null;
  function renderLobby() {
    round = null; stopTimers(); renderHUD();
    var maxed = remaining() <= 0;
    var focusChips = ['2', '5', '10', '3', '4', '8', 'mixed'].map(function (f) { return '<button class="chip' + (String(save.focus) === f ? ' on' : '') + '" data-focus="' + f + '">' + (f === 'mixed' ? 'Mixed' : f + 's') + '</button>'; }).join('');
    var fracChips = [['mixed', 'Mixed'], ['amounts', 'Fractions of Amounts'], ['bonds', 'Fraction Bonds & Sums'], ['visual', 'Equivalent & Visual']].map(function (f) { return '<button class="chip' + ((save.fracFocus || 'mixed') === f[0] ? ' on' : '') + '" data-frac="' + f[0] + '">' + f[1] + '</button>'; }).join('');
    var sk = SKILLS.map(function (s) { return '<span class="skill">' + s[1] + ' <b>Lv ' + level(s[0]) + '</b></span>'; }).join('');
    $('#app').innerHTML =
      '<section class="hero"><img src="avatar.jpg" alt="Number Ninja mascot" width="112" height="112"><div><h1>Ready to drop, <span>' + esc(save.tag) + '</span>?</h1><p>Pick a mode, use ninja shortcuts, and stack up coins. 100 coins = £1, up to £5 a week.</p></div></section>' +
      (maxed ? '<div class="banner max">🏆 Weekly £5 Pocket Money Maxed! Playing for Victory Crowns! 👑</div>' : '') +
      '<section class="modes">' +
      '<button class="mode m-bus" data-mode="bus"><span class="emoji">🚌</span><h2>Battle Bus Drop</h2><p>Flash-spot dot groups and snap number bonds to 10, 20 and 100.</p><span class="tag">Dot spotting · Bonds</span></button>' +
      '<button class="mode m-storm" data-mode="storm"><span class="emoji">🌪️</span><h2>Storm Surge</h2><p>Bridge through 10 and zap doubles before the storm rolls by for a Shield Boost.</p><span class="tag">Bridging 10 · Doubles</span></button>' +
      '<div class="mode m-loot"><span class="emoji">🧰</span><h2>Loot Chest Vault</h2><p>Times tables! Streaks unlock Rare, Epic and Legendary chests.</p><div class="chips">' + focusChips + '</div><button class="btn gold go-mode" data-mode="loot">Open the Vault ▶</button></div>' +
      '<div class="mode m-shield"><span class="emoji">🛡️</span><h2>Shield Slicer</h2><p>Year 3/4 fractions: parts of a supply drop, bonds that make 1 whole, and matching shield pictures.</p><div class="chips">' + fracChips + '</div><button class="btn gold go-mode" data-mode="shield">Charge shields ▶</button></div>' +
      '<button class="mode m-boss" data-mode="boss"><span class="emoji">⚡</span><h2>Boss Battle</h2><p>10 questions aimed at your trickiest facts. Fast answers zap the Storm Boss!</p><span class="tag">Adaptive · ' + (trickyKeys().length ? trickyKeys().length + ' tricky facts' : 'Year 3/4 mix') + '</span></button>' +
      '</section>' +
      '<section class="skills"><h3>🎯 Skill levels</h3><div class="skill-row">' + sk + '</div><p class="small">Unbanked games on this device: ' + unsynced().length + '. Tap 🏦 to bank coins with Number Ninja.</p></section>';
    $('#app').querySelectorAll('[data-mode]').forEach(function (b) { b.addEventListener('click', function () { sfx.tap(); startRound(b.getAttribute('data-mode')); }); });
    $('#app').querySelectorAll('[data-focus]').forEach(function (b) { b.addEventListener('click', function (ev) { ev.stopPropagation(); sfx.tap(); save.focus = b.getAttribute('data-focus'); persist(); renderLobby(); }); });
    $('#app').querySelectorAll('[data-frac]').forEach(function (b) { b.addEventListener('click', function (ev) { ev.stopPropagation(); sfx.tap(); save.fracFocus = b.getAttribute('data-frac'); persist(); renderLobby(); }); });
  }

  // ---------- round ----------
  var timers = [];
  function later(fn, ms) { var t = setTimeout(fn, ms); timers.push(t); return t; }
  function stopTimers() { timers.forEach(clearTimeout); timers = []; if (stormRaf) cancelAnimationFrame(stormRaf); stormRaf = null; }
  var stormRaf = null;
  function startRound(mode) {
    var M = MODES[mode];
    round = { mode: mode, M: M, i: 0, qs: M.boss ? bossQueue() : [], seen: {}, correct: 0, coins: 0, streak: 0, best: 0, res: [], marks: [], skills: {}, hp: 100, chests: [], startCoinsLeft: remaining() };
    nextQuestion();
  }
  function nextQuestion() {
    stopTimers();
    if (round.i >= ROUND_LEN || (round.M.boss && round.hp <= 0)) return endRound();
    var q = round.qs[round.i];
    if (!q) { var g = 0; do { q = round.M.next(); } while (round.seen[q.key] && g++ < 30); round.qs[round.i] = q; }
    round.seen[q.key] = 1;
    round.q = q; round.input = ''; round.hint = false; round.locked = false; round.stormOk = true;
    renderPlay();
  }
  function renderPlay() {
    var r = round, q = r.q, M = r.M;
    var prog = ''; for (var i = 0; i < ROUND_LEN; i++) prog += '<i class="' + (i < r.marks.length ? (r.marks[i] ? 'ok' : 'miss') : i === r.i ? 'now' : '') + '"></i>';
    $('#app').innerHTML =
      '<div class="playbar"><h2>' + M.emoji + ' ' + M.name + '</h2><span class="badge">Q ' + (r.i + 1) + ' / ' + ROUND_LEN + '</span><span class="badge">🪙 ' + r.coins + '</span><span class="badge">🔥 ' + r.streak + '</span><button class="exit" id="exitBtn">⏏ Lobby</button></div>' +
      '<div class="progress">' + prog + '</div>' +
      (M.boss ? '<div class="boss" id="boss">' + BOSS + '<div class="hp"><b>Storm Boss</b><div class="hpbar"><i id="hp" style="width:' + Math.max(0, r.hp) + '%"></i></div><span class="small">Fast answers zap harder!</span></div></div>' : '') +
      '<div class="stage"><div class="qcard" id="qcard">' +
      (M.storm ? '<div class="stormlbl">🌪️ Beat the storm for a Shield Boost!</div><div class="storm"><i id="stormBar"></i></div>' : '') +
      (q.flash ? '<div class="flash" id="flash">' + q.flash + '</div>' : '') +
      (q.visual ? '<div class="qvis">' + q.visual + '</div>' : '') +
      '<div class="qtext' + (q.frac ? ' fracq' : '') + '">' + q.text + '</div><p class="qsub">' + q.sub + '</p>' +
      (q.choices ? '' : '<div class="answer empty" id="ans">?</div>') +
      '<button class="trick-btn" id="trickBtn">💡 Show me the trick!</button><div id="trickBox"></div></div>' +
      '<div class="side">' + (q.choices ? '<div class="choice-panel"><div class="choices" id="choices">' + q.choices.map(function (c) { var p = c.split('/'); return '<button class="choice" data-c="' + c + '" aria-label="' + p[0] + ' out of ' + p[1] + '">' + fracHtml(+p[0], +p[1]) + '</button>'; }).join('') + '</div><button class="choice-go" id="choiceGo">GO</button><div class="padhint">Tap a fraction, then GO. Keys 1 to 4 pick one. Enter goes.</div></div>' : '<div class="pad" id="pad">' + [1, 2, 3, 4, 5, 6, 7, 8, 9].map(function (n) { return '<button data-k="' + n + '">' + n + '</button>'; }).join('') + '<button class="del" data-k="del" aria-label="Delete">⌫</button><button data-k="0">0</button><button class="go" data-k="go" aria-label="Go">GO</button></div><div class="padhint">Keyboard works too: type numbers, Enter to go.</div>') + '<div class="feedback" id="fb"></div></div></div>';
    $('#exitBtn').onclick = function () { sfx.tap(); if (r.marks.length && !confirm('Leave this round? Coins from this round only count if you finish it.')) return; renderLobby(); };
    $('#trickBtn').onclick = function () { showTrick(false); };
    if (q.choices) {
      $('#choices').querySelectorAll('button').forEach(function (b) { b.addEventListener('click', function () { selectChoice(b.getAttribute('data-c')); }); });
      $('#choiceGo').onclick = function () { key('go'); };
    } else $('#pad').querySelectorAll('button').forEach(function (b) { b.addEventListener('click', function () { key(b.getAttribute('data-k')); }); });
    renderHUD();
    var startTimer = function () { r.qStart = performance.now(); if (M.storm) runStorm(); };
    if (q.flash) { var ms = Math.max(700, 1500 - (level(q.skill) - 1) * 200); later(function () { var f = $('#flash'); if (f) { f.classList.add('gone'); f.innerHTML = '🫣 Gone! How many did you see?'; } startTimer(); }, ms); r.qStart = performance.now() + ms; }
    else startTimer();
    window.scrollTo(0, 0);
  }
  function runStorm() {
    var dur = level('bridging_10') >= 2 ? 7000 : 8000, t0 = performance.now(), bar = $('#stormBar');
    function step(now) { if (!round || round.locked) return; var p = Math.max(0, 1 - (now - t0) / dur); if (bar) bar.style.transform = 'scaleX(' + p + ')';
      if (p <= 0) { round.stormOk = false; var l = document.querySelector('.stormlbl'); if (l) l.textContent = '🌤️ Storm rolled past. No worries, take your time!'; return; }
      stormRaf = requestAnimationFrame(step); }
    stormRaf = requestAnimationFrame(step);
  }
  function selectChoice(id) {
    if (!round || round.locked) return;
    sfx.tap(); round.input = id;
    var box = $('#choices'); if (!box) return;
    box.querySelectorAll('button').forEach(function (b) { var on = b.getAttribute('data-c') === id; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
  }
  function key(k) {
    if (!round || round.locked) return;
    if (round.q.choices) {
      if (k === 'go') return submit();
      if (k === 'del') { round.input = ''; var box = $('#choices'); if (box) box.querySelectorAll('button').forEach(function (b) { b.classList.remove('on'); b.setAttribute('aria-pressed', 'false'); }); return; }
      if (/^[1-4]$/.test(k)) { var c = round.q.choices[+k - 1]; if (c) selectChoice(c); }
      return;
    }
    if (k === 'go') return submit();
    sfx.tap();
    if (k === 'del') round.input = round.input.slice(0, -1);
    else if (/^\d$/.test(k) && round.input.length < 4) round.input = (round.input === '0' ? '' : round.input) + k;
    var a = $('#ans'); if (!a) return; a.textContent = round.input || '?'; a.classList.toggle('empty', !round.input);
  }
  function showTrick(reveal) {
    var r = round; if (!r) return; if (!reveal) { r.hint = true; sfx.chest(); }
    $('#trickBox').innerHTML = '<div class="trick"><h4>🥷 Ninja shortcut</h4>' + r.q.trick(reveal) + '</div>';
    var tb = $('#trickBtn'); if (tb && !reveal) tb.textContent = '💡 Trick unlocked!';
  }
  function paintChoices(q, picked) {
    if (!q.choices) return;
    var box = $('#choices'); if (!box) return;
    box.querySelectorAll('button').forEach(function (b) {
      var id = b.getAttribute('data-c');
      b.classList.remove('on');
      if (id === String(q.answer)) b.classList.add('good');
      else if (id === picked) b.classList.add('bad');
      b.disabled = true;
    });
    var cg = $('#choiceGo'); if (cg) cg.disabled = true;
  }
  function submit() {
    var r = round, q = r.q; if (!r.input) { toast(q.choices ? 'Tap a fraction first, ninja!' : 'Type your answer first, ninja!'); return; }
    r.locked = true; stopTimers();
    var val = q.choices ? r.input : parseInt(r.input, 10), ms = Math.round(performance.now() - r.qStart), ok = val === q.answer;
    var fast = ok && !r.hint && (r.M.storm ? r.stormOk : ms < FAST_MS);
    r.res.push([q.key, ok ? 1 : 0, Math.max(0, ms), r.hint ? 1 : 0]);
    var sk = r.skills[q.skill] || (r.skills[q.skill] = [0, 0]); sk[0]++; if (ok) sk[1]++;
    r.marks.push(ok); var a = $('#ans'), fb = $('#fb'); paintChoices(q, r.input); if (a) a.classList.add(ok ? 'good' : 'bad');
    if (ok) {
      r.correct++; r.streak++; r.best = Math.max(r.best, r.streak); save.bestStreak = Math.max(save.bestStreak, r.streak);
      var gain = r.hint ? 1 : 2; if (fast) gain += 1; r.coins += gain; save.xp += 10 + (fast ? 5 : 0);
      sfx.good(); later(sfx.coin, 150);
      var msg = pick(['Boom! Nailed it!', 'Ninja speed!', 'Clean hit!', 'Crushed it!', 'Legendary brain!']);
      var extra = fast ? (r.M.storm ? ' 🛡️ Shield Boost +1!' : ' ⚡ Speed bonus +1!') : '';
      if (r.M.boss) { var dmg = fast ? 15 : 10; r.hp -= dmg; var bz = $('#boss'); if (bz) { bz.classList.add('hit'); $('#hp').style.width = Math.max(0, r.hp) + '%'; } sfx.zap(); var z = document.createElement('div'); z.className = 'zap'; z.textContent = '-' + dmg + ' ⚡'; $('#qcard').appendChild(z); }
      var chestHtml = '';
      if (r.mode === 'loot') { var tiers = { 3: ['Common', 'common', 0], 5: ['Rare', 'rare', 1], 8: ['Epic', 'epic', 2], 10: ['Legendary', 'legendary', 3] }; var t = tiers[r.streak]; if (t) { r.chests.push(t[0]); save.chests++; r.coins += t[2]; sfx.chest(); chestHtml = '<div><span class="chest tier-' + t[1] + '">🧰</span><div class="tier-' + t[1] + '">' + t[0] + ' Loot Chest unlocked!' + (t[2] ? ' +' + t[2] + ' 🪙' : '') + '</div></div>'; } }
      fb.className = 'feedback good'; fb.innerHTML = '<span class="big">' + msg + '</span>+' + gain + ' 🪙' + extra + chestHtml;
      renderHUD(); later(function () { round.i++; nextQuestion(); }, chestHtml ? 1600 : 1000);
    } else {
      r.streak = 0; sfx.soft();
      var said = q.choices ? (String(q.answer).replace('/', ' out of ')) : q.answer;
      fb.className = 'feedback soft'; fb.innerHTML = '<span class="big">🛡️ Shield grazed! Here\'s the ninja shortcut:</span>The answer is <b>' + said + '</b>. You\'ve got this next time!<br><button class="next" id="nextBtn">Next ▶</button>';
      showTrick(true); $('#nextBtn').onclick = function () { sfx.tap(); round.i++; nextQuestion(); }; $('#nextBtn').focus();
      renderHUD();
    }
  }
  function endRound() {
    var r = round, M = r.M; stopTimers();
    var victory = M.boss ? r.hp <= 0 : r.correct >= 8;
    var req = r.coins + (victory ? 5 : 0), left = remaining(), granted = Math.min(req, left);
    if (victory) save.crowns++;
    var ev = { id: rid(), ts: new Date().toISOString(), week: weekKey(), game: r.mode, skills: r.skills, req: req, coins: granted, correct: r.correct, attempts: r.res.length, facts: r.res };
    save.events.push(ev); persist(); renderHUD();
    var title = victory ? (M.boss ? 'BOSS ZAPPED!' : 'VICTORY ROYALE!') : (r.correct >= 5 ? 'TOP 5 FINISH!' : 'GREAT DROP!');
    var line = victory ? 'Victory Crown earned! 👑' : M.boss ? 'The Storm Boss floated away... you\'ll zap it next time!' : 'Every round makes your ninja brain faster.';
    var capLine = granted < req ? (granted === 0 ? '<div class="banner max">🏆 Weekly £5 Pocket Money Maxed! Playing for Victory Crowns!</div>' : '<div class="banner max">You hit this week\'s £5 max! ' + granted + ' coins banked, the rest is pure glory. 👑</div>') : '';
    $('#app').innerHTML = '<section class="results"><p class="vr' + (victory ? '' : ' alt') + '">' + title + '</p><p>' + M.emoji + ' ' + esc(M.name) + '</p><p>' + line + '</p>' + capLine +
      '<div class="rgrid"><div class="rbox"><b>' + r.correct + ' / ' + r.res.length + '</b>Correct</div><div class="rbox"><b>+' + granted + ' 🪙</b>Coins' + (victory && granted > 0 ? ' (incl. +5 win bonus)' : '') + '</div><div class="rbox"><b>' + r.best + '</b>Best streak</div><div class="rbox"><b>' + gbp(unpaid()) + '</b>Unpaid pocket money</div>' + (r.chests.length ? '<div class="rbox"><b>' + r.chests.length + ' 🧰</b>' + r.chests.join(', ') + '</div>' : '') + '</div>' +
      '<div class="btnrow"><button class="btn primary" id="againBtn">Drop again ▶</button><button class="btn" id="lobbyBtn">Lobby</button><button class="btn gold" id="bankNow">🏦 Bank coins</button></div></section>';
    if (victory) { sfx.win(); confetti(110); } else { sfx.coin(); confetti(30); }
    window.scrollTo(0, 0);
    var mode = r.mode; round = null; renderHUD();
    $('#againBtn').onclick = function () { startRound(mode); };
    $('#lobbyBtn').onclick = renderLobby;
    $('#bankNow').onclick = openBank;
  }

  // ---------- modals ----------
  function openModal(html) { $('#modalBody').innerHTML = html; $('#modal').hidden = false; }
  function closeModal() { $('#modal').hidden = true; $('#modalBody').innerHTML = ''; }
  function b64u(u8) { var s = ''; for (var i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function bankPayload() { return { v: 1, app: 'number-ninja', made: new Date().toISOString(), events: unsynced() }; }
  function makeCode(obj) {
    var bytes = new TextEncoder().encode(JSON.stringify(obj));
    if (window.CompressionStream) { try { var cs = new CompressionStream('deflate-raw'); return new Response(new Blob([bytes]).stream().pipeThrough(cs)).arrayBuffer().then(function (b) { return 'NN1z.' + b64u(new Uint8Array(b)); }).catch(function () { return 'NN1.' + b64u(bytes); }); } catch (e) {} }
    return Promise.resolve('NN1.' + b64u(bytes));
  }
  function openBank() {
    var ev = unsynced(), coins = ev.reduce(function (t, e) { return t + e.coins; }, 0);
    openModal('<h2>🏦 Bank your coins</h2>' +
      (ev.length ? '<p><b>' + ev.length + '</b> game' + (ev.length > 1 ? 's' : '') + ' waiting to bank: <b>' + coins + ' 🪙</b> (' + gbp(coins) + ').</p><p class="small">Copy this code and send it to Number Ninja (or give it to Dad). Your coins stay safe here until they show up as banked.</p><textarea id="code" readonly>Making your code…</textarea><div class="row"><button class="btn primary" id="copyBtn">📋 Copy code</button><button class="btn" id="dlBtn">⬇️ Download file</button></div>'
        : '<p>Nothing new to bank. Go win some coins! 🪙</p>') +
      '<div class="row"><span>Pocket money waiting to be paid: <b>' + gbp(unpaid()) + '</b></span></div>' +
      '<hr style="border-color:rgba(255,255,255,.15)"><button class="btn hold" id="parentBtn">👨 Parent view (press and hold)<i></i></button>');
    if (ev.length) {
      var payload = bankPayload();
      makeCode(payload).then(function (c) { var t = $('#code'); if (t) t.value = c; });
      $('#copyBtn').onclick = function () { var t = $('#code'); t.select(); var done = function () { toast('Code copied! Send it to Number Ninja 🥷'); }; if (navigator.clipboard) navigator.clipboard.writeText(t.value).then(done, function () { document.execCommand('copy'); done(); }); else { document.execCommand('copy'); done(); } };
      $('#dlBtn').onclick = function () { var blob = new Blob([JSON.stringify(payload, null, 1)], { type: 'application/json' }); var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'number-ninja-bank-' + new Date().toISOString().slice(0, 10) + '.json'; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500); };
    }
    holdButton($('#parentBtn'), openParent);
  }
  function holdButton(b, fn) {
    var t = null;
    var start = function (e) { e.preventDefault(); b.classList.add('holding'); t = setTimeout(function () { b.classList.remove('holding'); fn(); }, 1500); };
    var stop = function () { b.classList.remove('holding'); clearTimeout(t); };
    b.addEventListener('pointerdown', start); ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (n) { b.addEventListener(n, stop); });
    b.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.repeat === false) fn(); });
  }
  function factLabel(k) { var q = parseKey(k); if (!q) return esc(k); var raw = q.plain ? q.plain : q.text.replace(/<[^>]+>/g, ''); return esc(raw.replace(/\?/g, '□')); }
  function openParent() {
    var byWeek = {}, tally = {}, modeCount = {};
    save.events.forEach(function (e) {
      var w = byWeek[e.week] || (byWeek[e.week] = { games: 0, coins: 0, correct: 0, att: 0, unbanked: 0 }); w.games++; w.coins += e.coins; w.correct += e.correct; w.att += e.attempts; if (!syncedSet().has(e.id)) w.unbanked++;
      modeCount[e.game] = (modeCount[e.game] || 0) + 1;
      Object.keys(e.skills || {}).forEach(function (name) { var p = e.skills[name] || [0, 0], t = tally[name] || (tally[name] = [0, 0]); t[0] += p[0] || 0; t[1] += p[1] || 0; });
    });
    var rows = Object.keys(byWeek).sort().reverse().slice(0, 8).map(function (w) { var x = byWeek[w]; return '<tr><td>w/c ' + w + '</td><td>' + x.games + '</td><td>' + x.coins + '</td><td>' + (x.att ? Math.round(100 * x.correct / x.att) : 0) + '%</td><td>' + x.unbanked + '</td></tr>'; }).join('') || '<tr><td colspan="5">No games on this device yet.</td></tr>';
    var skillRows = SKILLS.map(function (s) { var t = tally[s[0]] || [0, 0]; return '<tr><td>' + s[1] + '</td><td>Lv ' + level(s[0]) + '</td><td>' + t[1] + '</td><td>' + t[0] + '</td><td>' + (t[0] ? Math.round(100 * t[1] / t[0]) + '%' : '–') + '</td></tr>'; }).join('');
    var modeLine = ['bus', 'storm', 'loot', 'shield', 'boss'].map(function (m) { return (MODE_LABELS[m] || m) + ' <b>' + (modeCount[m] || 0) + '</b>'; }).join(' · ');
    var fr = (server.skills && server.skills.fractions) || {};
    var tricky = trickyKeys().slice(0, 24), fastSet = {};
    (server.fast_facts || []).forEach(function (k) { fastSet[k] = 1; });
    unsynced().forEach(function (e) { (e.facts || []).forEach(function (f) { if (f[1] && !f[3] && f[2] < 3500) fastSet[f[0]] = 1; }); });
    var fast = Object.keys(fastSet).filter(function (k) { return tricky.indexOf(k) < 0; }).slice(0, 40);
    openModal('<h2>👨 Parent view</h2><p class="small">Rate: ' + rate() + ' coins = £1. Weekly cap: ' + cap() + ' coins (' + gbp(cap()) + '), resets Monday. These are set by Paul and banked by Number Ninja, not changeable here.</p>' +
      '<p>Banked this week (server): <b>' + (server.week_starting === weekKey() ? server.week_coins_earned : 0) + '</b> · Shown this week incl. unbanked: <b>' + weekCoins() + '</b> · Unpaid: <b>' + gbp(unpaid()) + '</b></p>' +
      '<table class="pt"><tr><th>Week</th><th>Games</th><th>Coins</th><th>Accuracy</th><th>Unbanked</th></tr>' + rows + '</table>' +
      '<h3>Sessions on this device</h3><p>' + modeLine + '</p>' +
      '<h3>Skill breakdown</h3><table class="pt"><tr><th>Skill</th><th>Level</th><th>Correct</th><th>Tries</th><th>Accuracy</th></tr>' + skillRows + '</table>' +
      '<p class="small">Banked fractions record: <b>' + (fr.correct || 0) + '</b> correct / <b>' + (fr.attempts || 0) + '</b> tries at level <b>' + (fr.level || 1) + '</b>. Device rows above count games on this device, including ones still waiting to bank.</p>' +
      '<h3>Tricky facts (practise these)</h3><div class="factlist">' + (tricky.map(function (k) { return '<span class="fact t">' + factLabel(k) + '</span>'; }).join('') || '<span class="small">None yet.</span>') + '</div>' +
      '<h3>Fast facts (ninja speed)</h3><div class="factlist">' + (fast.map(function (k) { return '<span class="fact f">' + factLabel(k) + '</span>'; }).join('') || '<span class="small">None yet.</span>') + '</div>' +
      '<p class="small">State updated: ' + esc(server.generated || 'not yet') + '. XP ' + save.xp + ' · Chests ' + save.chests + ' · Best streak ' + save.bestStreak + '</p>');
  }
  function openSettings() {
    openModal('<h2>⚙️ Settings</h2><label>Player tag<br><input type="text" id="tagIn" maxlength="12" value="' + esc(save.tag) + '" autocomplete="off"></label><div class="row"><button class="btn primary" id="saveTag">Save</button><button class="btn" id="muteT">' + (save.muted ? '🔇 Sound off' : '🔊 Sound on') + '</button></div><p class="small">Coin rate and weekly cap are set by a grown-up and can\'t be changed here.</p>');
    $('#saveTag').onclick = function () { var v = $('#tagIn').value.replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 12); save.tag = v || 'Lij'; persist(); closeModal(); toast('Player tag saved: ' + save.tag); if (!round) renderLobby(); };
    $('#muteT').onclick = function () { save.muted = !save.muted; persist(); renderHUD(); this.textContent = save.muted ? '🔇 Sound off' : '🔊 Sound on'; };
  }

  // ---------- wiring ----------
  $('#homeBtn').onclick = function () { if (round && round.marks.length && !confirm('Leave this round?')) return; renderLobby(); };
  $('#bankBtn').onclick = function () { sfx.tap(); openBank(); };
  $('#muteBtn').onclick = function () { save.muted = !save.muted; persist(); renderHUD(); sfx.tap(); };
  $('#settingsBtn').onclick = function () { sfx.tap(); openSettings(); };
  $('#modalX').onclick = closeModal;
  $('#modal').addEventListener('click', function (e) { if (e.target.id === 'modal') closeModal(); });
  document.addEventListener('keydown', function (e) {
    if (!$('#modal').hidden) { if (e.key === 'Escape') closeModal(); return; }
    if (!round || !round.q) return;
    if (/^\d$/.test(e.key)) { key(e.key); e.preventDefault(); }
    else if (e.key === 'Backspace') { key('del'); e.preventDefault(); }
    else if (e.key === 'Enter') { if (round.locked) { var nb = $('#nextBtn'); if (nb) nb.click(); } else key('go'); e.preventDefault(); }
  });
  window.NN = { parseKey: parseKey, GEN: GEN, weekKey: weekKey, state: function () { return { server: server, save: save, weekCoins: weekCoins(), unpaid: unpaid(), round: round }; }, startRound: startRound, key: key, makeCode: makeCode, bankPayload: bankPayload };
  renderHUD(); renderLobby(); loadServer();
})();
