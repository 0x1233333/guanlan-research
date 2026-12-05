import {build} from 'esbuild';
import {mkdir,rm,cp,writeFile,readFile} from 'node:fs/promises';
import path from 'node:path';
const stage=path.resolve('release/app');await rm(stage,{recursive:true,force:true});await mkdir(stage,{recursive:true});
// An explicit allowlist: no data/, browser profiles, tests, reports, or home files.
await cp('prototype',path.join(stage,'prototype'),{recursive:true,filter:source=>!path.basename(source).startsWith('.')});
await mkdir(path.join(stage,'desktop'));
for(const file of ['main.cjs','preload.cjs','verification.cjs'])await cp(`desktop/${file}`,path.join(stage,'desktop',file));
await cp('assets/desktop/icon.png',path.join(stage,'icon.png'));
await build({entryPoints:['desktop/backend.mjs'],bundle:true,platform:'node',format:'esm',target:'node24',outfile:path.join(stage,'backend.mjs'),banner:{js:"import {createRequire as guanlanCreateRequire} from 'node:module';const require=guanlanCreateRequire(import.meta.url);"},sourcemap:false});
const pkg=JSON.parse(await readFile('package.json','utf8'));
await writeFile(path.join(stage,'package.json'),JSON.stringify({name:'guanlan-research',productName:'Guanlan Research',version:pkg.version,description:pkg.description,main:'desktop/main.cjs',author:'Guanlan contributors',license:'MIT',private:true},null,2));
await cp('LICENSE',path.join(stage,'LICENSE'));
await cp('node_modules/ws/LICENSE',path.join(stage,'WS-LICENSE.txt'));
console.log(`Clean desktop stage: ${stage}`);
