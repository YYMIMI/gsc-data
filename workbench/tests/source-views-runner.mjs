import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';
const dir=fs.mkdtempSync(path.resolve('.sites-runtime/source-views-'));
try {
  const files=[['lib/types.ts','types'],['lib/codex-export.ts','codex-export'],['lib/paged-data.ts','paged-data'],['components/usePagedData.ts','usePagedData'],['components/SourceArchivesView.tsx','SourceArchivesView'],['components/AllEventsView.tsx','AllEventsView'],['components/AuditDeliveryView.tsx','AuditDeliveryView'],['tests/source-views.test.tsx','test']];
  for(const [input,name]of files){
    let code=ts.transpileModule(fs.readFileSync(input,'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
    for(const [from,to]of [['../lib/types','./types.mjs'],['./types','./types.mjs'],['../lib/codex-export','./codex-export.mjs'],['../lib/paged-data','./paged-data.mjs'],['./usePagedData','./usePagedData.mjs'],['../components/SourceArchivesView','./SourceArchivesView.mjs'],['../components/AllEventsView','./AllEventsView.mjs'],['../components/AuditDeliveryView','./AuditDeliveryView.mjs']]) code=code.replaceAll(`from '${from}'`,`from '${to}'`);
    fs.writeFileSync(path.join(dir,`${name}.mjs`),code);
  }
  await import(pathToFileURL(path.join(dir,'test.mjs')).href);
} finally {fs.rmSync(dir,{recursive:true,force:true});}
