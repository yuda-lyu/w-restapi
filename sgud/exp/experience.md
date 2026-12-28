# 累積經驗

本檔為執行工作時特有之累積經驗,留給後續之嘗試、執行與判斷,由agent自行編列、擴充與維護.過長時抽出舊者為`experience_<年月日>.md`,並於本檔註明何時抽出.

## 修 `proc` 懸置、Swagger 特殊字元、選項處理(rs999,2026-12-22)

- **wsemi `replace(c, t, r)` 之 `r` 非字串時,整個結果回空字串**(不拋錯):改版前之 `routesToSwagger` 因此把「`apiName` 非字串之路由」「`props` 為 `undefined` 之路由」「欄位缺 `description` 或 `type` 之欄位」之路徑整批靜默丟掉,非字串之 `token`/`host`/`apiParent` 則使 `JSON5.parse('')` 拋 `SyntaxError`,`null` 之欄位值拋 `TypeError`。改寫時先以改前版對這些輸入錄下行為(`incompleteDropped` 案),再決定哪些保留、哪些改。
- **差異驗證之基準先於改碼取得**:先用改前之 `routesToSwagger` 對 14 組輸入產出黃金檔(壓縮 JSON,鍵順序即內容),改碼後逐位元組比對;黃金檔入版控,日後改 Swagger 任何字樣即轉紅。
- **Hapi 21 會把十進位之 `port` 字串轉成數值**(Joi 轉換),`'18701'` 可用且 `info.port` 為數值;只有非數字字串(如 `'abc'`)會以 `Invalid server options` 使 `server.start()` 之未處理拒絕崩潰。故 `port` 之修正重點是「無效值崩潰」與「型別一致」,不是「字串被當具名管道」。
- **改前版之測試以複本跑**:把改前之 `src/` 與新測試複製到暫存夾,以該夾為工作目錄跑;Node 之解析會往上走到套件之 `node_modules`,不必連結。所有 API 測試於 `test/_tmp/<名>/` 內建 `swdoc/` 並 `chdir` 進去,避免改前版或變異版把 `swagger.json` 寫到版控內之 `swdoc/`。
- **測試用之 `serverHapi` 須先註冊 `@hapi/inert`**,否則文件靜態檔路由丟 `Unknown handler: directory`。
- **驗「自行起服務」之選項時,用真正之伺服器而只把 `start` 換成 `initialize`**(晚於 1.0.104 起;先前以替身物件取代 `Hapi.server` 之作法已不適用:關卡需要 `table` 與啟動事件,替身會被 `gate.attach` 拒絕):`@hapi/hapi` 之 CJS 預設匯出為共用物件,可暫時改寫其 `server` 方法;`test/tools/helper.mjs` 於匯入時先抓住真函數,`stubHapiServer` 回傳真伺服器而不監聽,`captureHapiServer` 則真的監聽,但把 `host` 補為 `127.0.0.1`、`port` 換成 0,再由 `server.info.port` 取實際之埠。
- **`pm` 是否已完成之偵測**:對 `pm` 掛 `.then(mark, mark)` 之旗標;`pm` 若以尚未落定之 thenable resolve,旗標要到其落定才變,此窗口內之 `proc` 拒絕不會被視為「`pm` 已完成」。(晚於 1.0.107 起改為包住 `pm.resolve` 與 `pm.reject`,見〈外審發現之修正〉。)
- **hapi 對 `pm.reject` 之非 Error 原因**(`undefined`、物件)會在 stderr 印 `Cannot throw non-error object` 與 `Debug: internal, implementation, error`,為 hapi 自身之除錯輸出,非本套件之錯。
- **`quiet-run` 之 `--reporter json` 時**會警告「離開碼 0 但未見測試摘要行」,此為預期(摘要在 JSON 檔內),改讀 JSON 之 `stats`。
- **探測舊版 `WRestapi` 時必須先 `chdir` 到暫存夾**:預設 `docFolder` 為 `swdoc`,在套件根跑探測腳本會把版控內之 `swdoc/swagger.json` 覆寫(`routes` 為空時 `paths` 為 `{}`),須以 `git show HEAD:<檔>` 之位元組還原並以 `git hash-object` 回驗。測試輔助與所有 API 測試因此一律於 `test/_tmp/<名>/` 內建 `swdoc/` 並切入。
- **變異驗證首輪存活 52 項之成因**:(1) `getOptReader` 之診斷參數(tag、型別描述、預設描述)只出現在 `opt.debug` 為 `true` 之警告,須以 `funLog` 取警告並逐字斷言,且「有效選項不警告」之案要排在「無效」之前(警告依 tag 與鍵每行程只出一次,先跑無效者會遮住「對有效值亦警告」之變異);(2) `keys` 選項只影響讀取順序(`debug` 排最後),須以存取器記錄讀取順序才殺得到;(3) `diagText` 之各分支須以不同形態之拒絕原因逐一驗輸出行,並以 300 與 301 字之界線驗截斷;(4) 預檢式防禦碼(`isThenable` 預檢、對永不拋錯函式再包 try/catch)產生一批只靠怪異輸入才能區分之存活者,與其補怪案,不如改成與 `await` 同語意之 `Promise.resolve(r).then(undefined, onReject)` 並刪除永不觸發之 catch。
- **crash-only 之成因與解法**:`describe` 本體內直接呼叫被測函式(例如以其結果當後續多案之共用夾具),被測碼一拋錯即於收集階段使整個測試檔載入失敗,變異驗證只記「被殺(crash-only)」而無任何一案為紅;改於 `before()` 內建構,拋錯即記為該群組之失敗案。盤點此類站點:Grep 測試檔中縮排在 `describe(` 本體層、未包於 `it`／`before` 內之被測函式呼叫。
- **等價變異之辨識**:預設值被下游函式之同值預設吸收(`token`、`proc` 傳 `undefined`)、回傳值未被使用(`rd('routes', …)`)、同義引數(`JSON.stringify` 之 `null` 與 `undefined` replacer、`writeFileSync` 之 `'utf8'` 與 `undefined`)、`maskDiagText` 之 `secrets` 未給即 `[]`;皆以可重跑之腳本印 `true` 為證。

## 改用 w-serv-gate(2026-12-25)

- **會使啟動失敗之運算都排在掛路由之前**:hapi 沒有移除路由之方法,外部伺服器一旦掛入即留下。Swagger 文字(`JSON.stringify`)因此於 `gate.attach` 之前組出,寫檔仍在掛路由之後;欄位定義無法轉為 JSON 者即不會留下已掛之路由。
- **`async function` 於第一個 `await` 之前皆同步執行**:外部伺服器之流程沒有 `await`,故呼叫返回時路由已掛完。日後於此流程加入 `await`,會使「不等候即 `server.start()`」之既有寫法漏掉路由,`test/api-WRestapi-start.test.mjs` 之 R3 會轉紅。
- **`stubHapiServer` 與 `captureHapiServer` 之分工**:只看選項與路由者用前者(`initialize`,不開埠);要真的連線、看啟動順序或埠被占用者用後者。`opt.serverHapi` 之案一律用 `newServer()` 所得之真伺服器,路由由 `server.table()` 讀取(列出次序與註冊次序不同,以集合比對)。
- **逐鍵警告每個行程只出一次**(wsemi `getOptReader` 依 tag 與鍵去重):`mocha --parallel` 之同一工作者會先後跑多檔,警告之案開頭以 `getOptReader.resetWarned()` 重設,才不受其他檔影響。
- **測試守門攔 `fs.writeFileSync` 時,要放行 mocha 之報告器**:`--reporter json --reporter-option output=<檔>` 在不並行時由測試行程自己寫報告檔;被攔下時 mocha 只印一行錯誤而改寫到標準輸出,變異工具即取不到報告。守門以呼叫堆疊判斷是否來自 `mocha/lib/reporters/`。
- **修前紅以鏡像跑時,守門之斷言在 `afterEach`**:前一案觸發守門即使該群組其後各案不再執行,統計紅綠數時會漏掉它們;另以 `--grep` 單獨補跑。
- **同一個選項被兩層檢查時,內層會遮住外層之錯**:`checkTimeoutMs`、`replyTimeoutMs` 於 `WRestapi` 檢查後,關卡與 `routesToAPI` 又各檢查一次並改用同一個預設值,只看最後生效之時限看不出外層漏了上下限。須斷言只有外層看得到之處:`opt.debug` 之警告,以及外部伺服器設有時限時所沿用之值。
- **由下層提供之函數,要在組裝之那一層再驗一次**:`genFail` 之各種寫法在 `routesToAPI` 之測試中自建關卡驗過,但 `WRestapi` 漏傳時那些案仍全綠;另於兩種掛載方式各以真正之請求驗一案。
- **測試不先取一個未被占用之埠再使用,也不對已釋放之埠連線查證**:釋放後該埠可能立即被並行之其他測試檔取得,全套連跑時會偶發失敗。伺服器一律聽埠 0,啟動後由 `server.info.port` 取得(獨立行程者由其印出之 `ready <埠>` 取得);`opt.port` 是否照用看交給 `Hapi.server` 之選項,是否已停止監聽看 `server.listener.listening`。
- **以原始連線送帶本體之請求時,本體之第一段與標頭一次寫出**:伺服器不等本體即回覆並關閉連線者(如請求目標不含路徑),其後才寫出之本體會使用戶端尚未讀取之回覆被丟棄,忙碌之機器上偶發取不到狀態碼。`test/tools/helper.mjs` 之 `rawHttp` 已如此處理;要驗「只送標頭」者以等待之毫秒數為第一段。
- **變異檢查之單案時限依當時之負載給**:`--test-timeout` 給得太緊時,機器忙碌即使基準有逾時之紅案而中止;連線較多之檔(`api-WRestapi-nopath`)單案平時約 1 秒,滿載時可逾 10 秒。
- **等 `drain` 或 `close` 擇一發生時,兩個監聽器都要在完成後移除**:只用兩個 `once` 者,每等一次就多留一個 `close` 監聽器,分段送出大本體之案會印 `MaxListenersExceededWarning`,看起來像被測物之問題。
- **逐一檢查陣列元素時用 `Array.from(陣列, 函數)`,不用 `map`**:`map` 略過稀疏陣列之空洞,空洞即不經檢查而留到後面才出錯;測試之無效元素除 `null`、`undefined` 外另列空洞。
- **檢查使用端之物件時,連同後面要讀之鍵一起先讀過**:只以 `JSON.stringify` 讀一次會漏掉原型上之存取器(不可列舉者不輸出),等到組 Swagger 時才拋出;測試須把「自有鍵」與「原型上」之存取器分開列,且每個要讀之鍵各一案,否則少讀其中一鍵仍全綠。先讀之寫法亦須與下游相同:下游對整體 `JSON.stringify` 者會呼叫 `toJSON`,以 lodash `map` 逐欄讀取者遇到不可列舉之 `length` 會當成陣列,改用 `Object.values` 先讀即漏掉這兩種。
- **`isErr` 為真不表示是 `Error`**:wsemi 之 `isErr` 對具字串 `name` 與 `message` 之類別實例也回 `true`;要保證拒絕值為 `Error` 者,另查內部標籤。
- **「主控台印一行」要看實際之輸出**:`console.error(文字, 物件)` 會把物件展開成多行;測試之擷取函數把物件轉成 JSON,數到的是輸出之次數,不是行數。
- **hapi 之除錯輸出預設開啟**:沒有給 `debug` 之伺服器,關卡之後才發生之例外(如 cookie 名稱不合法)會連同訊息與堆疊印到主控台,不經關卡之紀錄。自建之伺服器給 `debug: false`;驗「主控台沒有多餘輸出」時以 `captureAll` 擷取,並以沒有關閉之外部伺服器為對照,證明該輸出確會發生。
- **文件寫「一律」之前,先列出 hapi 於關卡之後才產生之回覆**:範圍請求不合之 416,與標頭、cookie 不合法或狀態碼小於 100、大於 999 之 500 都在送出階段才決定,只看處理函數與關卡之程式看不到;以真正之請求逐一量過再寫。同一類輸入亦須分開量:狀態碼不是整數者在 `proc` 內當下即拋錯,回覆之形狀不同。
- **以整行比對關卡之日誌摘要之測試,會隨 wsemi 升版而轉紅**:摘要之欄位(如逾時之 `errCode`)由所安裝之 wsemi 決定。升版後先看其規則帳本之破壞性變更,再同步期望值,不改為寬鬆比對。

## 外審發現之修正(2026-12-29)

- **同一份輸入由兩個函數各讀一次,就會有兩種結果**:`props` 原由 `routesToSwagger` 以 JSON 讀、由 `routesToAPI` 逐鍵讀,且後者在 `await` 之後才讀,呼叫端於等候期間改動 `routes`,或 `props` 有 `toJSON` 時,路由與 `swagger.json` 即不一致。入口先轉為自有之副本,其後只用副本;「先照下游之讀法讀過一次」之作法只擋得住拋錯,擋不住兩次讀到不同內容。
- **由 `then` 得知 Promise 已完成,永遠晚一步**:要知道使用端是否已呼叫 `pm.resolve`,包住該函數於呼叫當下記下。改掉原本之 `pm.then(mark, mark)` 時要留意它另有一個作用:使 `pm` 之拒絕有人處理。呼叫 `pm.reject` 後又同步拋錯者,`pm` 不會交給 hapi,少了它即成為未處理之拒絕,故另掛空之 `catch`。
- **hapi 以一般物件收集路徑參數**:參數名在 `Object.prototype` 上者(共 12 個,如 `constructor`、`__proto__`),`req.params` 與 `req.paramsArray` 取得之值皆不是路徑上之值;`prototype`、`name`、`length`、`0` 正常。只測 `__proto__` 一個會以為是特例,以 `Object.getOwnPropertyNames(Object.prototype)` 逐一實測才看出整類。
- **hapi 之路由路徑只收部分字元,以外者須寫成編碼後之形式**:空白、中文、`#` 等以原字串註冊為 `Invalid path`,編碼後(大寫十六進位)即可註冊,請求之網址不論大小寫皆能對到;含 `{名稱}` 之資料夾名不會報錯而是被當成路徑參數,任意網址皆得到該資料夾之檔。
- **hapi 收下超過計時器上限之時限**:`timeout.server` 為 2147483648 以上者註冊成功,而 Node 把該計時器改為 1 毫秒,請求立即得 503。沿用他處之時限前先看是否在 1 至 2147483647。
- **換用 wsemi `fsWriteTextAtomic` 時,給 `createParent: false`**:預設會自動建立不存在之資料夾,使原本以 `ENOENT` 拒絕之設定錯誤變成靜默寫到新資料夾;它不拋錯,須檢查所回之 `error`。
- **驗「啟動後才失敗」時,連線要在寫檔之前就建立**:寫檔與 `console.log` 緊接在啟動之後同步執行,外部來不及連入;於 `onPostStart` 內送出一個不會完成之請求,才看得出停掉服務時是否等它。
- **驗「同一埠可立即再用」時容許被他人搶先**:失敗後以原埠再起,得 `EADDRINUSE` 者可能是其他行程剛好取得該埠,換新埠再試(至多五次);產品沒有釋放者五次皆失敗,仍驗得出。
- **驗「停妥後才拒絕」要在停止流程內加一段等待**:拿掉 `await server.stop(…)` 之 `await` 時,只看失敗後 `listening` 為 `false`、同一埠可再用之案仍為綠(hapi 很快就關閉監聽);於 `onPostStop` 掛一個等 50 毫秒之處理,斷言拒絕時它已完成,才驗得出。
- **Node 對負數計時值之警告每個行程只印一次**:在某一案內收集 `warning` 事件來斷言「沒有此警告」,前面之案已觸發過者即收不到,該斷言恆綠。
- **以修前版跑新測試,`afterEach` 之守門失敗會中止同組其餘之案**:要取得完整之「會紅」清單,先核對案數,再以 `--grep "<該案>" --invert` 補跑。
