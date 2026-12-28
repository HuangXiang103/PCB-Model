import {prompt,WEIGHTS} from '../runtime/infer.mjs'
import {getLlama,LlamaLogLevel} from '../runtime/node_modules/node-llama-cpp/dist/index.js'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {readFileSync} from 'node:fs'
const [name='model',split='valid']=process.argv.slice(2)
const path=name==='model'?WEIGHTS:name==='base'?resolve('../pcb-coach/走线课/resources/models/Qwen3-4B-Q4_K_M.gguf'):resolve('train/.work/'+name+'.gguf')
const rows=JSON.parse(readFileSync('train/.work/tokens-'+split+'.json','utf8'))
const e=await getLlama({gpu:'cuda',build:'never',skipDownload:true,progressLogs:false,logLevel:LlamaLogLevel.error})
try{
 const m=await e.loadModel({modelPath:path,gpuLayers:'auto'})
 for(const {row,text,ids,answer} of rows){
  assert.equal(prompt(row),text)
  const real=m.tokenize(text,true)
  if(real.join()!==ids.join()){
   console.log('prompt mismatch',real.length,ids.length)
   const i=ids.findIndex((t,j)=>real[j]!==t)
   console.log('at',i,m.detokenize(real.slice(i,i+5)),m.detokenize(ids.slice(i,i+5)),real.slice(i,i+5),ids.slice(i,i+5))
  }
  assert.deepEqual(real,ids)
  assert.deepEqual(m.tokenize(row.a+'<|im_end|>',true),answer)
 }
 console.log('matched training IDs for all',rows.length,'prompts and answers')
 const ctx=await m.createContext({contextSize:1024,batchSize:128,sequences:1})
 const seq=ctx.getSequence()
 let n=0,loss=0,top=0
 for(const {ids,answer} of rows){
  await seq.clearHistory()
  const input=ids.slice(0,-1)
  for(const [idx,expected] of answer.entries()){
   input.push([idx===0?ids.at(-1):answer[idx-1],{generateNext:{totalLogitWeight:true,logits:{filter:{tokens:[expected],includeMax:true,includeTop:2}},options:{temperature:1,topK:0,minP:0,topP:1}}}])
  }
  const all=await seq.controlledEvaluate(input)
  for(const [idx,expected] of answer.entries()){
   const {logits,totalLogitWeight}=all[ids.length-1+idx].next
   const max=Math.max(...logits.values())
   assert.ok(logits.size>=2&&logits.size<=3)
   const target=logits.get(expected)
   const err=max-target+Math.log(totalLogitWeight)
   assert.ok(Number.isFinite(err)&&err>=0)
   loss+=err
   n++
   top+=+(target===max)
  }
 }
 console.log('llama.cpp',name,split,'NLL',loss/n,'top1',top/n,'n',n)
}finally{await e.dispose()}
