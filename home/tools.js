// 入口上的工具清單。要增加一個：照格式加一筆就好，順序就是畫面順序。
// href 用 # 開頭是這個頁面裡的畫面，其他是網址；outside: true 會另開一頁（不同網域）。
// art 是 200×150 的插圖，bg 是卡片底色，ink 是字色。
export const TOOLS = [
  { name: '隨身小老師', note: '拍題目，一步一步講解', href: 'https://caxer.github.io/teacher/', bg: '#2c4b3d', ink: '#fff',
    art: '<rect x="22" y="14" width="156" height="104" rx="7" fill="#3d6653" stroke="#d8b27a" stroke-width="8"/><g fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M50 92 82 42l32 50Z"/><path d="M132 50h26M145 37v26M132 82h26M132 94h26" stroke="#ffd54a"/></g><rect x="58" y="120" width="84" height="9" rx="4" fill="#d8b27a"/><rect x="66" y="113" width="22" height="7" rx="3" fill="#fff"/><rect x="100" y="113" width="16" height="7" rx="3" fill="#ffd54a"/>' },
  { name: '圖卡產生器', note: '一句話變成圖卡', href: '#cards', bg: '#ffd23f', ink: '#2b1510',
    art: '<g transform="rotate(-9 74 78)"><rect x="38" y="20" width="68" height="112" rx="8" fill="#fff"/><rect x="44" y="26" width="56" height="100" rx="4" fill="#a9dcf5"/><path d="M44 104q28-16 56 0v22H44Z" fill="#fff"/><circle cx="72" cy="90" r="17" fill="#ffe9d2"/><path d="m58 80 1-14 10 8ZM86 80l-1-14-10 8Z" fill="#ffe9d2"/><circle cx="66" cy="89" r="2.4"/><circle cx="78" cy="89" r="2.4"/><path d="M52 40h40M58 50h28" stroke="#d6455d" stroke-width="6" stroke-linecap="round"/></g><g transform="rotate(8 142 84)"><rect x="106" y="46" width="76" height="76" rx="8" fill="#fff"/><rect x="112" y="52" width="64" height="64" rx="4" fill="#ff9d4d"/><path d="M126 64h36" stroke="#fff" stroke-width="7" stroke-linecap="round"/><g fill="#e8307f"><path d="M144 110c-13-10-13-24 0-34 13 10 13 24 0 34Z"/><path d="M142 110c-16 0-23-9-24-20 14 0 22 8 24 20ZM146 110c16 0 23-9 24-20-14 0-22 8-24 20Z" fill="#ff8dba"/></g></g>' },
  { name: '全家紫微合盤', note: '看命盤、相處和運勢', href: 'https://caxer.github.io/ziwei/', bg: '#3a2168', ink: '#fff',
    art: '<g stroke="#b8a4e0" stroke-width="3"><path d="M58 36 142 46 154 108 52 114ZM58 36l96 72M142 46 52 114" fill="none"/></g><circle cx="58" cy="36" r="17" fill="#ff8466"/><circle cx="142" cy="46" r="13" fill="#f4eefc"/><circle cx="154" cy="108" r="12" fill="#ffd97a"/><circle cx="52" cy="114" r="13" fill="#f4eefc"/><g fill="#fff"><circle cx="22" cy="70" r="2.5"/><circle cx="100" cy="18" r="2.5"/><circle cx="182" cy="72" r="3"/><circle cx="102" cy="134" r="2.5"/><circle cx="180" cy="22" r="2"/></g>' },
  { name: '魔術方塊手冊', note: '看動畫學還原', href: 'https://claude.ai/artifact/MaeQSmQG76rmhNvP2CCFdo', outside: true, bg: '#1d6fd1', ink: '#fff',
    art: (() => {
      const q = (o, u, v, colors) => colors.map((c, i) => { const a = i % 3, b = Math.floor(i / 3), p = (s, t) => `${o[0] + u[0] * s + v[0] * t} ${o[1] + u[1] * s + v[1] * t}`;
        return `<path d="M${p(a + .07, b + .07)}L${p(a + .93, b + .07)}L${p(a + .93, b + .93)}L${p(a + .07, b + .93)}Z" fill="${c}"/>`; }).join('');
      const W = '#fff', R = '#e3342f', G = '#22a552', Y = '#ffd23f', O = '#ff8a1f';
      return '<path d="M100 10 157 40V104L100 136 43 104V40Z" fill="#14181f" stroke="#14181f" stroke-width="7" stroke-linejoin="round"/>'
        + q([100, 10], [19, 10], [-19, 10], [Y, Y, W, Y, Y, Y, O, Y, Y]) + q([43, 40], [19, 10], [0, 21.3], [G, R, G, G, G, G, G, G, W]) + q([100, 70], [19, -10], [0, 21.3], [R, R, G, O, R, R, R, R, R]);
    })() },
];
