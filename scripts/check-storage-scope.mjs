// Read-only storage boundary check. Never initializes, stages, deletes, or runs gc.
import {existsSync,readFileSync} from 'node:fs';
import {homedir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const project=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const args=process.argv.slice(2);
if(args.length&&!(args.length===2&&args[0]==='--directory'))throw Error('Usage: node scripts/check-storage-scope.mjs [--directory path]');
const directory=path.resolve(args[1]??process.cwd());const home=homedir();
function gitRoot(cwd){const r=spawnSync('git',['rev-parse','--show-toplevel'],{cwd,encoding:'utf8',env:{...process.env,GIT_OPTIONAL_LOCKS:'0'}});if(r.error)throw r.error;return r.status===0?path.resolve(r.stdout.trim()):null;}
const root=gitRoot(directory),projectRoot=gitRoot(project);const errors=[];
if(existsSync(path.join(home,'.git')))errors.push('用户主目录出现.git：先停止主目录Git写入并核查，不要自动初始化或清理有效对象。');
if(directory===home||root===home)errors.push('当前目录或Git根是用户主目录，禁止在此暂存/构建项目。');
if(projectRoot!==project)errors.push('ApplyGo的Git根不等于真实项目目录，需要先修复工作区设置。');
const result={status:errors.length?'BLOCKED':'PASS',readOnly:true,directory,gitRoot:root,projectRoot,homeGitPresent:existsSync(path.join(home,'.git')),productVersion:JSON.parse(readFileSync(path.join(project,'package.json'),'utf8')).version,errors};
console.log(JSON.stringify(result,null,2));if(errors.length)process.exitCode=2;
