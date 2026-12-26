import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';

const manifest = JSON.parse(await readFile('dist/manifest.webmanifest', 'utf8'));
const worker = await readFile('dist/sw.js', 'utf8');
const index = await readFile('dist/index.html', 'utf8');
const origin = 'https://trama.example';

function harness({ network = 'ok' } = {}) {
  const listeners = {};
  const files = new Map();
  const deleted = [];
  const precached = [];
  const cache = {
    async addAll(requests) {
      for (const request of requests) {
        precached.push({ path: new URL(request.url).pathname, credentials: request.credentials });
        files.set(new URL(request.url).pathname, new Response('cached'));
      }
    },
    async match(path) { return files.get(path)?.clone(); },
  };
  let currentCache;
  const sandbox = {
    URL, Request, Response,
    self: {
      location: { origin },
      clients: { async claim() {} },
      addEventListener(type, listener) { listeners[type] = listener; },
    },
    caches: {
      async open(name) { currentCache = name; return cache; },
      async keys() { return ['trama-shell-old', currentCache, 'unrelated-cache']; },
      async delete(name) { deleted.push(name); },
    },
    async fetch() {
      if (network !== 'ok') throw new Error('offline');
      return new Response('network');
    },
  };
  vm.runInNewContext(worker, sandbox);
  return {
    async lifecycle(type) { let result; listeners[type]({ waitUntil(p) { result = p; } }); await result; },
    dispatch(url, options = {}) {
      let response;
      const request = {
        url: new URL(url, origin).href, method: options.method ?? 'GET',
        mode: options.mode ?? 'cors', headers: new Headers(options.headers),
      };
      listeners.fetch({ request, respondWith(value) { response = value; } });
      return response;
    },
    precached, deleted,
  };
}

test('manifest, icons and compiled application shell are installable', async () => {
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.match(index, /rel="manifest" href="\/manifest\.webmanifest"/);
  for (const size of [192, 512]) {
    const icon = manifest.icons.find(item => item.sizes === size + 'x' + size);
    assert.ok(icon?.purpose.includes('maskable'));
    const png = await readFile('dist' + icon.src);
    assert.match(png.toString(), new RegExp('width="' + size + '"'));
    assert.match(png.toString(), new RegExp('height="' + size + '"'));
  }
  const h = harness();
  await h.lifecycle('install');
  assert.ok(h.precached.some(entry => entry.path === '/index.html'));
  assert.ok(h.precached.some(entry => entry.path.endsWith('.js')));
  assert.ok(h.precached.every(entry =>
    entry.credentials === 'omit' &&
    (/^\/(?:index\.html|manifest\.webmanifest|pwa\/icon-(192|512)\.svg)$/.test(entry.path) ||
    /^\/assets\/[\w.-]+-[\w-]+\.(js|css)$/.test(entry.path))));
  for (const entry of h.precached) await readFile('dist' + entry.path);
});

test('offline shell and bundled assets load from the current cache', async () => {
  const h = harness({ network: 'offline' });
  await h.lifecycle('install');
  assert.equal(await (await h.dispatch('/', { mode: 'navigate' })).text(), 'cached');
  const bundle = h.precached.find(entry => entry.path.endsWith('.js'));
  assert.equal(await (await h.dispatch(bundle.path)).text(), 'cached');
});

test('online navigation loads the current server page', async () => {
  const h = harness();
  await h.lifecycle('install');
  assert.equal(await (await h.dispatch('/', { mode: 'navigate' })).text(), 'network');
});

test('API, credentials, cloud requests, media and unknown paths bypass the worker', async () => {
  const h = harness();
  await h.lifecycle('install');
  const bundle = h.precached.find(entry => entry.path.endsWith('.js')).path;
  for (const [url, options] of [
    ['/api/providers', {}],
    ['/api/transcribe', { method: 'POST', headers: { 'x-trama-api-key': 'test-secret' } }],
    ['/api/test-connection', { method: 'POST' }],
    ['/api/health', {}],
    ['https://www.googleapis.com/drive/v3/files', {}],
    ['/__/auth/handler', { mode: 'navigate' }],
    ['/assets/aistudio/private.pdf', {}],
    ['/upload/video.mp4', {}],
    ['/?token=example', { mode: 'navigate' }],
    [bundle, { headers: { authorization: 'Bearer test' } }],
    [bundle, { headers: { 'x-trama-api-key': 'test-secret' } }],
    [bundle, { headers: { range: 'bytes=0-5' } }],
    [bundle + '?key=example', {}],
  ]) assert.equal(h.dispatch(url, options), undefined, url);
});

test('activation clears only old Trama shell caches', async () => {
  const h = harness();
  await h.lifecycle('install');
  await h.lifecycle('activate');
  assert.deepEqual(h.deleted, ['trama-shell-old']);
});
