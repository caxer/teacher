// 文字排版：$…$ 是數學式（MathJax 轉成 SVG），**…** 是黃色重點，其他照原樣。
// 黑板右邊的算式區用 HTML，左邊的畫布標籤用 SVG。MathJax 載好之前與載不到時用純文字近似。

const NS = 'http://www.w3.org/2000/svg';
const CJK = /[⺀-鿿豈-﫿＀-￯　-〿]/;

let mathjax = null; // 載入成功後是 window.MathJax
let loading = null, settle;
// MathJax 載好前用純文字畫的元素 → 當時的內容；載完後沒被換掉的重畫一次。載完（成功或失敗）後是 null
let waiting = new Map();

/** MathJax 載好（true）或載不到（false）；本身不會開始載入。 */
export const mathReady = new Promise(resolve => { settle = resolve; });

/**
 * MathJax 完整版（2.2MB，npm run build:mathjax）第一次遇到數學式才載入；同源，不從 CDN 動態抓擴充。
 * 拍照列題時先呼叫，等 Claude 的時間就載好了。網址照 importmap 解析：發布時帶它自己的內容雜湊，沒改就沿用快取。
 */
export function loadMath() {
  if (loading || typeof document === 'undefined') return;
  loading = new Promise(resolve => {
    window.MathJax = {
      tex: {
        // html（\class、\style）、bbox（可帶任意 CSS）、require（\require{html} 會再打開）都用不到，關掉；\href 屬 base，輸出後再拆掉（見 inert）
        packages: { '[+]': ['color', 'cancel'], '[-]': ['html', 'bbox', 'require'] },
        inlineMath: [], displayMath: [],
        macros: {
          hl: ['{\\color[RGB]{255,213,74}{#1}}', 1],
          red: ['{\\color[RGB]{255,154,143}{#1}}', 1],
          blue: ['{\\color[RGB]{140,203,255}{#1}}', 1],
          green: ['{\\color[RGB]{179,236,159}{#1}}', 1],
          orange: ['{\\color[RGB]{255,176,103}{#1}}', 1],
          degree: '^{\\circ}',
        },
      },
      svg: { fontCache: 'local' },
      options: { enableMenu: false },
      startup: {
        typeset: false,
        ready() {
          window.MathJax.startup.defaultReady();
          window.MathJax.startup.promise.then(() => {
            mathjax = window.MathJax;
            document.head.append(mathjax.svgStylesheet());
            labelCache.clear();
            resolve(true);
          }, () => resolve(false));
        },
      },
    };
    const s = document.createElement('script');
    const src = './vendor/mathjax-tex-svg-full.js';
    s.src = import.meta.resolve?.(src) ?? new URL(src, import.meta.url).href;
    s.async = true;
    s.onerror = () => resolve(false);
    document.head.append(s);
  });
  loading.then(ok => {
    const drawn = waiting;
    waiting = null;
    if (ok) for (const [el, { text, nodes }] of drawn) {
      if (el.childNodes.length === nodes.length && nodes.every((node, i) => el.childNodes[i] === node)) renderRich(el, text);
    }
    settle(ok);
  });
}

/* ---------- 切段 ---------- */

// 金額（$350、NT$350、\$350）不是數學式：收尾的 $ 後面不會接數字；數字開頭、沒有指令也沒有等號，
// 中間卻斷句或收尾前是空白的（「$350，買$x$件」），是金額後面另有數學式。
const MATH = /\\\$|\$\$([\s\S]+?)\$\$|\$(?!\d[^$\\=]*(?:\s|[\n，。；！？](?!\d)[^$\\=]*)\$)((?:\\[\s\S]|[^$\\])+)\$(?!\d)|\\\(([\s\S]+?)\\\)/g;
const asText = s => ({ math: false, s: s.replaceAll('\\$', '$') });

// "一份：$24 \div 8 = 3$ 公分" → [{math:false,s:'一份：'},{math:true,s:'24 \div 8 = 3'},{math:false,s:' 公分'}]
export function splitMath(text) {
  const s = String(text ?? '');
  const parts = [];
  let last = 0;
  for (const m of s.matchAll(MATH)) {
    if (m[0] === '\\$') continue;
    if (m.index > last) parts.push(asText(s.slice(last, m.index)));
    parts.push({ math: true, s: (m[1] ?? m[2] ?? m[3]).trim() });
    last = m.index + m[0].length;
  }
  if (last < s.length) parts.push(asText(s.slice(last)));
  // 忘了加 $ 的 LaTeX：沒有中文的那幾段裡有 \指令，就當成數學式
  if (!parts.some(p => p.math) && /\\[a-zA-Z]+/.test(s)) {
    return s.split(/([⺀-鿿豈-﫿＀-￯　-〿]+)/).filter(Boolean)
      .map(seg => !CJK.test(seg) && /\\[a-zA-Z]+|[\^_]/.test(seg) ? { math: true, s: seg } : asText(seg));
  }
  return parts.filter(p => p.s !== '');
}

// MathJax 不在時的純文字近似
export function texToText(tex) {
  let s = String(tex);
  for (let i = 0; i < 4; i++) {
    s = s.replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '$1/$2')
      .replace(/\\sqrt\s*\{([^{}]*)\}/g, '√($1)')
      .replace(/\\(?:boxed|text|mathrm|textbf|mathbf|hl|red|blue|green|orange|overline|cancel)\s*\{([^{}]*)\}/g, '$1');
  }
  const SYM = {
    times: '×', div: '÷', cdot: '·', pm: '±', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠',
    approx: '≈', pi: 'π', angle: '∠', triangle: '△', circ: '°', degree: '°', therefore: '∴', because: '∵',
    perp: '⊥', parallel: '∥', cong: '≅', sim: '∼', rightarrow: '→', to: '→', Rightarrow: '⇒', infty: '∞',
    alpha: 'α', beta: 'β', theta: 'θ', quad: ' ', qquad: '  ',
  };
  return s.replace(/\^\{?\\circ\}?/g, '°').replace(/\^\{?2\}?/g, '²').replace(/\^\{?3\}?/g, '³')
    .replace(/\\left|\\right/g, '').replace(/\\[,;:! ]/g, ' ').replaceAll('\\$', '$')
    .replace(/\\([a-zA-Z]+)/g, (_, c) => SYM[c] ?? c)
    .replace(/[{}]/g, '');
}

/* ---------- MathJax ---------- */

const mathCache = new Map();

// AI 寫的 \color{red} 這類顏色名稱，換成黑板上的粉筆色
const CHALK_RGB = { red: '255,154,143', blue: '140,203,255', green: '179,236,159', yellow: '255,213,74', orange: '255,176,103' };
const chalkColors = tex => tex.replace(/\\(color|textcolor)\{(red|blue|green|yellow|orange)\}/g, (_, cmd, c) => `\\${cmd}[RGB]{${CHALK_RGB[c]}}`);

// AI 或紀錄寫的 \href{javascript:…} 會變成可點的連結：只留圖形，拆掉連結、事件屬性與對外網址
// （字形用 <use xlink:href="#MJX-…"> 參照，# 開頭的要留著）
function inert(node) {
  for (const a of node.querySelectorAll('a')) a.replaceWith(...a.childNodes);
  for (const el of [node, ...node.querySelectorAll('*')]) {
    for (const { name, value } of [...el.attributes]) {
      if (/^on/i.test(name) || (/href$/i.test(name) && !value.startsWith('#'))) el.removeAttribute(name);
    }
  }
  return node;
}

// 一段 LaTeX → MathJax 的 <mjx-container>（每次給一份複本）；失敗回傳 null
function mathContainer(tex) {
  if (!mathjax) { loadMath(); return null; }
  tex = chalkColors(tex);
  let node = mathCache.get(tex);
  if (node === undefined) {
    try {
      node = inert(mathjax.tex2svg(tex, { display: false }));
      if (node.querySelector('[data-mjx-error], merror, [data-mml-node="merror"]')) node = null;
    } catch { node = null; }
    mathCache.set(tex, node);
  }
  return node ? node.cloneNode(true) : null;
}

/* ---------- HTML ---------- */

function textNodes(s, hlClass = 'hl') {
  const out = [];
  s.split(/\*\*/).forEach((seg, i) => {
    if (!seg) return;
    const lines = seg.split('\n');
    const frag = [];
    lines.forEach((line, j) => {
      if (j) frag.push(document.createElement('br'));
      if (line) frag.push(document.createTextNode(line));
    });
    if (i % 2) {
      const b = document.createElement('b');
      b.className = hlClass;
      b.append(...frag);
      out.push(b);
    } else out.push(...frag);
  });
  return out;
}

export function renderRich(el, text) {
  const nodes = [];
  let plain = false;
  for (const p of splitMath(text)) {
    if (!p.math) { nodes.push(...textNodes(p.s)); continue; }
    const m = mathContainer(p.s);
    if (m) nodes.push(m);
    else {
      plain = true;
      const span = document.createElement('span');
      span.className = 'tex-fallback';
      span.textContent = texToText(p.s);
      nodes.push(span);
    }
  }
  el.replaceChildren(...nodes);
  if (plain && waiting) waiting.set(el, { text, nodes });
  else waiting?.delete(el);
  return el;
}

/* ---------- SVG 標籤 ---------- */

let measurer = null;
const labelCache = new Map();

function getMeasurer() {
  if (measurer?.isConnected) return measurer;
  measurer = document.createElementNS(NS, 'svg');
  measurer.setAttribute('class', 'fig measure');
  measurer.setAttribute('aria-hidden', 'true');
  measurer.style.cssText = 'position:absolute;left:-9999px;top:0;width:200px;height:200px;visibility:hidden;pointer-events:none';
  document.body.append(measurer);
  return measurer;
}

if (typeof document !== 'undefined' && document.fonts) {
  document.fonts.addEventListener?.('loadingdone', () => labelCache.clear());
}

// 文字 → { node, w, h }：node 是一個 <g>，內容的中心在 (0,0)；單位跟畫布一樣
export function svgLabel(text, size = 4) {
  const key = `${size}|${text}`;
  let hit = labelCache.get(key);
  if (!hit) {
    hit = buildLabel(String(text ?? ''), size);
    labelCache.set(key, hit);
  }
  return { node: hit.node.cloneNode(true), w: hit.w, h: hit.h };
}

function buildLabel(text, size) {
  const host = getMeasurer();
  const outer = document.createElementNS(NS, 'g');
  outer.setAttribute('class', 'lbl');
  const inner = document.createElementNS(NS, 'g');
  outer.append(inner);
  host.append(outer);
  const ex = size * 0.47;
  let x = 0, top = -size * 0.82, bottom = size * 0.28;
  for (const p of splitMath(text)) {
    if (p.math) {
      const c = mathContainer(p.s);
      const svg = c?.querySelector('svg');
      if (svg) {
        const wEx = parseFloat(svg.getAttribute('width')) || 0;
        const hEx = parseFloat(svg.getAttribute('height')) || 0;
        const va = parseFloat((svg.getAttribute('style') || '').match(/vertical-align:\s*(-?[\d.]+)ex/)?.[1] || '0');
        const y = -va * ex - hEx * ex;
        svg.removeAttribute('style');
        svg.setAttribute('x', x);
        svg.setAttribute('y', y);
        svg.setAttribute('width', wEx * ex);
        svg.setAttribute('height', hEx * ex);
        svg.setAttribute('class', 'math');
        inner.append(svg);
        x += wEx * ex;
        top = Math.min(top, y);
        bottom = Math.max(bottom, y + hEx * ex);
        continue;
      }
    }
    const raw = p.math ? texToText(p.s) : p.s;
    raw.replace(/\n/g, ' ').split(/\*\*/).forEach((seg, i) => {
      if (!seg) return;
      const t = document.createElementNS(NS, 'text');
      t.setAttribute('x', x);
      t.setAttribute('y', 0);
      t.setAttribute('font-size', size);
      t.setAttribute('class', i % 2 ? 'tx hl' : 'tx');
      t.textContent = seg;
      inner.append(t);
      let w = 0;
      try { w = t.getComputedTextLength(); } catch { /* 量不到就估 */ }
      if (!w) w = [...seg].reduce((n, ch) => n + (CJK.test(ch) ? size : size * 0.55), 0);
      x += w;
    });
  }
  inner.setAttribute('transform', `translate(${(-x / 2).toFixed(3)} ${(-(top + bottom) / 2).toFixed(3)})`);
  outer.remove();
  return { node: outer, w: x, h: bottom - top };
}
