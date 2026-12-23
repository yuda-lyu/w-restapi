# 累積經驗

本檔為執行工作時特有之累積經驗,留給後續之嘗試、執行與判斷,由agent自行編列、擴充與維護.過長時抽出舊者為`experience_<年月日>.md`,並於本檔註明何時抽出.

## 修 `proc` 懸置、Swagger 特殊字元、選項處理(rs999,2026-12-22)

- **wsemi `replace(c, t, r)` 之 `r` 非字串時,整個結果回空字串**(不拋錯):改版前之 `routesToSwagger` 因此把「`apiName` 非字串之路由」「`props` 為 `undefined` 之路由」「欄位缺 `description` 或 `type` 之欄位」之路徑整批靜默丟掉,非字串之 `token`/`host`/`apiParent` 則使 `JSON5.parse('')` 拋 `SyntaxError`,`null` 之欄位值拋 `TypeError`。改寫時先以改前版對這些輸入錄下行為(`incompleteDropped` 案),再決定哪些保留、哪些改。
- **差異驗證之基準先於改碼取得**:先用改前之 `routesToSwagger` 對 14 組輸入產出黃金檔(壓縮 JSON,鍵順序即內容),改碼後逐位元組比對;黃金檔入版控,日後改 Swagger 任何字樣即轉紅。
- **Hapi 21 會把十進位之 `port` 字串轉成數值**(Joi 轉換),`'18701'` 可用且 `info.port` 為數值;只有非數字字串(如 `'abc'`)會以 `Invalid server options` 使 `server.start()` 之未處理拒絕崩潰。故 `port` 之修正重點是「無效值崩潰」與「型別一致」,不是「字串被當具名管道」。
- **改前版之測試以複本跑**:把改前之 `src/` 與新測試複製到暫存夾,以該夾為工作目錄跑;Node 之解析會往上走到套件之 `node_modules`,不必連結。所有 API 測試於 `test/_tmp/<名>/` 內建 `swdoc/` 並 `chdir` 進去,避免改前版或變異版把 `swagger.json` 寫到版控內之 `swdoc/`。
- **測試用之 `serverHapi` 須先註冊 `@hapi/inert`**,否則文件靜態檔路由丟 `Unknown handler: directory`。
- **以 `Hapi.server` 之替身驗「自行起服務」之選項**:`@hapi/hapi` 之 CJS 預設匯出為共用物件,可暫時改寫其 `server` 方法;測試輔助模組於匯入時先抓住真函數,才能同時另建真實伺服器。真實自起服務之測試用 ≥ 18700 之空閒埠並於測完停止。
- **`pm` 是否已完成之偵測**:對 `pm` 掛 `.then(mark, mark)` 之旗標;`pm` 若以尚未落定之 thenable resolve,旗標要到其落定才變,此窗口內之 `proc` 拒絕不會被視為「`pm` 已完成」。
- **hapi 對 `pm.reject` 之非 Error 原因**(`undefined`、物件)會在 stderr 印 `Cannot throw non-error object` 與 `Debug: internal, implementation, error`,為 hapi 自身之除錯輸出,非本套件之錯。
- **`quiet-run` 之 `--reporter json` 時**會警告「離開碼 0 但未見測試摘要行」,此為預期(摘要在 JSON 檔內),改讀 JSON 之 `stats`。
- **探測舊版 `WRestapi` 時必須先 `chdir` 到暫存夾**:預設 `docFolder` 為 `swdoc`,在套件根跑探測腳本會把版控內之 `swdoc/swagger.json` 覆寫(`routes` 為空時 `paths` 為 `{}`),須以 `git show HEAD:<檔>` 之位元組還原並以 `git hash-object` 回驗。測試輔助與所有 API 測試因此一律於 `test/_tmp/<名>/` 內建 `swdoc/` 並切入。
- **變異驗證首輪存活 52 項之成因**:(1) `getOptReader` 之診斷參數(tag、型別描述、預設描述)只出現在 `opt.debug` 為 `true` 之警告,須以 `funLog` 取警告並逐字斷言,且「有效選項不警告」之案要排在「無效」之前(警告依 tag 與鍵每行程只出一次,先跑無效者會遮住「對有效值亦警告」之變異);(2) `keys` 選項只影響讀取順序(`debug` 排最後),須以存取器記錄讀取順序才殺得到;(3) `diagText` 之各分支須以不同形態之拒絕原因逐一驗輸出行,並以 300 與 301 字之界線驗截斷;(4) 預檢式防禦碼(`isThenable` 預檢、對永不拋錯函式再包 try/catch)產生一批只靠怪異輸入才能區分之存活者,與其補怪案,不如改成與 `await` 同語意之 `Promise.resolve(r).then(undefined, onReject)` 並刪除永不觸發之 catch。
- **crash-only 之成因與解法**:`describe` 本體內直接呼叫被測函式(例如以其結果當後續多案之共用夾具),被測碼一拋錯即於收集階段使整個測試檔載入失敗,變異驗證只記「被殺(crash-only)」而無任何一案為紅;改於 `before()` 內建構,拋錯即記為該群組之失敗案。盤點此類站點:Grep 測試檔中縮排在 `describe(` 本體層、未包於 `it`／`before` 內之被測函式呼叫。
- **等價變異之辨識**:預設值被下游函式之同值預設吸收(`token`、`proc` 傳 `undefined`)、回傳值未被使用(`rd('routes', …)`)、同義引數(`JSON.stringify` 之 `null` 與 `undefined` replacer、`writeFileSync` 之 `'utf8'` 與 `undefined`)、`maskDiagText` 之 `secrets` 未給即 `[]`;皆以可重跑之腳本印 `true` 為證。
