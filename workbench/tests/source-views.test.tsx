import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import SourceArchivesView,{ArchiveSourceCard} from '../components/SourceArchivesView';
import AllEventsView,{EventDetails} from '../components/AllEventsView';
import AuditDeliveryView,{AUDIT_HANDOFF_URL,AUDIT_SUPPLEMENT_SHA256,CONTENT_AUDIT_METHOD,CONTENT_AUDIT_PACKAGE_SHA256} from '../components/AuditDeliveryView';
import {emptyState,type ArchiveRecord,type AuditEvent} from '../lib/types';
import * as archiveView from '../components/SourceArchivesView';

test('a hidden source filter cannot survive changing to an unrelated site',()=>{
  assert.equal(typeof archiveView.activeArchiveSource,'function');
  assert.equal(archiveView.activeArchiveSource('old-source.zip',['new-source.zip']),'');
  assert.equal(archiveView.activeArchiveSource('new-source.zip',['new-source.zip']),'new-source.zip');
});

test('archives start with a loading state instead of a fabricated zero',()=>{
  const html=renderToStaticMarkup(createElement(SourceArchivesView,{state:{...emptyState,archiveTotal:714,archiveRowTotal:52845},city:'全部城市',search:''}));
  assert.match(html,/正在读取来源档案/);
  assert.doesNotMatch(html,/当前筛选没有来源档案/);
  assert.match(html,/历史资料/);
});
test('source cards preserve provenance, original nested values and escape source content',()=>{
  const row:ArchiveRecord={id:'archive_1',siteId:'',category:'任务台账',title:'历史执行状态',sourceFile:'ledger.json',sourceMember:'01_TASK_LEDGER.json',sourceFileSha256:'a'.repeat(64),sourceRowStart:2,sourceRowEnd:8,rowCount:1,observedAt:'2026-11-19T02:00:00Z',evidence:'javascript:alert(1)',sourceStatus:'NOT_CHECKED_IN_THIS_HANDOFF',summary:'历史记录，不是当前验证',rawJson:JSON.stringify([{sourceRow:8,record:{status:'NOT_CHECKED_IN_THIS_HANDOFF',commit:null,clicks:0,note:'<script>no</script>'}}])};
  const html=renderToStaticMarkup(createElement(ArchiveSourceCard,{row,siteLabel:'全局 / 待归属'}));
  assert.match(html,/NOT_CHECKED_IN_THIS_HANDOFF/);
  assert.match(html,/01_TASK_LEDGER.json/);
  assert.ok(html.includes('a'.repeat(64)));
  assert.match(html,/&lt;script&gt;/);
  assert.match(html,/null/);
  assert.doesNotMatch(html,/href="javascript:/);
});
test('events load independently of the limited state preview and redact no full endpoint values',()=>{
  const html=renderToStaticMarkup(createElement(AllEventsView,{city:'全部城市',search:''}));
  assert.match(html,/正在读取完整操作记录/);
  assert.doesNotMatch(html,/暂无操作记录/);
  assert.doesNotMatch(html,/<option value="imports">/);
  const event:AuditEvent={id:'e1',timestamp:'2026-11-26',actor:'导入',action:'import',entity:'archives',recordId:'archive_1',note:'原始资料',before:'null',after:JSON.stringify({rawJson:'<script>alert(1)</script>',status:'NOT_CHECKED'} )};
  const detail=renderToStaticMarkup(createElement(EventDetails,{event}));
  assert.match(detail,/NOT_CHECKED/);
  assert.match(detail,/&lt;script&gt;/);
  assert.doesNotMatch(detail,/<script>/);
  const omitted=renderToStaticMarkup(createElement(EventDetails,{event:{...event,payloadOmitted:true}}));
  assert.match(omitted,/当前为精简预览/);
});

test('audit delivery links the full handoff and preserves content-audit evidence boundaries',()=>{
  const html=renderToStaticMarkup(createElement(AuditDeliveryView));
  assert.ok(html.includes(`href="${AUDIT_HANDOFF_URL}"`));
  assert.match(html,/target="_blank"/);
  assert.match(html,/26 \/ 26/);
  assert.match(html,/2,330/);
  assert.match(html,/6,542/);
  assert.match(html,/4 對 \/ 8 頁/);
  assert.match(html,/PROTECT 2,141/);
  assert.match(html,/WATCH 171/);
  assert.match(html,/P2 18/);
  assert.match(html,/17 \/ 17/);
  assert.match(html,/27 \/ 28/);
  assert.match(html,/2026-11-24 PT/);
  assert.match(html,/2026-11-25 PT/);
  assert.match(html,/實際回傳至 2026-11-26 21:00 PT/);
  assert.match(html,/請求窗口 11\/26–27 PT/);
  assert.match(html,/沒有 11\/27 PT rows/);
  assert.match(html,/依各 property time 保存/);
  assert.match(html,/實際 topic\/report 至 2026-11-12/);
  assert.match(html,/文件觀察日 11\/19/);
  assert.match(html,/11\/28–11\/30/);
  assert.match(html,/缺資料不是 0/);
  assert.match(html,/Clarity current page behavior/);
  assert.match(html,/sydneyroofrepairservices\.com\.au/);
  assert.match(html,/沒有補 0/);
  assert.match(html,/melbournefixandreno\.com\.au/);
  assert.ok(html.includes(AUDIT_SUPPLEMENT_SHA256));
  assert.ok(html.includes(CONTENT_AUDIT_PACKAGE_SHA256));
  assert.ok(html.includes(CONTENT_AUDIT_METHOD));
  assert.match(html,/未推送／未部署/);
  assert.doesNotMatch(html,/5,622|19 clicks|3,518/,'real metric values must not be bundled into the read-only source view');
});
