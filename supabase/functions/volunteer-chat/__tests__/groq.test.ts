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
