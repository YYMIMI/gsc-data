# 工作台程式地圖

工作台完整來源在 [workbench/](workbench/README.md)，已對齊正式v12，來源提交`e4fd25305a60041444ee2e301a1a3334d51ae451`。

| 內容 | 入口 |
|---|---|
| 工作台介面與頁面路由 | `workbench/components/OperationsApp.tsx` |
| GSC／GA4計算與資料口徑 | `workbench/lib/analytics.ts` |
| 覆蓋與缺口 | `workbench/components/DataCoverageView.tsx` |
| 匯入、去重與預檢 | `workbench/components/ImportView.tsx`、`workbench/lib/server.ts` |
| 歷史趨勢與報表 | `workbench/components/PerformanceHistory.tsx`、`ReviewsView.tsx` |
| 詢盤歸檔 | `workbench/components/EnquiriesView.tsx`、`workbench/lib/enquiries-server.ts` |
| API路由 | `workbench/app/api/` |
| 資料庫模型與SQL遷移 | `workbench/db/`、`workbench/drizzle/` |
| 深藍／象牙白／銅棕視覺規範 | `workbench/DESIGN.md`、`workbench/app/operations-polish.css` |
| 來源版本與公開差異 | `workbench/SOURCE_SNAPSHOT.md`、`SOURCE_SNAPSHOT.json` |
| 今日資料入口 | `latest.json`、`bot/index.json`、`snapshots/2026-12-04/` |

## 給Grok

先讀本頁及`workbench/README.md`了解工作台，再讀相關元件／lib及資料索引。以原始碼和資料的實際欄位判斷功能；不得把私人正式庫、空白本地庫、歷史內容審計快照和今日公開資料快照視為同一個資料來源。

此倉庫提供程式碼與已清理資料，未配置網站部署或Actions。完整本機啟動步驟在工作台README。
