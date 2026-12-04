'use client';

import {CheckCircle2,Clock3,ExternalLink,FileCheck2,ShieldAlert,ShieldCheck,Table2} from 'lucide-react';

export const AUDIT_HANDOFF_URL='https://github.com/YYMIMI/gsc-data/blob/main/workbench/SOURCE_SNAPSHOT.md';
export const AUDIT_SUPPLEMENT_SHA256='e368e510cae7943781b29d118b3450c8796ea9d4681469bd855deeaa30cb2456';
export const CONTENT_AUDIT_PACKAGE_SHA256='9c9b3659cffd2acccf106b45b366cd7375edb4ecba7824d0327e9618ef2bb498';
export const CONTENT_AUDIT_METHOD='seo26-lexical-v1.2';

const windows=[
  {source:'內容 corpus',through:'2026-11-30 悉尼時間',state:'26 / 26 站；3,585 requested URL records；2,330 canonical 代表頁'},
  {source:'GSC 細粒度',through:'2026-11-24 PT',state:'Page、Query、真實 Query × Page'},
  {source:'GSC 站級 final',through:'2026-11-25 PT',state:'現行 registry 25 / 26 站可讀'},
  {source:'GSC 小時資料',through:'實際回傳至 2026-11-26 21:00 PT',state:'請求窗口 11/26–27 PT；19:00 起 incomplete／provisional，沒有 11/27 PT rows'},
  {source:'GA4 freshness',through:'2026-11-27 property time',state:'provisional；依各 property time 保存'},
  {source:'Clarity Topic Insights',through:'實際 topic/report 至 2026-11-12',state:'文件觀察日 11/19；不代替 sessions 或頁面行為資料'},
  {source:'GSC／GA4 11/28–11/30',through:'未取得',state:'缺資料不是 0；2026-11-30 只代表報告／整理日期'},
];

export default function AuditDeliveryView({onOpenData}:{onOpenData?:()=>void}={}){
  return <div className="stack" aria-label="2026年11月30日審計交付">
    <div className="notice notice-green">
      <ShieldCheck size={20}/>
      <div><strong>聯合審計報告與可操作數據已整理</strong><p>完整報告與原始 CSV／ZIP 由擁有者保留；公開副本另附來源版本說明。本頁不向 D1 寫入，也不把候選頁對當成已確認重複。</p></div>
    </div>

    <section className="panel">
      <div className="panel-head" style={{alignItems:'flex-start',gap:18,flexWrap:'wrap'}}>
        <div><span className="eyebrow">2026-11-30 · {CONTENT_AUDIT_METHOD}</span><h2 style={{marginTop:8}}>26 站內容相似度、意圖承接與去模板聯合審計</h2><p>24 個核心站＋2 個商業站；候選、已確認問題、資料缺口與本地修復分開呈現。</p></div>
        <div className="toolbar" style={{flexWrap:'wrap'}}>{onOpenData&&<button className="btn btn-primary" type="button" onClick={onOpenData}>查看審計數據</button>}<a className={`btn ${onOpenData?'btn-secondary':'btn-primary'}`} href={AUDIT_HANDOFF_URL} target="_blank" rel="noopener noreferrer">查看來源版本說明 <ExternalLink size={15}/></a></div>
      </div>
      <div className="panel-body" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(185px,1fr))',gap:12,paddingTop:0}}>
        <div style={{padding:16,border:'1px solid var(--border, #efe1d1)',borderRadius:12}}><FileCheck2 size={18}/><strong style={{display:'block',fontSize:22,marginTop:8}}>26 / 26</strong><span className="muted">站點完整覆蓋</span></div>
        <div style={{padding:16,border:'1px solid var(--border, #efe1d1)',borderRadius:12}}><Table2 size={18}/><strong style={{display:'block',fontSize:22,marginTop:8}}>2,330</strong><span className="muted">canonical 代表頁</span></div>
        <div style={{padding:16,border:'1px solid var(--border, #efe1d1)',borderRadius:12}}><Clock3 size={18}/><strong style={{display:'block',fontSize:22,marginTop:8}}>6,542</strong><span className="muted">保留候選頁對，不等於已確認重複</span></div>
        <div style={{padding:16,border:'1px solid var(--border, #efe1d1)',borderRadius:12}}><CheckCircle2 size={18}/><strong style={{display:'block',fontSize:22,marginTop:8}}>4 對 / 8 頁</strong><span className="muted">已確認跨站 guide 重複</span></div>
      </div>
    </section>

    <div className="overview-columns lower-columns">
      <section className="panel">
        <div className="panel-head"><div><h2>逐頁與頁對判斷</h2><p>處理優先級與成效保護分開。</p></div><span className="badge badge-neutral">只讀快照</span></div>
        <div className="panel-body" style={{paddingTop:0}}><ul style={{margin:0,paddingLeft:20,lineHeight:1.85}}>
          <li><strong>PROTECT 2,141</strong>／WATCH 171／P2 18，共 2,330 頁。</li>
          <li>同站模板偏重 87 對，涉及 61 個 protected pages；只排隊，不自動改寫。</li>
          <li>3,248 列 genuine query × page 證據；純電話查詢已排除。</li>
          <li>13 組重點頁對、1 個 Owner／意圖不一致候選、2 個自然閱讀重複候選。</li>
        </ul></div>
      </section>
      <section className="panel">
        <div className="panel-head"><div><h2>本地低風險修復</h2><p>證據已保存，正式站仍未變更。</p></div><span className="badge badge-amber">未推送／未部署</span></div>
        <div className="panel-body" style={{paddingTop:0}}><ul style={{margin:0,paddingLeft:20,lineHeight:1.85}}>
          <li>4 個 Brisbane guide routes；本地 commit <code>e213b12aaa9e2601b2f90922ee17810ebf24273e</code>。</li>
          <li>最大 shellless Jaccard：0.7864 → 0.0171；core：0.8045 → 0.0175。</li>
          <li>修復後 0 / 4 通過正常 similarity prefilter。</li>
          <li>審計工具 17 / 17；原 repo suite 27 / 28，唯一失敗為既有 sitemap count assertion。</li>
        </ul></div>
      </section>
    </div>

    <section className="panel">
      <div className="panel-head"><div><h2>資料截止與狀態</h2><p>報告日期、來源窗口與 final／provisional 狀態分開保留。</p></div></div>
      <div className="table-wrap" role="region" aria-label="審計資料截止與狀態表" tabIndex={0}><table className="data-table"><thead><tr><th scope="col">來源／粒度</th><th scope="col">實際資料截止</th><th scope="col">狀態與限制</th></tr></thead><tbody>{windows.map(row=><tr key={row.source}><td><strong>{row.source}</strong></td><td className="mono">{row.through}</td><td>{row.state}</td></tr>)}</tbody></table></div>
    </section>

    <div className="overview-columns lower-columns">
      <section className="panel">
        <div className="panel-head"><div><h2><ShieldAlert size={18}/>明確保留的缺口</h2><p>缺失、未知、provisional 與 0 分開。</p></div></div>
        <div className="panel-body" style={{paddingTop:0}}><ul style={{margin:0,paddingLeft:20,lineHeight:1.85}}>
          <li><code>sydneyroofrepairservices.com.au</code> 保持 missing，沒有補 0，也沒有用 <code>melbournefixandreno.com.au</code> 代替。</li>
          <li>GA4 只有站級 hostname-day，不能歸因到頁面；generic keyEvents 不稱為 enquiries／leads。</li>
          <li>Clarity current page behavior 與 GEO／AI referral 本輪沒有可用實測資料。</li>
        </ul></div>
      </section>
      <section className="panel">
        <div className="panel-head"><div><h2><CheckCircle2 size={18}/>交付校驗</h2><p>完整機器資料與 SHA-256 隨交接頁保存。</p></div></div>
        <div className="panel-body" style={{paddingTop:0}}><p className="muted" style={{marginTop:0}}>內容審計完整 ZIP SHA-256</p><code className="mono" style={{display:'block',overflowWrap:'anywhere',lineHeight:1.7}}>{CONTENT_AUDIT_PACKAGE_SHA256}</code><p className="muted">上一輪本機資料增補 ZIP</p><code className="mono" style={{display:'block',overflowWrap:'anywhere',lineHeight:1.7}}>{AUDIT_SUPPLEMENT_SHA256}</code><p style={{marginBottom:0}}>完整 2,330 頁與 6,542 頁對保留在附件；工作台只載入安全精簡的行動快照。</p></div>
      </section>
    </div>
  </div>;
}
