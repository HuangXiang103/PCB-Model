"""Original Chinese SFT examples and generated geometries. No user projects."""
from pathlib import Path
from random import Random
import json
HERE=Path(__file__).resolve().parent
PROF=json.loads((HERE.parent/'runtime/profile.json').read_text('utf8'))
SYS=PROF['system']
def case(q,a,b='',system=SYS,group='board',history=None):
    return {'q':q,'a':a,'board':b,'system':system,'group':group,'history':history or []}
def fmt(i):return ('%.3f'%i).rstrip('0').rstrip('.')
def make_board(net,layer,d,w,total,via,stack=4,more='',num=1):
    return f'{stack} 层板。选中 {net}，{layer}{num} 段，合计 {fmt(d)} mm，线宽 {fmt(w)} mil。同网平面铜长 {fmt(total)} mm，过孔 {via} 个。'+more
def textbook():
    rng=Random(320)
    for fname in ('fundamentals','interfaces','practice'):
        for line in (HERE/(fname+'.txt')).read_text('utf8').splitlines():
            if not line or line.startswith('#'):continue
            q,a=line.split('|')
            yield case(q,a,system='' if rng.random()<.24 else SYS,group=fname)

def layouts(n=12,seed=123):
    r=Random(seed)
    nets=['SCK','SPI2_CLK','SD_CLK','DISP_SCL','SPI0_SCK','QSPI_CLK','CAM_PCLK','MEM_CLK','ADC_SCLK','EXP_CLK','SCLK_A','ETH_REFCLK','CLK_24M','EXT_CLK','OSC_OUT','SPI_CLK','BOOT_SCK','LCD_PCLK','MCU_SCLK','DSP_CLK','SPI3_SCK']
    for i in range(n):
        net=nets[(i+seed)%len(nets)]
        f=r.choice(['LED_K','LED_R','RESET_N','UART_TX','FAN_EN','GPIO12','3V3','KEY1','I2C_SDA'])
        w=r.choice([4,4.5,5,5.5,6,6.5,7,8,9,10,12])
        d=r.randint(80,1530)*.01
        total=d+r.randint(210,6200)*.01
        v=r.choice([0,1,2,3,4])
        layer=r.choice(['顶层','底层'])
        other='底层' if layer=='顶层' else '顶层'
        L=r.choice([2,4,6])
        def b(extra='',layers=L,vias=v):return make_board(net,layer,d,w,total,vias,layers,extra)
        prompt=r.choice(['投影交叉了，是不是短路？','这两个网打架了？','交点一定割地了吗？','这条时钟走得对吗？','帮我判断一下下方地铜。','为什么提示这个交点？','隔层的线要紧吗？'])
        extra=f'所选线段与{other} {f} 有 1 处投影相交。'
        a=[f'{net} 和 {f} 在不同层，投影相交不能证明短路或地铜断开。重铺铜后切到{other}，检查 {f} 周围的避让间隙是否迫使 {net} 的回流绕行。',
        f'先看 {net} 与 {f} 交点附近的实际铜皮。{other}的 {f} 可能在地铜里留下间隙，但只凭投影还无法判断。重建铺铜，沿 {net} 反向检查地铜能否连续返回。',
        f'这里需要核对的是 {net} 的回流路径。异层交叉本身不能说明短路。切到{other}看 {f} 两侧的地铜，若间隙横穿主要回流区域，优先尝试移开 {f}。'][i%3]
        yield case(prompt,a,b(extra,2,0),group='crossing')
        q=r.choice(['多长？','我选的是哪根线？报一下所在层和线宽。','这段多长多宽？','现在选到的这段和整网有多长？','这段过孔和铜长怎么读？'])
        a=[f'选中的是 {net} 的{layer}线段，长 {fmt(d)} mm，宽 {fmt(w)} mil。同网平面铜长共 {fmt(total)} mm，整网有 {v} 个过孔。总长可能包含支路。',
        f'{net} 选中段位于{layer}，长 {fmt(d)} mm、宽 {fmt(w)} mil。同网合计 {fmt(total)} mm，过孔 {v} 个。核算时延前先确认两端引脚之间的实际路径。',
        f'你选中的 {net} 在{layer}，这段是 {fmt(d)} mm，线宽 {fmt(w)} mil。{fmt(total)} mm 是整网平面铜长，可能含分支，未计孔内竖向长度。'][i%3]
        yield case(q,a,b(),group='facts')
        q=r.choice(['这段达到 50 欧了吗？','直接报一下这根线的真实阻抗。','多少欧姆？','这个宽度满足 50 Ω 吗？','线宽要改成多少？'])
        a=[f'已知 {net} 在{layer}，线宽 {fmt(w)} mil。还缺参考面距离、介电常数、成品铜厚和阻焊参数。先拿板厂叠层按{layer}截面求解，再对照目标阻抗。',
        f'仅凭 {net} 的 {fmt(w)} mil 线宽无法确定阻抗。先确认{layer}最近的连续参考面和介质厚度，再结合材料、铜厚与阻焊计算，请板厂复核。',
        f'现在只能确认 {net} 的{layer}线宽为 {fmt(w)} mil。请先取得板厂叠层，核对参考面、介质厚度、介电常数和成品铜厚，再计算这段的特性阻抗。'][i%3]
        yield case(q,a,b(),group='impedance')
        dd=r.choice([.38,.6,.82,1.1,1.34,1.8,2.1,2.53,3.2,4.5,5.4])
        ex=f'同网某过孔距最近疑似地孔 {fmt(dd)} mm（中心距）。'
        q=r.choice(['地过孔够近吗？','过孔要补一个 GND 吗？','这个换层有问题吗？','这个地孔能保证回流吗？','要打几颗地孔？'])
        a=[f'{net} 的 {fmt(dd)} mm 只是孔中心距，不能证明回流已接通。先确认换层前后的主要参考面，再看这颗地孔是否实际连接对应地层。若两面同为地，可考虑缩短转换路径。',
        f'不能只靠 {fmt(dd)} mm 判定。先在 {net} 的换层处查看两侧参考面和地孔层对。若从地参考切到电源参考，单独加地孔不能完成回流转换，优先调整路径。',
        f'先看 {net} 换层前后分别参考什么。最近疑似地孔距信号孔 {fmt(dd)} mm，还需核对它接入的平面。若都是同一地网的不同参考层，尽量让连接两层的地孔靠近信号孔。'][i%3]
        yield case(q,a,b(ex,r.choice([4,6]),r.choice([1,2,3])),group='via')
        ex='同网检测到 1 处几何分岔，端点用途未知。'
        q=r.choice(['用整网长算时延靠谱吗？','帮我算驱动到接收端延时。','这个支路是残桩吗？','能拿这个总长去等长吗？'])
        a=[f'{net} 有几何分岔，{fmt(total)} mm 可能把多条支路都算进去了。先高亮该网，沿驱动端到目标接收端逐段确认路径，再用各层传播速度计算时延。分支末端的用途也要核实。',
        f'先查清 {net} 的分岔通向哪个焊盘或负载。几何分岔不能证明存在开路残桩，整网 {fmt(total)} mm 也不等于单一路径。按实际收发端拆开后再核算延迟。'][i%2]
        yield case(q,a,b(ex),group='branch')
        base=r.choice(['USB0_D','USB_HS_','USBD','D_USB','USB1_D','HS_D','USB2_D','USB_DEV_'])
        dp=base+'P'
        dn=base+'N'
        delta=r.choice([.13,.17,.22,.28,.34,.48,.52,.61,.78,.84,1.12,1.54])
        ex=f'EDA 已定义差分对，另一网 {dn}，两网平面总铜长相差 {fmt(delta)} mm。'
        q=r.choice(['差分已经合格了吗？','帮我看这对线要不要绕蛇形。','USB 这点长度差够不够？','现在应该补多少长度？'])
        a=[f'{dp} 和 {dn} 的平面总铜长差为 {fmt(delta)} mm。先确认两侧是否是相同端点间的完整路径，再比较换层、过孔和实际延迟。按接口偏斜预算决定是否补偿。',
        f'先别急着补线。{dp} 与 {dn} 的 {fmt(delta)} mm 是整网平面铜长差，尚未计入孔内和封装延迟。先对照两条路径的层别及参考面，再用接口时序预算判断是否需要局部补偿。'][i%2]
        yield case(q,a,make_board(dp,layer,d,w,total,v,L,ex),group='pair')
        q=r.choice(['这段线最值得先查什么？给我一个具体操作。','会双层板，带我一步步看这条。','我画完这段了，帮我瞅瞅。','跟着我画，下一步做什么？'])
        if L==2:
            a=f'先查 {net} 的回流。选中段在{layer}，重建铺铜后切到{other}，沿这 {fmt(d)} mm 的投影看地铜是否连贯。遇到间隙时，试着找一条让回流少绕路的走法。'
        else:
            a=f'先确认 {net} 的{layer}走线主要参考哪一层。打开板厂叠层，找离它最近的连续平面，再沿选中段的投影检查开槽与避让。仅凭 {L} 层板还不能确定参考网。'
        yield case(q,a,b(),group='coach')
        rail=r.choice(['VCC_IN','+3V3','VDDIO','VBUS','VCC5V','+1V8','VDD_CORE','VDD33','VBAT','VCC_12V'])
        q=r.choice(['这个线宽够带负载吗？','能过多少电流？','这根电源线先查啥？','电源够用吗？','两安培能行不？'])
        a=[f'{rail} 选中段宽 {fmt(w)} mil。先高亮整条供电路径，找比这段更窄的缩颈和过孔。还需要负载电流、成品铜厚、允许温升和压降，才能判断载流能力。',
        f'只看 {rail} 的 {fmt(w)} mil 宽度还无法确定允许电流。先找到从电源到负载最窄的铜段，连同过孔和回流一起核对。再按铜厚、环境温度、持续电流及允许温升验算。'][i%2]
        yield case(q,a,make_board(rail,layer,d,w,total,v,L),group='rail')
        if i%2==0:
            q=r.choice(['地走线有啥问题？','这段地线用不用加宽？','地线够不够？'])
            a=f'选中的是 GND 的{layer}走线，宽 {fmt(w)} mil。先确认它承担哪一段回流，查看附近是否还有连通的地铜和地孔。仅凭这段宽度或整网铜长无法判断回路质量。'
            yield case(q,a,make_board('GND',layer,d,w,total*3,v+4,L),group='ground')
def extras():
    for z,rd in [(50,23),(48,16),(60,22),(52,24),(50,31),(55,20)]:
        yield case(f'点对点高阻接收，线阻抗 {z} Ω，驱动输出电阻 {rd} Ω，串联电阻怎么选？',f'近似源端匹配的初值为 {z}−{rd}={z-rd} Ω。把候选电阻靠近驱动引脚放置，再用实际负载和驱动模型复核接收端过冲与建立保持时间。',group='calc')
    for d,s in [(36,150),(68,170),(84,140),(20,160),(54,180),(60,150)]:
        yield case(f'均匀走线 {d} mm，速度 {s} mm/ns，帮我算一下延迟。',f'单程为 {d} ÷ {s} = {fmt(d/s)} ns，往返约 {fmt(2*d/s)} ns。这里按一条均匀路径估算，未计过孔和器件。下一步拿最快边沿与往返延迟比较。',group='calc')
    for name in ('SCK','SD_CLK','CLKOUT','FLASH_CLK','TX_CLK','MCLK'):
        old=[['这段先看哪里？',f'先看 {name} 下方的参考面，检查有无分割或地铜间隙。']]
        yield case('如果确实有缝呢？',f'先试着把 {name} 移到整段都有连续参考面的位置，或调整造成缺口的走线。改完重建铺铜，再沿投影检查回流是否仍需绕行，最后复核路径延迟。',history=old,group='follow-up')
    for name in ('FLASH_MISO','SPI_RX','DATA_OUT','MISO1'):
        yield case('那 33 欧行吗？',f'{name} 还缺走线阻抗和实际驱动端的输出阻抗，不能直接定成 33 Ω。若为点对点高阻接收，先用两者之差估算，再用接收波形与时序验证。',history=[['这条线的串阻放哪？',f'{name} 若做源端串联端接，电阻应靠近实际驱动端。']],group='follow-up')
def trainset():
    return [*textbook(),*layouts(),*extras()]
if __name__=='__main__':
    from collections import Counter
    print(Counter(a['group'] for a in trainset()),len(trainset()))
def enhanced():
    import re
    rules=json.loads((HERE.parent/'runtime/principles.json').read_text('utf8'))
    facts={key:s for key,_,s in rules}
    rng=Random(4327)
    def anchored(e,key):
        return {**e,'system':SYS+'\n核对依据\n'+facts[key],'group':'ref-'+key}
    mapping={'crossing':'cross','facts':'selection','impedance':'impedance','via':'via','branch':'branch','pair':'pair','rail':'current','ground':'return'}
    def guess(e):
        if e['group'] in mapping:return mapping[e['group']]
        keys=[k for k,p,text in rules if re.search(p,e['q'],re.I)]
        return next((key for key in ['boundary','drc','rgmii','miso','source','switch','decouple','current','branch','ohm','cross','stub','protection','ddr','smps','speed','flight','via','unit','impedance','xtalk','emi','ring','usb','pair','timing','return','stack','learn','scope'] if key in keys),None)
    base=trainset()
    yield from base
    for e in base:
        key=guess(e)
        if key and not e['board'] and rng.random()<.73:
            yield anchored(e,key)
    for row in (HERE/'transfer.txt').read_text('utf8').splitlines():
        if not row:continue
        key,q,a=row.split('|')
        e=case(q,a,group='special-'+key)
        yield e
        yield anchored(e,key)
    for e in layouts(9,1059):
        key=guess(e)
        if e['group']=='coach':key='stack' if '2 层板' not in e['board'] else 'return'
        if key:yield anchored(e,key)
    for k in ['impedance','source','speed','cross','pair','decouple','switch','via','branch','miso','current','drc','stack','flight','return','timing','rgmii','ddr','stub','ohm','usb','xtalk','ring']:
        options=[e['q'] for e in base if guess(e)==k and not e['board']]
        if not options:continue
        yield anchored(case(rng.choice(options)+'用一句话概括。',facts[k]),k)
def current():
    import os
    if os.environ.get('PCB_CURRICULUM')=='focus':
        from focus import focused
        return list(focused())
    if os.environ.get('PCB_CURRICULUM')=='workshop':
        from workshop import workshop
        return list(workshop())
    if os.environ.get('PCB_CURRICULUM')=='contrast':
        from drills import syllabus
        return list(syllabus())
    return list(enhanced())
