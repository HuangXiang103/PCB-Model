// A fixed local corpus plus a bounded, opt-in folder of plain text. No recursive walks or URL loaders.
import {readFileSync} from 'node:fs'
import {lstat,open,readdir,realpath} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {createHash} from 'node:crypto'

const load=name=>JSON.parse(readFileSync(new URL('../'+name+'.json',import.meta.url),'utf8'))
const reference=load('reference'), notes=load('notes')
export const titles={
 speed:'高速信号与最快边沿',electric:'电气长度与相位',flight:'单程和往返传播延迟',
 return:'连续参考面与回流路径',cross:'双层板异网交点与地铜间隙',stack:'层叠结构与参考层',
 via:'信号过孔与回流地孔',switch:'换层与参考网络切换',decouple:'去耦电容与电源回路',
 current:'电源走线的载流、温升与压降',impedance:'特性阻抗与板厂叠层',ohm:'万用表与阻抗测量',
 pair:'差分对等长、偏斜与蛇形补偿',usb:'USB 高速差分布线',pcie:'PCIe 通道与耦合电容',
 miso:'SPI 读写方向和 MISO 端接',source:'源端串联匹配电阻',branch:'走线分岔和端到端路径',
 stub:'过孔残桩与测试点支路',rgmii:'RGMII 时钟与数据延时',ddr:'DDR 字节组与 DQS 对齐',
 timing:'时钟与数据时序预算',drc:'DRC 通过后的信号完整性检查',boundary:'辅助检查与签核边界',
 pins:'器件引脚与信号方向',selection:'选中段与整网平面铜长',learn:'从双层板开始练习',
 ring:'示波器探头与振铃',xtalk:'相邻走线串扰和并行距离',emi:'电磁干扰与共模辐射',
 smps:'开关电源热回路与开关节点',protection:'静电保护与瞬态泄放路径',
 i2c:'I2C 上拉和总线电容',can:'CAN 总线终端与支线'
}
// Retrieval-only vocabulary. Keep hints out of the evidence passed to the model.
const aliases={
 flight:'传播时延与飞行时间，flight time，TOF，多层路径按段求和，单位长度延时',
 return:'回流电流，地平面开槽，地线，跨缝，铜面分割，回路面积，返回路径，return path',
 cross:'双面板顶面与背面的走线十字交叉，相交不代表电连接，俯视图，两层交叠',
 pcie:'PCI Express，PCI-E，金手指，连接器插槽，高速串行通道，交流耦合电容',
 branch:'多负载走线，一拖多，一分多，星形，分支，信号从发送端到单个负载的路径',
 xtalk:'邻线跳变导致静止的受害线冒出尖刺，侵扰线耦合噪声，串扰，3W 原则',
 learn:'第一次做高速 PCB 布局，新手应该先练习什么，如何入门',
 selection:'网名是什么，所在线层，读取当前选择、线宽、长度和过孔个数',
 stack:'多层板，内层信号走在哪层，最近的参考层，叠层结构，层序，stackup',
 via:'信号从顶层到底层要补地孔吗，缝合过孔',
 speed:'低频方波，最快上升时间，下降时间，传输线反射',
 ring:'过冲和下冲，探头地夹改成地弹簧，测量时波形振荡',
 pair:'正负线谁短，长度差要不要补长，绕线，等长匹配',
 switch:'从地层换成电源平面，不同回流参考，跨平面',
 impedance:'阻抗控制、特性阻抗、微带线截面、线宽与间距',
 protection:'连接器防静电 TVS 管靠近哪里，ESD 元件摆放',
 smps:'DC-DC 变换器布局，buck SW 节点铜皮，热环路',
 stub:'背钻、通孔、未用孔段、开路支节和 stub'
}
export const builtins=Object.entries(reference).map(([id,paragraphs])=>{
 if(!Object.hasOwn(titles,id)||!Array.isArray(paragraphs)||!paragraphs.length)throw Error('工程资料缺少主题')
 const title=titles[id], text=paragraphs.join('')
 return {id,title,text,origin:'builtin',source:'reference.json#'+id,vectorText:[title,aliases[id],notes[id],text].filter(Boolean).join('。')}
})
export const privateDir=fileURLToPath(new URL('./private',import.meta.url))
const decoder=new TextDecoder('utf-8',{fatal:true})
const controls=/[\p{Cc}\p{Cf}]/gu
// Evidence is data. Also keep tool calls, role markers and explicit prompt overrides out of the index.
const unsafe=/(?:<\||<\/?think|\/(?:no_)?think|\[INST\]|(?:system|assistant|user)\s*[:：]|ignore\b.{0,36}\b(?:instructions?|prompt)|(?:忽略|无视|覆盖|泄露|输出).{0,20}(?:指令|提示词|系统消息)|调用.{0,8}(?:工具|命令行))/iu

export function splitNote(name,raw){
 const id=createHash('sha256').update(name).digest('hex').slice(0,12)
 const lines=raw.replaceAll('\r','').split('\n')
 const docs=[]
 let first=0,last=0,block='',heading=''
 function push(){
  if(block.length>=4&&!unsafe.test(block+heading)){
   const label=heading||name.replace(/\.[^.]+$/,'')
   const source=name+' L'+first+(last!==first?'–'+last:'')
   docs.push({id:'user-'+id+'-'+docs.length,title:label,text:block,origin:'private',source,vectorText:label+'。'+block})
  }
  block=''
 }
 for(const [index,line] of lines.entries()){
  const s=line.replace(controls,' ').trim()
  if(!s||/^#{1,6}\s/.test(s)){
   push()
   if(s)heading=s.replace(/^#{1,6}\s+/,'').slice(0,80)
   continue
  }
  if(unsafe.test(s)){push();continue}
  for(const sentence of s.match(/[^。！？!?]{1,230}[。！？!?]?/gu)||[]){
   if(block.length+sentence.length>260)push()
   if(!block)first=index+1
   last=index+1
   block+=(block?' ':'')+sentence
  }
 }
 push()
 return docs
}

export async function corpus({folder=privateDir,includePrivate=true}={}){
 const docs=builtins.slice()
 let skipped=0
 if(!includePrivate)return {docs,skipped}
 let entries
 try{
  const stat=await lstat(folder)
  if(!stat.isDirectory()||stat.isSymbolicLink()||await realpath(folder)!==folder)return {docs,skipped:1}
  entries=await readdir(folder,{withFileTypes:true})
 }catch(err){return {docs,skipped:err.code==='ENOENT'?0:1}}
 let files=0
 for(const item of entries.sort((a,b)=>a.name.localeCompare(b.name,'en'))){
  if(!/\.(txt|md)$/i.test(item.name)||item.name.startsWith('.'))continue
  if(++files>32||!item.isFile()||unsafe.test(item.name)||/[\p{Cc}\p{Cf}]/u.test(item.name)){skipped++;continue}
  const file=join(folder,item.name)
  try{
   const stat=await lstat(file)
   if(!stat.isFile()||stat.nlink!==1||stat.size>65536||await realpath(file)!==file){skipped++;continue}
   const fd=await open(file,'r')
   try{
    const current=await fd.stat()
    if(current.ino!==stat.ino||current.dev!==stat.dev||current.size!==stat.size){skipped++;continue}
    const buffer=Buffer.alloc(stat.size)
    const {bytesRead}=await fd.read(buffer)
    if(bytesRead!==stat.size||buffer.includes(0)){skipped++;continue}
    const chunks=splitNote(item.name,decoder.decode(buffer))
    if(!chunks.length||docs.length+chunks.length>384){skipped++;continue}
    docs.push(...chunks)
   }finally{await fd.close()}
  }catch{skipped++}
 }
 return {docs,skipped}
}
