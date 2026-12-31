import path from 'path'
import Hapi from '@hapi/hapi'
import Inert from '@hapi/inert' //提供靜態檔案
import sortBy from 'lodash-es/sortBy.js'
import createServGate from 'w-serv-gate/src/createServGate.mjs'
import chkPath from 'wsemi/src/chkPath.mjs'
import fsWriteTextAtomic from 'wsemi/src/fsWriteTextAtomic.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isCallbackFun from 'wsemi/src/isCallbackFun.mjs'
import iseint from 'wsemi/src/iseint.mjs'
import isErr from 'wsemi/src/isErr.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import isstr from 'wsemi/src/isstr.mjs'
import routesToSwagger from './routesToSwagger.mjs'
import routesToAPI from './routesToAPI.mjs'
import readRoutes from './util/readRoutes.mjs'


//KEYS, 全部業務鍵: 依此次序各讀一次(debug於其後讀), 並供opt.debug時提示拼錯之鍵
let KEYS = ['serverHapi', 'port', 'docFolder', 'apiParent', 'routes', 'token', 'proc', 'verify', 'checkTimeoutMs', 'replyTimeoutMs', 'logDetail', 'funLog']


//isServerHapi, 是否為物件且有關卡所需之route、ext、table函數; 其餘條件由gate.attach檢查
let isServerHapi = (v) => typeof v === 'object' && v !== null && ['route', 'ext', 'table'].every((k) => isfun(v[k]))


//isDocFolder, 以'/'分段, 每段皆為單一資料夾名(chkPath之segment規則另拒反斜線、磁碟代號、NUL、尾端之點或半形空白、Windows保留名), 且不可整段皆為空白字元
let isDocFolder = (v) => isstr(v) && v.split('/').every((s) => chkPath(s, 'opt.docFolder', { segment: true, nonBlank: true }) === '')


//core, 為async函數, 故其內任何拋錯皆為reject; 掛到外部伺服器者全程沒有await, 於回傳前即已掛完路由
async function core(opt) {

    //rd, opt只經此讀取(每鍵一次, 不寫回)
    let rd = getOptReader('w-restapi WRestapi', opt, { keys: KEYS, known: KEYS })

    //serverHapi, 決定掛到哪個伺服器: 給了而無效即拒絕(視為未給則會另起一個對外服務)
    let serverHapi = rd.strict('serverHapi', null, isServerHapi, 'a hapi server')
    let isExternal = serverHapi !== null

    //docFolder, 寫入目標: 給了而無效即拒絕
    let docFolder = rd.strict('docFolder', 'swdoc', isDocFolder, 'a relative folder path separated by \'/\', each part a folder name other than \'.\' and \'..\'')

    //dirDoc, docFolder之絕對路徑: 寫檔與文件路由共用, 使外部伺服器設有routes.files.relativeTo者仍讀到所寫之檔
    let dirDoc = path.resolve(docFolder)

    //urlDoc, docFolder於網址之寫法: hapi之路由路徑只收部分字元, 其餘(空白、中文、'#'、'%'、'{'等)須編碼; '?'與'#'為encodeURI所不編碼者
    let urlDoc = encodeURI(docFolder).replace(/[?#]/g, encodeURIComponent)

    //verify, 驗證函數: 給了而無效即拒絕, 不得當成沒有驗證
    let verify = rd.strict('verify', null, isCallbackFun, 'a function')

    //proc, 必要選項
    let proc = rd.strict('proc', null, isCallbackFun, 'a function')
    if (proc === null) {
        throw new Error('invalid opt.proc: must be a function')
    }

    //port
    let port = rd.int('port', 8080, { use: 'port' }, 'an integer from 1 to 65535')

    //apiParent
    let apiParent = rd('apiParent', 'api', isestr, 'a non-empty string', '\'api\'')

    //token
    let token = rd('token', '', isstr, 'a string', '\'\'')

    //checkTimeoutMs
    let checkTimeoutMs = rd.int('checkTimeoutMs', 10000, { use: 'timer', min: 1 }, 'an integer from 1 to 2147483647')

    //replyTimeoutMs, 外部伺服器已設有回覆時限者以其值為預設(serverHapi此時尚未確認為真正之hapi伺服器, 可能沒有settings); hapi亦收超過計時器上限之值, 該值會使請求立即逾時, 故不沿用
    let msServer = isExternal ? serverHapi.settings?.routes?.timeout?.server : null
    let replyTimeoutMs = rd.int('replyTimeoutMs', iseint(msServer, { use: 'timer', min: 1 }) ? msServer : 60000, { use: 'timer', min: 1 }, 'an integer from 1 to 2147483647')

    //logDetail
    let logDetail = rd('logDetail', false, isbol, 'a boolean', 'false')

    //funLog
    let funLog = rd('funLog', null, isfun, 'a function', 'none')

    //routes, 自有之副本, 依表名排序
    let routes = sortBy(readRoutes(rd), 'apiName')

    //textSwagger, swagger.json之內容: 於掛路由之前組出, 使此處失敗者不留下已掛之路由
    let textSwagger = JSON.stringify(routesToSwagger(`localhost:${port}`, apiParent, routes, token, { useAuth: verify !== null }), null, 4)

    //gate, 全部路由之驗證與失敗回覆; 外部伺服器之CORS不更動, 自建者允許任何來源
    let gate = createServGate({
        verify, //null為未給
        usePublic: verify === null,
        nameVerify: 'opt.verify',
        allowedOrigins: isExternal ? null : '*',
        checkTimeoutMs,
        tag: 'w-restapi',
        logDetail,
        funLog,
    })

    //server, 自建者關閉hapi自己之除錯輸出(會把例外之訊息與堆疊印到主控台), 伺服器端之問題由關卡記錄
    let server = isExternal ? serverHapi : Hapi.server({ port, debug: false })
    gate.attach(server, { external: isExternal })

    //register inert, 外部伺服器由使用端自行註冊
    if (!isExternal) {
        await server.register(Inert)
    }

    //route, 文件路由公開, API路由之宣告見routesToAPI
    gate.route([
        {
            method: 'GET',
            path: `/${urlDoc}/{file*}`,
            gate: 'public',
            handler: {
                directory: {
                    path: dirDoc,
                }
            },
        },
        ...routesToAPI(routes, apiParent, proc, { genFail: gate.genFail, replyTimeoutMs }),
    ])

    //writeSwagger, 以暫存檔就位, 失敗時原有之檔不變; 不自動建立資料夾
    let writeSwagger = () => {
        let { error } = fsWriteTextAtomic(path.join(dirDoc, 'swagger.json'), textSwagger, { createParent: false })
        if (error) {
            throw error
        }
    }

    //掛路由失敗或啟動失敗(如埠被占用)者不更動原有之swagger.json, 故寫檔於其後; 自建者啟動後任一步失敗即停掉, 不留下呼叫端拿不到之服務
    if (isExternal) {
        writeSwagger()
    }
    else {
        await server.start()
        try {
            writeSwagger()
            console.log(`Server running at: ${server.info.uri}`)
            console.log(`Server for API Documents running at: ${server.info.uri}/${urlDoc}/index.html`)
        }
        catch (err) {
            await server.stop({ timeout: 0 })
            throw err
        }
    }

    return { server, gate: { route: gate.route, table: gate.table } }
}


/**
 * 建立http API伺服器
 *
 * 回傳Promise：啟動完成(掛到opt.serverHapi者為掛完全部路由)才resolve，任何失敗皆reject一個Error，不同步拋錯，故須以await接收。可用new或直接呼叫，兩者相同。
 * 全部選項(含routes之內容)皆於呼叫當下讀完並於任何副作用之前檢測完畢，不寫回呼叫端之opt；其後改動opt或routes不影響已建立之路由與swagger.json。
 * 選項可省略，給了就檢測；非預期之輸入視為未給而改用預設(opt.debug為true時另輸出警告)，唯opt.serverHapi、opt.docFolder、opt.verify、opt.proc與opt.routes(含其元素)為例外，給了而無效即reject。opt.proc為必要選項，未給亦reject。
 * swagger.json於掛妥全部路由後才寫，自行起服務者另於啟動成功後才寫：掛路由失敗者(如表名重複、路徑含hapi不收之字元、外部伺服器沒有註冊@hapi/inert)與啟動失敗者(如埠被占用)不更動原有之檔。寫檔以同資料夾之暫存檔就位，失敗時原有之檔不變。自行起服務者於啟動後失敗(如寫檔失敗)時，先停掉該服務再reject，同一埠可立即再用。
 * swagger.json之位置只由工作目錄與opt.docFolder決定：同一工作目錄起多個服務者須各給不同之opt.docFolder，相同者後寫者取代先寫者。
 * 全部路由皆由w-serv-gate檢查與回覆失敗：文件路由公開；API路由須通過opt.verify，且於讀取本體之前驗證。失敗之本文為{ err, code }(以genFail給了data而有送出者另有data)，不含例外文字；例外為GET路由(含API)之範圍請求不合所回之416，以及proc所給標頭、cookie不合法，或狀態碼為小於100或大於999之整數所回之500，本文為hapi之固定文字{ statusCode, error, message }；狀態碼不是整數者為{ err, code }，code為'handlerError'。請求目標不含路徑者回400，自建與掛到opt.serverHapi者皆同，唯自建者於請求行之主機與Host不同時先回403。
 * opt未給或為null者以'invalid opt.proc: must be a function'reject；給了而非一般物件(陣列、函數、數字、字串、類別實例等)者以'invalid opt: must be a readable object'reject。
 *
 * @param {Object} opt 輸入設定參數物件，只讀其自有屬性
 * @param {Object} [opt.serverHapi=null] 輸入hapi伺服器物件，若提供，本服務將路由掛到該伺服器而不另起服務，於本函數回傳前即已掛完；須自行註冊@hapi/inert，其設定不可有routes.json.escape，routes.ext不可預設onPreAuth、onPreResponse、onPostResponse。只管本服務之路由，該伺服器之未知路徑、預檢、CORS與其他路由不變；該伺服器之auth.default仍套用於本服務之全部路由，於opt.verify之後執行。該伺服器之routes.state.failAction為函數者不執行，Cookie格式不合者一律回400(要放行者改設'ignore'或'log')；routes.validate.failAction為'log'、'ignore'者視為'error'而回400，為函數者照舊執行(要放行者改用回傳h.continue之函數，或把該驗證移到該伺服器自己之路由)。呼叫失敗後該伺服器可能已有本服務之部分或全部路由，請換一個新建之伺服器再試。給了而不是hapi伺服器者reject(不另起服務)。預設null
 * @param {Integer|String} [opt.port=8080] 輸入API伺服器所在port，為1至65535之整數，或去頭尾空白後可轉為該範圍整數之十進位數字字串(如'8080'、' 8080 '、'8080.0'、'8.083e3')，一律轉為數值後交給hapi與Swagger之host，無效(非數字、0、負數、大於65535、小數、布林等)視為未給。預設8080
 * @param {String} [opt.docFolder='swdoc'] 輸入swagger伺服器檔案所在資料夾字串，為相對於呼叫當下工作目錄之路徑(可含子層，以'/'分隔，如'web/doc'，須已存在)，swagger.json寫入此處，文件頁亦由此提供(不受opt.serverHapi之routes.files.relativeTo影響)，預設'swdoc'，若檔案被誤刪可解壓縮[swdoc.7z]重置。此資料夾一律公開。各段須為資料夾名且不為'.'與'..'(不可有起首或結尾之'/'、反斜線、磁碟機代號、尾端之點或半形空白、Windows保留名，亦不可整段皆為空白字元)；名稱含空白、中文、'#'、'%'、'{'、'}'等網址須編碼之字元者可用，路由與印出之網址為編碼後之寫法。給了而不合者reject"invalid opt.docFolder: must be a relative folder path separated by '/', each part a folder name other than '.' and '..'"；未給(undefined或null)取預設
 * @param {String} [opt.apiParent='api'] 輸入網址api所在名稱字串，須為非空字串，無效視為未給。預設'api'
 * @param {Array} [opt.routes=[]] 輸入伺服器額外掛載routes陣列，每個元素需為物件，其'apiName'為非空字串(表名)、'props'為欄位物件(各欄之定義須為物件且可轉為JSON；未給、null與空物件皆為沒有欄位，該表仍有整張表之路由並列於swagger.json)。props以其JSON表示為準；欄位名不可為物件內建之名稱(如'constructor'、'toString'、'__proto__')，因hapi取不到其路徑參數之值。未給(undefined或null)為[]；給了而不是陣列者reject"invalid opt.routes: must be an array"；元素、apiName或props不合或讀取即拋錯者reject，如'invalid opt.routes[1].props: must be an object of objects serializable to JSON'(不含輸入值與所拋之文字)。依apiName排序後使用，不改動呼叫端之陣列。預設[]
 * @param {String} [opt.token=''] 輸入Swagger各方法token查詢參數之預設值字串，會原文寫入公開之swagger.json，任何人皆可取得，故不可放真正之憑證；它不用於驗證，驗證請用opt.verify。非字串視為未給，預設''
 * @param {Function} opt.proc 輸入處理api函數，為必要選項，未給或不是函數(含async generator函數)者reject。傳入單一物件(鍵依序為method,apiName,propName,propValue,payload,req,res,pm,genFail)。契約為處理完畢後成功時呼叫pm.resolve回傳，失敗時呼叫pm.reject回傳；proc可為async函數，其拋錯(拒絕)等同以原錯誤呼叫pm.reject，pm已完成後才拒絕者不改變已送出之回應。拋錯(同步或非同步)與以一般之Error拒絕者回500固定內容；要給請求端看之失敗用genFail(kind, status, msg, { data, cause })建立後拋出或交給pm.reject，如pm.reject(genFail('petNotFound', 404, 'the pet is not found'))，其kind、msg、data會送給請求端，只可放固定文字與可公開之資料，原始錯誤放cause(只進伺服器端紀錄)；kind須為英文字母開頭而只含英文字母、數字與底線(至多64字)，status須為400至599之整數，msg須為非空字串，任一不合者回500而code為'handlerError'；data須為一般物件，其他值、空物件與無法轉為JSON者不送出，無法轉為JSON者另記一筆紀錄。pm.resolve(undefined)(含pm.resolve())回500而code為'handlerError'，不需內容者用pm.resolve(null)。proc正常完成而未呼叫pm者不代為結束請求，逾opt.replyTimeoutMs回503；到期不會中止已在執行之proc，故503不表示proc沒有執行或寫入沒有完成。以串流回覆者用pm.resolve(res.response(串流))，不支援以res.abandon、res.close自行接手連線
 * @param {Function} [opt.verify=null] 輸入驗證函數({ token, method, path, req }) => Boolean或Promise，於讀取本體之前執行，等候後恰為true才通過，其餘(false、其他值、拋錯、拒絕、逾時)一律回401且不執行proc。token為Authorization標頭之Bearer權杖，沒有則為空字串，權杖含可見ASCII以外之字元者視為沒有；method為請求之方法，HEAD請求由GET之路由處理，此時為'HEAD'而proc收到'GET'，依方法判斷權限者須一併處理；path為路由樣板(如'/api/pet/id/{id}')；可於req.app放使用者資料供proc取用。未給(undefined或null)時不驗證，任何能連線者皆可使用，並於啟動時提示一次；給了而不是函數者reject。預設null
 * @param {Integer|String} [opt.checkTimeoutMs=10000] 輸入opt.verify之時限毫秒整數，1至2147483647，逾時視為不通過；同步函數執行中無法中斷，時限對其無效。無效視為未給，預設10000
 * @param {Integer|String} [opt.replyTimeoutMs=60000] 輸入API路由之回覆時限毫秒整數，1至2147483647，自收到請求起算(含驗證與接收本體)，到期回503。無效視為未給；未給時，opt.serverHapi之routes.timeout.server為1至2147483647者沿用其值，其餘為60000
 * @param {Boolean} [opt.logDetail=false] 輸入主控台之摘要是否附上例外(遮罩後，於其err)布林值，預設只輸出一筆摘要(主控台可能展開為多行)而不含訊息與堆疊，恰為true才生效，非布林視為未給，預設false
 * @param {Function} [opt.funLog=null] 輸入紀錄函數，有給則下列三種皆交給它而不寫主控台：opt.debug之警告(msg, { fn, reason, key })、啟動時之提示(msg, { reasonCode })、失敗之紀錄(label, safe, detail)，safe為{ kind, reason, reasonCode, status, route }等摘要，detail為遮罩後之例外，沒有例外之失敗(如沒有通過opt.verify)沒有此第三個引數。非函數視為未給，未給時寫主控台(失敗只寫屬於伺服器端者)，預設null
 * @param {Boolean} [opt.debug=false] 輸入是否對無效或拼錯之鍵輸出警告布林值，恰為true才生效；每個行程每個鍵只警告一次，多個服務合計，預設false
 * @returns {Promise} 回傳Promise，resolve為{ server, gate }：server為hapi伺服器(停止服務用server.stop())；gate.route用以另加路由，每條須寫明gate為'public'或'login'，一次給多條而中途失敗者，已註冊者仍留在伺服器，gate.table取全部路由與其宣告。自行起服務者，啟動後以server.route另加之路由一律回403，須改用gate.route或opt.serverHapi。reject為Error：選項無效、掛路由失敗、寫swagger.json失敗(如opt.docFolder之資料夾不存在，code為'ENOENT'；此時opt.serverHapi已有本服務之全部路由，請先建立該資料夾，再換一個新建之伺服器重試)、埠被占用(code為'EADDRINUSE')等；hapi之原錯誤原樣交出，寫檔失敗者之訊息為固定文字，原因以code辨別
 */
function WRestapi(opt) {
    return core(opt).catch((err) => {
        let isError = isErr(err) && Object.prototype.toString.call(err) === '[object Error]' //isErr對具字串name與message之類別實例亦回true, 故另查內部標籤
        throw isError ? err : new Error('WRestapi is not started: the thrown value is not an Error') //使用端之存取器等可拋出任意值
    })
}


export default WRestapi
