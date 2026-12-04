import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import ts from 'typescript';

test('published one-off import route stays closed independently of environment propagation',async()=>{
 const source=fs.readFileSync(new URL('../app/api/service-import/route.ts',import.meta.url),'utf8');
 assert.doesNotMatch(source,/serviceImportRoute|SEO_IMPORT_SECRET/,'The published route must not invoke the temporary importer');
 const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
 const route=await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
 assert.equal(route.dynamic,'force-dynamic');
 for(const headers of [{},{'X-SEO-Import-Authorization':'Bearer ignored-test-value'},{Origin:'https://example.test'}]){
  const result=await route.POST(new Request('https://example.test/api/service-import',{method:'POST',headers}));
  assert.equal(result.status,503);assert.equal(result.headers.get('Cache-Control'),'no-store');
  assert.equal(result.headers.get('X-Content-Type-Options'),'nosniff');
  const body=await result.json();assert.equal(body.ok,false);assert.match(body.error,/已关闭/);
 }
});
