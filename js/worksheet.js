// 考卷的純函式：整理 Claude 出的題目、排成 A4 頁面、產生 PDF 與 Word。畫面在 worksheet-ui.js。
import { texToText } from './rich.js';

export const MAX_PHOTOS = 8;
export const WORKSHEET_COUNTS = [10, 15, 20, 30];
const MAX_QUESTIONS = 120; // 保留原題時，8 張照片的題目都要放得下
export const OPTION_LABELS = ['A', 'B', 'C', 'D', 'E', 'F'];
// 選項代號：A. A) A、 (A) （Ａ） (1) ①。句點後面接英文字母的不算（a.m.、A.D.）。
const LABEL = /^[(（]\s*([A-Fa-fＡ-Ｆａ-ｆ1-6１-６])\s*[)）]\s*|^([A-Fa-fＡ-Ｆａ-ｆ])(?:[.．](?![A-Za-z.])|[)）、])\s*|^([①-⑥])\s*/;
const BARE_LABEL = /^[(（]?\s*([A-Fa-fＡ-Ｆａ-ｆ1-6１-６①-⑥])\s*[)）.．、]?$/;
const labelIndex = c => { c = c.normalize('NFKC').toUpperCase(); return /\d/.test(c) ? Number(c) - 1 : OPTION_LABELS.indexOf(c); };
const labelOf = s => { const m = LABEL.exec(s); return m && { index: labelIndex(m[1] || m[2] || m[3]), rest: s.slice(m[0].length) }; };
// 每個選項都依序帶自己的代號才拿掉，E. coli、e.g. 這種開頭不會被砍。
const unlabel = options => options.length && options.every((option, i) => labelOf(option)?.index === i)
  ? options.map(option => labelOf(option).rest || option) : options;
// 答案可能是選項全文、裸代號（B、(B)、②）或帶代號的全文（B. 乙）。
// 先找完全相同的選項，再看代號；只差大小寫的比對要唯一命中才算（大小寫題的選項只差在大小寫）。
function answerIndex(answer, options) {
  const exact = options.indexOf(answer);
  if (exact >= 0) return exact;
  const bare = BARE_LABEL.exec(answer);
  if (bare && !(/\d/.test(bare[1].normalize('NFKC')) && options.some(option => /^\d/.test(option)))) {
    const i = labelIndex(bare[1]);
    return i < options.length ? i : -1;
  }
  const rest = labelOf(answer)?.rest;
  if (rest && options.includes(rest)) return options.indexOf(rest);
  const loose = target => { const hits = options.flatMap((option, i) => same(option, target) ? [i] : []); return hits.length === 1 ? hits[0] : -1; };
  const named = loose(answer);
  return named >= 0 || !rest ? named : loose(rest);
}

// 模型偶爾把數字題的選項或答案寫成 JSON 數字，照樣當文字
const text = value => typeof value === 'string' ? value
  : (typeof value === 'number' && Number.isFinite(value)) || typeof value === 'boolean' ? String(value) : '';
// 考卷提示詞不用 LaTeX，$ 多半是金額（$3、NT$250）：只有帶 \指令或中間沒有空白的 $…$ 才當數學式轉成純文字。
const TEX = /\\[a-zA-Z]+/;
const untex = s => {
  s = s.replace(/\$\$?([^$]+?)\$\$?/g, (all, inner) => TEX.test(inner) || !/\s/.test(inner) ? texToText(inner.trim()) : all);
  return TEX.test(s) ? texToText(s) : s;
};
const plain = (value, max) => Array.from(untex(text(value)).replaceAll('**', '').trim()).slice(0, max).join('');
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

// → 題目；缺題目或答案回傳 null（略過）。選項對不上（複選、超過 6 個、重複、答案不在選項裡）時改成問答題：
// 選項照列在題目下面，答案照原樣，其他題不受影響。
function parseQuestion(raw) {
  const question = plain(raw?.question, 800), answer = plain(raw?.answer, 400);
  if (!question || !answer) return null;
  const options = unlabel((Array.isArray(raw?.options) ? raw.options : []).map(option => plain(option, 400)).filter(Boolean));
  if (!options.length) return { question, options, answer, correct: -1 };
  const correct = answerIndex(answer, options);
  if (options.length >= 2 && options.length <= OPTION_LABELS.length && new Set(options).size === options.length && correct >= 0) {
    return { question, options, answer: options[correct], correct };
  }
  const listed = options.map((option, i) => `${LETTERS[i] ?? i + 1}. ${option}`).join('　');
  return { question: `${question}\n${listed}`, options: [], answer, correct: -1, written: true };
}

export function parseWorksheet(value, context = {}) {
  const error = plain(value?.error, 200);
  if (error) throw new Error(error);
  let left = MAX_QUESTIONS, skipped = 0, written = 0, dropped = 0, longPassage = 0;
  const sections = (Array.isArray(value?.sections) ? value.sections : []).map(section => {
    const questions = [], raws = Array.isArray(section?.questions) ? section.questions : [];
    for (const [i, raw] of raws.entries()) {
      if (questions.length >= left) { dropped += raws.length - i; break; }
      const q = parseQuestion(raw);
      if (!q) { skipped++; continue; }
      if (q.written) { written++; delete q.written; }
      questions.push(q);
    }
    left -= questions.length;
    const passage = plain(section?.passage, 4000);
    if (plain(section?.passage) !== passage) longPassage++;
    return { title: plain(section?.title, 60), passage, questions };
  }).filter(section => section.questions.length || section.passage);
  const total = sections.reduce((n, section) => n + section.questions.length, 0);
  if (!total) throw new Error(skipped ? '考卷的題目都缺少答案，請重新出題。' : '考卷沒有題目，請重新出題。');
  const notice = [
    skipped && `${skipped} 題缺少答案，已略過`,
    written && `${written} 題選項對不上，改成問答題`,
    dropped && `超過 ${MAX_QUESTIONS} 題，後面 ${dropped} 題沒有收錄`,
    longPassage && '有課文太長，只收前 4000 字',
    context?.mode === 'new' && Number.isFinite(Number(context?.count)) && total < Number(context.count)
      && `只出了 ${total} 題（要 ${context.count} 題）`,
  ].filter(Boolean).join('；');
  return { title: plain(value?.title, 40) || '考卷', subject: plain(value?.subject, 12), sections, notice: notice && `${notice}。` };
}

/* ---------- A4 排版（150 dpi） ---------- */

export const PAGE = { w: 1240, h: 1754, margin: 110 };
const SIZE = { title: 50, section: 36, body: 32, small: 24 };
const INK = '#1e2924', MUTED = '#5d6c64', RULE = '#9aa8a0', ACCENT = '#2c6a4f';
const CJK = '\\u2E80-\\u9FFF\\uF900-\\uFAFF\\uFF00-\\uFFEF\\u3000-\\u303F';
const TOKENS = new RegExp(`[${CJK}]|\\s+|[^\\s${CJK}]+`, 'g');

// 英文整字換行、中文逐字換行；比一行還長的字才拆開。
export function wrapText(text, width, measure) {
  const lines = [];
  for (const paragraph of String(text).split('\n')) {
    let line = '';
    for (const token of paragraph.match(TOKENS) || []) {
      if (measure((line + token).trimEnd()) <= width) { line += token; continue; }
      if (line.trim()) lines.push(line.trimEnd());
      line = '';
      if (!token.trim()) continue;
      for (const char of token) {
        if (line && measure(line + char) > width) { lines.push(line); line = ''; }
        line += char;
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

const questionTotal = sheet => sheet.sections.reduce((sum, section) => sum + section.questions.length, 0);

// measure(text, size, bold) → 寬度。回傳每頁的繪圖指令，畫布和測試共用。
export function layoutWorksheet(sheet, measure, { answers = true } = {}) {
  const left = PAGE.margin, right = PAGE.w - PAGE.margin, width = right - left, bottom = PAGE.h - PAGE.margin - 40;
  const lineHeight = size => Math.round(size * 1.45);
  const text = (s, x, y, size = SIZE.body, { bold = false, color = INK } = {}) => ({ type: 'text', s, x, y, size, bold, color });
  const rule = (x1, y1, x2, y2 = y1, color = RULE, lineWidth = 2) => ({ type: 'line', x1, y1, x2, y2, color, width: lineWidth });
  const wrap = (s, w, size = SIZE.body, bold = false) => wrapText(s, w, part => measure(part, size, bold));
  const digits = '0'.repeat(Math.max(2, String(questionTotal(sheet)).length));

  const titleBlock = (title, size) => {
    const lines = wrap(title, width, size, true), h = lines.length * lineHeight(size) + 16;
    return { h, keep: true, ops: top => lines.map((line, i) => text(line, (PAGE.w - measure(line, size, true)) / 2, top + size + i * lineHeight(size), size, { bold: true })) };
  };
  const nameBlock = () => ({ h: 104, ops: top => ['姓名', '日期', '得分'].flatMap((label, i) => {
    const x = left + i * width / 3, y = top + 60, end = x + measure(label, SIZE.body) + 12;
    return [text(label, x, y), rule(end, y + 6, x + width / 3 - 28)];
  }) });
  const sectionBlock = title => {
    const lines = wrap(title, width, SIZE.section, true), h = 28 + lines.length * lineHeight(SIZE.section) + 22;
    return { h, keep: true, ops: top => [
      ...lines.map((line, i) => text(line, left, top + 28 + SIZE.section + i * lineHeight(SIZE.section), SIZE.section, { bold: true, color: ACCENT })),
      rule(left, top + h - 10, right, top + h - 10, ACCENT, 3),
    ] };
  };
  const passageBlocks = passage => wrap(passage, width - 32).map(line => ({
    h: lineHeight(SIZE.body), ops: top => [rule(left + 4, top, left + 4, top + lineHeight(SIZE.body), '#c5d6cb', 6), text(line, left + 32, top + SIZE.body)],
  }));
  const questionBlock = (q, number) => {
    const choice = q.options.length > 0;
    const prefix = choice ? `(      ) ${number}.` : `${number}.`;
    const indent = Math.ceil(measure(choice ? `(      ) ${digits}. ` : `${digits}. `, SIZE.body));
    const lines = wrap(q.question, width - indent), lh = lineHeight(SIZE.body), area = width - indent;
    const labelled = q.options.map((option, i) => `${OPTION_LABELS[i]}. ${option}`);
    const columns = [labelled.length, 2].find(n => labelled.every(label => measure(label, SIZE.body) <= area / n - 16)) || 1;
    const optionLines = columns > 1 ? labelled.map(label => [label]) : labelled.map(label => wrap(label, area));
    const rows = columns > 1 ? Math.ceil(labelled.length / columns) : optionLines.flat().length;
    const writeLine = !choice && !q.question.includes('__');
    // 逐行的小區塊：整題放得進一頁就整題一起換頁，比一頁還高才逐行換頁（見 place）
    const parts = [
      ...lines.map((line, i) => ({ h: lh, ops: top => [...(i ? [] : [text(prefix, left, top + SIZE.body)]), text(line, left + indent, top + SIZE.body)] })),
      ...(columns > 1
        ? Array.from({ length: rows }, (_, r) => ({ h: lh, ops: top => labelled.slice(r * columns, (r + 1) * columns)
          .map((label, c) => text(label, left + indent + c * area / columns, top + SIZE.body)) }))
        : optionLines.flat().map(line => ({ h: lh, ops: top => [text(line, left + indent, top + SIZE.body)] }))),
      ...(writeLine ? [{ h: 70, ops: top => [rule(left + indent, top + SIZE.body + 58, right)] }] : []),
      { h: 30, ops: () => [] },
    ];
    return group(parts);
  };
  const group = parts => ({ parts, h: parts.reduce((sum, part) => sum + part.h, 0), ops: top => parts.flatMap(part => { const ops = part.ops(top); top += part.h; return ops; }) });
  const answerBlock = (q, number) => {
    const label = q.correct >= 0 ? `${OPTION_LABELS[q.correct]}. ${q.answer}` : q.answer;
    const indent = Math.ceil(measure(`${digits}. `, SIZE.body)), lines = wrap(label, width - indent), lh = lineHeight(SIZE.body);
    return { h: lines.length * lh + 8, ops: top => [text(`${number}.`, left, top + SIZE.body), ...lines.map((line, i) => text(line, left + indent, top + SIZE.body + i * lh))] };
  };

  const pages = [[]];
  let y = PAGE.margin;
  const place = blocks => blocks.forEach((block, i) => {
    if (block.parts && block.h > bottom - PAGE.margin) return place(block.parts); // 比一頁還高：逐行放
    const need = block.h + (block.keep ? blocks[i + 1]?.h || 0 : 0);
    if (y + need > bottom && y > PAGE.margin) { pages.push([]); y = PAGE.margin; }
    pages.at(-1).push(...block.ops(y));
    y += block.h;
  });

  let number = 0;
  place([titleBlock(sheet.title, SIZE.title), nameBlock(), ...sheet.sections.flatMap(section => [
    ...(section.title ? [sectionBlock(section.title)] : []),
    ...(section.passage ? [...passageBlocks(section.passage), { h: 24, ops: () => [] }] : []),
    ...section.questions.map(q => questionBlock(q, ++number)),
  ])]);
  if (answers) {
    pages.push([]); y = PAGE.margin; number = 0;
    // 只有課文的單元沒有答案，答案頁不放它的標題
    place([titleBlock(`${sheet.title}　答案`, SIZE.title), ...sheet.sections.filter(section => section.questions.length).flatMap(section => [
      ...(section.title ? [sectionBlock(section.title)] : []),
      ...section.questions.map(q => answerBlock(q, ++number)),
    ])]);
  }
  return pages.map((ops, i) => {
    const footer = `${i + 1} / ${pages.length}`;
    return [...ops, text(footer, (PAGE.w - measure(footer, SIZE.small)) / 2, PAGE.h - 70, SIZE.small, { color: MUTED })];
  });
}

/* ---------- PDF：每頁一張 JPEG，中文不必內嵌字型 ---------- */

function concat(chunks) {
  const out = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) { out.set(chunk, at); at += chunk.length; }
  return out;
}

export function buildPdf(images) {
  // exportJPEG 在不支援 JPEG 的瀏覽器會回 PNG；DCTDecode 只能裝 JPEG。
  for (const image of images) {
    if (!image.bytes || image.bytes.length < 2 || image.bytes[0] !== 0xFF || image.bytes[1] !== 0xD8)
      throw new Error('這個瀏覽器無法產生 PDF，請改存 Word');
  }
  const encoder = new TextEncoder(), chunks = [], offsets = [];
  let length = 0;
  const add = data => { const bytes = typeof data === 'string' ? encoder.encode(data) : data; chunks.push(bytes); length += bytes.length; };
  const object = (id, ...parts) => { offsets[id] = length; add(`${id} 0 obj\n`); parts.forEach(add); add('\nendobj\n'); };
  add('%PDF-1.4\n');
  const kids = images.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, `<< /Type /Pages /Kids [${kids}] /Count ${images.length} >>`);
  images.forEach((image, i) => {
    const id = 3 + i * 3, content = 'q 595.28 0 0 841.89 0 0 cm /Im0 Do Q';
    object(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`);
    object(id + 1, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    object(id + 2, `<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.bytes.length} >>\nstream\n`, image.bytes, '\nendstream');
  });
  const start = length, count = images.length * 3 + 3;
  add(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let id = 1; id < count; id++) add(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  add(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  return concat(chunks);
}

/* ---------- Word：不壓縮的 zip，不需要外部套件 ---------- */

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc32(bytes) {
  let crc = 0xFFFFFFFF;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
export function zipStore(files) {
  const encoder = new TextEncoder(), body = [], directory = [];
  let offset = 0;
  const header = (size, write) => { const bytes = new Uint8Array(size); write(new DataView(bytes.buffer)); return bytes; };
  for (const [name, content] of files) {
    const nameBytes = encoder.encode(name), data = encoder.encode(content), crc = crc32(data);
    const common = (view, at) => {
      view.setUint16(at, 20, true); view.setUint16(at + 2, 0x0800, true); view.setUint16(at + 4, 0, true);
      view.setUint16(at + 6, 0, true); view.setUint16(at + 8, 0x21, true); view.setUint32(at + 10, crc, true);
      view.setUint32(at + 14, data.length, true); view.setUint32(at + 18, data.length, true); view.setUint16(at + 22, nameBytes.length, true);
    };
    const local = header(30, view => { view.setUint32(0, 0x04034b50, true); common(view, 4); });
    directory.push(header(46, view => {
      view.setUint32(0, 0x02014b50, true); view.setUint16(4, 20, true); common(view, 6); view.setUint32(42, offset, true);
    }), nameBytes);
    body.push(local, nameBytes, data);
    offset += local.length + nameBytes.length + data.length;
  }
  const size = directory.reduce((sum, chunk) => sum + chunk.length, 0);
  const end = header(22, view => {
    view.setUint32(0, 0x06054b50, true); view.setUint16(8, files.length, true); view.setUint16(10, files.length, true);
    view.setUint32(12, size, true); view.setUint32(16, offset, true);
  });
  return concat([...body, ...directory, end]);
}

// XML 1.0 不接受控制字元、U+FFFE/U+FFFF 與落單的 surrogate；emoji 等代理對要留著。
const XML_CHAR = cp => cp === 9 || cp === 10 || cp === 13 || cp >= 0x20 && cp <= 0xD7FF
  || cp >= 0xE000 && cp <= 0xFFFD || cp >= 0x10000 && cp <= 0x10FFFF;
const xml = value => Array.from(String(value)).filter(c => XML_CHAR(c.codePointAt(0))).join('')
  .replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
function run(value, { bold = false, size = 28, color = '' } = {}) {
  const props = `<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="Microsoft JhengHei" w:cs="Arial"/>${bold ? '<w:b/>' : ''}${color ? `<w:color w:val="${color}"/>` : ''}<w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr>`;
  const inner = String(value).split(/(\n|\t)/).map(part => part === '\n' ? '<w:br/>' : part === '\t' ? '<w:tab/>' : part ? `<w:t xml:space="preserve">${xml(part)}</w:t>` : '').join('');
  return `<w:r>${props}${inner}</w:r>`;
}
function paragraph(runs, { keep = false, pageBreak = false, border = '', shade = false, tabs = [], before = 0, after = 120, left = 0, hanging = 0, center = false } = {}) {
  return `<w:p><w:pPr>${keep ? '<w:keepNext/>' : ''}<w:keepLines/>${pageBreak ? '<w:pageBreakBefore/>' : ''}${border ? `<w:pBdr>${border}</w:pBdr>` : ''}${shade ? '<w:shd w:val="clear" w:color="auto" w:fill="EEF4F0"/>' : ''}${tabs.length ? `<w:tabs>${tabs.map(pos => `<w:tab w:val="left" w:pos="${pos}"/>`).join('')}</w:tabs>` : ''}<w:spacing w:before="${before}" w:after="${after}"/>${left ? `<w:ind w:left="${left}"${hanging ? ` w:hanging="${hanging}"` : ''}/>` : ''}${center ? '<w:jc w:val="center"/>' : ''}</w:pPr>${[].concat(runs).join('')}</w:p>`;
}

const DOCX_TEXT_WIDTH = 9638; // A4 寬 11906 減左右邊界各 1134

export function buildDocx(sheet, { answers = true } = {}) {
  const line = '<w:bottom w:val="single" w:sz="6" w:space="1" w:color="9AA8A0"/>';
  const heading = title => paragraph(run(title, { bold: true, size: 32, color: '2C6A4F' }), { keep: true, before: 280, after: 120, border: '<w:bottom w:val="single" w:sz="12" w:space="2" w:color="2C6A4F"/>' });
  const body = [
    paragraph(run(sheet.title, { bold: true, size: 44 }), { center: true, keep: true }),
    paragraph(run('姓名：____________\t日期：____________\t得分：________'), { tabs: [3400, 6800], after: 200 }),
  ];
  let number = 0;
  const wide = questionTotal(sheet) >= 100 ? 160 : 0; // 三位數題號要多留一點縮排
  for (const section of sheet.sections) {
    if (section.title) body.push(heading(section.title));
    if (section.passage) body.push(paragraph(run(section.passage), { shade: true, before: 60, after: 200, border: '<w:left w:val="single" w:sz="24" w:space="8" w:color="C5D6CB"/>' }));
    for (const q of section.questions) {
      number++;
      const choice = q.options.length > 0, indent = (choice ? 1400 : 560) + wide;
      body.push(paragraph(run(`${choice ? '(        ) ' : ''}${number}.\t${q.question}`), { keep: choice, tabs: [indent], left: indent, hanging: indent, before: 120, after: 80 }));
      if (choice) {
        const labelled = q.options.map((option, i) => `${OPTION_LABELS[i]}. ${option}`);
        // 14 pt 的英文約 150 twips 一字、中文 280，再留 250 twips 邊；放不進同一欄就一行一個選項，且不跨頁。
        const column = Math.floor((DOCX_TEXT_WIDTH - indent) / labelled.length);
        const fits = labelled.every(label => [...label].reduce((sum, c) => sum + (c.charCodeAt(0) > 0x2E7F ? 280 : 150), 0) <= column - 250);
        if (fits) body.push(paragraph(run(labelled.join('\t')), { left: indent, tabs: labelled.slice(1).map((_, i) => indent + (i + 1) * column) }));
        else labelled.forEach((label, i) => body.push(paragraph(run(label), { left: indent, after: 40, keep: i < labelled.length - 1 })));
      } else if (!q.question.includes('__')) body.push(paragraph(run(' '), { left: indent, border: line, after: 160 }));
    }
  }
  if (answers) {
    number = 0;
    body.push(paragraph(run(`${sheet.title}　答案`, { bold: true, size: 44 }), { center: true, pageBreak: true, keep: true }));
    for (const section of sheet.sections.filter(section => section.questions.length)) {
      if (section.title) body.push(heading(section.title));
      for (const q of section.questions) {
        number++;
        body.push(paragraph(run(`${number}.\t${q.correct >= 0 ? `${OPTION_LABELS[q.correct]}. ` : ''}${q.answer}`, { size: 26 }), { tabs: [560 + wide], left: 560 + wide, hanging: 560 + wide, after: 0 }));
      }
    }
  }
  const page = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr>';
  return zipStore([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
    ['word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body.join('')}${page}</w:body></w:document>`],
  ]);
}
