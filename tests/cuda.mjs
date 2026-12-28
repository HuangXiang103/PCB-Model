import {getLlama,LlamaLogLevel} from '../runtime/node_modules/node-llama-cpp/dist/index.js';
const e=await getLlama({gpu:'cuda',build:'never',skipDownload:true,progressLogs:true,logLevel:LlamaLogLevel.info});
console.log(e.gpu,await e.getGpuDeviceNames());await e.dispose()
