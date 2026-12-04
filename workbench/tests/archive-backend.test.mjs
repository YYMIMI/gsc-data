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
const temp=fs.mkdtempSync(path.join(root,'.sites-runtime/archive-backend-test-'));
for(const file of ['types','seed','server']){
  let source=fs.readFileSync(path.join(root,'lib',`${file}.ts`),'utf8');
  source=source.replace("import { env } from 'cloudflare:workers';",'const env = globalThis.__archiveTestEnv;').replace('import.meta.env.DEV','false');
  let code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
  code=code.replace(/from '([.]\/(?:types|seed))'/g,"from '$1.mjs'");
  fs.writeFileSync(path.join(temp,`${file}.mjs`),code);
}
const sqlite=new DatabaseSync(':memory:');
sqlite.exec(`CREATE TABLE seo_app_meta(key TEXT PRIMARY KEY,revision INTEGER NOT NULL DEFAULT 0,mutation_token TEXT NOT NULL DEFAULT '');
CREATE TABLE seo_records(entity TEXT NOT NULL,id TEXT NOT NULL,data TEXT NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(entity,id));
CREATE TABLE seo_audit_events(id TEXT PRIMARY KEY,timestamp TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,entity TEXT NOT NULL,record_id TEXT NOT NULL,note TEXT NOT NULL,before TEXT NOT NULL,after TEXT NOT NULL);
CREATE TABLE seo_import_batches(id TEXT PRIMARY KEY,data TEXT NOT NULL,imported_at TEXT NOT NULL);`);
let queries=[];
const db={
  prepare(sql){return {sql,values:[],bind(...values){assert.ok(values.length<=100,'D1 parameter limit');for(const value of values)if(typeof value==='string')assert.ok(Buffer.byteLength(value)<750000,'D1 payload boundary');return {...this,values};}};},
  async batch(statements){
    queries.push(...statements);
    for(const statement of statements)if(/INSERT (?:OR IGNORE )?INTO seo_(?:records|audit_events)/.test(statement.sql)&&statement.sql.includes('json_each(?)')){
      const payload=statement.values.find(value=>typeof value==='string'&&value.startsWith('['));
      assert.ok(payload);assert.ok(JSON.parse(payload).length<=200);
    }
    sqlite.exec('BEGIN');
    try{
      const results=statements.map(item=>{
        const stmt=sqlite.prepare(item.sql);
        if(stmt.columns().length)return {results:stmt.all(...item.values),meta:{changes:0},success:true};
        return {results:[],meta:{changes:Number(stmt.run(...item.values).changes)},success:true};
      });
      sqlite.exec('COMMIT');return results;
    }catch(error){sqlite.exec('ROLLBACK');throw error;}
  },
};
globalThis.__archiveTestEnv={DB:db};
const api=await import(pathToFileURL(path.join(temp,'server.mjs')).href);
const headers={'content-type':'application/json','oai-authenticated-user-id':'archive_owner','oai-authenticated-user-email':'owner@example.test','origin':'https://seo.example.test'};
async function call(handler,body,query='',extraHeaders={}){
  const request=new Request(`https://seo.example.test/api/test${query}`,{method:body===undefined?'GET':'POST',headers:{...headers,...extraHeaders},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const response=await api.route(request,handler);return {status:response.status,data:await response.json()};
}
const snapshot=()=>({revision:sqlite.prepare("SELECT revision FROM seo_app_meta WHERE key='workspace'").get()?.revision||0,records:sqlite.prepare('SELECT COUNT(*) AS n FROM seo_records').get().n,events:sqlite.prepare('SELECT COUNT(*) AS n FROM seo_audit_events').get().n,batches:sqlite.prepare('SELECT COUNT(*) AS n FROM seo_import_batches').get().n});
const rawRows=[{Source:'https://roof.example/a',Destination:'https://roof.example/b','Anchor Text':'  raw spacing preserved  ',nested:{status:'historical'},nullable:null},['original','row']];
function archive(overrides={}){return {id:'archive_graph_0001',siteId:'site_S01',category:'内链图',title:'历史内链图 1–2',sourceFile:'sydney-roof.zip',sourceMember:'graph/full_edges.csv',sourceFileSha256:'a'.repeat(64),sourceRowStart:2,sourceRowEnd:3,rowCount:2,observedAt:'',evidence:'https://example.test/source.zip',sourceStatus:'历史原始档案；未复核现况',summary:'原始链接关系，不是当前任务。',rawJson:JSON.stringify(rawRows),...overrides};}
let state=(await call(api.readState)).data;

test('ArchiveRecord validates provenance, optional ownership, untouched JSON and bounded chunks',()=>{
  const raw=archive({rawJson:` \n${JSON.stringify(rawRows)}\n `});
  assert.deepEqual(api.validateRecord('archives',raw,state),raw);
  assert.equal(api.validateRecord('archives',archive({siteId:'',category:'待归属数据'}),state).siteId,'');
  for(const category of ['内链图','HTTP与sitemap','历史评估','任务台账','待归属数据','来源说明'])assert.equal(api.validateRecord('archives',archive({category}),state).category,category);
  const bad=[{siteId:'site_missing'},{category:'当前已执行'},{sourceFileSha256:'bad'},{sourceRowStart:0},{sourceRowEnd:1},{rowCount:0},{rowCount:1},{rawJson:'{'},{rawJson:'{}'},{rowCount:101,rawJson:JSON.stringify(Array(101).fill({}))},{evidence:'javascript:alert(1)'},{title:''},{sourceFile:''},{sourceMember:''}];
  for(const fields of bad)assert.throws(()=>api.validateRecord('archives',archive(fields),state),`Rejected ${JSON.stringify(fields)}`);
  const tooBig=archive({rowCount:1,rawJson:JSON.stringify([{value:'中'.repeat(41000)}])});
  assert.throws(()=>api.validateRecord('archives',tooBig,state),/120KB/);
  const largeButValid=archive({rowCount:1,rawJson:JSON.stringify([{value:'a'.repeat(105000)}])});
  assert.equal(api.validateRecord('archives',largeButValid,state).rawJson,largeButValid.rawJson);
});

test('archive import preview and validation are atomic; exact IDs are immutable and idempotent',async()=>{
  const before=snapshot();const prior=structuredClone(state);
  const dry=await call(api.importRecords,{entity:'archives',records:[archive()],dryRun:true,revision:state.revision});
  assert.equal(dry.data.ok,true);assert.equal(dry.data.added,1);assert.deepEqual(snapshot(),before);
  const bad=await call(api.importRecords,{entity:'archives',records:[archive(),archive({id:'archive_invalid',rawJson:'[]'})],dryRun:false,revision:state.revision});
  assert.equal(bad.data.ok,false);assert.deepEqual(snapshot(),before);
  const imported=await call(api.importRecords,{entity:'archives',records:[archive()],dryRun:false,revision:state.revision,name:'ZIP 原始档案'});
  assert.equal(imported.status,200);assert.equal(imported.data.ok,true);assert.equal(imported.data.added,1);state=imported.data.state;
  assert.deepEqual(state.archives,[]);assert.equal(state.archiveTotal,1);assert.equal(state.archiveRowTotal,2);
  for(const field of ['sites','issues','changes','mappings','baselines'])assert.deepEqual(state[field],prior[field],`Archive does not mutate ${field}`);
  const stored=JSON.parse(sqlite.prepare("SELECT data FROM seo_records WHERE entity='archives' AND id=?").get(archive().id).data);assert.deepEqual(stored,archive());
  const event=sqlite.prepare("SELECT * FROM seo_audit_events WHERE entity='archives'").get();assert.equal(event.action,'导入记录');assert.equal(event.actor,'owner@example.test');assert.deepEqual(JSON.parse(event.after),stored);assert.equal(event.before,'null');
  const after=snapshot();
  const repeated=await call(api.importRecords,{entity:'archives',records:[archive()],dryRun:false,revision:state.revision});
  assert.equal(repeated.data.ok,true);assert.equal(repeated.data.skipped,1);assert.equal(repeated.data.added,0);assert.deepEqual(snapshot(),after);
  const conflict=await call(api.importRecords,{entity:'archives',records:[archive({summary:'Changed history'}),archive({id:'archive_atomic_extra'})],dryRun:false,revision:state.revision});
  assert.equal(conflict.data.ok,false);assert.match(conflict.data.errors[0],/相同编号已有不同内容/);assert.deepEqual(snapshot(),after);
  const stale=await call(api.importRecords,{entity:'archives',records:[archive({id:'archive_stale'})],dryRun:false,revision:before.revision});assert.equal(stale.status,409);assert.deepEqual(snapshot(),after);
});

test('archives cannot be manually saved, edited, deleted or promoted to workflow',async()=>{
  const before=snapshot();
  for(const record of [archive({id:'manual_archive'}),archive({summary:'Manual overwrite'})]){
    const result=await call(api.saveRecord,{entity:'archives',record,revision:state.revision});assert.equal(result.status,400);assert.match(result.data.error,/档案/);
  }
  const removed=await call(api.deleteRecord,{entity:'archives',id:archive().id,revision:state.revision});assert.equal(removed.status,400);assert.match(removed.data.error,/档案/);
  assert.deepEqual(snapshot(),before);
});

test('state excludes archive payloads and groups chunks and source rows without conflating snapshots',async()=>{
  const rows=[archive({id:'archive_graph_0002',sourceRowStart:4,sourceRowEnd:5}),archive({id:'archive_http',category:'HTTP与sitemap',sourceMember:'http.csv',rowCount:1,sourceRowStart:2,sourceRowEnd:2,rawJson:'[{"URL":"https://roof.example/"}]'}),archive({id:'archive_other_snapshot',sourceFile:'different-snapshot.zip'}),archive({id:'archive_unassigned',siteId:'',category:'待归属数据',sourceFile:'unified.xlsx',sourceMember:'History',rawJson:'[{"task":"previous suggestion"},{"query":"literal %_ and x\u0027 OR 1=1 --"}]'})];
  const imported=await call(api.importRecords,{entity:'archives',records:rows,dryRun:false,revision:state.revision});assert.equal(imported.data.ok,true);state=imported.data.state;
  assert.deepEqual(state.archives,[]);assert.equal(state.archiveTotal,5);assert.equal(state.archiveRowTotal,9);
  const group=state.archiveInventory.find(row=>row.siteId==='site_S01'&&row.category==='内链图'&&row.sourceFile==='sydney-roof.zip'&&row.sourceMember==='graph/full_edges.csv');
  assert.equal(group.chunkCount,2);assert.equal(group.rowCount,4);assert.equal(state.archiveInventory.length,4);
  const before=snapshot();queries=[];
  const result=await call(api.readState);assert.deepEqual(result.data.archives,[]);assert.deepEqual(snapshot(),before);
  const stateQuery=queries.find(q=>q.sql.startsWith('SELECT entity,data FROM seo_records'));
  assert.ok(stateQuery);assert.equal(sqlite.prepare(stateQuery.sql).all(...stateQuery.values).filter(row=>row.entity==='archives').length,0);
});

test('state event previews omit archive payloads explicitly while the audit endpoint retains original JSON',async()=>{
  const current=(await call(api.readState)).data;
  const preview=current.events.find(event=>event.entity==='archives'&&event.recordId==='archive_graph_0001');
  assert.equal(preview.payloadOmitted,true);assert.equal(preview.before,'null');assert.equal(preview.after,'null');
  assert.ok(!JSON.stringify(current).includes('raw spacing preserved'),'State must not leak raw archive rows indirectly via events');
  const full=await call(api.readAuditEvents,undefined,'?entity=archives&search=archive_graph_0001');
  assert.equal(full.data.rows.length,1);assert.deepEqual(JSON.parse(full.data.rows[0].after),archive());assert.equal(full.data.rows[0].payloadOmitted,undefined);
});

test('archive pagination has exact totals, stable revision and literal bound search over raw rows',async()=>{
  const before=snapshot();queries=[];
  const first=await call(api.readArchiveRecords,undefined,'?limit=2');assert.equal(first.status,200);assert.equal(first.data.rows.length,2);assert.equal(first.data.total,5);assert.equal(first.data.rowTotal,9);assert.equal(first.data.offset,0);assert.equal(first.data.nextOffset,2);assert.equal(first.data.revision,state.revision);
  const second=await call(api.readArchiveRecords,undefined,`?limit=2&offset=2&revision=${first.data.revision}`);assert.equal(second.data.rows.length,2);assert.equal(second.data.nextOffset,4);assert.ok(second.data.rows.every(row=>!first.data.rows.some(r=>r.id===row.id)));
  const end=await call(api.readArchiveRecords,undefined,'?limit=2&offset=4');assert.equal(end.data.rows.length,1);assert.equal(end.data.nextOffset,null);
  const empty=await call(api.readArchiveRecords,undefined,'?offset=999');assert.deepEqual(empty.data.rows,[]);assert.equal(empty.data.nextOffset,null);assert.equal(empty.data.total,5);
  const filtered=await call(api.readArchiveRecords,undefined,`?siteId=site_S01&city=Sydney&category=${encodeURIComponent('内链图')}&source=${encodeURIComponent('sydney-roof.zip')}`);assert.equal(filtered.data.total,2);assert.equal(filtered.data.rowTotal,4);
  assert.equal((await call(api.readArchiveRecords,undefined,'?city=Brisbane')).data.total,0);
  for(const term of ['literal %_',"x' OR 1=1 --"]){
    const found=await call(api.readArchiveRecords,undefined,`?search=${encodeURIComponent(term)}`);assert.equal(found.status,200);assert.equal(found.data.total,1);assert.equal(found.data.rows[0].id,'archive_unassigned');
    assert.ok(!queries.some(q=>q.sql.includes(term)),'Search text is not interpolated into SQL');
  }
  for(const query of ['?limit=101','?limit=0','?offset=-1','?offset=1.5','?city=Unknown','?category=not-valid','?revision=invalid'])assert.equal((await call(api.readArchiveRecords,undefined,query)).status,400);
  assert.equal((await call(api.readArchiveRecords,undefined,`?revision=${state.revision+1}`)).status,409);
  assert.ok(queries.every(q=>/^SELECT\s/i.test(q.sql)),'Read archive endpoint issues only SELECTs');assert.deepEqual(snapshot(),before);
});

test('archive inventory prevents changing a site domain even with payloads excluded from state',async()=>{
  const site=state.sites.find(s=>s.id==='site_S01');
  const withDomain={...site,domain:'roof.example'};
  const updated=await call(api.saveRecord,{entity:'sites',record:withDomain,revision:state.revision});assert.equal(updated.status,200);state=updated.data.state;
  assert.deepEqual(state.archives,[]);
  const blocked=await call(api.saveRecord,{entity:'sites',record:{...withDomain,domain:'another.example'},revision:state.revision});assert.equal(blocked.status,400);assert.match(blocked.data.error,/历史记录/);
});

test('audit event reader is authenticated, read-only, fully pageable, city-aware and stable',async()=>{
  // More than the state preview cap, including deleted-row evidence and a multi-site workflow.
  const insert=sqlite.prepare('INSERT INTO seo_audit_events(id,timestamp,actor,action,entity,record_id,note,before,after) VALUES(?,?,?,?,?,?,?,?,?)');
  for(let n=0;n<225;n++)insert.run(`fixture_${String(n).padStart(4,'0')}`,'2026-11-19T01:00:00.000Z','historical owner','历史记录','issues',`deleted_${n}`,n===7?'literal %_ needle':'source note',JSON.stringify({id:`deleted_${n}`,siteId:n%2?'site_S01':'site_B01'}),'null');
  insert.run('fixture_multisite','2026-11-19T02:00:00.000Z','owner','人工确认','changes','historical_change','Historical only','null',JSON.stringify({id:'historical_change',siteIds:['site_S01','site_B01']}));
  const before=snapshot();queries=[];
  for(const handler of [api.readArchiveRecords,api.readAuditEvents]){
    const anonymous=await api.route(new Request('https://seo.example.test/api/read'),handler);assert.equal(anonymous.status,401);
  }
  let offset=0,all=[];
  do{
    const page=await call(api.readAuditEvents,undefined,`?offset=${offset}&limit=100&revision=${state.revision}`);assert.equal(page.status,200);assert.equal(page.data.total,before.events);assert.equal(page.data.revision,state.revision);all.push(...page.data.rows);offset=page.data.nextOffset;
  }while(offset!==null);
  assert.equal(all.length,before.events);assert.equal(new Set(all.map(row=>row.id)).size,all.length);
  const cityRows=await call(api.readAuditEvents,undefined,'?entity=issues&city=Sydney&limit=100');assert.equal(cityRows.data.total,112);
  const multi=await call(api.readAuditEvents,undefined,'?entity=changes&city=Brisbane');assert.equal(multi.data.total,1);assert.equal(multi.data.rows[0].id,'fixture_multisite');
  const found=await call(api.readAuditEvents,undefined,`?search=${encodeURIComponent('literal %_')}`);assert.equal(found.data.total,2); // preserved archive rawJson + historical note
  assert.equal((await call(api.readAuditEvents,undefined,'?entity=issues&search=literal%20%25_')).data.total,1);
  assert.equal((await call(api.readAuditEvents,undefined,`?revision=${state.revision+1}`)).status,409);
  for(const query of ['?limit=101','?offset=-1','?city=Unknown','?entity=missing'])assert.equal((await call(api.readAuditEvents,undefined,query)).status,400);
  assert.ok(queries.every(q=>/^SELECT\s/i.test(q.sql)));assert.deepEqual(snapshot(),before);
});

test('internal service archive import retains its own boundary, exact readback and closed public route',async()=>{
  const secret='fixture-only-no-real-credential-archive-import';
  const payload={entity:'archives',records:[archive({id:'archive_service',category:'任务台账',sourceMember:'11-19 corrections',sourceStatus:'历史待办/纠错，不代表执行'})],dryRun:false,revision:state.revision};
  async function service(body,extraHeaders={}){
    const response=await api.serviceImportRoute(new Request('https://seo.example.test/api/service-import',{method:'POST',headers:{'content-type':'application/json','X-SEO-Import-Authorization':`Bearer ${secret}`,...extraHeaders},body:JSON.stringify(body)}));return {status:response.status,data:await response.json()};
  }
  assert.equal((await service(payload)).status,503);
  globalThis.__archiveTestEnv.SEO_IMPORT_SECRET=secret;
  assert.equal((await service(payload,{'X-SEO-Import-Authorization':'Bearer invalid'})).status,401);
  assert.equal((await service(payload,{origin:'https://seo.example.test'})).status,403);
  const before=snapshot();const imported=await service(payload);assert.equal(imported.status,200);assert.equal(imported.data.ok,true);assert.equal(imported.data.added,1);assert.equal(imported.data.state,undefined);assert.equal(imported.data.revision,before.revision+1);
  assert.equal(sqlite.prepare("SELECT actor FROM seo_audit_events WHERE record_id='archive_service'").get().actor,'用户授权数据导入');
  const readback=await service({mode:'verification',entity:'archives',recordIds:['archive_service']});assert.equal(readback.data.ok,true);assert.equal(readback.data.count,1);assert.equal(readback.data.entityCounts.archives,6);
  assert.equal(readback.data.contentSha256,createHash('sha256').update(api.canonicalJson(payload.records)).digest('hex'));
  const closed=fs.readFileSync(path.join(root,'app/api/service-import/route.ts'),'utf8');assert.match(closed,/status:503/);assert.ok(!closed.includes('serviceImportRoute'));
  delete globalThis.__archiveTestEnv.SEO_IMPORT_SECRET;
});

test('archive and audit routes expose only authenticated GET handlers',()=>{
  for(const [file,handler] of [['archive-records','readArchiveRecords'],['audit-events','readAuditEvents']]){
    const source=fs.readFileSync(path.join(root,`app/api/${file}/route.ts`),'utf8');assert.match(source,/export const GET/);assert.ok(source.includes('route('));assert.ok(source.includes(handler));assert.ok(!/export const (POST|PUT|DELETE|PATCH)/.test(source));
  }
});

test('large graph imports remain chunked, preserve every row and never become one task per edge',async()=>{
  const current=(await call(api.readState)).data;const before=snapshot();
  const graphRows=Array.from({length:100},(_,index)=>({source:`https://roof.example/page-${index}`,target:`https://roof.example/page-${index+1}`,anchor:'original exact anchor'}));
  const chunks=Array.from({length:215},(_,index)=>archive({id:`capacity_archive_${String(index).padStart(4,'0')}`,sourceMember:'large/full-graph.csv',sourceRowStart:index*100+2,sourceRowEnd:index*100+101,rowCount:100,rawJson:JSON.stringify(graphRows)}));
  const request={entity:'archives',records:chunks,dryRun:false,revision:current.revision};assert.ok(Buffer.byteLength(JSON.stringify(request))<4000000);
  queries=[];const imported=await call(api.importRecords,request);assert.equal(imported.status,200);assert.equal(imported.data.ok,true);assert.equal(imported.data.added,215);
  assert.equal(snapshot().events-before.events,215);assert.equal(imported.data.state.archiveTotal,current.archiveTotal+215);assert.equal(imported.data.state.archiveRowTotal,current.archiveRowTotal+21500);
  assert.deepEqual(imported.data.state.issues,current.issues);assert.deepEqual(imported.data.state.changes,current.changes);assert.deepEqual(imported.data.state.archives,[]);
  assert.ok(Buffer.byteLength(JSON.stringify(imported.data.state))<250000,'State remains a lightweight inventory after raw graph import');
  assert.ok(queries.filter(q=>/INSERT INTO seo_records/.test(q.sql)&&q.sql.includes('json_each(?)')).length>1,'Writes split byte-bounded payloads');
  const graph=await call(api.readArchiveRecords,undefined,'?search=large%2Ffull-graph.csv&limit=100');assert.equal(graph.data.total,215);assert.equal(graph.data.rowTotal,21500);assert.equal(graph.data.rows.length,100);
  const repeat=await call(api.importRecords,{...request,revision:imported.data.state.revision});assert.equal(repeat.data.added,0);assert.equal(repeat.data.skipped,215);assert.equal(snapshot().events-before.events,215);
});

after(()=>{sqlite.close();fs.rmSync(temp,{recursive:true,force:true});delete globalThis.__archiveTestEnv;});
