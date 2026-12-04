import { z } from 'zod';
import {
  ENQUIRY_CHANNELS, ENQUIRY_SOURCES, ENQUIRY_STATUSES,
  type EnquiryBucket, type EnquiryReport, type EnquiryRow, type EnquirySiteSummary, type EnquiryStatus,
} from './enquiry-types';
import { ApiError, validDate } from './server';

const TIME_ZONE = 'Australia/Sydney';
const DAY_MS = 86_400_000;
const MAX_DAYS = 3_660;
const PAGE_SIZE = 50;
const CITIES = ['Brisbane', 'Melbourne', 'Sydney'] as const;
const SITE_ID = z.string().regex(/^site_(?:B(?:0[1-9]|1[0-2])|M0[1-3]|S0[1-9]|BC01|SC01)$/);
const DATE = z.string().refine(validDate);
const TIMESTAMP = z.string().datetime({ offset: true });
const DOMAIN = z.string().max(253).regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i);
const YEAR_MONTH_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

type DbContext = { request: Request; db: D1Database };
type SiteIdentity = { id: string; domain: string | null; city: string };
type ArchiveRow = EnquiryRow & { fingerprint: string };
type CountRow = { siteId: string; day: string; status: EnquiryStatus; amount: number };
type CoverageRange = { siteId: string; start: string; end: string };

const archiveRecord = z.object({
  siteId: SITE_ID,
  siteDomain: DOMAIN,
  source: z.enum(ENQUIRY_SOURCES),
  sourceEventId: z.string().uuid(),
  occurredAt: TIMESTAMP,
  channel: z.enum(ENQUIRY_CHANNELS).default('unknown'),
  status: z.enum(ENQUIRY_STATUSES).default('pending'),
  pagePath: z.string().max(512).nullable().default(null),
}).strict();

const archiveCoverage = z.object({
  siteId: SITE_ID,
  siteDomain: DOMAIN,
  source: z.enum(ENQUIRY_SOURCES),
  start: DATE,
  end: DATE,
  observedAt: TIMESTAMP,
  verifiedAllSources: z.literal(true),
}).strict();

const archiveRequest = z.object({
  dryRun: z.boolean(),
  records: z.array(archiveRecord).max(100),
  coverage: z.array(archiveCoverage).max(30).default([]),
}).strict().refine(input => input.records.length + input.coverage.length > 0);

const reviewRequest = z.object({
  id: z.string().regex(/^enquiry_[a-f0-9]{64}$/),
  status: z.enum(ENQUIRY_STATUSES),
  expectedStatus: z.enum(ENQUIRY_STATUSES),
}).strict();

const reportQuery = z.object({
  start: DATE,
  end: DATE,
  siteId: z.union([SITE_ID, z.literal('')]).default(''),
  city: z.union([z.enum(CITIES), z.literal('')]).default(''),
  status: z.union([z.enum(ENQUIRY_STATUSES), z.literal('')]).default(''),
  search: z.string().trim().max(120).default(''),
  page: z.string().regex(/^[1-9]\d{0,5}$/).default('1'),
}).strict();

function check(value: unknown, message: string, status = 400): asserts value {
  if (!value) throw new ApiError(message, status);
}

function localDate(value: Date): string {
  const parts = YEAR_MONTH_DAY.formatToParts(value);
  const get = (key: string) => parts.find(part => part.type === key)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function dayNumber(date: string): number {
  return Date.parse(`${date}T00:00:00Z`) / DAY_MS;
}

function formatDay(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

function domainKey(domain: string): string {
  return domain.toLowerCase().replace(/^www\./, '');
}

async function getSites(db: D1Database): Promise<SiteIdentity[]> {
  const result = await db.prepare(
    "SELECT id,json_extract(data,'$.domain') AS domain,json_extract(data,'$.city') AS city FROM seo_records WHERE entity='sites' ORDER BY id",
  ).all<SiteIdentity>();
  return result.results.filter(site => SITE_ID.safeParse(site.id).success);
}

function exactSite(sites: Map<string, SiteIdentity>, id: string, domain: string): SiteIdentity & { domain: string } {
  const site = sites.get(id);
  const registeredDomain = DOMAIN.safeParse(site?.domain);
  check(site && registeredDomain.success && domainKey(registeredDomain.data) === domainKey(domain),
    '询盘站点与工作台登记的域名不一致。');
  return { ...site, domain: registeredDomain.data };
}

function checkedPagePath(path: string | null): string | null {
  if (path === null) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    throw new ApiError('可选来源页面须为有效的站内路径。');
  }
  const unsafe = /[@?#%\\\u0000-\u0020\u007f]/u;
  const phoneLike = /(?:\d[()\s.-]*){8,}/u;
  check(path.startsWith('/') && !path.startsWith('//') && !decoded.startsWith('//') &&
    !/%(?:2f|5c)/i.test(path) && !unsafe.test(decoded) && !phoneLike.test(decoded) &&
    new URL(path, 'https://workbench.invalid').pathname === path,
  '可选来源页面须为不含客户资料的站内路径。');
  return path;
}

async function sha256(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (part) => part.toString(16).padStart(2, '0')).join('');
}

async function jsonInput(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  check(reader, '需要 JSON 请求。');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let result = '';
  let bytes = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > 160_000) {
        await reader.cancel();
        throw new ApiError('询盘资料过大，请分批导入。', 413);
      }
      result += decoder.decode(chunk.value, { stream: true });
    }
    return JSON.parse(result + decoder.decode());
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError('请求不是有效的 JSON。');
  } finally {
    reader.releaseLock();
  }
}

function buildSeries(
  start: number, end: number, siteCount: number, granularity: EnquiryReport['granularity'],
  rows: CountRow[], coverage: CoverageRange[],
) {
  const rowsByDay = new Map<string, Record<EnquiryStatus, number>>();
  for (const row of rows) {
    const counts = rowsByDay.get(row.day) ?? { confirmed: 0, pending: 0, excluded: 0 };
    counts[row.status] += Number(row.amount);
    rowsByDay.set(row.day, counts);
  }

  // Union overlapping pull windows per site before tallying covered site-days.
  const intervalsBySite = new Map<string, [number, number][]>();
  for (const range of coverage) {
    const first = Math.max(start, dayNumber(range.start));
    const last = Math.min(end, dayNumber(range.end));
    if (last < first) continue;
    const intervals = intervalsBySite.get(range.siteId) ?? [];
    intervals.push([first, last]);
    intervalsBySite.set(range.siteId, intervals);
  }
  const changes = new Int32Array(end - start + 2);
  const coveredDaysBySite = new Map<string, number>();
  for (const [siteId, intervals] of intervalsBySite) {
    intervals.sort((left, right) => left[0] - right[0]);
    let [first, last] = intervals[0];
    let coveredDays = 0;
    for (const [nextFirst, nextLast] of intervals.slice(1)) {
      if (nextFirst <= last + 1) {
        last = Math.max(last, nextLast);
      } else {
        changes[first - start]++;
        changes[last - start + 1]--;
        coveredDays += last - first + 1;
        first = nextFirst;
        last = nextLast;
      }
    }
    changes[first - start]++;
    changes[last - start + 1]--;
    coveredDaysBySite.set(siteId, coveredDays + last - first + 1);
  }

  const buckets: EnquiryBucket[] = [];
  let coveredSites = 0;
  let current: EnquiryBucket | undefined;
  let bucketKey = '';
  for (let day = start; day <= end; day++) {
    const date = formatDay(day);
    const monday = day - ((new Date(day * DAY_MS).getUTCDay() + 6) % 7);
    const key = granularity === 'day' ? date : granularity === 'week' ? String(monday) : date.slice(0, 7);
    if (!current || key !== bucketKey) {
      current = { start: date, end: date, confirmed: 0, pending: 0, excluded: 0, coveredSiteDays: 0, expectedSiteDays: 0 };
      buckets.push(current);
      bucketKey = key;
    }
    current.end = date;
    coveredSites += changes[day - start];
    current.coveredSiteDays += coveredSites;
    current.expectedSiteDays += siteCount;
    const counts = rowsByDay.get(date);
    if (counts) {
      current.confirmed = (current.confirmed ?? 0) + counts.confirmed;
      current.pending = (current.pending ?? 0) + counts.pending;
      current.excluded = (current.excluded ?? 0) + counts.excluded;
    }
  }
  const series = buckets.map(bucket => {
    const observed = (bucket.confirmed ?? 0) + (bucket.pending ?? 0) + (bucket.excluded ?? 0);
    const complete = bucket.expectedSiteDays > 0 && bucket.coveredSiteDays === bucket.expectedSiteDays;
    return observed || complete ? bucket : { ...bucket, confirmed: null, pending: null, excluded: null };
  });
  return { series, coveredDaysBySite };
}

const ROW_FIELDS = `id,site_id AS siteId,site_domain AS siteDomain,occurred_at AS occurredAt,
  local_date AS localDate,source,status,channel,page_path AS pagePath,reviewed_at AS reviewedAt`;

export async function readEnquiries({ request, db }: DbContext): Promise<EnquiryReport> {
  const url = new URL(request.url);
  const parsed = reportQuery.safeParse(Object.fromEntries(url.searchParams));
  check(parsed.success && url.searchParams.size === new Set(url.searchParams.keys()).size, '日期、站点或查询筛选无效。');
  const { start, end, siteId, city, search, status, page: pageText } = parsed.data;
  const firstDay = dayNumber(start), lastDay = dayNumber(end);
  const days = lastDay - firstDay + 1;
  check(days >= 1 && days <= MAX_DAYS, '请选择不超过十年的有效日期范围。');
  check(end <= localDate(new Date()), '结束日期不能晚于今天。');
  const page = Number(pageText);
  const sites = (await getSites(db)).filter(site => (!siteId || site.id === siteId) && (!city || site.city === city));
  const ids = JSON.stringify(sites.map(site => site.id));
  const rangeWhere = 'local_date BETWEEN ? AND ? AND site_id IN (SELECT value FROM json_each(?))';
  const listWhere = [rangeWhere];
  const listArguments = [start, end, ids];
  if (status) {
    listWhere.push('status=?');
    listArguments.push(status);
  }
  if (search) {
    listWhere.push("LOWER(site_domain||' '||channel||' '||COALESCE(page_path,'')) LIKE LOWER(?) ESCAPE '\\'");
    listArguments.push(`%${search.replace(/[\\%_]/g, value => `\\${value}`)}%`);
  }
  const listConditions = listWhere.join(' AND ');
  const [countResult, coverageResult, rowResult, totalResult, latestResult] = await db.batch([
    db.prepare(`SELECT site_id AS siteId,local_date AS day,status,COUNT(*) AS amount FROM seo_enquiries WHERE ${rangeWhere} GROUP BY site_id,local_date,status`).bind(start, end, ids),
    db.prepare('SELECT site_id AS siteId,start_date AS start,end_date AS end FROM seo_enquiry_coverage WHERE start_date<=? AND end_date>=? AND site_id IN (SELECT value FROM json_each(?))').bind(end, start, ids),
    db.prepare(`SELECT ${ROW_FIELDS} FROM seo_enquiries WHERE ${listConditions} ORDER BY occurred_at DESC,id LIMIT ? OFFSET ?`).bind(...listArguments, PAGE_SIZE, (page - 1) * PAGE_SIZE),
    db.prepare(`SELECT COUNT(*) AS total FROM seo_enquiries WHERE ${listConditions}`).bind(...listArguments),
    db.prepare('SELECT MAX(archived_at) AS lastArchivedAt FROM seo_enquiries WHERE site_id IN (SELECT value FROM json_each(?))').bind(ids),
  ]);
  const counts = countResult.results as CountRow[];
  const totals = { confirmed: 0, pending: 0, excluded: 0 };
  const granularity = days <= 45 ? 'day' : days <= 370 ? 'week' : 'month';
  const { series, coveredDaysBySite } = buildSeries(
    firstDay, lastDay, sites.length, granularity, counts, coverageResult.results as CoverageRange[],
  );
  const siteSummaries: EnquirySiteSummary[] = sites.map(site => ({
    siteId: site.id, confirmed: 0, pending: 0, excluded: 0,
    coveredDays: coveredDaysBySite.get(site.id) ?? 0, expectedDays: days,
  }));
  const summariesBySite = new Map(siteSummaries.map(summary => [summary.siteId, summary]));
  for (const row of counts) {
    const amount = Number(row.amount);
    totals[row.status] += amount;
    const summary = summariesBySite.get(row.siteId);
    if (summary) summary[row.status] += amount;
  }
  return {
    totals,
    coverage: {
      coveredSiteDays: series.reduce((total, bucket) => total + bucket.coveredSiteDays, 0),
      expectedSiteDays: sites.length * days,
    },
    granularity,
    series,
    siteSummaries,
    rows: rowResult.results as EnquiryRow[],
    page, total: Number((totalResult.results as { total: number }[])[0]?.total ?? 0), pageSize: PAGE_SIZE,
    lastArchivedAt: (latestResult.results as { lastArchivedAt: string | null }[])[0]?.lastArchivedAt ?? null,
    sync: { enabled: false, lastSuccessAt: null },
  };
}

function validObservedAt(value: string, latest: number): Date {
  const date = new Date(value);
  check(Number.isFinite(date.getTime()) && date.getTime() <= latest, '来源事件日期无效或晚于当前时间。');
  return date;
}

function asArchiveRow(
  record: z.infer<typeof archiveRecord>, sites: Map<string, SiteIdentity>, latest: number,
): Promise<ArchiveRow> {
  const site = exactSite(sites, record.siteId, record.siteDomain);
  const date = validObservedAt(record.occurredAt, latest);
  const pagePath = checkedPagePath(record.pagePath);
  const occurredAt = date.toISOString();
  const siteDomain = domainKey(site.domain);
  const source = record.source;
  // Provider identifiers never leave the incoming request. The namespace is
  // shared across sites so contradictory attribution is held, not counted twice.
  return Promise.all([
    sha256(`resend:email:${record.sourceEventId.toLowerCase()}`),
    sha256(JSON.stringify([site.id, siteDomain, source, occurredAt, record.channel, pagePath])),
  ]).then(([hash, fingerprint]) => ({
    id: `enquiry_${hash}`, fingerprint, siteId: site.id, siteDomain,
    occurredAt, localDate: localDate(date), source, channel: record.channel,
    status: record.status, pagePath, reviewedAt: null,
  }));
}

// D1 batches run atomically. Check immutable fingerprints again inside both
// writes so a conflicting import committed after preview cannot partially add rows.
const NO_CONFLICTS = `NOT EXISTS (
  SELECT 1 FROM json_each(?) candidate JOIN seo_enquiries existing
    ON existing.id=json_extract(candidate.value,'$.id')
  WHERE existing.fingerprint<>json_extract(candidate.value,'$.fingerprint')
)`;

export async function archiveEnquiries({ request, db }: DbContext) {
  const parsed = archiveRequest.safeParse(await jsonInput(request));
  check(parsed.success, '只接受已核对且去识别的询盘字段，单批最多 100 条记录和 30 个覆盖窗口。');
  const sites = new Map((await getSites(db)).map(site => [site.id, site]));
  const now = new Date();
  const latest = now.valueOf() + 300_000;
  const rows = await Promise.all(parsed.data.records.map(record => asArchiveRow(record, sites, latest)));
  const ids = rows.map(row => row.id);
  check(new Set(ids).size === ids.length, '批次含重复 Resend 记录编号，请先去重。');
  const coverage = parsed.data.coverage.map(range => {
    const site = exactSite(sites, range.siteId, range.siteDomain);
    const observedAt = validObservedAt(range.observedAt, latest);
    const days = dayNumber(range.end) - dayNumber(range.start) + 1;
    check(days >= 1 && days <= MAX_DAYS && localDate(observedAt) > range.end,
      '只有已结束且经核对完整的日期可标为覆盖。');
    return { siteId: site.id, source: range.source, start: range.start, end: range.end, observedAt: observedAt.toISOString() };
  });
  const coverageKey = (range: { siteId: string; source: string; start: string; end: string }) =>
    JSON.stringify([range.siteId, range.source, range.start, range.end]);
  check(new Set(coverage.map(coverageKey)).size === coverage.length, '批次含重复覆盖窗口，请先去重。');

  const rowsJson = JSON.stringify(rows), coverageJson = JSON.stringify(coverage);
  const statements = [
    db.prepare('SELECT id,fingerprint FROM seo_enquiries WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(ids)),
    db.prepare(`SELECT existing.site_id AS siteId,existing.source,existing.start_date AS start,existing.end_date AS end
      FROM json_each(?) candidate JOIN seo_enquiry_coverage existing
        ON existing.site_id=json_extract(candidate.value,'$.siteId') AND existing.source=json_extract(candidate.value,'$.source')
        AND existing.start_date=json_extract(candidate.value,'$.start') AND existing.end_date=json_extract(candidate.value,'$.end')`).bind(coverageJson),
  ];
  if (!parsed.data.dryRun) {
    statements.push(db.prepare(`INSERT INTO seo_enquiries
      (id,fingerprint,site_id,site_domain,occurred_at,local_date,source,status,channel,page_path,archived_at)
      SELECT json_extract(value,'$.id'),json_extract(value,'$.fingerprint'),json_extract(value,'$.siteId'),
        json_extract(value,'$.siteDomain'),json_extract(value,'$.occurredAt'),json_extract(value,'$.localDate'),
        json_extract(value,'$.source'),json_extract(value,'$.status'),json_extract(value,'$.channel'),
        json_extract(value,'$.pagePath'),?
      FROM json_each(?) WHERE ${NO_CONFLICTS}
      ON CONFLICT(id) DO NOTHING`).bind(now.toISOString(), rowsJson, rowsJson));
    statements.push(db.prepare(`INSERT INTO seo_enquiry_coverage (site_id,source,start_date,end_date,observed_at)
      SELECT json_extract(value,'$.siteId'),json_extract(value,'$.source'),
        json_extract(value,'$.start'),json_extract(value,'$.end'),json_extract(value,'$.observedAt')
      FROM json_each(?) WHERE ${NO_CONFLICTS}
      ON CONFLICT(site_id,source,start_date,end_date) DO NOTHING`).bind(coverageJson, rowsJson));
  }
  const [existingResult, existingCoverageResult, inserted, insertedCoverage] = await db.batch(statements);
  const existingRows = new Map((existingResult.results as { id: string; fingerprint: string }[]).map(row => [row.id, row.fingerprint]));
  check(rows.every(row => !existingRows.has(row.id) || existingRows.get(row.id) === row.fingerprint),
    '已存档的 Resend 记录与批次归属或来源证据不一致，请重新核对。', 409);
  const added = inserted ? inserted.meta.changes : rows.length - existingRows.size;
  const coverageAdded = insertedCoverage ? insertedCoverage.meta.changes : coverage.length - existingCoverageResult.results.length;
  return { ok: true, dryRun: parsed.data.dryRun, added, skipped: rows.length - added, coverageAdded, archiveIds: ids };
}

export async function reviewEnquiry({ request, db }: DbContext) {
  const parsed = reviewRequest.safeParse(await jsonInput(request));
  check(parsed.success, '询盘编号或复核状态无效。');
  const { id, status, expectedStatus } = parsed.data;
  const result = await db.prepare('UPDATE seo_enquiries SET status=?,reviewed_at=? WHERE id=? AND status=?')
    .bind(status, new Date().toISOString(), id, expectedStatus).run();
  check(result.meta.changes === 1, '询盘已经更新或不存在，请刷新列表。', 409);
  return { ok: true };
}
