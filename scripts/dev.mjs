// Lance Vite (renderer), esbuild --watch (main) puis Electron.
import { spawn } from 'node:child_process';
import { createServer } from 'vite';

const server = await createServer({ configFile: 'vite.config.ts' });
await server.listen(5199);
const url = 'http://localhost:5199';

const esb = spawn(process.execPath, ['scripts/build-main.mjs', '--watch'], { stdio: 'inherit' });
await new Promise((r) => setTimeout(r, 2500));

const electronPath = (await import('electron')).default;
const app = spawn(electronPath, ['.', '--remote-debugging-port=9223'], {
  stdio: 'inherit',
  env: { ...process.env, LANTERNE_DEV_URL: url, ATLAS_DATA_DIR: process.env.ATLAS_DATA_DIR || process.env.LANTERNE_DATA_DIR || 'E:/claude/Lanterne/.data-dev' },
});
app.on('exit', () => {
  esb.kill();
  server.close();
  process.exit(0);
});
