import { useEffect, useState } from 'react';
import { Download, WifiOff, X } from 'lucide-react';

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function isStandalone(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function PwaControls({ showInstall }: { showInstall: boolean }) {
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(isStandalone);
  const [showHelp, setShowHelp] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setInstallPrompt(null);
      setShowHelp(false);
    };
    const onConnection = () => setOnline(navigator.onLine);
    const media = window.matchMedia('(display-mode: standalone)');
    const onDisplayMode = () => setInstalled(isStandalone());
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    window.addEventListener('online', onConnection);
    window.addEventListener('offline', onConnection);
    media.addEventListener('change', onDisplayMode);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
      window.removeEventListener('online', onConnection);
      window.removeEventListener('offline', onConnection);
      media.removeEventListener('change', onDisplayMode);
    };
  }, []);

  async function install() {
    if (!installPrompt) {
      setShowHelp(true);
      return;
    }
    try {
      await installPrompt.prompt();
      const { outcome } = await installPrompt.userChoice;
      if (outcome === 'accepted') setInstalled(true);
    } catch {
      setShowHelp(true);
    } finally {
      setInstallPrompt(null);
    }
  }

  if (online && (installed || !showInstall)) return null;
  return (
    <div className="mx-auto max-w-6xl px-4 pt-3 sm:px-6" aria-live="polite">
      <div className="flex flex-wrap items-center justify-end gap-3">
        {!online && (
          <span className="mr-auto inline-flex items-center gap-2 rounded-md bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
            <WifiOff className="h-4 w-4" aria-hidden="true" />
            Offline. Local tools remain available; AI and Google Drive need internet.
          </span>
        )}
        {showInstall && !installed && (
          <button type="button" onClick={install}
            className="inline-flex items-center gap-2 rounded-md border border-[#E2E4E7] bg-white px-3 py-2 text-xs font-semibold text-[#0F5C6E] hover:bg-[#E9F2F4]">
            <Download className="h-4 w-4" aria-hidden="true" />
            Install app
          </button>
        )}
      </div>
      {showInstall && !installed && showHelp && (
        <div className="mt-2 rounded-md border border-[#E2E4E7] bg-white p-3 text-sm text-[#4A515A]">
          <div className="flex items-center justify-between gap-3">
            <p className="font-semibold text-[#14171A]">Install Trama</p>
            <button type="button" onClick={() => setShowHelp(false)} aria-label="Close installation instructions"><X className="h-4 w-4" /></button>
          </div>
          <p className="mt-1">On iPhone or iPad, open Trama in Safari, tap Share and choose Add to Home Screen. On other devices, use your browser's Install app or Add to Home Screen option when available.</p>
        </div>
      )}
    </div>
  );
}
