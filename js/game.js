/* SPIRE — a one-tap isometric stacking game. */
(function () {
  'use strict';

  // ────────────────────────────── helpers ──────────────────────────────
  var ISO = Math.sqrt(3) / 2;
  var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  var lerp = function (a, b, t) { return a + (b - a) * t; };
  var rnd = function (a, b) { return a + Math.random() * (b - a); };
  var TAU = Math.PI * 2;

  var hexCache = {};
  function hexRgb(hex) {
    if (hexCache[hex]) return hexCache[hex];
    var n = parseInt(hex.slice(1), 16);
    var v = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    hexCache[hex] = v;
    return v;
  }
  function mixHex(a, b, t) {
    var A = hexRgb(a), B = hexRgb(b);
    return [lerp(A[0], B[0], t), lerp(A[1], B[1], t), lerp(A[2], B[2], t)];
  }
  function shade(c, k) { return 'rgb(' + (c[0] * k | 0) + ',' + (c[1] * k | 0) + ',' + (c[2] * k | 0) + ')'; }
  function rgba(c, a) { return 'rgba(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ',' + a + ')'; }

  var store = {
    get: function (k, d) {
      try { var v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); }
      catch (e) { return d; }
    },
    set: function (k, v) {
      try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {}
    }
  };

  // ────────────────────────────── palette ──────────────────────────────
  var ZONES = [
    { block: '#7d95ff', bg1: '#070b24', bg2: '#1b2458', glow: '#3b52c8' },
    { block: '#4fe3c1', bg1: '#04161a', bg2: '#0d3b40', glow: '#12a68a' },
    { block: '#ff7fa5', bg1: '#1c0716', bg2: '#4a1437', glow: '#c9286a' },
    { block: '#ffc05c', bg1: '#1a0f03', bg2: '#41280a', glow: '#c9741a' },
    { block: '#c08cff', bg1: '#120726', bg2: '#36115e', glow: '#7a33cc' },
    { block: '#9fdcff', bg1: '#04101c', bg2: '#0f2c44', glow: '#2b86c4' }
  ];
  var GOLD = '#ffe694';

  function zoneAt(idx) {
    var z = idx / 20;
    var i0 = Math.floor(z) % ZONES.length;
    var i1 = (i0 + 1) % ZONES.length;
    var f = z - Math.floor(z);
    var t = f * f * (3 - 2 * f);
    var A = ZONES[i0], B = ZONES[i1];
    return {
      block: mixHex(A.block, B.block, t),
      bg1: mixHex(A.bg1, B.bg1, t),
      bg2: mixHex(A.bg2, B.bg2, t),
      glow: mixHex(A.glow, B.glow, t)
    };
  }

  // ────────────────────────────── dom / canvas ──────────────────────────────
  var app = document.getElementById('app');
  var canvas = document.getElementById('stage');
  var ctx = canvas.getContext('2d', { alpha: false });

  var ui = {
    score: document.getElementById('score'),
    best: document.getElementById('best'),
    streak: document.getElementById('streak'),
    overlay: document.getElementById('overlay'),
    start: document.getElementById('screen-start'),
    over: document.getElementById('screen-over'),
    finalScore: document.getElementById('final-score'),
    finalBest: document.getElementById('final-best'),
    bestNote: document.getElementById('best-note'),
    runs: document.getElementById('runs'),
    mute: document.getElementById('mute'),
    coach: document.getElementById('coach'),
    coachEyebrow: document.getElementById('coach-eyebrow'),
    coachText: document.getElementById('coach-text')
  };

  var W = 0, H = 0, DPR = 1, S = 64, camY = 0, camTarget = 0;
  var reduceMotion = false;
  try { reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) {}

  // keep the active slab a little lower on short (landscape phone) screens
  function focusY() { return H * (H < 560 ? 0.47 : 0.36); }

  // The backdrop is static between blocks, so rasterise it once and blit it.
  var bgLayer = null;
  var bgCtx = null;
  var bgKey = '';
  try {
    bgLayer = document.createElement('canvas');
    bgCtx = bgLayer.getContext('2d');
  } catch (e) { bgLayer = null; bgCtx = null; }

  // Cached radial gradient for glows (replaces per-frame shadowBlur).
  var glowKey = '';
  var glowGrad = null;
  var shakeMag = 0, shakeX = 0, shakeY = 0;
  var dust = [];

  function resize() {
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = app.clientWidth || window.innerWidth;
    H = app.clientHeight || window.innerHeight;
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    S = clamp(Math.min(W / 6.2, H / 7.6), 30, 170);
    camTarget = focusY() + game.blocks.length * S;
    if (game.state === 'start') camY = camTarget;
    seedDust();
    render(performance.now() / 1000);
  }

  function demoBlocks() {
    var spec = [
      [0, 0, 1, 1],
      [0, 0, 1, 0.95],
      [0.02, 0, 0.9, 0.95],
      [0.02, 0.03, 0.9, 0.85],
      [-0.01, 0.03, 0.82, 0.85],
      [-0.01, 0.02, 0.82, 0.8],
      [0.03, 0.02, 0.75, 0.8],
      [0.03, 0, 0.75, 0.72]
    ];
    var out = [];
    for (var i = 0; i < spec.length; i++) {
      out.push({ cx: spec[i][0], cz: spec[i][1], sx: spec[i][2], sz: spec[i][3], pop: 0, gold: false });
    }
    return out;
  }

  function seedDust() {
    dust.length = 0;
    var n = Math.round((W * H) / 26000);
    n = clamp(n, 24, 90);
    for (var i = 0; i < n; i++) {
      dust.push({
        x: Math.random(),
        y: Math.random(),
        r: rnd(0.6, 2.1),
        sp: rnd(0.004, 0.022),
        a: rnd(0.08, 0.34)
      });
    }
  }

  // ────────────────────────────── state ──────────────────────────────
  var game = {
    state: 'start',
    blocks: [],
    moving: null,
    score: 0,
    streak: 0,
    best: store.get('spire.best', 0) || 0,
    bestH: store.get('spire.bestH', 0) || 0,
    runs: store.get('spire.runs', 0) || 0,
    bestStreak: store.get('spire.bestStreak', 0) || 0,
    beatsBest: false,
    overAt: 0,
    lockUntil: 0,
    time: 0,
    debris: [],
    sparks: [],
    texts: [],
    flashes: []
  };

  // ────────────────────────────── first-run coach ──────────────────────────────
  // Shown once, ever: points at the perfect window, says why it matters, leaves.
  var coach = { active: false, drops: 0, hold: 0, closing: false };
  var COACH_AIM = [
    'Dead centre',
    'Land the slab on the bright line. Perfect pays 20 × your streak and grows the slab back.'
  ];

  function setCoach(eyebrow, text) {
    ui.coachEyebrow.textContent = eyebrow;
    ui.coachText.textContent = text;
    ui.coach.classList.add('is-on');
  }

  function coachBegin() {
    if (store.get('spire.coached', false)) return;
    var shows = store.get('spire.coachShows', 0) || 0;
    if (shows >= 2) { coachRetire(); return; }
    store.set('spire.coachShows', shows + 1);
    coach.active = true;
    coach.drops = 0;
    coach.hold = 0;
    coach.closing = false;
    setCoach(COACH_AIM[0], COACH_AIM[1]);
  }

  function coachRetire() {
    coach.active = false;
    coach.hold = 0;
    ui.coach.classList.remove('is-on');
    store.set('spire.coached', true);
  }

  function coachOnDrop(perfect) {
    coach.drops += 1;
    if (perfect) {
      setCoach('Perfect', 'That is it. Chain them: the slab grows back and the payout climbs with your streak.');
      coach.hold = 2.6;
      coach.closing = true;
      return;
    }
    if (coach.drops >= 2) {
      setCoach('Off centre', 'Dead centre is the bright line. Perfect grows the slab; anything else shaves it.');
      coach.hold = 2.4;
      coach.closing = true;
      return;
    }
    setCoach('Off centre', 'The bright line is dead centre. Land on it and the slab grows back instead of shrinking.');
    coach.hold = 3.2;
    coach.closing = false;
  }

  // ────────────────────────────── projection ──────────────────────────────
  function px(x, z) { return W / 2 + (x - z) * ISO * S; }
  function py(x, z, y) { return camY + ((x + z) * 0.5 - y) * S; }

  function quads(cx, cz, sx, sz, y, h) {
    var x0 = cx - sx / 2, x1 = cx + sx / 2;
    var z0 = cz - sz / 2, z1 = cz + sz / 2;
    var yT = y + h, yB = y;
    return {
      top: [
        [px(x0, z0), py(x0, z0, yT)],
        [px(x1, z0), py(x1, z0, yT)],
        [px(x1, z1), py(x1, z1, yT)],
        [px(x0, z1), py(x0, z1, yT)]
      ],
      left: [
        [px(x0, z1), py(x0, z1, yT)],
        [px(x1, z1), py(x1, z1, yT)],
        [px(x1, z1), py(x1, z1, yB)],
        [px(x0, z1), py(x0, z1, yB)]
      ],
      right: [
        [px(x1, z0), py(x1, z0, yT)],
        [px(x1, z1), py(x1, z1, yT)],
        [px(x1, z1), py(x1, z1, yB)],
        [px(x1, z0), py(x1, z0, yB)]
      ]
    };
  }

  function poly(pts, fill) {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = fill;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // ────────────────────────────── run control ──────────────────────────────
  function topBlock() { return game.blocks[game.blocks.length - 1]; }

  function startRun() {
    game.state = 'playing';
    game.blocks = [{ cx: 0, cz: 0, sx: 1, sz: 1, pop: 0, gold: false }];
    game.score = 0;
    game.streak = 0;
    game.beatsBest = false;
    game.debris.length = 0;
    game.sparks.length = 0;
    game.texts.length = 0;
    game.flashes.length = 0;
    game.runs += 1;
    game.lockUntil = game.time + 0.22;
    store.set('spire.runs', game.runs);
    camTarget = focusY() + 1 * S;
    camY = camTarget;
    shakeMag = 0;
    spawnMoving('x');
    ui.score.textContent = '0';
    ui.best.textContent = String(game.best);
    setStreak(0, false);
    ui.overlay.classList.remove('is-visible');
    ui.start.classList.add('is-hidden');
    ui.over.classList.add('is-hidden');
    app.classList.remove('is-menu');
    coachBegin();
    Sound.init();
  }

  function isGoldLevel() {
    var i = game.blocks.length;
    return i > 2 && i % 7 === 0;
  }

  function spawnMoving(axis) {
    var base = topBlock();
    var span = axis === 'x' ? base.sx : base.sz;
    var amp = span / 2 + 0.62;
    var side = Math.random() < 0.5 ? -1 : 1;
    var spd = Math.min(1.0 + game.blocks.length * 0.042, 2.25);
    game.moving = {
      axis: axis,
      t: side * amp,
      dir: -side,
      amp: amp,
      speed: spd,
      age: 0,
      gold: isGoldLevel()
    };
  }

  function drop() {
    if (game.state !== 'playing' || !game.moving) return;
    if (game.time < game.lockUntil) return;

    var m = game.moving;
    var base = topBlock();
    var axis = m.axis;
    var span = axis === 'x' ? base.sx : base.sz;
    var off = m.t;
    var overlap = span - Math.abs(off);
    var zoneBefore = Math.floor(game.blocks.length / 20);

    // Nothing to stand on, or too thin to hold a tower. A tap this soon after a
    // slab appears is a stray tap (or the second half of a double tap), not a
    // decision, so it must never end the run.
    if (overlap <= 0.07) {
      if (m.age < 0.3) return;
      die(off, axis);
      return;
    }

    var perfect = Math.abs(off) <= 0.12;
    var ncx = base.cx, ncz = base.cz, nsx = base.sx, nsz = base.sz;

    if (perfect) {
      game.streak += 1;
      nsx = Math.min(1, base.sx + 0.03);
      nsz = Math.min(1, base.sz + 0.03);
    } else {
      game.streak = 0;
      if (axis === 'x') { ncx = base.cx + off / 2; nsx = overlap; }
      else { ncz = base.cz + off / 2; nsz = overlap; }
    }

    var gain = perfect
      ? 20 * Math.min(game.streak, 5) * (m.gold ? 2 : 1)
      : 10 * (m.gold ? 2 : 1);

    game.blocks.push({ cx: ncx, cz: ncz, sx: nsx, sz: nsz, pop: 1, gold: m.gold });
    game.score += gain;

    // effects
    var cy = game.blocks.length - 1;
    var centre = [px(ncx, ncz), py(ncx, ncz, cy + 1)];
    // callouts sit to the right of the slab so they never collide with the HUD
    var edgeX = Math.min(px(ncx + nsx / 2, ncz - nsz / 2) + 22, W - 96);
    var pal = zoneAt(game.blocks.length);
    var tint = m.gold ? hexRgb(GOLD) : pal.block;

    if (perfect) {
      shake(2.4);
      flash(ncx, ncz, nsx, nsz, cy + 1, 1);
      burst(centre[0], centre[1], 16, tint, 260);
      addText(edgeX, centre[1] + 3, 'PERFECT', '#ffffff', 16, 'left');
      if (m.gold) {
        Sound.gold();
        addText(edgeX, centre[1] - 23, 'GOLD ×2', GOLD, 17, 'left');
      } else {
        Sound.perfect(game.streak);
      }
      if (game.streak > game.bestStreak) {
        game.bestStreak = game.streak;
        store.set('spire.bestStreak', game.bestStreak);
      }
    } else {
      burst(centre[0], centre[1], 6, tint, 130);
      addText(edgeX, centre[1] + 3, '+' + gain, 'rgba(255,255,255,0.62)', 14, 'left');
      Sound.drop();
      // Near miss: you survived by a hair. Audio only, by design — a visual
      // celebration would reward what should feel like a scare.
      var grazeLine = Math.min(0.26, span * 0.4);
      if (overlap <= grazeLine) Sound.graze(1 - overlap / grazeLine);
    }

    // shed the overhang
    if (!perfect) {
      var ohcx = ncx, ohcz = ncz, ohsx = nsx, ohsz = nsz;
      if (axis === 'x') {
        ohsx = Math.abs(off);
        ohcx = base.cx + (off > 0 ? 1 : -1) * (base.sx / 2 + Math.abs(off) / 2);
        ohcz = base.cz;
        ohsz = base.sz;
      } else {
        ohsz = Math.abs(off);
        ohcz = base.cz + (off > 0 ? 1 : -1) * (base.sz / 2 + Math.abs(off) / 2);
        ohcx = base.cx;
        ohsx = base.sx;
      }
      shed(ohcx, ohcz, ohsx, ohsz, game.blocks.length - 1, m.gold, off);
    }

    // hud
    ui.score.textContent = String(game.score);
    popScore();
    setStreak(game.streak, perfect);
    if (coach.active) coachOnDrop(perfect);

    if (!game.beatsBest && game.best > 0 && game.score > game.best) {
      game.beatsBest = true;
      addText(W / 2, H * 0.24, 'NEW BEST', '#9ff5d8', 20);
      Sound.best();
      shake(2);
    }
    if (game.beatsBest) ui.best.textContent = String(game.score);

    if (Math.floor(game.blocks.length / 20) > zoneBefore) Sound.zone();

    // swallow the rest of a tap burst so one gesture places exactly one block
    game.lockUntil = game.time + 0.12;
    spawnMoving(axis === 'x' ? 'z' : 'x');
  }

  function die(off, axis) {
    game.state = 'dying';
    game.overAt = game.time;
    shake(8);
    Sound.fail();
    // a death has taught the lesson one way or another; stop coaching
    if (coach.active) coachRetire();

    var m = game.moving;
    var base = topBlock();
    var size = axis === 'x' ? base.sx : base.sz;
    var cx = base.cx + (axis === 'x' ? off : 0);
    var cz = base.cz + (axis === 'z' ? off : 0);
    shed(cx, cz, base.sx, base.sz, game.blocks.length, m.gold, off > 0 ? 1 : -1, 1.9);

    var c = [px(cx, cz), py(cx, cz, game.blocks.length + 0.5)];
    burst(c[0], c[1], 26, hexRgb('#ff5c7a'), 340);
    game.moving = null;
    setStreak(0, false);
    ui.score.textContent = String(game.score);
  }

  function endRun() {
    game.state = 'over';
    game.lockUntil = game.time + 0.35;
    var newBest = game.score > game.best;
    if (newBest) {
      game.best = game.score;
      game.bestH = game.blocks.length;
      store.set('spire.best', game.best);
      store.set('spire.bestH', game.bestH);
    }
    ui.finalScore.textContent = String(game.score);
    ui.finalBest.textContent = String(game.best);
    ui.best.textContent = String(game.best);
    ui.runs.textContent = 'Run ' + game.runs;

    if (newBest) {
      ui.bestNote.textContent = 'New personal best';
      ui.bestNote.classList.add('is-best');
    } else if (game.best === 0) {
      ui.bestNote.textContent = 'First run logged';
      ui.bestNote.classList.remove('is-best');
    } else if (game.score === game.best) {
      ui.bestNote.textContent = 'Tied your personal best';
      ui.bestNote.classList.add('is-best');
    } else {
      var away = game.best - game.score;
      ui.bestNote.textContent = away <= 15 ? away + ' short of your best' : away + ' points behind your best';
      ui.bestNote.classList.remove('is-best');
    }
    ui.start.classList.add('is-hidden');
    ui.over.classList.remove('is-hidden');
    ui.overlay.classList.add('is-visible');
    app.classList.add('is-menu');
  }

  // ────────────────────────────── fx ──────────────────────────────
  function shake(mag) {
    if (reduceMotion) return;
    shakeMag = Math.min(shakeMag + mag, 10);
  }

  function flash(cx, cz, sx, sz, y, power) {
    game.flashes.push({ cx: cx, cz: cz, sx: sx, sz: sz, y: y, life: 0.34, ttl: 0.34, power: power });
  }

  function burst(x, y, n, color, power) {
    for (var i = 0; i < n; i++) {
      var a = -Math.PI / 2 + rnd(-1.1, 1.1);
      var sp = power * rnd(0.35, 1.15);
      game.sparks.push({
        x: x, y: y,
        c0: camY,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: rnd(0.4, 0.95),
        ttl: 1,
        size: rnd(1.4, 3.4),
        color: color
      });
    }
  }

  function addText(x, y, text, color, size, align) {
    game.texts.push({
      x: x, y: y, c0: camY, text: text, color: color,
      size: size || 14, life: 0.9, ttl: 0.9, align: align || 'center'
    });
  }

  function shed(cx, cz, sx, sz, y, gold, dir, power) {
    if (sx <= 0.005 || sz <= 0.005) return;
    var q = quads(cx, cz, sx, sz, y, 1);
    var d = (dir || 0) > 0 ? 1 : -1;
    game.debris.push({
      faces: q,
      c0: camY,
      dx: 0,
      dy: 0,
      vy: -70 * (power || 1),
      vx: rnd(-40, 40) + d * 34,
      rot: 0,
      vrx: rnd(-1.6, 1.6) + d * 0.9,
      life: 1.3,
      ttl: 1.3,
      color: gold ? hexRgb(GOLD) : zoneAt(y).block
    });
  }

  // ────────────────────────────── ui helpers ──────────────────────────────
  var popTimer = null;
  function popScore() {
    ui.score.classList.add('pop');
    if (popTimer) clearTimeout(popTimer);
    popTimer = setTimeout(function () { ui.score.classList.remove('pop'); }, 90);
  }

  function setStreak(n, hit) {
    if (n >= 2) {
      ui.streak.textContent = 'Perfect ×' + Math.min(n, 5);
      ui.streak.classList.add('is-on');
      if (hit) {
        ui.streak.classList.remove('is-hit');
        void ui.streak.offsetWidth;
        ui.streak.classList.add('is-hit');
      }
    } else {
      ui.streak.classList.remove('is-on');
    }
  }

  // ────────────────────────────── update ──────────────────────────────
  function update(dt, t) {
    game.time = t;

    if (coach.active && coach.hold > 0) {
      coach.hold -= dt;
      if (coach.hold <= 0) {
        coach.hold = 0;
        if (coach.closing) coachRetire();
        else setCoach(COACH_AIM[0], COACH_AIM[1]);
      }
    }

    // slow, fast-decaying kick instead of a high-frequency buzz
    shakeMag *= Math.exp(-13 * dt);
    if (shakeMag < 0.03) shakeMag = 0;
    shakeX = Math.sin(t * 33) * shakeMag;
    shakeY = Math.cos(t * 24) * shakeMag * 0.8;

    var target = focusY() + game.blocks.length * S;
    camTarget = target;
    var k = 1 - Math.exp(-9 * dt);
    if (game.state === 'start') { camY = target; } else { camY = lerp(camY, target, k); }

    for (var i = 0; i < game.blocks.length; i++) {
      if (game.blocks[i].pop > 0) game.blocks[i].pop = Math.max(0, game.blocks[i].pop - dt * 4.2);
    }

    if (game.state === 'playing' && game.moving) {
      var m = game.moving;
      m.age += dt;
      m.t += m.dir * m.speed * dt;
      if (m.t > m.amp) { m.t = m.amp; m.dir = -1; }
      else if (m.t < -m.amp) { m.t = -m.amp; m.dir = 1; }
    }

    for (var d = game.debris.length - 1; d >= 0; d--) {
      var db = game.debris[d];
      db.life -= dt;
      if (db.life <= 0) { game.debris.splice(d, 1); continue; }
      db.vy += 1600 * dt;
      db.dy += db.vy * dt;
      db.dx += db.vx * dt;
      db.rot += db.vrx * dt;
    }

    for (var s = game.sparks.length - 1; s >= 0; s--) {
      var sp = game.sparks[s];
      sp.life -= dt;
      if (sp.life <= 0) { game.sparks.splice(s, 1); continue; }
      sp.vy += 720 * dt;
      sp.vx *= 1 - 1.6 * dt;
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
    }

    for (var x = game.texts.length - 1; x >= 0; x--) {
      var tx = game.texts[x];
      tx.life -= dt;
      if (tx.life <= 0) { game.texts.splice(x, 1); continue; }
      tx.y -= 46 * dt;
    }

    for (var f = game.flashes.length - 1; f >= 0; f--) {
      var fl = game.flashes[f];
      fl.life -= dt;
      if (fl.life <= 0) game.flashes.splice(f, 1);
    }

    if (game.state === 'dying' && t - game.overAt > 0.82) endRun();
  }

  // ────────────────────────────── render ──────────────────────────────
  function buildBackdrop(pal) {
    var key = W + 'x' + H + '(' + (pal.bg1[0] | 0) + ',' + (pal.bg1[1] | 0) + ',' + (pal.bg1[2] | 0) + ')';
    if (!bgLayer || !bgCtx) return false;
    if (key === bgKey) return true;
    bgKey = key;
    if (bgLayer.width !== Math.round(W * DPR) || bgLayer.height !== Math.round(H * DPR)) {
      bgLayer.width = Math.round(W * DPR);
      bgLayer.height = Math.round(H * DPR);
    }
    bgCtx.setTransform(DPR, 0, 0, DPR, 0, 0);
    var g = bgCtx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, shade(pal.bg1, 1));
    g.addColorStop(1, shade(pal.bg2, 1));
    bgCtx.fillStyle = g;
    bgCtx.fillRect(0, 0, W, H);

    var cy = H * 0.52;
    var rg = bgCtx.createRadialGradient(W / 2, cy, 0, W / 2, cy, Math.max(W, H) * 0.62);
    rg.addColorStop(0, rgba(pal.glow, 0.34));
    rg.addColorStop(0.45, rgba(pal.glow, 0.1));
    rg.addColorStop(1, rgba(pal.glow, 0));
    bgCtx.fillStyle = rg;
    bgCtx.fillRect(0, 0, W, H);
    return true;
  }

  function drawBackground(t, pal) {
    if (buildBackdrop(pal)) {
      ctx.drawImage(bgLayer, 0, 0, W, H);
    } else {
      var g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, shade(pal.bg1, 1));
      g.addColorStop(1, shade(pal.bg2, 1));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    // drifting dust: one path, one fill
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.17)';
    ctx.beginPath();
    var drift = (camY * 0.06) % H;
    for (var i = 0; i < dust.length; i++) {
      var p = dust[i];
      var yy = (p.y * H + t * p.sp * 60 - drift) % H;
      if (yy < 0) yy += H;
      ctx.moveTo(p.x * W + p.r, yy);
      ctx.arc(p.x * W, yy, p.r, 0, TAU);
    }
    ctx.fill();
    ctx.restore();
  }

  function glowAt(cx, cy, r, color) {
    var key = (color[0] | 0) + ',' + (color[1] | 0) + ',' + (color[2] | 0) + ',' + (r | 0);
    if (key !== glowKey) {
      glowKey = key;
      glowGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
      glowGrad.addColorStop(0, rgba(color, 0.5));
      glowGrad.addColorStop(0.45, rgba(color, 0.16));
      glowGrad.addColorStop(1, rgba(color, 0));
    }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(cx, cy);
    ctx.scale(1, 0.5);
    ctx.fillStyle = glowGrad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  function drawBestMarker(pal) {
    if (!game.bestH || game.bestH < 1) return;
    if (game.beatsBest) return;
    var y = camY - game.bestH * S;
    if (y < 30 || y > H - 24) return;
    var x0 = W * 0.22, x1 = W * 0.78;
    ctx.save();
    ctx.strokeStyle = rgba(pal.block, 0.32);
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 11]);
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.lineTo(x1, y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = rgba(pal.block, 0.72);
    ctx.font = '700 10px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('B E S T', x0, y - 9);
    ctx.restore();
  }

  // The perfect window, projected onto the face the slab is about to land on.
  // Drawn after the slab and additively, so the line reads through it as you
  // line the two up instead of being hidden by it.
  function drawCoachTarget() {
    if (!coach.active || game.state !== 'playing' || !game.moving) return;
    var base = topBlock();
    var m = game.moving;
    var y = game.blocks.length;   // world height of the surface being landed on
    var tol = 0.12;               // must match the perfect window in drop()
    var xAxis = m.axis === 'x';
    var x0 = base.cx - base.sx / 2, x1 = base.cx + base.sx / 2;
    var z0 = base.cz - base.sz / 2, z1 = base.cz + base.sz / 2;

    function seg(t, ext, rise) {
      var e = ext || 0, yy = y + (rise || 0);
      if (xAxis) {
        var gx = base.cx + t;
        return [px(gx, z0 - e), py(gx, z0 - e, yy), px(gx, z1 + e), py(gx, z1 + e, yy)];
      }
      var gz = base.cz + t;
      return [px(x0 - e, gz), py(x0 - e, gz, yy), px(x1 + e, gz), py(x1 + e, gz, yy)];
    }

    var pulse = reduceMotion ? 0.86 : 0.72 + 0.28 * Math.sin(game.time * 3.6);
    var lo = seg(-tol, 0), hi = seg(tol, 0), mid = seg(0, 0.07);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // A soft beam standing on the line. Without it the marker reads as another
    // edge highlight on the slab; with it the eye finds the target from across
    // the screen and the slab visibly passes through it on the way past.
    var bLo = seg(-tol, 0.05, 0), bHi = seg(tol, 0.05, 0);
    var tLo = seg(-tol, 0.05, 1.3), tHi = seg(tol, 0.05, 1.3);
    var beam = ctx.createLinearGradient(
      (bLo[0] + bHi[0]) / 2, (bLo[1] + bHi[1]) / 2,
      (tLo[0] + tHi[0]) / 2, (tLo[1] + tHi[1]) / 2
    );
    beam.addColorStop(0, 'rgba(186,216,255,' + (0.26 * pulse).toFixed(3) + ')');
    beam.addColorStop(0.55, 'rgba(186,216,255,' + (0.1 * pulse).toFixed(3) + ')');
    beam.addColorStop(1, 'rgba(186,216,255,0)');
    ctx.beginPath();
    ctx.moveTo(bLo[0], bLo[1]);
    ctx.lineTo(bHi[0], bHi[1]);
    ctx.lineTo(tHi[0], tHi[1]);
    ctx.lineTo(tLo[0], tLo[1]);
    ctx.closePath();
    ctx.fillStyle = beam;
    ctx.fill();

    // the window itself
    ctx.beginPath();
    ctx.moveTo(lo[0], lo[1]);
    ctx.lineTo(lo[2], lo[3]);
    ctx.lineTo(hi[2], hi[3]);
    ctx.lineTo(hi[0], hi[1]);
    ctx.closePath();
    ctx.fillStyle = 'rgba(198,224,255,' + (0.3 * pulse).toFixed(3) + ')';
    ctx.fill();

    // its edges
    ctx.strokeStyle = 'rgba(215,234,255,' + (0.72 * pulse).toFixed(3) + ')';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(lo[0], lo[1]);
    ctx.lineTo(lo[2], lo[3]);
    ctx.moveTo(hi[0], hi[1]);
    ctx.lineTo(hi[2], hi[3]);
    ctx.stroke();

    // dead centre: a wide halo, then a crisp line on top
    ctx.beginPath();
    ctx.moveTo(mid[0], mid[1]);
    ctx.lineTo(mid[2], mid[3]);
    ctx.strokeStyle = 'rgba(150,190,255,' + (0.34 * pulse).toFixed(3) + ')';
    ctx.lineWidth = 10;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,' + (0.96 * pulse).toFixed(3) + ')';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.restore();
  }

  function drawBlock(cx, cz, sx, sz, y, h, color, glow, alpha) {
    if (sx <= 0.001 || sz <= 0.001) return;
    var q = quads(cx, cz, sx, sz, y, h);
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    if (glow) glowAt(px(cx, cz), py(cx, cz, y + h), S * 1.4, color);
    poly(q.left, shade(color, 0.8));
    poly(q.right, shade(color, 0.58));

    // dark seam along the bottom of the slab so stacked layers stay legible
    ctx.beginPath();
    ctx.moveTo(q.left[3][0], q.left[3][1]);
    ctx.lineTo(q.left[2][0], q.left[2][1]);
    ctx.lineTo(q.right[3][0], q.right[3][1]);
    ctx.strokeStyle = 'rgba(3,6,18,0.34)';
    ctx.lineWidth = 1;
    ctx.stroke();

    poly(q.top, shade(color, 1.18));

    // rim light on the top face
    ctx.beginPath();
    ctx.moveTo(q.top[0][0], q.top[0][1]);
    for (var e = 1; e < 4; e++) ctx.lineTo(q.top[e][0], q.top[e][1]);
    ctx.closePath();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  function render(t) {
    var pal = zoneAt(Math.max(0, game.blocks.length));
    drawBackground(t, pal);

    ctx.save();
    ctx.translate(shakeX, shakeY);

    drawBestMarker(pal);

    var blocks = game.blocks;
    var top = blocks.length - 1;
    var startIdx = Math.max(0, Math.floor((camY - H - 260) / S));
    if (startIdx > top) startIdx = top;

    for (var i = startIdx; i <= top; i++) {
      var b = blocks[i];
      var depth = clamp((top - i) / 16, 0, 1);
      var k = (1 - depth * 0.16) * (i % 2 ? 1.045 : 1);
      var c = b.gold ? hexRgb(GOLD) : pal.block;
      var col = [c[0] * k, c[1] * k, c[2] * k];
      var h = 1 + (b.pop || 0) * 0.1;
      drawBlock(b.cx, b.cz, b.sx, b.sz, i, h, col, !!b.gold, 1);
    }

    // moving block
    if (game.moving && game.state === 'playing') {
      var m = game.moving;
      var base = topBlock();
      var mcx = base.cx + (m.axis === 'x' ? m.t : 0);
      var mcz = base.cz + (m.axis === 'z' ? m.t : 0);
      var mc = m.gold ? hexRgb(GOLD) : pal.block;
      drawBlock(mcx, mcz, base.sx, base.sz, game.blocks.length + 0.05, 1, mc, true, 1);
    }

    drawCoachTarget();

    // debris
    for (var d = 0; d < game.debris.length; d++) {
      var db = game.debris[d];
      var a = clamp(db.life / db.ttl, 0, 1);
      ctx.globalAlpha = a;
      var camShift = camY - db.c0;
      var faces = [['left', 0.72], ['right', 0.54], ['top', 1.1]];
      for (var fi = 0; fi < faces.length; fi++) {
        var pts = db.faces[faces[fi][0]];
        var cx0 = 0, cy0 = 0, n = pts.length;
        for (var p = 0; p < n; p++) { cx0 += pts[p][0]; cy0 += pts[p][1]; }
        cx0 /= n; cy0 /= n;
        var cos = Math.cos(db.rot), sin = Math.sin(db.rot);
        var moved = [];
        for (var q2 = 0; q2 < n; q2++) {
          var dx = pts[q2][0] - cx0, dy = pts[q2][1] - cy0;
          moved.push([
            cx0 + dx * cos - dy * sin + db.dx,
            cy0 + dx * sin + dy * cos + db.dy + camShift
          ]);
        }
        poly(moved, shade(db.color, faces[fi][1]));
      }
      ctx.globalAlpha = 1;
    }

    // perfect flashes
    for (var f = 0; f < game.flashes.length; f++) {
      var fl = game.flashes[f];
      var fa = clamp(fl.life / fl.ttl, 0, 1);
      var grow = (1 - fa) * 0.35;
      var q3 = quads(fl.cx, fl.cz, fl.sx + grow, fl.sz + grow, fl.y, 0.01);
      ctx.save();
      ctx.globalAlpha = fa * 0.5;
      ctx.strokeStyle = 'rgba(255,255,255,1)';
      ctx.lineWidth = 1.5 + fa * 1.5;
      ctx.beginPath();
      ctx.moveTo(q3.top[0][0], q3.top[0][1]);
      for (var z2 = 1; z2 < 4; z2++) ctx.lineTo(q3.top[z2][0], q3.top[z2][1]);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }

    // sparks
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (var s2 = 0; s2 < game.sparks.length; s2++) {
      var sk = game.sparks[s2];
      var sa = clamp(sk.life / sk.ttl, 0, 1);
      ctx.globalAlpha = sa;
      ctx.fillStyle = 'rgb(' + (sk.color[0] | 0) + ',' + (sk.color[1] | 0) + ',' + (sk.color[2] | 0) + ')';
      ctx.beginPath();
      ctx.arc(sk.x, sk.y + (camY - sk.c0), sk.size * sa, 0, TAU);
      ctx.fill();
    }
    ctx.restore();

    // floating text
    ctx.save();
    ctx.textBaseline = 'middle';
    for (var t2 = 0; t2 < game.texts.length; t2++) {
      var tx = game.texts[t2];
      var ta = clamp(tx.life / tx.ttl, 0, 1);
      ctx.textAlign = tx.align;
      ctx.globalAlpha = Math.min(1, ta * 1.6);
      ctx.fillStyle = tx.color;
      ctx.font = '800 ' + tx.size + 'px ui-sans-serif, system-ui, sans-serif';
      ctx.fillText(tx.text, tx.x, tx.y + (camY - tx.c0));
    }
    ctx.restore();

    ctx.restore();

    // top / bottom fade so the tower melts into the dark
    var fade = ctx.createLinearGradient(0, 0, 0, H * 0.16);
    fade.addColorStop(0, rgba(pal.bg1, 0.95));
    fade.addColorStop(1, rgba(pal.bg1, 0));
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, W, H * 0.16);
  }

  // ────────────────────────────── loop ──────────────────────────────
  var last = 0;
  function frame(ts) {
    var t = ts / 1000;
    var dt = last ? t - last : 0.016;
    last = t;
    if (dt > 0.06) dt = 0.06;
    update(dt, t);
    render(t);
    requestAnimationFrame(frame);
  }

  // ────────────────────────────── input ──────────────────────────────
  function press(e) {
    Sound.init();
    if (e && e.target && e.target.closest && e.target.closest('button')) return;
    if (game.state === 'start') { startRun(); return; }
    if (game.state === 'playing') { drop(); return; }
    if (game.state === 'over' && game.time > game.lockUntil) { startRun(); return; }
  }

  function onPointer(e) {
    if (e.cancelable) e.preventDefault();
    press(e);
  }

  window.addEventListener('pointerdown', onPointer, { passive: false });
  window.addEventListener('keydown', function (e) {
    if (e.repeat) return;
    if (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter' || e.key === ' ') {
      e.preventDefault();
      press(null);
    } else if (e.code === 'KeyM') {
      toggleMute();
    } else if (e.code === 'KeyR') {
      if (game.state === 'over' || game.state === 'playing') startRun();
    }
  });
  window.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  document.getElementById('play-start').addEventListener('pointerdown', function (e) {
    e.stopPropagation();
    e.currentTarget.blur();
    startRun();
  });
  document.getElementById('play-again').addEventListener('pointerdown', function (e) {
    e.stopPropagation();
    e.currentTarget.blur();
    startRun();
  });

  function toggleMute() {
    var m = !Sound.isMuted();
    Sound.setMuted(m);
    ui.mute.classList.toggle('is-off', m);
    store.set('spire.muted', m);
  }
  ui.mute.addEventListener('pointerdown', function (e) {
    e.stopPropagation();
    toggleMute();
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) last = 0;
  });

  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', function () { setTimeout(resize, 120); });

  // ────────────────────────────── boot ──────────────────────────────
  (function boot() {
    var muted = store.get('spire.muted', false);
    if (muted) { Sound.setMuted(true); ui.mute.classList.add('is-off'); }
    ui.best.textContent = String(game.best);
    game.blocks = demoBlocks();
    resize();
    requestAnimationFrame(frame);
  })();
})();
