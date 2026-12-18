import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'dist-electron');

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

await Promise.all([
  build({
    entryPoints: [path.join(rootDir, 'electron/main.ts')],
    outfile: path.join(outDir, 'main.cjs'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['electron', 'better-sqlite3'],
    sourcemap: true,
  }),
  build({
    entryPoints: [path.join(rootDir, 'electron/preload.ts')],
    outfile: path.join(outDir, 'preload.cjs'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['electron'],
    sourcemap: true,
  }),
]);

// Copy SQL migrations next to main.cjs so packaged builds find them reliably
const migrationsSrc = path.join(rootDir, 'server/db/migrations');
const migrationsDest = path.join(outDir, 'migrations');
fs.cpSync(migrationsSrc, migrationsDest, { recursive: true });

console.log('Built electron main, preload, and copied migrations.');
