import { buildHistorySeries, historyDayNumber, type HistorySource } from '@/lib/performance-history';
import { ApiError, route } from '@/lib/server';
import type { Metric } from '@/lib/types';

export const dynamic = 'force-dynamic';

export const GET = (request: Request) => route(request, async ({db}) => {
  const params = new URL(request.url).searchParams;
  const siteId = params.get('siteId') ?? '';
  const start = params.get('start') ?? '';
  const end = params.get('end') ?? '';
  const source = params.get('source') as HistorySource;
  const span = historyDayNumber(end) - historyDayNumber(start) + 1;
  if (!/^site_[A-Z0-9]{2,12}$/.test(siteId) || !['GSC', 'GA4'].includes(source) || !(span >= 1 && span <= 366)) {
    throw new ApiError('请选择站点、指标来源及 1–366 天的有效日期。');
  }

  const result = await db.prepare(
    `SELECT data FROM seo_records WHERE entity='metrics'
      AND json_extract(data,'$.siteId')=?
      AND json_extract(data,'$.source')=?
      AND json_extract(data,'$.grain')='site'
      AND json_extract(data,'$.dateStart') BETWEEN ? AND ?
      AND json_extract(data,'$.dateStart')=json_extract(data,'$.dateEnd')
      LIMIT 5001`,
  ).bind(siteId, source, start, end).all<{data:string}>();
  if (result.results.length > 5000) {
    throw new ApiError('该站点在此期间的来源记录较多，请缩短日期范围。', 422);
  }
  const rows = result.results.map(row => JSON.parse(row.data) as Metric);
  return {series: buildHistorySeries(rows, source)};
});
