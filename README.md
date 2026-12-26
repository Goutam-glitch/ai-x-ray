# AI X-Ray

See beyond the answer. Ask a small language model a question, then open any of its 30 blocks to see what happened inside.

**Live: https://goutam-glitch.github.io/ai-x-ray/**

The model, [SmolLM2-135M-Instruct](https://huggingface.co/HuggingFaceTB/SmolLM2-135M-Instruct) by Hugging Face (Apache 2.0), runs in your browser. There is no server, account or API key.

## What you see is recorded

Every number and every attention line comes from the run that produced your answer. Only the playback speed is changed. For each pass the app records:

- attention weights for all 30 blocks and 9 heads
- how much each block changed each token's vector
- feed-forward activity, averaged into 8 groups per block
- each block's best guess for the next token
- the real output probabilities and timing

The number of blocks never changes, because every question goes through all of them. The tokens, attention, guesses and number of passes do.

## Limits

- The first question downloads about 136 MB, then the browser caches it. Phones with little memory may fail.
- 135M parameters is tiny. Expect wrong facts and weak arithmetic.
- Answers stop at 64 tokens.
- Early guesses are read by applying the output layer early (the "logit lens"). They are a useful view, not the model's reasoning.

## Run it locally

Needs Node.js 22 and Python 3.12.

```bash
pip install -r model/requirements.txt
python model/build.py --out frontend/public/model
cd frontend
npm install
npm run dev
```

To work on the interface offline, add `--random` to the build command. It makes a same-sized model with random weights that writes nonsense.

## Privacy and secrets

Questions never leave the browser. The repository holds no keys or passwords, and `.gitignore` blocks `.env` files and model weights.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the design.
