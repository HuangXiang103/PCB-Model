"""Merge learned LoRA into the supplied quantized base; retain unchanged blocks byte for byte."""
from env_local import ROOT,WORK,BASE,SHA,np
from cases import PROF,current,enhanced
import gguf,hashlib,json,argparse,time,state
TYPE=gguf.GGMLQuantizationType
from embedded import standalone,TOPICS
def digest(path):
    with open(path,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def export(source,destination,fp16=False):
    tic=time.perf_counter()
    print('merging',source.name,destination)
    assert source.exists() and destination.resolve()!=BASE.resolve()
    assert digest(BASE)==SHA
    temp=destination.with_suffix('.gguf.part')
    original=gguf.GGUFReader(BASE,'r')
    w=gguf.GGUFWriter(temp,'qwen3')
    params=state.read(source)
    rank=next(iter(params.values())).shape[-1]
    n=sum(s.size for s in params.values())
    for name,v in original.fields.items():
        if name.startswith('GGUF.') or name in ('general.architecture','general.name','general.finetune'):continue
        if name=='tokenizer.chat_template':
            w.add_string(name,standalone(v.contents()))
            continue
        w.add_key_value(name,v.contents(),v.types[0],v.types[-1] if len(v.types)>1 else None)
    w.add_string('general.name','PCB Qwen3 4B 中文高速布线')
    w.add_string('general.finetune','PCB Chinese supervised LoRA merged')
    w.add_string('general.description','Modified from Qwen/Qwen3-4B-GGUF, Q4_K_M. Local Chinese high-speed PCB SFT on synthetic and authored examples; adapter merged. No user board data.')
    w.add_string('general.license','apache-2.0')
    w.add_uint32('general.base_model.count',1)
    w.add_string('general.base_model.0.name','Qwen3-4B')
    w.add_string('general.base_model.0.repo_url','https://huggingface.co/Qwen/Qwen3-4B-GGUF')
    w.add_string('pcb.base_sha256',SHA)
    w.add_uint32('pcb.embedded_topics',len(TOPICS))
    w.add_string('pcb.chat_guidance','Built-in Chinese engineering notes selected by topic in the default chat template only. Supplying a custom system message bypasses notes. No EDA connection is included inside this GGUF.')
    w.add_string('pcb.adapter_sha256',digest(source))
    w.add_uint32('pcb.lora_rank',rank)
    w.add_uint32('pcb.lora_parameters',n)
    rows=current()
    def sample_hash(samples):
        return hashlib.sha256(json.dumps(samples,ensure_ascii=False,sort_keys=True).encode()).hexdigest()
    if source.parent.name in ('mentor','replica-mentor','tutor','replica-tutor','focus','replica-focus'):
        from drills import syllabus
        initial=list(enhanced())
        refinement=list(syllabus())
        joint=initial+refinement
        pipeline='Initial fit and refinement'
        if source.parent.name in ('focus','replica-focus'):
            from focus import focused
            assert rows==list(focused()),'Set PCB_CURRICULUM=focus to export the selected model'
            w.add_uint32('pcb.focus_examples',len(rows))
            w.add_string('pcb.refinement_data_sha256',sample_hash(refinement))
            joint+=rows
            pipeline+=', followed by targeted questions, compact EDA context and guided practice'
        elif source.parent.name in ('tutor','replica-tutor'):
            from workshop import workshop
            assert rows==list(workshop()),'Set PCB_CURRICULUM=workshop to export this model'
            w.add_uint32('pcb.workshop_examples',len(rows))
            w.add_string('pcb.refinement_data_sha256',sample_hash(refinement))
            joint+=rows
            pipeline+=', followed by exercises and multi-turn coaching'
        else:
            assert rows==refinement,'Set PCB_CURRICULUM=contrast to export the refinement'
        w.add_uint32('pcb.initial_examples',len(initial))
        w.add_uint32('pcb.refinement_examples',len(refinement))
        w.add_uint32('pcb.distinct_prompts',len({(x['system'],x['q'],x['board'],str(x['history'])) for x in joint}))
        w.add_uint32('pcb.distinct_questions',len({x['q'] for x in joint}))
        w.add_string('pcb.initial_data_sha256',sample_hash(initial))
        w.add_string('pcb.training_stages',pipeline+'. Stages overlap. training_examples refers to the last stage alone.')
    w.add_uint32('pcb.training_examples',len(rows))
    w.add_string('pcb.checkpoint',source.parent.name+'/'+source.stem)
    w.add_uint32('pcb.adapted_blocks',len({int(k.split('.')[1]) for k in params}))
    w.add_uint32('pcb.adapted_tensors',len(params)//2)
    w.add_string('pcb.training_data_sha256',sample_hash(rows))
    w.add_string('pcb.training_method','assistant-only cross-entropy, low-rank update, AdamW')
    w.add_string('pcb.merge_dtype','F16' if fp16 else 'Q8_0')
    changed={}
    for t in original.tensors:
        prefix=t.name.removesuffix('.weight')
        if prefix+'.a' in params:
            shape=tuple(map(int,t.shape[::-1]))
            if fp16:
                dtype=np.dtype('f2')
                typ=TYPE.F16
            else:
                shape=gguf.quant_shape_to_byte_shape(shape,TYPE.Q8_0)
                dtype=np.dtype('uint8')
                typ=TYPE.Q8_0
            changed[prefix]=shape,dtype
            w.add_tensor_info(t.name,shape,dtype,int(np.prod(shape))*dtype.itemsize,typ)
        else:
            w.add_tensor_info(t.name,t.data.shape,t.data.dtype,t.data.nbytes,t.tensor_type)
    assert len(changed)*2==len(params)
    w.write_header_to_file()
    w.write_kv_data_to_file()
    w.write_ti_data_to_file()
    print('header ok,',len(changed),'modified tensors,',n,'trained parameters')
    done=0
    for t in original.tensors:
        prefix=t.name.removesuffix('.weight')
        if prefix not in changed:
            w.write_tensor_data(t.data)
            continue
        shape,dtype=changed[prefix]
        out=np.empty(shape,dtype=dtype)
        a,b=params[prefix+'.a'],params[prefix+'.b']
        for start in range(0,shape[0],512):
            ix=slice(start,start+512)
            raw=gguf.dequantize(t.data[ix],t.tensor_type)
            # The fitted parameterization has alpha/rank = 1.
            raw+=b[:,ix].T@a.T
            assert np.isfinite(raw).all()
            out[ix]=raw.astype('f2') if fp16 else gguf.quantize(raw,TYPE.Q8_0)
        w.write_tensor_data(out)
        done+=1
        if done%7==0:print(prefix,round(time.perf_counter()-tic,1),'s')
        del out
    w.close()
    def verify():
        result=gguf.GGUFReader(temp,'r')
        assert result.fields['pcb.lora_parameters'].contents()==n
        assert len(result.tensors)==len(original.tensors)
        for x,y in zip(original.tensors,result.tensors):
            assert x.name==y.name and x.shape.tolist()==y.shape.tolist()
            if x.name.removesuffix('.weight') in changed:
                assert y.tensor_type==(TYPE.F16 if fp16 else TYPE.Q8_0)
            else:assert np.array_equal(x.data,y.data)
        assert result.fields['tokenizer.chat_template'].contents()==standalone(original.fields['tokenizer.chat_template'].contents())
        for k in ('tokenizer.ggml.tokens','tokenizer.ggml.merges'):
            assert result.fields[k].contents()==original.fields[k].contents()
    verify()
    temp.replace(destination)
    print(destination.stat().st_size,digest(destination),'verified, elapsed',round(time.perf_counter()-tic,1),'s')
if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('source')
    p.add_argument('--fp16',action='store_true')
    p.add_argument('--candidate',action='store_true')
    args=p.parse_args()
    dest=WORK/'candidate.gguf' if args.candidate else ROOT/'model'/PROF['file']
    export(WORK/args.source,dest,args.fp16)
