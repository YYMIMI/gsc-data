import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import DataCoverageView from '../components/DataCoverageView';
import {Overview,MappingsView,MappingEditor,IssuesView,IssueEditor,EventsView,SiteProvenance,NAV,UI_VERSION} from '../components/OperationsApp';
import {emptyState,type AppActions,type AppState,type Site,type Metric,type Mapping,type Issue} from '../lib/types';

const site:Site={id:'site-a',code:'A',domain:'example.invalid',city:'Brisbane',brand:'待确认',portfolio:'core',service:'',ownerUrl:'',pageStatus:'待核实',indexStatus:'待核实',internalLinks:'待审计',sitemap:'待审计',assignee:'',evidence:'',stage:'审计',nextStep:'',status:'待执行',confirmed:false,notes:'',provenanceNotes:'2026-11-17 来源清单，仍待人工复核'};
const metric=(value:Partial<Metric>={}):Metric=>({id:'metric-a',siteId:site.id,source:'GSC',grain:'site',dateStart:'2026-11-20',dateEnd:'2026-11-22',query:'',page:'',clicks:3,impressions:30,position:5,conversions:null,forms:null,calls:null,device:'',country:'',searchType:'web',channel:'',evidence:'',importedAt:'2026-11-26T00:00:00Z',batchId:'test',...value});
const candidate:Mapping={id:'candidate-a',siteId:site.id,query:'roof repair idea',page:'',owner:'https://example.invalid/roof-repair/',topic:'roof repair',intent:'服务规划',city:site.city,evidence:'',notes:'',winnerProtected:true,relationshipState:'candidate',observedAt:'2026-11-17',sourceNote:'历史题库的规划主题，未提供 Query × Page 联合记录'};
const recommendation:Issue={id:'recommendation-a',siteId:site.id,page:'',type:'canonical',severity:'高',status:'待执行',assignee:'',evidence:'',nextStep:'先核对原始证据',depth:null,inlinks:null,observedAt:'2026-11-17',notes:'',recordKind:'recommendation',scope:'site',sourceNote:'历史工作单建议检查 canonical，并非当前新发现故障'};
const actions=(patch:Partial<AppState>={}):AppActions=>({state:{...emptyState,sites:[site],...patch},city:'全部城市',search:'',reload:async()=>{},save:async()=>false,remove:async()=>false,toast:()=>{}});
const html=(component:any,props:any)=>renderToStaticMarkup(createElement(component,props));

assert.equal(NAV.find(item=>item.id==='delivery')?.label,'审计交付');
assert.equal(new Set(NAV.map(item=>item.id)).size,NAV.length,'navigation IDs must stay unique');
assert.equal(UI_VERSION,'2026.12.03-workbench-ux');
assert.equal(NAV.find(item=>item.id==='enquiries')?.label,'真实询盘');
assert.equal(NAV.find(item=>item.id==='history')?.label,'历史趋势');

const overview=html(Overview,{...actions({metrics:[metric(),metric({id:'reference',aggregationRole:'reference',dateEnd:'2026-11-25'}),metric({id:'query',grain:'query',query:'x',dateEnd:'2026-11-24'})],issues:[recommendation]}),go:()=>{},goCity:()=>{},issueFilter:()=>{}});
assert.ok(overview.includes('当前范围 GSC 主汇总来源截止：2026-11-22'),'参考或Query数据不能推进总览截止日');
assert.ok(overview.includes('历史建议 1 项待复核'),'历史建议在总览独立提示');
assert.ok(!overview.includes('1 项高优先级'),'历史建议不计入当前技术故障数量');

// The historical AU/Web series ends before the latest unknown-scope CSV. GA4's
// warning must not hide the GSC scope/exclusion/coverage notices on the overview.
const scopedOverview=html(Overview,{...actions({metrics:[
 metric({id:'known-daily',dateStart:'2026-11-14',dateEnd:'2026-11-14',country:'Australia',clicks:2,impressions:20,coverageVerified:true}),
 metric({id:'latest-unknown',country:'未提供（原始文件）',device:'未提供（原始文件）',searchType:'未提供（原始文件）',coverageVerified:false}),
 metric({id:'ga4-unknown',source:'GA4',dateStart:'2026-11-10',country:'未提供（原始文件）',device:'未提供（原始文件）',searchType:'',channel:'未提供（原始文件）',clicks:null,impressions:null,position:null,keyEvents:4,coverageVerified:false}),
 metric({id:'later-reference',aggregationRole:'reference',dateEnd:'2026-11-25',clicks:999,impressions:9999})
]}),go:()=>{},goCity:()=>{},issueFilter:()=>{}});
assert.ok(scopedOverview.includes('当前范围 GSC 主汇总来源截止：2026-11-22'));
assert.ok(scopedOverview.includes('计入截至 2026-11-14 · 1 / 28 站点日'),'实际计入末日不得采用被排除的较新 CSV 或参考快照');
assert.ok(scopedOverview.includes('GSC 实际计入记录日期'));
assert.ok(scopedOverview.includes('2026-11-14 → 2026-11-14'));
assert.ok(scopedOverview.includes('已核实覆盖 1 / 28 站点日'));
assert.ok(scopedOverview.includes('GA4 筛选范围未核实'));
assert.ok(scopedOverview.includes('GSC 仅有一致筛选范围的数据：国家 au、搜索类型 web'));
assert.ok(scopedOverview.includes('1 条范围未核实记录保留于明细'));
assert.ok(scopedOverview.includes('GSC 所选站点或日期未完整覆盖'));

const mappingHtml=html(MappingsView,actions({mappings:[candidate]}));
assert.ok(mappingHtml.includes('Owner 候选'));assert.ok(mappingHtml.includes('未取得联合数据'));assert.ok(mappingHtml.includes('2026-11-17'));assert.ok(mappingHtml.includes(candidate.sourceNote!));
assert.ok(!mappingHtml.includes('胜出URL已保护'),'候选不能展示为已保护');
const candidateForm=html(MappingEditor,{initial:candidate,state:actions().state,onClose:()=>{},onSave:async()=>true});
const candidatePage=candidateForm.match(/<input[^>]*aria-label="Page · 实际落地页"[^>]*>/)?.[0]||'';
assert.ok(candidatePage);assert.ok(!candidatePage.includes('required'));
assert.match(candidateForm,/<input[^>]*aria-label="胜出URL保护"[^>]*disabled/);
const confirmedForm=html(MappingEditor,{initial:{...candidate,relationshipState:'confirmed',page:'https://example.invalid/'},state:actions().state,onClose:()=>{},onSave:async()=>true});
assert.match(confirmedForm,/<input[^>]*aria-label="Page · 实际落地页"[^>]*required/);

const issuesHtml=html(IssuesView,{...actions({issues:[recommendation]}),initialType:'全部问题',onCreateChange:()=>{}});
assert.ok(issuesHtml.includes('历史建议'));assert.ok(issuesHtml.includes('待复核'));assert.ok(issuesHtml.includes('站点范围'));assert.ok(issuesHtml.includes(recommendation.sourceNote!));assert.ok(issuesHtml.includes('2026-11-17'));
assert.ok(issuesHtml.includes('记录性质筛选'));
const siteIssueForm=html(IssueEditor,{initial:recommendation,state:actions().state,onClose:()=>{},onSave:async()=>true});
const sitePage=siteIssueForm.match(/<input[^>]*aria-label="问题页面 URL"[^>]*>/)?.[0]||'';
assert.ok(sitePage);assert.ok(!sitePage.includes('required'),'站点范围问题允许未指定页面');
assert.ok(html(SiteProvenance,{site}).includes(site.provenanceNotes!));

const inventory=[{siteId:site.id,source:'GSC' as const,grain:'site' as const,aggregationRole:'primary' as const,recordCount:7,dateStartMin:'2026-11-16',dateEndMax:'2026-11-22',latestObservedAt:'2026-11-25',latestImportedAt:'2026-11-26',hasValuesCount:7},{siteId:site.id,source:'GSC' as const,grain:'query' as const,aggregationRole:'reference' as const,recordCount:30,dateStartMin:'2026-10-01',dateEndMax:'2026-11-22',latestObservedAt:'2026-11-25',latestImportedAt:'2026-11-26',hasValuesCount:30},{siteId:site.id,source:'GSC' as const,grain:'page' as const,aggregationRole:'reference' as const,recordCount:20,dateStartMin:'2026-10-01',dateEndMax:'2026-11-22',latestObservedAt:'2026-11-25',latestImportedAt:'2026-11-26',hasValuesCount:20},{siteId:site.id,source:'GA4' as const,grain:'site' as const,aggregationRole:'primary' as const,recordCount:2,dateStartMin:'2026-11-10',dateEndMax:'2026-11-22',latestObservedAt:'2026-11-25',latestImportedAt:'2026-11-26',hasValuesCount:2}];
const coverageHtml=html(DataCoverageView,actions({metrics:[],metricInventory:inventory,metricTotal:59,stateIsPartial:true,mappings:[candidate]}));
assert.ok(coverageHtml.includes('30 条'),'库存必须显示尚未加载进state.metrics的Query记录');
assert.ok(coverageHtml.includes('2026-11-22'));assert.ok(coverageHtml.includes('当前库存无原始联合明细'));assert.ok(coverageHtml.includes('品牌待确认'));assert.ok(coverageHtml.includes('负责人未分配'));assert.ok(coverageHtml.includes('SERP 基线'));assert.ok(coverageHtml.includes('人工确认'));assert.ok(coverageHtml.includes('表单'));assert.ok(coverageHtml.includes('历史资料不代表当前已验证状态'));
const reportNote='11/26 报告记述四站已取得 3,179 条 Query × Page 联合数据，原始行待找回；20/380 行截图仅作参照。';
const reportBatch={id:'report-source',name:'历史联合资料来源说明',source:'报告参照',importedAt:'2026-11-26T00:00:00Z',rowCount:0,skipped:0,evidence:'https://example.invalid/report',note:reportNote};
const reportCoverage=html(DataCoverageView,actions({metrics:[],metricInventory:inventory,metricTotal:59,stateIsPartial:true,imports:[reportBatch,{...reportBatch,id:'duplicate-source'}]}));
assert.ok(reportCoverage.includes('联合资料的历史来源说明'));
assert.ok(reportCoverage.includes(reportNote),'历史联合取数的报告记述须从真实来源说明动态显示');
assert.equal(reportCoverage.split(reportNote).length-1,1,'相同说明只展示一次');
assert.ok(reportCoverage.includes('全工作区指标库存：59 条'),'报告声称的记录数不应增加已保存的指标库存');
assert.ok(reportCoverage.includes('不代表历史从未取得'),'库存缺口不得改写为从未抓取');
assert.ok(!coverageHtml.includes('3,179'),'没有对应来源记录时不能硬编码试点资料声称');
const fallbackHtml=html(DataCoverageView,actions({metrics:[metric({grain:'query',query:'x',aggregationRole:'reference'})]}));assert.ok(fallbackHtml.includes('1 条'),'完整state无库存时仍统计参考Query');
const partialWithoutInventory=html(DataCoverageView,actions({metrics:[],stateIsPartial:true}));assert.ok(partialWithoutInventory.includes('库存待载入'),'未加载完整库存时不得将数据说成不存在');

const event={id:'event',timestamp:'2026-11-26T00:00:00Z',actor:'User',action:'导入',entity:'metrics',recordId:'metric',note:'导入历史来源',before:'',after:''};
const eventsHtml=html(EventsView,actions({events:[event],eventTotal:201,stateIsPartial:true}));assert.ok(eventsHtml.includes('最近 1 条'));assert.ok(eventsHtml.includes('共 201 条'));assert.ok(eventsHtml.includes('筛选仅作用于已载入范围'));
console.log('Operations UI checks passed: historical facts vs suggestions, candidate semantics, conditional form requirements, partial-state inventory and event scope.');
