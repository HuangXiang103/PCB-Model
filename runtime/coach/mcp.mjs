// Default stdio tools have no access to user documents or active boards.
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js'
import {createTools} from './tools.mjs'

const args=new Set(process.argv.slice(2))
if([...args].some(x=>!['--allow-eda','--allow-private'].includes(x)))throw Error('使用 mcp.mjs [--allow-eda] [--allow-private]')
const {server,dispose}=createTools({allowEda:args.has('--allow-eda'),includePrivate:args.has('--allow-private')})
const stop=()=>{dispose();server.close().catch(()=>{})}
process.stdin.once('end',stop)
process.once('SIGTERM',stop)
process.once('SIGINT',stop)
await server.connect(new StdioServerTransport())
