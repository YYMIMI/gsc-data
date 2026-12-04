import assert from 'node:assert/strict';
import {after,test} from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';

fs.mkdirSync('.sites-runtime',{recursive:true});
const temp=fs.mkdtempSync(path.resolve('.sites-runtime/codex-export-'));
for(const name of ['types','codex-export']){
  const source=fs.readFileSync(`lib/${name}.ts`,'utf8');
  const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText.replaceAll("from './types'","from './types.mjs'");
  fs.writeFileSync(path.join(temp,`${name}.mjs`),code);
}
const {codexTasks}=await import(pathToFileURL(path.join(temp,'codex-export.mjs')).href);
const {emptyState}=await import(pathToFileURL(path.join(temp,'types.mjs')).href);
after(()=>fs.rmSync(temp,{recursive:true,force:true}));

const site={id:'site_B01',code:'B01',domain:'example.test',city:'Brisbane',brand:'待确认',portfolio:'core',service:'',ownerUrl:'',pageStatus:'待核实',indexStatus:'待核实',internalLinks:'待审计',sitemap:'待审计',assignee:'',evidence:'',stage:'审计',nextStep:'',status:'待执行',confirmed:false,notes:''};
const mapping=(overrides={})=>({id:'mapping_observed',siteId:site.id,query:'roof repairs',page:'https://example.test/observed',owner:'https://example.test/observed',topic:'屋顶维修',intent:'服务查询',city:site.city,evidence:'https://evidence.test/gsc',notes:'原记录备注',winnerProtected:true,relationshipState:'observed',observedAt:'2026-11-17',sourceNote:'原始联合数据来源说明',...overrides});
const issue=(overrides={})=>({id:'issue_observed',siteId:site.id,page:'https://example.test/observed',type:'canonical',severity:'高',status:'待执行',assignee:'',evidence:'https://evidence.test/audit',nextStep:'核对 canonical',depth:null,inlinks:null,observedAt:'2026-11-19',notes:'原问题备注',recordKind:'observed',scope:'page',sourceNote:'历史抓取观察，不代表当前故障',...overrides});
const change=(overrides={})=>({id:'change_current',title:'核对历史工作单',siteIds:[site.id],pages:['https://example.test/observed','https://example.test/candidate','https://example.test/confirmed','https://example.test/legacy','https://example.test/no-evidence','https://example.test/no-page','https://example.test/wrong-city'],issueIds:['issue_observed','issue_advice','issue_verified'],stage:'审计',status:'待执行',assignee:'负责人',before:'当前状态待核对',after:'保留真实归属',reason:'复核历史资料',criteria:'提供当前证据',rollbackPlan:'保存并核对变更前版本',evidence:'https://evidence.test/plan',protectedOverride:'',createdAt:'2026-11-26',executedAt:'',verifiedAt:'',approvalBy:'',approvedAt:'',approvalNote:'',dryRunResult:'',executionEvidence:'',verificationEvidence:'',rollbackEvidence:'',...overrides});
const state=(overrides={})=>({...structuredClone(emptyState),sites:[site],...overrides});
const section=(document,label)=>document.split(`### ${label}\n\n`)[1]?.split('\n\n### ')[0]||'';

test('mapping exports retain candidate/observed/confirmed provenance without inventing joint Page data',()=>{
  const records=[mapping({id:'mapping_candidate',relationshipState:'candidate',page:'',owner:'https://example.test/candidate',observedAt:'2026-11-04',sourceNote:'历史题库规划，不是实测 Query × Page',winnerProtected:false}),mapping(),mapping({id:'mapping_confirmed',relationshipState:'confirmed',page:'https://example.test/confirmed',owner:'https://example.test/confirmed',sourceNote:'已人工核对的来源说明'})];
  const document=codexTasks(state({mappings:records}),[change()]);const relations=section(document,'Query → Page → Owner');
  for(const value of ['Owner 候选','已观察关系','已确认关系','2026-11-04','2026-11-17','历史题库规划，不是实测 Query × Page','原始联合数据来源说明','已人工核对的来源说明'])assert.ok(relations.includes(value),value);
  assert.ok(relations.includes('Page：未取得实际联合数据（留空）'));
  assert.ok(document.includes('候选不是实测对应关系，不能自动确认 Owner 或启用胜出 URL 保护'));
});

test('only evidenced explicit observed/confirmed mappings enter the protected list',()=>{
  const records=[mapping(),mapping({id:'confirmed',relationshipState:'confirmed',owner:'https://example.test/confirmed',page:'https://example.test/confirmed'}),mapping({id:'candidate',relationshipState:'candidate',owner:'https://example.test/candidate',page:'',winnerProtected:true}),mapping({id:'legacy',relationshipState:undefined,owner:'https://example.test/legacy',page:'https://example.test/legacy'}),mapping({id:'no-evidence',owner:'https://example.test/no-evidence',page:'https://example.test/no-evidence',evidence:''}),mapping({id:'no-page',owner:'https://example.test/no-page',page:''}),mapping({id:'wrong-city',owner:'https://example.test/wrong-city',page:'https://example.test/wrong-city',city:'Sydney'}),mapping({id:'foreign',owner:'https://foreign.test/owner'})];
  const original=structuredClone(records);
  const baseline={id:'baseline',siteId:site.id,query:'roof repairs',url:'https://example.test/baseline',position:1,date:'2026-11-20',device:'desktop',location:'Brisbane',evidence:'https://evidence.test/serp',protected:true,notes:''};
  const document=codexTasks(state({mappings:records,baselines:[baseline]}),[change()]);const protectedSection=section(document,'胜出 URL 保护');
  for(const value of ['https://example.test/observed','https://example.test/confirmed','https://example.test/baseline'])assert.ok(protectedSection.includes(value),value);
  for(const value of ['https://example.test/candidate','https://example.test/legacy','https://example.test/no-evidence','https://example.test/no-page','https://example.test/wrong-city','https://foreign.test/owner'])assert.ok(!protectedSection.includes(value),value);
  assert.ok(section(document,'Query → Page → Owner').includes('状态未注明（旧记录，待核对）'));
  assert.deepEqual(records,original,'Export must not rewrite stored protection or relationship flags');
});

test('historical issues retain nature, original dates, missing dates, status and source notes',()=>{
  const records=[issue(),issue({id:'issue_advice',recordKind:'recommendation',scope:'site',page:'',observedAt:'',sourceNote:'来源文件日期2026-11-17；实际观察日期未提供，原值未新讀'}),issue({id:'issue_verified',status:'已验证',observedAt:'2026-11-21',sourceNote:'已有修复验证，应保留成效'})];
  const document=codexTasks(state({issues:records}),[change()]);const problems=section(document,'关联问题');
  for(const value of ['已观察记录（历史快照）','历史建议（待复核）','处理状态：待执行','处理状态：已验证','实际观察日期：2026-11-19','实际观察日期：未提供','站点范围','历史抓取观察，不代表当前故障','实际观察日期未提供，原值未新讀','已有修复验证，应保留成效'])assert.ok(problems.includes(value),value);
  assert.ok(document.includes('不得用来源文件日期、上传时间或导入时间补造实际观察日期'));
});

test('execution gates require checking current site and prior work, preserving fixes and reporting insufficient evidence',()=>{
  const prior=change({id:'prior_verified',title:'已完成的修复',stage:'验证',status:'已验证',executedAt:'2026-11-20T10:00:00Z',verifiedAt:'2026-11-21T10:00:00Z',executionEvidence:'https://evidence.test/pr/123',verificationEvidence:'https://evidence.test/verification/123'});
  const document=codexTasks(state({issues:[issue()],changes:[prior]}),[change()]);
  for(const value of ['既有 PR、部署、执行与验证记录','已修复或已经处理','跳过该项','保留已有成效','不得重放历史 prompt','证据不足或相互矛盾时，只报告缺口','不得修改正式站或提交索引','所有生产变更均须有覆盖当前方案的人工确认','prior_verified','https://evidence.test/pr/123','https://evidence.test/verification/123'])assert.ok(document.includes(value),value);
});

test('previously executed, verified or rollback batches never repeat original execution despite prior approval',()=>{
  for(const overrides of [{stage:'执行',status:'进行中',executedAt:'2026-11-20T10:00:00Z',executionEvidence:'https://evidence.test/deploy'},{stage:'验证',status:'已验证',verifiedAt:'2026-11-21T10:00:00Z'},{stage:'验证',status:'需回滚'},{stage:'回滚',status:'进行中',rollbackEvidence:'https://evidence.test/rollback'}]){
    const current=change({...overrides,approvalBy:'历史确认人',approvedAt:'2026-11-20T09:00:00Z',approvalNote:'原方案批准',dryRunResult:'原隔离环境结果'});
    const document=codexTasks(state(),[current]);const steps=section(document,'执行顺序');
    assert.ok(steps.includes('本批次已有执行、验证或回滚状态，不再次执行原修改'));
    assert.ok(steps.includes('新增修改须另建方案，重新 dry run 并取得人工确认'));
    assert.ok(!steps.includes('获得有效确认后由负责人执行'));
  }
});

test('stale approval fields do not authorize an audit-stage batch and title reflects 24 core plus 2 commercial',()=>{
  const sites=Array.from({length:26},(_,index)=>({...site,id:`site_${index}`,code:String(index),portfolio:index<24?'core':'commercial'}));
  const current=change({approvalBy:'历史确认人',approvedAt:'2026-11-20',approvalNote:'旧确认',dryRunResult:'旧 dry run'});
  const document=codexTasks(state({sites}),[current]);
  assert.ok(document.startsWith('# 26站SEO（24核心＋2商业） · Codex 执行任务清单'));
  assert.ok(section(document,'执行顺序').includes('当前阶段没有有效执行确认'));
  assert.ok(document.includes('核心站 Mel One 14站 / Ellis 10站基线'));
  const approved=codexTasks(state(),[change({...current,stage:'人工确认',status:'进行中'})]);
  assert.ok(section(approved,'执行顺序').includes('核对人工确认记录 2026-11-20（历史确认人）'));
  assert.ok(section(approved,'执行顺序').includes('范围、状态或方案变化时必须重新 dry run 和人工确认'));
});
