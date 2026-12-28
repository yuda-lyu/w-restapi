# 回饋

本檔記任務中發現之自有套件、全域技能、全域設定之調整與抽提提案,一條一列,只增不改(處置結果另記一列並寫明承接哪一列);回饋是紀錄與提案,實際修改仍走通報管道。

| 日期 | 類別 | 對象 | 內容 | 依據 |
| --- | --- | --- | --- | --- |
| 2026-12-22 | 自有套件 | wsemi `replace` | 第 3 參數 `r` 非字串時整個結果回空字串(不拋錯、不轉型),與 `String.prototype.replace` 之轉型行為不同;改版前本套件以它組 Swagger 樣板,`apiName`、`description`、`type` 非字串時該路徑被靜默丟掉。建議於 JSDoc 明載此行為,或提供非字串即拋錯之寫法;提報前須以最新版重現 | 以專案所裝 wsemi 1.9.121 實測(改版前 `routesToSwagger` 之差異案,見 `sgud/exp/experience.md`);未對 registry 最新版確認(本輪不連網) |
| 2026-12-22 | 全域技能 | role-coder-for-test 之 `no-write-tracked-files.md`(或 role-coder-for-validate Step 2) | 該參考檔只講「測試」不得改寫版控內之檔;探測舊版行為之一次性腳本(非測試)亦會寫到預設相對路徑(本輪為預設 `docFolder` 之 `swdoc/swagger.json`),須先切到暫存夾或確認預設輸出路徑。建議補一句,並附以 `git show HEAD:<檔>` 還原與 `git hash-object` 回驗之作法 | 本輪早期探測腳本於套件根執行,覆寫了版控內之 `swdoc/swagger.json`;已還原並回驗 |
| 2026-12-22 | 全域技能 | role-coder-for-test 之 `mutation.md` | 呼叫 `getOptReader` 之套件,其 tag、型別描述、預設描述之引數變異(`arg-undef`、`default-change`)首輪大量存活(本輪 52 項中約 20 項);殺法為以 `opt.funLog` 取警告並逐字斷言,且「有效選項不警告」之案須排在「無效」之前(警告依 tag 與鍵每行程只出一次)。建議列為已知存活類型與殺法 | 本輪首輪 `survivors.md` 之 M040~M090 |
| 2026-12-22 | 全域技能 | role-coder-for-test 之 `mutation.md`(或 role-coder-for-validate) | 測試檔於 `describe` 本體直接呼叫被測函數(當後續多案之共用夾具)時,變異使被測碼拋錯會讓整個測試檔於收集階段載入失敗,mutcheck 只記「被殺(crash-only)」而無任何一案為紅,鑑別力證據不足。建議列為辨識項:摘要行 `crash-only N` 不為 0 時,先 Grep 測試檔 `describe` 本體層之被測呼叫,改於 `before()` 內建構,再以 `--rerun --status killed --ids <該批>` 驗證轉為案層級之紅 | 本輪首輪摘要 `crash-only 13`(皆 `routesToSwagger.mjs`);改 `before()` 後 `--rerun` 得 `killed 13/13 crash-only 0` |
| 2026-12-25 | 全域技能 | role-coder-for-test 之 `mutation.md` 或 `external-cli-requests.md` | #5 測試守門改寫 `fs.writeFileSync` 以限制寫檔位置時,會一併擋下 mocha 之 JSON 報告器(不並行時由測試行程自己寫 `output` 所指之檔),mocha 只印一行錯誤並改寫到標準輸出,變異工具因此取不到報告。建議補一句:守門須放行 `mocha/lib/reporters/` 之呼叫,並以 `--no-parallel --reporter json --reporter-option output=…` 實跑一次確認報告檔有產生 | 本輪以 `--reporter json` 跑五個含守門之檔皆沒有報告檔,唯一不含守門之 `unit-` 檔有;`node_modules/mocha/lib/reporters/json.js:83-92` |
| 2026-12-25 | 自有套件 | w-serv-gate | #6 自建模式下,未知路徑之 404 與路徑無法解碼之 400 沒有 `access-control-expose-headers`,其他回覆(含同一伺服器之 200 與文件頁 404)則有;兩類回覆宜一致 | 以帶 `Origin` 之 `GET /nope`、`GET /api/pet/id/%`、`GET /api/pet` 實測比對;主控已知並另案處理,此列供對照 |
| 2026-12-29 | 全域技能 | role-coder-for-test 之 `pre-red-baseline.md` | #7 以修前版跑最終測試取[會紅]之清單時,`afterEach` 內之守門斷言失敗(修前版真的去監聽、寫檔或連線)會使 mocha 中止該 `describe` 其餘之案:摘要只多一筆 `"after each" hook`,未跑之案不紅也不列。建議補一句:先比對案數(passing 加 failing 扣除 hook 之筆數,須等於修後版之案數),不等者以 `--grep "<該案>" --invert` 補跑,兩次合併才是完整清單 | 本輪修前版得 248 passing、28 failing(含 1 筆 hook),修後版為 290 案,差 15 案未跑;補跑後另得 3 案為紅 |
