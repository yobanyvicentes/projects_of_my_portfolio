import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareDriveSelection } from '../mcp/driveTransfer';
import { importRelayKey, sealSelection } from '../mcp/driveRelayCrypto';

test('Drive selection transfers encrypted metadata and downloads only after selection', async (t) => {
  let spki = '';
  let flow = '';
  const actions: string[] = [];
  let downloads = 0;
  t.mock.method(globalThis, 'fetch', async (url: RequestInfo | URL, init?: RequestInit) => {
    if (String(url).endsWith('/api/drive-relay.php')) {
      const body = JSON.parse(String(init?.body)) as { action: string; flow: string; spki?: string };
      actions.push(body.action);
      if (body.action === 'create') { spki = body.spki!; flow = body.flow; }
      if (body.action === 'poll') {
        const key = await importRelayKey(spki, flow);
        const envelope = await sealSelection(key, { token: 'private-test-access-token',
          picked: { id: 'file_123', name: 'lesson.mp4', mimeType: 'video/mp4', sizeBytes: 3 } });
        return Response.json({ envelope });
      }
      return Response.json({ ok: true });
    }
    assert.equal(String(url), 'https://www.googleapis.com/drive/v3/files/file_123?alt=media&supportsAllDrives=true');
    assert.equal((init?.headers as Record<string, string>).Authorization, 'Bearer private-test-access-token');
    downloads++;
    return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-length': '3' } });
  });
  const selection = await prepareDriveSelection();
  assert.match(selection.url, /drive-picker\.html\?flow=[a-f0-9]{64}$/);
  assert.deepEqual(actions, ['create']);
  const file = await selection.waitForFile(new AbortController().signal);
  assert.equal(file.name, 'lesson.mp4');
  assert.equal(file.size, 3);
  assert.equal(downloads, 1);
  assert.deepEqual(actions, ['create', 'poll', 'delete']);
  selection.dispose();
  assert.equal(actions.filter(a => a === 'delete').length, 1);
});

test('canceled Drive selection cleans up without downloading', async (t) => {
  const actions: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: RequestInfo | URL, init?: RequestInit) => {
    actions.push(JSON.parse(String(init?.body)).action);
    return Response.json({ ok: true });
  });
  const selection = await prepareDriveSelection();
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(selection.waitForFile(controller.signal), { name: 'AbortError' });
  assert.deepEqual(actions, ['create', 'delete']);
});
