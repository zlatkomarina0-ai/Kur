# Kur — AI Recruit Center

## Goal
Build one user-facing AI system that can recruit, register, evaluate, and coordinate multiple models. Keep model weights, licenses, runtime requirements, and API-only providers clearly distinguished.

## Model intake rules
For every candidate model, record:
- provider and exact model/repository ID
- weights downloadable: yes/no/unknown
- license and usage conditions verified: yes/no
- file size and disk usage
- runtime/quantization format
- RAM/VRAM estimate and tested hardware
- local inference or official API
- evaluation results and source URL

Never scrape private weights, bypass access controls, or treat an API key as permission to download model weights. Some providers publish open-weight models; others expose only hosted APIs.

## Architecture
1. **Recruiter/catalog** — tracks candidate models and provenance.
2. **Downloader** — downloads only explicitly approved, publicly available or authorized model files to local storage; never commits large weight files or secrets to Git.
3. **Runtime adapters** — local inference adapter and separate provider API adapters.
4. **Router/orchestrator** — sends requests to one or more models, applies timeouts, and returns a consolidated response.
5. **Evaluator** — runs the same test set against each model and stores scores and version metadata.
6. **Shared context** — common conversation state and retrieval layer; avoid exposing one provider's confidential inputs or outputs to another unless authorized.
7. **Distillation lab (later phase)** — only for source models whose licenses and terms permit training/distillation. Use teacher outputs and a licensed dataset to train a new student model; validate quality and provenance. This does not magically combine all original weights.

## Important limits
- GPT, Gemini, Grok and other hosted models are not automatically downloadable. Use official APIs unless the provider explicitly releases weights under terms allowing the intended use.
- Model-weight merging works only for compatible architectures/tokenizers and is not a general way to fuse unrelated models. Distillation is a separate training workflow and requires compute, datasets, and evaluation.
- A 100 GB disk budget is not a RAM/VRAM budget. Downloading a model does not mean it can run on a 4 GB RAM phone.
- Never report a model as downloaded, tested, merged, or deployed until the operation has actually been run and verified.

## Phased implementation
1. Catalog and licensing manifest.
2. Download one small, openly licensed model and verify its checksum and inference.
3. Add additional compatible local models within a measured disk budget.
4. Add API adapters only after provider access and keys are configured securely in server environment variables.
5. Build routing, comparison, and common context.
6. Consider distillation only after choosing a target architecture, permitted teacher models, dataset, compute budget, and evaluation criteria.

## Current status
This document defines the intended architecture. It does not mean model weights have been downloaded, API providers connected, inference tested, or models merged.