'use strict';

// Boots the real game code inside a Node VM with a stubbed DOM and canvas,
// so the simulation, scoring and input rules can be tested without a browser.
//
// The test API is injected into the source string at load time; nothing in
// js/game.js ships with a debug hook.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');

function makeCtx() {
  const target = {};
  return new Proxy(target, {
    get(o, k) {
      if (k in o) return o[k];
      if (k === 'createLinearGradient' || k === 'createRadialGradient') {
        return () => ({ addColorStop() {} });
      }
      return () => {};
    },
    set(o, k, v) {
      o[k] = v;
      return true;
    }
  });
}

function makeEl(id) {
  const el = {
    id,
    textContent: '',
    offsetWidth: 1,
    style: {},
    _classes: new Set(),
    classList: {
      add: (...c) => c.forEach((x) => el._classes.add(x)),
      remove: (...c) => c.forEach((x) => el._classes.delete(x)),
      toggle: (c, on) => (on ? el._classes.add(c) : el._classes.delete(c)),
      contains: (c) => el._classes.has(c)
    },
    addEventListener() {},
    blur() {},
    closest() {
      return null;
    }
  };
  return el;
}

const HOOK =
  'window.__T = {\n' +
  '  get game(){ return game; },\n' +
  '  get moving(){ return game.moving; },\n' +
  '  get ui(){ return ui; },\n' +
  '  drop: function(){ drop(); },\n' +
  '  start: function(){ startRun(); },\n' +
  '  step: function(dt, t){ update(dt, t); }\n' +
  '};\n';

function boot(opts) {
  opts = opts || {};
  const ctx = makeCtx();
  const els = {};
  const canvas = {
    width: 0,
    height: 0,
    style: {},
    getContext: () => ctx,
    addEventListener() {}
  };

  const doc = {
    getElementById(id) {
      if (id === 'stage') return canvas;
      if (!els[id]) els[id] = makeEl(id);
      return els[id];
    },
    createElement() {
      return { width: 0, height: 0, style: {}, getContext: () => ctx };
    },
    addEventListener() {},
    hidden: false
  };

  const storeMap = opts.storeMap || new Map();
  const storage = {
    getItem: (k) => (storeMap.has(k) ? storeMap.get(k) : null),
    setItem: (k, v) => storeMap.set(k, String(v))
  };

  let raf = null;
  const win = {
    devicePixelRatio: 1,
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener() {},
    requestAnimationFrame(f) {
      raf = f;
      return 1;
    },
    localStorage: storage,
    document: doc,
    matchMedia: null
  };

  const sandbox = {
    window: win,
    document: doc,
    performance: { now: () => sandbox.__t },
    Math,
    Date,
    JSON,
    parseInt,
    parseFloat,
    isNaN,
    console,
    setTimeout: () => 0,
    clearTimeout: () => {},
    requestAnimationFrame: win.requestAnimationFrame,
    localStorage: storage,
    __t: 0
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);

  const audioSrc = fs.readFileSync(path.join(ROOT, 'js', 'audio.js'), 'utf8');
  vm.runInContext(audioSrc, sandbox, { filename: 'js/audio.js' });

  // Optional spy so tests can assert on which sounds fired.
  const sound = [];
  if (opts.spySound) {
    const spy = {
      init() {},
      setMuted() {},
      isMuted() { return false; },
      drop() { sound.push('drop'); },
      perfect(streak) { sound.push('perfect:' + streak); },
      gold() { sound.push('gold'); },
      zone() { sound.push('zone'); },
      best() { sound.push('best'); },
      fail() { sound.push('fail'); },
      graze(k) { sound.push('graze:' + Number(k).toFixed(3)); }
    };
    sandbox.Sound = spy;
    win.Sound = spy;
  }

  const gameSrc = fs.readFileSync(path.join(ROOT, 'js', 'game.js'), 'utf8');
  const patched = gameSrc.replace('  (function boot() {', HOOK + '  (function boot() {');
  if (patched === gameSrc) {
    throw new Error('test hook injection failed: the boot marker in js/game.js moved');
  }
  vm.runInContext(patched, sandbox, { filename: 'js/game.js' });

  sandbox.__t = 16;
  if (raf) {
    const first = raf;
    raf = null;
    first(16);
  }

  let t = sandbox.__t / 1000;
  const api = win.__T;

  function advance(dt) {
    dt = dt || 1 / 60;
    t += dt;
    sandbox.__t = t * 1000;
    api.step(dt, t);
  }

  function advanceFor(seconds) {
    const step = 1 / 60;
    const n = Math.ceil(seconds / step);
    for (let i = 0; i < n; i++) advance(step);
  }

  return { api, sound, advance, advanceFor };
}

module.exports = { boot, ROOT };
