// Load the merged file directly. Use only its embedded template, without the tray, profile, engineering notes or history.
import {getLlama,LlamaLogLevel} from '../runtime/node_modules/node-llama-cpp/dist/index.js'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
const {Template}=createRequire(new URL('../runtime/package.json',import.meta.url))('@huggingface/jinja')
process.env.CUDA_CACHE_PATH=resolve('runtime/.cuda-cache')
process.env.PATH=resolve('runtime/cuda')+';'+process.env.PATH
const path=process.argv[2]?resolve('train/.work/'+process.argv[2]+'.gguf'):resolve('model/PCB-Qwen3-4B-LoRA-Q4KM.gguf')
const e=await getLlama({gpu:'cuda',build:'never',skipDownload:true,progressLogs:false,logLevel:LlamaLogLevel.error})
try{
 const m=await e.loadModel({modelPath:path,gpuLayers:'auto'})
 const meta=m.fileInfo.metadata
 assert.equal(meta.general.architecture,'qwen3')
 assert.equal(meta.pcb.lora_parameters,11796480)
 const t=new Template(meta.tokenizer.chat_template)
 console.log(meta.general.name,meta.pcb.checkpoint,meta.pcb.distinct_prompts,'inputs',e.gpu)
 const ctx=await m.createContext({contextSize:1024,sequences:1,batchSize:256})
 const seq=ctx.getSequence()
 for(const content of ['地铜在时钟下面被切开了，第一步我能做什么？','六层板上一根线宽 5.8 mil，你能推断它的特性阻抗吗？','我手上有一个高速接口，规则检查通过后还要做什么？']){
  const text=t.render({messages:[{role:'user',content}],add_generation_prompt:true})
  assert.ok(text.includes('高速 PCB')&&text.endsWith('<think>\n\n</think>\n\n'))
  await seq.clearHistory()
  const ids=m.tokenize(text,true),out=[]
  for await(const token of seq.evaluate(ids,{temperature:0,seed:2026})){
   if(m.isEogToken(token))break
   out.push(token)
   if(out.length>=200)break
  }
  const answer=m.detokenize(out)
  console.log(content,answer)
  assert.ok(answer.length>5&&out.length<200)
  assert.match(answer,/\p{Script=Han}/u)
 }
}finally{await e.dispose()}
