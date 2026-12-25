# 狀態(現況)

本檔只記當前已開發功能之現況;藍圖見 `sgud/rule/rulebook.md`,過程與教訓見 `sgud/exp/experience.md`.版本以 `package.json` 為準(本檔所述行為為晚於 1.0.104 之版本).

## 功能與現況

| 功能 | 檔 | 現況 | 規則帳本 | 測試檔 |
| --- | --- | --- | --- | --- |
| `WRestapi(opt)` 選項處理與啟動 | `src/WRestapi.mjs` | 已做:以 `getOptReader` 一次讀入全部選項、不寫回 `opt`;`serverHapi`、`docFolder`、`verify`、`proc` 與 `routes` 之元素(含 `apiName`、`props` 與各欄位之定義)為嚴格鍵,無效或讀取即拋錯者拒絕;其餘無效視為未給;回傳 Promise,啟動完成才 resolve `{ server, gate: { route, table } }`,任何失敗皆由它以 `Error` 拒絕;先掛全部路由,成功後才寫 `swagger.json`;寫檔與文件頁共用由 `docFolder` 解出之絕對路徑 | R3、R4、R9、R11 | `test/api-WRestapi.test.mjs`、`test/api-WRestapi-start.test.mjs` |
| 驗證與失敗之回覆 | `src/WRestapi.mjs`、`src/routesToAPI.mjs` | 已做:由 w-serv-gate 處理;文件路由公開,API 路由須通過 `opt.verify`(於讀取本體之前;未給時不驗證並提示);失敗之本文為 `{ err, code }`(範圍請求不合之 416,與 `proc` 所給標頭、cookie 不合法或狀態碼為小於 100、大於 999 之整數之 500,為 hapi 之固定文字);`proc` 以 `genFail` 回報可對外之失敗;`opt.funLog`、`opt.logDetail` 控制紀錄,自建之伺服器關閉 hapi 自己之除錯輸出 | R6、R7、R10 | `test/api-WRestapi-gate.test.mjs`、`test/api-routesToAPI.test.mjs` |
| 請求目標不含路徑、`Host`、未知路徑、CORS | `src/WRestapi.mjs` | 已做:由關卡處置,本套件不自寫擴充;外部伺服器只管本套件之路由 | R5 | `test/api-WRestapi-nopath.test.mjs`、`test/api-WRestapi-gate.test.mjs` |
| 回覆時限 | `src/WRestapi.mjs`、`src/routesToAPI.mjs` | 已做:API 路由皆有時限(`opt.replyTimeoutMs`,預設 60000;外部伺服器設有 `routes.timeout.server` 而未給者沿用),到期回 503;文件路由不設 | R8 | `test/api-WRestapi.test.mjs`、`test/api-routesToAPI.test.mjs` |
| `routesToAPI(routes, apiParent, proc, { genFail, replyTimeoutMs })` | `src/routesToAPI.mjs` | 已做:全部路由由 `genRoute` 單點產生,含 `gate: 'login'` 與時限,須以 `gate.route` 註冊;`proc` 經 `callProc` 呼叫,async 而拒絕(或回傳 thenable 而拒絕)即以原錯誤 `pm.reject`;`pm` 已完成後才拒絕者不改回應、印一行遮罩後之 stderr;proc 正常完成而未呼叫 `pm` 者不代為結束,由時限收尾;`apiParent` 未給或非字串取 `'api'`,空字串為 `/<表名>` | R1、R6、R8 | `test/api-routesToAPI.test.mjs` |
| `routesToSwagger(host, apiParent, routes, token, { useAuth })` | `src/routesToSwagger.mjs` | 已做:以物件建構器直接組出 Swagger 2.0 物件,不用字串樣板與 `JSON5`;特殊字元輸入輸出原字串;非字串之 `host`/`apiParent`/`token` 取預設;`useAuth` 為 `true` 時宣告 `Authorization` 標頭且各操作不帶 `security`,其餘輸出與黃金檔逐鍵逐值且鍵順序相同 | R2 | `test/unit-routesToSwagger.test.mjs`、`test/tools/golden-swagger.json` |
| 測試輔助 | `test/tools/helper.mjs`、`test/tools/guard.mjs`、`test/tools/srvChild.mjs`、`test/tools/swagger-cases.mjs` | 已做:暫存夾與 cwd 切換、真正之 hapi 伺服器(可不監聽或只聽本機)、console 與未處理拒絕之擷取、原始連線之請求、獨立行程之伺服器;執行期守門(只連只聽本機、只寫暫存夾);14 組不含特殊字元之差異案 | R2、R5、R12 | 同左 |

## 保留不變之行為(有釘住案)

- 路由清單(方法、路徑、順序)、傳給 `proc` 之物件之前八鍵與順序、成功回應之狀態碼與內容、自行起服務者之 CORS、無 `DELETE all`、啟動後印出之兩行網址、`WRestapi` 可用 `new` 或直接呼叫。
- 不含特殊字元且未給 `opt.verify` 之 Swagger 輸出與改版前逐位元組相同(`test/tools/golden-swagger.json`,由改版前之 `routesToSwagger` 產出,14 組輸入)。
- `routes` 中缺 `props`(未給或 `null`)、或欄位缺 `description`/`type` 者,Swagger 之對應路徑被略過(改版前之 wsemi `replace` 對非字串回空字串所致,為既有行為,以 `incompleteDropped` 案釘住,非刻意設計).

## 已知缺口與待辦

- `README.md` 之 API 表為由 JSDoc 產生之區塊,尚未含新增之選項與參數;下次發布前以工具重產即可。
- 自行起服務時,未知路徑之 404 與路徑無法解碼之 400 沒有 `access-control-expose-headers`(由 w-serv-gate 回覆所致,本套件不繞過;已載於 README〈Breaking changes〉)。
- `proc` 回傳之 Promise 若是以未完成之 thenable 去 resolve `pm`,於其落定前拒絕之原因不會被判為「`pm` 已完成」而不印 stderr;此情形罕見,未處理。

## 最近一次驗證

- **2026-12-26**(升級 `w-serv-gate` 至 1.0.2,`src/` 未改;`api-WRestapi-gate` 新增 G13、G14 共 4 案,配 1.0.1 之關卡皆為紅):
  - 整套:全套 `npm test`(平行)**260 passing、0 failing、0 pending**;另一工作目錄:另一工作目錄(絕對路徑起跑)260 passing;連跑:連跑 5 次皆 260 passing。
  - 單檔(逐檔不並行):`api-WRestapi` 53 passing、`api-WRestapi-gate` 43 passing、`api-WRestapi-start` 16 passing、`api-WRestapi-nopath` 12 passing、`api-routesToAPI` 66 passing、`unit-routesToSwagger` 66 passing;failing 與 pending 皆 0。
  - 變異:改用 w-serv-gate 之改動行 267 項,被殺 254、補案後再被殺 7、等價 6;其中 10 項(`serverHapi` 之預設、回覆時限與 CORS 之內外判斷、自建伺服器之 `port`、`@hapi/inert` 之註冊、啟動與等候啟動)於測試輔助 `rawHttp` 改為一次寫出後重跑,皆由「自行起服務(真實執行)」案判殺。其後之改動(`debug: false`、文件資料夾之絕對路徑、`routes` 元素之檢查、非 `Error` 之拒絕)另做 22 項,皆被殺,其中 1 項為補案後被殺;`props` 之先讀與是否為 `Error` 之判定改寫後再做 9 項,皆被殺。
  - eslint 0 錯誤,JSDoc 無 ERROR。README〈用法〉範例以 `src/` 實跑,輸出與其註解相符。
- `toolg/gDistRollup.mjs` 之外部模組清單:`fs`、`path`、`crypto`、`http`、`@hapi/hapi`、`@hapi/inert`(以原設定打包至暫存夾,載入後掛路由、驗證、失敗回覆皆正常;`dist/` 由發布時重編)。
