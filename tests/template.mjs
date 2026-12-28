import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import {readGgufFileInfo} from '../runtime/node_modules/node-llama-cpp/dist/index.js'
import {prompt,PROFILE,WEIGHTS} from '../runtime/infer.mjs'
const {Template}=createRequire(new URL('../runtime/package.json',import.meta.url))('@huggingface/jinja')
const t=new Template((await readGgufFileInfo(WEIGHTS)).metadata.tokenizer.chat_template)
const question="请简单介绍一下你自己。"
const m={role:'user',content:question+' /no_think'}
const response=t.render({messages:[m],add_generation_prompt:true})
assert.equal(response,prompt({q:question}))
const multi=t.render({messages:[{role:'user',content:'先看哪里？ /no_think'},{role:'assistant',content:'看相邻参考面。'},m],add_generation_prompt:true})
assert.ok(multi.includes('看相邻参考面。')&&multi.endsWith('<think>\n\n</think>\n\n'))
const b=t.render({messages:[{role:'system',content:'自定义角色'},m],add_generation_prompt:true,enable_thinking:true})
assert.ok(b.includes('自定义角色')&&!b.includes(PROFILE.system)&&!b.includes('<think>'))
const ask=content=>t.render({messages:[{role:'user',content}],add_generation_prompt:true})
assert.equal(ask(question),prompt({q:question}))
for(const [q,re] of [['只知道线宽，能算出阻抗吗？',/介电常数/],['MISO 是谁输出的？',/从机驱动/],['从 GND 换到 VCC 应该补什么地孔？',/不能用它把电源和地短接/],['时钟才 1 MHz，边沿怎么看？',/往返延迟/],['RGMII 收发两侧要怎么做？',/MAC、PHY/],['高速入门怎么练？',/回流路径/]]){
 const input=ask(q)
 assert.match(input,re)
 assert.equal((input.match(/核对依据/g)||[]).length,1)
 assert.equal((input.match(/<\|im_start\|>/g)||[]).length,3)
}
const role=t.render({messages:[{role:'system',content:'其他任务'},{role:'user',content:'走线阻抗？'}],add_generation_prompt:true})
assert.doesNotMatch(role,/核对依据|高速 PCB 带练|no_think/)
console.log('verified single and multi-turn prompts, custom system, default context and six PCB topics')
