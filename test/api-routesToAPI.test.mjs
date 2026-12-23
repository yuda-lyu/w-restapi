import assert from 'assert'
import Hapi from '@hapi/hapi'
import routesToAPI from '../src/routesToAPI.mjs'
import { wait, inj, captureConsole, captureUnhandled } from './tools/helper.mjs'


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


//mk, 建立伺服器並掛上由 routesToAPI 產生之路由
async function mk(proc, rts = routes, apiParent = 'api') {
    let server = Hapi.server({})
    server.route(routesToAPI(rts, apiParent, proc))
    return server
}


//boomLike, 帶狀態碼之錯誤(hapi 依 isBoom 與 output 回應), 用於證明交給 hapi 之是原錯誤
function boomLike(code, name) {
    let e = new Error(name)
    e.isBoom = true
    e.output = { statusCode: code, payload: { statusCode: code, error: name, message: name }, headers: {} }
    return e
}


describe('routesToAPI: 現行正確行為(對改前src即綠)', function() {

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

    it('apiParent 之路徑: 字串為 /<apiParent>/<apiName>, 非字串為 /<apiName>', function() {
        let r = [{ apiName: 'a', props: {} }]
        assert.strictEqual(routesToAPI(r, 'v1', () => {})[0].path, '/v1/a')
        assert.strictEqual(routesToAPI(r, 5, () => {})[0].path, '/a')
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
            assert.deepStrictEqual(Object.keys(got), ['method', 'apiName', 'propName', 'propValue', 'payload', 'req', 'res', 'pm'])
            let { method, apiName, propName, propValue, payload } = got
            assert.deepStrictEqual({ method, apiName, propName, propValue, payload }, h.exp)
            assert.strictEqual(got.req.path, h.url)
            assert.strictEqual(typeof got.res.response, 'function')
            assert.strictEqual(typeof got.pm.resolve, 'function')
            assert.strictEqual(typeof got.pm.reject, 'function')
        })
    }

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


describe('routesToAPI: P1 proc 為 async 而拒絕(對改前src轉紅)', function() {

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
