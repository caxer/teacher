// 語音輸入（語音入口、測驗作答、追問共用）：辨識到的字即時填進欄位，看得到聽成什麼。
// 給 send 就是說完自動送出（追問）；沒給就留在欄位等確認後送出。一次只收一個欄位。
// iPhone Safari 的修正都在這裡：結果列表不可迭代、空的暫時結果不能抹掉已辨識的字、
// 朗讀或上一次收音剛結束要等 350 ms 再開麥克風、可能完全不回事件（15 秒後收尾，沒聽到字先重開一次）。
import { speech } from './speech.js';

const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
export const canListen = Boolean(Recognition);
const ios = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

let active = null, lastRelease = -Infinity;

export const isListening = owner => Boolean(active) && active.owner === owner;

/**
 * 開始收音；同一個 owner 再按一次就是「說完了」。
 * field：要填字的 input／textarea；live()：這次收音還有效嗎（對話框關了、換題了就無效，事件到達時直接釋放）；
 * onStatus(text)：顯示狀態；onChange()：開始或結束收音時更新按鈕；send(text)：有聽到字且正常結束時送出。
 */
export function listen({ owner, field, lang = 'zh-TW', live = () => true, send = null, onStatus = () => {}, onChange = () => {} }) {
  if (!Recognition) { onStatus('這個瀏覽器不支援語音辨識，可以直接打字，或使用鍵盤的麥克風。'); return; }
  if (active?.owner === owner) { finishListening(); return; }
  stopListening();
  const wait = ios() && (speech.busy || performance.now() - lastRelease < 350);
  speech.cancel();
  const job = active = { owner, field, lang, live, send, onStatus, onChange, base: field.value.trim(), heard: '', retried: false, r: null, timer: null };
  field.readOnly = true;
  onChange();
  start(job, wait);
}

/** 使用者說完了：請辨識器收尾，結果到了才結束（send 模式會送出）。 */
export function finishListening() {
  const job = active;
  if (!job || job.stopping) return;
  if (!job.live()) { release(job); return; }
  if (!job.started) { release(job); job.onStatus('已停止收音。'); return; }
  job.stopping = true;
  job.onStatus('正在完成辨識…');
  try { job.r.stop(); } catch { end(job, '收音已停止，請確認文字後再送出。'); }
}

/** 立刻停止、不送出（關閉視窗、換題、改語言、手動送出前）。 */
export function stopListening() {
  if (active) release(active);
}

// 每次都完整釋放原生辨識器（先拿掉事件再 abort）：iPhone 在朗讀與下一次收音交替時不能留下舊的音訊工作階段。
function dispose(job) {
  clearTimeout(job.timer);
  lastRelease = performance.now();
  const { r } = job;
  if (!r) return;
  r.onresult = r.onerror = r.onend = r.onspeechend = null;
  try { r.abort(); } catch { /* 原生辨識已結束 */ }
}

function release(job) {
  if (active !== job) return;
  active = null;
  dispose(job);
  job.field.readOnly = false;
  job.onChange();
}

function end(job, message) {
  release(job);
  if (job.heard && job.send) { job.onStatus(''); job.send(job.field.value); return; }
  job.onStatus(job.heard ? message : job.send ? '沒有聽到問題，再按一次麥克風，或改用打字。' : '沒有辨識到文字，請確認語言後重試，或使用鍵盤麥克風。');
}

function arm(job) {
  clearTimeout(job.timer);
  const { r } = job;
  job.timer = setTimeout(() => {
    if (active !== job || job.r !== r) return;
    if (!job.live()) { release(job); return; }
    if (ios() && !job.heard && !job.retried && !job.stopping) {
      job.retried = true; dispose(job); start(job);
      job.onStatus('辨識沒有回應，已重新收音，請再說一次。');
    } else end(job, '已保留辨識文字，可確認後送出。');
  }, 15000);
}

function start(job, wait = false) {
  const r = job.r = new Recognition();
  job.started = job.stopping = false;
  // 確認後送出的在 iPhone 連續收音，停頓想一下不會被切斷；說完自動送出的停頓就結束。
  r.lang = job.lang; r.interimResults = true; r.continuous = ios() && !job.send;
  // 事件到達時這次收音已結束、換了辨識器或已無效（關窗、換題）：不寫入，無效的直接釋放。
  const mine = () => {
    if (active !== job || job.r !== r) return false;
    if (job.live()) return true;
    release(job); return false;
  };
  r.onspeechend = () => { if (mine()) finishListening(); };
  r.onresult = e => {
    if (!mine()) return;
    const text = Array.from(e.results || [], result => result?.[0]?.transcript || result?.item?.(0)?.transcript || '').join('').trim();
    if (!text) return;
    job.heard = text; arm(job);
    const { field } = job, max = field.maxLength;
    field.value = [job.base, text].filter(Boolean).join(' ').slice(0, max >= 0 ? max : undefined);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    job.onStatus(job.send ? '說完會自動送出。' : '已辨識文字，請確認後送出。');
  };
  r.onerror = e => {
    if (!mine()) return;
    release(job);
    job.onStatus(['not-allowed', 'service-not-allowed'].includes(e.error) ? '麥克風未開放，請允許瀏覽器使用麥克風，或改用打字。'
      : e.error === 'no-speech' ? '沒有聽到聲音，可以再試一次或打字。' : e.error === 'aborted' ? '已停止收音。' : '語音辨識失敗，請重試或改用打字。');
  };
  r.onend = () => { if (mine()) end(job, '辨識完成，請確認文字後再送出。'); };
  const begin = () => {
    if (!mine()) return;
    try { r.start(); job.started = true; job.onStatus('正在聽，請說話…'); arm(job); }
    catch { release(job); job.onStatus('語音辨識無法啟動，請重試或使用鍵盤麥克風。'); }
  };
  if (wait || job.retried) { job.onStatus('正在切換到麥克風…'); job.timer = setTimeout(begin, 350); }
  else begin();
}
