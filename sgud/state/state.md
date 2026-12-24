# 狀態(現況)

本檔只記當前已開發功能之現況;藍圖見 `sgud/rule/rulebook.md`,過程與教訓見 `sgud/exp/experience.md`.版本以 `package.json` 為準(本檔所述行為為晚於 1.0.103 之版本).

## 功能與現況

| 功能 | 檔 | 現況 | 規則帳本 | 測試檔 |
| --- | --- | --- | --- | --- |
| `WRestapi(opt)` 選項處理與起服務 | `src/WRestapi.mjs` | 已做:以 `getOptReader` 一次讀入全部選項、不寫回 `opt`;`port` 以 `rd.int` 轉為數值(1~65535,無效用 8080);`docFolder` 給了而無效即同步拋錯;`routes` 非陣列為 `[]`,元素須為物件且 `apiName` 為非空字串(否則同步拋錯,訊息不含輸入值);`serverHapi` 給了而缺 `route` 或 `ext` 函數即同步拋錯;`proc`/`apiParent`/`token` 無效視為未給 | R3、R4 | `test/api-WRestapi.test.mjs` |
| 請求目標不含路徑者回 400 | `src/WRestapi.mjs` | 已做:自行起服務與外部 `serverHapi` 皆註冊 `onRequest` 擴充 `extNoPath`,本體為固定之 `{ statusCode: 400, error: 'Bad Request', message: 'Bad Request' }`,其餘請求一律放行 | R5 | `test/api-WRestapi.test.mjs` |
| `routesToAPI(routes, apiParent, proc)` | `src/routesToAPI.mjs` | 已做:五處呼叫 `proc` 共用 `callProc`,proc 為 async 而拒絕(或回傳 thenable 而拒絕)即以原錯誤 `pm.reject`;`pm` 已完成後才拒絕者不改回應、印一行遮罩後之 stderr;proc 正常完成而未呼叫 `pm` 者不代為結束(契約為呼叫 `pm`) | R1 | `test/api-routesToAPI.test.mjs` |
| `routesToSwagger(host, apiParent, routes, token)` | `src/routesToSwagger.mjs` | 已做:以物件建構器直接組出 Swagger 2.0 物件,不用字串樣板與 `JSON5`;特殊字元輸入輸出原字串;非字串之 `host`/`apiParent`/`token` 取預設;不含特殊字元之輸入,與改版前之輸出逐鍵逐值且鍵順序相同 | R2 | `test/unit-routesToSwagger.test.mjs`、`test/tools/golden-swagger.json` |
| 測試輔助 | `test/tools/helper.mjs`、`test/tools/srvChild.mjs`、`test/tools/swagger-cases.mjs` | 已做:獨立行程之真實伺服器與原始連線之請求;暫存夾與 cwd 切換、含 Inert 之 hapi 伺服器、`Hapi.server` 替身、console 與未處理拒絕之擷取;14 組不含特殊字元之差異案 | R2、R4、R5 | 同上三檔 |

## 保留不變之行為(有釘住案)

- 路由清單(方法、路徑、順序)、傳給 `proc` 之物件之鍵與順序、成功回應內容、CORS、無 `DELETE all`、起服務失敗之處理(`server.start()` 不 await,失敗為未處理之拒絕)、啟動時印出之兩行網址、`WRestapi` 回傳 `undefined`。
- 不含特殊字元之 Swagger 輸出與改版前逐位元組相同(`test/tools/golden-swagger.json`,由改版前之 `routesToSwagger` 產出,14 組輸入)。
- `routes` 中缺 `props`、或欄位缺 `description`/`type` 者,Swagger 之對應路徑被略過(改版前之 wsemi `replace` 對非字串回空字串所致,為既有行為,以 `incompleteDropped` 案釘住,非刻意設計).

## 已知缺口與待辦

- `README.md` 之 API 表為由 JSDoc 產生之區塊,已手動對齊現行 JSDoc(移除從未實作之 `opt.funcs`、`routesToSwagger` 補 `token`);下次發布前以工具重產即可。
- `routesToAPI` 單獨呼叫時 `apiParent` 未給之預設為空字串(路徑 `//<apiName>`);`WRestapi` 會先把無效值改為 `'api'`。是否應改為 `'api'` 待主控裁示,未改。
- `proc` 回傳之 Promise 若是以未完成之 thenable 去 resolve `pm`,於其落定前拒絕之原因不會被判為「`pm` 已完成」而不印 stderr;此情形罕見,未處理。

## 最近一次驗證

- 請求目標不含路徑者回 400(2026-12-24):`api-WRestapi` 43 案、`api-routesToAPI` 37 案全綠,發布前全套通過;對改前 `src/` 8 紅,13 項手寫變異皆轉紅;其他請求 750 格(兩種建立方式 × 25 種請求目標 × 7 種方法,含帶 `Origin` 與帶本體者)之狀態碼、標頭、本體與改前相同;eslint 0 錯誤。
- rs999(2026-12-22;主控複審後 `serverHapi` 改嚴格,增 1 案):新測試共 108 案全綠(`api-routesToAPI` 37、`api-WRestapi` 34、`unit-routesToSwagger` 37),`npm test` 全綠;eslint 0 錯誤;JSDoc 無 ERROR;`readme-lint --only w-restapi` 通過;`private-guard` CLEAN。
- 改前 `src/` 跑前 99 案為 45 紅、54 綠;其後補之 8 案為變異補案。
- 變異驗證首輪(改動行 419 項):被殺 367、存活 52;補案後 `WRestapi.mjs` 之 29 項重跑,23 項轉被殺、6 項為等價;`routesToAPI.mjs` 於首輪後簡化(移除 thenable 預檢與 `diagText` 之 try/catch),改碼後第二輪 66 項被殺 65、存活 1(等價);`routesToSwagger.mjs` 首輪無存活。
- 首輪另有 13 項(皆在 `routesToSwagger.mjs`)僅因「測試檔收集階段即呼叫被測碼」而被判為被殺(crash-only);改於 `before()` 內建構後重跑,13 項皆以正常之測試案紅燈被殺(crash-only 0)。
- 等價之 7 項皆為「預設值被下游同值之預設吸收」或「同義之呼叫引數」(`serverHapi`、`routes`、`token`、`proc` 之預設,`JSON.stringify` 與 `writeFileSync` 之引數,`maskDiagText` 之 `secrets`)。
- `toolg/gDistRollup.mjs` 之外部模組清單:移除已不使用之 `json5`,增 `path`(主控;已實際建置並載入驗證)。
