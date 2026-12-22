import {readFile, realpath, stat} from 'node:fs/promises';
import {isAbsolute, join, relative, sep} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {check} from './errors.mjs';

// Only local configuration may grant access. Project files contain opaque keys.
export async function folderAction(dataDir,{id,action},open=promisify(execFile)){
  check(typeof id==='string'&&/^[a-z0-9-]{1,60}$/.test(id)&&['open','path'].includes(action),'无效的目录请求。');
  const {root,folders}=JSON.parse(await readFile(join(dataDir,'folders.json'),'utf8'));
  check(folders&&Object.hasOwn(folders,id)&&isAbsolute(folders[id]),'未关联此本地文件夹。',404);
  const base=await realpath(root),dir=await realpath(folders[id]);
  const rel=relative(base,dir);
  check(!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep)&&(await stat(dir)).isDirectory(),'只能使用课题内的已登记目录。',403);
  if(action==='path')return {path:dir};
  check(process.platform==='darwin','请使用复制路径在本机打开。',400);
  try{
    await open('/usr/bin/open',['-a','Finder',dir],{timeout:8000});
  }catch{
    check(false,'无法打开 Finder，请复制路径后手动打开。',500);
  }
  return {ok:true};
}
