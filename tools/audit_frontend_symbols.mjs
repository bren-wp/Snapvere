#!/usr/bin/env node
// Snapvere by Brendigo
// Candidate report, not a proof of runtime usage or permission to delete.
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {createRequire} from "node:module";
import {execFileSync} from "node:child_process";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const requireTs=createRequire(path.join(root,"apps/desktop/package.json"));
const loaded=requireTs("@typescript/typescript6");
const ts=loaded.default??loaded;

export function auditSymbols(sources) {
  // Input paths use repository-relative POSIX names, including on Windows.
  const modules=new Map([...sources].map(([file,code])=>[file,ts.createSourceFile(file,code,ts.ScriptTarget.Latest,true)]));
  const imports=new Map(), wildcard=new Set(), candidates=[], dynamic=[];
  const ipcMethods=new Set(), ipcUses=new Set(), ipcEscapes=[];
  const ipcPath="apps/desktop/src/lib/ipc.ts";
  const resolve=(file,spec)=>{
    const base=spec.startsWith("@/")?"apps/desktop/src/"+spec.slice(2):
      spec.startsWith(".")?path.posix.normalize(path.posix.join(path.posix.dirname(file),spec)):null;
    if(base===null)return null;
    return [base,...[".ts",".tsx",".js",".jsx",".mjs"].map(ext=>base+ext),
      ...["index.ts","index.tsx","index.js"].map(name=>base+"/"+name)].find(name=>modules.has(name))??null;
  };
  const use=(target,name)=>{
    if(!imports.has(target))imports.set(target,new Set());
    imports.get(target).add(name);
  };
  for(const [file,source] of modules){
    const ipcAliases=new Set();
    for(const node of source.statements){
      if(ts.isImportDeclaration(node)&&ts.isStringLiteralLike(node.moduleSpecifier)){
        const target=resolve(file,node.moduleSpecifier.text), clause=node.importClause;
        if(!target||!clause)continue;
        if(clause.name)use(target,"default");
        const bindings=clause.namedBindings;
        if(bindings&&ts.isNamespaceImport(bindings)){
          wildcard.add(target);
          if(target===ipcPath)ipcEscapes.push({file,kind:"namespace import"});
        }
        if(bindings&&ts.isNamedImports(bindings))for(const item of bindings.elements){
          const name=(item.propertyName??item.name).text;
          use(target,name); // conservative: a type-only reference can still matter
          if(target===ipcPath&&name==="ipc")ipcAliases.add(item.name.text);
        }
      }
      if(ts.isExportDeclaration(node)&&node.moduleSpecifier&&ts.isStringLiteralLike(node.moduleSpecifier)){
        const target=resolve(file,node.moduleSpecifier.text);
        if(!target)continue;
        if(node.exportClause&&ts.isNamedExports(node.exportClause)){
          for(const item of node.exportClause.elements)use(target,(item.propertyName??item.name).text);
        }else wildcard.add(target);
      }
      const mods=ts.canHaveModifiers(node)?ts.getModifiers(node)??[]:[];
      if(!mods.some(v=>v.kind===ts.SyntaxKind.ExportKeyword)||
          mods.some(v=>v.kind===ts.SyntaxKind.DefaultKeyword))continue;
      const add=name=>candidates.push({file,name:name.text,line:source.getLineAndCharacterOfPosition(name.getStart(source)).line+1});
      if((ts.isFunctionDeclaration(node)||ts.isClassDeclaration(node)||ts.isEnumDeclaration(node))&&node.name)add(node.name);
      if(ts.isVariableStatement(node))for(const decl of node.declarationList.declarations){
        if(!ts.isIdentifier(decl.name))continue;
        add(decl.name);
        if(file===ipcPath&&decl.name.text==="ipc"&&decl.initializer&&ts.isObjectLiteralExpression(decl.initializer)){
          for(const prop of decl.initializer.properties){
            if(prop.name&&(ts.isIdentifier(prop.name)||ts.isStringLiteral(prop.name)))ipcMethods.add(prop.name.text);
          }
        }
      }
    }
    function visit(node){
      if(ts.isCallExpression(node)&&(node.expression.kind===ts.SyntaxKind.ImportKeyword||
          (ts.isIdentifier(node.expression)&&node.expression.text==="require"))){
        const arg=node.arguments[0];
        if(arg&&ts.isStringLiteralLike(arg)){
          const target=resolve(file,arg.text);
          if(target)wildcard.add(target);
        }else dynamic.push({file,line:source.getLineAndCharacterOfPosition(node.getStart(source)).line+1});
      }
      if(ts.isIdentifier(node)&&ipcAliases.has(node.text)){
        const parent=node.parent;
        if(ts.isPropertyAccessExpression(parent)&&parent.expression===node)ipcUses.add(parent.name.text);
        else if(ts.isElementAccessExpression(parent)&&parent.expression===node&&ts.isStringLiteralLike(parent.argumentExpression))
          ipcUses.add(parent.argumentExpression.text);
        else if(!ts.isImportSpecifier(parent))ipcEscapes.push({file,line:source.getLineAndCharacterOfPosition(node.getStart(source)).line+1,kind:"nonliteral IPC reference"});
      }
      ts.forEachChild(node,visit);
    }
    visit(source);
  }
  return {
    modules:modules.size,
    namedExports:candidates.length,
    exportsWithoutStaticConsumer:candidates.filter(v=>!wildcard.has(v.file)&&!imports.get(v.file)?.has(v.name)),
    wildcardModules:[...wildcard].sort(),
    dynamicModuleReferences:dynamic,
    ipcWrapperCount:ipcMethods.size,
    ipcWithoutDirectStaticUse:[...ipcMethods].filter(name=>!ipcUses.has(name)).sort(),
    ipcReferenceEscapes:ipcEscapes,
    limitations:"Candidates only. Excludes type declarations, default exports and test sources; local use, computed access, reexports, external consumers, FFI and runtime reachability need manual review."
  };
}

function main(){
  const files=execFileSync("git",["ls-files","-z","--","apps/desktop/src","services/sharing/direct.mjs"],{cwd:root,encoding:"utf8"})
    .split("\0").filter(file=>/\.(tsx?|jsx?|mjs)$/.test(file)&&!file.endsWith(".d.ts"));
  const sources=new Map(files.map(file=>[file,fs.readFileSync(path.join(root,file),"utf8")]));
  const result=auditSymbols(sources);
  if(!result.modules||!result.ipcWrapperCount)throw new Error("Missing production audit inputs");
  const revision=execFileSync("git",["rev-parse","HEAD"],{cwd:root,encoding:"utf8"}).trim();
  execFileSync("git",["diff","--quiet",revision,"--","apps/desktop/src","services/sharing/direct.mjs"],{cwd:root});
  process.stdout.write(JSON.stringify({revision,...result},null,2)+"\n");
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main();
