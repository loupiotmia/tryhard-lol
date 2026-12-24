// Fabrique la version Windows prête à l'emploi : release/tryhard-<version>-windows-x64.zip.
// Usage : npm ci, puis npm run release (sous Windows).

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { packager } from '@electron/packager';

const racine = path.resolve(import.meta.dirname, '..');
const sortie = path.join(racine, 'release');
const pkg = JSON.parse(readFileSync(path.join(racine, 'package.json'), 'utf8'));
const modules = path.join(racine, 'node_modules');
if (!existsSync(path.join(modules, 'ffmpeg-static', 'ffmpeg.exe'))) throw new Error('ffmpeg.exe absent : lance d\'abord « node node_modules/ffmpeg-static/install.js ».');

rmSync(sortie, { recursive: true, force: true });
const [dossier] = await packager({
  dir: racine, out: sortie, name: 'tryhard', platform: 'win32', arch: 'x64', prune: true,
  asar: { unpack: '**/{*.node,ffmpeg.exe}' },
  ignore: [/^\/(release|outils|src\/renderer|\.git.*)($|\/)/, /^\/vite\.config\.mjs$/, /\.bat$/, /^\/node_modules\/better-sqlite3\/(deps|src|build)($|\/)/, /\/prebuilds\/(?!win32-x64\.node$)[^/]+\.node$/],
  appCopyright: 'Licence MIT', win32metadata: { CompanyName: 'tryhard.app', FileDescription: 'tryhard.app' },
});

// Licences : celle de l'app à la racine, celles des composants dans « licences » (y compris ceux fondus dans l'interface).
const licences = path.join(dossier, 'licences');
mkdirSync(licences);
cpSync(path.join(dossier, 'LICENSE'), path.join(licences, 'electron.txt'));
cpSync(path.join(racine, 'LICENSE'), path.join(dossier, 'LICENSE'));
const lock = JSON.parse(readFileSync(path.join(racine, 'package-lock.json'), 'utf8')).packages;
const interfaces = ['react', 'react-dom', 'scheduler', '@tabler/icons-react', '@tabler/icons', '@fontsource/inter', '@fontsource/jetbrains-mono'];
for (const [cle, info] of Object.entries(lock)) {
  const nom = cle.split('node_modules/').pop();
  if (!cle || (info.dev && !interfaces.includes(nom)) || !existsSync(path.join(racine, cle))) continue;
  for (const f of readdirSync(path.join(racine, cle)).filter((x) => /licen[cs]e|copying|notice/i.test(x) && !/\.(js|ts)$/.test(x))) {
    cpSync(path.join(racine, cle, f), path.join(licences, `${nom.replace('/', '_')}-${info.version}-${f.replace(/\.(md|txt)$/i, '')}.txt`), { recursive: true });
  }
}
cpSync(path.join(modules, 'ffmpeg-static', 'ffmpeg.exe.README'), path.join(licences, 'ffmpeg-LISEZMOI-et-sources.txt'));

const zip = path.join(sortie, `tryhard-${pkg.version}-windows-x64.zip`);
// tar.exe de Windows : bien plus rapide que Compress-Archive.
execFileSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-a', '-c', '-f', zip, '-C', sortie, path.basename(dossier)]);
const empreinte = createHash('sha256').update(readFileSync(zip)).digest('hex');
writeFileSync(`${zip}.sha256`, `${empreinte}  ${path.basename(zip)}\n`);
console.log(`${zip}\nSHA-256 ${empreinte}`);
