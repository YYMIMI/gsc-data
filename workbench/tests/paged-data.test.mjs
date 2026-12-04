import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';

const temporary=fs.mkdtempSync(path.resolve('.sites-runtime/paged-data-'));
let api;
try {
  const input=fs.readFileSync('lib/paged-data.ts','utf8');
  const code=ts.transpileModule(input,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
  fs.writeFileSync(path.join(temporary,'paged-data.mjs'),code);
  api=await import(pathToFileURL(path.join(temporary,'paged-data.mjs')).href);
} finally {fs.rmSync(temporary,{recursive:true,force:true});}

test('page filters encode literal search and do not lose an explicit revision zero',()=>{
  const query=new URLSearchParams(api.buildPagedQuery({city:'Sydney',siteId:'site_S02',search:"roof%' OR 1=1 --",source:'source.csv',offset:0,limit:10,revision:0}));
  assert.equal(query.get('search'),"roof%' OR 1=1 --");
  assert.equal(query.get('revision'),'0');
  assert.equal(query.get('city'),'Sydney');
  assert.equal(query.get('siteId'),'site_S02');
  assert.equal(query.get('limit'),'10');
  assert.equal(new URLSearchParams(api.buildPagedQuery({city:'全部城市'})).has('city'),false);
});

test('failed reads never return a successful empty dataset',async()=>{
  await assert.rejects(()=>api.fetchDataPage('/api/archive-records',{},undefined,async()=>new Response(JSON.stringify({ok:false,error:'请先登录'}),{status:401})),/请先登录/);
  await assert.rejects(()=>api.fetchDataPage('/api/archive-records',{},undefined,async()=>new Response('<html>Sign in</html>',{status:200})),/数据响应/);
  assert.equal(api.listPhase({loading:false,error:'读取失败',count:0}),'error');
  assert.equal(api.listPhase({loading:true,error:'',count:0}),'loading');
  assert.equal(api.listPhase({loading:false,error:'',count:0}),'empty');
});

test('full export preserves all pages and rejects missing, repeated or mixed-revision records',async()=>{
  const calls=[];
  const responses=[{rows:[{id:'a'},{id:'b'}],total:3,offset:0,nextOffset:2,revision:76},{rows:[{id:'c'}],total:3,offset:2,nextOffset:null,revision:76}];
  const fetcher=async(url,options)=>{calls.push({url,options});return Response.json(responses[calls.length-1]);};
  const result=await api.fetchAllDataPages('/api/audit-events',{city:'Sydney'},fetcher);
  assert.deepEqual(result.rows.map(row=>row.id),['a','b','c']);
  assert.equal(new URL(calls[1].url,'https://example.test').searchParams.get('revision'),'76');
  assert.equal(calls[0].options.method,'GET');
  assert.equal(calls[0].options.cache,'no-store');
  const secondBad=async(response)=>{let index=0;return api.fetchAllDataPages('/api/audit-events',{},async()=>Response.json(index++?response:responses[0]));};
  await assert.rejects(()=>secondBad({...responses[1],revision:77}),/版本/);
  await assert.rejects(()=>secondBad({...responses[1],rows:[{id:'a'}]}),/重复/);
  await assert.rejects(()=>secondBad({...responses[1],rows:[]}),/数量/);
});

test('source chunks preserve null, zero, nested fields and original row numbers',()=>{
  const rows=[{sourceRow:2,record:{depth:null,clicks:0,links:['/roof'],title:'<script>alert(1)</script>'}},{sourceRow:7,record:{query:'Roof A',value:false}}];
  assert.deepEqual(api.parseArchiveRows({rawJson:JSON.stringify(rows),rowCount:2}),rows);
  assert.throws(()=>api.parseArchiveRows({rawJson:'{}',rowCount:1}),/原始行/);
  assert.throws(()=>api.parseArchiveRows({rawJson:'[{}]',rowCount:2}),/数量/);
  assert.equal(api.safeEvidenceUrl('javascript:alert(1)'),undefined);
  assert.equal(api.safeEvidenceUrl('https://name:secret@example.com/'),undefined);
  assert.equal(api.safeEvidenceUrl('https://example.com/source'),'https://example.com/source');
});
