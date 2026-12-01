import { createClient } from '@supabase/supabase-js';

import {
  createVolunteerChatHandler,
  isGuestChatEnabled,
  type DemoVolunteerProfile,
} from '../supabase/functions/volunteer-chat/handler.ts';
import { createGroqReply } from '../supabase/functions/volunteer-chat/groq.ts';

const supabaseUrl = process.env.SUPABASE_URL ?? process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const anonKey = process.env.SUPABASE_ANON_KEY ?? process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';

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
  if (!adminClient) throw new Error('SUPABASE_SERVICE_ROLE_KEY is not configured in Vercel');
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

const handleVolunteerChat = createVolunteerChatHandler({
  verifyUser,
  allowGuestDemo: isGuestChatEnabled(process.env.VOLUNTEER_CHAT_ALLOW_GUESTS),
  loadVolunteer,
  generateReply: createGroqReply(process.env.GROQ_API_KEY),
});

export const config = { maxDuration: 60 };

export default {
  fetch: handleVolunteerChat,
};
