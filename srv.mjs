import WRestapi from './src/WRestapi.mjs'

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
            'prodName': {
                'type': 'string',
                'description': 'prodName description',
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
            'petName': {
                'type': 'string',
                'description': 'petName description',
            },
            'petAge': {
                'type': 'string',
                'description': 'petAge description',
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

//token為Swagger頁面token查詢參數之預設值, 會寫入公開之swagger.json, 不用於驗證
await WRestapi({ routes, proc, verify, token: 'defToken' })

//瀏覽swagger: http://localhost:8080/swdoc/index.html, 按Authorize輸入「Bearer <權杖>」後再試打

//先設定環境變數MY_TOKEN, 再執行: node srv.mjs
