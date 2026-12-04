'use client';

import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, ArrowDownToLine, ArrowUpRight, BarChart3, Bell, BookOpen, Check, CheckCheck, ChevronDown, ChevronRight, CircleHelp, ClipboardCheck, Copy, Database, ExternalLink, FileCheck2, FileClock, FileText, Filter, FolderKanban, Globe2, Info, Layers3, Link2, ListChecks, Loader2, LockKeyhole, MapPin, Menu, MoreHorizontal, Plus, Search, Settings2, ShieldCheck, ShieldAlert, Sparkles, Target, TrendingUp, Upload, Users, Workflow, X } from 'lucide-react';
import type { AppActions, AppState, Site, Entity, Mapping, Issue, Baseline, Backlink, Change, Metric } from '@/lib/types';
import { CITY_LABELS, CITY_COUNTS, TOTAL_CITY_COUNTS, CITIES, ISSUE_TYPES, STATUSES, STAGES, emptyState, uid, today } from '@/lib/types';
import { aggregateMetrics, detectConflicts, addDays, dayCount, isDefaultMetric, latestGscDate as getLatestGscDate, type AggregateResult } from '@/lib/analytics';
import WorkflowView from './WorkflowView';
import ImportView,{LATEST_SITE_SNAPSHOT_SEARCH,type MetricRecordPreset} from './ImportView';
import ReviewsView from './ReviewsView';
import DataCoverageView, {metricInventory} from './DataCoverageView';
import AuditPagesView from './AuditPagesView';
import MetricRecordsView from './MetricRecordsView';
import SourceArchivesView from './SourceArchivesView';
import AllEventsView from './AllEventsView';
import AuditDeliveryView from './AuditDeliveryView';
import ContentAuditDataView from './ContentAuditDataView';
import { Inbox } from 'lucide-react';

const EnquiriesView=lazy(()=>import('./EnquiriesView'));
const PerformanceHistory=lazy(()=>import('./PerformanceHistory'));

export type QueryOwnerTab='query'|'page'|'joint'|'owners';
export type ViewNavigationOptions={siteId?:string;mappingTab?:QueryOwnerTab;recordPreset?:MetricRecordPreset;search?:string};
export type NavigateView=(view:string,options?:ViewNavigationOptions)=>void;
export const UI_VERSION='2026.12.03-workbench-ux';
export function LatestSiteSnapshotLink({go,siteId}:{go:NavigateView;siteId?:string}){
 return <button type="button" className="btn btn-secondary btn-small" onClick={()=>go('imports',{siteId,recordPreset:'latest-site-snapshot',search:LATEST_SITE_SNAPSHOT_SEARCH})}>本次补充区间快照 <span className="muted">· 只读</span></button>;
}

export function WorkspaceDataStatus({state,loading,error,loadedAt,onReload,onRefreshPage}:{state:AppState;loading:boolean;error:string;loadedAt:string;onReload:()=>void;onRefreshPage:()=>void}){
 const status=loading?'正在读取工作区':error?'数据读取失败':loadedAt?`已载入 ${state.sites.length} 站`:'工作区尚未载入';
 return <div className="workspace-status" aria-label="工作区版本与读取状态"><div className="workspace-status-copy"><span>界面版本 {UI_VERSION}</span><span> · {status}</span><br/><span>数据库版本 {loadedAt?`r${state.revision}${error?'（上次成功读取）':''}`:'未载入'} · 最后成功载入 {loadedAt?new Date(loadedAt).toLocaleString('zh-CN',{timeZone:'Australia/Sydney',hour12:false}):'未载入'}（悉尼）</span></div><div className="workspace-status-actions"><button className="btn btn-secondary btn-small" disabled={loading} onClick={onReload}>刷新数据</button><button className="btn btn-secondary btn-small" onClick={onRefreshPage}>刷新页面</button></div></div>;
}

export const NAV = [
  { id:'overview',label:'运营总览',icon:Layers3 },
  { id:'sites',label:'站点台账',icon:Globe2 },
  { id:'mappings',label:'Query 与 Owner',icon:Link2 },
  { id:'issues',label:'问题追踪',icon:ShieldAlert },
  { id:'workflow',label:'变更与验证',icon:Workflow },
  { id:'reviews',label:'对比与复盘',icon:BarChart3 },
  { id:'enquiries',label:'真实询盘',icon:Inbox },
  { id:'history',label:'历史趋势',icon:TrendingUp },
  { id:'delivery',label:'审计交付',icon:ClipboardCheck },
  { id:'content-audit',label:'内容审计数据',icon:Search },
  { id:'coverage',label:'数据覆盖与缺口',icon:FileCheck2 },
  { id:'audits',label:'URL 审计档案',icon:FileText },
  { id:'archives',label:'来源档案',icon:BookOpen },
  { id:'baselines',label:'SERP 与胜出URL',icon:Target },
  { id:'backlinks',label:'外链任务',icon:ArrowUpRight },
  { id:'imports',label:'数据导入',icon:Database },
  { id:'events',label:'操作记录',icon:FileClock },
];
const viewDescriptions:Record<string,string>={overview:'24核心站＋2商业站，从搜索表现到执行证据持续验证。',sites:'统一维护站点身份、来源沿革、Owner 页面与推进状态。',mappings:'区分实际 Query、独立 Page、原始联合证据与 Owner 候选。',issues:'分别追踪审计观察与历史建议，保留日期、证据和复核过程。',workflow:'审计、确认、执行与验证，留下一条完整的变更记录。',reviews:'比较同口径数据，跟踪每次变更后的实际表现。',enquiries:'按站点核对询盘、来源与历史产出。',history:'按日期查找已保存的 GSC 和 GA4 指标。',delivery:'查看最终审计的数据截止、缺口、验证状态与完整附件。','content-audit':'筛选 26 站内容相似度、逐页优先级、重点页对、修复前后与意图线索。',coverage:'核对已保存的来源类型、统计日期与待补证据。',audits:'查看 URL 与资源原始审计记录，按日期与证据复核。',archives:'按来源文件、站点与类别查看历史原文及完整原始字段。',baselines:'保留 SERP 观察依据，保护已经胜出的 URL。',backlinks:'管理免费外链任务、落地链接与人工核验记录。',imports:'导入已有数据，或手动录入；先预检，再保存。',events:'服务端分页查看完整操作历史，保留修改前后原始记录。'};
const num = (value:number|null|undefined, digits=0) => value===null||value===undefined?'—':value.toLocaleString('zh-CN',{maximumFractionDigits:digits});
const safeUrl = (s:string) => {try{const u=new URL(s);return ['http:','https:'].includes(u.protocol)?u.href:undefined;}catch{return undefined;}};
const shortDate = (s:string) => s?new Date(s).toLocaleString('zh-CN',{timeZone:'Australia/Sydney',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}):'—';
const findSite = (state:AppState,id:string) => state.sites.find(s=>s.id===id);
const siteLabel = (state:AppState,id:string) => {const s=findSite(state,id);return s?(s.domain||`${s.code} · 待补录`):'未关联站点';};
const isCommercial = (site:Site) => (site as Site & {portfolio?:'core'|'commercial'}).portfolio==='commercial';
const portfolioLabel = (site:Site) => isCommercial(site)?'商业站':'核心站';
function useScopedSiteId(state:AppState,city:string,initialSiteId:string){
 const [choice,setChoice]=useState({initialSiteId,city,id:initialSiteId});
 const chosen=choice.initialSiteId===initialSiteId&&choice.city===city?choice.id:initialSiteId;
 const siteId=chosen&&(city==='全部城市'||findSite(state,chosen)?.city===city)?chosen:'';
 return [siteId,(id:string)=>setChoice({initialSiteId,city,id})] as const;
}

function Badge({ children, tone }: {children:React.ReactNode;tone?:string}) { const text=String(children); const t=tone||(text==='已验证'?'green':text==='需回滚'||text==='高'?'red':text==='进行中'||text==='中'?'amber':'neutral'); return <span className={`badge badge-${t}`}>{children}</span>; }
function EvidenceLink({value}:{value:string}) {return safeUrl(value)?<a className="evidence-link" href={safeUrl(value)} target="_blank" rel="noreferrer"><ExternalLink size={13}/> 查看证据</a>:<span className="muted">{value||'待补充'}</span>;}
function Empty({icon:Icon=Database,title,text,action}:{icon?:any;title:string;text:string;action?:React.ReactNode}) {return <div className="empty-state"><span className="empty-icon"><Icon size={23}/></span><h3>{title}</h3><p>{text}</p>{action}</div>;}
function focusableElements(container: HTMLElement | null) {
 return Array.from(container?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex="0"]') ?? [])
  .filter(element => !element.hidden && element.getAttribute('aria-hidden') !== 'true' && element.getClientRects().length > 0);
}
function trapTab(event: KeyboardEvent, container: HTMLElement | null) {
 if (event.key !== 'Tab') return;
 const nodes = focusableElements(container);
 const first = nodes[0], last = nodes[nodes.length - 1];
 if (!first) { event.preventDefault(); container?.focus(); return; }
 if (event.shiftKey && (document.activeElement === first || !container?.contains(document.activeElement))) {
  event.preventDefault(); last.focus();
 } else if (!event.shiftKey && (document.activeElement === last || !container?.contains(document.activeElement))) {
  event.preventDefault(); first.focus();
 }
}
function Modal({title,onClose,children,wide=false}:{title:string;onClose:()=>void;children:React.ReactNode;wide?:boolean}) {
 const ref=useRef<HTMLDivElement>(null);
 const closeRef=useRef(onClose);
 useEffect(()=>{closeRef.current=onClose;},[onClose]);
 useEffect(()=>{
  const previous=document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const previousOverflow=document.body.style.overflow;
  const key=(event:KeyboardEvent)=>{
   if(event.key==='Escape'){event.preventDefault();closeRef.current();return;}
   trapTab(event,ref.current);
  };
  document.addEventListener('keydown',key);
  document.body.style.overflow='hidden';
  focusableElements(ref.current)[0]?.focus();
  return()=>{
   document.removeEventListener('keydown',key);
   document.body.style.overflow=previousOverflow;
   if(previous?.isConnected)previous.focus();
  };
 },[]);
 return <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}><div ref={ref} tabIndex={-1} className={`modal ${wide?'modal-wide':''}`} role="dialog" aria-modal="true" aria-label={title}><div className="modal-head"><div><span className="eyebrow">运营工作区</span><h2>{title}</h2></div><button type="button" className="icon-button" aria-label="关闭窗口" onClick={onClose}><X size={20}/></button></div>{children}</div></div>;
}
type FieldDef = {key:string;label:string;type?:string;options?:string[]|{value:string;label:string}[];wide?:boolean;required?:boolean;disabled?:boolean;placeholder?:string;help?:string};
function RecordForm({title,initial,fields,onClose,onSave,extra,normalize}:{title:string;initial:any;fields:FieldDef[]|((value:any)=>FieldDef[]);onClose:()=>void;onSave:(v:any)=>Promise<boolean>;extra?:React.ReactNode;normalize?:(value:any)=>any}) {
 const [value,setValue]=useState<any>(()=>normalize?normalize(initial):initial);const [busy,setBusy]=useState(false);
 const update=(key:string,next:any)=>setValue((previous:any)=>{const changed={...previous,[key]:next};return normalize?normalize(changed):changed;});
 const visibleFields=typeof fields==='function'?fields(value):fields;
 return <Modal title={title} onClose={onClose} wide><form onSubmit={async e=>{e.preventDefault();setBusy(true);try{if(await onSave(normalize?normalize(value):value))onClose();}finally{setBusy(false);}}}><div className="modal-body">{extra}<div className="field-grid">{visibleFields.map(f=><label className={`field ${f.wide?'field-wide':''}`} key={f.key}><span>{f.label}{f.required&&<em> *</em>}</span>{f.type==='textarea'?<textarea aria-label={f.label} rows={3} value={value[f.key]??''} onChange={e=>update(f.key,e.target.value)} required={f.required} disabled={f.disabled} placeholder={f.placeholder}/>:f.type==='select'?<select aria-label={f.label} value={value[f.key]??''} onChange={e=>update(f.key,e.target.value)} required={f.required} disabled={f.disabled}>{f.options?.map(o=><option key={typeof o==='string'?o:o.value} value={typeof o==='string'?o:o.value}>{typeof o==='string'?o:o.label}</option>)}</select>:f.type==='checkbox'?<span className="checkbox-label"><input aria-label={f.label} type="checkbox" checked={!!value[f.key]} onChange={e=>update(f.key,e.target.checked)} disabled={f.disabled}/>{f.placeholder||'启用'}</span>:<input aria-label={f.label} type={f.type||'text'} value={value[f.key]??''} onChange={e=>update(f.key,f.type==='number'?(e.target.value===''?null:Number(e.target.value)):e.target.value)} required={f.required} disabled={f.disabled} placeholder={f.placeholder} min={f.type==='number'?0:undefined} step={f.type==='number'?'any':undefined}/>} {f.help&&<small>{f.help}</small>}</label>)}</div></div><div className="modal-footer"><span className="muted">保存后保留操作记录</span><div className="form-actions"><button type="button" className="btn btn-secondary" onClick={onClose}>取消</button><button disabled={busy} className="btn btn-primary">{busy?<Loader2 size={16} className="spin"/>:<Check size={16}/>}保存记录</button></div></div></form></Modal>;
}

export default function OperationsApp() {
 const [state,setState]=useState<AppState>(emptyState), [loading,setLoading]=useState(true), [error,setError]=useState('');
 const [loadedAt,setLoadedAt]=useState(''),[navigation,setNavigation]=useState<ViewNavigationOptions>({});
 const sidebarRef=useRef<HTMLElement>(null);
 const menuButtonRef=useRef<HTMLButtonElement>(null);
 const mainRef=useRef<HTMLElement>(null);
 const hasNavigated=useRef(false);
 const [view,setView]=useState('overview'),[city,setCity]=useState('全部城市'),[search,setSearch]=useState(''),[mobile,setMobile]=useState(false),[help,setHelp]=useState(false),[toast,setToast]=useState<{text:string;error:boolean}|null>(null),[issueQuick,setIssueQuick]=useState('全部问题');
 const notify=(text:string,error=false)=>{setToast({text,error});};
 useEffect(()=>{if(!toast)return;const t=setTimeout(()=>setToast(null),4500);return()=>clearTimeout(t);},[toast]);
 const reload=async()=>{setLoading(true);try{const response=await fetch('/api/state',{cache:'no-store'});let data:any;try{data=await response.json();}catch{throw new Error('工作区接口未返回可读取的数据，请检查登录状态后重试。');}if(!response.ok)throw new Error(data.error||'暂时无法读取工作区');if(!data||!Number.isInteger(data.revision)||!['sites','mappings','issues','metrics','changes','baselines','backlinks','audits','imports','events'].every(key=>Array.isArray(data[key])))throw new Error('工作区数据格式不完整，未替换已载入记录。');setState(data);setLoadedAt(new Date().toISOString());setError('');}catch(e){setError(e instanceof Error?e.message:'读取失败');}finally{setLoading(false);}};
 useEffect(()=>{
  reload();
  const shortcut=(event:KeyboardEvent)=>{
   const target=event.target instanceof HTMLElement ? event.target : null;
   if(event.key==='/'&&!event.metaKey&&!event.ctrlKey&&!event.altKey&&!target?.isContentEditable&&!['INPUT','TEXTAREA','SELECT'].includes(target?.tagName||'')&&!document.querySelector('[role="dialog"]')){
    event.preventDefault();document.querySelector<HTMLInputElement>('[aria-label="搜索当前视图"]')?.focus();
   }
  };
  document.addEventListener('keydown',shortcut);
  return()=>document.removeEventListener('keydown',shortcut);
 },[]);
 useEffect(()=>{
  if(!mobile)return;
  const previousOverflow=document.body.style.overflow;
  const key=(event:KeyboardEvent)=>{
   if(document.querySelector('[role="dialog"]'))return;
   if(event.key==='Escape'){event.preventDefault();setMobile(false);return;}
   trapTab(event,sidebarRef.current);
  };
  document.body.style.overflow='hidden';
  focusableElements(sidebarRef.current)[0]?.focus();
  document.addEventListener('keydown',key);
  const viewport=window.matchMedia('(max-width: 900px)');
  const resize=()=>{if(!viewport.matches)setMobile(false);};
  viewport.addEventListener('change',resize);
  return()=>{
   document.body.style.overflow=previousOverflow;
   document.removeEventListener('keydown',key);
   viewport.removeEventListener('change',resize);
   menuButtonRef.current?.focus();
  };
 },[mobile]);
 useEffect(()=>{
  if(!hasNavigated.current)return;
  mainRef.current?.focus({preventScroll:true});
  window.scrollTo({top:0,behavior:'auto'});
 },[view]);
 const save=async(entity:Entity,record:any)=>{try{const res=await fetch('/api/records',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({entity,record,revision:state.revision})});const data:any=await res.json();if(!res.ok||!data.ok){if(res.status===409)await reload();throw new Error(data.error||'保存失败');}if(data.state)setState(data.state);else await reload();notify('记录已保存');return true;}catch(e){notify(e instanceof Error?e.message:'保存失败',true);return false;}};
 const remove=async(entity:Entity,id:string)=>{try{const res=await fetch('/api/records',{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({entity,id,revision:state.revision})});const data:any=await res.json();if(!res.ok||!data.ok)throw new Error(data.error||'删除失败');if(data.state)setState(data.state);else await reload();notify('记录已删除，历史仍可追溯');return true;}catch(e){notify(e instanceof Error?e.message:'删除失败',true);return false;}};
 const props:AppActions={state,reload,save,remove,toast:notify,city,search};
 const go:NavigateView=(next,options={})=>{hasNavigated.current=true;setNavigation(options);setView(next);setMobile(false);setSearch(options.search||'');};
 const siteCount=loadedAt&&!loading&&!error?String(state.sites.length):'—';
 const scopeKey=`${navigation.siteId||''}:${navigation.mappingTab||''}:${navigation.recordPreset||''}`;
 const snapshotView=view==='imports'&&navigation.recordPreset==='latest-site-snapshot';
 const viewLabel=snapshotView?'本次补充区间快照':NAV.find(item=>item.id===view)?.label;
 const selectedSites=state.sites.filter(s=>city==='全部城市'||s.city===city);
 const issueCount=state.issues.filter(i=>i.recordKind!=='recommendation'&&i.status!=='已验证').length;
 const pendingApprovals=state.changes.filter(c=>c.stage==='dry run').length;
 const matches=(s:any)=>!search||JSON.stringify(s).toLowerCase().includes(search.toLowerCase());
 const content=()=>{
   if(view==='overview')return <Overview {...props} go={go} goCity={(c:string)=>{setCity(c);go('sites');}} issueFilter={(t:string)=>{setIssueQuick(t);go('issues');}}/>;
   if(view==='sites')return <SitesView {...props} go={go}/>;
   if(view==='mappings')return <QueryOwnerView key={scopeKey} {...props} go={go} initialSiteId={navigation.siteId} initialTab={navigation.mappingTab}/>;
   if(view==='issues')return <IssuesView key={scopeKey} {...props} initialSiteId={navigation.siteId} initialType={issueQuick} onCreateChange={()=>go('workflow')}/>;
   if(view==='workflow')return <WorkflowView {...props}/>;
   if(view==='reviews')return <ReviewsView {...props}/>;
   if(view==='enquiries')return <Suspense fallback={<p role="status">正在载入询盘…</p>}><EnquiriesView {...props}/></Suspense>;
   if(view==='history')return <Suspense fallback={<p role="status">正在载入历史趋势…</p>}><PerformanceHistory {...props}/></Suspense>;
   if(view==='delivery')return <AuditDeliveryView onOpenData={()=>go('content-audit')}/>;
   if(view==='content-audit')return <ContentAuditDataView globalSearch={search}/>;
   if(view==='coverage')return <DataCoverageView key={scopeKey} {...props} initialSiteId={navigation.siteId} onOpenRecords={(siteId,grain)=>go(['query','page','query_page'].includes(grain)?'mappings':'imports',{siteId,...(['query','page','query_page'].includes(grain)?{mappingTab:grain==='query_page'?'joint':grain as QueryOwnerTab}:{})})}/>;
   if(view==='audits')return <AuditPagesView {...props}/>;
   if(view==='archives')return <SourceArchivesView key={scopeKey} state={state} city={city} search={search} siteId={navigation.siteId}/>;
   if(view==='baselines')return <BaselinesView {...props}/>;
   if(view==='backlinks')return <BacklinksView key={scopeKey} {...props} initialSiteId={navigation.siteId}/>;
   if(view==='imports')return <ImportView key={scopeKey} {...props} initialSiteId={navigation.siteId} recordPreset={navigation.recordPreset}/>;
   return <AllEventsView city={city} search={search} revision={state.revision}/>;
 };
 return <div className="app-shell">
   <a className="skip-link" href="#main-content">跳到主要内容</a>
   {mobile&&<div className="sidebar-scrim" onClick={()=>setMobile(false)}/>}
   <aside ref={sidebarRef} id="workspace-navigation" className={`sidebar ${mobile?'sidebar-open':''}`} aria-label="工作区导航"><button type="button" className="icon-button mobile-nav-close" aria-label="关闭导航" onClick={()=>setMobile(false)}><X size={20}/></button>
     <a href="#overview" className="brand" onClick={e=>{e.preventDefault();go('overview');}}><span className="brand-mark"><span/><span/><span/></span><span><strong>站群运营台</strong><small>Mel One & Ellis</small></span><span className="brand-count" title={siteCount==='—'?'站点数量尚未成功读取':'本次成功读取的实际站点数量'}>{siteCount}</span></a>
     <div className="workspace-pill"><span className="live-dot"/><span>{loading?'正在读取数据':error?'数据读取失败':loadedAt?`${state.sites.filter(site=>!isCommercial(site)).length}核心站＋${state.sites.filter(isCommercial).length}商业站`:'工作区尚未载入'}</span><LockKeyhole size={13}/></div>
     <nav aria-label="主要导航">{[
      {label:'运营与产出',ids:['overview','enquiries','history','reviews']},
      {label:'站点与诊断',ids:['sites','mappings','coverage','issues','content-audit','baselines']},
      {label:'执行与资料',ids:['workflow','backlinks','delivery','audits','archives','imports','events']},
     ].map(group=><div className="nav-group" key={group.label}><div className="nav-section-label">{group.label}</div>{group.ids.map(id=>{
      const item=NAV.find(item=>item.id===id)!;
      const Icon=item.icon;
      return <button type="button" key={id} className={`nav-item ${view===id?'nav-active':''}`} aria-current={view===id?'page':undefined} onClick={()=>go(id)}><Icon size={18} aria-hidden="true"/><span>{item.label}</span>{id==='sites'?<small>{siteCount}</small>:id==='issues'&&issueCount>0?<small aria-label={`${issueCount} 个待处理问题`}>{issueCount}</small>:id==='workflow'&&pendingApprovals>0?<small aria-label={`${pendingApprovals} 个待确认变更`}>{pendingApprovals}</small>:null}</button>;
     })}</div>)}</nav>
     <div className="sidebar-bottom"><div className="safety-card"><ShieldCheck size={21}/><strong>每一步，都有据可查</strong><p>人工确认 · 证据验证 · 可回滚</p><span>正式站变更由人工执行</span></div><button className="nav-item help-nav" onClick={()=>{setMobile(false);setHelp(true);}}><CircleHelp size={18}/><span>使用说明与数据口径</span></button><div className="user-block"><span className="avatar">N</span><span><strong>站群管理工作区</strong><small>私有访问</small></span><LockKeyhole size={14}/></div></div>
   </aside>
   <div className="main-shell" inert={mobile}>
     <header className="topbar"><div className="breadcrumbs"><button ref={menuButtonRef} type="button" className="icon-button mobile-menu" aria-label="打开导航" aria-expanded={mobile} aria-controls="workspace-navigation" onClick={()=>setMobile(true)}><Menu size={20}/></button><span>工作台</span><ChevronRight size={14}/><strong>{viewLabel}</strong></div><div className="topbar-actions"><label className="global-search"><Search size={16}/><input type="search" autoComplete="off" placeholder="搜索当前视图…" aria-label="搜索当前视图" aria-keyshortcuts="/" value={search} onChange={e=>setSearch(e.target.value)}/>{search?<button className="icon-button" onClick={()=>setSearch('')} aria-label="清空搜索"><X size={13}/></button>:<kbd>/</kbd>}</label><button className="icon-button notification" onClick={()=>go('workflow')} aria-label={`查看变更，${pendingApprovals}个待确认`}><Bell size={19}/>{pendingApprovals>0&&<i/>}</button><span className="topbar-divider"/><span className="avatar avatar-small">N</span></div></header>
     <main ref={mainRef} tabIndex={-1} className="workspace-main" id="main-content"><div className="page-heading"><div><div className="eyebrow"><span className="live-dot"/> MEL ONE & ELLIS · 运营工作区</div><h1>{view==='overview'?'站群运营总览':viewLabel}</h1><p>{snapshotView?'只读查看来源区间总量；搜索与筛选可调整，不合并到主汇总。':viewDescriptions[view]}</p></div><div className="page-actions">{!['delivery','content-audit'].includes(view)&&<label className="city-picker"><MapPin size={15}/><select aria-label="城市筛选" value={city} onChange={e=>setCity(e.target.value)}><option>全部城市</option>{CITIES.map(c=><option value={c} key={c}>{CITY_LABELS[c]}{siteCount!=='—'?` · ${state.sites.filter(site=>site.city===c).length}站`:''}</option>)}</select><ChevronDown size={13}/></label>}{!['imports','delivery','content-audit','enquiries','history'].includes(view)&&<button className="btn btn-primary" onClick={()=>go('imports')}><Upload size={16}/>导入数据</button>}</div></div>
     <WorkspaceDataStatus state={state} loading={loading} error={error} loadedAt={loadedAt} onReload={()=>void reload()} onRefreshPage={()=>window.location.reload()}/>
     {error&&<div className="notice notice-error"><ShieldAlert size={18}/><span>{error}</span><button className="btn btn-small" onClick={reload}>重新加载</button></div>}
     {!loadedAt?(loading?<div className="loading-panel"><Loader2 className="spin" size={26}/><h3>正在读取站群工作区</h3><p>同步站点、数据和验证记录…</p></div>:<Empty icon={ShieldAlert} title="工作区尚未成功载入" text="读取失败不表示数据为空；请先重试读取或刷新页面。"/>):<>{error&&<div className="notice notice-amber">以下保留上次成功载入的记录，不代表已取得最新数据。</div>}{content()}</>}
     <footer className="workspace-footer"><span><ShieldCheck size={13}/>人工确认后推进 · 正式站操作留痕</span><span>操作记录时区：澳大利亚 / 悉尼 · {today()}</span></footer></main>
   </div>
   {toast&&<div className={`toast ${toast.error?'toast-error':''}`} role={toast.error?'alert':'status'}>{toast.error?<ShieldAlert size={18}/>:<CheckCheck size={18}/>}<span>{toast.text}</span><button className="icon-button" onClick={()=>setToast(null)} aria-label="关闭提示"><X size={14}/></button></div>}
   {help&&<Modal title="使用说明与数据口径" onClose={()=>setHelp(false)} wide><div className="modal-body prose"><h3>24核心站＋2商业站</h3><p>核心站保留 Mel One 14站、Ellis 10站基线，核心城市席位为布里斯班12、墨尔本3、悉尼9。追加布里斯班与悉尼各1个商业站后，全部26站按13、3、10分布。商业站品牌依据实际资料单独确认，不计入核心14＋10基线。</p><p>台账中的核心/商业分类与城市筛选共同生效；域名、品牌及服务以真实资料为准。当前采用上传文件数据与手动录入，并非 GSC / GA4 实时连接。总览以所选城市 GSC 主汇总来源截止日为观察窗口终点；reference 来源快照单独查看，不据此计算等长环比或确认 Owner。</p><h3>日常工作顺序</h3><ol><li>在“站点台账”补齐域名、品牌、城市、核心服务和 Owner。</li><li>在“数据导入”选择数据类型、站点与时间段，完成字段映射和预检。</li><li>记录 Query→Page→Owner、审计问题与 SERP 基线，建立一页或一批次的变更。</li><li>填写修改前后、验收标准和回滚方案，记录 dry run 结果，完成人工确认。</li><li>由人工在正式站执行；返回此处记录执行证据、验证结论与复盘结果。</li></ol><h3>统计口径</h3><p>没有数据时显示“—”。CTR 由点击合计÷展示合计计算；平均排名按展示加权。优先使用整站汇总，其次 Page，再次 Query×Page。不同粒度、设备、国家或渠道的重叠数据不重复累加。表单、电话与 GA4 转化分别列示。</p><h3>记录与权限</h3><p>工作区数据持久保存，导入与修改保留历史。这里管理执行计划与证据；页面上的“记录执行”不会修改任何业务网站，也不会提交索引。重新修改方案后须重新完成 dry run 与人工确认。验证记录需要证据链接。</p><h3>复盘如何阅读</h3><p>7/14/30天视图对比相邻等长周期；3/7/14/28天视图围绕执行时间复盘。尚未结束的观察周期和数据覆盖缺口单独提示。跨站同主题标记为待核对线索，需结合城市、意图、Query×Page与SERP证据判断。</p></div><div className="modal-footer"><span className="muted">支持 CSV、TSV、JSON</span><button className="btn btn-primary" onClick={()=>{setHelp(false);go('imports');}}>开始导入 </button></div></Modal>}
 </div>;
}

function overviewGscSpan(metrics:Metric[],siteIds:string[],start:string,end:string,result:AggregateResult){
 if(!result.gscRows)return null;
 const ids=new Set(siteIds),grains=new Set(result.coverage.grains),scopes=new Map<string,boolean>();
 const rows=metrics.filter(row=>row.source==='GSC'&&isDefaultMetric(row)&&ids.has(row.siteId)&&row.dateStart>=start&&row.dateEnd<=end&&row.dateStart<=row.dateEnd&&grains.has(`${row.siteId}:GSC:${row.grain}`)).filter(row=>{
  const key=JSON.stringify([row.device,row.country,row.searchType,row.searchAppearance]);
  if(!scopes.has(key)){
   const probe=aggregateMetrics([row],[row.siteId],start,end).coverage;
   scopes.set(key,probe.gscScope===result.coverage.gscScope&&probe.gscUnknownScope===result.coverage.gscUnknownScope);
  }
  return scopes.get(key);
 }).sort((a,b)=>dayCount(b.dateStart,b.dateEnd)-dayCount(a.dateStart,a.dateEnd)||b.importedAt.localeCompare(a.importedAt)||a.id.localeCompare(b.id));
 // Keep the same interval priority as the aggregate so excluded overlapping rows cannot advance the displayed date.
 const accepted=new Map<string,Metric[]>();
 for(const row of rows){
  const key=JSON.stringify([row.siteId,row.grain,row.grain==='site'?'':row.page,row.grain==='query_page'?row.query:'']);
  const previous=accepted.get(key)||[];
  if(!previous.some(item=>item.dateStart<=row.dateEnd&&item.dateEnd>=row.dateStart))accepted.set(key,[...previous,row]);
 }
 const included=[...accepted.values()].flat();
 if(included.length!==result.gscRows)return null;
 return {start:included.map(row=>row.dateStart).sort()[0],end:included.map(row=>row.dateEnd).sort().at(-1)!};
}

export function Overview(props:AppActions&{go:NavigateView;goCity:(v:string)=>void;issueFilter:(v:string)=>void}) {
 const {state,city,go,goCity,issueFilter}=props;
 const sites=state.sites.filter(s=>city==='全部城市'||s.city===city), ids=sites.map(s=>s.id);
 const latestGscDate=getLatestGscDate(state.metrics.filter(m=>isDefaultMetric(m)&&ids.includes(m.siteId)),'');
 const end=latestGscDate||addDays(today(),-1),start=addDays(end,-27);
 const latestImport=[...state.imports].sort((a,b)=>b.importedAt.localeCompare(a.importedAt))[0];
 const coreCount=sites.filter(s=>!isCommercial(s)).length,commercialCount=sites.filter(isCommercial).length;
 const agg=aggregateMetrics(state.metrics,ids,start,end);const issues=state.issues.filter(i=>ids.includes(i.siteId)&&i.recordKind!=='recommendation');const recommendations=state.issues.filter(i=>ids.includes(i.siteId)&&i.recordKind==='recommendation');const activeIssues=issues.filter(i=>i.status!=='已验证');const changes=state.changes.filter(c=>c.siteIds.some(id=>ids.includes(id)));const confirmed=sites.filter(s=>s.confirmed&&s.domain).length;
 const verified=changes.filter(c=>c.status==='已验证').length;const approvals=changes.filter(c=>c.stage==='dry run').length;const gscData=agg.gscRows>0;const gscSpan=overviewGscSpan(state.metrics,ids,start,end,agg);
 const flow=[{label:'待执行',icon:FileText,value:changes.filter(c=>c.status==='待执行').length},{label:'进行中',icon:Activity,value:changes.filter(c=>c.status==='进行中').length},{label:'已验证',icon:CheckCheck,value:verified},{label:'需回滚',icon:FileClock,value:changes.filter(c=>c.status==='需回滚').length}];
 return <div className="stack overview-stack">
  <div className="overview-banner"><div><div className="banner-tag"><span/>26站统一管理 · 持续验证</div><h2>24 个核心站，2 个商业站。</h2><p>同一个运营目标，同一套证据标准。<br className="small-break"/>让页面、任务与真实结果保持连接。</p><div className="brand-chips"><span>Mel One <strong>14</strong></span><i>+</i><span>Ellis <strong>10</strong></span><small>核心站基线 · 商业站另列</small></div></div><div className="banner-right"><div className="orbit orbit-outer"/><div className="orbit orbit-inner"/><div className="network-center"><Layers3 size={27}/><strong>26</strong><span>24核心＋2商业</span></div><div className="city-node city-node-a"><i/><span>布里斯班</span><b>13</b></div><div className="city-node city-node-b"><i/><span>墨尔本</span><b>03</b></div><div className="city-node city-node-c"><i/><span>悉尼</span><b>10</b></div></div></div>
  <div className="notice"><Database size={18}/><div><strong>上传文件数据；非实时连接</strong><p style={{margin:'5px 0 0',fontSize:14}}>当前范围 GSC 主汇总来源截止：{latestGscDate||'尚未导入'} · 工作区最新导入：{latestImport?shortDate(latestImport.importedAt):'尚未记录'}{latestImport&&<span title={latestImport.name}> · {latestImport.name}</span>}</p><p className="muted" style={{margin:'6px 0',fontSize:14}}>主汇总不包含 reference；较新的来源区间总量请从独立快照入口查看，不代表等长环比或 Query × Page / Owner 证据。</p><div className="toolbar" style={{flexWrap:'wrap'}}><LatestSiteSnapshotLink go={go}/><button className="btn btn-ghost btn-small" onClick={()=>go('coverage')}>查看数据覆盖与缺口 </button></div></div></div>
  <div className="summary-grid">
   <Summary label="站点配置" icon={Globe2} value={num(sites.length)} suffix="站" detail={`${coreCount} 核心 · ${commercialCount} 商业 · ${confirmed} 已确认`} tone="green" onClick={()=>go('sites')}/>
   <Summary label="待处理技术观察" icon={ShieldAlert} value={issues.length?num(activeIssues.length):'—'} suffix="项" detail={`${issues.length?`${activeIssues.filter(i=>i.severity==='高').length} 项高优先级`:'暂无已观察审计记录'} · 历史建议 ${recommendations.length} 项待复核`} tone="amber" onClick={()=>go('issues')}/>
   <Summary label="GSC 点击" icon={TrendingUp} value={num(agg.clicks)} detail={gscData?`计入截至 ${gscSpan?.end||'待核对'} · ${agg.coverage.gscDays} / ${agg.coverage.expectedDays} 站点日`:'所选28天窗口 · 等待区间内数据'} tone="blue" onClick={()=>go('reviews')}/>
   <Summary label="GA4 关键事件" icon={Target} value={num(agg.keyEvents)} detail={agg.ga4Rows?`${num(agg.conversions)} 独立转化 · ${num(agg.forms)} 表单 · ${num(agg.calls)} 电话`:'同一28天区间 · 等待真实数据'} tone="purple" onClick={()=>go('reviews')}/>
  </div>
  {agg.warnings.length>0&&<div className="notice notice-amber"><Info size={18}/><div><strong>本次统计范围与限制</strong><ul style={{margin:'8px 0 0',paddingLeft:18,fontSize:14,lineHeight:1.75}}>{agg.warnings.map(warning=><li key={warning}>{warning}</li>)}</ul></div></div>}
  <div className="overview-columns"><section className="panel performance-panel">
   <div className="panel-head"><div><h2><BarChart3 size={18}/>搜索表现</h2><p>根据实际数据截止日观察同口径指标</p></div><span className="period-pill">{latestGscDate?'截止前28天':'近28天'} <ChevronDown size={12}/></span></div>
   {!gscData?<div className="chart-empty"><div className="chart-grid"><span/><span/><span/><span/></div><div className="chart-empty-content"><span className="chart-icon"><TrendingUp size={26}/></span><h3>{latestGscDate?'当前28天窗口暂无可用汇总':'让真实数据进入工作区'}</h3><p>{latestGscDate?'检查报表日期范围；超出区间的数据不会拆分或均摊。':'导入 GSC 数据后，在这里查看点击、展示与 CTR。'}</p><button className="btn btn-secondary" onClick={()=>go(latestGscDate?'reviews':'imports')}>{latestGscDate?<BarChart3 size={14}/>:<Upload size={14}/>} {latestGscDate?'调整对比区间':'导入第一份数据'}</button></div><div className="chart-axis"><span>{start}</span><span>{end}</span></div></div>:<div className="performance-real"><div className="performance-numbers"><div><span>点击</span><strong>{num(agg.clicks)}</strong></div><div><span>展示</span><strong>{num(agg.impressions)}</strong></div><div><span>CTR</span><strong>{agg.ctr===null?'—':`${(agg.ctr*100).toFixed(2)}%`}</strong></div><div><span>平均排名</span><strong>{num(agg.position,1)}</strong></div></div><div className="source-date"><span>所选观察窗口 · 28天</span><b>{start} → {end}</b></div><div className="source-date"><span>GSC 实际计入记录日期</span><b>{gscSpan?`${gscSpan.start} → ${gscSpan.end}`:'待核对'}</b></div><div className="notice"><div>GSC 覆盖 {agg.coverage.gscSites} / {sites.length} 个站点；已核实覆盖 {agg.coverage.gscDays} / {agg.coverage.expectedDays} 站点日。<br/>日期跨度不表示每天都有记录，缺失日期不补成 0。按整站 / Page / Query×Page 优先级选取同口径数据。</div></div><button className="btn btn-secondary" onClick={()=>go('reviews')}>查看多站与周期对比 </button></div>}
   <div className="panel-note"><span className="legend-dot"/>数据来源：GSC <span className="muted">· 上传文件数据 · 缺失数据不显示为 0</span></div></section>
   <section className="panel city-panel"><div className="panel-head"><div><h2><MapPin size={18}/>三城站点分布</h2><p>全部26站，保留核心24站基线</p></div><span className="tiny-tag">24＋2 站</span></div><div className="city-list">{CITIES.map((c,i)=>{const n=state.sites.filter(s=>s.city===c&&s.confirmed&&s.domain).length;return <button className="city-row" key={c} onClick={()=>goCity(c)}><span className={`city-avatar city-${i}`}><Globe2 size={18}/></span><div><div className="city-row-title"><strong>{CITY_LABELS[c]}</strong><span>{TOTAL_CITY_COUNTS[c]}<small> 站</small></span></div><div className="city-bar"><i style={{width:`${(TOTAL_CITY_COUNTS[c]/26)*100}%`}}/></div><small>{n} 站已确认 <span>核心 {CITY_COUNTS[c]} · 商业 {TOTAL_CITY_COUNTS[c]-CITY_COUNTS[c]}</span></small></div></button>;})}</div><div className="city-footer"><Users size={15}/><span>核心品牌14＋10，商业站归属另行确认</span></div></section></div>
  <section className="panel workflow-overview"><div className="panel-head"><div><h2><Workflow size={18}/>执行与验证</h2><p>每个批次都经过人工确认与证据验证</p></div><button className="text-button" onClick={()=>go('workflow')}>进入工作流 </button></div><div className="workflow-summary">{flow.map((f,i)=><React.Fragment key={f.label}><button onClick={()=>go('workflow')} className={`flow-summary-step flow-${i}`}><span className="flow-summary-icon"><f.icon size={18}/></span><div><span>{f.label}</span><strong>{f.value}<small> 批次</small></strong></div></button>{i<3&&<ChevronRight className="flow-chevron" size={16}/>}</React.Fragment>)}</div><div className="workflow-footer"><span><LockKeyhole size={14}/>{approvals?`${approvals} 个批次等待人工确认`:'所有生产变更保留人工确认记录'}</span><span>审计 <ChevronRight size={11}/> dry run <ChevronRight size={11}/> 人工确认 <ChevronRight size={11}/> 执行 <ChevronRight size={11}/> 验证 <ChevronRight size={11}/> 回滚</span></div></section>
  <div className="overview-columns lower-columns"><section className="panel"><div className="panel-head"><div><h2><ListChecks size={18}/>待复核观察</h2><p>从有证据、可执行的事项开始</p></div><button className="text-button" onClick={()=>go('issues')}>全部问题 </button></div>{activeIssues.length?<div className="attention-list">{activeIssues.slice(0,4).map(i=><button key={i.id} onClick={()=>issueFilter(i.type)} className="attention-row"><span className={`priority-dot priority-${i.severity==='高'?'red':'amber'}`}/><div><strong>{i.type}</strong><small>{siteLabel(state,i.siteId)}</small></div><Badge>{i.status}</Badge><ChevronRight size={16}/></button>)}</div>:<div className="setup-list">{[{title:'核对 26 站台账',text:'按核心 / 商业分类核对域名、品牌与服务',view:'sites',icon:Globe2},{title:state.metrics.length?'补充 GSC / GA4 数据':'导入第一份 GSC / GA4 数据',text:'建立带日期与来源的运营基线',view:'imports',icon:Database},{title:'建立第一个变更批次',text:'关联页面、证据与验收标准',view:'workflow',icon:ClipboardCheck}].map((r,i)=><button key={r.view} onClick={()=>go(r.view)} className="setup-row"><span className="setup-number">0{i+1}</span><div><strong>{r.title}</strong><p>{r.text}</p></div><ArrowUpRight size={17}/></button>)}</div>}</section><section className="panel"><div className="panel-head"><div><h2><ShieldCheck size={18}/>质量检查入口</h2><p>按已录入的审计证据筛选</p></div></div><div className="issue-shortcuts">{['已发现未收录','已抓取未收录','孤岛页','深度≥4','canonical','软404'].map(t=><button key={t} onClick={()=>issueFilter(t)}><span>{t}</span><b>{issues.some(i=>i.type===t)?issues.filter(i=>i.type===t&&i.status!=='已验证').length:'—'}</b><ChevronRight size={13}/></button>)}</div><p className="panel-note">只计已观察记录；— 表示缺少此类观察证据，不代表问题已排除。</p></section></div>
 </div>;
}
function Summary({label,icon:Icon,value,suffix,detail,tone,onClick}:any) {return <button className={`summary-card summary-${tone}`} onClick={onClick}><div className="summary-label"><span>{label}</span><span className="summary-icon"><Icon size={18}/></span></div><div className="summary-value">{value}{suffix&&<small>{suffix}</small>}</div><div className="summary-detail"><span>{detail}</span></div></button>;}
export function SiteProvenance({site}:{site:Site}){return <div className="detail-section"><h3>资料来源沿革</h3><p className="muted" style={{whiteSpace:'pre-wrap'}}>{site.provenanceNotes||'来源沿革尚待补充。'}</p><p className="muted">来源中的历史信息保留待核对，不能代替当前业务与站点状态验证。</p></div>;}

function SitesView(props:AppActions&{go:NavigateView}) {
 const {state,save,city,search,go}=props;const [edit,setEdit]=useState<Site|null>(null),[detail,setDetail]=useState<Site|null>(null),[brand,setBrand]=useState('全部品牌'),[confirmed,setConfirmed]=useState('全部状态'),[portfolio,setPortfolio]=useState('all');
 const citySites=state.sites.filter(s=>city==='全部城市'||s.city===city);
 const coreSites=state.sites.filter(s=>!isCommercial(s)),commercialSites=state.sites.filter(isCommercial);
 const sites=citySites.filter(s=>(portfolio==='all'||(portfolio==='commercial'?isCommercial(s):!isCommercial(s)))&&(brand==='全部品牌'||s.brand===brand)&&(confirmed==='全部状态'||(confirmed==='已确认'?s.confirmed:!s.confirmed))&&(!search||JSON.stringify(s).toLowerCase().includes(search.toLowerCase())));
 const fields:FieldDef[]=[{key:'domain',label:'域名',placeholder:'填写真实域名，不含路径',required:true},{key:'brand',label:'品牌',type:'select',options:['待确认','Mel One','Ellis']},{key:'city',label:'城市（席位固定）',type:'select',options:edit?[{value:edit.city,label:CITY_LABELS[edit.city]}]:[]},{key:'portfolio',label:'站点分类（席位固定）',type:'select',options:edit?[{value:isCommercial(edit)?'commercial':'core',label:portfolioLabel(edit)}]:[]},{key:'service',label:'核心服务',placeholder:'例如：屋顶维修',required:true},{key:'ownerUrl',label:'Owner页面',type:'url',wide:true,placeholder:'https://…'},{key:'pageStatus',label:'页面状态',type:'select',options:['待核实','待核对','已上线','待完善','待发布','已重定向','已下线']},{key:'indexStatus',label:'收录状态',type:'select',options:['待核实','待核对','已收录','已发现未收录','已抓取未收录','未收录','noindex','软404','403','404']},{key:'internalLinks',label:'内链状态',type:'select',options:['待审计','待核对','已核对','存在孤岛页','存在弱连接页','存在深度≥4页面','待调整']},{key:'sitemap',label:'站点地图状态',type:'select',options:['待审计','待核对','正常','缺失','URL异常','待更新']},{key:'assignee',label:'负责人'},{key:'stage',label:'当前阶段',type:'select',options:STAGES},{key:'status',label:'任务状态',type:'select',options:STATUSES},{key:'evidence',label:'证据链接',type:'url'},{key:'nextStep',label:'下一步',type:'textarea',wide:true},{key:'notes',label:'补充记录',type:'textarea',wide:true},{key:'confirmed',label:'资料核对',type:'checkbox',placeholder:'域名、品牌、城市与服务已人工核对',wide:true}];
 return <div className="stack"><div className="registry-status"><div><Globe2 size={19}/><span><strong>{state.sites.filter(s=>s.confirmed&&s.domain).length} / {state.sites.length}</strong> 站资料已确认</span></div><div><span>核心 Mel One <strong>{coreSites.filter(s=>s.brand==='Mel One').length}</strong> / 14</span><span>核心 Ellis <strong>{coreSites.filter(s=>s.brand==='Ellis').length}</strong> / 10</span><Badge>商业站 {commercialSites.length} · 归属待确认 {commercialSites.filter(s=>s.brand==='待确认').length}</Badge></div></div>
 <section className="panel"><div className="panel-head"><div><h2>站点台账 <span className="count-label">{sites.length}</span></h2><p>24核心站＋2商业站；分类、城市与实际品牌分别核对</p></div><div className="toolbar"><select aria-label="站点分类筛选" value={portfolio} onChange={e=>setPortfolio(e.target.value)}><option value="all">全部分类 · {citySites.length}站</option><option value="core">核心站 · {citySites.filter(s=>!isCommercial(s)).length}站</option><option value="commercial">商业站 · {citySites.filter(isCommercial).length}站</option></select><select aria-label="品牌筛选" value={brand} onChange={e=>setBrand(e.target.value)}>{['全部品牌','Mel One','Ellis','待确认'].map(o=><option key={o}>{o}</option>)}</select><select aria-label="台账状态筛选" value={confirmed} onChange={e=>setConfirmed(e.target.value)}>{['全部状态','已确认','待确认'].map(o=><option key={o}>{o}</option>)}</select></div></div><div className="table-wrap"><table className="data-table sites-table"><thead><tr><th>站点 / 域名</th><th>品牌</th><th>城市</th><th>核心服务</th><th>页面 / 收录</th><th>当前状态</th><th>负责人</th><th>操作</th></tr></thead><tbody>{sites.map(s=><tr key={s.id}><td><button className="site-cell" onClick={()=>setDetail(s)}><span className={`site-icon ${s.domain?'has-domain':''}`}><Globe2 size={17}/></span><span><strong>{s.domain||'待补录域名'}</strong><small className="mono">{s.code} <span>· {portfolioLabel(s)} · {s.confirmed?'资料已确认':'资料待确认'}</span></small></span></button></td><td><Badge tone={s.brand==='待确认'?'neutral':'green'}>{s.brand}</Badge></td><td>{CITY_LABELS[s.city]}</td><td>{s.service||<span className="muted">待补录</span>}</td><td><span className="table-primary">{s.pageStatus}</span><small className="table-secondary">{s.indexStatus}</small></td><td><Badge>{s.status}</Badge></td><td>{s.assignee||<span className="muted">未分配</span>}</td><td><button className="btn btn-small btn-ghost" onClick={()=>setEdit(s)}>编辑 <ChevronRight size={13}/></button></td></tr>)}</tbody></table></div>{!sites.length&&<Empty icon={Search} title="没有匹配的站点" text="调整分类、城市、品牌或搜索条件。"/>}<div className="table-footer"><span>显示 {sites.length} 个站点 · 核心 {sites.filter(s=>!isCommercial(s)).length} · 商业 {sites.filter(isCommercial).length}</span><span>全部：13 / 3 / 10 · 核心：12 / 3 / 9（布里斯班 / 墨尔本 / 悉尼）</span></div></section>
 {edit&&<RecordForm title={`${edit.code} · 站点资料`} initial={edit} fields={fields} onClose={()=>setEdit(null)} onSave={v=>save('sites',v)} extra={<div className="notice"><BookOpen size={17}/>依据实际站群清单补全；已有历史线索需重新核对。</div>}/>}
 {detail&&<Modal title={detail.domain||`${detail.code} · 站点档案`} onClose={()=>setDetail(null)} wide><div className="modal-body"><div className="detail-header"><span className="site-icon large"><Globe2 size={25}/></span><div><h3>{detail.service||'核心服务待补录'}</h3><p>{CITY_LABELS[detail.city]} · {portfolioLabel(detail)} · {detail.brand} · {detail.code}</p></div><Badge>{detail.status}</Badge></div><dl className="detail-grid">{[['Owner页面',detail.ownerUrl],['页面状态',detail.pageStatus],['收录状态',detail.indexStatus],['内链状态',detail.internalLinks],['站点地图',detail.sitemap],['负责人',detail.assignee],['当前阶段',detail.stage],['下一步',detail.nextStep]].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{safeUrl(v)?<a href={safeUrl(v)} target="_blank" rel="noreferrer">{v}<ExternalLink size={12}/></a>:v||'待补录'}</dd></div>)}</dl><div className="detail-section"><h3>关联记录</h3><div className="detail-counts">{[['Owner 候选与对应',state.mappings.filter(m=>m.siteId===detail.id).length,'mappings'],['审计观察',state.issues.filter(m=>m.siteId===detail.id&&m.recordKind!=='recommendation').length,'issues'],['外链任务',state.backlinks.filter(m=>m.siteId===detail.id).length,'backlinks'],['来源档案原始行',state.archiveInventory?state.archiveInventory.filter(row=>row.siteId===detail.id).reduce((total,row)=>total+row.rowCount,0):'待载入','archives'],['来源指标库存',metricInventory(state).filter(m=>m.siteId===detail.id).reduce((total,m)=>total+m.recordCount,0),'coverage']].map(([label,count,v])=><button key={String(v)} onClick={()=>{setDetail(null);go(String(v),{siteId:detail.id,...(v==='mappings'?{mappingTab:'owners' as const}:{})});}}><strong>{count}</strong><span>{label}</span></button>)}</div></div><div className="detail-section"><h3>来源与补充</h3><EvidenceLink value={detail.evidence}/><p className="muted">{detail.notes||'暂无补充记录'}</p><SiteProvenance site={detail}/></div></div><div className="modal-footer"><span className="muted">记录最近状态，验证以证据为准</span><button className="btn btn-primary" onClick={()=>{setEdit(detail);setDetail(null);}}>编辑站点资料</button></div></Modal>}
 </div>;
}

function siteOptions(state:AppState){return [{value:'',label:'选择站点'},...state.sites.map(s=>({value:s.id,label:`${s.code} · ${s.domain||'待补录域名'} · ${portfolioLabel(s)}`}))];}
const relationshipNames:Record<string,string>={candidate:'Owner 候选',observed:'已观察对应',confirmed:'已确认对应'};
export function MappingEditor({initial,state,onClose,onSave}:{initial:Mapping;state:AppState;onClose:()=>void;onSave:(record:Mapping)=>Promise<boolean>}){
 const fields=(value:Mapping):FieldDef[]=>[
  {key:'siteId',label:'站点',type:'select',options:siteOptions(state),required:true},
  {key:'city',label:'服务城市',type:'select',options:CITIES.map(city=>({value:city,label:CITY_LABELS[city]}))},
  {key:'relationshipState',label:'对应关系状态',type:'select',options:Object.entries(relationshipNames).map(([value,label])=>({value,label}))},
  {key:'observedAt',label:'来源观察日期 / 时间',help:'保留来源原始时间，不替换为导入日期。'},
  {key:'query',label:'Query / 候选主题词',required:true,wide:true},
  {key:'page',label:'Page · 实际落地页',type:'url',required:value.relationshipState!=='candidate',wide:true,help:value.relationshipState==='candidate'?'未取得联合数据时留空，不用 Owner 填充。':'填写联合数据中实际对应的 Page。'},
  {key:'owner',label:'Owner · 主题承接页',type:'url',required:true,wide:true},
  {key:'topic',label:'核心主题',required:true},{key:'intent',label:'用户意图',required:true},
  {key:'evidence',label:'GSC / SERP 证据链接',type:'url',wide:true},
  {key:'winnerProtected',label:'胜出URL保护',type:'checkbox',disabled:value.relationshipState==='candidate',placeholder:value.relationshipState==='candidate'?'Owner 候选不能启用胜出保护':'保护此 Owner URL；变更须说明保护例外',wide:true},
  {key:'sourceNote',label:'原始来源说明',type:'textarea',wide:true},{key:'notes',label:'核对记录',type:'textarea',wide:true}
 ];
 const normalize=(value:Mapping)=>({...value,winnerProtected:value.relationshipState==='candidate'?false:value.winnerProtected});
 return <RecordForm title="Query → Page → Owner" initial={{...initial,relationshipState:initial.relationshipState||'observed'}} fields={fields} normalize={normalize} onClose={onClose} onSave={onSave} extra={<div className="notice">题库中的词项属于规划输入，不能据此认定用户实际搜索。独立 Query 与 Page 表不能推断联合关系；Owner 候选保留待核对状态。</div>}/>;
}
export function QueryOwnerView(props:AppActions&{initialSiteId?:string;initialTab?:QueryOwnerTab;go?:NavigateView}){
 const {state,city,initialSiteId='',initialTab='query'}=props;
 const [tab,setTab]=useState<QueryOwnerTab>(initialTab),[siteId,setSiteId]=useScopedSiteId(state,city,initialSiteId);
 const ids=new Set(state.sites.filter(site=>(city==='全部城市'||site.city===city)&&(!siteId||site.id===siteId)).map(site=>site.id));
 const inventory=metricInventory(state).filter(row=>row.source==='GSC'&&ids.has(row.siteId));
 const complete=Array.isArray(state.metricInventory)||!state.stateIsPartial;
 const count=(grain:Metric['grain'])=>complete?inventory.filter(row=>row.grain===grain).reduce((sum,row)=>sum+row.recordCount,0).toLocaleString('zh-CN'):'待核对';
 const owners=state.mappings.filter(row=>ids.has(row.siteId)).length;
 const tabs:{id:QueryOwnerTab;label:string;count:string}[]=[{id:'query',label:'实际 Query',count:count('query')},{id:'page',label:'实际 Page',count:count('page')},{id:'joint',label:'联合证据',count:count('query_page')},{id:'owners',label:'Owner 候选',count:String(owners)}];
 return <div className="stack">{props.go&&<div className="toolbar" style={{flexWrap:'wrap'}}><LatestSiteSnapshotLink go={props.go} siteId={siteId}/><span className="muted">独立查看站点区间总量；不是 Query × Page / Owner 证据。</span></div>}<div className="tab-row" aria-label="原始查询与页面归属视图" style={{flexWrap:'wrap'}}>{tabs.map(item=><button key={item.id} className={`tab-button ${tab===item.id?'active':''}`} aria-pressed={tab===item.id} onClick={()=>setTab(item.id)}>{item.label}<span className="count-label">{item.count}</span></button>)}</div>
  <div className="notice"><Info size={18}/><div><strong>实际搜索记录与 Owner 候选分开查看</strong><p>Query / Page 是已保存原始记录，包含不同日期和来源窗口，不代表去重后的查询或页面总数。单独两表不会推断联合关系；候选也不会自动获得确认或胜出保护。上方为所选站点范围的库存，文字搜索作用于下方明细。</p></div></div>
  {tab==='owners'?<MappingsView {...props} selectedSiteId={siteId} onSiteIdChange={setSiteId}/>:<MetricRecordsView key={tab} state={state} city={city} search={props.search} toast={props.toast} fixedSource="GSC" fixedGrain={tab==='joint'?'query_page':tab} selectedSiteId={siteId} onSiteIdChange={setSiteId} title={tab==='query'?'GSC 实际 Query 原始记录':tab==='page'?'GSC 实际 Page 原始记录':'Query × Page 原始联合证据'} emptyText={tab==='joint'?'当前筛选库存无原始联合明细。已有历史报告的取数记述与真正保存的原始行分开核对；不将独立 Query / Page 拼成联合证据。':undefined}/>}
 </div>;
}

export function MappingsView({state,city,search,save,selectedSiteId='',onSiteIdChange}:AppActions&{selectedSiteId?:string;onSiteIdChange?:(siteId:string)=>void}) {
 const [edit,setEdit]=useState<Mapping|null>(null),[conflictsOnly,setConflictsOnly]=useState(false),[relationship,setRelationship]=useState('all');
 const conflicts=detectConflicts(state.mappings),conflictIds=new Set(conflicts.flatMap(conflict=>conflict.mappings.map(mapping=>mapping.id)));
 const rows=state.mappings.filter(mapping=>(city==='全部城市'||mapping.city===city)&&(!selectedSiteId||mapping.siteId===selectedSiteId)&&(!conflictsOnly||conflictIds.has(mapping.id))&&(relationship==='all'||(mapping.relationshipState||'observed')===relationship)&&(!search||JSON.stringify(mapping).toLowerCase().includes(search.toLowerCase())));
 const create=()=>setEdit({id:uid('map'),siteId:'',query:'',page:'',owner:'',topic:'',intent:'',city:city==='全部城市'?'Brisbane':city as any,evidence:'',notes:'',winnerProtected:false,relationshipState:'observed',observedAt:'',sourceNote:''});
 return <div className="stack">
  <div className="ownership-guide"><span><span className="relation-icon"><Search size={18}/></span><b>Query</b><small>实测查询或候选主题词</small></span><span><span className="relation-icon"><FileText size={18}/></span><b>Page</b><small>联合数据中的实际落地页</small></span><span><span className="relation-icon green"><Target size={18}/></span><b>Owner</b><small>候选或已确认承接页</small></span><p>按来源区分关系状态<br/>保留历史日期与核对依据</p></div>
  <div className="notice notice-amber">历史题库与工作单中的主题词不是已证实的用户实际搜索。未取得 Query × Page 联合数据时，Page 保持空白，Owner 仅作候选。</div>
  <section className="panel"><div className="panel-head"><div><h2>查询与页面归属 <span className="count-label">{rows.length}</span></h2><p>跨站重叠是核对线索，结论需要实际搜索证据</p></div><div className="toolbar" style={{flexWrap:'wrap'}}>{onSiteIdChange&&<select aria-label="Owner 候选站点筛选" value={selectedSiteId} onChange={event=>onSiteIdChange(event.target.value)}><option value="">全部站点</option>{state.sites.filter(site=>city==='全部城市'||site.city===city).map(site=><option key={site.id} value={site.id}>{site.code} · {site.domain}</option>)}</select>}<select aria-label="对应关系状态筛选" value={relationship} onChange={event=>setRelationship(event.target.value)}><option value="all">全部关系</option>{Object.entries(relationshipNames).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select><button className={`btn btn-secondary ${conflictsOnly?'selected':''}`} onClick={()=>setConflictsOnly(!conflictsOnly)}><Filter size={15}/>主题冲突候选 {conflicts.length}</button><button className="btn btn-primary" onClick={create}><Plus size={16}/>新增对应关系</button></div></div>
   {rows.length?<div className="table-wrap"><table className="data-table"><thead><tr><th>Query / 主题</th><th>站点 / 城市</th><th>Page → Owner</th><th>关系 / 保护</th><th>来源与日期</th><th>操作</th></tr></thead><tbody>{rows.map(mapping=><tr key={mapping.id}><td><strong>{mapping.query}</strong><small className="table-secondary">{mapping.topic} · {mapping.intent}</small></td><td><span className="mono cell-url">{siteLabel(state,mapping.siteId)}</span><small className="table-secondary">{CITY_LABELS[mapping.city]}</small></td><td>{mapping.page?<a className="cell-url mono" href={safeUrl(mapping.page)} target="_blank" rel="noreferrer">{mapping.page}</a>:<span className="muted">未取得联合数据</span>}<span className="owner-link"><a className="cell-url mono" href={safeUrl(mapping.owner)} target="_blank" rel="noreferrer">{mapping.owner}</a></span></td><td><div className="badge-stack"><Badge tone={mapping.relationshipState==='confirmed'?'green':'neutral'}>{relationshipNames[mapping.relationshipState||'observed']}</Badge>{mapping.relationshipState!=='candidate'&&mapping.winnerProtected&&<Badge tone="green">胜出URL已保护</Badge>}{conflictIds.has(mapping.id)&&<Badge tone="amber">跨站主题待核对</Badge>}{mapping.page&&mapping.page!==mapping.owner&&<Badge>Page 与 Owner 不同</Badge>}</div></td><td><span className="table-secondary">来源日期：{mapping.observedAt||'未注明'}</span><EvidenceLink value={mapping.evidence}/>{mapping.sourceNote&&<details style={{marginTop:6,maxWidth:280}}><summary className="muted">查看来源说明</summary><p className="cell-wrap" style={{whiteSpace:'pre-wrap'}}>{mapping.sourceNote}</p></details>}</td><td><button className="btn btn-small btn-ghost" onClick={()=>setEdit(mapping)}>编辑</button></td></tr>)}</tbody></table></div>:<Empty icon={Link2} title={conflictsOnly?'暂无跨站冲突候选':'尚无符合筛选的对应记录'} text="可保留历史 Owner 候选；实际对应关系需要 Query × Page 和核对证据。" action={!conflictsOnly&&<button className="btn btn-secondary" onClick={create}>新增对应关系 </button>}/>}
  </section>{edit&&<MappingEditor initial={edit} state={state} onClose={()=>setEdit(null)} onSave={value=>save('mappings',value)}/>}
 </div>;
}
export function IssueEditor({initial,state,onClose,onSave}:{initial:Issue;state:AppState;onClose:()=>void;onSave:(record:Issue)=>Promise<boolean>}){
 const fields=(value:Issue):FieldDef[]=>[
  {key:'siteId',label:'站点',type:'select',options:siteOptions(state),required:true},
  {key:'recordKind',label:'记录性质',type:'select',options:[{value:'observed',label:'已观察记录'},{value:'recommendation',label:'历史建议 / 待复核'}]},
  {key:'scope',label:'记录范围',type:'select',options:[{value:'page',label:'页面范围'},{value:'site',label:'站点范围'}]},
  {key:'type',label:'问题 / 建议类型',type:'select',options:ISSUE_TYPES},
  {key:'page',label:'问题页面 URL',type:'url',required:value.scope!=='site',wide:true,help:value.scope==='site'?'站点范围允许留空；确定实际目标页面后再补充。':'页面范围必须保留实际 URL。'},
  {key:'severity',label:'来源优先级',type:'select',options:['高','中','低']},{key:'status',label:'记录状态',type:'select',options:STATUSES},
  {key:'depth',label:'点击深度',type:'number',help:'未采集则留空。'},{key:'inlinks',label:'内链入度',type:'number',help:'只有实际核实时才能填 0。'},
  {key:'assignee',label:'负责人'},{key:'observedAt',label:'原始观察日期',type:'date',required:value.recordKind!=='recommendation',help:value.recordKind==='recommendation'?'历史建议没有实际观察日时留空，文件日期不能代替页面观察日。':'填写实际观察日期；未知不能标为已观察记录。'},
  {key:'evidence',label:'审计 / 验证证据链接',type:'url',wide:true},{key:'sourceNote',label:'原始来源说明',type:'textarea',wide:true},
  {key:'nextStep',label:'下一步',type:'textarea',wide:true,required:true},{key:'notes',label:'检查细节',type:'textarea',wide:true}
 ];
 return <RecordForm title="审计观察与历史建议" initial={{...initial,recordKind:initial.recordKind||'observed',scope:initial.scope||'page'}} fields={fields} onClose={onClose} onSave={onSave} extra={<div className="notice">历史建议保留原始状态，需重新复核后才能认定为当前问题。“已验证”需要实际证据；正式站修复仍通过变更批次记录确认与验证。</div>}/>;
}
export function IssuesView({state,city,search,save,initialType,onCreateChange,initialSiteId=''}:AppActions&{initialType:string;onCreateChange:()=>void;initialSiteId?:string}) {
 const [type,setType]=useState(initialType),[status,setStatus]=useState('全部状态'),[kind,setKind]=useState('all'),[edit,setEdit]=useState<Issue|null>(null),[selected,setSelected]=useState<string[]>([]),[busy,setBusy]=useState(false);
 const [siteId,setSiteId]=useScopedSiteId(state,city,initialSiteId);
 const rows=state.issues.filter(issue=>(city==='全部城市'||findSite(state,issue.siteId)?.city===city)&&(!siteId||issue.siteId===siteId)&&(kind==='all'||(issue.recordKind||'observed')===kind)&&(type==='全部问题'||issue.type===type||(type==='深度≥4'&&issue.depth!==null&&issue.depth>=4)||(type==='孤岛页'&&issue.inlinks===0))&&(status==='全部状态'||issue.status===status)&&(!search||`${JSON.stringify(issue)} ${siteLabel(state,issue.siteId)}`.toLowerCase().includes(search.toLowerCase())));
 const create=()=>setEdit({id:uid('issue'),siteId:'',page:'',type:'已发现未收录',severity:'中',status:'待执行',assignee:'',evidence:'',nextStep:'',depth:null,inlinks:null,observedAt:today(),notes:'',recordKind:'observed',scope:'page',sourceNote:''});
 const batch=async()=>{const issues=state.issues.filter(issue=>selected.includes(issue.id));if(!issues.length)return;setBusy(true);try{const change:Change={id:uid('change'),title:`复核与处理批次 · ${issues.length}项`,siteIds:[...new Set(issues.map(issue=>issue.siteId))],pages:[...new Set(issues.map(issue=>issue.page).filter(Boolean))],issueIds:issues.map(issue=>issue.id),stage:'审计',status:'待执行',assignee:issues[0].assignee,before:issues.map(issue=>`${issue.recordKind==='recommendation'?'历史建议，待复核':'来源观察'}（${issue.observedAt}） ${issue.page||siteLabel(state,issue.siteId)}：${issue.type}`).join('\n'),after:'',reason:issues.map(issue=>issue.nextStep).filter(Boolean).join('\n'),criteria:'',rollbackPlan:'',evidence:issues[0].evidence,protectedOverride:'',createdAt:new Date().toISOString(),executedAt:'',verifiedAt:'',approvalBy:'',approvedAt:'',approvalNote:'',dryRunResult:'',executionEvidence:'',verificationEvidence:'',rollbackEvidence:''};if(await save('changes',change)){setSelected([]);onCreateChange();}}finally{setBusy(false);}};
 return <div className="stack"><div className="notice">已观察记录按来源日期阅读；历史建议是待复核工作单，不能据此断言新故障。URL 审计档案中的健康或未知状态资源不自动计入问题。</div>
  <div className="issue-filter-pills">{['全部问题','已发现未收录','已抓取未收录','孤岛页','深度≥4','软404','多版本200'].map(value=><button key={value} className={type===value?'active':''} onClick={()=>setType(value)}>{value}</button>)}</div>
  <section className="panel"><div className="panel-head"><div><h2>审计观察与建议 <span className="count-label">{rows.length}</span></h2><p>保留记录性质、原始日期与实际核验依据</p></div><button className="btn btn-primary" onClick={create}><Plus size={16}/>录入记录</button></div>
   <div className="filterbar"><div className="toolbar" style={{flexWrap:'wrap'}}><Filter size={15}/><select aria-label="问题站点筛选" value={siteId} onChange={event=>setSiteId(event.target.value)}><option value="">全部站点</option>{state.sites.filter(site=>city==='全部城市'||site.city===city).map(site=><option key={site.id} value={site.id}>{site.code} · {site.domain}</option>)}</select><select aria-label="记录性质筛选" value={kind} onChange={event=>setKind(event.target.value)}><option value="all">全部性质</option><option value="observed">已观察记录</option><option value="recommendation">历史建议 / 待复核</option></select><select aria-label="问题类型筛选" value={type} onChange={event=>setType(event.target.value)}>{['全部问题',...ISSUE_TYPES].map(value=><option key={value}>{value}</option>)}</select><select aria-label="问题状态筛选" value={status} onChange={event=>setStatus(event.target.value)}>{['全部状态',...STATUSES].map(value=><option key={value}>{value}</option>)}</select></div><button className="btn btn-secondary btn-small" disabled={!selected.length||busy} onClick={batch}><FolderKanban size={14}/>建立复核批次{selected.length>0?`（${selected.length}）`:''}</button></div>
   {rows.length?<div className="table-wrap"><table className="data-table"><thead><tr><th><input aria-label="选择当前全部记录" type="checkbox" checked={rows.length>0&&rows.every(issue=>selected.includes(issue.id))} onChange={event=>setSelected(event.target.checked?[...new Set([...selected,...rows.map(issue=>issue.id)])]:selected.filter(id=>!rows.some(issue=>issue.id===id)))}/></th><th>性质 / 类型 / URL</th><th>站点 / 来源日期</th><th>来源优先级</th><th>深度 / 入度</th><th>状态 / 负责人</th><th>来源与证据</th><th>操作</th></tr></thead><tbody>{rows.map(issue=><tr key={issue.id}><td><input aria-label={`选择 ${issue.type} ${issue.page||siteLabel(state,issue.siteId)}`} type="checkbox" checked={selected.includes(issue.id)} onChange={event=>setSelected(event.target.checked?[...selected,issue.id]:selected.filter(id=>id!==issue.id))}/></td><td><Badge tone={issue.recordKind==='recommendation'?'neutral':'amber'}>{issue.recordKind==='recommendation'?'历史建议 · 待复核':'已观察记录'}</Badge><strong className="table-primary" style={{marginTop:5}}>{issue.type}</strong>{issue.page?<a className="cell-url mono table-secondary" href={safeUrl(issue.page)} target="_blank" rel="noreferrer">{issue.page}</a>:<small className="table-secondary">{issue.scope==='site'?'站点范围 · 未指定页面':'页面待补录'}</small>}</td><td><span className="cell-url mono">{siteLabel(state,issue.siteId)}</span><small className="table-secondary">来源日期：{issue.observedAt||'未注明'}</small><small className="table-secondary">{issue.scope==='site'?'站点范围':'页面范围'}</small></td><td><Badge tone={issue.recordKind==='recommendation'?'neutral':undefined}>{issue.severity}</Badge></td><td>{num(issue.depth)} / {num(issue.inlinks)}</td><td><Badge>{issue.status}</Badge>{issue.recordKind==='recommendation'&&<small className="table-secondary">来源状态，待重新核对</small>}<small className="table-secondary">{issue.assignee||'未分配'}</small></td><td><EvidenceLink value={issue.evidence}/>{issue.sourceNote&&<details style={{marginTop:6,maxWidth:280}}><summary className="muted">查看来源说明</summary><p className="cell-wrap" style={{whiteSpace:'pre-wrap'}}>{issue.sourceNote}</p></details>}</td><td><button className="btn btn-small btn-ghost" onClick={()=>setEdit(issue)}>编辑</button></td></tr>)}</tbody></table></div>:<Empty icon={ShieldCheck} title="没有符合筛选的观察或建议" text="分别记录实际审计观察和待复核的历史工作单。" action={<button className="btn btn-secondary" onClick={create}>录入记录 </button>}/>}
  </section>{edit&&<IssueEditor initial={edit} state={state} onClose={()=>setEdit(null)} onSave={value=>save('issues',value)}/>}
 </div>;
}
function BaselinesView({state,city,search,save}:AppActions) {
 const [edit,setEdit]=useState<Baseline|null>(null),[protectedOnly,setProtectedOnly]=useState(false);const rows=state.baselines.filter(b=>(city==='全部城市'||findSite(state,b.siteId)?.city===city)&&(!protectedOnly||b.protected)&&(!search||JSON.stringify(b).toLowerCase().includes(search.toLowerCase())));
 const create=()=>setEdit({id:uid('serp'),siteId:'',query:'',url:'',position:null,date:today(),device:'移动设备',location:'',evidence:'',protected:false,notes:''});
 const fields:FieldDef[]=[{key:'siteId',label:'站点',type:'select',options:siteOptions(state),required:true},{key:'date',label:'观察日期',type:'date',required:true},{key:'query',label:'Query',required:true,wide:true},{key:'url',label:'SERP 观察 URL',type:'url',required:true,wide:true},{key:'position',label:'SERP 排名',type:'number',help:'实际观察值；未采集则留空。'},{key:'device',label:'设备',type:'select',options:['移动设备','桌面设备','平板设备']},{key:'location',label:'查询地区',required:true},{key:'evidence',label:'SERP 截图 / 证据链接',type:'url',required:true},{key:'protected',label:'胜出URL保护',type:'checkbox',placeholder:'保护这个已经验证的胜出 URL',wide:true},{key:'notes',label:'观察说明',type:'textarea',wide:true}];
 return <div className="stack"><div className="notice notice-green"><ShieldCheck size={20}/><div><strong>让已胜出的 URL 稳定承接需求</strong><p>保护记录会在变更流程中检查；修改受保护页面需填写保护例外并重新人工确认。</p></div></div><section className="panel"><div className="panel-head"><div><h2>SERP 基线 <span className="count-label">{rows.length}</span></h2><p>保留日期、设备、地区与截图来源</p></div><div className="toolbar"><button className={`btn btn-secondary ${protectedOnly?'selected':''}`} onClick={()=>setProtectedOnly(!protectedOnly)}><LockKeyhole size={15}/>仅胜出URL</button><button className="btn btn-primary" onClick={create}><Plus size={16}/>新增基线</button></div></div>{rows.length?<div className="table-wrap"><table className="data-table"><thead><tr><th>Query / URL</th><th>站点</th><th>排名</th><th>日期 / 设备 / 地区</th><th>保护</th><th>证据</th><th>操作</th></tr></thead><tbody>{rows.map(b=><tr key={b.id}><td><strong>{b.query}</strong><a className="cell-url mono table-secondary" href={safeUrl(b.url)} target="_blank" rel="noreferrer">{b.url}</a></td><td className="mono">{siteLabel(state,b.siteId)}</td><td><strong className="rank-value">{num(b.position,1)}</strong></td><td>{b.date}<small className="table-secondary">{b.device} · {b.location}</small></td><td>{b.protected?<Badge tone="green">已保护</Badge>:<Badge>未启用</Badge>}</td><td><EvidenceLink value={b.evidence}/></td><td><button className="btn btn-small btn-ghost" onClick={()=>setEdit(b)}>编辑</button></td></tr>)}</tbody></table></div>:<Empty icon={Target} title="记录第一条 SERP 基线" text="用实际搜索结果与截图建立观察起点，再标记需要保护的胜出 URL。" action={<button className="btn btn-secondary" onClick={create}>新增基线 </button>}/>}</section>{edit&&<RecordForm title="SERP 基线与URL保护" initial={edit} fields={fields} onClose={()=>setEdit(null)} onSave={v=>save('baselines',v)}/>}</div>;
}
function BacklinksView({state,city,search,save,initialSiteId=''}:AppActions&{initialSiteId?:string}) {
 const [edit,setEdit]=useState<Backlink|null>(null),[status,setStatus]=useState('全部状态'),[siteId,setSiteId]=useScopedSiteId(state,city,initialSiteId);
 const rows=state.backlinks.filter(b=>(city==='全部城市'||findSite(state,b.siteId)?.city===city)&&(!siteId||b.siteId===siteId)&&(status==='全部状态'||b.status===status)&&(!search||JSON.stringify(b).toLowerCase().includes(search.toLowerCase())));
 const create=()=>setEdit({id:uid('link'),siteId:'',platform:'',targetUrl:'',kind:'本地目录',status:'待执行',assignee:'',evidence:'',nextStep:'',observedAt:today(),notes:''});
 const fields:FieldDef[]=[{key:'siteId',label:'目标站点',type:'select',options:siteOptions(state),required:true},{key:'platform',label:'平台 / 来源',required:true},{key:'targetUrl',label:'目标页面 URL',type:'url',required:true,wide:true},{key:'kind',label:'外链形式',type:'select',options:['本地目录','行业目录','上下文链接','评论回复','图片链接','品牌提及','其他免费资源']},{key:'status',label:'任务状态',type:'select',options:STATUSES},{key:'assignee',label:'负责人'},{key:'observedAt',label:'记录日期',type:'date',required:true},{key:'evidence',label:'已发布链接 / 核验凭据',type:'url',wide:true},{key:'nextStep',label:'下一步',type:'textarea',wide:true},{key:'notes',label:'执行与审核记录',type:'textarea',wide:true}];
 return <section className="panel"><div className="panel-head"><div><h2>免费外链任务 <span className="count-label">{rows.length}</span></h2><p>管理平台、目标页面、发布证据与后续核验</p></div><div className="toolbar"><select aria-label="外链站点筛选" value={siteId} onChange={event=>setSiteId(event.target.value)}><option value="">全部站点</option>{state.sites.filter(site=>city==='全部城市'||site.city===city).map(site=><option key={site.id} value={site.id}>{site.code} · {site.domain}</option>)}</select><select aria-label="外链状态筛选" value={status} onChange={e=>setStatus(e.target.value)}>{['全部状态',...STATUSES].map(t=><option key={t}>{t}</option>)}</select><button className="btn btn-primary" onClick={create}><Plus size={16}/>新增任务</button></div></div>{rows.length?<div className="table-wrap"><table className="data-table"><thead><tr><th>平台 / 形式</th><th>目标站点 / 页面</th><th>状态</th><th>负责人</th><th>发布证据</th><th>下一步</th><th>操作</th></tr></thead><tbody>{rows.map(b=><tr key={b.id}><td><strong>{b.platform}</strong><small className="table-secondary">{b.kind}</small></td><td><span className="mono">{siteLabel(state,b.siteId)}</span><a className="cell-url mono table-secondary" href={safeUrl(b.targetUrl)} target="_blank" rel="noreferrer">{b.targetUrl}</a></td><td><Badge>{b.status}</Badge></td><td>{b.assignee||'未分配'}</td><td><EvidenceLink value={b.evidence}/></td><td className="cell-wrap">{b.nextStep||'待补充'}</td><td><button className="btn btn-small btn-ghost" onClick={()=>setEdit(b)}>编辑</button></td></tr>)}</tbody></table></div>:<Empty icon={ArrowUpRight} title="把外链推进情况记录下来" text="免费资源优先；发布、审核与回复结果分别写入任务证据。" action={<button className="btn btn-secondary" onClick={create}>建立外链任务 </button>}/>} {edit&&<RecordForm title="外链任务" initial={edit} fields={fields} onClose={()=>setEdit(null)} onSave={v=>save('backlinks',v)}/>}</section>;
}
export function EventsView({state,search,city}:AppActions) {
 const [kind,setKind]=useState('全部记录'),[detail,setDetail]=useState<any>(null);const names:Record<string,string>={sites:'站点台账',mappings:'Query与Owner',issues:'审计观察与建议',metrics:'指标数据',changes:'变更批次',baselines:'SERP基线',backlinks:'外链任务',imports:'数据导入',audits:'URL 审计档案'};
 const rows=state.events.filter(e=>(kind==='全部记录'||e.entity===kind)&&(!search||JSON.stringify(e).toLowerCase().includes(search.toLowerCase()))&&(city==='全部城市'||[e.before,e.after].some(v=>{try{const r=JSON.parse(v);return r.city===city||findSite(state,r.siteId)?.city===city||r.siteIds?.some((id:string)=>findSite(state,id)?.city===city);}catch{return false;}})));
 return <section className="panel"><div className="panel-head"><div><h2>操作记录 <span className="count-label">{rows.length}</span></h2><p>时间、操作者与修改内容按已载入范围展示</p></div><select aria-label="操作记录分类" value={kind} onChange={e=>setKind(e.target.value)}><option>全部记录</option>{Object.entries(names).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></div>{state.stateIsPartial&&<div className="notice notice-amber" style={{margin:'0 20px 16px'}}>当前仅载入最近 {state.events.length} 条操作记录（{state.eventTotal===undefined?'工作区总数未载入':`工作区共 ${state.eventTotal} 条`}）。筛选仅作用于已载入范围，不代表完整历史。</div>}{rows.length?<div className="table-wrap"><table className="data-table"><thead><tr><th>操作时间</th><th>操作</th><th>记录类型</th><th>操作者</th><th>说明</th><th>对照</th></tr></thead><tbody>{rows.map(e=><tr key={e.id}><td className="mono">{shortDate(e.timestamp)}</td><td><Badge>{e.action}</Badge></td><td>{names[e.entity]||e.entity}</td><td>{e.actor}</td><td className="cell-wrap">{e.note||'—'}</td><td><button className="btn btn-small btn-ghost" onClick={()=>setDetail(e)}>查看前后</button></td></tr>)}</tbody></table></div>:<Empty icon={FileClock} title={state.events.length?'当前已载入范围没有匹配记录':'尚未载入操作记录'} text={state.stateIsPartial?'本页只显示最近记录，调整筛选或重新加载后核对。':'保存资料、导入数据和推进工作流后，操作记录会自动显示。 '}/>}{detail&&<Modal title="修改前后对照" onClose={()=>setDetail(null)} wide><div className="modal-body"><div className="notice"><span>{shortDate(detail.timestamp)} · {detail.actor} · {detail.action}</span></div><div className="compare-grid"><div className="compare-box"><h3>修改前</h3><pre>{prettyRecord(detail.before)}</pre></div><div className="compare-box"><h3>修改后</h3><pre>{prettyRecord(detail.after)}</pre></div></div></div></Modal>}</section>;
}
const FIELD_NAMES:Record<string,string>={id:'记录ID',siteId:'站点ID',siteIds:'关联站点',code:'站点编号',domain:'域名',brand:'品牌',city:'城市',service:'核心服务',ownerUrl:'Owner页面',pageStatus:'页面状态',indexStatus:'收录状态',internalLinks:'内链状态',sitemap:'站点地图',assignee:'负责人',evidence:'证据链接',stage:'当前阶段',nextStep:'下一步',status:'状态',confirmed:'已核对',notes:'补充记录',query:'Query',page:'Page',owner:'Owner',topic:'主题',intent:'意图',winnerProtected:'胜出URL保护',type:'问题类型',severity:'优先级',depth:'点击深度',inlinks:'内链入度',observedAt:'发现日期',source:'数据来源',grain:'数据粒度',dateStart:'开始日期',dateEnd:'结束日期',clicks:'点击',impressions:'展示',position:'排名',conversions:'GA4转化',forms:'表单线索',calls:'电话线索',device:'设备',country:'国家',searchType:'搜索类型',channel:'渠道',importedAt:'导入时间',batchId:'导入批次',title:'标题',pages:'页面范围',issueIds:'问题范围',before:'修改前',after:'修改后',reason:'变更原因',criteria:'验收标准',rollbackPlan:'回滚方案',protectedOverride:'保护例外',createdAt:'创建时间',executedAt:'执行时间',verifiedAt:'验证时间',approvalBy:'确认人',approvedAt:'确认时间',approvalNote:'确认记录',dryRunResult:'dry run结果',executionEvidence:'执行证据',verificationEvidence:'验证证据',rollbackEvidence:'回滚证据',url:'URL',date:'观察日期',location:'地区',protected:'已保护',platform:'平台',targetUrl:'目标URL',kind:'外链形式',name:'导入名称',rowCount:'记录数量',skipped:'跳过数量',note:'说明'};
Object.assign(FIELD_NAMES,{property:'资源标识',dateTimezone:'数据日期时区',observedAt:'原始观测时间',sourceNote:'原始来源说明',coverageVerified:'日覆盖已核实',provenanceNotes:'资料来源沿革',relationshipState:'对应关系状态',recordKind:'记录性质',scope:'记录范围',sessions:'GA4 会话',activeUsers:'GA4 活跃用户',views:'GA4 浏览量',keyEvents:'GA4 关键事件',exactHosts:'确切主机筛选',dataState:'数据状态',aggregationRole:'汇总角色',snapshotId:'来源快照编号',referenceReason:'参照原因',sourceStatus:'来源状态',sourceColumn:'原始列名',searchAppearance:'搜索外观',contentType:'内容类型',statusCode:'HTTP 状态码',httpStatus:'HTTP 响应状态',indexability:'可索引性',indexabilityStatus:'可索引状态说明',metaDescription:'页面描述',h1:'一级标题',metaRobots:'页面机器人指令',xRobotsTag:'响应机器人指令',canonicalUrl:'canonical URL',redirectUrl:'重定向 URL',redirectType:'重定向类型',noindex:'noindex 指令',folderDepth:'目录深度',uniqueInlinks:'去重内链入度',outlinks:'外链出度',uniqueOutlinks:'去重外链出度',wordCount:'字数',responseTime:'响应时间',sitemapState:'站点地图状态',gscIndexStatus:'GSC 收录状态',actualAuditAt:'原始抓取时间',auditTimezone:'抓取时区',sourceObservedAt:'来源观察时间',sourceFile:'来源文件',sourceSheet:'来源表',sourceRow:'来源行号',sourceFileSha256:'来源校验值',rawFields:'原始字段',isHtml:'HTML 内容'});
const valueNames:Record<string,Record<string,string>>={portfolio:{core:'核心站',commercial:'商业站'},relationshipState:relationshipNames,recordKind:{observed:'已观察记录',recommendation:'历史建议 / 待复核'},scope:{site:'站点范围',page:'页面范围'},grain:{site:'站级',query:'独立 Query',page:'独立 Page',query_page:'Query × Page'},aggregationRole:{primary:'主汇总',reference:'参照记录'},dataState:{final:'完整期（来源标记）',partial:'暂定',unknown:'未注明'}};
function prettyRecord(value:string){if(!value)return'无记录';try{const record=JSON.parse(value);if(record===null)return'无记录';return Object.entries(record).map(([key,value])=>`${key==='portfolio'?'站点分类':FIELD_NAMES[key]||key}：${valueNames[key]?.[String(value)]|| (Array.isArray(value)?value.join('、'):value===null?'—':typeof value==='boolean'?(value?'是':'否'):String(value)||'—')}`).join('\n');}catch{return value;}}
