'use client';

import {useState} from 'react';
import {Database,FileCheck2,Info,RefreshCw,ShieldCheck} from 'lucide-react';
import type {AppActions,AppState,MetricInventoryEntry,Site} from '../lib/types';
import {CITY_LABELS} from '../lib/types';

const metricKeys=['clicks','impressions','position','conversions','forms','calls','sessions','activeUsers','views','keyEvents'] as const;
const newest=(values:(string|null|undefined)[])=>values.filter((value):value is string=>Boolean(value)).sort().at(-1)||null;

/** Full-state fallback includes reference/Query observations because this is an inventory,
 * not a performance total. A partial state without inventory never proves absence. */
export function metricInventory(state:AppState):MetricInventoryEntry[]{
  if(Array.isArray(state.metricInventory))return state.metricInventory.map(row=>({...row,recordCount:Number(row.recordCount),hasValuesCount:Number(row.hasValuesCount)}));
  const groups=new Map<string,MetricInventoryEntry>();
  for(const row of state.metrics){
    const role=row.aggregationRole==='reference'||row.grain==='query'?'reference':'primary';
    const key=JSON.stringify([row.siteId,row.source,row.grain,role]);
    const hasValues=metricKeys.some(field=>typeof row[field]==='number'&&Number.isFinite(row[field]));
    const current=groups.get(key);
    if(!current)groups.set(key,{siteId:row.siteId,source:row.source,grain:row.grain,aggregationRole:role,recordCount:1,dateStartMin:row.dateStart,dateEndMax:row.dateEnd,latestObservedAt:row.observedAt||null,latestImportedAt:row.importedAt||null,hasValuesCount:hasValues?1:0});
    else {current.recordCount++;current.hasValuesCount+=hasValues?1:0;current.dateStartMin=current.dateStartMin<row.dateStart?current.dateStartMin:row.dateStart;current.dateEndMax=current.dateEndMax>row.dateEnd?current.dateEndMax:row.dateEnd;current.latestObservedAt=newest([current.latestObservedAt,row.observedAt]);current.latestImportedAt=newest([current.latestImportedAt,row.importedAt]);}
  }
  return [...groups.values()];
}

function InventoryCell({rows,complete}:{rows:MetricInventoryEntry[];complete:boolean}){
  const total=rows.reduce((sum,row)=>sum+row.recordCount,0),values=rows.reduce((sum,row)=>sum+row.hasValuesCount,0);
  const primary=rows.filter(row=>row.aggregationRole==='primary'&&row.grain!=='query').reduce((sum,row)=>sum+row.recordCount,0);
  const end=newest(rows.map(row=>row.dateEndMax)),observed=newest(rows.map(row=>row.latestObservedAt));
  if(!total)return <span className="muted">{complete?'未提供':'库存待载入'}</span>;
  return <div><strong>{total.toLocaleString('zh-CN')} 条</strong><small className="table-secondary">{values?`${values.toLocaleString('zh-CN')} 条有指标`:'仅空值记录'}</small><small className="table-secondary">主汇总 {primary.toLocaleString('zh-CN')} · 参照 {(total-primary).toLocaleString('zh-CN')}</small><small className="table-secondary">统计截至 {end||'未注明'}</small>{observed&&<details style={{marginTop:4,fontSize:14}}><summary className="muted">查看来源时间</summary><div className="muted" style={{whiteSpace:'normal',maxWidth:210}}>来源观测：{observed}<br/>最近导入：{newest(rows.map(row=>row.latestImportedAt))||'未注明'}</div></details>}</div>;
}

function siteGaps(site:Site){return [!site.domain&&'域名待补',(!site.brand||site.brand==='待确认')&&'品牌待确认',!site.service&&'核心服务待补',!site.assignee&&'负责人未分配',!site.ownerUrl&&'Owner 页面待确认',!site.confirmed&&'站点资料待人工核对'].filter((value):value is string=>Boolean(value));}

export default function DataCoverageView({state,city,search,reload,initialSiteId='',onOpenRecords}:AppActions&{initialSiteId?:string;onOpenRecords?:(siteId:string,grain:string)=>void}){
  const [selection,setSelection]=useState({initialSiteId,city,id:initialSiteId});
  const chosenSiteId=selection.initialSiteId===initialSiteId&&selection.city===city?selection.id:initialSiteId;
  const siteId=chosenSiteId&&(city==='全部城市'||state.sites.find(site=>site.id===chosenSiteId)?.city===city)?chosenSiteId:'';
  const setSiteId=(id:string)=>setSelection({initialSiteId,city,id});
  const sites=state.sites.filter(site=>(city==='全部城市'||site.city===city)&&(!siteId||site.id===siteId)&&(!search||`${site.code} ${site.domain} ${site.brand} ${site.service}`.toLowerCase().includes(search.toLowerCase())));
  const ids=new Set(sites.map(site=>site.id));
  const inventory=metricInventory(state),rows=inventory.filter(row=>ids.has(row.siteId));
  const complete=Array.isArray(state.metricInventory)||!state.stateIsPartial;
  const selectedRecords=rows.reduce((sum,row)=>sum+row.recordCount,0);
  const allRecords=state.metricTotal??(complete?inventory.reduce((sum,row)=>sum+row.recordCount,0):null);
  const primary=rows.filter(row=>row.aggregationRole==='primary'&&row.grain!=='query').reduce((sum,row)=>sum+row.recordCount,0);
  const references=rows.filter(row=>row.aggregationRole==='reference'||row.grain==='query').reduce((sum,row)=>sum+row.recordCount,0);
  const mappings=state.mappings.filter(row=>ids.has(row.siteId));
  const candidates=mappings.filter(row=>row.relationshipState==='candidate').length;
  const confirmed=mappings.filter(row=>row.relationshipState==='confirmed').length;
  const scopedMetrics=state.metrics.filter(row=>ids.has(row.siteId));
  const scopedChanges=state.changes.filter(row=>row.siteIds.some(id=>ids.has(id)));
  const audits=(state.audits||[]).filter(row=>ids.has(row.siteId));
  const jointSourceNotes=[...new Map((state.imports||[]).filter(batch=>{
    const text=`${batch.name} ${batch.note}`;
    return /query\s*[×x+→]\s*page|query.{0,12}page|联合|聯合/i.test(text)&&/报告|報告|截图|截圖/.test(text)&&batch.note.trim();
  }).map(batch=>[batch.note,batch])).values()];
  const gaps=[
    {label:'SERP 基线',value:state.baselines.some(row=>ids.has(row.siteId))?'已有来源记录，按日期复核':'未提供 SERP 基线来源',detail:'需要查询、设备、地区、日期与结果证据。'},
    {label:'人工确认与审批',value:scopedChanges.some(row=>row.approvalBy&&row.approvedAt)?'已有人工确认记录':'未提供人工确认记录',detail:'历史工作单或待办不能代替审批。'},
    {label:'执行与验证',value:scopedChanges.some(row=>row.verifiedAt&&row.verificationEvidence)?'已有验证记录，按证据复核':'未提供完成验证的证据',detail:'来源日期和导入时间不能代替验证时间。'},
    {label:'表单线索',value:scopedMetrics.some(row=>typeof row.forms==='number')?'已有表单指标，需核对事件定义':'当前主指标未提供表单线索来源',detail:'GA4 关键事件不能推断为表单线索。'},
    {label:'电话线索',value:scopedMetrics.some(row=>typeof row.calls==='number')?'已有电话指标，需核对事件定义':'当前主指标未提供电话线索来源',detail:'需要电话事件或实际线索记录。'},
    {label:'独立转化口径',value:scopedMetrics.some(row=>typeof row.conversions==='number')?'已有独立转化记录':'当前主指标未提供独立转化来源',detail:'会话、浏览量、关键事件分别保留。'}
  ];
  return <div className="stack">
    <div className="notice"><Info size={19}/><div><strong>历史资料不代表当前已验证状态</strong><p>这张表核对已保存资料的类型、日期和缺口。独立 Query 与 Page 不能推断联合关系；缺失指标保持未提供，不补成 0。若当前库存缺少联合明细，也不代表历史从未取得；报告记述与已保存原始行分开核对。</p></div></div>
    <div className="toolbar" style={{flexWrap:'wrap'}}><label>站点 <select aria-label="数据覆盖站点筛选" value={siteId} onChange={event=>setSiteId(event.target.value)}><option value="">全部站点</option>{state.sites.filter(site=>city==='全部城市'||site.city===city).map(site=><option key={site.id} value={site.id}>{site.code} · {site.domain||'域名待补录'}</option>)}</select></label>{onOpenRecords&&<><button className="btn btn-secondary btn-small" onClick={()=>onOpenRecords(siteId,'query')}>查看实际 Query</button><button className="btn btn-secondary btn-small" onClick={()=>onOpenRecords(siteId,'page')}>查看实际 Page</button><button className="btn btn-secondary btn-small" onClick={()=>onOpenRecords(siteId,'query_page')}>查看联合证据</button><button className="btn btn-secondary btn-small" onClick={()=>onOpenRecords(siteId,'site')}>查看全部原始指标</button></>}</div>
    {jointSourceNotes.length>0&&<section className="panel"><div className="panel-head"><div><h2 className="section-title"><FileCheck2 size={18}/>联合资料的历史来源说明</h2><p className="section-subtitle">以下内容来自已保存的来源批次；报告中的记录数量不增加指标库存，未取得的原始日期或联合行不推造。</p></div></div><div className="panel-body">{jointSourceNotes.map(batch=><details key={batch.id} style={{marginBottom:12}}><summary>{batch.name} · {batch.importedAt||'保存时间未注明'}</summary><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{batch.note}</p>{batch.evidence&&<div className="muted" style={{overflowWrap:'anywhere'}}>来源：{batch.evidence}</div>}</details>)}</div></section>}
    {!complete&&<div className="notice notice-amber">库存待载入：当前响应仅包含主指标，尚不能据此判断参照资料是否缺失。请刷新库存。</div>}
    <div className="metric-grid" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(170px,1fr))',gap:12}}>
      {[['当前站点范围',`${sites.length} 站`],['来源记录库存',complete?`${selectedRecords.toLocaleString('zh-CN')} 条`:'库存待载入'],['主汇总 / 参照',complete?`${primary.toLocaleString('zh-CN')} / ${references.toLocaleString('zh-CN')}`:'库存待载入'],['Owner 候选 / 已确认',`${candidates} / ${confirmed}`],['URL 审计档案',audits.length?`${audits.length.toLocaleString('zh-CN')} 条`:'未提供']].map(([label,value])=><div className="metric-card" key={label}><div className="muted">{label}</div><strong style={{display:'block',fontSize:24,marginTop:10}}>{value}</strong></div>)}
    </div>
    <section className="panel"><div className="panel-head"><div><h2 className="section-title"><Database size={18}/>逐站数据覆盖</h2><p className="section-subtitle">全工作区指标库存：{allRecords===null?'总数未载入':`${allRecords.toLocaleString('zh-CN')} 条`} · 日期为原始统计截止，不是当前验证日</p></div><button className="btn btn-secondary" onClick={()=>void reload()}><RefreshCw size={15}/>刷新库存</button></div>
      {sites.length?<div className="table-wrap" role="region" aria-label="逐站数据覆盖表" tabIndex={0}><table className="data-table"><thead><tr><th scope="col">站点 / 城市</th><th scope="col">GSC 站级</th><th scope="col">Query 独立表</th><th scope="col">Page 独立表</th><th scope="col">Query × Page 联合</th><th scope="col">GA4</th><th scope="col">URL 审计档案</th><th scope="col">Owner 状态</th><th scope="col">资料缺口</th></tr></thead><tbody>{sites.map(site=>{
        const records=rows.filter(row=>row.siteId===site.id),siteMappings=mappings.filter(row=>row.siteId===site.id),joint=records.filter(row=>row.source==='GSC'&&row.grain==='query_page');
        const candidateCount=siteMappings.filter(row=>row.relationshipState==='candidate').length,confirmedCount=siteMappings.filter(row=>row.relationshipState==='confirmed').length,observedCount=siteMappings.filter(row=>row.relationshipState!=='candidate'&&row.relationshipState!=='confirmed').length;
        const siteAudits=audits.filter(row=>row.siteId===site.id),htmlCount=siteAudits.filter(row=>row.isHtml===true).length,resourceCount=siteAudits.filter(row=>row.isHtml===false).length;
        return <tr key={site.id}><td><strong className="mono">{site.domain||site.code}</strong><small className="table-secondary">{CITY_LABELS[site.city]} · {site.brand}</small></td><td><InventoryCell rows={records.filter(row=>row.source==='GSC'&&row.grain==='site')} complete={complete}/></td><td><InventoryCell rows={records.filter(row=>row.source==='GSC'&&row.grain==='query')} complete={complete}/></td><td><InventoryCell rows={records.filter(row=>row.source==='GSC'&&row.grain==='page')} complete={complete}/></td><td>{joint.length?<InventoryCell rows={joint} complete={complete}/>:<span className="muted">{complete?'当前库存无原始联合明细':'联合数据库存待载入'}</span>}</td><td><InventoryCell rows={records.filter(row=>row.source==='GA4')} complete={complete}/></td><td>{siteAudits.length?<><strong>{siteAudits.length.toLocaleString('zh-CN')} 条 URL / 资源</strong><small className="table-secondary">HTML {htmlCount} · 资源 {resourceCount}{siteAudits.length-htmlCount-resourceCount>0?` · 类型待核实 ${siteAudits.length-htmlCount-resourceCount}`:''}</small><small className="table-secondary">原始抓取：{newest(siteAudits.map(row=>row.actualAuditAt))||'未注明'}</small><small className="table-secondary">可索引性不等于 GSC 收录状态</small></>:<span className="muted">未提供</span>}</td><td>{siteMappings.length?<><span className="badge badge-neutral">Owner 候选 {candidateCount}</span><small className="table-secondary">已观察 {observedCount} · 已确认 {confirmedCount}</small></>:<span className="muted">未建立对应关系</span>}{candidateCount>0&&<small className="table-secondary">候选不能启用胜出保护</small>}</td><td className="cell-wrap">{siteGaps(site).length?siteGaps(site).map(gap=><div className="muted" key={gap}>{gap}</div>):<span className="muted">已填资料仍需按证据复核</span>}</td></tr>;
      })}</tbody></table></div>:<div className="empty-state"><Database size={26}/><h3>当前范围没有匹配的站点</h3><p>调整城市或搜索条件。</p></div>}
    </section>
    <section className="panel"><div className="panel-head"><div><h2 className="section-title"><FileCheck2 size={18}/>待补的验证与线索来源</h2><p className="section-subtitle">核对当前站点范围；有记录不等于已经完成验证</p></div><ShieldCheck size={18}/></div><div className="table-wrap" role="region" aria-label="待补验证与线索来源表" tabIndex={0}><table className="data-table"><thead><tr><th scope="col">所需资料</th><th scope="col">当前记录情况</th><th scope="col">核对要求</th></tr></thead><tbody>{gaps.map(gap=><tr key={gap.label}><td>{gap.label}</td><td>{gap.value}</td><td className="muted">{gap.detail}</td></tr>)}</tbody></table></div></section>
  </div>;
}
