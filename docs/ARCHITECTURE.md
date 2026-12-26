# Architecture

## Decision: run in the browser

The site is static and the model will run on the visitor's device. This keeps hosting at ₹0, removes cold starts, and keeps questions private. A Python server is optional and only for local research on larger models.

```
question -> InferenceEngine -> Trace -> schedule (pure function of time) -> 3D view, 2D view, inspector
```

- **Trace** (`services/trace.ts`) is the record of one run. Each stage has a provenance label. Views only read traces, so they cannot invent data.
- **InferenceEngine** is the only thing Phase 3 replaces. `structureEngine` runs the real tokenizer and leaves the rest empty. `sampleEngine` adds the hand-written fixture.
- **frameAt(t)** (`animations/schedule.ts`) turns a time into a picture. Pause, replay and scrubbing use the same function.
- **layout.ts** places nodes in execution order. 3D, 2D and the status text share it.

## Technology

| Choice | Reason |
| --- | --- |
| React, Vite, TypeScript, Tailwind CSS | As requested. Static output. |
| Three.js, React Three Fiber | Instanced nodes and one line mesh. Animation is a few shader uniforms. |
| Zustand | Small store that can be read outside React's render cycle. |
| gpt-tokenizer | GPT-2's BPE in the browser, loaded on first question. |
| Transformers.js / ONNX Runtime Web (Phase 3) | WebGPU, with WebAssembly as fallback. |

D3 and Recharts are left out until a chart needs them. The current charts are a few SVG and HTML elements.

## Hosting and limits

Model sizes and speeds below are estimates to verify in Phase 3.

| Concern | Expectation |
| --- | --- |
| GitHub Pages | Free for public repositories, with soft limits on site size and monthly bandwidth. Static files only. |
| Model files | Fetched from Hugging Face, not stored here. Subject to its availability and rate limits. |
| Download | About 85 MB for DistilGPT-2 and 140 MB for SmolLM2 135M at 8-bit, then cached by the browser. |
| Memory | Roughly 0.5 to 1 GB for the browser tab. Low-memory phones may fail and should use the 2D structural view. |
| Speed | WebGPU is fastest. The WebAssembly CPU fallback is slower and depends on the device. |
| WebGPU | Not available in every browser or on every GPU. |
| Free backends | They sleep, start slowly and have usage caps, so the site must not depend on one. |

**Main technical risk:** standard ONNX exports return output scores but not attention or hidden states. Phases 4 and 5 need a custom export that exposes them.

## Folders

```
frontend/src/
  pages/          landing, workspace, explanation
  components/     panels, timeline, token list
  visualization/  layout, 3D scene, 2D fallback
  animations/     playback schedule
  services/       engines, tokenizer, trace, store, sessions
  hooks/          clock, route, frame state
  fixtures/       hand-written sample, never model output
backend/          added only if local research mode is built
  app/{api,models,tokenizer,inference,explainability,visualization,services}/
```

## Design system

Tokens live in `frontend/src/index.css`. Near-black surfaces, white and grey text, one electric blue. Blue means active or measured. Amber means sample data. Archivo for text, Commit Mono for data. Square corners and one-pixel rules.

## Roadmap

1. **Frontend and design system: done**
2. **3D network: core done early** (rotate, zoom, focus, hover, click, pause, replay). Remaining: profiling on low-end devices.
3. Small open model in the browser
4. Recorded inference events and embedding vectors
5. Attention weights per layer and head, activations
6. Explanations from real runs
7. Optimize, test, deploy

## Phase 1 limits

- At most 10 token positions are drawn. The token panel lists all of them.
- Drawn nodes stand for groups: 16 nodes for 3,072 feed-forward units.
- Playback times are chosen for viewing. They are not measurements.
- Sessions store the question text only.
