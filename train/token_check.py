"""Unlabeled prompt plus masked response IDs, used to check template/token consistency."""
from features import splits,prompt,tokenizer,WORK
import json,sys
s=sys.argv[1] if len(sys.argv)>1 else 'valid'
t=tokenizer()
rows=[]
for row in splits()[s]:
    prefix=prompt(row)
    ids=t.encode(prefix).ids
    answer=t.encode(row['a']+'<|im_end|>').ids
    rows.append({'row':row,'text':prefix,'ids':ids,'answer':answer})
(WORK/('tokens-'+s+'.json')).write_text(json.dumps(rows,ensure_ascii=False),encoding='utf8')
print('encoded',s,len(rows),sum(len(r['answer']) for r in rows),'answer tokens')
