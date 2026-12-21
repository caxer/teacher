// key.json（npm run setup / npm run link 產生，跟網頁一起公開）：
//   user.slots：每條專屬連結一格，各用自己的網址金鑰鎖住 { apiKey, github: { token, repo } }
//   adminPublicKey：手機用來加密使用紀錄的管理員公鑰
import './link-key.js';
import { normalizeDataCredentials } from './data-repo.js';

export const USER_CONTEXT = 'teacher/user/v3';

export function validKeyFile(file) {
  return file?.v === 3 && Array.isArray(file.user?.slots) && file.user.slots.every(slot => typeof slot?.id === 'string' && typeof slot.iv === 'string' && typeof slot.ct === 'string') &&
    file.adminPublicKey?.kty === 'RSA';
}

const missing = () => new Error('找不到 key.json。請管理員先在電腦上執行 npm run setup，再發布。');
// 只有 404 是還沒設定；連不到網站（離線、GitHub Pages 暫時 5xx、429 等）不是設定問題：開啟流程看到 code: 'offline' 會在網路恢復後自動再試。
// 不能反過來把沒見過的狀態碼當成沒設定：那句說明會叫人重跑 setup，所有連結就得重發。
const offline = () => Object.assign(new Error('連不到網站，網路恢復後會自動再試。'), { code: 'offline' });

export async function loadKeyFile() {
  let res, file;
  try { res = await fetch('key.json', { cache: 'no-store' }); } catch { throw offline(); }
  if (res.status === 404) throw missing();
  if (!res.ok) throw offline();
  try { file = await res.json(); } catch (error) { throw error instanceof SyntaxError ? missing() : offline(); }
  if (!validKeyFile(file)) throw new Error('key.json 是舊格式，請管理員在電腦上執行 npm run link -- add 後重新發布。');
  return file;
}

// 用網址金鑰（CryptoKey）打開 key.json 裡屬於這條連結的那一格；連結被移除時丟出 code: 'revoked'
export async function unlock(key) {
  const file = await loadKeyFile();
  const secrets = JSON.parse(await LinkKey.openAny(key, file.user.slots, USER_CONTEXT));
  return normalizeDataCredentials({ ...secrets, adminPublicKey: file.adminPublicKey });
}
