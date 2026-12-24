import fs from 'fs'
import path from 'path'
import assert from 'assert'
import WRestapi from '../src/WRestapi.mjs'
import routesToSwagger from '../src/routesToSwagger.mjs'
import { mkTmp, rmTmp, cwdEnter, newServer, wait, waitFor, inj, findFreePort, stubHapiServer, captureHapiServer, captureConsole, captureUnhandled, startSrvChild, rawReq } from './tools/helper.mjs'


let NAME = 'api-WRestapi'

let propsTab = {
    id: { type: 'string', description: 'id description' },
    name: { type: 'string', description: 'name description' },
}

let mkRoutes = () => [
    { apiName: 'tab', props: JSON.parse(JSON.stringify(propsTab)) },
    { apiName: 'abc', props: { k: { type: 'number', description: 'k description' } } },
]


//capRoute, 可傳入 opt.serverHapi 之替身: 記錄 route 之引數
function capRoute() {
    let calls = []
    return { calls, route: (a) => calls.push(a), ext: () => {} }
}


//tableOf, 路由陣列轉 '方法 路徑'
let tableOf = (apis) => apis.map((v) => `${v.method} ${v.path}`)


//swOf, 讀 swagger.json(相對於工作目錄)
let swOf = (fd = 'swdoc') => JSON.parse(fs.readFileSync(path.join(fd, 'swagger.json'), 'utf8'))


describe('WRestapi', function() {

    let dir
    let back
    let stub = null

    beforeEach(function() {
        dir = mkTmp(NAME)
        fs.mkdirSync(path.join(dir, 'swdoc'))
        back = cwdEnter(dir) //swagger.json 之相對路徑落在暫存夾, 不碰專案根
        stub = null
    })

    afterEach(function() {
        if (stub) {
            stub.restore()
        }
        back()
        rmTmp(NAME)
    })

    //stubOwn, 取代 Hapi.server(自行起服務之路徑不開埠)
    let stubOwn = () => {
        let s = stubHapiServer()
        let cl = captureConsole('log') //自行起服務之路徑會印兩行網址
        stub = {
            calls: s.calls,
            exted: s.exted,
            routed: s.routed,
            lines: cl.lines,
            restore: () => {
                s.restore()
                cl.restore()
            },
        }
        return stub
    }


    describe('現行正確行為(對改前src即綠)', function() {

        it('回傳 undefined', function() {
            let r = WRestapi({ serverHapi: capRoute(), routes: [], proc: () => {} })
            assert.strictEqual(r, undefined)
        })

        it('路由清單與次序: 第一條為文件靜態檔路由, 其後依 apiName 排序之各表路由', function() {
            let sh = capRoute()
            WRestapi({ serverHapi: sh, routes: mkRoutes(), proc: () => {} })
            assert.strictEqual(sh.calls.length, 1)
            let apis = sh.calls[0]
            assert.strictEqual(apis[0].method, 'GET')
            assert.strictEqual(apis[0].path, '/swdoc/{file*}')
            assert.deepStrictEqual(apis[0].handler, { directory: { path: 'swdoc/' } })
            assert.deepStrictEqual(tableOf(apis.slice(1)), [
                'GET /api/abc',
                'GET /api/abc/k/{k}',
                'POST /api/abc',
                'POST /api/abc/k/{k}',
                'PUT /api/abc',
                'PUT /api/abc/k/{k}',
                'DELETE /api/abc/k/{k}',
                'GET /api/tab',
                'GET /api/tab/id/{id}',
                'GET /api/tab/name/{name}',
                'POST /api/tab',
                'POST /api/tab/id/{id}',
                'POST /api/tab/name/{name}',
                'PUT /api/tab',
                'PUT /api/tab/id/{id}',
                'PUT /api/tab/name/{name}',
                'DELETE /api/tab/id/{id}',
                'DELETE /api/tab/name/{name}',
            ])
        })

        it('swagger.json 寫入 ./<docFolder>/, 內容為 4 空白縮排之 Swagger(host 為 localhost:<port>、依 apiName 排序)', function() {
            WRestapi({ serverHapi: capRoute(), routes: mkRoutes(), token: 'defToken', port: 8123, apiParent: 'v1', docFolder: 'swdoc', proc: () => {} })
            let text = fs.readFileSync(path.join('swdoc', 'swagger.json'), 'utf8')
            let sw = JSON.parse(text)
            assert.strictEqual(text, JSON.stringify(sw, null, 4))
            let sorted = mkRoutes().reverse()
            assert.deepStrictEqual(sw, routesToSwagger('localhost:8123', 'v1', sorted, 'defToken'))
            assert.strictEqual(sw.host, 'localhost:8123')
            assert.strictEqual(sw.basePath, '/v1')
            assert.deepStrictEqual(Object.keys(sw.paths).slice(0, 2), ['/abc', '/abc/k/{k}'])
        })

        it('預設值: port 8080、apiParent api、token 空字串、docFolder swdoc', function() {
            let sh = capRoute()
            WRestapi({ serverHapi: sh, routes: mkRoutes(), proc: () => {} })
            let sw = swOf()
            assert.strictEqual(sw.host, 'localhost:8080')
            assert.strictEqual(sw.basePath, '/api')
            assert.strictEqual(sw.paths['/tab'].get.parameters[0].default, '')
            assert.strictEqual(sh.calls[0][0].path, '/swdoc/{file*}')
        })

        it('docFolder 為相對於工作目錄之路徑(可含子層)', function() {
            fs.mkdirSync(path.join('web', 'doc'), { recursive: true })
            let sh = capRoute()
            WRestapi({ serverHapi: sh, routes: [], docFolder: 'web/doc', proc: () => {} })
            assert.strictEqual(sh.calls[0][0].path, '/web/doc/{file*}')
            assert.deepStrictEqual(sh.calls[0][0].handler, { directory: { path: 'web/doc/' } })
            assert.ok(fs.existsSync(path.join('web', 'doc', 'swagger.json')))
            assert.ok(!fs.existsSync(path.join('swdoc', 'swagger.json')))
        })

        it('docFolder 不存在: 寫 swagger.json 即拋錯(ENOENT), 尚未掛路由', function() {
            let sh = capRoute()
            assert.throws(() => WRestapi({ serverHapi: sh, routes: [], docFolder: 'nofolder', proc: () => {} }), (e) => e.code === 'ENOENT')
            assert.strictEqual(sh.calls.length, 0)
        })

        it('serverHapi 有給: 只呼叫其 route 一次, 不自行起服務', async function() {
            let s = stubOwn()
            let sh = capRoute()
            WRestapi({ serverHapi: sh, routes: [], proc: () => {} })
            await wait(50)
            assert.strictEqual(sh.calls.length, 1)
            assert.strictEqual(s.calls.length, 0)
        })

        it('以真 hapi 掛載: proc 收到請求並回應; 同步拋錯為 500; 不提供 DELETE all; 靜態檔由 docFolder 提供', async function() {
            let server = await newServer()
            let got = []
            let proc = (o) => {
                got.push({ method: o.method, apiName: o.apiName, propName: o.propName, propValue: o.propValue, payload: o.payload })
                if (o.propValue === 'boom') {
                    throw new Error('sync boom')
                }
                o.pm.resolve(`ok:${o.method}`)
            }
            WRestapi({ serverHapi: server, routes: mkRoutes(), proc })
            fs.writeFileSync(path.join('swdoc', 'hello.txt'), 'hi', 'utf8')
            let r1 = await inj(server, 'POST', '/api/tab/id/a1', { x: 1 })
            assert.strictEqual(r1.status, 200)
            assert.strictEqual(r1.body, 'ok:POST')
            assert.deepStrictEqual(got[0], { method: 'POST', apiName: 'tab', propName: 'id', propValue: 'a1', payload: { x: 1 } })
            assert.strictEqual((await inj(server, 'GET', '/api/tab/id/boom')).status, 500)
            assert.strictEqual((await inj(server, 'DELETE', '/api/tab')).status, 404)
            let r2 = await inj(server, 'GET', '/swdoc/hello.txt')
            assert.strictEqual(r2.status, 200)
            assert.strictEqual(r2.body, 'hi')
        })

        it('自行起服務(真實執行): 數字 port、印出兩行網址、CORS 啟用、請求可達 proc、swagger host 為該 port', async function() {
            let port = await findFreePort(18700) //>= 8000 且先確認未被占用
            let cap = captureHapiServer()
            let cl = captureConsole('log')
            let server = null
            try {
                WRestapi({ port, routes: mkRoutes(), proc: ({ pm, method, propValue }) => pm.resolve(`real:${method}:${propValue}`) })
                assert.ok(await waitFor(() => cl.lines.length >= 2), '應印出兩行網址')
                server = cap.servers[0]
                assert.ok(await waitFor(() => server.info.started > 0), '伺服器已啟動')
                assert.strictEqual(server.info.port, port)
                assert.strictEqual(cl.lines.length, 2)
                assert.strictEqual(cl.lines[0], `Server running at: ${server.info.uri}`)
                assert.strictEqual(cl.lines[1], `Server for API Documents running at: ${server.info.uri}/swdoc/index.html`)
                let r = await fetch(`http://localhost:${port}/api/tab/id/a9`, { headers: { 'Origin': 'http://other.example' } })
                assert.strictEqual(r.status, 200)
                assert.strictEqual(await r.text(), 'real:GET:a9')
                assert.ok(r.headers.get('access-control-allow-origin'), 'CORS 啟用')
                let pf = await fetch(`http://localhost:${port}/api/tab`, { method: 'OPTIONS', headers: { 'Origin': 'http://other.example', 'Access-Control-Request-Method': 'POST' } })
                assert.ok(pf.status < 300)
                assert.ok(pf.headers.get('access-control-allow-methods'))
                assert.strictEqual(swOf().host, `localhost:${port}`)
            }
            finally {
                cl.restore()
                for (let s of cap.servers) {
                    await s.stop()
                }
                cap.restore()
            }
        })

        it('自行起服務: 以 routes: { cors: true } 與給定之 port 建立 hapi 伺服器', async function() {
            let s = stubOwn()
            WRestapi({ port: 8123, routes: [], proc: () => {} })
            assert.ok(await waitFor(() => s.routed.length === 1))
            assert.deepStrictEqual(s.calls, [{ port: 8123, routes: { cors: true } }])
        })

    })


    describe('P3 選項(未標[改前即綠]者對改前src轉紅)', function() {

        it('不寫回呼叫端之 opt: 鍵、值與 routes 之陣列內容與順序皆不變', function() {
            let routes = [{ apiName: 'b', props: {} }, { apiName: 'a', props: {} }]
            let opt = { serverHapi: capRoute(), routes }
            let keys = Object.keys(opt)
            WRestapi(opt)
            assert.deepStrictEqual(Object.keys(opt), keys)
            assert.strictEqual(opt.routes, routes)
            assert.deepStrictEqual(routes.map((v) => v.apiName), ['b', 'a'])
        })

        it('凍結之 opt 與 routes 亦可使用(不寫入)', function() {
            let routes = Object.freeze([Object.freeze({ apiName: 'b', props: Object.freeze({}) }), Object.freeze({ apiName: 'a', props: Object.freeze({}) })])
            let sh = capRoute()
            WRestapi(Object.freeze({ serverHapi: sh, routes }))
            assert.deepStrictEqual(tableOf(sh.calls[0].slice(1)).slice(0, 1), ['GET /api/a'])
        })

        it('每個鍵只讀一次(opt 之存取器各被呼叫一次), 順序為各業務鍵依序、debug 最後', function() {
            let n = {}
            let order = []
            let opt = {}
            let vals = { serverHapi: capRoute(), port: 8124, docFolder: 'swdoc', apiParent: 'v2', routes: [], token: 't', proc: () => {}, debug: false }
            for (let k of Object.keys(vals)) {
                n[k] = 0
                Object.defineProperty(opt, k, {
                    enumerable: true,
                    get() {
                        n[k]++
                        order.push(k)
                        return vals[k]
                    },
                })
            }
            WRestapi(opt)
            assert.deepStrictEqual(n, { serverHapi: 1, port: 1, docFolder: 1, apiParent: 1, routes: 1, token: 1, proc: 1, debug: 1 })
            assert.deepStrictEqual(order, ['serverHapi', 'port', 'docFolder', 'apiParent', 'routes', 'token', 'proc', 'debug'])
        })

        it('[改前即綠] serverHapi 為帶 route 與 ext 函數之函數型物件: 視為有效(只呼叫其 route 一次, 不自行起服務)', function() {
            let calls = []
            let sh = Object.assign(() => {}, { route: (a) => calls.push(a), ext: () => {} })
            let s = stubOwn()
            WRestapi({ serverHapi: sh, routes: [], proc: () => {} })
            assert.strictEqual(calls.length, 1)
            assert.strictEqual(s.calls.length, 0)
        })

        it('opt.debug 為 true: 有效選項不警告; 無效值各輸出一則固定詞彙之警告(不含輸入值)並取預設', async function() {
            let msgs = []
            let funLog = (m) => msgs.push(m)

            //有效者先跑(警告依 tag 與鍵每行程只出一次, 先跑有效者才抓得到「對有效值亦警告」之錯)
            WRestapi({ debug: true, funLog, serverHapi: capRoute(), port: 8124, docFolder: 'swdoc', apiParent: 'v2', routes: [], token: 't', proc: () => {} })
            assert.deepStrictEqual(msgs, [])

            //無效者(未給 serverHapi => 自行起服務, 以替身取代 hapi)
            let s = stubOwn()
            WRestapi({ debug: true, funLog, port: 'SECRET-PORT', docFolder: 'swdoc', apiParent: 5, routes: 'SECRET-ROUTES', token: 6, proc: 'SECRET-PROC' })
            assert.ok(await waitFor(() => s.routed.length === 1))
            assert.deepStrictEqual(msgs, [
                '[w-restapi WRestapi] invalid opt.port: must be an integer from 1 to 65535, using default 8080',
                '[w-restapi WRestapi] invalid opt.apiParent: must be a non-empty string, using default \'api\'',
                '[w-restapi WRestapi] invalid opt.routes: must be an array, using default []',
                '[w-restapi WRestapi] invalid opt.token: must be a string, using default \'\'',
                '[w-restapi WRestapi] invalid opt.proc: must be a function, using default a no-op function',
            ])
            assert.ok(!msgs.join('\n').includes('SECRET'))
            assert.strictEqual(s.calls[0].port, 8080)
        })

        it('port 為數字字串(含頭尾空白): 轉為數值後交給 hapi, swagger host 同', async function() {
            for (let [pv, exp] of [['8081', 8081], [' 8082 ', 8082], ['8.083e3', 8083], [8084, 8084]]) {
                let s = stubOwn()
                WRestapi({ port: pv, routes: [], proc: () => {} })
                assert.ok(await waitFor(() => s.calls.length === 1))
                assert.strictEqual(s.calls[0].port, exp)
                assert.strictEqual(swOf().host, `localhost:${exp}`)
                s.restore()
                stub = null
            }
        })

        it('port 無效(非數字、0、負數、超過 65535、小數、布林、物件): 視為未給, 用預設 8080', async function() {
            for (let pv of ['abc', '', '0x1F90', 0, -1, 70000, 65536, 80.5, true, {}, [], '8080abc', NaN, Infinity]) {
                let s = stubOwn()
                WRestapi({ port: pv, routes: [], proc: () => {} })
                assert.ok(await waitFor(() => s.calls.length === 1), String(pv))
                assert.strictEqual(s.calls[0].port, 8080, String(pv))
                assert.strictEqual(swOf().host, 'localhost:8080', String(pv))
                s.restore()
                stub = null
            }
        })

        it('routes 非陣列: 視為 [](只有文件靜態檔路由), 不拋錯', function() {
            for (let rt of ['ab', { apiName: 'x', props: {} }, 5, true, null, undefined, () => {}]) {
                let sh = capRoute()
                WRestapi({ serverHapi: sh, routes: rt, proc: () => {} })
                assert.deepStrictEqual(tableOf(sh.calls[0]), ['GET /swdoc/{file*}'])
                assert.deepStrictEqual(Object.keys(swOf().paths), [])
            }
        })

        it('docFolder 給了而無效: 即拋錯(固定訊息、不回顯值), 先於任何副作用', function() {
            let bad = [5, true, {}, [], ' ', '', '\t', '/abs', '\\abs', 'C:/abs', 'C:rel', 'C:\\abs', '\\\\srv\\share', '..', '../x', 'a/../b', 'a\\..\\b', './..', 'x\0y']
            for (let v of bad) {
                let sh = capRoute()
                let s = stubOwn()
                assert.throws(() => WRestapi({ serverHapi: sh, routes: [], docFolder: v, proc: () => {} }), (e) => {
                    assert.strictEqual(e.message, 'invalid opt.docFolder: must be a relative folder path without \'..\'')
                    return true
                }, JSON.stringify(v))
                assert.strictEqual(sh.calls.length, 0)
                assert.strictEqual(s.calls.length, 0)
                assert.ok(!fs.existsSync(path.join('swdoc', 'swagger.json')), `${JSON.stringify(v)}: 不得寫檔`)
                s.restore()
                stub = null
            }
        })

        it('docFolder 無效之訊息不含輸入值', function() {
            assert.throws(() => WRestapi({ serverHapi: capRoute(), routes: [], docFolder: '../SECRET-ABC-123' }), (e) => {
                assert.ok(!e.message.includes('SECRET-ABC-123'))
                return true
            })
        })

        it('[改前即綠] docFolder 未給(undefined、null): 取預設 swdoc', function() {
            for (let v of [undefined, null]) {
                let sh = capRoute()
                WRestapi({ serverHapi: sh, routes: [], docFolder: v, proc: () => {} })
                assert.strictEqual(sh.calls[0][0].path, '/swdoc/{file*}')
                assert.ok(fs.existsSync(path.join('swdoc', 'swagger.json')))
                fs.rmSync(path.join('swdoc', 'swagger.json'))
            }
        })

        it('[改前即綠] docFolder 之子層與含點之名稱仍可用(不誤拒)', function() {
            fs.mkdirSync(path.join('a.b', 'c..d'), { recursive: true })
            let sh = capRoute()
            WRestapi({ serverHapi: sh, routes: [], docFolder: 'a.b/c..d', proc: () => {} })
            assert.ok(fs.existsSync(path.join('a.b', 'c..d', 'swagger.json')))
        })

        it('apiParent 非字串或空字串: 用預設 api; 字串照用', function() {
            for (let v of [5, true, {}, [], '', null, undefined]) {
                let sh = capRoute()
                WRestapi({ serverHapi: sh, routes: [{ apiName: 't', props: {} }], apiParent: v, proc: () => {} })
                assert.strictEqual(sh.calls[0][1].path, '/api/t', String(v))
                assert.strictEqual(swOf().basePath, '/api')
            }
            let sh2 = capRoute()
            WRestapi({ serverHapi: sh2, routes: [{ apiName: 't', props: {} }], apiParent: 'v1', proc: () => {} })
            assert.strictEqual(sh2.calls[0][1].path, '/v1/t')
        })

        it('token 非字串: 用預設空字串(不拋錯); 字串(含空字串)照用', function() {
            let r = [{ apiName: 't', props: propsTab }]
            for (let v of [5, true, {}, [], null, undefined]) {
                WRestapi({ serverHapi: capRoute(), routes: r, token: v, proc: () => {} })
                assert.strictEqual(swOf().paths['/t'].get.parameters[0].default, '', String(v))
            }
            WRestapi({ serverHapi: capRoute(), routes: r, token: 'abc', proc: () => {} })
            assert.strictEqual(swOf().paths['/t'].get.parameters[0].default, 'abc')
        })

        it('[改前即綠] proc 非函數: 視為未給(不拋錯, 路由仍註冊); 請求不被代為結束', async function() {
            for (let v of ['x', 5, {}, null, undefined, true]) {
                let server = await newServer()
                WRestapi({ serverHapi: server, routes: [{ apiName: 't', props: {} }], proc: v })
                assert.strictEqual(await inj(server, 'GET', '/api/t', undefined, 100), 'HANG', String(v))
            }
        })

        it('serverHapi 無效(非物件、缺 route 或 ext 函數): 同步拋錯, 不另起服務, 不寫 swagger.json', async function() {
            for (let v of ['SECRET-SH', 5, {}, { route: 1 }, true, () => {}, { route: 1, ext: () => {} }, { ext: () => {} }, { route: () => {} }, { route: () => {}, ext: 1 }]) {
                let s = stubOwn()
                fs.rmSync('swdoc/swagger.json', { force: true })
                assert.throws(() => WRestapi({ serverHapi: v, routes: [], proc: () => {} }), (e) => e.message === 'invalid opt.serverHapi: must be an object with route and ext functions', String(v))
                await new Promise((resolve) => setImmediate(resolve))
                assert.strictEqual(s.calls.length, 0, '不得自行起服務')
                assert.ok(!fs.existsSync('swdoc/swagger.json'))
                s.restore()
                stub = null
            }
        })

        it('serverHapi 為 undefined 或 null: 視為未給, 自行起服務', async function() {
            for (let v of [undefined, null]) {
                let s = stubOwn()
                WRestapi({ serverHapi: v, routes: [], proc: () => {} })
                assert.ok(await waitFor(() => s.calls.length === 1), String(v))
                s.restore()
                stub = null
            }
        })

        it('opt 未給或為 null: 全部取預設(自行起服務於 8080)', async function() {
            for (let o of [undefined, null]) {
                let s = stubOwn()
                WRestapi(o)
                assert.ok(await waitFor(() => s.routed.length === 1))
                assert.strictEqual(s.calls[0].port, 8080)
                assert.strictEqual(swOf().host, 'localhost:8080')
                assert.deepStrictEqual(tableOf(s.routed[0]), ['GET /swdoc/{file*}'])
                s.restore()
                stub = null
            }
        })

        it('opt 非一般物件(陣列、函數、數字、字串、Map、類別實例): 寫入目標 docFolder 為嚴格鍵, 即拒 invalid opt: must be a readable object', function() {
            class Cls {}
            for (let o of [[], () => {}, 5, 'x', true, new Map(), new Cls()]) {
                let s = stubOwn()
                assert.throws(() => WRestapi(o), (e) => e.message === 'invalid opt: must be a readable object', String(o))
                assert.strictEqual(s.calls.length, 0)
                assert.ok(!fs.existsSync(path.join('swdoc', 'swagger.json')))
                s.restore()
                stub = null
            }
        })

        it('routes 元素之 apiName 非有效字串: 同步拋錯(V19 固定詞彙、不回顯值、帶索引), 先於任何副作用', function() {
            let ok = { apiName: 'ok', props: {} }
            let cases = [
                [[ok, { props: {} }], 'invalid opt.routes[1].apiName: must be a non-empty string'],
                [[{ apiName: 123456, props: {} }], 'invalid opt.routes[0].apiName: must be a non-empty string'],
                [[ok, ok, { apiName: '', props: {} }], 'invalid opt.routes[2].apiName: must be a non-empty string'],
                [[{ apiName: null }], 'invalid opt.routes[0].apiName: must be a non-empty string'],
                [[{ apiName: {} }], 'invalid opt.routes[0].apiName: must be a non-empty string'],
                [[{ apiName: ['a'] }], 'invalid opt.routes[0].apiName: must be a non-empty string'],
            ]
            for (let [routes, msg] of cases) {
                let sh = capRoute()
                assert.throws(() => WRestapi({ serverHapi: sh, routes, proc: () => {} }), (e) => e.message === msg, msg)
                assert.strictEqual(sh.calls.length, 0)
                assert.ok(!fs.existsSync(path.join('swdoc', 'swagger.json')))
            }
        })

        it('routes 元素非物件(null、數字、字串、陣列): 同步拋錯(V19)', function() {
            for (let el of [null, undefined, 5, 'x', [], true]) {
                let sh = capRoute()
                assert.throws(() => WRestapi({ serverHapi: sh, routes: [{ apiName: 'ok', props: {} }, el], proc: () => {} }), (e) => e.message === 'invalid opt.routes[1]: must be an object', String(el))
                assert.strictEqual(sh.calls.length, 0)
            }
        })

        it('apiName 之訊息不含其值', function() {
            assert.throws(() => WRestapi({ serverHapi: capRoute(), routes: [{ apiName: 987654321 }] }), (e) => {
                assert.ok(!e.message.includes('987654321'))
                return true
            })
        })

        it('apiName 為合法字串之各種(含特殊字元)照常: 路由與 Swagger 皆以原字串', function() {
            let sh = capRoute()
            WRestapi({ serverHapi: sh, routes: [{ apiName: 'it\'s {tag}', props: { 'c\\ol': { type: 'string', description: 'it\'s' } } }], proc: () => {} })
            assert.strictEqual(sh.calls[0][1].path, '/api/it\'s {tag}')
            assert.deepStrictEqual(Object.keys(swOf().paths), ['/it\'s {tag}', '/it\'s {tag}/c\\ol/{c\\ol}'])
        })

    })


    describe('R5 請求目標不含路徑者回 400(未標[改前即綠]者對改前src轉紅)', function() {

        let child = null

        afterEach(async function() {
            if (child) {
                await child.stop()
                child = null
            }
        })

        //start, 起一個獨立行程之伺服器, 回傳其埠
        let start = async (mode, token = '') => {
            let port = await findFreePort(18700)
            child = await startSrvChild(mode, port, token, dir)
            return port
        }

        //body400, 回應本體為固定內容, 不含請求之內容
        let body400 = JSON.stringify({ statusCode: 400, error: 'Bad Request', message: 'Bad Request' })

        for (let [mode, name] of [['own', '自行起服務'], ['serverHapi', '掛到外部 serverHapi']]) {

            for (let token of ['', 'tok']) {
                it(`${name}(${token ? '有' : '未'}給 token): 任何方法皆回 400 且本體固定, 其後之正常請求照常受理, 不呼叫 proc`, async function() {
                    let port = await start(mode, token)
                    let got = []
                    let exp = []
                    let n = 0
                    for (let method of ['GET', 'HEAD', 'POST', 'PUT', 'OPTIONS']) {
                        for (let target of ['x://h.test', 'x://h.test?a=1']) {
                            n++
                            got.push([method, target, await rawReq(port, method, target)])
                            exp.push([method, target, { status: 400, body: method === 'HEAD' ? '' : body400 }]) //HEAD之回應無本體
                            got.push(await rawReq(port, 'GET', '/api/tab/id/a1'))
                            exp.push({ status: 200, body: `proc:${n}` }) //proc之累計次數只隨正常請求增加
                        }
                    }
                    assert.deepStrictEqual(got, exp)
                })
            }

            it(`${name}: 自瀏覽器跨來源送出之標頭(Origin、預檢)與帶本體者亦同`, async function() {
                let port = await start(mode)
                let origin = ['Origin: http://other.example', 'Access-Control-Request-Method: POST']
                assert.deepStrictEqual(await rawReq(port, 'GET', 'x://h.test', origin), { status: 400, body: body400 })
                assert.deepStrictEqual(await rawReq(port, 'OPTIONS', 'x://h.test', origin), { status: 400, body: body400 })
                assert.deepStrictEqual(await rawReq(port, 'POST', 'x://h.test', ['Content-Type: application/json', 'Content-Length: 7'], '{"a":1}'), { status: 400, body: body400 })
                assert.deepStrictEqual(await rawReq(port, 'GET', '/api/tab/id/a1'), { status: 200, body: 'proc:1' })
            })

            it(`[改前即綠] ${name}: 含路徑者一律放行, 由 hapi 照常處置(含絕對網址、未命中與無法解析之請求目標)`, async function() {
                let port = await start(mode)
                let host = mode === 'own' ? 404 : 200 //GET /host 為外部伺服器自己之路由
                let got = []
                for (let [method, target] of [['GET', '/'], ['GET', '/nope'], ['GET', '/host'], ['GET', 'x://h.test/'], ['GET', 'x://h.test/host'], ['GET', 'x://h.test/api/tab'], ['GET', 'http://h.test'], ['DELETE', '/api/tab']]) {
                    got.push([method, target, (await rawReq(port, method, target)).status])
                }
                assert.deepStrictEqual(got, [
                    ['GET', '/', 404],
                    ['GET', '/nope', 404],
                    ['GET', '/host', host],
                    ['GET', 'x://h.test/', 404],
                    ['GET', 'x://h.test/host', host],
                    ['GET', 'x://h.test/api/tab', 200],
                    ['GET', 'http://h.test', 404], //http之網址無路徑者, 其路徑為 /
                    ['DELETE', '/api/tab', 404],
                ])

                //無法解析之請求目標: 為 hapi 自己之 400(訊息不同於本套件者)
                assert.deepStrictEqual(await rawReq(port, 'OPTIONS', '*'), { status: 400, body: JSON.stringify({ statusCode: 400, error: 'Bad Request', message: 'Invalid URL' }) })
            })

        }

        it('擴充只註冊一次且先於掛路由; 自行起服務與外部 serverHapi 皆為 onRequest', async function() {
            let order = []
            let sh = { ext: (...a) => order.push(['ext', a.length, a[0], typeof a[1]]), route: () => order.push(['route']) }
            WRestapi({ serverHapi: sh, routes: [], proc: () => {} })
            assert.deepStrictEqual(order, [['ext', 2, 'onRequest', 'function'], ['route']])

            let s = stubOwn()
            WRestapi({ routes: [], proc: () => {} })
            assert.ok(await waitFor(() => s.routed.length === 1))
            assert.deepStrictEqual(s.exted.map((v) => [v.length, v[0], typeof v[1]]), [[2, 'onRequest', 'function']])
        })

    })


    describe('P1 以 WRestapi 掛載之 async proc 拒絕(對改前src轉紅)', function() {

        it('async proc 拋錯: 請求以 500 結束, 無未處理之拒絕', async function() {
            let un = captureUnhandled()
            try {
                let server = await newServer()
                let procAsync = async () => {
                    throw new Error('async boom')
                }
                WRestapi({ serverHapi: server, routes: mkRoutes(), proc: procAsync })
                let r = await inj(server, 'GET', '/api/tab/id/a1')
                assert.notStrictEqual(r, 'HANG')
                assert.strictEqual(r.status, 500)
                await wait(50)
            }
            finally {
                un.stop()
            }
            assert.deepStrictEqual(un.list, [])
        })

    })

})
