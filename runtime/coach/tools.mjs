import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js'
import {z} from 'zod'
import {localIndex} from './search.mjs'
import {compute} from '../calculations.mjs'
import {summarize} from '../board.mjs'
import {sessions,readSelection} from '../eda.mjs'

const identity={name:'pcb-offline-coach',version:'2.1.0'}
const question=z.string().trim().min(1).max(640)
const annotations={readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}
function result(value){
 return {structuredContent:value,content:[{type:'text',text:JSON.stringify(value)}]}
}

export function createTools({allowEda=false,includePrivate=false,folder}={}){
 const index=localIndex({includePrivate,folder})
 const server=new McpServer(identity)
 server.registerTool('pcb_search',{
  description:'在本机按中文语义和关键词检索 PCB 参考段落，返回出处、原文和排序分数。分数不是置信度。',
  inputSchema:z.strictObject({query:question,limit:z.number().int().min(1).max(8).optional(),
   ...(includePrivate?{privateOnly:z.boolean().optional()}:{})}),annotations
 },async({query,limit,privateOnly},extra)=>result(await index.search(query,limit,extra.signal,privateOnly)))
 server.registerTool('pcb_calculate',{
  description:'对明确给出的走线单位、传播速度和长度、源端阻抗进行本机核算。条件不足时不猜测。',
  inputSchema:z.strictObject({question}),annotations
 },async({question})=>{
  const answer=compute(question)
  return result({calculated:Boolean(answer),answer:answer||'无法核算，请给出完整的数值、单位和适用条件。'})
 })
 if(allowEda)server.registerTool('pcb_selection',{
  description:'只读获取唯一打开的嘉立创EDA专业版 PCB 窗口当前所选单网走线的摘要。不保存或改动工程。',
  inputSchema:z.strictObject({}),annotations
 },async()=>{
  const windows=await sessions()
  if(windows.length!==1)throw Error('请只打开一个嘉立创EDA专业版工程窗口。')
  const id=windows[0].id
  const m=summarize(await readSelection(id))
  const after=summarize(await readSelection(id,m))
  if(after.mark!==m.mark)throw Error('选区已改变，请重试。')
  return result({summary:m.strip,context:m.more,selectedMM:m.selected,netMM:m.total,
   widthsMil:m.widths,viaCount:m.via,segments:m.qty})
 })
 return {server,warmup:()=>index.warmup(),dispose:()=>index.close()}
}

// Both clients use the exact same tool definitions. The embedded client needs no port or second Node process.
export async function openTools(options={}){
 const {server,warmup,dispose}=createTools(options)
 const client=new Client({name:'pcb-desktop',version:identity.version})
 const [left,right]=InMemoryTransport.createLinkedPair()
 try{
  await server.connect(right)
  await client.connect(left)
 }catch(error){dispose();await server.close();throw error}
 return {
  warmup,
  async invoke(name,args,signal){
   signal?.throwIfAborted()
   const res=await client.callTool({name,arguments:args},undefined,{signal,timeout:100000})
   if(res.isError||!res.structuredContent)throw Error(res.content?.[0]?.text||'本机 MCP 调用失败。')
   return res.structuredContent
  },
  async close(){dispose();await client.close();await server.close()}
 }
}
