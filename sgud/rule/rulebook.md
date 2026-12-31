# 規則帳本

本檔為套件設計與開發階段之規則帳本(藍圖),為要求程式碼須長成什麼樣,或由規格產出之測試(項目/說明/流程)有哪些,包含軸、單一擁有者、已知限制、破壞性變更紀錄,以及對應是哪些測試檔案或指令等,由agent自行編列、擴充與維護.當前已做到哪些記於`sgud/state/state.md`.過長時依類型拆為`rulebook_<類型>.md`,本檔只留索引.

盤點指令於 Git Bash 在套件根執行(`git grep` 只搜已追蹤之檔,新增而未追蹤者加 `--untracked`);寫入或改計數時須實跑並核對命中數.

測試名起首之代號(O1、R4b、G1、F2c、T3、W1、P1 等)為測試案之代號,與本檔之規則條號無關.

## R1 呼叫使用端 `proc` 之結果不得丟棄(`src/routesToAPI.mjs`)

- **規則**:所有呼叫 `proc` 之站點一律經 `callProc(proc, arg)`:`proc` 之回傳值一律經 `Promise.resolve(r).then(undefined, onReject)`(語意同 `await`:thenable 被同化,讀取或呼叫 `then` 拋錯、原生 Promise 之 `constructor` 存取器拋錯皆視為拒絕;非 thenable 之回傳值無作用,不另做 thenable 預檢),拒絕時以原錯誤 `pm.reject`;同步拋錯照舊直接拋出(由關卡回 500);Promise 正常完成而未呼叫 `pm` 者不代為結束,由回覆時限收尾(R8);已呼叫過 `pm.resolve` 或 `pm.reject` 後才拒絕者不改變所給之結果、不成為未處理之拒絕,原因經 `maskDiagErr`/`maskDiagText` 遮罩後以 `console.error` 印一行(`[w-restapi] proc rejected after pm was settled: <文字>`,文字上限 300 字、單行;`maskDiagErr` 與 `maskDiagText` 皆永不拋錯,故 `diagText` 不另包 try/catch);逾時後 `proc` 才完成或拒絕者,同樣不改變已送出之 503。
- **是否已呼叫過之判定**:`callProc` 於呼叫 `proc` 之前包住 `pm.resolve` 與 `pm.reject`,於其被呼叫之當下記下;不由 `pm.then` 得知(晚一步,且以一直未完成之 thenable 去 resolve 者永遠不會得知)。`pm` 另掛空之 `catch`:呼叫 `pm.reject` 後又同步拋錯者,`pm` 不會交給 hapi,沒有它即成為未處理之拒絕。
- **傳給 `proc` 之物件**:鍵依序為 `method`、`apiName`、`propName`、`propValue`、`payload`、`req`、`res`、`pm`、`genFail`;新鍵只加於最後。
- **盤點**:
  - `git grep -nE "\bproc\(" -- src/routesToAPI.mjs`:應只有 `callProc` 內之 `let r = proc(arg)`(1 處,另有 1 行註解);
  - `git grep -c "callProc(proc, {" -- src/routesToAPI.mjs`:應為 1(七種路由共用 `genRoute`);
  - `git grep -nE "^[^*/]*(done = |pm\.catch\()" -- src/routesToAPI.mjs`:應 3 命中(初值、包住之函數內、空之 `catch`)。
- **站點判準**:1 處已套;無刻意不套。
- **測試**:`test/api-routesToAPI.test.mjs`「proc 為 async 而拒絕」群組(七種路由逐一、原錯誤、遲到拒絕、thenable、函數型 thenable、`then` 讀取拋錯、`constructor` 存取器拋錯、同步回傳非 thenable 之各值、`pm` 已完成/已拒絕、已呼叫而尚未完成、已呼叫後於處理回傳值時同步拋錯、已呼叫 `pm.reject` 後同步拋錯、stderr 該行之內容與 300 字上限、非 Error 原因)與「回覆時限」群組(T1、T2、T4);`test/api-WRestapi.test.mjs`「以 WRestapi 掛載之 async proc 拒絕」群組。

## R2 Swagger 以物件組出,不以字串樣板加 `JSON5.parse`(`src/routesToSwagger.mjs`)

- **規則**:Swagger 物件由建構函數直接組出,表名、欄名、說明、type、token、host、apiParent 皆作為值放入,不經任何字串解析;`body` 參數之 `properties` 為 `JSON.parse(JSON.stringify(props))` 之獨立副本(每個槽位一份),沒有欄位者為 `{}`;欄位之 `description` 或 `type` 不是字串者,僅該欄不產生路徑;非字串之 `host`/`apiParent`/`token` 取預設;不含特殊字元之輸入,輸出須與黃金檔逐鍵逐值且鍵順序相同。`package.json` 不再有 `json5`。
- **`useAuth`**(第 5 個參數之選項,恰為 `true` 才生效):最上層加 `securityDefinitions` 與 `security`,且任何操作皆不帶 `security`(操作自帶者優先於最上層,空陣列表示不送憑證);非 `true` 時輸出與黃金檔逐位元組相同。`WRestapi` 於有 `opt.verify` 時給 `true`。
- **盤點**:
  - `git grep -nE "^[^/*]*\b(json5|JSON5)\b" -- src package.json`:應 0 命中;
  - `git grep -nE "JSON\.parse|replace\(" -- src/routesToSwagger.mjs`:應只有 `bodyParam` 內 1 處 `JSON.parse`(`replace(` 0 處);
  - `git grep -nE "^[^*/]*security: \[" -- src/routesToSwagger.mjs`:應 2 命中(`itemsGet` 於 `useAuth` 非 `true` 時之空陣列、`authParts` 之最上層)。
- **差異驗證**:`test/tools/golden-swagger.json` 為改版前之 `routesToSwagger` 對 `test/tools/swagger-cases.mjs` 13 組輸入之輸出(壓縮 JSON);`test/unit-routesToSwagger.test.mjs` 逐案以 `deepStrictEqual` 加 `JSON.stringify` 比對,並檢查黃金檔涵蓋案例全集。
- **測試**:`test/unit-routesToSwagger.test.mjs`(現行正確行為群組、W1 與 W2、特殊字元群組、非字串之 host/apiParent/token 群組);`test/api-WRestapi.test.mjs` W3。

## R3 `WRestapi` 之選項只讀一次、不寫回(`src/WRestapi.mjs`)

- **規則**:以 `getOptReader` 一次讀入全部選項(`KEYS` 為全部業務鍵,同時給 `keys` 與 `known`:每個鍵只讀一次,`opt.debug` 時提示拼錯之鍵),不寫回呼叫端之 `opt`(含排序後之 `routes`)。新增選項時先加入 `KEYS`。各鍵:

  | 鍵 | 未給 | 給了而無效 |
  | --- | --- | --- |
  | `serverHapi` | 自行起服務 | 拒 `invalid opt.serverHapi: must be a hapi server`(視為未給會靜默另起一個對外服務);須有 `route`、`ext`、`table` 三函數,其餘條件由 `gate.attach` 檢查 |
  | `docFolder` | `'swdoc'` | 拒(R4) |
  | `verify` | 不驗證並提示 | 拒 `invalid opt.verify: must be a function`(不得當成沒有驗證) |
  | `proc` | 拒 `invalid opt.proc: must be a function` | 同左 |
  | `port` | 8080 | 8080(`rd.int` 之 `use: 'port'`,數字字串轉為數值) |
  | `routes` | `[]` | 拒 `invalid opt.routes: must be an array`(視為未給會使 API 路由全部消失而服務照常啟動);元素、`apiName` 與 `props` 不合者亦拒(R13) |
  | `apiParent`、`token` | `'api'`、`''` | 同左 |
  | `checkTimeoutMs` | 10000 | 10000(可用者為 1 至 2147483647 之整數,含數字字串;`replyTimeoutMs` 同此範圍) |
  | `replyTimeoutMs` | 外部伺服器之 `settings.routes.timeout.server` 為 1 至 2147483647 之整數者取其值,其餘 60000(hapi 亦收更大之值,該值使計時器立即到期) | 同左 |
  | `logDetail`、`funLog` | `false`、寫主控台 | 同左 |

  嚴格鍵依序為 `serverHapi`、`docFolder`、`verify`、`proc`,其後才檢查 `routes`。函數一律以 `isCallbackFun` 判定(拒 async generator 函數),只有 `funLog` 用 `isfun`。`opt` 為 `undefined`/`null` 時以 `proc` 未給拒絕;非一般物件之 `opt` 於 `serverHapi`(首個嚴格鍵)拒 `invalid opt: must be a readable object`。
- **盤點**:
  - `git grep -nE "^[^*/]*\bopt(\.[A-Za-z]+|\[[^]]+\])\s*=[^=]" -- src`:應 0 命中(不對 `opt` 指派);
  - `git grep -cE "^[^*/]*getOptReader\(" -- src`:`WRestapi.mjs` 為 1,`routesToAPI.mjs`、`routesToSwagger.mjs` 各為 2(讀 `opt` 與讀 `routes`);讀 `opt` 者皆同時給 `keys` 與 `known`,使 `debug` 最後讀:`git grep -cE "keys: KEYS, known: KEYS" -- src` 三檔各為 1;
  - `git grep -nE "^[^*/]*rd\.strict\(" -- src/WRestapi.mjs`:應 4 命中(四個嚴格鍵,依上列次序)。
- **`opt.debug` 為 `true` 時**(`getOptReader` 之診斷輸出,出口為 `opt.funLog` 或 `console.warn`):有效選項不警告;無效值各輸出一則固定詞彙之警告 `[w-restapi WRestapi] invalid opt.<鍵>: must be <型別描述>, using default <預設描述>`,不含輸入值;拼錯之鍵為 `invalid opt.<鍵>: unknown option, ignored`;各鍵之型別描述與預設描述為程式常數,改動時同步改測試之期望字串。`routesToAPI`、`routesToSwagger` 之 `opt` 亦經 `getOptReader`,支援 `debug` 與 `funLog`。
- **測試**:`test/api-WRestapi.test.mjs`「選項: 讀取與預設」「選項: 給了而無效即拒絕」「回覆時限」群組;`test/api-routesToAPI.test.mjs` 與 `test/unit-routesToSwagger.test.mjs` 之 `opt.debug` 案。

## R4 `docFolder` 為嚴格鍵,先於任何副作用拒絕;`swagger.json` 最後才寫(`src/WRestapi.mjs`)

- **規則**:不依「無效視為未給」(違反即靜默寫到非預期處):
  - `docFolder` 未給(`undefined`/`null`)取 `'swdoc'`;給了須以 `/` 分段,每段皆合於 wsemi `chkPath` 之 `segment` 規則(為單一資料夾名,不為 `.`、`..`,不含反斜線、磁碟機代號、控制字元與 `<>:"|?*`、尾端之點或半形空白,非 Windows 保留名)與 `nonBlank` 規則(不可整段皆為空白字元,含全形空白、不換行空白、U+FEFF),否則拒 `invalid opt.docFolder: must be a relative folder path separated by '/', each part a folder name other than '.' and '..'`;不用 `rd.strictPath`(其 `segment` 把整串當一段,會拒 `'web/doc'`);
  - 訊息為固定詞彙,不回顯輸入值;拒絕時不起服務、不寫 `swagger.json`、不掛路由。
- **網址用編碼後之寫法**:hapi 之路由路徑只收部分字元,故文件路由與印出之網址皆用 `urlDoc`(`encodeURI` 後再編碼 `?` 與 `#`);`docFolder` 原字串只用於解出 `dirDoc`。以原字串作路由者,含空白、中文、`#` 等之名稱會啟動失敗,含 `{名稱}` 者會被當成路徑參數。
- **寫檔與文件頁為同一資料夾**:兩者共用 `dirDoc`(`docFolder` 於檢測當下解出之絕對路徑),不受外部伺服器之 `routes.files.relativeTo` 與其後變更工作目錄影響。
- **次序**:檢測選項 → 組出 Swagger 文字 → `gate.attach` → 掛全部路由 → 自建者啟動 → 寫 `swagger.json` → 自建者印網址。掛路由失敗或啟動失敗(如埠被占用)者不更動原有之檔。
- **自建者啟動後任一步失敗**(寫檔、`console.log` 拋錯):先以 `await server.stop({ timeout: 0 })` 停掉,等它完成後才以原錯誤拒絕,使呼叫端收到錯誤時埠已釋放;不留下呼叫端拿不到之服務,亦不等候尚未完成之請求。外部伺服器寫檔失敗時已有全部路由(hapi 沒有移除路由之方法,JSDoc 與 README 寫明換一個新建之伺服器再試)。
- **寫檔用 wsemi `fsWriteTextAtomic`**(同資料夾之暫存檔改名就位,失敗時原有之檔不變、不留暫存檔):須給 `createParent: false`,否則資料夾不存在時會自動建立而不拒絕;它不拋錯,須檢查所回之 `error`。
- **盤點**:
  - `git grep -nE "^[^*]*relative folder path separated" -- src/WRestapi.mjs`:應 1 命中(`rd.strict` 之說明字串,前綴 `invalid opt.docFolder:` 由 wsemi 加);
  - `git grep -nE "^[^*/]*dirDoc" -- src/WRestapi.mjs`:應 3 命中(解出、文件路由、寫檔);
  - `git grep -nE "^ +[^*/ ].*urlDoc" -- src/WRestapi.mjs`:應 3 命中(解出、文件路由、印出之網址);
  - `git grep -nE "^[^*/]*(writeFile|createWriteStream|fsWriteText)" -- src`:應 2 命中,皆為 `fsWriteTextAtomic`(匯入、`writeSwagger` 內);
  - `git grep -nE "^[^*/]*(writeSwagger\(|gate\.(attach|route)\(|server\.(start|stop)\()" -- src/WRestapi.mjs`:應 6 命中,依序為 `gate.attach`、`gate.route`、`writeSwagger`(外部)、`server.start`、`writeSwagger`(自建)、`server.stop`。
- **測試**:`test/api-WRestapi.test.mjs` O7、O8(無效、不誤拒、須編碼之字元三類)、「docFolder 之寫檔與文件頁為同一資料夾」案;`test/api-WRestapi-start.test.mjs` R2、R4、R4b、R4c、R5(啟動後才失敗)、R6(寫檔失敗時原有之檔不變)。

## R5 請求目標不含路徑、`Host` 與未知路徑由關卡處置,本套件不自寫擴充(`src/WRestapi.mjs`)

- **規則**:請求目標不含路徑者回 400(不查路由、不呼叫 `proc`),`Host` 重複或與請求行之主機不同者回 403,自建時之未知路徑回 404,皆由 `gate.attach` 所加之檢查回覆;`src/` 內不對伺服器直接呼叫 `ext` 或 `route`。外部伺服器給 `{ external: true }`:只管本套件之路由,其未知路徑、預檢、CORS 與其他路由不變。CORS 只由 `allowedOrigins` 一處決定(自建 `'*'`,外部 `null`)。
- **盤點**:`git grep -nE "^[^*/]*\.(ext|route)\(" -- src`:應 1 命中(`gate.route([`)。
- **測試**:`test/api-WRestapi-nopath.test.mjs`(G9):以獨立行程(`test/tools/srvChild.mjs`)起真實監聽之伺服器,以原始連線送出;兩種建立方式 × 有無 `token` × 五種方法 × 有無查詢字串,另驗帶 `Origin`、預檢標頭與本體者、含路徑者之放行、完整網址與 `Host` 之各種組合;`test/api-WRestapi-gate.test.mjs` G6、G7、G8、G12。

## R6 全部路由經 `gate.route` 註冊並宣告誰能使用

- **規則**:文件路由宣告 `gate: 'public'`,API 路由一律 `gate: 'login'`(由 `routesToAPI` 之 `genRoute` 單點產生)。`routesToAPI` 之回傳含 hapi 不認得之 `gate`,直接交給 `server.route` 會拋錯,不會成為沒有檢查之路由。未給 `opt.verify` 時以 `usePublic: true` 照舊放行並於啟動時提示;新增路由時同步改權限表(R10)。
- **盤點**:`git grep -nE "^ *gate: '" -- src`:應 2 命中(`src/WRestapi.mjs` 之 `'public'`、`src/routesToAPI.mjs` 之 `'login'`)。
- **測試**:`test/api-WRestapi-gate.test.mjs` G1～G5、G8;`test/api-routesToAPI.test.mjs` P1。

## R7 失敗只由關卡回覆

- **規則**:`src/` 不自行組成任何失敗之狀態碼、本體或標頭;`proc` 要給請求端看之失敗用 `genFail`(由 `gate.genFail` 傳入)。例外文字不送給請求端;伺服器端之紀錄由關卡輸出(`opt.funLog`、`opt.logDetail`)。本套件自己之輸出唯一例外為 R1 之遲到拒絕那一行 stderr(回覆已送出,不經關卡)。
- **形狀不同之兩種回覆**(hapi 於關卡之後產生,為固定文字 `{ statusCode, error, message }`,不含例外文字,刻意不改寫;README 與 JSDoc 須列為例外):`GET` 路由之範圍請求不合所得之 416(不列入紀錄);`proc` 所給標頭、cookie 不合法,或狀態碼為小於 100 或大於 999 之整數所得之 500(紀錄之 `kind` 為 `sendFailed`)。狀態碼不是整數者於 `proc` 內當下即拋錯,由關卡回 `{ err, code }`,`code` 為 `handlerError`。
- **`genFail` 與 `pm.resolve` 之界線**(由 w-serv-gate 判定,本套件不另檢查;README 與 JSDoc 須載明):`status` 不是 400 至 599 之整數、`msg` 不是非空字串、`kind` 不合者,於 `proc` 內當下拋錯,回 500 而 `code` 為 `handlerError`;`data` 為空物件或無法轉為 JSON 者不送出,後者另記一筆 `reasonCode` 為 `dataNotSerializable` 之紀錄;`pm.resolve(undefined)`(含 `pm.resolve()`)回 500 而 `code` 為 `handlerError`,不是 `badResponse`,不需內容者用 `pm.resolve(null)`(204)。
- **`opt.funLog` 之引數個數**:有例外之失敗為三個,沒有例外者(如沒有通過 `opt.verify`)只有兩個;公開說明不得寫成必有第三個引數。
- **自建之伺服器給 `debug: false`**:hapi 預設之除錯輸出會把例外之訊息與堆疊印到主控台,而伺服器端之紀錄只由關卡輸出。外部伺服器之 `debug` 不更動,README 寫明。
- **盤點**:
  - `git grep -nE "^[^*/]*(takeover|statusCode|[Bb]oom|\.code\()" -- src`:應 0 命中;
  - `git grep -nE "Hapi\.server\(" -- src`:應 1 命中,且含 `debug: false`。
- **測試**:`test/api-routesToAPI.test.mjs`「失敗由關卡回覆」群組(F1、F3～F7、F9;`status`、`msg` 之上下限與 `data` 不送出者為 F3,`pm.resolve()` 為 F5);`test/api-WRestapi-gate.test.mjs`「funLog 所得之引數」案、F2、F2b、F2c、F3(`WRestapi` 交給 `proc` 之 `genFail`,兩種掛載方式)、F8、F10、G10、G11、logDetail 案、「proc 回覆不合法之 cookie 名稱」案。

## R8 API 路由皆有回覆時限

- **規則**:`routesToAPI` 之每一條路由皆設 `options.timeout.server`(由 `genRoute` 單點給定);值為 `opt.replyTimeoutMs`,外部伺服器已設有 `routes.timeout.server` 而未給本選項者沿用該值(R3);文件路由不設。時限不提供「不限」。`routesToAPI` 單獨使用時不讀伺服器之值,預設 60000。
- **盤點**:`git grep -nE "^[^*/]*timeout: \{" -- src`:應 1 命中(`genRoute`)。
- **測試**:`test/api-WRestapi.test.mjs` O4、O4b;`test/api-routesToAPI.test.mjs` P1、T1、T2、T4 與 `replyTimeoutMs` 案;`test/api-WRestapi-gate.test.mjs` T3。

## R9 單一失敗通道:只以回傳之 Promise 拒絕,值一律為 `Error`

- **規則**:`WRestapi(opt)` 不同步拋錯;全部失敗(選項無效、關卡拒絕、掛路由、寫檔、啟動)皆由回傳之 Promise 拒絕,拒絕值為 `Error`;使用端物件之存取器拋出不是 `Error` 之值者,改以固定訊息 `WRestapi is not started: the thrown value is not an Error` 拒絕,不含該值。作法為主體全在 `async function core` 內,`WRestapi` 只回傳 `core(opt)` 並於其 `catch` 轉換非 `Error` 之值(維持一般函數,`new WRestapi(opt)` 得到同一種 Promise)。是否為 `Error` 以 `isErr` 加內部標籤為 `[object Error]` 判定:`isErr` 對具字串 `name` 與 `message` 之類別實例亦回 `true`,只用它會把該值原樣交出;內部標籤不同之錯誤(`DOMException`、自訂 `Symbol.toStringTag` 之子類別)亦換成固定訊息。外部伺服器之流程全程沒有 `await`,於回傳前即已掛完路由。resolve 值恰為 `{ server, gate: { route, table } }`,啟動完成後才 resolve、才印網址。
- **盤點**:
  - `git grep -nE "^[^*/]*\bawait\b" -- src/WRestapi.mjs`:應 3 命中(`server.register`、`server.start`、`server.stop`),皆在自行起服務之分支內;
  - `git grep -nE "return core\(opt\)" -- src/WRestapi.mjs`:應 1 命中。
- **測試**:`test/api-WRestapi.test.mjs` O7、「serverHapi 之存取器拋出不是 Error 之值」「…拋出具字串 name 與 message 之類別實例、已撤銷之 Proxy」二案與「掛載與文件」首案;`test/api-WRestapi-start.test.mjs` R1～R3。

## R10 以實際路由對照權限表

- **規則**:測試內寫死一份權限表(方法、路徑、宣告),與 `gate.table()` 及伺服器實際之路由逐條相符;表列 `'login'` 者逐條以沒有權杖之請求呼叫,皆 401 且 `proc` 0 次。新增、改名或移除路由時,此測試須先轉紅,再改權限表。
- **測試**:`test/api-WRestapi-gate.test.mjs` G1(自行起服務、外部伺服器各一)。

## R11 hapi 之原訊息與啟動失敗之原錯誤原樣交給呼叫端

- **規則**:表名重複、路徑含 hapi 不收之字元、沒有註冊 `@hapi/inert`、埠被占用(`EADDRINUSE`)等,不改寫訊息也不包裝;寫檔失敗者為 wsemi 所回之 `Error`(訊息為固定文字而帶 `code`,如 `docFolder` 之資料夾不存在為 `ENOENT`),原樣交出。使用端以 `code` 判斷。此類錯誤只交給啟動程式之呼叫端,不送給請求端。
- **盤點**:`git grep -nE "^[^*/]*(\bcatch\b|\.catch\()" -- src/WRestapi.mjs`:應 2 命中,依序為自建者啟動後失敗時停掉服務(R4)、`WRestapi` 轉換非 `Error` 之值(R9)。前者停掉後拋出同一錯誤,後者對原本即為 `Error` 者原樣交出;hapi 與檔案系統之呼叫不得另加攔截或改寫。
- **測試**:`test/api-WRestapi-start.test.mjs` R2、R4、R4b、R4c、R5;`test/api-WRestapi.test.mjs`「表名含特殊字元」群組。

## R12 測試只連、只聽本機,只寫入暫存夾

- **規則**:`test/tools/guard.mjs` 於匯入 `test/tools/helper.mjs` 時生效:連線與監聽只准本機迴路位址,`fs.writeFileSync` 只准落在 `test/_tmp`;違反者該次呼叫即失敗並記錄。每個 API 測試檔之 `describe` 內呼叫 `watch()`,逐案斷言沒有被攔下者、沒有未處理之拒絕。自行起服務之案以 `captureHapiServer` 使其只聽本機。
- **盤點**:`git grep --untracked -c "watch()" -- "test/*.test.mjs"`:五個 `api-` 檔各應至少 1。
- **測試**:`test/api-WRestapi-start.test.mjs`「測試之守門」群組。

## R13 `routes` 只由 `readRoutes` 讀入(`src/util/readRoutes.mjs`)

- **規則**:`WRestapi`、`routesToAPI`、`routesToSwagger` 之 `routes` 一律經 `readRoutes(rd)` 於呼叫當下讀完,轉為自有之 `[{ apiName, props }]`,其後不再讀呼叫端之物件(含處理請求時);三者之檢查與訊息因此相同。`rd` 為 `getOptReader` 之回傳,位置參數者以 `getOptReader(tag, { routes })` 包成同一形式。
  - 未給(`undefined`、`null`)為 `[]`;給了而不是陣列者拒 `invalid opt.routes: must be an array`。此為無效視為未給之例外:視為 `[]` 會使 API 路由全部消失而服務照常啟動;
  - 元素須為物件 `invalid opt.routes[<i>]: must be an object`(陣列之空洞讀為 `undefined`,亦不合);`apiName` 須為非空字串 `invalid opt.routes[<i>].apiName: must be a non-empty string`;`props` 須為物件且各欄之定義皆為物件、可轉為 JSON `invalid opt.routes[<i>].props: must be an object of objects serializable to JSON`;
  - `props` 以 `JSON.parse(JSON.stringify(props))` 之結果為準,使 API 路由之欄位與 Swagger 所列者必然相同;結果不是由物件組成之物件者(`toJSON` 回傳其他值、`Date` 等)以 `props` 之訊息拒。有 `toJSON` 函數者只看其結果,不看原物件之各鍵(2026-12-29):`toJSON` 可為自有鍵,亦可用來排除不是欄位之鍵;沒有者須先判原物件,因值為 `undefined`、函數之欄位於 JSON 表示中消失。未給、`null`、`{}` 三者結果相同;
  - 欄位名在 `Object.prototype` 上者(`constructor`、`toString`、`__proto__` 等)以 `props` 之訊息拒:hapi 以一般物件收集路徑參數,取不到這些名稱之值;
  - 讀取即拋錯者(存取器、已撤銷之 Proxy、循環參照等)視為不合,同一訊息,不轉出所拋之值;訊息不回顯輸入值與欄位名;
  - 物件以 `isObj` 判定(非 `null`、非陣列、非函數),不依內部標籤,故類別實例與模組命名空間可用。
- **`proc` 之檢查**:`routesToAPI` 之 `proc` 未給取空函數,給了而不是函數者拒 `invalid proc: must be a function`(以 `isCallbackFun` 判定,同 `WRestapi` 之 `opt.proc`)。
- **檔之位置**:內部檔放 `src/util/`,打包工具只取 `src/` 第 1 層為進入點,放第 1 層會多產一個 `dist` 檔;檔內不寫 JSDoc 區塊,不進 API 表。
- **盤點**:
  - `git grep --untracked -nE "^[^*/]*\breadRoutes\(" -- src`:應 4 命中(定義 1、三個公開函數各 1);
  - `git grep --untracked -cE "invalid opt\.routes" -- src/util/readRoutes.mjs`:應為 1(單點組出三種訊息);改訊息時同步改 README 與 JSDoc;
  - `git grep --untracked -nE "^[^*/]*\broutes\b" -- src`:逐一確認除交給 `readRoutes` 者外,皆為其結果。
- **測試**:`test/api-WRestapi.test.mjs` O9、「routes 於呼叫當下讀完」「props 以其 JSON 表示為準」「props 之 toJSON 於原型…」(物件本身不是欄位物件者,只依 `toJSON` 之結果接受或拒絕)「props 未給、null、空物件」「欄位名…」與 routes 元素各案;`test/api-routesToAPI.test.mjs`、`test/unit-routesToSwagger.test.mjs` 之 routes 與 proc 檢查案。

## 打包

- `toolg/gDistRollup.mjs` 之 `external` 與 `globals` 須含 w-serv-gate 所用之 Node 內建模組 `crypto`、`http`:`git grep -nE "'(crypto|http)'" -- toolg/gDistRollup.mjs` 應 4 命中(兩處各 2)。w-serv-gate 與 wsemi 皆打包進 `dist`。

## 破壞性變更紀錄

- 晚於 1.0.102 之版本:`opt` 不再被寫回;`docFolder` 為空字串、非字串、絕對或含 `..` 時改為拋錯(先前空字串退回 `swdoc`,含 `..` 可用);`routes` 之元素 `apiName` 非非空字串改為拋錯(先前產生 `/api/undefined` 等路由或拋 `TypeError`);`port` 為無效值時用 8080 而非交給 hapi 後崩潰;`json5` 不再是相依。
- 晚於 1.0.103 之版本:`serverHapi` 須另有 `ext` 函數,缺者拋錯;請求目標不含路徑者一律回 400。
- 晚於 1.0.104 之版本:`WRestapi` 改為回傳 Promise,全部失敗皆由它拒絕;`proc` 為必要選項;失敗之本文改為 `{ err, code }`;API 路由有回覆時限;先掛路由後寫 `swagger.json`;`docFolder` 逐段檢測(各段為 Windows 保留名或尾端為點者,由可用改為拒絕;含 `.` 段者先前可啟動而文件頁為 404,亦改為拒絕);外部伺服器設有 `routes.files.relativeTo` 者,文件頁改由呼叫當下工作目錄下之 `docFolder` 提供;`routes` 元素之 `props` 或其欄位定義不是物件者改為拒絕;`routesToAPI` 之回傳須以 `gate.route` 註冊,`apiParent` 預設改為 `'api'`。全表見 `README.md`〈Breaking changes〉。
- 晚於 1.0.107 之版本:`routes` 給了而不是陣列者改為拒絕;`routesToAPI`、`routesToSwagger` 對 `routes` 之檢查與 `WRestapi` 相同,`routesToAPI` 之 `proc` 給了而不是函數者拋錯;沒有欄位之表一律列於 Swagger;`props` 以其 JSON 表示為準;欄位名在 `Object.prototype` 上者拒絕;自行起服務者啟動後才寫 `swagger.json`,其後失敗即停掉;`swagger.json` 以暫存檔就位;`docFolder` 含網址須編碼之字元者可用,網址為編碼後之寫法。全表見 `README.md`〈Breaking changes〉。
