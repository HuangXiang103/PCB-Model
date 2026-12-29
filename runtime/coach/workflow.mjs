import './offline.mjs'
import {Annotation,END,START,StateGraph} from '@langchain/langgraph'
import {RunnableLambda} from '@langchain/core/runnables'
import {arithmetic,buildInput,checkDraft,finish,retryInput} from '../advice.mjs'
import {openTools} from './tools.mjs'
import {requiresNote} from '../ground.mjs'
import {attribution,noteQuery,PcbRetriever,prepareContext,retrievalQuery,selectEvidence} from './retrieval.mjs'

// No checkpointer, remote model provider or tool execution based on generated text.
const State=Annotation.Root({
 request:Annotation(),input:Annotation(),direct:Annotation(),selected:Annotation(),stats:Annotation(),
 status:Annotation(),response:Annotation(),draft:Annotation(),attempts:Annotation(),result:Annotation(),
 path:Annotation({reducer:(previous,next)=>previous.concat(next),default:()=>[]})
})
const step=(name,fn)=>async(s,config)=>{
 config.signal?.throwIfAborted()
 return {...await fn(s,config),path:[name]}
}

function compile(tools,getModel,strict,includePrivate){
 const qwen=RunnableLambda.from(async({row,attempt},config)=>{
  const model=await getModel()
  config.signal?.throwIfAborted()
  const sampling=attempt?{temperature:.37,seed:108,limit:175}:{temperature:0}
  return model.answer(row,{...sampling,signal:config.signal})
 }).withConfig({runName:'LocalPCBQwen3'})
 const graph=new StateGraph(State)
  .addNode('prepare',step('prepare',({request})=>{
   const input=buildInput(request)
   return {input,direct:requiresNote(input.row.q)?null:arithmetic(input),attempts:0}
  }))
  .addNode('calculate',step('calculate',({direct})=>({result:direct,status:'calculated'})))
  .addNode('retrieve',step('retrieve',async({input},config)=>{
   try{
    const local=requiresNote(input.row.q)
    if(local&&!includePrivate)return {selected:[],status:'private-disabled'}
    const retriever=new PcbRetriever(tools,config.signal,local)
    const docs=await retriever.invoke(retrievalQuery(input),config)
    const selected=selectEvidence(input,docs)
    return {selected,status:selected.length?'grounded':local?'missing-note':'miss',stats:retriever.stats}
   }catch(err){
    if(strict||config.signal?.aborted)throw err
    return {selected:[],status:'unavailable'}
   }
  }))
  .addNode('ground',step('ground',async({request,selected},config)=>({
   input:await prepareContext.invoke({request,selected},config)
  })))
  .addNode('clarify',step('clarify',({input,status})=>({
   result:{question:input.row.q,issue:'缺少依据',text:status==='private-disabled'?'本次提问禁用了个人资料检索。':requiresNote(input.row.q)?
    '未找到足够相关的个人资料。请检查 runtime/coach/private 里的文本，或在问题中写出项目名和关键术语。':
    '请说明要检查的 PCB 信号和你在板上看到的现象。'}
  })))
  .addNode('generate',step('generate',async({input,draft,attempts},config)=>{
   const row=attempts?retryInput(input.row,draft.issue):input.row
   return {response:await qwen.invoke({row,attempt:attempts},config),attempts:attempts+1}
  }))
  .addNode('verify',step('verify',({response,input})=>({draft:checkDraft(response,input.row)})))
  .addNode('finish',step('finish',({input,draft})=>({result:finish(input,draft)})))
  .addEdge(START,'prepare')
  .addConditionalEdges('prepare',s=>s.direct?'calculate':'retrieve',['calculate','retrieve'])
  .addEdge('calculate',END)
  .addConditionalEdges('retrieve',s=>{
   if(s.selected.length)return 'ground'
   const {row,math}=s.input
   if(requiresNote(row.q))return 'clarify'
   if(s.status==='miss'&&!row.subject&&!row.board&&!math)return 'clarify'
   return 'generate'
  },['ground','clarify','generate'])
  .addEdge('clarify',END)
  .addEdge('ground','generate')
  .addEdge('generate','verify')
  .addConditionalEdges('verify',s=>s.draft.issue&&s.attempts<2?'generate':'finish',['generate','finish'])
  .addEdge('finish',END)
 return graph.compile()
}

export async function createCoach({getModel,strict=false,includePrivate=true,folder}={}){
 const tools=await openTools({includePrivate,folder})
 const graph=compile(tools,getModel,strict,includePrivate)
 return {
  warmup:tools.warmup,
  async search(query,signal){
   const local=requiresNote(query)
   if(local&&!includePrivate)throw Error('本次检索禁用了个人资料。')
   if(local&&!noteQuery(query))throw Error('请在 @资料 后面写出要搜索的内容。')
   return tools.invoke('pcb_search',{query:noteQuery(query),limit:5,...(local?{privateOnly:true}:{})},signal)
  },
  async ask({signal,...request}){
   signal?.throwIfAborted()
   const state=await graph.invoke({request},{signal,recursionLimit:14,callbacks:[]})
   const {selected=[],result,stats,path,status,attempts}=state
   const sources=selected.map(d=>({id:d.id,title:d.metadata.title,source:d.metadata.source,score:d.metadata.score}))
   const note=['calculated','private-disabled'].includes(status)?'':attribution(selected,status,stats?.skipped)
   return {...result,attribution:note,sources,workflow:{path,status,attempts,stats}}
  },
  close:()=>tools.close()
 }
}
