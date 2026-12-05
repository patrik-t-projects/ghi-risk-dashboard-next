import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

export function compileTimeModule(file, dependencies = {}) {
  const context = { exports: {}, require: name => {
    if (Object.hasOwn(dependencies, name)) return dependencies[name];
    throw Error(`Unexpected dependency: ${name}`);
  } };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, context);
  return context.exports;
}

export const dashboardTime = compileTimeModule('src/lib/dashboardTime.ts');
