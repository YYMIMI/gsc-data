/// <reference types="vite/client" />
import { env } from 'cloudflare:workers';
import { z } from 'zod';
import { initialSites } from './seed';
import { CITIES, STAGES, STATUSES, ISSUE_TYPES, TOTAL_SITE_COUNT, CORE_BRAND_COUNTS, ARCHIVE_CATEGORIES, emptyState, type AppState, type Entity, type Change, type Metric, type AuditEvent, type ImportBatch, type MetricInventoryEntry, type ArchiveRecord, type ArchiveInventoryEntry, type ArchiveRecordsPage, type AuditEventsPage } from './types';

const ENTITIES:Entity[] = ['sites','mappings','issues','metrics','changes','baselines','backlinks','audits','archives'];
const IMPORT_ENTITIES:Entity[] = ['sites','mappings','issues','metrics','baselines','backlinks','audits','archives'];
const MAX_BODY = 4_000_000;
export class ApiError extends Error { constructor(message:string, public status=400){super(message);} }
type Context = {request:Request; db:D1Database; actor:string; actorId:string; serviceImport?:boolean; omitEvents?:boolean; omitInventory?:boolean};
type Row = Record<string,unknown> & {id:string};
const id = z.string().min(1).max(120).regex(/^[a-zA-Z0-9_-]+$/, '记录编号格式无效');
const str = z.string().trim().max(30_000).default('');
const url = z.string().trim().max(4096).default('').refine(value => !value || safeUrl(value), '请输入完整的 http:// 或 https:// URL');
const num = z.number().finite().nonnegative().nullable().default(null);
const integer = z.number().int().nonnegative().nullable().default(null);
const date = z.string().default('').refine(value=>!value || validDate(value),'日期须使用真实的 YYYY-MM-DD 日期');
const status = z.enum(STATUSES as ['待执行','进行中','已验证','需回滚']).default('待执行');
const stage = z.enum(STAGES as ['审计','dry run','人工确认','执行','验证','回滚']).default('审计');
const city = z.enum(CITIES as ['Brisbane','Melbourne','Sydney']);
const schemas:Record<Entity,z.ZodTypeAny> = {
  sites:z.object({id,code:str,domain:z.string().trim().max(253).default(''),brand:z.enum(['Mel One','Ellis','待确认']).default('待确认'),city,portfolio:z.enum(['core','commercial']).optional(),service:str,ownerUrl:url,pageStatus:str,indexStatus:str,internalLinks:str,sitemap:str,assignee:str,evidence:url,stage,nextStep:str,status,confirmed:z.boolean().default(false),notes:str,provenanceNotes:str.optional()}).strict(),
  mappings:z.object({id,siteId:id,query:str,page:url,owner:url,topic:str,intent:str,city,evidence:url,notes:str,winnerProtected:z.boolean().default(false),relationshipState:z.enum(['candidate','observed','confirmed']).optional(),observedAt:str.optional(),sourceNote:str.optional()}).strict(),
  issues:z.object({id,siteId:id,page:url,type:z.enum(ISSUE_TYPES as [string,...string[]]),severity:z.enum(['高','中','低']).default('中'),status,assignee:str,evidence:url,nextStep:str,depth:integer,inlinks:integer,observedAt:date,notes:str,recordKind:z.enum(['observed','recommendation']).optional(),scope:z.enum(['site','page']).optional(),sourceNote:str.optional()}).strict(),
  metrics:z.object({id,siteId:id,source:z.enum(['GSC','GA4']),grain:z.enum(['site','page','query','query_page']).default('site'),dateStart:date,dateEnd:date,query:str,page:url,clicks:integer,impressions:integer,position:num,conversions:num,forms:integer,calls:integer,device:str,country:str,searchType:str,channel:str,evidence:url,importedAt:str,batchId:str,property:str.optional(),dateTimezone:str.optional(),observedAt:str.optional(),sourceNote:str.optional(),coverageVerified:z.boolean().optional(),aggregationRole:z.enum(['primary','reference']).optional(),snapshotId:str.optional(),referenceReason:str.optional(),sourceStatus:str.optional(),sourceColumn:str.optional(),sessions:integer.optional(),activeUsers:integer.optional(),views:integer.optional(),keyEvents:num.optional(),exactHosts:z.array(z.string().trim().min(1).max(253)).max(100).optional(),dataState:z.enum(['final','partial','unknown']).optional(),searchAppearance:str.optional()}).strict(),
  changes:z.object({id,title:str,siteIds:z.array(id).min(1).max(TOTAL_SITE_COUNT),pages:z.array(url).min(1).max(1000),issueIds:z.array(id).max(1000).default([]),stage,status,assignee:str,before:str,after:str,reason:str,criteria:str,rollbackPlan:str,evidence:url,protectedOverride:str,createdAt:str,executedAt:str,verifiedAt:str,approvalBy:str,approvedAt:str,approvalNote:str,dryRunResult:str,executionEvidence:url,verificationEvidence:url,rollbackEvidence:url}).strict(),
  baselines:z.object({id,siteId:id,query:str,url,position:num,date,device:str,location:str,evidence:url,protected:z.boolean().default(false),notes:str}).strict(),
  backlinks:z.object({id,siteId:id,platform:str,targetUrl:url,kind:str,status,assignee:str,evidence:url,nextStep:str,observedAt:date,notes:str}).strict(),
  audits:z.object({id,siteId:id,url,contentType:str,statusCode:integer,httpStatus:str,indexability:str,indexabilityStatus:str,title:str,metaDescription:str,h1:str,metaRobots:str,xRobotsTag:str,canonicalUrl:str,redirectUrl:str,redirectType:str,noindex:z.boolean().nullable().default(null),depth:integer,folderDepth:integer,inlinks:integer,uniqueInlinks:integer,outlinks:integer,uniqueOutlinks:integer,wordCount:integer,responseTime:num,sitemapState:str,gscIndexStatus:str,actualAuditAt:str,auditTimezone:str,sourceObservedAt:str,sourceFile:str,sourceSheet:str,sourceRow:z.number().int().positive(),sourceFileSha256:z.string().regex(/^[a-f0-9]{64}$/i,'原始文件校验值须为64位 SHA256'),snapshotId:str,evidence:url,sourceNote:str,rawFields:z.record(z.union([z.string(),z.number().finite(),z.boolean(),z.null()])),isHtml:z.boolean().nullable().optional()}).strict(),
  archives:z.object({id,siteId:z.union([id,z.literal('')]),category:z.enum(ARCHIVE_CATEGORIES),title:z.string().trim().min(1).max(30000),sourceFile:z.string().trim().min(1).max(30000),sourceMember:z.string().trim().min(1).max(30000),sourceFileSha256:z.string().regex(/^[a-f0-9]{64}$/i,'原始文件校验值须为64位 SHA256'),sourceRowStart:z.number().int().positive(),sourceRowEnd:z.number().int().positive(),rowCount:z.number().int().min(1).max(100),observedAt:str,evidence:url,sourceStatus:str,summary:str,rawJson:z.string().min(2)}).strict(),
};
const FIELD_LABELS:Record<string,string>={
  id:'记录编号',code:'站点编号',domain:'域名',brand:'品牌',city:'城市',portfolio:'站点分类',service:'核心服务',ownerUrl:'Owner 页面',pageStatus:'页面状态',indexStatus:'收录状态',internalLinks:'内链状态',sitemap:'站点地图状态',assignee:'负责人',evidence:'证据链接',stage:'当前阶段',nextStep:'下一步',status:'状态',confirmed:'确认状态',notes:'备注',
  siteId:'所属站点',query:'Query',page:'Page',owner:'Owner',topic:'主题',intent:'搜索意图',winnerProtected:'胜出 URL 保护',type:'问题类型',severity:'优先级',depth:'点击深度',inlinks:'入链数量',observedAt:'观测时间',
  source:'数据来源',grain:'统计粒度',dateStart:'开始日期',dateEnd:'结束日期',clicks:'点击',impressions:'展示',position:'排名',conversions:'GA4 转化',forms:'表单线索',calls:'电话线索',device:'设备',country:'国家或地区',searchType:'搜索类型',channel:'渠道',importedAt:'导入时间',batchId:'导入批次',property:'GSC 原始资源',dateTimezone:'数据日期时区',sourceNote:'原始来源说明',coverageVerified:'日覆盖已核实',
  aggregationRole:'汇总用途',snapshotId:'来源快照编号',referenceReason:'参照原因',sourceStatus:'来源状态',sourceColumn:'原始列名',sessions:'GA4 会话',activeUsers:'GA4 活跃用户',views:'GA4 浏览量',keyEvents:'GA4 关键事件',exactHosts:'核实主机名',dataState:'数据状态',searchAppearance:'搜索外观',relationshipState:'对应关系状态',recordKind:'记录性质',scope:'观察范围',
  provenanceNotes:'历史来源补充',
  category:'档案分类',sourceMember:'来源成员',sourceRowStart:'原始起始行',sourceRowEnd:'原始结束行',rowCount:'原始行数',summary:'档案摘要',rawJson:'原始行 JSON',
  contentType:'内容类型',statusCode:'HTTP 状态码',httpStatus:'HTTP 状态说明',indexability:'可索引性',indexabilityStatus:'可索引性说明',metaDescription:'页面描述',h1:'H1',metaRobots:'页面 robots',xRobotsTag:'响应头 robots',canonicalUrl:'canonical URL',redirectUrl:'重定向 URL',redirectType:'重定向类型',noindex:'noindex 观察',folderDepth:'目录深度',uniqueInlinks:'独立入链',outlinks:'出链',uniqueOutlinks:'独立出链',wordCount:'字数',responseTime:'响应时间',sitemapState:'站点地图观察',gscIndexStatus:'GSC 收录状态',actualAuditAt:'实际审计时间',auditTimezone:'审计时区',sourceObservedAt:'来源记录时间',sourceFile:'原始文件',sourceSheet:'工作表',sourceRow:'原始行号',sourceFileSha256:'原始文件 SHA256',rawFields:'原始字段',isHtml:'是否 HTML',
  title:'批次名称',siteIds:'关联站点',pages:'页面列表',issueIds:'关联问题',before:'修改前',after:'修改后',reason:'修改原因',criteria:'验收标准',rollbackPlan:'回滚方案',protectedOverride:'胜出 URL 变更理由',createdAt:'创建时间',executedAt:'执行时间',verifiedAt:'验证时间',approvalBy:'确认人',approvedAt:'确认时间',approvalNote:'确认说明',dryRunResult:'dry run 结果',executionEvidence:'执行证据',verificationEvidence:'验证证据',rollbackEvidence:'回滚证据',
  url:'URL',date:'采集日期',location:'地区',protected:'胜出 URL 保护',platform:'外链平台',targetUrl:'目标 URL',kind:'外链类型',
};
function validationMessage(issue:z.ZodIssue){
  const label=issue.path.length?issue.path.map(part=>typeof part==='number'?`第${part+1}项`:(FIELD_LABELS[part]||'字段')).join(' / '):'记录';
  let message='填写内容格式不正确，请检查后重试。';
  if(/^[\u3400-\u9fff]/.test(issue.message))message=issue.message;
  else switch(issue.code){
    case 'invalid_type':
      if(issue.received==='undefined')message='此项为必填。';
      else if(issue.received==='null')message='此项不能为空。';
      else message=({string:'请填写文字。',number:'请填写有效数字。',integer:'请填写整数。',boolean:'请选择是或否。',array:'请提供列表。',object:'请提供有效记录。'} as Record<string,string>)[issue.expected]||'填写内容类型不正确。';
      break;
    case 'invalid_enum_value': case 'invalid_literal': message='请选择有效选项。';break;
    case 'unrecognized_keys': message='包含不支持的字段，请使用导入模板中的字段。';break;
    case 'too_small':
      message=issue.type==='string'?(issue.minimum===1?'不能为空。':`长度至少需要${issue.minimum}个字符。`):issue.type==='array'?`至少需要${issue.minimum}项。`:`数值须${issue.inclusive?'大于等于':'大于'}${issue.minimum}。`;
      break;
    case 'too_big':
      message=issue.type==='string'?`长度不能超过${issue.maximum}个字符。`:issue.type==='array'?`最多允许${issue.maximum}项。`:`数值须${issue.inclusive?'小于等于':'小于'}${issue.maximum}。`;
      break;
    case 'not_finite': message='请填写有效数字。';break;
    case 'invalid_date': message='请填写真实有效的日期。';break;
  }
  return `${label}：${message}`;
}

export function safeUrl(value:string){
  try { const parsed=new URL(value); return (parsed.protocol==='https:' || parsed.protocol==='http:') && !!parsed.hostname && !parsed.username && !parsed.password; } catch {return false;}
}
export function validDate(value:string){return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;}
function fail(condition:unknown,message:string):asserts condition {if(!condition)throw new ApiError(message);}
function host(value:string){try{return new URL(value.includes('://')?value:`https://${value}`).hostname.toLowerCase().replace(/^www\./,'');}catch{return '';}}
function canonicalUrl(value:string){if(!value)return '';try{const u=new URL(value);u.hash='';return u.href;}catch{return value;}}
function freshId(prefix:string){return `${prefix}_${crypto.randomUUID()}`;}
function isEntity(value:unknown):value is Entity{return typeof value==='string' && ENTITIES.includes(value as Entity);}
function dateTime(){return new Date().toISOString();}
function recordsOf(state:AppState,entity:Entity):Row[]{return (state[entity]||[]) as unknown as Row[];}
function revisionOf(body:Record<string,unknown>,state:AppState){
  if(!Number.isInteger(body.revision) || body.revision !== state.revision)throw new ApiError('记录已在其他页面更新，请刷新后重新提交。',409);
  return state.revision;
}
function assertSiteUrl(state:AppState,siteId:string,value:string,label:string,required=true){
  const site=state.sites.find(s=>s.id===siteId);
  fail(site,'站点编号不存在');
  if(!value && !required)return;
  fail(!!value,`${label}不能为空`);
  fail(!!site.domain,'请先填写该站点的域名，再录入页面记录。');
  fail(host(value)===host(site.domain),`${label}必须属于所选站点的域名。`);
}
function validateEvidenceForStatus(record:Record<string,unknown>){if(record.status==='已验证')fail(!!record.evidence,'标记“已验证”必须提供证据链接。');}

export function validateRecord(entity:Entity,input:unknown,state:AppState):Row {
  const parsed=schemas[entity].safeParse(input);
  if(!parsed.success)throw new ApiError(parsed.error.issues.slice(0,6).map(validationMessage).join('；'));
  const record=parsed.data as any;
  const previous=recordsOf(state,entity).find(row=>row.id===record.id) as any;
  if(entity==='sites'){
    fail(previous,'请编辑现有的26个站点席位（24个核心站与2个商业站）。');
    record.portfolio=record.portfolio??previous.portfolio??'core';
    fail(record.city===previous.city && record.code===previous.code,'城市与席位编号由站点基线固定，不能单独修改。');
    fail(record.portfolio===(previous.portfolio??'core'),'站点分类由席位固定，不能在核心站群与商业站之间改换。');
    record.domain=record.domain.toLowerCase().replace(/\.$/,'');
    fail(!record.domain || /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(record.domain),'域名只填写主机名，不含协议、路径或空格。');
    fail(!record.domain || !state.sites.some(s=>s.id!==record.id && s.domain && host(s.domain)===host(record.domain)),'此域名已经登记在另一个站点席位中。');
    if(record.ownerUrl)fail(host(record.ownerUrl)===host(record.domain),'Owner URL 必须属于本站域名。');
    if(record.confirmed)fail(!!record.domain && !!record.service && record.brand!=='待确认','确认站点前请补齐域名、品牌与核心服务。');
    if(record.portfolio==='core' && record.brand!=='待确认'){
      const limit=CORE_BRAND_COUNTS[record.brand as keyof typeof CORE_BRAND_COUNTS];
      fail(state.sites.filter(s=>s.id!==record.id && (s.portfolio??'core')==='core' && s.brand===record.brand).length+1<=limit,'核心站群品牌数量超出 Mel One 14站 / Ellis 10站基线；商业站独立统计。');
    }
    if(previous.domain && record.domain!==previous.domain){
      const linked=['mappings','issues','metrics','baselines','backlinks','audits','archives'].some(e=>recordsOf(state,e as Entity).some(r=>r.siteId===record.id)) || state.metricInventory?.some(group=>group.siteId===record.id&&group.recordCount>0) || state.archiveInventory?.some(group=>group.siteId===record.id&&group.chunkCount>0) || state.changes.some(c=>c.siteIds.includes(record.id));
      fail(!linked,'该站点已有页面、指标或变更记录。请保留当前域名，以免历史记录被归到其他网站。');
    }
    validateEvidenceForStatus(record);
  } else if(entity==='changes'){
    fail(record.title,'请填写批次名称。');
    fail(new Set(record.siteIds).size===record.siteIds.length,'批次的站点不能重复。');
    for(const siteId of record.siteIds)fail(state.sites.some(s=>s.id===siteId),'批次包含不存在的站点。');
    for(const page of record.pages){
      fail(page && record.siteIds.some((siteId:string)=>host(state.sites.find(s=>s.id===siteId)?.domain||'')===host(page)),'所有批次页面必须属于所选站点。');
    }
    fail(new Set(record.pages.map(canonicalUrl)).size===record.pages.length,'批次页面不能重复。');
    for(const issueId of record.issueIds)fail(state.issues.some(i=>i.id===issueId && record.siteIds.includes(i.siteId)),'关联问题必须属于本批次站点。');
    if(previous){
      fail(!previous.executedAt,'执行后的批次不能改写原方案；请通过验证或回滚流程追加记录。');
      // Editing the reviewed scope invalidates every prior gate, even if the client sends old approval data.
      record.createdAt=previous.createdAt;
    } else record.createdAt=dateTime();
    Object.assign(record,{stage:'审计',status:'待执行',executedAt:'',verifiedAt:'',approvalBy:'',approvedAt:'',approvalNote:'',dryRunResult:'',executionEvidence:'',verificationEvidence:'',rollbackEvidence:''});
  } else if(entity==='archives'){
    fail(!record.siteId || state.sites.some(s=>s.id===record.siteId),'档案所属站点不存在；未能核实归属的数据请将站点留空。');
    fail(record.sourceRowEnd>=record.sourceRowStart,'原始结束行不能早于起始行。');
    fail(new TextEncoder().encode(JSON.stringify(record)).byteLength<=120000,'单条档案块超过120KB，请按原始行拆分后重试。');
    let rawRows:unknown;
    try{rawRows=JSON.parse(record.rawJson);}catch{throw new ApiError('原始行 JSON 必须是合法的 JSON 数组。');}
    fail(Array.isArray(rawRows),'原始行 JSON 必须是合法的 JSON 数组。');
    fail(rawRows.length===record.rowCount,'原始行 JSON 数组长度必须与原始行数一致。');
    // Archive content is provenance only: no task, approval, protection or verification is inferred.
  } else {
    fail(state.sites.some(s=>s.id===record.siteId),'请选择已经登记的站点。');
    if(entity==='mappings'){
      fail(record.query,'Query 不能为空。');
      assertSiteUrl(state,record.siteId,record.page,'Page',record.relationshipState!=='candidate'); assertSiteUrl(state,record.siteId,record.owner,'Owner');
      if(record.relationshipState==='candidate')fail(!record.winnerProtected,'Owner 候选不能启用胜出 URL 保护。');
      fail(record.city===state.sites.find(s=>s.id===record.siteId)?.city,'Query 对应城市必须与所属站点一致。');
      if(record.winnerProtected)fail(!!record.evidence,'保护胜出 URL 前请填写证据链接。');
      if(previous?.winnerProtected && (!record.winnerProtected || record.owner!==previous.owner))fail(!!record.notes,'解除或修改胜出 URL 保护时，必须填写原因。');
    }
    if(entity==='issues'){
      assertSiteUrl(state,record.siteId,record.page,'问题页面',record.scope!=='site');
      if(record.type==='深度≥4')fail(record.depth!==null && record.depth>=4,'“深度≥4”问题必须记录真实的点击深度（至少4）。');
      if(record.type==='孤岛页')fail(record.inlinks===0,'“孤岛页”必须记录入链数为0的审计结果。');
      if(record.recordKind!=='recommendation')fail(record.observedAt,'请填写问题发现日期。'); validateEvidenceForStatus(record);
    }
    if(entity==='metrics'){
      fail(record.dateStart && record.dateEnd && record.dateStart<=record.dateEnd,'请填写有效的起止日期，结束日期不能早于开始日期。');
      if(record.aggregationRole==='reference')fail(!!record.snapshotId,'参照数据必须提供稳定的来源快照编号。');
      if(record.searchAppearance)fail(record.source==='GSC' && record.grain==='site' && record.aggregationRole==='reference','搜索外观数据只保留为 GSC 站点粒度参照，不加入主汇总。');
      if(record.exactHosts?.length){
        const domain=host(state.sites.find(s=>s.id===record.siteId)?.domain||'');
        fail(!!domain,'核对主机名前请先登记站点域名。');
        for(const value of record.exactHosts){
          fail(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(value),'核实主机名须为完整域名，不含协议、路径或端口。');
          const normalized=value.toLowerCase();
          fail(normalized===domain || normalized===`www.${domain}`,'核实主机名与所选站点不一致，不能只凭 GA4 资源归属分配数据。');
        }
      }
      if(record.grain==='site')fail(!record.page && !record.query,'站点汇总粒度不能带 Page 或 Query，避免混合口径。');
      if(record.grain==='page'){fail(!record.query,'Page 汇总粒度不能带 Query。');assertSiteUrl(state,record.siteId,record.page,'Page');}
      if(record.grain==='query'){fail(record.source==='GSC','独立 Query 汇总只适用于 GSC。');fail(!!record.query && !record.page,'独立 Query 汇总必须填写 Query 并将 Page 留空，不能推造配对关系。');}
      if(record.grain==='query_page'){fail(record.source==='GSC','Query→Page 粒度只适用于 GSC 数据。');fail(record.query,'Query→Page 数据必须包含 Query。');assertSiteUrl(state,record.siteId,record.page,'Page');}
      if(record.source==='GSC'){
        fail(record.clicks!==null && record.impressions!==null,'GSC 数据必须包含点击和展示；真实零值请填写0。');
        fail(record.clicks<=record.impressions,'GSC 点击不能大于展示。');
        fail(record.conversions===null && record.forms===null && record.calls===null,'GSC 与 GA4 指标须分开录入。');
        fail(['sessions','activeUsers','views','keyEvents'].every(key=>record[key]===undefined || record[key]===null),'GSC 数据不能填写 GA4 指标。');
        fail(!record.channel,'GSC 数据不能填写 GA4 渠道。');
      } else {
        fail(['conversions','forms','calls','sessions','activeUsers','views','keyEvents'].some(key=>typeof record[key]==='number'),'GA4 数据至少填写一项真实指标；缺少数据不能补为零。');
        fail(record.clicks===null && record.impressions===null && record.position===null,'GA4 数据不能填写 GSC 点击、展示或排名。');
        fail(!record.searchType,'GA4 数据不能填写 GSC 搜索类型。');
      }
      if(record.position!==null)fail(record.position>=1 && record.position<=10000,'排名须大于等于1；缺失排名请留空。');
      record.importedAt=previous?.importedAt||dateTime();
      record.batchId=previous?.batchId||'';
    }
    if(entity==='baselines'){
      fail(record.query && record.date,'SERP 基线必须填写 Query 与采集日期。');
      assertSiteUrl(state,record.siteId,record.url,'基线 URL');
      if(record.position!==null)fail(record.position>=1,'SERP 排名须大于等于1。');
      if(record.protected)fail(!!record.evidence,'保护胜出 URL 前请填写 SERP 证据链接。');
      if(previous?.protected && (!record.protected || record.url!==previous.url))fail(!!record.notes,'解除或修改胜出 URL 保护时，必须填写原因。');
    }
    if(entity==='backlinks'){
      fail(record.platform,'请填写外链平台。');assertSiteUrl(state,record.siteId,record.targetUrl,'目标 URL');
      validateEvidenceForStatus(record);
    }
    if(entity==='audits'){
      assertSiteUrl(state,record.siteId,record.url,'审计 URL');
      fail(record.sourceFile && record.sourceSheet && record.snapshotId,'历史审计必须保留原始文件、工作表与稳定快照编号。');
      fail(new TextEncoder().encode(JSON.stringify(record)).byteLength<=100000,'单条审计档案超过100KB，请保留原始文件并拆分附加说明后重试。');
    }
  }
  if(entity!=='archives')fail(JSON.stringify(record).length<=100000,'单条记录过长，请减少文本后重试。');
  return record;
}

export function metricIdentity(metric:Metric){return JSON.stringify([metric.siteId,metric.source,metric.grain,metric.query.trim().toLowerCase(),canonicalUrl(metric.page),metric.device.trim().toLowerCase(),metric.country.trim().toLowerCase(),metric.searchType.trim().toLowerCase(),metric.channel.trim().toLowerCase()]);}
function metricGroupKey(metric:Metric){
  if(metric.aggregationRole!=='reference')return metricIdentity(metric);
  const originalDimensions=[metric.siteId,metric.source,metric.grain,metric.query,metric.page,metric.device,metric.country,metric.searchType,metric.channel];
  return JSON.stringify(['reference',metric.snapshotId,originalDimensions,(metric.property||'').trim(),(metric.dateTimezone||'').trim(),[...new Set((metric.exactHosts||[]).map(value=>value.toLowerCase()))].sort(),(metric.searchAppearance||'').trim()]);
}
export function metricKey(metric:Metric){return `${metricGroupKey(metric)}|${metric.dateStart}|${metric.dateEnd}`;}
export function metricValues(metric:Metric){return JSON.stringify([metric.clicks,metric.impressions,metric.position,metric.conversions,metric.forms,metric.calls,metric.sessions??null,metric.activeUsers??null,metric.views??null,metric.keyEvents??null]);}
export function metricCollision(metric:Metric,metrics:Metric[]):'duplicate'|null {
  const identity=metricGroupKey(metric);
  return checkMetricIntervals(metric,metrics.filter(other=>metricGroupKey(other)===identity));
}
function auditIdentity(record:Row){return JSON.stringify([record.siteId,record.snapshotId,record.url,record.sourceSheet,record.sourceRow,record.sourceFileSha256]);}
function auditCollision(record:Row,records:Row[]):'duplicate'|null {
  const identity=auditIdentity(record);const {id:recordId,...content}=record;
  for(const other of records){
    if(other.id===recordId||auditIdentity(other)!==identity)continue;
    const {id:otherId,...prior}=other;
    fail(canonicalJson(content)===canonicalJson(prior),'同一原始审计行已有不同内容，不能覆盖历史档案；请核对来源后使用独立快照。');
    return 'duplicate';
  }
  return null;
}
function checkMetricIntervals(metric:Metric,metrics:Metric[]):'duplicate'|null {
  for(const other of metrics){
    if(other.id===metric.id)continue;
    if(other.dateStart===metric.dateStart && other.dateEnd===metric.dateEnd){
      if(metricValues(other)===metricValues(metric))return 'duplicate';
      throw new ApiError('相同站点、时间段与维度已有不同数值。请编辑原记录，避免重复累计。');
    }
    if(metric.aggregationRole!=='reference' && metric.dateStart<=other.dateEnd && metric.dateEnd>=other.dateStart)throw new ApiError('相同维度的日期范围与现有记录重叠。请使用互不重叠的日期段，或保留为参照数据。');
  }
  return null;
}

function protectedPages(change:Change,state:AppState){
  const protectedUrls=new Set([...state.baselines.filter(b=>b.protected).map(b=>canonicalUrl(b.url)),...state.mappings.filter(m=>m.winnerProtected).map(m=>canonicalUrl(m.owner))]);
  return change.pages.filter(p=>protectedUrls.has(canonicalUrl(p)));
}
export function workflowTransition(change:Change,action:string,input:Record<string,unknown>,state:AppState,actor:string,now=dateTime()):Change {
  const next={...change};
  const note=typeof input.note==='string'?input.note.trim():'';
  const evidence=typeof input.evidence==='string'?input.evidence.trim():'';
  fail(note.length>0 && note.length<=30000,'请填写本步骤的确认说明或验证结论。');
  if(evidence)fail(safeUrl(evidence),'证据必须是完整的 http(s) 链接。');
  switch(action){
    case 'dry_run':
      fail(change.stage==='审计' && !change.executedAt,'必须先完成审计，才能记录 dry run。');
      for(const [field,label] of [['before','修改前'],['after','修改后'],['reason','修改原因'],['criteria','验收标准'],['rollbackPlan','回滚方案']] as const)fail(change[field].trim(),`dry run 前请补齐${label}。`);
      fail(change.pages.length>0 && change.assignee,'dry run 前请填写页面与负责人。');
      next.stage='dry run';next.status='进行中';next.dryRunResult=note;if(evidence)next.evidence=evidence;
      break;
    case 'approve':
      fail(change.stage==='dry run' && !!change.dryRunResult,'必须先完成 dry run。');
      fail(input.acknowledged===true,'请明确勾选人工确认。');
      if(protectedPages(change,state).length)fail(change.protectedOverride.trim(),'本批次涉及受保护的胜出 URL，必须补充受保护 URL 变更理由并重新 dry run。');
      next.stage='人工确认';next.status='进行中';next.approvalBy=actor;next.approvedAt=now;next.approvalNote=note;
      break;
    case 'execute':
      fail(change.stage==='人工确认' && change.approvedAt && change.approvalBy,'执行记录必须有人工确认记录。');
      if(protectedPages(change,state).length)fail(change.protectedOverride.trim(),'本批次当前涉及受保护的胜出 URL，请补齐变更理由并重新审查。');
      fail(evidence,'请提供实际执行证据链接。');
      next.stage='执行';next.status='进行中';next.executedAt=now;next.executionEvidence=evidence;
      break;
    case 'verify_pass': case 'verify_fail':
      fail((change.stage==='执行' || (change.stage==='验证' && change.status==='已验证')) && change.executedAt,'必须记录执行后，才能登记验证结果；已验证批次可追加复核。');
      fail(evidence,'请提供验证证据链接。');
      next.stage='验证';next.status=action==='verify_pass'?'已验证':'需回滚';next.verificationEvidence=evidence;next.verifiedAt=now;
      break;
    case 'rollback':
      fail(change.stage==='验证' && change.status==='需回滚','仅验证失败并标为“需回滚”的批次可登记回滚。');
      fail(input.acknowledged===true,'回滚前请勾选人工确认。');fail(evidence,'请提供回滚执行证据链接。');
      next.stage='回滚';next.status='进行中';next.rollbackEvidence=evidence;next.verifiedAt='';
      break;
    case 'rollback_verify':
      fail(change.stage==='回滚' && change.status==='进行中' && change.rollbackEvidence,'请先登记回滚执行记录。');
      fail(evidence,'请提供回滚后的验证证据链接。');
      next.status='已验证';next.verificationEvidence=evidence;next.verifiedAt=now;
      break;
    default: throw new ApiError('未知的流程操作。');
  }
  return next;
}

async function bodyOf(request:{text():Promise<string>}){
  const text=await request.text();
  if(new TextEncoder().encode(text).byteLength>MAX_BODY)throw new ApiError('导入文件过大，请分批（每批最多1000行）导入。',413);
  try{const body=JSON.parse(text);fail(body && typeof body==='object' && !Array.isArray(body),'请求格式无效');return body as Record<string,unknown>;}catch(error){if(error instanceof ApiError)throw error;throw new ApiError('请求不是有效的 JSON。');}
}
export async function route(request:Request,handler:(context:Context)=>Promise<unknown>){
  try {
    const userId=request.headers.get('oai-authenticated-user-id');
    const email=request.headers.get('oai-authenticated-user-email');
    const isDevelopment=import.meta.env.DEV;
    if((!userId || !email) && !isDevelopment)throw new ApiError('请使用站点所有者的 ChatGPT 账户登录。',401);
    if(request.method!=='GET'){
      const origin=request.headers.get('origin');
      if(origin && origin!==new URL(request.url).origin)throw new ApiError('不接受其他网站发起的数据修改。',403);
      const contentType=request.headers.get('content-type')||'';
      if(!contentType.includes('application/json'))throw new ApiError('数据修改必须使用 JSON 请求。',415);
    }
    if(!env.DB)throw new ApiError('持久化数据库暂不可用，请稍后重试。',503);
    const context:Context={request,db:env.DB,actor:email||'本地预览验证',actorId:userId||'development-only'};
    const data=await handler(context);
    return Response.json(data,{headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  } catch(error){
    if(error instanceof ApiError)return Response.json({ok:false,error:error.message},{status:error.status,headers:{'Cache-Control':'no-store'}});
    console.error('SEO store error',error instanceof Error?error.message:'unknown');
    return Response.json({ok:false,error:'数据操作未完成，请刷新后重试；原有记录不会被部分覆盖。'},{status:500,headers:{'Cache-Control':'no-store'}});
  }
}

async function matchesImportSecret(candidate:string,secret:string){
  // Compare fixed-size digests without an early exit. Neither token is logged or persisted.
  const encode=new TextEncoder();
  const [candidateHash,secretHash]=await Promise.all([
    crypto.subtle.digest('SHA-256',encode.encode(candidate)),
    crypto.subtle.digest('SHA-256',encode.encode(secret)),
  ]);
  const left=new Uint8Array(candidateHash),right=new Uint8Array(secretHash);
  let difference=0;
  for(let i=0;i<32;i++)difference|=left[i]^right[i];
  return difference===0;
}
async function databaseCounts(db:D1Database){
  const result=await db.batch([
    db.prepare("SELECT revision FROM seo_app_meta WHERE key='workspace'"),
    db.prepare('SELECT entity,COUNT(*) AS count FROM seo_records GROUP BY entity'),
    db.prepare('SELECT COUNT(*) AS count FROM seo_import_batches'),
    db.prepare('SELECT COUNT(*) AS count FROM seo_audit_events'),
  ]);
  const entityCounts:Record<string,number>=Object.fromEntries(ENTITIES.map(entity=>[entity,0]));
  for(const row of result[1].results as {entity:string;count:number}[])entityCounts[row.entity]=Number(row.count);
  entityCounts.imports=Number((result[2].results[0] as any).count);entityCounts.events=Number((result[3].results[0] as any).count);
  return {revision:Number((result[0].results[0] as any)?.revision||0),entityCounts};
}
async function serviceStatus(db:D1Database){
  const counts=await databaseCounts(db);
  const result=await db.batch([
    db.prepare("SELECT COALESCE(json_extract(data,'$.portfolio'),'core') AS portfolio,COUNT(*) AS count FROM seo_records WHERE entity='sites' GROUP BY portfolio"),
    db.prepare("SELECT json_extract(data,'$.source') AS source,COUNT(*) AS count FROM seo_records WHERE entity='metrics' GROUP BY source"),
  ]);
  const portfolio=Object.fromEntries((result[0].results as any[]).map(row=>[row.portfolio,Number(row.count)]));
  const source=Object.fromEntries((result[1].results as any[]).map(row=>[row.source,Number(row.count)]));
  return {revision:counts.revision,summary:{sites:counts.entityCounts.sites,coreSites:portfolio.core||0,commercialSites:portfolio.commercial||0,metrics:counts.entityCounts.metrics,gscMetrics:source.GSC||0,ga4Metrics:source.GA4||0,imports:counts.entityCounts.imports,auditEvents:counts.entityCounts.events}};
}
export function canonicalJson(value:unknown):string {
  if(value===null || typeof value!=='object')return JSON.stringify(value)??'null';
  if(Array.isArray(value))return `[${value.map(canonicalJson).join(',')}]`;
  const object=value as Record<string,unknown>;
  return `{${Object.keys(object).filter(key=>object[key]!==undefined).sort().map(key=>`${JSON.stringify(key)}:${canonicalJson(object[key])}`).join(',')}}`;
}
async function verifyStoredBatch(db:D1Database,body:Record<string,unknown>){
  fail(Object.keys(body).every(key=>['mode','entity','recordIds'].includes(key)),'读回核对请求包含不支持的字段。');
  const entity=body.entity;
  fail(typeof entity==='string' && [...ENTITIES,'imports','events'].includes(entity),'读回核对的记录类型无效。');
  const ids=body.recordIds;
  fail(Array.isArray(ids)&&ids.length>0&&ids.length<=1000&&ids.every(value=>id.safeParse(value).success),'读回核对每次需要1至1000个有效记录编号。');
  fail(new Set(ids).size===ids.length,'读回核对的记录编号不能重复。');
  const before=await databaseCounts(db);const records:Row[]=[];
  for(let offset=0;offset<ids.length;offset+=80){
    const chunk=ids.slice(offset,offset+80) as string[];const slots=chunk.map(()=>'?').join(',');
    const statement=entity==='events'?db.prepare(`SELECT id,timestamp,actor,action,entity,record_id AS recordId,note,before,after FROM seo_audit_events WHERE id IN (${slots})`).bind(...chunk):entity==='imports'?db.prepare(`SELECT data FROM seo_import_batches WHERE id IN (${slots})`).bind(...chunk):db.prepare(`SELECT data FROM seo_records WHERE entity=? AND id IN (${slots})`).bind(entity,...chunk);
    const result=await db.batch([statement]);for(const row of result[0].results as any[])records.push(entity==='events'?row:JSON.parse(row.data));
  }
  records.sort((left,right)=>left.id<right.id?-1:left.id>right.id?1:0);
  const hash=async(value:unknown)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonicalJson(value)))),byte=>byte.toString(16).padStart(2,'0')).join('');
  const sha256=await hash(records);
  const contentRecords=entity==='metrics'?records.map(record=>{const {importedAt,batchId,...content}=record;return content;}):records;
  const contentSha256=await hash(contentRecords);
  const after=await databaseCounts(db);
  if(after.revision!==before.revision)throw new ApiError('核对期间记录发生更新，请重新读取该批次。',409);
  const present=new Set(records.map(record=>record.id));const missingIds=ids.filter(value=>!present.has(value));
  return {ok:missingIds.length===0,revision:after.revision,entity,count:records.length,sha256,contentSha256,entityCounts:after.entityCounts,missingIds};
}
// This limited endpoint is additionally protected by the confirmed owner-private Sites
// dispatch boundary. Its independent app secret grants data imports, never user identity.
// Keeping or removing the secret is controlled only by the Site owner through Sites settings.
export async function serviceImportRoute(request:Request){
  const responseHeaders={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
  try{
    if(request.method!=='POST')throw new ApiError('此入口仅接受数据导入请求。',405);
    if(request.headers.has('origin'))throw new ApiError('此入口不接受浏览器请求。',403);
    const secret=env.SEO_IMPORT_SECRET;
    if(typeof secret!=='string' || secret.trim().length<32)throw new ApiError('服务导入入口未启用。',503);
    const authorization=request.headers.get('X-SEO-Import-Authorization')||'';
    if(!authorization.startsWith('Bearer ') || !await matchesImportSecret(authorization.slice(7),secret))throw new ApiError('服务导入授权无效。',401);
    if(!(request.headers.get('content-type')||'').includes('application/json'))throw new ApiError('数据导入必须使用 JSON 请求。',415);
    if(!env.DB)throw new ApiError('持久化数据库暂不可用，请稍后重试。',503);
    const body=await bodyOf(request.clone());
    const context:Context={request,db:env.DB,actor:'用户授权数据导入',actorId:'authorized-data-import',serviceImport:true,omitEvents:true,omitInventory:true};
    if(body.mode==='status'){
      fail(Object.keys(body).every(key=>key==='mode'),'状态请求不能包含其他字段。');
      await ensureInitialized(context.db);
      return Response.json({ok:true,...await serviceStatus(context.db)},{headers:responseHeaders});
    }
    if(body.mode==='verification')return Response.json(await verifyStoredBatch(context.db,body),{headers:responseHeaders});
    fail(body.mode===undefined || body.mode==='import','服务导入操作无效。');
    fail(Object.keys(body).every(key=>['mode','entity','records','name','evidence','note','dryRun','revision'].includes(key)),'服务导入包含不支持的字段。');
    fail(['sites','metrics','mappings','issues','audits','archives'].includes(String(body.entity)),'服务入口仅允许站点补空、指标、Owner 候选、历史问题、审计快照与原始档案导入。');
    const result=await importRecords(context);
    // Do not expose private record contents through the service status/import response.
    const {state:updatedState,...outcome}=result as typeof result & {state?:AppState};
    return Response.json({...outcome,...(updatedState?await serviceStatus(context.db):{})},{headers:responseHeaders});
  }catch(error){
    if(error instanceof ApiError)return Response.json({ok:false,error:error.message},{status:error.status,headers:responseHeaders});
    console.error('SEO service import error',error instanceof Error?error.message:'unknown');
    return Response.json({ok:false,error:'服务导入未完成，请核对记录并重试；原有记录不会被部分覆盖。'},{status:500,headers:responseHeaders});
  }
}

async function ensureInitialized(db:D1Database){
  // Schema is exclusively migration-owned. This inserts only user-requested inventory slots.
  const statements=[db.prepare("INSERT OR IGNORE INTO seo_app_meta(key,revision,mutation_token) VALUES ('workspace',0,'')")];
  const now=dateTime();
  statements.push(db.prepare("INSERT OR IGNORE INTO seo_records(entity,id,data,updated_at) SELECT 'sites',json_extract(value,'$.id'),value,? FROM json_each(?)").bind(now,JSON.stringify(initialSites())));
  await db.batch(statements);
}
export async function readState(context:Context):Promise<AppState>{
  await ensureInitialized(context.db);
  const valueFields=['clicks','impressions','position','conversions','forms','calls','sessions','activeUsers','views','keyEvents'];
  const numericCondition=valueFields.map(field=>`json_type(data,'$.${field}') IN ('integer','real')`).join(' OR ');
  const result=await context.db.batch([
    context.db.prepare("SELECT revision FROM seo_app_meta WHERE key='workspace'"),
    context.db.prepare("SELECT entity,data FROM seo_records WHERE entity<>'archives' AND (entity<>'metrics' OR COALESCE(json_extract(data,'$.aggregationRole'),'primary')='primary') ORDER BY entity,id"),
    context.db.prepare('SELECT data FROM seo_import_batches ORDER BY imported_at DESC'),
    // The event preview must not smuggle large archive rawJson back into state.
    // Full immutable before/after values remain available through readAuditEvents.
    context.db.prepare(`SELECT id,timestamp,actor,action,entity,record_id AS recordId,note,CASE WHEN entity='archives' THEN 'null' ELSE before END AS before,CASE WHEN entity='archives' THEN 'null' ELSE after END AS after FROM seo_audit_events ORDER BY timestamp DESC,id DESC LIMIT ${context.omitEvents?0:200}`),
    context.db.prepare(context.omitInventory?'SELECT NULL WHERE 0':`SELECT json_extract(data,'$.siteId') AS siteId,json_extract(data,'$.source') AS source,json_extract(data,'$.grain') AS grain,COALESCE(json_extract(data,'$.aggregationRole'),'primary') AS aggregationRole,COUNT(*) AS recordCount,MIN(json_extract(data,'$.dateStart')) AS dateStartMin,MAX(json_extract(data,'$.dateEnd')) AS dateEndMax,MAX(json_extract(data,'$.observedAt')) AS latestObservedAt,MAX(json_extract(data,'$.importedAt')) AS latestImportedAt,SUM(CASE WHEN ${numericCondition} THEN 1 ELSE 0 END) AS hasValuesCount FROM seo_records WHERE entity='metrics' GROUP BY siteId,source,grain,aggregationRole ORDER BY siteId,source,grain,aggregationRole`),
    context.db.prepare('SELECT COUNT(*) AS count FROM seo_audit_events'),
    context.db.prepare(context.omitInventory?'SELECT NULL WHERE 0':"SELECT json_extract(data,'$.siteId') AS siteId,json_extract(data,'$.category') AS category,json_extract(data,'$.sourceFile') AS sourceFile,json_extract(data,'$.sourceMember') AS sourceMember,COUNT(*) AS chunkCount,SUM(json_extract(data,'$.rowCount')) AS rowCount FROM seo_records WHERE entity='archives' GROUP BY siteId,category,sourceFile,sourceMember ORDER BY siteId,category,sourceFile,sourceMember"),
  ]);
  const state:AppState={...emptyState,sites:[],mappings:[],issues:[],metrics:[],changes:[],baselines:[],backlinks:[],audits:[],archives:[],imports:[],events:[],revision:Number((result[0].results[0] as any)?.revision||0),viewer:context.actor};
  for(const row of result[1].results as {entity:Entity;data:string}[])if(isEntity(row.entity)){
    const record=JSON.parse(row.data);
    // Legacy core records are classified on read without rewriting stored data or approvals.
    if(row.entity==='sites' && record.portfolio===undefined)record.portfolio='core';
    (state[row.entity] as any[]).push(record);
  }
  state.imports=(result[2].results as {data:string}[]).map(r=>JSON.parse(r.data));
  state.events=(result[3].results as unknown as AuditEvent[]).map(event=>event.entity==='archives'?{...event,payloadOmitted:true}:event);
  if(!context.omitInventory){state.metricInventory=result[4].results as unknown as MetricInventoryEntry[];state.metricTotal=state.metricInventory.reduce((sum,row)=>sum+Number(row.recordCount),0);}
  if(!context.omitInventory){
    state.archiveInventory=result[6].results as unknown as ArchiveInventoryEntry[];
    state.archiveTotal=state.archiveInventory.reduce((sum,row)=>sum+Number(row.chunkCount),0);
    state.archiveRowTotal=state.archiveInventory.reduce((sum,row)=>sum+Number(row.rowCount),0);
  }
  state.eventTotal=Number((result[5].results[0] as any).count);state.stateIsPartial=true;
  return state;
}

export async function readMetricRecords(context:Context){
  const query=new URL(context.request.url).searchParams;
  const page=Number(query.get('page')||1),limit=Number(query.get('limit')||100);
  fail(Number.isInteger(page)&&page>=1,'页码必须为正整数。');
  fail(Number.isInteger(limit)&&limit>=1&&limit<=1000,'每页记录数须为1至1000。');
  const siteId=query.get('siteId')||'',cityValue=query.get('city')||'',source=query.get('source')||'',grain=query.get('grain')||'',role=query.get('role')||'',search=(query.get('search')||'').trim();
  fail(!source||['GSC','GA4'].includes(source),'指标来源无效。');
  fail(!grain||['site','page','query','query_page'].includes(grain),'数据粒度无效。');
  fail(!role||['primary','reference'].includes(role),'汇总用途无效。');
  fail(!cityValue||CITIES.includes(cityValue as any),'城市筛选无效。');
  fail(search.length<=200,'搜索内容不能超过200个字符。');
  const conditions=["r.entity='metrics'"];const values:(string|number)[]=[];
  for(const [field,value]of [['siteId',siteId],['source',source],['grain',grain]])if(value){conditions.push(`json_extract(r.data,'$.${field}')=?`);values.push(value);}
  if(role){conditions.push("COALESCE(json_extract(r.data,'$.aggregationRole'),'primary')=?");values.push(role);}
  if(cityValue){conditions.push("json_extract(s.data,'$.city')=?");values.push(cityValue);}
  if(search){
    const escaped=`%${search.replace(/[\\%_]/g,character=>`\\${character}`)}%`;
    conditions.push("(LOWER(COALESCE(json_extract(r.data,'$.query'),'')||' '||COALESCE(json_extract(r.data,'$.page'),'')||' '||COALESCE(json_extract(s.data,'$.domain'),'')||' '||COALESCE(json_extract(r.data,'$.sourceNote'),'')||' '||r.id) LIKE LOWER(?) ESCAPE '\\')");values.push(escaped);
  }
  const from=`FROM seo_records r LEFT JOIN seo_records s ON s.entity='sites' AND s.id=json_extract(r.data,'$.siteId') WHERE ${conditions.join(' AND ')}`;
  const result=await context.db.batch([
    context.db.prepare(`SELECT COUNT(*) AS total ${from}`).bind(...values),
    context.db.prepare(`SELECT r.data ${from} ORDER BY r.id LIMIT ? OFFSET ?`).bind(...values,limit,(page-1)*limit),
    context.db.prepare("SELECT revision FROM seo_app_meta WHERE key='workspace'"),
  ]);
  return {records:(result[1].results as {data:string}[]).map(row=>JSON.parse(row.data)),total:Number((result[0].results[0] as any).total),page,limit,revision:Number((result[2].results[0] as any)?.revision||0)};
}

function readPageOptions(request:Request){
  if(request.method!=='GET')throw new ApiError('此入口仅提供只读查询。',405);
  const query=new URL(request.url).searchParams;
  const offset=Number(query.get('offset')||0),limit=Number(query.get('limit')||100);
  fail(Number.isSafeInteger(offset)&&offset>=0,'分页偏移须为非负整数。');
  fail(Number.isSafeInteger(limit)&&limit>=1&&limit<=100,'每页记录数须为1至100。');
  const cityValue=query.get('city')||'',search=(query.get('search')||'').trim();
  fail(!cityValue||CITIES.includes(cityValue as any),'城市筛选无效。');
  fail(search.length<=200,'搜索内容不能超过200个字符。');
  const revisionText=query.get('revision');
  fail(revisionText===null||(/^\d+$/.test(revisionText)&&Number.isSafeInteger(Number(revisionText))),'数据版本须为非负整数。');
  return {query,offset,limit,cityValue,search,expectedRevision:revisionText===null?null:Number(revisionText)};
}
function assertReadRevision(expected:number|null,actual:number){
  if(expected!==null&&expected!==actual)throw new ApiError('读取期间数据版本已更新，请从第一页重新读取。',409);
}
function literalLike(value:string){return `%${value.replace(/[\\%_]/g,character=>`\\${character}`)}%`;}

export async function readArchiveRecords(context:Context):Promise<ArchiveRecordsPage>{
  const {query,offset,limit,cityValue,search,expectedRevision}=readPageOptions(context.request);
  const siteId=query.get('siteId')||'',category=query.get('category')||'',source=query.get('source')||'';
  fail(!siteId||id.safeParse(siteId).success,'站点筛选无效。');
  fail(!category||ARCHIVE_CATEGORIES.includes(category as any),'档案分类筛选无效。');
  fail(source.length<=30000,'来源文件筛选过长。');
  const conditions=["r.entity='archives'"];const values:(string|number)[]=[];
  for(const [field,value] of [['siteId',siteId],['category',category],['sourceFile',source]])if(value){conditions.push(`json_extract(r.data,'$.${field}')=?`);values.push(value);}
  if(cityValue){conditions.push("json_extract(s.data,'$.city')=?");values.push(cityValue);}
  if(search){
    conditions.push("LOWER(r.id||' '||COALESCE(json_extract(r.data,'$.title'),'')||' '||COALESCE(json_extract(r.data,'$.summary'),'')||' '||COALESCE(json_extract(r.data,'$.sourceFile'),'')||' '||COALESCE(json_extract(r.data,'$.sourceMember'),'')||' '||COALESCE(json_extract(r.data,'$.sourceStatus'),'')||' '||COALESCE(json_extract(r.data,'$.rawJson'),'')||' '||COALESCE(json_extract(s.data,'$.domain'),'')) LIKE LOWER(?) ESCAPE '\\'");
    values.push(literalLike(search));
  }
  const from=`FROM seo_records r LEFT JOIN seo_records s ON s.entity='sites' AND s.id=json_extract(r.data,'$.siteId') WHERE ${conditions.join(' AND ')}`;
  // Counts, rows and revision share one read transaction. Source row totals are
  // provenance volume, never an inferred count of unique URLs or current tasks.
  const result=await context.db.batch([
    context.db.prepare(`SELECT COUNT(*) AS total,COALESCE(SUM(json_extract(r.data,'$.rowCount')),0) AS rowTotal ${from}`).bind(...values),
    context.db.prepare(`SELECT r.data ${from} ORDER BY r.id LIMIT ? OFFSET ?`).bind(...values,limit,offset),
    context.db.prepare("SELECT revision FROM seo_app_meta WHERE key='workspace'"),
  ]);
  const totals=result[0].results[0] as {total:number;rowTotal:number};
  const rows=(result[1].results as {data:string}[]).map(row=>JSON.parse(row.data) as ArchiveRecord);
  const revision=Number((result[2].results[0] as any)?.revision||0);assertReadRevision(expectedRevision,revision);
  const total=Number(totals.total);
  return {rows,total,rowTotal:Number(totals.rowTotal),offset,nextOffset:offset+rows.length<total?offset+rows.length:null,revision};
}

export async function readAuditEvents(context:Context):Promise<AuditEventsPage>{
  const {query,offset,limit,cityValue,search,expectedRevision}=readPageOptions(context.request);
  const entity=query.get('entity')||'';
  fail(!entity||isEntity(entity),'日志记录类型筛选无效。');
  const conditions:string[]=[];const values:(string|number)[]=[];
  if(entity){conditions.push('e.entity=?');values.push(entity);}
  if(cityValue){
    const before="CASE WHEN json_valid(e.before) THEN e.before ELSE '{}' END";
    const after="CASE WHEN json_valid(e.after) THEN e.after ELSE '{}' END";
    // Resolve ownership from immutable event snapshots, including deletions and
    // multi-site changes. Current records may no longer exist or have changed.
    conditions.push(`EXISTS(SELECT 1 FROM seo_records s WHERE s.entity='sites' AND json_extract(s.data,'$.city')=? AND ((e.entity='sites' AND s.id=e.record_id) OR s.id=json_extract(${before},'$.siteId') OR s.id=json_extract(${after},'$.siteId') OR s.id IN (SELECT value FROM json_each(${before},'$.siteIds')) OR s.id IN (SELECT value FROM json_each(${after},'$.siteIds'))))`);
    values.push(cityValue);
  }
  if(search){
    conditions.push("LOWER(e.id||' '||e.timestamp||' '||e.actor||' '||e.action||' '||e.entity||' '||e.record_id||' '||e.note||' '||e.before||' '||e.after) LIKE LOWER(?) ESCAPE '\\'");
    values.push(literalLike(search));
  }
  const from=`FROM seo_audit_events e${conditions.length?` WHERE ${conditions.join(' AND ')}`:''}`;
  const result=await context.db.batch([
    context.db.prepare(`SELECT COUNT(*) AS total ${from}`).bind(...values),
    context.db.prepare(`SELECT e.id,e.timestamp,e.actor,e.action,e.entity,e.record_id AS recordId,e.note,e.before,e.after ${from} ORDER BY e.timestamp DESC,e.id DESC LIMIT ? OFFSET ?`).bind(...values,limit,offset),
    context.db.prepare("SELECT revision FROM seo_app_meta WHERE key='workspace'"),
  ]);
  const total=Number((result[0].results[0] as any).total),rows=result[1].results as unknown as AuditEvent[];
  const revision=Number((result[2].results[0] as any)?.revision||0);assertReadRevision(expectedRevision,revision);
  return {rows,total,offset,nextOffset:offset+rows.length<total?offset+rows.length:null,revision};
}

function jsonChunks(values:unknown[],maxRows=200):string[]{
  const encoder=new TextEncoder();const chunks:string[]=[];let chunk:string[]=[];let bytes=2;
  for(const value of values){
    const encoded=JSON.stringify(value);const size=encoder.encode(encoded).byteLength;
    fail(size+2<750000,'单项写入内容过大，请缩减来源说明后分批重试。');
    if(chunk.length&&(chunk.length>=maxRows||bytes+size+1>=750000)){chunks.push(`[${chunk.join(',')}]`);chunk=[];bytes=2;}
    chunk.push(encoded);bytes+=size+(chunk.length>1?1:0);
  }
  if(chunk.length)chunks.push(`[${chunk.join(',')}]`);
  return chunks;
}
async function loadArchiveCandidates(context:Context,rawRecords:unknown[],state:AppState){
  const recordIds=[...new Set(rawRecords.flatMap(raw=>raw&&typeof raw==='object'&&id.safeParse((raw as any).id).success?[(raw as any).id as string]:[]))];
  const existing=new Map((state.archives||[]).map(record=>[record.id,record]));
  // Import idempotence needs only the submitted IDs, never the full archive.
  for(const chunk of jsonChunks(recordIds,1000)){
    const result=await context.db.batch([context.db.prepare("SELECT data FROM seo_records WHERE entity='archives' AND id IN (SELECT value FROM json_each(?))").bind(chunk)]);
    for(const row of result[0].results as {data:string}[]){const record=JSON.parse(row.data) as ArchiveRecord;existing.set(record.id,record);}
  }
  state.archives=[...existing.values()];
}
const REFERENCE_LOOKUP_FIELDS=['snapshotId','siteId','source','grain','query','page','device','country','searchType','channel','dateStart','dateEnd','property','dateTimezone','searchAppearance'] as const;
function referenceLookupKey(metric:Metric){return JSON.stringify(REFERENCE_LOOKUP_FIELDS.map(field=>metric[field]||''));}
async function loadMetricCandidates(context:Context,rawRecords:unknown[],state:AppState){
  const existing=new Map(state.metrics.map(record=>[record.id,record]));
  const recordIds=[...new Set(rawRecords.flatMap(raw=>raw&&typeof raw==='object'&&id.safeParse((raw as any).id).success?[(raw as any).id as string]:[]))];
  for(const chunk of jsonChunks(recordIds,1000)){
    const result=await context.db.batch([context.db.prepare("SELECT data FROM seo_records WHERE entity='metrics' AND id IN (SELECT value FROM json_each(?))").bind(chunk)]);
    for(const row of result[0].results as {data:string}[]){const metric=JSON.parse(row.data) as Metric;existing.set(metric.id,metric);}
  }
  state.metrics=[...existing.values()];
  const targets=new Set<string>();const lookups=new Set<string>();
  for(const raw of rawRecords)try{
    const record=validateRecord('metrics',raw,state) as unknown as Metric;
    if(record.aggregationRole!=='reference')continue;
    const known=existing.get(record.id);if(known&&metricKey(known)===metricKey(record))continue;
    targets.add(metricKey(record));lookups.add(referenceLookupKey(record));
  }catch{/* Row errors are reported by the normal validation pass. */}
  const lookupSql=`json_array(${REFERENCE_LOOKUP_FIELDS.map(field=>`COALESCE(json_extract(data,'$.${field}'),'')`).join(',')})`;
  for(const chunk of jsonChunks([...lookups],1000)){
    let cursor='';
    // IN builds one bounded lookup set; independent snapshots do not create one
    // SQL request each. Original Query text and Page fragments remain distinct.
    while(true){
      const result=await context.db.batch([context.db.prepare(`SELECT id,data FROM seo_records WHERE entity='metrics' AND json_extract(data,'$.aggregationRole')='reference' AND ${lookupSql} IN (SELECT value FROM json_each(?)) AND id>? ORDER BY id LIMIT 500`).bind(chunk,cursor)]);
      const rows=result[0].results as {id:string;data:string}[];
      for(const row of rows){const metric=JSON.parse(row.data) as Metric;if(targets.has(metricKey(metric)))existing.set(metric.id,metric);}
      if(rows.length<500)break;cursor=rows[rows.length-1].id;
    }
  }
  state.metrics=[...existing.values()];
}

function siteImportRecord(raw:unknown,state:AppState):Row {
  fail(raw&&typeof raw==='object'&&!Array.isArray(raw),'站点补空记录格式无效。');
  const input=raw as Record<string,unknown>;const previous=state.sites.find(site=>site.id===input.id);
  fail(previous,'站点补空必须使用现有席位编号。');
  const supplied=Object.fromEntries(Object.entries(input).filter(([key,value])=>key==='id'||(value!==undefined&&value!==null&&value!=='')));
  const record=validateRecord('sites',{...previous,...supplied},state);
  const fillFields=new Set(['domain','brand','service','ownerUrl','evidence','notes','provenanceNotes']);
  for(const key of Object.keys(supplied)){
    const oldValue=(previous as any)[key],newValue=record[key];
    if(canonicalJson(oldValue)===canonicalJson(newValue))continue;
    const blank=oldValue===undefined||oldValue===null||oldValue===''||(key==='brand'&&oldValue==='待确认');
    fail(fillFields.has(key)&&blank,`站点“${FIELD_LABELS[key]||'字段'}”已有记录或属于人工作业字段，导入只能补空，不能覆盖。`);
  }
  return record;
}

type Mutation={entity:Entity;record?:Row;removeId?:string;before?:Row|null};
async function atomicWrite(context:Context,revision:number,mutations:Mutation[],action:string,note:string,batch?:ImportBatch){
  const token=freshId('lock');const now=dateTime();
  const statements=[context.db.prepare("UPDATE seo_app_meta SET revision=revision+1,mutation_token=? WHERE key='workspace' AND revision=?").bind(token,revision)];
  const put=mutations.filter(m=>m.record);
  for(const chunk of jsonChunks(put.map(m=>({entity:m.entity,id:m.record!.id,data:JSON.stringify(m.record),updatedAt:now})))){
    statements.push(context.db.prepare("INSERT INTO seo_records(entity,id,data,updated_at) SELECT json_extract(value,'$.entity'),json_extract(value,'$.id'),json_extract(value,'$.data'),json_extract(value,'$.updatedAt') FROM json_each(?) WHERE EXISTS(SELECT 1 FROM seo_app_meta WHERE key='workspace' AND mutation_token=?) ON CONFLICT(entity,id) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at").bind(chunk,token));
  }
  for(const m of mutations.filter(m=>m.removeId))statements.push(context.db.prepare("DELETE FROM seo_records WHERE entity=? AND id=? AND EXISTS(SELECT 1 FROM seo_app_meta WHERE key='workspace' AND mutation_token=?)").bind(m.entity,m.removeId!,token));
  // One immutable event per changed record. Each JSON binding stays below
  // 750 KB / 200 rows, while all records and events share the revision guard.
  for(const chunk of jsonChunks(mutations.map(m=>({id:freshId('event'),timestamp:now,actor:context.actor,action,entity:m.entity,recordId:m.record?.id||m.removeId!,note,before:JSON.stringify(m.before||null),after:JSON.stringify(m.record||null)})))){
    statements.push(context.db.prepare("INSERT INTO seo_audit_events(id,timestamp,actor,action,entity,record_id,note,before,after) SELECT json_extract(value,'$.id'),json_extract(value,'$.timestamp'),json_extract(value,'$.actor'),json_extract(value,'$.action'),json_extract(value,'$.entity'),json_extract(value,'$.recordId'),json_extract(value,'$.note'),json_extract(value,'$.before'),json_extract(value,'$.after') FROM json_each(?) WHERE EXISTS(SELECT 1 FROM seo_app_meta WHERE key='workspace' AND mutation_token=?)").bind(chunk,token));
  }
  if(batch)statements.push(context.db.prepare("INSERT INTO seo_import_batches(id,data,imported_at) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM seo_app_meta WHERE key='workspace' AND mutation_token=?)").bind(batch.id,JSON.stringify(batch),batch.importedAt,token));
  const result=await context.db.batch(statements);
  if(!result[0].meta.changes)throw new ApiError('有其他页面先更新了记录。请刷新并重新确认后提交。',409);
  if(context.serviceImport)return {ok:true,...await serviceStatus(context.db)};
  return {ok:true,state:await readState({...context,omitEvents:false,omitInventory:false})};
}

export async function saveRecord(context:Context){
  const body=await bodyOf(context.request);const state=await readState(context);const revision=revisionOf(body,state);
  fail(isEntity(body.entity),'记录类型无效');const entity=body.entity;
  fail(entity!=='archives','原始档案只允许通过校验导入新增，不能手工编辑。');
  if(entity==='metrics')await loadMetricCandidates(context,[body.record],state);
  const record=validateRecord(entity,body.record,state);const before=recordsOf(state,entity).find(r=>r.id===record.id)||null;
  if(entity==='audits'){
    fail(!before,'历史审计快照保留原始内容；新的观察请建立独立快照。');
    fail(!auditCollision(record,recordsOf(state,'audits')),'该原始审计行已经存在，无需重复录入。');
  }
  if(entity==='metrics')fail(!metricCollision(record as unknown as Metric,state.metrics),'此时间段与维度的相同数据已经存在，无需重复录入。');
  return atomicWrite(context,revision,[{entity,record,before}],before?'更新记录':'新增记录',entity==='changes' && before?'方案编辑，原有 dry run 与审批已失效':'人工录入');
}
export async function deleteRecord(context:Context){
  const body=await bodyOf(context.request);const state=await readState(context);const revision=revisionOf(body,state);
  fail(isEntity(body.entity),'记录类型无效');const entity=body.entity;fail(typeof body.id==='string','记录编号无效');
  fail(entity!=='sites','站点席位保留，请编辑需要更新的站点。');
  fail(entity!=='audits','历史审计快照保留原始证据，不能从台账删除。');
  fail(entity!=='archives','原始档案保留完整来源，不能编辑或删除。');
  if(entity==='metrics')await loadMetricCandidates(context,[{id:body.id}],state);
  const before=recordsOf(state,entity).find(r=>r.id===body.id);fail(before,'记录不存在。');
  if(entity==='changes')fail(!(before as unknown as Change).dryRunResult && !(before as unknown as Change).executedAt,'已进入流程的批次保留完整审计记录，不能删除。');
  if(entity==='baselines')fail(!before.protected,'请先说明原因并解除胜出 URL 保护。');
  if(entity==='mappings')fail(!before.winnerProtected,'请先说明原因并解除胜出 URL 保护。');
  if(entity==='issues')fail(!state.changes.some(c=>c.issueIds.includes(body.id as string)),'该问题已经关联变更批次，请保留验证链路。');
  return atomicWrite(context,revision,[{entity,removeId:body.id,before}],'删除记录','人工删除；原始内容保留在审计日志中');
}
export async function advanceWorkflow(context:Context){
  const body=await bodyOf(context.request);const state=await readState(context);const revision=revisionOf(body,state);
  const before=state.changes.find(c=>c.id===body.id);fail(before,'批次不存在。');
  fail(typeof body.action==='string','流程操作无效');
  const record=workflowTransition(before,body.action,body,state,context.actor);
  const actionLabels:Record<string,string>={dry_run:'完成 dry run',approve:'人工确认',execute:'登记执行',verify_pass:'验证通过',verify_fail:'验证失败，需回滚',rollback:'人工确认并登记回滚',rollback_verify:'回滚验证通过'};
  return atomicWrite(context,revision,[{entity:'changes',record:record as unknown as Row,before:before as unknown as Row}],actionLabels[body.action]||'流程记录',String(body.note));
}

export async function importRecords(context:Context){
  const body=await bodyOf(context.request);const state=await readState({...context,omitEvents:true,omitInventory:true});const revision=revisionOf(body,state);
  fail(isEntity(body.entity) && IMPORT_ENTITIES.includes(body.entity),'此类型不支持导入，审批与验证记录必须通过流程创建。');
  const entity=body.entity;
  fail(Array.isArray(body.records) && body.records.length>0 && body.records.length<=1000,'每批请导入1至1000行。');
  fail(typeof body.dryRun==='boolean','请明确选择预览或正式导入。');
  if(entity==='metrics')await loadMetricCandidates(context,body.records,state);
  if(entity==='archives')await loadArchiveCandidates(context,body.records,state);
  const name=typeof body.name==='string'?body.name.slice(0,500):'人工导入';
  const evidence=typeof body.evidence==='string'?body.evidence:'';
  fail(!evidence || safeUrl(evidence),'导入来源证据须为完整 http(s) 链接。');
  fail(body.note===undefined || typeof body.note==='string','导入批次来源备注必须填写文字。');
  fail(body.note===undefined || body.note.length<=30000,'导入批次来源备注不能超过30000个字符。');
  const sourceNote=typeof body.note==='string'?body.note.trim():'';
  const preview:AppState=JSON.parse(JSON.stringify(state));
  const errors:string[]=[];const warnings:string[]=[];const mutations:Mutation[]=[];let skipped=0;
  const metricGroups=new Map<string,Metric[]>();
  if(entity==='metrics')for(const metric of preview.metrics){const key=metricGroupKey(metric);const group=metricGroups.get(key)||[];group.push(metric);metricGroups.set(key,group);}
  const batchId=freshId('import');const now=dateTime();const seenIds=new Set<string>();
  for(let index=0;index<body.records.length;index++){
    try{
      const raw=body.records[index];
      const record=entity==='sites'?siteImportRecord(raw,preview):validateRecord(entity,raw,preview);
      fail(!seenIds.has(record.id),'同一导入批次中记录编号不能重复。');seenIds.add(record.id);
      const before=recordsOf(preview,entity).find(r=>r.id===record.id)||null;
      if(entity==='metrics'){
        if(before){
          const incoming=record as unknown as Metric;const prior=before as unknown as Metric;
          fail(metricKey(incoming)===metricKey(prior) && metricValues(incoming)===metricValues(prior),'导入不能覆盖已有指标，请在数据记录中编辑原记录。');
          skipped++;continue;
        }
        const groupKey=metricGroupKey(record as unknown as Metric);const group=metricGroups.get(groupKey)||[];
        if(checkMetricIntervals(record as unknown as Metric,group)==='duplicate'){skipped++;continue;}
        (record as any).batchId=batchId;(record as any).importedAt=now;
        group.push(record as unknown as Metric);metricGroups.set(groupKey,group);
      } else if(before && canonicalJson(before)===canonicalJson(record)){skipped++;continue;}
      else if(before && entity!=='sites')throw new ApiError('相同编号已有不同内容，导入不能覆盖人工资料；请保留为独立历史记录。');
      if(entity==='audits'&&auditCollision(record,recordsOf(preview,'audits'))==='duplicate'){skipped++;continue;}
      if(context.serviceImport && entity==='mappings')fail(record.relationshipState==='candidate' && record.winnerProtected===false,'服务导入仅新增 Owner 候选，不能建立确认关系或胜出保护。');
      if(entity==='issues'){
        fail(record.status==='待执行','历史问题导入仅保留待执行状态，不能自动验证或推进作业。');
        if(context.serviceImport)fail(record.recordKind==='observed'||record.recordKind==='recommendation','历史问题须明确标为已观察事实或建议。');
      }
      const list=recordsOf(preview,entity);const existing=list.findIndex(r=>r.id===record.id);if(existing>=0)list[existing]=record;else list.push(record);
      mutations.push({entity,record,before});
    } catch(error){errors.push(`第${index+1}行：${error instanceof Error?error.message:'记录无效'}`);}
  }
  if(!evidence)warnings.push('未填写批次证据链接，请保留原始导出文件用于复核。');
  if(entity==='metrics' && mutations.some(m=>!(m.record as any).evidence) && !evidence)warnings.push('部分指标缺少来源链接；这不会被视为已验证结果。');
  if(body.dryRun || errors.length)return {ok:errors.length===0,added:mutations.length,skipped,errors,warnings};
  if(!mutations.length)return context.serviceImport?{ok:true,...await serviceStatus(context.db),added:0,skipped,errors:[],warnings}:{ok:true,state:await readState(context),added:0,skipped,errors:[],warnings};
  const batch:ImportBatch={id:batchId,name,source:entity,importedAt:now,rowCount:mutations.length,skipped,evidence,note:'人工确认导入；原始数据按行校验、去重并保留来源。'+(sourceNote?`\n\n${sourceNote}`:'')};
  const result=await atomicWrite(context,revision,mutations,'导入记录',`${name} · ${batchId}`,batch);
  return {...result,added:mutations.length,skipped,errors:[],warnings};
}
