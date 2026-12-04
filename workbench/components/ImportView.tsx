'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowRight, CheckCircle2, Database, Download, FileSpreadsheet, FolderInput, Plus, ShieldCheck, Upload, X } from 'lucide-react';
import type { AppActions, AppState, Entity, Metric } from '@/lib/types';
import { CITIES, CITY_LABELS, TOTAL_SITE_COUNT, uid } from '@/lib/types';
import { downloadText } from '@/lib/codex-export';
import MetricRecordsView,{MetricProvenance} from './MetricRecordsView';

export const LATEST_SITE_SNAPSHOT_SEARCH='GSC 變更後（PT）';
export type MetricRecordPreset='latest-site-snapshot';
type ImportEntity = Exclude<Entity,'changes'|'archives'>;
type FieldSpec = {key:string;label:string;aliases?:string[]};
const specs:Record<ImportEntity,FieldSpec[]>={
 audits:[{key:'siteId',label:'站点 ID',aliases:['站点编号','Site ID']},{key:'domain',label:'域名',aliases:['Domain']},{key:'url',label:'URL',aliases:['Address','地址']},{key:'snapshotId',label:'快照 ID'},{key:'statusCode',label:'HTTP 状态码',aliases:['Status Code']},{key:'httpStatus',label:'HTTP 状态说明',aliases:['Status']},{key:'contentType',label:'内容类型',aliases:['Content Type']},{key:'isHtml',label:'HTML 页面'},{key:'indexability',label:'可索引性原值',aliases:['Indexability']},{key:'indexabilityStatus',label:'可索引性说明原值',aliases:['Indexability Status']},{key:'title',label:'页面标题',aliases:['Title 1']},{key:'metaDescription',label:'页面描述',aliases:['Meta Description 1']},{key:'h1',label:'一级标题',aliases:['H1-1']},{key:'metaRobots',label:'页面抓取指令',aliases:['Meta Robots 1']},{key:'xRobotsTag',label:'响应头抓取指令',aliases:['X-Robots-Tag 1']},{key:'noindex',label:'明确 noindex'},{key:'canonicalUrl',label:'canonical URL',aliases:['Canonical Link Element 1']},{key:'redirectUrl',label:'跳转目标 URL',aliases:['Redirect URL']},{key:'redirectType',label:'跳转类型',aliases:['Redirect Type']},{key:'depth',label:'点击深度',aliases:['Crawl Depth']},{key:'folderDepth',label:'目录深度',aliases:['Folder Depth']},{key:'inlinks',label:'入链数',aliases:['Inlinks']},{key:'uniqueInlinks',label:'唯一入链数',aliases:['Unique Inlinks']},{key:'outlinks',label:'出链数',aliases:['Outlinks']},{key:'uniqueOutlinks',label:'唯一出链数',aliases:['Unique Outlinks']},{key:'wordCount',label:'字数',aliases:['Word Count']},{key:'responseTime',label:'响应时间',aliases:['Response Time']},{key:'sitemapState',label:'站点地图状态'},{key:'gscIndexStatus',label:'GSC 收录状态'},{key:'actualAuditAt',label:'原始爬取时间',aliases:['Crawl Timestamp']},{key:'auditTimezone',label:'原始爬取时区'},{key:'sourceObservedAt',label:'来源上传时间'},{key:'sourceFile',label:'原始文件'},{key:'sourceSheet',label:'原始工作表'},{key:'sourceRow',label:'原始行号'},{key:'sourceFileSha256',label:'来源 SHA256'},{key:'evidence',label:'证据链接'},{key:'sourceNote',label:'来源说明'},{key:'rawFields',label:'全部原始字段'}],
 sites:[{key:'id',label:'站点 ID'},{key:'code',label:'站点编号',aliases:['编号']},{key:'domain',label:'域名',aliases:['Domain','Website']},{key:'brand',label:'品牌'},{key:'city',label:'城市'},{key:'service',label:'核心服务'},{key:'ownerUrl',label:'Owner 页面',aliases:['Owner','Owner URL']},{key:'pageStatus',label:'页面状态'},{key:'indexStatus',label:'收录状态'},{key:'internalLinks',label:'内链状态'},{key:'sitemap',label:'站点地图状态'},{key:'assignee',label:'负责人'},{key:'evidence',label:'证据链接'},{key:'stage',label:'当前阶段'},{key:'nextStep',label:'下一步'},{key:'status',label:'状态'},{key:'confirmed',label:'已确认归属'},{key:'notes',label:'备注'}],
 metrics:[{key:'siteId',label:'站点 ID',aliases:['站点编号','Site ID','Site']},{key:'domain',label:'域名',aliases:['Domain']},{key:'source',label:'来源'},{key:'grain',label:'数据粒度'},{key:'dateStart',label:'开始日期',aliases:['Date','日期','Start Date']},{key:'dateEnd',label:'结束日期',aliases:['End Date']},{key:'query',label:'Query',aliases:['Top queries','热门查询','查询','搜索查询']},{key:'page',label:'Page',aliases:['Top pages','热门网页','网页','Landing page','Landing page + query string','Landing page + query string and screen class','着陆页','着陆页 + 查询字符串','落地页','URL']},{key:'clicks',label:'点击',aliases:['Clicks','点击次数']},{key:'impressions',label:'展示',aliases:['Impressions','展示次数','曝光']},{key:'position',label:'排名',aliases:['Position','Average Position','平均排名']},{key:'conversions',label:'GA4 转化',aliases:['Conversions','Key events','关键事件','转化次数']},{key:'forms',label:'表单线索',aliases:['Forms','Form leads']},{key:'calls',label:'电话线索',aliases:['Calls','Phone leads']},{key:'device',label:'设备',aliases:['Device','Device category']},{key:'country',label:'国家',aliases:['Country']},{key:'searchType',label:'搜索类型',aliases:['Search type']},{key:'channel',label:'渠道',aliases:['Channel','Session default channel group','Default channel group']},{key:'evidence',label:'证据链接'}],
 issues:[{key:'siteId',label:'站点 ID',aliases:['站点编号','Site ID']},{key:'page',label:'Page',aliases:['URL','Address','地址','网页']},{key:'type',label:'问题类型',aliases:['Issue','问题','Type']},{key:'severity',label:'优先级'},{key:'status',label:'状态'},{key:'assignee',label:'负责人'},{key:'evidence',label:'证据链接'},{key:'nextStep',label:'下一步'},{key:'depth',label:'点击深度',aliases:['Crawl Depth','Depth']},{key:'inlinks',label:'内链入度',aliases:['Unique Inlinks','Inlinks']},{key:'observedAt',label:'观察日期',aliases:['日期','Date']},{key:'notes',label:'备注'}],
 mappings:[{key:'siteId',label:'站点 ID',aliases:['站点编号','Site ID']},{key:'query',label:'Query',aliases:['查询','Top queries']},{key:'page',label:'Page',aliases:['URL','落地页','网页']},{key:'owner',label:'Owner',aliases:['Owner 页面','Owner URL']},{key:'topic',label:'主题'},{key:'intent',label:'意图'},{key:'city',label:'城市'},{key:'evidence',label:'证据链接'},{key:'winnerProtected',label:'胜出 URL 保护'},{key:'notes',label:'备注'}],
 baselines:[{key:'siteId',label:'站点 ID',aliases:['站点编号','Site ID']},{key:'query',label:'Query',aliases:['查询']},{key:'url',label:'胜出 URL',aliases:['URL','Page']},{key:'position',label:'排名',aliases:['Position']},{key:'date',label:'基线日期',aliases:['Date','日期']},{key:'device',label:'设备',aliases:['Device']},{key:'location',label:'搜索地区'},{key:'evidence',label:'证据链接'},{key:'protected',label:'保护 URL'},{key:'notes',label:'备注'}],
 backlinks:[{key:'siteId',label:'站点 ID',aliases:['站点编号','Site ID']},{key:'platform',label:'平台'},{key:'targetUrl',label:'目标 URL',aliases:['URL']},{key:'kind',label:'外链类型'},{key:'status',label:'状态'},{key:'assignee',label:'负责人'},{key:'evidence',label:'证据链接'},{key:'nextStep',label:'下一步'},{key:'observedAt',label:'观察日期',aliases:['日期','Date']},{key:'notes',label:'备注'}],
};
const entityNames:Record<ImportEntity,string>={sites:'站点台账',metrics:'GSC / GA4 指标',audits:'URL 审计档案',issues:'审计问题',mappings:'Query → Page → Owner',baselines:'SERP 基线',backlinks:'外链任务'};
const grainNames:Record<string,string>={site:'站点汇总',page:'Page 汇总',query:'Query 汇总（未配对 Page）',query_page:'Query × Page'};
specs.audits.unshift({key:'id',label:'档案编号',aliases:['记录 ID']});
specs.metrics.find(f=>f.key==='conversions')!.aliases=['Conversions','转化次数'];
specs.metrics.push(
 {key:'sessions',label:'GA4 会话',aliases:['Sessions','会话']},
 {key:'activeUsers',label:'GA4 活跃用户',aliases:['Active users','活跃用户']},
 {key:'views',label:'GA4 浏览量',aliases:['Views','screenPageViews','浏览量']},
 {key:'keyEvents',label:'GA4 关键事件',aliases:['Key events','关键事件']},
 {key:'aggregationRole',label:'汇总角色'},
 {key:'snapshotId',label:'来源快照 ID'},
 {key:'referenceReason',label:'参照原因'},
 {key:'sourceStatus',label:'原始状态'},
 {key:'sourceColumn',label:'原始列组'},
 {key:'exactHosts',label:'精确主机'},
 {key:'dataState',label:'数据完成状态'},
 {key:'searchAppearance',label:'搜索外观'},
 {key:'property',label:'GSC / GA4 原始资源'},
 {key:'dateTimezone',label:'数据日期时区'},
 {key:'observedAt',label:'原始观测时间'},
 {key:'sourceNote',label:'原始来源说明'},
 {key:'coverageVerified',label:'日覆盖已核实'},
);
specs.sites.push({key:'provenanceNotes',label:'历史资料与来源'});
specs.issues.push({key:'recordKind',label:'记录性质'},{key:'scope',label:'观察范围'},{key:'sourceNote',label:'来源说明'});
specs.mappings.push({key:'relationshipState',label:'关系状态'},{key:'observedAt',label:'观察日期'},{key:'sourceNote',label:'来源说明'});
const normalize=(s:string)=>s.replace(/^\uFEFF/,'').trim().toLowerCase().replace(/[\s_\-]+/g,'');
const isBlank=(v:unknown)=>v===undefined||v===null||String(v).trim()==='';
const stringVal=(v:unknown)=>isBlank(v)?'':String(v).trim();
const boolVal=(v:unknown)=>['true','1','是','已确认','保护','yes'].includes(stringVal(v).toLowerCase());
export function getImportRecordId(row:Record<string,unknown>,mapping:Record<string,string>){return stringVal(mapping.id?row[mapping.id]:row.id);}
export function inferAuditHtml(raw:unknown,contentType:string):boolean|null{
 if(isBlank(raw))return contentType.trim()?/^(?:text\/html|application\/xhtml\+xml)(?:;|$)/i.test(contentType):null;
 const flag=stringVal(raw).toLowerCase();
 if(!['true','false','1','0','是','否','yes','no'].includes(flag))throw new Error('HTML 页面只接受是/否、true/false，未知请留空。');
 return ['true','1','是','yes'].includes(flag);
}
export function switchMetricSource(metric:Metric,source:Metric['source']):Metric{
 const grain=source==='GA4'&&['query','query_page'].includes(metric.grain)?'site':metric.grain;
 return {...metric,source,grain,query:source==='GA4'?'':metric.query,page:['site','query'].includes(grain)?'':metric.page,searchType:source==='GSC'?'web':'',channel:'',clicks:null,impressions:null,position:null,conversions:null,forms:null,calls:null,sessions:null,activeUsers:null,views:null,keyEvents:null,property:'',exactHosts:[],dateTimezone:'',observedAt:'',sourceNote:'',sourceStatus:'',sourceColumn:'',searchAppearance:'',dataState:'unknown',coverageVerified:false};
}
function numeric(v:unknown):number|null{if(isBlank(v))return null;const s=String(v).trim().replace(/,/g,'');return Number(s);}

// RFC 4180-style CSV/TSV parser. Newlines inside quoted cells remain intact.
export function parseDelimited(text:string,delimiter=','):string[][]{
 const rows:string[][]=[];let row:string[]=[],cell='',quoted=false,closed=false;
 text=text.replace(/^\uFEFF/,'');
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(quoted){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else cell+=c;continue;}
  if(c==='"'&&cell===''){quoted=true;continue;}
  if(c===delimiter){row.push(cell);cell='';closed=false;continue;}
  if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(v=>v.trim()!==''))rows.push(row);row=[];cell='';closed=false;continue;}
  if(closed&&c.trim()!=='')throw new Error('引号结束后出现了无法解析的字符，请检查 CSV 格式。');
  if(!closed)cell+=c;
 }
 if(quoted)throw new Error('CSV 包含未闭合的引号。');
 row.push(cell);if(row.some(v=>v.trim()!==''))rows.push(row);
 return rows;
}
function parseFile(text:string,name:string,entity:ImportEntity):{headers:string[];rows:Record<string,unknown>[]} {
 if(!text.trim())return {headers:[],rows:[]};
 if(name.toLowerCase().endsWith('.json')||['[','{'].includes(text.trim()[0])){
  const parsed=JSON.parse(text);const data=Array.isArray(parsed)?parsed:parsed[entity]??(parsed.entity===entity?parsed.records:undefined);
  if(!Array.isArray(data))throw new Error(`JSON 需要是记录数组，或包含 ${entity} 数组的对象。审批与日志记录不可导入。`);
  if(data.some(r=>!r||typeof r!=='object'||Array.isArray(r)))throw new Error('JSON 的每一项都必须是记录对象。');
  return {headers:[...new Set(data.flatMap(r=>Object.keys(r)))],rows:data};
 }
 const firstLine=text.split(/\r?\n/)[0];
 const delimiter=name.toLowerCase().endsWith('.tsv')||(!firstLine.includes(',')&&firstLine.includes('\t'))?'\t':',';
 // Official analytics exports may start with comment metadata.
 const clean=text.replace(/^\uFEFF/,'').replace(/^(?:#[^\n]*\n)+/,'');
 const rows=parseDelimited(clean,delimiter);if(!rows.length)return {headers:[],rows:[]};
 const headers=rows.shift()!.map(h=>h.trim());
 if(headers.some(h=>!h))throw new Error('有列缺少表头，请补齐表头后导入。');
 if(new Set(headers.map(normalize)).size!==headers.length)throw new Error('文件包含重复表头，请先将列名称改为唯一。');
 return {headers,rows:rows.map((r,i)=>{if(r.length!==headers.length)throw new Error(`第 ${i+2} 行的列数与表头不一致。`);return Object.fromEntries(headers.map((h,j)=>[h,r[j]]));})};
}
function autoMap(headers:string[],fields:FieldSpec[]){return Object.fromEntries(fields.map(f=>[f.key,headers.find(h=>[f.key,f.label,...f.aliases||[]].some(a=>normalize(a)===normalize(h)))||'']));}
function safeCSVCell(v:unknown){let s=String(v??'');if(/^\s*[=+\-@]/.test(s)||/^[\t\r]/.test(s))s="'"+s;return `"${s.replace(/"/g,'""')}"`;}
function blankMetric(siteId=''):Metric{return {id:uid('metric'),siteId,source:'GSC',grain:'site',dateStart:'',dateEnd:'',query:'',page:'',clicks:null,impressions:null,position:null,conversions:null,forms:null,calls:null,device:'',country:'',searchType:'web',channel:'',evidence:'',importedAt:'',batchId:''};}
function siteLabel(state:AppState,id:string){const s=state.sites.find(s=>s.id===id);return s?`${s.code} · ${s.domain||'域名待补录'}`:id||'未指定';}

export default function ImportView({state,reload,save,remove,toast,city,search,initialSiteId='',recordPreset}:AppActions&{initialSiteId?:string;recordPreset?:MetricRecordPreset}){
 const [entity,setEntity]=useState<ImportEntity>('metrics'),[name,setName]=useState(''),[raw,setRaw]=useState(''),[mapping,setMapping]=useState<Record<string,string>>({});
 const [source,setSource]=useState<'GSC'|'GA4'>('GSC'),[grain,setGrain]=useState<Metric['grain']>('site'),[siteId,setSiteId]=useState(''),[start,setStart]=useState(''),[end,setEnd]=useState(''),[evidence,setEvidence]=useState('');
 const [busy,setBusy]=useState(false),[result,setResult]=useState<{ok:boolean;errors?:string[];warnings?:string[];added?:number;skipped?:number;error?:string}|null>(null),[accepted,setAccepted]=useState(false),[manual,setManual]=useState<Metric|null>(null);
 const [manualExisting,setManualExisting]=useState(false);
 const busyRef=useRef(busy);busyRef.current=busy;
 const fileRef=useRef<HTMLInputElement>(null);
 const parsed=useMemo(()=>{try{return {...parseFile(raw,name,entity),error:''};}catch(e){return {headers:[],rows:[],error:e instanceof Error?e.message:'文件解析失败'};}},[raw,name,entity]);
 useEffect(()=>{setMapping(autoMap(parsed.headers,specs[entity]));},[parsed.headers,entity]);
 useEffect(()=>{setResult(null);setAccepted(false);},[mapping,entity,source,grain,siteId,start,end,evidence,raw,state.revision]);
 useEffect(()=>{if(!manual)return;const previous=document.activeElement as HTMLElement|null;const dialog=()=>document.getElementById('metric-title')?.closest('[role=dialog]');const nodes=()=>Array.from(dialog()?.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href],[tabindex="0"]')||[]).filter(n=>n.offsetParent!==null);const timer=window.setTimeout(()=>nodes()[0]?.focus(),0);const f=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!busyRef.current)setManual(null);if(e.key==='Tab'){const items=nodes(),first=items[0],last=items[items.length-1];if(!first)return;if(e.shiftKey&&(document.activeElement===first||!dialog()?.contains(document.activeElement))){e.preventDefault();last?.focus();}else if(!e.shiftKey&&(document.activeElement===last||!dialog()?.contains(document.activeElement))){e.preventDefault();first.focus();}}};document.addEventListener('keydown',f);return()=>{window.clearTimeout(timer);document.removeEventListener('keydown',f);if(previous?.isConnected)previous.focus();};},[!!manual]);
 const built=useMemo(()=>{
  const errors:string[]=[];
  if(parsed.rows.length>1000)errors.push('每次最多导入 1000 行，请按站点或日期拆分文件。');
  const records=parsed.rows.slice(0,1000).map((row,index)=>{
   const v=(key:string)=>mapping[key]?row[mapping[key]]:undefined;
   const line=`第 ${index+2} 行`;
   let sid=stringVal(v('siteId'))||siteId;
   if(sid&&!state.sites.some(s=>s.id===sid)){sid=state.sites.find(s=>s.code.toLowerCase()===sid.toLowerCase()||s.domain.toLowerCase()===sid.toLowerCase())?.id||sid;}
   if(!sid&&stringVal(v('domain')))sid=state.sites.find(s=>s.domain.toLowerCase()===stringVal(v('domain')).replace(/^https?:\/\//,'').replace(/\/$/,'').toLowerCase())?.id||'';
   const currentSite=state.sites.find(s=>s.id===sid);
   if(entity!=='sites'&&!currentSite)errors.push(`${line}：无法匹配站点，请映射站点 ID / 编号，或选择默认站点。`);
   const ev=stringVal(v('evidence'))||evidence;
   const numberField=(key:string)=>{const n=numeric(v(key));if(n!==null&&(!Number.isFinite(n)||n<0))errors.push(`${line}：${specs[entity].find(f=>f.key===key)?.label||key} 需要非负数字或留空。`);return n;};
   const nativeId=getImportRecordId(row,mapping);
   const base={id:nativeId||uid(entity),siteId:sid,evidence:ev};
   const cityValue=stringVal(v('city'));
   const city=(CITIES.find(c=>c===cityValue||CITY_LABELS[c]===cityValue)||currentSite?.city||'') as any;
   if(entity==='metrics'){
    const rsource=(stringVal(v('source'))||source).toUpperCase();const rawGrain=stringVal(v('grain'))||grain;const rgrain=({'站点汇总':'site','Page 汇总':'page','页面汇总':'page','Query × Page':'query_page','Query→Page':'query_page','Query 汇总（未配对 Page）':'query'} as Record<string,string>)[rawGrain]||rawGrain;
    const ds=stringVal(v('dateStart'))||start;const de=stringVal(v('dateEnd'))||end||(mapping.dateStart?ds:'');
    const query=stringVal(v('query'));let page=stringVal(v('page'));
    if(page.startsWith('/')&&currentSite?.domain)page=`https://${currentSite.domain}${page}`;
    if(page==='(not set)'||page==='（未设置）')errors.push(`${line}：Page 未设置，不能分配给具体落地页。`);
    if(!ds||!de)errors.push(`${line}：需要完整的开始与结束日期。`);
    if(rgrain==='query_page'&&(!query||!page))errors.push(`${line}：Query × Page 必须同时提供真实 Query 和 Page；不能从分开的报告推断对应关系。`);
    if(rgrain==='query'&&(!query||page||rsource!=='GSC'))errors.push(`${line}：独立 Query 只允许 GSC，Query 必填，Page 必须留空。`);
    if(rgrain==='page'&&!page)errors.push(`${line}：Page 汇总需要真实 Page。`);
    if(rgrain==='site'&&(query||page))errors.push(`${line}：文件含有 Query 或 Page，请选用对应粒度；Query 单表不能当作站点汇总。`);
    if(rgrain==='page'&&query)errors.push(`${line}：文件同时有 Query 和 Page，请选择 Query × Page 粒度。`);
    const nums=Object.fromEntries(['clicks','impressions','position','conversions','forms','calls','sessions','activeUsers','views','keyEvents'].map(k=>{const n=numeric(v(k));if(n!==null&&(!Number.isFinite(n)||n<0))errors.push(`${line}：${specs.metrics.find(f=>f.key===k)?.label} 需要非负数字或留空。`);return [k,n];}));
    if(rsource==='GSC'&&(nums.clicks===null||nums.impressions===null))errors.push(`${line}：GSC 需要点击和展示指标，真实零值请填写 0。`);
    if(rsource==='GA4'&&['conversions','forms','calls','sessions','activeUsers','views','keyEvents'].every(k=>nums[k]===null))errors.push(`${line}：GA4 至少需要一个真实指标；关键事件不自动等于表单或电话线索。`);
    const provenance:Record<string,unknown>={};
    for(const key of ['property','dateTimezone','observedAt','sourceNote','aggregationRole','snapshotId','referenceReason','sourceStatus','sourceColumn','dataState','searchAppearance'])if(!isBlank(v(key)))provenance[key]=stringVal(v(key));
    if(!isBlank(v('exactHosts'))){const hosts=v('exactHosts');provenance.exactHosts=Array.isArray(hosts)?hosts:String(hosts).split(/[,;\n、]/).map(s=>s.trim()).filter(Boolean);}
    if(!isBlank(v('coverageVerified'))){const flag=stringVal(v('coverageVerified')).toLowerCase();if(!['true','false','1','0','是','否','yes','no'].includes(flag))errors.push(`${line}：日覆盖已核实只能填写是/否或 true/false。`);else provenance.coverageVerified=['true','1','是','yes'].includes(flag);}
    return {...blankMetric(sid),...base,source:rsource,grain:rgrain,dateStart:ds,dateEnd:de,query,page,...nums,device:stringVal(v('device')),country:stringVal(v('country')),searchType:stringVal(v('searchType'))||(rsource==='GSC'?'web':''),channel:stringVal(v('channel')),...provenance};
   }
   if(entity==='sites'){
    const id=stringVal(v('id')),code=stringVal(v('code')),domain=stringVal(v('domain'));
    const existing=state.sites.find(s=>(id&&s.id===id)||(code&&s.code.toLowerCase()===code.toLowerCase())||(domain&&s.domain===domain));
    if(!existing)errors.push(`${line}：请用已有站点编号或站点 ID 匹配 ${TOTAL_SITE_COUNT} 站台账，避免新增重复槽位。`);
    const updates=Object.fromEntries(specs.sites.filter(f=>mapping[f.key]&&f.key!=='id').map(f=>[f.key,f.key==='confirmed'?boolVal(v(f.key)):stringVal(v(f.key))]));
    return {...existing,...updates,id:existing?.id||id||uid('site'),city:city||existing?.city||'',evidence:ev||existing?.evidence||''};
   }
   if(entity==='audits'){
    const fields=Object.fromEntries(specs.audits.filter(field=>!['id','siteId','domain','rawFields','sourceRow','isHtml','noindex','statusCode','depth','folderDepth','inlinks','uniqueInlinks','outlinks','uniqueOutlinks','wordCount','responseTime'].includes(field.key)).map(field=>[field.key,stringVal(v(field.key))]));
    const numbers=Object.fromEntries(['statusCode','depth','folderDepth','inlinks','uniqueInlinks','outlinks','uniqueOutlinks','wordCount','responseTime'].map(key=>[key,numberField(key)]));
    const contentType=stringVal(v('contentType'));
    if(!fields.snapshotId)errors.push(`${line}：审计档案需要稳定的快照 ID，以便区分历史来源。`);
    if(!fields.url)errors.push(`${line}：审计档案必须填写原始 URL。`);
    let rawFields:unknown=v('rawFields');
    if(typeof rawFields==='string'&&rawFields.trim()){try{rawFields=JSON.parse(rawFields);}catch{errors.push(`${line}：全部原始字段须为有效 JSON 对象。`);}}
    if(!rawFields)rawFields=Object.fromEntries(Object.entries(row).filter(([key])=>key!=='rawFields'));
    if(typeof rawFields!=='object'||Array.isArray(rawFields))errors.push(`${line}：全部原始字段须为对象。`);
    const noindexRaw=v('noindex'),noindex=isBlank(noindexRaw)?null:boolVal(noindexRaw);
    if(!isBlank(noindexRaw)&&!['true','false','1','0','是','否','yes','no'].includes(stringVal(noindexRaw).toLowerCase()))errors.push(`${line}：明确 noindex 只接受是/否、true/false，未知请留空。`);
    let isHtml:boolean|null=null;try{isHtml=inferAuditHtml(v('isHtml'),contentType);}catch(error){errors.push(`${line}：${error instanceof Error?error.message:'HTML 分类无效'}`);}
    return {...base,...fields,evidence:ev,...numbers,isHtml,noindex,sourceFile:fields.sourceFile||name,sourceRow:numberField('sourceRow')??index+2,rawFields};
   }
   if(entity==='issues')return {...base,page:stringVal(v('page')),type:stringVal(v('type'))||'其他技术SEO',severity:stringVal(v('severity'))||'中',status:stringVal(v('status'))||'待执行',assignee:stringVal(v('assignee')),nextStep:stringVal(v('nextStep')),depth:numberField('depth'),inlinks:numberField('inlinks'),observedAt:stringVal(v('observedAt'))||start,notes:stringVal(v('notes')),recordKind:stringVal(v('recordKind'))||undefined,scope:stringVal(v('scope'))||undefined,sourceNote:stringVal(v('sourceNote'))||undefined};
   if(entity==='mappings')return {...base,query:stringVal(v('query')),page:stringVal(v('page')),owner:stringVal(v('owner')),topic:stringVal(v('topic')),intent:stringVal(v('intent')),city,evidence:ev,winnerProtected:boolVal(v('winnerProtected')),notes:stringVal(v('notes')),relationshipState:stringVal(v('relationshipState'))||undefined,observedAt:stringVal(v('observedAt'))||undefined,sourceNote:stringVal(v('sourceNote'))||undefined};
   if(entity==='baselines')return {...base,query:stringVal(v('query')),url:stringVal(v('url')),position:numberField('position'),date:stringVal(v('date'))||start,device:stringVal(v('device')),location:stringVal(v('location')),protected:boolVal(v('protected')),notes:stringVal(v('notes'))};
   return {...base,platform:stringVal(v('platform')),targetUrl:stringVal(v('targetUrl')),kind:stringVal(v('kind'))||'站点链接',status:stringVal(v('status'))||'待执行',assignee:stringVal(v('assignee')),nextStep:stringVal(v('nextStep')),observedAt:stringVal(v('observedAt'))||start,notes:stringVal(v('notes'))};
  });
  return {records,errors:[...new Set(errors)]};
 },[parsed.rows,mapping,entity,source,grain,siteId,start,end,evidence,state.sites,name]);
 async function loadFile(file:File){if(!/\.(csv|tsv|json)$/i.test(file.name)){toast('请选择 CSV、TSV 或 JSON 文件',true);return;}if(file.size>3*1024*1024){toast('每个文件最多 3 MB，请拆分后导入',true);return;}setName(file.name);setRaw(await file.text());setResult(null);}
 function template(){const fields=specs[entity].filter(f=>f.key!=='id');const content='\uFEFF'+fields.map(f=>safeCSVCell(f.label)).join(',')+'\r\n';downloadText(`${TOTAL_SITE_COUNT}站_${entityNames[entity].replaceAll('/','_').replaceAll('→','_')}_导入模板.csv`,content,'text/csv;charset=utf-8');}
 async function previewImport(commit=false){setBusy(true);try{if(commit&&(!result?.ok||!accepted))return;const res=await fetch('/api/import',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({entity,records:built.records,name:name||'手动粘贴数据',evidence,dryRun:!commit,revision:state.revision})});const data:any=await res.json();if(!res.ok||!data.ok){if(res.status===409)await reload();setResult({...data,ok:false});if(!data.errors?.length)toast(data.error||'数据预检失败',true);return;}if(commit){await reload();toast(`已写入 ${data.added??built.records.length} 条记录，跳过 ${data.skipped??0} 条重复记录`);setRaw('');setName('');setResult(null);setAccepted(false);}else setResult(data);}catch(e){toast(e instanceof Error?e.message:'导入失败',true);}finally{setBusy(false);}}
 function backup(){downloadText(`${TOTAL_SITE_COUNT}站SEO_工作区摘要_${new Date().toISOString().slice(0,10)}.json`,JSON.stringify({exportedAt:new Date().toISOString(),...state},null,2),'application/json;charset=utf-8');toast(state.stateIsPartial?'已导出主汇总、台账、流程及最近200条操作；完整指标请使用筛选记录导出。':'已导出当前数据、流程与证据记录');}
 async function saveManual(e:React.FormEvent){e.preventDefault();if(!manual)return;setBusy(true);try{if(await save('metrics',manual)){setManual(null);toast('指标已保存');}}finally{setBusy(false);}}
 const fieldLabels=new Map(specs[entity].map(f=>[f.key,f.label]));
 const previewFields=(entity==='metrics'?['siteId','dateStart','dateEnd','query','page',source==='GSC'?'clicks':'sessions',source==='GSC'?'impressions':'keyEvents']:entity==='audits'?['siteId','url','statusCode','indexability','depth','actualAuditAt']:entity==='sites'?['code','domain','brand','city','service']:entity==='issues'?['siteId','page','type','status','depth']:entity==='mappings'?['siteId','query','page','owner']:entity==='baselines'?['siteId','query','url','position','date']:['siteId','platform','targetUrl','status']);
 const allErrors=[...built.errors,...result?.errors||[]];
 if(recordPreset==='latest-site-snapshot')return <div className="stack">
  <div className="notice"><ShieldCheck size={19}/><div><strong>本次补充区间快照（只读）</strong><p>这是来源区间总量，不是等长环比结果。截止日是统计区间结束日期，观测日是原始取数时间，两者不同，均保留来源时区。日期与覆盖站点以匹配记录原值为准，不代表全部站点均已齐全。reference 不与主汇总相加，也不能作为 Query × Page 对应或 Owner 归属证据。</p><p>已预设 GSC · 站点汇总 · 历史参照，并定位“{LATEST_SITE_SNAPSHOT_SEARCH}”。上方搜索和下方筛选均可修改；本入口仅查看或导出，不写入或修改记录。</p></div></div>
  <MetricRecordsView state={state} city={city} search={search} toast={toast} initialSiteId={initialSiteId} initialFilters={{source:'GSC',grain:'site',role:'reference'}} title="站点来源区间总量" emptyText="当前筛选没有匹配的来源记录；请核对城市、站点、搜索文字与筛选，不能据此判断未导入。日期与观测时间以匹配记录原值为准。"/>
 </div>;
 return <div className="stack">
  <div className="toolbar" style={{justifyContent:'space-between'}}><div><h2 className="section-title">让每一条数据都有来源</h2><p className="section-subtitle">导入真实报表，核对字段，预检后再写入。</p></div><div className="toolbar"><button className="btn btn-secondary" onClick={backup}><Download size={16}/> {state.stateIsPartial?'导出工作区摘要':'导出全部记录'}</button><button className="btn btn-primary" onClick={()=>{setManualExisting(false);setManual(blankMetric(siteId||initialSiteId));}}><Plus size={16}/> 手动录入指标</button></div></div>
  <MetricRecordsView state={state} city={city} search={search} toast={toast} initialSiteId={initialSiteId} onEdit={metric=>{setManualExisting(true);setManual({...metric});}} onDelete={id=>remove('metrics',id)}/>
  <div className="panel"><div className="panel-head"><h3 style={{display:'flex',gap:8,alignItems:'center'}}><FolderInput size={18}/> 数据导入</h3><button className="btn btn-secondary btn-small" onClick={template}><Download size={14}/> 下载空白模板</button></div><div className="panel-body stack">
   <div className="field-grid"><label className="field">数据类型<select value={entity} onChange={e=>setEntity(e.target.value as ImportEntity)}>{Object.entries(entityNames).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label className="field">默认站点<select value={siteId} onChange={e=>setSiteId(e.target.value)}><option value="">由文件中的站点字段匹配</option>{state.sites.map(s=><option key={s.id} value={s.id}>{s.code} · {s.domain||'域名待补录'}</option>)}</select></label></div>
   {entity==='metrics'&&<div className="field-grid"><label className="field">指标来源<select value={source} onChange={e=>{setSource(e.target.value as 'GSC'|'GA4');if(e.target.value==='GA4'&&['query','query_page'].includes(grain))setGrain('site');}}><option>GSC</option><option>GA4</option></select></label><label className="field">数据粒度<select value={grain} onChange={e=>setGrain(e.target.value as Metric['grain'])}><option value="site">站点汇总</option><option value="page">Page 汇总</option>{source==='GSC'&&<><option value="query">Query 汇总（未配对 Page）</option><option value="query_page">Query × Page</option></>}</select></label></div>}
   {entity!=='sites'&&entity!=='audits'&&<div className="field-grid"><label className="field">默认开始 / 观察日期<input type="date" value={start} onChange={e=>setStart(e.target.value)}/></label><label className="field">默认结束日期<input type="date" value={end} onChange={e=>setEnd(e.target.value)}/></label></div>}
   {entity==='audits'&&<div className="notice notice-amber">URL 审计档案保留页面与资源原值。请填写稳定快照 ID、原始爬取时间和证据；时区未知请留空，不把爬虫可索引性转换成 GSC 收录状态。</div>}
   <label className="field">数据来源 / 证据链接<input type="url" value={evidence} onChange={e=>setEvidence(e.target.value)} placeholder="填写原始 GSC、GA4 报表或审计文档链接"/></label>
   <input ref={fileRef} type="file" accept=".csv,.tsv,.json" style={{display:'none'}} onChange={e=>{if(e.target.files?.[0])void loadFile(e.target.files[0]);e.target.value='';}}/>
   <button className="import-dropzone" type="button" onClick={()=>fileRef.current?.click()} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(e.dataTransfer.files[0])void loadFile(e.dataTransfer.files[0]);}} style={{border:'1px dashed #cbbdad',background:'#f6f2e9',borderRadius:12,padding:'27px 20px',width:'100%',cursor:'pointer',textAlign:'center',color:'inherit'}}><Upload size={24} color="#7f4328" style={{margin:'0 auto 10px'}}/><strong style={{display:'block',fontSize:14}}>{name||'点击选择或拖入数据文件'}</strong><span className="muted" style={{display:'block',fontSize:14,marginTop:7}}>CSV、TSV 或 JSON · 每次最多 1000 行</span></button>
   <details><summary className="muted" style={{cursor:'pointer',fontSize:14}}>也可以直接粘贴 CSV / JSON 内容</summary><textarea aria-label="粘贴 CSV 或 JSON 内容" rows={5} value={raw} onChange={e=>{setRaw(e.target.value);setName('粘贴数据.csv');}} style={{width:'100%',marginTop:10,fontFamily:'monospace',fontSize:14}}/></details>
   <div className="notice" style={{display:'flex',gap:9,fontSize:14,lineHeight:1.8}}><ShieldCheck size={17} style={{flexShrink:0,marginTop:2}}/><span>空值保留为空；CTR 根据点击与展示计算。独立的 Query 报告和 Page 报告不会被拼接成对应关系。相同记录跳过，冲突记录在预检中提示。</span></div>
  </div></div>
  {parsed.error&&<div className="notice notice-amber" role="alert"><AlertCircle size={17}/>{parsed.error}</div>}
  {parsed.headers.length>0&&<div className="panel"><div className="panel-head"><h3>字段映射 <span className="muted" style={{fontSize:14,fontWeight:400}}>／ {parsed.rows.length} 行</span></h3><span className="badge badge-neutral">核对后预检</span></div><div className="panel-body"><div className="mapping-grid" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(220px,1fr))',gap:13}}>{specs[entity].map(f=><label key={f.key} className="field" style={{fontSize:14}}>{f.label}<select value={mapping[f.key]||''} onChange={e=>setMapping(m=>({...m,[f.key]:e.target.value}))}><option value="">不映射 / 使用默认值</option>{parsed.headers.map(h=><option key={h} value={h}>{h}</option>)}</select></label>)}</div></div></div>}
  {built.records.length>0&&<div className="panel"><div className="panel-head"><h3>写入预览</h3><span className="muted" style={{fontSize:14}}>显示前 8 行 · 实际共 {built.records.length} 行</span></div><div className="table-wrap" role="region" aria-label="导入写入预览表" tabIndex={0}><table className="data-table"><thead><tr>{previewFields.map(f=><th scope="col" key={f}>{fieldLabels.get(f)||f}</th>)}</tr></thead><tbody>{built.records.slice(0,8).map((r,i)=><tr key={i}>{previewFields.map(f=>{const v=(r as any)[f];return <td key={f} style={{maxWidth:210,whiteSpace:'normal',overflowWrap:'anywhere',fontSize:14}}>{f==='siteId'?siteLabel(state,v):isBlank(v)?<span className="muted">—</span>:String(v)}</td>;})}</tr>)}</tbody></table></div>
   <div className="panel-body stack">{allErrors.length>0&&<div className="notice notice-amber"><strong>需要修正 {allErrors.length} 项</strong><ul style={{paddingLeft:18,marginBottom:0,fontSize:14,lineHeight:1.9}}>{allErrors.slice(0,15).map((e,i)=><li key={i}>{e}</li>)}</ul>{allErrors.length>15&&<p className="muted" style={{fontSize:14}}>其余 {allErrors.length-15} 项请修正同类数据后重新预检。</p>}</div>}
   {result?.error&&!result.errors?.length&&<div className="notice notice-amber" role="alert">{result.error}</div>}
   {result?.warnings?.map((w,i)=><div className="notice notice-amber" key={i}>{w}</div>)}
   {result?.ok&&<div role="status" className="notice notice-green" style={{display:'flex',gap:10,alignItems:'flex-start'}}><CheckCircle2 size={19} color="#7f4328"/><div><strong>预检完成</strong><p style={{margin:'6px 0',fontSize:14}}>可写入 {result.added??built.records.length} 条；跳过 {result.skipped??0} 条相同记录。</p><label style={{display:'flex',gap:8,fontSize:14,lineHeight:1.7}}><input type="checkbox" checked={accepted} onChange={e=>setAccepted(e.target.checked)} style={{marginTop:4}}/>我已核对站点、日期、数据粒度和来源，确认将预览中的记录写入台账。</label></div></div>}
   <div className="form-actions"><button className="btn btn-secondary" onClick={()=>{setRaw('');setName('');setResult(null);}}>清空本次导入</button><button className="btn btn-secondary" disabled={busy||built.errors.length>0} onClick={()=>void previewImport(false)}><FileSpreadsheet size={16}/>{busy?'处理中…':'运行预检'}</button><button className="btn btn-primary" disabled={busy||!result?.ok||!accepted||built.errors.length>0} onClick={()=>void previewImport(true)}><Database size={16}/> 确认写入</button></div>
   </div></div>}
  <div className="panel"><div className="panel-head"><h3>导入记录</h3><span className="muted" style={{fontSize:14}}>每次导入保留来源与数量</span></div>{state.imports.length?<div className="table-wrap" role="region" aria-label="导入记录表" tabIndex={0}><table className="data-table"><thead><tr><th scope="col">文件 / 来源</th><th scope="col">写入记录</th><th scope="col">跳过重复</th><th scope="col">导入时间（悉尼）</th><th scope="col">证据</th></tr></thead><tbody>{[...state.imports].sort((a,b)=>b.importedAt.localeCompare(a.importedAt)).map(b=><tr key={b.id}><td style={{maxWidth:580,whiteSpace:'normal'}}><strong style={{fontSize:14}}>{b.name}</strong><div className="muted" style={{fontSize:14,marginTop:4}}>{entityNames[b.source as ImportEntity]||b.source}</div>{b.note&&<details style={{fontSize:14,marginTop:9}}><summary style={{cursor:'pointer'}}>核对说明与暂存记录</summary><div style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',lineHeight:1.8,marginTop:8,maxHeight:360,overflowY:'auto'}}>{b.note}</div></details>}</td><td>{b.rowCount}</td><td>{b.skipped}</td><td style={{fontSize:14}}>{new Date(b.importedAt).toLocaleString('zh-CN',{timeZone:'Australia/Sydney',hour12:false})}</td><td>{/^https?:\/\//i.test(b.evidence)?<a href={b.evidence} target="_blank" rel="noopener noreferrer">查看来源 ↗</a>:<span className="muted">未附链接</span>}</td></tr>)}</tbody></table></div>:<div className="empty-state" style={{padding:'35px 24px'}}><Database size={25} color="#5f6b76"/><h3>等待第一份真实数据</h3><p>导入后，指标将进入站点比较与复盘视图。</p></div>}</div>
  {manual&&<div className="modal-backdrop" onClick={e=>{if(e.target===e.currentTarget&&!busy)setManual(null);}}><section className="modal" role="dialog" aria-modal="true" aria-labelledby="metric-title" style={{maxWidth:780}}><div className="modal-head"><div><h2 id="metric-title">{manualExisting?'编辑指标记录':'手动录入指标'}</h2><p className="muted">按真实报表口径填写，未获得的指标留空。未编辑的来源字段原样保留。</p></div><button className="btn btn-ghost" aria-label="关闭" onClick={()=>setManual(null)}><X size={20}/></button></div><form onSubmit={saveManual}><div className="modal-body stack">
   <div className="field-grid"><label className="field">站点<select required value={manual.siteId} onChange={e=>setManual({...manual,siteId:e.target.value})}><option value="">选择站点</option>{state.sites.map(s=><option key={s.id} value={s.id}>{s.code} · {s.domain||'域名待补录'}</option>)}</select></label><label className="field">来源<select value={manual.source} onChange={e=>setManual(switchMetricSource(manual,e.target.value as Metric['source']))}><option>GSC</option><option>GA4</option></select></label></div>
   <div className="field-grid"><label className="field">开始日期<input type="date" required value={manual.dateStart} onChange={e=>setManual({...manual,dateStart:e.target.value})}/></label><label className="field">结束日期<input type="date" required value={manual.dateEnd} onChange={e=>setManual({...manual,dateEnd:e.target.value})}/></label></div>
   <label className="field">数据粒度<select value={manual.grain} onChange={e=>setManual({...manual,grain:e.target.value as Metric['grain'],query:['query','query_page'].includes(e.target.value)?manual.query:'',page:['site','query'].includes(e.target.value)?'':manual.page})}>{Object.entries(grainNames).filter(([k])=>manual.source==='GSC'||!['query','query_page'].includes(k)).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
   {['query','query_page'].includes(manual.grain)&&<label className="field">Query<input required value={manual.query} onChange={e=>setManual({...manual,query:e.target.value})}/></label>}
   {['page','query_page'].includes(manual.grain)&&<label className="field">Page<input type="url" required value={manual.page} onChange={e=>setManual({...manual,page:e.target.value})} placeholder="https://…"/></label>}
   <div className="field-grid">{(manual.source==='GSC'?[['clicks','点击'],['impressions','展示'],['position','平均排名']]:[['sessions','GA4 会话'],['activeUsers','GA4 活跃用户（原始区间）'],['views','GA4 浏览量'],['keyEvents','GA4 关键事件'],['conversions','GA4 转化'],['forms','表单线索'],['calls','电话线索']]).map(([k,l])=><label className="field" key={k}>{l}<input type="number" min={k==='position'?1:0} step={['position','conversions','keyEvents'].includes(k)?'any':'1'} value={(manual as any)[k]??''} onChange={e=>setManual({...manual,[k]:e.target.value===''?null:Number(e.target.value)})} placeholder="未获得则留空"/></label>)}</div>
   <div className="field-grid"><label className="field">设备<input value={manual.device} onChange={e=>setManual({...manual,device:e.target.value})} placeholder="留空表示不按设备区分"/></label><label className="field">国家<input value={manual.country} onChange={e=>setManual({...manual,country:e.target.value})} placeholder="与原报表口径一致"/></label>{manual.source==='GSC'?<label className="field">搜索类型<select value={manual.searchType} onChange={e=>setManual({...manual,searchType:e.target.value})}><option value="web">网页搜索</option><option value="image">图片搜索</option><option value="video">视频搜索</option><option value="news">新闻搜索</option><option value="">未区分</option><option value="未提供（原始文件）">未提供（原始文件）</option></select></label>:<label className="field">渠道<input value={manual.channel} onChange={e=>setManual({...manual,channel:e.target.value})} placeholder="原始渠道名称"/></label>}</div>
   <MetricProvenance metric={manual}/>
   <label className="field">证据链接<input type="url" value={manual.evidence} onChange={e=>setManual({...manual,evidence:e.target.value})} placeholder="https://…"/></label>
  </div><div className="modal-footer"><button type="button" className="btn btn-secondary" onClick={()=>setManual(null)}>取消</button><button className="btn btn-primary" disabled={busy}>{busy?'保存中…':manualExisting?'保存修改':'保存指标'}</button></div></form></section></div>}
 </div>;
}
