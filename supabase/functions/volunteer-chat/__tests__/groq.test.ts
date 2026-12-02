import { describe, expect, it } from '@jest/globals';

import type { DemoVolunteerProfile, VolunteerChatInput } from '../handler';
import { createGroqReply } from '../groq';

const input: VolunteerChatInput & { volunteer: DemoVolunteerProfile } = {
  volunteerId: '123e4567-e89b-42d3-a456-426614174000',
  visitor: { name: 'Rosa', language: 'es' },
  venue: { id: 'sofi', name: 'SoFi Stadium', spotId: 'entry-4' },
  assistance: { categories: ['directions'], note: 'Near the north gate' },
  history: [{ role: 'user', content: 'I need directions', language: 'es' }],
  message: 'Where is the quiet room?',
  messageLanguage: 'es',
  replyLanguage: null,
  volunteer: {
    name: 'Alex',
    gender: 'woman',
    ageBand: 'under_40',
    languages: ['en', 'es'],
    bestAssistanceAreas: ['sighted_guide'],
  },
};

describe('Groq volunteer replies', () => {
  it('fails closed without a server-side API key', () => {
    expect(createGroqReply(undefined)).toBeNull();
    expect(createGroqReply('  ')).toBeNull();
  });

  it('sends the selected Qwen model, volunteer context and conversation to Groq', async () => {
    let requestBody: Record<string, unknown> | null = null;
    let authorization: string | null = null;
    const fetchRequest: typeof fetch = async (_url, init) => {
      if (typeof init?.body !== 'string') throw new Error('Expected JSON request body');
      requestBody = JSON.parse(init.body);
      authorization = new Headers(init.headers).get('Authorization');
      return new Response(JSON.stringify({
        choices: [{ message: { content: 'La sala está junto a la entrada 4.' } }],
      }), { status: 200 });
    };
    const generateReply = createGroqReply('test-only-key', fetchRequest);
    if (!generateReply) throw new Error('Expected Groq reply handler');

    await expect(generateReply(input)).resolves.toEqual({
      reply: 'La sala está junto a la entrada 4.',
      language: 'es',
    });
    expect(authorization).toBe('Bearer test-only-key');
    expect(requestBody).toMatchObject({
      model: 'qwen/qwen3.8-27b',
      messages: [
        { role: 'system', content: expect.stringContaining('Name: Alex') },
        { role: 'user', content: 'I need directions' },
        { role: 'user', content: 'Where is the quiet room?' },
      ],
    });
  });

  describe('when the volunteer writes in another language', () => {
    const english = { ...input, replyLanguage: 'en' };
    function groq(contents: (string | number)[]) {
      const bodies: { messages: { content: string }[]; response_format?: unknown }[] = [];
      const fetchRequest: typeof fetch = async (_url, init) => {
        bodies.push(JSON.parse(String(init?.body)));
        const next = contents[bodies.length - 1]!;
        return typeof next === 'number'
          ? new Response('', { status: next })
          : new Response(JSON.stringify({ choices: [{ message: { content: next } }] }), { status: 200 });
      };
      return { bodies, reply: createGroqReply('test-only-key', fetchRequest)! };
    }

    it('asks for both languages in one call', async () => {
      const { bodies, reply } = groq([JSON.stringify({ reply: 'On my way.', translation: 'Voy en camino.' })]);
      await expect(reply(english)).resolves.toEqual({ reply: 'On my way.', language: 'en', translation: { text: 'Voy en camino.', language: 'es' } });
      expect(bodies).toHaveLength(1);
      expect(bodies[0]!.response_format).toEqual({ type: 'json_object' });
      expect(bodies[0]!.messages[0]!.content).toContain('You write in English');
      expect(bodies[0]!.messages[0]!.content).toContain('a Spanish translation');
    });

    it('sends the earlier turns as a transcript, so plain-text replies do not break the JSON', async () => {
      const { bodies, reply } = groq([JSON.stringify({ reply: 'Sure.', translation: 'Claro.' })]);
      await reply({ ...english, history: [{ role: 'user', content: 'Hola' }, { role: 'assistant', content: 'Hi there!' }], message: 'Gracias' });
      expect(bodies[0]!.messages).toHaveLength(2);
      expect(bodies[0]!.messages[1]!.content).toBe("CONVERSATION SO FAR\nVisitor: Hola\nYou: Hi there!\n\nVISITOR'S NEW MESSAGE\nGracias");
    });

    it.each([
      ['not JSON', 'Voy en camino.'],
      ['half of it', '{"reply":"On my way."}'],
      ['the same text twice', '{"reply":"Voy en camino.","translation":"Voy en camino."}'],
      ['refused by Groq', 400],
    ])('falls back to a plain reply: %s', async (_name, first) => {
      const { bodies, reply } = groq([first, 'Voy en camino.']);
      await expect(reply(english)).resolves.toEqual({ reply: 'Voy en camino.', language: 'es' });
      expect(bodies).toHaveLength(2);
      expect(bodies[1]!.response_format).toBeUndefined();
    });

    it('never asks again after a rate limit', async () => {
      const { bodies, reply } = groq([429]);
      await expect(reply(english)).rejects.toThrow('Groq returned HTTP 429');
      expect(bodies).toHaveLength(1);
    });

    it('translates nothing for a visitor who reads that language', async () => {
      const { bodies, reply } = groq(['Voy en camino.']);
      await expect(reply({ ...input, replyLanguage: 'es-MX' })).resolves.toEqual({ reply: 'Voy en camino.', language: 'es' });
      expect(bodies[0]!.response_format).toBeUndefined();
    });
  });

  it('rejects provider errors and bounds replies to the app contract', async () => {
    const failedFetch: typeof fetch = async () => new Response('', { status: 429 });
    const generateReply = createGroqReply('test-only-key', failedFetch);
    if (!generateReply) throw new Error('Expected Groq reply handler');
    await expect(generateReply(input)).rejects.toThrow('Groq returned HTTP 429');

    const longReplyFetch: typeof fetch = async () => new Response(JSON.stringify({
      choices: [{ message: { content: 'word '.repeat(300) } }],
    }), { status: 200 });
    const generateLongReply = createGroqReply('test-only-key', longReplyFetch);
    if (!generateLongReply) throw new Error('Expected Groq reply handler');
    const response = await generateLongReply(input);
    expect(response.reply.length).toBeLessThanOrEqual(1000);
    expect(response.reply.endsWith('...')).toBe(true);
  });
});
