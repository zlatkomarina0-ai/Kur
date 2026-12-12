# Kur local database

Kur automatically appends successful provider chat exchanges to a local JSON Lines database and accepts workflow/tool records through its API.

## Where records are stored
- Default: `./data/kur-records.jsonl`
- Override with `KUR_DATA_DIR=/absolute/path/to/your/storage`
- Storage cap: `KUR_STORAGE_LIMIT_GB=100` (default 100 GB; enforced before each append)
- The local `data/` directory is ignored by Git so records are not uploaded to GitHub.

## Endpoints
- `GET /api/database/status` — local database path, current usage, and remaining capacity.
- `POST /api/records` — append one workflow/tool record as JSON.
- Successful `POST /api/chat` calls automatically save the user message, model reply, model name, and timestamp.

Example workflow record:
```json
{
  "workflow_id": "web-research-001",
  "task_type": "research",
  "steps": [
    {
      "tool_id": "approved-search-tool",
      "status": "success",
      "result_summary": "Found three relevant sources"
    }
  ],
  "verification_method": "checked source URLs",
  "quality_score": 0.9
}
```

Send the example object to `POST /api/records` as the request body. Common credential-shaped fields and bearer tokens are redacted, but do not send secrets or unnecessary personal data.

## Important
This is an append-only JSONL starter database, not yet a full relational database or a workflow engine. It records only events that Kur's server receives; it does not automatically access or extract private provider tools, hidden prompts, or other vendors' internal systems. Back up the data folder. When the cap is reached, new records are rejected rather than silently exceeding the configured limit.

The code has been committed to GitHub, but has not been deployed or runtime-tested on the user's machine. The 100 GB refers to the configured local data cap; the machine must actually have that much available storage.
