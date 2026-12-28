"""Targeted adaptation with a short, question-specific selection and locally sourced teaching facts."""
import json,re
from random import Random
from cases import HERE,SYS,PROF,case,enhanced
from workshop import lessons,workshop
from drills import syllabus
def references():
    return {k:[point,first,check] for k,note,point,first,check,_ in lessons()}
def narrow(board,key):
    if not board or key=='selection':return board
    start=board.split('，合计 ')[0]
    parts=board.split('。')
    if len(parts)<3:return board
    if key in ('impedance','current'):
        return start+'，线宽 '+parts[1].split('线宽 ')[-1]+'。'
    if key in ('cross','branch','pair','pins','via','stub','ddr','pcie','usb'):
        return start+'。'+'。'.join(parts[3:])
    return start+'。'
def focused():
    bank=references()
    r=Random(62301)
    seen=set()
    refsys=lambda tag:SYS+'\n核对依据\n'+''.join(bank[tag])
    def emit(x):
        fp=x['system'],x['board'],x['q'],str(x['history'])
        if fp in seen:return
        seen.add(fp)
        yield x
    for key,note,point,first,check,qs in lessons():
        for i,q in enumerate(qs):
            # Grounded examples require concise synthesis, including a second action when requested.
            q=q+'？'
            example=point+(first if i%2 else check)
            if key in ('miso','speed','drc','source','via','pair','branch','current','switch','ddr','rgmii','flight','decouple','electric'):
                if key in ('miso','source','via','ddr','rgmii','decouple','switch'):example=point+first
                elif key in ('pair','speed'):example=point+check
                elif key=='current':example=point+first+check
                elif key=='drc':example=point+check
            yield from emit(case(q,example,group='basic-'+key))
            if i%3==0:yield from emit(case(q,example,system=refsys(key),group='note-'+key))
    for x in workshop():
        key=x['group'].removeprefix('clinic-')
        if key not in bank or not x['board'] or '\n核对依据\n' not in x['system']:continue
        p,f,v=bank[key]
        board=narrow(x['board'],key)
        if x['history']:
            if r.random()<.46:continue
            # No reuse of the previous sentence in a second-step answer.
            result=v if x['history'][0][1].endswith(f) else f
            if key in ('via','return','cross','pair','impedance','current','pins') and r.random()<.52:
                name=board.split('选中 ')[1].split('，')[0]
                result='针对 '+name+'，'+result
        else:
            text=x['a']
            lead=text.split('。')[0]+'。'
            if not (re.match(r'[A-Z0-9_]+ ',lead) and any(k in lead for k in ('选中段宽','有','中心距','平面总铜长相差','分别','分处')) and '整网' not in lead):lead=''
            if key=='selection':
                result=x['a']
            elif key=='miso':
                result=p+f
            elif key in ('pair','speed','ddr','via','current','cross','branch','return','source','impedance','switch'):
                result=lead+p+(v if key in ('pair','speed','return','via') else f)
                if key in ('current','switch','branch','via','speed') and r.random()<.5:result=lead+p+f+v
            else:result=lead+(p+f if r.random()<.6 else f+v)
        # Numerical observations must correspond to data actually placed in this question.
        if board and key=='selection' and 'mm' in result and 'mm' not in board:continue
        yield from emit(case(x['q'],result,board,refsys(key),'focus-'+key,x['history']))
    for x in enhanced():
        if x['group'] in ('facts','calc','fundamentals','interfaces','practice','follow-up') or (x['group'].startswith('special-') and '\n核对依据\n' not in x['system']):
            if x['system']=='' and r.random()<.6:x={**x,'system':SYS}
            yield from emit(x)
    for x in syllabus():
        if x['group'].startswith('practice-') and (r.random()<.65 or x['group'] in ('practice-miso','practice-speed','practice-electric','practice-via')):
            yield from emit(x)
    for i in range(28):
        # Exercise generalization to units and questions with numbers but no propagation velocity.
        net=r.choice(['ADC_CK','SCK_DISPLAY','LATCH_A','MB_CLK','CLK2','CTRL_IO','CPU_SCLK'])
        span=r.randint(11,110)
        f=r.randint(1,45)
        q=r.choice([f'输出 {f} MHz，布了 {span} mm，能否忽略反射？',f'频率 {f} MHz，经过 {span} mm 铜线，算高速信号么？',f'{f} MHz 的 SPI 时钟线绕了 {span} mm，怎么判断快慢？'])
        b='' if not i%3 else f'4 层板。选中 {net}，顶层1 段。'
        ans=f'{f} MHz 只表示重复频率，不能判断边沿快慢。先查驱动端最快边沿和这层线的传播速度，再把 {span} mm 路径的往返延迟与边沿时间比较。'
        yield from emit(case(q,ans,b,refsys('speed') if i%2 else SYS,'frequency'))
if __name__=='__main__':
    from evalset import valid,test
    allrows=list(focused())
    samples=list(valid())+list(test())
    for k in ('q','a'):
        assert not {t[k] for t in allrows}&{t[k] for t in samples}
    print(len(allrows),'distinct q',len({x['q'] for x in allrows}),'boards',sum(bool(x['board']) for x in allrows),'followup',sum(bool(x['history']) for x in allrows))
    for x in allrows:
        if x['group'].startswith('focus-'):
            nums=set(re.findall(r'[\d.]+ (?:mm|mil)',x['a']))
            if not nums.issubset(set(re.findall(r'[\d.]+ (?:mm|mil)',x['board']))):raise ValueError(x)
    (HERE.parent/'runtime'/'reference.json').write_text(json.dumps(references(),ensure_ascii=False,indent=2),encoding='utf8')
