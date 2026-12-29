// Select an offline engineering reference. The trained model sees a note, the actual selection and the question.
import {readFileSync} from 'node:fs'
const principles=JSON.parse(readFileSync(new URL('./principles.json',import.meta.url),'utf8'))
const references=JSON.parse(readFileSync(new URL('./reference.json',import.meta.url),'utf8'))
const notes=JSON.parse(readFileSync(new URL('./notes.json',import.meta.url),'utf8'))
const facts=Object.assign(Object.create(null),Object.fromEntries(principles.map(([id,_,s])=>[id,s])),notes)
const patterns=Object.fromEntries(principles.map(([id,re])=>[id,new RegExp(re,'iu')]))
const report=/读数|报一下|线宽(?:是)?多少|多[长宽粗]|长度多少|几(?:个|颗)过孔|选[中到]的是|哪[条根个].{0,2}(?:网|线)|网络名(?:是|叫)|哪[一层条根].{0,2}层|所在层|当前选/
const convert=/换算|换成|转为|转成|折合|几毫米|多少\s*(?:mm|毫米|mil)|等于多少/i
const differential=/差分|两[条路线根].{0,6}(?:长度|不一样)|补长|补偿长度|短[的了].{0,3}(?:一|那|这)|少了|偏斜|[等对]长|对内|蛇[形型]|长度差|正负线|另一支|正负两/
const resistance=/几欧|多少欧|阻抗|线宽.{0,6}(?:定|改|够|多少|调整|合适|设置|怎么选|怎么画|多少合适|满足|线距|间距)|线距|宽度.{0,5}(?:应该|合适|够|定|要求)|[\d.]+\s*(?:欧|Ω)|九十欧|五十欧|控阻/i
const pairStats=/长度|补偿|差[个距值]|[等对]长|偏斜|半毫|过吗|合规|能用|能过|容差|规范|够吗|要绕|过标准/
const fast=/电平翻转|跳变|边沿|上升沿|下降沿|降速|重复率|几(?:十|百)?[兆千]|高速.{0,5}判断|传输线效应|[kmg]hz|千赫|慢信号|低频|高频率/i
const electrical=/电气长[度短]|电长(?:度|和|与|是)|电气上.{0,4}[长短]|物理长度.{0,6}电长/
const pinQuestion=/驱动方向|引脚功能|管脚|芯片型号|同网焊盘|哪些器件|哪个器件|连(?:着|接)?哪|谁连到谁|走到谁|谁(?:在)?驱动|发到哪|位号|原理图.{0,8}(?:引脚|的脚|管脚)|哪(?:颗|个|只).{0,3}(?:芯片|脚)|发送端和接收端|[哪几]些?(?:器件|元件|焊盘)|引脚号|[接连].{0,4}(?:引脚|焊盘|器件|元件)/
const has=(id,q)=>patterns[id]?.test(q)
export function requiresNote(q=''){
 return /^@资料(?:\s|$)/u.test(q.trim())||/(?:根据|按(?:照)?|参照|查阅|查一下|依据).{0,25}(?:联调记录|测试记录|实验记录|个人笔记|本地资料|项目笔记|我的笔记|本地笔记|私有资料|\.md\b|\.txt\b)/i.test(q)
}
function netTopic(net){
 if(/^(?:[+-]?\d+V|VCC|VDD|VBUS|VBAT|POWER|PWR|VIN|VCORE|VDDA|AVDD)/i.test(net))return 'current'
 if(/DDR|DRAM|DQS/i.test(net))return 'ddr'
 if(/PCIE|PEX_(?:TX|RX)/i.test(net))return 'pcie'
 if(/RGMII|(?:PHY|ETH)_(?:TXC|RXC)/i.test(net))return 'rgmii'
 if(/MISO|MOSI/i.test(net))return 'miso'
 if(/I2C|(?:^|_)S(?:CL|DA)(?:$|\d|_)/i.test(net))return 'i2c'
 if(/CAN\d*_?[HL]$/i.test(net))return 'can'
 if(/USB.*(?:D[PM+-]|_[PM])$/i.test(net))return 'usb'
 if(/^(?:GND|AGND|PGND|VSS)$/i.test(net))return 'return'
 return ''
}
function resolve(q,board,net){
 const rule=id=>has(id,q)
 if(/(?:网名|线名|命名).{0,10}(?:通过|合格|无风险|肯定能用)/.test(q))return 'boundary'
 if(/规则.{0,12}签核|结果.{0,6}签核|检查.{0,8}签核/.test(q))return 'drc'
 if(rule('boundary')||/(?:一键|自动|帮我|替我|代我|已经).{0,10}(保存|改好|修好|优化|改线|下单|投产|修改|移动|提交生产|跑完)|(?:直接|替我).{0,7}(?:宣称|保证|通过|签核)/.test(q))return 'boundary'
 if(rule('drc')||/投产|投板|能生产|生产了吗|量产|下单|签核|报错|没.{0,3}报警|检查.{0,5}(?:没有|无).{0,3}(?:错误|违规)|没.{0,4}红色|信号完整性.{0,5}没问题/.test(q))return 'drc'
 if(electrical.test(q))return 'electric'
 if(/(?:什么时候|什么条件|算不算|才算|如何区分|怎样才|何时|多快|多高).{0,10}高速/.test(q))return 'speed'
 if(/(?:高速|接口|浪涌|静电).{0,6}保护管/.test(q))return 'protection'
 if(rule('decouple')||/电容.{0,10}(?:过孔|供电|接地|接电源|瞬态|环路|孔|很近)|芯片旁.{0,4}电容/.test(q))return 'decouple'
 if(rule('switch')||(/(?:地|GND|参考).{0,12}(?:电源|供电|3V3|VCC|1V8|VDD)|(?:电源|供电|3V3|VCC|1V8|VDD).{0,12}(?:地|GND|参考)/i.test(q)&&/参考|跨层|换层|铜皮|平面|层间|打孔|过孔|地孔|翻面|接通|相连|分别挨|两面/.test(q))||/换了参考网络|切换参考网络/.test(q))return 'switch'
 if(rule('ohm')||/表笔|电阻档|阻抗(?:变|不连续)|(?:实板|实物|测试条).{0,12}阻抗|(?:测量|量|测)走线.{0,4}阻抗/.test(q))return 'ohm'
 if(rule('smps'))return 'smps'
 if(rule('protection'))return 'protection'
 if(rule('rgmii')||/千兆网口|以太网.{0,8}偏斜/i.test(q))return 'rgmii'
 if(rule('ddr')||/\bDQ\d*\b|字节组|地址命令|命令地址/i.test(q))return 'ddr'
 if(/PCI\s*[- ]?\s*E|PCI Express/i.test(q))return 'pcie'
 if(/I[²2]\s*C|SDA|SCL(?!K)|上拉.{0,4}(?:总线|模块)/i.test(q))return 'i2c'
 if(/CAN(?:\d|FD|[HL_\s总线的终匹端节]|$)/i.test(q))return 'can'
 if(/探头|示波器|测法|波形|鳄鱼夹|振铃/.test(q)&&!/端接电阻|取值|串多大/.test(q))return 'ring'
 if(rule('current')||/带得动|带动负载|电流|电源.{0,3}过孔|供电.{0,6}(?:足够|够不够|够用)|(?:[0-9.]|几)\s*(?:安|m?A)(?![a-z])/i.test(q))return 'current'
 const spi=/MISO|MOSI|SPI|Flash|存储器.{0,6}返回/i.test(q)
 if((rule('miso')||spi)&&/谁|哪|端接|串|电阻|摆|放|读|返回|驱动|输出|输入|方向|端点|朝|主机|从机/i.test(q)&&!/(?:多少欧|阻值|多大|初算)/.test(q))return 'miso'
 if(pinQuestion.test(q))return 'pins'
 if(rule('source')||/源端匹配|驱动电阻|串.{0,4}电阻|输出端.{0,4}电阻/.test(q))return /MISO|MOSI|SPI/i.test(net)&&/摆|放|靠|哪边|哪端|位置/.test(q)?'miso':'source'
 if(/测试点|背钻|孔壁|未用孔段|测试.{0,4}支路/i.test(q))return 'stub'
 if(/(?:选中|平面|同网|整网|段长|线长).{0,12}(?:总铜长|铜长|长度|两个数|孔内|过孔内部)/.test(q)&&!/延迟|时延|延时|等长|差分|支路|分支|相差|阻抗|能过|传输|速度|分岔|岔口|偏斜|时间|过吗/.test(q))return 'selection'
 if(/(?:总铜长|线长).{0,6}(?:不等|不一样)|长度偏差|长度偏斜/.test(q))return 'pair'
 if(/周期/.test(q)&&/延迟|延时|时延|边沿|比较/.test(q))return 'speed'
 if(/时钟.{0,6}(?:往后|提前|推迟)|采样余量/.test(q))return 'timing'
 if(/仅|只算|单算|只看/.test(q)&&/这段|选中|单段/.test(q)&&/传播|时延|延迟|往返|单程/.test(q))return 'flight'
 if(rule('branch')||/岔口|分两路|多路负载|几个负载|分开.{0,5}路径|(?:整网|全网|总铜长).{0,12}(?:延时|时延|延迟|传播时间)/.test(q)||(/几何分岔/.test(board)&&/时延|时间|延时|残桩|全网|速度|延迟|算|岔口/.test(q)))return 'branch'
 if(rule('stub'))return 'stub'
 if(/速度|单程|往返|时延|延时|飞行时间|延迟/.test(q)&&!fast.test(q)&&!differential.test(q)&&!/时序|建立时间|保持时间/.test(q))return 'flight'
 if(/走一个来回|毫米.{0,6}(?:皮秒|纳秒)|(?:走线|线的|信号的|传播)时间/.test(q))return 'flight'
 if(/(?:USB\s*2|D\+\s*[/与和]\s*D-).{0,12}(?:差分|阻抗|线宽|线距|走线|高速|欧)/i.test(q)&&!pairStats.test(q))return 'usb'
 if(/并行|互相干扰|耦合.{0,5}(?:距离|间距|长度)|隔多远/.test(q))return 'xtalk'
 if(/一步一步|怎么入门|从哪.{0,3}看起|先学|带我学|新手|刚接触|刚开始|第一块|第一次|动手|练哪个/.test(q)&&!/叠层|层板|升级到|频率|阻抗|回流|过孔|串阻|差分|时序|速度/.test(q))return 'learn'
 if(/投影相交/.test(board)&&/穿过|穿越|横穿|交叉|跨过|切断|那根线|那条线|另一面|对面|哪个交点|交点在哪/.test(q)&&!/换层|打孔|过孔/.test(q))return 'cross'
 if(/回流.{0,5}(?:集中|去哪|哪里)|铺了地|地.{0,5}连通.{0,10}干扰|参考层.{0,6}(?:沟|缝|缺口)/.test(q))return 'return'
 if(/(?:邻线|旁边|相邻|隔壁|另一根|另一条).{0,30}(?:尖刺|毛刺|误触发|跳动|串扰|串音|干扰)/.test(q)||rule('xtalk'))return 'xtalk'
 if(fast.test(q)||rule('speed'))return 'speed'
 if(rule('emi')||/外接线缆|排线辐射/.test(q))return 'emi'
 if(/(?:重叠|异层|相交|交点|静态|复位线|异网|短路|断地|不闪|不切换|不翻转|割地|对面那根|对面的线)/.test(q)||/投影相交/.test(board)&&/对面|交叉|底面|另一面|影响/.test(q))return 'cross'
 if(/地孔|地过孔|缝合|翻面|换层|信号孔|过孔(?:两侧|距离)|参考面过渡|内层.{0,15}地.{0,12}地|两个地|两块地|两片地|穿层|打孔|到底层|到底面|孔距|GND\s*孔|过孔.{0,4}地|过孔边上/i.test(q)&&!/回流绕|缺口|叠层表/.test(q))return 'via'
 if(rule('timing')||/时序|有效窗口|采样沿/.test(q))return 'timing'
 if(/地平面.{0,6}哪层|顶层.{0,6}参考|(?:两层|双层|2 层).{0,8}(?:多层|四层|4 层)/.test(q))return 'stack'
 if(/回流|地铜|割裂|地缝|缺口|地平面|铺地|铺铜|分割|返回路径|板边|绕路|参考面.{0,5}(?:缝|断|开槽)|如何验证回/.test(q))return 'return'
 if(convert.test(q)&&/换|折合|转为|转成|mil.{1,12}(?:mm|毫米)|(?:mm|毫米).{1,12}mil|宽.{0,7}毫米/i.test(q))return 'unit'
 if(/已定义差分对/.test(board)&&/哪(?:边|条|根|个).{0,6}(?:长|短|要补)|谁.{0,6}(?:长|短)|伴线|长了多少|短了多少/.test(q))return 'pair'
 if(report.test(q)&&!/阻抗|端接|几欧|过吗|安全|合规|参考面|回流|调成|改为|应该|多长时间|给我一个/.test(q))return 'selection'
 if(rule('usb')&&/USB\s*2|高速|D\+|D-|九十欧|90\s*(?:欧|Ω)/i.test(q)&&!pairStats.test(q))return 'usb'
 if(resistance.test(q)||/设置线宽|定宽度|宽.{0,5}间隔|反推线|线粗/.test(q))return 'impedance'
 if(differential.test(q)||/已定义差分对/.test(board)&&pairStats.test(q))return 'pair'
 if(rule('ring')||/尖峰|门限|鳄鱼夹/.test(q))return 'ring'
 if(rule('stack')||/地参考|主参考|参考哪|参考什么|层号|层板/.test(q))return 'stack'
 if(rule('selection'))return 'selection'
 if(rule('cross'))return 'cross'
 if(rule('usb'))return 'usb'
 if(rule('via'))return 'via'
 if(rule('flight'))return 'flight'
 if(rule('unit'))return 'unit'
 if(rule('impedance'))return 'impedance'
 if(rule('return'))return 'return'
 if(rule('learn')||/带我|入门|第一次|初学|刚学|练手|开始学|教学/.test(q))return 'learn'
 if(rule('scope'))return 'scope'
 return ''
}
export function topic({q='',board='',history=[]}){
 const net=board.match(/选中 (.+?)，/)?.[1]||''
 const hit=resolve(q,board,net)
 if(hit&&!['learn','scope'].includes(hit))return hit
 if(history.length&&q.length<48&&/再|然后|接着|上面|那个|这样|刚才|明白|这一步|下一步|我懂|继续|那|为什么|具体|验|呢|怎么做|有改善/.test(q)){
  for(const [p] of history.slice(-2).reverse()){
   const key=resolve(p,board,net)
   if(key&&!['selection','unit','scope','learn'].includes(key))return key
  }
 }
 if(board){
  if(/投影相交/.test(board))return 'cross'
  if(/几何分岔/.test(board))return 'branch'
  const implied=netTopic(net)
  if(/已定义差分对/.test(board)&&!['ddr','pcie'].includes(implied))return 'pair'
  if(/疑似地孔/.test(board)&&!['current','ddr','rgmii','pcie'].includes(implied))return 'via'
  if(implied)return implied
  if(hit==='learn'&&!/先查什么|最值得|风险/.test(q))return 'learn'
  if(!hit||hit==='learn')return /^2 层板/.test(board)?'return':'stack'
 }
 return hit
}
export function anchor(row){return facts[row.subject||topic(row)]||''}
export function reference(row){return references[row.subject||topic(row)]||[]}
export function withAnchor(row,passage){
 const subject=passage?.id||topic(row)
 const item={...row,subject}
 const guide=passage?.text||reference(item).join('')||anchor(item)
 if(guide)item.system+='\n核对依据\n'+guide
 return item
}
// Keep measurements in the display and in the checker. Limit numerical distractions in the decoder.
export function narrowContext(row){
 const {board='',q,subject:key}=row
 const at=board.indexOf('，合计 ')
 if(!board||at<0||['unit','selection'].includes(key)||!key)return row
 const full=board
 let compact=board.slice(0,at)+'。'
 const width=board.match(/，线宽 ([0-9.、–]+) mil。/)
 if(width&&(['impedance','current'].includes(key)||/多宽|线宽是|读宽度/.test(q)))compact=board.slice(0,at)+'，线宽 '+width[1]+' mil。'
 const ext=board.split('。').slice(3).filter(Boolean)
 const info={
  pair:/差分/,usb:/差分/,pcie:/差分/,ddr:/差分/,via:/疑似地孔/,branch:/几何分岔|同网器件焊盘/,
  cross:/投影相交/,pins:/同网器件焊盘/,return:/投影相交/,stub:/几何分岔/,source:/同网器件焊盘/,
  miso:/同网器件焊盘/,learn:/同网器件焊盘/,decouple:/同网器件焊盘/
 }
 if(info[key])for(const x of ext)if(info[key].test(x))compact+=x+'。'
 if(/多长|读数|线长多少|总长多少|报.{0,4}长度/.test(q))compact=full
 return {...row,board:compact,observed:full}
}
