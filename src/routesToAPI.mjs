import each from 'lodash-es/each.js'
import genPm from 'wsemi/src/genPm.mjs'
import isstr from 'wsemi/src/isstr.mjs'
import maskDiagErr from 'wsemi/src/maskDiagErr.mjs'
import maskDiagText from 'wsemi/src/maskDiagText.mjs'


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


//callProc, 呼叫使用端之proc(五處呼叫站點共用)
//  proc同步拋錯: 維持現況, 直接拋出(由hapi回應500)
//  proc回傳Promise或thenable而拒絕: 以原錯誤pm.reject(pm已完成者無作用); pm已完成後才拒絕者不改變已送出之回應, 原因印到stderr一行(不成為未處理之拒絕)
//  proc之Promise正常完成而未動pm: 不代為結束(契約為呼叫pm.resolve或pm.reject, 使用端可能稍後才呼叫)
function callProc(proc, arg) {
    let pm = arg.pm

    //done, pm是否已完成(於呼叫proc前先掛上, 其後proc之同步或非同步完成皆會於本回呼先行標記)
    let done = false
    let mark = () => {
        done = true
    }
    pm.then(mark, mark)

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
 * 由Routes陣列資料轉hapi的API資料陣列
 *
 * @param {Array} [routes=[]] 輸入需自動產製的routes資料陣列，每個元素需有'apiName'欄位，其值給予表名字串，'props'欄位，其值給予欄位物件，預設[]
 * @param {String} [apiParent=''] 輸入api上層路徑字串，為字串時路徑為`/<apiParent>/<apiName>`，非字串時路徑為`/<apiName>`，未給(undefined)時為空字串而路徑為`//<apiName>`，WRestapi會先將無效值改為'api'，預設''
 * @param {Function} [proc=() => {}] 輸入各api處理函數，傳入單一物件，其鍵依序為method(API method),apiName(表名),propName(指定欄位名稱),propValue(指定欄位值),payload(post時數據),req(hapi的req),res(hapi的res),pm(回傳用Promise)。契約為處理完畢後成功時呼叫pm.resolve回傳，失敗時呼叫pm.reject回傳；proc可為async函數(或回傳thenable)，其拒絕(async函數拋錯)等同以原錯誤呼叫pm.reject；若pm已完成後proc才拒絕，不改變已送出之回應，原因經遮罩後印到stderr一行；proc之Promise正常完成而未呼叫pm者不代為結束請求(使用端可稍後才呼叫pm)；proc同步拋錯時由hapi回應500。預設()=>{}
 * @returns {Array} 回傳hapi的API資料陣列
 */
function routesToAPI(routes = [], apiParent = '', proc = () => {}) {

    //apis
    let apis = []

    //basePath
    let basePath = `/`
    if (isstr(apiParent)) {
        basePath = `/${apiParent}/`
    }

    //each routes
    each(routes, (v) => {
        let r

        //GET all
        r = {
            path: basePath + v.apiName,
            method: 'GET',
            handler: function (req, res) {
                let pm = genPm()

                callProc(proc, {
                    method: 'GET',
                    apiName: v.apiName,
                    propName: null,
                    propValue: null,
                    payload: null,
                    req,
                    res,
                    pm,
                })

                return pm
            },
        }
        apis.push(r)

        //GET props
        each(v.props, (vv, col) => {
            r = {
                path: basePath + v.apiName + `/${col}/{${col}}`,
                method: 'GET',
                handler: function (req, res) {
                    let pm = genPm()

                    let p = req.params

                    callProc(proc, {
                        method: 'GET',
                        apiName: v.apiName,
                        propName: col,
                        propValue: p[col],
                        payload: null,
                        req,
                        res,
                        pm,
                    })

                    return pm
                },
            }
            apis.push(r)
        })

        //POST, PUT
        each(['POST', 'PUT'], (method) => {

            //POST, PUT all
            r = {
                path: basePath + v.apiName,
                method,
                handler: function (req, res) {
                    let pm = genPm()

                    let data = req.payload

                    callProc(proc, {
                        method,
                        apiName: v.apiName,
                        propName: null,
                        propValue: null,
                        payload: data,
                        req,
                        res,
                        pm,
                    })

                    return pm
                },
            }
            apis.push(r)

            //POST, PUT props
            each(v.props, (vv, col) => {
                r = {
                    path: basePath + v.apiName + `/${col}/{${col}}`,
                    method,
                    handler: function (req, res) {
                        let pm = genPm()

                        let p = req.params
                        let data = req.payload

                        callProc(proc, {
                            method,
                            apiName: v.apiName,
                            propName: col,
                            propValue: p[col],
                            payload: data,
                            req,
                            res,
                            pm,
                        })

                        return pm
                    },
                }
                apis.push(r)
            })

        })

        //因安全因素不使用DELETE all

        //DELETE props
        each(v.props, (vv, col) => {
            r = {
                path: basePath + v.apiName + `/${col}/{${col}}`,
                method: 'DELETE',
                handler: function (req, res) {
                    let pm = genPm()

                    let p = req.params

                    callProc(proc, {
                        method: 'DELETE',
                        apiName: v.apiName,
                        propName: col,
                        propValue: p[col],
                        payload: null,
                        req,
                        res,
                        pm,
                    })

                    return pm
                },
            }
            apis.push(r)
        })

    })

    return apis
}


export default routesToAPI
