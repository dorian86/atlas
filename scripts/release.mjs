// Publie une nouvelle version d'Atlas pour vos amis.
//
//   npm run release                                   version suivante (1.2.3 -> 1.2.4), notes tirées des commits
//   npm run release -- minor --notes "- Nouveauté"    1.2.3 -> 1.3.0
//   npm run release -- 2.0.0 --notes-file notes.md     version précise, notes dans un fichier
//
// Étapes : vérifications -> numéro de version -> contrôle des types -> installateur (npm run dist)
// -> commit + tag Git, envoi sur GitHub -> Release GitHub avec l'installateur et latest.yml.
// Les Atlas déjà installés repèrent la Release, la téléchargent en arrière-plan et l'installent au redémarrage.
// Aucune clé n'est écrite nulle part : l'envoi passe par la connexion de GitHub CLI (gh auth login).
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
const pkgPath = path.join(root, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const pub = pkg.build.publish[0];
const repo = `${pub.owner}/${pub.repo}`;

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : undefined;
};
let notes = opt('--notes');
const notesFile = opt('--notes-file');
const noInstall = args.includes('--no-install') && args.splice(args.indexOf('--no-install'), 1);
const bump = args[0] ?? 'patch';

// seul npm est un script .cmd sous Windows : lui seul passe par le shell (ses arguments n'ont pas d'espace)
const shellFor = (cmd) => process.platform === 'win32' && cmd === 'npm';
const out = (cmd, a) => execFileSync(cmd, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const run = (cmd, a, env) => {
  const r = spawnSync(cmd, a, { stdio: 'inherit', shell: shellFor(cmd), env: { ...process.env, ...env } });
  if (r.status !== 0) throw new Error(`${cmd} ${a.join(' ')} a échoué`);
};
const fail = (m) => {
  console.error(`\n✖ ${m}\n`);
  process.exit(1);
};

// --- vérifications -------------------------------------------------------------------------------
try {
  out('gh', ['auth', 'status']);
} catch {
  fail('GitHub CLI n’est pas connecté : lancez « gh auth login » puis recommencez.');
}
if (out('git', ['status', '--porcelain'])) fail('Des modifications ne sont pas enregistrées dans Git : faites d’abord un commit.');

const current = pkg.version;
const firstRelease = !out('git', ['tag', '--list', 'v*']);
const parts = current.split('.').map(Number);
let version;
if (/^\d+\.\d+\.\d+$/.test(bump)) version = bump;
else if (bump === 'patch') version = `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
else if (bump === 'minor') version = `${parts[0]}.${parts[1] + 1}.0`;
else if (bump === 'major') version = `${parts[0] + 1}.0.0`;
else fail(`Version inconnue : ${bump} (attendu : patch, minor, major ou 1.2.3)`);
const cmp = (a, b) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
};
if (cmp(version, current) < 0 || (cmp(version, current) === 0 && !firstRelease)) fail(`La version ${version} doit être plus récente que ${current}.`);
const tag = `v${version}`;
if (out('git', ['tag', '--list', tag])) fail(`Le tag ${tag} existe déjà.`);

// --- notes de version ----------------------------------------------------------------------------
if (notesFile) notes = fs.readFileSync(notesFile, 'utf8');
if (!notes) {
  const last = firstRelease ? '' : out('git', ['describe', '--tags', '--abbrev=0']);
  const log = out('git', ['log', '--format=%s', ...(last ? [`${last}..HEAD`] : ['-n', '30'])])
    .split('\n')
    .filter((l) => l && !/^Atlas \d+\.\d+\.\d+$/.test(l));
  notes = log.length ? log.map((l) => `- ${l}`).join('\n') : `Atlas ${version}`;
}

// --- numéro de version, contrôle, installateur --------------------------------------------------
console.log(`\nAtlas ${current} -> ${version}\n`);
const restore = () => run('git', ['checkout', '--', 'package.json', 'package-lock.json']);
try {
  run('npm', ['version', version, '--no-git-tag-version', '--allow-same-version']);
  run('npm', ['run', 'typecheck']);
  // caches et fichiers temporaires sur E: quand il existe (le disque C: est réservé au système)
  const env = fs.existsSync('E:/dev')
    ? { ELECTRON_CACHE: 'E:/dev/electron-cache', ELECTRON_BUILDER_CACHE: 'E:/dev/electron-builder-cache', TEMP: 'E:/dev/tmp', TMP: 'E:/dev/tmp' }
    : {};
  if (env.TEMP) fs.mkdirSync(env.TEMP, { recursive: true });
  run('npm', ['run', 'dist'], env);
  if (env.TEMP) fs.rmSync(env.TEMP, { recursive: true, force: true });
} catch (e) {
  restore();
  fail(`${e.message} : version annulée.`);
}
const setup = path.join('dist', `Atlas-Setup-${version}.exe`);
const files = [setup, `${setup}.blockmap`, path.join('dist', 'latest.yml')];
for (const f of files) if (!fs.existsSync(f)) (restore(), fail(`Fichier manquant après la construction : ${f}`));

// --- Git : commit, tag, envoi --------------------------------------------------------------------
run('git', ['add', 'package.json', 'package-lock.json']);
run('git', ['commit', '-m', `Atlas ${version}`]);
run('git', ['tag', '-a', tag, '-m', `Atlas ${version}`]);
run('git', ['push']);
run('git', ['push', 'origin', tag]);

// --- Release publique ----------------------------------------------------------------------------
const notesPath = path.join('dist', `notes-${version}.md`);
fs.writeFileSync(notesPath, notes);
run('gh', ['release', 'create', tag, ...files, '--repo', repo, '--title', `Atlas ${version}`, '--notes-file', notesPath]);
fs.rmSync(notesPath, { force: true });
console.log(`\n✔ Publié : https://github.com/${repo}/releases/tag/${tag}`);
console.log('  Les Atlas installés la téléchargeront d’eux-mêmes (vérification toutes les 3 heures et au démarrage).');

// --- installation sur ce PC (dossier d'installation actuel conservé) ----------------------------
if (!noInstall && process.platform === 'win32') {
  const dir = installDir();
  if (dir) {
    console.log(`\nInstallation sur ce PC dans ${dir}…`);
    spawnSync('taskkill', ['/IM', 'Atlas.exe', '/F'], { stdio: 'ignore' });
    run(path.resolve(setup), ['/S', `/D=${dir}`]);
    spawn(path.join(dir, 'Atlas.exe'), [], { detached: true, stdio: 'ignore' }).unref();
  }
}

function installDir() {
  // l'installateur NSIS note son dossier dans le registre de l'utilisateur
  try {
    const ps = "(Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' | Where-Object DisplayName -like 'Atlas *' | Select-Object -First 1).UninstallString";
    const r = spawnSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8' });
    const m = (r.stdout ?? '').match(/"(.+)\\Uninstall Atlas\.exe"/i);
    if (m) return m[1];
  } catch {
    /* pas encore installé sur ce PC */
  }
  return null;
}
