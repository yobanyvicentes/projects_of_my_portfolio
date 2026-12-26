import { googleSignIn, getAccessToken, clearAccessToken } from '../services/googleAuth';
import { openGoogleDrivePicker, type DrivePickedFile } from '../services/googleDrive';
import { importRelayKey, relay, sealSelection, validFlow } from './driveRelayCrypto';

const pick = document.getElementById('pick') as HTMLButtonElement;
const send = document.getElementById('send') as HTMLButtonElement;
const close = document.getElementById('close') as HTMLButtonElement;
const status = document.getElementById('status') as HTMLElement;
const flow = new URLSearchParams(location.search).get('flow');
let publicKey: CryptoKey | null = null;
let picked: DrivePickedFile | null = null;
let token: string | null = null;
pick.disabled = true;

async function initialize() {
  if (!validFlow(flow)) throw new Error('Open Drive from the Trama panel in ChatGPT.');
  const info = await relay('info', flow);
  if (!info.spki) throw new Error('Drive selection expired. Return to Trama and choose Drive again.');
  publicKey = await importRelayKey(info.spki, flow);
  pick.disabled = false;
  status.textContent = 'Ready to choose a file.';
}
void initialize().catch(error => { status.textContent = error instanceof Error ? error.message : 'Secure transfer unavailable.'; });

async function transfer() {
  if (!picked || !token || !publicKey || !validFlow(flow)) return;
  send.disabled = true;
  status.textContent = 'Sending your selection securely…';
  try {
    const envelope = await sealSelection(publicKey, { token, picked });
    await relay('send', flow, { envelope });
    token = null; picked = null; clearAccessToken();
    pick.hidden = true; send.hidden = true; close.hidden = false;
    document.getElementById('instructions')!.textContent = 'Your selection has been sent to Trama.';
    status.textContent = 'Done. Return to your ChatGPT tab to continue. You can close this tab.';
  } catch {
    status.textContent = 'Transfer failed. Retry the secure transfer, or return to Trama and choose Drive again.';
    send.hidden = false; send.disabled = false;
  }
}
pick.addEventListener('click', async () => {
  if (!publicKey) return;
  pick.disabled = true; send.hidden = true; picked = null;
  try {
    token = getAccessToken() || (await googleSignIn())?.accessToken || null;
    if (!token) throw new Error('Google sign-in was canceled.');
    status.textContent = 'Choose a video or audio file in Google Drive.';
    picked = await openGoogleDrivePicker(token);
    if (!picked) { status.textContent = 'Selection canceled. Choose a file when ready.'; return; }
    pick.hidden = true;
    await transfer();
  } catch (error) {
    token = null; clearAccessToken();
    status.textContent = error instanceof Error ? error.message : 'Drive selection failed.';
  } finally { pick.disabled = false; }
});
send.addEventListener('click', () => void transfer());
close.addEventListener('click', () => window.close());
window.addEventListener('pagehide', () => { token = null; picked = null; clearAccessToken(); });
