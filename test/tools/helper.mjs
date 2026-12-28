import fs from 'fs'
import net from 'net'
import path from 'path'
import assert from 'assert/strict'
import { spawn } from 'child_process'
import { fileURLToPath } from 'url'
import Hapi from '@hapi/hapi'
import Inert from '@hapi/inert'
import { blocked } from './guard.mjs'


//hapiServer, 載入時取得之真實Hapi.server(其後被包裝取代時, newServer仍建立真實伺服器)
let hapiServer = Hapi.server


//dirTest, test資料夾絕對路徑(由本檔位置推導, 僅用於測試暫存夾)
let dirTest = path.dirname(path.dirname(fileURLToPath(import.meta.url)))


//fails, 關卡固定回覆之{ status, body }
let fails = {
    badRequest: { status: 400, body: '{"err":"bad request","code":"badRequest"}' },
    unauthorized: { status: 401, body: '{"err":"unauthorized","code":"unauthorized"}' },
    forbidden: { status: 403, body: '{"err":"forbidden","code":"forbidden"}' },
    undeclared: { status: 403, body: '{"err":"forbidden","code":"undeclared"}' },
    badHost: { status: 403, body: '{"err":"forbidden host","code":"badHost"}' },
    notFound: { status: 404, body: '{"err":"not found","code":"notFound"}' },
    bodyTimeout: { status: 408, body: '{"err":"request timeout","code":"bodyTimeout"}' },
    lengthRequired: { status: 411, body: '{"err":"content-length is required","code":"lengthRequired"}' },
    bodyTooLarge: { status: 413, body: '{"err":"payload too large","code":"bodyTooLarge"}' },
    badMediaType: { status: 415, body: '{"err":"unsupported media type","code":"badMediaType"}' },
    handlerError: { status: 500, body: '{"err":"internal server error","code":"handlerError"}' },
    badResponse: { status: 500, body: '{"err":"internal server error","code":"badResponse"}' },
    unavailable: { status: 503, body: '{"err":"service unavailable","code":"unavailable"}' },
}


//hints, 關卡於啟動時之提示全文
let hints = {
    noVerify: '[w-restapi] no verification is set, anyone who can connect can use this service; set opt.verify to require it',
    external: '[w-restapi] the gate only guards its own routes on the given server',
}


//mkTmp, 建立(先清除)test/_tmp/<name>/並回傳絕對路徑
function mkTmp(name) {
    let d = path.join(dirTest, '_tmp', name)
    fs.rmSync(d, { recursive: true, force: true })
    fs.mkdirSync(d, { recursive: true })
    return d
}


//rmTmp, 移除test/_tmp/<name>/
function rmTmp(name) {
    fs.rmSync(path.join(dirTest, '_tmp', name), { recursive: true, force: true })
}


//enterTmp, 建立test/_tmp/<name>/w/swdoc並以w為工作目錄(swagger.json之相對路徑一律落在此, 往上一層者仍在暫存夾內); 回傳{ dir, files, leave }, files列出暫存夾內全部檔案, leave還原工作目錄並移除暫存夾
function enterTmp(name) {
    let root = mkTmp(name)
    let dir = path.join(root, 'w')
    fs.mkdirSync(path.join(dir, 'swdoc'), { recursive: true })
    let back = process.cwd()
    process.chdir(dir)
    return {
        dir,
        files: () => fs.readdirSync(root, { recursive: true, withFileTypes: true }).filter((v) => v.isFile()).map((v) => path.relative(dir, path.join(v.parentPath, v.name)).replaceAll('\\', '/')).sort(),
        leave: () => {
            process.chdir(back)
            rmTmp(name)
        },
    }
}


//newServer, 建立已註冊Inert之hapi伺服器, 只聽127.0.0.1之臨時埠(WRestapi之靜態檔路由需要Inert)
async function newServer(opt = {}) {
    let server = hapiServer.call(Hapi, { host: '127.0.0.1', port: 0, ...opt })
    await server.register(Inert)
    return server
}


//tableOf, 伺服器實際註冊之路由, 排序後之['方法 路徑', ...](hapi之列出次序與註冊次序不同)
function tableOf(server) {
    return server.table().map((v) => `${v.method.toUpperCase()} ${v.path}`).sort()
}


//wait, 等待ms毫秒
function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms))
}


//waitFor, 輪詢條件成立(至多ms毫秒), 回傳是否成立
async function waitFor(cond, ms = 10000) {
    let t = Date.now()
    while (Date.now() - t < ms) {
        if (cond()) {
            return true
        }
        await wait(10)
    }
    return cond()
}


//call, 以inject打請求(o同hapi之inject), 回傳{ status, body, headers }, 逾時(請求懸置)回'HANG'
async function call(server, o, ms = 5000) {
    let t
    let res = await Promise.race([
        server.inject(o),
        new Promise((resolve) => {
            t = setTimeout(() => resolve('HANG'), ms)
        }),
    ])
    clearTimeout(t)
    if (res === 'HANG') {
        return 'HANG'
    }
    return { status: res.statusCode, body: res.payload, headers: res.headers }
}


//inj, 同call而以引數給方法、網址與本體
function inj(server, method, url, payload, ms) {
    return call(server, { method, url, payload }, ms)
}


//sb, 只取回覆之狀態碼與本體
function sb(r) {
    return r === 'HANG' ? r : { status: r.status, body: r.body }
}


//stubHapiServer, 暫以包裝取代Hapi.server: 仍建立真正之hapi伺服器, 只把start換成initialize(執行啟動檢查而不開埠); calls記錄傳入之選項, servers為所建立者; 回傳restore還原
function stubHapiServer() {
    let calls = []
    let servers = []
    let orig = Hapi.server
    Hapi.server = (o) => {
        calls.push(o)
        let s = hapiServer.call(Hapi, o)
        s.start = () => s.initialize()
        servers.push(s)
        return s
    }
    return {
        calls,
        servers,
        restore: () => {
            Hapi.server = orig
        },
    }
}


//captureHapiServer, 暫以包裝取代Hapi.server(仍真實建立並可啟動), 只聽127.0.0.1(keepHost為true者依所給之選項), 埠換成臨時埠(keepPort為true者用所給之埠); calls記錄傳入之選項, servers為所建立者; 回傳restore還原
//  要用到埠者一律於啟動後由server.info.port取得, 不先取一個未被占用之埠再使用: 釋放後至使用前可能被其他行程取得
function captureHapiServer({ keepPort = false, keepHost = false } = {}) {
    let calls = []
    let servers = []
    let orig = Hapi.server
    Hapi.server = (o) => {
        calls.push(o)
        let s = hapiServer.call(Hapi, { ...o, ...(keepHost ? {} : { host: '127.0.0.1' }), ...(keepPort ? {} : { port: 0 }) })
        servers.push(s)
        return s
    }
    return {
        calls,
        servers,
        restore: () => {
            Hapi.server = orig
        },
    }
}


//captureConsole, 暫存console[k](k為'log'、'warn'或'error')輸出之行(不印出): 物件以JSON呈現, Error(含物件內者)呈現名稱與訊息; 回傳{ lines, restore }
function captureConsole(k) {
    let lines = []
    let orig = console[k]
    let errText = (x) => x instanceof Error ? `${x.name}: ${x.message}` : x
    let toText = (x) => {
        x = errText(x)
        return typeof x === 'string' ? x : String(JSON.stringify(x, (key, v) => errText(v)))
    }
    console[k] = (...a) => {
        lines.push(a.map(toText).join(' '))
    }
    return {
        lines,
        restore: () => {
            console[k] = orig
        },
    }
}


//captureAll, 同時暫存log、warn、error; 回傳{ log, warn, error, restore }, 前三者為行之陣列
function captureAll() {
    let cs = ['log', 'warn', 'error'].map((k) => [k, captureConsole(k)])
    return {
        ...Object.fromEntries(cs.map(([k, c]) => [k, c.lines])),
        restore: () => {
            for (let [, c] of cs) {
                c.restore()
            }
        },
    }
}


//captureUnhandled, 蒐集未處理之拒絕(原因之message); 回傳{ list, stop }
function captureUnhandled() {
    let list = []
    let h = (e) => {
        list.push(String(e && e.message ? e.message : e))
    }
    process.on('unhandledRejection', h)
    return {
        list,
        stop: () => {
            process.off('unhandledRejection', h)
        },
    }
}


//watch, 於測試檔之頂層describe內呼叫: 每案後斷言守門沒有攔下任何連線、監聽與寫檔, 全部結束後斷言沒有未處理之拒絕
function watch() {
    let un = null
    before(function() {
        un = captureUnhandled()
    })
    afterEach(function() {
        assert.deepEqual(blocked.splice(0), [], '守門攔下之連線、監聽或寫檔')
    })
    after(async function() {
        await wait(50) //使已排入之未處理拒絕浮現
        un.stop()
        assert.deepEqual(un.list, [], '未處理之拒絕')
    })
}


//mkServers, 供一個describe使用之伺服器管理: 啟動過者於stopAll一併停止
function mkServers(WRestapi) {
    let opened = []

    //startExt, 掛到外部伺服器(before可於掛入前設定該伺服器)並啟動; 回傳該伺服器
    let startExt = async (opt, optServer = {}, setup = () => {}) => {
        let server = await newServer(optServer)
        opened.push(server)
        await setup(server)
        await WRestapi({ ...opt, serverHapi: server })
        await server.start()
        return server
    }

    //startOwn, 自行起服務(臨時埠); 回傳{ server, r, lines }, r為WRestapi之resolve值, lines為啟動時之兩行網址(不印出)
    let startOwn = async (opt) => {
        let cap = captureHapiServer()
        let cl = captureConsole('log')
        try {
            let r = await WRestapi(opt)
            await waitFor(() => cap.servers.length === 1 && cap.servers[0].info.started > 0)
            return { server: cap.servers[0], r, lines: cl.lines }
        }
        finally {
            opened.push(...cap.servers)
            cl.restore()
            cap.restore()
        }
    }

    //start, 依mode('own'或'ext')擇一; 回傳伺服器
    let start = async (mode, opt) => mode === 'own' ? (await startOwn(opt)).server : await startExt(opt)

    let stopAll = async () => {
        for (let s of opened.splice(0)) {
            await s.stop({ timeout: 10 })
        }
    }

    return { startExt, startOwn, start, stopAll }
}


//startSrvChild, 以獨立行程起srvChild.mjs(工作目錄為dir, 引數見該檔), 待其印出ready與所用之埠; 回傳{ stop, port }, stop待行程結束才完成
async function startSrvChild(mode, token, dir) {
    let out = ''
    let child = spawn(process.execPath, [path.join(dirTest, 'tools', 'srvChild.mjs'), mode, token], { cwd: dir, windowsHide: true })
    let pmExit = new Promise((resolve) => child.once('close', resolve))
    let exited = false
    pmExit.then(() => {
        exited = true
    })
    child.stdin.on('error', () => {}) //行程已結束時關閉stdin之錯誤, 忽略
    child.stdout.on('data', (b) => {
        out += b
    })
    child.stderr.on('data', (b) => {
        out += b
    })
    let stop = async () => {
        child.stdin.end()
        await pmExit
    }
    let getPort = () => Number(/^ready (\d+)$/m.exec(out)?.[1] || 0)
    await waitFor(() => exited || getPort() > 0, 60000)
    if (exited || getPort() === 0) {
        child.kill()
        await pmExit
        throw new Error(`srvChild is not ready: ${out}`)
    }
    return { stop, port: getPort() }
}


//rawHttp, 以原始連線送一個請求(請求目標與標頭原樣送出, 不經用戶端函式庫之正規化); hosts為Host標頭之值(可多個), parts為本體之各段, 元素為字串、Buffer或等待之毫秒數
//  回傳{ status, headers, body, ms }, 未得回應者status為null, ms為自連上起至收到首批資料(沒有者為連線結束)之毫秒數
function rawHttp(port, { method = 'GET', target = '/', hosts = [`localhost:${port}`], headers = [], parts = [] } = {}, msMax = 10000) {
    return new Promise((resolve) => {
        let bs = []
        let t0 = Date.now()
        let ms = null
        let s = net.connect(port, '127.0.0.1')
        let timer = setTimeout(() => s.destroy(), msMax)
        s.on('connect', async () => {
            t0 = Date.now()
            let head = Buffer.from([`${method} ${target} HTTP/1.1`, ...hosts.map((v) => `Host: ${v}`), 'Connection: close', ...headers, '', ''].join('\r\n'))
            //本體之第一段與標頭一次寫出: 伺服器不等本體即回覆並關閉連線者, 其後才寫出之本體會使尚未讀取之回覆被丟棄
            let isJoin = parts.length > 0 && typeof parts[0] !== 'number'
            for (let p of isJoin ? [Buffer.concat([head, Buffer.from(parts[0])]), ...parts.slice(1)] : [head, ...parts]) {
                if (typeof p === 'number') {
                    await wait(p)
                }
                else if (s.writable && !s.write(p)) {
                    await new Promise((resolve) => {
                        let done = () => {
                            s.off('drain', done)
                            s.off('close', done)
                            resolve()
                        }
                        s.on('drain', done)
                        s.on('close', done)
                    })
                }
            }
        })
        s.on('data', (b) => {
            ms = ms ?? Date.now() - t0
            bs.push(b)
        })
        s.on('error', () => {}) //連線失敗或中斷, 由close收尾
        s.on('close', () => {
            clearTimeout(timer)
            let [head, ...rest] = Buffer.concat(bs).toString('utf8').split('\r\n\r\n')
            let lines = head.split('\r\n')
            let m = /^HTTP\/1\.1 (\d{3}) /.exec(lines[0])
            let headersRes = Object.fromEntries(lines.slice(1).map((v) => [v.slice(0, v.indexOf(':')).toLowerCase(), v.slice(v.indexOf(':') + 1).trim()]))
            resolve({ status: m ? Number(m[1]) : null, headers: headersRes, body: rest.join('\r\n\r\n'), ms: ms ?? Date.now() - t0 })
        })
    })
}


//rawReq, 同rawHttp而只回傳{ status, body }; host為Host標頭之值(陣列為多個), 預設為該伺服器
async function rawReq(port, method, target, headers = [], payload = '', host = `localhost:${port}`) {
    return sb(await rawHttp(port, { method, target, headers, hosts: [].concat(host), parts: payload === '' ? [] : [payload] }))
}


export { fails, hints, blocked, mkTmp, rmTmp, enterTmp, newServer, tableOf, wait, waitFor, call, inj, sb, stubHapiServer, captureHapiServer, captureConsole, captureAll, captureUnhandled, watch, mkServers, startSrvChild, rawHttp, rawReq }
