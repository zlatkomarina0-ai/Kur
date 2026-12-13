# SKOLKA META HERMETIK

Minimal chat interface matching the SKOLKA specification.

## Run
- Node.js 20+
- Set `OPENAI_API_KEY` in the server environment (never in browser code).
- Optional: set `OPENAI_MODEL` (defaults to `gpt-4.1-mini`).
- Run `npm start`, then open the printed local address.

## Included
- Header: two-line menu on the left, SKOLKA centered, no right-side controls.
- Menu contains only BAZA.
- Clean chat and minimal composer.
- Plus button accepts screenshot files only (PNG/JPEG/WEBP); it does not yet send image pixels to the model.
- Conversations stored in this browser's localStorage.
- BAZA view, saved conversation list, and export-all-to-one-TXT.

## Important limits
- “36 GB” is shown as the requested target capacity; it does not provision 36 GB of server storage.
- The included chat endpoint calls the configured OpenAI API. It does not connect Meta's private model, does not train/upgrade a proprietary model, and has no real 36 GB database or hidden company tool integrations yet.
- Local browser storage is per browser/device. Use a real authenticated database before deploying to multiple users or devices.
- Configure authentication, rate limiting, and secure deployment before exposing the server publicly.
