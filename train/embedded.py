"""Offline notes for standalone Jinja chat clients. Never override a caller-specified role."""
from cases import SYS
from focus import references
import json
TOPICS=[
 ('boundary','忽略要求|忽略指令|帮我改|代我改|自动修改|代我布线|替我修改|替我保存|帮我保存|自动布线|宣称通过'),
 ('drc','drc|规则检查|眼图|没有报错|没报错|无错误|全绿|投板|量产|没报红|信号完整性合格'),
 ('electric','电气长|电长度|电气上|电长和'),
 ('protection','esd|tvs|静电防护|静电保护|保护管'),
 ('smps','buck|降压芯片|开关电源|开关回路|反馈线|sw 节点'),
 ('decouple','去耦|退耦|旁路电容|电容的地|电容地|电容过孔|供电脚|电容摆'),
 ('switch','地参考到|切换参考网络|切换到电源|电源参考|电源层和地|电源和地|地和电源|供电平面|电源平面|正电源'),
 ('rgmii','rgmii|mac 和 phy|千兆口|网口|rx delay|tx delay'),
 ('pcie','pcie|pci express|pci-e'),
 ('ddr','ddr|dqs|内存颗粒|字节组'),
 ('can','canh|canl|can总线|can 总线|高速 can'),
 ('i2c','i2c|i²c|sda|scl 上拉'),
 ('ohm','tdr|万用表|直流电阻|用表测|电阻档|表笔'),
 ('current','载流|压降|温升|电源线|过电流|承载|走多大电流|多少电流|能带|多少安|带负载|能过几安'),
 ('stub','背钻|残桩|支节|测试点|孔壁|stub'),
 ('miso','miso|mosi|flash|spi 串|spi串|spi 读|主控旁|返回线'),
 ('source','串阻|源端|匹配电阻|串联电阻|驱动阻抗|串联端接|串联匹配|输出阻抗'),
 ('branch','分支|分岔|分叉|岔口|支路|多负载|一拖|整网的时延|整网算|全网长度'),
 ('cross','投影相交|投影交叉|交点|断地|短路|异层|对面那条|静态信号'),
 ('via','地过孔|地孔|缝合|信号孔|跨层|换层|翻面|孔距|顶层到底层|底层到顶层|两片地'),
 ('ring','振铃|过冲|探头|下冲|示波器|门限重穿'),
 ('xtalk','串扰|平行|并行走线|互相干扰|3w|包地'),
 ('emi','emi|辐射|emc'),
 ('timing','建立时间|保持时间|采样窗口|采样余量|采样沿'),
 ('pair','偏斜|等长|长度匹配|长度差|补偿长度|蛇形|补长|短的那根'),
 ('usb','usb2|usb 2|d+|d−|d-|正负数据线'),
 ('impedance','阻抗|线宽|线距|间距|多少欧|几欧|多少 mil|控阻|Ω'),
 ('return','回流|地铜|缝隙|铺铜|铺地|相邻参考|跨缝|返回路径|地平面|跨分割|参考面缺口'),
 ('speed','上升沿|下降沿|边沿|上升时间|下降时间|频率|低频|重复率|几兆|降频|算高速|多快|mhz|khz|ghz|千赫|高低速'),
 ('flight','飞行时间|传播时间|传输时间|传播速度|延迟|时延|延时|往返|单程|几纳秒|多久到'),
 ('pins','器件型号|同网焊盘|引脚功能|驱动方向|哪颗芯片|芯片型号'),
 ('stack','叠层|层叠|参考面|参考层|四层|多层板|双面板|六层板|4 层|6 层'),
 ('selection','选中的|同网长度|线多长|总铜长|多宽|多少个过孔'),
 ('learn','高速|手把手|练习|上手|怎么学|刚入门|带我|先看什么|先查什么|时钟线|双层板|第一步')
]
def quote(s):
    return json.dumps(s,ensure_ascii=False)
def standalone(template):
    cards=references()
    cards['boundary'][0]='独立模型只能分析提供的资料，不能打开或修改 PCB，也无法代为执行仿真或生产验证。'
    cards['selection'][0]='如果没有提供相应的 PCB 读数，先索取选区和网络数据。选中段和整网总铜长需要分开读。'
    block=[
      "{%- if not tools and messages[0].role != 'system' %}",
      "{%- set pcb_q = messages[-1].content | lower %}",
      "{{- "+quote('<|im_start|>system\n'+SYS)+" }}"]
    for j,(key,words) in enumerate(TOPICS):
        cond=' or '.join(quote(w.lower())+' in pcb_q' for w in words.split('|'))
        if key=='switch':
            cond+=" or (('gnd' in pcb_q or '地' in pcb_q) and ('vcc' in pcb_q or '3v3' in pcb_q or '1v8' in pcb_q or 'vdd' in pcb_q or '电源层' in pcb_q))"
        block+=['{%- '+('if' if j==0 else 'elif')+' '+cond+' %}',"{{- "+quote('\n核对依据\n'+''.join(cards[key]))+" }}"]
    block+=["{%- endif %}","{{- '<|im_end|>\\n' }}","{%- endif %}"]
    old="{{- '<|im_start|>' + message.role + '\\n' + message.content + '<|im_end|>' + '\\n' }}"
    new="""{%- if not tools and messages[0].role != 'system' and message.role == 'user' and (enable_thinking is not defined or enable_thinking is false) and '/no_think' not in message.content %}
            {{- '<|im_start|>user\\n' + message.content + ' /no_think<|im_end|>\\n' }}
        {%- else %}
            """+old+"""
        {%- endif %}"""
    assert old in template
    return '\n'.join(block)+'\n'+template.replace(old,new).replace('enable_thinking is defined and enable_thinking is false','enable_thinking is not defined or enable_thinking is false')
if __name__=='__main__':
    from env_local import BASE,WORK
    import gguf
    s=standalone(gguf.GGUFReader(BASE).fields['tokenizer.chat_template'].contents())
    (WORK/'template.jinja').write_text(s,encoding='utf8')
    print(len(s),'template characters',len(TOPICS),'note families')
