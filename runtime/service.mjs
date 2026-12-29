// Local process lifetime is bound to the tray process, no listener or on-disk conversations.
import {createInterface} from 'node:readline'
import {loadModel,PROFILE} from './infer.mjs'
import {readSelection,sessions,question,notice,present} from './eda.mjs'
import {summarize} from './board.mjs'
import {compose} from './advice.mjs'
import {openAdvisor} from './assistant.mjs'
const input=createInterface({input:process.stdin,terminal:false})
const send=(event,data={})=>{if(!process.stdout.destroyed)process.stdout.write(JSON.stringify({event,...data})+'\n')}
let initialized=null, model=null, active=null, closed=false, last=null, clearTimer, idleTimer, advisor=null
function getAdvisor(){
 advisor??=openAdvisor(engine).catch(err=>{advisor=null;throw err})
 return advisor
}
function releaseAdvisor(){
 const old=advisor
 advisor=null
 return old?.then(a=>a.close()).catch(()=>{})
}
function unload(){
 if(active)return
 releaseAdvisor()
 if(!model)return
 const previous=model
 model=null
 initialized=null
 previous.dispose().catch(()=>{})
}
function arm(){
 clearTimeout(idleTimer)
 idleTimer=setTimeout(unload,12*60*1000)
}
async function engine(){
 if(model)return model
 if(!initialized)initialized=loadModel().then(async e=>{
   model=e
   send('ready',{device:e.device})
   arm()
   return e
 }).catch(e=>{initialized=null;throw e})
 return initialized
}
const stop=()=>{
 if(closed)return
 closed=true
 active?.abort()
 clearTimeout(idleTimer)
 clearTimeout(clearTimer)
 last=null
 setTimeout(()=>process.exit(0),1800)
 Promise.allSettled([releaseAdvisor(),model?.dispose()]).finally(()=>process.exit(0))
}
input.on('close',stop)
process.on('SIGTERM',stop)
process.stdout.on('error',stop)
const memo=(key,pair)=>{
 const old=last?.key===key?last.rows:[]
 last={key,rows:[...old,pair].slice(-2)}
 clearTimeout(clearTimer)
 clearTimer=setTimeout(()=>{last=null},10*60*1000)
}
async function query(id,signal){
 send('phase',{message:'请在 EDA 中输入问题'})
 signal.throwIfAborted()
 const request=await question(id)
 if(!request||signal.aborted)return
 if(request.q.trim()==='/重置'){last=null;await notice(id,'已清空本次对话。');return}
 const m=summarize(await readSelection(id,request))
 signal.throwIfAborted()
 const history=last?.key===m.mark?last.rows:[]
 if(!history.length)last=null
 const coach=await getAdvisor()
 send('phase',{message:coach.mode==='rag'?'本地检索与推理中':'本机推理中'})
 signal.throwIfAborted()
 const res=await coach.ask({q:request.q,m,history,signal})
 signal.throwIfAborted()
 const check=summarize(await readSelection(id,request))
 signal.throwIfAborted()
 if(check.mark!==m.mark)throw Error('提问后板上走线有变化，请重新选中后提问。')
 await present(id,request,compose(m,res))
 if(!signal.aborted&&!res.issue)memo(m.mark,[res.question,res.text])
}
async function dispatch(action){
 if(action.op==='quit')return stop()
 if(action.op==='reset'){last=null;send('message',{message:'已清空对话。'});return}
 if(action.op==='cancel'){active?.abort();active=null;arm();send('idle');return}
 if(active){send('busy');return}
 const ctrl=active=new AbortController()
 let id
 clearTimeout(idleTimer)
 try{
  const entries=await sessions()
  if(!entries.length)throw Error('请打开嘉立创EDA专业版的 PCB 页面，选中一段走线。')
  const exact=entries.filter(s=>s.id===action.id)
  const focused=entries.filter(s=>s.title&&action.title&&(s.title===action.title||action.title.includes(s.title)&&s.title.length>=8))
  if(action.id&&!exact.length)throw Error('该窗口已关闭，请重新选择。')
  const w=exact[0]||(entries.length===1?entries[0]:focused.length===1?focused[0]:null)
  if(!w){send('choose',{entries});return}
  id=w.id
  ctrl.signal.throwIfAborted()
  await query(id,ctrl.signal)
 }catch(e){
  if(ctrl.signal.aborted)return
  const msg=e?.message||'请重试。'
  if(id&&e.reason)await notice(id,msg).catch(()=>send('message',{message:msg}))
  else send('message',{message:msg})
 }finally{
  if(active===ctrl){active=null;send('idle');arm()}
 }
}
input.on('line',line=>{
 try{const a=JSON.parse(line);if(['ask','cancel','reset','quit'].includes(a.op))dispatch(a).catch(()=>send('idle'))}catch{}
})
send('started')
getAdvisor().then(a=>a.warmup?.()).catch(()=>{
 if(!closed&&advisor)send('message',{message:'检索预热未完成，提问时会重新尝试。'})
})
engine().catch(()=>send('message',{message:'模型加载失败，请确认模型和运行库完整。'}))
