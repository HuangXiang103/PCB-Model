// Exercise the fixed editor-side scripts with private, synthetic EDA objects.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {editorScripts} from '../runtime/eda.mjs'
import {summarize} from '../runtime/board.mjs'
const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor
const run=(name,eda,args={})=>new AsyncFunction('eda','__CLI__','EDMT_EditorDocumentType','EPCB_LayerStatus',editorScripts[name])(eda,{args},{PCB:3},{NOT_USED:0})
function make(values){return Object.fromEntries(Object.entries(values).map(([key,x])=>['getState_'+key,()=>x]))}
function mock(){
 const line=make({Net:'CLK7',PrimitiveType:'Line',PrimitiveId:'p',StartX:0,StartY:0,EndX:100,EndY:0,LineWidth:6,Layer:1})
 const other=make({Net:'RST',PrimitiveType:'Line',PrimitiveId:'o',StartX:50,StartY:-20,EndX:50,EndY:20,LineWidth:8,Layer:2})
 const top={type:'SIGNAL',id:1,layerStatus:1,name:'top'},bot={...top,id:2,name:'bottom'}
 const state={project:'one',tab:'first',docType:3,selected:[line],line,other,q:'为什么有这个交点？',answer:'',count:0,alerts:[]}
 const same=make({Net:'CLK7',PadNumber:'B1',X:0,Y:0,Layer:1}),foreign=make({Net:'RST',PadNumber:'4',X:0,Y:0,Layer:1})
 const component={...make({Designator:'U9'}),getAllPins:async()=>[same,foreign]}
 const eda={
  dmt_Project:{getCurrentProjectInfo:async()=>({uuid:state.project})},
  dmt_SelectControl:{getCurrentDocumentInfo:async()=>({documentType:state.docType,uuid:state.tab,tabId:state.tab,parentProjectUuid:'one'})},
  dmt_EditorControl:{waitForDocumentReady:async()=>true},
  pcb_SelectControl:{getAllSelectedPrimitives:async()=>state.selected},
  pcb_Layer:{getAllLayers:async()=>[top,bot,{...top,id:3,layerStatus:0},{...top,id:5,type:'SILK'}]},
  pcb_PrimitiveComponent:{getAll:async()=>[component]},
  pcb_Drc:{getAllDifferentialPairs:async()=>({})},
  pcb_PrimitiveLine:{getAll:async()=>[line,other]},
  pcb_PrimitiveArc:{getAll:async()=>[]},
  pcb_PrimitiveVia:{getAll:async()=>[]},
  sys_Message:{showToastMessage:s=>state.alerts.push(s)},
  sys_Dialog:{
   showInputDialog:(before,after,title,kind,value,props,cb)=>{state.count++;cb(state.q)},
   showInformationMessage:s=>{state.answer=s}
  }
 }
 return {eda,state}
}
test('one trace switches to a native dialog, keeps only labels on the intended net, and returns a response',async()=>{
 const {eda,state}=mock()
 const req=await run('ask',eda)
 assert.equal(req.q,state.q)
 const snap=await run('snapshot',eda,req)
 assert.equal(snap.status,'ok')
 assert.deepEqual(snap.pads,[['U9','B1',0,0,1]])
 const m=summarize(snap)
 assert.equal(m.layers,'顶层')
 assert.equal(m.crosses,1)
 assert.equal(m.selected,2.54)
 assert.equal((await run('reply',eda,{...req,body:'核实下方地铜。'})).status,'ok')
 assert.equal(state.answer,'核实下方地铜。')
})
test('an editor-side request becomes invalid when the same trace ID changes geometry, board or window',async()=>{
 const {eda,state}=mock()
 const req=await run('ask',eda)
 state.line.getState_LineWidth=()=>11
 assert.equal((await run('snapshot',eda,req)).status,'changed')
 assert.equal((await run('reply',eda,{...req,body:'old'})).status,'changed')
 state.line.getState_LineWidth=()=>6
 state.tab='other'
 assert.equal((await run('snapshot',eda,req)).status,'changed')
 state.tab='first'
 state.project='other'
 assert.equal((await run('snapshot',eda,req)).status,'changed')
 assert.equal(state.answer,'')
})
test('empty, mixed-net and non-PCB selections cannot start an analysis',async()=>{
 const {eda,state}=mock()
 state.selected=[]
 assert.equal((await run('ask',eda)).status,'none')
 state.selected=[state.line,state.other]
 assert.equal((await run('ask',eda)).status,'many')
 state.docType=4
 assert.equal((await run('ask',eda)).status,'noPCB')
 assert.equal(state.count,0)
})
test('canceled and typed native dialog results are inert values',async()=>{
 const {eda,state}=mock()
 state.q=null
 assert.equal((await run('ask',eda)).status,'cancel')
 state.q='你好 " + 123 + " 保留作为文本。'
 const req=await run('ask',eda)
 assert.equal(req.q,state.q)
 assert.equal(state.answer,'')
})
test('if the optional pin reader is unavailable the copper measurements still work',async()=>{
 const {eda}=mock()
 delete eda.pcb_PrimitiveComponent
 const m=summarize(await run('snapshot',eda))
 assert.equal(m.padLine,'')
 assert.equal(m.width,'6')
 assert.equal(m.selected,2.54)
})
