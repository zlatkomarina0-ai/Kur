# Kur Copilot Auto Cloud Agent: device pairing and receipt workflow

Status: implementation plan. The QR pairing flow, cross-device sync, and fiscal-receipt scanner are **not implemented yet**.

## Goal

Extend the existing Kur repository rather than create a separate application. The intended setup is one Kur workspace shared by three user-owned devices, with five manually selected profile slots (three plus two). A receipt workflow is one feature of the larger Copilot Auto Cloud Agent.

## 1. Device pairing by QR

- Device A creates a short-lived, single-use pairing challenge.
- The QR code contains only a pairing URL and a random, expiring challenge identifier; it must not contain account passwords, OAuth tokens, or a permanent access key.
- Device B scans the QR and the user confirms the device name and pairing on Device A.
- The server exchanges the challenge for a device-specific credential, stores only a hash of that credential, and allows revocation per device.
- Expire unused challenges quickly, rate-limit attempts, and reject replayed challenges.
- Pairing must use HTTPS when devices connect over a network. Localhost-only development can be used for the first prototype.
- Do not expose the local Node server directly to the public internet before authentication, CSRF protection, secure transport, and deployment hardening are implemented.

## 2. Five profile slots

- Provide five explicit user-labelled slots (for example, Profile 1–5), grouped as 3 + 2 if the user chooses.
- Every imported receipt must be assigned to a profile by the user or an explicitly configured rule. Do not infer the profile from a QR payload alone.
- Keep a receipt record's source, scan time, normalized-code hash, profile slot, and verification state.
- Deduplicate the same normalized QR payload within the user's workspace; do not store a full receipt image by default.
- Keep receipt capture separate from monitoring other apps. Moj DDV remains excluded from background app monitoring. The user may deliberately import an image or scan a code as a separate, authorized action.

## 3. Receipt QR scanning

- First version: use the device camera to decode a QR/barcode the user deliberately presents, or import a screenshot/photo through the system file picker.
- Show the decoded payload and ask the user to confirm the profile before saving.
- Treat decoded payloads as untrusted data. Do not automatically visit arbitrary URLs. If URL verification is added, allow only approved HTTPS hosts and validate redirects.
- A decoded QR code is not proof of eligibility, reimbursement, or a successful claim. Do not promise that the QR code reveals the status or amount paid by Moj DDV.
- If the code is absent or unreadable, report that clearly instead of silently OCR-scanning the entire receipt.
- Keep an auditable status: captured, duplicate, awaiting verification, verified only when supported by an authorized source, or needs review.

## 4. Quarterly tracking

- Let the user configure the expected amount per profile and the relevant period; do not hard-code a legal entitlement.
- Show counts and totals per profile and quarter, with missing or unverified records clearly separated.
- The current example is 5 profiles × 2,100 MKD = 10,500 MKD per quarter and 42,000 MKD over four quarters, **only if every profile qualifies for each payment**.
- Clearly distinguish estimated totals from confirmed payments. The application must not claim that it caused or guaranteed a payment.

## 5. Synchronization and privacy

- Sync only records the user has explicitly added to Kur. Minimize retained fields and avoid uploading receipt images unless explicitly enabled.
- Resolve conflicts using stable record IDs and server timestamps; deduplicate using a normalized-code hash.
- Provide device revocation, export/delete controls, and a visible sync status.
- Store credentials in environment variables or encrypted storage; never commit secrets.
- Do not use AccessibilityService, hidden screenshots, keystroke logging, or unapproved collection from Moj DDV or other apps.

## 6. Delivery sequence

1. Implement a local receipt record API with validation and duplicate detection.
2. Add a browser camera scanner and manual image import with explicit user confirmation.
3. Add the five-profile and quarterly dashboard.
4. Implement secure QR device pairing and authenticated sync.
5. Test on three physical devices and verify permissions, duplicate handling, offline behavior, and recovery before calling it production-ready.

## Acceptance criteria

- A QR payload can be captured only after user action and assigned to one of five profiles.
- Duplicate scans do not create duplicate receipt entries.
- Pairing QR challenges expire, are single-use, and never contain reusable credentials.
- Quarterly reports label estimates separately from verified payments.
- The user can revoke a device and export or delete their records.
- Tests pass, and real multi-device sync is verified before it is described as working.
