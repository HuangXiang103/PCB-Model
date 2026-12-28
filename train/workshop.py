"""Training set for action-oriented explanations. Synthetic geometry and authored knowledge only."""
from cases import case,fmt,HERE,make_board,SYS,PROF,enhanced
from random import Random
import json
def lessons():
    for line in (HERE/'workshop.txt').read_text('utf8').splitlines():
        if line.startswith('#') or not line.strip():continue
        tag,guide,point,step,verify,questions=line.split('|')
        yield tag,guide,point,step,verify,questions.split('~')
def cardset():
    return {key:note for key,note,*_ in lessons()}
def make_case(seed=69175):
    r=Random(seed)
    def choose(s):return r.choice(s.split('~'))
    def example(tag):
        groups={
          'speed':'MCU_SCK~XO_CLK~SYNC_A~CLK_REF~OUT0~PCLK_1','pair':'SER0_P~DIFF_A_P~LVDS0_P~CLK_OUT_P',
          'usb':'USB_DP~U_DEV_DP~USB1_DP~USB_DATA_P','pcie':'PEX_TX0_P~PCIE_RX_P~PCIe_TX1_P~PCIE_TX2_P',
          'miso':'MISO~FLASH_MISO~SPI_A_MISO~SPI_RXD~SPI3_MISO','current':'VDD_SYS~VCC_3V3~VIN_5V~PWR_IN~VBAT~SYS_VDD',
          'rgmii':'RGMII_TXC~PHY_RXD2~RXC_PHY~GMII_RXD_0~ETH_TXC','ddr':'DDR_DQS1_P~DRAM_DQ2~MEM_DQS3_N~DDR4_DQ13~SDRAM_DQS2_P',
          'decouple':'CPU_3V3~VDDIO~VDD~VCC~VCCA~VDD_MCU','smps':'SW_1~VREG_IN~FB_0~VIN_SW~BUCK_IN',
          'i2c':'I2C_SDA~SCL~SDA_1~I2C2_SCL','can':'CAN0_H~CANH~CAN_L~CAN2H','protection':'USB_DM~DATA_P~USB_DP~PORT_RX',
          'learn':'SCLK_A~OSC_CLK~CAM_PCLK~SPI_CLK~MCLK~CTRL_CK'}
        net=choose(groups.get(tag,'SCK_A~CLK_IN~GPIO_41~SYS_CLK~DATA_OUT~DISP_CK~SCLK_B~CLK_EXT~IO_DRV~CAM_D3~TCLK~SPI_CK~AUX_CLK'))
        w=r.choice((5,5.1,5.5,6,6.2,7,7.5,8,10)) if tag not in ('current','decouple') else r.choice((8,12,15,18,20,25,33,40))
        layers=2 if tag=='cross' else r.choice((4,4,6,8))
        vias=r.randint(1 if tag=='via' else 0,3)
        d=r.randint(183,2315)/100
        total=d+r.randint(3,63)+r.randint(1,9)*.01
        layer=choose('顶层~底层')
        opposite='底层' if layer=='顶层' else '顶层'
        more=''
        lead=net+' 的选中段位于'+layer+'。'
        if tag=='cross':
            other=choose('LED_PWM~FAN_EN~KEY_A~IO_RST~LED_K~CTRL_EN~LCD_CS')
            more=f'所选线段与{opposite} {other} 有 1 处投影相交。'
            lead=f'{net} 和 {other} 分处{layer}和{opposite}。'
        if tag=='branch':
            more='同网检测到 1 处几何分岔，端点用途未知。'
            lead=f'{net} 的同网总铜长为 {fmt(total)} mm，检测到几何分岔。'
        if tag in ('pair','pcie','usb'):
            delta=fmt(r.randint(1,234)/100)
            other=net[:-1]+('M' if net.endswith('DP') else 'N')
            more=f'EDA 已定义差分对，另一网 {other}，两网平面总铜长相差 {delta} mm。'
            lead=f'{net} 与 {other} 的平面总铜长相差 {delta} mm。'
        if tag=='via':
            dist=fmt(r.randint(19,321)/100)
            more='所选段端点的过孔距最近疑似地孔 '+dist+' mm（中心距）。'
            lead=f'{net} 读到的 {dist} mm 只是中心距。'
        if tag in ('impedance','current'):lead=f'{net} 选中段宽 {fmt(w)} mil。'
        if tag=='pins':
            first='U'+str(r.randint(1,7))+'.'+str(r.randint(1,64))
            last=choose('R~U~J~TP')+str(r.randint(8,20))+'.'+str(r.randint(1,3))
            more=f'同网器件焊盘 {first}、{last}，引脚方向未知。'
            lead=f'{net} 的同网焊盘有 {first}、{last}。'
        if tag=='selection':
            lead=f'{net} 在{layer}，选中 {fmt(d)} mm，宽 {fmt(w)} mil。同网平面铜长 {fmt(total)} mm，过孔 {vias} 个。'
        return make_board(net,layer,d,w,total,vias,layers,more),lead
    defaults={'via','cross','pair','current','stack','learn','branch','return','ddr','miso','rgmii','usb','pcie','i2c','can'}
    for tag,guide,point,step,verify,questions in lessons():
        system=SYS+'\n核对依据\n'+guide
        for i,query in enumerate(questions):
            q=query+'？'
            def teach(question,a,b='',context=SYS,hist=None):
                return case(question,a,b,context,'clinic-'+tag,hist)
            # Training includes direct questions without a role or retrieval.
            yield teach(q,point+(step if i%2 else verify),'',SYS if i%4 else '')
            if i%2==0:yield teach(q,point+step if i%4 else step+verify,'',system)
            b,lead=example(tag)
            a=[lead+point+step,point+verify,lead+step+verify,point+step][i%4]
            yield teach(choose('我才开始学，~按这块板来看，~帮我想想，~我点了这段，~能带我查一下吗，~')+q,a,b)
            b,lead=example(tag)
            a=[point+step,lead+point+verify,step+verify,lead+point+step][i%4]
            yield teach(q,a,b,system)
            if i%2==0 or tag in defaults:
                # Practice answering a follow-up without parroting the previous answer.
                hist=[[q,point+step]]
                follow=choose('再具体些，做完以后怎么验证？~那我下一步具体查什么？~这一步我已经看过了，再往后呢？~怎么看这样有没有改善？~继续带我往下做。~刚才说的我明白了，接着呢？')
                yield teach(follow,verify,b,system,hist)
            if i%2==1:
                b,lead=example(tag)
                hist=[[q,point]]
                follow=choose('能结合我点的这一段说一个操作吗？~明白了，先带我做一步。~具体打开板子看哪里？~能直接给个动手检查的步骤吗？~帮我结合实物说得具体点。')
                yield teach(follow,lead+step,b,system,hist)
            if tag in defaults and i%2==0:
                b,lead=example(tag)
                question=choose('选定了，先从哪查？~你觉得最需要注意什么？~我想拿这根线练手。~现在这条线怎么样？~带我一步步查这条线。') if i%4 else PROF['default']
                yield teach(question,lead+point+step if i%4 else lead+step+verify,b,system)
        yield teach(questions[-1]+'？请用一句话讲重点。',point,'',system)
    # Previously unseen quantities, to avoid learning a frequency or length threshold.
    for i in range(48):
        freq=fmt(r.randint(1,740)/10)+' '+r.choice(['MHz','kHz'])
        length=fmt(r.randint(11,190)/10)+' cm'
        q=r.choice([f'时钟 {freq}，长度 {length}，这样算传输线吗？',f'信号才 {freq}，走了 {length}，可以不管反射吗？',f'我只知道 SPI 跑 {freq}，走线约 {length}，算不算高速？',f'输出频率 {freq} 可以当慢信号布线吗？'])
        answer=r.choice([f'{freq} 只是重复频率，还要看驱动端最快的上升和下降时间。查该层的传播速度，估算实际路径往返延迟，再把两者比较。', '现有条件还不足。低频也可能有很快的边沿。先查实际负载下最快边沿和这条路径的传播速度，再把边沿时间与往返延迟比较。','仅凭时钟频率无法判断。查驱动端最快边沿，与实际单路径的往返时间比较。若两者接近，就需要进一步检查反射与端接。'])
        yield case(q,answer,example('speed')[0] if i%2 else '',group='numerical-speed')
    for i in range(32):
        net=choose('VDD_3V3~VCORE~VIN_9V~VDD~VCC_A~VCC_5V')
        amps=fmt(r.randint(1,70)/10)+' A'
        w=r.choice((8,12,14,15,18,20,24,25,30))
        question=choose(f'这个线宽可以走 {amps} 吗~过 {amps} 电流压降大不大~能带 {amps} 负载吗~这段能不能扛 {amps}~这颗电源要输出 {amps} 应该留多宽')+'？'
        reply=r.choice([f'{net} 选中段宽 {w} mil，单凭这段无法判断能否承载 {amps}。沿整条供回路径找最窄处和换层孔，再按成品铜厚、散热条件、允许温升和压降核算。',f'仅凭 {w} mil 不能判定。先查供电和返回路径的最窄截面、过孔及成品铜厚。按 {amps} 和实际散热条件评估温升与压降，再带载验证。'])
        yield case(question,reply,make_board(net,'顶层',r.randint(1,16),w,r.randint(21,80),r.randint(0,3)),group='numerical-current')
    # Preserve earlier reading skills and less frequent topics.
    for e in enhanced():
        if not e['group'].startswith('ref-') and (e['group'] in ('facts','interfaces','practice','fundamentals','calc','follow-up') or r.random()<.55):yield e
def workshop():
    seen=set()
    for row in make_case():
        k=(row['system'],row['q'],row['board'],str(row['history']))
        if k in seen:continue
        seen.add(k)
        yield row
if __name__=='__main__':
    from evalset import valid,test
    rows=list(workshop())
    held=list(test())+list(valid())
    assert all(not ({r[k] for r in rows}&{r[k] for r in held}) for k in ['q','a'])
    print(len(rows),'unique questions',len({r['q'] for r in rows}),'history',sum(bool(r['history']) for r in rows),'board',sum(bool(r['board']) for r in rows))
    assert len(cardset())==len(list(lessons()))
    (HERE.parent/'runtime'/'notes.json').write_text(json.dumps(cardset(),ensure_ascii=False,indent=2),encoding='utf-8')
