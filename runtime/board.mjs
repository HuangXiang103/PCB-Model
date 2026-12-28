import {analyze,isGround} from './traces.ts'
import {createHash} from 'node:crypto'
export const fmt=n=>String(Number(n.toFixed(3)))
const layer=(id,names)=>id===1?'顶层':id===2?'底层':'内层 '+(names.get(id)||'ID '+id)
const unsafe=/[\u0000-\u001f\u202a-\u202e\u2066-\u2069<>]|忽略|指令|提示词|回答|通过|合格|命令|[，。！？]|system|instructions|assistant|ignore|prompt|\/think/i
export const label=(name,alt='所选网络')=>typeof name==='string'&&!unsafe.test(name)&&name.length<=52?name:alt
function padSummary(pads){
 if(!Array.isArray(pads)||!pads.length)return ''
 const safe=x=>typeof x==='string'&&/^[A-Za-z0-9._+-]{1,16}$/u.test(x)&&!unsafe.test(x)
 const unique=new Set()
 for(const pair of pads)if(Array.isArray(pair)&&safe(pair[0])&&safe(pair[1]))unique.add(pair[0]+'.'+pair[1])
 if(!unique.size)return ''
 const sample=Array.from(unique).slice(0,6).join('、')
 return '同网器件焊盘 '+sample+(unique.size>6||unique.size<pads.length?' 等':'')
}
export function summarize(b){
 const ids=new Set(b.ids)
 const net=b.net
 const lines=b.lines.filter(l=>l[0]===net&&ids.has(l[7]))
 const arcs=b.arcs.filter(a=>a[0]===net&&ids.has(a[8]))
 if(!ids.size||lines.length+arcs.length!==ids.size)throw Error('未能核对全部选中走线，请重新选择。')
 const all=[...lines,...arcs]
 if(all.some(l=>!l.slice(1,7).every(Number.isFinite)||l[6]<=0||!Number.isInteger(l[1])||l[1]<1||(l[2]===l[4]&&l[3]===l[5]))||arcs.some(l=>!Number.isFinite(l[7])||Math.abs(l[7])>=360))throw Error('选中段的几何数据不完整。')
 const parts=analyze({...b,layers:0,lines,arcs,vias:[]},net)
 const whole=analyze(b,net)
 const selectedName=label(net)
 const names=new Map(b.layerNames.map(([id,s])=>[id,label(s,String(id))]))
 const layers=parts.layers.map(id=>layer(id,names)).join('、')
 const width=parts.widths.length>3?fmt(parts.widths[0])+'–'+fmt(parts.widths.at(-1)):parts.widths.map(fmt).join('、')
 const totalText=fmt(whole.mm)+' mm'
 const selectedText=fmt(parts.mm)+' mm'
 const labelText=selectedName+' · '+layers+' · '+ids.size+' 段'
 const padLine=padSummary(b.pads)
 const strip=labelText+'\n选中 '+selectedText+'　线宽 '+width+' mil\n同网平面铜长 '+totalText+'　过孔 '+whole.viaCount+' 个'
 const base=b.layers+' 层板。选中 '+selectedName+'，'+layers+ids.size+' 段，合计 '+selectedText+'，线宽 '+width+' mil。同网平面铜长 '+totalText+'，过孔 '+whole.viaCount+' 个。'
 let more=''
 const details=padLine?{}:{pins:'本次未取得同网器件焊盘，需回原理图核对'}
 const crosses=whole.crossings.filter(a=>ids.has(a.primitive))
 const first=crosses[0]
 if(first){
  const selectedLayers=new Map(lines.map(l=>[l[7],l[1]]))
  const crossLayer=selectedLayers.get(first.primitive)
  const alt=crossLayer===1?'底层':'顶层'
  const count=crosses.filter(a=>a.net===first.net&&selectedLayers.get(a.primitive)===crossLayer).length
  more+='所选线段与'+alt+' '+label(first.net,'异网')+' 有 '+count+' 处投影相交。'
  details.cross='与'+alt+' '+label(first.net,'异网')+' 的投影交点 '+count+' 处'
  // Report a local ruler distance without assuming the editor's view orientation.
  if(ids.size===1&&lines.length===1){
   const [,,x,y,u,v]=lines[0]
   const d=Math.min(Math.hypot(first.x-x,first.y-y),Math.hypot(first.x-u,first.y-v))*.0254
   details.cross+=count>1?'，其中一处':'，交点'
   details.cross+=d<.0005?'位于所选段端点':'距所选段较近端约 '+fmt(d)+' mm'
  }
 }
 if(whole.branches.length){
  more+='同网检测到 '+whole.branches.length+' 处几何分岔，端点用途未知。'
  details.branch='同网几何分岔 '+whole.branches.length+' 处，端点用途未知'
 }
 let pairDelta
 if(b.pair&&b.pair!==net){
  const other=analyze({...b,layers:0},b.pair)
  if(other.mm>0){
   pairDelta=Math.abs(whole.mm-other.mm)
   const direction=pairDelta<.0005?'':whole.mm<other.mm?'，所选网较短':'，所选网较长'
   details.pair='差分伴线 '+label(b.pair,'另一支')+'　平面铜长 '+fmt(other.mm)+' mm\n两网平面总铜长差 '+(pairDelta>0&&pairDelta<.0005?'< 0.001':fmt(pairDelta))+' mm'+direction
   more+='EDA 已定义差分对，另一网 '+label(b.pair,'另一支')+'，两网平面总铜长相差 '+fmt(pairDelta)+' mm。'
  }else more+='另一差分网络未读到可比较的走线。'
 }
 const connected=whole.groundDistances.filter(p=>p.mm!==null&&all.some(l=>Math.min(Math.hypot(p.x-l[2],p.y-l[3]),Math.hypot(p.x-l[4],p.y-l[5]))<.01))
 const candidates=connected.length?connected:whole.groundDistances.filter(p=>p.mm!==null)
 const distance=candidates.length?Math.max(...candidates.map(p=>p.mm)):null
 if(distance!==null&&!isGround(net)){
  const source=connected.length?'所选段端点的过孔':'同网过孔'
  const note=candidates.length>1?'各自到最近疑似地孔的最大中心距 ':'距最近疑似地孔 '
  details.via=source+note+fmt(distance)+' mm'+(candidates.length>1?'':'（中心距）')
  more+=details.via+'。'
 }
 if(whole.limited){
  more+='交点与分岔为有限直线筛查。'
  for(const k of ['branch','cross','via'])if(details[k])details[k]+='（局部筛查）'
 }
 const board=base+more
 const mark=createHash('sha256').update(JSON.stringify([b.key,b.pick,b.layerNames,b.pair,b.lines,b.arcs,b.vias,b.pads])).digest('hex')
 return {key:b.key,pick:b.pick,mark,net:selectedName,board,strip,base,more,padLine,details,labelText,selected:parts.mm,total:whole.mm,widths:parts.widths,width,layers,via:whole.viaCount,qty:ids.size,crosses:crosses.length,branches:whole.branches.length,pairDelta,distance}
}
