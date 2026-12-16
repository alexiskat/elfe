import { it, expect } from 'vitest';
import { fixVenue } from '../scripts/venue-fixes';
import { venues } from '../src/venues';

const rec = (o: Partial<{ name: string; address: string; postcode: string }>) => ({ name: 'X Centre', address: '1 Road', postcode: 'EH1 1AA', ...o });

it('corrects known typos in Edinburgh Leisure data', () => {
  expect(fixVenue(rec({ address: 'Briad Hills Drive' })).address).toBe('Braid Hills Drive');
  expect(fixVenue(rec({ address: 'Kirklison Primary, Kirklands Park Street' })).address).toBe('Kirkliston Primary, Kirklands Park Street');
});
it('drops an address part that just repeats the venue name (once corrected)', () => {
  expect(fixVenue(rec({ name: 'Kirkliston Leisure Centre', address: 'Kirklison Leisure Centre, Kirklands Park Street' })).address).toBe('Kirklands Park Street');
});
it('formats postcodes the UK way', () => {
  expect(fixVenue(rec({ postcode: 'EH106JY' })).postcode).toBe('EH10 6JY');
  expect(fixVenue(rec({ postcode: ' eh16 5bb ' })).postcode).toBe('EH16 5BB');
  expect(fixVenue(rec({ postcode: 'EH16 5BB' })).postcode).toBe('EH16 5BB');
});
it('venues.json has the corrections applied', () => {
  const text = JSON.stringify(venues);
  expect(text).not.toMatch(/Kirklison|Briad/);
  for (const v of venues) expect(v.postcode, v.name).toMatch(/^[A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2}$/);
});
