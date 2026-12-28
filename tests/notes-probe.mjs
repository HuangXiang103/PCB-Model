// Check the effect of supplying a complete local engineering reference and filtering irrelevant numerical detail.
import {readFileSync,writeFileSync,appendFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {topic} from '../runtime/ground.mjs'
import {PROFILE,WEIGHTS,loadModel} from '../runtime/infer.mjs'
const [tag='model',field=tag]=process.argv.slice(2)
const ref=new Map(readFileSync('train/workshop.txt','utf8').trim().split(/\r?\n/).slice(1).map(l=>{const [id,note,point,a,b]=l.split('|');return [id,{note,point,a,b}]}))
const rows=readFileSync('train/.work/field-'+field+'.jsonl','utf8').trim().split('\n').map(s=>JSON.parse(s))
const engine=await loadModel({path:tag==='model'?WEIGHTS:resolve('train/.work/'+tag+'.gguf')})
try{
 const out='train/.work/probe-'+tag+'.jsonl'
 writeFileSync(out,'')
 for(const {i,q,board} of rows){
  if([9,11,19].includes(i))continue
  const key=topic({q,board})
  const r=ref.get(key)
  if(!r)continue
  const where=board.match(/选中 (.+?)，([^，]+)，/u)
  const c=where?where[1]+'，'+where[2]+'。':''
  const facts=board.split('。').slice(3).join('。')
  const details=['cross','via','pair','branch','pins','usb','pcie'].includes(key)?facts:''
  const row={q,board:c+details,system:PROFILE.system+'\n核对依据\n'+r.point+r.a+r.b}
  const response=await engine.answer(row,{temperature:0,limit:170})
  appendFileSync(out,JSON.stringify({i,key,text:response.text})+'\n')
  console.log(i,key,response.text.slice(0,13))
 }
}finally{await engine.dispose()}
