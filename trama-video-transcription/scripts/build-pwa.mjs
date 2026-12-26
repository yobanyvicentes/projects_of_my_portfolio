import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const dist = path.resolve('dist');
const template = await readFile('scripts/service-worker.template.js', 'utf8');
const manifest = JSON.parse(await readFile(path.join(dist, 'manifest.webmanifest'), 'utf8'));

// Vite emits fingerprinted JS/CSS bundles in assets/. Never include arbitrary
// copied media or other files under public/assets.
const bundles = (await readdir(path.join(dist, 'assets'), { withFileTypes: true }))
  .filter(entry => entry.isFile() && /^[\w.-]+-[\w-]+\.(js|css)$/.test(entry.name))
  .map(entry => '/assets/' + entry.name)
  .sort();
if (!bundles.some(file => file.endsWith('.js'))) throw new Error('No compiled JS bundles found.');

const precache = ['/index.html', '/manifest.webmanifest', ...manifest.icons.map(icon => icon.src), ...bundles];
const hash = createHash('sha256').update(template);
for (const file of precache) {
  hash.update(file);
  hash.update(await readFile(path.join(dist, file.slice(1))));
}
const version = hash.digest('hex').slice(0, 20);
await writeFile(path.join(dist, 'sw.js'), template
  .replace('__TRAMA_BUILD_VERSION__', JSON.stringify(version))
  .replace('__TRAMA_PRECACHE__', JSON.stringify(precache)));
console.log('PWA shell generated: ' + version + ' (' + precache.length + ' static files)');
