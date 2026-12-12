# Kur Recruit Core: Tool and Workflow Intelligence

## Objective
Build a legal, auditable layer that learns how AI systems complete tasks by using tools and documented workflows—not just by collecting final answers.

## What Kur can collect
- Public documentation and tool specifications (API schemas, MCP server descriptions, SDK docs, examples, and licenses).
- Tool metadata: name, provider, input schema, output schema, permissions, cost, latency, and failure modes.
- Workflow traces generated in Kur's own authorized test runs: task, selected tool, validated arguments, result summary, errors, and outcome score.
- Reusable workflow templates that Kur owns or is licensed to use.

## What Kur must not assume it can extract
- Private model weights, hidden system prompts, private chain-of-thought, internal tools, proprietary source code, or undocumented endpoints.
- Data behind authentication or access controls without permission.
- Outputs from a provider for training a competing general-purpose model when that provider's terms prohibit it.

## Core modules
1. **Provider Registry** — list each provider, official docs URL, access method (local/API/MCP), license/terms, and status.
2. **Tool Registry** — normalized JSON schema for each approved tool, including permissions and whether human approval is required.
3. **Workflow Recorder** — stores tool calls and observable results from Kur-controlled runs. Never records secrets or API keys.
4. **Workflow Evaluator** — scores task completion, correctness, reliability, latency, and cost; requires verification where possible.
5. **Workflow Library** — stores versioned, reusable procedures with provenance and license notes.
6. **Router** — chooses a local model, provider API, or tool based on task type, capability, cost, and policy.
7. **Safety Gate** — checks permissions, user approval, data sensitivity, and provider terms before execution.

## Suggested record format
Each workflow record should contain:
- `workflow_id`, `created_at`, `source`, `license_or_terms`
- `task_type`, `preconditions`, `steps`
- For each step: `tool_id`, `input_schema_version`, redacted `arguments`, result summary, status, and error class
- `verification_method`, `quality_score`, `latency_ms`, `estimated_cost`
- `reusable`, `human_approval_required`

Do not store hidden reasoning or secrets. Store concise observable action summaries and evidence of outcomes instead.

## Build order
1. Add a provider/tool registry with provenance and permissions.
2. Add one local-model adapter and one authorized API adapter.
3. Add a workflow recorder and JSONL export.
4. Add evaluation tests with known expected outcomes.
5. Add routing based on measured success, cost, and latency.
6. Add optional fine-tuning only for datasets and models whose licenses and provider terms permit that use.

## Initial acceptance tests
- Every tool has a source URL, license/terms note, and input schema.
- API keys are read from environment variables and never committed.
- Sensitive arguments are redacted before traces are stored.
- The recorder can replay only safe, authorized steps; destructive or external actions require approval.
- Each workflow's success score is based on a test or verifiable result, not the model's self-assessment alone.
- Disk use is measured before downloads; a configured storage cap must be enforced by code, not merely printed.
