// Check the same worker protocol that the Windows tray process uses, without touching any editor.
import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {createInterface} from 'node:readline'
import assert from 'node:assert/strict'
import {once} from 'node:events'
const tic=Date.now()
const worker=spawn(process.execPath,['service.mjs'],{cwd:fileURLToPath(new URL('../runtime/',import.meta.url)),windowsHide:true,stdio:['pipe','pipe','pipe']})
const events=[]
const finished=once(worker,'exit')
const timer=setTimeout(()=>worker.kill(),90000)
const reader=createInterface({input:worker.stdout})
let err=''
worker.stderr.on('data',c=>{err+=c.toString().slice(-500)})
reader.on('line',s=>{
 let r
 try{r=JSON.parse(s)}catch{return}
 events.push(r)
 if(r.event==='ready'){
  console.log('ready',r.device,'ms',Date.now()-tic)
  worker.stdin.write('{"op":"reset"}\n')
 }else if(r.event==='message'){
  console.log(r.message)
  worker.stdin.end('{"op":"quit"}\n')
 }
})
try{
 const [code]=await finished
 assert.equal(code,0,err)
 assert.equal(events[0].event,'started')
 assert.ok(events.some(x=>x.event==='ready'&&x.device))
 assert.ok(events.some(x=>x.event==='message'&&x.message.includes('清空')))
 console.log('service shutdown clean')
}finally{clearTimeout(timer);reader.close()}
