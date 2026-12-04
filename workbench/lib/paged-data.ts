export type DataFilters = Record<string, string | number | boolean | null | undefined>;
export interface DataPage<T extends {id:string}> {
  rows:T[];
  total:number;
  offset:number;
  nextOffset:number|null;
  revision:number;
  rowTotal?:number;
}
export type DataFetcher = typeof fetch;

export function buildPagedQuery(filters:Record<string,unknown>):string {
  const params = new URLSearchParams();
  for (const [key,value] of Object.entries(filters)) {
    if (value === undefined || value === null || value === '' || (key === 'city' && value === '全部城市')) continue;
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') params.set(key,String(value));
  }
  return params.toString();
}

const validCount = (value:unknown):value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export async function fetchDataPage<T extends {id:string}>(endpoint:string, filters:DataFilters, signal?:AbortSignal, fetcher:DataFetcher=fetch):Promise<DataPage<T>> {
  const query = buildPagedQuery(filters);
  const response = await fetcher(`${endpoint}${query ? `?${query}` : ''}`,{method:'GET',cache:'no-store',credentials:'same-origin',signal});
  let raw:unknown;
  try { raw = await response.json(); }
  catch { throw new Error('数据响应不是可读取的 JSON；请确认登录状态后重试。'); }
  const data=raw && typeof raw==='object' ? raw as Record<string,unknown> : null;
  if (!response.ok || data?.ok === false) throw new Error(typeof data?.error === 'string' ? data.error : `数据读取失败（HTTP ${response.status}）。`);
  if (!data || !Array.isArray(data.rows) || !validCount(data.total) || !validCount(data.offset) || !validCount(data.revision) ||
      !(data.nextOffset === null || (validCount(data.nextOffset) && data.nextOffset > data.offset && data.nextOffset <= data.total)) ||
      (data.rowTotal !== undefined && !validCount(data.rowTotal)) ||
      data.rows.some((row:unknown)=>!row || typeof row !== 'object' || typeof (row as {id?:unknown}).id !== 'string')) {
    throw new Error('数据响应结构不完整，未将读取失败视为空数据。');
  }
  return data as unknown as DataPage<T>;
}

export async function fetchAllDataPages<T extends {id:string}>(endpoint:string, filters:DataFilters, fetcher:DataFetcher=fetch, signal?:AbortSignal):Promise<DataPage<T>> {
  const rows:T[]=[];
  const ids=new Set<string>();
  let first:DataPage<T>|undefined;
  let offset=0;
  while (true) {
    const page=await fetchDataPage<T>(endpoint,{...filters,offset,limit:filters.limit ?? 50,...(first ? {revision:first.revision} : {})},signal,fetcher);
    if (!first) first=page;
    if (page.revision !== first.revision) throw new Error('导出期间数据版本已变化，请刷新后重新导出。');
    if (page.total !== first.total || page.rowTotal !== first.rowTotal || page.offset !== offset) throw new Error('导出数据数量或分页位置发生变化，已停止导出。');
    for (const row of page.rows) {
      if (ids.has(row.id)) throw new Error('分页包含重复记录，已停止导出。');
      ids.add(row.id); rows.push(row);
    }
    if (rows.length > first.total || (page.nextOffset !== null && (!page.rows.length || page.nextOffset !== offset+page.rows.length))) {
      throw new Error('分页数据数量不完整，已停止导出。');
    }
    if (page.nextOffset === null) {
      if (rows.length !== first.total) throw new Error('导出记录数量与查询总数不符，未生成不完整文件。');
      return {...first,rows,offset:0,nextOffset:null};
    }
    offset=page.nextOffset;
  }
}

export function listPhase(state:{loading:boolean;error:string;count:number}):'loading'|'error'|'empty'|'ready' {
  if (state.loading) return 'loading';
  if (state.error) return 'error';
  return state.count ? 'ready' : 'empty';
}

export function parseArchiveRows(record:{rawJson:string;rowCount:number}):unknown[] {
  let rows:unknown;
  try { rows=JSON.parse(record.rawJson); } catch { throw new Error('原始行不是有效 JSON。'); }
  if (!Array.isArray(rows)) throw new Error('原始行必须为 JSON 数组。');
  if (rows.length !== record.rowCount) throw new Error('原始行数量与来源记录不符。');
  return rows;
}

export function safeEvidenceUrl(value:string):string|undefined {
  try {
    const url=new URL(value);
    if (!['https:','http:'].includes(url.protocol) || url.username || url.password) return undefined;
    return url.href;
  } catch { return undefined; }
}
