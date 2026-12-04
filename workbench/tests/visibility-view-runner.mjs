import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';

const root=process.cwd();
fs.mkdirSync(path.join(root,'.sites-runtime'),{recursive:true});
const temp=fs.mkdtempSync(path.join(root,'.sites-runtime/visibility-view-'));
const compiled=new Set();
function compile(relative){
  if(compiled.has(relative))return;
  compiled.add(relative);
  const input=path.join(root,relative);
  let code=ts.transpileModule(fs.readFileSync(input,'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  code=code.replace(/(from\s+|import\s*\()(['"])([^'"]+)\2/g,(match,prefix,quote,specifier)=>{
    if(!specifier.startsWith('.')&&!specifier.startsWith('@/'))return match;
    const base=specifier.startsWith('@/')?path.join(root,specifier.slice(2)):path.resolve(path.dirname(input),specifier);
    const resolved=[base,`${base}.ts`,`${base}.tsx`,`${base}.mts`].find(candidate=>fs.existsSync(candidate)&&fs.statSync(candidate).isFile());
    if(!resolved)throw new Error(`Cannot resolve local test dependency ${specifier} from ${relative}`);
    const dependency=path.relative(root,resolved);
    compile(dependency);
    const target=path.relative(path.dirname(relative),dependency).replace(/\.(tsx?|mts)$/,'')+'.mjs';
    return `${prefix}${quote}${target.startsWith('.')?target:`./${target}`}${quote}`;
  });
  const output=path.join(temp,relative.replace(/\.(tsx?|mts)$/,'')+'.mjs');
  fs.mkdirSync(path.dirname(output),{recursive:true});
  fs.writeFileSync(output,code);
}
try{
  compile('tests/visibility-view.test.ts');
  await import(pathToFileURL(path.join(temp,'tests/visibility-view.test.mjs')).href);
}finally{
  fs.rmSync(temp,{recursive:true,force:true});
}
