// Direct offline interface. node ask.mjs [--raw] [--cpu] [--selected] 问题
import {loadModel,PROFILE} from './infer.mjs'
import {explain,compose} from './advice.mjs'
import {sessions,readSelection} from './eda.mjs'
import {summarize} from './board.mjs'
import {createInterface} from 'node:readline/promises'
const argv=process.argv.slice(2)
const query=argv.filter(x=>!['--raw','--cpu','--selected'].includes(x)).join(' ').trim()
const editor=argv.includes('--selected')
let e,io,last='',history=[]
async function ask(q){
 let m,id
 if(editor){
  const rows=await sessions()
  if(rows.length!==1)throw Error('命令行连接需要一个已打开的 EDA 窗口。多个窗口请使用托盘快捷键。')
  id=rows[0].id
  m=summarize(await readSelection(id))
  if(m.mark!==last)history=[]
  last=m.mark
 }
 if(!e)e=await loadModel({cpu:argv.includes('--cpu')})
 const item=argv.includes('--raw')?await e.answer({q,board:m?.board||'',history}):await explain(e,{q,m,history})
 if(editor&&summarize(await readSelection(id,m)).mark!==m.mark)throw Error('选区或走线已改变，请重新问。')
 console.log(compose(m,item))
 if(!item.issue)history=[...history,[q,item.text]].slice(-2)
}
try{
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
finally{io?.close();await e?.dispose()}
