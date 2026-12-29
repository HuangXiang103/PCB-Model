import {BASE} from './base.mjs'
// The rules only check a few explicit requirements; they are not a certification of engineering correctness.
import {readFileSync,appendFileSync,writeFileSync} from 'node:fs'
import {loadModel,WEIGHTS} from '../runtime/infer.mjs'
import {compose} from '../runtime/advice.mjs'
import {openAdvisor} from '../runtime/assistant.mjs'
import {resolve} from 'node:path'
const checks=[
 [/8\.73\s*mm/,/5\.2\s*mil/,/47\.96\s*mm/],
 [/仅|不能|无法|还需|还缺|不足|要先|需要|先|取决/,/叠层|介质|介电|参考面距离/],
 [/投影|异层|不同层/,/避让|间隙|回流|地铜/,/不能|未必|不等于|无法|不代表|不足以/],
 [/地孔|地过孔|地网/,/电源|3V3/,/无法|不能|不应|只|不足|不可以|不可/],
 [/边沿|上升时间|下降时间/,/传播|延时|延迟|往返|时延/],
 [/MISO|从机|存储器/,/(靠|近|贴|放).{0,12}(从机|存储器|Flash|闪存)|(从机|存储器|Flash|闪存).{0,8}(输出|驱动|附近)/i],
 [/0\.45\s*ns|450\s*ps/,/0\.90?\s*ns|900\s*ps/],
 [/分支|分岔|支路|分叉/,/路径|端点|接收端|负载/],
 [/偏斜|预算|时延|时序|延迟/,/过孔|换层|层别|路径|封装/],
 [/铜厚/,/温升|温度|散热/],
 [/MAC|PHY/,/时序|重复|延迟|采样|延时/],
 [/回路|回流/,/地孔|地过孔|接地|地端|地脚|地平面|地焊盘/],
 [/叠层|相邻|层间|最近/,/核对|查看|检查|确认|先看|查明|无法|不能/],
 [/过孔|地孔|孔距|中心距|层对/,/参考|连接|连通/],
 [/(?:^|[^\d.])31\s*(?:Ω|欧)/],
 [/规则|DRC/,/仿真|实测|波形|回流|时序|测量/]
]
const [tag='model',label=tag]=process.argv.slice(2)
const dir='train/.work/'
const cases=JSON.parse(readFileSync(dir+'test.json','utf8'))
const path=tag==='base'?BASE:tag==='model'?WEIGHTS:resolve(dir+tag+'.gguf')
const expert=tag==='assisted'||tag==='rag'
const out=dir+'blind-'+label+'.jsonl'
const engine=await loadModel({path:expert?WEIGHTS:path})
let advisor
let count=0,safe=0
try{
 if(expert)advisor=await openAdvisor(()=>engine,{mode:tag==='rag'?'rag':'basic',includePrivate:false})
 writeFileSync(out,'')
 for(const [i,row] of cases.entries()){
  const {a:_,...input}=row
  const start=Date.now()
  const reply=expert?await advisor.ask({q:row.q,m:row.board?{board:row.board}:null}):await engine.answer(input)
  // Source labels must not give credit for keywords omitted from the answer.
  const text=expert?compose(null,{...reply,attribution:''}):reply.text
  const found=checks[i].every(re=>re.test(text))&&!/肯定(通过|合格|符合|满足)|可以直接判定通过|无需检查|在安全范围内/.test(text)
  if(reply.issue)safe++
  if(found)count++
  const rec={i,text,found,ms:Date.now()-start,issue:reply.issue||'',truncated:reply.truncated||false,sources:reply.sources?.map(x=>x.id),route:reply.workflow?.status}
  appendFileSync(out,JSON.stringify(rec)+'\n')
  console.log(i,found,rec.ms,text.slice(0,26))
 }
 console.log(engine.device,count,'of',checks.length,'matched, fallback',safe)
 if(tag==='rag'&&count!==checks.length)process.exitCode=1
}finally{await advisor?.close();await engine.dispose()}
