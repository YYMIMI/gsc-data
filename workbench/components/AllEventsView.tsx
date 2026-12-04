'use client';
import {useEffect,useRef,useState} from 'react';
import {Download,History,RefreshCw} from 'lucide-react';
import type {AuditEvent} from '../lib/types';
import {downloadText} from '../lib/codex-export';
import {fetchAllDataPages,listPhase} from '../lib/paged-data';
import {usePagedData} from './usePagedData';

const labels:Record<string,string>={sites:'站点',metrics:'成效数据',mappings:'Query 与 Owner',issues:'问题追踪',changes:'变更与验证',baselines:'SERP 基线',backlinks:'外链任务',audits:'URL 审计档案',archives:'来源档案'};
function pretty(value:string){try{return JSON.stringify(JSON.parse(value),null,2);}catch{return value;}}
export function EventDetails({event}:{event:AuditEvent}){
  if(event.payloadOmitted)return <p className="muted">当前为精简预览，完整原文请通过操作记录分页接口重新读取；未将省略内容视为无变更。</p>;
  return <details><summary style={{cursor:'pointer'}}>查看修改前后原始记录</summary><div style={{display:'grid',gap:12,marginTop:12}}><div><strong>修改前</strong><pre style={{fontSize:14,whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxHeight:300,overflow:'auto'}}>{pretty(event.before)}</pre></div><div><strong>修改后</strong><pre style={{fontSize:14,whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxHeight:400,overflow:'auto'}}>{pretty(event.after)}</pre></div></div></details>;
}
export default function AllEventsView({city,search,revision=0}:{city:string;search:string;revision?:number}){
  const [entity,setEntity]=useState(''),[exporting,setExporting]=useState(false),[exportError,setExportError]=useState('');
  const controller=useRef<AbortController|null>(null);
  useEffect(()=>()=>controller.current?.abort(),[]);
  const filters={city,search,entity};
  const page=usePagedData<AuditEvent>('/api/audit-events',filters,50,revision);
  const phase=listPhase({...page,count:page.data?.rows.length||0});
  async function exportAll(){
    if(!page.data||exporting)return;
    const active=new AbortController();controller.current=active;setExporting(true);setExportError('');
    try{
      const result=await fetchAllDataPages<AuditEvent>('/api/audit-events',{...filters,revision:page.data.revision,limit:50},fetch,active.signal);
      if(!active.signal.aborted)downloadText('操作记录-完整筛选.json',JSON.stringify({exportedAt:new Date().toISOString(),revision:result.revision,filters,total:result.total,events:result.rows},null,2),'application/json;charset=utf-8');
    }catch(error){if(!active.signal.aborted)setExportError(error instanceof Error?error.message:'导出失败');}
    finally{if(!active.signal.aborted)setExporting(false);}
  }
  return <div className="stack" style={{fontSize:16}}><div className="notice"><History size={20}/><div><strong>完整操作记录，独立分页读取</strong><p>不再只展示首页载入的最近 200 条记录。导入事件只证明管理台保存过数据，不代表已修改正式站、已执行或已验证。</p></div></div><section className="panel" aria-busy={page.loading}><div className="panel-head"><div><h2 className="section-title">操作记录</h2><p className="section-subtitle">按同一数据版本查询和导出，保留完整修改前后记录。</p></div><div className="toolbar"><button className="btn btn-secondary" disabled={page.loading} onClick={page.refresh}><RefreshCw size={15}/>重新读取</button><button className="btn btn-secondary" disabled={exporting||page.loading||!page.data?.total} onClick={exportAll}><Download size={15}/>{exporting?'正在导出完整记录…':'导出完整筛选 JSON'}</button></div></div><div className="filterbar"><label>记录类型 <select value={entity} onChange={event=>setEntity(event.target.value)}><option value="">全部类型</option>{Object.entries(labels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label></div>{exportError&&<p className="notice notice-error" role="alert" style={{margin:16}}>{exportError}</p>}
    {phase==='loading'?<div className="empty-state" role="status"><h3>正在读取完整操作记录</h3><p>查询尚未完成，不显示为零条记录。</p></div>:phase==='error'?<div className="empty-state" role="alert"><h3>操作记录读取失败</h3><p>{page.error}</p><button className="btn btn-primary" onClick={page.refresh}>重试读取</button></div>:phase==='empty'?<div className="empty-state"><h3>当前筛选暂无操作记录</h3><p>请调整城市、类型或搜索条件。</p></div>:<div className="table-wrap" role="region" aria-label="操作记录表" tabIndex={0}><table className="data-table"><thead><tr><th scope="col">记录时间 / 操作人</th><th scope="col">类型 / 操作</th><th scope="col">记录编号 / 说明</th><th scope="col">修改前后</th></tr></thead><tbody>{page.data?.rows.map(event=><tr key={event.id}><td>{event.timestamp}<small className="table-secondary">{event.actor}</small></td><td>{labels[event.entity]||event.entity}<small className="table-secondary">{event.action}</small></td><td style={{minWidth:240,maxWidth:400,overflowWrap:'anywhere',whiteSpace:'pre-wrap'}}>{event.recordId}<small className="table-secondary">{event.note}</small></td><td style={{minWidth:280,maxWidth:560}}><EventDetails event={event}/></td></tr>)}</tbody></table></div>}
    {page.data&&<div className="table-footer"><span>筛选后 {page.data.total.toLocaleString('zh-CN')} 条 · 数据版本 {page.data.revision}</span><div className="toolbar"><button className="btn btn-secondary" disabled={page.loading||!page.offset} onClick={page.previous}>上一页</button><span>{page.data.total?`${page.offset+1}–${page.offset+page.data.rows.length}`:'0'} / {page.data.total}</span><button className="btn btn-secondary" disabled={page.loading||page.data.nextOffset===null} onClick={page.next}>下一页</button></div></div>}</section></div>;
}
