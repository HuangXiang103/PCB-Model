import {loadModel,WEIGHTS} from '../runtime/infer.mjs'
import {readFileSync,writeFileSync,appendFileSync} from 'node:fs'
import {resolve} from 'node:path'
const [source='model',set='valid',label=source]=process.argv.slice(2)
const dir='train/.work/'
const all=JSON.parse(readFileSync(dir+set+'.json','utf8'))
const path=source==='base'?resolve('../pcb-coach/走线课/resources/models/Qwen3-4B-Q4_K_M.gguf'):source==='model'?WEIGHTS:resolve(dir+source+'.gguf')
const t0=Date.now()
const m=await loadModel({path})
console.log(m.device,m.layers,'load',Date.now()-t0)
const dest=dir+set+'-'+label+'.jsonl'
writeFileSync(dest,'')
try{
 for(const [i,item] of all.entries()){
  const t=Date.now()
  const r=await m.answer(item)
  const entry={i,q:item.q,...r,ms:Date.now()-t}
  appendFileSync(dest,JSON.stringify(entry)+'\n')
  console.log(i,entry.ms,r.text)
 }
}finally{await m.dispose()}
