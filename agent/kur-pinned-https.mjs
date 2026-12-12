import https from "node:https";

export function requestHttpsPinned(url, address, family, { timeoutMs = 8000, maxBytes = 1024 * 1024 } = {}) {
  return new Promise((resolve, reject) => {
    const request = https.request({
      protocol: "https:",
      hostname: url.hostname,
      port: url.port || 443,
      servername: url.hostname,
      method: "GET",
      path: `${url.pathname}${url.search}`,
      headers: {
        "User-Agent": "KurSourceFetcher/1.0 (+user-approved-source-registry)",
        "Accept": "text/html, text/plain, application/json, application/xml, application/rss+xml, application/atom+xml",
        "Connection": "close"
      },
      // Pin the socket to the exact address already validated. Keep hostname/SNI
      // unchanged so Node still verifies the TLS certificate for the source host.
      lookup: (_hostname, _options, callback) => callback(null, address, family),
      rejectUnauthorized: true
    }, response => {
      const statusCode = response.statusCode || 0;
      const headers = response.headers;
      const declared = Number(headers["content-length"] || 0);
      if (declared > maxBytes) {
        response.destroy();
        request.destroy(new Error("Source response exceeds the size limit"));
        return;
      }
      const chunks = [];
      let size = 0;
      response.on("data", chunk => {
        size += chunk.length;
        if (size > maxBytes) {
          response.destroy(new Error("Source response exceeds the size limit"));
          request.destroy(new Error("Source response exceeds the size limit"));
          return;
        }
        chunks.push(chunk);
      });
      response.on("error", reject);
      response.on("end", () => resolve({
        statusCode,
        headers,
        body: Buffer.concat(chunks)
      }));
    });
    request.setTimeout(timeoutMs, () => request.destroy(new Error("Source request timed out")));
    request.on("error", reject);
    request.end();
  });
}
