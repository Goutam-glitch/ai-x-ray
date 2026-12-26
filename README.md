# AI X-Ray

See beyond the answer. An interactive 3D view of how a language model processes a question, from the first token to the final response.

**Status: Phase 1 of 7.** The interface, design system and 3D network are working. No language model is connected yet, so the app does not answer questions.

## What is real today

Every stage in the app carries a label saying where its data comes from.

| Label | Meaning | Stages |
| --- | --- | --- |
| Measured | Computed on your device for your input | Input, tokenization (GPT-2's real BPE tokenizer) |
| Simulation | Real architecture, illustrative motion | Embeddings, transformer blocks, attention |
| Needs model | Left empty until weights are added | Next token, response, explanation |
| Sample | Hand-written demo data, only in the sample run | Next token, response, explanation |

## Run it

Needs Node.js 22 or newer.

```bash
cd frontend
npm install
npm run dev
```

`npm test` runs the tests. `npm run build` writes a static site to `frontend/dist`.

## Deploy for free

1. In the GitHub repository, open Settings, then Pages, and set Source to **GitHub Actions**.
2. Push to `main`. The workflow tests, builds and publishes the site.

## Privacy and secrets

The app has no backend, API keys or analytics. Questions are processed in the browser, and the recent list stays in local storage. `.gitignore` blocks `.env` files, key files and model weights.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the design, hosting limits and roadmap.
