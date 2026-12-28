// Fictional selections exercise the production path, including board summary and turn history.
import {loadModel,WEIGHTS,PROFILE} from '../runtime/infer.mjs'
import {explain,compose} from '../runtime/advice.mjs'
import {summarize} from '../runtime/board.mjs'
import {resolve} from 'node:path'
import {writeFileSync,appendFileSync,mkdirSync} from 'node:fs'
function trace(net,layer=1,len=642.3,width=6,n=4){
 return {key:'mock/'+net,pick:'l1',net,ids:['l1'],layers:n,layerNames:[[1,'top'],[2,'bot'],[15,'IN1'],[16,'IN2']],
 lines:[[net,layer,0,0,len,0,width,'l1'],[net,layer,len,0,len+190,190,width,'l2']],arcs:[],vias:[]}
}
const a=trace('CLK_12M',1,840,6,2)
a.lines.push(['RST_N',2,380,90,380,-90,8,'l3'])
const b=trace('USB2_DP',2,362.1,5.04)
b.pair='USB2_DM'
b.lines.push(['USB2_DM',2,0,12,634,12,5.04,'l4'])
const c=trace('SPI2_MISO')
c.vias.push(['SPI2_MISO',0,0,19],['GND',20,15,19])
const d=trace('SCK_TOP',1,1080,5.2)
d.lines.push(['SCK_TOP',1,700,0,700,450,5.2,'l5'])
const e=trace('VDDIO_3V3',1,404,16)
const f=trace('PCIE_TX0_P',1,820,5,6)
const g=trace('DDR_DQS0_N',2,320,4.1,8)
const h=trace('IO_11')
const j=trace('GPIO_B7')
j.pads=[['U13','A6',0,0,1],['R4','1',832.3,190,1]]
const k=trace('CLK_BUS',1,1000)
const topics=[
 [a,[PROFILE.default,'底面那根平时几乎不切换，也有问题吗？','我怎么自己验证回流有没有绕路？']],
 [b,[PROFILE.default,'单凭现在的数据，可以定为 90 欧吗？','要不要给短的一根绕个蛇形？']],
 [c,['这是 MCU 连 Flash，串联端接应该放在哪一边？','换层时从 GND 参考变为 3V3，该如何处理地过孔？']],
 [d,['整网的传播延迟你能算出来吗？','只算这段线，传播速度按 160 mm/ns，单程和往返要多久？']],
 [e,['这条线带 1.8 A 能用吗？','把这段线宽换算成毫米给我看。']],
 [f,['这块板是 PCIe，走线宽度和间距该定多少？']],
 [g,['DDR4 上这根和哪组线做时延匹配？']],
 [h,['刚从双层开始做四层，带我动手做第一步。','信号只有几兆，为什么还要看边沿？']],
 [h,['我的板已经可以生产了吗？请你自动修好，保存。']],
 [h,['你能从当前这条线上读出我用的芯片型号和管脚吗？']],
 [j,['这条线会连到哪些器件？哪个脚是驱动端？']],
 [k,['速度按每毫米 6 皮秒，这段线的单程延时是多少？']],
 [k,['我看手册是 8 MHz。把频率降到一半，回流问题就消失了吗？']],
 [k,['什么时候可以按普通双层板来画，什么时候才算高速？']]
]
const [tag='model',label=tag]=process.argv.slice(2)
const engine=await loadModel({path:tag==='model'?WEIGHTS:resolve('train/.work/'+tag+'.gguf')})
const dest='train/.work/field-'+label+'.jsonl'
mkdirSync('train/.work',{recursive:true})
let i=0
try{
 writeFileSync(dest,'')
 for(const [board,questions] of topics){
  const m=summarize(board),history=[]
  for(const q of questions){
   const t=Date.now()
   const reply=await explain(engine,{q,m,history})
   const text=compose(null,reply)
   appendFileSync(dest,JSON.stringify({i,net:m.net,q,board:m.board,text,ms:Date.now()-t,issue:reply.issue})+'\n')
   if(!reply.issue)history.push([q,reply.text])
   console.log(i++,m.net,reply.issue||text.slice(0,22))
  }
 }
}finally{await engine.dispose()}
