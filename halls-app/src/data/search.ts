/**
 * Finding a hall by what a person types. Shared by the app and the server, so
 * both agree on what matches.
 *
 * Arabic is typed in many ways for the same word: with or without hamza
 * (أحمد / احمد), ة or ه at the end (قاعة / قاعه), ى or ي, with diacritics or
 * the stretching mark (ـ). All of those are made the same before comparing,
 * and every word typed must appear somewhere in the hall's name, area or address.
 */
export function normalizeArabic(text: string): string {
  return text
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, '') // diacritics and the stretching mark
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Words that say nothing about which hall is meant: "صالة الزهور" finds «قصر الزهور» too. */
const GENERIC = new Set(['صاله', 'صالات', 'قاعه', 'قاعات', 'قصر', 'قصور', 'ال']);

export function searchWords(query: string): string[] {
  const words = normalizeArabic(query).split(' ').filter(Boolean);
  const meaningful = words.filter((w) => !GENERIC.has(w));
  // A search made only of generic words ("صالة") still finds something.
  return meaningful.length ? meaningful : words;
}

/** Whether a hall matches every word typed. An empty query matches every hall. */
export function matchesHall(hall: { name: string; area?: string; address?: string }, query: string): boolean {
  const words = searchWords(query);
  if (words.length === 0) return true;
  const haystack = normalizeArabic(`${hall.name} ${hall.area ?? ''} ${hall.address ?? ''}`);
  return words.every((w) => haystack.includes(w));
}
