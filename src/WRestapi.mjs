import fs from 'fs'
import path from 'path'
import Hapi from '@hapi/hapi'
import Inert from '@hapi/inert' //提供靜態檔案
import sortBy from 'lodash-es/sortBy.js'
import isfun from 'wsemi/src/isfun.mjs'
import isstr from 'wsemi/src/isstr.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import routesToSwagger from './routesToSwagger.mjs'
import routesToAPI from './routesToAPI.mjs'


//isServerHapi, 是否為可掛路由與擴充之hapi伺服器物件(須有route與ext函數)
function isServerHapi(v) {
    return (typeof v === 'object' || typeof v === 'function') && v !== null && typeof v.route === 'function' && typeof v.ext === 'function'
}


//isDocFolder, 是否為有效之文件資料夾: 非空白字串、不含NUL、非絕對路徑(含磁碟機代號、UNC)、各段(以/與反斜線分段)皆不為'..'
function isDocFolder(v) {
    if (typeof v !== 'string' || v.trim() === '' || v.includes('\0')) {
        return false
    }
    if (path.win32.isAbsolute(v) || path.posix.isAbsolute(v) || /^[A-Za-z]:/.test(v)) {
        return false
    }
    return !v.split(/[\\/]/).includes('..')
}


//noop, 未給proc時之預設處理函數
let noop = () => {}


//extNoPath, onRequest擴充(自行起服務與掛到serverHapi者共用): 請求目標不含路徑者(path為空字串, 不屬任何路由)回400而不查路由, 其餘一律放行
function extNoPath(req, res) {
    if (isestr(req.path)) {
        return res.continue
    }
    return res.response({ statusCode: 400, error: 'Bad Request', message: 'Bad Request' }).code(400).takeover()
}


/**
 * 建立http API伺服器
 *
 * 全部選項皆只讀取一次並於產生swagger.json與起服務之前檢測完畢，不寫回呼叫端之opt(含routes)，檢測失敗時不留副作用。
 * 選項可省略，給了就檢測；非預期之輸入視為未給而改用預設(opt.debug為true時另輸出警告)，唯寫入目標opt.docFolder與opt.routes之元素為例外，給了而無效即同步拋錯。
 * 請求目標不含路徑者回400，自行起服務與掛到opt.serverHapi者皆同。
 * opt未給或為null時全部取預設；opt給了而非一般物件(陣列、函數、數字、字串、類別實例等)時，一般之鍵視為未給，但opt.docFolder即拋錯'invalid opt: must be a readable object'。
 *
 * @param {Object} [opt={}] 輸入設定參數物件，只讀其自有屬性
 * @param {Object} [opt.serverHapi=null] 輸入hapi伺服器物件(須有route與ext函數)，若提供，本服務將使用serverHapi.route自動加入apis(須自行註冊@hapi/inert，文件靜態檔路由才能使用)，並以serverHapi.ext註冊一個onRequest擴充(只對請求目標不含路徑者回400，其餘放行，不影響該伺服器之其他路由)；給了而缺route或ext函數時同步拋錯(不另起服務)。預設null
 * @param {Integer|String} [opt.port=8080] 輸入API伺服器所在port，為1至65535之整數或其數字字串(去頭尾空白後之十進位寫法，如8080、'8080'、' 8080 '，一律轉為數值後交給hapi與Swagger之host)，無效(非數字、0、負數、大於65535、小數、布林等)視為未給。預設8080
 * @param {String} [opt.docFolder='swdoc'] 輸入swagger伺服器檔案所在資料夾字串，為相對於工作目錄之路徑(可含子層，須已存在)，swagger.json寫入此處，預設'swdoc'，若檔案被誤刪可解壓縮[swdoc.7z]重置。給了而非字串、空白、絕對路徑(含磁碟機代號與UNC)、含'..'之段或含NUL者，同步拋錯"invalid opt.docFolder: must be a relative folder path without '..'"；未給(undefined或null)取預設
 * @param {String} [opt.apiParent='api'] 輸入網址api所在名稱字串，須為非空字串，無效視為未給。預設'api'
 * @param {Array} [opt.routes=[]] 輸入伺服器額外掛載routes陣列，每個元素需為物件，其'apiName'為非空字串(表名)、'props'為欄位物件。routes非陣列視為[]；元素非物件或apiName非非空字串者同步拋錯，如'invalid opt.routes[1].apiName: must be a non-empty string'(不含輸入值)。依apiName排序後使用，不改動呼叫端之陣列。預設[]
 * @param {String} [opt.token=''] 輸入呼叫api時的預設金鑰字串，僅作為Swagger各方法token參數之預設值，非字串視為未給，預設''
 * @param {Function} [opt.proc=null] 輸入處理api函數，傳入單一物件(鍵依序為method,apiName,propName,propValue,payload,req,res,pm)。契約為處理完畢後成功時呼叫pm.resolve回傳，失敗時呼叫pm.reject回傳；proc可為async函數，其拋錯(拒絕)等同以原錯誤呼叫pm.reject，pm已完成後才拒絕者不改變已送出之回應；proc正常完成而未呼叫pm者不代為結束請求；同步拋錯時由hapi回應500。非函數視為未給，未給時不處理任何請求，預設null
 * @returns {undefined} 無回傳值(自行起服務時，伺服器於背景啟動，啟動失敗為未處理之拒絕，依Node預設使行程結束)
 */
function WRestapi(opt) {

    //rd, opt只經此讀取(每鍵一次, 不寫回); keys使debug等診斷鍵排在全部業務鍵之後讀
    let rd = getOptReader('w-restapi WRestapi', opt, { keys: ['serverHapi', 'port', 'docFolder', 'apiParent', 'routes', 'token', 'proc'] })

    //serverHapi, 決定掛到哪個伺服器: 給了而無效即拋錯(視為未給則會另起一個對外服務)
    let serverHapi = rd.strict('serverHapi', null, isServerHapi, 'an object with route and ext functions')

    //port
    let port = rd.int('port', 8080, { use: 'port' }, 'an integer from 1 to 65535')

    //docFolder, 寫入目標為K3例外之鍵: 給了而無效即拋錯
    let docFolder = rd.strict('docFolder', 'swdoc', isDocFolder, 'a relative folder path without \'..\'')

    //apiParent
    let apiParent = rd('apiParent', 'api', isestr, 'a non-empty string', '\'api\'')

    //routes, 取檢測當下之副本(非陣列視為[])
    let routesIn = []
    rd('routes', [], (v) => {
        if (!Array.isArray(v)) {
            return false
        }
        routesIn = Array.prototype.slice.call(v)
        return true
    }, 'an array', '[]')

    //token
    let token = rd('token', '', isstr, 'a string', '\'\'')

    //proc
    let proc = rd('proc', noop, isfun, 'a function', 'a no-op function')

    //routes之元素: 須為物件且apiName為非空字串
    for (let i = 0; i < routesIn.length; i++) {
        let v = routesIn[i]
        if (typeof v !== 'object' || v === null || Array.isArray(v)) {
            throw new Error(`invalid opt.routes[${i}]: must be an object`)
        }
        if (typeof v.apiName !== 'string' || v.apiName === '') {
            throw new Error(`invalid opt.routes[${i}].apiName: must be a non-empty string`)
        }
    }

    //apiFile
    let apiFile = {
        method: 'GET',
        path: `/${docFolder}/{file*}`,
        handler: {
            directory: {
                path: `${docFolder}/`
            }
        },
    }

    //apis
    let apis = []
    apis.push(apiFile)

    //sortBy
    let routes = sortBy(routesIn, 'apiName')

    //routesToAPI
    apis = [...apis, ...routesToAPI(routes, apiParent, proc)]

    //routesToSwagger
    let sw = routesToSwagger(`localhost:${port}`, apiParent, routes, token)
    fs.writeFileSync(`./${docFolder}/swagger.json`, JSON.stringify(sw, null, 4), 'utf8')
    //console.log(sw)

    async function startServer() {

        //server
        let server = Hapi.server({
            port,
            //host: 'localhost',
            routes: {
                cors: true
            },
        })

        //extNoPath
        server.ext('onRequest', extNoPath)

        //register inert
        await server.register(Inert)

        //route apis
        server.route(apis)

        //start
        server.start()

        console.log(`Server running at: ${server.info.uri}`)
        console.log(`Server for API Documents running at: ${server.info.uri}/${docFolder}/index.html`)

    }

    if (serverHapi) {
        serverHapi.ext('onRequest', extNoPath)
        serverHapi.route(apis)
    }
    else {
        startServer()
    }

}


export default WRestapi
