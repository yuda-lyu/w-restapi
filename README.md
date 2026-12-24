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
- 不適用:資料存取與身分驗證(`opt.token` 只是 Swagger 欄位之預設值);要在每次請求以自訂函數驗證 token 之函數呼叫,請用 `w-conver-hapi`(`verifyConn`)
- 不適用:把伺服端函數映射到前端呼叫,請用 `w-comor-hapi`

## API 一覽
<!-- wpt:api:start -->

| 名稱 | 參數 | 說明 |
| --- | --- | --- |
| WRestapi | [opt], [opt.serverHapi], [opt.port], [opt.docFolder], [opt.apiParent], [opt.routes], [opt.token], [opt.proc] | 建立http API伺服器 |
| routesToAPI | [routes], [apiParent], [proc] | 由Routes陣列資料轉hapi的API資料陣列 |
| routesToSwagger | [host], [apiParent], [routes], [token] | 由Routes陣列資料轉Swagger的設定物件 |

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

function proc({ method, apiName, propName, propValue, payload, pm, req, res }) {
    //可由req內資訊做身份驗證

    //resolve
    pm.resolve(JSON.stringify({ method, apiName, propName, propValue, payload }))
    console.log(method, apiName, propName, propValue, payload)

}

new WRestapi({ routes, proc })

//view swagger: http://localhost:8080/swdoc/index.html
```

## 用法
前置條件:下例以 `serverHapi` 掛載,因此可用 `server.stop()` 結束;`docFolder` 須事先存在(`swagger.json` 寫入此處)。

```alias
import fs from 'fs'
import Hapi from '@hapi/hapi'
import Inert from '@hapi/inert'
import WRestapi from 'w-restapi'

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

let proc = ({ method, apiName, propName, propValue, payload, pm }) => {
    pm.resolve(JSON.stringify({ method, apiName, propName, propValue, payload }))
}

new WRestapi({ serverHapi: server, port, docFolder, routes, proc })
await server.start()

let res = await fetch(`http://localhost:${port}/api/pet/id/a1`)
console.log(await res.text())
// => {"method":"GET","apiName":"pet","propName":"id","propValue":"a1","payload":null}

await server.stop()
fs.rmSync(`./${docFolder}`, { recursive: true, force: true })
```

## 選項處理與改版須知
晚於 1.0.102 之版本起,`WRestapi`、`routesToAPI`、`routesToSwagger` 之行為如下,另註明版本者依其所註(`dist/` 隨發布更新,本節描述 `src/`):

- **不寫回 `opt`**:`WRestapi` 只讀取 `opt` 之自有屬性,每個鍵只讀一次,不再把預設值或排序後之 `routes` 寫回呼叫端之物件(凍結之 `opt` 與 `routes` 亦可使用);原本依賴 `opt.port`、`opt.apiParent`、`opt.proc` 被寫入預設值者須自行取預設。
- **`port`**:為 1 至 65535 之整數,或其十進位數字字串(去頭尾空白,如 `'8080'`、`' 8080 '`),一律轉為數值後交給 hapi 與 Swagger 之 `host`;其餘(非數字、`0`、負數、大於 65535、小數、布林)視為未給,用預設 `8080`。
- **`docFolder`**:未給(`undefined` 或 `null`)取預設 `'swdoc'`,相對於工作目錄;**給了而無效即同步拋錯** `invalid opt.docFolder: must be a relative folder path without '..'`,先於任何副作用(不起服務、不寫檔)。無效者含非字串、空白字串(含空字串,先前空字串會退回預設)、絕對路徑(含磁碟機代號、UNC)、含 `..` 段。先前含 `..` 之路徑可用,現改為拋錯。
- **`routes`**:非陣列視為 `[]`;元素須為物件且 `apiName` 為非空字串,否則同步拋錯 `invalid opt.routes[<索引>].apiName: must be a non-empty string` 或 `invalid opt.routes[<索引>]: must be an object`,訊息不含輸入值。先前非字串 `apiName` 會產生如 `/api/undefined` 之路由。
- **`serverHapi`**:給了而無效(缺 `route` 函數;晚於 1.0.103 之版本起另須有 `ext` 函數)時同步拋錯 `invalid opt.serverHapi: must be an object with route and ext functions`(1.0.103 之訊息為 `… with a route function`),不再另起一個伺服器;`undefined` 與 `null` 為未給。
- **請求目標不含路徑者回 400**(晚於 1.0.103 之版本起):自行起服務與掛到 `serverHapi` 者皆同,本體為 `{"statusCode":400,"error":"Bad Request","message":"Bad Request"}`,不呼叫 `proc`。掛到 `serverHapi` 者以其 `ext` 註冊一個 `onRequest` 擴充,只處置此類請求,其餘一律放行,不影響該伺服器之其他路由。以 `routesToAPI` 取得路由後自行掛到 hapi 伺服器者不含此擴充,須自行註冊。
- **`proc`、`apiParent`、`token`**:型別不符者視為未給(`proc` 須為函數、`apiParent` 須為非空字串、`token` 須為字串)。`opt` 本身為 `undefined` 或 `null` 時全部取預設;為陣列、函數等非一般物件時拋錯 `invalid opt: must be a readable object`。
- **`proc` 之契約**:處理完畢後呼叫 `pm.resolve` 或 `pm.reject`。`proc` 可為 async 函數,其拒絕(拋錯)等同以原錯誤呼叫 `pm.reject`,請求即以該錯誤之狀態碼結束(一般錯誤為 500),不再懸置;`pm` 已完成後才拒絕者不改變已送出之回應,原因經遮罩後印到 stderr 一行。`proc` 正常完成而未呼叫 `pm` 者不代為結束請求。
- **Swagger 內容**:改為直接組出物件,不再以字串樣板與 `JSON5` 解析,`description`、表名、欄位名、`token`、`host` 含單引號、反斜線、換行或 `{tag}` 之類字樣時,輸出為原字串,不再拋錯或內容錯置;不含特殊字元之輸入,輸出之鍵、值與鍵順序與先前一致。`json5` 已不再是相依。

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-restapi/global.html).
