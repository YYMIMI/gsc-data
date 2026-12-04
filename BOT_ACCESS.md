# Grok 與 bot 讀取入口

這個倉庫提供公開、機器可讀的資料檔。Grok 可以直接打開純文字網址，不需要登入 GitHub、邀請帳號或建立 token。

## Grok 直接讀

- 最新快照清單：<https://raw.githubusercontent.com/YYMIMI/gsc-data/main/latest.json>
- 純文字資料索引：<https://raw.githubusercontent.com/YYMIMI/gsc-data/main/bot/index.json>
- 工作台程式地圖：<https://raw.githubusercontent.com/YYMIMI/gsc-data/main/WORKBENCH.md>
- 工作台原始碼說明：<https://raw.githubusercontent.com/YYMIMI/gsc-data/main/workbench/README.md>

請先讀 `bot/index.json`，再依索引列出的網址讀取 CSV 分片。這些是純文字檔，適合瀏覽器與 Grok 逐檔讀取；無需讓它解壓 ZIP 或 gzip。`latest.json` 指向有日期和 SHA-256 的完整快照，供核對版本。

索引的`workbench`欄位也指向完整應用原始碼。需要分析工作台功能時，先讀`WORKBENCH.md`，再按程式地圖查UI、API、資料模型與匯入計算邏輯；程式碼與今日資料均位於同一倉庫。

可直接交給 Grok：

```text
請先讀 https://raw.githubusercontent.com/YYMIMI/gsc-data/main/bot/index.json ，再按其中列出的純文字CSV分片讀取GSC／GA4資料。保留來源日期、時區、property、粒度與資料狀態；null／成功無列／未讀不能填0，Query、Page、Query×Page和站級總量不要互相加總。以manifest中的工作台同步狀態為準。
```

## 程式 bot 下載完整快照

`scripts/fetch_data.py` 使用 Python 3.10+ 標準庫，沒有額外套件。公開倉庫可匿名讀取：

```text
python scripts/fetch_data.py --repo YYMIMI/gsc-data --dest downloads
```

`--dest` 可改為執行環境允許的本地資料目錄。腳本依序讀取：

1. `latest.json`：取得快照 manifest 的路徑及 SHA-256。
2. 快照 `manifest.json`：驗證 SHA，取得 metrics 路徑、位元組數、SHA 及筆數。
3. `metrics.jsonl.gz`：驗證壓縮檔、解壓、核對筆數／唯一 ID／GSC 與 GA4 數量，輸出 `metrics.jsonl`。

本地也保存已驗證的 `latest.json`、`manifest.json`、`metrics.jsonl.gz` 及 `state.json`。狀態只包含 ETag、檔案雜湊和快照資訊；所有驗證成功後才更新狀態。

若執行環境本來已有 `GITHUB_TOKEN`／`GH_TOKEN`，或已有登入的官方 `gh` CLI，腳本會使用既有授權；沒有則匿名讀取。不要把 token 寫入程式、資料、提交或命令列參數。此接入不需要建立新 token 或 GitHub App。GitHub 的公開 Contents API 可免授權讀取；需要使用既有細粒度 token 時，只需相應倉庫的 `Contents: read`。[官方 Contents API 說明](https://docs.github.com/en/rest/repos/contents#get-repository-content)

固定重現某次提交可用 `--ref COMMIT_SHA`：

```text
python scripts/fetch_data.py --repo YYMIMI/gsc-data --ref COMMIT_SHA --dest downloads-pinned
```

`metrics.jsonl` 每行一筆，以 `source` 區分 GSC／GA4。日期、時區、property、grain、aggregationRole、來源檔名／SHA／列號及 `null` 均保留；私人來源連結已移除。倉庫已上傳和另一個工作台已入庫是兩個狀態；請另讀 manifest 的 `workbenchImportStatus`。

## 用量與快取

首次通常3次 GitHub GET；ETag 未變且本地檔案仍匹配時只用1次。快取缺失／損壞時重新下載，單輪最多4次GET。腳本不自行排程、不呼叫 Google API，也不啟用付費服務。

GitHub 匿名 REST API 通常為每個來源 IP 每小時60次；實際按回應標頭為準。腳本會記錄當輪的 `x-ratelimit-remaining`／`x-ratelimit-reset`，剩餘為0或有 `Retry-After` 就停止下一個請求。HTTP 403、429、網路或 TLS 失敗也立即停止，不無限重試。若 bot 與其他程式共用 IP，須一併遵守該 IP 的額度。[官方 GitHub 速率限制](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)

程式透過 `https://api.github.com` 的 Contents API 讀取，使用 `Accept: application/vnd.github.raw+json` 和 `X-GitHub-Api-Version: 2026-03-10`。下載上限100 MiB、解壓 JSONL 上限256 MiB是此程式的本地限制。遇到 SHA、筆數或唯一 ID 不一致時，保留上次有效快取並停止，不將損壞資料標成成功。
