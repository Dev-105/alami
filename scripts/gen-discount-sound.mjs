// Generates public/sounds/discount.wav – a short, soft descending two-tone "deduction" cue.
// Pure synthesis (no external audio, no licence issues). Usage: node scripts/gen-discount-sound.mjs
import { writeFileSync, mkdirSync } from 'node:fs';

const RATE = 22050;
const notes = [
  // [startSec, durSec, freqStartHz, freqEndHz]
  [0.0, 0.17, 740, 620],
  [0.16, 0.3, 520, 380],
];
const total = 0.5;
const samples = new Float32Array(Math.ceil(total * RATE));

for (const [start, dur, f0, f1] of notes) {
  const s0 = Math.floor(start * RATE);
  const n = Math.floor(dur * RATE);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const f = f0 + (f1 - f0) * t; // gentle downward glide
    phase += (2 * Math.PI * f) / RATE;
    const attack = Math.min(1, i / (0.008 * RATE));
    const env = attack * Math.pow(1 - t, 2.2); // soft decay
    // sine + a little 2nd harmonic for a rounded "bloop"
    const v = (Math.sin(phase) * 0.8 + Math.sin(phase * 2) * 0.15) * env * 0.55;
    samples[s0 + i] += v;
  }
}

const data = Buffer.alloc(samples.length * 2);
samples.forEach((v, i) => data.writeInt16LE(Math.max(-1, Math.min(1, v)) * 32767, i * 2));
const header = Buffer.alloc(44);
header.write('RIFF', 0);
header.writeUInt32LE(36 + data.length, 4);
header.write('WAVE', 8);
header.write('fmt ', 12);
header.writeUInt32LE(16, 16);
header.writeUInt16LE(1, 20); // PCM
header.writeUInt16LE(1, 22); // mono
header.writeUInt32LE(RATE, 24);
header.writeUInt32LE(RATE * 2, 28);
header.writeUInt16LE(2, 32);
header.writeUInt16LE(16, 34);
header.write('data', 36);
header.writeUInt32LE(data.length, 40);
mkdirSync('public/sounds', { recursive: true });
writeFileSync('public/sounds/discount.wav', Buffer.concat([header, data]));
console.log('public/sounds/discount.wav', 44 + data.length, 'bytes');
