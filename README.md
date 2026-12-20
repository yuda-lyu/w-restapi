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
| WRestapi | opt, [opt.serverHapi], [opt.port], [opt.docFolder], [opt.apiParent], [opt.funcs], [opt.routes], [opt.token], [opt.proc] | 建立http API伺服器 |
| routesToAPI | [routes], [apiParent], [proc] | 由Routes陣列資料轉hapi的API資料陣列 |
| routesToSwagger | [host], [apiParent], [routes] | 由Routes陣列資料轉Swagger的設定物件 |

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
前置條件:目前版本之 `json5` 列於 devDependencies,使用端須另行 `npm i json5`。下例以 `serverHapi` 掛載,因此可用 `server.stop()` 結束;`docFolder` 須事先存在(`swagger.json` 寫入此處)。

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

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-restapi/global.html).
