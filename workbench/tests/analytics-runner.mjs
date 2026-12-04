import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
const dir=fs.mkdtempSync(path.resolve('.sites-runtime/analytics-'));
try {
  for(const name of ['analytics','types','codex-export','paged-data','performance-history']){
    const source=fs.readFileSync(`lib/${name}.ts`,'utf8');
    const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText.replace(/from '(\.\/[a-z-]+)'/g,"from '$1.mjs'");
    fs.writeFileSync(path.join(dir,`${name}.mjs`),code);
  }
  for(const [sourceName,outputName] of [['components/ReviewsView.tsx','ReviewsView.mjs'],['components/ContentAuditDataView.tsx','ContentAuditDataView.mjs'],['components/OperationsApp.tsx','OperationsApp.mjs'],['components/DataCoverageView.tsx','DataCoverageView.mjs'],['components/AuditDeliveryView.tsx','AuditDeliveryView.mjs'],['components/AuditPagesView.tsx','AuditPagesView.mjs'],['components/WorkflowView.tsx','WorkflowView.mjs'],['components/MetricRecordsView.tsx','MetricRecordsView.mjs'],['components/ImportView.tsx','ImportView.mjs'],['components/SourceArchivesView.tsx','SourceArchivesView.mjs'],['components/AllEventsView.tsx','AllEventsView.mjs'],['components/usePagedData.ts','usePagedData.mjs'],['tests/analytics.test.ts','test.mjs'],['tests/analytics-view.test.ts','view-test.mjs'],['tests/operations-data.test.ts','operations-test.mjs']]){
    const source=fs.readFileSync(sourceName,'utf8');
    const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText.replace(/from (['"])(?:@\/lib\/|\.\.\/lib\/)([\w-]+)\1/g,(_,quote,name)=>`from './${name}.mjs'`).replace(/from (['"])(?:\.\/|\.\.\/components\/)([A-Za-z]\w+)\1/g,(_,quote,name)=>`from './${name}.mjs'`);
    fs.writeFileSync(path.join(dir,outputName),code);
  }
  fs.copyFileSync('tests/performance-history.cases.mjs',path.join(dir,'performance-history-test.mjs'));
  for(const name of ['test.mjs','view-test.mjs','operations-test.mjs','performance-history-test.mjs'])await import(pathToFileURL(path.join(dir,name)).href);
} finally { fs.rmSync(dir,{recursive:true,force:true}); }
