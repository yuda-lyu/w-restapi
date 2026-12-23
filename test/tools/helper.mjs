import fs from 'fs'
import net from 'net'
import path from 'path'
import { fileURLToPath } from 'url'
import Hapi from '@hapi/hapi'
import Inert from '@hapi/inert'


//hapiServer, 載入時取得之真實 Hapi.server(其後被替身取代時, newServer仍建立真實伺服器)
let hapiServer = Hapi.server


//dirTest, test資料夾絕對路徑(由本檔位置推導, 僅用於測試暫存夾)
let dirTest = path.dirname(path.dirname(fileURLToPath(import.meta.url)))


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


//cwdEnter, 切換工作目錄至d並回傳還原函數(寫swagger.json之相對路徑一律落在d, 不碰專案根)
function cwdEnter(d) {
    let back = process.cwd()
    process.chdir(d)
    return () => {
        process.chdir(back)
    }
}


//newServer, 建立已註冊Inert之hapi伺服器(WRestapi之靜態檔路由需要Inert)
async function newServer() {
    let server = hapiServer.call(Hapi, {})
    await server.register(Inert)
    return server
}


//wait, 等待ms毫秒
function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms))
}


//waitFor, 輪詢條件成立(至多ms毫秒), 回傳是否成立
async function waitFor(cond, ms = 3000) {
    let t = Date.now()
    while (Date.now() - t < ms) {
        if (cond()) {
            return true
        }
        await wait(10)
    }
    return cond()
}


//inj, 以inject打請求, 逾時(請求懸置)回'HANG'
async function inj(server, method, url, payload, ms = 600) {
    let res = await Promise.race([
        server.inject({ method, url, payload }),
        wait(ms).then(() => 'HANG'),
    ])
    if (res === 'HANG') {
        return 'HANG'
    }
    return { status: res.statusCode, body: res.payload, headers: res.headers }
}


//isFree, 埠是否可用(不指定host, 同hapi預設之監聽方式)
function isFree(port) {
    return new Promise((resolve) => {
        let s = net.createServer()
        s.once('error', () => resolve(false))
        s.once('listening', () => s.close(() => resolve(true)))
        s.listen(port)
    })
}


//findFreePort, 自start起(須>=8000)找第一個未被占用之埠
async function findFreePort(start) {
    for (let p = start; p < start + 200; p++) {
        if (await isFree(p)) {
            return p
        }
    }
    throw new Error('no free port')
}


//stubHapiServer, 暫以替身取代Hapi.server(不開埠), calls記錄傳入之選項, routed記錄server.route之引數; 回傳restore還原
function stubHapiServer() {
    let calls = []
    let routed = []
    let orig = Hapi.server
    Hapi.server = (o) => {
        calls.push(o)
        return {
            info: { uri: `http://stub:${o.port}` },
            register: async () => {},
            route: (a) => {
                routed.push(a)
            },
            start: async () => {},
        }
    }
    return {
        calls,
        routed,
        restore: () => {
            Hapi.server = orig
        },
    }
}


//captureHapiServer, 暫以包裝取代Hapi.server(仍真實建立), 擷取被建立之伺服器; 回傳restore還原
function captureHapiServer() {
    let servers = []
    let orig = Hapi.server
    Hapi.server = (o) => {
        let s = orig.call(Hapi, o)
        servers.push(s)
        return s
    }
    return {
        servers,
        restore: () => {
            Hapi.server = orig
        },
    }
}


//captureConsole, 暫存console[k](k為'log'或'error')輸出之行(不印出), 回傳{ lines, restore }
function captureConsole(k) {
    let lines = []
    let orig = console[k]
    console[k] = (...a) => {
        lines.push(a.map((x) => String(x)).join(' '))
    }
    return {
        lines,
        restore: () => {
            console[k] = orig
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


export { dirTest, mkTmp, rmTmp, cwdEnter, newServer, wait, waitFor, inj, isFree, findFreePort, stubHapiServer, captureHapiServer, captureConsole, captureUnhandled }
