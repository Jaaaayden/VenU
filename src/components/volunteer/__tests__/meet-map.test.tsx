// The match screen's map: a guest demo (matched by the phone's location) says "Near you" on the map
// and leaves the place out of the screen-reader label; a live match names the meeting spot.
import { describe, expect, it, jest } from '@jest/globals';
import { act } from 'react';
import { createRoot, type TestInstance } from 'test-renderer';

import { MeetMap } from '../meet-map';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const mapLabel = (c: TestInstance) => c.queryAll(n => n.props.role === 'img')[0]?.props['aria-label'];

async function render(props: Parameters<typeof MeetMap>[0]) {
  const root = createRoot();
  await act(async () => { root.render(<MeetMap {...props} />); });
  return root.container;
}

describe('MeetMap screen-reader label', () => {
  it('names the meeting spot for a live match', async () => {
    const c = await render({ volunteerName: 'Leo', distanceLabel: '180 ft', place: 'Entry 4' });
    expect(mapLabel(c)).toBe('Map: Leo is 180 ft away, walking to you at Entry 4.');
  });

  it('leaves the place out for a guest demo', async () => {
    const c = await render({ volunteerName: 'Demo Helper 005', distanceLabel: '10 ft', place: 'Near you', nearYou: true });
    expect(mapLabel(c)).toBe('Map: Demo Helper 005 is 10 ft away, walking to you.');
    const noDistance = await render({ volunteerName: 'Demo Helper 005', distanceLabel: null, place: 'Near you', nearYou: true });
    expect(mapLabel(noDistance)).toBe('Map: Demo Helper 005 is walking to you.');
  });
});
