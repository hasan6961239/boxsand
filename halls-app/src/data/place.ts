import type { Hall } from './model';

/*
 * Where a hall is. The app team often pastes a Google Maps link as the hall's
 * address: that link is the exact spot, so it is what opens and what is sent;
 * the words around it (or the area) are what is read on the page.
 */

const LINK = /https?:\/\/[^\s،]+/i;
const LINKS = /https?:\/\/[^\s،]+/gi;
/** Only links that lead to a map are opened as the hall's place. */
const MAP_HOST = /^(maps\.app\.goo\.gl|goo\.gl|(maps|www)\.google\.[a-z.]{2,6}|google\.[a-z.]{2,6}|maps\.apple\.com|(www\.|ul\.)?waze\.com|(www\.)?openstreetmap\.org|osm\.org)$/i;

type Place = Pick<Hall, 'name' | 'area' | 'address'>;

/** The address in words: without any link pasted in it, or the hall's area when a link is all there is. */
export function addressText(hall: Pick<Hall, 'area' | 'address'>, city?: string): string {
  const words = hall.address.replace(LINKS, ' ').replace(/\s+/g, ' ').replace(/^[\s،,·:–-]+|[\s،,·:–-]+$/g, '');
  return [words || hall.area, city].filter(Boolean).join('، ');
}

/** The link that opens the hall's place on a map: its own, or a search for its name and address. */
export function mapLink(hall: Place, city?: string): string {
  const own = LINK.exec(hall.address)?.[0];
  const host = own ? /^https?:\/\/([^/?#:]+)/i.exec(own)?.[1] : undefined;
  if (own && host && MAP_HOST.test(host)) return own.replace(/^http:/i, 'https:');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${hall.name} ${addressText(hall, city).replace(/،/g, '')}`.trim())}`;
}
