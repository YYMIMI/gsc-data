import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';
const dir=fs.mkdtempSync(path.resolve('.sites-runtime/import-view-'));
try {
  const files=[['lib/types.ts','types'],['lib/codex-export.ts','codex-export'],['components/MetricRecordsView.tsx','MetricRecordsView'],['components/ImportView.tsx','ImportView'],['components/AuditPagesView.tsx','AuditPagesView'],['tests/import-view.test.ts','test'],['tests/audit-view.test.ts','audit-test']];
  for(const [input,name]of files){
    let code=ts.transpileModule(fs.readFileSync(input,'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
    code=code.replaceAll("from '@/lib/types'","from './types.mjs'").replaceAll("from '../lib/types'","from './types.mjs'").replaceAll("from './types'","from './types.mjs'").replaceAll("from '@/lib/codex-export'","from './codex-export.mjs'").replaceAll("from '../lib/codex-export'","from './codex-export.mjs'").replaceAll("from './MetricRecordsView'","from './MetricRecordsView.mjs'").replaceAll("from '../components/ImportView'","from './ImportView.mjs'").replaceAll("from '../components/AuditPagesView'","from './AuditPagesView.mjs'");
    fs.writeFileSync(path.join(dir,`${name}.mjs`),code);
  }
  await import(pathToFileURL(path.join(dir,'test.mjs')).href);
  await import(pathToFileURL(path.join(dir,'audit-test.mjs')).href);
} finally {fs.rmSync(dir,{recursive:true,force:true});}
