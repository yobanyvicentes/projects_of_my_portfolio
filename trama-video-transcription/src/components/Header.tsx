import { Download, Plus } from 'lucide-react';

export type WorkspaceTab = 'upload' | 'transcript' | 'jefferson' | 'timeline' | 'export' | 'settings';

interface HeaderProps {
  activeTab: WorkspaceTab;
  hasTranscript: boolean;
  onSelectTab: (tab: WorkspaceTab) => void;
  onNewVideo: () => void;
  onLoadSample: () => void;
}

export function Header({
  activeTab,
  hasTranscript,
  onSelectTab,
  onNewVideo,
  onLoadSample,
}: HeaderProps) {
  const navItems: Array<{ id: WorkspaceTab; label: string; requiresDoc: boolean }> = [
    { id: 'upload', label: 'Upload', requiresDoc: false },
    { id: 'transcript', label: 'Transcript', requiresDoc: true },
    { id: 'jefferson', label: 'Jefferson', requiresDoc: true },
    { id: 'timeline', label: 'Timeline', requiresDoc: true },
    { id: 'export', label: 'Export', requiresDoc: true },
    { id: 'settings', label: 'AI Settings', requiresDoc: false },
  ];

  const renderNavLinks = (mobile = false) =>
    navItems.map((item) => {
      const disabled = item.requiresDoc && !hasTranscript;
      const isActive = activeTab === item.id;
      return (
        <button
          key={item.id}
          type="button"
          disabled={disabled}
          aria-current={isActive ? 'page' : undefined}
          onClick={() => onSelectTab(item.id)}
          className={`relative whitespace-nowrap shrink-0 font-medium transition-colors ${
            mobile ? 'py-2.5 text-xs' : 'py-4 text-sm'
          } ${
            isActive
              ? 'text-[#0F5C6E]'
              : disabled
                ? 'cursor-not-allowed text-[#A0A7B1]'
                : 'text-[#4A515A] hover:text-[#14171A]'
          }`}
        >
          {item.label}
          {isActive && (
            <span
              aria-hidden="true"
              className="absolute inset-x-0 bottom-0 h-[2px] bg-[#0F5C6E]"
            />
          )}
        </button>
      );
    });

  return (
    <header className="sticky top-0 z-30 border-b border-[#E2E4E7] bg-[#FFFFFF]/95 backdrop-blur-sm">
      <div className="mx-auto flex h-12 md:h-14 max-w-[1440px] items-center justify-between gap-6 px-4 sm:px-6 lg:gap-8 lg:px-8">
        {/* Zone 1: Brand wordmark only */}
        <button
          type="button"
          onClick={() => onSelectTab(hasTranscript ? 'transcript' : 'upload')}
          className="whitespace-nowrap shrink-0 text-lg font-bold tracking-tight text-[#14171A] hover:text-[#0F5C6E] transition-colors"
        >
          Trama
        </button>

        {/* Zone 2: Desktop single-line navigation */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-6"
        >
          {renderNavLinks(false)}
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center shrink-0">
          {!hasTranscript ? (
            <button
              type="button"
              onClick={onLoadSample}
              className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-md bg-[#14171A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2A2F36] transition-colors"
            >
              <span>View sample</span>
            </button>
          ) : activeTab !== 'export' ? (
            <button
              type="button"
              onClick={() => onSelectTab('export')}
              className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-md bg-[#0F5C6E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B4755] transition-colors"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Export</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onNewVideo}
              className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-md bg-[#14171A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2A2F36] transition-colors"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>New video</span>
            </button>
          )}
        </div>
      </div>

      {/* Mobile navigation strip */}
      <nav
        aria-label="Mobile navigation"
        className="flex md:hidden items-center gap-4 overflow-x-auto border-t border-[#E2E4E7] px-4"
      >
        {renderNavLinks(true)}
      </nav>
    </header>
  );
}
