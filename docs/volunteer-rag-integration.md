# Volunteer RAG chat integration

The guest demo continues to use the existing `find_demo_volunteers` RPC and local request/chat state. It returns up to 10 eligible nearby candidates, preferring a matching language and then shorter distance; the visitor selects up to three. The demo then simulates a match by choosing one of those selected candidates and opens the chat. Each visitor message calls the `volunteer-chat` Supabase Edge Function, which resolves that fake volunteer's profile server-side and proxies to the configured RAG service. No Qwen/BGE model or server credential is bundled in the app. No database tables or existing document-search RPCs are created or changed.

The function only returns generated reply text and language to the app; gender and age range are resolved server-side and are not exposed in the candidate RPC response. The chat header shows the selected volunteer's name without an AI badge. The privacy draft still explains that demo replies are AI-generated and describes the profile and message context processed for them.

## RAG service contract

Set `VOLUNTEER_RAG_URL` to the full HTTPS URL for the existing RAG service's chat endpoint and `VOLUNTEER_RAG_API_KEY` as a Supabase Edge Function secret. The proxy sends:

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

The service must return JSON with a non-empty `reply` string of at most 1,000 characters and may include a language-code `language` string. Its backend should reuse the notebook's existing model initialization, `create_volunteer_system_prompt()`, BGE-M3 embedding setup, and `match_venu_documents` retrieval for the selected venue; load the supplied trained checkpoint once when the service starts, rather than retraining or downloading another model. The actual notebook/modules/API schema and model archive were not present in this worktree, so this adapter contract still needs to be mapped to the supplied service implementation.

## Supabase setup and guest access

Configure these values as server-side Supabase Function secrets, never as `EXPO_PUBLIC_*` variables:

- `VOLUNTEER_RAG_URL`
- `VOLUNTEER_RAG_API_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (server-side profile lookup only)
- Guest chat is enabled by default. Set `VOLUNTEER_CHAT_ALLOW_GUESTS=false` only to require sign-in.

Deploy with `supabase functions deploy volunteer-chat --no-verify-jwt`; the function verifies signed-in tokens itself and accepts guests by default. The selected-volunteer check limits access to rows in the existing `demo_volunteer_locations` table but is not a request quota. Add gateway-level rate limiting/abuse controls before exposing the guest endpoint publicly, especially because each message can invoke a metered model service.

The supplied Qwen3 archive and its `.env` were not available in this checkout, so its dtype, shard layout, loading API, and credentials cannot be verified here. Keep the model archive on persistent backend storage and out of the Expo bundle; inspect its config/weight files before choosing the local-load call and GPU size. The `.gitignore` excludes `rag/.env`, ZIP archives, and Safetensors weights so credentials and large model files are not committed.
