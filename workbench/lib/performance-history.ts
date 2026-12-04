import { hasUnknownScope } from './analytics';
import type { Metric } from './types';

export type HistorySource = 'GSC' | 'GA4';
export type HistoryMetric = 'clicks' | 'impressions' | 'sessions' | 'views' | 'keyEvents';
export type HistoryDay = {
  date: string;
  values: Partial<Record<HistoryMetric, number>>;
  role: 'primary' | 'reference' | 'conflict';
};
export type HistorySeries = {
  property: string;
  timezone: string;
  scope: string;
  days: HistoryDay[];
};

export const historyMetrics: Record<HistorySource, HistoryMetric[]> = {
  GSC: ['clicks', 'impressions'],
  GA4: ['sessions', 'views', 'keyEvents'],
};

const normalized = (input: string | undefined) => {
  const value = (input ?? '').trim().toLowerCase();
  return ['', 'all', 'total', 'all devices', '全部', '全部设备', '全部裝置'].includes(value) ? '' : value;
};

export function historyDayNumber(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time / 86_400_000 : NaN;
}

export function buildHistorySeries(rows: Metric[], source: HistorySource): HistorySeries[] {
  const groups = new Map<string, { heading: Omit<HistorySeries, 'days'>; days: Map<string, Metric[]> }>();

  for (const row of rows) {
    const property = row.property?.trim();
    const rawZone = row.dateTimezone?.trim();
    if (!property || !rawZone || row.source !== source || row.grain !== 'site' ||
      row.dateStart !== row.dateEnd || !Number.isFinite(historyDayNumber(row.dateStart)) ||
      row.dataState === 'partial' || hasUnknownScope(row)) continue;

    const timezone = /^(pt|pacific time|america\/los_angeles)$/i.test(rawZone) ? 'America/Los_Angeles' : rawZone;
    const rawCountry = normalized(row.country);
    const country = ['au', 'aus', 'australia', '澳大利亚', '澳洲'].includes(rawCountry) ? 'au' : rawCountry;
    const device = normalized(row.device);
    const searchType = source === 'GSC' ? normalized(row.searchType) || 'web' : '';
    const channel = source === 'GA4' ? normalized(row.channel) : '';
    const appearance = normalized(row.searchAppearance);
    const hosts = [...new Set((row.exactHosts ?? []).map(value => value.toLowerCase()))].sort();
    const key = JSON.stringify([property, timezone, country, device, searchType, channel, appearance, hosts]);
    const scope = [country === 'au' ? '澳大利亚' : country || '全部地区', device || '全部设备',
      searchType === 'web' ? 'Web' : searchType, channel, appearance, hosts.join(' / ')].filter(Boolean).join(' · ');

    let group = groups.get(key);
    if (!group) {
      group = { heading: {property, timezone, scope}, days: new Map() };
      groups.set(key, group);
    }
    const day = group.days.get(row.dateStart) ?? [];
    day.push(row);
    group.days.set(row.dateStart, day);
  }

  return [...groups.values()].map(({heading, days}) => ({
    ...heading,
    days: [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, candidates]) => {
      const primary = candidates.filter(row => row.aggregationRole !== 'reference');
      const observations = primary.length ? primary : candidates;
      const extract = (row: Metric) => Object.fromEntries(historyMetrics[source].flatMap(key => {
        const value = row[key];
        return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? [[key, value]] : [];
      }));
      const values = extract(observations[0]);
      if (observations.some(row => JSON.stringify(extract(row)) !== JSON.stringify(values))) {
        return {date, values: {}, role: 'conflict' as const};
      }
      return {date, values, role: primary.length ? 'primary' as const : 'reference' as const};
    }),
  })).sort((a, b) => b.days.length - a.days.length || a.property.localeCompare(b.property));
}
