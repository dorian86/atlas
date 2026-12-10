// Compile le processus principal, le preload et les workers avec esbuild.
import { build, context } from 'esbuild';

const watch = process.argv.includes('--watch');

const common = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  sourcemap: true,
  logLevel: 'info',
  external: ['electron', 'electron-updater', 'better-sqlite3', '@huggingface/transformers', 'onnxruntime-node', 'sharp'],
};

const configs = [
  { ...common, entryPoints: { main: 'src/main/main.ts' }, outdir: 'out/main' },
  { ...common, entryPoints: { syncWorker: 'src/main/sync/syncWorker.ts' }, outdir: 'out/main' },
  { ...common, entryPoints: { engineWorker: 'src/main/engine/engineWorker.ts' }, outdir: 'out/main' },
  { ...common, entryPoints: { indexWorker: 'src/main/engine/indexWorker.ts' }, outdir: 'out/main' },
  { ...common, entryPoints: { preload: 'src/preload/preload.ts' }, outdir: 'out/preload' },
];

if (watch) {
  for (const c of configs) {
    const ctx = await context(c);
    await ctx.watch();
  }
} else {
  await Promise.all(configs.map((c) => build(c)));
}
