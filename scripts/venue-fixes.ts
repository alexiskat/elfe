// Corrections for typos in Edinburgh Leisure's own venue data. Applied by scripts/venues.ts on every
// refresh, so the weekly regeneration can't bring them back. Add a word here when you spot another.
const TYPOS: Record<string, string> = { Kirklison: 'Kirkliston', Briad: 'Braid' };

const fixText = (s: string) => s.replace(/\b\w+\b/g, (w) => TYPOS[w] ?? w);

// UK postcodes: upper case, one space before the last three characters ("EH106JY" → "EH10 6JY").
const fixPostcode = (s: string) => {
  const p = s.replace(/\s+/g, '').toUpperCase();
  return p.length > 3 ? `${p.slice(0, -3)} ${p.slice(-3)}` : p;
};

export function fixVenue<T extends { name: string; address: string; postcode: string }>(v: T): T {
  const address = v.address.split(', ').map(fixText).filter((part) => part !== v.name).join(', ');
  return { ...v, address, postcode: fixPostcode(v.postcode) };
}
