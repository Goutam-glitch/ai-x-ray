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
- `visualization/layout.ts` lays the blocks along an arc and turns recorded values into brightness.

Generation takes the most likely token, unless it would repeat eight tokens in a row that already appeared. Then the next best is used and the app says so. The same question gives the same answer.

One model is active per page load, because the geometry depends on its size. Switching saves the choice and reloads.

## Hosting

GitHub Pages is free for public repositories, with a soft bandwidth limit of 100 GB a month. At 136 MB each that is roughly 700 people a month asking their first question. Visitors who only explore the example cost about 2 MB.

To remove that limit, host the model files on Hugging Face for free:

1. Create a public model repository there, and a token with write access to it.
2. In GitHub, open Settings, Secrets and variables, Actions. Add the token as a secret named `HF_TOKEN` and the repository name (`user/name`) as a variable named `HF_REPO`.
3. Run the workflow again. It uploads the files and points the site at them.

The app uses WebAssembly on one CPU thread. It works in nearly every browser, and avoids the special headers that threads need and Pages cannot send. WebGPU would be faster on some devices and is a possible next step.

A 4-bit model was tested and rejected: 30% smaller, but about 5 times slower in WebAssembly.

## In the 3D view

- Up to 8 token positions are drawn: the start token, your first 6 tokens and the newest one.
- Attention line brightness is the recorded weight. Lines to positions that are not drawn are missing.
- Size and brightness both follow recorded values. A head grows the less it reads the start token. Feed-forward size is relative within its block. The two points on the main line grow with how much the block changed the token.
- Each block is two plates, attention (blue) and feed-forward (orange). Their height is how much that step changed the drawn tokens, relative to the largest.
- Dots and attention lines are drawn only for the block in detail: the opened one, or the one the signal is in. The large word under it is its best guess for the next token.

## Roadmap

1. Frontend and design system: done
2. 3D network: done
3. Small open model in the browser: done
4. Tokenization and inference events: done
5. Attention and activations: done
6. Explanation page from recorded data: done. Optional Wikipedia lookup supplies a source. Automatic fact checking is not built.
7. Remaining: low-end device testing, WebGPU
