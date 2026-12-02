import type { SupabaseClient } from '@supabase/supabase-js';

import { baseLanguage } from '@/features/translate/languages';

import { meetVenueName } from './meet-point';
import type { HelpRequest, Match } from './types';

export interface RagChatTurn {
  role: 'user' | 'assistant';
  content: string;
  language?: string;
}

export interface RagChatInput {
  request: HelpRequest;
  match: Match;
  history: RagChatTurn[];
  message: string;
  messageLanguage?: string | null;
}

export interface RagChatReply {
  text: string;
  language?: string;
  /** `text` in the visitor's language, when the volunteer writes in another one. */
  translation?: { text: string; lang: string };
}

interface VolunteerChatResponse {
  reply?: unknown;
  language?: unknown;
  translation?: unknown;
  error?: unknown;
}

/** { text: 'Hola', language: 'es' } → { text: 'Hola', lang: 'es' }; anything else → null. */
function readTranslation(value: unknown): { text: string; lang: string } | null {
  if (typeof value !== 'object' || value === null) return null;
  const { text, language } = value as { text?: unknown; language?: unknown };
  return typeof text === 'string' && text.trim() && typeof language === 'string' ? { text: text.trim(), lang: baseLanguage(language) } : null;
}

function volunteerChatUrl(): string {
  const configuredUrl = process.env.EXPO_PUBLIC_VOLUNTEER_CHAT_API_URL?.trim();
  if (configuredUrl) return configuredUrl;
  const origin = typeof window !== 'undefined' ? window.location?.origin : undefined;
  if (origin) return `${origin}/api/volunteer-chat`;
  throw new Error('Set EXPO_PUBLIC_VOLUNTEER_CHAT_API_URL to the deployed Vercel chat endpoint');
}

/** Sends only the selected demo volunteer ID; Vercel resolves private profile context. */
export async function generateDemoVolunteerReply(client: SupabaseClient, input: RagChatInput): Promise<RagChatReply> {
  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  if (sessionError) throw sessionError;

  const response = await fetch(volunteerChatUrl(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(sessionData.session ? { Authorization: `Bearer ${sessionData.session.access_token}` } : {}),
    },
    body: JSON.stringify({
      volunteer_id: input.match.volunteer.id,
      visitor: { name: input.request.visitorName, language: input.request.language },
      venue: {
        id: input.request.location.venueId,
        name: meetVenueName(input.request.location),
        spot_id: input.request.location.facilityId,
      },
      assistance: { categories: input.request.helpTypes, note: input.request.note },
      history: input.history,
      message: input.message,
      message_language: input.messageLanguage ?? null,
      // What the volunteer writes in: for a visitor who reads another language, the reply comes with a translation.
      reply_language: input.match.language,
    }),
  });

  let data: VolunteerChatResponse | null = null;
  try {
    data = await response.json() as VolunteerChatResponse;
  } catch {
    // The response body may be empty when a Vercel deployment or upstream service fails.
  }
  if (!response.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : `The volunteer chat service failed (${response.status})`);
  }
  if (typeof data?.reply !== 'string' || !data.reply.trim() || data.reply.length > 1000) {
    throw new Error('The volunteer AI service returned an invalid reply');
  }

  const translation = readTranslation(data.translation);
  return {
    text: data.reply.trim(),
    ...(typeof data.language === 'string' ? { language: data.language } : {}),
    ...(translation ? { translation } : {}),
  };
}
