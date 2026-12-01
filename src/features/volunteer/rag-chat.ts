import type { SupabaseClient } from '@supabase/supabase-js';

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
}

interface VolunteerChatResponse {
  reply?: unknown;
  language?: unknown;
}

/** Sends only the selected demo volunteer ID; the server resolves private profile context. */
export async function generateDemoVolunteerReply(client: SupabaseClient, input: RagChatInput): Promise<RagChatReply> {
  const { data, error } = await client.functions.invoke<VolunteerChatResponse>('volunteer-chat', {
    body: {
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
    },
  });
  if (error) throw error;
  if (typeof data?.reply !== 'string' || !data.reply.trim() || data.reply.length > 1000) {
    throw new Error('The volunteer AI service returned an invalid reply');
  }

  return {
    text: data.reply.trim(),
    ...(typeof data.language === 'string' ? { language: data.language } : {}),
  };
}
