// Every test file gets one temp folder for everything it makes, also for the programs it starts, and it is gone afterwards.
// Thousands of folders left behind slow down every program that walks through the temp folder.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const dir = mkdtempSync(join(tmpdir(), 'trio-test-'));
process.env.TMPDIR = process.env.TEMP = process.env.TMP = dir;
process.on('exit', () => { try { process.chdir(join(dir, '..')); rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch { /* a program still holds a file in it */ } });
