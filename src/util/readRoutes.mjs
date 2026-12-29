import isestr from 'wsemi/src/isestr.mjs'
import isfun from 'wsemi/src/isfun.mjs'


//isObj, 是否為物件(陣列不算); 不依內部標籤判定, 使模組命名空間亦可作為routes之元素
let isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v)


//isFields, 是否為物件且各欄之定義皆為物件
let isFields = (v) => isObj(v) && Object.values(v).every(isObj)


//isCol, 欄位名是否可用: hapi以一般物件收集路徑參數, 與Object.prototype之鍵同名者(如constructor、__proto__)取不到路徑值
let isCol = (k) => !(k in Object.prototype)


//snapProps, props之自有副本, 以其JSON表示為準; 未給者為沒有欄位, 無法以JSON表示者拋錯
//  有toJSON函數者只看其結果, 不看原物件之各鍵: toJSON可為自有鍵, 亦可用來排除不是欄位之鍵; 結果由呼叫端以isFields判定
//  沒有者須先判原物件: 值為undefined、函數之欄位於JSON表示中消失, 其後即看不出
let snapProps = (v) => {
    if (v === undefined || v === null) {
        return {}
    }
    if (!isObj(v) || !(isfun(v.toJSON) || isFields(v))) {
        return null
    }
    return JSON.parse(JSON.stringify(v))
}


//readRoute, 讀出routes第i個元素之{ apiName, props }; 不合或讀取即拋錯者以固定訊息拋錯, 不轉出存取器所拋之值
let readRoute = (v, i) => {
    let pick = (name, desc, read, check) => {
        try {
            let r = read()
            if (check(r)) {
                return r
            }
        }
        catch (err) {
            //讀取即拋錯者視為不合
        }
        throw new Error(`invalid opt.routes[${i}]${name}: must be ${desc}`)
    }
    let route = pick('', 'an object', () => v, isObj)
    return {
        apiName: pick('.apiName', 'a non-empty string', () => route.apiName, isestr),
        props: pick('.props', 'an object of objects serializable to JSON', () => snapProps(route.props), (r) => isFields(r) && Object.keys(r).every(isCol)),
    }
}


//readRoutes, 由rd(getOptReader之回傳)讀出routes, 轉為本套件自有之[{ apiName, props }, ...]; WRestapi、routesToAPI、routesToSwagger皆經此, 其後不再讀呼叫端之物件
//  未給為空清單; 給了而不是陣列, 或元素不合者拋錯
function readRoutes(rd) {
    return rd.strictArr('routes', [], {}, 'an array').map(readRoute) //strictArr所回傳之副本沒有空洞, 原為空洞者為undefined
}


export default readRoutes
