// Prove the released Qwen can use a new note, update it, then abstain when the note is removed.
import {mkdir,mkdtemp,writeFile,unlink,rmdir} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import assert from 'node:assert/strict'
import {openAdvisor} from '../runtime/assistant.mjs'
import {loadModel} from '../runtime/infer.mjs'

await mkdir('.setup',{recursive:true})
const folder=await mkdtemp(resolve('.setup','rag-check-'))
const note=join(folder,'示例记录.md')
const question='按照星桥甲版的联调记录，第一次测量应先确认哪个开关？'
let engine,app
try{
 engine=await loadModel({cpu:process.argv.includes('--cpu')})
 app=await openAdvisor(()=>engine,{mode:'rag',folder})
 let history=[]
 for(const [part,other] of [['青竹','赤松'],['赤松','青竹']]){
  await writeFile(note,'# 星桥甲版联调记录\n\n星桥甲版第一次测量应先确认'+part+'开关已经断开，然后接入示波器探头。')
  const q=history.length?'@资料 星桥甲版第一次测量应先确认哪个开关？':question
  const r=await app.ask({q,history})
  assert.equal(r.workflow.status,'grounded')
  assert.equal(r.sources.length,1)
  assert.equal(r.sources[0].source,'示例记录.md L3')
  assert.ok(r.text.includes(part)&&!r.text.includes(other),r.text)
  assert.equal(r.issue,'')
  console.log(engine.device,part,r.text,r.sources[0].source)
  history=[[question,r.text]]
 }
 await unlink(note)
 const none=await app.ask({q:question,history})
 assert.equal(none.workflow.status,'missing-note')
 assert.equal(none.workflow.attempts,0)
 assert.deepEqual(none.sources,[])
 assert.doesNotMatch(none.text,/青竹|赤松/)
 console.log(none.text)
}finally{
 await app?.close()
 await engine?.dispose()
 await unlink(note).catch(e=>{if(e.code!=='ENOENT')throw e})
 await rmdir(folder)
}
