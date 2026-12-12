import {FOUNTAIN_CENTER} from './fountain-show.js';

// Zero-download procedural Web Audio soundscape with studio-grade outdoor firework acoustics:
// - Custom stereo Osaka Bay / Grand Ring convolution reverb (2.8s outdoor echo tail)
// - Camera-yaw aware stereo panning so shells on the left/right boom from their true direction
// - Multi-layered firework synthesis: distant mortar thump, air-crack transient, deep sub-bass wave,
//   rolling sea-rumble tail, and style-specific sparkles (kamuro crackle shower, senrin rapid pops)
// - Distance-weighted ocean waves, fountain spray & skywalk evening breeze
const SPEED_OF_SOUND = 340.0;
const STORAGE_KEY = 'expoWalkAudioPrefs_v1';
const BGM_URL = './bgm.mp3?v=night-show-11';

function loadPrefs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {bgmVolume: 0.55, sfxVolume: 0.80, userMuted: false};
    const p = JSON.parse(raw);
    return {
      bgmVolume: typeof p.bgmVolume === 'number' ? Math.max(0, Math.min(1, p.bgmVolume)) : 0.55,
      sfxVolume: typeof p.sfxVolume === 'number' ? Math.max(0, Math.min(1, p.sfxVolume)) : 0.80,
      userMuted: !!p.userMuted,
    };
  } catch {
    return {bgmVolume: 0.55, sfxVolume: 0.80, userMuted: false};
  }
}

function savePrefs(prefs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {}
}

export function createSoundscape() {
  const prefs = loadPrefs();
  let ctx = null;
  let master = null;
  let compressor = null;
  let dryBus = null;
  let reverbSend = null;
  let convolver = null;
  let warmShaper = null;
  let pinkNoiseBuf = null;
  let whiteNoiseBuf = null;
  let crackleNoiseBuf = null;
  let waveGain = null, waveFilter = null;
  let fountainGain = null, fountainFilter = null;
  let breezeGain = null;
  let bgmEl = null, bgmSource = null, bgmGain = null;
  let bgmAvailable = true;
  let enabled = false;
  let hiddenMuted = false;
  let bgmVolume = prefs.bgmVolume;
  let sfxVolume = prefs.sfxVolume;
  let userMuted = prefs.userMuted;
  const listener = {x: 427, y: 2, z: -60, yaw: 0};
  const pendingTimers = new Set();
  let activeBurstVoices = 0;

  function buildPinkBuffer(audioCtx, seconds = 3.0) {
    const len = Math.floor(audioCtx.sampleRate * seconds);
    const buffer = audioCtx.createBuffer(2, len, audioCtx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
        data[i] = Math.max(-1, Math.min(1, pink));
      }
    }
    return buffer;
  }

  function buildWhiteBuffer(audioCtx, seconds = 2.0) {
    const len = Math.floor(audioCtx.sampleRate * seconds);
    const buffer = audioCtx.createBuffer(2, len, audioCtx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  // Dense sparkling crackle texture (sharp random micro-impulses for authentic kamuro/willow fizz)
  function buildCrackleBuffer(audioCtx, seconds = 2.0) {
    const len = Math.floor(audioCtx.sampleRate * seconds);
    const buffer = audioCtx.createBuffer(2, len, audioCtx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const r = Math.random();
        if (r > 0.9945) {
          const amp = 0.45 + Math.random() * 0.55;
          const sign = Math.random() < 0.5 ? -1 : 1;
          for (let k = 0; k < 28 && i + k < len; k++) {
            data[i + k] += sign * amp * Math.exp(-k * 0.24) * (Math.random() * 0.6 + 0.4);
          }
        }
      }
      for (let i = 0; i < len; i++) data[i] = Math.max(-1, Math.min(1, data[i]));
    }
    return buffer;
  }

  // Synthesize an expansive 2.8s outdoor bay + Grand Ring architectural stereo reverb IR
  function buildOutdoorReverbIR(audioCtx) {
    const sr = audioCtx.sampleRate;
    const dur = 2.85;
    const len = Math.floor(sr * dur);
    const ir = audioCtx.createBuffer(2, len, sr);
    // Early reflections (sea surface bounce + Grand Ring wooden structure reflections)
    const taps = [
      [0.055, 0.36, 0.32],
      [0.145, 0.26, 0.31],
      [0.240, 0.22, 0.18],
      [0.390, 0.16, 0.20],
      [0.580, 0.11, 0.10],
    ];
    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        // Air absorbs high frequencies rapidly with distance -> progressively darker rumble tail
        const cutoff = Math.max(0.015, 0.28 * Math.exp(-t * 1.45));
        const w = Math.random() * 2 - 1;
        lp += cutoff * (w - lp);
        const env = Math.pow(1 - t / dur, 2.2) * Math.exp(-t * 1.35);
        // Subtle open-water rolling swell modulation
        const swell = 0.78 + 0.22 * Math.sin(t * 11.5 + ch * 1.9);
        data[i] = lp * env * swell * 0.72;
      }
      for (const [sec, gainL, gainR] of taps) {
        const idx = Math.floor(sec * sr);
        const g = ch === 0 ? gainL : gainR;
        for (let k = 0; k < 240 && idx + k < len; k++) {
          data[idx + k] += (Math.random() * 2 - 1) * g * Math.exp(-k * 0.025);
        }
      }
    }
    return ir;
  }

  function buildSoftClipCurve() {
    const n = 512, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = Math.tanh(x * 2.4);
    }
    return curve;
  }

  function makeLoop(buf) {
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    return src;
  }

  function initAudio() {
    if (ctx) return true;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    ctx = new AudioCtx();
    pinkNoiseBuf = buildPinkBuffer(ctx, 3.0);
    whiteNoiseBuf = buildWhiteBuffer(ctx, 2.0);
    crackleNoiseBuf = buildCrackleBuffer(ctx, 2.0);

    warmShaper = ctx.createWaveShaper();
    warmShaper.curve = buildSoftClipCurve();
    warmShaper.oversample = '2x';

    // Mastering chain: gentle bass weight + smooth high shelf -> compressor -> master gain
    const lowShelf = ctx.createBiquadFilter();
    lowShelf.type = 'lowshelf';
    lowShelf.frequency.value = 115;
    lowShelf.gain.value = 3.5;

    const harshCut = ctx.createBiquadFilter();
    harshCut.type = 'peaking';
    harshCut.frequency.value = 3400;
    harshCut.Q.value = 1.2;
    harshCut.gain.value = -3.0;

    compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -12;
    compressor.knee.value = 20;
    compressor.ratio.value = 6.5;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.24;

    master = ctx.createGain();
    master.gain.value = 0.0001;

    dryBus = ctx.createGain();
    dryBus.gain.value = 1.0;

    convolver = ctx.createConvolver();
    convolver.buffer = buildOutdoorReverbIR(ctx);
    reverbSend = ctx.createGain();
    reverbSend.gain.value = 0.68;

    dryBus.connect(lowShelf);
    reverbSend.connect(convolver);
    convolver.connect(lowShelf);
    lowShelf.connect(harshCut);
    harshCut.connect(compressor);
    compressor.connect(master);
    master.connect(ctx.destination);

    // 1. Ocean wave surf layer
    const waveSrc = makeLoop(pinkNoiseBuf);
    waveFilter = ctx.createBiquadFilter();
    waveFilter.type = 'lowpass';
    waveFilter.frequency.value = 320;
    waveFilter.Q.value = 0.75;
    waveGain = ctx.createGain();
    waveGain.gain.value = 0.0;
    waveSrc.connect(waveFilter);
    waveFilter.connect(waveGain);
    waveGain.connect(dryBus);
    waveSrc.start();

    // 2. Water Plaza fountain spray layer
    const fSrc = makeLoop(pinkNoiseBuf);
    fountainFilter = ctx.createBiquadFilter();
    fountainFilter.type = 'bandpass';
    fountainFilter.frequency.value = 1280;
    fountainFilter.Q.value = 0.55;
    fountainGain = ctx.createGain();
    fountainGain.gain.value = 0.0;
    fSrc.connect(fountainFilter);
    fountainFilter.connect(fountainGain);
    fountainGain.connect(dryBus);
    fSrc.start();

    // 3. Gentle high-altitude breeze on the Grand Ring skywalk
    const bSrc = makeLoop(pinkNoiseBuf);
    const bFilter = ctx.createBiquadFilter();
    bFilter.type = 'bandpass';
    bFilter.frequency.value = 480;
    bFilter.Q.value = 1.5;
    breezeGain = ctx.createGain();
    breezeGain.gain.value = 0.0;
    bSrc.connect(bFilter);
    bFilter.connect(breezeGain);
    breezeGain.connect(dryBus);
    bSrc.start();

    // 4. Streaming seamless-loop Expo BGM routed through Web Audio GainNode
    //    (crucial so volume sliders work reliably on iOS Safari where audio.volume is read-only!)
    bgmGain = ctx.createGain();
    bgmGain.gain.value = 0.0001;
    bgmGain.connect(ctx.destination);
    bgmEl = new Audio(BGM_URL);
    bgmEl.loop = true;
    bgmEl.preload = 'auto';
    bgmEl.playsInline = true;
    bgmEl.crossOrigin = 'anonymous';
    bgmEl.addEventListener('error', () => { bgmAvailable = false; });
    try {
      bgmSource = ctx.createMediaElementSource(bgmEl);
      bgmSource.connect(bgmGain);
    } catch {
      bgmSource = null;
    }

    return true;
  }

  function persist() {
    savePrefs({bgmVolume, sfxVolume, userMuted});
  }

  function applyMasterGain() {
    if (!ctx || !master) return;
    const now = ctx.currentTime;
    const active = enabled && !hiddenMuted;
    const sfxTarget = active ? Math.max(0.0001, sfxVolume * 0.92) : 0.0001;
    master.gain.cancelScheduledValues(now);
    master.gain.setTargetAtTime(sfxTarget, now, 0.08);

    if (bgmGain) {
      const bgmTarget = (active && bgmVolume > 0.001) ? Math.max(0.0001, bgmVolume * 0.85) : 0.0001;
      bgmGain.gain.cancelScheduledValues(now);
      bgmGain.gain.setTargetAtTime(bgmTarget, now, active ? 0.14 : 0.07);
    }
    if (bgmEl && bgmAvailable) {
      if (!bgmSource) bgmEl.volume = active ? bgmVolume * 0.85 : 0;
      if (active && bgmVolume > 0.001) {
        if (bgmEl.paused) {
          bgmEl.play().catch(() => {});
        }
      } else if (!bgmEl.paused) {
        bgmEl.pause();
      }
    }
  }

  function setEnabled(next, fromUser = true) {
    enabled = !!next;
    if (fromUser) {
      userMuted = !enabled;
      persist();
    }
    if (enabled) {
      if (!initAudio()) {
        enabled = false;
        return false;
      }
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
    }
    applyMasterGain();
    return enabled;
  }

  function tryAutoStart() {
    if (enabled || userMuted) return false;
    return setEnabled(true, false);
  }

  function setBgmVolume(v) {
    bgmVolume = Math.max(0, Math.min(1, Number(v) || 0));
    persist();
    if (bgmVolume > 0 && !enabled) {
      setEnabled(true, true);
    } else {
      applyMasterGain();
    }
    return bgmVolume;
  }

  function setSfxVolume(v) {
    sfxVolume = Math.max(0, Math.min(1, Number(v) || 0));
    persist();
    if (sfxVolume > 0 && !enabled) {
      setEnabled(true, true);
    } else {
      applyMasterGain();
    }
    return sfxVolume;
  }

  function setHidden(hidden) {
    hiddenMuted = !!hidden;
    applyMasterGain();
  }

  function distanceTo(pos) {
    return Math.hypot(pos.x - listener.x, pos.y - listener.y, pos.z - listener.z);
  }

  // Compute left/right stereo pan (-0.85..+0.85) relative to camera heading (yaw)
  // Renderer coords: forward = (sin(yaw), -cos(yaw)), right = (cos(yaw), sin(yaw))
  function panFor(pos) {
    const dx = pos.x - listener.x;
    const dz = pos.z - listener.z;
    const len = Math.hypot(dx, dz) || 1;
    const rightDot = (dx * Math.cos(listener.yaw) + dz * Math.sin(listener.yaw)) / len;
    return Math.max(-0.85, Math.min(0.85, rightDot * 0.92));
  }

  function createPanner(panValue) {
    if (typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.value = panValue;
      return p;
    }
    return ctx.createGain();
  }

  function playLaunch(pos) {
    if (!enabled || hiddenMuted || !ctx || ctx.state !== 'running') return;
    const dist = distanceTo(pos);
    if (dist > 820) return;
    const vol = Math.min(0.28, 65 / (dist + 120));
    const pan = panFor(pos);
    const delayMs = Math.min(1800, Math.round((dist / SPEED_OF_SOUND) * 700));

    const id = setTimeout(() => {
      pendingTimers.delete(id);
      if (!enabled || hiddenMuted || !ctx || ctx.state !== 'running') return;
      const now = ctx.currentTime;
      const panner = createPanner(pan);
      panner.connect(dryBus);
      panner.connect(reverbSend);

      // 1. Distant deep mortar tube "thoomp!"
      const tube = ctx.createOscillator();
      tube.type = 'sine';
      tube.frequency.setValueAtTime(118 + Math.random() * 16, now);
      tube.frequency.exponentialRampToValueAtTime(42, now + 0.14);
      const tGain = ctx.createGain();
      tGain.gain.setValueAtTime(0.0001, now);
      tGain.gain.linearRampToValueAtTime(vol * 0.95, now + 0.008);
      tGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
      tube.connect(tGain);
      tGain.connect(panner);
      tube.start(now);
      tube.stop(now + 0.24);

      // 2. Soft ascending fizz tail ("shuuuu...")
      const src = ctx.createBufferSource();
      src.buffer = pinkNoiseBuf;
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.Q.value = 2.6;
      filt.frequency.setValueAtTime(900, now);
      filt.frequency.exponentialRampToValueAtTime(2100, now + 0.45);
      filt.frequency.exponentialRampToValueAtTime(650, now + 1.15);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(vol * 0.45, now + 0.09);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 1.18);
      src.connect(filt);
      filt.connect(g);
      g.connect(panner);
      src.start(now, Math.random() * 1.4, 1.25);
    }, delayMs);
    pendingTimers.add(id);
  }

  function playBurst(pos, power = 1.0, style = 'chrysanthemum') {
    if (!enabled || hiddenMuted || !ctx || ctx.state !== 'running') return;
    if (activeBurstVoices > 10) return;
    const dist = distanceTo(pos);
    const delayMs = Math.min(2500, Math.round((dist / SPEED_OF_SOUND) * 1000));
    const snapPos = {x: pos.x, y: pos.y, z: pos.z};

    const id = setTimeout(() => {
      pendingTimers.delete(id);
      if (!enabled || hiddenMuted || !ctx || ctx.state !== 'running') return;
      activeBurstVoices++;
      setTimeout(() => { activeBurstVoices = Math.max(0, activeBurstVoices - 1); }, 1600);

      const now = ctx.currentTime;
      const liveDist = distanceTo(snapPos);
      const att = Math.min(1.18, 310 / (liveDist + 125)) * Math.min(1.4, power);
      // Natural atmospheric high-frequency air absorption at greater distance
      const airBright = Math.max(0.28, 1.0 - liveDist / 1100);
      const pan = panFor(snapPos);

      const panner = createPanner(pan);
      const wetGain = ctx.createGain();
      // Distant fireworks sound grander & more reverberant across Osaka Bay
      wetGain.gain.value = 0.55 + Math.min(0.65, liveDist / 520);
      panner.connect(dryBus);
      panner.connect(wetGain);
      wetGain.connect(reverbSend);

      // --- Layer 1: Crisp air-rip shockwave transient ("BAAANG!") ---
      const crackSrc = ctx.createBufferSource();
      crackSrc.buffer = whiteNoiseBuf;
      const crackFilt = ctx.createBiquadFilter();
      crackFilt.type = 'bandpass';
      crackFilt.frequency.setValueAtTime(520 + 1850 * airBright, now);
      crackFilt.frequency.exponentialRampToValueAtTime(190, now + 0.14);
      crackFilt.Q.value = 0.7;
      const crackGain = ctx.createGain();
      crackGain.gain.setValueAtTime(0.0001, now);
      crackGain.gain.linearRampToValueAtTime(0.95 * att, now + 0.004);
      crackGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      const shaper = ctx.createWaveShaper();
      shaper.curve = warmShaper.curve;
      crackSrc.connect(crackFilt);
      crackFilt.connect(shaper);
      shaper.connect(crackGain);
      crackGain.connect(panner);
      crackSrc.start(now, Math.random() * 1.4, 0.22);

      // --- Layer 2: Deep chest-thumping Shakudama sub-bass pressure wave ---
      const subNoise = ctx.createBufferSource();
      subNoise.buffer = pinkNoiseBuf;
      const subLP = ctx.createBiquadFilter();
      subLP.type = 'lowpass';
      subLP.frequency.setValueAtTime(210 + 90 * power, now);
      subLP.frequency.exponentialRampToValueAtTime(52, now + 0.72);
      subLP.Q.value = 1.6;
      const subGain = ctx.createGain();
      subGain.gain.setValueAtTime(0.0001, now);
      subGain.gain.linearRampToValueAtTime(1.15 * att, now + 0.012);
      subGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.05);
      subNoise.connect(subLP);
      subLP.connect(subGain);
      subGain.connect(panner);
      subNoise.start(now, Math.random() * 1.5, 1.15);

      // Subtle low body punch oscillator (58Hz -> 24Hz, warm pressure, never pitchy/beepy)
      const bodyOsc = ctx.createOscillator();
      bodyOsc.type = 'triangle';
      bodyOsc.frequency.setValueAtTime(58 + Math.random() * 10, now);
      bodyOsc.frequency.exponentialRampToValueAtTime(23, now + 0.28);
      const bodyLP = ctx.createBiquadFilter();
      bodyLP.type = 'lowpass';
      bodyLP.frequency.value = 95;
      const bodyGain = ctx.createGain();
      bodyGain.gain.setValueAtTime(0.0001, now);
      bodyGain.gain.linearRampToValueAtTime(0.68 * att, now + 0.009);
      bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
      bodyOsc.connect(bodyLP);
      bodyLP.connect(bodyGain);
      bodyGain.connect(panner);
      bodyOsc.start(now);
      bodyOsc.stop(now + 0.46);

      // --- Layer 3: Rolling thunderous sea-horizon roar ("gorogorogoro...") ---
      const roarSrc = ctx.createBufferSource();
      roarSrc.buffer = pinkNoiseBuf;
      const roarLP = ctx.createBiquadFilter();
      roarLP.type = 'lowpass';
      roarLP.frequency.setValueAtTime(480 * airBright + 120, now);
      roarLP.frequency.exponentialRampToValueAtTime(88, now + 1.9);
      const roarGain = ctx.createGain();
      roarGain.gain.setValueAtTime(0.0001, now + 0.02);
      roarGain.gain.linearRampToValueAtTime(0.58 * att, now + 0.08);
      roarGain.gain.exponentialRampToValueAtTime(0.0001, now + 2.15);
      roarSrc.connect(roarLP);
      roarLP.connect(roarGain);
      roarGain.connect(panner);
      roarSrc.start(now, Math.random() * 0.8, 2.25);

      // --- Layer 4: Style-specific stereo star sparkle / crackle / senrin pops ---
      if (style === 'kamuro') {
        // Lush wide stereo golden willow crackle shower ("shwaaa... pachipachi-bachibachi!")
        const fizzSrc = ctx.createBufferSource();
        fizzSrc.buffer = crackleNoiseBuf;
        const fizzHP = ctx.createBiquadFilter();
        fizzHP.type = 'bandpass';
        fizzHP.frequency.setValueAtTime(2800 * airBright + 900, now + 0.25);
        fizzHP.frequency.exponentialRampToValueAtTime(1400, now + 2.1);
        fizzHP.Q.value = 0.65;
        const fizzGain = ctx.createGain();
        fizzGain.gain.setValueAtTime(0.0001, now + 0.22);
        fizzGain.gain.linearRampToValueAtTime(0.52 * att, now + 0.58);
        fizzGain.gain.exponentialRampToValueAtTime(0.0001, now + 2.35);
        fizzSrc.connect(fizzHP);
        fizzHP.connect(fizzGain);
        fizzGain.connect(panner);
        fizzSrc.start(now + 0.20, Math.random() * 0.4, 2.25);
      } else if (style === 'senrin') {
        // Rapid bouquet of crisp stereo sub-pops ("pan! papan! panpan!")
        const pops = 7;
        for (let k = 0; k < pops; k++) {
          const off = 0.18 + k * 0.075 + Math.random() * 0.09;
          const pPan = createPanner(Math.max(-0.85, Math.min(0.85, pan + (Math.random() - 0.5) * 0.7)));
          pPan.connect(dryBus);
          pPan.connect(wetGain);
          const pSrc = ctx.createBufferSource();
          pSrc.buffer = whiteNoiseBuf;
          const pFilt = ctx.createBiquadFilter();
          pFilt.type = 'bandpass';
          pFilt.frequency.value = (950 + Math.random() * 1400) * airBright;
          pFilt.Q.value = 1.1;
          const pGain = ctx.createGain();
          pGain.gain.setValueAtTime(0.0001, now + off);
          pGain.gain.linearRampToValueAtTime(0.36 * att, now + off + 0.005);
          pGain.gain.exponentialRampToValueAtTime(0.0001, now + off + 0.14);
          pSrc.connect(pFilt);
          pFilt.connect(pGain);
          pGain.connect(pPan);
          pSrc.start(now + off, Math.random() * 1.4, 0.18);
        }
      } else {
        // Authentic star crackle shimmer trailing chrysanthemum / expo / peony / ring shells
        const cSrc = ctx.createBufferSource();
        cSrc.buffer = crackleNoiseBuf;
        const cFilt = ctx.createBiquadFilter();
        cFilt.type = 'bandpass';
        cFilt.frequency.value = 2400 * airBright + 850;
        cFilt.Q.value = 0.7;
        const cGain = ctx.createGain();
        cGain.gain.setValueAtTime(0.0001, now + 0.14);
        cGain.gain.linearRampToValueAtTime(0.30 * att, now + 0.34);
        cGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.35);
        cSrc.connect(cFilt);
        cFilt.connect(cGain);
        cGain.connect(panner);
        cSrc.start(now + 0.12, Math.random() * 0.6, 1.30);
      }
    }, delayMs);
    pendingTimers.add(id);
  }

  function update(time, cameraPos, yaw, level, atm, fountainState) {
    listener.x = cameraPos.x;
    listener.y = cameraPos.y;
    listener.z = cameraPos.z;
    listener.yaw = yaw;
    if (!enabled || hiddenMuted || !ctx || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const distWater = Math.hypot(cameraPos.x - FOUNTAIN_CENTER.x, cameraPos.z - FOUNTAIN_CENTER.z);
    const seaNear = Math.max(0, 1 - Math.max(0, distWater - 50) / 360);
    const swell = 0.55 + 0.45 * Math.sin(time * 0.42) * Math.cos(time * 0.19);
    waveGain.gain.setTargetAtTime((0.022 + 0.095 * seaNear) * swell, now, 0.25);
    waveFilter.frequency.setTargetAtTime(210 + 240 * swell, now, 0.25);

    const fNear = Math.max(0, 1 - Math.max(0, distWater - 25) / 220);
    const fPower = 0.25 + 0.75 * (fountainState?.power ?? 0);
    fountainGain.gain.setTargetAtTime(0.16 * fNear * fPower, now, 0.18);
    fountainFilter.frequency.setTargetAtTime(950 + 680 * fPower, now, 0.18);

    const roofBoost = level === 'roof' ? 1.0 : 0.35;
    const nightBoost = 0.65 + 0.35 * Math.max(atm.sunsetMix, atm.nightMix);
    breezeGain.gain.setTargetAtTime(0.028 * roofBoost * nightBoost, now, 0.3);
  }

  return {
    isEnabled: () => enabled,
    isUserMuted: () => userMuted,
    getBgmVolume: () => bgmVolume,
    getSfxVolume: () => sfxVolume,
    setBgmVolume,
    setSfxVolume,
    setEnabled,
    tryAutoStart,
    toggle: () => setEnabled(!enabled, true),
    setHidden,
    playLaunch,
    playBurst,
    update,
    dispose() {
      for (const id of pendingTimers) clearTimeout(id);
      pendingTimers.clear();
      if (bgmEl) { bgmEl.pause(); bgmEl.src = ''; }
      if (ctx) ctx.close().catch(() => {});
    },
  };
}
