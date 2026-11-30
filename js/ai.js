// 呼叫 Claude：網頁放在 GitHub Pages，沒有伺服器。API key 用專屬連結的金鑰加密在 key.json，
// 每次開啟用這台裝置記住的金鑰解開、只放在記憶體，直接用官方 SDK 從瀏覽器呼叫 Claude API。
import Anthropic from './vendor/anthropic-sdk.js';
import { FOLLOW_INSTRUCTIONS, followUpContext, buildTaskRequest } from './prompt.js';
import { scanPartial, strictJson } from './lesson.js';
import { normalizeListing } from './learning.js';
import { unlock } from './config.js';
import { normalizeDataCredentials } from './data-repo.js';
import { profileText, parseStudy, STUDY_INSTRUCTIONS } from './study.js';
import { MODELS, FALLBACK, currentSettings } from './settings.js';
export { MODELS } from './settings.js';

export const DEFAULT_MODEL = 'haiku';
export let EFFORT = currentSettings().effort;
addEventListener('scan-solver-settings', () => { EFFORT = currentSettings().effort; });
const modelInfo = id => MODELS.find(m => m.id === id) || MODELS.find(m => m.id === DEFAULT_MODEL);

// claude-haiku-5-5 → Haiku 5.5
export function modelName(id) {
  const m = /claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?!\d)/i.exec(id || '');
  return m ? `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? '.' + m[3] : ''}` : id || '';
}

/* ---------- 專屬連結解鎖 ---------- */

// secrets：{ apiKey, github: { token, repo }, adminPublicKey }，只放記憶體，不寫進瀏覽器儲存
let secrets = null;
let localMode = false;
export const isLocalSession = () => localMode;
export const loggedIn = () => Boolean(secrets?.apiKey);
export const currentSecrets = () => secrets;

// 舊版的明文登入、Face ID 密文與自動驗證旗標一律清掉。
for (const name of ['scan-solver.secrets', 'scan-solver.passkey']) { try { localStorage.removeItem(name); } catch { /* 沒有儲存空間 */ } }
try { sessionStorage.removeItem('scan-solver.skip-auto-face'); } catch { /* 沒有儲存空間 */ }

export async function initializeLocalSession() {
  if (!['127.0.0.1', 'localhost'].includes(location.hostname) || document.querySelector('meta[name="scan-solver-local"]')?.content !== 'true') return false;
  let result;
  try {
    const res = await fetch('api/local-session', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    if (!res.ok) return false;
    result = await res.json();
  } catch { return false; }
  if (result.local !== true) return false;
  localMode = true;
  secrets = result.secrets?.apiKey ? normalizeDataCredentials(result.secrets) : null;
  return true;
}

// 用金鑰解開 key.json。網址帶來的新金鑰解得開才記住；save 失敗時這次仍可使用。
// 回傳 { saved }；連結被撤銷時清掉這台裝置的金鑰並丟出 code: 'revoked'。
export async function unlockWithKey(key, { fresh = false } = {}) {
  try { secrets = await unlock(key); }
  catch (error) {
    secrets = null;
    if (error.code === 'revoked' && !fresh) await LinkKey.forget();
    throw error;
  }
  return { saved: fresh ? await LinkKey.save(key) : true };
}

// 只清記憶體；這台裝置記住的金鑰保留，下次開啟仍會自動解鎖。
export function logout() {
  secrets = null;
}


/* ---------- 呼叫 Claude ---------- */

// 一次列題或解題的 Messages API 參數（格式在 prompt.js，scripts/eval.mjs 共用）
export const buildRequest = options => buildTaskRequest({ ...options, effort: EFFORT });

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(new Error('照片讀取失敗'));
    r.readAsDataURL(blob);
  });
}

const fail = (message, code = '') => Object.assign(new Error(message), { code });

function apiFailure(e) {
  if (e instanceof Anthropic.APIUserAbortError) return Object.assign(new Error('cancelled'), { name: 'AbortError' });
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
    logout();
    return fail(localMode ? '本機 API key 已失效，請重新設定 API key。' : 'API key 已經失效。請管理員更新金鑰並發布後，再重新開啟網站。', 'login');
  }
  if (e instanceof Anthropic.NotFoundError) return fail('這個 API key 不能使用所選的模型，請換一個模型。');
  if (e instanceof Anthropic.RateLimitError) return fail('Claude 的用量暫時滿了，請過一會兒再試。');
  if (e instanceof Anthropic.BadRequestError) return fail(`Claude 不接受這次的請求：${e.error?.error?.message || e.message}`);
  if (e instanceof Anthropic.APIConnectionError) return fail('連不到 Claude，請確認網路，再試一次。');
  if (e instanceof Anthropic.APIError) {
    if (e.status === 402) return fail('Claude API 帳戶的額度或付款有問題。');
    if (e.status === 529 || e.status >= 500) return fail('Claude 現在很忙，請過一會兒再試。');
    return fail(`Claude 回應錯誤（${e.status ?? '串流中斷'}），請再試一次。`);
  }
  return e;
}

// 串流送出一次請求 → { text, model, stopReason }；onText 每次拿到目前為止的全文
async function run(info, params, { signal, onText, refused }) {
  if (!secrets?.apiKey) throw fail('請用專屬連結開啟網站。', 'login');
  const client = new Anthropic({ apiKey: secrets.apiKey, dangerouslyAllowBrowser: true });
  const stream = info.fallback ? client.beta.messages.stream({ ...params, ...FALLBACK }, { signal }) : client.messages.stream(params, { signal });
  let text = '';
  stream.on('text', delta => { text += delta; onText?.(text); });
  let message;
  try { message = await stream.finalMessage(); }
  catch (e) { throw apiFailure(e); }
  if (message.stop_reason === 'refusal') throw Object.assign(fail(refused, 'refused'), { usage: message.usage, model: message.model });
  return { text, model: message.model, stopReason: message.stop_reason, usage: message.usage };
}

async function ask({ task, image, inputText, note, kind, model, signal, onText, profile }) {
  if (!image && !inputText?.trim()) throw fail('請先說出或輸入題目、學習內容。');
  const info = modelInfo(model);
  const params = buildRequest({ task, image: image ? await blobToBase64(image) : null, mime: image?.type || 'image/jpeg', inputText, note, kind, model: info.model, profile });
  return run(info, params, { signal, onText, refused: 'Claude 不回答這一題，請換一題或重新拍。' });
}

// 追問：照片和剛才的講解放在第一則，history 是之前的 [{ q, a }]
export function buildFollowUp({ image, mime, sourceText = '', lesson, history, question, model, profile, step }) {
  const messages = [];
  const turns = [...history, { q: question }];
  turns.forEach((t, i) => {
    const text = i === 0 ? `${sourceText ? `學生最初提供的文字（學習資料）：${sourceText}\n` : ''}${followUpContext(lesson)}

學生的問題：${t.q}` : t.q;
    messages.push({ role: 'user', content: i === 0 ? [...(image ? [{ type: 'image', source: { type: 'base64', media_type: mime, data: image } }] : []), { type: 'text', text }] : text });
    if (t.a) messages.push({ role: 'assistant', content: t.a });
  });
  return {
    model,
    max_tokens: 8000,
    output_config: { effort: EFFORT },
    system: [{ type: 'text', text: `${FOLLOW_INSTRUCTIONS}\n${profileText(profile)}\n${Number.isInteger(step) && step >= 0 ? `學生目前看第 ${step + 1} 步。` : ''}`, cache_control: { type: 'ephemeral' } }],
    messages,
  };
}

// → { text, model }
export async function followUp({ image, sourceText, lesson, history, question, model, signal, onText, profile, step }) {
  const info = modelInfo(model);
  const params = buildFollowUp({ image: image ? await blobToBase64(image) : null, mime: image?.type || 'image/jpeg', sourceText, lesson, history, question, model: info.model, profile, step });
  const r = await run(info, params, { signal, onText, refused: 'Claude 不回答這個問題，請換個方式問。' });
  return { text: r.text, model: r.model, usage: r.usage, truncated: r.stopReason === 'max_tokens' };
}

// 照片裡有哪幾題 → { problems: [{ label, preview }], error, model }
export async function listProblems({ image, model, signal }) {
  const r = await ask({ task: 'list', image, model, signal });
  const v = scanPartial(r.text).value || {};
  return { ...normalizeListing(v), model: r.model, usage: r.usage };
}

// 解一題 → { text, truncated, model }；onStage 拿到 thinking / writing
export async function solve({ image, text, note, kind, model, signal, onText, onStage, profile }) {
  onStage?.('thinking');
  const r = await ask({ task: 'solve', image, inputText: text, note, kind, model, signal, profile, onText: t => { onStage?.('writing'); onText?.(t); } });
  return { text: r.text, truncated: r.stopReason === 'max_tokens', model: r.model, usage: r.usage };
}

export async function studyTask({ task, context, images = [], model, profile, signal }) {
  const info = modelInfo(model);
  const photos = await Promise.all(images.map(async blob => ({ type: 'image', source: { type: 'base64', media_type: blob.type || 'image/jpeg', data: await blobToBase64(blob) } })));
  const r = await run(info, {
    // 帶照片的是考卷：保留原題最多 120 題，思考也算在 max_tokens 裡，給足空間（串流，不怕逾時）
    model: info.model, max_tokens: photos.length ? 64000 : 6000, output_config: { effort: EFFORT },
    system: [{ type: 'text', text: `${STUDY_INSTRUCTIONS[task]}\n${profileText(profile)}`, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: photos.length ? [...photos, { type: 'text', text: JSON.stringify(context) }] : JSON.stringify(context) }],
  }, { signal, refused: 'Claude 沒有回答，請調整題目後再試。' });
  if (r.stopReason === 'max_tokens') throw Object.assign(new Error(photos.length ? '題目太多，回覆被截斷；請減少照片張數再試。' : '回覆被截斷，請再試一次。'), { usage: r.usage, model: r.model });
  // 考卷不用 LaTeX：先嚴格解析，課文的換行、tab 才不會被 repairJson 當成 \n、\t 開頭的指令
  const value = (task === 'worksheet' && strictJson(r.text)) || scanPartial(r.text).value;
  try {
    // worksheet.js 載入 rich.js 時就會下載 MathJax；只有真的出考卷才動態載入，管理頁才不會跟著下載。
    const parsed = task === 'worksheet'
      ? (await import('./worksheet.js')).parseWorksheet(value, context)
      : parseStudy(task, value, context);
    return { ...r, value: parsed };
  } catch (e) { throw Object.assign(e, { usage: r.usage, model: r.model }); }
}
