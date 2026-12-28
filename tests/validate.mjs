import {readFileSync,writeFileSync,appendFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {loadModel,WEIGHTS} from '../runtime/infer.mjs'
import {explain,compose} from '../runtime/advice.mjs'
import {topic} from '../runtime/ground.mjs'
const [tag='model',label=tag]=process.argv.slice(2)
const dir='train/.work/'
const valid=JSON.parse(readFileSync(dir+'valid.json','utf8'))
const model=await loadModel({path:tag==='model'?WEIGHTS:resolve(dir+tag+'.gguf')})
try{
 for(const raw of process.argv.includes('--app')?[false]:[true,false]){
  const file=dir+'valid-'+(raw?'bare-':'app-')+label+'.jsonl'
  writeFileSync(file,'')
  for(const [i,{q,board,system,history}] of valid.entries()){
   const start=Date.now()
   const result=raw?await model.answer({system,q,board,history}):await explain(model,{q,m:board?{board}:null,history})
   const text=raw?result.text:compose(null,result)
   const row={i,q,topic:topic({q,board,history}),text,issue:result.issue||'',ms:Date.now()-start}
   appendFileSync(file,JSON.stringify(row)+'\n')
   console.log(raw?'raw':'app',i,row.ms,row.issue||row.text.slice(0,20))
  }
 }
}finally{await model.dispose()}
