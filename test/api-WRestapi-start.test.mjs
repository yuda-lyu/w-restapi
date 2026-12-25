import fs from 'fs'
import net from 'net'
import assert from 'assert/strict'
import Hapi from '@hapi/hapi'
import WRestapi from '../src/WRestapi.mjs'
import { hints, blocked, enterTmp, newServer, tableOf, captureHapiServer, captureAll, watch, mkServers, rawReq } from './tools/helper.mjs'


let NAME = 'api-WRestapi-start'


//oks, 一般之處理函數與驗證函數
let oks = { proc: ({ pm }) => pm.resolve('ok'), verify: () => true }


//quiet, 使啟動提示不印到主控台
let quiet = { funLog: () => {} }


//mkRoutes, 以表名產生routes, 皆沒有欄位
let mkRoutes = (...names) => names.map((apiName) => ({ apiName, props: {} }))


//toErr, 取得拒絕之原因, 沒有拒絕者為null
let toErr = (fun) => Promise.resolve().then(fun).then(() => null, (e) => e)


describe('WRestapi: 啟動與失敗', function() {

    watch()

    let tmp
    let restores
    let { startExt, startOwn, stopAll } = mkServers(WRestapi)

    beforeEach(function() {
        tmp = enterTmp(NAME)
        restores = []
    })

    afterEach(async function() {
        for (let f of restores.reverse()) {
            f()
        }
        await stopAll()
        tmp.leave()
    })

    //capture, 暫存主控台, 並使自行起服務者只聽127.0.0.1; 案後還原
    let capture = (opt) => {
        let cap = captureHapiServer(opt)
        let con = captureAll()
        restores.push(cap.restore, con.restore)
        return { servers: cap.servers, con }
    }


    describe('啟動完成才 resolve', function() {

        it('R1 自行起服務: resolve 之形狀, 此時已啟動; 兩行網址各印一次且於啟動後; 停止後不可連線', async function() {
            let cap = captureHapiServer()
            let seen = []
            let orig = console.log
            console.log = (msg) => seen.push([msg, cap.servers[0].info.started > 0])
            restores.push(cap.restore, () => {
                console.log = orig
            })
            let r = await WRestapi({ ...oks, routes: mkRoutes('a') })
            console.log = orig
            let server = cap.servers[0]
            assert.equal(cap.servers.length, 1)
            assert.deepEqual(Object.keys(r), ['server', 'gate'])
            assert.deepEqual(Object.keys(r.gate), ['route', 'table'])
            assert.equal(typeof r.gate.route, 'function')
            assert.equal(typeof r.gate.table, 'function')
            assert.equal(r.server, server)
            assert.ok(server.info.started > 0)
            assert.deepEqual(seen, [
                [`Server running at: ${server.info.uri}`, true],
                [`Server for API Documents running at: ${server.info.uri}/swdoc/index.html`, true],
            ])
            let { port } = server.info
            assert.deepEqual(await rawReq(port, 'GET', '/api/a'), { status: 200, body: 'ok' })
            await r.server.stop({ timeout: 10 })
            assert.equal(server.listener.listening, false) //不再監聽即不可連線; 不對該埠連線查證, 因其釋放後可能由其他行程取得
        })

        it('R2 埠已被占用: 以原錯誤拒絕(code 為 EADDRINUSE), 不印網址', async function() {
            let hold = net.createServer()
            await new Promise((resolve) => hold.listen(0, '127.0.0.1', resolve))
            try {
                let { con } = capture({ keepPort: true })
                let err = await toErr(() => WRestapi({ ...oks, port: hold.address().port, routes: [] }))
                assert.ok(err instanceof Error)
                assert.equal(err.code, 'EADDRINUSE')
                assert.deepEqual(con.log, [])
            }
            finally {
                await new Promise((resolve) => hold.close(resolve))
            }
        })

        it('R3 掛到外部伺服器: 於回傳前即已掛完全部路由(不等候即可讀得)', async function() {
            let server = await newServer()
            let p = WRestapi({ ...oks, ...quiet, serverHapi: server, routes: mkRoutes('a') })
            assert.deepEqual(tableOf(server), ['GET /api/a', 'GET /swdoc/{file*}', 'POST /api/a', 'PUT /api/a'])
            await p
        })

        it('R3 以 new 呼叫: 同直接呼叫, 得到 Promise 而 resolve 之形狀相同', async function() {
            let server = await newServer()
            let p = new WRestapi({ ...oks, ...quiet, serverHapi: server, routes: mkRoutes('a') })
            assert.equal(server.table().length, 4)
            assert.ok(p instanceof Promise)
            assert.deepEqual(Object.keys(await p), ['server', 'gate'])
        })

        it('R3 掛到已啟動之外部伺服器: 路由可用', async function() {
            let server = await startExt({ ...oks, ...quiet, routes: mkRoutes('a') }, {}, (s) => s.start())
            assert.deepEqual(await rawReq(server.info.port, 'GET', '/api/a'), { status: 200, body: 'ok' })
        })

        it('自行起服務而未給 verify 與 funLog: 提示走 console.warn 恰一則', async function() {
            let { con } = capture()
            await startOwn({ proc: oks.proc, routes: [] })
            assert.deepEqual(con.warn, [hints.noVerify])
            assert.deepEqual(con.error, [])
        })

    })


    describe('掛路由時失敗: 以原訊息拒絕, 不更動原有之 swagger.json', function() {

        beforeEach(function() {
            fs.writeFileSync('swdoc/swagger.json', 'old', 'utf8')
        })

        it('R4 外部伺服器沒有註冊 @hapi/inert: 沒有任何路由', async function() {
            let server = Hapi.server({ host: '127.0.0.1', port: 0 })
            let err = await toErr(() => WRestapi({ ...oks, ...quiet, serverHapi: server, routes: mkRoutes('a') }))
            assert.equal(err?.message, 'Unknown handler: directory')
            assert.equal(server.table().length, 0)
            assert.equal(fs.readFileSync('swdoc/swagger.json', 'utf8'), 'old')
        })

        for (let [name, names, msg] of [
            ['表名重複', ['a', 'b', 'b'], 'New route /api/b conflicts with existing /api/b'],
            ['表名含 hapi 不收之字元', ['a', 'b c'], 'Invalid path: /api/b c'],
        ]) {

            it(`R4b ${name}(外部伺服器)`, async function() {
                let err = await toErr(async () => WRestapi({ ...oks, ...quiet, serverHapi: await newServer(), routes: mkRoutes(...names) }))
                assert.equal(err?.message, msg)
                assert.equal(fs.readFileSync('swdoc/swagger.json', 'utf8'), 'old')
            })

            it(`R4b ${name}(自行起服務): 不監聽、不印網址`, async function() {
                let { servers, con } = capture()
                let err = await toErr(() => WRestapi({ ...oks, routes: mkRoutes(...names) }))
                assert.equal(err?.message, msg)
                assert.equal(fs.readFileSync('swdoc/swagger.json', 'utf8'), 'old')
                assert.deepEqual(servers.map((s) => s.listener.listening), [false])
                assert.deepEqual(con.log, [])
            })

        }

        it('R4b 外部伺服器設有 routes.json.escape: 由關卡拒絕, 沒有任何路由', async function() {
            let server = await newServer({ routes: { json: { escape: true } } })
            let err = await toErr(() => WRestapi({ ...oks, ...quiet, serverHapi: server, routes: mkRoutes('a') }))
            assert.equal(err?.message, 'route: invalid server: must not have routes.json.escape (GET /swdoc/{file*}, GET /api/a, POST /api/a, PUT /api/a)')
            assert.equal(server.table().length, 0)
            assert.equal(fs.readFileSync('swdoc/swagger.json', 'utf8'), 'old')
        })

    })


    describe('寫 swagger.json 失敗(docFolder 之資料夾不存在)', function() {

        it('R4c 外部伺服器: 以 ENOENT 拒絕而路由已全部掛入; 建好資料夾後以同一伺服器再呼叫即因路由重複而拒絕, 換新伺服器即可', async function() {
            let server = await newServer()
            let opt = { ...oks, ...quiet, docFolder: 'nofolder', routes: mkRoutes('a') }
            let err = await toErr(() => WRestapi({ ...opt, serverHapi: server }))
            assert.ok(err instanceof Error)
            assert.equal(err.code, 'ENOENT')
            assert.deepEqual(tableOf(server), ['GET /api/a', 'GET /nofolder/{file*}', 'POST /api/a', 'PUT /api/a'])
            fs.mkdirSync('nofolder')
            let err2 = await toErr(() => WRestapi({ ...opt, serverHapi: server }))
            assert.equal(err2?.message, 'New route /nofolder/{file*} conflicts with existing /nofolder/{file*}')
            assert.deepEqual(tmp.files(), [])
            await WRestapi({ ...opt, serverHapi: await newServer() })
            assert.deepEqual(tmp.files(), ['nofolder/swagger.json'])
        })

        it('R4c 自行起服務: 以 ENOENT 拒絕, 不監聽、不印網址', async function() {
            let { servers, con } = capture()
            let err = await toErr(() => WRestapi({ ...oks, docFolder: 'nofolder', routes: mkRoutes('a') }))
            assert.ok(err instanceof Error)
            assert.equal(err.code, 'ENOENT')
            assert.deepEqual(servers.map((s) => s.listener.listening), [false])
            assert.deepEqual(con.log, [])
        })

    })


    describe('測試之守門', function() {

        it('自行起服務而沒有限定本機: 監聽全部介面者由守門攔下並拒絕', async function() {
            let { servers } = capture({ keepPort: true, keepHost: true })
            let err = await toErr(() => WRestapi({ ...oks, port: 8125, routes: [] }))
            assert.equal(err?.message, 'guard: blocked listen (all):8125')
            assert.deepEqual(blocked.splice(0), ['guard: blocked listen (all):8125'])
            assert.deepEqual(servers.map((s) => s.listener.listening), [false])
        })

        it('連線至非本機位址、寫檔至暫存夾以外者, 亦由守門攔下', async function() {
            let err = await new Promise((resolve) => net.connect(9, '192.0.2.1').on('error', resolve))
            assert.equal(err.message, 'guard: blocked connect 192.0.2.1:9')
            assert.throws(() => fs.writeFileSync('../../../guard.txt', ''), { message: 'guard: blocked write guard.txt' })
            assert.equal(fs.existsSync('../../../guard.txt'), false)
            assert.equal(blocked.splice(0).length, 2)
        })

    })

})
