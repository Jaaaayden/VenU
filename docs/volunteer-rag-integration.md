# Volunteer RAG chat integration

The guest demo keeps the existing `find_demo_volunteers` RPC, matching flow, and local request/chat state. The visitor chooses from up to 10 eligible nearby candidates, selects up to three, and the demo chooses one of those selections before opening chat. Each message calls the `volunteer-chat` Supabase Edge Function, which looks up the selected demo volunteer's profile server-side and forwards the request to the Python RAG API in `rag/api.py`. The app receives only reply text and language. The chat header has no AI badge; the privacy draft still explains that demo replies are AI-generated. Guest access is enabled by default; set `VOLUNTEER_CHAT_ALLOW_GUESTS=false` to require sign-in.

The service follows the supplied notebook's RAG path: BGE-M3 query embeddings, the existing `match_venu_documents` RPC, verified venue documents, volunteer-context prompt, and Qwen chat-template generation. It does not create database tables or replace the RPC, and it loads Qwen from a complete local checkpoint with `local_files_only=True` rather than downloading or retraining it.

The notebook-derived `create_volunteer_system_prompt()` receives the selected volunteer's name, gender, age range, languages, and assistance areas, plus visitor request, venue, language, and retrieved documents. The assistant does not claim to be the actual human volunteer and says that responses are AI-generated if asked.

## Python RAG service

Install PyTorch separately using a build compatible with the serving host's CUDA runtime, then install `rag/requirements.txt`. From the repository root, configure the variables below and start the API:

```powershell
python -m pip install -r rag/requirements.txt
python -m uvicorn rag.api:app --host 0.0.0.0 --port 8000
```

The service requires a Linux host with an NVIDIA CUDA GPU for the notebook's 4-bit NF4 Qwen path. Run one API worker per GPU unless there is enough VRAM for another full model copy. Keep the service behind HTTPS, firewall it from direct public use, and set a long random API key. Model-load errors are reported at startup if the local checkpoint is incomplete; the model is loaded once per process.

Set these variables in the private `rag/.env` file for local runs, or in the hosting platform's secret manager. `rag/.env.example` lists the variable names:

- `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` for server-side document retrieval and, only if deliberately run, the optional one-time ingestion script.
- `VOLUNTEER_RAG_API_KEY` to authenticate requests from the Supabase Edge Function.
- `QWEN_MODEL_PATH` to the complete local Qwen3 model snapshot, including config, tokenizer, index, and all weight shards. It is never allowed to fall back to a model download.
- `BGE_MODEL_PATH` optionally points to a local BGE-M3 snapshot; its default is `BAAI/bge-m3` and will download/cache BGE-M3 on first start if not already present.

For service deployment, set `VOLUNTEER_RAG_URL` to the full HTTPS `/chat` URL and `VOLUNTEER_RAG_API_KEY` as Supabase Function secrets. The Edge Function rejects non-HTTPS URLs and uses bearer authentication. Do not put either service-role or RAG API keys in Expo environment variables.

### Existing knowledge-base JSON

The supplied JSON corpus contains 88 source records, of which 84 are marked verified. The notebook chunks verified documents at 150 words with 30-word overlap and writes BGE-M3 embeddings to the existing `venu_documents` table. To mirror that notebook flow, `rag/ingest_documents.py` can do a dry run:

```powershell
python -m rag.ingest_documents
```

It inserts nothing unless explicitly run with `--apply`. On apply, it checks that the existing `venu_documents` table is empty and refuses to insert if any rows already exist. It never creates or deletes a table or modifies the `match_venu_documents` RPC. Do not run ingestion if the venue records are already present.

App venue IDs are mapped to the notebook/database IDs for retrieval: `crypto-arena` → `crypto`, `intuit-dome` → `intuit`, `ucla-village` → `ucla_village`, `ucla-campus` → `ucla_campus`, and `sofi` → `sofi`.

## Request contract

The proxy sends:

```json
{
  "message": "Where is the quiet room?",
  "message_language": "es",
  "history": [{ "role": "user", "content": "I need directions", "language": "es" }],
  "assistant_instructions": [
    "Roleplay in a warm, natural volunteer-assistant style using the supplied volunteer profile.",
    "Never claim to be a human volunteer; if asked, clearly say you are an AI assistant in the demo.",
    "Reply in the visitor message language when possible. Use retrieved venue information and do not invent venue facts.",
    "For emergencies or immediate danger, tell the visitor to contact emergency services and venue staff."
  ],
  "context": {
    "visitor": { "name": "Rosa", "language": "es" },
    "venue": { "id": "sofi", "name": "SoFi Stadium", "spot_id": "entry-4" },
    "assistance": { "categories": ["directions"], "note": "Near the north gate" },
    "volunteer": {
      "name": "Alex",
      "gender": "woman",
      "age_band": "under_40",
      "languages": ["en", "es"],
      "best_assistance_areas": ["sighted_guide"]
    }
  }
}
```

The service returns `{ "reply": "...", "language": "es" }`. It accepts a maximum of 16 history turns and returns a non-empty reply no longer than 1,000 characters. It ignores client-supplied assistant instructions and builds its own fixed system prompt from the profile, request, and verified retrieval results.

## Supabase setup and guest access

Configure these values as server-side Supabase Function secrets, never as `EXPO_PUBLIC_*` variables:

- `VOLUNTEER_RAG_URL`
- `VOLUNTEER_RAG_API_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (server-side profile lookup only)
- `VOLUNTEER_CHAT_ALLOW_GUESTS=false` only if sign-in should be required; omit or use `true` to allow guests.

Deploy with `supabase functions deploy volunteer-chat --no-verify-jwt`; the function verifies signed-in tokens itself and accepts guests by default. The selected-volunteer check limits access to rows in the existing `demo_volunteer_locations` table but is not a request quota. Add gateway-level rate limiting/abuse controls before exposing the guest endpoint publicly, especially because each message can invoke a metered model service.

## Current checkpoint and deployment blockers

The notebook identifies `Qwen/Qwen3-4B-Instruct-2507` and uses local-only model loading with 4-bit NF4 quantization, FP16 compute, a chat template, 256 generated tokens, temperature 0.7, and top-p 0.8. The implementation uses those settings and loads the provided local snapshot without retraining.

The checkpoint currently present in `rag/` is incomplete: only `model-00001-of-00003-001.safetensors` (about 3.96 GB) is available. The other shards, `config.json`, tokenizer files, and shard index are not present, so the service cannot start or produce live Qwen replies until the complete model snapshot is available. The ignored `rag/.env` currently supplies the Supabase URL and service-role key; add `VOLUNTEER_RAG_API_KEY` and `QWEN_MODEL_PATH` to the service environment and configure the same API key in Supabase before deployment. Never commit `.env` or weight files.

The notebook and JSON files are present in this worktree; the original matching and chat flow remains unchanged. Model VRAM requirements have not been benchmarked because the checkpoint is incomplete. A GPU with at least 16 GB VRAM is a reasonable starting target for the 4-bit 4B model plus BGE-M3, but confirm with the complete snapshot on the actual serving host.
