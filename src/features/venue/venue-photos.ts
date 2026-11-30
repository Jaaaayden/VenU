/**
 * The photo in each venue's Stadium Card (Figma 151:16024's image slot), cropped to the card's
 * 320×132 tile at 3×. A venue missing here keeps its map drawing. Photos are from Wikimedia
 * Commons; authors and licences are in assets/images/venues/CREDITS.md. Each value is a bundled
 * asset id (what require() returns for an image).
 */
export const VENUE_PHOTOS: Record<string, number> = {
  sofi: require('../../../assets/images/venues/sofi.jpg'),
  'crypto-arena': require('../../../assets/images/venues/crypto-arena.jpg'),
  'intuit-dome': require('../../../assets/images/venues/intuit-dome.jpg'),
  'ucla-village': require('../../../assets/images/venues/ucla-village.jpg'),
  'ucla-campus': require('../../../assets/images/venues/ucla-campus.jpg'),
};

/** e.g. venuePhoto('sofi') → the SoFi photo; venuePhoto('rose-bowl') → null (draw the map instead). */
export function venuePhoto(venueId: string): number | null {
  return VENUE_PHOTOS[venueId] ?? null;
}
