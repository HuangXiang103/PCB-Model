import assert from 'node:assert/strict'
import {openTools} from './tools.mjs'
import {createCoach} from './workflow.mjs'

const tools=await openTools()
try{
 const {stats,hits}=await tools.invoke('pcb_search',{query:'差分对等长需要补蛇形吗？如何检查偏斜？'})
 assert.equal(stats.dimensions,512)
 assert.equal(stats.denied,0)
 assert.ok(hits.slice(0,3).some(h=>h.id==='pair'),'未找到差分主题')
 const calc=await tools.invoke('pcb_calculate',{question:'25 mil 换成 mm'})
 assert.match(calc.answer,/0\.635 mm/)
 console.log('MCP · PyTorch '+stats.torch+' · 本地知识库 '+stats.total+' 段 · '+stats.dimensions+' 维')
}finally{await tools.close()}

const coach=await createCoach({includePrivate:false,strict:true,getModel:()=>{throw Error('核算无需启动 Qwen。')}})
try{
 const out=await coach.ask({q:'25 mil 换成 mm'})
 assert.deepEqual(out.workflow.path,['prepare','calculate'])
 assert.match(out.text,/0\.635 mm/)
 console.log('LangChain · LangGraph · 核算分支通过')
}finally{await coach.close()}
