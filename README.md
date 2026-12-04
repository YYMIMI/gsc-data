# GSC / GA4 站群資料

YYMIMI 的公開資料倉庫，提供 Grok 等 bot 讀取已清理、已校驗的 GSC／GA4 快照。當前快照是 **2026-12-04 採集批次**，不是工作台全部歷史資料庫。

## 工作台原始碼

現有工作台v12的完整前後端程式碼已加入 [workbench/](workbench/README.md)，包含UI、API、資料模型、遷移、詢盤／歷史趨勢功能與測試。Grok可先讀 [工作台程式地圖](WORKBENCH.md) 及 [來源版本說明](workbench/SOURCE_SNAPSHOT.md)，再查對應元件和資料。

## 機器人入口

- `latest.json`：最新快照日期、manifest 路徑及 SHA-256。
- [bot/index.json](https://raw.githubusercontent.com/YYMIMI/gsc-data/main/bot/index.json)：Grok可直接讀取的純文字CSV分片清單，每片最多500筆，附完整raw網址、筆數與SHA。
- `snapshots/2026-12-04/manifest.json`：檔案路徑、大小、SHA、筆數、日期口徑及缺口。
- `snapshots/2026-12-04/metrics.jsonl.gz`：UTF-8 JSON Lines 的壓縮資料。每行一筆，保留原 ID、property、日期、時區、query/page、指標、來源 SHA 與空值。
- `snapshots/2026-12-04/csv/`：可分析的 CSV、覆蓋及品質資訊。
- `snapshots/2026-12-04/pending_query_jobs.json`：尚未取得的 14 個獨立 Query 請求。

Grok 可從公開raw網址讀取，不需要登入、Token或邀請帳號。具體接法及官方 API 文件見 [BOT_ACCESS.md](BOT_ACCESS.md)。程式bot也可使用：

```powershell
python -B scripts/fetch_data.py --repo YYMIMI/gsc-data --dest downloads
```

讀取器正常首次只需 latest、manifest、壓縮資料三次 GitHub GET；內容未變時用 ETag 快取。它不會呼叫 Google API。

## 本次資料

| 類別 | 筆數 | 日期口徑 |
|---|---:|---|
| GSC 獨立站級區間參照 | 48 | 2026-10-04～10-31、11-01～11-28，PT |
| GSC 獨立 Query 區間參照 | 8,953 | 同上；18站、36個成功窗口 |
| GA4 site/day | 34 | 2026-11-30～12-01，各 property 時區 |
| GA4 Organic Search landing/day | 32 | 同上 |
| GA4 event/day reference | 163 | 同上 |
| **合計** | **9,230** | GSC 9,001、GA4 229 |

GSC 25個可讀站兩期50個站級查詢已成功：48個有列，兩商業站前期成功無列；S03缺權另列。23站點擊／展示可比，22站有效CTR／排名可比。6筆敏感Query原文留在本機，未包含於倉庫資料。

## 使用資料

- 依 `source`、`dataset`、`grain`、`aggregationRole`、日期及時區分開分析。`reference` 不與每日主數據相加。
- `null`、成功無列、未查及缺權不是零。S02前期Google明確回傳零展示，點擊／展示保留0，平均排名為null。
- Bot 格式將本機絕對路徑改為來源檔名，並增加結構化 `sourceFile`、`sourceSha256`、`sourceRow`。GA4事件增加 `eventName`／`eventCount`，不可把 `keyEvents` 當成事件總數。
- 原始工作台匯入候選由擁有者另行保留。公開bot格式有額外分析欄位並去除私人證據連結，不直接提交工作台。
- 此倉庫上傳完成不等於工作台入庫。快照記錄的工作台狀態是 **pending_sync**，最後讀回 **r169／v12**；沒有今天正式匯入回執。

## 缺口及成本

7站共14個獨立Query窗口仍待後續額度；S03缺權，6站GA4指定期間成功無列。共同已驗證Page截止維持2026-11-24 PT，詳見 [DATA_RULES.md](DATA_RULES.md)。

本次Google採集已在既有共用帳本99次保守操作上限停止。GitHub讀取是另一個API，不消耗Google報表配額。倉庫不配置Actions排程、Pages、Packages、Codespaces或付費資料服務；沒有Google／GitHub憑證或客戶詢盤內容。

## 來源

來源檔案與公開快照檔案的 SHA-256 都列在 manifest。原始Google回應及正式匯入候選由擁有者保留；公開內容已排除私人交接頁連結、本機路徑、憑證和客戶詢盤。Bot直接使用本倉庫資料。
