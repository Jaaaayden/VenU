# Volunteer chat with a hosted LLM

The guest demo keeps VenU's existing volunteer matching, Supabase profile lookup, and chat UI. The web app calls the Vercel Function at `/api/volunteer-chat`; native builds can use `EXPO_PUBLIC_VOLUNTEER_CHAT_API_URL` to point to that endpoint. The function loads the selected volunteer's profile from Supabase and sends it to Groq with the visitor's message, language, venue, request, and recent conversation history. The provider model is `qwen/qwen3.8-27b`; no local Qwen checkpoint, GPU, Python inference server, or venue-document RAG is required at runtime. When the visitor reads a different language from the one the volunteer writes in (`reply_language`), the same Groq call returns the reply in both, and the chat shows the translation with "Show original". If Groq's JSON is unusable, the function falls back to a plain reply in the visitor's language.

The model is instructed to speak in a friendly volunteer style, but not to claim it is the real volunteer. It must say the chat is AI-generated if asked, must not claim that a human volunteer is on the way, and must not invent venue-specific facts. For exact venue directions, it directs visitors to venue staff or signage.

## Configure Vercel

Add these server-side environment variables in the Vercel project settings. Do not use the `EXPO_PUBLIC_` prefix for secrets:

- `GROQ_API_KEY` — the Groq API key.
- `SUPABASE_URL` — the existing Supabase project URL; the function also accepts the existing `EXPO_PUBLIC_SUPABASE_URL`.
- `SUPABASE_SERVICE_ROLE_KEY` — needed by Vercel to read the selected demo volunteer's profile and location. Keep it private.
- `SUPABASE_ANON_KEY` — optional when guest chat is enabled; needed if `VOLUNTEER_CHAT_ALLOW_GUESTS=false`. The function also accepts `EXPO_PUBLIC_SUPABASE_ANON_KEY`.
- `VOLUNTEER_CHAT_ALLOW_GUESTS` — optional; guest chat is enabled unless set to `false`.

The Vercel function calls Groq directly and returns only the generated reply and language. The Groq key is never sent to the app. Vercel still uses Supabase for profile lookup and the app continues to use Supabase for its existing matching and data flows.

Deploy by pushing the app to the connected Vercel project; Vercel builds the `/api/volunteer-chat` function together with the web app. No Supabase Edge Function deployment is needed for this chat path. After changing environment variables, redeploy so the function receives them.

The function validates signed-in tokens when Supabase auth secrets are configured and accepts guests by default. It checks that the selected volunteer exists in the existing `demo_volunteer_locations` table. No Supabase tables, records, or document-search RPCs need to be created or modified.

For native builds, set `EXPO_PUBLIC_VOLUNTEER_CHAT_API_URL` to the full Vercel endpoint URL (for example, `https://your-site.vercel.app/api/volunteer-chat`) in the build environment. This is a public URL, not a secret. Web production uses the same-origin endpoint automatically.

For local web development, set that variable in `.env.local` to the deployed Vercel endpoint; otherwise the app will try the local Expo server's `/api/volunteer-chat` path.

## Free-tier and privacy limits

Groq's free developer limits are model- and account-specific and can change. If the quota is exceeded, chats can fail with a rate-limit error; this is suitable for a pilot, not a guarantee of uninterrupted service for an unrestricted public launch. Add gateway-level request limits and monitor usage before making the app broadly available.

The request includes volunteer profile fields and visitor-provided chat content. Review Groq's current data-use and retention terms and your privacy disclosures before launch. The app keeps the existing AI-processing disclosure. The chat header does not show an AI badge.

## Mobile app release

The Vercel Function is available with the web deployment. Publishing a native app still requires an Expo/EAS build with `EXPO_PUBLIC_VOLUNTEER_CHAT_API_URL` set and the appropriate Apple App Store and Google Play developer accounts.

## Previous RAG assets

The original notebook and venue JSON files remain under `rag/` for reference, but this hosted-LLM path does not load them or use the local Qwen checkpoint. Exact venue facts therefore are not grounded in those documents.
