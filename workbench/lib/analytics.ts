import type { Mapping, Metric } from './types';

type SourceProvenance=Record<string,{properties:string[];timezones:string[];hostSets:string[]}>;
export interface AggregateResult {
  clicks:number|null; impressions:number|null; ctr:number|null; position:number|null;
  conversions:number|null; forms:number|null; calls:number|null; gscRows:number; ga4Rows:number;
  sessions:number|null;activeUsers:number|null;views:number|null;keyEvents:number|null;
  warnings:string[];
  coverage:{gscSites:number;ga4Sites:number;totalSites:number;gscDays:number;ga4Days:number;expectedDays:number;lowerBound:boolean;grains:string[];gscScope:string|null;ga4Scope:string|null;gscUnknownScope:boolean;ga4UnknownScope:boolean;gscUnverifiedCoverage:boolean;ga4UnverifiedCoverage:boolean;gscPartialData:boolean;ga4PartialData:boolean;gscProvenance:SourceProvenance;ga4Provenance:SourceProvenance};
}
const DAY=86400000;
const emptyValues = new Set(['','all','全部','所有','(all)','total','总计','all devices','all device','全部设备','所有设备','全部裝置','所有裝置','全部装置','所有装置','全部設備','所有設備']);
const isTotal=(v:string)=>emptyValues.has((v||'').trim().toLowerCase());
export function isUnknownScopeValue(value:string|null|undefined){return /^(?:未提供|未说明|未說明|未注明|未註明|未知|未核实|未核實|待核实|待核實|待核对|待核對|unknown|not provided|not specified|unspecified)(?:$|[\s(（])/i.test((value||'').trim());}
export function hasUnknownScope(row:Metric){return [row.device,row.country,...(row.source==='GSC'?[row.searchType,row.searchAppearance]:[row.channel])].some(isUnknownScopeValue);}
export function isDefaultMetric(row:Metric){return row.aggregationRole!=='reference'&&row.grain!=='query';}
function scopeSignature(row:Metric){const clean=(v:string|undefined)=>isTotal(v||'')?'':(v||'').trim().toLowerCase();const country=clean(row.country);const searchType=clean(row.searchType);return JSON.stringify([clean(row.device),['au','aus','australia','澳大利亚','澳大利亞','澳洲'].includes(country)?'au':country,row.source==='GSC'?(!searchType||['网页','網頁'].includes(searchType)?'web':searchType):'',row.source==='GA4'?clean(row.channel):'',row.source==='GSC'?clean(row.searchAppearance):'']);}
const totalSignature=(source:string)=>JSON.stringify(['','',source==='GSC'?'web':'','','']);
export function addDays(date:string,days:number){return new Date(Date.parse(`${date}T12:00:00Z`)+days*DAY).toISOString().slice(0,10);}
export function dayCount(start:string,end:string){return Math.round((Date.parse(`${end}T12:00:00Z`)-Date.parse(`${start}T12:00:00Z`))/DAY)+1;}
export function periodPair(end:string,days:number){return {currentStart:addDays(end,1-days),currentEnd:end,previousStart:addDays(end,1-days*2),previousEnd:addDays(end,-days)};}
export function metricDelta(current:number|null,previous:number|null){if(current===null||previous===null)return {absolute:null,relative:null};return {absolute:current-previous,relative:previous===0?null:(current-previous)/previous};}
export function formatMetric(value:number|null,kind='number'){if(value===null||!Number.isFinite(value))return '—';if(kind==='ctr')return `${(value*100).toFixed(2)}%`;if(kind==='position')return value.toFixed(1);return value.toLocaleString('zh-CN',{maximumFractionDigits:2});}
export function latestGscDate(metrics:Metric[],fallback:string){return metrics.filter(r=>r.source==='GSC'&&isDefaultMetric(r)&&validDate(r.dateStart)&&validDate(r.dateEnd)&&r.dateStart<=r.dateEnd).map(r=>r.dateEnd).sort().at(-1)||fallback;}
export function comparisonBlockReason(a:AggregateResult,b:AggregateResult,source:'GSC'|'GA4'):string|null {
  const scopeKey=source==='GSC'?'gscScope':'ga4Scope';
  const unknownKey=source==='GSC'?'gscUnknownScope':'ga4UnknownScope';
  const coverageKey=source==='GSC'?'gscUnverifiedCoverage':'ga4UnverifiedCoverage';
  const partialKey=source==='GSC'?'gscPartialData':'ga4PartialData';
  if(a.coverage[partialKey]||b.coverage[partialKey])return '包含暂定数据，不作完整期比较';
  if(a.coverage[unknownKey]||b.coverage[unknownKey])return '筛选范围未核实，不计算变化率';
  if(a.coverage[coverageKey]||b.coverage[coverageKey])return '日期覆盖未核实，不作完整期比较';
  const rowsKey=source==='GSC'?'gscRows':'ga4Rows';
  if(!a[rowsKey]&&!b[rowsKey])return null;
  if(!a[rowsKey]||!b[rowsKey])return '缺少本期或对照期数据，无法比较';
  const daysKey=source==='GSC'?'gscDays':'ga4Days';
  if(a.coverage[daysKey]!==a.coverage.expectedDays||b.coverage[daysKey]!==b.coverage.expectedDays)return '日期记录未完整覆盖，不作完整期比较';
  const provenanceKey=source==='GSC'?'gscProvenance':'ga4Provenance';
  for(const siteId of new Set([...Object.keys(a.coverage[provenanceKey]),...Object.keys(b.coverage[provenanceKey])])){
    const left=a.coverage[provenanceKey][siteId],right=b.coverage[provenanceKey][siteId];
    if(!left||!right)return '站点覆盖不一致，无法比较';
    if(left.properties.length>1||right.properties.length>1||[...left.properties,...right.properties].some(isUnknownScopeValue)||JSON.stringify(left.properties)!==JSON.stringify(right.properties))return '同站点资源标识不一致或未核实，无法比较';
    if(left.timezones.length>1||right.timezones.length>1||[...left.timezones,...right.timezones].some(isUnknownScopeValue)||JSON.stringify(left.timezones)!==JSON.stringify(right.timezones))return '同站点日期时区不一致或未核实，无法比较';
    if(left.hostSets.length>1||right.hostSets.length>1||JSON.stringify(left.hostSets)!==JSON.stringify(right.hostSets))return '同站点 exact host 筛选不一致，无法比较';
  }
  if(!a.coverage[scopeKey]||!b.coverage[scopeKey])return null;
  const grains=(result:AggregateResult)=>result.coverage.grains.filter(g=>g.includes(`:${source}:`)).sort().join('|');
  return a.coverage[scopeKey]===b.coverage[scopeKey]&&grains(a)===grains(b)?null:'统计口径不一致';
}
export function metricsComparable(a:AggregateResult,b:AggregateResult,source:'GSC'|'GA4'){return comparisonBlockReason(a,b,source)===null;}

function uniqueDays(rows:Metric[]){let count=0;for(const siteId of new Set(rows.map(r=>r.siteId))){const intervals=rows.filter(r=>r.siteId===siteId).map(r=>[Date.parse(`${r.dateStart}T12:00:00Z`),Date.parse(`${r.dateEnd}T12:00:00Z`)]).sort((a,b)=>a[0]-b[0]);let start:number|null=null,end=0;for(const [from,to]of intervals){if(start===null){start=from;end=to;}else if(from<=end+DAY)end=Math.max(end,to);else{count+=Math.round((end-start)/DAY)+1;start=from;end=to;}}if(start!==null)count+=Math.round((end-start)/DAY)+1;}return count;}
function sum(rows:Metric[],key:keyof Metric){const values=rows.map(r=>r[key]).filter((v):v is number=>typeof v==='number'&&Number.isFinite(v));return values.length?values.reduce((a,b)=>a+b,0):null;}
function validDate(value:string){return /^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(`${value}T12:00:00Z`))&&new Date(`${value}T12:00:00Z`).toISOString().slice(0,10)===value;}
function provenance(rows:Metric[]):SourceProvenance {
  const result:SourceProvenance={};
  for(const siteId of new Set(rows.map(r=>r.siteId))){const siteRows=rows.filter(r=>r.siteId===siteId);result[siteId]={properties:[...new Set(siteRows.map(r=>(r.property||'').trim()))].sort(),timezones:[...new Set(siteRows.map(r=>{const timezone=(r.dateTimezone||'').trim().toLowerCase();return ['pt','pacific time','america/los_angeles'].includes(timezone)?'america/los_angeles':timezone;}))].sort(),hostSets:[...new Set(siteRows.map(r=>JSON.stringify([...new Set((r.exactHosts||[]).map(host=>host.trim().toLowerCase()).filter(Boolean))].sort())))].sort()};}
  return result;
}

/** Only complete interval rows from one data grain and one scope are included per source.
 * Unfiltered totals take priority; a single consistent filtered scope is used only if totals
 * are absent. Known consistent scopes take priority over unknown source labels. Reference
 * observations and independent Query tables never enter default aggregation or coverage.
 * Identically labelled unknown scopes can display imported values but never
 * establish comparability. Different scopes, overlapping intervals and mixed grains are
 * never summed; unverified interval coverage does not contribute verified site-days.
 */
export function aggregateMetrics(metrics:Metric[],siteIds:string[],start:string,end:string):AggregateResult {
  const warnings=new Set<string>();const ids=[...new Set(siteIds)];
  const out:AggregateResult={clicks:null,impressions:null,ctr:null,position:null,conversions:null,forms:null,calls:null,sessions:null,activeUsers:null,views:null,keyEvents:null,gscRows:0,ga4Rows:0,warnings:[],coverage:{gscSites:0,ga4Sites:0,totalSites:ids.length,gscDays:0,ga4Days:0,expectedDays:0,lowerBound:false,grains:[],gscScope:null,ga4Scope:null,gscUnknownScope:false,ga4UnknownScope:false,gscUnverifiedCoverage:false,ga4UnverifiedCoverage:false,gscPartialData:false,ga4PartialData:false,gscProvenance:{},ga4Provenance:{}}};
  if(!validDate(start)||!validDate(end)||start>end){out.warnings=['时间范围无效，未计算指标。'];return out;}
  out.coverage.expectedDays=dayCount(start,end)*ids.length;
  const scoped=metrics.filter(r=>isDefaultMetric(r)&&ids.includes(r.siteId)&&validDate(r.dateStart)&&validDate(r.dateEnd)&&r.dateStart<=r.dateEnd);
  const partial=scoped.filter(r=>r.dateStart<=end&&r.dateEnd>=start&&(r.dateStart<start||r.dateEnd>end));
  if(partial.length)warnings.add(`${partial.length} 条区间记录跨越所选边界，已排除；区间汇总无法按天拆分。`);
  const within=scoped.filter(r=>r.dateStart>=start&&r.dateEnd<=end);
  const sourceScopes=new Map<string,string|null>();
  for(const source of ['GSC','GA4'] as const){
    const candidates=within.filter(r=>r.source===source);const signatures=[...new Set(candidates.map(scopeSignature))];
    const knownCandidates=candidates.filter(row=>!hasUnknownScope(row));const knownSignatures=[...new Set(knownCandidates.map(scopeSignature))];
    const total=totalSignature(source);const chosen=knownSignatures.includes(total)?total:knownSignatures.length===1?knownSignatures[0]:knownSignatures.length===0&&signatures.length===1?signatures[0]:null;
    const chosenUnknown=Boolean(chosen&&candidates.some(r=>scopeSignature(r)===chosen&&hasUnknownScope(r)));
    sourceScopes.set(source,chosen);
    if(source==='GSC'){out.coverage.gscScope=chosenUnknown?null:chosen;out.coverage.gscUnknownScope=chosenUnknown;}else{out.coverage.ga4Scope=chosenUnknown?null:chosen;out.coverage.ga4UnknownScope=chosenUnknown;}
    if(chosenUnknown)warnings.add(`${source} 筛选范围未核实，不代表已核实全站总量。这里只展示已导入记录值，不据此判断跨站胜出或跨期提升。`);
    else if(chosen&&chosen!==total){const [device,country,searchType,channel,searchAppearance]=JSON.parse(chosen);warnings.add(`${source} 仅有一致筛选范围的数据：${[device&&`设备 ${device}`,country&&`国家 ${country}`,searchType&&`搜索类型 ${searchType}`,channel&&`渠道 ${channel}`,searchAppearance&&`搜索外观 ${searchAppearance}`].filter(Boolean).join('、')}。指标只代表该范围。`);}
    if(chosen&&!chosenUnknown&&candidates.length>knownCandidates.length)warnings.add(`${source} 已优先采用已知一致筛选范围；${candidates.length-knownCandidates.length} 条范围未核实记录保留于明细，已排除且未合并进本次汇总。`);
    if(knownSignatures.length>1||(!knownSignatures.length&&signatures.length>1))warnings.add(chosen?`${source} 同时包含不同设备、国家、渠道、搜索类型或搜索外观，仅采用无筛选总量，排除其他范围。`:`${source} 数据筛选范围不一致，无法安全汇总；请导入同一统计口径的记录。`);
  }
  const selected:Metric[]=[];
  for(const siteId of ids){for(const source of ['GSC','GA4'] as const){
    const candidates=within.filter(r=>r.siteId===siteId&&r.source===source);
    const chosenScope=sourceScopes.get(source);const totalRows=chosenScope?candidates.filter(r=>scopeSignature(r)===chosenScope):[];
    const grain=(['site','page','query_page'] as const).find(g=>totalRows.some(r=>r.grain===g));
    if(!grain)continue;
    let rows=totalRows.filter(r=>r.grain===grain);
    if(totalRows.length!==rows.length)warnings.add('同一站点的站级、Page、Query × Page 数据只选择一个统计层级；已排除其他层级，避免重复累加。');
    if(grain==='query_page'){out.coverage.lowerBound=true;warnings.add('部分站点仅有 Query × Page 数据，汇总为可见查询下限，可能缺少匿名查询；不代表完整站点总量。');}
    if(grain==='page')warnings.add('部分站点采用 Page 明细汇总；如导出行数受限，结果仅代表已导入页面。');
    out.coverage.grains.push(`${siteId}:${source}:${grain}`);
    rows=rows.sort((a,b)=>dayCount(b.dateStart,b.dateEnd)-dayCount(a.dateStart,a.dateEnd)||b.importedAt.localeCompare(a.importedAt)||a.id.localeCompare(b.id));
    const accepted:Metric[]=[];
    for(const row of rows){const entity=grain==='site'?'':grain==='page'?row.page:`${row.query}\u0000${row.page}`;
      const overlaps=accepted.some(r=>{const previous=grain==='site'?'':grain==='page'?r.page:`${r.query}\u0000${r.page}`;return entity===previous&&r.dateStart<=row.dateEnd&&r.dateEnd>=row.dateStart;});
      if(overlaps){warnings.add('检测到相同统计维度的重叠区间，优先保留覆盖范围较大的记录，已排除重复区间。');continue;}
      accepted.push(row);
    }
    selected.push(...accepted);
  }}
  const gsc=selected.filter(r=>r.source==='GSC'),ga4=selected.filter(r=>r.source==='GA4');
  out.gscRows=gsc.length;out.ga4Rows=ga4.length;
  out.clicks=sum(gsc,'clicks');out.impressions=sum(gsc,'impressions');
  out.conversions=sum(ga4,'conversions');out.forms=sum(ga4,'forms');out.calls=sum(ga4,'calls');
  out.sessions=sum(ga4,'sessions');out.views=sum(ga4,'views');out.keyEvents=sum(ga4,'keyEvents');
  if(ids.length===1&&ga4.length===1&&ga4[0].grain==='site'&&ga4[0].dateStart===start&&ga4[0].dateEnd===end&&typeof ga4[0].activeUsers==='number'&&Number.isFinite(ga4[0].activeUsers))out.activeUsers=ga4[0].activeUsers;
  else if(ga4.some(row=>typeof row.activeUsers==='number'&&Number.isFinite(row.activeUsers)))warnings.add('活跃使用者仅展示单站、所选区间完全一致的一条站级记录；不跨站、跨日或跨区间相加。');
  if(out.sessions!==null&&new Set(ga4.map(row=>row.siteId)).size>1)warnings.add('GA4 工作阶段为各站点记录的算术和，不代表跨主机去重会话。');
  if(gsc.length&&gsc.every(r=>r.clicks!==null&&r.impressions!==null)&&out.impressions!==null&&out.impressions>0&&out.clicks!==null)out.ctr=out.clicks/out.impressions;
  const weighted=gsc.filter(r=>r.position!==null&&r.impressions!==null&&r.impressions>0);
  const weight=sum(weighted,'impressions');if(weight&&weighted.length)out.position=weighted.reduce((a,r)=>a+(r.position??0)*(r.impressions??0),0)/weight;
  if(gsc.some(r=>r.clicks===null||r.impressions===null))warnings.add('部分 GSC 行缺少点击或展示：各项总量仅包含有效值，CTR 未计算。');
  if(gsc.some(r=>r.position===null&&r.impressions!==null&&r.impressions>0))warnings.add('平均排名只按有排名记录的展示次数加权；部分展示缺少排名。');
  if(ga4.length)warnings.add('GA4 关键事件、转化、表单与电话分别展示；关键事件不自动转成转化或线索，各项不相加为总线索。');
  out.coverage.gscSites=new Set(gsc.map(r=>r.siteId)).size;out.coverage.ga4Sites=new Set(ga4.map(r=>r.siteId)).size;
  out.coverage.gscUnverifiedCoverage=gsc.some(r=>r.coverageVerified===false);
  out.coverage.ga4UnverifiedCoverage=ga4.some(r=>r.coverageVerified===false);
  out.coverage.gscPartialData=gsc.some(row=>row.dataState==='partial');out.coverage.ga4PartialData=ga4.some(row=>row.dataState==='partial');
  out.coverage.gscDays=uniqueDays(gsc.filter(r=>r.coverageVerified!==false));out.coverage.ga4Days=uniqueDays(ga4.filter(r=>r.coverageVerified!==false));
  out.coverage.gscProvenance=provenance(gsc);out.coverage.ga4Provenance=provenance(ga4);
  for(const [source,details]of [['GSC',out.coverage.gscProvenance],['GA4',out.coverage.ga4Provenance]] as const)if(Object.values(details).some(detail=>detail.properties.length>1||detail.timezones.length>1||detail.hostSets.length>1))warnings.add(`${source} 同站点记录的资源标识或日期时区不一致，或 exact host 筛选不同；保留原值，不作跨期比较。`);
  if(out.coverage.gscPartialData)warnings.add('GSC 含暂定数据，保留原值，不作完整期比较。');
  if(out.coverage.ga4PartialData)warnings.add('GA4 含暂定数据，保留原值，不作完整期比较。');
  if(out.coverage.gscUnverifiedCoverage)warnings.add('GSC 部分区间的逐日覆盖未核实：保留原始区间值，请求天数不计入已核实覆盖日，也不作为完整期比较。');
  if(out.coverage.ga4UnverifiedCoverage)warnings.add('GA4 部分区间的逐日覆盖未核实：保留原始区间值，请求天数不计入已核实覆盖日，也不作为完整期比较。');
  if(gsc.length&&out.coverage.gscDays<out.coverage.expectedDays)warnings.add('GSC 所选站点或日期未完整覆盖；无记录不等于零，暂停完整期比较。');
  if(ga4.length&&out.coverage.ga4Days<out.coverage.expectedDays)warnings.add('GA4 所选站点或日期未完整覆盖；无记录不等于零，暂停完整期比较。');
  out.warnings=[...warnings].sort((a,b)=>Number(b.includes('筛选范围未核实'))-Number(a.includes('筛选范围未核实')));return out;
}

export interface TopicConflict{key:string;city:string;topic:string;intent:string;siteIds:string[];mappings:Mapping[]}
const normalize=(value:string)=>value.normalize('NFKC').trim().toLowerCase().replace(/[\s\p{P}]+/gu,' ');
export function detectConflicts(mappings:Mapping[]):TopicConflict[]{
  const groups=new Map<string,Mapping[]>();
  for(const row of mappings){if(!row.city||!row.topic.trim()||!row.intent.trim())continue;const key=`${row.city}|${normalize(row.topic)}|${normalize(row.intent)}`;groups.set(key,[...(groups.get(key)||[]),row]);}
  return [...groups].filter(([,rows])=>new Set(rows.map(r=>r.siteId)).size>1).map(([key,rows])=>({key,city:rows[0].city,topic:rows[0].topic,intent:rows[0].intent,siteIds:[...new Set(rows.map(r=>r.siteId))],mappings:rows}));
}
