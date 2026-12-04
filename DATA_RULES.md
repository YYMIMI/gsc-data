# 資料口徑與更新規則

1. 這是已驗證採集批次的讀取入口，不是全站歷史全量資料庫。Bot應先讀latest，再核對manifest及資料SHA；以穩定ID去重，保存每次快照日期與commit。
2. GSC採AU／web／all devices／final。前期2026-10-04～10-31，現期11-01～11-28，America/Los_Angeles。站級、獨立Query、Page、Query×Page是不同粒度，不能互代或相加。
3. GA4日期採各property時區；此次增量是11/30～12/1。每日活躍使用者不能加總成期間去重使用者。事件設定、事件發生、電話點擊、接通、有效詢盤及成交應分開。
4. `dataset`辨認正式來源類別。事件候選在原工作台schema的grain為site，但其dataset為ga4_event_daily_reference、aggregationRole為reference；分析事件用eventName/eventCount，不加到站點主匯總。
5. `SUCCESS_NO_ROWS`不改寫成0。`NOT_READ`、`ACCESS_MISSING`與網路失敗保持各自狀態。只有Google明確回傳的計數0才保留為0；零展示的CTR和平均排名沒有有效比較值。
6. 共同Page截止仍為2026-11-24 PT，不能由站級、Query、歷史reference或最新一筆資料推進。不得用查詢詞推斷個人、GA4用戶或Owner。
7. 原有Owner、業務狀態及正式網站未在本次資料發布中變更。GitHub上傳與工作台匯入是兩個狀態；有正式batch ID、revision、計數及原值讀回後才可標記工作台已同步。
8. Google採集使用既有共用鎖／帳本，滾動24小時保守停在99次、至少3.1秒間隔、每60秒最多20次，另遵守Google官方負載及GA4 token配額。這是站群自訂保守上限，不是Google官方免費次數上限。
9. Bot只讀GitHub已存資料，不持有Google憑證、不觸發Google補抓；尊重GitHub限流／Retry-After，使用ETag快取，不以換帳號繞過限制。
10. 新快照須保留來源SHA／列號、coverage及pending隊列，排除客戶詢盤與敏感Query原文。先驗證完整檔案並提交快照，再更新latest。不得把空白欄位補成猜測值。

官方文件：[GitHub Contents API](https://docs.github.com/en/rest/repos/contents)、[GitHub REST API limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)、[GSC Search Analytics](https://developers.google.com/webmaster-tools/v1/searchanalytics/query)、[GA4 quotas](https://developers.google.com/analytics/devguides/reporting/data/v1/quotas)。
