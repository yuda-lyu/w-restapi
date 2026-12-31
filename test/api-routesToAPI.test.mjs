import assert from 'assert/strict'
import { createRequire } from 'module'
import { PassThrough } from 'stream'
import Hapi from '@hapi/hapi'
import createServGate from 'w-serv-gate/src/createServGate.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import routesToAPI from '../src/routesToAPI.mjs'
import { fails, wait, waitFor, inj, sb, captureConsole, captureAll, captureUnhandled, watch } from './tools/helper.mjs'


//Boom, hapi所用之例外類別(由hapi之位置解析, 不另列為相依)
let Boom = createRequire(createRequire(import.meta.url).resolve('@hapi/hapi'))('@hapi/boom')


let routes = [
    { apiName: 'tab', props: { id: { type: 'string', description: 'id' } } },
]


//七條有 proc 呼叫之路由(五處呼叫站點: GET 表、GET 欄、POST/PUT 表、POST/PUT 欄、DELETE 欄)
let hits = [
    { name: 'GET 表', method: 'GET', url: '/api/tab', exp: { method: 'GET', apiName: 'tab', propName: null, propValue: null, payload: null } },
    { name: 'GET 欄', method: 'GET', url: '/api/tab/id/a1', exp: { method: 'GET', apiName: 'tab', propName: 'id', propValue: 'a1', payload: null } },
    { name: 'POST 表', method: 'POST', url: '/api/tab', payload: { k: 1 }, exp: { method: 'POST', apiName: 'tab', propName: null, propValue: null, payload: { k: 1 } } },
    { name: 'POST 欄', method: 'POST', url: '/api/tab/id/a1', payload: { k: 2 }, exp: { method: 'POST', apiName: 'tab', propName: 'id', propValue: 'a1', payload: { k: 2 } } },
    { name: 'PUT 表', method: 'PUT', url: '/api/tab', payload: { k: 3 }, exp: { method: 'PUT', apiName: 'tab', propName: null, propValue: null, payload: { k: 3 } } },
    { name: 'PUT 欄', method: 'PUT', url: '/api/tab/id/a1', payload: { k: 4 }, exp: { method: 'PUT', apiName: 'tab', propName: 'id', propValue: 'a1', payload: { k: 4 } } },
    { name: 'DELETE 欄', method: 'DELETE', url: '/api/tab/id/a1', exp: { method: 'DELETE', apiName: 'tab', propName: 'id', propValue: 'a1', payload: null } },
]


//routeOf, 該路由於紀錄中之名稱(方法與路由樣板)
let routeOf = (h) => `${h.method} ${h.url.replace('/id/a1', '/id/{id}')}`


//mk, 建立伺服器並以關卡掛上由 routesToAPI 產生之路由; optGate為關卡之選項(預設不印紀錄), optApi為 routesToAPI 之選項
async function mk(proc, optGate = {}, optApi = {}) {
    let server = Hapi.server({ host: '127.0.0.1', port: 0 })
    let gate = createServGate({ verify: () => true, allowedOrigins: null, tag: 'w-restapi', funLog: () => {}, ...optGate })
    gate.attach(server, { external: true })
    gate.route(routesToAPI(routes, 'api', proc, { genFail: gate.genFail, ...optApi }))
    return server
}


//mkRecs, 收集關卡之失敗紀錄(不含啟動提示); 回傳{ recs, funLog }
function mkRecs() {
    let recs = []
    return {
        recs,
        funLog: (label, safe, detail) => {
            if (safe.kind) {
                recs.push({ label, safe, detail })
            }
        },
    }
}


//boomLike, 帶狀態碼之錯誤(hapi 依 isBoom 與 output 回應), 用於證明交給 hapi 之是原錯誤
function boomLike(code, name) {
    let e = new Error(name)
    e.isBoom = true
    e.output = { statusCode: code, payload: { statusCode: code, error: name, message: name }, headers: {} }
    return e
}


describe('routesToAPI: 路由清單與 proc 之呼叫', function() {

    watch()

    it('路由清單: 方法、路徑與次序(表: GET、POST、PUT; 欄: GET、POST、PUT、DELETE; 不提供 DELETE all)', function() {
        let apis = routesToAPI([
            { apiName: 'a', props: { x: {}, y: {} } },
            { apiName: 'b', props: {} },
        ], 'api', () => {})
        assert.deepStrictEqual(apis.map((v) => `${v.method} ${v.path}`), [
            'GET /api/a',
            'GET /api/a/x/{x}',
            'GET /api/a/y/{y}',
            'POST /api/a',
            'POST /api/a/x/{x}',
            'POST /api/a/y/{y}',
            'PUT /api/a',
            'PUT /api/a/x/{x}',
            'PUT /api/a/y/{y}',
            'DELETE /api/a/x/{x}',
            'DELETE /api/a/y/{y}',
            'GET /api/b',
            'POST /api/b',
            'PUT /api/b',
        ])
    })

    for (let [note, v, exp] of [['未給', undefined, '/api/a'], ['數字', 5, '/api/a'], ['null', null, '/api/a'], ['空字串', '', '/a'], ['字串', 'v1', '/v1/a']]) {
        it(`P2 apiParent 為${note}: 路徑為 ${exp}`, function() {
            assert.deepStrictEqual(routesToAPI([{ apiName: 'a', props: {} }], v, () => {}).map((r) => r.path), [exp, exp, exp])
        })
    }

    it('P1 每一筆皆宣告 gate 為 login 並帶回覆時限; 直接交給 server.route 即拋錯, 不會成為沒有檢查之路由', function() {
        let apis = routesToAPI(routes, 'api', () => {}, { replyTimeoutMs: 1234 })
        assert.strictEqual(apis.length, 7)
        for (let r of apis) {
            assert.deepStrictEqual(Object.keys(r), ['method', 'path', 'gate', 'options', 'handler'])
            assert.strictEqual(r.gate, 'login')
            assert.deepStrictEqual(r.options, { timeout: { server: 1234 } })
            let server = Hapi.server({})
            assert.throws(() => server.route(r), /"gate" is not allowed/)
            assert.strictEqual(server.table().length, 0)
        }
    })

    it('replyTimeoutMs: 有效者照用(含數字字串), 無效或未給為 60000', function() {
        for (let [v, exp] of [[1, 1], ['500', 500], [2147483647, 2147483647], [0, 60000], [1.5, 60000], [2147483648, 60000], ['x', 60000], [undefined, 60000]]) {
            assert.deepStrictEqual([...new Set(routesToAPI(routes, 'api', () => {}, { replyTimeoutMs: v }).map((r) => r.options.timeout.server))], [exp], String(v))
        }
        assert.deepStrictEqual(routesToAPI()?.length, 0)
        assert.strictEqual(routesToAPI(routes)[0].options.timeout.server, 60000)
    })

    it('opt.debug 為 true: 無效或拼錯之鍵各警告一則', function() {
        let lines = []
        getOptReader.resetWarned()
        routesToAPI(routes, 'api', () => {}, { debug: true, funLog: (msg) => lines.push(msg), genFail: () => {}, replyTimeoutMs: 5 })
        assert.deepStrictEqual(lines, [])
        routesToAPI(routes, 'api', () => {}, { debug: true, funLog: (msg) => lines.push(msg), genFail: 'SECRET-G', replyTimeoutMs: 0, gneFail: 1 })
        assert.deepStrictEqual(lines.sort(), [
            '[w-restapi routesToAPI] invalid opt.genFail: must be a function, using default null',
            '[w-restapi routesToAPI] invalid opt.gneFail: unknown option, ignored',
            '[w-restapi routesToAPI] invalid opt.replyTimeoutMs: must be an integer from 1 to 2147483647, using default 60000',
        ])
    })

    it('opt 之各鍵只讀一次, 依 genFail、replyTimeoutMs 之次序, debug 最後', function() {
        let order = []
        let opt = {}
        for (let [k, v] of [['debug', false], ['replyTimeoutMs', 1234], ['genFail', () => {}]]) {
            Object.defineProperty(opt, k, {
                enumerable: true,
                get() {
                    order.push(k)
                    return v
                },
            })
        }
        assert.strictEqual(routesToAPI(routes, 'api', () => {}, opt)[0].options.timeout.server, 1234)
        assert.deepStrictEqual(order, ['genFail', 'replyTimeoutMs', 'debug'])
    })

    it('routes 未給(undefined、null): 回傳空陣列; 給了而不是陣列或元素不合: 拋錯', function() {
        for (let v of [undefined, null]) {
            assert.deepStrictEqual(routesToAPI(v, 'api', () => {}), [])
        }
        assert.throws(() => routesToAPI('SECRET', 'api', () => {}), { message: 'invalid opt.routes: must be an array' })
        assert.throws(() => routesToAPI([...routes, { props: {} }], 'api', () => {}), { message: 'invalid opt.routes[1].apiName: must be a non-empty string' })
    })

    it('proc 給了而不是函數(含 async generator 函數): 拋錯; 未給(undefined、null)取預設, 請求於時限到期回 503', async function() {
        for (let v of ['SECRET', 5, false, {}, async function*() {}]) {
            assert.throws(() => routesToAPI(routes, 'api', v), { name: 'Error', message: 'invalid proc: must be a function' })
        }
        for (let v of [undefined, null]) {
            let server = await mk(v, {}, { replyTimeoutMs: 100 })
            assert.deepStrictEqual(sb(await inj(server, 'GET', '/api/tab')), fails.unavailable, String(v))
        }
    })

    it('routes 於呼叫當下讀完: 其後改動不影響路徑與 proc 所收之表名', async function() {
        let rs = [{ apiName: 'tab', props: { id: { type: 'string', description: 'id' } } }]
        let got = []
        let server = Hapi.server({ host: '127.0.0.1', port: 0 })
        let gate = createServGate({ verify: () => true, allowedOrigins: null, tag: 'w-restapi', funLog: () => {} })
        gate.attach(server, { external: true })
        let apis = routesToAPI(rs, 'api', ({ pm, apiName }) => pm.resolve(got.push(apiName)))
        rs[0].apiName = 'other'
        rs[0].props.extra = {}
        gate.route(apis)
        assert.strictEqual(server.table().length, 7)
        assert.strictEqual((await inj(server, 'GET', '/api/tab/id/a1')).status, 200)
        assert.deepStrictEqual(got, ['tab'])
    })

    for (let h of hits) {
        it(`${h.name}: proc 收到之物件鍵序與值, pm 完成即為回應`, async function() {
            let got = null
            let server = await mk((o) => {
                got = o
                o.pm.resolve(`done:${h.method}`)
            })
            let r = await inj(server, h.method, h.url, h.payload)
            assert.strictEqual(r.status, 200)
            assert.strictEqual(r.body, `done:${h.method}`)
            assert.deepStrictEqual(Object.keys(got), ['method', 'apiName', 'propName', 'propValue', 'payload', 'req', 'res', 'pm', 'genFail'])
            let { method, apiName, propName, propValue, payload } = got
            assert.deepStrictEqual({ method, apiName, propName, propValue, payload }, h.exp)
            assert.strictEqual(got.req.path, h.url)
            assert.strictEqual(typeof got.res.response, 'function')
            assert.strictEqual(typeof got.pm.resolve, 'function')
            assert.strictEqual(typeof got.pm.reject, 'function')
            assert.strictEqual(typeof got.genFail, 'function')
        })
    }

    it('genFail 未給或不是函數: 傳給 proc 者為 null', async function() {
        for (let v of [undefined, null, 'x', 5]) {
            let got = 'none'
            let server = await mk(({ pm, genFail }) => {
                got = genFail
                pm.resolve('ok')
            }, {}, { genFail: v })
            assert.strictEqual((await inj(server, 'GET', '/api/tab')).status, 200)
            assert.strictEqual(got, null, String(v))
        }
    })

    it('pm.resolve 回物件: 回應為 JSON', async function() {
        let server = await mk(({ pm }) => pm.resolve({ a: 1 }))
        let r = await inj(server, 'GET', '/api/tab')
        assert.strictEqual(r.status, 200)
        assert.deepStrictEqual(JSON.parse(r.body), { a: 1 })
    })

    it('不提供 DELETE all: 回 404', async function() {
        let server = await mk(({ pm }) => pm.resolve('x'))
        let r = await inj(server, 'DELETE', '/api/tab')
        assert.strictEqual(r.status, 404)
    })

    it('pm.reject: 回 500(字串與 Error 皆同); 帶狀態碼之錯誤依其狀態碼', async function() {
        let s1 = await mk(({ pm }) => pm.reject('boom'))
        assert.strictEqual((await inj(s1, 'GET', '/api/tab')).status, 500)
        let s2 = await mk(({ pm }) => pm.reject(new Error('boom')))
        assert.strictEqual((await inj(s2, 'GET', '/api/tab')).status, 500)
        let s3 = await mk(({ pm }) => pm.reject(boomLike(418, 'teapot')))
        assert.strictEqual((await inj(s3, 'GET', '/api/tab')).status, 418)
    })

    it('proc 同步拋錯: 回 500', async function() {
        for (let h of hits) {
            let server = await mk(() => {
                throw new Error('sync boom')
            })
            let r = await inj(server, h.method, h.url, h.payload)
            assert.strictEqual(r.status, 500, h.name)
        }
    })

    it('proc 為 async 且稍後才呼叫 pm.resolve: 等到 pm 完成才回應', async function() {
        let server = await mk(async ({ pm }) => {
            await wait(60)
            pm.resolve('late')
        })
        let r = await inj(server, 'GET', '/api/tab', undefined, 2000)
        assert.strictEqual(r.status, 200)
        assert.strictEqual(r.body, 'late')
    })

    it('proc 為 async 且正常完成而未呼叫 pm: 不代為結束(契約為呼叫 pm, 使用端可能稍後才呼叫)', async function() {
        let pmx = null
        let server = await mk(async ({ pm }) => {
            pmx = pm
        })
        let p = server.inject({ method: 'GET', url: '/api/tab' })
        let first = await Promise.race([p, wait(250).then(() => 'PENDING')])
        assert.strictEqual(first, 'PENDING')
        pmx.resolve('later') //使用端稍後才呼叫, 仍可完成請求
        let r = await p
        assert.strictEqual(r.statusCode, 200)
        assert.strictEqual(r.payload, 'later')
    })

    it('proc 之 async 完成且已呼叫 pm.resolve: 沒有未處理之拒絕、沒有 stderr 輸出', async function() {
        let un = captureUnhandled()
        let ce = captureConsole('error')
        try {
            let server = await mk(async ({ pm }) => {
                pm.resolve('ok')
            })
            let r = await inj(server, 'GET', '/api/tab')
            assert.strictEqual(r.status, 200)
            await wait(80)
        }
        finally {
            ce.restore()
            un.stop()
        }
        assert.deepStrictEqual(un.list, [])
        assert.deepStrictEqual(ce.lines, [])
    })

})


describe('routesToAPI: 失敗由關卡回覆', function() {

    watch()

    //ways, proc 失敗之各種寫法; msg為原文
    let msg = 'SECRET-F1'
    let ways = [
        ['同步拋錯', 'Error', () => {
            throw new Error(msg)
        }],
        ['async 拋錯', 'Error', async () => {
            throw new Error(msg)
        }],
        ['拋出 TypeError', 'TypeError', () => {
            throw new TypeError(msg)
        }],
        ['pm.reject(Error)', 'Error', ({ pm }) => pm.reject(new Error(msg))],
        ['pm.reject(字串)', 'Error', ({ pm }) => pm.reject(msg)],
    ]

    for (let [name, errType, proc] of ways) {
        it(`F1 proc ${name}: 七種路由皆為 500 固定內容; 主控台恰一筆摘要而不含原文, logDetail 者含原文, 有 funLog 者交給它而主控台 0 筆`, async function() {
            let { recs, funLog } = mkRecs()
            let s1 = await mk(proc, { funLog: undefined })
            let s2 = await mk(proc, { funLog: undefined, logDetail: true })
            let s3 = await mk(proc, { funLog })
            for (let h of hits) {
                let ce = captureConsole('error')
                let got = []
                try {
                    for (let s of [s1, s2, s3]) {
                        let r = await inj(s, h.method, h.url, h.payload)
                        got.push([sb(r), r.headers['content-type'], ce.lines.splice(0)])
                    }
                }
                finally {
                    ce.restore()
                }
                let exp = [fails.handlerError, 'application/json; charset=utf-8']
                assert.deepStrictEqual(got[0], [...exp, [`[w-restapi] request failed {"kind":"handlerError","reason":"thrown","reasonCode":"thrown","status":500,"route":"${routeOf(h)}","errType":"${errType}"}`]], h.name)
                assert.deepStrictEqual(got[1].slice(0, 2), exp, h.name)
                assert.strictEqual(got[1][2].length, 1, h.name)
                assert.ok(got[1][2][0].includes(msg), h.name)
                assert.deepStrictEqual(got[2], [...exp, []], h.name)
                assert.strictEqual(recs.length, 1, h.name)
                assert.strictEqual(recs[0].label, '[w-restapi] request failed')
                assert.deepStrictEqual(recs[0].safe, { kind: 'handlerError', reason: 'thrown', reasonCode: 'thrown', status: 500, route: routeOf(h), errType })
                assert.strictEqual(recs[0].detail.message, msg)
                recs.length = 0
            }
        })
    }

    for (let [name, send] of [
        ['拋出', (pm, e) => {
            throw e
        }],
        ['reject', async (pm, e) => {
            throw e
        }],
        ['pm.reject', (pm, e) => pm.reject(e)],
    ]) {
        it(`F3 genFail 經${name}: 七種路由皆為所給之狀態碼與本文, 有 data 者另含 data, 不含 cause; 5xx 一筆紀錄, 4xx 沒有`, async function() {
            let cause = new Error('SECRET-CAUSE')
            for (let [args, exp, nLine] of [
                [['petNotFound', 404, 'the pet is not found', { cause }], { status: 404, body: '{"err":"the pet is not found","code":"petNotFound"}' }, 0],
                [['locked', 423, 'the pet is locked', { data: { id: 'a1' }, cause }], { status: 423, body: '{"err":"the pet is locked","code":"locked","data":{"id":"a1"}}' }, 0],
                [['busy', 503, 'busy', { data: { a: 1 }, cause }], { status: 503, body: '{"err":"busy","code":"busy","data":{"a":1}}' }, 1],
            ]) {
                let server = await mk(({ pm, genFail }) => send(pm, genFail(...args)), { funLog: undefined })
                for (let h of hits) {
                    let ce = captureConsole('error')
                    let r
                    try {
                        r = await inj(server, h.method, h.url, h.payload)
                    }
                    finally {
                        ce.restore()
                    }
                    assert.deepStrictEqual(sb(r), exp, h.name)
                    assert.deepStrictEqual(ce.lines, nLine === 0 ? [] : [`[w-restapi] request failed {"kind":"${args[0]}","reason":"genFail","reasonCode":"genFail","status":${args[1]},"route":"${routeOf(h)}","errType":"Error"}`], h.name)
                }
            }
        })
    }

    it('F3 genFail 之 kind 含英文字母、數字、底線以外之字元, 或不以字母開頭: 500 固定內容; data 不是一般物件者不送出', async function() {
        for (let [args, exp] of [
            [['pet-not-found', 404, 'the pet is not found'], fails.handlerError],
            [['pet.notFound', 404, 'the pet is not found'], fails.handlerError],
            [['1pet', 404, 'the pet is not found'], fails.handlerError],
            [['pet_not_found2', 404, 'the pet is not found'], { status: 404, body: '{"err":"the pet is not found","code":"pet_not_found2"}' }],
            [['locked', 423, 'the pet is locked', { data: ['a1'] }], { status: 423, body: '{"err":"the pet is locked","code":"locked"}' }],
            [['locked', 423, 'the pet is locked', { data: 'a1' }], { status: 423, body: '{"err":"the pet is locked","code":"locked"}' }],
        ]) {
            let server = await mk(({ pm, genFail }) => pm.reject(genFail(...args)))
            assert.deepStrictEqual(sb(await inj(server, 'GET', '/api/tab')), exp, JSON.stringify(args))
        }
    })

    it('F3 genFail 之 status 不是 400 至 599 之整數, 或 msg 不是非空字串: 500 固定內容; 恰在上下限者為所給之狀態碼', async function() {
        for (let args of [['bad', 200, 'm'], ['bad', 399, 'm'], ['bad', 600, 'm'], ['bad', 404.5, 'm'], ['bad', '404', 'm'], ['bad', undefined, 'm'], ['bad', 404, ''], ['bad', 404, 5], ['bad', 404]]) {
            let server = await mk(({ pm, genFail }) => pm.reject(genFail(...args)))
            assert.deepStrictEqual(sb(await inj(server, 'GET', '/api/tab')), fails.handlerError, JSON.stringify(args))
        }
        for (let status of [400, 599]) {
            let server = await mk(({ pm, genFail }) => pm.reject(genFail('ok', status, 'm')))
            assert.deepStrictEqual(sb(await inj(server, 'GET', '/api/tab')), { status, body: '{"err":"m","code":"ok"}' }, String(status))
        }
    })

    it('F3 genFail 之 data 為空物件或無法轉為 JSON 者不送出; 只有後者另記一筆紀錄', async function() {
        let cir = {}
        cir.self = cir
        for (let [note, data, codes] of [['空物件', {}, ['genFail']], ['BigInt', { n: 1n }, ['dataNotSerializable', 'genFail']], ['循環參照', cir, ['dataNotSerializable', 'genFail']]]) {
            let { recs, funLog } = mkRecs()
            let server = await mk(({ pm, genFail }) => pm.reject(genFail('petNotFound', 404, 'the pet is not found', { data })), { funLog })
            assert.deepStrictEqual(sb(await inj(server, 'GET', '/api/tab')), { status: 404, body: '{"err":"the pet is not found","code":"petNotFound"}' }, note)
            assert.deepStrictEqual(recs.map((v) => v.safe.reasonCode).sort(), codes, note)
        }
    })

    it('F4 proc 以 Boom 回報: 4xx 保留狀態碼而本文為該狀態碼之標準文字, 503 不變, 其餘 5xx 為 500; 皆不含原訊息', async function() {
        let conflict = { status: 409, body: '{"err":"conflict","code":"clientError"}' }
        for (let [note, e, exp, nLine] of [
            ['Boom 404', Boom.notFound('SECRET-B'), fails.notFound, 0],
            ['Boom 409', Boom.conflict('SECRET-B'), conflict, 0],
            ['Boom 502', Boom.badGateway('SECRET-B'), fails.handlerError, 1],
            ['Boom 503', Boom.serverUnavailable('SECRET-B'), fails.unavailable, 1],
            ['isBoom 404', boomLike(404, 'SECRET-B'), fails.notFound, 0],
            ['isBoom 409', boomLike(409, 'SECRET-B'), conflict, 0],
            ['isBoom 502', boomLike(502, 'SECRET-B'), fails.handlerError, 1],
            ['isBoom 503', boomLike(503, 'SECRET-B'), fails.unavailable, 1],
        ]) {
            let server = await mk(({ pm }) => pm.reject(e), { funLog: undefined })
            let ce = captureConsole('error')
            let r
            try {
                r = await inj(server, 'GET', '/api/tab')
            }
            finally {
                ce.restore()
            }
            assert.deepStrictEqual(sb(r), exp, note)
            assert.strictEqual(ce.lines.length, nLine, note)
            assert.ok(!ce.lines.join().includes('SECRET-B'), note)
        }
    })

    it('F4 例外所帶之標頭只留 retry-after 與 allow', async function() {
        let e = Boom.tooManyRequests('x')
        Object.assign(e.output.headers, { 'Retry-After': '5', 'X-Other': '1' })
        let server = await mk(({ pm }) => pm.reject(e))
        let r = await inj(server, 'GET', '/api/tab')
        assert.strictEqual(r.status, 429)
        assert.strictEqual(r.headers['retry-after'], '5')
        assert.strictEqual('x-other' in r.headers, false)
    })

    it('F5 pm.resolve 無法送出之值: 500, 主控台一筆摘要而沒有堆疊', async function() {
        let cir = {}
        cir.self = cir
        for (let [note, v, exp] of [['循環參照', cir, fails.badResponse], ['BigInt', { a: 1n }, fails.badResponse], ['函數', () => {}, fails.badResponse], ['undefined', undefined, fails.handlerError]]) {
            let server = await mk(({ pm }) => pm.resolve(v), { funLog: undefined })
            let ce = captureConsole('error')
            let r
            try {
                r = await inj(server, 'GET', '/api/tab')
            }
            finally {
                ce.restore()
            }
            assert.deepStrictEqual(sb(r), exp, note)
            assert.strictEqual(ce.lines.length, 1, note)
            assert.match(ce.lines[0], /^\[w-restapi\] request failed \{[^\n]*\}$/, note)
            assert.ok(!ce.lines[0].includes('    at '), note)
        }
    })

    it('F5 pm.resolve() 同 pm.resolve(undefined), 為 500 而 code 為 handlerError; pm.resolve(null) 為 204', async function() {
        let r = await inj(await mk(({ pm }) => pm.resolve()), 'GET', '/api/tab')
        assert.deepStrictEqual(sb(r), fails.handlerError)
        let r2 = await inj(await mk(({ pm }) => pm.resolve(null)), 'GET', '/api/tab')
        assert.deepStrictEqual(sb(r2), { status: 204, body: '' })
    })

    it('F6 proc 以已凍結之 Error 拒絕(同步拋出、async 拋出、pm.reject): 500, 沒有未處理之拒絕', async function() {
        let un = captureUnhandled()
        try {
            let e = Object.freeze(new Error('frozen'))
            for (let [note, proc] of [
                ['同步拋出', () => {
                    throw e
                }],
                ['async 拋出', async () => {
                    throw e
                }],
                ['pm.reject', ({ pm }) => pm.reject(e)],
            ]) {
                assert.deepStrictEqual(sb(await inj(await mk(proc), 'GET', '/api/tab', undefined, 2000)), fails.handlerError, note)
            }
            await wait(50)
        }
        finally {
            un.stop()
        }
        assert.deepStrictEqual(un.list, [])
    })

    it('F7 成功之回覆: 狀態碼、本文與內容型別依 pm.resolve 所給者, proc 自己組成之回覆原樣送出', async function() {
        for (let [note, proc, status, body, type] of [
            ['物件', ({ pm }) => pm.resolve({ a: 1 }), 200, '{"a":1}', 'application/json; charset=utf-8'],
            ['字串', ({ pm }) => pm.resolve('s'), 200, 's', 'text/html; charset=utf-8'],
            ['null', ({ pm }) => pm.resolve(null), 204, '', undefined],
            ['Buffer', ({ pm }) => pm.resolve(Buffer.from('b')), 200, 'b', 'application/octet-stream'],
            ['自己之 409', ({ pm, res }) => pm.resolve(res.response({ my: 1 }).code(409)), 409, '{"my":1}', 'application/json; charset=utf-8'],
        ]) {
            let r = await inj(await mk(proc), 'GET', '/api/tab')
            assert.deepStrictEqual([r.status, r.body, r.headers['content-type']], [status, body, type], note)
        }
    })

    //viaHttp, 真正監聽後以fetch送出; 回傳{ status, type, body, recs }
    async function viaHttp(proc) {
        let { recs, funLog } = mkRecs()
        let server = await mk(proc, { funLog })
        await server.start()
        try {
            let r = await fetch(`${server.info.uri}/api/tab`)
            let body = await r.text()
            await wait(100)
            return { status: r.status, type: r.headers.get('content-type'), body, recs: recs.map((v) => [v.safe.kind, v.safe.status]) }
        }
        finally {
            await server.stop({ timeout: 10 })
        }
    }

    for (let k of ['abandon', 'close']) {
        it(`F9 不支援以 res.${k} 自行接手連線: 500, 一筆紀錄`, async function() {
            let r = await viaHttp(({ pm, req, res }) => {
                pm.resolve(res[k])
                setTimeout(() => {
                    if (!req.raw.res.headersSent) {
                        req.raw.res.end('late')
                    }
                }, 50)
            })
            assert.deepStrictEqual(r, { ...fails.handlerError, type: 'application/json; charset=utf-8', recs: [['handlerError', 500]] })
        })
    }

    it('F9 以 res.response(串流) 回覆: 200, 內容完整, 沒有紀錄', async function() {
        let r = await viaHttp(({ pm, res }) => {
            let st = new PassThrough()
            st.write('data: 1\n\n')
            pm.resolve(res.response(st).type('text/event-stream'))
            setTimeout(() => st.end('data: 2\n\n'), 50)
        })
        assert.deepStrictEqual([r.status, r.type.split(';')[0], r.body, r.recs], [200, 'text/event-stream', 'data: 1\n\ndata: 2\n\n', []])
    })

})


describe('routesToAPI: 回覆時限', function() {

    watch()

    it('T1 proc 不呼叫 pm: 七種路由皆於時限到期回 503, 各一筆紀錄', async function() {
        let { recs, funLog } = mkRecs()
        let server = await mk(() => {}, { funLog }, { replyTimeoutMs: 100 })
        for (let h of hits) {
            assert.deepStrictEqual(sb(await inj(server, h.method, h.url, h.payload)), fails.unavailable, h.name)
            assert.deepStrictEqual(recs.splice(0).map((v) => v.safe), [{ kind: 'unavailable', reason: 'timeout.server reached', reasonCode: 'serverTimeout', status: 503, route: routeOf(h), errType: 'Error' }], h.name)
        }
    })

    for (let [name, late, reasons] of [
        ['pm.resolve', (pm) => pm.resolve('late'), ['timeout.server reached']],
        ['pm.reject', (pm) => pm.reject(new Error('late')), ['timeout.server reached', 'thrown after the request is over']],
        ['拋錯', () => {
            throw new Error('late')
        }, ['timeout.server reached', 'thrown after the request is over']],
    ]) {
        it(`T2 到期後 proc 才${name}: 回覆仍為 503, 沒有未處理之拒絕, 紀錄 ${reasons.length} 筆`, async function() {
            let un = captureUnhandled()
            let con = captureAll()
            let { recs, funLog } = mkRecs()
            let done = false
            try {
                let server = await mk(async ({ pm }) => {
                    await wait(250)
                    done = true
                    late(pm)
                }, { funLog }, { replyTimeoutMs: 100 })
                assert.deepStrictEqual(sb(await inj(server, 'POST', '/api/tab', { a: 1 })), fails.unavailable)
                assert.strictEqual(done, false)
                assert.ok(await waitFor(() => done))
                await wait(100)
            }
            finally {
                con.restore()
                un.stop()
            }
            assert.deepStrictEqual(recs.map((v) => v.safe.reason), reasons)
            assert.deepStrictEqual(un.list, [])
            assert.deepStrictEqual(con.error, [])
        })
    }

    it('T4 proc 於時限內稍後才 pm.resolve: 照常回覆', async function() {
        let server = await mk(({ pm }) => {
            setTimeout(() => pm.resolve('later'), 100)
        }, {}, { replyTimeoutMs: 5000 })
        assert.deepStrictEqual(sb(await inj(server, 'GET', '/api/tab')), { status: 200, body: 'later' })
    })

})


describe('routesToAPI: proc 為 async 而拒絕', function() {

    watch()

    for (let h of hits) {
        it(`${h.name}: async proc 拋錯, 請求以 500 結束(不懸置)`, async function() {
            let un = captureUnhandled()
            try {
                let server = await mk(async () => {
                    throw new Error('async boom')
                })
                let r = await inj(server, h.method, h.url, h.payload)
                assert.notStrictEqual(r, 'HANG', '請求不得懸置')
                assert.strictEqual(r.status, 500)
                await wait(50)
            }
            finally {
                un.stop()
            }
            assert.deepStrictEqual(un.list, [], '不得有未處理之拒絕')
        })
    }

    it('以原錯誤 pm.reject: 帶狀態碼之錯誤依其狀態碼回應, 且 pm 之拒絕原因即為該錯誤物件', async function() {
        let thrown = boomLike(409, 'conflict')
        let seen = null
        let server = await mk(async ({ pm }) => {
            pm.catch((e) => {
                seen = e
            })
            throw thrown
        })
        let r = await inj(server, 'PUT', '/api/tab/id/z', { a: 1 })
        assert.notStrictEqual(r, 'HANG')
        assert.strictEqual(r.status, 409)
        assert.strictEqual(seen, thrown)
    })

    it('async proc 稍後才拒絕(請求尚在等待): 以原錯誤結束請求', async function() {
        let server = await mk(async () => {
            await wait(60)
            throw boomLike(418, 'late teapot')
        })
        let r = await inj(server, 'GET', '/api/tab', undefined, 2000)
        assert.notStrictEqual(r, 'HANG')
        assert.strictEqual(r.status, 418)
    })

    it('proc 回傳 thenable(非原生 Promise)而拒絕: 同樣以原錯誤結束請求', async function() {
        let thrown = boomLike(422, 'thenable')
        let server = await mk(() => ({
            then(onOk, onNg) {
                onNg(thrown)
            },
        }))
        let r = await inj(server, 'POST', '/api/tab', { a: 1 })
        assert.notStrictEqual(r, 'HANG')
        assert.strictEqual(r.status, 422)
    })

    it('thenable 之 then 自身拋錯: 視為拒絕, 請求以 500 結束', async function() {
        let server = await mk(() => ({
            then() {
                throw new Error('then boom')
            },
        }))
        let r = await inj(server, 'GET', '/api/tab')
        assert.notStrictEqual(r, 'HANG')
        assert.strictEqual(r.status, 500)
    })

    it('pm 已完成後 proc 才拒絕: 不改變已送出之回應, 無未處理之拒絕, stderr 輸出一行且已遮罩', async function() {
        let un = captureUnhandled()
        let ce = captureConsole('error')
        let r
        try {
            let server = await mk(async ({ pm }) => {
                pm.resolve('sent')
                await wait(30)
                throw new Error('late failure https://user:secretpw99@db.example.com/x Bearer abcdefghijklmnop1234567890')
            })
            r = await inj(server, 'GET', '/api/tab')
            await wait(200)
        }
        finally {
            ce.restore()
            un.stop()
        }
        assert.strictEqual(r.status, 200)
        assert.strictEqual(r.body, 'sent')
        assert.deepStrictEqual(un.list, [])
        assert.strictEqual(ce.lines.length, 1)
        assert.ok(ce.lines[0].includes('late failure'), ce.lines[0])
        assert.ok(!ce.lines[0].includes('secretpw99'), ce.lines[0])
        assert.ok(!ce.lines[0].includes('abcdefghijklmnop1234567890'), ce.lines[0])
        assert.ok(!ce.lines[0].includes('\n'), '只有一行')
    })

    it('已呼叫 pm.resolve 後, 處理 proc 回傳之 Promise 時同步拋錯(constructor 存取器拋錯): 回應不變, stderr 一行', async function() {
        let ce = captureConsole('error')
        let r
        try {
            let server = await mk(({ pm }) => {
                pm.resolve('sent')
                let p = Promise.resolve(1)
                Object.defineProperty(p, 'constructor', {
                    get() {
                        throw new Error('constructor getter')
                    },
                })
                return p
            })
            r = await inj(server, 'GET', '/api/tab')
            await wait(50)
        }
        finally {
            ce.restore()
        }
        assert.deepStrictEqual(sb(r), { status: 200, body: 'sent' })
        assert.deepStrictEqual(ce.lines, ['[w-restapi] proc rejected after pm was settled: Error: constructor getter'])
    })

    for (let [name, settle, exp, reasons] of [
        ['pm.resolve(一直未完成之 thenable)', (pm) => pm.resolve({ then() {} }), fails.unavailable, ['timeout.server reached']],
        ['pm.resolve(稍後才完成之 Promise)', (pm) => pm.resolve(wait(100).then(() => 'later')), { status: 200, body: 'later' }, []],
        ['pm.reject', (pm) => pm.reject(new Error('first')), fails.handlerError, ['thrown']],
    ]) {
        it(`已呼叫 ${name} 後 proc 才拒絕: 該原因不改變回應, stderr 恰一行`, async function() {
            let un = captureUnhandled()
            let ce = captureConsole('error')
            let { recs, funLog } = mkRecs()
            let r
            try {
                let server = await mk(async ({ pm }) => {
                    settle(pm)
                    await wait(10)
                    throw new Error('second')
                }, { funLog }, { replyTimeoutMs: 1000 })
                r = await inj(server, 'GET', '/api/tab')
                await wait(50)
            }
            finally {
                ce.restore()
                un.stop()
            }
            assert.deepStrictEqual(sb(r), exp)
            assert.deepStrictEqual(ce.lines, ['[w-restapi] proc rejected after pm was settled: Error: second'])
            assert.deepStrictEqual(recs.map((v) => v.safe.reason), reasons)
            assert.deepStrictEqual(un.list, [])
        })
    }

    it('已呼叫 pm.reject 後 proc 又同步拋錯: 以所拋之錯回覆, 沒有未處理之拒絕', async function() {
        let un = captureUnhandled()
        let r
        try {
            let server = await mk(({ pm }) => {
                pm.reject(boomLike(418, 'first'))
                throw boomLike(409, 'second')
            })
            r = await inj(server, 'GET', '/api/tab')
            await wait(50)
        }
        finally {
            un.stop()
        }
        assert.strictEqual(r.status, 409)
        assert.deepStrictEqual(un.list, [])
    })

    it('pm 已拒絕後 proc 才拒絕: 以先到之原因為準(第二個原因不改變回應)', async function() {
        let ce = captureConsole('error')
        let r
        try {
            let server = await mk(async ({ pm }) => {
                pm.reject(boomLike(418, 'first'))
                await wait(20)
                throw boomLike(409, 'second')
            })
            r = await inj(server, 'GET', '/api/tab')
            await wait(100)
        }
        finally {
            ce.restore()
        }
        assert.strictEqual(r.status, 418)
        assert.strictEqual(ce.lines.length, 1)
    })

    it('async proc 拒絕之原因為非 Error(字串、undefined、物件): 同樣結束請求且無未處理之拒絕', async function() {
        let un = captureUnhandled()
        let ce = captureConsole('error')
        try {
            for (let reason of ['str reason', undefined, { a: 1 }, null, 5]) {
                let server = await mk(async () => {
                    throw reason
                })
                let r = await inj(server, 'GET', '/api/tab')
                assert.notStrictEqual(r, 'HANG')
                assert.strictEqual(r.status, 500)
            }
            await wait(50)
        }
        finally {
            ce.restore()
            un.stop()
        }
        assert.deepStrictEqual(un.list, [])
    })

    it('proc 回傳帶 then 之函數(函數型 thenable)而拒絕: 同樣以原錯誤結束請求', async function() {
        let thrown = boomLike(423, 'function thenable')
        let server = await mk(() => Object.assign(() => {}, {
            then(onOk, onNg) {
                onNg(thrown)
            },
        }))
        let r = await inj(server, 'PUT', '/api/tab', { a: 1 })
        assert.notStrictEqual(r, 'HANG')
        assert.strictEqual(r.status, 423)
    })

    it('proc 回傳之物件於讀取 then 時拋錯: 視為拒絕(語意同 await), 以該錯誤結束請求', async function() {
        let thrown = boomLike(409, 'then getter')
        let server = await mk(() => ({
            get then() {
                throw thrown
            },
        }))
        let r = await inj(server, 'GET', '/api/tab')
        assert.notStrictEqual(r, 'HANG')
        assert.strictEqual(r.status, 409)
    })

    it('proc 回傳原生 Promise 而其 constructor 存取器拋錯(Promise.resolve 同步拋出): 視為拒絕, 以該錯誤結束請求', async function() {
        let thrown = boomLike(429, 'constructor getter')
        let server = await mk(() => {
            let p = Promise.resolve(1)
            Object.defineProperty(p, 'constructor', {
                get() {
                    throw thrown
                },
            })
            return p
        })
        let r = await inj(server, 'GET', '/api/tab/id/a1')
        assert.notStrictEqual(r, 'HANG')
        assert.strictEqual(r.status, 429)
    })

    it('[改前即綠] proc 同步回傳非 thenable 之各種值: 無作用, 回應仍由 pm 決定', async function() {
        let un = captureUnhandled()
        try {
            for (let v of ['str', 5, true, null, undefined, { a: 1 }, [1], () => {}]) {
                let server = await mk(({ pm }) => {
                    pm.resolve('ok')
                    return v
                })
                let r = await inj(server, 'GET', '/api/tab')
                assert.strictEqual(r.status, 200)
                assert.strictEqual(r.body, 'ok')
            }
            await wait(30)
        }
        finally {
            un.stop()
        }
        assert.deepStrictEqual(un.list, [])
    })

    //lateLine, pm 已完成後 proc 才以 reason 拒絕時, 取得 stderr 輸出之那一行(須恰一行且無未處理之拒絕)
    async function lateLine(reason) {
        let un = captureUnhandled()
        let ce = captureConsole('error')
        let r
        try {
            let server = await mk(async ({ pm }) => {
                pm.resolve('sent')
                await wait(10)
                throw reason
            })
            r = await inj(server, 'GET', '/api/tab')
            await wait(60)
        }
        finally {
            ce.restore()
            un.stop()
        }
        assert.strictEqual(r.status, 200)
        assert.deepStrictEqual(un.list, [])
        assert.strictEqual(ce.lines.length, 1)
        return ce.lines[0]
    }

    let PFX = '[w-restapi] proc rejected after pm was settled: '

    it('pm 已完成後 proc 才拒絕: stderr 該行之內容依原因之形態(字串、有名稱之 Error、名稱或訊息非字串之 Error、非 Error 之值), 多行訊息單行化', async function() {
        let eName = new Error('named')
        eName.name = 123
        let eMsg = new Error('m')
        eMsg.message = 42
        let cases = [
            ['plain string', 'plain string'],
            [new TypeError('type msg'), 'TypeError: type msg'],
            [eName, 'Error: named'],
            [eMsg, 'non-Error rejection (object)'],
            [{ message: 'looks like an error' }, 'non-Error rejection (object)'],
            [undefined, 'non-Error rejection (undefined)'],
            [5, 'non-Error rejection (number)'],
            [new Error('a\nb\r\nc'), 'Error: a b c'],
        ]
        for (let [reason, exp] of cases) {
            assert.strictEqual(await lateLine(reason), PFX + exp)
        }
    })

    it('pm 已完成後 proc 才拒絕: stderr 該行之文字上限 300 字(300 字不截斷, 301 字截為 300 字加 ...)', async function() {
        //'Error: ' 佔 7 字
        assert.strictEqual(await lateLine(new Error('x'.repeat(293))), PFX + 'Error: ' + 'x'.repeat(293))
        assert.strictEqual(await lateLine(new Error('x'.repeat(294))), PFX + ('Error: ' + 'x'.repeat(294)).slice(0, 300) + '...')
    })

    it('五處呼叫共用一份輔助: 各路由皆以同一方式處理(七條路由結果一致)', async function() {
        let res = []
        for (let h of hits) {
            let server = await mk(async () => {
                throw boomLike(418, 'x')
            })
            let r = await inj(server, h.method, h.url, h.payload)
            res.push(r.status)
        }
        assert.deepStrictEqual(res, [418, 418, 418, 418, 418, 418, 418])
    })

})
