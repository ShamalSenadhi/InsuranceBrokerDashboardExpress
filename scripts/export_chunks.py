"""Export the Streamlit app's FAISS index for the Express dashboard (vector search).

Run from the ORIGINAL InsuranceBrokerBot folder, after `python ingest.py`:
    python /path/to/insurance-broker-dashboard/scripts/export_chunks.py /path/to/insurance-broker-dashboard/src/data

Writes into that folder:
    chunks.json         [{kind, insurer, source, text}, ...]
    vectors.bin         float32, row-major, L2-normalised (one row per chunk, same order as chunks.json)
    vectors.meta.json   {count, dim, model}

At request time the app embeds only the user's query (HF Inference API or EMBED_URL) and does cosine search.
The query model MUST equal the model that built the index (ingest.EMB).
Size guide: 3,000 chunks x 384 dims ~ 4.6 MB. Keep vectors.bin well under Vercel's 250 MB function limit.
"""
import json, os, sys


def export(vs, outdir, model="unknown", max_chars=1000):
    import numpy as np
    idx = vs.index
    n = idx.ntotal
    vecs = np.asarray(idx.reconstruct_n(0, n), dtype="float32")  # works for flat indexes (LangChain default)
    vecs /= np.maximum(np.linalg.norm(vecs, axis=1, keepdims=True), 1e-9)
    rows = []
    for i in range(n):
        d = vs.docstore.search(vs.index_to_docstore_id[i])
        m = d.metadata
        rows.append({"kind": m.get("kind", "web"), "insurer": m.get("insurer", ""), "source": m.get("source", ""), "text": d.page_content[:max_chars]})
    os.makedirs(outdir, exist_ok=True)
    json.dump(rows, open(os.path.join(outdir, "chunks.json"), "w"), ensure_ascii=False)
    vecs.astype("<f4").tofile(os.path.join(outdir, "vectors.bin"))
    json.dump({"count": n, "dim": int(vecs.shape[1]), "model": model}, open(os.path.join(outdir, "vectors.meta.json"), "w"))
    return n, int(vecs.shape[1])


if __name__ == "__main__":
    import ingest
    from langchain_community.vectorstores import FAISS
    out = sys.argv[1] if len(sys.argv) > 1 else "."
    store = FAISS.load_local("index", ingest.embeddings(), allow_dangerous_deserialization=True)
    n, d = export(store, out, model=ingest.EMB)
    print(f"exported {n} chunks x {d} dims to {out}")
