# w-restapi
A REST API server with swagger.

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-restapi.svg?style=flat)](https://npmjs.org/package/w-restapi) 
[![license](https://img.shields.io/npm/l/w-restapi.svg?style=flat)](https://npmjs.org/package/w-restapi) 
[![npm download](https://img.shields.io/npm/dt/w-restapi.svg)](https://npmjs.org/package/w-restapi) 
[![npm download](https://img.shields.io/npm/dm/w-restapi.svg)](https://npmjs.org/package/w-restapi) 
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-restapi.svg)](https://www.jsdelivr.com/package/npm/w-restapi)

## 定位
依欄位定義產生REST API路由與Swagger文件之伺服器

## 何時用 / 不適用
- 適用:依資料表欄位定義快速產生 GET、POST、PUT、DELETE 端點,由單一 `proc` 函數處理
- 適用:產出 Swagger 定義檔 `swagger.json`;要以網頁查看與試打,須把套件 `swdoc/` 內之 Swagger UI 檔複製到 `docFolder`(定義之 host 固定為 `localhost:<port>`)
- 適用:把端點掛到既有之 hapi 伺服器(`opt.serverHapi`)
- 適用:每次請求於讀取本體之前以自訂函數驗證(`opt.verify`,見〈驗證〉)
- 不適用:帳號管理、發權杖與資料存取,由使用端於 `verify` 與 `proc` 內自行處理;要的是函數呼叫而不是 REST 端點者,請用 `w-conver-hapi`(`verifyConn`)
- 不適用:把伺服端函數映射到前端呼叫,請用 `w-comor-hapi`

## API 一覽
<!-- wpt:api:start -->

| 名稱 | 參數 | 說明 |
| --- | --- | --- |
| WRestapi | opt, [opt.serverHapi], [opt.port], [opt.docFolder], [opt.apiParent], [opt.routes], [opt.token], opt.proc, [opt.verify], [opt.checkTimeoutMs], [opt.replyTimeoutMs], [opt.logDetail], [opt.funLog], [opt.debug] | 建立http API伺服器 |
| routesToAPI | [routes], [apiParent], [proc], [opt], [opt.genFail], [opt.replyTimeoutMs], [opt.debug], [opt.funLog] | 由Routes陣列資料轉路由定義陣列，供w-serv-gate之gate.route註冊 |
| routesToSwagger | [host], [apiParent], [routes], [token], [opt], [opt.useAuth], [opt.debug], [opt.funLog] | 由Routes陣列資料轉Swagger的設定物件 |

<!-- wpt:api:end -->

## Installation

### Using npm(ES6 module):
```alias
npm i w-restapi
```

#### Example for `w-restapi`:
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-restapi/blob/master/srv.mjs)]
```alias
import WRestapi from 'w-restapi'

//權杖由環境變數提供, 沒有設定時不啟動
let myToken = process.env.MY_TOKEN
if (!myToken) {
    throw new Error('MY_TOKEN is not set')
}

let routes = [
    {
        apiName: 'store',
        props: {
            'id': {
                'type': 'string',
                'description': 'id description',
            },
            'prodcname': {
                'type': 'string',
                'description': 'prodcname description',
            },
            'price': {
                'type': 'number',
                'description': 'price description',
            }
        },
    },
    {
        apiName: 'pet',
        props: {
            'id': {
                'type': 'string',
                'description': 'id description',
            },
            'petname': {
                'type': 'string',
                'description': 'petname description',
            },
            'belognname': {
                'type': 'string',
                'description': 'belognname description',
            }
        },
    },
]

//verify, 恰為true才執行proc, 否則回401
function verify({ token }) {
    return token === myToken
}

function proc({ method, apiName, propName, propValue, payload, pm, req, res, genFail }) {

    //resolve
    pm.resolve(JSON.stringify({ method, apiName, propName, propValue, payload }))
    console.log(method, apiName, propName, propValue, payload)

}

//啟動完成才resolve, 任何失敗(選項無效、埠被占用等)皆reject
await WRestapi({ routes, proc, verify })

//view swagger: http://localhost:8080/swdoc/index.html
//於Swagger頁面按Authorize, 輸入「Bearer <權杖>」後再試打
```

## 用法
前置條件:下例以 `serverHapi` 掛載,因此可用 `server.stop()` 結束;`docFolder` 須事先存在(`swagger.json` 寫入此處);須先設定環境變數 `MY_TOKEN`。

```alias
import fs from 'fs'
import Hapi from '@hapi/hapi'
import Inert from '@hapi/inert'
import WRestapi from 'w-restapi'

//權杖由環境變數提供, 沒有設定時不啟動
let myToken = process.env.MY_TOKEN
if (!myToken) {
    throw new Error('MY_TOKEN is not set')
}

let port = 18762
let docFolder = '_swdoc_example'
fs.mkdirSync(`./${docFolder}`, { recursive: true })

let server = Hapi.server({ port, host: 'localhost' })
await server.register(Inert) //文件路由使用directory handler, 須先註冊

let routes = [
    {
        apiName: 'pet',
        props: {
            id: { type: 'string', description: 'id description' },
            petName: { type: 'string', description: 'petName description' },
        },
    },
]

let pets = new Map([['a1', { id: 'a1', petName: 'Coco' }]])

let proc = ({ method, propName, propValue, pm, genFail }) => {
    if (method === 'GET' && propName === 'id') {
        let pet = pets.get(propValue)
        if (pet === undefined) {
            pm.reject(genFail('petNotFound', 404, 'the pet is not found'))
            return
        }
        pm.resolve(pet)
        return
    }
    pm.reject(genFail('notSupported', 405, 'this method is not supported'))
}

let verify = ({ token }) => token === myToken

await WRestapi({ serverHapi: server, port, docFolder, routes, proc, verify })
await server.start()

let url = `http://localhost:${port}/api/pet/id`
let headers = { Authorization: `Bearer ${myToken}` }

let r1 = await fetch(`${url}/a1`, { headers })
console.log(r1.status, await r1.text())
// => 200 {"id":"a1","petName":"Coco"}

let r2 = await fetch(`${url}/zz`, { headers })
console.log(r2.status, await r2.text())
// => 404 {"err":"the pet is not found","code":"petNotFound"}

let r3 = await fetch(`${url}/a1`)
console.log(r3.status, await r3.text())
// => 401 {"err":"unauthorized","code":"unauthorized"}

await server.stop()
fs.rmSync(`./${docFolder}`, { recursive: true, force: true })
```

## 驗證
以 `opt.verify` 決定誰能使用 API。請求端以標頭 `Authorization: Bearer <權杖>` 帶權杖,`verify` 於讀取本體之前執行,沒有通過者回 401 且不執行 `proc`。

```alias
let verify = async ({ token, method, path, req }) => {
    let user = await findUser(token) //findUser為使用端自己之查詢函數
    if (!user) {
        return false
    }
    if (user.role !== 'editor' && method !== 'GET' && method !== 'HEAD') {
        return false
    }
    req.app.user = user //proc可由req.app.user取用
    return true
}
```

- **恰為 `true` 才通過**:回傳值等候後不是 `true`(含 `1`、`'true'` 等),或拋錯、拒絕、逾時,一律回 401。時限為 `opt.checkTimeoutMs`,預設 10000 毫秒;同步函數執行中無法中斷,時限對其無效。
- **傳入值**:`token` 為 `Bearer` 之權杖,沒有則為空字串;權杖只收可見之 ASCII 字元(不含空白),含其他字元(如中文)者視為沒有權杖;`path` 為路由樣板,如 `/api/pet/id/{id}`;`method` 為請求之方法。`HEAD` 請求由 `GET` 之路由處理,`verify` 收到 `'HEAD'` 而 `proc` 收到 `'GET'`,依方法判斷權限者須一併處理。
- **未通過者不收本體即斷線**:本體較大時,請求端可能只看到連線中斷而收不到 401,遇此情形先檢查權杖。
- **未給 `opt.verify` 時不驗證**:值為 `undefined` 或 `null` 亦為未給,任何能連線者皆可使用,啟動時提示一次。權杖或名單取自環境變數時,先檢查有值再呼叫 `WRestapi`,並固定給 `verify`;給了而不是函數者 reject。
- **文件目錄一律公開**:`docFolder` 內之檔案不經 `verify`,`swagger.json` 含表名、欄位名與說明。
- **`opt.token` 不是驗證用之權杖**:它只是 Swagger 頁面 `token` 查詢參數之預設值,會原文寫入公開之 `swagger.json`,不可放真正之憑證。
- **Swagger 頁面**:有 `opt.verify` 時,`swagger.json` 會宣告 `Authorization` 標頭。於頁面按 Authorize,輸入 `Bearer <權杖>`(含 `Bearer` 與空白)後再試打。
- **監聽範圍與來源**:自行起服務者監聽全部網路介面,並允許任何來源(CORS)。只供本機使用或要限制來源者,自行以 `Hapi.server({ host: 'localhost', … })` 建立伺服器,再以 `opt.serverHapi` 傳入。
- **另加路由**:以回傳之 `gate.route` 註冊,每條須寫明 `gate: 'public'` 或 `gate: 'login'`。自行起服務者,啟動後以 `server.route` 另加之路由一律回 403。一次給多條而其中一條失敗(如路徑含 hapi 不收之字元)時拋錯,在它之前者已註冊並留在伺服器,改正後整批重試會因路徑重複而再次失敗;服務執行中追加路由者,一次給一條,或先確認全部路徑可用。

## 失敗回覆
失敗之本文為 JSON 之 `{ err, code }`。前端以狀態碼判斷成敗,以 `code` 分支,以 `err` 顯示。

下列兩種例外,本文為 hapi 之固定文字 `{ statusCode, error, message }`,沒有 `code`,也不含例外之訊息:

- **416**:`GET` 路由(API 與文件頁)之請求帶有 `Range` 標頭,而其格式不合或超出內容之範圍。API 之 `proc` 此時已執行;不列入紀錄。
- **500**:`proc` 以 `res.response(…)` 回覆,而所給之標頭或 cookie 不合法,或狀態碼為小於 100 或大於 999 之整數。紀錄之 `kind` 為 `sendFailed`。狀態碼不是整數者(如 `'201'`、`200.5`)不屬此例外,本文為 `{ err, code }`,`code` 為 `handlerError`。

| 情況 | 狀態碼 | `code` | `err` |
| --- | --- | --- | --- |
| 沒有通過 `opt.verify` | 401 | `unauthorized` | `unauthorized` |
| 本體不是合法之 JSON,或 `Cookie` 格式不合 | 400 | `badRequest` | `bad request` |
| 文件不存在;自行起服務者之未知路徑 | 404 | `notFound` | `not found` |
| 本體未在時限內收完 | 408 | `bodyTimeout` | `request timeout` |
| 本體過大 | 413 | `bodyTooLarge` | `payload too large` |
| 內容型別不收 | 415 | `badMediaType` | `unsupported media type` |
| `Host` 重複,或與請求行之主機不同 | 403 | `badHost` | `forbidden host` |
| 文件資料夾之網址(有無尾端 `/` 皆同)或以 `/` 結尾之子資料夾網址,而其內沒有 `index.html` | 403 | `forbidden` | `forbidden` |
| 自行起服務者,啟動後以 `server.route` 另加之路由 | 403 | `undeclared` | `forbidden` |
| 外部伺服器之 `routes.payload.output` 為 `'stream'`,而請求之本體沒有 `content-length` | 411 | `lengthRequired` | `content-length is required` |
| `proc` 以 `genFail(kind, status, msg, { data, cause })` 回報 | `status` | `kind` | `msg`(`data` 有送出者另有 `data`,不送出之情形見下) |
| `proc` 以 Boom 回報 4xx | 原狀態碼 | 400、401、403、404、408、411、413、415 依序為 `badRequest`、`unauthorized`、`forbidden`、`notFound`、`bodyTimeout`、`lengthRequired`、`bodyTooLarge`、`badMediaType`,其餘為 `clientError` | 固定文字,不含 Boom 之訊息(如 409 為 `conflict`) |
| `proc` 拋錯,或以一般之 `Error` 拒絕 | 500 | `handlerError` | `internal server error` |
| `proc` 回覆之內容無法序列化(`pm.resolve(undefined)` 與 `pm.resolve()` 除外,其 `code` 為 `handlerError`;不需內容者用 `pm.resolve(null)`,回 204) | 500 | `badResponse` | `internal server error` |
| 逾 `opt.replyTimeoutMs` 仍沒有回覆 | 503 | `unavailable` | `service unavailable` |

**要給請求端看之失敗用 `genFail`**,拋出、`return Promise.reject(…)` 與 `pm.reject(…)` 三種寫法結果相同:

```alias
let proc = async ({ propValue, pm, genFail }) => {
    let pet = await findPet(propValue) //findPet為使用端自己之查詢函數
    if (pet === undefined) {
        throw genFail('petNotFound', 404, 'the pet is not found')
    }
    pm.resolve(pet)
}
```

- `kind`、`msg`、`data` 會送給請求端,只放固定文字與可公開之資料;原始錯誤放 `cause`,只進伺服器端之紀錄。
- `kind` 須以英文字母開頭,只含英文字母、數字與底線,至多 64 字(如 `petNotFound`、`pet_not_found`);不合者(如 `pet-not-found`)回 500,`code` 為 `handlerError`。
- `status` 須為 400 至 599 之整數,`msg` 須為非空字串;不合者同樣回 500,`code` 為 `handlerError`。
- `data` 只收一般物件,給陣列、字串等者不送出;空物件與無法轉為 JSON 者(如含 BigInt 或循環參照)亦不送出,後者另記一筆紀錄。
- **紀錄**:伺服器端之問題(5xx、`verify` 拋錯或逾時等)各於主控台印一筆摘要(主控台可能展開為多行),不含例外之訊息與堆疊。程式錯誤之訊息與堆疊不會自動印出,要看者給 `opt.logDetail: true`,或給 `opt.funLog` 自行記錄。掛到外部伺服器者,hapi 自己之除錯輸出依該伺服器之 `debug` 設定:預設時,cookie 名稱不合法等由 hapi 產生之例外,其訊息與堆疊仍會印到主控台,不要者於建立該伺服器時給 `debug: false`。
- **`opt.funLog`** 有給時,下列三種皆交給它而不寫主控台:失敗 `(label, safe, detail)`,`safe` 為 `{ kind, reason, reasonCode, status, route }` 等摘要(`reasonCode` 為固定代碼,供程式分辨原因),`detail` 為例外(遮罩後),沒有例外之失敗(如沒有通過 `opt.verify`)沒有第三個引數,取用前先判斷;啟動時之提示 `(msg, { reasonCode })`;`opt.debug` 之警告 `(msg, { fn, reason, key })`。
- **回覆時限**:`opt.replyTimeoutMs` 自收到請求起算,含驗證與接收本體,預設 60000 毫秒。到期不會中止已在執行之 `proc`,故 503 不表示 `proc` 沒有執行,重試前自行確認。

## 掛到既有之 hapi 伺服器
以 `opt.serverHapi` 傳入(範例見〈用法〉),該伺服器須先註冊 `@hapi/inert`。`WRestapi` 回傳之前即已掛完全部路由。

- **只管本套件之路由**:未知路徑、預檢、CORS 與其他路由,皆為該伺服器原本之行為。啟動時有一則提示說明此事。
- **`auth.default` 仍套用**於本套件之全部路由(含文件頁),次序為 `opt.verify` → 該驗證 → `proc`,兩者皆須通過;文件頁只受 `auth.default` 限制。該驗證也讀 `Authorization` 標頭者(如 Basic),`verify` 之 `token` 為空字串(只取 `Bearer`),由 `req.headers.authorization` 自行取值。沒有通過之 401 一律為 `www-authenticate: Bearer`。
- **`routes.timeout.server`**:未給 `opt.replyTimeoutMs` 時沿用該伺服器之值,給了則以 `opt.replyTimeoutMs` 為準。該伺服器之值須為 1 至 2147483647,超過者不沿用,API 路由用 60000。文件頁一律依該伺服器之值。
- **對該伺服器既有設定之影響**:
  1. 掛入之後才註冊之 `onPreResponse`,於本套件之路由失敗時不執行;關卡自行拒絕之 401、403 除外,其 `req.response.isBoom` 為 `false`。
  2. `request` 事件之 `error` 頻道不再發出;`response` 事件內 `req.response.source` 為字串。
  3. `routes.payload` 之預設中,`failAction` 一律視為 `'error'`;`output` 為 `'stream'` 者,請求須有 `content-length`,否則回 411。
  4. `routes.state.failAction` 為函數者不執行該函數,`Cookie` 格式不合者一律回 400。要放行者改設 `'ignore'` 或 `'log'`。
  5. `routes.validate.failAction` 為 `'log'`、`'ignore'` 者視為 `'error'`,不合該伺服器之 `routes.validate` 者(含文件頁)回 400;為函數者照舊執行。要放行者改用函數 `(req, h) => h.continue`,或把該驗證移到該伺服器自己之路由。
- **失敗後換一個新建之伺服器再試**:hapi 沒有移除路由之方法,呼叫失敗後該伺服器可能已有本套件之部分或全部路由。

## 選項處理與改版須知
`WRestapi`、`routesToAPI`、`routesToSwagger` 之行為如下(`dist/` 隨發布更新,本節描述 `src/`):

- **回傳 Promise**(晚於 1.0.104 之版本起):啟動完成才 resolve `{ server, gate }`,任何失敗皆 reject 一個 `Error`,不同步拋錯;以 `await WRestapi(opt)` 接收。停止服務用 `server.stop()`。
- **不寫回 `opt`,於呼叫當下讀完**:其後改動 `opt` 或 `routes`(含各表之 `props`)不影響已建立之路由與 `swagger.json`。只讀取 `opt` 之自有屬性,每個鍵只讀一次,不把預設值或排序後之 `routes` 寫回呼叫端之物件(凍結之 `opt` 與 `routes` 亦可使用);需要 `port`、`apiParent` 之預設值者自行取用。
- **`proc`**(晚於 1.0.104 之版本起):必要選項,未給或不是函數者 reject `invalid opt.proc: must be a function`。
- **`port`**:為 1 至 65535 之整數,或去頭尾空白後可轉為該範圍整數之十進位數字字串(如 `'8080'`、`' 8080 '`、`'8080.0'`、`'8.083e3'`),一律轉為數值後交給 hapi 與 Swagger 之 `host`;其餘(非數字、`0`、負數、大於 65535、小數、布林)視為未給,用預設 `8080`。
- **`docFolder`**:未給(`undefined` 或 `null`)取預設 `'swdoc'`,為相對於工作目錄、以 `/` 分隔之路徑,每段須為資料夾名,如 `'swdoc'`、`'web/doc'`;**給了而不合即 reject** `invalid opt.docFolder: must be a relative folder path separated by '/', each part a folder name other than '.' and '..'`,先於任何副作用(不起服務、不寫檔)。不合者含非字串、空字串、絕對路徑、反斜線、`.` 與 `..` 段、起首或結尾之 `/`、任一段以點或半形空白結尾、任一段全為空白字元(含全形空白)、任一段含控制字元或 `< > : " | ? *`、任一段為 Windows 保留名(如 `aux`、`con.d`;在其他作業系統亦同)。名稱含空白、中文、`#`、`%`、`{`、`}` 等網址須編碼之字元者可用:檔案在原名之資料夾,網址為編碼後之寫法,如 `'my docs'` 之文件頁為 `/my%20docs/index.html`,啟動時印出者即為此形式。工作目錄以呼叫當下者為準,寫 `swagger.json` 與提供文件頁為同一資料夾,不受外部伺服器之 `routes.files.relativeTo` 影響。
- **`swagger.json`**:掛妥全部路由後才寫出,自行起服務者另於啟動成功後才寫,故掛路由失敗或啟動失敗(如埠被占用)者不更動原有之檔。寫檔時先寫同資料夾之暫存檔再改名就位,失敗時原有之檔不變。
  - **寫檔失敗**(如資料夾不存在,`code` 為 `ENOENT`):自行起服務者先停掉該服務再 reject,同一埠可立即再用;掛到 `opt.serverHapi` 者,該伺服器已有本套件之路由,請先排除原因,再換一個新建之伺服器重試。`swagger.json` 須為一般檔案:為連結、資料夾、唯讀(Windows),或正被其他程式開啟(Windows)者皆會失敗。
  - **同一工作目錄起多個服務者,須各給不同之 `docFolder`**:寫檔位置只由工作目錄與 `docFolder` 決定,相同者後寫者取代先寫者,各服務之文件頁皆顯示最後一個服務之內容。
- **`routes`**:未給(`undefined` 或 `null`)為 `[]`;給了而不是陣列者 reject `invalid opt.routes: must be an array`,元素不合者亦 reject,先於任何掛路由與寫檔。讀取即拋錯者亦為不合,訊息不含輸入值與所拋之文字。`routesToAPI`、`routesToSwagger` 對同一份 `routes` 以相同之訊息同步拋錯:
  - 元素須為物件:`invalid opt.routes[<索引>]: must be an object`。
  - `apiName` 須為非空字串:`invalid opt.routes[<索引>].apiName: must be a non-empty string`。
  - `props` 為欄位物件,其各欄之定義須為物件且可轉為 JSON:`invalid opt.routes[<索引>].props: must be an object of objects serializable to JSON`。以其 JSON 表示為準(有 `toJSON` 者依其結果),API 路由之欄位與 `swagger.json` 所列者相同。
  - `props` 未給、為 `null` 或為 `{}` 者皆為沒有欄位,結果相同:該表仍有整張表之路由,並列於 `swagger.json`。
  - 欄位名不可為物件內建之名稱(`constructor`、`toString`、`valueOf`、`hasOwnProperty`、`__proto__` 等 `Object.prototype` 上之名稱),以上列 `props` 之訊息 reject:hapi 取不到這些名稱之路徑參數值。
  - 欄位沒有給字串之 `description` 或 `type` 者,API 路由照掛,僅該欄不列於 `swagger.json` 之路徑。
- **`serverHapi`**:給了而不是 hapi 伺服器者 reject `invalid opt.serverHapi: must be a hapi server`,不另起一個伺服器;`undefined` 與 `null` 為未給。
- **`verify`**(晚於 1.0.104 之版本起):給了而不是函數者 reject `invalid opt.verify: must be a function`,不會當成沒有驗證。
- **`checkTimeoutMs`、`replyTimeoutMs`、`logDetail`、`funLog`、`apiParent`、`token`**:型別或範圍不符者視為未給;給 `opt.debug: true` 時,對無效值與拼錯之鍵輸出警告,寫明實際採用之值。同一鍵之警告每個行程只輸出一次,多個服務合計:先起之服務已警告過者,後起者不再警告。
- **`opt` 本身**:`undefined` 或 `null` 者,因沒有 `proc` 而 reject `invalid opt.proc: must be a function`;為陣列、函數等非一般物件者 reject `invalid opt: must be a readable object`。
- **請求目標不含路徑者回 400**:自行起服務與掛到 `serverHapi` 者皆同,本體為 `{"err":"bad request","code":"badRequest"}`,不呼叫 `proc`,由關卡處理,不影響 `serverHapi` 之其他路由。自行起服務者,請求行之主機與 `Host` 不同時先回 403(`code` 為 `badHost`)。
- **`proc` 之契約**:處理完畢後呼叫 `pm.resolve` 或 `pm.reject`。`proc` 可為 async 函數,其拒絕(拋錯)等同以原錯誤呼叫 `pm.reject`;已呼叫過 `pm.resolve` 或 `pm.reject` 後才拒絕者不改變所給之結果,原因經遮罩後印到 stderr 一行。`proc` 正常完成而未呼叫 `pm` 者不代為結束請求,逾 `opt.replyTimeoutMs` 回 503。
- **`routesToAPI(routes, apiParent, proc, { genFail, replyTimeoutMs })`**(晚於 1.0.104 之版本起):每筆定義含 `gate: 'login'`,須以 [w-serv-gate](https://github.com/yuda-lyu/w-serv-gate) 之 `gate.route` 註冊,直接交給 hapi 之 `server.route` 會拋錯。`apiParent` 未給或非字串取 `'api'`,空字串時路徑為 `/<表名>`。`proc` 未給取空函數,給了而不是函數者拋錯 `invalid proc: must be a function`。
- **Swagger 內容**:`description`、表名、欄位名、`token`、`host` 含單引號、反斜線、換行或 `{tag}` 之類字樣時,輸出為原字串。`routesToSwagger` 之第 5 個參數給 `{ useAuth: true }` 時宣告 `Authorization` 標頭,`WRestapi` 於有 `opt.verify` 時給 `true`;其餘輸出與先前一致。

## Breaking changes
晚於 1.0.109 之版本起:
- `props` 有 `toJSON` 函數者只看其結果,故 `toJSON` 為自有鍵(物件字面值之寫法)、原物件另有不是欄位之鍵者皆可用(原以 `invalid opt.routes[<索引>].props` 拒絕).

晚於 1.0.107 之版本起:

| Before | Now | What to do |
| --- | --- | --- |
| `opt.routes` 給了而不是陣列(如物件、字串)時視為 `[]`,服務照常啟動而沒有任何 API 路由 | reject `invalid opt.routes: must be an array`;`undefined` 與 `null` 仍為 `[]` | 給陣列;以物件存放者改給 `Object.values(…)` |
| `routesToAPI`、`routesToSwagger` 不檢查 `routes`:物件亦可走訪;`apiName` 不是字串者產生 `/api/undefined` 等路由,或不列於 Swagger;元素為 `null` 者拋 `TypeError` | 與 `WRestapi` 相同之檢查與訊息,不合者拋 `Error` | 給陣列,每個元素有非空字串之 `apiName` |
| `routesToAPI` 之 `proc` 給了而不是函數者照常產生路由,請求回 500 | 拋錯 `invalid proc: must be a function`;`undefined` 與 `null` 取預設之空函數 | 給函數 |
| `props` 未給之表不列於 `swagger.json`;為 `null` 者列出而結構描述之 `properties` 為 `null` | 皆列出,`properties` 為 `{}`,與給 `{}` 者相同 | 無;不要列出之表,另行產生 Swagger 定義 |
| `props` 有 `toJSON` 者,API 路由依物件本身之欄位,`swagger.json` 依 `toJSON` 之結果;結果不是物件者照常啟動。欄位定義為類別實例而 `type`、`description` 為原型上之存取器者,該欄列於 Swagger 之路徑 | 皆依 JSON 表示:`toJSON` 之結果不是由物件組成之物件者 reject;原型上之存取器不在 JSON 內,該欄不列於 Swagger 之路徑 | 使 `toJSON` 回傳要提供之欄位;欄位定義寫成一般物件 `{ type, description }` |
| 欄位名為 `constructor`、`toString`、`__proto__` 等 `Object.prototype` 上之名稱者照常啟動,而 `proc` 之 `propValue` 不是路徑上之值 | reject(`props` 之訊息) | 改用其他欄位名 |
| 等候啟動期間或啟動後改動 `routes` 之內容,可能改變部分路由或 `proc` 收到之 `apiName` | 沒有作用 | 於呼叫之前備妥 `routes` |
| 自行起服務者先寫 `swagger.json` 再啟動:埠被占用時原有之檔已被取代 | 啟動成功後才寫;啟動後才失敗者停掉該服務再 reject | 無 |
| `swagger.json` 直接覆寫:為連結時寫到其目標,正被其他程式開啟時多半仍可寫入 | 以暫存檔改名就位:為連結者 reject(`code` 為 `EINVAL`);Windows 上正被其他程式開啟者重試後仍失敗即 reject(`EPERM`、`EBUSY` 等)。寫檔失敗之訊息為固定文字,不含路徑,`code` 照舊 | 改為一般檔案;關閉開啟該檔之程式後重試;原以訊息文字判斷者改用 `code` |
| `docFolder` 含空白、中文、`#` 等字元者以 `Invalid path` reject;含 `%` 加兩位十六進位(如 `'a%20b'`)者網址為 `/a%20b/`;含 `{名稱}` 者被當成路徑參數 | 皆可用,網址為編碼後之寫法(`'a%20b'` 為 `/a%2520b/`,`'{b}'` 為 `/%7Bb%7D/`) | 名稱含 `%` 或 `{` 者,改用啟動時印出之網址 |
| 外部伺服器之 `routes.timeout.server` 大於 2147483647 而未給 `opt.replyTimeoutMs` 者,`opt.debug` 之警告寫該值而 API 路由用 60000 | 警告與實際皆為 60000 | 需要較久者給 `opt.replyTimeoutMs` |
| 失敗之摘要(主控台與 `opt.funLog`)為 `{ kind, reason, status, route }` 等;啟動提示交給 `opt.funLog` 之第二個引數為 `{}`;`opt.logDetail: true` 者主控台之第二個引數為例外本身 | 摘要與啟動提示皆多一欄 `reasonCode`;`opt.logDetail: true` 者主控台之第二個引數為 `{ kind, reason, reasonCode, status, route, err }`,例外在 `err` | 比對整個摘要者加上 `reasonCode`;攔截主控台輸出者改讀 `err` |

晚於 1.0.104 之版本起(另:請求本體之後還有不合語法之內容者,回 400 而服務照常):

| Before | Now | What to do |
| --- | --- | --- |
| `WRestapi(opt)` 回傳 `undefined`;選項無效時同步拋錯;自建之啟動失敗為未處理之拒絕 | 回傳 Promise,resolve `{ server, gate }`,任何失敗都 reject | 改寫為 `await WRestapi(opt)`;原以 `try` 接同步錯誤者,`try` 內須有 `await`。停止服務用 `server.stop()`,另加路由用 `gate.route` |
| `swagger.json` 於掛路由之前寫出;`docFolder` 之資料夾不存在時,外部伺服器沒有掛入任何路由 | 先掛全部路由,成功後才寫檔;寫檔失敗時,外部伺服器已有本套件之路由 | 先建立該資料夾;失敗後換一個新建之伺服器再試 |
| `proc` 未給或不是函數時照常啟動,請求沒有回覆 | reject `invalid opt.proc: must be a function` | 給 `proc`;只要文件頁者給 `({ pm, genFail }) => pm.reject(genFail('notSupported', 405, 'not supported'))` |
| `opt.serverHapi` 有 `route` 與 `ext` 函數即可 | 須為 hapi 伺服器,且其設定不可有 `routes.json.escape`,`routes.ext` 不可預設 `onPreAuth`、`onPreResponse`、`onPostResponse` | 測試替身改用真正之 `Hapi.server()`;路由預設之擴充改用 `server.ext` |
| `opt.docFolder` 之各段可為 Windows 保留名(如 `aux`、`con.d`)或尾端為點之資料夾名(如 `a.`);含 `.` 段者(如 `'./swdoc'`)可啟動,而文件頁為 404 | reject(訊息見〈選項處理與改版須知〉) | 前兩種改用其他資料夾名;含 `.` 段者去掉該段,寫成 `'swdoc'`、`'web/doc'` |
| 外部伺服器設有 `routes.files.relativeTo` 者,文件頁與網址上之 `swagger.json` 由該路徑下之 `docFolder` 提供,本套件產生之 `swagger.json` 則寫到工作目錄下之 `docFolder` | 寫檔與提供皆為呼叫當下工作目錄下之 `docFolder`,`relativeTo` 下之檔不再提供 | 把文件頁之檔(如 Swagger UI)移到工作目錄下之 `docFolder` |
| `opt.routes` 元素之 `props` 為陣列、數字、字串等,或其欄位定義為數字、字串、函數、陣列時照常啟動 | reject `invalid opt.routes[<索引>].props: must be an object of objects serializable to JSON` | 欄位定義寫成 `{ type, description }`;沒有欄位者給 `{}` 或不給 `props` |
| 失敗之本文為 `{ statusCode, error, message }` | 本套件之路由、請求目標不含路徑者,及自建時之未知路徑,為 `{ err, code }`,有附加資料時另有 `data`(`GET` 路由之範圍請求不合所得之 416,以及 `proc` 所給標頭、cookie 不合法,或狀態碼為小於 100 或大於 999 之整數所得之 500,形狀不變)。狀態碼除下列各項,及自建時路徑無法解碼之預檢(500 改為 400)外不變 | 前端以狀態碼判斷成敗,以 `code` 分支,以 `err` 顯示 |
| `proc` 以 Boom 回報時,訊息原樣送給請求端 | 只保留 4xx 之狀態碼與該狀態碼之標準文字;5xx 除 503 外一律 500。例外所帶之標頭只留 `retry-after`、`allow`,401 一律為 `www-authenticate: Bearer` | 要給請求端看之失敗用 `genFail(kind, status, msg, { data, cause })` |
| 外部伺服器設有 `auth.default` 者,沒有通過時送出該驗證方案之 `WWW-Authenticate`(如 `Basic realm="…"`) | 本套件之全部路由(含文件頁)為 `www-authenticate: Bearer`;`opt.verify` 先於該驗證執行 | 靠瀏覽器之登入框登入者,於該伺服器自己之路由另設登入頁;或不設 `auth.default`,改於該伺服器自己之路由逐條寫 `options.auth`,本套件之路由以 `opt.verify` 驗證 |
| `proc` 拋出 `TypeError` 等程式錯誤,或以非 `Error` 之值拒絕時,主控台印出訊息與堆疊 | 主控台只有一筆摘要(可能展開為多行),不含訊息與堆疊 | 要看內容者給 `opt.logDetail: true`,或以 `opt.funLog` 自行記錄 |
| `proc` 可用 `pm.resolve(res.abandon)`、`pm.resolve(res.close)` 自行接手連線,以 `req.raw.res` 回覆 | 不再支援,回 500 | 改為 `pm.resolve(res.response(串流).type(…))` |
| `proc` 以 `pm.resolve(函數)` 回覆時得 204 | 視為無法序列化,回 500 | 不需內容者用 `pm.resolve(null)`(204) |
| `proc` 所回覆之物件,其 JSON 序列化結果為 `undefined`(如 `toJSON` 沒有回傳值)時得 204 | 視為無法序列化,回 500 | 同上 |
| `proc` 不呼叫 `pm` 時請求永遠沒有回覆(外部伺服器設有 `routes.timeout.server` 者依其值) | 自收到請求起 60 秒回 503;外部伺服器設有 `routes.timeout.server` 而未給 `opt.replyTimeoutMs` 者,仍依該伺服器之值 | 需要較久者以 `opt.replyTimeoutMs` 調高。503 不表示 `proc` 沒有執行,重試前自行確認 |
| `Host` 重複,或請求行為完整網址而主機與 `Host` 不同者,照常處理;`Host` 格式不合者回 400 | 自建者皆回 403。掛到外部伺服器者,前兩種只對本套件之路由回 403,格式不合者仍由該伺服器回 400 | 前面之代理須只送一個格式正確之 `Host`,且與請求行之主機相同 |
| `Cookie` 格式不合、壓縮之本體損壞者回 400,為 hapi 之形狀 | 仍為 400,本文為 `{ err, code }`;`Cookie` 之檢查先於 `opt.verify`,沒有帶權杖者得到之也是 400 而不是 401 | 前端以 `code` 之 `badRequest` 判斷 |
| 本體未在時限(自建為 10 秒)內收完者,等收完才回 408;一直未收完者沒有回覆也不斷線 | 逾時後 1 秒內補完者回 408,本文為 `{ err, code }`;仍未收完者由伺服器中斷連線 | 請求端須處理連線中斷;需要較久者以 `opt.serverHapi` 傳入設有 `routes.payload.timeout` 之伺服器 |
| 以 chunked 送出過大之本體:JSON 與表單為連線中斷;multipart 為 415,外部伺服器收 multipart 者 400,為 hapi 之形狀 | 結果相同,415 與 400 之本文為 `{ err, code }` | 要得到 413 者,請求須帶 `content-length` |
| 外部伺服器之 `routes.payload.failAction` 為 `'ignore'`、`'log'` 時,不合法之 JSON 照樣執行 `proc`,為函數時由該函數決定回覆;`routes.payload.output` 為 `'stream'` 時,收沒有 `content-length` 之本體 | 前者一律回 400,不執行該函數;後者回 411 | 請求端送合法之 JSON,並帶 `content-length` |
| 外部伺服器之 `routes.state.failAction` 為函數時,`Cookie` 格式不合者由該函數決定回覆;`routes.validate.failAction` 為 `'log'`、`'ignore'` 時,不合該伺服器之 `routes.validate` 者照樣執行 `proc` | 前者不執行該函數,一律回 400;後者視為 `'error'`,回 400(為函數者照舊執行) | 要放行者:前者改設 `'ignore'` 或 `'log'`;後者改用函數 `(req, h) => h.continue`,或把該驗證移到該伺服器自己之路由 |
| 外部伺服器在掛入之後才註冊之 `onPreResponse` 可改寫本套件路由之失敗;`request` 事件之 `error` 頻道會收到 `proc` 之錯誤;`response` 事件內 `req.response.source` 為物件 | 本套件路由之失敗,除關卡自行拒絕者(401、403,`isBoom` 為 `false`)外不執行該函數;`error` 頻道不再發出;`source` 為字串 | 錯誤改由 `opt.funLog` 取得;要改寫失敗回覆者,於呼叫 `WRestapi` 之前註冊 `onPreResponse`,並同時判斷 `isBoom` 與 `statusCode` |
| 自建時,未知路徑之 404 與路徑無法解碼之 400 帶有 `access-control-expose-headers` | 這兩種回覆沒有該標頭;狀態碼與本文照常可由允許之來源讀取 | 前端不由這兩種回覆讀取 `WWW-Authenticate`、`Server-Authorization` |
| `routesToAPI` 之回傳可直接交給 `server.route`;`apiParent` 未給時路徑為 `//<表名>` | 每筆含 `gate: 'login'`,須以 w-serv-gate 之 `gate.route` 註冊;`apiParent` 未給或非字串取 `'api'` | 改用 `WRestapi({ serverHapi })`,或自行建立關卡 |
| `routesToAPI` 之 `apiParent` 為空字串時路徑為 `//<表名>`,為 `null`、數字等非字串時為 `/<表名>` | 空字串者為 `/<表名>`;非字串者取 `'api'`,為 `/api/<表名>` | 要 `/<表名>` 者給空字串 |
| `server.inject()` 之 `res.result` 為物件 | 為 JSON 字串 | 測試改用 `JSON.parse(res.payload)` |

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-restapi/global.html).
