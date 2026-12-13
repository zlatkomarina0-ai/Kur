# Kur Android companion: device activity boundaries

Kur's Node.js web dashboard cannot inspect Android app usage or notifications by itself. Device-level integration requires a separate Android companion app installed on the user's phone and explicit Android permissions.

## Proposed opt-in features (excluding calls and call logs)

- Notification listener: capture notifications only from apps the user selects; provide per-app allow/deny and pause controls.
- Usage access: record app name and foreground duration, not screen contents or typed text.
- Share-to-Kur: Android share-sheet target for text, links, and files the user deliberately sends to Kur.
- Selected-file import: user picks files/folders through Android's system document picker.
- Local activity journal: timestamped, user-visible summaries stored in Kur's local database after the user enables each feature.

## Explicitly blocked apps

- **Moj DDV** is on the denylist by default: Kur must not read its notifications or content, import its data, or record its app-usage activity.
- A denylist rule always overrides any general allowlist or monitoring setting. The user must be able to add other apps to this list; blocked apps must not be monitored unless the user deliberately changes the setting.
- App matching should use the verified Android package ID where available, not just the displayed label. The exact Moj DDV package ID must be confirmed on the device before enforcing package-level blocking.

## Never collect by default

- Phone calls, call history, microphone/audio, SMS, passwords, keystrokes, full-screen recording, or hidden background screenshots.
- Notifications from apps the user has not allowed.
- Content from another person's account or device without their consent.

## Required controls

- First-run explanation and separate opt-in for each permission.
- Persistent notification while any background monitoring feature is active.
- Pause/stop switch, per-app exclusions, local retention controls, and a delete/export function.
- Store the minimum useful data; redact tokens and secrets; never upload the activity journal to an external model by default.
- Android permission denial must leave the rest of Kur usable.
- Do not use AccessibilityService to read arbitrary screens or automate other apps. If a future feature needs accessibility, define a narrow user-facing purpose and require explicit approval.

## Status

This file is a design boundary, not an implemented Android application. The current Kur server has no access to phone usage statistics or notifications. A native Android companion, Android-specific permission flows, and end-to-end tests are required before these features can work.
