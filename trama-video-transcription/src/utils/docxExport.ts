import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  UnderlineType,
  WidthType,
} from 'docx';
import type { TranscriptDocument } from '../types/transcript';
import {
  buildAnnotatedJeffersonEntries,
  type DocumentExportOptions,
  formatDocumentTitle,
  parseJeffersonSpans,
} from './documentExport';
import { JEFFERSON_REFERENCE_URL, JEFFERSON_SYMBOLS } from './jefferson';
import { formatTimestamp } from './transcript';

const FONT_SANS = 'Calibri';
const FONT_MONO = 'Courier New';

const NO_BORDER = {
  style: BorderStyle.NONE,
  size: 0,
  color: 'FFFFFF',
};

const HAIRLINE_BORDER = {
  style: BorderStyle.SINGLE,
  size: 2,
  color: 'ECEEF0',
};

const MONO_SIZE = 16; // 8pt — compact academic transcript density matching PDF reference

function buildJeffersonTextRuns(input: string): TextRun[] {
  const spans = parseJeffersonSpans(input);
  return spans.map((span) => {
    const color = span.comment
      ? '4A515A'
      : span.overlap
        ? '92400E'
        : span.pitch
          ? '0F5C6E'
          : span.quiet
            ? '5A6577'
            : span.tempo
              ? '1E293B'
              : '14171A';

    return new TextRun({
      text: span.text,
      font: FONT_MONO,
      size: span.comment ? MONO_SIZE - 1 : MONO_SIZE,
      color,
      italics: Boolean(span.comment),
      bold: Boolean(span.pitch || span.latch),
      underline: span.underline
        ? { type: UnderlineType.SINGLE, color: '14171A' }
        : undefined,
      shading: span.overlap
        ? {
            type: ShadingType.CLEAR,
            color: 'auto',
            fill: 'FEF3C7',
          }
        : undefined,
    });
  });
}

export async function buildAnnotatedJeffersonDocxBlob(
  doc: TranscriptDocument,
  pauseThresholdMs: number,
  options: DocumentExportOptions
): Promise<Blob> {
  const entries = buildAnnotatedJeffersonEntries(doc, pauseThresholdMs);
  const children: Array<Paragraph | Table> = [];

  // Title (matches clean academic PDF header)
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { after: 60 },
      children: [
        new TextRun({
          text: formatDocumentTitle(doc),
          font: FONT_SANS,
          size: 30,
          bold: true,
          color: '14171A',
        }),
      ],
    })
  );

  // Opening 00:00.000 multimodal scene line
  if (options.includeVideoContext && doc.video_context?.setting) {
    children.push(
      new Paragraph({
        spacing: { after: 120 },
        children: [
          new TextRun({
            text: '00:00.000 ',
            font: FONT_MONO,
            size: MONO_SIZE,
            bold: true,
            color: '14171A',
          }),
          new TextRun({
            text: `((${doc.video_context.setting}))`,
            font: FONT_MONO,
            size: MONO_SIZE,
            italics: true,
            color: '334155',
          }),
        ],
      })
    );
  } else {
    children.push(
      new Paragraph({
        spacing: { after: 100 },
        children: [
          new TextRun({
            text: `Language: ${doc.metadata.language.toUpperCase()}  ·  Pause threshold: ${pauseThresholdMs} ms  ·  Speakers: ${doc.speakers.map((s) => s.label).join(', ')}`,
            font: FONT_SANS,
            size: 16,
            color: '6C7480',
          }),
        ],
      })
    );
  }

  // Main Integrated Multimodal Jefferson Transcript Table (Courier New)
  const lineWidth = Math.max(2, String(entries.length).length);
  const numColPct = options.includeLineNumbers ? 5 : 0;
  const timeColPct = options.includeTimestamps ? 22 : 0;
  const speakerColPct = 13;
  const textColPct = 100 - numColPct - timeColPct - speakerColPct;

  const transcriptRows = entries.map((item) => {
    const { line, timeRangeLabel, speechText, inlineComment } = item;
    const isPause = line.type === 'pause';

    const rowCells: TableCell[] = [];

    if (options.includeLineNumbers) {
      rowCells.push(
        new TableCell({
          width: { size: numColPct, type: WidthType.PERCENTAGE },
          borders: {
            top: NO_BORDER,
            left: NO_BORDER,
            right: NO_BORDER,
            bottom: HAIRLINE_BORDER,
          },
          margins: { top: 28, bottom: 28, left: 0, right: 60 },
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              spacing: { before: 0, after: 0, line: 220 },
              children: [
                new TextRun({
                  text: String(line.line_number).padStart(lineWidth, '0'),
                  font: FONT_MONO,
                  size: MONO_SIZE - 1,
                  color: '6C7480',
                }),
              ],
            }),
          ],
        })
      );
    }

    if (options.includeTimestamps) {
      rowCells.push(
        new TableCell({
          width: { size: timeColPct, type: WidthType.PERCENTAGE },
          borders: {
            top: NO_BORDER,
            left: NO_BORDER,
            right: NO_BORDER,
            bottom: HAIRLINE_BORDER,
          },
          margins: { top: 28, bottom: 28, left: 20, right: 60 },
          children: [
            new Paragraph({
              spacing: { before: 0, after: 0, line: 220 },
              children: [
                new TextRun({
                  text: timeRangeLabel,
                  font: FONT_MONO,
                  size: MONO_SIZE - 1,
                  color: '4A515A',
                }),
              ],
            }),
          ],
        })
      );
    }

    rowCells.push(
      new TableCell({
        width: { size: speakerColPct, type: WidthType.PERCENTAGE },
        borders: {
          top: NO_BORDER,
          left: NO_BORDER,
          right: NO_BORDER,
          bottom: HAIRLINE_BORDER,
        },
        margins: { top: 28, bottom: 28, left: 20, right: 60 },
        children: [
          new Paragraph({
            spacing: { before: 0, after: 0, line: 220 },
            children: isPause
              ? []
              : [
                  new TextRun({
                    text: `${line.speaker_label ?? 'Speaker'}:`,
                    font: FONT_MONO,
                    size: MONO_SIZE,
                    bold: true,
                    color: '14171A',
                  }),
                ],
          }),
        ],
      })
    );

    const contentRuns: TextRun[] = isPause
      ? [
          new TextRun({
            text: `       ${speechText}`,
            font: FONT_MONO,
            size: MONO_SIZE,
            color: '14171A',
          }),
        ]
      : buildJeffersonTextRuns(speechText);

    if (options.includeAnnotations && inlineComment) {
      contentRuns.push(
        new TextRun({
          text: `  ${inlineComment}`,
          font: FONT_MONO,
          size: MONO_SIZE - 1,
          italics: true,
          color: '4A515A',
        })
      );
    }

    rowCells.push(
      new TableCell({
        width: { size: textColPct, type: WidthType.PERCENTAGE },
        borders: {
          top: NO_BORDER,
          left: NO_BORDER,
          right: NO_BORDER,
          bottom: HAIRLINE_BORDER,
        },
        margins: { top: 28, bottom: 28, left: 20, right: 0 },
        children: [
          new Paragraph({
            spacing: { before: 0, after: 0, line: 220 },
            children: contentRuns,
          }),
        ],
      })
    );

    return new TableRow({
      cantSplit: true,
      children: rowCells,
    });
  });

  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: transcriptRows,
    })
  );

  // Optional Video Context details section (topics, board text, timestamped actions)
  if (options.includeVideoContext && doc.video_context) {
    const ctx = doc.video_context;
    const hasDetails =
      ctx.topics.length > 0 || ctx.on_screen_text.length > 0 || ctx.key_actions.length > 0;

    if (hasDetails) {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 280, after: 80 },
          border: {
            bottom: { style: BorderStyle.SINGLE, size: 4, color: 'D1D5DB', space: 4 },
          },
          children: [
            new TextRun({
              text: 'Video context',
              font: FONT_SANS,
              size: 22,
              bold: true,
              color: '14171A',
            }),
          ],
        })
      );

      if (ctx.topics.length > 0) {
        children.push(
          new Paragraph({
            spacing: { before: 60, after: 30 },
            children: [
              new TextRun({
                text: 'Topics covered',
                font: FONT_SANS,
                size: 18,
                bold: true,
                color: '14171A',
              }),
            ],
          })
        );
        for (const topic of ctx.topics) {
          children.push(
            new Paragraph({
              spacing: { after: 20 },
              indent: { left: 220 },
              children: [
                new TextRun({ text: '•  ', font: FONT_SANS, size: 17, color: '0F5C6E' }),
                new TextRun({ text: topic, font: FONT_SANS, size: 17, color: '4A515A' }),
              ],
            })
          );
        }
      }

      if (ctx.on_screen_text.length > 0) {
        children.push(
          new Paragraph({
            spacing: { before: 90, after: 30 },
            children: [
              new TextRun({
                text: 'On-screen & board text',
                font: FONT_SANS,
                size: 18,
                bold: true,
                color: '14171A',
              }),
            ],
          })
        );
        for (const entry of ctx.on_screen_text) {
          children.push(
            new Paragraph({
              spacing: { after: 20 },
              indent: { left: 220 },
              children: [
                new TextRun({
                  text: entry,
                  font: FONT_MONO,
                  size: 16,
                  color: '14171A',
                }),
              ],
            })
          );
        }
      }

      if (ctx.key_actions.length > 0) {
        children.push(
          new Paragraph({
            spacing: { before: 90, after: 30 },
            children: [
              new TextRun({
                text: 'Key visual actions',
                font: FONT_SANS,
                size: 18,
                bold: true,
                color: '14171A',
              }),
            ],
          })
        );
        for (const action of ctx.key_actions) {
          children.push(
            new Paragraph({
              spacing: { after: 25 },
              indent: { left: 220 },
              children: [
                new TextRun({
                  text: `${formatTimestamp(action.at_seconds, true)}  `,
                  font: FONT_MONO,
                  size: 16,
                  bold: true,
                  color: '0F5C6E',
                }),
                new TextRun({
                  text: action.description,
                  font: FONT_SANS,
                  size: 17,
                  color: '4A515A',
                }),
              ],
            })
          );
        }
      }
    }
  }

  // Optional Complete Jefferson Symbol Legend
  if (options.includeSymbolLegend) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 280, after: 60 },
        border: {
          bottom: { style: BorderStyle.SINGLE, size: 4, color: 'D1D5DB', space: 4 },
        },
        children: [
          new TextRun({
            text: 'Jefferson symbol legend',
            font: FONT_SANS,
            size: 22,
            bold: true,
            color: '14171A',
          }),
        ],
      })
    );

    children.push(
      new Paragraph({
        spacing: { after: 80 },
        children: [
          new TextRun({
            text: `Complete reference: ${JEFFERSON_REFERENCE_URL}`,
            font: FONT_SANS,
            size: 15,
            color: '6C7480',
          }),
        ],
      })
    );

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: JEFFERSON_SYMBOLS.map(
          (sym) =>
            new TableRow({
              cantSplit: true,
              children: [
                new TableCell({
                  width: { size: 16, type: WidthType.PERCENTAGE },
                  borders: {
                    top: NO_BORDER,
                    left: NO_BORDER,
                    right: NO_BORDER,
                    bottom: HAIRLINE_BORDER,
                  },
                  margins: { top: 36, bottom: 36, left: 20, right: 60 },
                  children: [
                    new Paragraph({
                      children: [
                        new TextRun({
                          text: sym.symbol,
                          font: FONT_MONO,
                          size: 15,
                          bold: true,
                          color: '0F5C6E',
                        }),
                      ],
                    }),
                  ],
                }),
                new TableCell({
                  width: { size: 24, type: WidthType.PERCENTAGE },
                  borders: {
                    top: NO_BORDER,
                    left: NO_BORDER,
                    right: NO_BORDER,
                    bottom: HAIRLINE_BORDER,
                  },
                  margins: { top: 36, bottom: 36, left: 20, right: 60 },
                  children: [
                    new Paragraph({
                      children: [
                        new TextRun({
                          text: sym.name,
                          font: FONT_SANS,
                          size: 15,
                          bold: true,
                          color: '14171A',
                        }),
                      ],
                    }),
                  ],
                }),
                new TableCell({
                  width: { size: 60, type: WidthType.PERCENTAGE },
                  borders: {
                    top: NO_BORDER,
                    left: NO_BORDER,
                    right: NO_BORDER,
                    bottom: HAIRLINE_BORDER,
                  },
                  margins: { top: 36, bottom: 36, left: 20, right: 20 },
                  children: [
                    new Paragraph({
                      children: [
                        new TextRun({
                          text: sym.meaning,
                          font: FONT_SANS,
                          size: 15,
                          color: '4A515A',
                        }),
                      ],
                    }),
                  ],
                }),
              ],
            })
        ),
      })
    );
  }

  const wordDoc = new Document({
    title: formatDocumentTitle(doc),
    description:
      'Integrated multimodal Jefferson Transcription System output generated by Trama.',
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 720,
              right: 680,
              bottom: 720,
              left: 680,
            },
          },
        },
        children,
      },
    ],
  });

  return Packer.toBlob(wordDoc);
}
