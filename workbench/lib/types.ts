export type City = 'Brisbane' | 'Melbourne' | 'Sydney';
export type Brand = 'Mel One' | 'Ellis' | '待确认';
export type Portfolio = 'core' | 'commercial';
export type Status = '待执行' | '进行中' | '已验证' | '需回滚';
export type Stage = '审计' | 'dry run' | '人工确认' | '执行' | '验证' | '回滚';
export interface Site { id:string; code:string; domain:string; brand:Brand; city:City; portfolio:Portfolio; service:string; ownerUrl:string; pageStatus:string; indexStatus:string; internalLinks:string; sitemap:string; assignee:string; evidence:string; stage:Stage; nextStep:string; status:Status; confirmed:boolean; notes:string; provenanceNotes?:string }
export interface Mapping { id:string; siteId:string; query:string; page:string; owner:string; topic:string; intent:string; city:City; evidence:string; notes:string; winnerProtected:boolean; relationshipState?:'candidate'|'observed'|'confirmed'; observedAt?:string; sourceNote?:string }
export interface Issue { id:string; siteId:string; page:string; type:string; severity:'高'|'中'|'低'; status:Status; assignee:string; evidence:string; nextStep:string; depth:number|null; inlinks:number|null; observedAt:string; notes:string; recordKind?:'observed'|'recommendation'; scope?:'site'|'page'; sourceNote?:string }
export interface Metric { id:string; siteId:string; source:'GSC'|'GA4'; grain:'site'|'page'|'query'|'query_page'; dateStart:string; dateEnd:string; query:string; page:string; clicks:number|null; impressions:number|null; position:number|null; conversions:number|null; forms:number|null; calls:number|null; device:string; country:string; searchType:string; channel:string; evidence:string; importedAt:string; batchId:string; property?:string; dateTimezone?:string; observedAt?:string; sourceNote?:string; coverageVerified?:boolean; aggregationRole?:'primary'|'reference'; snapshotId?:string; referenceReason?:string; sourceStatus?:string; sourceColumn?:string; sessions?:number|null; activeUsers?:number|null; views?:number|null; keyEvents?:number|null; exactHosts?:string[]; dataState?:'final'|'partial'|'unknown'; searchAppearance?:string }
export interface Change { id:string; title:string; siteIds:string[]; pages:string[]; issueIds:string[]; stage:Stage; status:Status; assignee:string; before:string; after:string; reason:string; criteria:string; rollbackPlan:string; evidence:string; protectedOverride:string; createdAt:string; executedAt:string; verifiedAt:string; approvalBy:string; approvedAt:string; approvalNote:string; dryRunResult:string; executionEvidence:string; verificationEvidence:string; rollbackEvidence:string }
export interface Baseline { id:string; siteId:string; query:string; url:string; position:number|null; date:string; device:string; location:string; evidence:string; protected:boolean; notes:string }
export interface Backlink { id:string; siteId:string; platform:string; targetUrl:string; kind:string; status:Status; assignee:string; evidence:string; nextStep:string; observedAt:string; notes:string }
export interface AuditPage { id:string; siteId:string; url:string; contentType:string; statusCode:number|null; httpStatus:string; indexability:string; indexabilityStatus:string; title:string; metaDescription:string; h1:string; metaRobots:string; xRobotsTag:string; canonicalUrl:string; redirectUrl:string; redirectType:string; noindex:boolean|null; depth:number|null; folderDepth:number|null; inlinks:number|null; uniqueInlinks:number|null; outlinks:number|null; uniqueOutlinks:number|null; wordCount:number|null; responseTime:number|null; sitemapState:string; gscIndexStatus:string; actualAuditAt:string; auditTimezone:string; sourceObservedAt:string; sourceFile:string; sourceSheet:string; sourceRow:number; sourceFileSha256:string; snapshotId:string; evidence:string; sourceNote:string; rawFields:Record<string,string|number|boolean|null>; isHtml?:boolean|null }
export const ARCHIVE_CATEGORIES = ['内链图','HTTP与sitemap','历史评估','任务台账','待归属数据','来源说明'] as const;
export type ArchiveCategory = typeof ARCHIVE_CATEGORIES[number];
export interface ArchiveRecord { id:string; siteId:string; category:ArchiveCategory; title:string; sourceFile:string; sourceMember:string; sourceFileSha256:string; sourceRowStart:number; sourceRowEnd:number; rowCount:number; observedAt:string; evidence:string; sourceStatus:string; summary:string; rawJson:string }
export interface ArchiveInventoryEntry { siteId:string; category:ArchiveCategory; sourceFile:string; sourceMember:string; chunkCount:number; rowCount:number }
export interface ArchiveRecordsPage { rows:ArchiveRecord[]; total:number; rowTotal:number; offset:number; nextOffset:number|null; revision:number }
export interface ImportBatch { id:string; name:string; source:string; importedAt:string; rowCount:number; skipped:number; evidence:string; note:string }
export interface AuditEvent { id:string; timestamp:string; actor:string; action:string; entity:string; recordId:string; note:string; before:string; after:string; payloadOmitted?:boolean }
export interface AuditEventsPage { rows:AuditEvent[]; total:number; offset:number; nextOffset:number|null; revision:number }
export interface MetricInventoryEntry { siteId:string; source:Metric['source']; grain:Metric['grain']; aggregationRole:'primary'|'reference'; recordCount:number; dateStartMin:string; dateEndMax:string; latestObservedAt:string|null; latestImportedAt:string|null; hasValuesCount:number }
export interface AppState { sites:Site[]; mappings:Mapping[]; issues:Issue[]; metrics:Metric[]; changes:Change[]; baselines:Baseline[]; backlinks:Backlink[]; audits:AuditPage[]; archives:ArchiveRecord[]; imports:ImportBatch[]; events:AuditEvent[]; revision:number; viewer:string; metricInventory?:MetricInventoryEntry[]; metricTotal?:number; archiveInventory?:ArchiveInventoryEntry[]; archiveTotal?:number; archiveRowTotal?:number; eventTotal?:number; stateIsPartial?:boolean }
export type Entity = 'sites'|'mappings'|'issues'|'metrics'|'changes'|'baselines'|'backlinks'|'audits'|'archives';
export type WorkflowAction = 'dry_run'|'approve'|'execute'|'verify_pass'|'verify_fail'|'rollback'|'rollback_verify';
export interface ApiResult { ok:boolean; state?:AppState; error?:string; errors?:string[]; warnings?:string[]; added?:number; skipped?:number }
export interface AppActions { state:AppState; reload:()=>Promise<void>; save:(entity:Entity,record:any)=>Promise<boolean>; remove:(entity:Entity,id:string)=>Promise<boolean>; toast:(message:string,error?:boolean)=>void; city:string; search:string }
export const CITIES:City[] = ['Brisbane','Melbourne','Sydney'];
export const CITY_LABELS:Record<string,string> = {Brisbane:'布里斯班',Melbourne:'墨尔本',Sydney:'悉尼'};
export const CITY_COUNTS:Record<string,number> = {Brisbane:12,Melbourne:3,Sydney:9};
export const CORE_CITY_COUNTS = CITY_COUNTS;
export const COMMERCIAL_CITY_COUNTS:Record<string,number> = {Brisbane:1,Melbourne:0,Sydney:1};
export const TOTAL_CITY_COUNTS:Record<string,number> = {Brisbane:13,Melbourne:3,Sydney:10};
export const CORE_SITE_COUNT = 24;
export const COMMERCIAL_SITE_COUNT = 2;
export const TOTAL_SITE_COUNT = CORE_SITE_COUNT + COMMERCIAL_SITE_COUNT;
export const CORE_BRAND_COUNTS = {'Mel One':14,Ellis:10} as const;
export const PORTFOLIO_LABELS:Record<Portfolio,string> = {core:'核心站群',commercial:'商业站'};
export const STATUSES:Status[] = ['待执行','进行中','已验证','需回滚'];
export const STAGES:Stage[] = ['审计','dry run','人工确认','执行','验证','回滚'];
export const ISSUE_TYPES = ['已发现未收录','已抓取未收录','软404','多版本200','canonical','noindex','403','404','孤岛页','深度≥4','弱连接页','站点地图','跨站主题冲突','Query与Owner不匹配','其他技术SEO'];
export const emptyState:AppState = {sites:[],mappings:[],issues:[],metrics:[],changes:[],baselines:[],backlinks:[],audits:[],archives:[],imports:[],events:[],revision:0,viewer:''};
export function uid(prefix='rec'){return `${prefix}_${crypto.randomUUID()}`;}
export function today(){return new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Sydney',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
