// Renders scripts/og/og.html → public/og.png (1200×630) with headless Edge / Chrome.
// A real browser engine is used so Arabic text is shaped correctly (next/og cannot join Arabic letters).
// Usage: node scripts/gen-og.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const candidates = [
  process.env.BROWSER_BIN,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);
const bin = candidates.find((p) => existsSync(p));
if (!bin) throw new Error('No Edge/Chrome found – set BROWSER_BIN');

const out = resolve('public/og.png');
const src = pathToFileURL(resolve('scripts/og/og.html')).href;
execFileSync(bin, [
  '--headless=new',
  '--disable-gpu',
  '--hide-scrollbars',
  '--force-device-scale-factor=1',
  '--allow-file-access-from-files',
  '--window-size=1200,630',
  `--screenshot=${out}`,
  src,
], { stdio: 'ignore', timeout: 60_000 });
console.log('public/og.png', statSync(out).size, 'bytes');
