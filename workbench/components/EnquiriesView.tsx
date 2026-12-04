'use client';

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Download, Inbox, RefreshCw, Upload } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { addDays, dayCount } from '../lib/analytics';
import { downloadText } from '../lib/codex-export';
import type { EnquiryReport as Report, EnquiryRow as Enquiry, EnquirySiteSummary, EnquiryStatus as Status } from '../lib/enquiry-types';
import { CITIES, CITY_LABELS, today, type AppActions, type Site } from '../lib/types';
import styles from './EnquiriesView.module.css';

const statuses = {
  confirmed: '已确认询盘',
  pending: '待核对',
  excluded: '已排除'
} as const;
const sources = {
  resend_form: '网站表单邮件',
  resend_inbound: '收到的邮件'
} as const;
const channels = {
  organic: '自然搜索',
  referral: '引荐',
  direct: '直接访问',
  paid: '付费来源',
  social: '社交平台',
  unknown: '来源待核实'
} as const;

type Count = number | null;
type ImportFile = { records: Record<string, unknown>[]; coverage?: Record<string, unknown>[] };
type ImportResult = { ok: true; added: number; skipped: number; coverageAdded: number; dryRun: boolean };
type ReadResult = { scope: string; nonce: number; report: Report | null; error: string };

const ranges = [7, 15, 90, 365] as const;
const bucketLabel = { day: '按日', week: '按周', month: '按月' } as const;
const countFormat = new Intl.NumberFormat('zh-CN');
const archiveTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Australia/Sydney',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false
});

function countText(value: Count) {
  return value === null ? '—' : countFormat.format(value);
}

function archiveTimeText(value: string) {
  const timestamp = new Date(value);
  return Number.isFinite(timestamp.valueOf()) ? archiveTime.format(timestamp) : '时间待核实';
}

function validRange(start: string, end: string, maxDate: string) {
  const format = /^\d{4}-\d{2}-\d{2}$/;
  if (!format.test(start) || !format.test(end) || start > end || end > maxDate) return false;
  const days = dayCount(start, end);
  return days > 0 && days <= 3660;
}

async function jsonResponse<T>(response: Response, fallback: string): Promise<T> {
  const body = await response.json().catch(() => null) as (Record<string, unknown> & { ok?: boolean; error?: string }) | null;
  if (!response.ok || !body || body.ok === false) {
    throw new Error(typeof body?.error === 'string' ? body.error : fallback);
  }
  return body as unknown as T;
}

const siteOutcomeLabels = {
  producing: '有询盘',
  reviewing: '待核对',
  zero: '已核对 · 0',
  missing: '覆盖不足'
} as const;
type SiteOutcome = keyof typeof siteOutcomeLabels;

function siteOutcome(row: EnquirySiteSummary): SiteOutcome {
  if (row.confirmed > 0) return 'producing';
  if (row.expectedDays <= 0 || row.coveredDays < row.expectedDays) return 'missing';
  return row.pending > 0 ? 'reviewing' : 'zero';
}

function SiteEnquirySummary({ summaries, names, onSite }: {
  summaries: EnquirySiteSummary[];
  names: ReadonlyMap<string, Site>;
  onSite: (siteId: string) => void;
}) {
  const [filter, setFilter] = useState<SiteOutcome | ''>('');
  const [expanded, setExpanded] = useState(false);
  const sorted = useMemo(() => summaries
    .map(row => ({ ...row, outcome: siteOutcome(row), site: names.get(row.siteId) }))
    .sort((a, b) => b.confirmed - a.confirmed || b.pending - a.pending || b.coveredDays - a.coveredDays ||
      (a.site?.code ?? a.siteId).localeCompare(b.site?.code ?? b.siteId)), [summaries, names]);
  const included = filter ? sorted.filter(row => row.outcome === filter) : sorted;
  const pageRows = expanded ? included : included.slice(0, 8);

  return <section className={styles.panel} aria-labelledby="enquiry-sites-title">
    <div className={styles.panelHead}>
      <div>
        <h2 id="enquiry-sites-title">逐站询盘</h2>
        <p>{summaries.length} 站 · 选择站点查看趋势和明细</p>
      </div>
      <label className={styles.filter}>产出状态
        <select value={filter} onChange={event => { setFilter(event.target.value as SiteOutcome | ''); setExpanded(false); }}>
          <option value="">全部状态（{sorted.length}）</option>
          {Object.entries(siteOutcomeLabels).map(([value, label]) => <option key={value} value={value}>{label}（{sorted.filter(row => row.outcome === value).length}）</option>)}
        </select>
      </label>
    </div>
    {pageRows.length ? <div className={styles.tableScroll} role="region" aria-label="逐站询盘产出表" tabIndex={0}><table className={`${styles.table} ${styles.sitesTable}`} id="enquiry-sites-rows">
      <colgroup><col /><col /><col /><col /></colgroup>
      <thead><tr><th scope="col">站点</th><th scope="col">已确认</th><th scope="col">待核对</th><th scope="col">状态 / 覆盖</th></tr></thead>
      <tbody>{pageRows.map(row => {
        const name = row.site?.domain || row.site?.code || row.siteId;
        const complete = row.expectedDays > 0 && row.coveredDays >= row.expectedDays;
        return <tr key={row.siteId}>
          <th scope="row"><button type="button" className={styles.siteLink} onClick={() => onSite(row.siteId)} aria-label={`查看 ${name} 的询盘`}>
            {name}
            {row.site && <small>{row.site.code} · {CITY_LABELS[row.site.city]}</small>}
          </button></th>
          <td>{countText(row.confirmed > 0 || complete ? row.confirmed : null)}</td>
          <td>{countText(row.pending > 0 || complete ? row.pending : null)}</td>
          <td>
            <span className={styles.badge} data-tone={row.outcome === 'producing' ? 'confirmed' : row.outcome === 'reviewing' ? 'pending' : undefined}>{siteOutcomeLabels[row.outcome]}</span>
            <small className={styles.siteCoverage}>{row.coveredDays} / {row.expectedDays} 天{!complete && row.outcome === 'producing' ? (row.coveredDays ? ' · 部分覆盖' : ' · 覆盖待核对') : ''}</small>
          </td>
        </tr>;
      })}</tbody>
    </table></div> : <p className={styles.empty}>所选范围没有这种状态的站点。</p>}
    {included.length > 8 && <div className={styles.pagination}>
      <button type="button" className={styles.button} aria-expanded={expanded} aria-controls="enquiry-sites-rows" onClick={() => setExpanded(value => !value)}>
        {expanded ? '收起站点' : `显示全部 ${included.length} 站`}
      </button>
    </div>}
  </section>;
}

function EnquiryTrend({ report, start, end }: { report: Report; start: string; end: string }) {
  const { coverage } = report;
  const series = report.series.map(day => {
    if (day.expectedSiteDays > 0 && day.coveredSiteDays >= day.expectedSiteDays) return day;
    return {
      ...day,
      confirmed: day.confirmed || null,
      pending: day.pending || null,
      excluded: day.excluded || null
    };
  });
  const hasSeries = series.some(day => day.confirmed !== null || day.pending !== null);
  const hasRecords = hasSeries || series.some(day => day.excluded !== null);
  const partial = coverage.coveredSiteDays < coverage.expectedSiteDays;
  const names = new Map(series.map(day => [day.start, day]));
  const exportTrend = () => {
    const rows = [
      ['区间开始', '区间结束', '已确认询盘', '待核对', '已排除', '已核实站点日', '范围内站点日', '时区'],
      ...series.map(day => [day.start, day.end, day.confirmed ?? '', day.pending ?? '', day.excluded ?? '', day.coveredSiteDays, day.expectedSiteDays, 'Australia/Sydney'])
    ];
    downloadText(
      `询盘趋势_${start}_${end}.csv`,
      '\uFEFF' + rows.map(row => row.join(',')).join('\r\n'),
      'text/csv;charset=utf-8'
    );
  };

  return (
    <section className={styles.panel} aria-labelledby="enquiry-trend-title">
      <div className={styles.panelHead}>
        <div>
          <h2 id="enquiry-trend-title">询盘趋势</h2>
          <p>{bucketLabel[report.granularity]} · {start} 至 {end} · 悉尼时间</p>
        </div>
        <button className={styles.button} onClick={exportTrend} disabled={!hasRecords}>
          <Download size={15} aria-hidden="true" />导出趋势
        </button>
      </div>
      {hasSeries ? <>
        <div className={styles.legend}>
          <span><i className={styles.confirmedKey} />已确认询盘</span>
          <span><i className={styles.pendingKey} />待核对</span>
          {partial && <span className={styles.coverageNote}>部分日期待核实，空白保留</span>}
        </div>
        <div className={styles.chart} role="img" aria-label="已确认询盘和待核对记录的时间趋势，详细数值见下方每期记录">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <LineChart data={series} margin={{ top: 9, right: 16, bottom: 6, left: 0 }}>
              <CartesianGrid vertical={false} stroke="#efe1d1" />
              <XAxis
                dataKey="start"
                tickFormatter={value => String(value).slice(5)}
                minTickGap={30}
                axisLine={false}
                tickLine={false}
                tick={{ fill: '#44566a', fontSize:14 }}
              />
              <YAxis
                width={34}
                allowDecimals={false}
                domain={[0, 'auto']}
                axisLine={false}
                tickLine={false}
                tick={{ fill: '#44566a', fontSize:14 }}
              />
              <Tooltip
                labelFormatter={value => {
                  const period = names.get(String(value));
                  if (!period) return String(value);
                  const range = period.start === period.end ? period.start : `${period.start} 至 ${period.end}`;
                  return `${range} · 覆盖 ${period.coveredSiteDays}/${period.expectedSiteDays} 站点日`;
                }}
                contentStyle={{ border: '1px solid #efe1d1', borderRadius: 9, background: '#f6f2e9', color: '#17243a' }}
                cursor={{ stroke: '#cbbdad' }}
              />
              <Line
                dataKey="confirmed"
                type="linear"
                name={statuses.confirmed}
                stroke="#7f4328"
                strokeWidth={2.5}
                dot={{ r: series.length <= 25 ? 2.7 : 1.9 }}
                activeDot={{ r: 5 }}
                connectNulls={false}
                isAnimationActive={false}
              />
              <Line
                dataKey="pending"
                type="linear"
                name={statuses.pending}
                stroke="#7f4328"
                strokeWidth={2}
                strokeDasharray="5 4"
                dot={{ r: series.length <= 25 ? 2.3 : 1.6 }}
                activeDot={{ r: 4.5 }}
                connectNulls={false}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </> : <div className={styles.empty}>
        <Inbox size={24} aria-hidden="true" />
        <strong>当前范围暂无可绘制的询盘记录</strong>
        <p>选择其他日期或站点可查看已归档历史。仍待核实的日期显示为空白。</p>
      </div>}
      {hasRecords && <details className={styles.trendDetails}>
        <summary>查看每期数值与覆盖</summary>
        <div className={styles.tableScroll} tabIndex={0} aria-label="每期询盘数值与覆盖表">
          <table className={styles.table}>
            <thead><tr><th scope="col">区间</th><th scope="col">已确认</th><th scope="col">待核对</th><th scope="col">已排除</th><th scope="col">已核实站点日</th></tr></thead>
            <tbody>{series.map(day => <tr key={day.start}>
              <th scope="row">{day.start === day.end ? day.start : `${day.start} 至 ${day.end}`}</th>
              <td>{countText(day.confirmed)}</td>
              <td>{countText(day.pending)}</td>
              <td>{countText(day.excluded)}</td>
              <td>{day.coveredSiteDays} / {day.expectedSiteDays}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </details>}
    </section>
  );
}

const importRecordKeys = new Set(['siteId', 'siteDomain', 'source', 'sourceEventId', 'occurredAt', 'channel', 'pagePath', 'status']);
const coverageKeys = new Set(['siteId', 'siteDomain', 'source', 'start', 'end', 'observedAt', 'verifiedAllSources']);
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const siteIdPattern = /^site_(?:B(?:0[1-9]|1[0-2])|M0[1-3]|S0[1-9]|BC01|SC01)$/;
const domainPattern = /^(?:[a-z\d-]+\.)+[a-z]{2,}$/i;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const timestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const pagePathPattern = /^\/(?:[\w.\-/]|%[A-F\d]{2})*$/i;

function isReasonablePagePath(value: unknown) {
  if (value === null || value === undefined) return true;
  if (typeof value !== 'string' || value.length > 512 || !pagePathPattern.test(value) || value.startsWith('//') ||
    /%(?:2f|5c)/i.test(value)) return false;
  try {
    const decoded = decodeURIComponent(value);
    return !/[@?#%\\\u0000-\u0020\u007f]/u.test(decoded) &&
      !/(?:\d[()\s.-]*){8,}/u.test(decoded) &&
      new URL(value, 'https://workbench.invalid').pathname === value;
  } catch {
    return false;
  }
}

function checkedImport(value: unknown): ImportFile {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('请使用已整理的询盘 JSON 文件。');
  const file = value as Record<string, unknown>;
  const records = file.records ?? [];
  const coverage = file.coverage ?? [];
  if (
    Object.keys(file).some(key => !['records', 'coverage'].includes(key)) ||
    !Array.isArray(records) || !Array.isArray(coverage) ||
    records.length > 100 || coverage.length > 30 || records.length + coverage.length === 0
  ) throw new Error('每批最多 100 条询盘和 30 个覆盖区间，请核对文件。');

  function checkRows(items: unknown[], keys: Set<string>, datesOnly: boolean) {
    return items.map((item, index) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error(`第 ${index + 1} 条记录格式有误。`);
      const row = item as Record<string, unknown>;
      const matches = (key: string, pattern: RegExp) => typeof row[key] === 'string' && pattern.test(row[key]);
      const validBase = matches('siteId', siteIdPattern) && matches('siteDomain', domainPattern) &&
        (row.source === 'resend_form' || row.source === 'resend_inbound');
      const validSpecific = datesOnly
        ? matches('start', datePattern) && matches('end', datePattern) && matches('observedAt', timestampPattern) && row.verifiedAllSources === true
        : matches('sourceEventId', uuid) && matches('occurredAt', timestampPattern) &&
          (row.channel === undefined || (typeof row.channel === 'string' && Object.hasOwn(channels, row.channel))) &&
          (row.status === undefined || (typeof row.status === 'string' && Object.hasOwn(statuses, row.status))) &&
          isReasonablePagePath(row.pagePath);
      if (!validBase || !validSpecific || Object.keys(row).some(key => !keys.has(key))) {
        throw new Error(`第 ${index + 1} 条超出允许的脱敏字段范围，请核对文件。`);
      }
      return row;
    });
  }
  return {
    records: checkRows(records, importRecordKeys, false),
    coverage: checkRows(coverage, coverageKeys, true)
  };
}

function EnquiryImport({ onDone, toast }: { onDone: () => void; toast: AppActions['toast'] }) {
  const [candidate, setCandidate] = useState<{ file: ImportFile; name: string } | null>(null);
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    setCandidate(null);
    setPreview(null);
    setError('');
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.json') || file.size > 150_000) {
      setError('请选择不超过 150 KB 的脱敏 JSON 文件。');
      return;
    }
    setBusy(true);
    try {
      setCandidate({ file: checkedImport(JSON.parse(await file.text())), name: file.name });
    } catch (cause) {
      setError(cause instanceof SyntaxError ? 'JSON 文件无法读取，请核对格式。' : cause instanceof Error ? cause.message : '文件读取失败。');
    } finally {
      setBusy(false);
    }
  };

  const submit = async (dryRun: boolean) => {
    if (!candidate || (!dryRun && !preview) || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await jsonResponse<ImportResult>(await fetch('/api/enquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...candidate.file, dryRun })
      }), '询盘处理失败，请重试。');
      if (result.dryRun !== dryRun) throw new Error('返回的导入状态无法核实，请重新读取。');
      if (dryRun) setPreview(result);
      else {
        setCandidate(null);
        setPreview(null);
        onDone();
        toast(`已归档 ${result.added} 条，跳过 ${result.skipped} 条重复记录`);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '询盘处理失败。');
    } finally {
      setBusy(false);
    }
  };

  return <details className={styles.importPanel}>
    <summary><Upload size={15} aria-hidden="true" />导入脱敏询盘</summary>
    <div className={styles.importBody}>
      <p>选择已整理的 JSON 批次，核对新增、重复和日期覆盖后保存。归档内容使用站点、日期、分类和来源标识。</p>
      <label className={styles.field}>选择脱敏文件
        <input type="file" accept=".json,application/json" onChange={event => void choose(event)} disabled={busy} />
      </label>
      {candidate && <p className={styles.path}>{candidate.name} · {candidate.file.records.length} 条询盘 · {candidate.file.coverage?.length ?? 0} 个覆盖区间</p>}
      {preview && <p role="status">可新增 {preview.added} 条 · 重复 {preview.skipped} 条 · 新增覆盖区间 {preview.coverageAdded} 个</p>}
      {error && <p className={styles.failure} role="alert">{error}</p>}
      <div className={styles.actions}>
        <button className={styles.button} type="button" disabled={!candidate || busy} onClick={() => void submit(true)}>{busy ? '处理中…' : '运行预检'}</button>
        {preview && <button className={styles.primary} type="button" disabled={busy || preview.added + preview.coverageAdded === 0} onClick={() => void submit(false)}>保存归档</button>}
      </div>
    </div>
  </details>;
}

export default function EnquiriesView({ state, city, search, toast }: AppActions) {
  const now = today();
  const [preset, setPreset] = useState<number | 'custom'>(15);
  const [draft, setDraft] = useState({ start: addDays(now, -14), end: now });
  const [custom, setCustom] = useState(draft);
  const [dateError, setDateError] = useState(false);
  const { start, end } = preset === 'custom' ? custom : { start: addDays(now, 1 - preset), end: now };
  const [siteChoice, setSiteChoice] = useState('');
  const sitePicker = useRef<HTMLSelectElement>(null);
  const [status, setStatus] = useState<Status | ''>('');
  const [pageChoice, setPageChoice] = useState({ scope: '', page: 1 });
  const [remote, setRemote] = useState<ReadResult | null>(null);
  const [nonce, setNonce] = useState(0);
  const [editing, setEditing] = useState<{ id: string; next: Status } | null>(null);
  const [saving, setSaving] = useState('');

  const cityFilter = CITIES.find(value => value === city) ?? '';
  const sites = useMemo(() => state.sites.filter(site => !cityFilter || site.city === cityFilter), [state.sites, cityFilter]);
  const siteNames = useMemo(() => new Map(state.sites.map(site => [site.id, site])), [state.sites]);
  const siteId = sites.some(site => site.id === siteChoice) ? siteChoice : '';
  const searchTerm = search.trim().slice(0, 120);
  const filterScope = JSON.stringify([cityFilter, siteId, status, start, end, searchTerm]);
  const page = pageChoice.scope === filterScope ? pageChoice.page : 1;
  const params = new URLSearchParams({ start, end, page: String(page) });
  if (cityFilter) params.set('city', cityFilter);
  if (siteId) params.set('siteId', siteId);
  if (status) params.set('status', status);
  if (searchTerm) params.set('search', searchTerm);
  const scope = params.toString();
  const current = remote?.scope === scope ? remote : null;
  const report = current?.report ?? null;
  const loading = current?.nonce !== nonce;
  const error = current?.error ?? '';
  const refresh = () => setNonce(value => value + 1);
  const selectSiteFromSummary = (id: string) => {
    setSiteChoice(id);
    setEditing(null);
    sitePicker.current?.focus({ preventScroll: true });
    sitePicker.current?.scrollIntoView({ block: 'nearest' });
  };

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/enquiries?${scope}`, { cache: 'no-store', signal: controller.signal })
      .then(response => jsonResponse<Report>(response, '询盘记录读取失败，请重试。'))
      .then(report => {
        if (controller.signal.aborted) return;
        if (!report.totals || !report.coverage || !Array.isArray(report.series) || !Array.isArray(report.rows)) {
          throw new Error('询盘数据暂不可读，请刷新后重试。');
        }
        setRemote({ scope, nonce, report, error: '' });
      })
      .catch(cause => {
        if (!controller.signal.aborted) setRemote(previous => ({
          scope, nonce, report: previous?.scope === scope ? previous.report : null,
          error: cause instanceof Error ? cause.message : '询盘记录读取失败，请重试。'
        }));
      });
    return () => controller.abort();
  }, [scope, nonce]);

  const setRange = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!validRange(draft.start, draft.end, now)) {
      setDateError(true);
      return;
    }
    setDateError(false);
    setCustom(draft);
  };
  const choosePreset = (choice: number | 'custom') => {
    if (choice === 'custom' && preset !== 'custom') {
      setDraft({ start, end });
      setCustom({ start, end });
    }
    setDateError(false);
    setPreset(choice);
  };
  const archiveStatus = async (event: FormEvent<HTMLFormElement>, row: Enquiry) => {
    event.preventDefault();
    if (!editing || editing.id !== row.id || row.status === editing.next || saving) return;
    setSaving(row.id);
    try {
      const result = await jsonResponse<{ ok: boolean }>(await fetch('/api/enquiries', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: row.id, status: editing.next, expectedStatus: row.status })
      }), '询盘状态保存失败。');
      if (!result.ok) throw new Error('询盘状态保存失败。');
      setEditing(null);
      setPageChoice({ scope: filterScope, page: 1 });
      refresh();
      toast('询盘状态已保存');
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : '询盘状态保存失败。', true);
      refresh();
    } finally {
      setSaving('');
    }
  };

  const expected = report?.coverage.expectedSiteDays ?? 0;
  const covered = report?.coverage.coveredSiteDays ?? 0;
  const complete = !!report && expected > 0 && covered >= expected;
  const lastPage = report ? Math.max(1, Math.ceil(report.total / report.pageSize)) : 1;
  const countLabel = (kind: Status) => {
    if (!report) return '—';
    const count = report.totals[kind];
    return countText(count > 0 || complete ? count : null);
  };
  return (
    <div className={styles.workspace}>
      <section className={styles.panel} aria-label="询盘日期与站点筛选">
        <div className={styles.controlBar}>
          <div className={styles.ranges} aria-label="日期范围">
            {ranges.map(days => <button key={days} type="button" className={styles.range} aria-pressed={preset === days} onClick={() => choosePreset(days)}>{days} 天</button>)}
            <button type="button" className={styles.range} aria-pressed={preset === 'custom'} onClick={() => choosePreset('custom')}><CalendarDays size={14} aria-hidden="true" />自定义</button>
          </div>
          <label className={styles.filter}>站点
            <select ref={sitePicker} value={siteId} onChange={event => setSiteChoice(event.target.value)}>
              <option value="">全部站点</option>
              {sites.map(site => <option key={site.id} value={site.id}>{site.code} · {site.domain}</option>)}
            </select>
          </label>
          <button type="button" className={styles.button} aria-label="刷新询盘" disabled={loading} onClick={refresh}><RefreshCw size={15} aria-hidden="true" />{loading ? '读取中' : '刷新'}</button>
        </div>
        {preset === 'custom' && <form className={styles.customRange} onSubmit={setRange}>
          <label className={styles.field}>起始日期<input type="date" max={draft.end || now} value={draft.start} onChange={event => setDraft(value => ({ ...value, start: event.target.value }))} required /></label>
          <label className={styles.field}>结束日期<input type="date" max={now} min={draft.start || undefined} value={draft.end} onChange={event => setDraft(value => ({ ...value, end: event.target.value }))} required /></label>
          <button className={styles.primary} type="submit">应用日期</button>
          {dateError && <p className={styles.failure} role="alert">请使用有效日期，最多查询 3,660 天。</p>}
        </form>}
        <div className={styles.connection} role="status">
          <span><i className={report?.sync?.enabled ? styles.connectionActive : styles.connectionIdle} />{report?.sync?.enabled ? '自动同步已连接' : '手动归档 · 自动同步未接入'}</span>
          {report?.sync?.lastSuccessAt && <span>最近同步 {archiveTimeText(report.sync.lastSuccessAt)}（悉尼）</span>}
          {report?.lastArchivedAt && <span>最近归档 {archiveTimeText(report.lastArchivedAt)}（悉尼）</span>}
          {cityFilter && <span>{CITY_LABELS[cityFilter]}</span>}
        </div>
      </section>

      <div className={styles.stats} aria-label="当前日期范围的询盘统计">
        <div className={styles.stat} data-tone="confirmed"><span>已确认询盘</span><strong>{countLabel('confirmed')}</strong><small>有效咨询记录</small></div>
        <div className={styles.stat} data-tone="pending"><span>待核对</span><strong>{countLabel('pending')}</strong><small>等候人工确认</small></div>
        <div className={styles.stat}><span>已排除</span><strong>{countLabel('excluded')}</strong><small>推广、测试或其他非询盘</small></div>
        <div className={styles.stat}><span>数据覆盖</span><strong>{report && expected ? `${countText(covered)} / ${countText(expected)}` : '—'}</strong><small>已核实站点日</small></div>
      </div>
      {error && <div className={styles.readError} role="alert"><p>{error}{report && ' 已保留上次读取结果。'}</p><button className={styles.button} onClick={refresh} disabled={loading}>重新读取</button></div>}
      {report ? <EnquiryTrend report={report} start={start} end={end} /> : !error && <div className={styles.placeholder} role="status">正在读取询盘记录…</div>}
      {!siteId && !!report?.siteSummaries?.length && <SiteEnquirySummary summaries={report.siteSummaries} names={siteNames} onSite={selectSiteFromSummary} />}

      <section className={styles.panel} aria-labelledby="enquiry-records-title">
        <div className={styles.panelHead}>
          <div>
            <h2 id="enquiry-records-title">询盘记录</h2>
            <p>{report ? `${searchTerm ? `搜索「${searchTerm}」 · ` : ''}当前筛选共 ${countText(report.total)} 条已归档记录` : '查看网站表单和收到的邮件'}</p>
          </div>
          <label className={styles.filter}>核对状态
            <select value={status} onChange={event => { setStatus(event.target.value as Status | ''); setEditing(null); }}>
              <option value="">全部状态</option>
              {Object.entries(statuses).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
            </select>
          </label>
        </div>
        {report?.rows.length ? <div className={styles.tableScroll} tabIndex={0} aria-label="询盘记录列表">
          <table className={styles.table}>
            <thead><tr><th scope="col">日期 · 站点</th><th scope="col">来源</th><th scope="col">渠道与页面</th><th scope="col">状态</th><th scope="col">核对记录</th></tr></thead>
            <tbody>{report.rows.map(row => {
              const site = siteNames.get(row.siteId);
              const label = site?.domain ?? row.siteDomain;
              return <tr key={row.id}>
                <th scope="row"><time dateTime={row.occurredAt}>{row.localDate}</time><small title={label}>{label}</small></th>
                <td>{sources[row.source]}</td>
                <td>{channels[row.channel]}{row.pagePath && <small className={styles.path} title={row.pagePath}>{row.pagePath}</small>}</td>
                <td><span className={styles.badge} data-tone={row.status}>{statuses[row.status]}</span></td>
                <td>{editing?.id === row.id ? <form className={styles.rowForm} onSubmit={event => void archiveStatus(event, row)}>
                  <select aria-label={`调整 ${label} ${row.localDate} 询盘状态`} value={editing.next} onChange={event => setEditing({ id: row.id, next: event.target.value as Status })} disabled={Boolean(saving)}>
                    {Object.entries(statuses).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
                  </select>
                  <button className={styles.primary} type="submit" disabled={Boolean(saving) || editing.next === row.status}>{saving === row.id ? '保存中' : '保存'}</button>
                  <button className={styles.button} type="button" disabled={Boolean(saving)} onClick={() => setEditing(null)}>取消</button>
                </form> : <button className={styles.button} type="button" disabled={Boolean(saving) || loading} onClick={() => setEditing({ id: row.id, next: row.status })} aria-label={`核对 ${label} ${row.localDate} 的询盘`}>核对</button>}</td>
              </tr>;
            })}</tbody>
          </table>
        </div> : <div className={styles.empty}>
          <Inbox size={22} aria-hidden="true" />
          <p>{loading ? '正在读取记录…' : error ? '记录读取失败，可重新读取。' : '当前筛选暂无已归档记录。'}</p>
        </div>}
        {report && lastPage > 1 && <div className={styles.pagination}>
          <span>第 {report.page} / {lastPage} 页</span>
          <button className={styles.button} disabled={loading || report.page <= 1} onClick={() => setPageChoice({ scope: filterScope, page: report.page - 1 })}><ChevronLeft size={15} aria-hidden="true" />上一页</button>
          <button className={styles.button} disabled={loading || report.page >= lastPage} onClick={() => setPageChoice({ scope: filterScope, page: report.page + 1 })}>下一页<ChevronRight size={15} aria-hidden="true" /></button>
        </div>}
      </section>
      <EnquiryImport onDone={() => {
        setPageChoice({ scope: filterScope, page: 1 });
        refresh();
      }} toast={toast} />
    </div>
  );
}
