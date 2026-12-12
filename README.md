# Kur Hub — Copilot-style AI workspace

A responsive dashboard starter for a private AI workspace. It includes a model-profile selector, chat UI, activity panel, status check, and a small Node.js backend that keeps provider credentials on the server.

## Run locally

Requires Node.js 20 or newer.

```sh
npm start
```

Open `http://localhost:3000`.

By default, the interface runs in demo mode. To enable real responses, set these environment variables in your shell or deployment platform:

- `OPENAI_API_KEY`: API key for a provider you are authorized to use.
- `OPENAI_BASE_URL`: provider's OpenAI-compatible API base URL (defaults to `https://api.openai.com/v1`).
- `OPENAI_MODEL`: exact model identifier enabled for your account.
- `PORT` (optional): HTTP port, defaults to `3000`.

Do not place real API keys in `index.html`, commit them to Git, or share them in chat. `.env.example` is a template only.

## Model profile notes

“Hub Assistant”, “Muse Spark 1.3”, and “Glimmer” are UI profile labels. The latter two are **not live model integrations** just because they appear in the selector. A real integration requires a documented, authorized endpoint and credentials from the relevant provider. The backend currently sends requests to one configured OpenAI-compatible chat-completions endpoint and uses the configured `OPENAI_MODEL` value.

## Current scope

- Responsive dark dashboard designed for desktop and mobile.
- Selectable model profiles and interactive chat.
- Demo responses when the provider is not configured.
- Server-side API key handling; keys are not sent to the browser.
- Health endpoint at `/api/health`.

## Not implemented yet

- Multi-model side-by-side comparison.
- Persistent conversation history or user accounts.
- Native Android APK packaging.
- A direct Meta/Muse Spark integration. Add this only after a supported API and access permissions are confirmed.

This project does not copy private model weights, proprietary source code, or internal model implementations.
