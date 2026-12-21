---
title: EcoLearn AI API
emoji: 🌍
colorFrom: green
colorTo: orange
sdk: docker
app_port: 8000
pinned: false
---

# EcoLearn AI API (FastAPI backend container)

Hugging Face Space running the EcoLearn AI FastAPI backend in Docker.

- The API listens on port 8000 (configured above via `app_port`).
- Configure credentials in Space settings → **Variables and secrets**
  (never commit real secrets to this repository).
- Health endpoint: `/api/health`

Local check after startup: `https://<owner>-<space-name>.hf.space/api/health`
