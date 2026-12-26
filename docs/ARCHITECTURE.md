# Architecture

```
model/build.py  ->  model parts on GitHub Pages  ->  web worker  ->  Trace  ->  3D view, 2D view, panels
 (deploy time)                                       (browser)
```

## The model

Ready-made browser exports return only output scores. `model/build.py` writes the SmolLM2 computation as an ONNX graph by hand so that it also returns attention, update sizes, feed-forward activity and per-block guesses.

- Weights are 8-bit, one scale per output column, and each token is scaled on its own before rounding. The embedding table is shared with the output layer.
- The build compares an unquantized copy with the original PyTorch model on five prompts and fails if output scores or attention differ. The tests then require the 8-bit version to pick the same next token as the original at least 85% of the time.
- The file is split into 24 MB parts for progress and caching.

## The app

- `services/runtime.ts` holds the tokenizer and generation loop. Browser and tests run the same code.
- `services/model.worker.ts` keeps the model off the main thread and caches the download.
- `services/trace.ts` is the record of a run and the only way to read it.
- `animations/schedule.ts` maps a time to a picture, so pause, replay and scrubbing agree.
- `visualization/layout.ts` folds 30 blocks into three tiers and turns recorded values into brightness.

Generation is greedy: the most likely token always wins, so the same question gives the same answer.

## Hosting

GitHub Pages is free for public repositories, with a soft bandwidth limit of 100 GB a month. At 136 MB each that is roughly 700 first-time visitors a month. If traffic grows, move the model files to a free Hugging Face repository.

The app uses WebAssembly on one CPU thread. It works in nearly every browser, and avoids the special headers that threads need and Pages cannot send. WebGPU would be faster on some devices and is a possible next step.

## In the 3D view

- Up to 8 token positions are drawn: the start token, your first 6 tokens and the newest one.
- Attention line brightness is the recorded weight. Lines to positions that are not drawn are missing.
- A head is brighter the less it reads the start token. Feed-forward brightness is relative within its block.

## Roadmap

1. Frontend and design system: done
2. 3D network: done
3. Small open model in the browser: done
4. Tokenization and inference events: done
5. Attention and activations: done
6. Explanation page from recorded data: done. Retrieval and source checking are not built.
7. Remaining: low-end device testing, WebGPU, a larger optional model
