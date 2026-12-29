import {PROFILE} from './infer.mjs'
import {withAnchor,anchor,topic,narrowContext,reference} from './ground.mjs'
import {compute} from './calculations.mjs'

const units=/(?<![a-z0-9_.])(\d+(?:\.\d+)?)\s*((?:mm|cm|in)\s*\/\s*(?:ns|ps)|(?:ps|ns)\s*\/\s*(?:mm|cm|in)|mil|mm|[kmg]?hz|ns|ps|ms|cm|in|μs|us|Ω|欧姆|欧|安培|mA|A|mV|V|°C|℃|oz|%|μm|um|[munp]?[fh]|[mgk]bps)(?![a-z0-9_])/giu
function quantities(s){
 return Array.from(s.normalize('NFKC').replace(/毫米/g,'mm').replace(/厘米/g,'cm').replace(/英寸/g,'in').replace(/纳秒/g,'ns').replace(/皮秒/g,'ps').replace(/毫秒/g,'ms').replace(/微秒/g,'μs').matchAll(units),m=>+m[1]+' '+m[2].replace(/\s/g,'').replace('毫米','mm').replace('纳秒','ns').replace(/欧姆?/,'Ω').toLowerCase())
}
const compact=s=>String(s||'').normalize('NFKC').replace(/[。，、！？；\s]/g,'')
function sameReply(text,history){
 const old=compact(history?.at(-1)?.[1])
 const now=compact(text)
 if(!old||now.length<14)return false
 if(now===old||old.includes(now))return true
 const pieces=new Set()
 for(let i=0;i+5<=old.length;i++)pieces.add(old.slice(i,i+5))
 let same=0
 for(let i=0;i+5<=now.length;i++)if(pieces.has(now.slice(i,i+5)))same++
 return same/(now.length-4)>.78
}
function crossingSide(row){
 if(row.subject!=='cross'&&row.subject!=='return')return ''
 const observed=row.observed||row.board||''
 const match=observed.match(/^2 层板。选中 [^，]+，(顶层|底层)\d+ 段，.*?所选线段与(底层|顶层) .+? 有 \d+ 处投影相交。/)
 return match&&match[1]!==match[2]?match[2]:''
}
const netTokens=s=>String(s||'').match(/(?<![A-Za-z0-9_])[A-Za-z0-9]+(?:_[A-Za-z0-9]+)+(?![A-Za-z0-9_])/g)||[]
export function suspect(answer,row){
 if(!answer.trim())return '没有回答'
 if(/不另设数值|按此结果解释|请按核对依据|请重新用|核对依据\n|你是高速 PCB 带练工程师|读数只作数据/.test(answer))return '模型复述了内部指令'
 if(/(?:串阻|阻抗|长度|宽度|线宽|单程|往返|间距|过孔).{0,5}[为是约]\s*[-−]\s*[\d.]+\s*(?:Ω|欧|ns|ps|mil|mm|毫米)/i.test(answer))return '尺寸或估计值不可为负'
 if(sameReply(answer,row.history))return '重复了上一轮回答'
 if(row.board){
  const knownLabels=new Set(netTokens([row.observed||row.board,row.q,...(row.history||[]).map(x=>x[0])].join('\n')))
  if(netTokens(answer).some(id=>!knownLabels.has(id)))return '网络标号未见于读数'
  const opposite=crossingSide(row)
  if(opposite){
   const own=opposite==='顶层'?'底层':'顶层'
   const wrongSide=new RegExp('(?:先|切到|切换到|切换至|单独显示|查看|检查|看|重建|重铺|显示|检查一下|观察|确认|重算)\\s*'+own+'(?:的|上|上的)?(?:铺铜|地铜|铜皮|回流|参考面|地平面)')
   if(answer.split(/[。！？，\n]/).some(s=>wrongSide.test(s)&&!/不(?:要|能|应|是)|别只|不用|不必/.test(s)))return '需要检查投影交点所在的对面铜层'
  }
  const references=answer.match(/(?:^|[^A-Z0-9_])(?:U|IC|R|J|P|C|L|D|TP)\d{1,4}\.[A-Z0-9]{1,5}(?![A-Z0-9])/gi)||[]
  const source=[row.q,row.board,...(row.history||[]).map(x=>x[0])].join(' ').toUpperCase()
  if(references.some(s=>!source.includes(s.replace(/^[^A-Z0-9_]/i,'').toUpperCase())))return '引脚标号未见于读数'
 }
 const known=new Set(quantities([row.system,row.q,row.board,row.evidence,...(row.history||[]).flat()].join('\n')))
 if(quantities(answer).some(z=>!known.has(z)))return '数值缺少输入依据'
 if(/(?:我|已|为你)(?:已|经|已经|刚刚)?(?:替你|为你|帮你)?(?:修改了|保存了|删除了|完成布线|执行了|测得|跑完|通过了|验证通过|运行了)/.test(answer))return '缺少操作依据'
 if(/(肯定|完全|一定|绝对|保证|已经|必然)(没问题|合格|达标|符合|安全|能过|通过|可以生产|短路|断地)|可以(放心|直接)(使用|投板|下单|生产)|可以直接(判定|认定)(合格|达标|通过)/.test(answer))return '结论超出已知条件'
 for(const phrase of answer.split(/[。！？；，\n]|(?:但是|然后|不过|接着|改成)/)){
 if(/(?:地过孔|接地孔|地孔|接地过孔|地焊盘|地端|GND孔).{0,8}(?:连到|接入|接到|连入|连上|连通|连接|短接|接至|接上|接向).{0,7}(?:电源层|电源平面|电源面|正电源|供电层|供电铜|供电平面|VCC|VDD|3V3|1V8)/i.test(phrase)&&!/(?:不能|禁止|不可|不应|严禁|无法|避免|不要|不允许|切勿|不得|不可以|不该).{0,22}(?:接|连)/.test(phrase))return '地过孔不应直接连接正电源'
 if(/(?:正电源|VCC|VDD|3V3|1V8).{0,8}(?:直接接地|直连地层|与地短接|直接接到地层)/i.test(phrase)&&!/(?:不能|禁止|不可|不应|严禁|无法|避免|不要|不允许|切勿|不得|不可以)/.test(phrase))return '供电网络连接不合理'
 if(/(?:地与电源|电源与地|地和电源|电源和地|GND和VCC|VCC和GND).{0,9}(?:连在一起|直接相连|直接连通|直连|短接|接在一起|用过孔接通)/i.test(phrase)&&!/(?:不|禁|避免|切勿|无需|防止)/.test(phrase))return '电源与地不可直接相连'
 if(/(?:不同层的地|同一地网的两个平面|同网的地层).{0,8}(?:不能|禁止|不可以).{0,6}(?:连接|连通|连接起来|短接)/.test(phrase))return '地网关系需核实'
 if(/(?:延迟|时延|往返).{0,9}(?:接近|超过|比较|对比|等于|小于|大于).{0,10}(?:时钟|频率的)?周期/.test(phrase)&&!/不能|不可|不应|不要|并不/.test(phrase)&&topic(row)==='speed')return '传输线判断要对照边沿'
 if(/(电气长度|电长度).{0,8}(?:[为是]|等于).{0,10}(?:传播延迟|速度|延时|长度除以|传播距离除以)|(?:线路长度|速度|两者).{0,7}(?:相乘|乘以).{0,12}(?:延迟|时延|时间)/.test(phrase)&&!/不是|不能/.test(phrase))return '电气长度或时间的量纲有误'
 if(/(?:铜长|长度差|物理长度).{0,8}(?:与|和|对比|比较).{0,8}(?:允许偏斜|偏斜预算|时间余量)/.test(phrase)&&!/不能|不应|不要|不可|不宜|无法/.test(phrase))return '长度差需先换算为时间'
 }
 if(/(?:地网不同|不同地网|异网地铜).{0,18}(?:连接|缝合|地孔.{0,5}(?:缩短|接通|连接))/.test(answer)&&!/(?:不可|不要|不能|严禁|不宜).{0,12}(?:连接|接通|缝合)/.test(answer))return '不应建议跨地网直接连接'
 if(/(?:地孔|接地孔|地过孔).{0,8}(?:距|距离).{0,6}(?:焊盘|引脚|接收脚|驱动脚|芯片)/.test(answer)&&!/(?:测量|另查|另测|再确认)/.test(answer))return '孔中心距不能当作距引脚的距离'
 if(/(?:最快)?边沿.{0,4}(?:除以|乘以).{0,7}(?:传播速度|线速)|(?:÷|除以).{0,6}(?:ps|ns)\s*\/\s*mm|[乘×].{0,6}mm\s*\/\s*ns/.test(answer))return '传播时间计算量纲有误'
 if(/(?:允许偏斜|时序预算).{0,14}(?:mm|毫米).{0,5}(?:对比|比较)|(?:总铜长|长度差).{0,5}(?:接近|超过).{0,6}(?:允许偏斜|时序余量)/.test(answer))return '需在相同单位下比较'
 if(/(?:传播延迟|时间|时延).{0,5}(?:除以|与)(?:信号的)?(?:传播)?速度(?:的比值)?|往返延迟.{0,10}(?:时钟周期|超过周期)|传播延迟.{0,6}(?:接近|超过).{0,5}周期/.test(answer))return '传播时间和比较依据需核实'
 if(/(接地孔|地孔).{0,8}(直接连接|直接短接|短接|连接起来).{0,12}(电源与地|电源和地|电源层和地层)/.test(answer)&&!/(不能|不可|不应|禁止|无法)/.test(answer))return '参考面连接关系需复核'
 if(/MISO/i.test(answer)&&/主机(发出|输出|发送|驱动)(?:的是)?\s*MISO|MISO.{0,5}(由|是)主机(输出|发送|驱动)|从机(读|接收)\s*MISO/i.test(answer))return 'SPI 方向需复核'
 if(/(?:速度|速率)除以.{0,6}(?:路程|长度|距离)|(?:长|短)度除以.{0,4}(?:阻抗|频率)|接收端(?:的)?特性阻抗减|高于.{0,9}(?:MHz|兆).{0,8}才算高速/i.test(answer))return '时延或端接的计算条件错误'
 if(/取决于孔径|过孔|孔距|地孔|中心距/.test(row.q+row.board)&&/(?:mm|毫米|孔距|间距).{0,12}(?:偏窄|已经足够|太远|偏大|安全范围|肯定合格|偏远|太近|很安全)/.test(answer)&&!/规范|要求.{0,5}\d/.test(row.q))return '缺少对照的距离要求'
 if(/DRC|规则检查/.test(row.q)&&/DRC.{0,8}(?:证明|确认|保证).{0,10}(?:回流|眼图|时序|信号完整性)/i.test(answer)&&!/(不能|无法|不代表|不能据此)/.test(answer))return '规则检查的结论越界'
 const z=(row.observed||row.board)?.match(/段，合计 ([\d.]+) mm，线宽 (.*?) mil。同网平面铜长 ([\d.]+) mm，过孔 (\d+) 个/)
 if(z){
  const fields=[[/选中(?:的)?(?:这)?(?:线)?段(?:的)?(?:长|合计|长度)(?:度)?(?:为|约为|是|约)?\s*([\d.]+)\s*(?:mm|毫米)/i,z[1]],
   [/(?:网络|整网|同网)(?:的)?(?:平面)?(?:总)?(?:铜)?长(?:度)?(?:为|约为|是|约)?\s*([\d.]+)\s*(?:mm|毫米)/i,z[3]],
   [/(?:共有|过孔(?:数|数量)?(?:为|是)?)\s*(\d+)\s*个过孔/,z[4]]]
  for(const [re,v] of fields){
   const a=answer.match(re)
   if(a&&Math.abs(Number(a[1])-Number(v))>.005)return '选中段和网络读数不同'
  }
  const holes=answer.match(/(?:整网|同网|网络|全网)(?:的)?(?:有|共)?\s*(\d+)\s*(?:个|颗)过孔|过孔(?:数量|个数|总数)?(?:为|是)?\s*(\d+)\s*(?:个|颗)/)
  if(holes&&Number(holes[1]||holes[2])!==Number(z[4]))return '过孔数量和读数不同'
  const realLayer=(row.observed||row.board).match(/选中 [^，]+，(顶层|底层)(?=\d)/)?.[1]
  const layer=answer.match(/(?:选中(?:的)?(?:这段|这条|段|走线|线段)|这段线|所选段)(?:走线|线段)?(?:位于|在|属于|处于|是)\s*(顶层|底层)/)?.[1]
  if(layer&&realLayer&&layer!==realLayer)return '所选层与读数不符'
  if(!/[、–]/.test(z[2])){
   const w=answer.match(/(?:线宽|选中段宽|该段宽)(?:为|是|约为)?\s*([\d.]+)\s*mil/i)
   if(w&&Math.abs(+w[1]-Number(z[2]))>.005)return '线宽和读数不同'
  }
 }
 if(/(.{6,32})\1\1/u.test(answer)||/\x60{3}|<think>|\$\$|<\|/.test(answer))return '格式异常'
 return ''
}
function clean(s){return s.replace(/\*\*/g,'').replace(/^\s*#+\s*/gm,'').trim()}
export function buildInput({q,m,history=[]},passage){
 const board=m?.board||''
 const question=q?.trim()||PROFILE.default
 const math=compute(question,m)
 const context={system:PROFILE.system,board,q:question,history}
 const subject=topic(context)
 if(m?.padLine&&['miso','source','pins','branch','learn','decouple'].includes(subject))context.board+=m.padLine+'，引脚方向未知。'
 const row=narrowContext(withAnchor(context,passage))
 const opposite=crossingSide(row)
 if(opposite){
  row.system+='\n本次交点对应的检查层为'+opposite+'。网名已由程序显示，解释时用“所选线”和“对面线”指代。'
  row.board=row.board.replace(/选中 [^，]+，/,'选中信号线，').replace(/所选线段与(底层|顶层) .+? 有 (\d+) 处投影相交。/,'所选线段与$1异网线有 $2 处投影相交。')
 }
 if(history.length){
  const prior=topic({q:history.at(-1)[0],board,history:history.slice(0,-1)})
  const continued=/如果|为什么|这一步|刚才|那我|再|接下来|还要|然后|继续|上面|怎样做|接着|这样|实际怎么|你说|下一步|呢[?？]?$/.test(question)
  if(!continued||prior&&prior!==subject&&!/你说|上面|刚才/.test(question))row.history=[]
  else row.history=history.slice(-1)
 }
 // Do not bias an independent unit conversion or clipboard-style readout with the last diagnosis.
 if(math||subject==='unit'||subject==='selection')row.history=[]
 if(math&&row.subject==='source'&&math.includes('串阻初估'))row.system=PROFILE.system+'\n核对依据\n'+reference(row)[2]
 if(math)row.system+='\n本机已核算\n'+math
 return {row,math}
}
function extraCheck(row,text){
 // A short generated answer should not omit the final verification that matters for the decision.
 const checks=reference(row)
 if(checks.length!==3)return ''
 const [principle,step,verify]=checks
 switch(row.subject){
  case 'cross':
  case 'return': {
   const opposite=crossingSide(row)
   if(opposite&&!text.includes(opposite))return '切到'+opposite+'，只显示该层和铺铜，沿所选线的投影检查交点两侧的地铜是否连续。'
   break
  }
  case 'current':
   if(!/温升|温度|散热|发热/.test(text))return verify
   if(!/铜厚|截面/.test(text))return step
   break
  case 'via':
   if(/中心距|孔距|够近|达标|合格|能过/.test(row.q+row.board)&&!/中心距|距离|实际连通/.test(text))return verify
   break
  case 'pair':
   if(!/偏斜|时序预算/.test(text))return verify
   break
  case 'miso':
   if(/串联|源端|串阻|电阻/.test(row.q)&&!/靠近|贴近|附近/.test(text))return step
   break
  case 'speed':
   if(!/最快|边沿|上升时间/.test(text))return step
   if(!/往返|延迟|时延/.test(text))return verify
   break
  case 'drc':
   if(!/不能|无法|不足以|不代表/.test(text))return principle
   break
 }
 return ''
}
export function arithmetic({row,math}){
 const pure=math&&/^[\d.]+ (?:mil = [\d.]+ mm|mm ≈ [\d.]+ mil)$/.test(math)&&!/(?:为什么|公式|步骤|怎么推|合格|允许|规范|电流|安培|过流|载流|反射|阻抗|满足|可不可以|能否|等长|偏斜|合理|够不够|[0-9]\s*m?A\b)/i.test(row.q)
 const delayOnly=math&&/^按(?:均匀单段|两路等速)估算/.test(math)&&!/(?:解释|为什么|怎么选|步骤|公式|反射|端接|能否|余量|允许|合格|回流|阻抗|上升|下降|边沿|还要|再看|影响|够吗|规范|比较|时序|风险|信号完整性)/.test(row.q)
 if(pure||delayOnly)return {text:math,math,issue:'',question:row.q,calculated:true}
 return null
}
export function retryInput(row,issue){
 const instruction=issue==='重复了上一轮回答'?'请接着上次的结论，只给一个还没做过的检查，讲清要观察什么。':'请按核对依据重新用两句短话解释原因和操作。仅使用给出的数据，不增加数值或假设。'
 return {...row,q:row.q+'\n'+instruction,board:row.subject==='selection'?row.board:'',history:issue==='重复了上一轮回答'?row.history:[]}
}
export function checkDraft(res,row){
 const text=clean(res.text)
 return {text,issue:res.truncated?'回答不完整':suspect(text,row)}
}
export function finish({row,math},{text,issue}){
 const verified=reference(row)
 const fallback=issue?(verified.length?verified.join(''):anchor(row)):''
 if(issue)text='模型回答未通过核对。'+(fallback?'\n可核对的工程原则\n'+fallback:'请补充具体接口、叠层条件或收发端信息。')
 const check=issue?'':extraCheck(row,text)
 return {text,math,check,issue,subject:row.subject,question:row.q,includePads:row.board.includes('同网器件焊盘 ')}
}
export async function explain(model,request){
 const input=buildInput(request)
 const direct=arithmetic(input)
 if(direct)return direct
 const {row}=input,signal=request.signal
 let draft=checkDraft(await model.answer(row,{temperature:0,signal}),row)
 if(draft.issue)draft=checkDraft(await model.answer(retryInput(row,draft.issue),{temperature:.37,seed:108,limit:175,signal}),row)
 return finish(input,draft)
}
export function compose(m,res){
 let text=res.text
 if(res.math){
  const needle=compact(res.math)
  if(compact(text).startsWith(needle)){
   let k=0
   while(k<text.length&&compact(text.slice(0,k)).length<needle.length)k++
   text=text.slice(k).replace(/^[。！；，\s]+/u,'')
  }
 }
 const key=topic({q:res.question||'',board:m?.board})
 const info=m?.details?.[res.subject||key]||(key==='return'?m?.details?.cross:key==='switch'?m?.details?.via:key==='flight'?m?.details?.branch:null)
 const strip=[m?.strip,info,res.includePads?m?.padLine:null].filter(Boolean).join('\n')
 const check=res.check&&!compact(text).includes(compact(res.check))?'复核提示\n'+res.check:null
 return [strip,res.math?'本机核算\n'+res.math:null,text,check,res.attribution].filter(Boolean).join('\n\n')
}
