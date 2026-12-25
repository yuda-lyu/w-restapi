import Hapi from '@hapi/hapi'
import Inert from '@hapi/inert'
import WRestapi from '../../src/WRestapi.mjs'
import { captureHapiServer } from './helper.mjs'


//srvChild, 於獨立行程起一個真實監聽之伺服器, 供以原始連線送請求(由helper.mjs之startSrvChild起動, 工作目錄須含swdoc資料夾), 只聽127.0.0.1
//  引數: <mode> <token>; mode為'own'(WRestapi自行起服務)或'serverHapi'(掛到另有自己路由GET /host之外部伺服器), token為空字串即不給opt.token
//  proc之回應為已呼叫proc之累計次數; 起動完成後於stdout印一行ready與所用之埠(由作業系統指派); stdin關閉即結束


let mode = process.argv[2]
let token = process.argv[3] || undefined

//routes
let routes = [{ apiName: 'tab', props: { id: { type: 'string', description: 'id description' } } }]

//proc
let n = 0
let proc = ({ pm }) => {
    n++
    pm.resolve(`proc:${n}`)
}

//server
let server
if (mode === 'own') {
    let cap = captureHapiServer()
    await WRestapi({ routes, token, proc })
    cap.restore()
    server = cap.servers[0]
}
else if (mode === 'serverHapi') {
    server = Hapi.server({ port: 0, host: '127.0.0.1' })
    await server.register(Inert)
    server.route({ method: 'GET', path: '/host', handler: () => 'host' })
    await WRestapi({ serverHapi: server, routes, token, proc })
    await server.start()
}
else {
    throw new Error('invalid mode')
}

//stdin關閉(父行程要求停止, 或父行程已結束)即結束
process.stdin.on('end', () => process.exit(0))
process.stdin.resume()

console.log(`ready ${server.info.port}`)
