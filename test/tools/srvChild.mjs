import Hapi from '@hapi/hapi'
import Inert from '@hapi/inert'
import WRestapi from '../../src/WRestapi.mjs'
import { waitFor, captureHapiServer } from './helper.mjs'


//srvChild, 於獨立行程起一個真實監聽之伺服器, 供以原始連線送請求(由helper.mjs之startSrvChild起動, 工作目錄須含swdoc資料夾)
//  引數: <mode> <port> <token>; mode為'own'(WRestapi自行起服務)或'serverHapi'(掛到另有自己路由GET /host之外部伺服器), token為空字串即不給opt.token
//  proc之回應為已呼叫proc之累計次數; 起動完成後於stdout印一行ready; stdin關閉即結束


let mode = process.argv[2]
let port = Number(process.argv[3])
let token = process.argv[4] || undefined

//routes
let routes = [{ apiName: 'tab', props: { id: { type: 'string', description: 'id description' } } }]

//proc
let n = 0
let proc = ({ pm }) => {
    n++
    pm.resolve(`proc:${n}`)
}

if (mode === 'own') {
    let cap = captureHapiServer()
    WRestapi({ port, routes, token, proc })
    cap.restore()
    if (!await waitFor(() => cap.servers.length === 1 && cap.servers[0].info.started > 0, 20000)) {
        throw new Error('server is not started')
    }
}
else if (mode === 'serverHapi') {
    let server = Hapi.server({ port })
    await server.register(Inert)
    server.route({ method: 'GET', path: '/host', handler: () => 'host' })
    WRestapi({ serverHapi: server, port, routes, token, proc })
    await server.start()
}
else {
    throw new Error('invalid mode')
}

//stdin關閉(父行程要求停止, 或父行程已結束)即結束
process.stdin.on('end', () => process.exit(0))
process.stdin.resume()

console.log('ready')
