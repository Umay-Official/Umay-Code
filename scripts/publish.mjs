// Publishes the installer that `npm run dist` built to the public Umay-Official/umay-code-releases repository,
// with gh (GitHub CLI). The updater needs all three files: the installer, its blockmap and latest.yml.
//   node scripts/publish.mjs [notlar.md]
// electron-builder's own publisher is not used: it creates the release from several uploads at once, and on a
// new tag one of them fails with HTTP 422, leaving a release without latest.yml.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
const { version, build } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const { owner, repo } = build.publish[0];
const dist = path.join(root, build.directories.output);
const installer = path.join(dist, `Umay-Code-Setup-${version}.exe`);
const files = [installer, `${installer}.blockmap`, path.join(dist, 'latest.yml')];

for (const file of files) if (!existsSync(file)) throw new Error(`bulunamadı: ${file} (önce npm run dist)`);
const latest = readFileSync(files[2], 'utf8');
if (!latest.includes(`version: ${version}`)) throw new Error(`latest.yml ${version} sürümüne ait değil`);

let notes = process.argv[2];
if (!notes) {
  notes = path.join(mkdtempSync(path.join(os.tmpdir(), 'umay-code-')), 'notlar.md');
  writeFileSync(notes, `Umay Code v${version}\n`);
}
const tag = `v${version}`;
execFileSync('gh', ['release', 'create', tag, ...files, '--repo', `${owner}/${repo}`, '--title', `Umay Code ${tag}`, '--notes-file', notes, '--latest'], { stdio: 'inherit' });
console.log(`yayınlandı: https://github.com/${owner}/${repo}/releases/tag/${tag}`);
