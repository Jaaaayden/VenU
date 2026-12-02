import { afterEach, describe, expect, it, jest } from '@jest/globals';

import volunteerChat from '../volunteer-chat';

describe('Vercel volunteer chat function', () => {
  it('answers preflight requests without requiring model or database secrets', async () => {
    const response = await volunteerChat.fetch(new Request('https://venu.example/api/volunteer-chat', {
      method: 'OPTIONS',
      headers: { Origin: 'https://venu.example' },
    }));

    expect(response.status).toBe(204);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(response.headers.get('Access-Control-Allow-Methods')).toContain('POST');
  });
});

describe('a reply with its translation', () => {
  const realFetch = globalThis.fetch;
  const realEnv = { ...process.env };
  afterEach(() => {
    globalThis.fetch = realFetch;
    process.env = { ...realEnv };
    jest.resetModules();
  });

  // The deployed file end to end: only the network (Supabase and Groq) is faked.
  it('returns both languages from one Groq call', async () => {
    Object.assign(process.env, { SUPABASE_URL: 'https://db.example', SUPABASE_SERVICE_ROLE_KEY: 'service', SUPABASE_ANON_KEY: 'anon', GROQ_API_KEY: 'groq' });
    const id = '123e4567-e89b-42d3-a456-426614174000';
    const asked: string[] = [];
    globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
      const to = String(url);
      const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200, headers: { 'Content-Type': 'application/json' } });
      if (to.includes('/profiles')) return json([{ first_name: 'Alex', gender: null, age_band: null, languages: ['en'], trainings: [] }]);
      if (to.includes('/demo_volunteer_locations')) return json([{ user_id: id }]);
      asked.push(String(init?.body));
      return json({ choices: [{ message: { content: '{"reply":"On my way.","translation":"Voy en camino."}' } }] });
    }) as typeof fetch;
    jest.resetModules();
    const { default: chat } = jest.requireActual<typeof import('../volunteer-chat')>('../volunteer-chat');

    const response = await chat.fetch(new Request('https://venu.example/api/volunteer-chat', {
      method: 'POST',
      body: JSON.stringify({
        volunteer_id: id,
        visitor: { name: 'Rosa', language: 'es' },
        venue: { id: 'ucla-campus', name: 'UCLA Campus', spot_id: null },
        assistance: { categories: ['directions'], note: '' },
        history: [],
        message: 'Hola',
        message_language: 'es',
        reply_language: 'en',
      }),
    }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ reply: 'On my way.', language: 'en', translation: { text: 'Voy en camino.', language: 'es' } });
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain('You write in English');
  });
});
