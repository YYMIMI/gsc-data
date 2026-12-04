import assert from 'node:assert/strict';
import {createElement,type ComponentType} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import OperationsApp,* as operations from '../components/OperationsApp';
import {emptyState,type AppActions,type Site,type Metric,type Mapping} from '../lib/types';
import MetricRecordsView,{MetricProvenance,MetricRecordsFeedback,metricRecordParams,filterMetricRecords,readMetricPageResponse,fetchMetricPage,collectMetricRecords,metricRecordsCSV} from '../components/MetricRecordsView';
import DataCoverageView from '../components/DataCoverageView';
import ImportView,{parseDelimited} from '../components/ImportView';

const html=<P extends object>(component:ComponentType<P>,props:P={} as P)=>renderToStaticMarkup(createElement(component,props));
const site:Site={id:'site_B01',code:'B01',domain:'one.example.invalid',city:'Brisbane',brand:'待确认',portfolio:'core',service:'',ownerUrl:'',pageStatus:'待核实',indexStatus:'待核实',internalLinks:'待审计',sitemap:'待审计',assignee:'',evidence:'',stage:'审计',nextStep:'',status:'待执行',confirmed:false,notes:''};
const metric:Metric={id:'query-1',siteId:site.id,source:'GSC',grain:'query',dateStart:'2026-10-01',dateEnd:'2026-10-28',query:'real roof repair query',page:'',clicks:2,impressions:20,position:4,conversions:null,forms:null,calls:null,device:'',country:'Australia',searchType:'web',channel:'',evidence:'',importedAt:'2026-11-26T00:00:00Z',batchId:'source-batch',aggregationRole:'reference',snapshotId:'original-query-table',referenceReason:'独立 Query 表'};
const candidate:Mapping={id:'candidate-1',siteId:site.id,query:'candidate topic only',page:'',owner:'https://one.example.invalid/roof/',topic:'roof',intent:'规划',city:'Brisbane',evidence:'',notes:'',winnerProtected:false,relationshipState:'candidate',observedAt:'2026-11-17',sourceNote:'历史候选'};
const props:AppActions={state:{...emptyState,sites:[site],metrics:[metric],mappings:[candidate]},city:'全部城市',search:'',reload:async()=>{},save:async()=>false,remove:async()=>false,toast:()=>{}};

// RED: the current shell falsely displays a hard-coded successful site count while loading.
const shell=html(OperationsApp);
assert.match(shell,/class="brand-count"[^>]*>—<\/span>/,'未载入工作区时不能声称26站已经读取成功');
assert.ok(shell.includes('刷新页面'),'数据刷新不能冒充前端版本刷新');
assert.ok(shell.includes('来源档案'),'来源档案须有清晰的侧栏入口');

const QueryOwnerView=operations.QueryOwnerView;
assert.equal(typeof QueryOwnerView,'function','Query 与 Owner 应有原始数据/候选分开的入口');
const queries=html(QueryOwnerView,props);
assert.ok(queries.includes('实际 Query')&&queries.includes('实际 Page')&&queries.includes('联合证据')&&queries.includes('Owner 候选'));
assert.ok(queries.includes(metric.query),'默认视图应读取实际Query，而不是只读候选mapping');
assert.ok(!queries.includes(candidate.query),'默认实际Query表不能混入规划候选');
const owners=html(QueryOwnerView,{...props,initialTab:'owners'});
assert.ok(owners.includes(candidate.query)&&owners.includes('未取得联合数据'));
assert.ok(!owners.includes('胜出URL已保护'));

// Source and grain remain real source dimensions; neither the UI nor exports invent Page pairing.
const pageMetric:Metric={...metric,id:'page-1',query:'',page:'https://one.example.invalid/roof/',grain:'page'};
const otherSite:Site={...site,id:'site_S01',code:'S01',domain:'two.example.invalid',city:'Sydney'};
const otherMetric:Metric={...metric,id:'query-2',siteId:otherSite.id,query:'second site query'};
const sharedState={...props.state,sites:[site,otherSite],metrics:[metric,pageMetric,otherMetric]};
// A newly imported reference snapshot stays discoverable without entering primary aggregates.
const latestReference:Metric={...metric,id:'latest-site-reference',grain:'site',query:'',page:'',clicks:918273,dateStart:'2026-11-11',dateEnd:'2026-11-25',observedAt:'2026-11-26T00:00:00Z',sourceNote:'GSC 變更後（PT）',snapshotId:'latest-site-snapshot-marker'};
const primarySite:Metric={...latestReference,id:'primary-site',aggregationRole:'primary',dateEnd:'2026-10-28',dateStart:'2026-10-01',snapshotId:'primary-site-marker',clicks:3};
const snapshotState={...sharedState,metrics:[...sharedState.metrics,latestReference,primarySite,{...latestReference,id:'other-source-window',sourceNote:'GSC 變更前（PT）',snapshotId:'other-window-marker'},{...latestReference,id:'ga4-snapshot',source:'GA4' as const,snapshotId:'ga4-snapshot-marker'},{...metric,id:'query-snapshot',sourceNote:latestReference.sourceNote,snapshotId:'query-snapshot-marker'},{...pageMetric,id:'page-snapshot',sourceNote:latestReference.sourceNote,snapshotId:'page-snapshot-marker'},{...latestReference,id:'other-site-snapshot',siteId:otherSite.id,snapshotId:'other-site-snapshot-marker'}]};
const snapshotOverview=html(operations.Overview,{...props,state:snapshotState,go:()=>{},goCity:()=>{},issueFilter:()=>{}});
assert.match(snapshotOverview,/主汇总来源截止：2026-10-28/,'总览截止必须明确只代表主汇总，不能冒称所有来源的最新截止');
assert.ok(snapshotOverview.includes('本次补充区间快照'),'本次 reference 补充必须在总览有独立只读入口，不能永久称为最新');
const querySnapshotEntry=html(QueryOwnerView,{...props,go:()=>{}});
assert.ok(querySnapshotEntry.includes('本次补充区间快照'),'Query / Owner 必须提供本次快照入口而不混入实际 Query');
const snapshotNavigation:unknown[]=[];
const snapshotLink=operations.LatestSiteSnapshotLink({siteId:site.id,go:(view,options)=>snapshotNavigation.push({view,options})});
snapshotLink.props.onClick();
assert.deepEqual(snapshotNavigation,[{view:'imports',options:{siteId:site.id,recordPreset:'latest-site-snapshot',search:'GSC 變更後（PT）'}}],'只读入口必须同时传站点、预设与可编辑搜索');
const snapshotHtml=html(ImportView,{...props,state:snapshotState,search:'GSC 變更後（PT）',initialSiteId:site.id,recordPreset:'latest-site-snapshot'});
assert.ok(snapshotHtml.includes('latest-site-snapshot-marker')&&!snapshotHtml.includes('primary-site-marker')&&!snapshotHtml.includes('other-window-marker')&&!snapshotHtml.includes(metric.query),'快照入口仅定位真实 GSC / site / reference / 指定来源搜索');
for(const excluded of ['ga4-snapshot-marker','query-snapshot-marker','page-snapshot-marker','other-site-snapshot-marker'])assert.ok(!snapshotHtml.includes(excluded),`初始快照筛选应排除 ${excluded}`);
assert.ok(snapshotHtml.includes('筛选数据记录来源')&&snapshotHtml.includes('筛选记录粒度')&&snapshotHtml.includes('筛选汇总角色'),'快照只是初始筛选，不能锁死现有筛选控件');
for(const label of ['筛选数据记录来源','筛选记录粒度','筛选汇总角色'])assert.ok(!snapshotHtml.match(new RegExp(`<select[^>]*aria-label="${label}"[^>]*>`))?.[0].includes('disabled'),'快照筛选控件保持可编辑');
assert.ok(!snapshotHtml.includes('>编辑<')&&!snapshotHtml.includes('>删除<')&&!snapshotHtml.includes('手动录入指标')&&!snapshotHtml.includes('确认写入'),'快照入口只读，不暴露写入操作');
assert.ok(snapshotHtml.includes('来源区间总量')&&snapshotHtml.includes('截止日')&&snapshotHtml.includes('观测日')&&snapshotHtml.includes('不是等长环比')&&snapshotHtml.includes('Owner'),'快照必须说明时间和证据边界');
const emptySnapshot=html(ImportView,{...props,state:{...snapshotState,metrics:[]},search:'no-matching-source',recordPreset:'latest-site-snapshot'});
assert.ok(emptySnapshot.includes('不能据此判断未导入'),'当前筛选 0 条不能推断补充来源尚未导入');
const selectedQueries=html(QueryOwnerView,{...props,state:sharedState,initialSiteId:site.id});
assert.ok(selectedQueries.includes(metric.query)&&!selectedQueries.includes(otherMetric.query),'站点入口须传递到原始Query过滤');
assert.ok(!selectedQueries.includes(pageMetric.page),'独立Page记录不能混入Query表作为落地页');
const selectedPages=html(QueryOwnerView,{...props,state:sharedState,initialSiteId:site.id,initialTab:'page'});
assert.ok(selectedPages.includes(pageMetric.page)&&!selectedPages.includes(metric.query));
const joint=html(QueryOwnerView,{...props,state:sharedState,initialTab:'joint'});
assert.ok(joint.includes('当前筛选确有 0 条记录')&&joint.includes('无原始联合明细'));
assert.ok(!joint.includes(metric.query)&&!joint.includes(pageMetric.page));
const selectedOwners=html(QueryOwnerView,{...props,state:{...sharedState,mappings:[candidate,{...candidate,id:'candidate-2',siteId:otherSite.id,city:'Sydney',query:'other owner candidate'}]},initialTab:'owners',initialSiteId:site.id});
assert.ok(selectedOwners.includes(candidate.query)&&!selectedOwners.includes('other owner candidate'));
const partialState={...sharedState,metrics:[],metricTotal:31190,stateIsPartial:true,metricInventory:[{siteId:site.id,source:'GSC' as const,grain:'query' as const,aggregationRole:'reference' as const,recordCount:24026,dateStartMin:metric.dateStart,dateEndMax:metric.dateEnd,latestObservedAt:null,latestImportedAt:metric.importedAt,hasValuesCount:24026}]};
const partialQuery=html(QueryOwnerView,{...props,state:partialState});
assert.ok(partialQuery.includes('24,026')&&partialQuery.includes('正在读取原始记录'),'部分state中的空metrics不能冒充原始Query不存在');
assert.ok(!partialQuery.includes('当前筛选确有 0 条记录'));
const sourceLocked=html(MetricRecordsView,{...props,fixedSource:'GSC',fixedGrain:'query'});
assert.ok(!sourceLocked.includes('aria-label="筛选数据记录来源"')&&!sourceLocked.includes('aria-label="筛选记录粒度"'),'Query/Page入口必须锁定真实来源和粒度');
assert.ok(!sourceLocked.includes('>删除<')&&!sourceLocked.includes('>编辑<'),'原始分析入口是只读视图');

const params=metricRecordParams({city:'全部城市',siteId:site.id,source:'GSC',grain:'query',role:'reference',search:'roof & leak'},2,50);
assert.equal(params.get('city'),null);assert.equal(params.get('siteId'),site.id);assert.equal(params.get('source'),'GSC');assert.equal(params.get('grain'),'query');assert.equal(params.get('search'),'roof & leak');assert.equal(params.get('page'),'2');
assert.deepEqual(filterMetricRecords(sharedState,{source:'GSC',grain:'query',siteId:site.id}).map(row=>row.id),[metric.id]);
assert.deepEqual(filterMetricRecords(sharedState,{city:'Sydney',search:'SECOND SITE'}).map(row=>row.id),[otherMetric.id]);
assert.deepEqual(filterMetricRecords(sharedState,{source:'GA4'}),[]);

// Loading, errors and a successful zero-row response are mutually exclusive states.
const errorHtml=html(MetricRecordsFeedback,{status:'error',error:'登录状态需要刷新',onRetry:()=>{}});
assert.ok(errorHtml.includes('role="alert"')&&errorHtml.includes('不表示记录为 0'));
assert.ok(!errorHtml.includes('当前筛选确有 0 条记录')&&!errorHtml.includes('还没有指标记录'));
assert.ok(html(MetricRecordsFeedback,{status:'loading'}).includes('role="status"'));
assert.ok(html(MetricRecordsFeedback,{status:'empty'}).includes('当前筛选确有 0 条记录'));
await assert.rejects(readMetricPageResponse(new Response('login page',{status:200})),/登录状态/);
await assert.rejects(readMetricPageResponse(Response.json({error:'无访问权限'},{status:401})),/无访问权限/);
await assert.rejects(readMetricPageResponse(Response.json({records:[],total:-1,revision:76})),/格式无效/);
await assert.rejects(readMetricPageResponse(Response.json({records:[{query:'missing id'}],total:1,revision:76})),/格式无效/);
assert.deepEqual(await readMetricPageResponse(Response.json({records:[],total:0,revision:76})),{records:[],total:0,revision:76});

// Pure mocked network boundary: read-only paging, stable versions, missing and duplicate-page guards.
const requests:{url:string;method:string|undefined}[]=[];
const fakePage=async(input:string,init?:RequestInit)=>{
  requests.push({url:input,method:init?.method});
  const url=new URL(input,'https://isolated.example.invalid');
  const offset=(Number(url.searchParams.get('page'))-1)*Number(url.searchParams.get('limit'));
  return Response.json({records:[metric,pageMetric,otherMetric].slice(offset,offset+Number(url.searchParams.get('limit'))),total:3,revision:76});
};
const onePage=await fetchMetricPage({source:'GSC'},2,2,fakePage);
assert.equal(onePage.records[0].id,otherMetric.id);
const exported=await collectMetricRecords({source:'GSC',siteId:site.id},fakePage,2);
assert.deepEqual(exported.records.map(row=>row.id),[metric.id,pageMetric.id,otherMetric.id]);
assert.equal(exported.total,3);assert.equal(exported.revision,76);
assert.ok(requests.every(request=>request.method==='GET'&&request.url.startsWith('/api/metric-records?')));
let requestNumber=0;
await assert.rejects(collectMetricRecords({},async()=>Response.json({records:[{...metric,id:String(++requestNumber)}],total:2,revision:requestNumber===1?76:77}),1),/版本发生变化/);
requestNumber=0;
await assert.rejects(collectMetricRecords({},async()=>Response.json({records:[{...metric,id:String(++requestNumber)}],total:requestNumber===1?2:3,revision:76}),1),/总数发生变化/);
await assert.rejects(collectMetricRecords({},async()=>Response.json({records:[metric],total:2,revision:76}),1),/重复记录/);
requestNumber=0;
await assert.rejects(collectMetricRecords({},async()=>Response.json({records:++requestNumber===1?[metric]:[],total:2,revision:76}),1),/分页不完整/);

// Every source field remains available in details/CSV. Editing receives the full original object.
const detailed:Metric={...metric,exactHosts:['one.example.invalid','www.one.example.invalid'],coverageVerified:false,dataState:'partial',property:'sc-domain:one.example.invalid',sourceStatus:'原始状态',sourceColumn:'历史列组',sourceNote:'line one\nline "two"',dateTimezone:'America/Los_Angeles',observedAt:'2026-11-25T00:00:00Z',searchAppearance:'富媒体'};
const provenance=html(MetricProvenance,{metric:detailed});
assert.ok(provenance.includes(detailed.batchId)&&provenance.includes(detailed.snapshotId!)&&provenance.includes(detailed.importedAt)&&provenance.includes('完整原始字段'));
// Reused inside the manual metric form: exporting a record must never submit/save it.
const provenanceInForm=renderToStaticMarkup(createElement('form',null,createElement(MetricProvenance,{metric:detailed})));
const downloadButton=provenanceInForm.match(/<button\b([^>]*)>下载原始 JSON<\/button>/);
assert.ok(downloadButton,'来源详情须提供原始 JSON 下载按钮');
assert.match(downloadButton[1],/\btype="button"/,'下载原始 JSON 必须为非提交按钮，不能触发手动指标表单保存');
const csv=metricRecordsCSV([detailed],sharedState);
const [headers,values]=parseDelimited(csv);
const exportedRow=Object.fromEntries(headers.map((label,index)=>[label,values[index]]));
assert.equal(exportedRow['导入批次 ID'],detailed.batchId);assert.equal(exportedRow['导入时间'],detailed.importedAt);assert.equal(exportedRow['原始来源说明'],detailed.sourceNote);assert.equal(exportedRow['来源快照 ID'],detailed.snapshotId);assert.deepEqual(JSON.parse(exportedRow['精确主机']),detailed.exactHosts);assert.equal(exportedRow['日覆盖已核实'],'false');assert.equal(exportedRow['Page'],'');assert.equal(exportedRow['数据粒度'],'query');
const unsafeCsv=metricRecordsCSV([{...metric,query:'=1+1'}],sharedState);assert.ok(unsafeCsv.includes("'=1+1"),'CSV需防止来源内容执行为公式');
const importHtml=html(ImportView,{...props,state:sharedState,initialSiteId:site.id});
assert.ok(importHtml.indexOf('数据记录')<importHtml.indexOf('数据导入</h3>'),'原始记录不能埋在导入表单及历史批次之后');
assert.ok(importHtml.includes(metric.query)&&!importHtml.includes(otherMetric.query),'导入页接收父层站点筛选');

const scopeHtml=html(DataCoverageView,{...props,state:sharedState,initialSiteId:site.id,onOpenRecords:()=>{}});
assert.ok(scopeHtml.includes('查看实际 Query')&&scopeHtml.includes('查看实际 Page'));
assert.ok(!scopeHtml.includes('<strong class="mono">two.example.invalid</strong>'),'数据覆盖入口接收父层siteId');
const loadedStatus=html(operations.WorkspaceDataStatus,{state:{...sharedState,revision:76},loading:false,error:'',loadedAt:'2026-11-26T04:14:50Z',onReload:()=>{},onRefreshPage:()=>{}});
assert.ok(loadedStatus.includes('已载入 2 站')&&loadedStatus.includes('r76')&&loadedStatus.includes(operations.UI_VERSION));
const failedStatus=html(operations.WorkspaceDataStatus,{state:{...sharedState,revision:76},loading:false,error:'offline',loadedAt:'2026-11-26T04:14:50Z',onReload:()=>{},onRefreshPage:()=>{}});
assert.ok(failedStatus.includes('数据读取失败')&&failedStatus.includes('上次成功读取')&&!failedStatus.includes('已载入 2 站'));
console.log('Visibility UI and data checks passed: 4 source-separated views, site scoping, real pagination contracts, loading/error/empty states, read-only exports, source fidelity and runtime version status.');
