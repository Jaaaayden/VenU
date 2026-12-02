import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { createMockBackend } from '../backend';
import { createDemoBackend } from '../demo-backend';
import type { RagChatInput } from '../rag-chat';
import type { ChatMessage, DemoVolunteerCandidate, HelpRequest } from '../types';

jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));

const volunteers: DemoVolunteerCandidate[] = ['Alex', 'Maria', 'James'].map((name, index) => ({
  id: `volunteer-${index}`,
  name,
  firstName: name,
  possessive: 'their',
  languages: ['en'],
  rating: null,
  tags: [],
  distanceMeters: 100 + index * 50,
  trainings: [],
}));

const request: HelpRequest = {
  id: 'guest-request',
  visitorName: 'Guest',
  helpTypes: ['directions'],
  note: 'By the gate',
  photoUri: null,
  language: 'en',
  location: { venueId: 'sofi', facilityId: null },
  createdAt: 1,
  demoCandidates: volunteers,
};

describe('guest demo matching backend', () => {
  beforeEach(() => { jest.useFakeTimers(); });
  afterEach(() => { jest.useRealTimers(); });

  it('waits the configured interval then randomly selects from the chosen candidates', async () => {
    const backend = createDemoBackend(createMockBackend(), { delayMs: () => 10_000, random: () => 0.5 });
    const controller = new AbortController();
    const pending = backend.findVolunteer(request, controller.signal);
    let resolved = false;
    void pending.then(() => { resolved = true; });

    await jest.advanceTimersByTimeAsync(9_999);
    expect(resolved).toBe(false);
    await jest.advanceTimersByTimeAsync(1);

    const match = await pending;
    expect(resolved).toBe(true);
    expect(match.volunteer.name).toBe('Maria');
    expect(match.demo).toBe(true);
    expect(match.distanceFeet).toBe(Math.round(150 * 3.28084));
  });

  it('cancels the simulated match when the request is aborted', async () => {
    const backend = createDemoBackend(createMockBackend(), { delayMs: () => 15_000 });
    const controller = new AbortController();
    const pending = backend.findVolunteer(request, controller.signal).catch(error => error);

    controller.abort();

    await expect(pending).resolves.toMatchObject({ name: 'AbortError' });
    expect(jest.getTimerCount()).toBe(0);
  });

  it('uses the selected volunteer and prior chat turns for generated demo replies', async () => {
    const inputs: RagChatInput[] = [];
    const backend = createDemoBackend(createMockBackend(), {
      delayMs: () => 0,
      random: () => 0,
      generateReply: async input => {
        inputs.push(input);
        return { text: `Reply ${inputs.length}`, language: 'es' };
      },
    });
    const pending = backend.findVolunteer(request, new AbortController().signal);
    await jest.advanceTimersByTimeAsync(0);
    const match = await pending;
    const replies: { text: string; lang?: string }[] = [];
    backend.onMessage(request.id, message => replies.push({ text: message.text, lang: message.lang }));

    await backend.sendMessage(request.id, '¿Dónde está la entrada?', 'es');
    await backend.sendMessage(request.id, 'Gracias', 'es');

    expect(inputs[0]).toMatchObject({
      request,
      match,
      history: [],
      message: '¿Dónde está la entrada?',
      messageLanguage: 'es',
    });
    expect(inputs[1]?.history).toEqual([
      { role: 'user', content: '¿Dónde está la entrada?', language: 'es' },
      { role: 'assistant', content: 'Reply 1', language: 'es' },
    ]);
    expect(replies).toEqual([
      { text: 'Reply 1', lang: 'es' },
      { text: 'Reply 2', lang: 'es' },
    ]);
  });

  it('shows a translated reply, and keeps what the volunteer wrote as the history', async () => {
    const inputs: RagChatInput[] = [];
    const translation = { text: 'Voy en camino.', lang: 'es' };
    const backend = createDemoBackend(createMockBackend(), {
      delayMs: () => 0,
      random: () => 0,
      generateReply: async input => {
        inputs.push(input);
        return { text: 'On my way.', language: 'en', translation };
      },
    });
    const pending = backend.findVolunteer(request, new AbortController().signal);
    await jest.advanceTimersByTimeAsync(0);
    await pending;
    const replies: ChatMessage[] = [];
    backend.onMessage(request.id, message => replies.push(message));

    await backend.sendMessage(request.id, 'Hola', 'es');
    await backend.sendMessage(request.id, 'Gracias', 'es');

    expect(replies[0]).toMatchObject({ text: 'On my way.', lang: 'en', translation });
    expect(inputs[1]?.history[1]).toEqual({ role: 'assistant', content: 'On my way.', language: 'en' });
  });

  it('withdraws a timed-out demo search locally, and passes any other request to the real service', async () => {
    const base = createMockBackend();
    const baseWithdraw = jest.spyOn(base, 'withdrawRequest');
    const backend = createDemoBackend(base, { delayMs: () => 15_000 });
    const controller = new AbortController();
    const pending = backend.findVolunteer(request, controller.signal).catch(error => error);

    await expect(backend.withdrawRequest!(request.id)).resolves.toBeNull();
    expect(baseWithdraw).not.toHaveBeenCalled();
    controller.abort();
    await expect(pending).resolves.toMatchObject({ name: 'AbortError' });

    await expect(backend.withdrawRequest!('live-request')).resolves.toBeNull();
    expect(baseWithdraw).toHaveBeenCalledWith('live-request');
  });
});
