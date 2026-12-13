import { createCipheriv, createDecipheriv, randomBytes, createHash } from "node:crypto";
import { mkdir, readFile, writeFile, chmod } from "node:fs/promises";
import path from "node:path";
import { saveRecord } from "../database/store.mjs";

const DATA_DIR = path.resolve(process.env.KUR_DATA_DIR || "./data");
const TOKEN_FILE = path.resolve(process.env.KUR_GOOGLE_TOKEN_PATH || path.join(DATA_DIR, "google-oauth.enc.json"));
const GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me";
const DRIVE_API = "https://www.googleapis.com/drive/v3";
const SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/drive.readonly"
];

function config() {
  const clientId = process.env.KUR_GOOGLE_CLIENT_ID || "";
  const clientSecret = process.env.KUR_GOOGLE_CLIENT_SECRET || "";
  const redirectUri = process.env.KUR_GOOGLE_REDIRECT_URI || "http://127.0.0.1:3000/api/google/callback";
  if (!clientId || !clientSecret) {
    const error = new Error("Set KUR_GOOGLE_CLIENT_ID and KUR_GOOGLE_CLIENT_SECRET first.");
    error.code = "KUR_GOOGLE_NOT_CONFIGURED";
    throw error;
  }
  return { clientId, clientSecret, redirectUri };
}

function encryptionKey() {
  const raw = process.env.KUR_TOKEN_ENCRYPTION_KEY || "";
  if (!raw) {
    const error = new Error("Set KUR_TOKEN_ENCRYPTION_KEY to a random secret before connecting Google.");
    error.code = "KUR_GOOGLE_KEY_MISSING";
    throw error;
  }
  try {
    const decoded = Buffer.from(raw, "base64");
    if (decoded.length === 32) return decoded;
  } catch {}
  const error = new Error("KUR_TOKEN_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  error.code = "KUR_GOOGLE_KEY_INVALID";
  throw error;
}

function encrypt(value) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return { version: 1, iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: ciphertext.toString("base64") };
}

function decrypt(value) {
  if (value?.version !== 1) throw new Error("Unsupported encrypted Google token file format.");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(value.iv, "base64"));
  decipher.setAuthTag(Buffer.from(value.tag, "base64"));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(value.data, "base64")), decipher.final()]).toString("utf8"));
}

async function readTokens() {
  try { return decrypt(JSON.parse(await readFile(TOKEN_FILE, "utf8"))); }
  catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

async function writeTokens(tokens) {
  await mkdir(path.dirname(TOKEN_FILE), { recursive: true });
  await writeFile(TOKEN_FILE, JSON.stringify(encrypt(tokens)), { mode: 0o600 });
  await chmod(TOKEN_FILE, 0o600).catch(() => {});
}

const pendingStates = new Map();
let syncPromise = null;

export function googleStatus() {
  return {
    configured: Boolean(process.env.KUR_GOOGLE_CLIENT_ID && process.env.KUR_GOOGLE_CLIENT_SECRET && process.env.KUR_TOKEN_ENCRYPTION_KEY),
    connected: null,
    scopes: SCOPES,
    permissions: "read-only",
    sync_mode: "manual-or-polling",
    token_storage: "AES-256-GCM encrypted local file",
    note: "Connected status is checked asynchronously; no email or Drive content is sent or modified."
  };
}

export async function googleConnectionStatus() {
  try {
    const tokens = await readTokens();
    return { ...googleStatus(), connected: Boolean(tokens?.refresh_token || tokens?.access_token), token_expiry: tokens?.expiry_date || null };
  } catch {
    return { ...googleStatus(), connected: false, token_error: "Could not decrypt local Google tokens; verify KUR_TOKEN_ENCRYPTION_KEY." };
  }
}

export function createGoogleAuthUrl() {
  const { clientId, redirectUri } = config();
  encryptionKey();
  const state = randomBytes(24).toString("hex");
  pendingStates.set(state, Date.now());
  for (const [key, time] of pendingStates) if (Date.now() - time > 10 * 60 * 1000) pendingStates.delete(key);
  const url = new URL(GOOGLE_AUTH);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", SCOPES.join(" "));
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("include_granted_scopes", "true");
  url.searchParams.set("state", state);
  return url.toString();
}

async function tokenRequest(params) {
  const { clientId, clientSecret, redirectUri } = config();
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...params }),
    signal: AbortSignal.timeout(15000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("Google token exchange failed (HTTP " + response.status + ").");
  return data;
}

export async function completeGoogleOAuth({ code, state }) {
  const created = pendingStates.get(state);
  if (!created || Date.now() - created > 10 * 60 * 1000) {
    pendingStates.delete(state);
    throw new Error("Google OAuth state is invalid or expired. Start the connection again.");
  }
  pendingStates.delete(state);
  const { redirectUri } = config();
  const data = await tokenRequest({ code, redirect_uri: redirectUri, grant_type: "authorization_code" });
  const old = await readTokens().catch(() => null);
  const tokens = {
    access_token: data.access_token,
    refresh_token: data.refresh_token || old?.refresh_token || "",
    expiry_date: Date.now() + Number(data.expires_in || 3600) * 1000,
    scope: data.scope || SCOPES.join(" ")
  };
  if (!tokens.refresh_token && !old?.refresh_token) throw new Error("Google did not return a refresh token. Revoke the app's access in Google Account settings and connect again.");
  await writeTokens(tokens);
  return { connected: true, scopes: SCOPES };
}

async function accessToken() {
  let tokens = await readTokens();
  if (!tokens) throw new Error("Google is not connected. Start OAuth first.");
  if (tokens.access_token && Number(tokens.expiry_date || 0) > Date.now() + 60000) return tokens.access_token;
  if (!tokens.refresh_token) throw new Error("Google refresh token is missing; reconnect Google.");
  const data = await tokenRequest({ refresh_token: tokens.refresh_token, grant_type: "refresh_token" });
  tokens = { ...tokens, access_token: data.access_token, expiry_date: Date.now() + Number(data.expires_in || 3600) * 1000 };
  await writeTokens(tokens);
  return tokens.access_token;
}

async function googleFetch(url, options = {}) {
  const token = await accessToken();
  const response = await fetch(url, {
    ...options,
    headers: { Authorization: "Bearer " + token, ...(options.headers || {}) },
    signal: options.signal || AbortSignal.timeout(20000),
    redirect: "error"
  });
  if (!response.ok) {
    const error = new Error("Google API request failed (HTTP " + response.status + ").");
    error.status = response.status;
    throw error;
  }
  return response;
}

function decodeBase64Url(value = "") {
  return Buffer.from(value.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
}

function gmailText(payload) {
  const parts = [];
  const visit = node => {
    if (!node) return;
    const mime = String(node.mimeType || "").toLowerCase();
    if (node.body?.data && (mime === "text/plain" || mime === "text/html")) {
      const text = decodeBase64Url(node.body.data);
      parts.push(mime === "text/html" ? text.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&") : text);
    }
    for (const part of node.parts || []) visit(part);
  };
  visit(payload);
  return parts.join("\n").replace(/\s+/g, " ").trim().slice(0, 12000);
}

function headerMap(headers = []) {
  return Object.fromEntries(headers.map(item => [String(item.name || "").toLowerCase(), String(item.value || "")]));
}

export async function syncGoogleSources({ maxEmails = 25, maxDriveFiles = 25, query = "newer_than:7d" } = {}) {
  if (syncPromise) return syncPromise;
  syncPromise = (async () => {
    const result = { gmail: { seen: 0, saved: 0, duplicates: 0, errors: 0 }, drive: { seen: 0, saved: 0, duplicates: 0, skipped: 0, errors: 0 } };
    const emailLimit = Math.max(1, Math.min(100, Math.trunc(Number(maxEmails) || 25)));
    const driveLimit = Math.max(1, Math.min(100, Math.trunc(Number(maxDriveFiles) || 25)));
    const list = await googleFetch(GMAIL_API + "/messages?maxResults=" + emailLimit + "&q=" + encodeURIComponent(String(query).slice(0, 200)));
    const emails = (await list.json()).messages || [];
    result.gmail.seen = emails.length;
    for (const item of emails) {
      try {
        const response = await googleFetch(GMAIL_API + "/messages/" + encodeURIComponent(item.id) + "?format=full");
        const message = await response.json();
        const headers = headerMap(message.payload?.headers);
        const content = gmailText(message.payload);
        const record = {
          type: "external_knowledge", source: "google-gmail-readonly",
          source_name: "Gmail", source_id: message.id,
          source_url: "https://mail.google.com/mail/u/0/#all/" + encodeURIComponent(message.id),
          title: headers.subject || "(no subject)", from: headers.from || "",
          to: headers.to || "", date: headers.date || "", thread_id: message.threadId || "",
          content: ("Subject: " + (headers.subject || "") + "\nFrom: " + (headers.from || "") + "\nDate: " + (headers.date || "") + "\n\n" + content).slice(0, 14000),
          retrieved_at: new Date().toISOString(), verification_status: "unverified",
          sha256: createHash("sha256").update(String(message.id) + "\n" + content).digest("hex")
        };
        const saved = await saveRecord(record);
        if (saved.saved) result.gmail.saved++; else if (saved.duplicate) result.gmail.duplicates++;
      } catch { result.gmail.errors++; }
    }
    const driveQuery = "trashed = false and (mimeType = 'text/plain' or mimeType = 'text/markdown' or mimeType = 'text/csv' or mimeType = 'application/json' or mimeType = 'application/vnd.google-apps.document' or mimeType = 'application/vnd.google-apps.spreadsheet')";
    const driveUrl = DRIVE_API + "/files?pageSize=" + driveLimit + "&orderBy=modifiedTime%20desc&fields=files(id,name,mimeType,modifiedTime,webViewLink,description),nextPageToken&q=" + encodeURIComponent(driveQuery);
    const driveResponse = await googleFetch(driveUrl);
    const files = (await driveResponse.json()).files || [];
    result.drive.seen = files.length;
    for (const file of files) {
      try {
        let response;
        if (file.mimeType === "application/vnd.google-apps.document") {
          response = await googleFetch(DRIVE_API + "/files/" + encodeURIComponent(file.id) + "/export?mimeType=text%2Fplain");
        } else if (file.mimeType === "application/vnd.google-apps.spreadsheet") {
          response = await googleFetch(DRIVE_API + "/files/" + encodeURIComponent(file.id) + "/export?mimeType=text%2Fcsv");
        } else {
          response = await googleFetch(DRIVE_API + "/files/" + encodeURIComponent(file.id) + "?alt=media");
        }
        const content = (await response.text()).slice(0, 14000);
        if (!content.trim()) { result.drive.skipped++; continue; }
        const record = {
          type: "external_knowledge", source: "google-drive-readonly",
          source_name: "Google Drive", source_id: file.id,
          source_url: file.webViewLink || "https://drive.google.com/open?id=" + encodeURIComponent(file.id),
          title: file.name || "(untitled file)", mime_type: file.mimeType,
          modified_at: file.modifiedTime || "", description: file.description || "",
          content, retrieved_at: new Date().toISOString(), verification_status: "unverified",
          sha256: createHash("sha256").update(String(file.id) + "\n" + content).digest("hex")
        };
        const saved = await saveRecord(record);
        if (saved.saved) result.drive.saved++; else if (saved.duplicate) result.drive.duplicates++;
      } catch { result.drive.errors++; }
    }
    return { completed_at: new Date().toISOString(), result };
  })();
  try { return await syncPromise; } finally { syncPromise = null; }
}

export async function disconnectGoogle() {
  const tokens = await readTokens().catch(() => null);
  if (tokens?.access_token) {
    await fetch("https://oauth2.googleapis.com/revoke?token=" + encodeURIComponent(tokens.refresh_token || tokens.access_token), { method: "POST", signal: AbortSignal.timeout(5000) }).catch(() => {});
  }
  await import("node:fs/promises").then(({ unlink }) => unlink(TOKEN_FILE)).catch(error => { if (error.code !== "ENOENT") throw error; });
  return { connected: false, token_deleted: true };
}
