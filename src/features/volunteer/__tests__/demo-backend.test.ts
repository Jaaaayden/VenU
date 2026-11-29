import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { createMockBackend } from '../backend';
import { createDemoBackend } from '../demo-backend';
import type { DemoVolunteerCandidate, HelpRequest } from '../types';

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
