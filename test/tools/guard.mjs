import fs from 'fs'
import net from 'net'
import path from 'path'
import { fileURLToPath } from 'url'


//guard, 測試期間之守門: 由helper.mjs匯入時即生效, 只准連線與監聽本機迴路位址, 以fs.writeFileSync寫檔只准落在test/_tmp內
//  違反者該次呼叫拋錯(連線為error事件), 並記入blocked; 各測試檔以helper.mjs之watch於每案後斷言blocked為空
//  有環境變數W_RESTAPI_GUARD_LOG者, 每次攔下另附加一行於該檔(供變異測試時計數)


//dirTmp, 唯一可寫之資料夾
let dirTmp = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), '_tmp')


//blocked, 已攔下者之說明
let blocked = []


//isLocal, 是否為本機迴路位址
function isLocal(host) {
    return ['127.0.0.1', '::1', 'localhost'].includes(host)
}


//writeFileSync, 改寫前之原函數
let writeFileSync = fs.writeFileSync


//block, 記錄並回傳錯誤(以原函數附加, 因fs.appendFileSync內部亦呼叫fs.writeFileSync)
function block(kind, what) {
    let msg = `guard: blocked ${kind} ${what}`
    blocked.push(msg)
    if (process.env.W_RESTAPI_GUARD_LOG) {
        writeFileSync(process.env.W_RESTAPI_GUARD_LOG, `${msg}\n`, { flag: 'a' })
    }
    return new Error(msg)
}


//connect, 引數可為(埠, 主機)、(選項)或net內部已整理之陣列; 有path者為具名管道
let connect = net.Socket.prototype.connect
net.Socket.prototype.connect = function(...args) {
    let a = Array.isArray(args[0]) ? args[0] : args
    let o = typeof a[0] === 'object' && a[0] !== null ? a[0] : { port: a[0], host: a[1] }
    let isPort = Number.isInteger(Number(o.port))
    if (isPort && typeof o.path !== 'string') {
        let host = typeof o.host === 'string' && o.host !== '' ? o.host : 'localhost'
        if (!isLocal(host)) {
            this.destroy(block('connect', `${host}:${o.port}`))
            return this
        }
    }
    return connect.apply(this, args)
}


//listen, 引數可為(埠, 主機)或(選項); 未給主機者為監聽全部介面
let listen = net.Server.prototype.listen
net.Server.prototype.listen = function(...args) {
    let o = typeof args[0] === 'object' && args[0] !== null ? args[0] : { port: args[0], host: args[1] }
    let isPort = Number.isInteger(Number(o.port)) && typeof o.path !== 'string'
    if (isPort && !isLocal(o.host)) {
        throw block('listen', `${typeof o.host === 'string' ? o.host : '(all)'}:${o.port}`)
    }
    return listen.apply(this, args)
}


//isReporter, 是否由mocha之報告器呼叫(以--reporter-option output指定報告檔者, 於測試行程內以fs.writeFileSync寫出)
let isReporter = () => /[\\/]mocha[\\/]lib[\\/]reporters[\\/]/.test(new Error().stack)


//writeFileSync, 目標不在test/_tmp內者攔下(報告器除外)
fs.writeFileSync = function(file, ...args) {
    if (typeof file === 'string') {
        let rel = path.relative(dirTmp, path.resolve(file))
        if ((rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) && !isReporter()) {
            throw block('write', path.basename(file))
        }
    }
    return writeFileSync.call(this, file, ...args)
}


export { blocked }
