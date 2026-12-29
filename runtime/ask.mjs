// Direct offline interface. Use --search to inspect evidence without loading Qwen.
import {loadModel,PROFILE} from './infer.mjs'
import {compose} from './advice.mjs'
import {openAdvisor} from './assistant.mjs'
import {sessions,readSelection} from './eda.mjs'
import {summarize} from './board.mjs'
import {createInterface} from 'node:readline/promises'
const argv=process.argv.slice(2)
const switches=['--raw','--cpu','--selected','--search','--rag','--trace','--basic','--no-private']
const query=argv.filter(x=>!switches.includes(x)).join(' ').trim()
const editor=argv.includes('--selected')
const raw=argv.includes('--raw'),search=argv.includes('--search')
const mode=search||argv.includes('--rag')?'rag':argv.includes('--basic')?'basic':undefined
let e,coach,io,last='',history=[]
async function engine(){
 if(!e)e=await loadModel({cpu:argv.includes('--cpu')})
 return e
}
async function ask(q){
 if(search){
  const {hits,stats}=await coach.search(q)
  console.log('本地候选资料 · 分数仅用于排序 · '+stats.total+' 段 · 跳过 '+stats.skipped+' 个文件')
  if(!hits.length)console.log('没有可用的候选段落。')
  for(const h of hits)console.log('\n'+h.score.toFixed(3)+'  '+h.title+' · '+h.source+'\n'+h.text)
  return
 }
 let m,id
 if(editor){
  const rows=await sessions()
  if(rows.length!==1)throw Error('命令行连接需要一个已打开的 EDA 窗口。多个窗口请使用托盘快捷键。')
  id=rows[0].id
  m=summarize(await readSelection(id))
  if(m.mark!==last)history=[]
  last=m.mark
 }
 const item=raw?await (await engine()).answer({q,board:m?.board||'',history}):await coach.ask({q,m,history})
 if(editor&&summarize(await readSelection(id,m)).mark!==m.mark)throw Error('选区或走线已改变，请重新问。')
 console.log(compose(m,item))
 if(argv.includes('--trace'))console.error(JSON.stringify({mode:raw?'raw':coach.mode,...item.workflow},null,2))
 if(!item.issue)history=[...history,[q,item.text]].slice(-2)
}
try{
 if((raw&&mode)||(mode==='rag'&&argv.includes('--basic'))||(search&&editor))throw Error('参数冲突。请单独使用 --raw、--basic 或 --rag，--search 不读取选区。')
 if(!raw)coach=await openAdvisor(engine,{mode,includePrivate:!argv.includes('--no-private')})
 if(query)await ask(query)
 else if(!process.stdin.isTTY){await ask(PROFILE.default)}
 else{
  io=createInterface({input:process.stdin,output:process.stdout})
  console.log('PCB 小模型  ·  本机推理    /重置  清空对话    /退出  结束')
  while(true){
   const line=(await io.question('\n你  ')).trim()
   if(['/退出','/exit'].includes(line))break
   if(['/重置','/reset'].includes(line)){history=[];continue}
   if(!line&&!editor)continue
   try{await ask(line||PROFILE.default)}catch(err){console.error(err.message)}
  }
 }
}catch(err){console.error(err.message);process.exitCode=1}
finally{io?.close();await coach?.close();await e?.dispose()}
