import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root=process.cwd();
fs.mkdirSync(path.join(root,'.sites-runtime'),{recursive:true});
const temp=fs.mkdtempSync(path.join(root,'.sites-runtime/backend-test-'));
for(const file of ['types','seed','server']){
  let source=fs.readFileSync(path.join(root,'lib',`${file}.ts`),'utf8');
  source=source.replace("import { env } from 'cloudflare:workers';",'const env = globalThis.__seoTestEnv;').replace('import.meta.env.DEV','false');
  let code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
  code=code.replace(/from '([.]\/(?:types|seed))'/g,"from '$1.mjs'");
  fs.writeFileSync(path.join(temp,`${file}.mjs`),code);
}
const sqlite=new DatabaseSync(':memory:');
sqlite.exec(`CREATE TABLE seo_app_meta(key TEXT PRIMARY KEY,revision INTEGER NOT NULL DEFAULT 0,mutation_token TEXT NOT NULL DEFAULT '');
CREATE TABLE seo_records(entity TEXT NOT NULL,id TEXT NOT NULL,data TEXT NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(entity,id));
CREATE TABLE seo_audit_events(id TEXT PRIMARY KEY,timestamp TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,entity TEXT NOT NULL,record_id TEXT NOT NULL,note TEXT NOT NULL,before TEXT NOT NULL,after TEXT NOT NULL);
CREATE TABLE seo_import_batches(id TEXT PRIMARY KEY,data TEXT NOT NULL,imported_at TEXT NOT NULL);`);
let executedQueries=0,maxBindingBytes=0;
const db={
  prepare(sql){return {sql,values:[],bind(...values){assert.ok(values.length<=100,'D1 parameter limit');for(const value of values)if(typeof value==='string'){const bytes=Buffer.byteLength(value);maxBindingBytes=Math.max(maxBindingBytes,bytes);assert.ok(bytes<750000,'D1 bound payload must remain below 750 KB');}return {...this,values};}};},
  async batch(statements){
    executedQueries+=statements.length;
    for(const statement of statements)if(/INSERT (?:OR IGNORE )?INTO seo_(?:records|audit_events)/.test(statement.sql)&&statement.sql.includes('json_each(?)')){
      const payload=statement.values.find(value=>typeof value==='string'&&value.startsWith('['));assert.ok(payload);
      assert.ok(JSON.parse(payload).length<=200,'Every persisted JSON chunk is limited to 200 rows');
    }
    sqlite.exec('BEGIN');
    try{
      const results=statements.map(item=>{
        const stmt=sqlite.prepare(item.sql);
        if(stmt.columns().length)return {results:stmt.all(...item.values),meta:{changes:0},success:true};
        const result=stmt.run(...item.values);return {results:[],meta:{changes:Number(result.changes)},success:true};
      });
      sqlite.exec('COMMIT');return results;
    }catch(error){sqlite.exec('ROLLBACK');throw error;}
  },
};
globalThis.__seoTestEnv={DB:db};
const api=await import(pathToFileURL(path.join(temp,'server.mjs')).href);
const headers={'content-type':'application/json','oai-authenticated-user-id':'test_owner','oai-authenticated-user-email':'owner@example.test','origin':'https://seo.example.test'};
async function call(handler,body,extraHeaders={}){
  const request=new Request('https://seo.example.test/api/test',{method:body===undefined?'GET':'POST',headers:{...headers,...extraHeaders},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const response=await api.route(request,handler);return {status:response.status,data:await response.json()};
}
let state;

test('production API rejects anonymous and cross-origin writes',async()=>{
  const anonymous=await api.route(new Request('https://seo.example.test/api/state'),api.readState);
  assert.equal(anonymous.status,401);
  const foreign=await call(api.saveRecord,{}, {origin:'https://attacker.example'});
  assert.equal(foreign.status,403);
});
test('workspace has 24 core slots plus two unconfirmed commercial slots and no metrics',async()=>{
  const result=await call(api.readState);assert.equal(result.status,200);state=result.data;
  assert.equal(state.sites.length,26);assert.equal(state.metrics.length,0);assert.equal(state.sites.filter(s=>s.domain).length,0);
  const core=state.sites.filter(s=>s.portfolio==='core');const commercial=state.sites.filter(s=>s.portfolio==='commercial');
  assert.equal(core.length,24);assert.equal(commercial.length,2);
  assert.deepEqual(['Brisbane','Melbourne','Sydney'].map(city=>core.filter(s=>s.city===city).length),[12,3,9]);
  assert.deepEqual(['Brisbane','Melbourne','Sydney'].map(city=>state.sites.filter(s=>s.city===city).length),[13,3,10]);
  assert.deepEqual(commercial.map(s=>s.id).sort(),['site_BC01','site_SC01']);
  assert.deepEqual(core.map(s=>s.id).sort(),[
    ...Array.from({length:12},(_,i)=>`site_B${String(i+1).padStart(2,'0')}`),
    ...Array.from({length:3},(_,i)=>`site_M${String(i+1).padStart(2,'0')}`),
    ...Array.from({length:9},(_,i)=>`site_S${String(i+1).padStart(2,'0')}`),
  ].sort());
  assert.ok(commercial.every(s=>s.domain===''&&s.brand==='待确认'&&s.confirmed===false&&s.service===''));
});
test('upgrading 24 legacy slots adds only commercial slots without rewriting old data or approval records',async()=>{
  const original=sqlite.prepare("SELECT data FROM seo_records WHERE entity='sites' AND id='site_B02'").get().data;
  const legacy=JSON.parse(original);delete legacy.portfolio;legacy.notes='原有记录保留';
  const legacyText=JSON.stringify(legacy);
  const approvedText=JSON.stringify({id:'legacy_approval_fixture',siteIds:['site_B02'],stage:'人工确认',approvalBy:'原确认人',approvedAt:'2026-11-17T00:00:00.000Z',approvalNote:'原审批内容',dryRunResult:'原预检内容'});
  sqlite.prepare("UPDATE seo_records SET data=? WHERE entity='sites' AND id='site_B02'").run(legacyText);
  sqlite.prepare("DELETE FROM seo_records WHERE entity='sites' AND id IN ('site_BC01','site_SC01')").run();
  sqlite.prepare('INSERT INTO seo_records(entity,id,data,updated_at) VALUES (?,?,?,?)').run('changes','legacy_approval_fixture',approvedText,'2026-11-17T00:00:00.000Z');
  try{
    const first=(await call(api.readState)).data;const second=(await call(api.readState)).data;
    assert.equal(first.sites.length,26);assert.equal(second.sites.length,26);assert.equal(first.sites.find(s=>s.id==='site_B02').portfolio,'core');
    assert.equal(sqlite.prepare("SELECT data FROM seo_records WHERE entity='sites' AND id='site_B02'").get().data,legacyText);
    assert.equal(sqlite.prepare("SELECT data FROM seo_records WHERE entity='changes' AND id='legacy_approval_fixture'").get().data,approvedText);
    assert.equal(first.revision,state.revision);assert.deepEqual(first.events,state.events);
  }finally{
    sqlite.prepare("UPDATE seo_records SET data=? WHERE entity='sites' AND id='site_B02'").run(original);
    sqlite.prepare("DELETE FROM seo_records WHERE entity='changes' AND id='legacy_approval_fixture'").run();
  }
});
test('atomic write stores site and immutable event; stale revision cannot mutate',async()=>{
  const site={...state.sites[0],domain:'example.com',brand:'Mel One',service:'屋顶维修',confirmed:true};
  const result=await call(api.saveRecord,{entity:'sites',record:site,revision:state.revision});
  assert.equal(result.status,200);assert.equal(result.data.ok,true);state=result.data.state;
  assert.equal(state.revision,1);assert.equal(state.events.length,1);assert.equal(state.events[0].actor,'owner@example.test');
  const stale=await call(api.saveRecord,{entity:'sites',record:{...site,service:'错误写入'},revision:0});assert.equal(stale.status,409);
  assert.equal((await call(api.readState)).data.sites.find(s=>s.id===site.id).service,'屋顶维修');
});
test('core brand caps exclude commercial sites and fixed classifications cannot bypass caps',()=>{
  for(const [brand,limit] of [['Mel One',14],['Ellis',10]]){
    const fixture=structuredClone(state);let assigned=0;
    for(const site of fixture.sites){site.brand=site.portfolio==='commercial'?brand:assigned++<limit?brand:'待确认';}
    const commercial=fixture.sites.find(s=>s.id==='site_BC01');
    assert.equal(api.validateRecord('sites',commercial,fixture).brand,brand);
    const assignedCore=fixture.sites.find(s=>s.portfolio==='core'&&s.brand===brand);
    assert.equal(api.validateRecord('sites',assignedCore,fixture).brand,brand);
    const extra=fixture.sites.find(s=>s.portfolio==='core'&&s.brand==='待确认');
    assert.throws(()=>api.validateRecord('sites',{...extra,brand},fixture),/核心站群品牌数量/);
    assert.throws(()=>api.validateRecord('sites',{...extra,brand,portfolio:'commercial'},fixture),/站点分类由席位固定/);
  }
});
test('commercial inputs preserve their slot classification, domain uniqueness spans all sites, and brands are not invented',()=>{
  const commercial=state.sites.find(s=>s.id==='site_BC01');
  const oldInput={...commercial};delete oldInput.portfolio;
  assert.equal(api.validateRecord('sites',oldInput,state).portfolio,'commercial');
  const oldCore={...state.sites.find(s=>s.id==='site_B01')};delete oldCore.portfolio;
  assert.equal(api.validateRecord('sites',oldCore,{...state,sites:state.sites.map(s=>s.id===oldCore.id?oldCore:s)}).portfolio,'core');
  assert.throws(()=>api.validateRecord('sites',{...commercial,domain:'www.example.com'},state),/已经登记/);
  assert.throws(()=>api.validateRecord('sites',{...commercial,brand:'新品牌'},state),/品牌：请选择有效选项/);
  assert.throws(()=>api.validateRecord('sites',{...commercial,id:'site_BC02',code:'BC02'},state),/现有的26个/);
});
test('a change batch can reference all 26 slots but rejects a 27th entry',()=>{
  const record={id:'change_all_sites',title:'26站批次',siteIds:state.sites.map(s=>s.id),pages:['https://example.com/']};
  assert.equal(api.validateRecord('changes',record,state).siteIds.length,26);
  assert.throws(()=>api.validateRecord('changes',{...record,siteIds:[...record.siteIds,'site_extra']},state),/最多允许26项/);
});
test('generic records reject unsupported URLs, false verified status and invalid audit claims',()=>{
  const site=state.sites[0];
  assert.throws(()=>api.validateRecord('sites',{...site,evidence:'javascript:alert(1)'},state));
  assert.throws(()=>api.validateRecord('sites',{...site,status:'已验证',evidence:''},state));
  const issue={id:'issue_test',siteId:site.id,page:'https://example.com/',type:'孤岛页',observedAt:'2026-11-17',inlinks:null};
  assert.throws(()=>api.validateRecord('issues',issue,state),/入链数/);
  assert.throws(()=>api.validateRecord('issues',{...issue,type:'深度≥4',depth:3},state),/至少4/);
  assert.throws(()=>api.validateRecord('issues',{...issue,type:'404',observedAt:'2026-02-31'},state),/日期/);
});
test('schema failures use Chinese field names and messages without raw schema details',()=>{
  const site=state.sites[0];
  assert.throws(()=>api.validateRecord('sites',{...site,confirmed:'yes'},state),/^Error: 确认状态：请选择是或否。$/);
  assert.throws(()=>api.validateRecord('sites',{...site,city:'Unknown'},state),/^Error: 城市：请选择有效选项。$/);
  assert.throws(()=>api.validateRecord('sites',{...site,id:undefined},state),/^Error: 记录编号：此项为必填。$/);
  assert.throws(()=>api.validateRecord('sites',{...site,unsupportedTechnicalField:true},state),/^Error: 记录：包含不支持的字段，请使用导入模板中的字段。$/);
  const metric={id:'metric_chinese',siteId:site.id,source:'GSC',dateStart:'2026-11-01',dateEnd:'2026-11-07',clicks:-1,impressions:100};
  assert.throws(()=>api.validateRecord('metrics',metric,state),/^Error: 点击：数值须大于等于0。$/);
});
test('metric duplicates skip, overlapping intervals and conflicting same interval reject',()=>{
  const metric=api.validateRecord('metrics',{id:'metric_a',siteId:state.sites[0].id,source:'GSC',grain:'site',dateStart:'2026-11-01',dateEnd:'2026-11-07',clicks:3,impressions:100,position:12},state);
  assert.equal(api.metricCollision({...metric,id:'metric_b'},[metric]),'duplicate');
  assert.throws(()=>api.metricCollision({...metric,id:'metric_b',clicks:4},[metric]),/不同数值/);
  assert.throws(()=>api.metricCollision({...metric,id:'metric_b',dateStart:'2026-11-05',dateEnd:'2026-11-10'},[metric]),/重叠/);
  assert.throws(()=>api.validateRecord('metrics',{...metric,clicks:101},state),/点击不能大于展示/);
  assert.equal(api.metricCollision({...metric,id:'metric_b',dateStart:'2026-11-08',dateEnd:'2026-11-14'},[metric]),null);
});
test('optional metric provenance is preserved without adding fields to legacy records',()=>{
  const raw={id:'metric_provenance',siteId:state.sites[0].id,source:'GSC',grain:'site',dateStart:'2026-11-01',dateEnd:'2026-11-07',clicks:3,impressions:100,position:12};
  const legacy=api.validateRecord('metrics',raw,state);
  for(const key of ['property','dateTimezone','observedAt','sourceNote','coverageVerified'])assert.equal(Object.hasOwn(legacy,key),false);
  const provenance={property:'sc-domain:example.com',dateTimezone:'PT',observedAt:'2026-11-25T09:15:00+11:00',sourceNote:'隔离测试CSV第2行；来源校验说明',coverageVerified:false};
  const record=api.validateRecord('metrics',{...raw,...provenance},state);
  for(const [key,value] of Object.entries(provenance))assert.equal(record[key],value);
  assert.throws(()=>api.validateRecord('metrics',{...raw,coverageVerified:'yes'},state),/日覆盖已核实：请选择是或否/);
});
test('workflow gates cannot be bypassed and protected URLs require rationale',()=>{
  let change=api.validateRecord('changes',{id:'change_test',title:'测试批次',siteIds:[state.sites[0].id],pages:['https://example.com/'],assignee:'负责人',before:'原始标题',after:'新标题',reason:'对齐意图',criteria:'状态200且canonical一致',rollbackPlan:'恢复原提交'},state);
  assert.equal(change.stage,'审计');assert.equal(change.approvedAt,'');
  assert.throws(()=>api.workflowTransition(change,'execute',{note:'跳过审批',evidence:'https://example.com/evidence'},state,'测试'),/人工确认/);
  change=api.workflowTransition(change,'dry_run',{note:'预览已审查'},state,'测试');
  assert.throws(()=>api.workflowTransition(change,'approve',{note:'同意'},state,'测试'),/勾选/);
  const protectedState={...state,baselines:[{protected:true,url:'https://example.com/'}]};
  assert.throws(()=>api.workflowTransition(change,'approve',{note:'同意',acknowledged:true},protectedState,'测试'),/受保护/);
  change=api.workflowTransition({...change,protectedOverride:'仅修复标题，保留URL与canonical'},'approve',{note:'人工确认',acknowledged:true},protectedState,'owner@example.test');
  assert.equal(change.approvalBy,'owner@example.test');assert.ok(change.approvedAt);
  change=api.workflowTransition(change,'execute',{note:'已执行',evidence:'https://example.com/commit'},state,'测试');
  assert.throws(()=>api.workflowTransition(change,'verify_pass',{note:'通过'},state,'测试'),/验证证据/);
  change=api.workflowTransition(change,'verify_pass',{note:'首次验证通过',evidence:'https://example.com/first-check'},state,'测试');
  assert.equal(change.status,'已验证');
  change=api.workflowTransition(change,'verify_fail',{note:'canonical检查失败',evidence:'https://example.com/check'},state,'测试');
  assert.equal(change.status,'需回滚');
  assert.throws(()=>api.workflowTransition(change,'rollback',{note:'回滚',evidence:'https://example.com/revert'},state,'测试'),/人工确认/);
  change=api.workflowTransition(change,'rollback',{note:'批准回滚并已执行',evidence:'https://example.com/revert',acknowledged:true},state,'测试');
  change=api.workflowTransition(change,'rollback_verify',{note:'原始版本恢复并检查通过',evidence:'https://example.com/verify'},state,'测试');
  assert.equal(change.status,'已验证');assert.equal(change.stage,'回滚');assert.ok(change.verifiedAt);
});
test('import preview is read only; mixed invalid batch never partially saves',async()=>{
  const metric={id:'metric_import',siteId:state.sites[0].id,source:'GSC',grain:'site',dateStart:'2026-11-01',dateEnd:'2026-11-07',clicks:3,impressions:100,position:12};
  const dry=await call(api.importRecords,{entity:'metrics',records:[metric],dryRun:true,revision:state.revision,name:'GSC原始导出'});
  assert.equal(dry.data.added,1);assert.equal((await call(api.readState)).data.metrics.length,0);
  const bad=await call(api.importRecords,{entity:'metrics',records:[metric,{...metric,id:'bad',clicks:200}],dryRun:false,revision:state.revision});
  assert.equal(bad.data.ok,false);assert.ok(bad.data.errors.length);assert.equal((await call(api.readState)).data.metrics.length,0);
  const committed=await call(api.importRecords,{entity:'metrics',records:[metric],dryRun:false,revision:state.revision,name:'GSC原始导出'});
  assert.equal(committed.data.ok,true);state=committed.data.state;assert.equal(state.metrics.length,1);assert.equal(state.imports.length,1);
  const duplicate=await call(api.importRecords,{entity:'metrics',records:[{...metric,id:'metric_import_2'}],dryRun:false,revision:state.revision});
  assert.equal(duplicate.data.added,0);assert.equal(duplicate.data.skipped,1);
});
test('import provenance notes reject invalid types and oversized text before persisting',async()=>{
  const payload={entity:'metrics',records:[{}],dryRun:true,revision:state.revision};
  const invalid=await call(api.importRecords,{...payload,note:123});
  assert.equal(invalid.status,400);assert.match(invalid.data.error,/来源备注必须填写文字/);
  const oversized=await call(api.importRecords,{...payload,note:'备'.repeat(30001)});
  assert.equal(oversized.status,400);assert.match(oversized.data.error,/不能超过30000个字符/);
  assert.equal((await call(api.readState)).data.revision,state.revision);
});
test('editing reviewed plan resets approval; executed plans cannot be edited or deleted',async()=>{
  let change=api.validateRecord('changes',{id:'change_persist',title:'测试批次',siteIds:[state.sites[0].id],pages:['https://example.com/'],assignee:'负责人',before:'原始标题',after:'新标题',reason:'对齐意图',criteria:'状态200且canonical一致',rollbackPlan:'恢复原提交'},state);
  change={...change,stage:'人工确认',status:'进行中',dryRunResult:'通过',approvalBy:'旧审批',approvedAt:new Date().toISOString()};
  const draftState={...state,changes:[change]};
  const reset=api.validateRecord('changes',{...change,after:'另一方案'},draftState);assert.equal(reset.stage,'审计');assert.equal(reset.approvalBy,'');
  const executed={...change,executedAt:new Date().toISOString(),stage:'执行'};
  assert.throws(()=>api.validateRecord('changes',executed,{...state,changes:[executed]}),/不能改写/);
});
test('concurrent writes with the same revision permit only one atomic mutation',async()=>{
  const initial=(await call(api.readState)).data;
  const site=initial.sites[0];
  const results=await Promise.all([
    call(api.saveRecord,{entity:'sites',record:{...site,notes:'并发A'},revision:initial.revision}),
    call(api.saveRecord,{entity:'sites',record:{...site,notes:'并发B'},revision:initial.revision}),
  ]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  state=(await call(api.readState)).data;
  assert.equal(state.revision,initial.revision+1);assert.equal(state.events.length,initial.events.length+1);
});
test('1000-row import respects chunked SQL binding limits and persists every audit event',async()=>{
  const rows=Array.from({length:1000},(_,i)=>{
    const day=new Date(Date.UTC(2020,0,1+i)).toISOString().slice(0,10);
    return {id:`bulk_${i}`,siteId:state.sites[0].id,source:'GSC',grain:'site',dateStart:day,dateEnd:day,clicks:1,impressions:10,position:5};
  });
  const previousEvents=state.eventTotal;
  const result=await call(api.importRecords,{entity:'metrics',records:rows,name:'大批次验证',dryRun:false,revision:state.revision});
  assert.equal(result.status,200);assert.equal(result.data.ok,true);assert.equal(result.data.added,1000);
  state=result.data.state;assert.equal(state.metrics.length,1001);assert.equal(state.eventTotal,previousEvents+1000);assert.equal(state.events.length,200);assert.equal(state.stateIsPartial,true);
});
const testImportSecret='isolated-test-import-secret-'.repeat(3);
async function serviceCall(body,{method='POST',headers:extraHeaders={}}={}){
  const request=new Request('https://seo.example.test/api/service-import',{
    method,headers:{'content-type':'application/json','X-SEO-Import-Authorization':`Bearer ${testImportSecret}`,...extraHeaders},
    ...(method==='POST'?{body:JSON.stringify(body)}:{}),
  });
  const response=await api.serviceImportRoute(request);return {status:response.status,data:await response.json()};
}
test('limited service import fails closed without its independent secret and never relaxes normal identity requirements',async()=>{
  delete globalThis.__seoTestEnv.SEO_IMPORT_SECRET;
  assert.equal((await serviceCall({mode:'status'})).status,503);
  globalThis.__seoTestEnv.SEO_IMPORT_SECRET=testImportSecret;
  assert.equal((await serviceCall({mode:'status'},{headers:{'X-SEO-Import-Authorization':'Bearer incorrect'}})).status,401);
  assert.equal((await serviceCall({mode:'status'},{headers:{'X-SEO-Import-Authorization':''}})).status,401);
  assert.equal((await serviceCall({mode:'status'},{method:'GET'})).status,405);
  for(const origin of ['https://seo.example.test','https://attacker.example','null',''])assert.equal((await serviceCall({mode:'status'},{headers:{origin}})).status,403);
  assert.equal((await serviceCall({mode:'status'},{headers:{'content-type':'text/plain'}})).status,415);
  const regular=await api.route(new Request('https://seo.example.test/api/state',{headers:{'X-SEO-Import-Authorization':`Bearer ${testImportSecret}`}}),api.readState);
  assert.equal(regular.status,401);
});
test('authorized service status returns revision and counts without private records or credentials',async()=>{
  const result=await serviceCall({mode:'status'});
  assert.equal(result.status,200);assert.equal(result.data.ok,true);assert.equal(result.data.revision,state.revision);
  assert.deepEqual(Object.keys(result.data).sort(),['ok','revision','summary']);
  assert.equal(result.data.summary.sites,26);assert.equal(result.data.summary.coreSites,24);assert.equal(result.data.summary.commercialSites,2);
  assert.equal(result.data.summary.metrics,state.metrics.length);
  assert.ok(!JSON.stringify(result.data).includes(testImportSecret));
});
test('limited service rejects workflows, unsupported entities and supplied actor fields',async()=>{
  const before=(await call(api.readState)).data;
  for(const entity of ['changes','issues','mappings','baselines','backlinks','events']){
    const result=await serviceCall({entity,records:[],dryRun:false,revision:before.revision});assert.equal(result.status,400);
  }
  assert.equal((await serviceCall({mode:'delete',entity:'sites',records:[],dryRun:false,revision:before.revision})).status,400);
  assert.equal((await serviceCall({mode:'status',actor:'伪造确认人'})).status,400);
  assert.equal((await serviceCall({entity:'metrics',records:[],dryRun:false,revision:before.revision,actor:'伪造确认人'})).status,400);
  assert.equal((await call(api.readState)).data.revision,before.revision);
});
test('service imports retain preflight, atomic validation, revision checks, deduplication and a fixed audit actor',async()=>{
  state=(await call(api.readState)).data;
  const metric={id:'service_metric',siteId:state.sites[0].id,source:'GSC',grain:'site',dateStart:'2026-10-01',dateEnd:'2026-10-07',clicks:7,impressions:123,position:8};
  const payload={entity:'metrics',records:[metric],name:'隔离测试数据',note:'隔离测试来源说明：四源去重依据、缺站与重叠区间原数值仅作为备注保留。',dryRun:true,revision:state.revision};
  const dry=await serviceCall(payload);assert.equal(dry.data.ok,true);assert.equal(dry.data.added,1);
  assert.equal((await call(api.readState)).data.metrics.length,state.metrics.length);
  const invalid=await serviceCall({...payload,dryRun:false,records:[metric,{...metric,id:'invalid_service_metric',clicks:999}]});
  assert.equal(invalid.data.ok,false);assert.equal((await call(api.readState)).data.metrics.length,state.metrics.length);
  const committed=await serviceCall({...payload,dryRun:false});assert.equal(committed.data.ok,true);assert.equal(committed.data.added,1);
  assert.equal(committed.data.state,undefined);assert.equal(committed.data.revision,state.revision+1);
  const after=(await call(api.readState)).data;
  assert.equal(after.events.find(e=>e.recordId==='service_metric').actor,'用户授权数据导入');
  const batchId=after.metrics.find(m=>m.id==='service_metric').batchId;
  const batch=after.imports.find(b=>b.id===batchId);
  assert.equal(batch.note,`人工确认导入；原始数据按行校验、去重并保留来源。\n\n${payload.note}`);
  assert.equal((await serviceCall({...payload,dryRun:false})).status,409);
  const duplicate=await serviceCall({...payload,records:[{...metric,id:'service_metric_duplicate'}],dryRun:false,revision:after.revision});
  assert.equal(duplicate.data.ok,true);assert.equal(duplicate.data.added,0);assert.equal(duplicate.data.skipped,1);
  const commercial=after.sites.find(s=>s.id==='site_SC01');
  const siteDry=await serviceCall({entity:'sites',records:[{id:commercial.id,provenanceNotes:'仅测试商业席位预检'}],dryRun:true,revision:after.revision});
  assert.equal(siteDry.data.ok,true);assert.equal(siteDry.data.added,1);
  globalThis.__seoTestEnv.SEO_IMPORT_SECRET='';
  assert.equal((await serviceCall({mode:'status'})).status,503);
  state=after;
});
test('independent GSC Query rows never invent Page relationships and references preserve original dimensions',()=>{
  const raw={id:'query_only',siteId:state.sites[0].id,source:'GSC',grain:'query',query:'Roof Repair',page:'',dateStart:'2026-11-01',dateEnd:'2026-11-07',clicks:3,impressions:20,position:8};
  const metric=api.validateRecord('metrics',raw,state);assert.equal(metric.page,'');assert.equal(metric.query,'Roof Repair');
  assert.throws(()=>api.validateRecord('metrics',{...raw,page:'https://example.com/'},state),/Page 留空/);
  assert.throws(()=>api.validateRecord('metrics',{...raw,source:'GA4'},state),/只适用于 GSC/);
  const ref=api.validateRecord('metrics',{...raw,id:'ref_query',aggregationRole:'reference',snapshotId:'source_1',referenceReason:'历史参照'},state);
  assert.equal(api.metricCollision(ref,[metric]),null);
  assert.equal(api.metricCollision({...ref,id:'ref_repeat'},[ref]),'duplicate');
  assert.throws(()=>api.metricCollision({...ref,id:'ref_changed',clicks:4},[ref]),/不同数值/);
  assert.equal(api.metricCollision({...ref,id:'ref_overlap',dateStart:'2026-11-05',dateEnd:'2026-11-10'},[ref]),null);
  assert.equal(api.metricCollision({...ref,id:'ref_other_snapshot',snapshotId:'source_2'},[ref]),null);
  assert.equal(api.metricCollision({...ref,id:'ref_case',query:'roof repair'},[ref]),null);
  const pageRef={...ref,id:'ref_page',grain:'page',query:'',page:'https://example.com/contact'};
  assert.equal(api.metricCollision({...pageRef,id:'ref_fragment',page:'https://example.com/contact#quote',impressions:1,clicks:0},[pageRef]),null);
  assert.throws(()=>api.validateRecord('metrics',{...raw,aggregationRole:'reference'},state),/快照编号/);
});
test('GA4 traffic and unknown data states are accepted without inventing leads and exact hosts must match',()=>{
  const raw={id:'ga4_traffic',siteId:state.sites[0].id,source:'GA4',grain:'site',dateStart:'2026-11-01',dateEnd:'2026-11-07',sessions:10,activeUsers:7,views:25,keyEvents:0,dataState:'unknown',exactHosts:['example.com','www.example.com'],dateTimezone:'Australia/Sydney'};
  const metric=api.validateRecord('metrics',raw,state);
  assert.equal(metric.sessions,10);assert.equal(metric.activeUsers,7);assert.equal(metric.dataState,'unknown');
  assert.equal(metric.forms,null);assert.equal(metric.calls,null);assert.equal(metric.conversions,null);assert.equal(metric.keyEvents,0);
  assert.throws(()=>api.validateRecord('metrics',{...raw,exactHosts:['other.example.com']},state),/主机名与所选站点不一致/);
  assert.throws(()=>api.validateRecord('metrics',{...raw,exactHosts:['https://example.com/']},state),/不含协议/);
  assert.throws(()=>api.validateRecord('metrics',{...raw,sessions:null,activeUsers:null,views:null,keyEvents:null},state),/真实指标/);
  assert.throws(()=>api.metricCollision({...metric,id:'ga4_other',sessions:11},[metric]),/不同数值/);
  const appearance=api.validateRecord('metrics',{id:'appearance',siteId:state.sites[0].id,source:'GSC',grain:'site',dateStart:'2026-11-01',dateEnd:'2026-11-07',clicks:0,impressions:1,aggregationRole:'reference',snapshotId:'appearance_source',searchAppearance:'产品摘要'},state);
  assert.equal(appearance.searchAppearance,'产品摘要');
  assert.throws(()=>api.validateRecord('metrics',{...appearance,aggregationRole:'primary'},state),/不加入主汇总/);
});
test('candidate and historical service imports preserve current work and reject conflicting existing IDs',async()=>{
  globalThis.__seoTestEnv.SEO_IMPORT_SECRET=testImportSecret;
  let current=(await call(api.readState)).data;
  const site=current.sites.find(s=>s.id==='site_B02');const before={...site};
  const patch={id:site.id,brand:'Ellis',service:'木工',provenanceNotes:'2026-11-19 历史来源，不代表当前验证'};
  const filled=await serviceCall({entity:'sites',records:[patch],dryRun:false,revision:current.revision});assert.equal(filled.data.ok,true);
  current=(await call(api.readState)).data;const saved=current.sites.find(s=>s.id===site.id);
  assert.equal(saved.brand,'Ellis');assert.equal(saved.confirmed,false);
  for(const key of ['notes','assignee','status','stage','nextStep','pageStatus','indexStatus'])assert.equal(saved[key],before[key]);
  const repeat=await serviceCall({entity:'sites',records:[patch],dryRun:false,revision:current.revision});assert.equal(repeat.data.skipped,1);
  for(const patch of [{id:site.id,notes:'覆盖旧备注'},{id:site.id,status:'进行中'},{id:site.id,assignee:'另一个负责人'},{id:site.id,brand:'Mel One'}]){
    const rejected=await serviceCall({entity:'sites',records:[patch],dryRun:false,revision:current.revision});assert.equal(rejected.data.ok,false);
  }
  const mapping={id:'history_candidate',siteId:current.sites[0].id,city:'Brisbane',query:'roof repair',page:'',owner:'https://example.com/roof',relationshipState:'candidate',observedAt:'2026-11-19',sourceNote:'历史文档中的候选URL',winnerProtected:false};
  assert.throws(()=>api.validateRecord('mappings',{...mapping,winnerProtected:true,evidence:'https://example.com/proof'},current),/候选不能/);
  const created=await serviceCall({entity:'mappings',records:[mapping],dryRun:false,revision:current.revision});assert.equal(created.data.ok,true);
  current=(await call(api.readState)).data;
  assert.equal(current.mappings.find(m=>m.id===mapping.id).page,'');
  const conflict=await serviceCall({entity:'mappings',records:[{...mapping,owner:'https://example.com/another'}],dryRun:false,revision:current.revision});assert.equal(conflict.data.ok,false);
  const noConfirmation=await serviceCall({entity:'mappings',records:[{...mapping,id:'not_candidate',relationshipState:'confirmed',page:'https://example.com/roof'}],dryRun:false,revision:current.revision});assert.equal(noConfirmation.data.ok,false);
  const issue={id:'history_issue',siteId:current.sites[0].id,scope:'site',page:'',type:'403',status:'待执行',observedAt:'2026-11-19',recordKind:'observed',sourceNote:'历史快照，待重新检查'};
  assert.throws(()=>api.validateRecord('issues',{...issue,observedAt:''},current),/问题发现日期/);
  const undatedAdvice=api.validateRecord('issues',{...issue,recordKind:'recommendation',observedAt:'',sourceNote:'来源文件日期2026-11-17；实际观察日期未提供，原值为未新讀'},current);assert.equal(undatedAdvice.observedAt,'');assert.equal(undatedAdvice.recordKind,'recommendation');
  const historical=await serviceCall({entity:'issues',records:[issue],dryRun:false,revision:current.revision});assert.equal(historical.data.ok,true);
  current=(await call(api.readState)).data;
  const promoted=await serviceCall({entity:'issues',records:[{...issue,id:'false_verified',status:'已验证',evidence:'https://example.com/proof'}],dryRun:false,revision:current.revision});assert.equal(promoted.data.ok,false);
  assert.equal(current.issues.find(i=>i.id===issue.id).observedAt,'2026-11-19');assert.equal(current.changes.length,0);state=current;
});
test('reference rows are paginated, excluded from state totals, and existing reference edits/deletes load by ID',async()=>{
  let current=(await call(api.readState)).data;
  const rows=Array.from({length:650},(_,i)=>({id:`paged_ref_${String(i).padStart(4,'0')}`,siteId:current.sites[0].id,source:'GSC',grain:'query',query:`archive query ${i}`,page:'',dateStart:'2026-11-01',dateEnd:'2026-11-07',clicks:0,impressions:i+1,aggregationRole:'reference',snapshotId:'paged_archive',referenceReason:'历史原表',sourceNote:'隔离本地测试'}));
  const imported=await serviceCall({entity:'metrics',records:rows,dryRun:false,revision:current.revision});assert.equal(imported.data.ok,true);assert.equal(imported.data.added,650);
  const next=(await call(api.readState)).data;
  assert.equal(next.metrics.length,current.metrics.length);assert.equal(next.metricTotal,current.metricTotal+650);assert.equal(next.events.length,200);
  assert.equal(next.metricInventory.find(r=>r.aggregationRole==='reference'&&r.grain==='query').recordCount,650);
  const request=new Request('https://seo.example.test/api/metric-records?role=reference&source=GSC&grain=query&city=Brisbane&page=2&limit=100',{headers});
  const response=await api.route(request,api.readMetricRecords);const page=await response.json();assert.equal(response.status,200);assert.equal(page.records.length,100);assert.equal(page.total,650);assert.equal(page.page,2);assert.equal(page.revision,next.revision);
  const duplicate=await serviceCall({entity:'metrics',records:[{...rows[600],id:'different_id_same_observation'}],dryRun:false,revision:next.revision});assert.equal(duplicate.data.skipped,1);
  const stored=JSON.parse(sqlite.prepare("SELECT data FROM seo_records WHERE entity='metrics' AND id=?").get(rows[0].id).data);
  const edited=await call(api.saveRecord,{entity:'metrics',record:{...stored,sourceNote:'仅修改来源备注'},revision:next.revision});assert.equal(edited.data.ok,true);
  const afterEdit=JSON.parse(sqlite.prepare("SELECT data FROM seo_records WHERE entity='metrics' AND id=?").get(rows[0].id).data);
  assert.equal(afterEdit.importedAt,stored.importedAt);assert.equal(afterEdit.batchId,stored.batchId);
  const alias=await call(api.saveRecord,{entity:'metrics',record:{...afterEdit,query:rows[1].query},revision:edited.data.state.revision});assert.equal(alias.status,400);
  const removed=await call(api.deleteRecord,{entity:'metrics',id:rows[0].id,revision:edited.data.state.revision});assert.equal(removed.data.ok,true);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM seo_records WHERE entity='metrics' AND id=?").get(rows[0].id).count,0);state=removed.data.state;
});
test('historical audit snapshots preserve raw fields and original time without changing current workflows',async()=>{
  const current=(await call(api.readState)).data;
  const raw={id:'raw_audit_page',siteId:current.sites[0].id,url:'https://example.com/archive',contentType:'text/html',statusCode:200,httpStatus:'OK',indexability:'Indexable',canonicalUrl:'https://example.com/archive',depth:4,inlinks:0,noindex:null,actualAuditAt:'2026-11-19 12:34:56',auditTimezone:'',sourceObservedAt:'2026-11-20T01:02:03Z',sourceFile:'internal_all.xlsx',sourceSheet:'Internal - All',sourceRow:2,sourceFileSha256:'a'.repeat(64),snapshotId:'audit_snapshot_1',evidence:'https://example.com/source',sourceNote:'历史抓取档案，不代表当前验证。',rawFields:{Address:'https://example.com/archive','Crawl Timestamp':'2026-11-19 12:34:56','Status Code':'200','Inlinks':'0',Untouched:'  原始空格  '},isHtml:true};
  const dry=await serviceCall({entity:'audits',records:[raw],dryRun:true,revision:current.revision});assert.equal(dry.data.ok,true);assert.equal(dry.data.added,1);
  const committed=await serviceCall({entity:'audits',records:[raw],dryRun:false,revision:current.revision});assert.equal(committed.data.ok,true);
  const next=(await call(api.readState)).data;const saved=next.audits.find(row=>row.id===raw.id);assert.ok(saved);
  assert.deepEqual(saved.rawFields,raw.rawFields);assert.equal(saved.actualAuditAt,raw.actualAuditAt);assert.equal(saved.auditTimezone,'');assert.equal(saved.sourceObservedAt,raw.sourceObservedAt);
  assert.equal(saved.gscIndexStatus,'');assert.equal(saved.sitemapState,'');assert.equal(saved.noindex,null);
  assert.deepEqual(next.sites,current.sites);assert.deepEqual(next.issues,current.issues);assert.deepEqual(next.changes,current.changes);
  const repeated=await serviceCall({entity:'audits',records:[raw],dryRun:false,revision:next.revision});assert.equal(repeated.data.skipped,1);assert.equal(repeated.data.revision,next.revision);
  const randomIdRepeat=await serviceCall({entity:'audits',records:[{...raw,id:'new_csv_generated_id'}],dryRun:false,revision:next.revision});assert.equal(randomIdRepeat.data.skipped,1);assert.equal(randomIdRepeat.data.added,0);assert.equal(randomIdRepeat.data.revision,next.revision);
  const naturalConflict=await serviceCall({entity:'audits',records:[{...raw,id:'another_csv_generated_id',statusCode:404}],dryRun:false,revision:next.revision});assert.equal(naturalConflict.data.ok,false);assert.match(naturalConflict.data.errors[0],/同一原始审计行/);
  assert.equal((await call(api.saveRecord,{entity:'audits',record:{...saved,id:'manual_duplicate_snapshot'},revision:next.revision})).status,400);
  const changed=await serviceCall({entity:'audits',records:[{...raw,statusCode:404}],dryRun:false,revision:next.revision});assert.equal(changed.data.ok,false);
  assert.equal((await call(api.saveRecord,{entity:'audits',record:{...saved,title:'覆盖原档案'},revision:next.revision})).status,400);
  assert.equal((await call(api.deleteRecord,{entity:'audits',id:raw.id,revision:next.revision})).status,400);
  assert.throws(()=>api.validateRecord('audits',{...raw,url:'https://foreign.example/archive'},next),/所选站点的域名/);
  assert.throws(()=>api.validateRecord('audits',{...raw,rawFields:{nested:{value:'unsupported'}}},next),/原始字段/);
  assert.throws(()=>api.validateRecord('audits',{...raw,sourceFileSha256:'invalid'},next),/SHA256/);
  assert.throws(()=>api.validateRecord('audits',{...raw,rawFields:{tooLong:'中'.repeat(34000)}},next),/100KB/);
  const verification=await serviceCall({mode:'verification',entity:'audits',recordIds:[raw.id]});
  assert.equal(verification.data.ok,true);assert.equal(verification.data.entityCounts.audits,1);
  assert.equal(verification.data.contentSha256,createHash('sha256').update(api.canonicalJson([saved])).digest('hex'));state=next;
});
test('1000 reference snapshots import with fewer than 35 SQL queries and bounded JSON payloads',async()=>{
  const current=(await call(api.readState)).data;
  const rows=Array.from({length:1000},(_,index)=>({id:`capacity_ref_${index}`,siteId:current.sites[0].id,source:'GSC',grain:'query',query:`capacity query ${index}`,dateStart:'2026-11-01',dateEnd:'2026-11-07',clicks:0,impressions:index,aggregationRole:'reference',snapshotId:`capacity_snapshot_${index}`,sourceNote:'仅用于隔离容量验证'}));
  const start=executedQueries;
  const result=await serviceCall({entity:'metrics',records:rows,dryRun:false,revision:current.revision});
  assert.equal(result.data.ok,true);assert.equal(result.data.added,1000);
  assert.ok(executedQueries-start<35,`Import used ${executedQueries-start} SQL queries`);assert.ok(maxBindingBytes<750000);
  const note='原'.repeat(20000);
  const largeRows=Array.from({length:50},(_,index)=>({...rows[index],id:`capacity_large_${index}`,snapshotId:'capacity_large_source',sourceNote:note}));
  const beforeLarge=executedQueries;
  const largeResult=await serviceCall({entity:'metrics',records:largeRows,dryRun:false,revision:result.data.revision});
  assert.equal(largeResult.data.ok,true);assert.equal(largeResult.data.added,50);assert.ok(executedQueries-beforeLarge<35);assert.ok(maxBindingBytes>500000);assert.ok(maxBindingBytes<750000);
  const persisted=JSON.parse(sqlite.prepare("SELECT data FROM seo_records WHERE entity='metrics' AND id='capacity_large_0'").get().data);assert.equal(persisted.sourceNote,note);
});
test('verification requires service authorization and hashes only requested persisted records without writes',async()=>{
  const metricIds=['paged_ref_0001','paged_ref_0002'];
  const payload={mode:'verification',entity:'metrics',recordIds:metricIds};
  const invalid=await serviceCall(payload,{headers:{'X-SEO-Import-Authorization':'Bearer invalid'}});assert.equal(invalid.status,401);
  const beforeRevision=(await serviceCall({mode:'status'})).data.revision;
  const verified=await serviceCall(payload);assert.equal(verified.status,200);assert.equal(verified.data.ok,true);assert.equal(verified.data.count,2);assert.equal(verified.data.records,undefined);
  const records=metricIds.map(id=>JSON.parse(sqlite.prepare("SELECT data FROM seo_records WHERE entity='metrics' AND id=?").get(id).data)).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  const hash=value=>createHash('sha256').update(api.canonicalJson(value)).digest('hex');
  assert.equal(verified.data.sha256,hash(records));
  assert.equal(verified.data.contentSha256,hash(records.map(({importedAt,batchId,...content})=>content)));
  assert.equal(verified.data.revision,beforeRevision);assert.equal((await serviceCall({mode:'status'})).data.revision,beforeRevision);
  const missing=await serviceCall({...payload,recordIds:['not_present']});assert.equal(missing.data.ok,false);assert.deepEqual(missing.data.missingIds,['not_present']);
  assert.equal((await serviceCall({...payload,recordIds:Array.from({length:1001},(_,i)=>`id_${i}`)})).status,400);
  assert.equal((await serviceCall({...payload,recordIds:['same','same']})).status,400);
  globalThis.__seoTestEnv.SEO_IMPORT_SECRET='';assert.equal((await serviceCall(payload)).status,503);
});
after(()=>{sqlite.close();fs.rmSync(temp,{recursive:true,force:true});delete globalThis.__seoTestEnv;});
