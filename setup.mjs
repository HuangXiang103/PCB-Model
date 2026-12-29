// First install only. Neither inference nor the tray process imports this module.
import {createHash,randomUUID} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {createReadStream,existsSync} from 'node:fs'
import {copyFile,link,lstat,mkdir,mkdtemp,open,readFile,readdir,realpath,rename,rm,unlink} from 'node:fs/promises'
import {join,resolve,basename,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'
import assert from 'node:assert/strict'

const root=fileURLToPath(new URL('.',import.meta.url))
const {values:flags}=parseArgs({options:{
 'model-only':{type:'boolean'},'training':{type:'boolean'},'no-cuda':{type:'boolean'},
 'cuda':{type:'boolean'},'assets':{type:'string'},'runtime-only':{type:'boolean'},
 'coach-only':{type:'boolean'},'basic':{type:'boolean'}
}})
const cache=join(root,'.setup'),rt=join(root,'runtime')
const mf=JSON.parse(await readFile(join(root,'model','release-manifest.json'),'utf8'))
const repo='HuangXiang103/PCB-Model',version='v2.0.0'
const origin='https://github.com/'+repo+'/releases/download/'+version+'/'
assert.ok(mf.repo===repo&&mf.version===version&&mf.file==='PCB-Qwen3-4B-LoRA-Q4KM.gguf')
assert.ok(mf.parts.length===32&&mf.parts.reduce((n,p)=>n+p.bytes,0)===mf.bytes)
assert.ok(mf.parts.every((p,i)=>p.file===mf.file+'.part'+String(i+1).padStart(3,'0')))
const windows=process.platform==='win32'
const sys=name=>windows?join(process.env.SystemRoot,'System32',name+'.exe'):name
const run=(file,args,cwd=root)=>execFileSync(file,args,{cwd,stdio:'inherit',windowsHide:true})
async function hash(file,algorithm='sha256',format='hex'){
 const h=createHash(algorithm)
 for await(const block of createReadStream(file))h.update(block)
 return h.digest(format)
}
async function verify(file,spec){
 const stat=await lstat(file)
 if(!stat.isFile()||(spec.bytes&&stat.size!==spec.bytes))return false
 if(spec.sha512)return (await hash(file,'sha512','base64'))===spec.sha512
 return (await hash(file))===spec.sha256
}
async function complete(file,spec){
 if(!existsSync(file))return false
 if(!await verify(file,spec))throw Error('已有文件与当前版本不符，已保留原文件。请先移开 '+file)
 return true
}
async function publish(from,to){
 // A hard link gives an atomic, no-overwrite handoff on the same drive.
 try{await link(from,to)}catch(e){
  if(!['EPERM','EXDEV','EOPNOTSUPP','ENOSYS','ENOTSUP'].includes(e.code))throw e
  await copyFile(from,to,1)
 }
 await unlink(from)
}
async function get(spec,target){
 if(await complete(target,spec))return
 assert.equal(spec.file,basename(spec.file))
 await mkdir(dirname(target),{recursive:true})
 const tmp=target+'.'+randomUUID()+'.partial'
 try{
  console.log('  '+spec.file)
  if(!spec.url&&flags.assets)await copyFile(resolve(flags.assets,spec.file),tmp,1)
  else run(sys('curl'),['--proto','=https','--proto-redir','=https','--fail','--location','--silent','--show-error','--retry','4','--connect-timeout','30','--speed-limit','1024','--speed-time','90','--output',tmp,spec.url||origin+spec.file])
  if(!await verify(tmp,spec))throw Error('校验失败 '+spec.file)
  await publish(tmp,target)
 }finally{await unlink(tmp).catch(()=>{})}
}
const asset=(name,dst)=>get(mf.assets.find(a=>a.file===name),dst)
async function model(){
 const out=join(root,'model',mf.file)
 if(await complete(out,mf)){console.log('已核对本地 GGUF');return}
 console.log('正在获取模型。中断后重新运行即可复用已校验的分片。')
 const pieces=[]
 for(const p of mf.parts){
  const local=join(cache,p.file)
  await get(p,local)
  pieces.push(local)
 }
 const tmp=out+'.'+randomUUID()+'.partial'
 try{
  const w=await open(tmp,'wx')
  try{for(const part of pieces)for await(const b of createReadStream(part,{highWaterMark:4194304}))await w.writeFile(b)}
  finally{await w.close()}
  if(!await verify(tmp,mf))throw Error('整模型 SHA-256 校验失败。已保留分片。')
  await publish(tmp,out)
  console.log('GGUF 已还原，SHA-256 '+mf.sha256)
  for(const part of pieces)await unlink(part)
 }finally{await unlink(tmp).catch(()=>{})}
}
// Stage installer dependencies in a fresh subdirectory. Never run npm ci on a user's existing tree.
async function stage(callback){
 const parent=await realpath(cache)
 if(parent!==join(await realpath(root),'.setup'))throw Error('安装缓存路径异常。')
 const dir=await mkdtemp(join(parent,'work-'))
 try{await callback(dir)}finally{
  const actual=await realpath(dir)
  if(actual===dir&&dirname(actual)===parent&&/^work-[a-z0-9]{6}$/i.test(basename(actual)))await rm(actual,{recursive:true,force:true})
 }
}
async function packages(folder=rt){
 const modules=join(folder,'node_modules')
 const deps=JSON.parse(await readFile(join(folder,'package.json'),'utf8')).dependencies
 async function check(path){
  for(const [name,version] of Object.entries(deps)){
   const pkg=JSON.parse(await readFile(join(path,name,'package.json'),'utf8'))
   if(pkg.version!==version)throw Error('依赖版本不符 '+name)
  }
 }
 if(existsSync(modules)){await check(modules);return}
 console.log('按 package-lock.json 安装本地推理依赖。')
 const npm={file:'npm-11.16.0.tgz',url:'https://registry.npmjs.org/npm/-/npm-11.16.0.tgz',sha512:'A74XL8OxmcegZDMWPkWb5bEQppg8HdYwW3rBD2sPoS4UQHVajfaxBkqyzLeJ3wR0kZ+5xoTjItxXaF7eIXUsyw=='}
 const archive=join(cache,npm.file)
 await get(npm,archive)
 await stage(async dir=>{
  run(sys('tar'),['-xf',archive,'-C',dir])
  for(const f of ['package.json','package-lock.json'])await copyFile(join(folder,f),join(dir,f),1)
  run(join(rt,'node.exe'),[join(dir,'package','bin','npm-cli.js'),'ci','--ignore-scripts','--no-audit','--no-fund','--fetch-retries=4','--prefer-offline'],dir)
  const fresh=join(dir,'node_modules')
  await check(fresh)
  if(await realpath(fresh)!==fresh||existsSync(modules))throw Error('安装目录已变动，请重试。')
  await rename(fresh,modules)
 })
 // Reuse the pinned npm client for the separate coach dependency tree.
}
async function coach(){
 if(!windows||process.arch!=='x64')throw Error('离线检索运行库面向 Windows x64。')
 const folder=join(rt,'coach'),local=join(folder,'.local')
 const inputs=join(cache,'inputs'),wheels=join(cache,'wheels')
 const spec=JSON.parse(await readFile(join(folder,'assets.json'),'utf8'))
 const lock=join(folder,'requirements.lock')
 const revision=await hash(lock)
 await packages(folder)
 await mkdir(local,{recursive:true})
 if(await realpath(local)!==local)throw Error('检索运行库路径异常。')
 const python=join(local,'python')
 if(!existsSync(python)){
  console.log('准备独立 Python 和 CPU 版 PyTorch，不修改系统 Python。')
  const archive=join(inputs,spec.python.file)
  await get(spec.python,archive)
  await stage(async dir=>{
   run(sys('tar'),['-xf',archive,'-C',dir,'tools'])
   const tools=join(dir,'tools'),exe=join(tools,'python.exe')
   const pip=['-I','-B','-m','pip','--isolated','--disable-pip-version-check']
   const locked=['--only-binary=:all:','--require-hashes','-r',lock,'--progress-bar','off']
   const call=args=>execFileSync(exe,[...pip,...args],{cwd:dir,windowsHide:true,stdio:'inherit',
    env:{...process.env,PIP_CONFIG_FILE:'nul',TMP:dir,TEMP:dir}})
   await mkdir(wheels,{recursive:true})
   const missing=new Set(Array.from((await readFile(lock,'utf8')).matchAll(/--hash=sha256:([a-f0-9]{64})/g),m=>m[1]))
   for(const w of await readdir(wheels))if(w.endsWith('.whl'))missing.delete(await hash(join(wheels,w)))
   if(missing.size)call(['download','--no-deps','--timeout','120','--retries','4','--index-url','https://pypi.org/simple',
    '--no-cache-dir','--dest',wheels,...locked])
   call(['install','--no-warn-script-location','--no-compile','--no-index','--no-cache-dir','--find-links',wheels,...locked])
   call(['check'])
   await copyFile(lock,join(tools,'requirements.lock'),1)
   await rename(tools,python)
  })
 }
 if(await hash(join(python,'requirements.lock'))!==revision)throw Error('检索运行库版本不符，请移走 runtime/coach/.local/python 后重试。')
 const origin='https://huggingface.co/'+spec.encoder+'/resolve/'+spec.revision+'/'
 for(const entry of spec.weights){
  const target=join(local,'bge',entry.file)
  if(await complete(target,entry))continue
  const source=join(inputs,entry.file)
  await get({...entry,url:origin+entry.file},source)
  await mkdir(dirname(target),{recursive:true})
  await publish(source,target)
 }
 console.log('本机测试中文检索和工作流。')
 run(join(rt,'node.exe'),[join(folder,'check.mjs')])
}
const wheels=[
 {file:'nvidia_cuda_runtime_cu12-12.9.79-py3-none-win_amd64.whl',url:'https://files.pythonhosted.org/packages/59/df/e7c3a360be4f7b93cee39271b792669baeb3846c58a4df6dfcf187a7ffab/nvidia_cuda_runtime_cu12-12.9.79-py3-none-win_amd64.whl',
  bytes:3591604,sha256:'8e018af8fa02363876860388bd10ccb89eb9ab8fb0aa749aaf58430a9f7c4891',
  files:[['nvidia/cuda_runtime/bin/cudart64_12.dll','cudart64_12.dll','760c38928bbe5759f7b31ed6692599eb7ec83cedd5702e84c2b72028a89837e1'],
         ['nvidia_cuda_runtime_cu12-12.9.79.dist-info/licenses/License.txt','LICENSE-cudart','ad6f5853fba0ca0d159d0f58d49ae49830c2f8c93f7a92648b9ce90adb4c6ccd']]},
 {file:'nvidia_cublas_cu12-12.9.2.10-py3-none-win_amd64.whl',url:'https://files.pythonhosted.org/packages/20/e2/fc9a0e985249d873150276d5afb02e39a66817fedbf1a385724393e505ed/nvidia_cublas_cu12-12.9.2.10-py3-none-win_amd64.whl',
  bytes:553162896,sha256:'623f43027d40d44ceadf0043f002bd25cf353e8f13ce90b9a87057019f560661',
  files:[['nvidia/cublas/bin/cublas64_12.dll','cublas64_12.dll','52ce5ba0ec5327d39be6021f0f9362d2ed4d64d7206f9b5afc06398d827b8e82'],
         ['nvidia/cublas/bin/cublasLt64_12.dll','cublasLt64_12.dll','71705a7cf0923f4ab034d0d2620bbfc989ff669ac3d79f868b7a7c597ca559c5'],
         ['nvidia_cublas_cu12-12.9.2.10.dist-info/licenses/License.txt','LICENSE-cublas','ad6f5853fba0ca0d159d0f58d49ae49830c2f8c93f7a92648b9ce90adb4c6ccd']]}
]
async function cuda(){
 const out=join(rt,'cuda')
 await mkdir(out,{recursive:true})
 for(const wheel of wheels){
  const files=[]
  for(const f of wheel.files)if(!await complete(join(out,f[1]),{sha256:f[2]}))files.push(f)
  if(!files.length)continue
  const archive=join(cache,wheel.file)
  await get(wheel,archive)
  await stage(async dir=>{
   run(sys('tar'),['-xf',archive,'-C',dir,...files.map(f=>f[0])])
   for(const [src,name,sha256] of files){
    const file=join(dir,src)
    if(!await verify(file,{sha256}))throw Error('CUDA 文件校验失败 '+name)
    await publish(file,join(out,name))
   }
  })
  await unlink(archive)
 }
}
async function desktop(){
 if(!windows||process.arch!=='x64')throw Error('桌面版适用于 Windows x64。其他系统可以使用 --model-only。')
 await asset('node.exe',join(rt,'node.exe'))
 await packages()
 await mkdir(join(rt,'.cuda-cache'),{recursive:true})
 if(!flags['no-cuda']&&(flags.cuda||existsSync(sys('nvidia-smi')))){
  try{await cuda()}catch(error){
   if(flags.cuda)throw error
   console.warn('CUDA 组件未就绪，将使用 Vulkan 或 CPU。可重试 setup.cmd --cuda。',error.message)
  }
 }
 await asset('PCB-Model.exe',join(root,'启动PCB小模型.exe'))
}
async function checkDesktop(){
 console.log('正在本机试运行，不会打开 EDA。首次初始化 CUDA 可能需要几分钟。')
 const {loadModel}=await import('./runtime/infer.mjs')
 const {buildInput}=await import('./runtime/advice.mjs')
 const engine=await loadModel({cpu:flags['no-cuda']})
 try{
  const {row}=buildInput({q:'只看这段走线的线宽能判断阻抗吗？'})
  const answer=await engine.answer(row,{limit:4,temperature:0})
  if(!answer.tokens)throw Error('本地模型试运行未生成内容。')
  console.log('本机试运行通过 · '+engine.device)
 }finally{await engine.dispose()}
}
async function setup(){
 if(flags.cuda&&flags['no-cuda']||['runtime-only','model-only','coach-only'].filter(k=>flags[k]).length>1||
   flags['coach-only']&&(flags.basic||flags.training))throw Error('安装选项有冲突。')
 await mkdir(cache,{recursive:true})
 if((await realpath(cache))!==join(await realpath(root),'.setup'))throw Error('安装缓存路径异常。')
 if(flags['coach-only']){
  await coach()
  console.log('离线检索组件已就绪。请退出并重新启动托盘程序。')
  return
 }
 if(!flags['model-only'])await desktop()
 if(!flags['runtime-only'])await model()
 if(flags.training){
  const work=join(root,'train','.work')
  await asset('PCB-Qwen3-4B-LoRA.safetensors',join(work,'focus','epoch-1.safetensors'))
  await asset('tokenizer.json',join(work,'tokenizer.json'))
 }
 if(!flags['model-only']&&!flags.basic)await coach()
 if(!flags['model-only']&&!flags['runtime-only'])await checkDesktop()
 if(flags['model-only'])console.log('模型已就绪。',join(root,'model',mf.file))
 else if(flags['runtime-only'])console.log('桌面运行库已就绪。')
 else console.log('已安装。双击“启动PCB小模型.exe”，在嘉立创EDA专业版选中走线后按 Ctrl + Alt + J。')
}
setup().catch(e=>{console.error(e.message);process.exitCode=1})
