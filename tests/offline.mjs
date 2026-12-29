// Disable network entry points in this one test process. No OS or user settings are changed.
import net from 'node:net'
import tls from 'node:tls'
import dns from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import http2 from 'node:http2'
import dgram from 'node:dgram'
import {syncBuiltinESMExports} from 'node:module'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
let attempts=0
function block(){attempts++;throw Error('external network access during offline test')}
globalThis.fetch=block
net.connect=block
net.createConnection=block
net.Socket.prototype.connect=block
net.Server.prototype.listen=block
http.request=http.get=https.request=https.get=block
http2.connect=block
dgram.createSocket=block
tls.connect=block
dns.lookup=block
dns.resolve=block
dns.promises.lookup=dns.promises.resolve=block
syncBuiltinESMExports()
// Even a shell configured for LangSmith tracing must not export these questions.
process.env.LANGSMITH_TRACING='true'
process.env.LANGCHAIN_TRACING_V2='true'
const {loadModel,WEIGHTS}=await import('../runtime/infer.mjs')
const {compose}=await import('../runtime/advice.mjs')
const {openAdvisor}=await import('../runtime/assistant.mjs')
const {summarize}=await import('../runtime/board.mjs')
const m=summarize({key:'offline/1',pick:'e5',net:'VCC_IN',ids:['e5'],layers:2,layerNames:[[1,'top'],[2,'bot']],
 lines:[['VCC_IN',1,690.1575,-1839.3702,690.1575,-1074.0158,25,'e5'],['VCC_IN',1,0,0,(51.355/.0254-765.3544),0,25,'b']],arcs:[],vias:[]})
const arg=process.argv.slice(2).find(x=>!x.startsWith('--'))
const path=arg?resolve('train/.work/'+arg+'.gguf'):WEIGHTS
const tic=performance.now()
const engine=await loadModel({path,cpu:process.argv.includes('--cpu')})
const rag=process.argv.includes('--rag')
let app
console.log('loaded offline',engine.device,Math.round(performance.now()-tic),'ms')
try{
 app=await openAdvisor(()=>engine,{mode:rag?'rag':'basic',includePrivate:false})
 const history=[]
 for(const q of ['这段电源线能承载 2 A 吗？还要查哪些条件？','那这个线宽换成毫米是多少？']){
  const t=performance.now()
  const out=await app.ask({q,m,history})
  const text=compose(m,{...out,attribution:''})
  if(rag&&history.length===0){
   assert.equal(out.sources[0].id,'current')
   assert.equal(out.workflow.stats.denied,0)
   assert.equal(out.workflow.status,'grounded')
   assert.equal(out.issue,'')
   console.log(out.workflow.path.join(' -> '),out.workflow.stats)
  }
  if(rag&&history.length)assert.equal(out.workflow.status,'calculated')
  console.log(Math.round(performance.now()-t),'ms',text)
  assert.match(text,/19\.44 mm/)
  assert.match(text,/51\.355 mm/)
  if(history.length)assert.match(text,/0\.635 mm/)
  else assert.match(text,/铜厚|温升|散热|载流/)
  history.push([q,out.text])
 }
 assert.equal(attempts,0)
 console.log('network access attempted',attempts)
}finally{await app?.close();await engine.dispose()}
