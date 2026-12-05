/* SPIRE — tiny WebAudio synth. No assets, no dependencies. */
var Sound = (function () {
  'use strict';

  var ac = null;
  var master = null;
  var ready = false;
  var muted = false;
  var VOLUME = 0.42;
  var noiseBuffer = null;

  function ensure() {
    if (ac) {
      if (ac.state === 'suspended') ac.resume();
      return true;
    }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      ac = new AC();
      master = ac.createGain();
      master.gain.value = muted ? 0 : VOLUME;
      master.connect(ac.destination);
      return true;
    } catch (e) {
      ac = null;
      return false;
    }
  }

  function noise() {
    if (!noiseBuffer) {
      var len = Math.floor(ac.sampleRate * 0.5);
      noiseBuffer = ac.createBuffer(1, len, ac.sampleRate);
      var d = noiseBuffer.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    return noiseBuffer;
  }

  function env(gainNode, t0, dur, peak, attack) {
    var a = attack == null ? 0.008 : attack;
    gainNode.gain.setValueAtTime(0.0001, t0);
    gainNode.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + a);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  }

  function tone(freq, dur, type, peak, slideTo, delay) {
    if (!ready || muted) return;
    var t0 = ac.currentTime + (delay || 0);
    var o = ac.createOscillator();
    var g = ac.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    env(g, t0, dur, peak == null ? 0.16 : peak);
    o.connect(g);
    g.connect(master);
    o.start(t0);
    o.stop(t0 + dur + 0.06);
  }

  function hit(dur, peak, cutoff, delay) {
    if (!ready || muted) return;
    var t0 = ac.currentTime + (delay || 0);
    var src = ac.createBufferSource();
    src.buffer = noise();
    var f = ac.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(cutoff, t0);
    f.Q.value = 0.9;
    var g = ac.createGain();
    env(g, t0, dur, peak, 0.004);
    src.connect(f);
    f.connect(g);
    g.connect(master);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

  // pentatonic ladder for climbing perfect streaks
  var LADDER = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51, 1567.98, 1760.0];

  return {
    init: function () {
      if (ensure()) ready = true;
    },
    setMuted: function (m) {
      muted = !!m;
      if (master) master.gain.value = muted ? 0 : VOLUME;
    },
    isMuted: function () { return muted; },

    drop: function () {
      tone(180, 0.1, 'triangle', 0.16, 110);
      hit(0.05, 0.1, 1400);
    },
    perfect: function (streak) {
      var i = Math.min(streak - 1, LADDER.length - 1);
      var f = LADDER[Math.max(0, i)];
      tone(f, 0.13, 'triangle', 0.16);
      tone(f * 1.5, 0.16, 'sine', 0.1, null, 0.045);
      hit(0.045, 0.06, 3200);
    },
    gold: function () {
      var seq = [784, 988, 1175, 1568];
      for (var i = 0; i < seq.length; i++) tone(seq[i], 0.16, 'triangle', 0.11, null, i * 0.055);
    },
    zone: function () {
      tone(300, 0.55, 'sine', 0.11, 900);
      hit(0.3, 0.05, 2600);
    },
    best: function () {
      tone(660, 0.14, 'sine', 0.12);
      tone(990, 0.26, 'triangle', 0.12, null, 0.1);
    },
    // near-miss: a filtered noise swipe that rises with how close you came
    graze: function (intensity) {
      if (!ready || muted) return;
      var k = clamp01(intensity || 0);
      var t0 = ac.currentTime;
      var src = ac.createBufferSource();
      src.buffer = noise();
      var f = ac.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = 1.2;
      f.frequency.setValueAtTime(360 + 240 * k, t0);
      f.frequency.exponentialRampToValueAtTime(2500 + 900 * k, t0 + 0.15);
      var g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.09 + 0.1 * k, t0 + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.24);
      src.connect(f);
      f.connect(g);
      g.connect(master);
      src.start(t0);
      src.stop(t0 + 0.26);
    },
    fail: function () {
      tone(220, 0.5, 'sawtooth', 0.13, 55);
      tone(110, 0.6, 'triangle', 0.1, 40, 0.04);
      hit(0.34, 0.1, 700);
    }
  };
})();
