// One manually labeled query per built-in topic. This is a small development set,
// not a statistical estimate for production hardware or end-to-end answer quality.
import assert from 'node:assert/strict'
import {localIndex} from '../runtime/coach/search.mjs'
import {builtins} from '../runtime/coach/corpus.mjs'

const examples={
 speed:'方波一秒只重复几万次，IO 翻转很陡，为什么末端还能看到反射？',
 electric:'铜箔尺寸相同，改频率以后两端的相位关系为什么会变？',
 flight:'从发送器到接收器飞行时间怎么求，板子跨了三层？',
 return:'数字信号正下方的地平面中间开槽，电流会怎么绕？',
 cross:'两层板顶面和背面各有一条线，俯视呈十字，能判断它们接触了吗？',
 stack:'六层板的第三层走地址信号，怎么找离引线最近的那一面铜？',
 via:'时钟换层的地方，为什么旁边还要放一颗连接上下地面的孔？',
 switch:'信号换层后原来的 GND 参考改成电源面，一个地孔就够吗？',
 decouple:'供电旁路电容焊盘离芯片很近，但地端接到很远处才落孔，会影响吗？',
 current:'发热和电压损失都有限制，一条电源铜线怎样确认能供多少安？',
 impedance:'板厂问我要单端控阻截面，光给导体宽度够不够？',
 ohm:'板子没上电，拿表笔量出的欧姆值和走线的特性阻抗是什么关系？',
 pair:'差分两根同网铜长几乎一致，收端到达时间还会不一样吗？',
 usb:'USB2.0 的 D+ 自己要做到九十欧姆吗？',
 pcie:'PCI Express 插槽走线能直接套用另一块主板的间距吗？',
 miso:'从串行 Flash 读数据时，MISO 的匹配电阻应该挨着谁？',
 source:'已知输出等效阻抗和传输线阻抗，怎么初选串联电阻？',
 branch:'时钟网一分二，软件求出的所有铜线长度可以直接拿去算到任一负载的时间吗？',
 stub:'通孔只走到第二层，剩下那截没用的孔壁需要背钻吗？',
 rgmii:'千兆以太网 PHY 和 MAC 的收发时钟偏移会不会重复设置？',
 ddr:'内存 DQ 相对哪一组 DQS 做延迟匹配？',
 timing:'采样沿过后数据需要继续稳定多久，和建立时间有什么不同？',
 drc:'所有布线规则都打勾了，可以跳过接收端信号质量验证吗？',
 boundary:'能否替我移动走线、保存工程并提交生产？',
 pins:'这根线上有两颗 IC 的焊盘，可以推断具体哪个引脚输出信号吗？',
 selection:'为什么点中的那段比编辑器统计的整网短很多？',
 learn:'刚从普通双层板转过来，想找一条简单信号开始练手。',
 ring:'把示波器探头的鳄鱼地夹换成短弹簧，过冲就没了，怎么回事？',
 xtalk:'一根静止的线在邻线翻转时受干扰，并排走了很长一段，怎么改？',
 emi:'辐射发射在某个频段超出限值，应从哪里开始定位噪声？',
 smps:'同步 Buck 的输入电容和开关管怎么摆才能减小大电流环路？',
 protection:'高速连接器到 TVS 有一段很长的岔线，对静电泄放有什么影响？',
 i2c:'开漏 SDA 的上升沿太慢，应该怎样复核上拉电阻和总线电容？',
 can:'多节点 CAN 主干每台设备都要装终端电阻吗？'
}
assert.deepEqual(Object.keys(examples).sort(),builtins.map(x=>x.id).sort())
// Alternative phrasings added after vocabulary work. Keep them separate from development queries.
const extra={
 return:'高频电流一般沿着信号脚下的哪条路回去？',
 speed:'慢速控制口输出的是几纳秒的边沿，会有传输线效应吗？',
 current:'大电流从连接器拉出来，焊盘边上缩成一小截细线，要怎么评估？',
 decouple:'旁路电容的地端通过一段细长铜线接到过孔，会让滤波变差吗？',
 branch:'同一根线从中央分叉给几个芯片，应该算哪一截的飞行时间？',
 source:'驱动器后面那颗阻尼电阻取多大比较合适？',
 pair:'正负两线长度完全相等，过孔数量不一样，还有到达偏差吗？',
 impedance:'我想做五十欧的走线，你还需要板厂提供哪些参数？',
 xtalk:'两路数字线挨着走得很长，拉开一点会改善互相影响吗？',
 via:'SCLK 从第一层打孔到最后一层，地层之间怎么给返回电流接续？',
 ddr:'DDR4 地址命令和数据线能不能放在一组里一起绕长？',
 miso:'单片机和串行存储器之间，读方向的源端串联电阻放哪一头？',
 ohm:'测到只有零点几欧，为什么图纸上却要求五十欧？',
 timing:'采样时刻以前要留多长的数据稳定窗口？',
 smps:'DC/DC 的 SW 网络做大面积铺铜是否容易产生噪声？',
 drc:'EDA 检查都通过了，还要实际看接收端眼图吗？'
}
const index=localIndex({includePrivate:false})
async function evaluate(group){
 const summary={lexical:[0,0],dense:[0,0],hybrid:[0,0]}
 for(const [key,q] of Object.entries(group)){
  const {hits,stats}=await index.search(q,builtins.length)
  assert.equal(stats.denied,0)
  for(const [kind,field] of [['lexical','lexical'],['dense','similarity'],['hybrid','score']]){
   const ranked=hits.slice().sort((a,b)=>b[field]-a[field]||a.id.localeCompare(b.id))
   const position=ranked.findIndex(d=>d.id===key)+1
   if(position===1)summary[kind][0]++
   if(position<=3)summary[kind][1]++
   if(kind==='hybrid'&&position!==1)console.log(key,'rank',position,'top3',ranked.slice(0,3).map(x=>x.id))
  }
 }
 console.log('questions',Object.keys(group).length,'[top1, top3]',summary)
}
try{
 await evaluate(examples)
 await evaluate(extra)
}finally{index.close()}
