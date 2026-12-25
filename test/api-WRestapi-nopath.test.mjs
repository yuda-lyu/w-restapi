import assert from 'assert/strict'
import { fails, enterTmp, watch, startSrvChild, rawReq } from './tools/helper.mjs'


let NAME = 'api-WRestapi-nopath'


//hapiErr, 外部伺服器自己之400
let hapiErr = (message) => ({ status: 400, body: JSON.stringify({ statusCode: 400, error: 'Bad Request', message }) })


//以獨立行程起服務並以原始連線送請求: 請求目標與 Host 標頭之各種寫法, 皆由關卡或外部伺服器回覆, proc 之累計次數只隨正常請求增加
describe('G9 請求目標不含路徑、完整網址與 Host 標頭', function() {

    watch()

    let tmp
    let child = null

    beforeEach(function() {
        tmp = enterTmp(NAME)
    })

    afterEach(async function() {
        if (child) {
            await child.stop()
            child = null
        }
        tmp.leave()
    })

    //start, 起一個獨立行程之伺服器, 回傳其埠
    let start = async (mode, token = '') => {
        child = await startSrvChild(mode, token, tmp.dir)
        return child.port
    }

    for (let [mode, name] of [['own', '自行起服務'], ['serverHapi', '掛到外部 serverHapi']]) {

        let isOwn = mode === 'own'

        for (let token of ['', 'tok']) {
            it(`${name}(${token ? '有' : '未'}給 token): 不含路徑者任何方法皆回 400(Host 為他主機者, 自行起服務為 403)且本體固定, 不呼叫 proc, 其後之正常請求照常受理`, async function() {
                let port = await start(mode, token)
                let got = []
                let exp = []
                let n = 0
                for (let method of ['GET', 'HEAD', 'POST', 'PUT', 'OPTIONS']) {
                    for (let target of ['x://h.test', 'x://h.test?a=1']) {
                        for (let [host, fail] of [['h.test', fails.badRequest], [undefined, isOwn ? fails.badHost : fails.badRequest]]) {
                            n++
                            got.push([method, target, host, await rawReq(port, method, target, [], '', host)])
                            exp.push([method, target, host, { status: fail.status, body: method === 'HEAD' ? '' : fail.body }]) //HEAD之回應無本體
                            got.push(await rawReq(port, 'GET', '/api/tab/id/a1'))
                            exp.push({ status: 200, body: `proc:${n}` })
                        }
                    }
                }
                assert.deepEqual(got, exp)
            })
        }

        it(`${name}: 帶 Origin、預檢標頭或本體者亦同`, async function() {
            let port = await start(mode)
            let origin = ['Origin: http://other.example', 'Access-Control-Request-Method: POST']
            for (let [host, fail] of [['h.test', fails.badRequest], [undefined, isOwn ? fails.badHost : fails.badRequest]]) {
                assert.deepEqual(await rawReq(port, 'GET', 'x://h.test', origin, '', host), fail)
                assert.deepEqual(await rawReq(port, 'OPTIONS', 'x://h.test', origin, '', host), fail)
                assert.deepEqual(await rawReq(port, 'POST', 'x://h.test', ['Content-Type: application/json', 'Content-Length: 7'], '{"a":1}', host), fail)
            }
            assert.deepEqual(await rawReq(port, 'GET', '/api/tab/id/a1'), { status: 200, body: 'proc:1' })
        })

        it(`${name}: 含路徑者之狀態碼; 完整網址而主機與 Host 不同者, ${isOwn ? '一律 403' : '只有本套件之路由 403, 其餘依該伺服器'}`, async function() {
            let port = await start(mode)
            let got = []
            for (let [method, target] of [['GET', '/'], ['GET', '/nope'], ['GET', '/host'], ['GET', 'x://h.test/'], ['GET', 'x://h.test/host'], ['GET', 'x://h.test/api/tab'], ['GET', 'http://h.test'], ['DELETE', '/api/tab']]) {
                got.push([method, target, (await rawReq(port, method, target)).status])
            }
            assert.deepEqual(got, [
                ['GET', '/', 404],
                ['GET', '/nope', 404],
                ['GET', '/host', isOwn ? 404 : 200], //GET /host 為外部伺服器自己之路由
                ['GET', 'x://h.test/', isOwn ? 403 : 404],
                ['GET', 'x://h.test/host', isOwn ? 403 : 200],
                ['GET', 'x://h.test/api/tab', 403],
                ['GET', 'http://h.test', isOwn ? 403 : 404], //http之網址無路徑者, 其路徑為 /
                ['DELETE', '/api/tab', 404],
            ])

            //無法解析之請求目標
            assert.deepEqual(await rawReq(port, 'OPTIONS', '*'), isOwn ? fails.badRequest : hapiErr('Invalid URL'))

            //以上皆不呼叫proc
            assert.deepEqual(await rawReq(port, 'GET', '/api/tab'), { status: 200, body: 'proc:1' })
        })

        it(`${name}: 完整網址而主機與 Host 相同者照常依路徑處理`, async function() {
            let port = await start(mode)
            assert.deepEqual(await rawReq(port, 'GET', 'x://h.test/api/tab', [], '', 'h.test'), { status: 200, body: 'proc:1' })
            assert.equal((await rawReq(port, 'GET', 'x://h.test/nope', [], '', 'h.test')).status, 404)
            assert.equal((await rawReq(port, 'GET', 'x://h.test/host', [], '', 'h.test')).status, isOwn ? 404 : 200)
            assert.equal((await rawReq(port, 'GET', 'http://h.test', [], '', 'h.test')).status, 404)
        })

        it(`${name}: 主機不同、Host 重複或格式不合者之回覆, 不呼叫 proc`, async function() {
            let port = await start(mode)
            let local = `localhost:${port}`

            //主機不同與重複: 本套件之路由(含文件)為403
            assert.deepEqual(await rawReq(port, 'GET', 'x://h.test/api/tab'), fails.badHost)
            assert.deepEqual(await rawReq(port, 'GET', 'x://h.test/swdoc/swagger.json'), fails.badHost)
            assert.deepEqual(await rawReq(port, 'GET', '/api/tab', [], '', [local, local]), fails.badHost)

            //外部伺服器自己之路由不受影響
            if (!isOwn) {
                assert.deepEqual(await rawReq(port, 'GET', '/host', [], '', [local, local]), { status: 200, body: 'host' })
            }

            //格式不合: 自行起服務者為403, 外部伺服器由其自行回覆
            assert.deepEqual(await rawReq(port, 'GET', '/api/tab', [], '', 'a b'), isOwn ? fails.badHost : hapiErr('Invalid host header'))

            assert.deepEqual(await rawReq(port, 'GET', '/api/tab'), { status: 200, body: 'proc:1' })
        })

    }

})
