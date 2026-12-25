// Synthesizes the built-in royalty-free background music tracks once and
// encodes them to small MP3 files served from /public/music. Re-run with
// `node scripts/generate-music.cjs` after changing a composition.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

// lamejs ships a browser bundle whose CommonJS entry misses internal globals.
// Load the self-contained bundle and use its exported encoder.
vm.runInThisContext(
  fs.readFileSync(path.join(path.dirname(require.resolve("lamejs/package.json")), "lame.all.js"), "utf8")
);
const { Mp3Encoder } = globalThis.lamejs;

const SAMPLE_RATE = 44100;
const OUTPUT_DIR = path.resolve(__dirname, "..", "public", "music");
const BITRATE = 64;

function midiToHz(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function seededNoise(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return (state / 0xffffffff) * 2 - 1;
  };
}

function addTone(buffer, startSeconds, duration, render) {
  const start = Math.floor(startSeconds * SAMPLE_RATE);
  const length = Math.floor(duration * SAMPLE_RATE);
  for (let i = 0; i < length && start + i < buffer.length; i++) {
    buffer[start + i] += render(i / SAMPLE_RATE, duration);
  }
}

function pluck(buffer, at, midi, duration, gain, brightness = 1) {
  const frequency = midiToHz(midi);
  const harmonics = [1, 2, 3, 4, 5, 6];
  addTone(buffer, at, duration, (t) => {
    const attack = Math.min(1, t / 0.006);
    const decay = Math.exp(-t * 2.4);
    const glide = 1 + 0.012 * Math.exp(-t * 22);
    let value = 0;
    for (const harmonic of harmonics) {
      const weight = brightness / Math.pow(harmonic, 1.35);
      const inharmonic = 1 + 0.0004 * harmonic * harmonic;
      value += weight * Math.sin(2 * Math.PI * frequency * harmonic * inharmonic * glide * t);
    }
    return value * attack * decay * gain;
  });
}

function reed(buffer, at, midi, duration, gain) {
  const frequency = midiToHz(midi);
  addTone(buffer, at, duration, (t) => {
    const attack = Math.min(1, t / 0.09);
    const release = Math.min(1, (duration - t) / 0.18);
    const vibrato = 1 + 0.0035 * Math.sin(2 * Math.PI * 5.2 * t) * Math.min(1, t / 0.5);
    let value = 0;
    for (let harmonic = 1; harmonic <= 6; harmonic++) {
      value += Math.sin(2 * Math.PI * frequency * harmonic * vibrato * t) / Math.pow(harmonic, 1.15);
    }
    return value * Math.max(0, attack) * Math.max(0, release) * gain;
  });
}

function pad(buffer, at, midis, duration, gain) {
  addTone(buffer, at, duration, (t) => {
    const attack = Math.min(1, t / 0.6);
    const release = Math.min(1, (duration - t) / 0.8);
    const swell = 0.85 + 0.15 * Math.sin(2 * Math.PI * 0.18 * t);
    let value = 0;
    for (const midi of midis) {
      const frequency = midiToHz(midi);
      value += Math.sin(2 * Math.PI * frequency * t);
      value += 0.5 * Math.sin(2 * Math.PI * frequency * 1.003 * t + 1.1);
    }
    return (value / Math.max(1, midis.length)) * attack * release * swell * gain;
  });
}

function drone(buffer, at, duration, rootMidi, gain) {
  const root = midiToHz(rootMidi);
  addTone(buffer, at, duration, (t) => {
    const fadeIn = Math.min(1, t / 1.2);
    const fadeOut = Math.min(1, (duration - t) / 1.4);
    const breath = 0.7 + 0.3 * Math.sin(2 * Math.PI * 0.11 * t);
    const value =
      Math.sin(2 * Math.PI * root * t) +
      0.45 * Math.sin(2 * Math.PI * root * 1.5 * t + 0.4) +
      0.25 * Math.sin(2 * Math.PI * root * 2 * t + 1.7) +
      0.12 * Math.sin(2 * Math.PI * root * 3 * t + 0.9);
    return value * fadeIn * fadeOut * breath * gain;
  });
}

function bell(buffer, at, midi, gain) {
  const frequency = midiToHz(midi);
  addTone(buffer, at, 1.6, (t) => {
    const decay = Math.exp(-t * 3.1);
    const value =
      Math.sin(2 * Math.PI * frequency * t) +
      0.5 * Math.sin(2 * Math.PI * frequency * 2.01 * t) +
      0.25 * Math.sin(2 * Math.PI * frequency * 2.99 * t);
    return value * decay * gain;
  });
}

function tablaThump(buffer, at, gain) {
  const start = Math.floor(at * SAMPLE_RATE);
  const length = Math.floor(0.24 * SAMPLE_RATE);
  for (let i = 0; i < length && start + i < buffer.length; i++) {
    const t = i / SAMPLE_RATE;
    const frequency = 150 - 70 * Math.min(1, t / 0.09);
    const envelope = Math.exp(-t * 16);
    buffer[start + i] += Math.sin(2 * Math.PI * frequency * t) * envelope * gain;
  }
}

function tablaTick(buffer, at, gain, noise) {
  const start = Math.floor(at * SAMPLE_RATE);
  const length = Math.floor(0.05 * SAMPLE_RATE);
  for (let i = 0; i < length && start + i < buffer.length; i++) {
    const t = i / SAMPLE_RATE;
    buffer[start + i] += noise() * Math.exp(-t * 85) * gain * 0.55;
  }
}

function renderTrack(spec) {
  const secondsPerBeat = 60 / spec.bpm;
  const duration = spec.bars * 4 * secondsPerBeat;
  const buffer = new Float32Array(Math.round(duration * SAMPLE_RATE));
  const noise = seededNoise(spec.seed);

  drone(buffer, 0, duration, spec.droneRoot, spec.droneGain ?? 0.1);

  for (let bar = 0; bar < spec.bars; bar++) {
    const barStart = bar * 4 * secondsPerBeat;
    // Sustained pad chords follow the progression (one chord per bar).
    const chord = spec.chords[bar % spec.chords.length];
    pad(buffer, barStart, chord, 4 * secondsPerBeat + 0.35, spec.padGain ?? 0.075);

    const phrase = spec.melody[bar % spec.melody.length];
    phrase.forEach((degree, step) => {
      if (degree === null || degree === undefined) return;
      const at = barStart + step * (secondsPerBeat / 2);
      const midi = spec.root + spec.scale[degree % spec.scale.length] + 12 * Math.floor(degree / spec.scale.length);
      if (spec.voice === "reed") reed(buffer, at, midi, secondsPerBeat * (spec.reedLength ?? 1.4), spec.melodyGain ?? 0.3);
      else pluck(buffer, at, midi, secondsPerBeat * 1.6, spec.melodyGain ?? 0.36, spec.brightness ?? 1.1);
    });

    if (spec.bells) {
      spec.bells.forEach((step) => bell(buffer, barStart + step * secondsPerBeat, spec.root + 24 + spec.scale[(bar + Math.round(step * 3)) % 5], 0.12));
    }
    if (spec.percussion) {
      tablaThump(buffer, barStart, 0.34);
      tablaThump(buffer, barStart + 2 * secondsPerBeat, 0.25, 86);
      tablaTick(buffer, barStart + 1 * secondsPerBeat, 0.25, noise);
      tablaTick(buffer, barStart + 3 * secondsPerBeat, 0.25, noise);
      tablaTick(buffer, barStart + 3.5 * secondsPerBeat, 0.18, noise);
    }
  }

  // Normalize, gently soften peaks and fade the edges so loop/seek boundaries
  // never click.
  let peak = 0;
  for (const sample of buffer) peak = Math.max(peak, Math.abs(sample));
  const scale = peak > 0 ? 0.82 / peak : 1;
  const fadeSamples = Math.floor(0.012 * SAMPLE_RATE);
  for (let i = 0; i < buffer.length; i++) {
    let value = Math.tanh(buffer[i] * scale * 1.15) / 1.15;
    if (i < fadeSamples) value *= i / fadeSamples;
    if (i > buffer.length - fadeSamples) value *= (buffer.length - i) / fadeSamples;
    buffer[i] = value;
  }
  return { samples: buffer, duration };
}

function encodeMp3(samples, bitrate = BITRATE) {
  const encoder = new Mp3Encoder(1, SAMPLE_RATE, bitrate);
  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    pcm[i] = Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767)));
  }
  const chunks = [];
  const blockSize = 1152;
  for (let i = 0; i < pcm.length; i += blockSize) {
    const encoded = encoder.encodeBuffer(pcm.subarray(i, i + blockSize));
    if (encoded.length > 0) chunks.push(Buffer.from(encoded));
  }
  const tail = encoder.flush();
  if (tail.length > 0) chunks.push(Buffer.from(tail));
  return Buffer.concat(chunks);
}

// Pentatonic-based phrases written as scale-degree indices (7th = octave).
const TRACKS = [
  {
    id: "saffron-sunrise",
    seed: 7,
    bpm: 72,
    bars: 12,
    root: 62, // D4
    scale: [0, 2, 4, 7, 9, 12, 14, 16, 19],
    droneRoot: 38, // D2
    droneGain: 0.11,
    chords: [[50, 57, 62], [50, 57, 64], [52, 59, 64], [50, 57, 62]],
    voice: "pluck",
    brightness: 1.15,
    melodyGain: 0.38,
    padGain: 0.07,
    bells: [0, 2.5],
    melody: [
      [4, null, 3, 2, 4, null, 5, 4],
      [3, null, 2, 0, 2, 3, 4, null],
      [5, 4, 3, null, 2, 4, 3, 2],
      [0, null, 2, 3, 4, null, 2, null],
      [4, 5, 6, null, 5, 4, 3, 2],
      [4, null, 2, 3, 4, 5, 4, null],
      [6, 5, 4, 3, 2, null, 3, 4],
      [2, 0, 2, null, 4, 3, 2, null],
    ],
  },
  {
    id: "mehndi-glow",
    seed: 21,
    bpm: 80,
    bars: 12,
    root: 60, // C4
    scale: [0, 2, 3, 5, 7, 10, 12, 14, 15, 17, 19, 22],
    droneRoot: 36, // C2
    droneGain: 0.07,
    chords: [[48, 55, 60], [53, 60, 65], [55, 62, 67], [48, 55, 60]],
    voice: "pluck",
    brightness: 0.95,
    melodyGain: 0.34,
    padGain: 0.065,
    percussion: true,
    melody: [
      [0, 1, 2, 3, 4, 3, 2, 1],
      [2, null, 4, 5, 4, 2, 1, null],
      [3, 4, 5, 6, 7, 6, 5, 4],
      [5, 4, 3, 2, 1, null, 0, null],
      [7, 6, 5, 4, 5, null, 3, 4],
      [2, 1, 0, 1, 2, 3, 4, null],
    ],
  },
  {
    id: "shehnai-dreams",
    seed: 5,
    bpm: 60,
    bars: 10,
    root: 65, // F4
    scale: [0, 2, 4, 7, 9, 12, 14, 16, 19],
    droneRoot: 41, // F2
    droneGain: 0.1,
    chords: [[53, 60, 65], [57, 64, 69], [55, 62, 67], [53, 60, 65]],
    voice: "reed",
    reedLength: 1.7,
    melodyGain: 0.3,
    padGain: 0.09,
    melody: [
      [4, null, null, null, 3, null, 2, null],
      [4, null, 5, null, null, null, null, null],
      [3, null, 4, null, 2, null, null, null],
      [0, null, null, null, 2, 3, 4, null],
      [5, null, 4, null, 3, null, null, null],
      [4, 2, null, null, 3, null, 4, null],
    ],
  },
  {
    id: "marigold-evening",
    seed: 13,
    bpm: 60,
    bars: 12,
    root: 67, // G4
    scale: [0, 2, 4, 7, 9, 12, 14, 16, 19],
    droneRoot: 43, // G2
    droneGain: 0.12,
    chords: [[55, 59, 62], [57, 62, 67], [55, 60, 64], [55, 59, 62]],
    voice: "pluck",
    brightness: 0.8,
    melodyGain: 0.3,
    padGain: 0.11,
    bells: [0, 1.5, 3],
    melody: [
      [4, null, null, null, 3, null, null, null],
      [2, null, null, null, null, null, 4, null],
      [5, null, 4, null, null, null, 3, null],
      [2, null, null, null, null, null, null, null],
      [6, null, 5, null, 4, null, null, null],
      [3, null, null, null, 2, null, 0, null],
    ],
  },
];

function main() {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  for (const track of TRACKS) {
    const { samples, duration } = renderTrack(track);
    const mp3 = encodeMp3(samples);
    const file = path.join(OUTPUT_DIR, `${track.id}.mp3`);
    fs.writeFileSync(file, mp3);
    console.log(`${track.id}.mp3 — ${duration.toFixed(2)}s, ${(mp3.length / 1024).toFixed(0)} KB`);
  }
}

main();
