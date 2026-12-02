import { describe, expect, it, jest } from '@jest/globals';

import { createVolunteerChatHandler, isGuestChatEnabled, parseVolunteerChatInput, type DemoVolunteerProfile } from '../handler';

const VOLUNTEER_ID = '123e4567-e89b-42d3-a456-426614174000';

const body = {
  volunteer_id: VOLUNTEER_ID,
  visitor: { name: 'Rosa', language: 'es' },
  venue: { id: 'sofi', name: 'SoFi Stadium', spot_id: 'entry-4' },
  assistance: { categories: ['directions'], note: 'Near the north gate' },
  history: [{ role: 'user', content: 'I need directions', language: 'es' }],
  message: 'Where is the quiet room?',
  message_language: 'es',
};

const volunteer: DemoVolunteerProfile = {
  name: 'Alex',
  gender: 'woman',
  ageBand: 'under_40',
  languages: ['en', 'es'],
  bestAssistanceAreas: ['sighted_guide'],
};

function request(payload: unknown, authorization?: string): Request {
  return new Request('https://example.test/volunteer-chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(authorization ? { Authorization: authorization } : {}),
    },
    body: JSON.stringify(payload),
  });
}

describe('volunteer chat Edge Function handler', () => {
  it('allows guest demo chat by default and supports explicitly disabling it', () => {
    expect(isGuestChatEnabled(undefined)).toBe(true);
    expect(isGuestChatEnabled(' true ')).toBe(true);
    expect(isGuestChatEnabled(' FALSE ')).toBe(false);
  });

  it('validates venue, assistance and conversation shapes before invoking the RAG service', () => {
    expect(parseVolunteerChatInput(body)).toMatchObject({
      volunteerId: VOLUNTEER_ID,
      venue: { id: 'sofi', spotId: 'entry-4' },
      assistance: { categories: ['directions'] },
      messageLanguage: 'es',
    });
    for (const venueId of ['sofi', 'crypto-arena', 'intuit-dome', 'ucla-village', 'ucla-campus']) {
      expect(parseVolunteerChatInput({ ...body, venue: { ...body.venue, id: venueId } })).not.toBeNull();
    }
    expect(parseVolunteerChatInput({ ...body, venue: { ...body.venue, id: 'not-a-venue' } })).toBeNull();
    expect(parseVolunteerChatInput({ ...body, assistance: { ...body.assistance, categories: ['medical'] } })).toBeNull();
  });

  it('takes the language the volunteer writes in, and passes the translation on', async () => {
    expect(parseVolunteerChatInput(body)?.replyLanguage).toBeNull();
    expect(parseVolunteerChatInput({ ...body, reply_language: 'en' })?.replyLanguage).toBe('en');
    expect(parseVolunteerChatInput({ ...body, reply_language: 'English, please' })).toBeNull();

    const translation = { text: 'Voy en camino.', language: 'es' };
    const handler = createVolunteerChatHandler({
      verifyUser: async () => false,
      allowGuestDemo: true,
      loadVolunteer: async () => volunteer,
      generateReply: async () => ({ reply: 'On my way.', language: 'en', translation }),
      log: () => {},
    });
    const response = await handler(request({ ...body, reply_language: 'en' }));
    await expect(response.json()).resolves.toEqual({ reply: 'On my way.', language: 'en', translation });
  });

  it('rejects unauthenticated requests unless guest demo access is enabled', async () => {
    const handler = createVolunteerChatHandler({
      verifyUser: async () => false,
      allowGuestDemo: false,
      loadVolunteer: async () => volunteer,
      generateReply: async () => ({ reply: 'Hello' }),
      log: () => {},
    });

    const response = await handler(request(body));
    expect(response.status).toBe(401);
  });

  it('fails closed until the RAG service is configured', async () => {
    const loadVolunteer = jest.fn(async () => volunteer);
    const handler = createVolunteerChatHandler({
      verifyUser: async () => false,
      allowGuestDemo: true,
      loadVolunteer,
      generateReply: null,
      log: () => {},
    });

    const response = await handler(request(body));
    expect(response.status).toBe(503);
    expect(loadVolunteer).not.toHaveBeenCalled();
  });

  it('resolves the selected fake volunteer and returns a generated multilingual reply', async () => {
    const generateReply = jest.fn(async (_input: unknown) => ({ reply: 'La sala tranquila está junto a la entrada 4.', language: 'es' }));
    const handler = createVolunteerChatHandler({
      verifyUser: async token => token === 'valid-session',
      allowGuestDemo: false,
      loadVolunteer: async id => id === VOLUNTEER_ID ? volunteer : null,
      generateReply,
      log: () => {},
    });

    const response = await handler(request(body, 'Bearer valid-session'));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      reply: 'La sala tranquila está junto a la entrada 4.',
      language: 'es',
    });
    expect(generateReply).toHaveBeenCalledWith(expect.objectContaining({
      volunteerId: VOLUNTEER_ID,
      volunteer,
      venue: { id: 'sofi', name: 'SoFi Stadium', spotId: 'entry-4' },
    }));
  });
});
