# Kur Browser on Android

This first version is a public-web research worker, not an invisible controller for other apps.

## Setup with Termux

1. Install Termux from its official source.
2. Install Node.js 20 or newer if available in your Termux repository.
3. Get the Kur repository on the phone.
4. From the Kur folder, run:

```sh
npm start
```

For a public-web research run:

```sh
npm run browser -- "JavaScript browser automation"
```

The worker selects up to `KUR_BROWSER_MAX_PAGES` configured sources (default 4, maximum 8), fetches HTTPS HTML pages, prints a short excerpt and saves the results to the Kur JSONL database. Edit `browser/sources.json` to add public sources and relevant keywords.

## Important Android limits

- Android may suspend Termux or stop background work when battery optimization is enabled. A persistent notification / foreground service requires Android-side setup; this Node.js script alone does not guarantee uninterrupted background execution.
- This version does not sign into websites, click through private chats, bypass CAPTCHAs, hide automation, or collect private conversations.
- It only fetches configured public HTTPS pages. Sites may deny automated requests, and some pages require JavaScript to render.
- Never store session cookies or passwords in the source registry or Git.
- Run Kur on localhost or behind authentication. Do not expose its write endpoints to the public internet without access control.
