import {fileURLToPath} from 'node:url'
import {getLlama,LlamaLogLevel} from '../runtime/node_modules/node-llama-cpp/dist/index.js';
const engine=await getLlama({gpu:'vulkan',build:'never',skipDownload:true,progressLogs:false,logLevel:LlamaLogLevel.error});
const path=fileURLToPath(new URL('../../pcb-coach/走线课/resources/models/Qwen3-4B-Q4_K_M.gguf',import.meta.url))
const model=await engine.loadModel({modelPath:path,gpuLayers:'auto'})
const ctx=await model.createContext({sequences:1,contextSize:1024,batchSize:128,threads:4})
for(const m of ['<|im_start|>user\n中国的首都是哪座城市？ /no_think<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n',
    '<|im_start|>user\n地层切开会影响顶层时钟线的什么路径？ /no_think<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n',
    '北京是中国的首都，巴黎是法国的首都，东京是日本的']){
  const s=ctx.getSequence()
  const ids=model.tokenize(m,true)
  const g=s.evaluateWithMetadata(ids,{probabilities:true},{topK:0,topP:1,minP:0,temperature:1})
  const {value}=await g.next()
  console.log(ids.length,[...value.probabilities].sort((x,y)=>y[1]-x[1]).slice(0,6).map(([t,p])=>[model.detokenize([t]),t,+p.toFixed(5)]))
  await g.return();s.dispose()
}
await engine.dispose()
