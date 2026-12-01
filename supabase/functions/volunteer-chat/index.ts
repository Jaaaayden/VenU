// Guest demo chat proxy. Model and service-role credentials stay in Supabase secrets.
// Deploy with `supabase functions deploy volunteer-chat --no-verify-jwt`; verifyUser below checks
// signed-in sessions, while guest access remains disabled unless explicitly enabled by an operator.
import { createClient } from '@supabase/supabase-js';

import { createVolunteerChatHandler, isGuestChatEnabled, type DemoVolunteerProfile, type RagChatReply, type VolunteerChatInput } from './handler.ts';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): unknown;
};

const env = (name: string) => Deno.env.get(name);
const supabaseUrl = env('SUPABASE_URL') ?? '';
const anonKey = env('SUPABASE_ANON_KEY') ?? '';
const serviceRoleKey = env('SUPABASE_SERVICE_ROLE_KEY') ?? '';

const authClient = supabaseUrl && anonKey
  ? createClient(supabaseUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
  : null;
const adminClient = supabaseUrl && serviceRoleKey
  ? createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
  : null;

async function verifyUser(token: string): Promise<boolean> {
  if (!authClient) return false;
  const { data, error } = await authClient.auth.getClaims(token);
  const claims = data?.claims;
  return !error && claims?.role === 'authenticated' && claims.is_anonymous !== true;
}

async function loadVolunteer(volunteerId: string): Promise<DemoVolunteerProfile | null> {
  if (!adminClient) throw new Error('SUPABASE_SERVICE_ROLE_KEY is not configured');
  const [profile, demoLocation] = await Promise.all([
    adminClient
      .from('profiles')
      .select('first_name, gender, age_band, languages, trainings')
      .eq('id', volunteerId)
      .eq('role', 'volunteer')
      .maybeSingle(),
    adminClient
      .from('demo_volunteer_locations')
      .select('user_id')
      .eq('user_id', volunteerId)
      .maybeSingle(),
  ]);
  if (profile.error) throw profile.error;
  if (demoLocation.error) throw demoLocation.error;
  if (!profile.data || !demoLocation.data || typeof profile.data.first_name !== 'string') return null;

  const strings = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
  return {
    name: profile.data.first_name,
    gender: typeof profile.data.gender === 'string' ? profile.data.gender : null,
    ageBand: typeof profile.data.age_band === 'string' ? profile.data.age_band : null,
    languages: strings(profile.data.languages),
    bestAssistanceAreas: strings(profile.data.trainings),
  };
}

function createRagReply(): ((input: VolunteerChatInput & { volunteer: DemoVolunteerProfile }) => Promise<RagChatReply>) | null {
  const endpoint = env('VOLUNTEER_RAG_URL')?.trim();
  const apiKey = env('VOLUNTEER_RAG_API_KEY')?.trim();
  if (!endpoint || !apiKey) return null;
  const parsedEndpoint = new URL(endpoint);
  if (parsedEndpoint.protocol !== 'https:') {
    throw new Error('VOLUNTEER_RAG_URL must use HTTPS');
  }

  return async input => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60_000);
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          message: input.message,
          message_language: input.messageLanguage,
          history: input.history,
          assistant_instructions: [
            'Roleplay in a warm, natural volunteer-assistant style using the supplied volunteer profile.',
            'Never claim to be a human volunteer; if asked, clearly say you are an AI assistant in the demo.',
            'Reply in the visitor message language when possible. Use retrieved venue information and do not invent venue facts.',
            'For emergencies or immediate danger, tell the visitor to contact emergency services and venue staff.',
          ],
          context: {
            visitor: input.visitor,
            venue: {
              id: input.venue.id,
              name: input.venue.name,
              spot_id: input.venue.spotId,
            },
            assistance: input.assistance,
            volunteer: {
              name: input.volunteer.name,
              gender: input.volunteer.gender,
              age_band: input.volunteer.ageBand,
              languages: input.volunteer.languages,
              best_assistance_areas: input.volunteer.bestAssistanceAreas,
            },
          },
        }),
      });
      if (!response.ok) throw new Error(`RAG service returned HTTP ${response.status}`);
      const data: unknown = await response.json();
      if (typeof data !== 'object' || data === null || !('reply' in data) || typeof data.reply !== 'string') {
        throw new Error('RAG service response must contain a reply string');
      }
      return {
        reply: data.reply,
        ...('language' in data && typeof data.language === 'string' ? { language: data.language } : {}),
      };
    } finally {
      clearTimeout(timer);
    }
  };
}

Deno.serve(createVolunteerChatHandler({
  verifyUser,
  allowGuestDemo: isGuestChatEnabled(env('VOLUNTEER_CHAT_ALLOW_GUESTS')),
  loadVolunteer,
  generateReply: createRagReply(),
}));
