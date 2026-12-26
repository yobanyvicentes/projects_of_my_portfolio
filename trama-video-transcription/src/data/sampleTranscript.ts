import { SPEAKER_COLORS, type TranscriptDocument } from '../types/transcript';

export const SAMPLE_TRANSCRIPT: TranscriptDocument = {
  schema_version: '1.0',
  metadata: {
    source_filename: 'product-review-roundtable-2026.mp4',
    mime_type: 'video/mp4',
    file_size_bytes: 18_420_000,
    duration_seconds: 86.4,
    language: 'en',
    created_at: '2026-12-22T10:15:00.000Z',
    model: 'gemini-helium',
    pause_threshold_ms: 500,
    is_sample: true,
    summary:
      'Team roundtable between three participants reviewing a video editor redesign, featuring natural overlaps, laughter, reflective pauses, and final launch decisions.',
  },
  video_context: {
    setting:
      'Bright product studio conference room with three colleagues seated around a light oak table facing a wall-mounted monitor showing a video editor timeline prototype and a whiteboard behind them.',
    topics: [
      'Beta usability review of the redesigned subtitle and pause panel',
      'Reducing JSON export size with optional visual annotations',
      'Improving multi-speaker overlap detection accuracy under 500 ms',
      'Setting the default silence threshold at 500 ms before Thursday demo',
    ],
    on_screen_text: [
      'Whiteboard: "Beta Launch Checklist — Thu Demo"',
      'Whiteboard: "Default silence threshold: 500 ms"',
      'Monitor slide: "Pause Detection Speed: 1.9x faster after card cleanup"',
    ],
    key_actions: [
      {
        id: 'ctx-act-1',
        at_seconds: 4.1,
        description: 'Lucy nods to the camera while opening the beta review session.',
      },
      {
        id: 'ctx-act-2',
        at_seconds: 12.6,
        description: 'Matt leans forward and gestures toward the subtitle panel chart on the wall monitor.',
      },
      {
        id: 'ctx-act-3',
        at_seconds: 37.9,
        description: 'Clara points to the overlap timing window graphic on screen explaining the 500 ms tuning.',
      },
      {
        id: 'ctx-act-4',
        at_seconds: 53.0,
        description: 'Lucy turns briefly toward the whiteboard note reading "Default silence threshold: 500 ms".',
      },
      {
        id: 'ctx-act-5',
        at_seconds: 81.0,
        description: 'Lucy smiles and closes her notebook after confirming Thursday approval.',
      },
    ],
  },
  speakers: [
    {
      id: 'SPEAKER_1',
      label: 'Lucy Bennett',
      role: 'Moderator',
      color: SPEAKER_COLORS[0],
    },
    {
      id: 'SPEAKER_2',
      label: 'Matt Brooks',
      role: 'Product Design',
      color: SPEAKER_COLORS[1],
    },
    {
      id: 'SPEAKER_3',
      label: 'Clara Hughes',
      role: 'Engineering',
      color: SPEAKER_COLORS[2],
    },
  ],
  segments: [
    {
      id: 'seg-1',
      speaker_id: 'SPEAKER_1',
      start: 0.4,
      end: 7.8,
      text: 'Welcome back everyone. Today we want to wrap up the beta review before kicking off trials with the first post-production studios.',
      jefferson_text:
        '↑Welcome back everyone. (.) Today we want to wrap up the _beta_ review, >before kicking off< trials with the first post-production studios. ((nods to camera))',
      confidence: 0.97,
      annotations: [
        {
          id: 'ann-1',
          label: 'warm tone',
          category: 'emotion',
          at_seconds: 0.4,
        },
        {
          id: 'ann-2',
          label: 'nods to camera',
          category: 'visual',
          at_seconds: 4.1,
        },
      ],
    },
    {
      id: 'seg-2',
      speaker_id: 'SPEAKER_2',
      start: 8.75,
      end: 17.2,
      text: 'I have good news about the subtitle panel. After removing the nested cards, editors located long pauses nearly twice as fast.',
      jefferson_text:
        'I have good news about the subtitle panel. After removing the nested cards, editors located long pauses nearly _TWICE_ [as fast.]',
      confidence: 0.95,
      annotations: [
        {
          id: 'ann-3',
          label: 'emphasis',
          category: 'emphasis',
          at_seconds: 13.8,
          note: 'Highlights the usability testing outcome.',
        },
      ],
    },
    {
      id: 'seg-3',
      speaker_id: 'SPEAKER_3',
      start: 16.05,
      end: 23.6,
      text: 'Yeah, and we also reduced the exported file size because teams can now choose whether to include visual annotations inside the JSON.',
      jefferson_text:
        '[Yea::h, and we] also re_du_ced the exported file size, (0.3) because teams can now choose whether to include visual annotations inside the JSON.=',
      confidence: 0.94,
      annotations: [
        {
          id: 'ann-4',
          label: 'cuts in on final phrase',
          category: 'interruption',
          at_seconds: 16.05,
        },
      ],
    },
    {
      id: 'seg-4',
      speaker_id: 'SPEAKER_1',
      start: 25.4,
      end: 31.1,
      text: 'That feels essential. Did we run into any issues with clips where three people speak at the exact same time?',
      jefferson_text:
        '=.hhh That feels _es_sential. ↓Did we run into any issues with clips where three people speak at the exact same time?',
      confidence: 0.96,
      annotations: [
        {
          id: 'ann-5',
          label: 'reflective pause prior',
          category: 'non_verbal',
          at_seconds: 25.4,
        },
      ],
    },
    {
      id: 'seg-5',
      speaker_id: 'SPEAKER_3',
      start: 31.7,
      end: 42.3,
      text: 'In the first batch there was confusion whenever an overlap lasted under half a second. We tuned the timing window and now it separates both tracks cleanly.',
      jefferson_text:
        '((throat clear)) In the first batch there was con- confusion whenever an overlap lasted under half a second. We tuned the timing window and now it separates both [tracks cleanly.] ((points to chart))',
      confidence: 0.92,
      annotations: [
        {
          id: 'ann-6',
          label: 'throat clear',
          category: 'vocal',
          at_seconds: 31.7,
        },
        {
          id: 'ann-7',
          label: 'points to chart on screen',
          category: 'visual',
          at_seconds: 37.9,
        },
      ],
    },
    {
      id: 'seg-6',
      speaker_id: 'SPEAKER_2',
      start: 40.8,
      end: 47.4,
      text: 'Right, that is exactly where the amber hatching on the timeline makes it so much easier to spot overlaps at a glance.',
      jefferson_text:
        '[Ri::ght,] that is exactly where the amber hatching on the timeline makes it so(h) much easier to spot overlaps at a glance. heh heh',
      confidence: 0.93,
      annotations: [
        {
          id: 'ann-8',
          label: 'brief laughter',
          category: 'vocal',
          at_seconds: 44.2,
        },
      ],
    },
    {
      id: 'seg-7',
      speaker_id: 'SPEAKER_1',
      start: 50.6,
      end: 58.9,
      text: 'Excellent. Before we wrap up, are we all aligned on setting the default silence threshold at five hundred milliseconds?',
      jefferson_text:
        '↑Excellent. Before we wrap up, are we all aligned on setting the default silence threshold at <five hundred milliseconds>?',
      confidence: 0.98,
      annotations: [
        {
          id: 'ann-9',
          label: 'emphasis on threshold',
          category: 'emphasis',
          at_seconds: 56.3,
        },
      ],
    },
    {
      id: 'seg-8',
      speaker_id: 'SPEAKER_2',
      start: 59.35,
      end: 65.8,
      text: 'Works for me. And I like that an editor can drag that slider afterward without re-processing the whole video.',
      jefferson_text:
        'Works for _me_. And I like that an editor can drag that slider afterward >without re-processing the< [whole video.]',
      confidence: 0.96,
      annotations: [],
    },
    {
      id: 'seg-9',
      speaker_id: 'SPEAKER_3',
      start: 64.9,
      end: 72.5,
      text: 'Totally agree. That way each team decides whether to capture breaths or focus strictly on larger editorial pauses.',
      jefferson_text:
        '[°Totally agree.°] hhh That way each team decides whether to capture breaths¿ or focus strictly on larger editorial _pau_ses.',
      confidence: 0.95,
      annotations: [
        {
          id: 'ann-10',
          label: 'soft sigh',
          category: 'vocal',
          at_seconds: 65.1,
        },
      ],
    },
    {
      id: 'seg-10',
      speaker_id: 'SPEAKER_1',
      start: 75.2,
      end: 84.8,
      text: 'Perfect, then Thursday is approved. Thank you both for all the work this week; see you at the demo.',
      jefferson_text:
        'Perfect, then Thursday is APPROVED. °Thank you both° for all the work this week; see you at the demo. ((smiles))',
      confidence: 0.98,
      annotations: [
        {
          id: 'ann-11',
          label: 'smiles',
          category: 'visual',
          at_seconds: 81.0,
        },
      ],
    },
  ],
};
