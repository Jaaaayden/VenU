import { describe, expect, it } from '@jest/globals';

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
