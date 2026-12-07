import { build } from 'esbuild';
import { mkdtemp, readFile, writeFile, mkdir, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const [command,...args]=process.argv.slice(2),flags={};
for(let i=0;i<args.length;i++){const key=args[i];if(!key.startsWith('--')||Object.hasOwn(flags,key))throw Error('参数无效或重复');flags[key]=args[i+1]&&!args[i+1].startsWith('--')?args[++i]:true;}
if(!command||(command==='help'||command==='--help')){console.log('AI Eval（仅离线）：seed | seed-increment | validate | review | prelabel | apply-reviews | freeze | e0 | e1 | requests | score\n参数 --dataset 文件 --out 新文件 --split development|validation|holdout\napply-reviews: --reviews 文件；score: --predictions 文件；保留测试需 --final --freeze 文件；审核保留集需 --allow-holdout-review\n无模型调用或真实资料导入。');process.exit(0);}
const directory=await mkdtemp(path.join(os.tmpdir(),'applygo-eval-runtime-'));
try{
 const bundle=await build({stdin:{contents:"export * from './scripts/ai-eval/core'; export * from './scripts/ai-eval/review-page'; export * from './scripts/ai-eval/seed'; export * from './scripts/ai-eval/increment-seed';",resolveDir:root,loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,logLevel:'silent'});
 const runtime=path.join(directory,'runtime.mjs');await writeFile(runtime,bundle.outputFiles[0].text);const core=await import(pathToFileURL(runtime).href);
 const read=async(file)=>{if((await stat(file)).size>16*1024*1024)throw Error('文件超过16MiB离线工具上限');return JSON.parse(await readFile(file,'utf8'));};
 const isSeed=command==='seed'||command==='seed-increment';
 if(!isSeed&&typeof flags['--dataset']!=='string')throw Error('必须指定 --dataset');
 const data=command==='seed'?core.createSeed():command==='seed-increment'?core.createIncrementSeed():core.validateDataset(await read(flags['--dataset']));
 const split=core.splitSchema.parse(flags['--split']??'development');
 const unlock=async()=>{if(split==='holdout'&&(flags['--final']!==true||typeof flags['--freeze']!=='string'||core.canonical(await read(flags['--freeze']))!==core.canonical(core.freeze(data))))throw Error('保留集需 --final 和匹配的 --freeze，不能作为调参集');};
 let result;
 switch(command){
  case 'seed':case 'seed-increment':result=data;break;
  case 'validate':result={datasetDigest:core.digest(data),...core.summary(data)};break;
  case 'review':if(split==='holdout'&&flags['--allow-holdout-review']!==true)throw Error('保留集审核必须显式 --allow-holdout-review，且不会展示候选答案');result=core.reviewPage(data,split,typeof flags['--ids']==='string'?flags['--ids'].split(','):undefined);break;
  case 'prelabel':if(typeof flags['--predictions']!=='string')throw Error('缺少 --predictions');result=core.prelabel(data,await read(flags['--predictions']));break;
  case 'apply-reviews':if(typeof flags['--reviews']!=='string')throw Error('缺少 --reviews');result=core.applyReviews(data,await read(flags['--reviews']));break;
  case 'freeze':result=core.freeze(data);break;
  case 'e0':await unlock();result=core.e0(data,split,await read(path.join(root,'fixtures/profile.demo.json')));break;
  case 'requests':await unlock();result=core.requestExport(data,split,await read(path.join(root,'fixtures/profile.demo.json')));break;
  case 'e1':await unlock();if(typeof flags['--predictions']!=='string')throw Error('缺少 --predictions');result=core.e1(data,split,await read(path.join(root,'fixtures/profile.demo.json')),await read(flags['--predictions']));break;
  case 'score':if(typeof flags['--predictions']!=='string')throw Error('缺少 --predictions');result=core.evaluate(data,await read(flags['--predictions']),{final:flags['--final']===true,freeze:typeof flags['--freeze']==='string'?await read(flags['--freeze']):undefined});break;
  default:throw Error('未知命令');
 }
 if(flags['--out']){if(typeof flags['--out']!=='string')throw Error('--out须指定新文件路径');await mkdir(path.dirname(path.resolve(flags['--out'])),{recursive:true});await writeFile(flags['--out'],typeof result==='string'?result:JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log('已写入 '+flags['--out']);}
 else console.log(typeof result==='string'?result:JSON.stringify(result,null,2));
}catch(error){console.error(error.message);process.exitCode=1;}finally{await rm(directory,{recursive:true,force:true});}
