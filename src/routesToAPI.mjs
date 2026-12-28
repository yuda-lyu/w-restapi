import each from 'lodash-es/each.js'
import genPm from 'wsemi/src/genPm.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isCallbackFun from 'wsemi/src/isCallbackFun.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import isstr from 'wsemi/src/isstr.mjs'
import maskDiagErr from 'wsemi/src/maskDiagErr.mjs'
import maskDiagText from 'wsemi/src/maskDiagText.mjs'
import readRoutes from './util/readRoutes.mjs'


//diagText, proc於pm已完成後才拒絕時印到stderr之一行文字: 原因先經maskDiagErr、再經maskDiagText遮罩憑證並單行化(maskDiagErr與maskDiagText皆永不拋錯, 其對存取器與Proxy一律fail-closed, 故本函數不另包try/catch)
function diagText(err) {
    let t
    let m = maskDiagErr(err)
    if (typeof m === 'string') {
        t = m
    }
    else if (m instanceof Error && typeof m.message === 'string') {
        t = `${typeof m.name === 'string' ? m.name : 'Error'}: ${m.message}`
    }
    else {
        t = `non-Error rejection (${typeof m})`
    }
    return maskDiagText(t, [], { oneline: true, maxLen: 300 })
}


//callProc, 呼叫使用端之proc(全部路由共用)
//  proc同步拋錯: 維持現況, 直接拋出(由關卡回覆500)
//  proc回傳Promise或thenable而拒絕: 以原錯誤pm.reject(已呼叫過pm.resolve或pm.reject者無作用); 已呼叫過後才拒絕者不改變所給之結果, 原因印到stderr一行(不成為未處理之拒絕)
//  proc之Promise正常完成而未動pm: 不代為結束(契約為呼叫pm.resolve或pm.reject, 使用端可能稍後才呼叫), 由路由之回覆時限收尾
function callProc(proc, arg) {
    let pm = arg.pm

    //done, proc是否已呼叫過pm.resolve或pm.reject: 於呼叫當下記下, 不等pm完成(以then得知者晚一步, 且以尚未完成之thenable去resolve者一直不會完成)
    let done = false
    for (let k of ['resolve', 'reject']) {
        let fun = pm[k]
        pm[k] = (v) => {
            done = true
            fun(v)
        }
    }

    pm.catch(() => {}) //呼叫pm.reject後又同步拋錯者, pm不會交給hapi, 不使其成為未處理之拒絕

    //proc, 同步拋錯直接往外拋
    let r = proc(arg)

    //onReject, 拒絕處理(永不拋錯)
    let onReject = (err) => {
        try {
            if (done) {
                console.error(`[w-restapi] proc rejected after pm was settled: ${diagText(err)}`)
            }
            pm.reject(err)
        }
        catch (e) {
            //忽略
        }
    }

    //等待proc之結果(語意同await: Promise.resolve會同化thenable, 讀取或呼叫then拋錯亦視為拒絕; 非thenable之回傳值無作用; 原生Promise之constructor存取器拋錯時Promise.resolve同步拋出, 亦視為拒絕)
    try {
        Promise.resolve(r).then(undefined, onReject)
    }
    catch (err) {
        onReject(err)
    }
}


/**
 * 由Routes陣列資料轉路由定義陣列，供w-serv-gate之gate.route註冊
 *
 * 每筆定義含w-serv-gate所需之宣告gate: 'login'(須通過驗證者才能使用)與回覆時限，故須以gate.route註冊；直接交給hapi之server.route會拋錯，不會成為沒有檢查之路由。
 * 路由依序為各表之GET全部、GET欄位、POST全部、POST欄位、PUT全部、PUT欄位、DELETE欄位；因安全因素不提供DELETE全部。
 *
 * @param {Array} [routes=[]] 輸入需自動產製的routes資料陣列，每個元素需為物件，其'apiName'為非空字串(表名)、'props'為欄位物件(同WRestapi之opt.routes)，未給(undefined或null)為[]；給了而不合者以與WRestapi相同之訊息拋錯，如'invalid opt.routes[0].apiName: must be a non-empty string'。於本函數回傳前即讀完，其後改動不影響已產生之路由。預設[]
 * @param {String} [apiParent='api'] 輸入api上層路徑字串，路徑為`/<apiParent>/<apiName>`，空字串時路徑為`/<apiName>`，未給或非字串時取'api'，預設'api'
 * @param {Function} [proc=() => {}] 輸入各api處理函數，傳入單一物件，其鍵依序為method(API method),apiName(表名),propName(指定欄位名稱),propValue(指定欄位值),payload(post時數據),req(hapi的req),res(hapi的res),pm(回傳用Promise),genFail(建立可對外之失敗，見opt.genFail)。契約為處理完畢後成功時呼叫pm.resolve回傳，失敗時呼叫pm.reject回傳；proc可為async函數(或回傳thenable)，其拒絕(async函數拋錯)等同以原錯誤呼叫pm.reject；拋錯(同步或非同步)與以一般之Error拒絕者回500固定內容，要給請求端看之失敗用genFail；若已呼叫過pm.resolve或pm.reject後proc才拒絕，不改變所給之結果，原因經遮罩後印到stderr一行；proc之Promise正常完成而未呼叫pm者不代為結束請求(使用端可稍後才呼叫pm)，逾opt.replyTimeoutMs回503。未給(undefined或null)取預設；給了而不是函數(含async generator函數)者拋錯'invalid proc: must be a function'。預設()=>{}
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {Function} [opt.genFail=null] 輸入建立可對外失敗之函數，為w-serv-gate之gate.genFail，原樣傳給proc，非函數視為未給，未給時傳給proc者為null，預設null
 * @param {Integer} [opt.replyTimeoutMs=60000] 輸入各路由之回覆時限毫秒整數，1至2147483647，可為數字字串，自收到請求起算，無效視為未給，預設60000
 * @param {Boolean} [opt.debug=false] 輸入是否對無效或拼錯之鍵輸出警告布林值，恰為true才生效，預設false
 * @param {Function} [opt.funLog=null] 輸入opt.debug之警告輸出函數，未給時寫主控台，預設null
 * @returns {Array} 回傳路由定義陣列，各元素為{ method, path, gate, options, handler }
 */
function routesToAPI(routes = [], apiParent = 'api', proc = () => {}, opt = {}) {
    let KEYS = ['genFail', 'replyTimeoutMs']
    let rd = getOptReader('w-restapi routesToAPI', opt, { keys: KEYS, known: KEYS })

    //tabs, routes之自有副本
    let tabs = readRoutes(getOptReader('w-restapi routesToAPI', { routes }))

    //proc
    if (proc === undefined || proc === null) {
        proc = () => {}
    }
    if (!isCallbackFun(proc)) {
        throw new Error('invalid proc: must be a function')
    }

    //genFail
    let genFail = rd('genFail', null, isfun, 'a function', 'null')

    //replyTimeoutMs
    let replyTimeoutMs = rd.int('replyTimeoutMs', 60000, { use: 'timer', min: 1 }, 'an integer from 1 to 2147483647')

    //basePath
    let basePath = apiParent === '' ? '/' : `/${isstr(apiParent) ? apiParent : 'api'}/`

    //genRoute, 產生一條路由(全部路由共用, 使宣告與時限不會漏掉一條), col為null者為整張表之路由
    let genRoute = (v, method, col) => {
        let hasPayload = method === 'POST' || method === 'PUT'
        return {
            method,
            path: `${basePath}${v.apiName}${col === null ? '' : `/${col}/{${col}}`}`,
            gate: 'login',
            options: { timeout: { server: replyTimeoutMs } },
            handler: (req, res) => {
                let pm = genPm()

                callProc(proc, {
                    method,
                    apiName: v.apiName,
                    propName: col,
                    propValue: col === null ? null : req.params[col],
                    payload: hasPayload ? req.payload : null,
                    req,
                    res,
                    pm,
                    genFail,
                })

                return pm
            },
        }
    }

    //each tabs
    let apis = []
    each(tabs, (v) => {
        for (let method of ['GET', 'POST', 'PUT', 'DELETE']) {

            //因安全因素不使用DELETE all
            if (method !== 'DELETE') {
                apis.push(genRoute(v, method, null))
            }

            //props
            each(v.props, (vv, col) => {
                apis.push(genRoute(v, method, col))
            })

        }
    })

    return apis
}


export default routesToAPI
