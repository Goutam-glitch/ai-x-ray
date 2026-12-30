# AI X-Ray

See beyond the answer. Ask a small language model a question, then open any of its blocks to see what happened inside.

**Live: https://goutam-glitch.github.io/ai-x-ray/**

The model runs in your browser. There is no server, account or API key. Choose [SmolLM2 135M](https://huggingface.co/HuggingFaceTB/SmolLM2-135M-Instruct) or the larger [360M](https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct), both by Hugging Face (Apache 2.0).

A recorded example and a short tour work before anything large is downloaded.

## What you see is recorded

Every number and every attention line comes from the run that produced your answer. Only the playback speed is changed. For each pass the app records:

- attention weights for every block and head
- how much each block changed each token's vector
- feed-forward activity, averaged into 8 groups per block
- each block's best guess for the next token
- the real output probabilities and timing

The number of blocks never changes, because every question goes through all of them. The tokens, attention, guesses and number of passes do.

## Limits

- The first question downloads 136 MB (or 364 MB for the larger model), then the browser caches it. Light mode turns on by itself for phones and low-memory machines, but some may still fail.
- The model does not know its name by itself. When you greet it or ask who it is, the app adds a short introduction and writes the first words of the reply, “I am AI X-Ray”. The model writes the rest, and the app says so under the answer. You can read it under Tokenization, “Show the wrapper”.
- These models are tiny. Expect wrong facts and weak arithmetic.
- Answers stop at 150 tokens, or 60 in light mode.
- Factual questions are looked up first: Wikidata for single facts, Wiktionary for meanings, Open-Meteo for weather, Wikipedia for the rest. The source’s own words are the main answer and the model’s version sits beside it. The lookup can still pick the wrong page.
- Numbers and names in the model’s version that are not in the source are underlined. This catches invented details, not details used wrongly.
- Simple sums are worked out by the app, not the model, and labelled that way.
- Laptops start with the 360M model and phones with 135M. Settings can change that.
- Pictures in the 3D view come from Wikipedia and Openverse under open licences. They illustrate the topic. The model reads only text.
- Early guesses are read by applying the output layer early (the "logit lens"). They are a useful view, not the model's reasoning.

## Run it locally

Needs Node.js 22 and Python 3.12.

```bash
pip install -r model/requirements.txt
python model/build.py 135m
cd frontend
npm install
npm run example
npm run dev
```

To work on the interface offline, add `--random` to the build command. It makes a same-sized model with random weights that writes nonsense.

## Privacy and secrets

The model runs in the browser. The fact lookup and pictures, on by default, send the main words of the question to Wikipedia, Wikidata, a dictionary service, Open-Meteo and Openverse, whichever fits. Turn both off and questions never leave the device. The repository holds no keys or passwords, and `.gitignore` blocks `.env` files and model weights.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the design.
