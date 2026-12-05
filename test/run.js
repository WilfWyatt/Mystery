'use strict';

// node test/run.js
//
// Covers the input guard (a stray or double tap must never end a run) and the
// near-miss whoosh, plus a regression check that missing still ends the run.

const { boot } = require('./harness');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log('  ok   ' + name);
    passed++;
  } catch (err) {
    console.log('  FAIL ' + name);
    console.log('       ' + err.message);
    failed++;
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function eq(actual, expected, what) {
  if (actual !== expected) {
    throw new Error((what || 'value') + ': expected ' + JSON.stringify(expected) +
      ', got ' + JSON.stringify(actual));
  }
}

// Drive the slab to the middle of its sweep: a perfect drop.
function toCentre(h) {
  const m = h.api.moving;
  let guard = 0;
  while (Math.abs(m.t) > 0.02 && guard++ < 600) h.advance(1 / 60);
  if (Math.abs(m.t) > 0.02) throw new Error('slab never reached the centre');
}

// Size of the slab along the axis it is currently sweeping on.
function spanOf(h) {
  const g = h.api.game;
  const m = h.api.moving;
  const base = g.blocks[g.blocks.length - 1];
  return m.axis === 'x' ? base.sx : base.sz;
}

console.log('\nSPIRE — input guard & near miss\n');

test('a double tap in the same frame cannot end the run', () => {
  const h = boot({ spySound: true });
  h.api.start();
  toCentre(h);
  h.api.drop();
  const placed = h.api.game.blocks.length;
  h.api.drop(); // second half of the tap
  eq(h.api.game.state, 'playing', 'state after the stray tap');
  eq(h.api.game.blocks.length, placed, 'blocks placed by one gesture');
});

test('one gesture places exactly one block, however many taps it emits', () => {
  const h = boot({ spySound: true });
  h.api.start();
  toCentre(h);
  const before = h.api.game.blocks.length;
  h.api.drop();
  h.api.drop();
  h.api.drop();
  eq(h.api.game.blocks.length, before + 1, 'blocks placed');
  eq(h.api.game.state, 'playing', 'state');
});

test('a stray tap just after the cooldown still cannot kill', () => {
  const h = boot({ spySound: true });
  h.api.start();
  toCentre(h);
  h.api.drop();
  h.advanceFor(0.16); // past the 120ms cooldown, still inside the 300ms guard
  h.api.drop();
  eq(h.api.game.state, 'playing', 'state after the stray tap');
});

test('a perfect drop still counts and extends the streak', () => {
  const h = boot({ spySound: true });
  h.api.start();
  toCentre(h);
  h.api.drop();
  eq(h.api.game.streak, 1, 'streak');
  assert(h.sound.indexOf('perfect:1') !== -1, 'expected the perfect sound, got: ' + h.sound.join(', '));
});

test('missing on purpose after the guard window still ends the run', () => {
  const h = boot({ spySound: true });
  h.api.start();
  h.advanceFor(0.4); // guard window has expired
  h.api.moving.t = h.api.moving.amp; // slab parked right on the edge
  h.api.drop();
  eq(h.api.game.state, 'dying', 'state after a deliberate miss');
});

test('scraping past a block plays the graze whoosh', () => {
  const h = boot({ spySound: true });
  h.api.start();
  h.advanceFor(0.4);
  h.api.moving.t = spanOf(h) - 0.12; // survives, but only just
  h.api.drop();
  eq(h.api.game.state, 'playing', 'state');
  assert(h.sound.some((s) => s.indexOf('graze:') === 0),
    'expected a graze sound, got: ' + h.sound.join(', '));
});

test('the whoosh rises as the escape gets closer', () => {
  const tight = boot({ spySound: true });
  tight.api.start();
  tight.advanceFor(0.4);
  tight.api.moving.t = spanOf(tight) - 0.09;
  tight.api.drop();
  const tightCall = tight.sound.find((s) => s.indexOf('graze:') === 0);

  const loose = boot({ spySound: true });
  loose.api.start();
  loose.advanceFor(0.4);
  loose.api.moving.t = spanOf(loose) - 0.24;
  loose.api.drop();
  const looseCall = loose.sound.find((s) => s.indexOf('graze:') === 0);

  assert(tightCall && looseCall, 'both drops should graze: ' + tight.sound + ' / ' + loose.sound);
  const tightK = Number(tightCall.split(':')[1]);
  const looseK = Number(looseCall.split(':')[1]);
  assert(tightK > looseK, 'tighter escape should be more intense (got ' + tightK + ' vs ' + looseK + ')');
});

test('a clean landing does not play the whoosh', () => {
  const h = boot({ spySound: true });
  h.api.start();
  toCentre(h);
  h.api.drop();
  assert(!h.sound.some((s) => s.indexOf('graze:') === 0),
    'clean drop should not graze: ' + h.sound.join(', '));
});

test('the coach shows on the first run and points at the centre', () => {
  const h = boot({ spySound: true });
  eq(h.api.ui.coach.classList.contains('is-on'), false, 'coach before the first run');
  h.api.start();
  eq(h.api.ui.coach.classList.contains('is-on'), true, 'coach on the first run');
  assert(/bright line/.test(h.api.ui.coachText.textContent),
    'coach should point at the line, got: ' + h.api.ui.coachText.textContent);
});

test('a perfect explains the payoff, then the coach retires for good', () => {
  const storeMap = new Map();
  const h = boot({ spySound: true, storeMap });
  h.api.start();
  toCentre(h);
  h.api.drop();
  eq(h.api.ui.coachEyebrow.textContent, 'Perfect', 'eyebrow after a perfect');
  eq(h.api.ui.coach.classList.contains('is-on'), true, 'coach while the payoff shows');

  h.advanceFor(3);
  eq(h.api.ui.coach.classList.contains('is-on'), false, 'coach after the payoff expires');

  h.api.start();
  eq(h.api.ui.coach.classList.contains('is-on'), false, 'coach on the next run');

  const later = boot({ spySound: true, storeMap });
  later.api.start();
  eq(later.api.ui.coach.classList.contains('is-on'), false, 'coach in a fresh session');
});

test('two off-centre drops still retire the coach', () => {
  const h = boot({ spySound: true });
  h.api.start();
  h.advanceFor(0.4);
  h.api.moving.t = spanOf(h) - 0.3; // survives, clearly not perfect
  h.api.drop();
  eq(h.api.ui.coachEyebrow.textContent, 'Off centre', 'eyebrow after a miss');
  eq(h.api.ui.coach.classList.contains('is-on'), true, 'coach keeps helping after one miss');

  h.advanceFor(0.6);
  h.api.moving.t = spanOf(h) - 0.3;
  h.api.drop();
  h.advanceFor(3);
  eq(h.api.ui.coach.classList.contains('is-on'), false, 'coach after the second miss');
});

test('a death ends the coach so it never nags', () => {
  const h = boot({ spySound: true });
  h.api.start();
  h.advanceFor(0.4);
  h.api.moving.t = h.api.moving.amp; // walks off the edge
  h.api.drop();
  eq(h.api.game.state, 'dying', 'state');
  eq(h.api.ui.coach.classList.contains('is-on'), false, 'coach after a death');
});

console.log('\n  ' + passed + ' passed, ' + failed + ' failed\n');
process.exit(failed ? 1 : 0);
