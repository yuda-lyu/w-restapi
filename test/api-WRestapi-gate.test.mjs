import fs from 'fs'
import http from 'http'
import { PassThrough } from 'stream'
import { gzipSync } from 'zlib'
import assert from 'assert/strict'
import WRestapi from '../src/WRestapi.mjs'
import { fails, hints, enterTmp, newServer, wait, waitFor, call, sb, captureConsole, captureAll, captureUnhandled, watch, mkServers, rawHttp, rawReq } from './tools/helper.mjs'


let NAME = 'api-WRestapi-gate'


//tok, 測試用之權杖與其標頭; verify只收此權杖
let auth = 'Authorization: Bearer tok'
let headers = { authorization: 'Bearer tok' }
let verify = ({ token }) => token === 'tok'


//quiet, 使啟動提示與失敗紀錄不印到主控台
let quiet = { funLog: () => {} }


let routes = [{ apiName: 'tab', props: { id: { type: 'string', description: 'id description' } } }]


//modes, 兩種掛載方式
let modes = [['own', '自行起服務'], ['ext', '外部伺服器']]


//hapi404, 外部伺服器自己之404
let hapi404 = { status: 404, body: '{"statusCode":404,"error":"Not Found","message":"Not Found"}' }


describe('WRestapi: 驗證與失敗之回覆', function() {

    watch()

    let tmp
    let n = { proc: 0, verify: 0 }
    let { startExt, startOwn, start, stopAll } = mkServers(WRestapi)

    //proc, 計次並回覆固定文字
    let proc = ({ pm }) => {
        n.proc++
        pm.resolve('ok')
    }

    beforeEach(function() {
        tmp = enterTmp(NAME)
        n = { proc: 0, verify: 0 }
    })

    afterEach(async function() {
        await stopAll()
        tmp.leave()
    })


    describe('權限表與驗證', function() {

        //checkRoutes, 以實際路由對照寫死之權限表, 並逐條以沒有權杖者呼叫(作法見w-serv-gate之README〈以實際路由對照權限表〉)
        let checkRoutes = async ({ gate, uri, expected }) => {
            let rows = gate.table()

            //多一條、少一條、宣告改變都失敗
            assert.deepEqual(Object.fromEntries(rows.map((r) => [`${r.method} ${r.path}`, r.gate])), expected)
            assert.equal(rows.length, Object.keys(expected).length)

            //逐條以未授權者呼叫, 皆須被拒
            for (let r of rows.filter((v) => ![null, 'public'].includes(v.gate))) {
                let res = await new Promise((resolve, reject) => {
                    http.request(uri + r.path.replace(/\{\w+\}/g, 'x'), { method: r.method }, resolve).on('error', reject).end()
                })
                res.resume()
                assert.equal(res.statusCode, 401, `${r.method} ${r.path}`)
            }
        }

        //table, 兩張表各一欄之權限表
        let table = {
            'GET /swdoc/{file*}': 'public',
            'GET /api/a': 'login',
            'POST /api/a': 'login',
            'PUT /api/a': 'login',
            'GET /api/a/x/{x}': 'login',
            'POST /api/a/x/{x}': 'login',
            'PUT /api/a/x/{x}': 'login',
            'DELETE /api/a/x/{x}': 'login',
            'GET /api/b': 'login',
            'POST /api/b': 'login',
            'PUT /api/b': 'login',
            'GET /api/b/y/{y}': 'login',
            'POST /api/b/y/{y}': 'login',
            'PUT /api/b/y/{y}': 'login',
            'DELETE /api/b/y/{y}': 'login',
        }
        let twoTabs = [{ apiName: 'a', props: { x: { type: 'string', description: 'x' } } }, { apiName: 'b', props: { y: { type: 'string', description: 'y' } } }]

        it('G1 實際路由對照權限表(自行起服務): 沒有權杖者皆 401, proc 0 次', async function() {
            let { server, r } = await startOwn({ ...quiet, routes: twoTabs, proc, verify })
            await checkRoutes({ gate: r.gate, uri: server.info.uri, expected: table })
            assert.equal(n.proc, 0)
            assert.deepEqual(await rawReq(server.info.port, 'GET', '/api/a', [auth]), { status: 200, body: 'ok' })
        })

        it('G1 實際路由對照權限表(外部伺服器): 沒有權杖者皆 401, proc 0 次; 該伺服器自己之路由列為 null 且不受影響', async function() {
            let server = await newServer()
            server.route({ method: 'GET', path: '/host', handler: () => 'host' })
            let { gate } = await WRestapi({ ...quiet, serverHapi: server, routes: twoTabs, proc, verify })
            await server.start()
            try {
                await checkRoutes({ gate, uri: server.info.uri, expected: { ...table, 'GET /host': null } })
                assert.equal(n.proc, 0)
                assert.deepEqual(await rawReq(server.info.port, 'GET', '/host'), { status: 200, body: 'host' })
                assert.deepEqual(await rawReq(server.info.port, 'GET', '/api/b', [auth]), { status: 200, body: 'ok' })
            }
            finally {
                await server.stop({ timeout: 10 })
            }
        })

        for (let [name, fun] of [['true', () => true], ['resolve true', async () => true]]) {
            it(`G2 verify 之結果為 ${name}: 通過`, async function() {
                let server = await newServer()
                await WRestapi({ ...quiet, serverHapi: server, routes, proc, verify: fun, checkTimeoutMs: 100 })
                assert.deepEqual(sb(await call(server, { method: 'GET', url: '/api/tab' })), { status: 200, body: 'ok' })
                assert.equal(n.proc, 1)
            })
        }

        for (let [name, reason, fun] of [
            ['false', null, () => false],
            ['1', 'verify returned a value other than true or false', () => 1],
            ['字串 true', 'verify returned a value other than true or false', () => 'true'],
            ['物件', 'verify returned a value other than true or false', () => ({ err: 'x' })],
            ['undefined', 'verify returned a value other than true or false', () => {}],
            ['拋錯', 'verify threw', () => {
                throw new Error('SECRET-V')
            }],
            ['reject', 'verify threw', async () => {
                throw new Error('SECRET-V')
            }],
            ['永不完成', 'verify is not finished in time', () => new Promise(() => {})],
            ['逾時後才 true', 'verify is not finished in time', async () => {
                await wait(200)
                return true
            }],
            ['逾時後才 reject', 'verify is not finished in time', async () => {
                await wait(200)
                throw new Error('SECRET-V')
            }],
        ]) {
            it(`G2 verify 之結果為 ${name}: 401, 不執行 proc, 主控台 ${reason === null ? 0 : 1} 筆且不含所拋之文字`, async function() {
                let errCode = reason === 'verify is not finished in time' ? ',"errCode":"TIMEOUT"' : '' //逾時者之摘要另有errCode
                let reasonCode = { 'verify threw': 'verifyThrew', 'verify is not finished in time': 'verifyTimeout', 'verify returned a value other than true or false': 'verifyBadValue' }[reason]
                let un = captureUnhandled()
                let con = captureAll()
                try {
                    let server = await newServer()
                    await WRestapi({ serverHapi: server, routes, proc, verify: fun, checkTimeoutMs: 100 })
                    let r = await call(server, { method: 'GET', url: '/api/tab' })
                    assert.deepEqual(sb(r), fails.unauthorized)
                    assert.equal(r.headers['www-authenticate'], 'Bearer')
                    await wait(200)
                }
                finally {
                    con.restore()
                    un.stop()
                }
                assert.equal(n.proc, 0)
                assert.deepEqual(un.list, [])
                assert.deepEqual(con.error.map((v) => v.replace(/,"errType":"\w+"/, '')), reason === null ? [] : [`[w-restapi] request failed {"kind":"unauthorized","reason":"${reason}","reasonCode":"${reasonCode}","status":401,"route":"GET /api/tab"${errCode}}`])
            })
        }

        it('G3 verify 收到之引數: 早於讀取本體, 路徑參數已有值; 放於 req.app 者 proc 可取用', async function() {
            let got = null
            let server = await newServer()
            await WRestapi({
                ...quiet,
                serverHapi: server,
                routes,
                proc: ({ pm, req, payload }) => pm.resolve({ user: req.app.user, payload }),
                verify: (a) => {
                    got = { keys: Object.keys(a), token: a.token, method: a.method, path: a.path, payload: a.req.payload, params: { ...a.req.params } }
                    a.req.app.user = 'u1'
                    return true
                },
            })
            let r = await call(server, { method: 'POST', url: '/api/tab/id/a1', payload: { a: 1 }, headers })
            assert.deepEqual(got, { keys: ['token', 'method', 'path', 'req'], token: 'tok', method: 'POST', path: '/api/tab/id/{id}', payload: undefined, params: { id: 'a1' } })
            assert.deepEqual(sb(r), { status: 200, body: '{"user":"u1","payload":{"a":1}}' })
        })

        it('G3 Bearer 權杖含可見 ASCII 以外之字元: 視為沒有權杖, verify 收到空字串', async function() {
            let server = await newServer()
            let got = []
            await WRestapi({
                ...quiet,
                serverHapi: server,
                routes,
                proc,
                verify: ({ token }) => {
                    got.push(token)
                    return token !== ''
                },
            })
            for (let [tk, exp, status] of [['a-._~+/=!"#{}', 'a-._~+/=!"#{}', 200], ['權杖', '', 401], ['tok\u00e9', '', 401], ['to k', '', 401]]) {
                assert.equal((await call(server, { method: 'GET', url: '/api/tab', headers: { authorization: `Bearer ${tk}` } })).status, status, tk)
                assert.deepEqual(got.splice(0), [exp], tk)
            }
            assert.equal(n.proc, 1)
        })

        it('G3 HEAD 請求由 GET 之路由處理: verify 收到 HEAD 而 proc 收到 GET', async function() {
            let got = []
            let server = await newServer()
            await WRestapi({
                ...quiet,
                serverHapi: server,
                routes,
                proc: ({ pm, method }) => {
                    got.push(`proc ${method}`)
                    pm.resolve('ok')
                },
                verify: ({ method }) => {
                    got.push(`verify ${method}`)
                    return true
                },
            })
            assert.equal((await call(server, { method: 'HEAD', url: '/api/tab' })).status, 200)
            assert.deepEqual(got, ['verify HEAD', 'proc GET'])
        })

        it('G4 沒有權杖而只送出標頭: 不等本體即 401, 不執行 proc', async function() {
            let { server } = await startOwn({ ...quiet, routes, proc, verify })
            let r = await rawHttp(server.info.port, { method: 'POST', target: '/api/tab', headers: ['Content-Type: application/json', 'Content-Length: 1048577'] })
            assert.deepEqual(sb(r), fails.unauthorized)
            assert.ok(r.ms < 1000, `${r.ms} ms`)
            assert.equal(n.proc, 0)
        })

        for (let [mode, name] of modes) {

            it(`G5 啟動提示(${name}): 未給 verify 者提示一則, 外部伺服器另有一則; 有 funLog 者交給它而主控台 0 行`, async function() {
                for (let v of [undefined, verify]) {
                    let exp = [...(v ? [] : [hints.noVerify]), ...(mode === 'ext' ? [hints.external] : [])]
                    for (let hasLog of [false, true]) {
                        let got = []
                        let funLog = hasLog ? (...a) => got.push(a) : undefined
                        let cw = captureConsole('warn')
                        let ce = captureConsole('error')
                        try {
                            await start(mode, { routes, proc, verify: v, funLog })
                        }
                        finally {
                            cw.restore()
                            ce.restore()
                        }
                        assert.deepEqual(got, hasLog ? exp.map((t) => [t, { reasonCode: t === hints.external ? 'externalOnly' : 'noVerification' }]) : [], `${Boolean(v)} ${hasLog}`)
                        assert.deepEqual(cw.lines, hasLog ? [] : exp, `${Boolean(v)} ${hasLog}`)
                        assert.deepEqual(ce.lines, [])
                    }
                }
            })

            it(`G5 選項無效而拒絕者沒有提示(${name})`, async function() {
                let got = []
                let con = captureAll()
                try {
                    let serverHapi = mode === 'ext' ? await newServer() : undefined
                    await assert.rejects(WRestapi({ serverHapi, routes: [5], proc, funLog: (...a) => got.push(a) }), { message: 'invalid opt.routes[0]: must be an object' })
                    await assert.rejects(WRestapi({ serverHapi, routes: [5], proc }), { message: 'invalid opt.routes[0]: must be an object' })
                }
                finally {
                    con.restore()
                }
                assert.deepEqual([got, con.log, con.warn, con.error], [[], [], [], []])
            })

            it(`G6 未知路徑與不提供之 DELETE 全部(${name}): ${mode === 'own' ? '關卡' : '該伺服器'}之 404`, async function() {
                let server = await start(mode, { ...quiet, routes, proc, verify })
                let exp = mode === 'own' ? fails.notFound : hapi404
                assert.deepEqual(await rawReq(server.info.port, 'GET', '/nope'), exp)
                assert.deepEqual(await rawReq(server.info.port, 'DELETE', '/api/tab', [auth]), exp)
                assert.equal(n.proc, 0)
            })

            it(`G10 Cookie 標頭格式不合(${name}): 400, 先於驗證`, async function() {
                let server = await start(mode, {
                    ...quiet,
                    routes,
                    proc,
                    verify: (a) => {
                        n.verify++
                        return verify(a)
                    },
                })
                for (let hs of [[], [auth]]) {
                    assert.deepEqual(await rawReq(server.info.port, 'GET', '/api/tab', ['Cookie: a="b; c d"', ...hs]), fails.badRequest)
                }
                assert.deepEqual(n, { proc: 0, verify: 0 })
            })

        }

        for (let [mode, name] of modes) {
            it(`G13 請求本體之後還有不合語法之內容者(${name}): 400 而服務照常(由 w-serv-gate 1.0.2 提供)`, async function() {
                let server = await start(mode, { ...quiet, routes, proc, verify })
                let port = server.info.port
                //字元數少於位元組數, 即本體之後還有內容
                for (let body of ['{"x":"中文內容"', '{"x":"中文"}']) {
                    for (let i = 0; i < 5; i++) {
                        let r = sb(await rawHttp(port, { method: 'POST', target: '/api/tab', headers: [auth, 'Content-Type: application/json', `Content-Length: ${body.length}`], parts: [`${body}\r\n\r\n`] }))
                        assert.deepEqual(r, fails.badRequest)
                    }
                }
                assert.equal(n.proc, 0)
                assert.deepEqual(await rawReq(port, 'GET', '/api/tab', [auth]), { status: 200, body: 'ok' })
            })
        }

        for (let [mode, name] of modes) {
            it(`G14 proc 交出之串流於送出途中失敗(${name}): 該次回覆不完整, 服務照常, 紀錄恰一筆`, async function() {
                let logs = []
                let made = null
                let server = await start(mode, {
                    routes,
                    verify,
                    funLog: (...v) => logs.push(v),
                    proc: ({ pm }) => {
                        n.proc++
                        if (n.proc > 1) {
                            pm.resolve('ok')
                            return
                        }
                        made = new PassThrough()
                        made.write('part')
                        pm.resolve(made)
                    },
                })
                let port = server.info.port
                logs.length = 0
                let p = rawHttp(port, { target: '/api/tab', headers: [auth] })
                assert.ok(await waitFor(() => made !== null && server.info.started > 0 && made.readableFlowing))
                made.destroy(Object.freeze(new Error('zz-secret')))
                let r = await p
                assert.equal(r.status, 200)
                assert.equal(r.body, '4\r\npart\r\n') //沒有結尾之0長度區塊
                assert.deepEqual(await rawReq(port, 'GET', '/api/tab', [auth]), { status: 200, body: 'ok' })
                assert.equal(logs.length, 1)
                assert.ok(!JSON.stringify(logs[0][1]).includes('zz-secret'))
            })
        }

        it('G7 CORS(自行起服務): 預檢、200、401 皆允許請求之來源; 路徑無法解碼之預檢為 400 且主控台 0 行', async function() {
            let { server } = await startOwn({ ...quiet, routes, proc, verify })
            let { port } = server.info
            let origin = 'Origin: http://other.example'
            let pre = [origin, 'Access-Control-Request-Method: POST', 'Access-Control-Request-Headers: authorization']
            let r1 = await rawHttp(port, { method: 'OPTIONS', target: '/api/tab', headers: pre })
            let r2 = await rawHttp(port, { target: '/api/tab', headers: [origin, auth] })
            let r3 = await rawHttp(port, { target: '/api/tab', headers: [origin] })
            assert.deepEqual([r1, r2, r3].map((r) => [r.status, r.headers['access-control-allow-origin']]), [200, 200, 401].map((v) => [v, 'http://other.example']))
            assert.ok(r1.headers['access-control-allow-headers'].split(',').includes('Authorization'))
            let con = captureAll()
            let r4
            try {
                r4 = await rawReq(port, 'OPTIONS', '/api/tab/id/%', pre)
            }
            finally {
                con.restore()
            }
            assert.deepEqual(r4, fails.badRequest)
            assert.deepEqual([con.log, con.warn, con.error], [[], [], []])
        })

        it('G7 CORS(外部伺服器): 依該伺服器之設定, 沒有設定者皆沒有 CORS 標頭', async function() {
            let server = await startExt({ ...quiet, routes, proc, verify })
            let { port } = server.info
            let origin = 'Origin: http://other.example'
            let rs = [
                await rawHttp(port, { method: 'OPTIONS', target: '/api/tab', headers: [origin, 'Access-Control-Request-Method: POST'] }),
                await rawHttp(port, { target: '/api/tab', headers: [origin, auth] }),
                await rawHttp(port, { target: '/api/tab', headers: [origin] }),
            ]
            assert.deepEqual(rs.map((r) => Object.keys(r.headers).filter((k) => k.startsWith('access-control-'))), [[], [], []])
            assert.deepEqual(rs.slice(0, 2).map((r) => r.status), [404, 200])
        })

        it('G8 啟動後另加之路由(自行起服務): 以 server.route 加者 403, 以 gate.route 加者依其宣告', async function() {
            let { server, r } = await startOwn({ ...quiet, routes, proc, verify })
            r.server.route({ method: 'GET', path: '/late1', handler: () => 'late1' })
            r.gate.route({ method: 'GET', path: '/late2', gate: 'login', handler: () => 'late2' })
            let { port } = server.info
            assert.deepEqual(await rawReq(port, 'GET', '/late1', [auth]), fails.undeclared)
            assert.deepEqual(await rawReq(port, 'GET', '/late2'), fails.unauthorized)
            assert.deepEqual(await rawReq(port, 'GET', '/late2', [auth]), { status: 200, body: 'late2' })
        })

        it('G8 以 gate.route 一次給多條而其中一條不合: 以 hapi 之原訊息拋錯, 在它之前者已註冊並照常提供', async function() {
            let { server, r } = await startOwn({ ...quiet, routes, proc, verify })
            let mkR = (path) => ({ method: 'GET', path, gate: 'public', handler: () => path })
            assert.throws(() => r.gate.route([mkR('/extra1'), mkR('/bad path'), mkR('/extra2')]), { message: 'Invalid path: /bad path' })
            let { port } = server.info
            assert.deepEqual(await rawReq(port, 'GET', '/extra1'), { status: 200, body: '/extra1' })
            assert.deepEqual(await rawReq(port, 'GET', '/extra2'), fails.notFound)
        })

        it('T3 verify 於回覆時限之後才通過: 503, 其後不執行 proc', async function() {
            let done = false
            let server = await newServer()
            await WRestapi({
                ...quiet,
                serverHapi: server,
                routes,
                proc,
                replyTimeoutMs: 100,
                verify: async () => {
                    await wait(250)
                    done = true
                    return true
                },
            })
            assert.deepEqual(sb(await call(server, { method: 'GET', url: '/api/tab' })), fails.unavailable)
            assert.equal(done, false)
            assert.ok(await waitFor(() => done))
            await wait(50)
            assert.equal(n.proc, 0)
        })

    })


    describe('外部伺服器之既有設定', function() {

        it('G11 auth.default: 次序為 verify、該驗證、proc; 文件路由只受該驗證限制; 401 皆為關卡之形狀', async function() {
            let order = []
            let server = await newServer()
            server.auth.scheme('demo', () => ({
                authenticate: (req, h) => {
                    order.push('auth')
                    if (req.headers['x-k'] === '1') {
                        return h.authenticated({ credentials: { u: 1 } })
                    }
                    throw Object.assign(new Error('no'), { isBoom: true, isServer: false, output: { statusCode: 401, payload: { statusCode: 401, error: 'Unauthorized', message: 'no' }, headers: { 'WWW-Authenticate': 'Basic realm="host"', 'X-Other': '1' } } })
                },
            }))
            server.auth.strategy('demo', 'demo')
            server.auth.default('demo')
            await WRestapi({
                ...quiet,
                serverHapi: server,
                routes,
                proc: ({ pm }) => {
                    order.push('proc')
                    pm.resolve('ok')
                },
                verify: (a) => {
                    order.push('verify')
                    return verify(a)
                },
            })
            fs.writeFileSync('swdoc/index.html', '<p>doc</p>', 'utf8')
            for (let [url, hs, exp, expOrder] of [
                ['/api/tab', {}, fails.unauthorized, ['verify']],
                ['/api/tab', { 'x-k': '1' }, fails.unauthorized, ['verify']],
                ['/api/tab', headers, fails.unauthorized, ['verify', 'auth']],
                ['/api/tab', { ...headers, 'x-k': '1' }, { status: 200, body: 'ok' }, ['verify', 'auth', 'proc']],
                ['/swdoc/index.html', headers, fails.unauthorized, ['auth']],
                ['/swdoc/index.html', { 'x-k': '1' }, { status: 200, body: '<p>doc</p>' }, ['auth']],
            ]) {
                let note = JSON.stringify([url, hs])
                let r = await call(server, { method: 'GET', url, headers: hs })
                assert.deepEqual(sb(r), exp, note)
                assert.deepEqual(order.splice(0), expOrder, note)
                assert.equal(r.headers['www-authenticate'], exp.status === 401 ? 'Bearer' : undefined, note)
                assert.equal('x-other' in r.headers, false, note)
            }
        })

        it('G12 onPreResponse 與事件: 掛入前註冊者每個請求都執行, 掛入後註冊者只於成功與關卡自行拒絕時執行', async function() {
            let seen = []
            let ext = (tag) => (req, h) => {
                let r = req.response
                seen.push([tag, r.isBoom === true, r.isBoom ? r.output.statusCode : r.statusCode])
                return h.continue
            }
            let events = []
            let sources = []
            let server = await newServer({ debug: false })
            server.ext('onPreResponse', ext('前'))
            server.events.on({ name: 'request', channels: ['internal', 'error'] }, (req, ev) => events.push(ev.channel))
            server.events.on('response', (req) => sources.push(typeof req.response.source))
            await WRestapi({
                ...quiet,
                serverHapi: server,
                routes,
                verify,
                proc: ({ pm, propValue }) => {
                    if (propValue === 'x') {
                        throw new Error('zz')
                    }
                    pm.resolve({ a: 1 })
                },
            })
            server.ext('onPreResponse', ext('後'))

            //go, 送一個請求並待其response事件, 回傳其間所見
            let go = async (url, hs) => {
                seen.length = 0
                events.length = 0
                sources.length = 0
                let r = await call(server, { method: 'GET', url, headers: hs })
                assert.ok(await waitFor(() => sources.length === 1))
                return { r: sb(r), seen: [...seen], events: [...events], source: sources[0] }
            }

            let ok = await go('/api/tab', headers)
            assert.deepEqual(ok.r, { status: 200, body: '{"a":1}' })
            assert.deepEqual(ok.seen, [['前', false, 200], ['後', false, 200]])
            assert.equal(ok.source, 'string')

            let deny = await go('/api/tab', {})
            assert.deepEqual(deny.r, fails.unauthorized)
            assert.deepEqual(deny.seen, [['前', false, 401], ['後', false, 401]])

            let bad = await go('/api/tab/id/x', headers)
            assert.deepEqual(bad.r, fails.handlerError)
            assert.deepEqual(bad.seen, [['前', true, 500]])
            assert.deepEqual(bad.events, ['internal'])

            let none = await go('/swdoc/zz', {})
            assert.deepEqual(none.r, fails.notFound)
            assert.deepEqual(none.seen, [['前', true, 404]])
        })

        it('F10 routes.payload.failAction 為 ignore、log 或函數而本體不是合法 JSON: 400, 不執行 proc 與該函數', async function() {
            let nFail = 0
            let failFun = (req, h) => {
                nFail++
                return h.response('mine').code(422).takeover()
            }
            for (let failAction of ['ignore', 'log', failFun]) {
                let server = await newServer({ debug: false, routes: { payload: { failAction } } })
                await WRestapi({ ...quiet, serverHapi: server, routes, proc, verify })
                let r = await call(server, { method: 'POST', url: '/api/tab', headers: { ...headers, 'content-type': 'application/json' }, payload: '{"a":1x' })
                assert.deepEqual(sb(r), fails.badRequest, String(failAction))
            }
            assert.equal(n.proc, 0)
            assert.equal(nFail, 0)
        })

        it('F10 routes.payload.output 為 stream 而本體沒有 content-length: 411, 不執行 proc', async function() {
            let server = await startExt({ ...quiet, routes, proc, verify }, { routes: { payload: { output: 'stream' } } })
            let r = await rawReq(server.info.port, 'POST', '/api/tab', [auth, 'Content-Type: application/json', 'Transfer-Encoding: chunked'], '7\r\n{"a":1}\r\n0\r\n\r\n')
            assert.deepEqual(r, fails.lengthRequired)
            assert.equal(n.proc, 0)
        })

    })


    describe('本體', function() {

        //jsonOf, 恰為n位元組之合法JSON
        let jsonOf = (size) => `{"a":"${'x'.repeat(size - 8)}"}`

        //gz, 損壞之gzip本體
        let gz = gzipSync(Buffer.from('{"a":1}'))
        gz[12] ^= 0xff
        gz[14] ^= 0xff

        let json = 'Content-Type: application/json'
        let mp = '--B\r\nContent-Disposition: form-data; name="f"\r\n\r\nx\r\n--B--\r\n'
        let limit = 1048576

        for (let [mode, name] of modes) {

            it(`F2 已通過驗證(${name}): 本體過大、不合法或型別不收者為固定之失敗回覆, 只有恰為上限者執行 proc`, async function() {
                let server = await start(mode, { ...quiet, routes, proc, verify })
                let cases = [
                    ['超過上限 1 位元組', 'POST', '/api/tab', [json], jsonOf(limit + 1), fails.bodyTooLarge],
                    ['恰為上限', 'POST', '/api/tab', [json], jsonOf(limit), { status: 200, body: 'ok' }],
                    ['POST 不合法之 JSON', 'POST', '/api/tab', [json], '{"a":1x', fails.badRequest],
                    ['DELETE 不合法之 JSON', 'DELETE', '/api/tab/id/a1', [json], '{"a":1x', fails.badRequest],
                    ['型別不收', 'POST', '/api/tab', ['Content-Type: a/b'], 'x', fails.badMediaType],
                    ['multipart', 'POST', '/api/tab', ['Content-Type: multipart/form-data; boundary=B'], mp, fails.badMediaType],
                    ['損壞之 gzip', 'POST', '/api/tab', [json, 'Content-Encoding: gzip'], gz, fails.badRequest],
                ]
                let got = []
                for (let [note, method, target, hs, body] of cases) {
                    got.push([note, sb(await rawHttp(server.info.port, { method, target, headers: [auth, ...hs, `Content-Length: ${Buffer.byteLength(body)}`], parts: [body] }))])
                }
                assert.deepEqual(got, cases.map((v) => [v[0], v[5]]))
                assert.equal(n.proc, 1)
            })

            it(`F2b 已通過驗證而以 chunked 送出過大之本體(${name}): 沒有回覆而連線中斷, 不執行 proc, funLog 各得一筆`, async function() {
                let recs = []
                let server = await start(mode, {
                    routes,
                    proc,
                    verify,
                    funLog: (label, safe) => {
                        if (safe.kind) {
                            recs.push([safe.kind, safe.status])
                        }
                    },
                })
                let chunk = (s) => `${Buffer.byteLength(s).toString(16)}\r\n${s}\r\n`
                for (let [type, pre] of [['application/json', '{"a":"'], ['application/x-www-form-urlencoded', 'a=']]) {
                    recs.length = 0
                    let r = await rawHttp(server.info.port, {
                        method: 'POST',
                        target: '/api/tab',
                        headers: [auth, `Content-Type: ${type}`, 'Transfer-Encoding: chunked'],
                        parts: [chunk(pre), ...Array.from({ length: 17 }, () => chunk('x'.repeat(65536))), '0\r\n\r\n'],
                    })
                    assert.equal(r.status, null, type)
                    assert.ok(await waitFor(() => recs.length > 0), type)
                    await wait(30)
                    assert.deepEqual(recs, [['aborted', 499]], type)
                }
                assert.equal(n.proc, 0)
            })

        }

        it('F2c 本體未在時限內收完: 逾時後 1 秒內補完者 408, 一直未補完者中斷連線; 皆不執行 proc', async function() {
            let server = await startExt({ ...quiet, routes, proc, verify }, { routes: { payload: { timeout: 200 } } })
            let send = (...parts) => rawHttp(server.info.port, { method: 'POST', target: '/api/tab', headers: [auth, json, 'Content-Length: 20'], parts })
            assert.deepEqual(sb(await send('{', 600, '"a":1}             ')), fails.bodyTimeout)
            let r = await send('{')
            assert.equal(r.status, null)
            assert.ok(r.ms < 3000, `${r.ms} ms`)
            assert.equal(n.proc, 0)
        })

    })


    describe('文件路由', function() {

        it('F8 檔案照常提供; 不存在與沒有首頁之子資料夾為固定之失敗回覆; 皆不呼叫 verify', async function() {
            let server = await newServer()
            await WRestapi({
                ...quiet,
                serverHapi: server,
                routes,
                proc,
                verify: () => {
                    n.verify++
                    return false
                },
            })
            fs.writeFileSync('swdoc/index.html', '<p>doc</p>', 'utf8')
            fs.mkdirSync('swdoc/sub')
            fs.writeFileSync('swdoc/sub/a.txt', 'a', 'utf8')
            let get = async (url) => sb(await call(server, { method: 'GET', url }))
            assert.deepEqual(await get('/swdoc/index.html'), { status: 200, body: '<p>doc</p>' })
            assert.deepEqual(await get('/swdoc/swagger.json'), { status: 200, body: fs.readFileSync('swdoc/swagger.json', 'utf8') })
            assert.equal((await get('/swdoc/sub')).status, 302)
            assert.deepEqual(await get('/swdoc/zz'), fails.notFound)
            assert.deepEqual(await get('/swdoc/sub/'), fails.forbidden)
            assert.equal(n.verify, 0)
        })

    })


    describe('失敗之紀錄', function() {

        for (let [mode, name] of modes) {
            it(`F3 proc 以所收之 genFail 回報(${name}): 回所給之狀態碼、code、訊息與 data, 不含 cause`, async function() {
                let server = await start(mode, {
                    ...quiet,
                    routes,
                    verify,
                    proc: ({ pm, genFail }) => {
                        pm.reject(genFail('petNotFound', 404, 'the pet is not found', { data: { n: 1 }, cause: new Error('SECRET-CAUSE') }))
                    },
                })
                let r = await rawReq(server.info.port, 'GET', '/api/tab', [auth])
                assert.equal(r.status, 404)
                assert.deepEqual(JSON.parse(r.body), { err: 'the pet is not found', code: 'petNotFound', data: { n: 1 } })
            })
        }

        it('funLog 所得之引數: 有例外之失敗為三個, 沒有例外者(沒有通過 verify)只有兩個', async function() {
            for (let [isPass, n, status] of [[true, 3, 500], [false, 2, 401]]) {
                let calls = []
                let server = await newServer()
                await WRestapi({
                    serverHapi: server,
                    routes,
                    verify: () => isPass,
                    funLog: (...a) => calls.push(a),
                    proc: () => {
                        throw new Error('detail text')
                    },
                })
                assert.equal((await call(server, { method: 'GET', url: '/api/tab', headers })).status, status)
                let recs = calls.filter((v) => v[1].kind)
                assert.deepEqual(recs.map((v) => [v.length, v[0], v[1].status, v[2]?.message]), [[n, '[w-restapi] request failed', status, isPass ? 'detail text' : undefined]])
            }
        })

        it('proc 回覆不合法之 cookie 名稱: 500; 自行起服務者有 funLog 時主控台 0 筆而紀錄一筆, 沒有者只有一筆摘要', async function() {

            //go, 回傳主控台各次輸出與funLog所得之{ kind, status }
            let go = async (mode, hasLog) => {
                let recs = []
                let funLog = hasLog ? (label, safe) => safe.kind && recs.push([safe.kind, safe.status]) : undefined
                let server = await start(mode, { routes, verify, funLog, proc: ({ pm, res }) => pm.resolve(res.response('x').state('SECRET id', 'v')) })
                let con = captureAll()
                try {
                    assert.equal((await rawReq(server.info.port, 'GET', '/api/tab', [auth])).status, 500)
                    await waitFor(() => recs.length + con.error.length > 0)
                    await wait(30)
                }
                finally {
                    con.restore()
                }
                return { recs, lines: [...con.log, ...con.warn, ...con.error] }
            }

            assert.deepEqual(await go('own', true), { recs: [['sendFailed', 500]], lines: [] })
            let own = await go('own', false)
            assert.equal(own.lines.length, 1)
            assert.ok(own.lines[0].startsWith('[w-restapi] request failed {"kind":"sendFailed",'))
            assert.equal(own.lines[0].includes('SECRET'), false)

            //對照: 外部伺服器之除錯輸出依其設定, 預設由hapi印出例外之訊息
            let ext = await go('ext', true)
            assert.deepEqual(ext.recs, [['sendFailed', 500]])
            assert.equal(ext.lines.length, 1)
            assert.ok(ext.lines[0].includes('SECRET'))
        })

        it('logDetail 為 true 者主控台輸出摘要與例外, 未給者只有摘要', async function() {
            for (let [logDetail, exp] of [[true, '[w-restapi] request failed {"kind":"handlerError","reason":"thrown","reasonCode":"thrown","status":500,"route":"GET /api/tab","err":"Error: detail text"}'], [undefined, '[w-restapi] request failed {"kind":"handlerError","reason":"thrown","reasonCode":"thrown","status":500,"route":"GET /api/tab","errType":"Error"}']]) {
                let server = await newServer()
                let con = captureAll()
                try {
                    await WRestapi({
                        serverHapi: server,
                        routes,
                        verify,
                        logDetail,
                        proc: () => {
                            throw new Error('detail text')
                        },
                    })
                    assert.deepEqual(sb(await call(server, { method: 'GET', url: '/api/tab', headers })), fails.handlerError)
                }
                finally {
                    con.restore()
                }
                assert.deepEqual(con.error, [exp])
            }
        })

    })

})
