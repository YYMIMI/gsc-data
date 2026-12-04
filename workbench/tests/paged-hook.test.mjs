import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';

test('switching site scopes never renders the prior scope or silently restores its old page',async()=>{
  const dir=fs.mkdtempSync(path.resolve('.sites-runtime/paged-hook-'));
  const state=[],effects=[],pending=[],cleanups=[];let slot=0,staged=[],duringRender=false,renderChanged=false;
  globalThis.__pagedHooks={
    useState(initial){const index=slot++;if(!(index in state))state[index]=typeof initial==='function'?initial():initial;return [state[index],value=>{const next=typeof value==='function'?value(state[index]):value;if(next!==state[index]){state[index]=next;if(duringRender)renderChanged=true;}}];},
    useEffect(callback,deps){const index=slot++;if(!effects[index]||deps.some((value,i)=>value!==effects[index][i]))staged.push({index,callback,deps});},
  };
  const requests=[];const originalFetch=globalThis.fetch;
  globalThis.fetch=async(url)=>new Promise(resolve=>requests.push({url,resolve}));
  let hook;
  try{
    for(const [file,name]of [['lib/paged-data.ts','paged-data'],['components/usePagedData.ts','usePagedData']]){
      let code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
      code=code.replace(/import \{([^}]+)\} from 'react';/, 'const {$1}=globalThis.__pagedHooks;').replaceAll("from '../lib/paged-data'","from './paged-data.mjs'");
      fs.writeFileSync(path.join(dir,name+'.mjs'),code);
    }
    hook=(await import(pathToFileURL(path.join(dir,'usePagedData.mjs')).href)).usePagedData;
    function render(siteId){let output;let attempts=0;do{slot=0;staged=[];duringRender=true;renderChanged=false;output=hook('/api/archive-records',{siteId},10,76);duringRender=false;assert.ok(++attempts<10,'Render guard must stabilize');}while(renderChanged);for(const item of staged){effects[item.index]=item.deps;pending.push(()=>{cleanups[item.index]?.();cleanups[item.index]=item.callback();});}return output;}
    const flush=()=>{while(pending.length)pending.shift()();};
    async function reply(id,offset=0){const request=requests.shift();assert.ok(request);request.resolve(Response.json({rows:Array.from({length:10},(_,i)=>({id:`${id}-${i}`})),total:30,rowTotal:30,offset,nextOffset:offset+10<30?offset+10:null,revision:76}));await new Promise(resolve=>setImmediate(resolve));}
    let view=render('A');flush();await reply('A0');view=render('A');assert.equal(view.data.rows[0].id,'A0-0');
    view.next();view=render('A');flush();await reply('A10',10);view=render('A');assert.equal(view.offset,10);assert.equal(view.data.rows[0].id,'A10-0');
    view=render('B');assert.equal(view.loading,true);assert.equal(view.data,null);assert.equal(view.offset,0);flush();await reply('B0');view=render('B');assert.equal(view.data.rows[0].id,'B0-0');
    view=render('A');assert.equal(view.loading,true);assert.equal(view.data,null);assert.equal(view.offset,0);flush();assert.equal(new URL(requests[0].url,'https://example.test').searchParams.get('offset'),'0');
  }finally{for(const cleanup of cleanups)cleanup?.();globalThis.fetch=originalFetch;delete globalThis.__pagedHooks;fs.rmSync(dir,{recursive:true,force:true});}
});
