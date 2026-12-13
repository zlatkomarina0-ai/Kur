import test from "node:test";
import assert from "node:assert/strict";

test("Google connector declares read-only scopes and fails closed without OAuth configuration", async () => {
  const keys = ["KUR_GOOGLE_CLIENT_ID", "KUR_GOOGLE_CLIENT_SECRET", "KUR_GOOGLE_REDIRECT_URI", "KUR_TOKEN_ENCRYPTION_KEY"];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  for (const key of keys) delete process.env[key];
  try {
    const { googleStatus, createGoogleAuthUrl } = await import("../agent/kur-google-connector.mjs");
    const status = googleStatus();
    assert.equal(status.permissions, "read-only");
    assert.deepEqual(status.scopes, [
      "https://www.googleapis.com/auth/gmail.readonly",
      "https://www.googleapis.com/auth/drive.readonly"
    ]);
    assert.equal(status.configured, false);
    assert.throws(() => createGoogleAuthUrl(), /KUR_GOOGLE_CLIENT_ID/);
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});
