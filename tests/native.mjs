// Integration against a disposable copy of the editor's quick-start sample.
// Run only when the EDA desktop client is installed. No pre-existing session is modified.
import {execFileSync} from 'node:child_process'
import {copyFileSync,constants,readFileSync,existsSync,mkdirSync} from 'node:fs'
import {resolve,basename} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {readSelection,sessions} from '../runtime/eda.mjs'
import {summarize} from '../runtime/board.mjs'
import {loadModel} from '../runtime/infer.mjs'
import {compose} from '../runtime/advice.mjs'
import {openAdvisor} from '../runtime/assistant.mjs'
const app=process.env.LCEDA_EXE||'D:/lceda-pro/lceda-pro.exe'
const source=resolve(process.env.PCB_SAMPLE||'../pcb-coach/work/QuickStart.eprj2')
const original='83ff1fe75592f6f4c65d686fb03fe167444160911f021087b133d4bc3a585291'
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex')
assert.equal(sha(source),original)
const cli=(...args)=>{
 const r=JSON.parse(execFileSync(app,args,{encoding:'utf8',windowsHide:true,timeout:99000,maxBuffer:12*1024*1024}))
 if(!r.ok)throw Error(r.error?.message||'editor command did not succeed')
 return r.value
}
const norm=x=>resolve(x).toLowerCase()
const base='TraceBench'+String(Date.now()).slice(-8)
const project=resolve('train/.work',base+'.eprj2').replaceAll('\\','/')
mkdirSync('train/.work',{recursive:true})
assert.ok(!existsSync(project))
copyFileSync(source,project,constants.COPYFILE_EXCL)
assert.equal(sha(project),original)
const pre=new Set(cli('session','list').map(x=>x.sessionId))
const hidden=!process.argv.includes('--visible')
const checkMcp=process.argv.includes('--mcp')
if(checkMcp){
 assert.equal(hidden,false,'Use --visible for the MCP desktop selection test.')
 assert.equal((await sessions()).length,0,'The MCP test requires no other visible projects.')
}
const session=cli('open','--path',project,...(hidden?['--headless']:[]))
assert.ok(session?.sessionId&&session.headless===hidden&&norm(session.path)===norm(project)&&!pre.has(session.sessionId))
const id=session.sessionId
console.log("Opened QA sample",base,hidden?"headless":"visible")
const run=code=>cli('invoke','--session',id,'--timeout','90000','--code',code,'--args',JSON.stringify({project,base}))
let engine,advisor
const rag=process.argv.includes('--rag')
try{
 const r=run(`
  const {project,base}=__CLI__.args;
  let info, current, target;
  const until=Date.now()+32000;
  do {
   info=await eda.dmt_Project.getCurrentProjectInfo();
   if(info?.uuid)break;
   current=await eda.dmt_Project.getReadyState();
   target=await eda.dmt_Project.getReadyState(project);
   if(target==="failed")break;
   await new Promise(resolve=>setTimeout(resolve,500));
  }while(Date.now()<until);
  if(!info?.uuid)return {stage:"project",current,target};
  const ready=await eda.dmt_Project.waitForReady(undefined,15000);
  if(info.friendlyName!==base)return {stage:"identity",ready};
  if(!ready&&!await eda.dmt_Project.waitForReady(info.uuid,8000))return {stage:"tree",ready};
  const boards=await eda.dmt_Pcb.getAllPcbsInfo();
  if(!boards||boards.length!==1)return {stage:"boards",count:boards?.length};
  const doc=await eda.dmt_SelectControl.getCurrentDocumentInfo();
  const tab=doc?.uuid===boards[0].uuid?doc.tabId:await eda.dmt_EditorControl.openDocument(boards[0].uuid);
  if(!tab||!await eda.dmt_EditorControl.waitForDocumentReady(tab,15000))return "not ready";
  const line=await eda.pcb_PrimitiveLine.get("e5");
  if(!line||line.getState_Net()!=="VCC_IN")return "wrong primitive";
  await eda.pcb_SelectControl.clearSelected();
  await eda.pcb_SelectControl.doSelectPrimitives(["e5"]);
  return "ok";
 `)
 assert.equal(r,'ok')
 const t=Date.now()
 const input=await readSelection(id)
 const m=summarize(input)
 console.log('editor selection in',Date.now()-t,'ms',m.strip,m.padLine)
 assert.equal(m.net,'VCC_IN')
 assert.equal(m.width,'25')
 assert.match(m.strip,/19\.44 mm/)
 assert.match(m.strip,/51\.355 mm/)
 assert.ok(input.pads?.length&&m.padLine)
 if(checkMcp){
  assert.deepEqual((await sessions()).map(s=>s.id),[id])
  const {openTools}=await import('../runtime/coach/tools.mjs')
  const tools=await openTools({allowEda:true})
  try{
   const snapshot=await tools.invoke('pcb_selection',{})
   assert.equal(snapshot.summary,m.strip)
   assert.deepEqual(snapshot.widthsMil,m.widths)
   assert.equal(snapshot.selectedMM,m.selected)
   assert.equal(snapshot.netMM,m.total)
   assert.equal(snapshot.key,undefined)
   console.log('MCP read-only selection matches the editor')
  }finally{await tools.close()}
 }
 assert.equal(summarize(await readSelection(id,m)).mark,m.mark)
 await assert.rejects(readSelection(id,{key:m.key,pick:'moved selection'}),e=>e?.reason==='changed')
 if(!process.argv.includes('--read-only')){
  engine=await loadModel()
  advisor=await openAdvisor(()=>engine,{mode:rag?'rag':'basic',includePrivate:false})
  const history=[]
  for(const q of ['这条线能带 2 A 吗？','把这个线宽换成毫米。','有哪些同网焊盘？如何查清它们的作用？']){
   const a=await advisor.ask({m,q,history})
   const text=compose(m,{...a,attribution:''})
   console.log(q,'\n',compose(m,a))
   if(rag&&history.length===0)assert.equal(a.sources[0]?.id,'current')
   assert.equal(summarize(await readSelection(id,m)).mark,m.mark)
   if(history.length===0){assert.match(text,/铜厚|截面/);assert.match(text,/温升|散热/)}
   if(history.length===1)assert.match(text,/0\.635 mm/)
   if(history.length===2)assert.ok(text.includes(m.padLine))
   history.push([q,a.text])
  }
 }
 if(process.argv.includes('--pair')){
  // Synthetic copper may only be added to our fresh copy of the known sample.
  assert.equal(norm(session.path),norm(project))
  const fixture=run(`
   const {base}=__CLI__.args;
   const info=await eda.dmt_Project.getCurrentProjectInfo();
   const doc=await eda.dmt_SelectControl.getCurrentDocumentInfo();
   if(info?.friendlyName!==base||!/^TraceBench[0-9]{8}$/.test(base)||doc?.documentType!==EDMT_EditorDocumentType.PCB||doc.parentProjectUuid&&doc.parentProjectUuid!==info.uuid)return "wrong board";
   const orig=await eda.pcb_PrimitiveLine.get("e5");
   if(!orig||orig.getState_Net()!=="VCC_IN"||orig.getState_LineWidth()!==25)return "wrong sample";
   const p="QA_USB_DP",n="QA_USB_DN",x=25000,y=23000;
   const pad=(ord,net,y0)=>eda.pcb_PrimitivePad.create(1,ord,x,y0,0,["ELLIPSE",10,10],net,null,0,0,0,false,0);
   if(!await pad("1",p,y)||!await pad("2",n,y+14))return "pad setup";
   const a=await eda.pcb_PrimitiveLine.create(p,1,x,y,x+1000,y,6,false);
   const b=await eda.pcb_PrimitiveLine.create(n,1,x,y+14,x+1015,y+14,6,false);
   if(!a||!b)return "line setup";
   if(!await eda.pcb_Drc.createDifferentialPair("QA_USB",p,n))return "pair setup";
   const cross=await eda.pcb_PrimitiveLine.create("QA_GATE",2,x+400,y-100,x+400,y+100,8,false);
   if(!cross)return "cross setup";
   await eda.pcb_SelectControl.clearSelected();
   if(!await eda.pcb_SelectControl.doSelectPrimitives([a.getState_PrimitiveId()]))return "selection failed";
   return "ok";
  `)
  assert.equal(fixture,'ok')
  await assert.rejects(readSelection(id,m),e=>e.reason==='changed')
  const sample=await readSelection(id)
  const line=summarize(sample)
  console.log('differential fixture',sample.layers,line.strip,line.details)
  assert.equal(line.net,'QA_USB_DP')
  assert.equal(sample.pair,'QA_USB_DN')
  assert.equal(line.width,'6')
  assert.ok(Math.abs(line.selected-25.4)<.0001)
  assert.ok(Math.abs(line.pairDelta-.381)<.0001)
  if(sample.layers===2)assert.equal(line.crosses,1)
  if(engine){
   for(const q of ['这对差分线长度差多少？用不用加蛇形线？','单看这里的线宽能判断差分阻抗合格吗？',...(sample.layers===2?['底层那根线从下面穿过，会切断回流吗？']:[])]){
    const a=await advisor.ask({m:line,q})
    const answer=compose(line,{...a,attribution:''})
    console.log(q,'\n',compose(line,a))
    if(rag)assert.equal(a.sources[0]?.id,q.includes('回流')?'cross':q.includes('蛇形')?'pair':'impedance')
    assert.equal(a.issue,'')
    if(q.includes('蛇形')){assert.match(answer,/0\.381 mm，所选网较短/);assert.match(answer,/偏斜|时序/)}
    if(q.includes('阻抗'))assert.match(answer,/叠层|参考面|介电/)
    if(q.includes('回流')){assert.match(answer,/地铜|铺铜/);assert.match(answer,/10\.16 mm/);assert.doesNotMatch(answer,/QA_DP|重建顶层铺铜/);assert.match([a.text,a.check].join(' '),/底层/)}
   }
  }
  assert.equal(summarize(await readSelection(id,line)).mark,line.mark)
 }
 console.log('passed',basename(project))
}finally{
 try{await advisor?.close();await engine?.dispose()}finally{
  const x=cli('session','list').find(s=>s.sessionId===id)
  if(x&&x.headless===hidden&&norm(x.path)===norm(project)&&!pre.has(id))cli('session','close','--session',id,'--destroy')
  assert.ok(!cli('session','list').some(s=>s.sessionId===id&&s.status==='alive'))
  assert.equal(sha(source),original)
  console.log('QA session closed, original sample untouched')
 }
}
