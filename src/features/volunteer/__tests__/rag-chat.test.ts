import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { SupabaseClient } from '@supabase/supabase-js';

import { generateDemoVolunteerReply } from '../rag-chat';
import type { RagChatInput } from '../rag-chat';

jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));

const input: RagChatInput = {
  request: {
    id: 'guest-request',
    visitorName: 'Rosa',
    helpTypes: ['directions'],
    note: '',
    photoUri: null,
    language: 'es',
    location: { venueId: 'sofi', facilityId: 'entry-4' },
    createdAt: 1,
  },
  match: {
    volunteer: {
      id: '123e4567-e89b-42d3-a456-426614174000',
      name: 'Alex',
      firstName: 'Alex',
      possessive: 'their',
      languages: ['en', 'es'],
      rating: null,
      tags: [],
    },
    language: 'es',
    etaMinutes: null,
    distanceFeet: 328,
    demo: true,
  },
  history: [],
  message: '¿Dónde está la entrada?',
  messageLanguage: 'es',
};

const originalUrl = process.env.EXPO_PUBLIC_VOLUNTEER_CHAT_API_URL;

beforeEach(() => {
  process.env.EXPO_PUBLIC_VOLUNTEER_CHAT_API_URL = 'https://venu.example/api/volunteer-chat';
});

afterEach(() => {
  jest.restoreAllMocks();
  if (originalUrl === undefined) delete process.env.EXPO_PUBLIC_VOLUNTEER_CHAT_API_URL;
  else process.env.EXPO_PUBLIC_VOLUNTEER_CHAT_API_URL = originalUrl;
});

describe('Vercel volunteer chat client', () => {
  it('posts chat context to Vercel and forwards an authenticated session token', async () => {
    const client = {
      auth: {
        getSession: async () => ({ data: { session: { access_token: 'session-token' } }, error: null }),
      },
    } as unknown as SupabaseClient;
    const fetchRequest = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      reply: 'La entrada está a la derecha.',
      language: 'es',
    }), { status: 200 }));

    await expect(generateDemoVolunteerReply(client, input)).resolves.toEqual({
      text: 'La entrada está a la derecha.',
      language: 'es',
    });

    expect(fetchRequest).toHaveBeenCalledWith(
      'https://venu.example/api/volunteer-chat',
      expect.objectContaining({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer session-token',
        },
        body: expect.stringContaining('"volunteer_id":"123e4567-e89b-42d3-a456-426614174000"'),
      }),
    );
  });

  it('sends the language the volunteer writes in, and reads the translation that comes back', async () => {
    const client = { auth: { getSession: async () => ({ data: { session: null }, error: null }) } } as unknown as SupabaseClient;
    const reply = (translation: unknown) => new Response(JSON.stringify({ reply: 'On my way.', language: 'en', translation }), { status: 200 });
    const english = { ...input, match: { ...input.match, language: 'en' } };
    const fetchRequest = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(reply({ text: ' Voy en camino. ', language: 'es' }));

    await expect(generateDemoVolunteerReply(client, english)).resolves.toEqual({
      text: 'On my way.', language: 'en', translation: { text: 'Voy en camino.', lang: 'es' },
    });
    expect(JSON.parse(String(fetchRequest.mock.calls[0]![1]!.body))).toMatchObject({ reply_language: 'en', message_language: 'es' });

    fetchRequest.mockResolvedValueOnce(reply({ text: '', language: 'es' }));
    await expect(generateDemoVolunteerReply(client, english)).resolves.toEqual({ text: 'On my way.', language: 'en' });
  });

  it('surfaces Vercel function errors instead of showing a canned reply', async () => {
    const client = {
      auth: {
        getSession: async () => ({ data: { session: null }, error: null }),
      },
    } as unknown as SupabaseClient;
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      error: 'Groq is unavailable',
    }), { status: 502 }));

    await expect(generateDemoVolunteerReply(client, input)).rejects.toThrow('Groq is unavailable');
  });
});
