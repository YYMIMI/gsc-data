'use client';

import { useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { addDays } from '@/lib/analytics';
import { downloadText } from '@/lib/codex-export';
import { historyDayNumber, historyMetrics, type HistoryMetric, type HistorySeries, type HistorySource } from '@/lib/performance-history';
import { today, type AppActions } from '@/lib/types';

const labels: Record<HistoryMetric, string> = {
  clicks: '搜索点击',
  impressions: '搜索展示',
  sessions: '会话',
  views: '浏览量',
  keyEvents: '关键事件',
};

type ReadResult = {key: string; series: HistorySeries[]; error?: string};
const format = (value: number) => value.toLocaleString('zh-CN', {maximumFractionDigits: 2});
function csvCell(value: unknown) {
  const text = String(value ?? '');
  const escaped = /^\s*[=+@-]|^[\t\r]/.test(text) ? "'" + text : text;
  return '"' + escaped.replace(/"/g, '""') + '"';
}

export default function PerformanceHistory({state, city, search}: AppActions) {
  const [siteChoice, setSiteChoice] = useState('');
  const [source, setSource] = useState<HistorySource>('GSC');
  const [metric, setMetric] = useState<HistoryMetric>('clicks');
  const [days, setDays] = useState(90);
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [scopeIndex, setScopeIndex] = useState(0);
  const [retry, setRetry] = useState(0);
  const [read, setRead] = useState<ReadResult | null>(null);

  const needle = search.trim().toLowerCase();
  const sites = state.sites.filter(site => (!city || city === '全部城市' || site.city === city) &&
    (!needle || `${site.code} ${site.domain}`.toLowerCase().includes(needle)));
  const site = sites.find(item => item.id === siteChoice) ?? sites[0];
  const siteId = site?.id ?? '';
  const latest = useMemo(() => state.metrics.reduce((date, row) =>
    row.siteId === siteId && row.source === source && row.grain === 'site' && row.dateStart === row.dateEnd &&
      row.dateEnd > date && Number.isFinite(historyDayNumber(row.dateEnd)) ? row.dateEnd : date, ''),
  [siteId, source, state.metrics]);
  const end = customEnd || latest || addDays(today(), -1);
  const start = customStart || addDays(end, 1 - days);
  const span = historyDayNumber(end) - historyDayNumber(start) + 1;
  const dateValid = span >= 1 && span <= 366;
  const request = new URLSearchParams({siteId, source, start, end}).toString();
  const requestKey = `${request}&revision=${state.revision}&retry=${retry}`;

  useEffect(() => {
    if (!siteId || !dateValid) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/performance-history?${request}`, {signal: controller.signal});
        const body = await response.json() as {series?: HistorySeries[]; error?: string};
        if (!response.ok || !body.series) throw new Error(body.error || '读取趋势失败。');
        if (!controller.signal.aborted) setRead({key: requestKey, series: body.series});
      } catch (error) {
        if (!controller.signal.aborted) setRead({key: requestKey, series: [], error: error instanceof Error ? error.message : '读取趋势失败。'});
      }
    }
    void load();
    return () => controller.abort();
  }, [request, requestKey, siteId, dateValid]);

  const result = read?.key === requestKey ? read : null;
  const selected = result?.series[scopeIndex] ?? result?.series[0];
  const observations = new Map(selected?.days.map(day => [day.date, day]));
  const points = dateValid && selected ? Array.from({length:span}, (_, index) => {
    const date = addDays(start, index);
    const day = observations.get(date);
    return {date, value: day?.values[metric] ?? null, role: day?.role ?? 'missing'};
  }) : [];
  const measured = points.filter(point => point.value !== null);
  const historical = measured.filter(point => point.role === 'reference').length;

  function exportTrend() {
    if (!site || !selected || !measured.length) return;
    const rows = [
      ['站点','来源','日期','时区','资源','口径','指标','数值','记录状态'],
      ...points.map(point => [site.domain || site.code,source,point.date,selected.timezone,
        selected.property,selected.scope,labels[metric],point.value ?? '',
        {primary:'逐日记录',reference:'历史逐日参照',conflict:'同日来源冲突',missing:'无同口径记录'}[point.role]]),
    ];
    downloadText(`站点趋势_${site.code}_${source}_${start}_${end}.csv`, '\ufeff' + rows.map(row => row.map(csvCell).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
  }

  return <section className="panel history-panel" aria-labelledby="history-title">
    <div className="panel-head">
      <div><h2 id="history-title" className="section-title">历史趋势</h2><p className="section-subtitle">按站点回看已保存的逐日指标。空缺日期在曲线上断开。</p></div>
      <button type="button" className="btn btn-secondary" disabled={!measured.length} onClick={exportTrend}><Download size={16}/>下载趋势 CSV</button>
    </div>
    <div className="panel-body stack">
      <div className="history-fields">
        <label className="field">站点<select value={siteId} onChange={event => {setSiteChoice(event.target.value);setScopeIndex(0);}}>
          {!sites.length && <option value="">没有匹配站点</option>}
          {sites.map(item => <option key={item.id} value={item.id}>{item.code} · {item.domain}</option>)}
        </select></label>
        <label className="field">来源<select value={source} onChange={event => {
          const next = event.target.value as HistorySource;
          setSource(next);setMetric(historyMetrics[next][0]);setScopeIndex(0);
        }}><option value="GSC">Google Search Console</option><option value="GA4">Google Analytics 4</option></select></label>
        <label className="field">指标<select value={metric} onChange={event => setMetric(event.target.value as HistoryMetric)}>
          {historyMetrics[source].map(key => <option value={key} key={key}>{labels[key]}</option>)}
        </select></label>
      </div>
      <div className="history-fields">
        <div className="toolbar" aria-label="历史日期范围">
          {[30,90,365].map(length => <button key={length} type="button" className={`btn btn-secondary btn-small ${days === length && !customStart ? 'selected' : ''}`} aria-pressed={days === length && !customStart}
            onClick={() => {setDays(length);setCustomStart('');setCustomEnd('');setScopeIndex(0);}}>最近 {length} 天</button>)}
        </div>
        <label className="field">起始日期<input type="date" value={start} onChange={event => {setCustomStart(event.target.value);setScopeIndex(0);}} /></label>
        <label className="field">结束日期<input type="date" value={end} onChange={event => {setCustomEnd(event.target.value);setScopeIndex(0);}} /></label>
      </div>
      {result && result.series.length > 1 && <label className="field">统计口径<select value={result.series[scopeIndex] ? scopeIndex : 0}
        onChange={event => setScopeIndex(Number(event.target.value))}>
        {result.series.map((item, index) => <option key={index} value={index}>{item.property} · {item.timezone} · {item.scope}</option>)}
      </select></label>}
      {!dateValid ? <div className="notice notice-amber" role="status">请选择 1–366 天的有效日期范围。</div>
        : !site ? <p role="status">没有符合当前城市或搜索条件的站点。</p>
        : !result ? <p role="status">正在读取历史趋势…</p>
        : result.error ? <div className="notice notice-error" role="alert"><span>{result.error}</span><button className="btn btn-secondary btn-small" onClick={() => setRetry(value => value + 1)}>重试</button></div>
        : !selected || !measured.length ? <div className="empty-state history-empty"><h3>当前期间没有同口径的逐日记录</h3><p>可以选择其他日期、指标或站点。</p></div>
        : <>
          <dl className="history-meta">
            <div><dt>{labels[metric]}有值</dt><dd>{measured.length}／{span} 天</dd></div>
            <div><dt>历史参照</dt><dd>{historical} 天</dd></div>
            <div><dt>统计时区</dt><dd>{selected.timezone}</dd></div>
          </dl>
          <p className="history-scope">{selected.property} · {selected.scope}</p>
          <div className="history-chart" role="img" aria-label={`${site.domain} ${start} 至 ${end} ${labels[metric]}，${measured.length} 天有数据。可在下方查看逐日数值。`}>
            <ResponsiveContainer width="100%" height="100%" minWidth={1}>
              <LineChart data={points} margin={{left: 0, right: 16, top: 14, bottom: 0}}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="date" tickFormatter={(date: string) => date.slice(5)} minTickGap={28} tickLine={false} tick={{fontSize:14}} />
                <YAxis allowDecimals={metric === 'keyEvents'} tickLine={false} tick={{fontSize:14}} width={62} />
                <Tooltip formatter={value => typeof value === 'number' ? format(value) : '无记录'} />
                <Line name={labels[metric]} dataKey="value" stroke="var(--accent)" strokeWidth={2.5} connectNulls={false}
                  dot={{r:measured.length <= 15 ? 3 : 1.8, strokeWidth:0}} activeDot={{r:4}} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <details className="history-values"><summary>查看逐日数值</summary>
            <div className="table-wrap" tabIndex={0} role="region" aria-label="历史趋势逐日数值"><table className="data-table"><thead><tr><th scope="col">统计日期</th><th scope="col">{labels[metric]}</th><th scope="col">来源状态</th></tr></thead>
              <tbody>{points.filter(point => point.value !== null || point.role === 'conflict').toReversed().map(point => <tr key={point.date}>
                <td>{point.date}</td><td>{point.value === null ? '—' : format(point.value)}</td>
                <td>{point.role === 'reference' ? '历史逐日参照' : point.role === 'conflict' ? '同日来源冲突' : '逐日记录'}</td>
              </tr>)}</tbody></table></div>
          </details>
        </>}
    </div>
  </section>;
}
