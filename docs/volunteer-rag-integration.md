# Volunteer chat with a hosted LLM

The guest demo keeps VenU's existing volunteer matching, Supabase profile lookup, and chat UI. Guests can chat by default; `VOLUNTEER_CHAT_ALLOW_GUESTS=false` requires sign-in. The selected volunteer's profile is loaded in the `volunteer-chat` Edge Function and sent to Groq with the visitor's message, language, venue, request, and recent conversation history. The provider model is `qwen/qwen3.8-27b`; no local Qwen checkpoint, GPU, Python inference server, or venue-document RAG is required at runtime.

The model is instructed to speak in a friendly volunteer style, but not to claim it is the real volunteer. It must say the chat is AI-generated if asked, must not claim that a human volunteer is on the way, and must not invent venue-specific facts. For exact venue directions, it directs visitors to venue staff or signage.

## Configure Groq

Create a Groq API key and store it as the Supabase Edge Function secret `GROQ_API_KEY`. Set it through the Supabase dashboard or the Supabase CLI in your own environment; do not put it in `EXPO_PUBLIC_*`, commit it, or paste it into chat. The Edge Function calls Groq directly and returns only the generated reply and language to the app.

Other required server-side Supabase Function secrets are:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` for the volunteer profile lookup
- `GROQ_API_KEY`

Guest chat is enabled by default. To require sign-in, set `VOLUNTEER_CHAT_ALLOW_GUESTS=false`.

Deploy the backend with:

```powershell
supabase functions deploy volunteer-chat --no-verify-jwt
```

The function validates signed-in tokens itself and accepts guests by default. It checks that the selected volunteer exists in the existing `demo_volunteer_locations` table. No Supabase tables, records, or document-search RPCs need to be created or modified.

## Free-tier and privacy limits

Groq's free developer limits are model- and account-specific and can change. If the quota is exceeded, chats can fail with a rate-limit error; this is suitable for a pilot, not a guarantee of uninterrupted service for an unrestricted public launch. Add gateway-level request limits and monitor usage before making the app broadly available.

The request includes volunteer profile fields and visitor-provided chat content. Review Groq's current data-use and retention terms and your privacy disclosures before launch. The app keeps the existing AI-processing disclosure. The chat header does not show an AI badge.

## Mobile app release

Deploying the Edge Function makes the backend available, but does not publish the mobile app. Public distribution still requires an Expo/EAS build and the appropriate Apple App Store and Google Play developer accounts. The code changes in this worktree are local commits and have not been pushed or deployed.

## Previous RAG assets

The original notebook and venue JSON files remain under `rag/` for reference, but this hosted-LLM path does not load them or use the local Qwen checkpoint. Exact venue facts therefore are not grounded in those documents.
