import { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Pencil,
  Plus,
  X,
} from 'lucide-react';
import type { VideoContext, VideoContextEvent } from '../types/transcript';
import { formatTimestamp, parseTimestampToSeconds } from '../utils/transcript';

interface VideoContextCardProps {
  context: VideoContext;
  currentTime: number;
  onSeek: (seconds: number) => void;
  onUpdateContext: (next: VideoContext) => void;
}

export function VideoContextCard({
  context,
  currentTime,
  onSeek,
  onUpdateContext,
}: VideoContextCardProps) {
  const [isExpanded, setIsExpanded] = useState(true);
  const [isEditingSetting, setIsEditingSetting] = useState(false);
  const [draftSetting, setDraftSetting] = useState(context.setting);

  const [isAddingTopic, setIsAddingTopic] = useState(false);
  const [newTopic, setNewTopic] = useState('');

  const [isAddingScreenText, setIsAddingScreenText] = useState(false);
  const [newScreenText, setNewScreenText] = useState('');

  const [isAddingAction, setIsAddingAction] = useState(false);
  const [newActionTime, setNewActionTime] = useState('');
  const [newActionDesc, setNewActionDesc] = useState('');

  function saveSetting() {
    onUpdateContext({
      ...context,
      setting: draftSetting.trim(),
    });
    setIsEditingSetting(false);
  }

  function addTopic() {
    const trimmed = newTopic.trim();
    if (!trimmed) return;
    onUpdateContext({
      ...context,
      topics: [...context.topics, trimmed],
    });
    setNewTopic('');
    setIsAddingTopic(false);
  }

  function removeTopic(index: number) {
    onUpdateContext({
      ...context,
      topics: context.topics.filter((_, idx) => idx !== index),
    });
  }

  function addScreenText() {
    const trimmed = newScreenText.trim();
    if (!trimmed) return;
    onUpdateContext({
      ...context,
      on_screen_text: [...context.on_screen_text, trimmed],
    });
    setNewScreenText('');
    setIsAddingScreenText(false);
  }

  function removeScreenText(index: number) {
    onUpdateContext({
      ...context,
      on_screen_text: context.on_screen_text.filter((_, idx) => idx !== index),
    });
  }

  function addAction() {
    const desc = newActionDesc.trim();
    if (!desc) return;
    const atSeconds = newActionTime.trim()
      ? parseTimestampToSeconds(newActionTime)
      : Math.max(0, Math.round(currentTime * 10) / 10);
    const nextEvent: VideoContextEvent = {
      id: `ctx-act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      at_seconds: atSeconds,
      description: desc,
    };
    const nextActions = [...context.key_actions, nextEvent].sort(
      (a, b) => a.at_seconds - b.at_seconds
    );
    onUpdateContext({
      ...context,
      key_actions: nextActions,
    });
    setNewActionTime('');
    setNewActionDesc('');
    setIsAddingAction(false);
  }

  function removeAction(id: string) {
    onUpdateContext({
      ...context,
      key_actions: context.key_actions.filter((ev) => ev.id !== id),
    });
  }

  const totalItems =
    context.topics.length + context.on_screen_text.length + context.key_actions.length;

  return (
    <section
      aria-label="Video context"
      className="overflow-hidden rounded-lg border border-[#E2E4E7] bg-white"
    >
      {/* Header bar */}
      <div className="flex items-center justify-between gap-4 border-b border-[#E2E4E7] px-4 py-3 sm:px-6">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <h2 className="text-sm font-semibold text-[#14171A]">
              Video context
            </h2>
            <span className="font-mono text-[11px] tabular-nums text-[#6C7480]">
              {context.topics.length} topics · {context.on_screen_text.length} text · {context.key_actions.length} actions
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[#6C7480]">
            Scene overview, subjects covered, visible whiteboard/screen text, and timestamped visual actions.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsExpanded((prev) => !prev)}
          aria-expanded={isExpanded}
          className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md px-2.5 py-1.5 text-xs font-medium text-[#4A515A] hover:bg-[#F6F6F4] hover:text-[#14171A] transition-colors"
        >
          <span>{isExpanded ? 'Hide' : 'Show'}</span>
          {isExpanded ? (
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
      </div>

      {isExpanded && (
        <div className="grid grid-cols-1 divide-y divide-[#E2E4E7] lg:grid-cols-12 lg:divide-y-0 lg:divide-x">
          {/* Left column: Setting & Topics */}
          <div className="space-y-5 p-4 sm:p-6 lg:col-span-6">
            {/* Setting & Overview */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#14171A]">
                  Setting & overview
                </h3>
                {!isEditingSetting && (
                  <button
                    type="button"
                    onClick={() => {
                      setDraftSetting(context.setting);
                      setIsEditingSetting(true);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#6C7480] hover:text-[#0F5C6E] transition-colors"
                  >
                    <Pencil className="h-3 w-3" aria-hidden="true" />
                    <span>Edit</span>
                  </button>
                )}
              </div>

              {isEditingSetting ? (
                <div className="mt-2 space-y-2">
                  <textarea
                    autoFocus
                    rows={4}
                    aria-label="Edit video setting and overview"
                    value={draftSetting}
                    onChange={(e) => setDraftSetting(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setIsEditingSetting(false);
                      }
                    }}
                    placeholder="Describe the environment, participants, classroom/room layout, and overall context..."
                    className="w-full rounded-md border border-[#0F5C6E] bg-white p-2.5 text-sm leading-relaxed text-[#14171A]"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={saveSetting}
                      className="inline-flex items-center gap-1 rounded bg-[#0F5C6E] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0B4755]"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsEditingSetting(false)}
                      className="rounded border border-[#E2E4E7] bg-white px-3 py-1.5 text-xs font-medium text-[#4A515A] hover:bg-[#F6F6F4]"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <p className="mt-1.5 text-sm leading-relaxed text-[#4A515A]">
                  {context.setting || 'No overall setting description yet. Click Edit to add one.'}
                </p>
              )}
            </div>

            {/* Topics covered */}
            <div className="border-t border-[#E2E4E7] pt-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#14171A]">
                  Topics covered
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setIsAddingTopic(true);
                    setNewTopic('');
                  }}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#0F5C6E] hover:underline"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                  <span>Add topic</span>
                </button>
              </div>

              {context.topics.length > 0 ? (
                <ul className="mt-2 space-y-1.5 text-sm text-[#4A515A]">
                  {context.topics.map((topic, idx) => (
                    <li
                      key={`${topic}-${idx}`}
                      className="group flex items-start justify-between gap-3"
                    >
                      <span className="flex items-start gap-2 min-w-0">
                        <span
                          className="mt-2 h-1 w-1 shrink-0 rounded-full bg-[#0F5C6E]"
                          aria-hidden="true"
                        />
                        <span className="text-[13.5px] leading-snug text-[#14171A]">
                          {topic}
                        </span>
                      </span>
                      <button
                        type="button"
                        aria-label={`Remove topic ${topic}`}
                        onClick={() => removeTopic(idx)}
                        className="mt-0.5 shrink-0 text-[#8A929E] opacity-100 sm:opacity-0 sm:group-hover:opacity-100 hover:text-[#B91C1C] transition-opacity"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                !isAddingTopic && (
                  <p className="mt-1.5 text-xs text-[#6C7480]">
                    No topics listed yet.
                  </p>
                )
              )}

              {isAddingTopic && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    addTopic();
                  }}
                  className="mt-2.5 flex flex-wrap items-center gap-2"
                >
                  <input
                    autoFocus
                    type="text"
                    aria-label="New topic"
                    placeholder="e.g., Weather vocabulary and pronunciation"
                    value={newTopic}
                    onChange={(e) => setNewTopic(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setIsAddingTopic(false);
                    }}
                    className="min-w-0 flex-1 rounded border border-[#E2E4E7] bg-white px-2.5 py-1.5 text-xs text-[#14171A]"
                  />
                  <button
                    type="submit"
                    className="rounded bg-[#0F5C6E] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0B4755]"
                  >
                    Add
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAddingTopic(false)}
                    className="text-xs text-[#6C7480] hover:text-[#14171A]"
                  >
                    Cancel
                  </button>
                </form>
              )}
            </div>
          </div>

          {/* Right column: On-screen/board text & Key visual actions */}
          <div className="space-y-5 p-4 sm:p-6 lg:col-span-6">
            {/* On-screen & whiteboard text */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#14171A]">
                  On-screen & board text
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setIsAddingScreenText(true);
                    setNewScreenText('');
                  }}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#0F5C6E] hover:underline"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                  <span>Add text</span>
                </button>
              </div>

              {context.on_screen_text.length > 0 ? (
                <ul className="mt-2 divide-y divide-[#EFEFED] border-t border-b border-[#EFEFED]">
                  {context.on_screen_text.map((entry, idx) => (
                    <li
                      key={`${entry}-${idx}`}
                      className="group flex items-start justify-between gap-3 py-2"
                    >
                      <span className="font-mono text-xs leading-relaxed text-[#14171A]">
                        {entry}
                      </span>
                      <button
                        type="button"
                        aria-label={`Remove on-screen text ${entry}`}
                        onClick={() => removeScreenText(idx)}
                        className="mt-0.5 shrink-0 text-[#8A929E] opacity-100 sm:opacity-0 sm:group-hover:opacity-100 hover:text-[#B91C1C] transition-opacity"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                !isAddingScreenText && (
                  <p className="mt-1.5 text-xs text-[#6C7480]">
                    No whiteboard, slide, or screen text detected.
                  </p>
                )
              )}

              {isAddingScreenText && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    addScreenText();
                  }}
                  className="mt-2.5 flex flex-wrap items-center gap-2"
                >
                  <input
                    autoFocus
                    type="text"
                    aria-label="New on-screen or board text"
                    placeholder='e.g., Whiteboard: "Weather — sunny, rainy"'
                    value={newScreenText}
                    onChange={(e) => setNewScreenText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setIsAddingScreenText(false);
                    }}
                    className="min-w-0 flex-1 rounded border border-[#E2E4E7] bg-white px-2.5 py-1.5 font-mono text-xs text-[#14171A]"
                  />
                  <button
                    type="submit"
                    className="rounded bg-[#0F5C6E] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0B4755]"
                  >
                    Add
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAddingScreenText(false)}
                    className="text-xs text-[#6C7480] hover:text-[#14171A]"
                  >
                    Cancel
                  </button>
                </form>
              )}
            </div>

            {/* Key visual actions */}
            <div className="border-t border-[#E2E4E7] pt-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#14171A]">
                  Key visual actions
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setIsAddingAction(true);
                    setNewActionTime(formatTimestamp(currentTime, false));
                    setNewActionDesc('');
                  }}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#0F5C6E] hover:underline"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                  <span>Add action</span>
                </button>
              </div>

              {context.key_actions.length > 0 ? (
                <ul className="mt-2 space-y-2">
                  {context.key_actions.map((ev) => (
                    <li
                      key={ev.id}
                      className="group flex items-start justify-between gap-3 text-sm"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => onSeek(ev.at_seconds)}
                          className="mt-0.5 shrink-0 font-mono text-[11px] font-medium tabular-nums text-[#0F5C6E] hover:underline"
                        >
                          {formatTimestamp(ev.at_seconds, false)}
                        </button>
                        <span className="text-[13.5px] leading-snug text-[#4A515A]">
                          {ev.description}
                        </span>
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove action ${ev.description}`}
                        onClick={() => removeAction(ev.id)}
                        className="mt-0.5 shrink-0 text-[#8A929E] opacity-100 sm:opacity-0 sm:group-hover:opacity-100 hover:text-[#B91C1C] transition-opacity"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                !isAddingAction && (
                  <p className="mt-1.5 text-xs text-[#6C7480]">
                    {totalItems === 0
                      ? 'No visual actions recorded for this media file.'
                      : 'No visual actions recorded yet.'}
                  </p>
                )
              )}

              {isAddingAction && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    addAction();
                  }}
                  className="mt-2.5 flex flex-wrap items-center gap-2"
                >
                  <input
                    type="text"
                    aria-label="Action timestamp"
                    placeholder="00:15"
                    value={newActionTime}
                    onChange={(e) => setNewActionTime(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setIsAddingAction(false);
                    }}
                    className="w-20 rounded border border-[#E2E4E7] bg-white px-2 py-1.5 font-mono text-xs tabular-nums text-[#14171A]"
                  />
                  <input
                    autoFocus
                    type="text"
                    aria-label="Action description"
                    placeholder='e.g., Teacher writes "weather" on the board'
                    value={newActionDesc}
                    onChange={(e) => setNewActionDesc(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setIsAddingAction(false);
                    }}
                    className="min-w-0 flex-1 rounded border border-[#E2E4E7] bg-white px-2.5 py-1.5 text-xs text-[#14171A]"
                  />
                  <button
                    type="submit"
                    className="rounded bg-[#0F5C6E] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0B4755]"
                  >
                    Add
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAddingAction(false)}
                    className="text-xs text-[#6C7480] hover:text-[#14171A]"
                  >
                    Cancel
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
