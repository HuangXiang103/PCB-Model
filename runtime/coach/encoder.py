"""CPU BGE for the offline PCB coach. JSON lines on pipes, no HTTP or pickle."""
from __future__ import annotations
import hashlib
import json
import os
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent
WEIGHTS = ROOT / ".local" / "bge"
DENIED = 0


def network_guard(event, _):
    global DENIED
    if event in {"socket.connect", "socket.bind", "socket.sendto", "socket.getaddrinfo",
                 "socket.gethostbyname", "socket.gethostbyaddr"}:
        DENIED += 1
        raise PermissionError("offline encoder")


sys.addaudithook(network_guard)
os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1",
                  TOKENIZERS_PARALLELISM="false", CUDA_VISIBLE_DEVICES="-1")
import torch
from torch.nn import functional as F
from safetensors.torch import load_file
from tokenizers import Tokenizer

torch.set_num_threads(min(4, os.cpu_count() or 1))
torch.set_num_interop_threads(1)
QUERY = "为这个句子生成表示以用于检索相关文章："


class Encoder(torch.nn.Module):
    """BERT post-LN blocks with PyTorch SDPA and BGE normalized CLS pooling."""
    def __init__(self, path: Path):
        super().__init__()
        manifest = json.loads((ROOT / "assets.json").read_text(encoding="utf-8"))
        for entry in manifest["weights"]:
            with (path / entry["file"]).open("rb") as f:
                if hashlib.file_digest(f, "sha256").hexdigest() != entry["sha256"]:
                    raise ValueError("Unexpected BGE asset: " + entry["file"])
        cfg = json.loads((path / "config.json").read_text(encoding="utf-8"))
        self.heads = cfg["num_attention_heads"]
        self.width = cfg["hidden_size"]
        self.eps = cfg["layer_norm_eps"]
        self.layers = cfg["num_hidden_layers"]
        self.weights = load_file(str(path / "model.safetensors"), device="cpu")
        tokenizer = Tokenizer.from_file(str(path / "tokenizer.json"))
        self.pad = cfg["pad_token_id"]
        self.limit = cfg["max_position_embeddings"]
        self.tokenizer = tokenizer.compile()

    def forward(self, ids, mask):
        w = self.weights
        batch, length = ids.shape
        def norm(x, name):
            return F.layer_norm(x, (self.width,), w[name + ".weight"], w[name + ".bias"], self.eps)

        def linear(x, name):
            return F.linear(x, w[name + ".weight"], w[name + ".bias"])

        x = F.embedding(ids, w["embeddings.word_embeddings.weight"])
        x = x + w["embeddings.token_type_embeddings.weight"][0]
        x = norm(x + w["embeddings.position_embeddings.weight"][:length], "embeddings.LayerNorm")
        for i in range(self.layers):
            p = f"encoder.layer.{i}."
            q, k, v = [linear(x, p + "attention.self." + part)
                       .reshape(batch, length, self.heads, -1).transpose(1, 2)
                       for part in ("query", "key", "value")]
            attn = F.scaled_dot_product_attention(q, k, v, attn_mask=mask[:, None, None, :])
            output = attn.transpose(1, 2).reshape(batch, length, self.width)
            x = norm(x + linear(output, p + "attention.output.dense"), p + "attention.output.LayerNorm")
            hidden = F.gelu(linear(x, p + "intermediate.dense"))
            x = norm(x + linear(hidden, p + "output.dense"), p + "output.LayerNorm")
        return F.normalize(x[:, 0], dim=-1)

    @torch.inference_mode()
    def encode(self, texts):
        result = []
        for start in range(0, len(texts), 12):
            tokens = self.tokenizer.encode_batch(texts[start:start + 12])
            # Preserve the final [SEP] on long input, mask out only the added padding.
            rows = [t.ids[:self.limit - 1] + [t.ids[-1]] if len(t.ids) > self.limit else t.ids for t in tokens]
            width = max(map(len, rows))
            ids = torch.tensor([r + [self.pad] * (width - len(r)) for r in rows], dtype=torch.long)
            mask = torch.arange(width)[None, :] < torch.tensor(list(map(len, rows)))[:, None]
            result.append(self(ids, mask))
        return torch.cat(result)


class Index:
    """Only the current corpus lives in memory. No query or board is cached."""
    def __init__(self):
        self.model = Encoder(WEIGHTS).eval()
        self.rows = {}

    @torch.inference_mode()
    def score(self, request):
        query, docs = request["query"], request["docs"]
        if (not isinstance(query, str) or not 0 < len(query) <= 1024
                or not isinstance(docs, list) or not 0 < len(docs) <= 384
                or any(not isinstance(d, str) or not 0 < len(d) <= 1024 for d in docs)):
            raise ValueError("Invalid query or corpus")
        missing = [d for d in dict.fromkeys(docs) if d not in self.rows]
        if missing:
            self.rows.update(zip(missing, self.model.encode(missing)))
        self.rows = {d: self.rows[d] for d in docs}
        matrix = torch.stack([self.rows[d] for d in docs])
        scores = torch.mv(matrix, self.model.encode([QUERY + query])[0])
        return {"scores": scores.tolist(), "indexed": len(missing), "dimensions": matrix.size(1),
                "torch": str(torch.__version__), "denied": DENIED}


def main():
    index = Index()
    for raw in sys.stdin.buffer:
        try:
            answer = index.score(json.loads(raw))
        except Exception as error:
            # Never echo a question, document, board or local path on the protocol.
            answer = {"error": type(error).__name__}
        print(json.dumps(answer, allow_nan=False), flush=True)


if __name__ == "__main__":
    main()
