"""Builds the browser model for AI X-Ray.

Writes SmolLM2-Instruct (135M or 360M) as an ONNX graph that also returns what happens inside it:
attention weights, update sizes, feed-forward activity and each block's best guess.
Weights are stored as 8-bit integers. A float copy of the same graph is compared with the
original PyTorch model, and the build fails if they disagree.

  python build.py 135m            real weights (needs Hugging Face)
  python build.py 135m --random   same-sized random model for offline UI work
"""
import argparse, json, pathlib, shutil
import numpy as np
import onnx
from onnx import TensorProto as T, helper as h, numpy_helper as nh

SIZES = {"135m": dict(num_hidden_layers=30, num_attention_heads=9, num_key_value_heads=3, hidden_size=576, intermediate_size=1536),
         "360m": dict(num_hidden_layers=32, num_attention_heads=15, num_key_value_heads=5, hidden_size=960, intermediate_size=2560)}
REPO = "HuggingFaceTB/SmolLM2-{}-Instruct"
PART = 24 * 1024 * 1024
MAXPOS = 1024
FFN_GROUPS = 8
PROMPTS = ["What is your name?", "What is the capital of France?", "Why is the sky blue?", "Write one sentence about dogs.", "What is 2 + 2?"]


def chat(q):
    # Must match BEFORE and AFTER in frontend/src/services/runtime.ts.
    return ("<|im_start|>system\nYou are AI X-Ray, a helpful AI assistant that shows people how AI works.<|im_end|>\n"
            "<|im_start|>user\nWho are you?<|im_end|>\n<|im_start|>assistant\nMy name is AI X-Ray. I am a small AI model that shows how AI works.<|im_end|>\n"
            f"<|im_start|>user\n{q}<|im_end|>\n<|im_start|>assistant\n")


class G:
    """A few helpers so the graph below reads like the maths."""

    def __init__(self, bits):
        self.nodes, self.init, self.n, self.bits, self.consts = [], [], 0, bits, {}

    def name(self):
        self.n += 1
        return f"t{self.n}"

    def op(self, kind, *xs, outs=1, **attrs):
        out = [self.name() for _ in range(outs)]
        self.nodes.append(h.make_node(kind, list(xs), out, **attrs))
        return out[0] if outs == 1 else out

    def c(self, value, dtype=np.float32):
        a = np.asarray(value, dtype)
        key = (a.tobytes(), a.shape, a.dtype.str)
        if a.size > 64 or key not in self.consts:
            name = self.name()
            self.init.append(nh.from_array(a, name))
            if a.size > 64:
                return name
            self.consts[key] = name
        return self.consts[key]

    def i(self, *v):
        return self.c(list(v), np.int64)

    def linear(self, x, w):
        """x @ w.T, where w is [out, in] as PyTorch stores it."""
        w = w.T
        if not self.bits:
            return self.op("MatMul", x, self.c(w))
        q, scale = quant(w)
        return self.int_matmul(x, self.c(q, np.int8), self.c(scale))

    def int_matmul(self, x, q, scale):
        # Scale each token to -1..1 first. The first token carries huge values, and without this
        # one shared 8-bit range would leave almost no precision for every other token.
        peak = self.op("Add", self.op("ReduceMax", self.op("Abs", x), self.i(-1), keepdims=1), self.c(1e-9))
        xq, xs, xz = self.op("DynamicQuantizeLinear", self.op("Div", x, peak), outs=3)
        y = self.op("Cast", self.op("MatMulInteger", xq, q, xz), to=T.FLOAT)
        return self.op("Mul", self.op("Mul", y, self.op("Mul", xs, scale)), peak)

    def rms(self, x, w, eps):
        m = self.op("ReduceMean", self.op("Mul", x, x), self.i(-1), keepdims=1)
        return self.op("Mul", self.op("Div", x, self.op("Sqrt", self.op("Add", m, self.c(eps)))), self.c(w))

    def l2(self, x):
        return self.op("ReduceL2", x, self.i(-1), keepdims=0)

    def stack(self, xs):
        return self.op("Concat", *[self.op("Unsqueeze", x, self.i(0)) for x in xs], axis=0)


def quant(w):
    """Symmetric 8-bit, one scale per output column."""
    s = np.maximum(np.abs(w).max(0), 1e-9) / 127
    return np.clip(np.round(w / s), -127, 127).astype(np.int8), s.astype(np.float32)


def build(cfg, W, bits):
    g = G(bits)
    L, H, KV, D = cfg["num_hidden_layers"], cfg["num_attention_heads"], cfg["num_key_value_heads"], cfg["hidden_size"]
    hd, F, eps = D // H, cfg["intermediate_size"], cfg["rms_norm_eps"]
    E = W["model.embed_tokens.weight"]

    # The input table and the output projection are the same weights, so they are stored once.
    if bits:
        q, scale = quant(E.T)
        table, tscale = g.c(q, np.int8), g.c(scale)
        rows = g.op("Cast", g.op("Transpose", g.op("Gather", table, "ids", axis=1), perm=[1, 0]), to=T.FLOAT)
        x = g.op("Mul", rows, g.op("Unsqueeze", g.op("Gather", tscale, "ids"), g.i(-1)))
    else:
        table = g.c(E.T)
        x = g.op("Transpose", g.op("Gather", table, "ids", axis=1), perm=[1, 0])
    emb = x

    S = g.op("Gather", g.op("Shape", "ids"), g.c(0, np.int64))
    P = g.op("Gather", g.op("Shape", "past_k"), g.c(2, np.int64))
    total = g.op("Add", S, P)
    pos = g.op("Range", P, total, g.c(1, np.int64))
    allpos = g.op("Range", g.c(0, np.int64), total, g.c(1, np.int64))
    ahead = g.op("Greater", g.op("Unsqueeze", allpos, g.i(0)), g.op("Unsqueeze", pos, g.i(1)))

    theta = cfg.get("rope_theta") or cfg["rope_parameters"]["rope_theta"]
    f = np.outer(np.arange(MAXPOS), 1 / theta ** (np.arange(0, hd, 2) / hd))
    f = np.concatenate([f, f], -1)
    cos, sin = g.op("Gather", g.c(np.cos(f)), pos), g.op("Gather", g.c(np.sin(f)), pos)

    def rope(t):
        a = g.op("Slice", t, g.i(0), g.i(hd // 2), g.i(-1))
        b = g.op("Slice", t, g.i(hd // 2), g.i(hd), g.i(-1))
        return g.op("Add", g.op("Mul", t, cos), g.op("Mul", g.op("Concat", g.op("Neg", b), a, axis=-1), sin))

    def split(t, n):
        return g.op("Transpose", g.op("Reshape", t, g.i(-1, n, hd)), perm=[1, 0, 2])

    share = g.c(np.repeat(np.arange(KV), H // KV), np.int64)
    ks, vs, attn, du, df, fg, hidden = [], [], [], [], [], [], [x]
    for l in range(L):
        p = f"model.layers.{l}."
        n1 = g.rms(x, W[p + "input_layernorm.weight"], eps)
        q = rope(split(g.linear(n1, W[p + "self_attn.q_proj.weight"]), H))
        k = rope(split(g.linear(n1, W[p + "self_attn.k_proj.weight"]), KV))
        v = split(g.linear(n1, W[p + "self_attn.v_proj.weight"]), KV)
        k = g.op("Concat", g.op("Gather", "past_k", g.c(l, np.int64)), k, axis=1)
        v = g.op("Concat", g.op("Gather", "past_v", g.c(l, np.int64)), v, axis=1)
        ks.append(k); vs.append(v)
        s = g.op("MatMul", q, g.op("Transpose", g.op("Gather", k, share), perm=[0, 2, 1]))
        s = g.op("Where", ahead, g.c(-1e9), g.op("Div", s, g.c(hd ** 0.5)))
        a = g.op("Softmax", s, axis=-1)
        attn.append(a)
        o = g.op("Reshape", g.op("Transpose", g.op("MatMul", a, g.op("Gather", v, share)), perm=[1, 0, 2]), g.i(-1, D))
        o = g.linear(o, W[p + "self_attn.o_proj.weight"])
        du.append(g.l2(o))
        x = g.op("Add", x, o)
        n2 = g.rms(x, W[p + "post_attention_layernorm.weight"], eps)
        gate = g.linear(n2, W[p + "mlp.gate_proj.weight"])
        m = g.op("Mul", g.op("Mul", gate, g.op("Sigmoid", gate)), g.linear(n2, W[p + "mlp.up_proj.weight"]))
        fg.append(g.op("ReduceMean", g.op("Reshape", g.op("Abs", m), g.i(-1, FFN_GROUPS, F // FFN_GROUPS)), g.i(-1), keepdims=0))
        o = g.linear(m, W[p + "mlp.down_proj.weight"])
        df.append(g.l2(o))
        x = g.op("Add", x, o)
        hidden.append(x)

    # "probe" picks which depths to read out. The last one is the model's real output.
    last = g.stack([g.op("Gather", t, g.c(-1, np.int64)) for t in hidden])
    probe = g.rms(g.op("Gather", last, "probe"), W["model.norm.weight"], eps)
    scores = g.int_matmul(probe, table, tscale) if bits else g.op("MatMul", probe, table)
    lens_p, lens_id = g.op("TopK", g.op("Softmax", scores, axis=-1), g.i(5), outs=2, axis=-1)

    outs = {
        "lens_p": (lens_p, T.FLOAT, 2), "lens_id": (g.op("Cast", lens_id, to=T.INT32), T.INT32, 2),
        "k": (g.stack(ks), T.FLOAT, 4), "v": (g.stack(vs), T.FLOAT, 4), "attn": (g.stack(attn), T.FLOAT, 4),
        "resid": (g.stack([g.l2(t) for t in hidden]), T.FLOAT, 2),
        "d_attn": (g.stack(du), T.FLOAT, 2), "d_ffn": (g.stack(df), T.FLOAT, 2),
        "ffn": (g.stack(fg), T.FLOAT, 3), "emb": (emb, T.FLOAT, 2),
    }
    if not bits:
        outs["scores"] = (scores, T.FLOAT, 2)
    for name, (src, _, _) in outs.items():
        g.nodes.append(h.make_node("Identity", [src], [name]))
    graph = h.make_graph(
        g.nodes, "smollm2_xray",
        [h.make_tensor_value_info("ids", T.INT64, ["S"]), h.make_tensor_value_info("probe", T.INT64, ["N"]),
         h.make_tensor_value_info("past_k", T.FLOAT, [L, KV, "P", hd]), h.make_tensor_value_info("past_v", T.FLOAT, [L, KV, "P", hd])],
        [h.make_tensor_value_info(n, t, [None] * r) for n, (_, t, r) in outs.items()], g.init)
    return h.make_model(graph, opset_imports=[h.make_opsetid("", 18)], ir_version=9)


def feeds(cfg, ids, k=None, v=None):
    hd = cfg["hidden_size"] // cfg["num_attention_heads"]
    empty = np.zeros((cfg["num_hidden_layers"], cfg["num_key_value_heads"], 0, hd), np.float32)
    return {"ids": np.array(ids, np.int64), "probe": np.arange(cfg["num_hidden_layers"] + 1, dtype=np.int64),
            "past_k": empty if k is None else k, "past_v": empty if v is None else v}


def session(model):
    import onnxruntime as ort
    return ort.InferenceSession(model.SerializeToString(), providers=["CPUExecutionProvider"])


def check_cache(cfg, model):
    """Running token by token must match running the whole text at once."""
    s = session(model)
    names = [o.name for o in s.get_outputs()]
    ids = [1, 7, 3, 9, 4]
    full = dict(zip(names, s.run(None, feeds(cfg, ids))))
    a = dict(zip(names, s.run(None, feeds(cfg, ids[:4]))))
    b = dict(zip(names, s.run(None, feeds(cfg, ids[4:], a["k"], a["v"]))))
    np.testing.assert_allclose(full["scores"], b["scores"], atol=2e-3)
    np.testing.assert_allclose(full["attn"][:, :, -1], b["attn"][:, :, 0], atol=1e-4)
    np.testing.assert_allclose(full["attn"].sum(-1), 1, atol=1e-4)
    assert np.triu(full["attn"][0, 0], 1).max() == 0, "attention looked ahead"
    print("cache check passed")


def check_original(cfg, model, src, out):
    """The float graph must reproduce the original model. Also records its answers for check.mjs."""
    import torch
    from transformers import AutoModelForCausalLM, AutoTokenizer
    tok = AutoTokenizer.from_pretrained(src)
    ref = AutoModelForCausalLM.from_pretrained(src, dtype=torch.float32, attn_implementation="eager").eval()
    s = session(model)
    names = [o.name for o in s.get_outputs()]
    cases = []
    for q in PROMPTS:
        ids = tok(chat(q))["input_ids"]
        with torch.no_grad():
            r = ref(torch.tensor([ids]), output_attentions=True, output_hidden_states=True)
            gen = ref.generate(torch.tensor([ids]), max_new_tokens=40, do_sample=False)[0, len(ids):].tolist()
        o = dict(zip(names, s.run(None, feeds(cfg, ids))))
        d_logit = np.abs(o["scores"][-1] - r.logits[0, -1].numpy()).max()
        d_attn = max(np.abs(o["attn"][l] - r.attentions[l][0].numpy()).max() for l in range(cfg["num_hidden_layers"]))
        d_res = np.abs(o["resid"][5] - r.hidden_states[5][0].norm(dim=-1).numpy()).max()
        print(f"{q!r}: max logit diff {d_logit:.5f}, max attention diff {d_attn:.6f}, residual diff {d_res:.4f}")
        assert d_logit < 0.02 and d_attn < 0.002, "export does not match the original model"
        cases.append({"question": q, "ids": ids, "reference": gen, "text": tok.decode(gen, skip_special_tokens=True)})
    pathlib.Path(out).write_text(json.dumps(cases, indent=1))


def random_source(size):
    cfg = dict(SIZES[size], rms_norm_eps=1e-5, rope_theta=100000.0)
    # A stand-in tokenizer: single bytes, plus filler words so every id can be decoded.
    keep = [*range(33, 127), *range(161, 173), *range(174, 256)]
    letters = [chr(b) for b in keep] + [chr(256 + n) for n in range(256 - len(keep))]
    special = ["<|endoftext|>", "<|im_start|>", "<|im_end|>"]
    words = special + letters
    words += [f"\u0120w{n}" for n in range(49152 - len(words))]
    byte = {"type": "ByteLevel", "add_prefix_space": False, "trim_offsets": True, "use_regex": True}
    tok = {"version": "1.0", "truncation": None, "padding": None, "normalizer": None, "pre_tokenizer": byte, "post_processor": None, "decoder": byte,
           "added_tokens": [{"id": n, "content": w, "single_word": False, "lstrip": False, "rstrip": False, "normalized": False, "special": True} for n, w in enumerate(special)],
           "model": {"type": "BPE", "dropout": None, "unk_token": None, "continuing_subword_prefix": None, "end_of_word_suffix": None,
                     "fuse_unk": False, "byte_fallback": False, "ignore_merges": False, "vocab": {w: n for n, w in enumerate(words)}, "merges": []}}
    r, D, F = np.random.default_rng(0), cfg["hidden_size"], cfg["intermediate_size"]
    KD = cfg["num_key_value_heads"] * 64
    n = lambda *s: (r.standard_normal(s, np.float32) * 0.04)
    W = {"model.embed_tokens.weight": n(49152, D), "model.norm.weight": np.ones(D, np.float32)}
    for l in range(cfg["num_hidden_layers"]):
        p = f"model.layers.{l}."
        W |= {p + "input_layernorm.weight": np.ones(D, np.float32), p + "post_attention_layernorm.weight": np.ones(D, np.float32),
              p + "self_attn.q_proj.weight": n(D, D), p + "self_attn.k_proj.weight": n(KD, D), p + "self_attn.v_proj.weight": n(KD, D),
              p + "self_attn.o_proj.weight": n(D, D), p + "mlp.gate_proj.weight": n(F, D), p + "mlp.up_proj.weight": n(F, D), p + "mlp.down_proj.weight": n(D, F)}
    return cfg, W, json.dumps(tok), {"tokenizer_class": "GPT2Tokenizer"}


def real_source(size):
    import torch
    from huggingface_hub import snapshot_download
    from safetensors.torch import load_file
    src = snapshot_download(REPO.format(size.upper()), allow_patterns=["*.json", "model.safetensors", "merges.txt"])
    d = pathlib.Path(src)
    W = {k: v.to(torch.float32).numpy() for k, v in load_file(d / "model.safetensors").items()}
    return json.loads((d / "config.json").read_text()), W, (d / "tokenizer.json").read_text(), json.loads((d / "tokenizer_config.json").read_text()), src


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("size", choices=SIZES)
    ap.add_argument("--random", action="store_true")
    a = ap.parse_args()
    here = pathlib.Path(__file__).resolve().parent
    out = here.parent / "frontend/public/model" / a.size
    cfg, W, tok, tokcfg, *src = (random_source if a.random else real_source)(a.size)
    if not (a.random and a.size == "360m"):  # saves memory on small machines
        fl = build(cfg, W, 0)
        check_cache(cfg, fl)
        if src:
            check_original(cfg, fl, src[0], here / f"reference-{a.size}.json")
        del fl
    data = build(cfg, W, 8).SerializeToString()
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    parts = [data[i:i + PART] for i in range(0, len(data), PART)]
    for i, p in enumerate(parts):
        (out / f"model.{i}.bin").write_bytes(p)
    (out / "tokenizer.json").write_text(tok)
    (out / "tokenizer_config.json").write_text(json.dumps(tokcfg))
    import hashlib
    (out / "manifest.json").write_text(json.dumps({
        "source": "random" if a.random else REPO.format(a.size.upper()), "version": hashlib.sha256(data).hexdigest()[:12], 
        "bytes": len(data), "parts": [f"model.{i}.bin" for i in range(len(parts))]}))
    print(f"{a.size}: wrote {len(data) / 1e6:.0f} MB in {len(parts)} parts")


if __name__ == "__main__":
    main()
