import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { VENUES } from '../mock';
import { VENUE_PHOTOS, venuePhoto } from '../venue-photos';

describe('venue photos', () => {
  it('gives every venue a photo for its card', () => {
    expect(VENUES.filter(v => !venuePhoto(v.id)).map(v => v.id)).toEqual([]);
  });

  it('falls back to the map drawing for a venue without one', () => {
    expect(venuePhoto('rose-bowl')).toBeNull();
  });

  it('credits every photo', () => {
    const credits = readFileSync(join(__dirname, '../../../../assets/images/venues/CREDITS.md'), 'utf8');
    for (const id of Object.keys(VENUE_PHOTOS)) expect(credits).toContain(`| ${id}.jpg |`);
  });
});
