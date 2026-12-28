// Train and evaluate using the same original Q4_K_M. This is never needed for inference.
import {fileURLToPath} from 'node:url'
import {existsSync} from 'node:fs'
const here=path=>fileURLToPath(new URL(path,import.meta.url))
const local=here('../train/base/Qwen3-4B-Q4_K_M.gguf')
const legacy=here('../../pcb-coach/走线课/resources/models/Qwen3-4B-Q4_K_M.gguf')
export const BASE=process.env.PCB_QWEN_BASE||(existsSync(local)||!existsSync(legacy)?local:legacy)
