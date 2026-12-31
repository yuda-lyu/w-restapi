import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import WRestapi from '../src/WRestapi.mjs'
import routesToAPI from '../src/routesToAPI.mjs'
import routesToSwagger from '../src/routesToSwagger.mjs'
import { fails, enterTmp, newServer, tableOf, wait, call, inj, sb, stubHapiServer, captureHapiServer, captureConsole, captureAll, captureUnhandled, watch, mkServers } from './tools/helper.mjs'


let NAME = 'api-WRestapi'


//KEYS, 全部業務鍵, 依讀取次序
let KEYS = ['serverHapi', 'port', 'docFolder', 'apiParent', 'routes', 'token', 'proc', 'verify', 'checkTimeoutMs', 'replyTimeoutMs', 'logDetail', 'funLog']


//msgs, 各嚴格鍵之訊息全文
let msgs = {
    serverHapi: 'invalid opt.serverHapi: must be a hapi server',
    docFolder: 'invalid opt.docFolder: must be a relative folder path separated by \'/\', each part a folder name other than \'.\' and \'..\'',
    verify: 'invalid opt.verify: must be a function',
    proc: 'invalid opt.proc: must be a function',
    opt: 'invalid opt: must be a readable object',
    routes: 'invalid opt.routes: must be an array',
    props: (i) => `invalid opt.routes[${i}].props: must be an object of objects serializable to JSON`,
}


let propsTab = {
    id: { type: 'string', description: 'id description' },
    name: { type: 'string', description: 'name description' },
}

let mkRoutes = () => [
    { apiName: 'tab', props: JSON.parse(JSON.stringify(propsTab)) },
    { apiName: 'abc', props: { k: { type: 'number', description: 'k description' } } },
]


//proc, 一般之處理函數
let proc = ({ pm }) => pm.resolve('ok')


//ErrLike, 具字串 name 與 message 而不是 Error 之類別(wsemi 之 isErr 對其實例回 true)
class ErrLike {
    name = 'ErrLike'
    message = 'SECRET'
}


//quiet, 使啟動提示不印到主控台
let quiet = { funLog: () => {} }


//swOf, 讀 swagger.json(相對於工作目錄)
let swOf = (fd = 'swdoc') => JSON.parse(fs.readFileSync(path.join(fd, 'swagger.json'), 'utf8'))


//colsOf, 伺服器上表 t 之各欄(取自 GET 之路由), 沒有該表者為 null
let colsOf = (server) => {
    let ps = tableOf(server).filter((v) => /^GET \/api\/t(\/|$)/.test(v))
    return ps.length === 0 ? null : ps.slice(1).map((v) => v.split('/')[3])
}


//propsOf, swagger.json 內表 t 之結構描述
let propsOf = (sw = swOf()) => sw.paths['/t']?.post.parameters[1].schema.properties


//rejects, 呼叫本身不拋錯而回傳Promise, 且以訊息全文相等之Error拒絕
let rejects = async (fun, msg, note) => {
    let p
    assert.doesNotThrow(() => {
        p = fun()
    }, note)
    assert.ok(p instanceof Promise, `${note}: 須回傳Promise`)
    let err = await p.then(() => null, (e) => e)
    assert.ok(err instanceof Error, `${note}: 須以Error拒絕`)
    assert.equal(err.message, msg, note)
}


describe('WRestapi', function() {

    watch()

    let tmp
    let stub = null

    beforeEach(function() {
        tmp = enterTmp(NAME) //swagger.json 之相對路徑落在暫存夾, 不碰專案根
        stub = null
    })

    afterEach(function() {
        if (stub) {
            stub.restore()
        }
        tmp.leave()
    })

    //stubOwn, 自行起服務之路徑不開埠(只執行hapi之啟動檢查), 兩行網址不印出
    let stubOwn = () => {
        let s = stubHapiServer()
        let cl = captureConsole('log')
        stub = {
            calls: s.calls,
            servers: s.servers,
            lines: cl.lines,
            restore: () => {
                s.restore()
                cl.restore()
                stub = null
            },
        }
        return stub
    }

    //rejectsBoth, 自行起服務與掛到外部伺服器皆拒絕, 且無殘留: 不建立伺服器、外部伺服器沒有路由、沒有寫檔、沒有印網址
    let rejectsBoth = async (mk, msg, note) => {
        let s = stubOwn()
        await rejects(() => WRestapi(mk({ ...quiet, routes: [], proc })), msg, `${note}(自行起服務)`)
        assert.equal(s.calls.length, 0, note)
        assert.deepEqual(s.lines, [], note)
        let server = await newServer()
        await rejects(() => WRestapi(mk({ ...quiet, serverHapi: server, routes: [], proc })), msg, `${note}(外部伺服器)`)
        assert.equal(s.calls.length, 0, note)
        assert.equal(server.table().length, 0, note)
        assert.deepEqual(tmp.files(), [], note)
        s.restore()
    }


    describe('掛載與文件', function() {

        it('掛到外部伺服器: resolve 之鍵恰為 server、gate, gate 之鍵恰為 route、table, server 即所給者', async function() {
            let server = await newServer()
            let r = await WRestapi({ ...quiet, serverHapi: server, routes: [], proc })
            assert.deepEqual(Object.keys(r), ['server', 'gate'])
            assert.deepEqual(Object.keys(r.gate), ['route', 'table'])
            assert.equal(r.server, server)
            assert.deepEqual(r.gate.table().map((v) => `${v.method} ${v.path} ${v.gate}`), ['GET /swdoc/{file*} public'])
        })

        it('路由清單: 文件靜態檔路由一條, 其餘為各表路由(不提供 DELETE all)', async function() {
            let server = await newServer()
            await WRestapi({ ...quiet, serverHapi: server, routes: mkRoutes(), proc })
            assert.deepEqual(tableOf(server), [
                'DELETE /api/abc/k/{k}',
                'DELETE /api/tab/id/{id}',
                'DELETE /api/tab/name/{name}',
                'GET /api/abc',
                'GET /api/abc/k/{k}',
                'GET /api/tab',
                'GET /api/tab/id/{id}',
                'GET /api/tab/name/{name}',
                'GET /swdoc/{file*}',
                'POST /api/abc',
                'POST /api/abc/k/{k}',
                'POST /api/tab',
                'POST /api/tab/id/{id}',
                'POST /api/tab/name/{name}',
                'PUT /api/abc',
                'PUT /api/abc/k/{k}',
                'PUT /api/tab',
                'PUT /api/tab/id/{id}',
                'PUT /api/tab/name/{name}',
            ])
        })

        it('swagger.json 寫入 ./<docFolder>/, 內容為 4 空白縮排之 Swagger(host 為 localhost:<port>、依 apiName 排序)', async function() {
            await WRestapi({ ...quiet, serverHapi: await newServer(), routes: mkRoutes(), token: 'defToken', port: 8123, apiParent: 'v1', docFolder: 'swdoc', proc })
            let text = fs.readFileSync(path.join('swdoc', 'swagger.json'), 'utf8')
            let sw = JSON.parse(text)
            assert.equal(text, JSON.stringify(sw, null, 4))
            let sorted = mkRoutes().reverse()
            assert.deepEqual(sw, routesToSwagger('localhost:8123', 'v1', sorted, 'defToken'))
            assert.equal(sw.host, 'localhost:8123')
            assert.equal(sw.basePath, '/v1')
            assert.deepEqual(Object.keys(sw.paths).slice(0, 2), ['/abc', '/abc/k/{k}'])
        })

        it('預設值: port 8080、apiParent api、token 空字串、docFolder swdoc', async function() {
            let server = await newServer()
            await WRestapi({ ...quiet, serverHapi: server, routes: mkRoutes(), proc })
            let sw = swOf()
            assert.equal(sw.host, 'localhost:8080')
            assert.equal(sw.basePath, '/api')
            assert.equal(sw.paths['/tab'].get.parameters[0].default, '')
            assert.ok(tableOf(server).includes('GET /swdoc/{file*}'))
        })

        it('docFolder 為相對於工作目錄之路徑(可含子層)', async function() {
            fs.mkdirSync(path.join('web', 'doc'), { recursive: true })
            fs.writeFileSync(path.join('web', 'doc', 'hello.txt'), 'sub', 'utf8')
            let server = await newServer()
            await WRestapi({ ...quiet, serverHapi: server, routes: [], docFolder: 'web/doc', proc })
            assert.deepEqual(tableOf(server), ['GET /web/doc/{file*}'])
            assert.deepEqual(sb(await inj(server, 'GET', '/web/doc/hello.txt')), { status: 200, body: 'sub' })
            assert.deepEqual(tmp.files(), ['web/doc/hello.txt', 'web/doc/swagger.json'])
        })

        it('docFolder 之寫檔與文件頁為同一資料夾: 外部伺服器設有 routes.files.relativeTo、工作目錄含空白與中文、掛入後才變更工作目錄者亦同', async function() {
            for (let sub of ['a', '工作 夾']) {
                for (let hasRel of [false, true]) {
                    let dir = path.join(tmp.dir, sub, String(hasRel))
                    fs.mkdirSync(path.join(dir, 'web', 'doc'), { recursive: true })
                    fs.mkdirSync(path.join(dir, 'pub', 'web', 'doc'), { recursive: true })
                    fs.writeFileSync(path.join(dir, 'pub', 'web', 'doc', 'other.txt'), 'other', 'utf8')
                    process.chdir(dir)
                    let server = await newServer(hasRel ? { routes: { files: { relativeTo: path.join(dir, 'pub') } } } : {})
                    await WRestapi({ ...quiet, serverHapi: server, routes: mkRoutes(), docFolder: 'web/doc', proc })
                    process.chdir(tmp.dir)
                    let note = `${sub} ${hasRel}`
                    let text = fs.readFileSync(path.join(dir, 'web', 'doc', 'swagger.json'), 'utf8')
                    assert.deepEqual(sb(await inj(server, 'GET', '/web/doc/swagger.json')), { status: 200, body: text }, note)
                    assert.deepEqual(sb(await inj(server, 'GET', '/web/doc/other.txt')), fails.notFound, note)
                }
            }
        })

        it('serverHapi 有給: 路由掛到該伺服器, 不自行起服務', async function() {
            let s = stubOwn()
            let server = await newServer()
            await WRestapi({ ...quiet, serverHapi: server, routes: [], proc })
            await wait(50)
            assert.equal(server.table().length, 1)
            assert.equal(s.calls.length, 0)
        })

        it('以真 hapi 掛載: proc 收到請求並回應; 同步拋錯為 500; 不提供 DELETE all; 靜態檔由 docFolder 提供', async function() {
            let server = await newServer()
            let got = []
            await WRestapi({
                ...quiet,
                serverHapi: server,
                routes: mkRoutes(),
                proc: (o) => {
                    got.push({ method: o.method, apiName: o.apiName, propName: o.propName, propValue: o.propValue, payload: o.payload })
                    if (o.propValue === 'boom') {
                        throw new Error('sync boom')
                    }
                    o.pm.resolve(`ok:${o.method}`)
                },
            })
            fs.writeFileSync(path.join('swdoc', 'hello.txt'), 'hi', 'utf8')
            let r1 = await inj(server, 'POST', '/api/tab/id/a1', { x: 1 })
            assert.equal(r1.status, 200)
            assert.equal(r1.body, 'ok:POST')
            assert.deepEqual(got[0], { method: 'POST', apiName: 'tab', propName: 'id', propValue: 'a1', payload: { x: 1 } })
            assert.equal((await inj(server, 'GET', '/api/tab/id/boom')).status, 500)
            assert.equal((await inj(server, 'DELETE', '/api/tab')).status, 404)
            let r2 = await inj(server, 'GET', '/swdoc/hello.txt')
            assert.equal(r2.status, 200)
            assert.equal(r2.body, 'hi')
        })

        it('自行起服務(真實執行): 數字 port 生效、印出兩行網址、CORS 啟用、請求可達 proc、swagger host 為該 port', async function() {
            let cap = captureHapiServer() //實際監聽臨時埠; 所給之埠真的用於監聽者見R2(該埠被占用即拒絕)
            let con = captureAll()
            try {
                await WRestapi({ port: 8124, routes: mkRoutes(), proc: ({ pm, method, propValue }) => pm.resolve(`real:${method}:${propValue}`) })
                let server = cap.servers[0]
                assert.ok(server.info.started > 0, '伺服器已啟動')
                assert.deepEqual(cap.calls, [{ port: 8124, debug: false }])
                let { port } = server.info
                assert.deepEqual(con.log, [`Server running at: ${server.info.uri}`, `Server for API Documents running at: ${server.info.uri}/swdoc/index.html`])
                let r = await fetch(`http://127.0.0.1:${port}/api/tab/id/a9`, { headers: { 'Origin': 'http://other.example' } })
                assert.equal(r.status, 200)
                assert.equal(await r.text(), 'real:GET:a9')
                assert.equal(r.headers.get('access-control-allow-origin'), 'http://other.example')
                let pf = await fetch(`http://127.0.0.1:${port}/api/tab`, { method: 'OPTIONS', headers: { 'Origin': 'http://other.example', 'Access-Control-Request-Method': 'POST' } })
                assert.ok(pf.status < 300)
                assert.ok(pf.headers.get('access-control-allow-methods'))
                assert.equal(swOf().host, 'localhost:8124')
            }
            finally {
                con.restore()
                cap.restore()
                for (let s of cap.servers) {
                    await s.stop({ timeout: 10 })
                }
            }
        })

        it('自行起服務: 以給定之 port 建立 hapi 伺服器並關閉其除錯輸出(CORS 由關卡處理, 不於此設定)', async function() {
            let s = stubOwn()
            await WRestapi({ ...quiet, port: 8123, routes: [], proc })
            assert.deepEqual(s.calls, [{ port: 8123, debug: false }])
            assert.deepEqual(tableOf(s.servers[0]), ['GET /swdoc/{file*}'])
        })

    })


    describe('選項: 讀取與預設', function() {

        it('不寫回呼叫端之 opt: 鍵、值與 routes 之陣列內容與順序皆不變', async function() {
            let routes = [{ apiName: 'b', props: {} }, { apiName: 'a', props: {} }]
            let opt = { ...quiet, serverHapi: await newServer(), routes, proc }
            let keys = Object.keys(opt)
            await WRestapi(opt)
            assert.deepEqual(Object.keys(opt), keys)
            assert.equal(opt.routes, routes)
            assert.deepEqual(routes.map((v) => v.apiName), ['b', 'a'])
            assert.deepEqual(Object.keys(swOf().paths), ['/a', '/b'])
        })

        it('凍結之 opt 與 routes 亦可使用(不寫入)', async function() {
            let routes = Object.freeze([Object.freeze({ apiName: 'b', props: Object.freeze({}) }), Object.freeze({ apiName: 'a', props: Object.freeze({}) })])
            let server = await newServer()
            await WRestapi(Object.freeze({ ...quiet, serverHapi: server, routes, proc }))
            assert.deepEqual(tableOf(server).slice(0, 2), ['GET /api/a', 'GET /api/b'])
        })

        it('O5 每個鍵只讀一次, 次序為各業務鍵依序、debug 最後; 其後變為無效者用第一次之值', async function() {
            let server = await newServer()
            let order = []
            let opt = {}
            let vals = {
                serverHapi: server,
                port: 8124,
                docFolder: 'swdoc',
                apiParent: 'v2',
                routes: [{ apiName: 't', props: {} }],
                token: 'tk',
                proc: ({ pm }) => pm.resolve('first'),
                verify: () => true,
                checkTimeoutMs: 5000,
                replyTimeoutMs: 1234,
                logDetail: true,
                funLog: () => {},
                debug: false,
            }
            assert.deepEqual(Object.keys(vals), [...KEYS, 'debug'])
            for (let k of Object.keys(vals)) {
                Object.defineProperty(opt, k, {
                    enumerable: true,
                    get() {
                        order.push(k)
                        return order.filter((v) => v === k).length === 1 ? vals[k] : 5
                    },
                })
            }
            await WRestapi(opt)
            assert.deepEqual(order, [...KEYS, 'debug'])
            assert.deepEqual(server.table().map((v) => `${v.method} ${v.path} ${v.settings.timeout.server}`).sort(), ['get /swdoc/{file*} false', 'get /v2/t 1234', 'post /v2/t 1234', 'put /v2/t 1234'])
            assert.equal(swOf().host, 'localhost:8124')
            assert.equal(swOf().paths['/t'].get.parameters[0].default, 'tk')
            assert.deepEqual(sb(await inj(server, 'GET', '/v2/t')), { status: 200, body: 'first' })
            assert.deepEqual(order, [...KEYS, 'debug'], '請求時不再讀取')
        })

        it('O6 opt.debug 為 true: 有效選項不警告; 無效值各輸出一則固定詞彙之警告(不含輸入值)並取預設; 拼錯之鍵提示', async function() {
            let PFX = '[w-restapi WRestapi] '
            let lines = []
            let funLog = (msg) => {
                if (msg.startsWith(PFX)) {
                    lines.push(msg)
                }
            }
            getOptReader.resetWarned() //警告依tag與鍵每行程只出一次, 他檔於同一行程先出過者須重設

            //有效者先跑, 才抓得到「對有效值亦警告」之錯
            await WRestapi({ debug: true, funLog, serverHapi: await newServer(), port: 8124, docFolder: 'swdoc', apiParent: 'v2', routes: [], token: 't', proc, verify: () => true, checkTimeoutMs: 5, replyTimeoutMs: 5, logDetail: true })
            assert.deepEqual(lines, [])

            //無效者(自行起服務)
            let s = stubOwn()
            await WRestapi({ debug: true, funLog, port: 'SECRET-PORT', docFolder: 'swdoc', apiParent: 5, routes: [], token: 6, proc, verify: () => true, checkTimeoutMs: 'SECRET-CHECK', replyTimeoutMs: 'SECRET-REPLY', logDetail: 'SECRET-DETAIL', Verify: 'SECRET-TYPO' })
            assert.deepEqual(lines.sort(), [
                `${PFX}invalid opt.Verify: unknown option, ignored`,
                `${PFX}invalid opt.apiParent: must be a non-empty string, using default 'api'`,
                `${PFX}invalid opt.checkTimeoutMs: must be an integer from 1 to 2147483647, using default 10000`,
                `${PFX}invalid opt.logDetail: must be a boolean, using default false`,
                `${PFX}invalid opt.port: must be an integer from 1 to 65535, using default 8080`,
                `${PFX}invalid opt.replyTimeoutMs: must be an integer from 1 to 2147483647, using default 60000`,
                `${PFX}invalid opt.token: must be a string, using default ''`,
            ])
            assert.deepEqual(s.calls, [{ port: 8080, debug: false }])
        })

        it('O6 opt.debug 為 true: funLog 無效者由 console.warn 警告並取預設; replyTimeoutMs 之警告寫明實際採用之值', async function() {
            for (let [msServer, exp] of [[200, 200], [2147483647, 2147483647], [2147483648, 60000]]) {
                getOptReader.resetWarned()
                let server = await newServer({ routes: { timeout: { server: msServer } } })
                let cw = captureConsole('warn')
                try {
                    await WRestapi({ debug: true, funLog: 'SECRET-LOG', serverHapi: server, routes: mkRoutes(), proc, verify: () => true, replyTimeoutMs: 0 })
                }
                finally {
                    cw.restore()
                }
                let lines = cw.lines.map((v) => v.split(' {"fn":')[0]).filter((v) => v.startsWith('[w-restapi WRestapi] '))
                assert.deepEqual(lines, [
                    `[w-restapi WRestapi] invalid opt.replyTimeoutMs: must be an integer from 1 to 2147483647, using default ${exp}`,
                    '[w-restapi WRestapi] invalid opt.funLog: must be a function, using default none',
                ])
                assert.equal(server.table().find((v) => v.path === '/api/tab').settings.timeout.server, exp)
            }
        })

        it('O6 opt.debug 為 true: 同一鍵之警告每個行程只輸出一次, 多個服務合計', async function() {
            getOptReader.resetWarned()
            let ns = []
            for (let i = 0; i < 2; i++) {
                let lines = []
                await WRestapi({ debug: true, funLog: (msg) => lines.push(msg), serverHapi: await newServer(), routes: [], token: 5, proc, verify: () => true })
                ns.push(lines.filter((v) => v.startsWith('[w-restapi WRestapi] ')).length)
            }
            assert.deepEqual(ns, [1, 0])
        })

        it('O4 checkTimeoutMs 之範圍為 1 至 2147483647: 範圍內(含數字字串)不警告, 範圍外或小數警告並取預設', async function() {
            for (let [v, isValid] of [[1, true], ['5', true], [2147483647, true], [0, false], [-1, false], [1.5, false], [2147483648, false]]) {
                getOptReader.resetWarned()
                let lines = []
                let funLog = (msg) => {
                    if (msg.startsWith('[w-restapi WRestapi] ')) {
                        lines.push(msg)
                    }
                }
                await WRestapi({ debug: true, funLog, serverHapi: await newServer(), routes: [], proc, verify: () => true, checkTimeoutMs: v })
                assert.deepEqual(lines, isValid ? [] : ['[w-restapi WRestapi] invalid opt.checkTimeoutMs: must be an integer from 1 to 2147483647, using default 10000'], String(v))
            }
        })

        it('opt.debug 未給: 無效值不警告', async function() {
            getOptReader.resetWarned()
            let got = []
            await WRestapi({ funLog: (msg) => got.push(msg), serverHapi: await newServer(), port: 'x', routes: [], proc, verify: () => true, checkTimeoutMs: 0, Verify: 1 })
            assert.deepEqual(got.filter((v) => v.startsWith('[w-restapi WRestapi] ')), [])
        })

        it('port 為數字字串(含頭尾空白): 轉為數值後交給 hapi, swagger host 同', async function() {
            for (let [pv, exp] of [['8081', 8081], [' 8082 ', 8082], ['8.083e3', 8083], ['8085.0', 8085], [8084, 8084]]) {
                let s = stubOwn()
                await WRestapi({ ...quiet, port: pv, routes: [], proc })
                assert.deepEqual(s.calls, [{ port: exp, debug: false }])
                assert.equal(swOf().host, `localhost:${exp}`)
                s.restore()
            }
        })

        it('port 無效(非數字、0、負數、超過 65535、小數、布林、物件): 視為未給, 用預設 8080', async function() {
            for (let pv of ['abc', '', '0x1F90', 0, -1, 70000, 65536, 80.5, true, {}, [], '8080abc', NaN, Infinity]) {
                let s = stubOwn()
                await WRestapi({ ...quiet, port: pv, routes: [], proc })
                assert.deepEqual(s.calls, [{ port: 8080, debug: false }], String(pv))
                assert.equal(swOf().host, 'localhost:8080', String(pv))
                s.restore()
            }
        })

        it('routes 未給(undefined、null): 為 [](只有文件靜態檔路由)', async function() {
            for (let rt of [undefined, null]) {
                let server = await newServer()
                await WRestapi({ ...quiet, serverHapi: server, routes: rt, proc })
                assert.deepEqual(tableOf(server), ['GET /swdoc/{file*}'])
                assert.deepEqual(Object.keys(swOf().paths), [])
            }
        })

        it('routes 元素之 props 未給、為 null 或為空物件者沒有欄位; 欄位定義為空物件、類別實例、有其他鍵者皆可用(不誤拒)', async function() {
            class Field {
                type = 'string'
                description = 'd'
            }
            class Fields {
                id = propsTab.id
                toJSON() {
                    return { id: this.id }
                }
            }
            for (let [note, el, cols] of [
                ['未給', { apiName: 't' }, []],
                ['null', { apiName: 't', props: null }, []],
                ['空物件', { apiName: 't', props: {} }, []],
                ['欄位為空物件', { apiName: 't', props: { id: {} } }, ['id']],
                ['欄位為類別實例', { apiName: 't', props: { id: new Field() } }, ['id']],
                ['有其他鍵', { apiName: 't', props: { id: { ...propsTab.id, enum: ['a'], f: () => {} } }, other: 1 }, ['id']],
                ['欄位名為 length', { apiName: 't', props: { length: propsTab.id, id: propsTab.id } }, ['id', 'length']],
                ['props 為有 toJSON 之類別實例', { apiName: 't', props: new Fields() }, ['id']],
            ]) {
                let server = await newServer()
                await WRestapi({ ...quiet, serverHapi: server, routes: [el], proc })
                assert.deepEqual(tableOf(server).filter((v) => v.startsWith('GET /api/')), ['GET /api/t', ...cols.map((c) => `GET /api/t/${c}/{${c}}`)], note)
            }
        })

        it('props 未給、null、空物件: 路由與 swagger.json 完全相同, 該表列於 swagger.json 而 properties 為 {}', async function() {
            let exp = JSON.stringify(routesToSwagger('localhost:8080', 'api', [{ apiName: 't', props: {} }]), null, 4)
            for (let [note, el] of [['未給', { apiName: 't' }], ['undefined', { apiName: 't', props: undefined }], ['null', { apiName: 't', props: null }], ['空物件', { apiName: 't', props: {} }]]) {
                let server = await newServer()
                await WRestapi({ ...quiet, serverHapi: server, routes: [el], proc })
                assert.deepEqual(tableOf(server), ['GET /api/t', 'GET /swdoc/{file*}', 'POST /api/t', 'PUT /api/t'], note)
                assert.equal(fs.readFileSync(path.join('swdoc', 'swagger.json'), 'utf8'), exp, note)
                assert.deepEqual(propsOf(), {}, note)
            }
        })

        it('props 以其 JSON 表示為準: API 路由之欄位與 swagger.json 所列者相同', async function() {

            //mkProps, 自有欄位id而toJSON(於原型上)回傳v者
            let mkProps = (v) => Object.assign(Object.create({ toJSON: () => v }), { id: propsTab.id })

            class Field {
                get type() {
                    return 'string'
                }
            }
            for (let [note, props, exp] of [
                ['toJSON 多給一欄', mkProps(propsTab), propsTab],
                ['toJSON 少給一欄', mkProps({}), {}],
                ['不可列舉之 length', Object.defineProperty({ id: propsTab.id }, 'length', { value: 2 }), { id: propsTab.id }],
                ['原型上之 length', Object.assign(Object.create({ length: 2 }), { id: propsTab.id }), { id: propsTab.id }],
                ['欄位之 type 為原型上之存取器', { id: new Field() }, { id: {} }],
            ]) {
                let server = await newServer()
                await WRestapi({ ...quiet, serverHapi: server, routes: [{ apiName: 't', props }], proc })
                assert.deepEqual(colsOf(server), Object.keys(exp), note)
                assert.deepEqual(propsOf(), exp, note)
            }
        })

        it('routes 於呼叫當下讀完: 其後改動(等候啟動期間、處理請求時)不影響路由、swagger.json 與 proc 所收之表名', async function() {
            let { startOwn, stopAll } = mkServers(WRestapi)
            try {
                let routes = [{ apiName: 't', props: { id: { ...propsTab.id } } }]
                let got = []
                let pm = startOwn({ ...quiet, routes, proc: (o) => o.pm.resolve(got.push([o.apiName, o.propName, o.propValue])) })
                routes[0].props.extra = propsTab.name
                routes[0].props.id.type = 'changed'
                routes[0].apiName = 'other'
                routes.push({ apiName: 'later', props: {} })
                let { server } = await pm
                assert.deepEqual(tableOf(server).filter((v) => v.startsWith('GET ')), ['GET /api/t', 'GET /api/t/id/{id}', 'GET /swdoc/{file*}'])
                assert.deepEqual(Object.keys(swOf().paths), ['/t', '/t/id/{id}'])
                assert.deepEqual(propsOf(), { id: propsTab.id })
                assert.equal((await inj(server, 'GET', '/api/t/id/a1')).status, 200)
                assert.deepEqual(got, [['t', 'id', 'a1']])
            }
            finally {
                await stopAll()
            }
        })

        it('欄位名為 prototype、name、length、0 等者可用, proc 收到路徑參數之值', async function() {
            let cols = ['prototype', 'name', 'length', '0', 'hasOwn', 'constructor2']
            let server = await newServer()
            await WRestapi({ ...quiet, serverHapi: server, routes: [{ apiName: 't', props: Object.fromEntries(cols.map((k) => [k, propsTab.id])) }], proc: ({ pm, propName, propValue }) => pm.resolve(`${propName}=${propValue}`) })
            for (let k of cols) {
                assert.deepEqual(sb(await inj(server, 'GET', `/api/t/${k}/v1`)), { status: 200, body: `${k}=v1` }, k)
            }
        })

        it('apiParent 非字串或空字串: 用預設 api; 字串照用', async function() {
            for (let [v, exp] of [[5, 'api'], [true, 'api'], [{}, 'api'], [[], 'api'], ['', 'api'], [null, 'api'], [undefined, 'api'], ['v1', 'v1']]) {
                let server = await newServer()
                await WRestapi({ ...quiet, serverHapi: server, routes: [{ apiName: 't', props: {} }], apiParent: v, proc })
                assert.ok(tableOf(server).includes(`GET /${exp}/t`), String(v))
                assert.equal(swOf().basePath, `/${exp}`)
            }
        })

        it('token 非字串: 用預設空字串(不拒絕); 字串(含空字串)照用', async function() {
            let r = [{ apiName: 't', props: propsTab }]
            for (let [v, exp] of [[5, ''], [true, ''], [{}, ''], [[], ''], [null, ''], [undefined, ''], ['', ''], ['abc', 'abc']]) {
                await WRestapi({ ...quiet, serverHapi: await newServer(), routes: r, token: v, proc })
                assert.equal(swOf().paths['/t'].get.parameters[0].default, exp, String(v))
            }
        })

        it('serverHapi 為 undefined 或 null: 視為未給, 自行起服務', async function() {
            for (let v of [undefined, null]) {
                let s = stubOwn()
                await WRestapi({ ...quiet, serverHapi: v, routes: [], proc })
                assert.equal(s.calls.length, 1, String(v))
                s.restore()
            }
        })

        it('只給 proc: 其餘全部取預設(自行起服務於 8080, 文件於 swdoc)', async function() {
            let s = stubOwn()
            let cw = captureConsole('warn')
            try {
                await WRestapi({ proc })
            }
            finally {
                cw.restore()
            }
            assert.deepEqual(s.calls, [{ port: 8080, debug: false }])
            assert.equal(swOf().host, 'localhost:8080')
            assert.deepEqual(tableOf(s.servers[0]), ['GET /swdoc/{file*}'])
        })

        it('docFolder 未給(undefined、null): 取預設 swdoc', async function() {
            for (let v of [undefined, null]) {
                let server = await newServer()
                await WRestapi({ ...quiet, serverHapi: server, routes: [], docFolder: v, proc })
                assert.deepEqual(tableOf(server), ['GET /swdoc/{file*}'])
                assert.ok(fs.existsSync(path.join('swdoc', 'swagger.json')))
                fs.rmSync(path.join('swdoc', 'swagger.json'))
            }
        })

        it('O8 docFolder 之子層與含點之名稱可用(不誤拒)', async function() {
            for (let v of ['swdoc', 'web/doc', 'a.b/c..d']) {
                fs.mkdirSync(v, { recursive: true })
                let server = await newServer()
                await WRestapi({ ...quiet, serverHapi: server, routes: [], docFolder: v, proc })
                assert.deepEqual(tableOf(server), [`GET /${v}/{file*}`])
                assert.equal(sb(await inj(server, 'GET', `/${v}/swagger.json`)).status, 200)
                assert.ok(fs.existsSync(path.join(v, 'swagger.json')), v)
            }
        })

        it('O8 docFolder 之名稱含網址須編碼之字元: 啟動成功, 印出之網址即可取得文件頁, 寫檔於原名之資料夾', async function() {
            let { startOwn, stopAll } = mkServers(WRestapi)
            try {
                for (let [v, exp] of [
                    ['my docs', 'my%20docs'],
                    [' lead', '%20lead'],
                    ['文件', '%E6%96%87%E4%BB%B6'],
                    ['a#1', 'a%231'],
                    ['50%', '50%25'],
                    ['a%20b', 'a%2520b'],
                    ['{b}', '%7Bb%7D'],
                    ['[x]^`', '%5Bx%5D%5E%60'],
                    ['a\u3000', 'a%E3%80%80'],
                    ['web/我 的#1', 'web/%E6%88%91%20%E7%9A%84%231'],
                    ['.a-b_c~\'(d)!$&+,;=@', '.a-b_c~\'(d)!$&+,;=@'],
                ]) {
                    fs.mkdirSync(v, { recursive: true })
                    fs.writeFileSync(path.join(v, 'index.html'), `page of ${v}`, 'utf8')
                    let { server, lines } = await startOwn({ ...quiet, routes: [], docFolder: v, proc })
                    let url = `${server.info.uri}/${exp}/index.html`
                    assert.deepEqual(lines, [`Server running at: ${server.info.uri}`, `Server for API Documents running at: ${url}`], v)
                    let r = await fetch(url)
                    assert.deepEqual([r.status, await r.text()], [200, `page of ${v}`], v)
                    assert.deepEqual(tableOf(server), [`GET /${exp}/{file*}`], v)
                    assert.ok(fs.existsSync(path.join(v, 'swagger.json')), v)
                    assert.equal((await fetch(`${server.info.uri}/zzz/index.html`)).status, 404, v)
                }
            }
            finally {
                await stopAll()
            }
        })

        it('O2 verify 未給(undefined、null): 不驗證, 照常使用', async function() {
            for (let v of [undefined, null]) {
                let server = await newServer()
                await WRestapi({ ...quiet, serverHapi: server, routes: mkRoutes(), proc, verify: v })
                assert.deepEqual(sb(await inj(server, 'GET', '/api/tab')), { status: 200, body: 'ok' })
            }
        })

    })


    describe('回覆時限', function() {

        //msOf, 各路由之回覆時限, 去重後之['api <值>', 'doc <值>']
        let msOf = (server) => [...new Set(server.table().map((v) => `${v.path.startsWith('/swdoc/') ? 'doc' : 'api'} ${v.settings.timeout.server}`))].sort()

        it('O4 replyTimeoutMs: 有效者照用, 無效或未給為 60000; 全部 API 路由皆有, 文件路由不設', async function() {
            for (let [v, exp] of [[1, 1], ['500', 500], [2147483647, 2147483647], [0, 60000], [-1, 60000], [1.5, 60000], [2147483648, 60000], ['x', 60000], [{}, 60000], [undefined, 60000]]) {
                let server = await newServer()
                await WRestapi({ ...quiet, serverHapi: server, routes: mkRoutes(), proc, replyTimeoutMs: v })
                assert.deepEqual(msOf(server), [`api ${exp}`, 'doc false'], String(v))
            }
        })

        it('O4b 外部伺服器設有 routes.timeout.server: 未給或無效者沿用(超過 2147483647 者不沿用), 有給者以 replyTimeoutMs 為準; 文件路由一律依該伺服器', async function() {
            for (let [msServer, opt, exp] of [
                [200, {}, ['api 200', 'doc 200']],
                [200, { replyTimeoutMs: 0 }, ['api 200', 'doc 200']],
                [200, { replyTimeoutMs: 2147483648 }, ['api 200', 'doc 200']],
                [300000, {}, ['api 300000', 'doc 300000']],
                [200, { replyTimeoutMs: 700 }, ['api 700', 'doc 200']],
                [1, {}, ['api 1', 'doc 1']],
                [2147483647, {}, ['api 2147483647', 'doc 2147483647']],
                [2147483648, {}, ['api 60000', 'doc 2147483648']],
                [2147483648, { replyTimeoutMs: 700 }, ['api 700', 'doc 2147483648']],
            ]) {
                let server = await newServer({ routes: { timeout: { server: msServer } } })
                await WRestapi({ ...quiet, serverHapi: server, routes: mkRoutes(), proc, ...opt })
                assert.deepEqual(msOf(server), exp, JSON.stringify([msServer, opt]))
            }
        })

        it('O4 checkTimeoutMs 給了者真的用於 verify: verify 一直未完成, 於其值之後、預設之 10000 之前回 401, 不執行 proc', async function() {
            let nProc = 0
            let server = await newServer()
            await WRestapi({ ...quiet, serverHapi: server, routes: mkRoutes(), proc: () => nProc++, verify: () => new Promise(() => {}), checkTimeoutMs: 300 })
            let t0 = Date.now()
            assert.deepEqual(sb(await inj(server, 'GET', '/api/tab', undefined, 9000)), fails.unauthorized)
            assert.ok(Date.now() - t0 >= 250)
            assert.equal(nProc, 0)
        })

        it('O4b proc 不呼叫 pm: 到期回 503, 給了 replyTimeoutMs 者於其值之後才回覆', async function() {
            for (let [opt, msMin] of [[{}, 150], [{ replyTimeoutMs: 0 }, 150], [{ replyTimeoutMs: 700 }, 650]]) {
                let server = await newServer({ routes: { timeout: { server: 200 } } })
                await WRestapi({ ...quiet, serverHapi: server, routes: mkRoutes(), proc: () => {}, ...opt })
                let t0 = Date.now()
                assert.deepEqual(sb(await inj(server, 'GET', '/api/tab')), fails.unavailable, JSON.stringify(opt))
                assert.ok(Date.now() - t0 >= msMin, JSON.stringify(opt))
            }
        })

    })


    describe('選項: 給了而無效即拒絕(訊息為固定詞彙, 不含輸入值), 先於任何副作用', function() {

        it('O1 proc 未給或不是函數(含拼錯鍵名、async generator 函數)', async function() {
            for (let [note, v] of [['未給', undefined], ['null', null], ['字串', 'SECRET-PROC'], ['數字', 5], ['物件', {}], ['布林', true], ['async generator', async function*() {}]]) {
                await rejectsBoth((o) => ({ ...o, proc: v }), msgs.proc, note)
            }
            await rejectsBoth(({ proc, ...o }) => ({ ...o, procs: proc }), msgs.proc, '拼成 procs')
        })

        it('O2 verify 給了而不是函數(含 async generator 函數、讀取即拋錯)', async function() {
            for (let [note, v] of [['字串', 'yes'], ['數字', 1], ['false', false], ['物件', {}], ['async generator', async function*() {}]]) {
                await rejectsBoth((o) => ({ ...o, verify: v }), msgs.verify, note)
            }
            await rejectsBoth((o) => Object.defineProperty({ ...o }, 'verify', {
                enumerable: true,
                get() {
                    throw new Error('SECRET-GETTER')
                },
            }), msgs.verify, '讀取即拋錯')
        })

        it('O3 serverHapi 不是 hapi 伺服器(非物件、缺 route、ext 或 table 函數、函數型物件): 不另起服務', async function() {
            let f = () => {}
            for (let v of ['SECRET-SH', 5, true, {}, f, { route: f, ext: f }, { route: f, table: f }, { ext: f, table: f }, { route: 1, ext: f, table: f }, { route: f, ext: 1, table: f }, { route: f, ext: f, table: 1 }, Object.assign(() => {}, { route: f, ext: f, table: f })]) {
                let s = stubOwn()
                await rejects(() => WRestapi({ ...quiet, serverHapi: v, routes: [], proc }), msgs.serverHapi, String(v))
                assert.equal(s.calls.length, 0, '不得自行起服務')
                assert.deepEqual(tmp.files(), [])
                s.restore()
            }
        })

        it('O3b serverHapi 只有三個同名函數: 由關卡拒絕, 不寫檔', async function() {
            let s = stubOwn()
            let f = () => {}
            await rejects(() => WRestapi({ ...quiet, serverHapi: { route: f, ext: f, table: f }, routes: mkRoutes(), proc }), 'attach: invalid server: must be a hapi server', '同名函數')
            assert.equal(s.calls.length, 0)
            assert.deepEqual(tmp.files(), [])
        })

        it('O8 docFolder 無效: 各段須為資料夾名且不為 . 與 ..', async function() {
            let bad = [
                5, true, {}, [], ' ', '', '\t', '/abs', '\\abs', 'C:/abs', 'C:rel', 'C:\\abs', '\\\\srv\\share', '..', '../x', 'a/../b', 'a\\..\\b', './..', 'x\0y',
                '.', './', './swdoc', 'a/./b', 'swdoc/', 'web//doc', 'web\\doc', 'swdoc.', 'swdoc ', 'nul', 'web/nul', '../SECRET-ABC-123',
                '\u3000', '\u00a0', '\ufeff', '\u3000/a', 'a/\u3000', 'a/\u00a0\u3000/b', 'a?b', '\ud800',
            ]
            for (let v of bad) {
                await rejectsBoth((o) => ({ ...o, docFolder: v }), msgs.docFolder, JSON.stringify(v))
            }
        })

        it('opt 未給或為 null: 以 proc 未給拒絕; opt 非一般物件(陣列、函數、數字、字串、Map、類別實例): 以 opt 不可讀拒絕', async function() {
            class Cls {}
            for (let [o, msg] of [[undefined, msgs.proc], [null, msgs.proc], ...[[], () => {}, 5, 'x', true, new Map(), new Cls()].map((v) => [v, msgs.opt])]) {
                let s = stubOwn()
                await rejects(() => WRestapi(o), msg, String(o))
                assert.equal(s.calls.length, 0)
                assert.deepEqual(tmp.files(), [])
                s.restore()
            }
        })

        it('檢查之次序: serverHapi、docFolder、verify、proc, 其後才為 routes 之元素', async function() {
            let bad = { serverHapi: 'x', docFolder: '.', verify: 1, proc: 1, routes: [5] }
            for (let k of ['serverHapi', 'docFolder', 'verify', 'proc']) {
                await rejects(() => WRestapi(bad), msgs[k], k)
                delete bad[k]
            }
            await rejects(() => WRestapi({ ...bad, proc }), 'invalid opt.routes[0]: must be an object', 'routes')
        })

        it('O9 routes 給了而不是陣列(含類陣列、Set、讀取即拋錯)', async function() {
            for (let [note, v] of [['字串', 'SECRET-ROUTES'], ['空字串', ''], ['物件', { apiName: 'x', props: {} }], ['類陣列', { 0: { apiName: 'x' }, length: 1 }], ['Set', new Set()], ['數字', 5], ['false', false], ['函數', () => {}]]) {
                await rejectsBoth((o) => ({ ...o, routes: v }), msgs.routes, note)
            }
            await rejectsBoth((o) => Object.defineProperty({ ...o }, 'routes', {
                enumerable: true,
                get() {
                    throw new Error('SECRET-GETTER')
                },
            }), msgs.routes, '讀取即拋錯')
        })

        it('O9 WRestapi、routesToAPI、routesToSwagger 對同一份無效之 routes 以相同之訊息拋錯', async function() {
            for (let [note, routes, msg] of [
                ['不是陣列', { apiName: 't' }, msgs.routes],
                ['元素為 null', [null], 'invalid opt.routes[0]: must be an object'],
                ['元素為 undefined', [undefined], 'invalid opt.routes[0]: must be an object'],
                ['空洞', [{ apiName: 'a' }, , { apiName: 'c' }], 'invalid opt.routes[1]: must be an object'], //eslint-disable-line no-sparse-arrays
                ['沒有 apiName', [{ props: propsTab }], 'invalid opt.routes[0].apiName: must be a non-empty string'],
                ['apiName 為空字串', [{ apiName: '' }], 'invalid opt.routes[0].apiName: must be a non-empty string'],
                ['props 為字串', [{ apiName: 't', props: 'SECRET' }], msgs.props(0)],
                ['欄位為 null', [{ apiName: 't', props: { id: null } }], msgs.props(0)],
                ['欄位名為 constructor', [{ apiName: 't', props: { constructor: propsTab.id } }], msgs.props(0)],
            ]) {
                await rejects(() => WRestapi({ ...quiet, routes, proc }), msg, note)
                assert.throws(() => routesToAPI(routes, 'api', proc), { name: 'Error', message: msg }, note)
                assert.throws(() => routesToSwagger('h', 'api', routes), { name: 'Error', message: msg }, note)
            }
        })

        it('routes 元素之欄位名與物件內建之名稱相同者(取不到路徑參數之值): 以 props 之訊息拒絕', async function() {
            let names = Object.getOwnPropertyNames(Object.prototype)
            assert.ok(names.includes('__proto__') && names.includes('constructor') && names.includes('toString'))
            for (let k of names) {
                let props = JSON.parse(`{"id":{"type":"string","description":"id"},"${k}":{"type":"string","description":"x"}}`)
                assert.deepEqual(Object.keys(props), ['id', k])
                await rejectsBoth((o) => ({ ...o, routes: [{ apiName: 't', props }] }), msgs.props(0), k)
            }
        })

        it('routes 元素之 apiName 非有效字串(帶索引)', async function() {
            let ok = { apiName: 'ok', props: {} }
            for (let [routes, msg] of [
                [[ok, { props: {} }], 'invalid opt.routes[1].apiName: must be a non-empty string'],
                [[{ apiName: 987654321, props: {} }], 'invalid opt.routes[0].apiName: must be a non-empty string'],
                [[ok, ok, { apiName: '', props: {} }], 'invalid opt.routes[2].apiName: must be a non-empty string'],
                [[{ apiName: null }], 'invalid opt.routes[0].apiName: must be a non-empty string'],
                [[{ apiName: {} }], 'invalid opt.routes[0].apiName: must be a non-empty string'],
                [[{ apiName: ['a'] }], 'invalid opt.routes[0].apiName: must be a non-empty string'],
            ]) {
                await rejectsBoth((o) => ({ ...o, routes }), msg, msg)
            }
        })

        it('props 有 toJSON 者只看其結果: toJSON 為自有鍵、原物件另有不是欄位之鍵者皆可用', async function() {
            let id = { type: 'string', description: 'd-id' }
            class WithMeta {
                constructor() {
                    this.version = 1
                    this.id = id
                }

                toJSON() {
                    return { id: this.id }
                }
            }
            for (let props of [{
                id,
                toJSON() {
                    return { id: this.id }
                }
            }, new WithMeta()]) {
                let gots = []
                for (let p of [props, { id }]) {
                    let server = await newServer()
                    await WRestapi({ ...quiet, serverHapi: server, routes: [{ apiName: 't', props: p }], proc })
                    gots.push({ sw: propsOf(), paths: server.table().map((v) => v.method + ' ' + v.path).sort() })
                }
                assert.deepEqual(Object.keys(gots[0].sw), ['id'])
                assert.deepEqual(gots[0], gots[1]) //與直接給 toJSON 之結果相同
            }
        })

        it('props 有 toJSON 而其結果不是由物件組成之物件者拒絕(帶索引)', async function() {
            for (let r of [undefined, null, 5, 'x', [], { id: 5 }, { constructor: {} }]) {
                await rejectsBoth((o) => ({ ...o, routes: [{ apiName: 'ok', props: { id: { type: 'string', description: 'd' }, toJSON: () => r } }] }), 'invalid opt.routes[0].props: must be an object of objects serializable to JSON', 'invalid opt.routes[0].props: must be an object of objects serializable to JSON')
            }
        })

        it('props 之 toJSON 於原型而物件本身不是欄位物件者: 只依 toJSON 之結果決定接受或拒絕', async function() {
            let id = { type: 'string', description: 'd-id' }
            let mk = (r) => Object.assign(Object.create({ toJSON: () => r }), { version: 1, tags: ['a'], note: 'n', id })
            assert.equal(Object.hasOwn(mk({}), 'toJSON'), false) //前提: 不是自有鍵

            for (let r of [undefined, null, 5, 'x', [], { id: 5 }, { constructor: {} }]) {
                await rejectsBoth((o) => ({ ...o, routes: [{ apiName: 't', props: mk(r) }] }), msgs.props(0), String(r))
            }

            let server = await newServer()
            await WRestapi({ ...quiet, serverHapi: server, routes: [{ apiName: 't', props: mk({ id }) }], proc })
            assert.deepEqual(colsOf(server), ['id'])
            assert.deepEqual(propsOf(), { id })
            assert.deepEqual(routesToAPI([{ apiName: 't', props: mk({ id }) }], 'api', proc).map((v) => v.path).filter((v) => v.includes('{')), Array(4).fill('/api/t/id/{id}'))
            assert.deepEqual(routesToSwagger('localhost:8080', 'api', [{ apiName: 't', props: mk({ id }) }]), routesToSwagger('localhost:8080', 'api', [{ apiName: 't', props: { id } }]))
        })

        it('routes 元素之 props 或其任一欄位之定義不是物件(帶索引, 不含欄位名)', async function() {
            let ok = { apiName: 'ok', props: propsTab }
            for (let [note, props] of [
                ['欄位為 null', { id: propsTab.id, SECRET: null }],
                ['欄位為 undefined', { SECRET: undefined }],
                ['欄位為數字', { SECRET: 5 }],
                ['欄位為字串', { SECRET: 'x' }],
                ['欄位為函數', { SECRET: () => {} }],
                ['欄位為陣列', { SECRET: [] }],
                ['props 為數字', 5],
                ['props 為字串', 'SECRET'],
                ['props 為函數', () => {}],
                ['props 為陣列', [propsTab.id]],
                ['props 為 Date', new Date(0)],
                ['欄位為 Date', { SECRET: new Date(0) }],
            ]) {
                await rejectsBoth((o) => ({ ...o, routes: [ok, { apiName: 't', props }] }), msgs.props(1), note)
            }
        })

        it('routes 元素之存取器拋錯: 不論拋出 Error 或其他值, 皆以同一訊息之 Error 拒絕, 不含所拋之文字', async function() {

            //thr, 於o加上讀取即拋出v之鍵k
            let thr = (o, k, v) => Object.defineProperty(o, k, {
                enumerable: true,
                get() {
                    throw v
                },
            })

            let apiName = 'invalid opt.routes[0].apiName: must be a non-empty string'
            for (let v of [new Error('SECRET'), 'SECRET', undefined]) {
                for (let [note, el, msg] of [
                    ['apiName', thr({ props: {} }, 'apiName', v), apiName],
                    ['props', thr({ apiName: 't' }, 'props', v), msgs.props(0)],
                    ['欄位', { apiName: 't', props: thr({}, 'id', v) }, msgs.props(0)],
                    ['欄位之 type', { apiName: 't', props: { id: thr({ description: 'd' }, 'type', v) } }, msgs.props(0)],
                    ['欄位之 description', { apiName: 't', props: { id: thr({ type: 'string' }, 'description', v) } }, msgs.props(0)],
                    ['欄位內更深之鍵', { apiName: 't', props: { id: { ...propsTab.id, items: [thr({}, 'a', v)] } } }, msgs.props(0)],
                ]) {
                    await rejectsBoth((o) => ({ ...o, routes: [el] }), msg, `${note} ${typeof v}`)
                }
            }
            let r = Proxy.revocable({}, {})
            r.revoke()
            await rejectsBoth((o) => ({ ...o, routes: [r.proxy] }), 'invalid opt.routes[0]: must be an object', '已撤銷之 Proxy')
        })

        it('routes 元素之 props 之 toJSON 拋錯, 或其 JSON 表示不是欄位物件: 以同一訊息之 Error 拒絕, 不含所拋之文字', async function() {
            for (let [note, fun] of [
                ['拋出 Error', () => {
                    throw new Error('SECRET')
                }],
                ['拋出具 name 與 message 之類別實例', () => {
                    throw new ErrLike()
                }],
                ['回傳 BigInt', () => 1n],
                ['回傳 undefined', () => undefined],
                ['回傳 null', () => null],
                ['回傳數字', () => 5],
                ['回傳字串', () => 'SECRET'],
                ['回傳陣列', () => [propsTab.id]],
                ['回傳之欄位為數字', () => ({ id: 5 })],
                ['回傳之欄位為陣列', () => ({ id: [] })],
            ]) {
                class Props {
                    id = propsTab.id
                    toJSON() {
                        return fun()
                    }
                }
                await rejectsBoth((o) => ({ ...o, routes: [{ apiName: 't', props: new Props() }] }), msgs.props(0), note)
            }
        })

        it('serverHapi 之存取器拋出不是 Error 之值: 仍以 Error 拒絕; 拋出 Error 者為該錯誤本身', async function() {
            let msg = 'WRestapi is not started: the thrown value is not an Error'
            for (let [v, exp] of [['SECRET', msg], [undefined, msg], [new RangeError('own'), 'own']]) {
                let serverHapi = { route: () => {}, ext: () => {}, table: () => [] }
                Object.defineProperty(serverHapi, 'settings', {
                    get() {
                        throw v
                    },
                })
                await rejects(() => WRestapi({ ...quiet, serverHapi, routes: [], proc }), exp, String(v))
            }
        })

        it('serverHapi 之存取器拋出具字串 name 與 message 之類別實例、已撤銷之 Proxy: 不當成 Error, 以固定訊息之 Error 拒絕, 不含其文字', async function() {
            let r = Proxy.revocable({}, {})
            r.revoke()
            for (let [note, v] of [['類別實例', new ErrLike()], ['已撤銷之 Proxy', r.proxy]]) {
                let serverHapi = { route: () => {}, ext: () => {}, table: () => [] }
                Object.defineProperty(serverHapi, 'settings', {
                    get() {
                        throw v
                    },
                })
                await rejects(() => WRestapi({ ...quiet, serverHapi, routes: [], proc }), 'WRestapi is not started: the thrown value is not an Error', note)
            }
        })

        it('routes 元素非物件(null、數字、字串、陣列)', async function() {
            for (let el of [null, undefined, 5, 'x', [], true]) {
                await rejectsBoth((o) => ({ ...o, routes: [{ apiName: 'ok', props: {} }, el] }), 'invalid opt.routes[1]: must be an object', String(el))
            }
            await rejectsBoth((o) => ({ ...o, routes: [{ apiName: 'ok', props: {} }, , { apiName: 'c', props: {} }] }), 'invalid opt.routes[1]: must be an object', '陣列之空洞') //eslint-disable-line no-sparse-arrays
        })

        it('O7 任一種無效輸入: 呼叫本身不拋錯, 由回傳之 Promise 拒絕', async function() {
            for (let [o, msg] of [[undefined, msgs.proc], [5, msgs.opt], [{ proc: 1 }, msgs.proc], [{ proc, verify: 1 }, msgs.verify], [{ proc, docFolder: '.' }, msgs.docFolder], [{ proc, serverHapi: 1 }, msgs.serverHapi], [{ proc, routes: [1] }, 'invalid opt.routes[0]: must be an object']]) {
                await rejects(() => WRestapi(o), msg, msg)
                await rejects(() => new WRestapi(o), msg, `new ${msg}`)
            }
        })

        it('欄位定義無法轉為 JSON(循環參照、BigInt): 拒絕, 外部伺服器沒有任何路由、不寫檔', async function() {
            let props = { id: { type: 'string', description: 'id' } }
            props.id.self = props
            for (let [note, v] of [['循環參照', props], ['BigInt', { id: { ...propsTab.id, n: 1n } }]]) {
                await rejectsBoth((o) => ({ ...o, routes: [{ apiName: 't', props: v }] }), msgs.props(0), note)
            }
        })

    })


    describe('表名含特殊字元', function() {

        let routes = [{ apiName: 'it\'s {tag}', props: { 'c\\ol': { type: 'string', description: 'it\'s' } } }]

        it('routesToAPI 之路徑與 routesToSwagger 之鍵皆為原字串', function() {
            assert.deepEqual([...new Set(routesToAPI(routes, 'api', proc).map((v) => v.path))], ['/api/it\'s {tag}', '/api/it\'s {tag}/c\\ol/{c\\ol}'])
            assert.deepEqual(Object.keys(routesToSwagger('h', 'api', routes).paths), ['/it\'s {tag}', '/it\'s {tag}/c\\ol/{c\\ol}'])
        })

        it('hapi 不收該路徑: 以其原訊息拒絕, 不寫 swagger.json', async function() {
            let server = await newServer()
            await rejects(() => WRestapi({ ...quiet, serverHapi: server, routes, proc }), 'Invalid path: /api/it\'s {tag}', '特殊字元')
            assert.deepEqual(tmp.files(), [])
        })

    })


    describe('以 WRestapi 掛載之 async proc 拒絕', function() {

        it('async proc 拋錯: 請求以 500 結束, 無未處理之拒絕', async function() {
            let un = captureUnhandled()
            try {
                let server = await newServer()
                await WRestapi({
                    ...quiet,
                    serverHapi: server,
                    routes: mkRoutes(),
                    proc: async () => {
                        throw new Error('async boom')
                    },
                })
                let r = await inj(server, 'GET', '/api/tab/id/a1')
                assert.deepEqual(sb(r), fails.handlerError)
                await wait(50)
            }
            finally {
                un.stop()
            }
            assert.deepEqual(un.list, [])
        })

    })


    describe('swagger.json 之驗證宣告', function() {

        it('W3 有 opt.verify 者宣告 Authorization 標頭, 沒有者與改版前相同', async function() {
            let args = ['localhost:8080', 'api', mkRoutes().reverse(), '']
            await WRestapi({ ...quiet, serverHapi: await newServer(), routes: mkRoutes(), proc, verify: () => true })
            let a = swOf()
            assert.deepEqual(a.securityDefinitions, { Authorization: { type: 'apiKey', name: 'Authorization', in: 'header', description: 'Bearer <token>' } })
            assert.deepEqual(a.security, [{ Authorization: [] }])
            assert.deepEqual(a, routesToSwagger(...args, { useAuth: true }))
            await WRestapi({ ...quiet, serverHapi: await newServer(), routes: mkRoutes(), proc })
            let b = swOf()
            assert.equal('securityDefinitions' in b, false)
            assert.equal('security' in b, false)
            assert.deepEqual(b, routesToSwagger(...args))
        })

        it('文件目錄之 swagger.json 不必驗證即可取得', async function() {
            let server = await newServer()
            await WRestapi({ ...quiet, serverHapi: server, routes: mkRoutes(), proc, verify: () => false })
            let r = await call(server, { method: 'GET', url: '/swdoc/swagger.json' })
            assert.equal(r.status, 200)
            assert.deepEqual(JSON.parse(r.body), swOf())
        })

    })

})
