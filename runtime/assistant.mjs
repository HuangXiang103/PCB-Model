// The enhanced route is selected locally at startup. Never download or install from a question.
import {existsSync} from 'node:fs'
import {explain} from './advice.mjs'
import {requiresNote} from './ground.mjs'

const present=file=>existsSync(new URL('./coach/'+file,import.meta.url))
export async function openAdvisor(getModel,{mode=process.env.PCB_MODE||'auto',includePrivate=true,folder}={}){
 if(!['auto','rag','basic'].includes(mode))throw Error('PCB_MODE 支持 auto、rag 或 basic。')
 const strict=mode==='rag'
 const installed=present('.local/python/python.exe')&&present('.local/bge/model.safetensors')&&present('node_modules/langchain/package.json')
 if(strict&&!installed)throw Error('尚未安装本地检索组件。请在项目目录运行 setup.cmd --coach-only。')
 let damaged=false
 if(mode!=='basic'&&installed){
  try{
   const {createCoach}=await import('./coach/workflow.mjs')
   const coach=await createCoach({getModel,includePrivate,folder,strict})
   return {...coach,mode:'rag'}
  }catch(error){
   if(strict)throw error
   damaged=true
  }
 }
 const warn=mode==='auto'&&(damaged||present('.local'))
 return {
  mode:'basic',
  async ask(request){
   if(requiresNote(request.q))return {text:'基础模式不能查询个人资料。请安装并启用离线检索组件。',issue:'未启用本地检索'}
   const res=await explain(await getModel(),request)
   if(warn)res.attribution='检索组件未就绪，已使用基础问答。请运行 setup.cmd --coach-only。'
   return res
  },
  async close(){}
 }
}
