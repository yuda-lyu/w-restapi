# 規則帳本

本檔為套件設計與開發階段之規則帳本(藍圖),為要求程式碼須長成什麼樣,或由規格產出之測試(項目/說明/流程)有哪些,包含軸、單一擁有者、已知限制、破壞性變更紀錄,以及對應是哪些測試檔案或指令等,由agent自行編列、擴充與維護.當前已做到哪些記於`sgud/state/state.md`.過長時依類型拆為`rulebook_<類型>.md`,本檔只留索引.

盤點指令於 Git Bash 在套件根執行(`git grep` 搜工作樹內已追蹤之檔);寫入或改計數時須實跑並核對命中數.

## R1 呼叫使用端 `proc` 之結果不得丟棄(`src/routesToAPI.mjs`)

- **規則**:所有呼叫 `proc` 之站點一律經 `callProc(proc, arg)`:`proc` 之回傳值一律經 `Promise.resolve(r).then(undefined, onReject)`(語意同 `await`:thenable 被同化,讀取或呼叫 `then` 拋錯、原生 Promise 之 `constructor` 存取器拋錯皆視為拒絕;非 thenable 之回傳值無作用,不另做 thenable 預檢),拒絕時以原錯誤 `pm.reject`;同步拋錯照舊(由 hapi 回 500);Promise 正常完成而未呼叫 `pm` 者不代為結束;`pm` 已完成後才拒絕者不改變回應、不成為未處理之拒絕,原因經 `maskDiagErr`/`maskDiagText` 遮罩後以 `console.error` 印一行(`[w-restapi] proc rejected after pm was settled: <文字>`,文字上限 300 字、單行;`maskDiagErr` 與 `maskDiagText` 皆永不拋錯,故 `diagText` 不另包 try/catch)。
- **盤點**:
  - `git grep -nE "\bproc\(" -- src/routesToAPI.mjs`:應只有 `callProc` 內之 `let r = proc(arg)`(1 處,另有 1 行註解);
  - `git grep -c "callProc(proc, {" -- src/routesToAPI.mjs`:應為 5(五個呼叫站點,涵蓋七條路由)。
- **站點判準**:5 處已套;無刻意不套。
- **測試**:`test/api-routesToAPI.test.mjs`「P1」群組(七條路由逐一、原錯誤、遲到拒絕、thenable、函數型 thenable、`then` 讀取拋錯、`constructor` 存取器拋錯、同步回傳非 thenable 之各值、`pm` 已完成/已拒絕、stderr 該行之內容與 300 字上限、非 Error 原因、五站點一致);`test/api-WRestapi.test.mjs`「P1」群組(經 `WRestapi` 掛載)。

## R2 Swagger 以物件組出,不以字串樣板加 `JSON5.parse`(`src/routesToSwagger.mjs`)

- **規則**:Swagger 物件由建構函數直接組出,表名、欄名、說明、type、token、host、apiParent 皆作為值放入,不經任何字串解析;`body` 參數之 `properties` 為 `JSON.parse(JSON.stringify(props))` 之獨立副本(每個槽位一份);非字串之 `host`/`apiParent`/`token` 取預設;不含特殊字元之輸入,輸出須與改版前逐鍵逐值且鍵順序相同。`package.json` 不再有 `json5`。
- **盤點**:
  - `git grep -nE "^[^/*]*\b(json5|JSON5)\b" -- src package.json`:應 0 命中;
  - `git grep -nE "JSON\.parse|replace\(" -- src/routesToSwagger.mjs`:應只有 `bodyParam` 內 1 處 `JSON.parse`(`replace(` 0 處)。
- **差異驗證**:`test/tools/golden-swagger.json` 為改版前之 `routesToSwagger` 對 `test/tools/swagger-cases.mjs` 14 組輸入之輸出(壓縮 JSON);`test/unit-routesToSwagger.test.mjs` 逐案以 `deepStrictEqual` 加 `JSON.stringify` 比對,並檢查黃金檔涵蓋案例全集。
- **測試**:`test/unit-routesToSwagger.test.mjs`(現行正確行為群組、P2 特殊字元群組、非字串之 host/apiParent/token 群組)。

## R3 `WRestapi` 之選項只讀一次、不寫回(`src/WRestapi.mjs`)

- **規則**:以 `getOptReader` 一次讀入全部選項(每個鍵只讀一次),不寫回呼叫端之 `opt`(含排序後之 `routes`);`port` 用 `rd.int('port', 8080, { use: 'port' })`(數字字串轉為數值,無效用 8080);`routes` 非陣列為 `[]`;`proc` 須為函數、`apiParent` 須為非空字串、`token` 須為字串,否則視為未給;`serverHapi` 為嚴格鍵,給了而缺 `route` 或 `ext` 函數即同步拋錯(視為未給會靜默另起一個對外服務;`ext` 為 R5 所需);`opt` 為 `undefined`/`null` 時全取預設;非一般物件之 `opt` 於 `serverHapi`(首個嚴格鍵)拋 `invalid opt: must be a readable object`。
- **盤點**:
  - `git grep -nE "^[^*/]*\bopt(\.[A-Za-z]+|\[[^]]+\])\s*=[^=]" -- src/WRestapi.mjs`:應 0 命中(不對 `opt` 指派);
  - `git grep -c "getOptReader(" -- src/WRestapi.mjs`:應為 1。
- **`opt.debug` 為 `true` 時**(`getOptReader` 之診斷輸出,出口為 `opt.funLog` 或 `console.warn`):有效選項不警告;無效值各輸出一則固定詞彙之警告 `[w-restapi WRestapi] invalid opt.<鍵>: must be <型別描述>, using default <預設描述>`,不含輸入值;各鍵之型別描述與預設描述為程式常數,改動時同步改測試之期望字串。
- **測試**:`test/api-WRestapi.test.mjs`「P3」群組(不寫回、凍結之 `opt`、每鍵只讀一次且 `debug` 最後讀、`serverHapi` 為函數型物件、`opt.debug` 警告、port 各形態、routes 非陣列、非一般物件之 `opt`、各鍵無效值)。標有`[改前即綠]`者對改前 `src/` 即綠(釘住既有正確行為),其餘對改前轉紅。

## R4 `docFolder` 與 `routes` 元素為嚴格鍵,同步拋錯先於任何副作用(`src/WRestapi.mjs`)

- **規則**:此二者不依「無效視為未給」(違反即靜默寫到非預期處或產生怪路由):
  - `docFolder` 未給(`undefined`/`null`)取 `'swdoc'`;給了須為相對於工作目錄之路徑(非空白、非絕對、無 `..` 段、無 NUL),否則拋 `invalid opt.docFolder: must be a relative folder path without '..'`;
  - `routes` 之元素須為物件且 `apiName` 為非空字串,否則拋 `invalid opt.routes[<i>]: must be an object` 或 `invalid opt.routes[<i>].apiName: must be a non-empty string`。
  - 訊息為固定詞彙,不回顯輸入值;拋錯時不起服務、不寫 `swagger.json`、不呼叫 `serverHapi.route`。
- **盤點**:
  - `git grep -nE "^[^*/]*relative folder path without" -- src/WRestapi.mjs`:應 1 命中(`rd.strict` 之說明字串,前綴 `invalid opt.docFolder:` 由 wsemi 加);
  - `git grep -cE "^[^*/]*invalid opt\.routes" -- src/WRestapi.mjs`:應為 2(兩種元素訊息);改訊息時同步改 README 與 JSDoc。
- **測試**:`test/api-WRestapi.test.mjs`「P3」群組之 docFolder 與 routes 元素各案(含不回顯輸入值、無副作用)。

## R5 請求目標不含路徑者回 400(`src/WRestapi.mjs`)

- **規則**:以 `onRequest` 擴充 `extNoPath` 判定 `req.path` 是否為非空字串(wsemi `isestr`),不是即回 400 並 `takeover()`,不查路由、不呼叫 `proc`;本體固定為 `{ statusCode: 400, error: 'Bad Request', message: 'Bad Request' }`(同 hapi 對請求格式錯誤之形狀),不回顯輸入。其餘請求一律放行,不改變其處置:不以「是否以 `/` 起首」判定(無法解析之請求目標,其 `path` 為原文,由 hapi 回其自己之 400)。
- **站點**:掛路由之伺服器共 2 處,皆已套,各註冊一次且先於掛路由:自行起服務者於 `startServer` 內;外部 `serverHapi` 於其 `route` 之前(只處置不含路徑者,不得影響宿主之其他路由)。`routesToAPI` 只產生路由陣列、不碰伺服器,刻意不套。
- **盤點**:
  - `git grep -nE "^[^*/]*\.(ext|route)\(" -- src`:應 4 命中(`server.ext`、`server.route`、`serverHapi.ext`、`serverHapi.route` 各 1,`ext` 皆在同一伺服器之 `route` 之前);
  - `git grep -c "isestr(req.path)" -- src/WRestapi.mjs`:應為 1。
- **測試**:`test/api-WRestapi.test.mjs`「R5」群組:以獨立行程(`test/tools/srvChild.mjs`)起真實監聽之伺服器,以原始連線送出;兩種建立方式 × 有無 `token` × 五種方法 × 有無查詢字串各得 400 且其後之正常請求照常受理,另驗帶 `Origin`、預檢標頭與本體者,以及含路徑者之放行(含宿主自己之路由)、註冊次數與先後。

## 破壞性變更紀錄

- 晚於 1.0.102 之版本:`opt` 不再被寫回;`docFolder` 為空字串、非字串、絕對或含 `..` 時改為拋錯(先前空字串退回 `swdoc`,含 `..` 可用);`routes` 之元素 `apiName` 非非空字串改為拋錯(先前產生 `/api/undefined` 等路由或拋 `TypeError`);`port` 為無效值時用 8080 而非交給 hapi 後崩潰;`json5` 不再是相依。細節見 `README.md`〈選項處理與改版須知〉。
- 晚於 1.0.103 之版本:`serverHapi` 須另有 `ext` 函數,缺者拋錯;請求目標不含路徑者一律回 400。
