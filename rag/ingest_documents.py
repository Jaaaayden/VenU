from __future__ import annotations

import argparse
import json
import os
from pathlib import Path

from dotenv import load_dotenv

from rag.core import chunk_verified_documents, format_embedding

RAG_DIR = Path(__file__).resolve().parent
load_dotenv(RAG_DIR / ".env")


def load_documents() -> list[dict]:
    path = RAG_DIR / "knowledge_base_combined.json"
    documents = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(documents, list):
        raise ValueError("knowledge_base_combined.json must contain a list")
    return documents


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Load verified notebook knowledge-base chunks into the existing venu_documents table."
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Embed and insert rows. Without this flag, only show a dry-run summary.",
    )
    args = parser.parse_args()

    chunks = chunk_verified_documents(load_documents())
    print(f"Verified knowledge-base chunks prepared: {len(chunks)}")
    if not args.apply:
        print("Dry run only. Pass --apply to check the existing table and insert if it is empty.")
        return

    supabase_url = os.getenv("SUPABASE_URL", "").strip()
    service_role_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not supabase_url or not service_role_key:
        raise RuntimeError("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required")

    from FlagEmbedding import BGEM3FlagModel
    from supabase import create_client
    import torch

    supabase = create_client(supabase_url, service_role_key)
    existing = (
        supabase.table("venu_documents")
        .select("id", count="exact")
        .limit(1)
        .execute()
    )
    if existing.count is None:
        raise RuntimeError("Could not verify the current venu_documents row count; no rows were inserted")
    if existing.count:
        raise RuntimeError(
            f"venu_documents already contains {existing.count} rows; refusing to create duplicates"
        )

    embedder_path = os.getenv("BGE_MODEL_PATH", "BAAI/bge-m3").strip()
    embedder = BGEM3FlagModel(embedder_path, use_fp16=torch.cuda.is_available())
    records = []
    for start in range(0, len(chunks), 8):
        batch = chunks[start:start + 8]
        embeddings = embedder.encode(
            [chunk["content"] for chunk in batch],
            batch_size=8,
            max_length=512,
        )["dense_vecs"]
        for chunk, embedding in zip(batch, embeddings):
            records.append({
                **chunk,
                "embedding": format_embedding(embedding),
            })

    for start in range(0, len(records), 50):
        supabase.table("venu_documents").insert(records[start:start + 50]).execute()

    print(f"Inserted {len(records)} verified chunks into the existing venu_documents table.")


if __name__ == "__main__":
    main()
