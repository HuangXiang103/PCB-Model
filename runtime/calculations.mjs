// Deterministic arithmetic and premise checks. Never infer an electrical path from a whole-net sum.
const round=(v,n=5)=>String(+v.toFixed(n))
const number='([0-9]+(?:\\.[0-9]+)?)'
function single(t,re){
 const a=Array.from(t.matchAll(re))
 if(a.length!==1)return null
 const n=Number(a[0][1])
 return Number.isFinite(n)&&n>0&&n<1e7?n:null
}
function propagation(s,m){
 if(!/延时|时延|延迟|传播|单程|往返|多久到|飞行时间|偏斜|多少\s*(ps|ns)/i.test(s))return ''
 if(/多条|分支|主干.{0,4}支路|支路.{0,4}合计|一拖|整网|全网|同网|网络长|总.{0,4}长|铜长|多段|不同层|分岔|几条|每根|孔径|孔距|板长|板宽|线宽|间距|介质厚度|板厚|没[有给].{0,3}速度|假如不|速度不/.test(s))return ''
 const diff=/偏斜|长度差|线长差|长短差|时延差|延迟差|长(?:度)?相差|差了|相差/.test(s)
 if(diff&&(!/等速|同速|相同速度|同层|均匀|速度相同|相同截面/.test(s)||!/长度差|线长差|长短差|相差|差了|短了|长了|差\s*\d/.test(s)))return ''
 const rates=Array.from(s.matchAll(/(\d+(?:\.\d+)?)\s*(mm|cm|in|ps|ns)\s*\/\s*(ns|ps|mm|cm|in)(?![a-z])/gi))
 if(rates.length!==1)return ''
 const [rate,value,num0,den0]=rates[0],num=num0.toLowerCase(),den=den0.toLowerCase()
 const mm={mm:1,cm:10,in:25.4,mil:.0254},ns={ns:1,ps:.001}
 const speed=mm[num]&&ns[den]?+value*mm[num]/ns[den]:ns[num]&&mm[den]?mm[den]/(+value*ns[num]):null
 if(!(speed>0&&speed<=299.8))return ''
 const remaining=s.replace(rate,' ')
 const lengths=Array.from(remaining.matchAll(/(\d+(?:\.\d+)?)\s*(mil|mm|cm|in)(?!\s*\/|[a-z])/gi))
 if(lengths.length>1)return ''
 const selected=m&&Number.isFinite(m.selected)&&m.qty===1&&/选中(?:的)?(?:这)?段|这一段|这段线|这段走线/.test(s)&&!diff
 const length=lengths.length?+lengths[0][1]*mm[lengths[0][2].toLowerCase()]:selected?m.selected:null
 if(!length||length>=1e7||length<.0001)return ''
 const d=length/speed
 if(diff)return '按两路等速估算，路径差 '+round(length,5)+' mm 对应单程时延差约 '+round(d*1000,5)+' ps，未计过孔和封装差异'
 const expression=num==='mm'&&den==='ns'?round(length,5)+' mm ÷ '+round(+value,6)+' mm/ns':round(length,5)+' mm，按 '+round(+value,6)+' '+num+'/'+den
 return '按均匀单段估算，'+expression+'，单程约 '+round(d,6)+' ns，往返约 '+round(2*d,6)+' ns'
}
export function compute(q,m){
 const s=q.normalize('NFKC').replace(/[\s　]+/g,' ').replace(/毫米/g,'mm').replace(/纳秒/g,'ns').replace(/皮秒/g,'ps').replace(/厘米/g,'cm').replace(/英寸/g,'in').replace(/每(?:一)?(毫米|mm|厘米|cm|英寸|in)\s*(\d+(?:\.\d+)?)\s*(ps|ns)/gi,'$2 $3/$1')
 const result=[]
 // A number of the form ".25" must never silently turn into 25.
 if(/(?:^|[^0-9])\.\d|(?:\d[,.]){2}\d|\d[,，]\d{3}\b|\d\s*(?:~|至|到|–|—)\s*\d|\d\.?\d*[Ee][-+]?\d/.test(s))return ''
 if(/(?:^|[^0-9])[-−]\s*\d+\.?\d*\s*(?:mil|mm|cm|in|ps|ns|Ω|欧)/i.test(s))return ''
 if(/换算|转成|换成|等于多少|是多少|转为|几毫米|多少\s*(mm|mil)|单位换/i.test(s)){
  const w=single(s,/(\d+(?:\.\d+)?)\s*mil(?![a-z])/gi)??(!/\d\s*(?:mm|mil)/i.test(s)&&/线宽|宽度/.test(s)&&m?.widths?.length===1?m.widths[0]:null)
  const implicit=!/\d\s*(?:mm|cm|in|mil)\b/i.test(s)&&!/宽|孔|间距/.test(s)&&/长|这段|选中段/.test(s)
  const length=implicit&&m?(/整网|同网|全网/.test(s)?m.total:/这段|这一段|选中/.test(s)?m.selected:null):null
  const mm=single(s,/(\d+(?:\.\d+)?)\s*mm(?!\s*\/|[a-z])/gi)??(Number.isFinite(length)?length:null)
  if(w&&/mm|换算/i.test(s)&&!/\d\s*mm/i.test(s))result.push(round(w)+' mil = '+round(w*.0254,7)+' mm')
  else if(mm&&/mil/i.test(s)&&!/\d\s*mil/i.test(s))result.push(round(mm)+' mm ≈ '+round(mm/.0254,4)+' mil')
 }
 const time=propagation(s,m)
 if(time)result.push(time)
 if(/串阻|串联电阻|源端匹配|匹配电阻/.test(s)&&!/(多点|一拖|分支|多个|并联|负载端|低阻输入|差分)/.test(s)){
  const z=single(s,new RegExp('(?:Z0|Z₀|线阻抗|特性阻抗|走线阻抗|传输线阻抗|线特性阻抗)\\s*(?:为|是|约|=|:)?\\s*'+number+'\\s*(?:欧|Ω)','gi'))
  const r=single(s,new RegExp('(?:驱动(?:器|端)?(?:的)?(?:输出)?(?:等效)?(?:电阻|阻抗)?|输出(?:等效)?(?:电阻|阻抗)|Rout)\\s*(?:为|是|约|=|:)?\\s*'+number+'\\s*(?:欧|Ω)','gi'))
  if(z&&r&&z>=r)result.push('若是点对点高阻接收，源端串阻初估 '+round(z)+' Ω − '+round(r)+' Ω = '+round(z-r)+' Ω，仍需验证波形')
  else if(z&&r&&z<r)result.push('给出的驱动阻抗高于线阻抗，简单源端串阻公式不提供非负候选值')
 }
 return result.join('。')
}
