// Only fixed read operations and the built-in question/result dialogs are exposed.
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {existsSync} from 'node:fs'
import {join,isAbsolute,basename} from 'node:path'
const run=promisify(execFile)
function binary(){
 const path=[process.env.LCEDA_EXE,'D:/lceda-pro/lceda-pro.exe',join(process.env.LOCALAPPDATA||'C:/','Programs','lceda-pro','lceda-pro.exe'),'C:/Program Files/lceda-pro/lceda-pro.exe']
   .find(p=>p&&isAbsolute(p)&&!/^[\\/]{2}/.test(p)&&/^lceda-pro\.exe$/i.test(basename(p))&&existsSync(p))
 if(!path)throw Error('未找到嘉立创EDA专业版客户端。请通过 LCEDA_EXE 指定本机的 lceda-pro.exe。')
 return path
}
async function cli(args,timeout=14000){
 let raw
 try{raw=(await run(binary(),args,{windowsHide:true,timeout,maxBuffer:32*1024*1024})).stdout}
 catch(e){if(!e.stdout)throw Error(e.killed?'等待 EDA 超时，请关闭弹窗后重试。':'请启动嘉立创EDA专业版桌面客户端并打开 PCB。');raw=e.stdout}
 let result
 try{result=JSON.parse(raw)}catch{throw Error('EDA 没有返回有效的本机数据，请检查客户端版本。')}
 if(!result.ok)throw Error('EDA 未就绪。请确认相应窗口仍然打开，重新选中走线。')
 return result.value
}
export async function sessions(){
 const rows=await cli(['session','list'])
 return rows.filter(s=>s.status==='alive'&&!s.headless).map(s=>({id:s.sessionId,title:s.title||'嘉立创EDA',file:basename(s.path||'')}))
}
function invoke(sid,code,args={},timeout=11500){
 if(typeof sid!=='string'||!/^[-_a-zA-Z0-9]{1,100}$/.test(sid))throw Error('未找到有效的 EDA 窗口。')
 return cli(['invoke','--session',sid,'--timeout',String(timeout),'--code',code,'--args',JSON.stringify(args)],timeout+4500)
}
const head=String.raw`
const opts=__CLI__.args||{};
const project=await eda.dmt_Project.getCurrentProjectInfo();
const doc=await eda.dmt_SelectControl.getCurrentDocumentInfo();
if(!doc||!project||doc.documentType!==EDMT_EditorDocumentType.PCB)return {status:"noPCB"};
if(doc.parentProjectUuid&&doc.parentProjectUuid!==project.uuid)return {status:"changed"};
if(!await eda.dmt_EditorControl.waitForDocumentReady(doc.tabId,1500))return {status:"changed"};
const key=project.uuid+"/"+doc.uuid;
if(opts.key&&key!==opts.key)return {status:"changed"};
const selected=await eda.pcb_SelectControl.getAllSelectedPrimitives();
const traces=selected.filter(p=>["line","arc"].includes(String(p.getState_PrimitiveType?.()).toLowerCase()));
const nets=[...new Set(traces.map(t=>t.getState_Net?.()).filter(Boolean))];
const ids=traces.map(t=>t.getState_PrimitiveId()).sort();
if(nets.length>1)return {status:"many"};
if(!nets.length||traces.some(t=>!t.getState_Net?.()))return {status:"none"};
const net=nets[0];
const pick=JSON.stringify(traces.map(t=>[t.getState_PrimitiveId(),net,t.getState_Layer(),t.getState_StartX(),t.getState_StartY(),t.getState_EndX(),t.getState_EndY(),t.getState_LineWidth(),t.getState_ArcAngle?.()||0]).sort((a,b)=>String(a[0]).localeCompare(b[0])));
if(opts.pick&&pick!==opts.pick)return {status:"changed"};
if(ids.length>250)return {status:"large"};
`
const snapshot=head+String.raw`
const copper=(await eda.pcb_Layer.getAllLayers()).filter(l=>(l.type==="SIGNAL"||l.type==="PLANE")&&l.layerStatus!==EPCB_LayerStatus.NOT_USED);
const active=new Set(copper.map(l=>l.id));
if(traces.some(t=>!active.has(t.getState_Layer())))return {status:"none"};
const layers=copper.length;
let pair;
try{
 const dp=await eda.pcb_Drc.getAllDifferentialPairs();
 pair=Object.values(dp||{}).filter(Boolean).map(p=>p.positiveNet===net?p.negativeNet:p.negativeNet===net?p.positiveNet:"").find(Boolean);
}catch{}
const lines=await eda.pcb_PrimitiveLine.getAll();
const arcs=await eda.pcb_PrimitiveArc.getAll();
const vias=await eda.pcb_PrimitiveVia.getAll();
if(lines.length+arcs.length+vias.length>120000)return {status:"large"};
const relevant=p=>active.has(p.getState_Layer())&&(p.getState_Net()===net||p.getState_Net()===pair||(layers===2&&p.getState_Net()));
const row=p=>[p.getState_Net(),p.getState_Layer(),p.getState_StartX(),p.getState_StartY(),p.getState_EndX(),p.getState_EndY(),p.getState_LineWidth()];
// Keep only same-net PCB pad labels, never component metadata or the rest of the netlist.
let pads;
try{
 const cs=await eda.pcb_PrimitiveComponent.getAll();
 if(cs.length<=320){
  const found=[],start=Date.now();
  for(let i=0;i<cs.length;i+=16){
   const groups=await Promise.all(cs.slice(i,i+16).map(c=>c.getAllPins()));
   for(const [j,group] of groups.entries()){
    const ref=cs[i+j].getState_Designator();
    for(const pin of group){
     if(pin.getState_Net()!==net)continue;
     const number=pin.getState_PadNumber();
     if(ref&&number!=null)found.push([String(ref),String(number),pin.getState_X(),pin.getState_Y(),pin.getState_Layer()]);
    }
   }
   if(Date.now()-start>4300||found.length>4096)throw Error('pad scan budget');
  }
  pads=found.sort((a,b)=>a[0].localeCompare(b[0])||a[1].localeCompare(b[1])||a[2]-b[2]||a[3]-b[3]);
 }
}catch{}
const end=await eda.dmt_SelectControl.getCurrentDocumentInfo();
if(!end||end.uuid!==doc.uuid||end.tabId!==doc.tabId)return {status:"changed"};
return {status:"ok",key,pick,net,pair,ids,layers,pads,
 layerNames:copper.map(l=>[l.id,l.name]),
 lines:lines.filter(relevant).map(p=>[...row(p),p.getState_PrimitiveId()]),
 arcs:arcs.filter(relevant).map(p=>[...row(p),p.getState_ArcAngle(),p.getState_PrimitiveId()]),
 vias:vias.filter(p=>p.getState_Net()===net||String(p.getState_Net()).toUpperCase()==="GND").map(p=>[p.getState_Net(),p.getState_X(),p.getState_Y(),p.getState_Diameter()])};
`
const errors={none:'请单击一段带网络名的 PCB 走线，再提问。',many:'一次请选择同一网络的走线。选差分对中的一根即可。',large:'选择或板子过大，请减少选中段数，或改用文字提问。',noPCB:'请在嘉立创EDA专业版切换到 PCB 编辑页。',changed:'选区或文档已改变，已停止本次分析。请重新提问。'}
function checked(x){
 if(x?.status!=='ok')throw Object.assign(Error(errors[x?.status]||'无法读取选中走线。'),{reason:x?.status})
 return x
}
export async function readSelection(sid,expected){
 const r=await invoke(sid,snapshot,expected?{key:expected.key,pick:expected.pick}:{},18000)
 return checked(r)
}

// The native editor collects the question. Neither its content nor a model response is executable.
const ask=head+String.raw`
if(pick.length>5200)return {status:"large"};
const title=String(net).replace(/[<>\r\n]/g," ").slice(0,42)+"  ·  "+ids.length+" 段";
const result=await new Promise(resolve=>{
 let finished=false;
 const finish=x=>{if(!finished){finished=true;clearTimeout(timer);resolve(x)}};
 const timer=setTimeout(()=>finish({status:"cancel"}),150000);
 eda.sys_Dialog.showInputDialog(
   title+"\n想问这段走线什么？",
   "本机只读  ·  可追问同一选区  ·  输入  /重置  清空上下文",
   "PCB 小模型","text","",{maxlength:640,placeholder:"这段线最值得先查什么？"},
   value=>finish(value==null?{status:"cancel"}:{status:"ok",q:String(value).slice(0,640)})
 );
});
if(result.status!=="ok")return result;
try{eda.sys_Message.showToastMessage("正在本机分析所选走线…","info",4)}catch{}
return {status:"ok",key,pick,q:result.q,net};
`
const reply=head+String.raw`
eda.sys_Dialog.showInformationMessage(opts.body,"PCB 小模型  ·  本机推理","知道了");
return {status:"ok"};
`
const info=String.raw`
eda.sys_Message.showToastMessage(__CLI__.args.body,"info",5);
return {status:"ok"};
`
export async function question(sid){
 const r=await invoke(sid,ask,{},155000)
 if(r?.status==='cancel')return null
 return checked(r)
}
const plain=s=>String(s||'').replace(/[<>]/g,c=>c==='<'?'＜':'＞').replace(/\p{Cc}/gu,c=>c==='\n'?c:' ').slice(0,1600)
export async function present(sid,expected,body){
 const r=await invoke(sid,reply,{body:plain(body),key:expected.key,pick:expected.pick})
 return checked(r)
}
export async function notice(sid,body){
 return checked(await invoke(sid,info,{body:plain(body).slice(0,168)}))
}

// Export immutable scripts for offline tests. No caller-provided code crosses the runtime bridge.
export const editorScripts=Object.freeze({ask,snapshot,reply})
