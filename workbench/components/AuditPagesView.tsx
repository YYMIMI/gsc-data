'use client';
import {useEffect,useMemo,useState} from 'react';
import {Database,Download,FileSearch,Info} from 'lucide-react';
import type {AppActions,AuditPage} from '../lib/types';
import {downloadText} from '../lib/codex-export';

const value=(item:number|null|undefined)=>item===null||item===undefined?'未提供':String(item);
const indexLabel=(item:string)=>(({'Indexable':'可索引','Non-Indexable':'不可索引'} as Record<string,string>)[item]||item||'未提供');
const statusLabel=(item:string)=>(({'Canonicalised':'已规范至其他 URL','Redirected':'已重定向','Non-200 Response':'非 200 响应','Noindex':'noindex'} as Record<string,string>)[item]||item||'未提供');
function sameCanonical(row:AuditPage){try{return Boolean(row.canonicalUrl)&&new URL(row.canonicalUrl).href===new URL(row.url).href;}catch{return false;}}
export function auditKind(row:AuditPage):'html'|'resource'|'unknown'{
 if(row.isHtml===true)return 'html';if(row.isHtml===false)return 'resource';
 return row.contentType?/^(?:text\/html|application\/xhtml\+xml)(?:;|$)/i.test(row.contentType)?'html':'resource':'unknown';
}
function safeCell(item:unknown){let text=typeof item==='object'&&item!==null?JSON.stringify(item):String(item??'');if(/^\s*[=+\-@]/.test(text)||/^[\t\r]/.test(text))text="'"+text;return `"${text.replace(/"/g,'""')}"`;}
function AuditUrl({url}:{url:string}){
 let safe=false;try{const parsed=new URL(url);safe=['http:','https:'].includes(parsed.protocol)&&!parsed.username&&!parsed.password;}catch{}
 return safe?<a href={url} target="_blank" rel="noopener noreferrer" className="mono" style={{overflowWrap:'anywhere'}}>{url}</a>:<span className="mono" style={{overflowWrap:'anywhere'}}>{url||'未提供'}</span>;
}

export default function AuditPagesView({state,city,search,toast}:AppActions){
 const [siteId,setSiteId]=useState(''),[kind,setKind]=useState(''),[condition,setCondition]=useState(''),[page,setPage]=useState(1);
 const sites=state.sites.filter(site=>city==='全部城市'||site.city===city),siteMap=new Map(state.sites.map(site=>[site.id,site]));
 const inScope=(state.audits||[]).filter(row=>(city==='全部城市'||siteMap.get(row.siteId)?.city===city)&&(!siteId||row.siteId===siteId));
 const records=useMemo(()=>inScope.filter(row=>{
  if(kind&&auditKind(row)!==kind)return false;
  if(condition==='depth4'&&(auditKind(row)!=='html'||row.depth===null||row.depth<4))return false;
  if(condition==='noindex'&&row.noindex!==true)return false;
  if(condition==='zero-inlinks'&&(auditKind(row)!=='html'||row.inlinks!==0))return false;
  if(condition==='canonical-other'&&(!row.canonicalUrl||sameCanonical(row)))return false;
  if(condition==='no-canonical'&&(row.canonicalUrl||auditKind(row)!=='html'))return false;
  if(condition==='error'&&(row.statusCode===null||row.statusCode<400))return false;
  if(condition==='redirect'&&(row.statusCode===null||row.statusCode<300||row.statusCode>=400))return false;
  return !search||[row.url,row.title,row.h1,row.sourceFile,row.indexability,row.indexabilityStatus,siteMap.get(row.siteId)?.domain].join(' ').toLowerCase().includes(search.toLowerCase());
 }).sort((a,b)=>b.actualAuditAt.localeCompare(a.actualAuditAt)||a.siteId.localeCompare(b.siteId)||a.url.localeCompare(b.url)),[state.audits,city,siteId,kind,condition,search,state.sites]);
 useEffect(()=>setPage(1),[city,siteId,kind,condition,search]);
 useEffect(()=>{if(siteId&&city!=='全部城市'&&state.sites.find(site=>site.id===siteId)?.city!==city)setSiteId('');},[city,siteId,state.sites]);
 const pages=Math.max(1,Math.ceil(records.length/50)),activePage=Math.min(page,pages),shown=records.slice((activePage-1)*50,activePage*50);
 const html=inScope.filter(row=>auditKind(row)==='html').length,resources=inScope.filter(row=>auditKind(row)==='resource').length,unknown=inScope.length-html-resources;
 function exportArchive(format:'json'|'csv'){
  if(!records.length){toast('当前筛选没有审计档案',true);return;}
  if(format==='json')downloadText('URL审计档案.json',JSON.stringify({exportedAt:new Date().toISOString(),note:'历史审计原始档案；不代表当前状态或GSC收录结论。',audits:records},null,2),'application/json;charset=utf-8');
  else {
   const columns:[keyof AuditPage,string][]=[['id','档案编号'],['siteId','站点 ID'],['url','URL'],['statusCode','HTTP 状态码'],['httpStatus','HTTP 状态说明'],['contentType','内容类型'],['isHtml','HTML 页面'],['indexability','可索引性原值'],['indexabilityStatus','可索引性说明原值'],['title','页面标题'],['metaDescription','页面描述'],['h1','一级标题'],['metaRobots','页面抓取指令'],['xRobotsTag','响应头抓取指令'],['noindex','明确 noindex'],['canonicalUrl','canonical URL'],['redirectUrl','跳转目标 URL'],['redirectType','跳转类型'],['depth','点击深度'],['folderDepth','目录深度'],['inlinks','入链数'],['uniqueInlinks','唯一入链数'],['outlinks','出链数'],['uniqueOutlinks','唯一出链数'],['wordCount','字数'],['responseTime','响应时间'],['sitemapState','站点地图状态'],['gscIndexStatus','GSC 收录状态'],['actualAuditAt','原始爬取时间'],['auditTimezone','原始爬取时区'],['sourceObservedAt','来源上传时间'],['sourceFile','原始文件'],['sourceSheet','原始工作表'],['sourceRow','原始行号'],['sourceFileSha256','来源 SHA256'],['snapshotId','快照 ID'],['evidence','证据链接'],['sourceNote','来源说明'],['rawFields','全部原始字段']];
   downloadText('URL审计档案.csv','\uFEFF'+[columns.map(([,label])=>safeCell(label)).join(','),...records.map(row=>columns.map(([key])=>safeCell(row[key])).join(','))].join('\r\n'),'text/csv;charset=utf-8');
  }
  toast(`已导出当前筛选的 ${records.length} 条审计档案`);
 }
 return <div className="stack">
  <div className="notice"><Info size={19}/><div><strong>爬虫可索引性不等于 GSC 收录状态</strong><p>档案保留原始审计时点。HTML 页面和非 HTML 资源分别查看；canonical、重定向、深度或零入链是审计事实，不能单独证明当前 SEO 故障。</p></div></div>
  <div className="summary-grid"><div className="summary-card"><span className="summary-label">当前站点范围 URL / 资源</span><strong className="summary-value">{inScope.length.toLocaleString('zh-CN')}</strong></div><div className="summary-card"><span className="summary-label">HTML 页面</span><strong className="summary-value">{html.toLocaleString('zh-CN')}</strong></div><div className="summary-card"><span className="summary-label">非 HTML 资源</span><strong className="summary-value">{resources.toLocaleString('zh-CN')}</strong></div><div className="summary-card"><span className="summary-label">有原始审计资料的站点</span><strong className="summary-value">{new Set(inScope.map(row=>row.siteId)).size}</strong>{unknown>0&&<small className="muted">另有 {unknown} 条分类未提供</small>}</div></div>
  <section className="panel"><div className="panel-head"><div><h2 className="section-title"><FileSearch size={18}/> URL 审计档案</h2><p className="section-subtitle">点击深度、入链、HTTP 与 canonical 均保留来源；缺少 GSC 收录和站点地图证据时显示未提供。</p></div><div className="toolbar"><button className="btn btn-secondary" onClick={()=>exportArchive('csv')}><Download size={15}/>导出筛选 CSV</button><button className="btn btn-secondary" onClick={()=>exportArchive('json')}>导出原始档案 JSON</button></div></div>
   <div className="filterbar"><label>站点 <select value={siteId} onChange={event=>setSiteId(event.target.value)}><option value="">全部站点</option>{sites.map(site=><option key={site.id} value={site.id}>{site.code} · {site.domain||'域名待补'}</option>)}</select></label><label>类型 <select value={kind} onChange={event=>setKind(event.target.value)}><option value="">全部 URL / 资源</option><option value="html">HTML 页面</option><option value="resource">非 HTML 资源</option><option value="unknown">分类未提供</option></select></label><label>审计条件 <select value={condition} onChange={event=>setCondition(event.target.value)}><option value="">全部审计事实</option><option value="depth4">HTML 点击深度 ≥4</option><option value="zero-inlinks">HTML 入链数 =0</option><option value="noindex">明确 noindex</option><option value="canonical-other">canonical 指向其他 URL</option><option value="no-canonical">HTML 未提供 canonical</option><option value="error">HTTP ≥400</option><option value="redirect">HTTP 3xx</option></select></label></div>
   {shown.length?<div className="table-wrap" role="region" aria-label="URL 与资源审计档案表" tabIndex={0}><table className="data-table"><thead><tr><th scope="col">URL / 站点</th><th scope="col">响应 / 类型</th><th scope="col">审计可索引性</th><th scope="col">canonical / 指令</th><th scope="col">深度 / 内链</th><th scope="col">GSC / 站点地图</th><th scope="col">来源与时间</th></tr></thead><tbody>{shown.map(row=><tr key={row.id}>
    <td className="cell-wrap" style={{minWidth:260,maxWidth:390}}><a className="mono" href={row.url} target="_blank" rel="noopener noreferrer" style={{overflowWrap:'anywhere'}}>{row.url}</a><small className="table-secondary">{siteMap.get(row.siteId)?.code} · {row.title||'标题未提供'}</small>{row.h1&&<small className="table-secondary">一级标题：{row.h1}</small>}</td>
    <td><strong>{value(row.statusCode)}</strong><small className="table-secondary">{auditKind(row)==='html'?'HTML 页面':auditKind(row)==='resource'?'非 HTML 资源':'分类未提供'}</small><small className="table-secondary">{row.contentType||'类型未提供'}</small>{row.redirectUrl&&<details><summary>跳转目标</summary><div style={{maxWidth:250}}><AuditUrl url={row.redirectUrl}/></div></details>}</td>
    <td>{indexLabel(row.indexability)}<small className="table-secondary">{statusLabel(row.indexabilityStatus)}</small><small className="table-secondary">不是 Google 收录结论</small></td>
    <td className="cell-wrap" style={{maxWidth:260}}><div>{row.canonicalUrl?(sameCanonical(row)?'自指 canonical':'指向其他 URL'):'canonical 未提供'}</div>{row.canonicalUrl&&<details><summary>查看 canonical</summary><AuditUrl url={row.canonicalUrl}/></details>}<small className="table-secondary">noindex：{row.noindex===null||row.noindex===undefined?'未提供':row.noindex?'明确存在':'未发现明确指令'}</small>{(row.metaRobots||row.xRobotsTag)&&<details><summary>原始指令</summary><div>页面：{row.metaRobots||'未提供'}<br/>响应头：{row.xRobotsTag||'未提供'}</div></details>}</td>
    <td>点击深度 {value(row.depth)}<small className="table-secondary">入链 {value(row.inlinks)} · 唯一入链 {value(row.uniqueInlinks)}</small><small className="table-secondary">出链 {value(row.outlinks)}</small></td>
    <td><span className="muted">GSC：{row.gscIndexStatus||'未提供'}</span><small className="table-secondary">站点地图：{row.sitemapState||'未提供'}</small></td>
    <td className="cell-wrap" style={{minWidth:230,maxWidth:350}}><div>原始爬取：{row.actualAuditAt||'未提供'}</div><small className="table-secondary">{row.auditTimezone||'时区未提供'}</small><small className="table-secondary">来源上传：{row.sourceObservedAt||'未提供'}</small><a href={row.evidence} target="_blank" rel="noopener noreferrer">{row.sourceFile||'原始证据'} · 第 {value(row.sourceRow)} 行</a><details><summary>原始字段与来源说明</summary><div style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',marginTop:6}}>{row.sourceNote}<br/>SHA256：{row.sourceFileSha256||'未提供'}</div><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',fontSize:14,maxWidth:350}}>{JSON.stringify(row.rawFields||{},null,2)}</pre></details></td>
   </tr>)}</tbody></table></div>:<div className="empty-state"><Database size={28}/><h3>当前范围没有审计档案</h3><p>没有记录不表示没有问题；可在数据导入中添加有来源的审计 CSV / JSON。</p></div>}
   <div className="table-footer"><span>筛选后 {records.length.toLocaleString('zh-CN')} 条 · 每页 50 条 · 档案不自动修改业务站</span><div className="toolbar"><button className="btn btn-secondary btn-small" disabled={activePage===1} onClick={()=>setPage(activePage-1)}>上一页</button><span>{activePage} / {pages}</span><button className="btn btn-secondary btn-small" disabled={activePage===pages} onClick={()=>setPage(activePage+1)}>下一页</button></div></div>
  </section>
 </div>;
}
