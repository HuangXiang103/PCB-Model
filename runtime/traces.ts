/** All editor coordinates and copper widths are in mil. Only lengths are in mm. */
export type Board = {
  id: string
  name: string
  board: string
  layers: number
  selection?: string[]
  ids?: string[]
  components?: [string,number,number,number,number][]
  boxes?: ([number,number,number,number]|null)[]
  padShapes?: ([string,number,number,number]|null)[]
  pours?: [string,number,number][]
  pairs?: [string,string,string][]
  outline?: (string|number)[][]
  signature?: string
  rendered?: boolean
  pads?: [string,string,string,number,number,number][]
  padLimited?: boolean
  lines: [string,number,number,number,number,number,number,string][]
  arcs: [string,number,number,number,number,number,number,number][]
  vias: [string,number,number,number][]
}

type Line=Board['lines'][number]
type Point={x:number,y:number}
type Finding=Point & {primitive:string}
type Analysis={
  mm:number,widths:number[],viaCount:number,layers:number[],
  crossings:(Finding & {net:string,otherId:string})[],
  branches:Finding[],groundDistances:(Point & {mm:number|null})[],limited:boolean
}

const MIL_TO_MM=0.0254
const MAX_INPUT=250000
const MAX_SWEEP=40000
const MAX_PAIRS=600000
const MAX_FINDINGS=300
const EPS=1e-6
const finite=(v:number)=>Number.isFinite(v)&&Math.abs(v)<=1e9
export const isGround=(s:string)=>/(?:^|[\s/:_.+-])(?:[ADPSRCE]?GND|GROUND|VSS)\d*(?:$|[\s/:_.+-])|^GND[ADPS]$|^地$/i.test(s.trim())
const pointKey=(x:number,y:number)=>Math.round(x/EPS)+','+Math.round(y/EPS)
const ascending=(a:number,b:number)=>a-b

/** Intersections of centrelines only. A collinear overlap has no unique intersection. */
function intersect(a:Line,b:Line) {
  const [,,x,y,x2,y2]=a, [,,u,v,u2,v2]=b
  if (Math.max(y,y2)+EPS<Math.min(v,v2)||Math.max(v,v2)+EPS<Math.min(y,y2)) return
  const dx=x2-x,dy=y2-y,du=u2-u,dv=v2-v
  const den=dx*dv-dy*du
  if (Math.abs(den)<=1e-12*(Math.abs(dx*dv)+Math.abs(dy*du))) return
  const t=((u-x)*dv-(v-y)*du)/den
  const s=((u-x)*dy-(v-y)*dx)/den
  if (t<0||s<0||t>1||s>1) return
  const through=(t>1e-10&&t<1-1e-10)||(s>1e-10&&s<1-1e-10)
  return {x:x+t*dx,y:y+t*dy,through}
}

/**
 * Teaching candidates, not a DRC or a plane connectivity result. GND proximity
 * is geometric; the supplied via tuple has no connectivity or layer span.
 */
export function analyze(b:Board,net:string):Analysis {
  const out:Analysis={mm:0,widths:[],viaCount:0,layers:[],crossings:[],branches:[],groundDistances:[],limited:false}
  if (!net?.trim()) {out.limited=true;return out}
  const widths=new Set<number>(), layers=new Set<number>()
  const checkProjection=b.layers===2&&!isGround(net)
  const picked=b.ids?.length ? new Set(b.ids) : null
  const selected:Line[]=[],others:Line[]=[]
  let total=0,minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity
  if(b.lines.length>MAX_INPUT||b.arcs.length>MAX_INPUT||b.vias.length>MAX_INPUT)out.limited=true
  for(let i=0;i<Math.min(b.lines.length,MAX_INPUT);i++){
    const line=b.lines[i], [name,layer,x,y,u,v,w]=line
    const own=name===net
    if(!own&&(!checkProjection||!name||(layer!==1&&layer!==2)||isGround(name)))continue
    if(!Number.isInteger(layer)||layer<=0||![x,y,u,v,w].every(finite)||w<=0||(x===u&&y===v)){
      out.limited=true;continue
    }
    if(own){
      widths.add(w);layers.add(layer)
      total+=Math.hypot(u-x,v-y)
      if(selected.length>=MAX_SWEEP){out.limited=true;continue}
      minX=Math.min(minX,x,u);minY=Math.min(minY,y,v)
      maxX=Math.max(maxX,x,u);maxY=Math.max(maxY,y,v)
      selected.push(line)
    }
  }
  for(let i=0;i<Math.min(b.arcs.length,MAX_INPUT);i++){
    const [name,layer,x,y,u,v,width,angle]=b.arcs[i]
    if(name!==net){
      if(checkProjection&&name&&!isGround(name)&&Math.max(x,u)>=minX&&Math.min(x,u)<=maxX)out.limited=true
      continue
    }
    // The arc length is exact. Crossings and branches deliberately use straight segments only.
    out.limited=true
    if(![x,y,u,v,width,angle].every(finite)||!Number.isInteger(layer)||layer<1||width<=0||Math.abs(angle)>=360)continue
    const theta=Math.abs(angle)*Math.PI/180
    const chord=Math.hypot(u-x,v-y)
    total+=theta===0 ? chord : chord*theta/(2*Math.sin(theta/2))
    widths.add(width);layers.add(layer)
  }
  out.mm=total*MIL_TO_MM
  out.widths=[...widths].sort(ascending);out.layers=[...layers].sort(ascending)
  if(checkProjection&&selected.length){
    for(let i=0;i<Math.min(b.lines.length,MAX_INPUT);i++){
      const line=b.lines[i], [name,l,x,y,u,v,w]=line
      if(!name||net===name||(l!==1&&l!==2)||Math.min(x,u)>maxX||Math.max(x,u)<minX||
         Math.min(y,v)>maxY||Math.max(y,v)<minY||isGround(name))continue
      if(![x,y,u,v,w].every(finite)||w<=0||(x===u&&y===v))continue
      if(selected.length+others.length>=MAX_SWEEP){out.limited=true;break}
      others.push(line)
    }
  }
  const branchPoints=new Set<string>(), crossingPoints=new Set<string>()
  const branch=(x:number,y:number,line:Line)=>{
    const key=line[1]+':'+pointKey(x,y)
    if(branchPoints.has(key))return
    if(out.branches.length>=MAX_FINDINGS){out.limited=true;return}
    branchPoints.add(key);out.branches.push({x,y,primitive:line[7]})
  }
  // Three independent outgoing rays at a common endpoint form a split too.
  const rays=new Map<string,Set<number>>()
  function endpoint(x:number,y:number,u:number,v:number,line:Line){
    const key=line[1]+':'+pointKey(x,y)
    let angles=rays.get(key)
    if(!angles){angles=new Set();rays.set(key,angles)}
    angles.add(Math.round(Math.atan2(v-y||0,u-x)*1e8))
    if(angles.size===3)branch(x,y,line)
  }
  type Event={at:number,end:number,line:Line}
  const events:Event[]=[]
  for(const line of [...selected,...others]){
    const [name,,x,y,u,v]=line
    if(name===net){endpoint(x,y,u,v,line);endpoint(u,v,x,y,line)}
    events.push({at:Math.min(x,u),end:0,line},{at:Math.max(x,u),end:1,line})
  }
  events.sort((a,b)=>a.at-b.at||a.end-b.end)
  const ownActive=new Set<Line>(),otherActive=new Set<Line>()
  let budget=MAX_PAIRS
  sweep:for(const e of events){
    const a=e.line,own=a[0]===net,group=own?ownActive:otherActive
    if(e.end){group.delete(a);continue}
    for(const pool of own?[ownActive,otherActive]:[ownActive]){
      for(const other of pool){
        if(--budget<0){out.limited=true;break sweep}
        const same=own&&other[0]===net
        if(same ? a[1]!==other[1] : a[1]===other[1]||a[1]+other[1]!==3)continue
        const hit=intersect(a,other)
        if(!hit)continue
        const {x,y,through}=hit
        if(same){
          if(through)branch(x,y,a)
        }else{
          const [target,foreign]=own?[a,other]:[other,a]
          if(picked&&!picked.has(target[7]))continue
          const key=foreign[1]+':'+pointKey(x,y)+':'+foreign[0]
          if(crossingPoints.has(key))continue
          if(out.crossings.length>=MAX_FINDINGS){out.limited=true;continue}
          crossingPoints.add(key)
          out.crossings.push({x,y,net:foreign[0],primitive:target[7],otherId:foreign[7]})
        }
      }
    }
    group.add(a)
  }
  const ground:Board['vias']=[],signal:Board['vias']=[]
  for(let i=0;i<Math.min(b.vias.length,MAX_INPUT);i++){
    const via=b.vias[i],[name,x,y]=via
    if(name===net)out.viaCount++
    if(!finite(x)||!finite(y)){out.limited=true;continue}
    if(name===net){
      if(signal.length<MAX_FINDINGS)signal.push(via)
      else out.limited=true
    }else if(name?.trim().toUpperCase()==='GND')ground.push(via)
  }
  budget=MAX_PAIRS
  for(const [,x,y] of signal){
    let best=Infinity
    if(ground.length>budget||b.vias.length>MAX_INPUT)out.limited=true
    else{
      budget-=ground.length
      for(const [,u,v] of ground)best=Math.min(best,(x-u)**2+(y-v)**2)
    }
    out.groundDistances.push({x,y,mm:best===Infinity ? null : Math.sqrt(best)*MIL_TO_MM})
  }
  return out
}
