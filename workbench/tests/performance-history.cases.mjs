import assert from 'node:assert/strict';
import { buildHistorySeries, historyDayNumber } from './performance-history.mjs';

const daily = {
  source: 'GSC', grain: 'site', property: 'sc-domain:example.invalid', dateTimezone: 'PT',
  dateStart: '2026-11-27', dateEnd: '2026-11-27', device: 'all', country: 'Australia',
  searchType: 'web', aggregationRole: 'primary', clicks: 0, impressions: 10,
};
const [series, separate] = buildHistorySeries([
  daily,
  {...daily, clicks: 80, aggregationRole: 'reference'},
  {...daily, dateStart: '2026-11-28', dateEnd: '2026-11-29', impressions: 100},
  {...daily, dateStart: '2026-11-30', dateEnd: '2026-11-30', aggregationRole: 'reference', clicks: 2},
  {...daily, dateStart: '2026-12-01', dateEnd: '2026-12-01'},
  {...daily, dateStart: '2026-12-01', dateEnd: '2026-12-01', clicks: 3},
  {...daily, property: 'https://example.invalid/', clicks: 3},
  {...daily, grain: 'query_page', clicks: 5},
], 'GSC');
assert.equal(series.timezone, 'America/Los_Angeles');
assert.deepEqual(series.days.map(day => [day.date, day.values.clicks, day.role]), [
  ['2026-11-27', 0, 'primary'],
  ['2026-11-30', 2, 'reference'],
  ['2026-12-01', undefined, 'conflict'],
]);
assert.equal(separate.property, 'https://example.invalid/');
assert.ok(Number.isNaN(historyDayNumber('2026-02-30')));
console.log('Historical series checks passed: missing days, observed zero, independent properties, and duplicate conflicts.');
