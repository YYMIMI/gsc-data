'use client';

import {useEffect,useMemo,useState} from 'react';
import {Download,FileSpreadsheet,RefreshCw} from 'lucide-react';
import type {AppActions,AppState,Metric} from '@/lib/types';
import {downloadText} from '@/lib/codex-export';

export const METRIC_GRAIN_NAMES:Record<Metric['grain'],string>={site:'站点汇总',page:'Page 汇总',query:'Query 汇总（未配对 Page）',query_page:'Query × Page'};
export type MetricFilters={city?:string;siteId?:string;source?:string;grain?:string;role?:string;search?:string};
export type MetricPage={records:Metric[];total:number;revision:number};
type Fetcher=(input:string,init?:RequestInit)=>Promise<Response>;

export function metricRecordParams(filters:MetricFilters,page=1,limit=50){
  const params=new URLSearchParams({page:String(page),limit:String(limit)});
  for(const [key,value]of Object.entries(filters))if(value&&!(key==='city'&&['全部城市','全部','all'].includes(value))&&!(key==='source'&&value==='全部来源'))params.set(key,value);
  return params;
}

export function filterMetricRecords(state:AppState,filters:MetricFilters){
  const sites=new Map(state.sites.map(site=>[site.id,site]));
  const search=(filters.search||'').trim().toLowerCase();
  return state.metrics.filter(metric=>{
    const site=sites.get(metric.siteId);
    return (!filters.city||['全部城市','全部','all'].includes(filters.city)||site?.city===filters.city)
      &&(!filters.siteId||metric.siteId===filters.siteId)
      &&(!filters.source||filters.source==='全部来源'||metric.source===filters.source)
      &&(!filters.grain||metric.grain===filters.grain)
      &&(!filters.role||(metric.aggregationRole||'primary')===filters.role)
      &&(!search||[metric.query,metric.page,site?.domain,metric.sourceNote,metric.id].join(' ').toLowerCase().includes(search));
  }).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
}

export async function readMetricPageResponse(response:Response):Promise<MetricPage>{
  let raw:unknown;
  try{raw=await response.json();}catch{throw new Error('指标接口未返回可读取的数据；请检查登录状态后重试。');}
  if(!raw||typeof raw!=='object')throw new Error('指标记录返回格式无效。');
  const data=raw as Record<string,unknown>;
  if(!response.ok)throw new Error(typeof data.error==='string'?data.error:'读取指标记录失败。');
  if(!Array.isArray(data.records)||!Number.isInteger(data.total)||Number(data.total)<0||!Number.isInteger(data.revision)
    ||data.records.some(row=>!row||typeof row!=='object'||typeof row.id!=='string'))throw new Error('指标记录返回格式无效。');
  return {records:data.records as Metric[],total:data.total as number,revision:data.revision as number};
}

export async function fetchMetricPage(filters:MetricFilters,page=1,limit=50,fetcher:Fetcher=fetch,signal?:AbortSignal){
  return readMetricPageResponse(await fetcher(`/api/metric-records?${metricRecordParams(filters,page,limit)}`,{method:'GET',cache:'no-store',signal}));
}

export async function collectMetricRecords(filters:MetricFilters,fetcher:Fetcher=fetch,pageSize=1000):Promise<MetricPage>{
  const records:Metric[]=[],ids=new Set<string>();let total:number|undefined,revision:number|undefined;
  for(let page=1;total===undefined||records.length<total;page++){
    const next=await fetchMetricPage(filters,page,pageSize,fetcher);
    if(revision!==undefined&&next.revision!==revision)throw new Error('导出期间数据版本发生变化，请重新导出。');
    if(total!==undefined&&next.total!==total)throw new Error('导出期间记录总数发生变化，请重新导出。');
    total=next.total;revision=next.revision;
    if(next.records.length>pageSize||(!next.records.length&&records.length<total))throw new Error('导出分页不完整，请重试。');
    for(const row of next.records){if(ids.has(row.id))throw new Error('导出分页包含重复记录，请重试。');ids.add(row.id);records.push(row);}
    if(records.length>total)throw new Error('导出条数与库存不一致，请重试。');
  }
  return {records,total:total??0,revision:revision??0};
}

const exportFields:[keyof Metric|string,string][]=[
  ['id','记录 ID'],['siteId','站点 ID'],['domain','域名'],['source','来源'],['grain','数据粒度'],['dateStart','开始日期'],['dateEnd','结束日期'],['query','Query'],['page','Page'],['clicks','点击'],['impressions','展示'],['position','排名'],['conversions','GA4 转化'],['forms','表单线索'],['calls','电话线索'],['sessions','GA4 会话'],['activeUsers','GA4 活跃用户'],['views','GA4 浏览量'],['keyEvents','GA4 关键事件'],['device','设备'],['country','国家'],['searchType','搜索类型'],['channel','渠道'],['evidence','证据链接'],['property','GSC / GA4 原始资源'],['dateTimezone','数据日期时区'],['observedAt','原始观测时间'],['sourceNote','原始来源说明'],['coverageVerified','日覆盖已核实'],['aggregationRole','汇总角色'],['snapshotId','来源快照 ID'],['referenceReason','参照原因'],['sourceStatus','原始状态'],['sourceColumn','原始列组'],['exactHosts','精确主机'],['dataState','数据完成状态'],['searchAppearance','搜索外观'],['importedAt','导入时间'],['batchId','导入批次 ID'],
];
function csvCell(value:unknown){let text=value===null||value===undefined?'':typeof value==='object'?JSON.stringify(value):String(value);if(/^\s*[=+\-@]/.test(text)||/^[\t\r]/.test(text))text="'"+text;return `"${text.replace(/"/g,'""')}"`;}
export function metricRecordsCSV(records:Metric[],state:Pick<AppState,'sites'>){
  const known=new Set(exportFields.map(([key])=>key));
  const extras=[...new Set(records.flatMap(record=>Object.keys(record)))].filter(key=>!known.has(key)).sort();
  const columns=[...exportFields,...extras.map(key=>[key,key] as [string,string])];
  const domains=new Map(state.sites.map(site=>[site.id,site.domain]));
  return '\uFEFF'+[columns.map(([,label])=>csvCell(label)).join(','),...records.map(record=>columns.map(([key])=>csvCell(key==='domain'?domains.get(record.siteId):(record as unknown as Record<string,unknown>)[key])).join(','))].join('\r\n');
}

export function MetricRecordsFeedback({status,error,onRetry,emptyText}:{status:'loading'|'error'|'empty';error?:string;onRetry?:()=>void;emptyText?:string}){
  if(status==='loading')return <div className="empty-state" role="status" style={{padding:'30px 24px'}}><RefreshCw size={22} className="spin"/><h3>正在读取原始记录…</h3><p>读取完成前不判断数据是否缺失。</p></div>;
  if(status==='error')return <div className="notice notice-error" role="alert" style={{margin:20}}><div><strong>原始记录暂时读取失败</strong><p>{error||'请稍后重试。'} 这不表示记录为 0 或尚未导入。</p>{onRetry&&<button className="btn btn-secondary btn-small" onClick={onRetry}>重试读取</button>}</div></div>;
  return <div className="empty-state" style={{padding:'30px 24px'}}><FileSpreadsheet size={25}/><h3>当前筛选确有 0 条记录</h3><p>{emptyText||'调整城市、站点、粒度或搜索条件。独立 Query 与 Page 不会自动组成联合关系。'}</p></div>;
}

export function MetricProvenance({metric}:{metric:Metric}){
  return <details style={{fontSize:14,marginTop:7,maxWidth:330,whiteSpace:'normal'}}><summary style={{cursor:'pointer'}}>来源与完整原始字段</summary><div className="stack muted" style={{gap:5,marginTop:7,overflowWrap:'anywhere'}}>
    {metric.property&&<div>{metric.source} 资源：{metric.property}</div>}
    <div>原始观测：{metric.observedAt||'未提供'}<br/>导入时间：{metric.importedAt||'未提供'}<br/>批次：{metric.batchId||'未提供'}<br/>快照：{metric.snapshotId||'未提供'}</div>
    {metric.coverageVerified!==undefined&&<div>日期覆盖：{metric.coverageVerified?'来源日期覆盖已核对；不等于数据已最终完成':'未核实区间内逐日覆盖'}</div>}
    {metric.referenceReason&&<div>参照原因：{metric.referenceReason}</div>}
    {metric.sourceNote&&<div style={{whiteSpace:'pre-wrap'}}>{metric.sourceNote}</div>}
    <pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',fontSize:14,maxHeight:360,overflowY:'auto'}}>{JSON.stringify(metric,null,2)}</pre>
    <button type="button" className="btn btn-secondary btn-small" onClick={()=>downloadText(`指标原始记录_${metric.id}.json`,JSON.stringify(metric,null,2),'application/json;charset=utf-8')}>下载原始 JSON</button>
  </div></details>;
}

type MetricRecordsProps=Pick<AppActions,'state'|'city'|'search'|'toast'>&{
  fixedSource?:Metric['source'];fixedGrain?:Metric['grain'];initialSiteId?:string;
  initialFilters?:Pick<MetricFilters,'source'|'grain'|'role'>;
  selectedSiteId?:string;onSiteIdChange?:(siteId:string)=>void;
  title?:string;emptyText?:string;onEdit?:(metric:Metric)=>void;onDelete?:(id:string)=>Promise<boolean>;
};
type RemoteState={key:string;status:'success'|'error';data:MetricPage|null;error:string};

export default function MetricRecordsView({state,city,search,toast,fixedSource,fixedGrain,initialSiteId='',initialFilters,selectedSiteId,onSiteIdChange,title='数据记录',emptyText,onEdit,onDelete}:MetricRecordsProps){
  const [source,setSource]=useState(initialFilters?.source||''),[grain,setGrain]=useState(initialFilters?.grain||''),[role,setRole]=useState(initialFilters?.role||''),[siteChoice,setSiteChoice]=useState({initialSiteId,city,id:initialSiteId}),[retry,setRetry]=useState(0);
  const [remote,setRemote]=useState<RemoteState|null>(null),[busy,setBusy]=useState(false),[deletion,setDeletion]=useState({key:'',id:''}),[pagination,setPagination]=useState({key:'',page:1});
  const chosenSiteId=selectedSiteId??(siteChoice.initialSiteId===initialSiteId&&siteChoice.city===city?siteChoice.id:initialSiteId);
  const siteId=chosenSiteId&&(city==='全部城市'||state.sites.find(site=>site.id===chosenSiteId)?.city===city)?chosenSiteId:'';
  const filters:MetricFilters=useMemo(()=>({city,siteId,source:fixedSource||source,grain:fixedGrain||grain,role,search}),[city,siteId,fixedSource,source,fixedGrain,grain,role,search]);
  const filterKey=metricRecordParams(filters,1,50).toString();
  const page=pagination.key===filterKey?pagination.page:1;
  const deleteId=deletion.key===filterKey?deletion.id:'';
  const setPage=(value:number)=>setPagination({key:filterKey,page:value});
  const setDeleteId=(value:string)=>setDeletion({key:filterKey,id:value});
  const setSiteId=(value:string)=>{if(onSiteIdChange)onSiteIdChange(value);else setSiteChoice({initialSiteId,city,id:value});};
  const requestParams=metricRecordParams(filters,page,50).toString();
  const requestKey=`${state.revision}:${requestParams}:${retry}`;
  const partial=Boolean(state.stateIsPartial);
  useEffect(()=>{
    if(!partial)return;
    const controller=new AbortController();
    fetch(`/api/metric-records?${requestParams}`,{method:'GET',cache:'no-store',signal:controller.signal})
      .then(readMetricPageResponse).then(data=>{
        if(controller.signal.aborted)return;
        const lastPage=Math.max(1,Math.ceil(data.total/50));
        if(page>lastPage){setPagination({key:filterKey,page:lastPage});return;}
        if(data.records.length>50||(!data.records.length&&data.total>0))throw new Error('原始记录分页返回不完整，请重试读取。');
        setRemote({key:requestKey,status:'success',data,error:''});
      }).catch(error=>{if(!controller.signal.aborted)setRemote({key:requestKey,status:'error',data:null,error:error instanceof Error?error.message:'读取记录失败。'});});
    return()=>controller.abort();
  },[partial,requestKey,requestParams,page,filterKey]);
  const localRecords=useMemo(()=>partial?[]:filterMetricRecords(state,filters),[partial,state,filters]);
  const current=remote?.key===requestKey?remote:null;
  const loading=partial&&!current;
  const failed=partial&&current?.status==='error';
  const total=partial?current?.data?.total??null:localRecords.length;
  const pages=total===null?1:Math.max(1,Math.ceil(total/50));
  const activePage=partial?page:Math.min(page,pages);
  const shown=partial?current?.data?.records||[]:localRecords.slice((activePage-1)*50,activePage*50);
  const revision=partial?current?.data?.revision:state.revision;
  const canExport=!loading&&!failed&&total!==null&&total>0&&!busy;
  async function exportRecords(){
    if(!canExport)return;
    setBusy(true);
    try{
      const result=partial?await collectMetricRecords(filters):{records:localRecords,total:localRecords.length,revision:state.revision};
      downloadText(`指标记录_${new Date().toISOString().slice(0,10)}.csv`,metricRecordsCSV(result.records,state),'text/csv;charset=utf-8');
      toast(`已导出当前筛选的 ${result.total.toLocaleString('zh-CN')} 条指标；数据版本 r${result.revision}`);
    }catch(error){toast(error instanceof Error?error.message:'导出失败。',true);}finally{setBusy(false);}
  }
  async function deleteRecord(id:string){
    if(!onDelete)return;setBusy(true);
    try{if(await onDelete(id)){setDeleteId('');setRetry(value=>value+1);}}finally{setBusy(false);}
  }
  const hasActions=Boolean(onEdit||onDelete);
  return <section className="panel" aria-busy={loading}>
    <div className="panel-head" style={{flexWrap:'wrap',gap:12}}><div><h3>{title} <span className="muted" style={{fontWeight:400,fontSize:14}}>／ {total===null?'待读取':`${total.toLocaleString('zh-CN')} 条`}</span></h3><p className="muted" style={{fontSize:14,margin:'6px 0 0'}}>{partial?`服务端分页 · 全工作区已保存 ${state.metricTotal?.toLocaleString('zh-CN')??'待核对'} 条指标`:'按来源逐条读取原始指标'}；记录条数不是去重查询数或页面总数。历史参照不与主汇总相加。</p>{revision!==undefined&&<p className="muted" style={{fontSize:14,marginTop:5}}>当前记录数据版本 r{revision}{revision!==state.revision?' · 已比工作区摘要更新，可刷新数据核对':''}</p>}</div><div className="toolbar" style={{flexWrap:'wrap'}}>
      {fixedSource?<span className="badge badge-neutral">{fixedSource}</span>:<select aria-label="筛选数据记录来源" value={source} onChange={event=>{setSource(event.target.value);setPage(1);}}><option value="">全部来源</option><option>GSC</option><option>GA4</option></select>}
      <select aria-label="筛选记录站点" value={siteId} onChange={event=>setSiteId(event.target.value)}><option value="">全部站点</option>{state.sites.filter(site=>city==='全部城市'||site.city===city).map(site=><option key={site.id} value={site.id}>{site.code} · {site.domain||'域名待补录'}</option>)}</select>
      {fixedGrain?<span className="badge badge-neutral">{METRIC_GRAIN_NAMES[fixedGrain]}</span>:<select aria-label="筛选记录粒度" value={grain} onChange={event=>{setGrain(event.target.value);setPage(1);}}><option value="">全部粒度</option>{Object.entries(METRIC_GRAIN_NAMES).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>}
      <select aria-label="筛选汇总角色" value={role} onChange={event=>{setRole(event.target.value);setPage(1);}}><option value="">全部角色</option><option value="primary">主汇总</option><option value="reference">历史参照</option></select>
      <button className="btn btn-secondary btn-small" disabled={loading||busy} onClick={()=>setRetry(value=>value+1)}><RefreshCw size={14}/>刷新记录</button>
      <button className="btn btn-secondary btn-small" disabled={!canExport} onClick={()=>void exportRecords()}><Download size={14}/>{busy?'处理中…':'导出筛选记录'}</button>
    </div></div>
    {loading?<MetricRecordsFeedback status="loading"/>:failed?<MetricRecordsFeedback status="error" error={current?.error} onRetry={()=>setRetry(value=>value+1)}/>:total===0?<MetricRecordsFeedback status="empty" emptyText={emptyText}/>:<>
      <div className="table-wrap" role="region" aria-label="原始指标记录表" tabIndex={0}><table className="data-table"><thead><tr><th scope="col">站点 / 来源</th><th scope="col">日期范围</th><th scope="col">数据粒度</th><th scope="col">Query / Page</th><th scope="col">点击</th><th scope="col">展示</th><th scope="col">排名</th><th scope="col">CTR</th><th scope="col">会话</th><th scope="col">活跃用户（原始区间）</th><th scope="col">浏览量</th><th scope="col">GA4 关键事件</th><th scope="col">GA4 转化</th><th scope="col">表单线索</th><th scope="col">电话线索</th><th scope="col">来源详情</th>{hasActions&&<th scope="col">操作</th>}</tr></thead><tbody>{shown.map(metric=>{
        const site=state.sites.find(site=>site.id===metric.siteId);
        const val=(value:number|null|undefined)=>value===null||value===undefined?<span className="muted">—</span>:value.toLocaleString('zh-CN',{maximumFractionDigits:3});
        return <tr key={metric.id}><td style={{minWidth:150,maxWidth:240}}><strong style={{fontSize:14}}>{site?.code||'未匹配站点'} · {metric.source}</strong><div className="mono muted" style={{fontSize:14,marginTop:4,whiteSpace:'normal',overflowWrap:'anywhere'}}>{site?.domain||'域名待补录'}</div></td>
          <td style={{fontSize:14,whiteSpace:'nowrap'}}>{metric.dateStart}<br/><span className="muted">至 {metric.dateEnd}</span>{metric.dateTimezone&&<div className="muted" style={{marginTop:5}}>原始日期：{metric.dateTimezone}</div>}</td>
          <td style={{fontSize:14}}>{METRIC_GRAIN_NAMES[metric.grain]}<div className={`badge ${metric.aggregationRole==='reference'?'badge-neutral':'badge-green'}`} style={{display:'block',marginTop:6}}>{metric.aggregationRole==='reference'?'历史参照':'主汇总'}</div></td>
          <td style={{minWidth:170,maxWidth:300,fontSize:14,whiteSpace:'normal',overflowWrap:'anywhere'}}>{metric.query&&<div style={{marginBottom:4}}><span className="muted">Query：</span>{metric.query}</div>}{metric.page?<div className="mono"><span className="muted">Page：</span>{metric.page}</div>:<span className="muted">{metric.grain==='query'?'尚未取得 Page 配对':'站点汇总'}</span>}{metric.grain==='page'&&<div className="muted">独立 Page 表；未推断 Query</div>}{(metric.device||metric.country||metric.searchType||metric.channel)&&<div className="muted" style={{fontSize:14,marginTop:5}}>{[metric.device&&`设备：${metric.device}`,metric.country&&`国家：${metric.country}`,metric.searchType&&`搜索：${metric.searchType}`,metric.channel&&`渠道：${metric.channel}`].filter(Boolean).join(' · ')}</div>}</td>
          <td>{val(metric.clicks)}</td><td>{val(metric.impressions)}</td><td>{val(metric.position)}</td><td>{typeof metric.clicks==='number'&&typeof metric.impressions==='number'&&metric.impressions>0?`${(metric.clicks/metric.impressions*100).toFixed(2)}%`:'—'}</td><td>{val(metric.sessions)}</td><td>{val(metric.activeUsers)}</td><td>{val(metric.views)}</td><td>{val(metric.keyEvents)}</td><td>{val(metric.conversions)}</td><td>{val(metric.forms)}</td><td>{val(metric.calls)}</td>
          <td style={{minWidth:170}}>{/^https?:\/\//i.test(metric.evidence)?<a href={metric.evidence} target="_blank" rel="noopener noreferrer">查看原始证据 ↗</a>:<span className="muted">未附证据链接</span>}<MetricProvenance metric={metric}/></td>
          {hasActions&&<td style={{minWidth:140}}>{deleteId===metric.id?<div className="stack" style={{gap:7}}><span style={{fontSize:14}}>确认删除这条指标？</span><div className="toolbar" style={{gap:5}}><button className="btn btn-secondary btn-small" disabled={busy} onClick={()=>setDeleteId('')}>取消</button><button className="btn btn-small" disabled={busy} onClick={()=>void deleteRecord(metric.id)}>确认删除</button></div></div>:<div className="toolbar" style={{gap:4}}>{onEdit&&<button className="btn btn-ghost btn-small" onClick={()=>onEdit({...metric})}>编辑</button>}{onDelete&&<button className="btn btn-ghost btn-small" onClick={()=>setDeleteId(metric.id)}>删除</button>}</div>}</td>}
        </tr>;
      })}</tbody></table></div>
      <div className="panel-body toolbar" style={{justifyContent:'space-between',flexWrap:'wrap'}}><span className="muted" style={{fontSize:14}}>第 {(activePage-1)*50+1}–{Math.min(activePage*50,total??0)} 条，共 {total?.toLocaleString('zh-CN')} 条</span><div className="toolbar"><button className="btn btn-secondary btn-small" disabled={activePage<=1||busy} onClick={()=>setPage(activePage-1)}>上一页</button><label className="muted" style={{fontSize:14}}>页码 <input aria-label="指标记录页码" type="number" min={1} max={pages} value={activePage} style={{width:72}} onChange={event=>{const value=Number(event.target.value);if(Number.isInteger(value)&&value>=1&&value<=pages)setPage(value);}}/> / {pages}</label><button className="btn btn-secondary btn-small" disabled={activePage>=pages||busy} onClick={()=>setPage(activePage+1)}>下一页</button></div></div>
    </>}
  </section>;
}
