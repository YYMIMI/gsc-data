'use client';
import {useEffect,useRef,useState} from 'react';
import {Archive,Download,ExternalLink,Info,RefreshCw} from 'lucide-react';
import {ARCHIVE_CATEGORIES,type AppState,type ArchiveRecord} from '../lib/types';
import {downloadText} from '../lib/codex-export';
import {fetchAllDataPages,listPhase,parseArchiveRows,safeEvidenceUrl} from '../lib/paged-data';
import {usePagedData} from './usePagedData';

const number=(value:number)=>value.toLocaleString('zh-CN');
export function activeArchiveSource(selected:string,available:string[]){return available.includes(selected)?selected:'';}
export function ArchiveSourceCard({row,siteLabel}:{row:ArchiveRecord;siteLabel:string}) {
  const [rawPage,setRawPage]=useState(0);
  let raw:unknown[]=[];let rawError='';
  try {raw=parseArchiveRows(row);}catch(error){rawError=error instanceof Error?error.message:'原始行读取失败';}
  const evidence=safeEvidenceUrl(row.evidence);
  return <article className="panel" style={{padding:20,fontSize:16}}>
    <div className="panel-head" style={{padding:0,alignItems:'flex-start'}}><div><span className="badge badge-neutral">{row.category}</span><h3 style={{margin:'8px 0',fontSize:17}}>{row.title}</h3><div className="muted" style={{fontSize:14}}>{siteLabel} · 原始行数 {number(row.rowCount)} · 来源行号范围 {row.sourceRowStart}–{row.sourceRowEnd}</div></div><button className="btn btn-secondary" onClick={()=>downloadText(`来源档案-${row.id}.json`,JSON.stringify({archive:row,originalRows:raw},null,2),'application/json;charset=utf-8')}><Download size={15}/>导出此块</button></div>
    <p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{row.summary||'来源说明未提供'}</p>
    <div style={{display:'grid',gap:6,fontSize:14,overflowWrap:'anywhere'}}><div>来源文件：{row.sourceFile}</div><div>原始成员：{row.sourceMember}</div><div>原始观测：{row.observedAt||'未提供，不用导入时间替代'}</div><div>来源状态：{row.sourceStatus||'未注明'}</div><div>来源 SHA-256：<span className="mono">{row.sourceFileSha256}</span></div>{evidence?<a href={evidence} target="_blank" rel="noopener noreferrer">打开原始证据 <ExternalLink size={13}/></a>:<span className="muted">未提供有效证据链接</span>}</div>
    <details style={{marginTop:14}}><summary style={{cursor:'pointer',fontSize:15}}>查看原始行与嵌套字段</summary>{rawError?<p role="alert">{rawError}</p>:<><p className="muted" style={{fontSize:14}}>sourceRow 保留原始行号；原始字段名、空值、零值及状态均原样保存。不同图或快照可能重复覆盖同一 URL。</p><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',fontSize:14,lineHeight:1.6,maxHeight:420,overflow:'auto',padding:14,background:'var(--bg-soft, #f2eadf)',borderRadius:10}}>{JSON.stringify(raw.slice(rawPage*25,(rawPage+1)*25),null,2)}</pre>{raw.length>25&&<div className="toolbar"><button className="btn btn-secondary" disabled={rawPage===0} onClick={()=>setRawPage(page=>page-1)}>前 25 行</button><span>{rawPage*25+1}–{Math.min((rawPage+1)*25,raw.length)} / {raw.length}</span><button className="btn btn-secondary" disabled={(rawPage+1)*25>=raw.length} onClick={()=>setRawPage(page=>page+1)}>后 25 行</button></div>}</>}</details>
  </article>;
}

export default function SourceArchivesView({state,city,search,siteId:initialSiteId=''}:{state:AppState;city:string;search:string;siteId?:string}) {
  const [siteChoice,setSiteChoice]=useState({initialSiteId,city,id:initialSiteId}),[category,setCategory]=useState(''),[sourceChoice,setSource]=useState('');
  const chosenSiteId=siteChoice.initialSiteId===initialSiteId&&siteChoice.city===city?siteChoice.id:initialSiteId;
  const siteId=chosenSiteId&&(city==='全部城市'||state.sites.find(site=>site.id===chosenSiteId)?.city===city)?chosenSiteId:'';
  const setSiteId=(id:string)=>setSiteChoice({initialSiteId,city,id});
  const [exporting,setExporting]=useState(false),[exportError,setExportError]=useState('');
  const exportController=useRef<AbortController|null>(null);
  useEffect(()=>()=>exportController.current?.abort(),[]);
  const siteMap=new Map(state.sites.map(site=>[site.id,site]));
  const sites=state.sites.filter(site=>city==='全部城市'||site.city===city);
  const inventory=(state.archiveInventory||[]).filter(item=>(city==='全部城市'||siteMap.get(item.siteId)?.city===city)&&(!siteId||item.siteId===siteId));
  const sources=[...new Set(inventory.map(item=>item.sourceFile))].sort();
  const source=activeArchiveSource(sourceChoice,sources);
  const filters={city,siteId,category,source,search};
  const page=usePagedData<ArchiveRecord>('/api/archive-records',filters,10,state.revision);
  const phase=listPhase({...page,count:page.data?.rows.length||0});
  async function exportAll(){
    if(!page.data||exporting)return;
    const controller=new AbortController();exportController.current=controller;setExporting(true);setExportError('');
    try {
      const result=await fetchAllDataPages<ArchiveRecord>('/api/archive-records',{...filters,revision:page.data.revision,limit:10},fetch,controller.signal);
      if(!controller.signal.aborted)downloadText('来源档案-完整筛选.json',JSON.stringify({exportedAt:new Date().toISOString(),revision:result.revision,filters,note:'历史来源档案；来源行数不是独立 URL 数、任务数或当前问题数。',chunkCount:result.total,sourceRowCount:result.rowTotal,archives:result.rows},null,2),'application/json;charset=utf-8');
    }catch(error){if(!controller.signal.aborted)setExportError(error instanceof Error?error.message:'导出失败');}
    finally{if(!controller.signal.aborted)setExporting(false);}
  }
  return <div className="stack" style={{fontSize:16}}>
    <div className="notice"><Info size={20}/><div><strong>历史资料完整保留，不自动转为执行或验证</strong><p>内链图、HTTP 与 sitemap、历史评估和任务台账按来源查看。“当时未核对”不是今天未执行；历史建议也不是当前故障。规范 URL 图与原始 URL 图分别保留，不能相加当成独立内链数。</p></div></div>
    <div className="summary-grid"><div className="summary-card"><span className="summary-label">工作区来源档案块</span><strong className="summary-value">{state.archiveTotal===undefined?'待读取':number(state.archiveTotal)}</strong></div><div className="summary-card"><span className="summary-label">保留的原始来源行</span><strong className="summary-value">{state.archiveRowTotal===undefined?'待读取':number(state.archiveRowTotal)}</strong></div><div className="summary-card"><span className="summary-label">当前范围来源文件</span><strong className="summary-value">{number(sources.length)}</strong><small className="muted">来自已载入的来源清单</small></div></div>
    <section className="panel" aria-busy={page.loading}><div className="panel-head"><div><h2 className="section-title"><Archive size={19}/>来源档案</h2><p className="section-subtitle">原始行独立分页读取，不受首页精简载入范围限制。</p></div><div className="toolbar"><button className="btn btn-secondary" disabled={page.loading} onClick={page.refresh}><RefreshCw size={15}/>重新读取</button><button className="btn btn-secondary" disabled={exporting||page.loading||!page.data?.total} onClick={exportAll}><Download size={15}/>{exporting?'正在导出完整筛选…':'导出完整筛选 JSON'}</button></div></div>
      <div className="filterbar" style={{fontSize:14}}><label>站点 <select value={siteId} onChange={event=>setSiteId(event.target.value)}><option value="">全部站点与全局资料</option>{sites.map(site=><option key={site.id} value={site.id}>{site.code} · {site.domain}</option>)}</select></label><label>资料类型 <select value={category} onChange={event=>setCategory(event.target.value)}><option value="">全部资料类型</option>{ARCHIVE_CATEGORIES.map(item=><option key={item}>{item}</option>)}</select></label><label>来源文件 <select style={{maxWidth:400}} value={source} onChange={event=>setSource(event.target.value)}><option value="">全部来源文件</option>{sources.map(item=><option key={item}>{item}</option>)}</select></label></div>
      {exportError&&<p className="notice notice-error" role="alert" style={{margin:16}}>{exportError}</p>}
      {phase==='loading'?<div className="empty-state" role="status"><Archive size={28}/><h3>正在读取来源档案</h3><p>尚未返回的数据不按零行处理。</p></div>:phase==='error'?<div className="empty-state" role="alert"><h3>来源档案读取失败</h3><p>{page.error}</p><button className="btn btn-primary" onClick={page.refresh}>重试读取</button></div>:phase==='empty'?<div className="empty-state"><h3>当前筛选没有来源档案</h3><p>这是已成功读取的筛选结果；不表示其他类型没有数据。</p></div>:<div className="stack" style={{padding:16}}>{page.data?.rows.map(row=><ArchiveSourceCard key={row.id} row={row} siteLabel={siteMap.has(row.siteId)?`${siteMap.get(row.siteId)?.code} · ${siteMap.get(row.siteId)?.domain}`:'全局 / 待归属（不计入 26 站指标）'}/>)}</div>}
      {page.data&&<div className="table-footer"><span>筛选后 {number(page.data.total)} 块 · {number(page.data.rowTotal||0)} 原始来源行 · 数据版本 {page.data.revision}</span><div className="toolbar"><button className="btn btn-secondary" disabled={page.loading||!page.offset} onClick={page.previous}>上一页</button><span>{page.data.total?`${page.offset+1}–${page.offset+page.data.rows.length}`:'0'} / {page.data.total}</span><button className="btn btn-secondary" disabled={page.loading||page.data.nextOffset===null} onClick={page.next}>下一页</button></div></div>}
    </section>
  </div>;
}
