# 狀態(現況)

本檔只記當前已開發功能之現況;藍圖見 `sgud/rule/rulebook.md`,過程與教訓見 `sgud/exp/experience.md`.版本以 `package.json` 為準(本檔所述行為為晚於 1.0.107 之版本).

## 功能與現況

| 功能 | 檔 | 現況 | 規則帳本 | 測試檔 |
| --- | --- | --- | --- | --- |
| `WRestapi(opt)` 選項處理與啟動 | `src/WRestapi.mjs` | 已做:以 `getOptReader` 一次讀入全部選項、不寫回 `opt`;`serverHapi`、`docFolder`、`verify`、`proc` 與 `routes`(含其元素)為嚴格鍵,無效或讀取即拋錯者拒絕;其餘無效視為未給;回傳 Promise,啟動完成才 resolve `{ server, gate: { route, table } }`,任何失敗皆由它以 `Error` 拒絕;先掛全部路由,自行起服務者再啟動,成功後才以暫存檔就位寫 `swagger.json`;自行起服務者啟動後才失敗時停掉該服務再拒絕;寫檔與文件頁共用由 `docFolder` 解出之絕對路徑,網址用編碼後之寫法 | R3、R4、R9、R11 | `test/api-WRestapi.test.mjs`、`test/api-WRestapi-start.test.mjs` |
| `routes` 之讀入與檢查 | `src/util/readRoutes.mjs` | 已做:三個公開函數共用,於呼叫當下讀完並轉為自有之副本,檢查與訊息相同;`props` 以其 JSON 表示為準;沒有欄位之三種寫法結果相同;欄位名在 `Object.prototype` 上者拒絕 | R13 | `test/api-WRestapi.test.mjs`、`test/api-routesToAPI.test.mjs`、`test/unit-routesToSwagger.test.mjs` |
| 驗證與失敗之回覆 | `src/WRestapi.mjs`、`src/routesToAPI.mjs` | 已做:由 w-serv-gate 處理;文件路由公開,API 路由須通過 `opt.verify`(於讀取本體之前;未給時不驗證並提示);失敗之本文為 `{ err, code }`(範圍請求不合之 416,與 `proc` 所給標頭、cookie 不合法或狀態碼為小於 100、大於 999 之整數之 500,為 hapi 之固定文字);`proc` 以 `genFail` 回報可對外之失敗;`opt.funLog`、`opt.logDetail` 控制紀錄,自建之伺服器關閉 hapi 自己之除錯輸出 | R6、R7、R10 | `test/api-WRestapi-gate.test.mjs`、`test/api-routesToAPI.test.mjs` |
| 請求目標不含路徑、`Host`、未知路徑、CORS | `src/WRestapi.mjs` | 已做:由關卡處置,本套件不自寫擴充;外部伺服器只管本套件之路由 | R5 | `test/api-WRestapi-nopath.test.mjs`、`test/api-WRestapi-gate.test.mjs` |
| 回覆時限 | `src/WRestapi.mjs`、`src/routesToAPI.mjs` | 已做:API 路由皆有時限(`opt.replyTimeoutMs`,預設 60000;外部伺服器之 `routes.timeout.server` 為 1 至 2147483647 而未給者沿用),到期回 503;文件路由不設 | R8 | `test/api-WRestapi.test.mjs`、`test/api-routesToAPI.test.mjs` |
| `routesToAPI(routes, apiParent, proc, { genFail, replyTimeoutMs })` | `src/routesToAPI.mjs` | 已做:全部路由由 `genRoute` 單點產生,含 `gate: 'login'` 與時限,須以 `gate.route` 註冊;`proc` 經 `callProc` 呼叫,async 而拒絕(或回傳 thenable 而拒絕)即以原錯誤 `pm.reject`;已呼叫過 `pm.resolve` 或 `pm.reject` 後才拒絕者不改所給之結果、印一行遮罩後之 stderr(於呼叫當下記下,不等 `pm` 完成);`proc` 給了而不是函數者拋錯;proc 正常完成而未呼叫 `pm` 者不代為結束,由時限收尾;`apiParent` 未給或非字串取 `'api'`,空字串為 `/<表名>` | R1、R6、R8 | `test/api-routesToAPI.test.mjs` |
| `routesToSwagger(host, apiParent, routes, token, { useAuth })` | `src/routesToSwagger.mjs` | 已做:以物件建構器直接組出 Swagger 2.0 物件,不用字串樣板與 `JSON5`;特殊字元輸入輸出原字串;非字串之 `host`/`apiParent`/`token` 取預設;`useAuth` 為 `true` 時宣告 `Authorization` 標頭且各操作不帶 `security`,其餘輸出與黃金檔逐鍵逐值且鍵順序相同 | R2 | `test/unit-routesToSwagger.test.mjs`、`test/tools/golden-swagger.json` |
| 測試輔助 | `test/tools/helper.mjs`、`test/tools/guard.mjs`、`test/tools/srvChild.mjs`、`test/tools/swagger-cases.mjs` | 已做:暫存夾與 cwd 切換、真正之 hapi 伺服器(可不監聽或只聽本機)、console 與未處理拒絕之擷取、原始連線之請求、獨立行程之伺服器;執行期守門(只連只聽本機、只寫暫存夾);13 組不含特殊字元之差異案 | R2、R5、R12 | 同左 |

## 保留不變之行為(有釘住案)

- 路由清單(方法、路徑、順序)、傳給 `proc` 之物件之前八鍵與順序、成功回應之狀態碼與內容、自行起服務者之 CORS、無 `DELETE all`、啟動後印出之兩行網址、`WRestapi` 可用 `new` 或直接呼叫。
- 不含特殊字元且未給 `opt.verify` 之 Swagger 輸出與改版前逐位元組相同(`test/tools/golden-swagger.json`,由改版前之 `routesToSwagger` 產出,13 組輸入)。
- 欄位缺 `description` 或 `type` 者,API 路由照掛,僅該欄不列於 Swagger 之路徑(以 `incompleteDropped` 案釘住)。

## 已知缺口與待辦

- `README.md` 之 API 表為由 JSDoc 產生之區塊,尚未含新增之選項與參數;下次發布前以工具重產即可。
- 自行起服務時,未知路徑之 404 與路徑無法解碼之 400 沒有 `access-control-expose-headers`(由 w-serv-gate 回覆所致,本套件不繞過;已載於 README〈Breaking changes〉)。
- `gate.route` 一次給多條而中途失敗者,已註冊者留在伺服器(hapi 沒有移除路由之方法);已載於 README〈驗證〉。

## 最近一次驗證

- **2026-12-31 fi1952**(外審發現之處置;`src/` 只改 JSDoc,版號 1.0.110):README 與 JSDoc 補 `opt.funLog` 沒有例外時只有兩個引數、`genFail` 之 `status` 與 `msg` 之限制、`data` 不送出之情形、`pm.resolve(undefined)` 之 `code`(R7);補 5 案(F3 兩案、F5、funLog 引數個數、`toJSON` 位於原型之 `props`〔R13〕).全套 `npm test` **298 passing、0 failing、0 pending**;eslint 0 錯誤.`toJSON` 之判定改回只看原物件之各鍵者,新案轉紅.

- **2026-12-29**(發布前驗收;改用 w-serv-gate 1.0.6):失敗之摘要與啟動提示多一欄 `reasonCode`,`opt.logDetail: true` 者例外改在摘要之 `err`(README〈Breaking changes〉已載);比對整個摘要之測試與主控台攔截工具隨之調整,`src/` 只改 JSDoc.

- **2026-12-29**(R13 `routes` 之讀入與檢查集中;`swagger.json` 於啟動成功後才以暫存檔就位;啟動後失敗即停掉服務;文件路由用編碼後之網址):
  - 整套:全套 `npm test`(平行)**291 passing、0 failing、0 pending**;連跑 5 次與另一工作目錄 1 次結果相同。
  - 單檔(逐檔不並行):`api-WRestapi` 62 passing、`api-WRestapi-gate` 49 passing、`api-WRestapi-start` 27 passing、`api-WRestapi-nopath` 12 passing、`api-routesToAPI` 76 passing、`unit-routesToSwagger` 65 passing;failing 與 pending 皆 0。`api-WRestapi`、`api-WRestapi-start` 各另連跑 20 次,皆全數通過。
  - 變異:改動行 185 項,被殺 173、補案後再被殺 2、等價 10;另把各項修正逐一改回舊寫法 23 項,皆被殺。
  - 新舊對拍:有效輸入(兩個產生函數之輸出、自行起服務、掛到外部伺服器)與原本即無效者之錯誤訊息,共 936 筆,0 筆不同。
  - eslint 0 錯誤。README〈用法〉範例以 `src/` 實跑,輸出與其註解相符。
  - 未實測:`swagger.json` 為符號連結者之拒絕(由 wsemi 原子寫入之原始碼判定)。
- `toolg/gDistRollup.mjs` 之外部模組清單:`fs`、`path`、`crypto`、`http`、`@hapi/hapi`、`@hapi/inert`(以原設定打包至暫存夾,載入後掛路由、驗證、失敗回覆皆正常;`dist/` 由發布時重編)。
