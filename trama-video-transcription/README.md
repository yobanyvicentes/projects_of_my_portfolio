# Trama — Video Transcription

A PHP and React application for turning audio and video into structured, speaker-diarized transcripts. Trama combines multimodal analysis, Jefferson notation, timeline editing, document exports and an MCP interface.

## Features

- Audio and video uploads with configurable size limits
- Gemini Interactions and GenerateContent adapters, plus an OpenAI provider
- Speaker turns, timestamps, overlaps, pauses and visual annotations
- Editable transcript, Jefferson view and timeline
- Word, text and JSON export
- Optional Google Drive and Docs integration
- MCP transcription panel and temporary encrypted result recovery

## Architecture

The React/TypeScript frontend communicates with a PHP API. A provider registry selects the transcription adapter. The backend validates media and normalizes structured model responses into a shared transcript format. The MCP panel uses the same API and requires explicit sharing of results.

## Local development

Requirements are Node.js 24, PHP 8.2 or newer with cURL, fileinfo and OpenSSL, and a web server that can serve PHP and the built frontend.

```bash
npm install
npm test
npm run lint
npm run test:pwa
php tests/run.php
npm run build
```

The Vite development server serves the frontend. Configure a PHP web server or reverse proxy for the `api/` routes to use the backend. The included Apache configuration illustrates the production routing and restrictions on internal source directories. The `dist/` directory contains the built frontend and MCP bundle. Deploy only the required files and keep private configuration outside the document root.

## Configuration

Copy `.env.example` to `.env.local` for optional Google integration. Supply your own Firebase web configuration and enable Google Authentication, Drive API and the Google Picker for your authorized domains. Configure appropriate API key restrictions. The application can run without Google Drive configuration.

For PHP, use environment variables or a private `trama-config.php` outside the document root. The example shows the upload limit. Configure PHP upload, POST and memory limits for your environment. Provider keys are entered privately in the interface for each request; never commit keys or paste them into a conversation.

For an MCP deployment, replace the example origin in `src-php/Mcp/OriginPolicy.php`, `src/mcp/widget.ts` and `src/mcp/driveRelayCrypto.ts` with your HTTPS origin, then rebuild. Review the origin policy and register the MCP endpoint with your client. The example domain is reserved and is not a live service.

## Testing

TypeScript tests use Node's test runner. PHP tests use simulated provider responses and exercise normalization, MCP, recovery and provider adapters without calling paid APIs. No real media or credentials are included.

## Privacy

Transcription sends the selected media and the supplied key to the configured backend and provider. Provider processing may incur charges. Review the provider's data handling and retention terms before processing sensitive recordings. Example transcript data is synthetic.
