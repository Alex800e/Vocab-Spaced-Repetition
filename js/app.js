'use strict';
var APP_VERSION = 'v31';

// ==========================================
// 定数・記憶モデル
//   ビョーク夫妻の「記憶の二元理論」をもとにした2つの値
//   ・定着度 B（貯蔵強度）… 覚えたては低く、復習するたびに積み上がる。下がらない
//   ・思い出しやすさ R（検索強度）… 学習直後は100%、時間とともに下がる  R = exp(-t / S)
//       t:最後の学習からの経過時間(時間)  S:忘れにくさ(時間)。定着度 B が高いほど S が大きい
// ==========================================
const H = 3600000;                 // 1時間(ms)
const B0 = 0.12;                   // 1回目の学習直後の定着度（12%からスタート）
const sOf = B => 12 * Math.exp(5.2 * B);   // 定着度 B のときの「忘れにくさ S」(時間)
const S0 = sOf(B0);                // 学習直後の S（約22時間）
const THRESH = 0.7;                // 思い出しやすさがこれを下回ったら復習対象（忘却テスト）
const STORAGE_KEY = 'kb7_state_v1';

const MODES = [
  { key: 'card', label: 'カード' },
  { key: 'tap',  label: '並び替え' },
  { key: 'fill', label: '文字埋め' },
  { key: 'hint', label: '最初の文字ヒント＋タイピング' },
  { key: 'type', label: '完全タイピング' }
];
const MODE_LABEL = {};
MODES.forEach(m => MODE_LABEL[m.key] = m.label);
MODE_LABEL.copy = '英語タイピング';
MODE_LABEL.copy_ja = '日本語タイピング';
MODE_LABEL.copy_en_ja = '1単語毎に英語→日本語タイピング';
MODE_LABEL.copy_ja_en = '1単語毎に日本語→英語タイピング';
MODE_LABEL.match = '意味クイズ';
MODE_LABEL.custom = 'カスタム復習';

const DEFAULT_COPY_COUNT = 1;
const MIN_COPY_COUNT = 1;
const MAX_COPY_COUNT = 20;
const COPY_COUNT_PRESETS = [1, 2, 3, 5];
const DEFAULT_RETRY_COUNT = 0;
const MIN_RETRY_COUNT = 0;
const MAX_RETRY_COUNT = 20;

const COPY_MODES = {
  copy:       { short: '英語タイピング',     label: '英語タイピング',                   rowLabel: '英語タイピング回数：',         settingId: 'enCopyCount',   unit: ['en'],       desc: '英語を打つ',         learnProp: 'learnCopyCount',     reviewProp: 'reviewCopyCount',     legacyProp: 'enCopyCount' },
  copy_ja:    { short: '日本語タイピング',   label: '日本語タイピング',                 rowLabel: '日本語タイピング回数：',       settingId: 'jaCopyCount',   unit: ['ja'],       desc: '日本語を打つ',       learnProp: 'learnJaCopyCount',   reviewProp: 'reviewJaCopyCount',   legacyProp: 'jaCopyCount' },
  copy_en_ja: { short: '1語毎 英語→日本語', label: '1単語毎に英語→日本語タイピング', rowLabel: '1語毎 英語→日本語回数：',     settingId: 'enJaCopyCount', unit: ['en', 'ja'], desc: '英語→日本語を打つ', learnProp: 'learnEnJaCopyCount', reviewProp: 'reviewEnJaCopyCount' },
  copy_ja_en: { short: '1語毎 日本語→英語', label: '1単語毎に日本語→英語タイピング', rowLabel: '1語毎 日本語→英語回数：',     settingId: 'jaEnCopyCount', unit: ['ja', 'en'], desc: '日本語→英語を打つ', learnProp: 'learnJaEnCopyCount', reviewProp: 'reviewJaEnCopyCount' }
};
const COPY_STEP_KEYS = ['copy', 'copy_ja', 'copy_en_ja', 'copy_ja_en'];
const isCopyStep = k => !!COPY_MODES[k];

const STUDY_STEPS = [
  { key: 'copy',       label: '英語タイピング',                   short: '英語タイピング' },
  { key: 'copy_ja',    label: '日本語タイピング',                 short: '日本語タイピング' },
  { key: 'copy_en_ja', label: '1単語毎に英語→日本語タイピング', short: '1語毎 英語→日本語' },
  { key: 'copy_ja_en', label: '1単語毎に日本語→英語タイピング', short: '1語毎 日本語→英語' },
  { key: 'match',      label: '意味クイズ',                       short: '意味クイズ' },
  { key: 'tap',        label: '並び替え',                         short: '並び替え' },
  { key: 'fill',       label: '文字埋め',                         short: '文字埋め' },
  { key: 'hint',       label: '最初の文字ヒント＋タイピング',     short: 'ヒント＋タイピング' },
  { key: 'type',       label: '完全タイピング',                   short: '完全タイピング' },
  { key: 'card',       label: 'カード',                           short: 'カード' }
];
const STUDY_STEP_MAP = {};
STUDY_STEPS.forEach(s => STUDY_STEP_MAP[s.key] = s);
const OLD_DEFAULT_STEPS = ['copy', 'match', 'tap', 'fill', 'type', 'match'];
const DEFAULT_STUDY_STEPS = ['copy', 'copy_ja', 'match', 'tap', 'fill', 'type', 'match'];
const MAX_STUDY_STEPS = 10;
const FLOW_PRESETS = {
  default: DEFAULT_STUDY_STEPS,
  practice: ['tap', 'fill', 'type'],
  quick: ['match', 'type'],
  clear: []
};

function sanitizeCopyCount(n) {
  const v = Math.floor(Number(n));
  if (!Number.isFinite(v) || v < MIN_COPY_COUNT) return DEFAULT_COPY_COUNT;
  return Math.min(MAX_COPY_COUNT, v);
}
function sanitizeRetryCount(n) {
  if (n === '' || n == null) return DEFAULT_RETRY_COUNT;
  const v = Math.floor(Number(n));
  if (!Number.isFinite(v) || v < MIN_RETRY_COUNT) return DEFAULT_RETRY_COUNT;
  return Math.min(MAX_RETRY_COUNT, v);
}
function getRetryCount(lang) {
  return sanitizeRetryCount(lang === 'ja' ? state.settings.jaRetryCount : state.settings.enRetryCount);
}
function setRetryCount(lang, n) {
  state.settings[lang === 'ja' ? 'jaRetryCount' : 'enRetryCount'] = sanitizeRetryCount(n);
  state.settings.flowUpdatedAt = Date.now();
  saveState();
}
function buildRetryPattern(stepKey, missedEn, missedJa) {
  const cm = COPY_MODES[stepKey] || COPY_MODES.copy;
  const order = cm.unit[0] === 'ja' ? ['ja', 'en'] : ['en', 'ja'];
  const out = [];
  order.forEach(lang => {
    if (!(lang === 'ja' ? missedJa : missedEn)) return;
    const n = getRetryCount(lang);
    for (let i = 0; i < n; i++) out.push(lang);
  });
  return out;
}
function copyCountProp(kind, stepKey) {
  const m = COPY_MODES[stepKey] || COPY_MODES.copy;
  return kind === 'review' ? m.reviewProp : m.learnProp;
}
function getCopyCount(kind, stepKey) {
  return sanitizeCopyCount(state.settings[copyCountProp(kind, stepKey)]);
}
function getCopyCounts(kind) {
  const out = {};
  COPY_STEP_KEYS.forEach(k => { out[k] = getCopyCount(kind, k); });
  return out;
}
function setCopyCount(kind, n, stepKey) {
  state.settings[copyCountProp(kind, stepKey)] = sanitizeCopyCount(n);
  state.settings.flowUpdatedAt = Date.now();
  saveState();
}
function makeCopyPattern(stepKey, count) {
  const unit = (COPY_MODES[stepKey] && COPY_MODES[stepKey].unit) || ['en'];
  const n = sanitizeCopyCount(count);
  const out = [];
  for (let i = 0; i < n; i++) out.push.apply(out, unit);
  return out;
}
function stepShort(key, counts) {
  const m = COPY_MODES[key];
  if (m) {
    const n = sanitizeCopyCount(counts && counts[key]);
    return n === 1 ? m.short : `${m.short}（${n}回）`;
  }
  return STUDY_STEP_MAP[key] ? STUDY_STEP_MAP[key].short : key;
}
function stepLabel(key, counts) {
  const m = COPY_MODES[key];
  if (m) {
    const n = sanitizeCopyCount(counts && counts[key]);
    return n === 1 ? m.label : `${m.label}（${n}回）`;
  }
  return STUDY_STEP_MAP[key] ? STUDY_STEP_MAP[key].label : key;
}

function sanitizeSteps(arr, allowEmpty) {
  if (!Array.isArray(arr)) return DEFAULT_STUDY_STEPS.slice();
  const out = arr.filter(k => !!STUDY_STEP_MAP[k]).slice(0, MAX_STUDY_STEPS);
  if (!out.length && !allowEmpty) return DEFAULT_STUDY_STEPS.slice();
  return out;
}
function getStudySteps(kind) {
  const prop = kind === 'review' ? 'reviewSteps' : 'learnSteps';
  return sanitizeSteps(state.settings[prop], true);
}
function setStudySteps(kind, steps) {
  const prop = kind === 'review' ? 'reviewSteps' : 'learnSteps';
  state.settings[prop] = sanitizeSteps(steps, true);
  state.settings.flowUpdatedAt = Date.now();
  saveState();
}

// ==========================================
// 単語データ（js/data/words_*.js を級ごとに読み込んで1つにまとめる）
// ==========================================
const LEVELS = [['7', '7級'], ['6', '6級'], ['5', '5級'], ['4', '4級'], ['3', '3級'], ['p2', '準2級'], ['2', '2級'], ['p1', '準1級'], ['1', '1級']];
const LV_NAME = {};
LEVELS.forEach(l => LV_NAME[l[0]] = l[1]);
const THEMES = [
  ['people', '人・家族'], ['body', '体・健康'], ['food', '食べ物・飲み物'], ['nature', '動物・植物・自然'],
  ['weather', '天気・地球・環境'], ['school', '学校・学習'], ['work', '仕事・お金・ビジネス'], ['society', '社会・政治・法律'],
  ['tech', '科学・技術・IT'], ['home', '家・衣類・日用品'], ['travel', '乗り物・旅行・場所'], ['hobby', '趣味・スポーツ・芸術'],
  ['time', '時間・数・量・色'], ['feeling', '気持ち・性格'], ['mind', '考え・言葉・伝達'], ['action', '動作・行動'],
  ['state', '状態・様子'], ['phrase', '会話・熟語・文法語'], ['other', 'その他']
];
const TH_NAME = {};
THEMES.forEach(t => TH_NAME[t[0]] = t[1]);

const WORDS = [];
LEVELS.forEach(l => (WORDS_LV[l[0]] || []).forEach(w => { w.lv = l[0]; WORDS.push(w); }));
WORDS.sort((a, b) => a.id - b.id);

const BY_ID = {};
WORDS.forEach(w => BY_ID[w.id] = w);

// 本（js/data/book_○○.js）：学習する単語・フレーズ（entries）と本文（lines）
const BOOKS = (typeof BOOKS_DATA !== 'undefined') ? BOOKS_DATA : [];
const BOOK_WORDS = {};
BOOKS.forEach(b => {
  b.entries.forEach(e => { e.bk = b.id; BY_ID[e.id] = e; });
  BOOK_WORDS[b.id] = b.entries.slice().sort((x, y) => x.id - y.id);
});

// 同じ英単語が「本」と「忘却曲線 英単語」の両方にあるとき、学習記録を共有する
//   TWINS[id] = 同じ英単語の、ほかの番号の一覧
const TWINS = {};
(function () {
  const nk = en => en.trim().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').replace(/[.?!]+$/, '').toLowerCase();
  const groups = {};
  WORDS.forEach(w => (groups[nk(w.en)] = groups[nk(w.en)] || []).push(w.id));
  BOOKS.forEach(b => b.entries.forEach(e => (groups[nk(e.en)] = groups[nk(e.en)] || []).push(e.id)));
  Object.keys(groups).forEach(k => {
    const g = groups[k];
    if (g.length > 1) g.forEach(id => { TWINS[id] = g.filter(x => x !== id); });
  });
})();

// ==========================================
// 文字列ヘルパー
// ==========================================
const lettersOf = en => en.replace(/[^A-Za-z]/g, '').toLowerCase();             // 判定に使うアルファベットのみ
const isShorterPrefix = (target, other) => {
  const lt = lettersOf(target), lo = lettersOf(other);
  return lo.length > 0 && lo.length < lt.length && lt.startsWith(lo);
};

// 同じ意味(日本語)を持つ単語。タイピングではどちらを答えても正解にする
// （ただし、出題語より短い前方一致の語は入力途中で正解になってしまい最後まで打てなくなるため除外する）
const ALT = {};
(function () {
  const byJa = {};
  WORDS.forEach(w => (byJa[w.ja] = byJa[w.ja] || []).push(w.id));
  WORDS.forEach(w => ALT[w.id] = byJa[w.ja].filter(i => i !== w.id && !isShorterPrefix(w.en, BY_ID[i].en)).slice(0, 6));
  BOOKS.forEach(b => {
    const bj = {};
    b.entries.forEach(e => (bj[e.ja] = bj[e.ja] || []).push(e.id));
    b.entries.forEach(e => ALT[e.id] = bj[e.ja].filter(i => i !== e.id && !isShorterPrefix(e.en, BY_ID[i].en)));
  });
})();

const layoutOf = en => en.replace(/\s*\.\.\.\s*$/, '').replace(/’/g, "'").trim(); // 表示用(末尾の「...」は除く)
const pad = n => String(n).padStart(2, '0');
const pct = r => Math.round(r * 100);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- ふりがな（漢字の上に小さくグレーで表示） ----------
// words.js の rb は「{漢字|よみ}」形式。読み込んで区間ごとに分ける
const rbCache = {};
function rbSegs(w) {
  if (rbCache[w.id]) return rbCache[w.id];
  const src = w.rb || w.ja;
  const segs = [];
  let pos = 0, last = 0, m;
  const re = /\{([^|}]+)\|([^}]+)\}/g;
  const push = (t, r) => { segs.push({ t, r, a: pos, b: pos + t.length }); pos += t.length; };
  while ((m = re.exec(src))) {
    if (m.index > last) push(src.slice(last, m.index), '');
    push(m[1], m[2]);
    last = re.lastIndex;
  }
  if (last < src.length) push(src.slice(last), '');
  return (rbCache[w.id] = segs);
}
// ja の [from, to) の範囲をふりがな付きHTMLにする
function rubyHTML(w, from, to) {
  const f = from || 0, t = to == null ? w.ja.length : to;
  let html = '';
  rbSegs(w).forEach(seg => {
    if (seg.b <= f || seg.a >= t) return;
    if (seg.r && seg.a >= f && seg.b <= t) {
      html += `<ruby>${esc(seg.t)}<rt>${esc(seg.r)}</rt></ruby>`;
    } else {
      html += esc(seg.t.slice(Math.max(f, seg.a) - seg.a, Math.min(t, seg.b) - seg.a));
    }
  });
  return html;
}
const jaHTML = w => rubyHTML(w, 0, w.ja.length);

function fmtDate(t) {
  const d = new Date(t);
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function fmtDur(ms) {
  const m = ms / 60000;
  if (m < 1) return '1分未満';
  if (m < 60) return Math.round(m) + '分';
  const h = ms / H;
  if (h < 48) return (Math.round(h * 10) / 10) + '時間';
  return (Math.round(h / 24 * 10) / 10) + '日';
}
function dateKey(t) {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// ==========================================
// 状態の保存・読み込み
// ==========================================
function defaultState() {
  return {
    syncEpoch: 0,                                  // リセット・インポートをした時刻（端末どうしの同期で、新しいほうを優先する）
    learned: {},                                   // id -> {first, last, S, reviews:[{t, ok, R, S0, S1, mode, hint}]}
    settings: { mode: 'tap', batchSize: 5, sound: true, jaFirstOnly: true, reviewCat: 'low', level: 'all', theme: 'all', kana: 'grad', voiceMode: 'auto', home: 'words', book: (BOOKS[0] && BOOKS[0].id) || '', learnSteps: DEFAULT_STUDY_STEPS.slice(), reviewSteps: DEFAULT_STUDY_STEPS.slice(), learnCopyCount: DEFAULT_COPY_COUNT, reviewCopyCount: DEFAULT_COPY_COUNT, learnJaCopyCount: DEFAULT_COPY_COUNT, reviewJaCopyCount: DEFAULT_COPY_COUNT, learnEnJaCopyCount: DEFAULT_COPY_COUNT, reviewEnJaCopyCount: DEFAULT_COPY_COUNT, learnJaEnCopyCount: DEFAULT_COPY_COUNT, reviewJaEnCopyCount: DEFAULT_COPY_COUNT, enRetryCount: DEFAULT_RETRY_COUNT, jaRetryCount: DEFAULT_RETRY_COUNT, hasCopyJaDefault: true, flowUpdatedAt: 0 },
    version: 3,
    offsetMs: 0,                                   // テスト用の仮想時間
    daily: { date: '', count: 0 }                  // 今日の新規学習数
  };
}
// 旧バージョン（7級620語のみ）の学習記録を、新しい単語番号に付け替える
function migrateState(s) {
  if (!(s.version >= 2)) {
    const moved = {};
    Object.keys(s.learned || {}).forEach(k => {
      const nid = (typeof LEGACY_IDS !== 'undefined') ? LEGACY_IDS[k] : null;
      if (!nid) return;
      const rec = s.learned[k];
      if (!moved[nid] || rec.S > moved[nid].S) moved[nid] = rec;
    });
    s.learned = moved;
    s.version = 2;
  }
  if (s.version < 3) {
    // 旧モデル（思い出しやすさだけ）の記録から、定着度を計算し直す
    Object.keys(s.learned || {}).forEach(k => rebuildModel(s.learned[k]));
    s.version = 3;
  }
  return s;
}
let loadNotice = '';     // 起動時に画面へ知らせる内容（復元した・読めなかった など）
function parseSaved(raw) {
  const base = defaultState();
  const s = JSON.parse(raw);
  if (!(s && typeof s.learned === 'object' && s.learned)) throw new Error('形式が違います');
  migrateState(s);
  const rawSet = s.settings || {};
  const merged = Object.assign(base, s, { settings: Object.assign(base.settings, rawSet) });
  merged.settings.learnSteps = sanitizeSteps(merged.settings.learnSteps, false);
  merged.settings.reviewSteps = sanitizeSteps(merged.settings.reviewSteps, false);
  COPY_STEP_KEYS.forEach(k => {
    const m = COPY_MODES[k];
    const leg = m.legacyProp ? rawSet[m.legacyProp] : null;
    merged.settings[m.learnProp] = sanitizeCopyCount(rawSet[m.learnProp] != null ? rawSet[m.learnProp] : leg);
    merged.settings[m.reviewProp] = sanitizeCopyCount(rawSet[m.reviewProp] != null ? rawSet[m.reviewProp] : leg);
  });
  merged.settings.enRetryCount = sanitizeRetryCount(rawSet.enRetryCount);
  merged.settings.jaRetryCount = sanitizeRetryCount(rawSet.jaRetryCount);
  merged.settings.flowUpdatedAt = Number(merged.settings.flowUpdatedAt) || 0;
  if (!rawSet.hasCopyJaDefault) {
    const sameArr = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    if (sameArr(merged.settings.learnSteps, OLD_DEFAULT_STEPS)) merged.settings.learnSteps = DEFAULT_STUDY_STEPS.slice();
    if (sameArr(merged.settings.reviewSteps, OLD_DEFAULT_STEPS)) merged.settings.reviewSteps = DEFAULT_STUDY_STEPS.slice();
    merged.settings.hasCopyJaDefault = true;
  }
  return merged;
}
function loadState() {
  let raw = null;
  try { raw = localStorage.getItem(STORAGE_KEY); } catch (e) { /* 保存領域が使えない */ }
  if (raw) {
    try { return parseSaved(raw); }
    catch (e) {
      // 読めなかった保存データは、上書きされないように別の場所へ退避する
      try { localStorage.setItem(STORAGE_KEY + '_rescue', raw); } catch (e2) { /* 無視 */ }
      loadNotice = '保存データを読み込めませんでした。元のデータは退避してあります（設定の「退避データを書き出す」で取り出せます）。';
    }
  }
  // 本体が無い・読めないときは、自動バックアップから復元を試す
  try {
    const bak = localStorage.getItem(STORAGE_KEY + '_bak');
    if (bak) { const st = parseSaved(bak); loadNotice = '保存データが見つからなかったため、自動バックアップから復元しました。'; return st; }
  } catch (e) { /* 無視 */ }
  return defaultState();
}
let state = loadState();
(function () { try { reconcileTwins(); if (!loadNotice.startsWith('保存データを読み込めませんでした')) localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* 保存できなくても動作は続ける */ } })();
let storageOK = true;
// IndexedDB にも控えを残す（localStorage だけが消えたときの保険）
const idbKV = {
  open() {
    return new Promise((res, rej) => {
      if (!window.indexedDB) return rej(new Error('IndexedDB なし'));
      const r = indexedDB.open('kb7', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  },
  put(key, val) { return this.open().then(db => new Promise((res, rej) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(val, key); t.oncomplete = res; t.onerror = () => rej(t.error); })); },
  get(key) { return this.open().then(db => new Promise((res, rej) => { const q = db.transaction('kv').objectStore('kv').get(key); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); })); }
};
let idbTimer = null;
function mirrorToIDB(str) {
  clearTimeout(idbTimer);
  idbTimer = setTimeout(() => { idbKV.put('state', str).catch(() => {}); }, 400);
}
function saveState(opts) {
  state.savedAt = Date.now();
  try {
    const str = JSON.stringify(state);
    // 3時間に1回、いまの保存データを「自動バックアップ」として残してから上書きする
    const prev = localStorage.getItem(STORAGE_KEY);
    const lastBak = Number(localStorage.getItem(STORAGE_KEY + '_bakt')) || 0;
    if (prev && Date.now() - lastBak > 3 * 3600 * 1000) {
      localStorage.setItem(STORAGE_KEY + '_bak', prev);
      localStorage.setItem(STORAGE_KEY + '_bakt', String(Date.now()));
    }
    localStorage.setItem(STORAGE_KEY, str);
    storageOK = true;
    mirrorToIDB(str);
  }
  catch (e) { storageOK = false; console.warn('保存に失敗しました', e); }
  if (typeof renderSaveInfo === 'function') renderSaveInfo();
  // Googleアカウントでの同期（js/sync.js）に、保存したことを知らせる
  if (!(opts && opts.quiet) && typeof window.KB7_onSaved === 'function') window.KB7_onSaved();
}
// 画面上部のお知らせ（復元したとき／バックアップを書き出していないとき）
function renderBackupBanner() {
  const b = document.getElementById('backupBanner');
  if (!b) return;
  const n = Object.keys(state.learned || {}).length;
  const weekMs = 7 * 24 * 3600 * 1000;
  let html = '';
  if (loadNotice) html = `<span>${esc(loadNotice)}</span>`;
  else if (n >= 5 && (!state.lastExport || Date.now() - state.lastExport > weekMs))
    html = `<span>学習記録を守るため、ときどきバックアップを書き出しましょう（${state.lastExport ? '前回：' + fmtDate(state.lastExport) : 'まだ書き出していません'}）。</span> <button id="btnBackupNow" class="btn-secondary">いま書き出す</button>`;
  b.innerHTML = html;
  b.hidden = !html;
  const bn = document.getElementById('btnBackupNow');
  if (bn) bn.onclick = exportData;
}
// 保存の状態を、設定の中に表示する（開き直したときに、記録が残っているか確認できる）
function renderSaveInfo() {
  const el = document.getElementById('saveInfo');
  if (!el) return;
  const n = Object.keys(state.learned || {}).length;
  const ex = state.lastExport ? `最後のバックアップ（エクスポート）：${fmtDate(state.lastExport)}` : 'バックアップ（エクスポート）：まだ書き出していません';
  el.textContent = storageOK
    ? `学習記録：${n}語ぶん保存されています${state.savedAt ? '（最後の保存：' + fmtDate(state.savedAt) + '）' : ''}　／　${ex}`
    : '⚠ このブラウザでは学習記録を保存できていません（シークレットモードや、サイトデータの保存を禁止する設定が原因のことがあります）';
  const b = document.getElementById('loadError');
  if (b && !storageOK) { b.textContent = '学習記録を保存できません。シークレットモードではないか、ブラウザの「サイトデータの保存」設定を確認してください。'; b.hidden = false; }
}
const now = () => Date.now() + (state.offsetMs || 0);

// ==========================================
// 忘却曲線の計算
// ==========================================
function retention(rec, t) {
  const e = Math.max(0, (t - rec.last) / H);
  return Math.exp(-e / rec.S);
}
function dueTime(rec) {
  return rec.last + (-Math.log(THRESH) * rec.S) * H;
}
function todayNewCount() {
  return state.daily.date === dateKey(now()) ? state.daily.count : 0;
}

// 定着度 B と 忘れにくさ S の更新
//   思い出せた：思い出しにくい(Rが低い)ときに思い出せるほど、定着度が大きく上がる（残りの伸びしろの12〜40%）
//   再学習（打ち直し）：定着度が少し上がる（伸びしろの8%）
//   忘れた：定着度は下がらない。ただし、次の復習までの間隔は短くなる
function evolve(B, S, R, kind) {
  if (kind === 'ok') { const B1 = B + (1 - B) * (0.12 + 0.28 * (1 - R)); return { B1, S1: Math.min(sOf(B1), 24 * 365) }; }
  if (kind === 'restudy') { const B1 = B + (1 - B) * 0.08; return { B1, S1: Math.max(S, sOf(B1)) }; }
  return { B1: B, S1: Math.max(S0, S * 0.5) };
}
// 古い記録（Bが無い）を、復習の履歴から作り直す
function rebuildModel(rec) {
  let B = B0, S = S0;
  (rec.reviews || []).forEach(rv => {
    const kind = rv.restudy ? 'restudy' : rv.ok ? 'ok' : 'ng';
    const e = evolve(B, S, rv.R, kind);
    rv.B0 = B; rv.B1 = e.B1; rv.S0 = S; rv.S1 = e.S1;
    B = e.B1; S = e.S1;
  });
  rec.B = B; rec.S = S;
}

// 同じ英単語の記録を、ほかの番号にもコピーする
function syncTwins(id) {
  const rec = state.learned[id];
  if (!rec || !TWINS[id]) return;
  TWINS[id].forEach(o => { state.learned[o] = JSON.parse(JSON.stringify(rec)); });
}
// 起動時・読み込み時に、同じ英単語の記録をそろえる（いちばん新しく学習したものを採用）
function reconcileTwins() {
  Object.keys(TWINS).forEach(k => {
    const ids = [Number(k)].concat(TWINS[k]);
    let best = null;
    ids.forEach(i => {
      const r = state.learned[i];
      if (r && (!best || r.last > best.last || (r.last === best.last && r.reviews.length > best.reviews.length))) best = r;
    });
    if (!best) return;
    ids.forEach(i => { if (state.learned[i] !== best) state.learned[i] = JSON.parse(JSON.stringify(best)); });
  });
}

// 1回目の学習
function learnNew(id) {
  const t = now();
  state.learned[id] = { first: t, last: t, B: B0, S: S0, reviews: [] };
  const key = dateKey(t);
  if (state.daily.date !== key) state.daily = { date: key, count: 0 };
  state.daily.count++;
  syncTwins(id);
  saveState();
}

// 再学習（復習で学び直した）: 思い出しやすさが100%に戻り、定着度が少し上がる
function restudy(id, mode) {
  const rec = state.learned[id];
  if (!rec) return;
  const t = now();
  const R = retention(rec, t);
  const e = evolve(rec.B, rec.S, R, 'restudy');
  rec.reviews.push({ t, ok: true, R, B0: rec.B, B1: e.B1, S0: rec.S, S1: e.S1, mode: mode || 'copy', hint: false, restudy: true });
  rec.last = t;
  rec.B = e.B1;
  rec.S = e.S1;
  syncTwins(id);
  saveState();
}

// 復習結果の反映
function applyReview(id, ok, mode, hint) {
  const rec = state.learned[id];
  if (!rec) return null;
  const t = now();
  const R = retention(rec, t);
  const bBefore = rec.B, sBefore = rec.S;
  const e = evolve(bBefore, sBefore, R, ok ? 'ok' : 'ng');
  rec.reviews.push({ t, ok, R, B0: bBefore, B1: e.B1, S0: sBefore, S1: e.S1, mode, hint: !!hint });
  rec.last = t;
  rec.B = e.B1;
  rec.S = e.S1;
  syncTwins(id);
  saveState();
  return { R, bBefore, bAfter: e.B1, sBefore, sAfter: e.S1, due: dueTime(rec), t };
}

// ==========================================
// 音声・効果音
// ==========================================
let userActed = false;
['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, () => { userActed = true; }, { once: false, passive: true }));

let cachedVoices = [];
let currentUtterance = null;
let voicesSeen = false;                 // 読み上げ音声が1つでも見つかったことがあるか
const pageStart = Date.now();
function refreshVoices() {
  if ('speechSynthesis' in window) {
    cachedVoices = window.speechSynthesis.getVoices();
    if (cachedVoices.length) voicesSeen = true;
  }
}
// 読み込みから3秒たっても読み上げ音声が0個 → 音声エンジンが無い端末とみなす（Fireタブレットなど）
function noVoiceEngine() {
  refreshVoices();
  return !voicesSeen && Date.now() - pageStart > 3000;
}
function getEnglishCandidates() {
  refreshVoices();
  const en = cachedVoices.filter(v => v.lang && v.lang.toLowerCase().startsWith('en'));
  const preferred = localStorage.getItem('kb7_voice');
  const score = v => {
    if (preferred && v.name === preferred) return 0;
    if (v.name === 'Google US English') return 1;
    if (v.lang === 'en-US' && !/mobile/i.test(v.name)) return 2;
    if (/^Google/.test(v.name)) return 3;
    if (!/mobile/i.test(v.name)) return 4;
    return 5;
  };
  return en.slice().sort((a, b) => score(a) - score(b));
}
// ---------- 発音の再生 ----------
// ① 端末の読み上げ機能（speechSynthesis）で読む
// ② 端末の読み上げが使えないとき（Fireタブレットなど）は、インターネット上の発音音声（api.dictionaryapi.dev）で代用する
const ttsState = () => { try { return localStorage.getItem('kb7_tts') || ''; } catch (e) { return ''; } };
const ttsBroken = () => ttsState() === 'broken';
const setTtsState = v => { try { localStorage.setItem('kb7_tts', v); } catch (e) { /* 保存できなくても続行 */ } };
let speakToken = 0;       // 最新の再生だけを有効にする
let activeAudio = null;
const audioMem = {};
function stopAudio() {
  if (activeAudio) { try { activeAudio.pause(); } catch (e) { /* ignore */ } activeAudio = null; }
}

// 端末の音声で読む。done(true/false) を1回だけ呼ぶ
function deviceSpeak(text, token, done, attempt) {
  attempt = attempt || 0;
  const synth = window.speechSynthesis;
  let finished = false;
  const finish = ok => { if (finished) return; finished = true; clearTimeout(timer); done(ok); };
  try { synth.cancel(); } catch (e) { /* ignore */ }
  const candidates = getEnglishCandidates();
  const voice = candidates[attempt] || null;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-US';
  u.rate = 0.9;
  u.volume = 1;
  if (voice) { u.voice = voice; u.lang = voice.lang; }
  u.onstart = () => { if (voice) localStorage.setItem('kb7_voice', voice.name); finish(true); };
  u.onerror = e => {
    if (e.error === 'canceled' || e.error === 'interrupted') return;
    if (voice && localStorage.getItem('kb7_voice') === voice.name) localStorage.removeItem('kb7_voice');
    if (finished) return;
    if (voice && attempt + 1 < candidates.length && token === speakToken) { finished = true; clearTimeout(timer); deviceSpeak(text, token, done, attempt + 1); return; }
    finish(false);
  };
  // 一定時間たっても読み始めなければ、端末の音声は使えないと判断する
  const timer = setTimeout(() => finish(!!synth.speaking), 1800);
  currentUtterance = u;
  setTimeout(() => { try { synth.resume(); synth.speak(u); } catch (e) { finish(false); } }, 80);
}

// インターネット音声
async function audioUrlFor(word, noCache) {
  const key = word.toLowerCase().replace(/'.*$/, '');
  if (!key) return '';
  if (!noCache && audioMem[key] !== undefined) return audioMem[key];
  let store = {};
  try { store = JSON.parse(localStorage.getItem('kb7_audio') || '{}'); } catch (e) { store = {}; }
  if (!noCache && store[key]) { audioMem[key] = store[key]; return store[key]; }
  const ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
  const timer = setTimeout(() => { if (ctl) ctl.abort(); }, 7000);
  let url = '';
  try {
    const res = await fetch('https://api.dictionaryapi.dev/v2/entries/en/' + encodeURIComponent(key), ctl ? { signal: ctl.signal } : undefined);
    if (res.ok) {
      const data = await res.json();
      const list = [].concat(...(Array.isArray(data) ? data : []).map(d => d.phonetics || [])).map(p => p.audio).filter(Boolean);
      url = list.find(u => /-us\./.test(u)) || list[0] || '';
    }
  } catch (e) { url = ''; }
  clearTimeout(timer);
  audioMem[key] = url;
  if (url) { store[key] = url; try { localStorage.setItem('kb7_audio', JSON.stringify(store)); } catch (e) { /* ignore */ } }
  return url;
}
function playUrl(url) {
  return new Promise(resolve => {
    try {
      const a = new Audio(url);
      activeAudio = a;
      a.onended = a.onerror = () => resolve();
      const p = a.play();
      if (p && p.catch) p.catch(() => resolve());
    } catch (e) { resolve(); }
  });
}
async function playOnlineAudio(text, token, manual) {
  const words = (text.match(/[A-Za-z][A-Za-z']*/g) || []).slice(0, 10);
  let played = 0;
  for (const w of words) {
    if (token !== speakToken) return;
    let url = '';
    try { url = await audioUrlFor(w); } catch (e) { url = ''; }
    if (token !== speakToken) return;
    if (url) { played++; await playUrl(url); }
  }
  if (!played && manual && token === speakToken) {
    showSpeakNotice('発音の音声を再生できませんでした。インターネット接続と、端末の音量を確認してください。（設定の「音声のテスト」で原因を調べられます）');
  }
}
let noticeTimer = null;
function showSpeakNotice(msg) {
  let el = document.getElementById('speakNotice');
  if (!el) {
    el = document.createElement('div');
    el.id = 'speakNotice';
    el.className = 'speak-notice';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { el.hidden = true; }, 8000);
}

function speakWord(text, opts) {
  const o = opts || {};
  const token = ++speakToken;
  stopAudio();
  const mode = state.settings.voiceMode || 'auto';          // auto / device / online
  const hasSynth = 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
  // 「聞こえた」と確認済みなら端末の音声を使う。そうでなく、音声エンジンが無い・鳴らなかった端末はインターネット音声
  const confirmed = ttsState() === 'confirmed';
  if (mode === 'online' || (mode === 'auto' && (!hasSynth || ttsBroken() || (!confirmed && noVoiceEngine())))) { playOnlineAudio(text, token, o.manual); return; }
  if (!hasSynth) { if (o.manual) showSpeakNotice('この端末のブラウザは、読み上げに対応していません。'); return; }
  deviceSpeak(text, token, ok => {
    if (token !== speakToken) return;
    if (ok) return;
    if (mode === 'auto') { setTtsState('broken'); playOnlineAudio(text, token, o.manual); }
    else if (o.manual) showSpeakNotice('端末の音声で読み上げられませんでした。設定の「音声の再生方法」を「自動」にしてください。');
  });
}
function speakEn(w, manual) { speakWord(layoutOf(w.en), { manual: !!manual }); }
function autoSpeak(w) { if (userActed) speakEn(w, false); }

// 設定の「音声のテスト」：ブザー音 → 端末の音声 → インターネット音声 の順に鳴らし、聞こえたかどうかを答えてもらう
async function runSpeechTest() {
  const el = $('speechInfo');
  const log = [];
  const show = extra => { el.innerHTML = log.map(esc).join('<br>') + (extra || ''); };
  const ask = q => new Promise(res => {
    show(`<div class="sp-q"><b>${esc(q)}</b><br><button class="btn-success" id="spY">聞こえた</button> <button class="btn-danger" id="spN">聞こえなかった</button></div>`);
    $('spY').onclick = () => res(true);
    $('spN').onclick = () => res(false);
  });
  const end = (msg, ok) => { show(`<div class="sp-end ${ok ? 'good' : 'bad'}">${esc(msg)}</div>`); };
  const has = 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
  refreshVoices();
  const en = cachedVoices.filter(v => v.lang && v.lang.toLowerCase().startsWith('en'));
  log.push(`端末の読み上げ機能：${has ? 'あり' : 'なし'}　／　読み上げ音声：全${cachedVoices.length}個（英語 ${en.length}個）`);

  // ① ブザー音（ブラウザから音が出るか）
  show('<div class="sp-q">① ブザー音を鳴らします…</div>');
  beep(660, 0.25, true);
  setTimeout(() => beep(880, 0.25, true), 300);
  const heardBeep = await ask('① ブザー音（ピッ、ピッ）は聞こえましたか？');
  log.push(`① ブザー音：${heardBeep ? '聞こえた' : '聞こえなかった'}`);
  if (!heardBeep) return end('ブラウザから音が出ていません。タブレットの「メディア音量」と、Chromeのサイト設定の「サウンド（音）」を確認してください。ほかのアプリや動画の音は出るか、イヤホンをつないだ状態ではどうか、も試してください。', false);

  // ② 端末の読み上げ音声
  let heardDev = false;
  if (has && cachedVoices.length) {
    show('<div class="sp-q">② 端末の音声で「apple」と読みます…</div>');
    await new Promise(res => deviceSpeak('apple', ++speakToken, res));
    heardDev = await ask('② 「アップル」と英語で読む声は聞こえましたか？');
    log.push(`② 端末の音声：${heardDev ? '聞こえた' : '聞こえなかった'}`);
  } else {
    log.push('② 端末の音声：読み上げ音声が見つからないため、使えません（この端末には音声エンジンが入っていない可能性があります）');
  }
  if (heardDev) {
    setTtsState('confirmed');
    return end('端末の音声が使えます。このまま使えます（設定「音声の再生方法」は「自動」のままでOK）。', true);
  }
  setTtsState('broken');

  // ③ インターネット音声
  show('<div class="sp-q">③ インターネット音声で「apple」を再生します…</div>');
  let url = '';
  try { url = await audioUrlFor('apple', true); } catch (e) { url = ''; }
  if (!url) {
    log.push('③ インターネット音声：取得できませんでした');
    return end('インターネット音声を取得できませんでした。インターネット接続を確認してください。（このサービスが一時的に使えない可能性もあります）', false);
  }
  await playUrl(url);
  const heardNet = await ask('③ 「apple」の発音は聞こえましたか？');
  log.push(`③ インターネット音声：${heardNet ? '聞こえた' : '聞こえなかった'}`);
  if (heardNet) {
    state.settings.voiceMode = 'online';
    saveState();
    $('voiceMode').value = 'online';
    return end('インターネット音声で発音を聞けます。「音声の再生方法」を「インターネット音声を優先」にしました。', true);
  }
  end('ブザー音は鳴るのに、発音の音声だけ鳴りません。ブラウザがこの音声ファイルの再生を止めている可能性があります。いちど Chrome を閉じて開き直し、もう一度テストしてください。', false);
}

let actx = null;
function beep(freq, dur, force) {
  if (!state.settings.sound && !force) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const o = actx.createOscillator();
    const g = actx.createGain();
    o.type = 'sine';
    o.frequency.value = freq;
    g.gain.value = 0.07;
    o.connect(g);
    g.connect(actx.destination);
    o.start();
    o.stop(actx.currentTime + (dur || 0.08));
  } catch (e) { /* 音が出なくても学習は続行 */ }
}

// ==========================================
// 学習セッション
// ==========================================
let session = { queue: [], i: 0, ok: 0, ng: 0, learned: 0, total: 0 };
let cur = null;     // 現在のカードの状態

const $ = id => document.getElementById(id);
const cardEl = $('card');

function buildQueue() {
  const tn = now();
  const due = [];
  Object.keys(state.learned).forEach(k => {
    const id = Number(k);
    if (!BY_ID[id] || !inScope(BY_ID[id])) return;
    const R = retention(state.learned[id], tn);
    if (R <= THRESH) due.push({ id, kind: 'review', R });
  });
  due.sort((a, b) => a.R - b.R);
  return due;
}

// ---------- 表示モード：'words'＝忘却曲線 英単語 ／ 'book'＝本 ----------
let viewMode = (state.settings.home === 'book' && BOOKS.length) ? 'book' : 'words';
const baseList = () => viewMode === 'book' ? (BOOK_WORDS[state.settings.book] || []) : WORDS;
const curBook = () => BOOKS.find(b => b.id === state.settings.book) || null;

// ---------- 学習する範囲（級・テーマ／本） ----------
function inScope(w) {
  const st = state.settings;
  if (viewMode === 'book') return w.bk === st.book;
  if (w.bk) return false;
  return (st.level === 'all' || w.lv === st.level) && (st.theme === 'all' || w.th === st.theme);
}
const scopeCount = (lv, th) => WORDS.reduce((n, w) => n + ((lv === 'all' || w.lv === lv) && (th === 'all' || w.th === th) ? 1 : 0), 0);
function scopeLabel() {
  const st = state.settings;
  const a = st.level === 'all' ? 'すべての級' : LV_NAME[st.level];
  const b = st.theme === 'all' ? 'すべてのテーマ' : TH_NAME[st.theme];
  return `${a}／${b}`;
}
function renderScopeBar() {
  const st = state.settings;
  const book = viewMode === 'book';
  $('lblLevel').hidden = book; $('lblTheme').hidden = book; $('lblBook').hidden = !book; $('btnStory').hidden = !book;
  $('modeSwitch').classList.toggle('on', book);
  document.body.classList.toggle('book-mode', book);
  if (book) {
    $('scopeBook').innerHTML = BOOKS.map(b => `<option value="${esc(b.id)}">${esc(b.title)}（${b.entries.length}件）</option>`).join('');
    $('scopeBook').value = st.book;
    return;
  }
  $('scopeLevel').innerHTML = `<option value="all">すべての級（${WORDS.length}語）</option>` +
    LEVELS.map(l => `<option value="${l[0]}">${l[1]}（${scopeCount(l[0], 'all')}語）</option>`).join('');
  $('scopeLevel').value = st.level;
  if (st.theme !== 'all' && !scopeCount(st.level, st.theme)) st.theme = 'all';
  $('scopeTheme').innerHTML = `<option value="all">すべてのテーマ（${scopeCount(st.level, 'all')}語）</option>` +
    THEMES.filter(t => scopeCount(st.level, t[0])).map(t => `<option value="${t[0]}">${t[1]}（${scopeCount(st.level, t[0])}語）</option>`).join('');
  $('scopeTheme').value = st.theme;
}

const CATS = [
  { key: 'new',  label: '未学習' },
  { key: 'low',  label: '50%未満' },
  { key: 'mid',  label: '50〜80%' },
  { key: 'high', label: '80%以上' }
];
const CAT_LABEL = {};
CATS.forEach(c => CAT_LABEL[c.key] = c.label);

// 区分に入る単語の番号（区分は定着度 B で分ける）。未学習は番号順、学習済みは定着度の低い順
function categoryIds(cat, exclude) {
  const tn = now();
  const ex = {};
  (exclude || []).forEach(i => ex[i] = true);
  const rows = [];
  baseList().forEach(w => {
    if (ex[w.id] || !inScope(w)) return;
    const rec = state.learned[w.id];
    if (cat === 'new') { if (!rec) rows.push({ id: w.id, R: -1 }); return; }
    if (!rec) return;
    const R = rec.B;
    const hit = cat === 'low' ? R < 0.5 : cat === 'mid' ? (R >= 0.5 && R < 0.8) : R >= 0.8;
    if (hit) rows.push({ id: w.id, R });
  });
  if (cat !== 'new') rows.sort((a, b) => a.R - b.R || a.id - b.id);
  return rows.map(r => r.id);
}

function nextUnlearned(n) {
  return categoryIds('new').slice(0, n);
}

function nextDueInfo() {
  const tn = now();
  let nextDue = Infinity, nextCount = 0;
  Object.keys(state.learned).forEach(k => {
    if (!BY_ID[k] || !inScope(BY_ID[k])) return;
    const d = dueTime(state.learned[k]);
    if (d > tn) {
      if (d < nextDue - 60000) { nextDue = d; nextCount = 1; }
      else if (d <= nextDue + 60000) nextCount++;
    }
  });
  return { nextDue, nextCount };
}

// 画面: 'home' | 'learn'(タイピングで覚える) | 'quiz'(復習・練習) | 'choose'(覚えた後の選択)
let screen = 'home';
let learn = null;        // タイピング学習の進行状況
let lastBatch = null;    // 直前に覚えた単語
let activeFlow = null;   // カスタマイズした学習・復習フローの進行状況

function curMode() { return (screen === 'quiz' && session && session.mode) || state.settings.mode; }
function startSession(items, opts) {
  session = { mode: opts && opts.mode, queue: items, i: 0, ok: 0, ng: 0, learned: 0, total: items.length, practiceBatch: !!(opts && opts.practiceBatch), practiceIds: opts && opts.practiceIds, chainRest: (opts && opts.chainRest) || [], fromFlow: !!(opts && opts.fromFlow) };
  screen = 'quiz';
  learn = null;
  setChrome();
  showItem();
}

function showItem() {
  updateLearnStats();
  if (session.i >= session.queue.length) {
    cur = null;
    renderDone();
    return;
  }
  const it = session.queue[session.i];
  cur = {
    item: it,
    word: BY_ID[it.id],
    phase: 'q',
    practice: !!it.practice,
    mistake: false, hint: false, assist: false, ok: null, info: null,
    revealed: false
  };
  renderCard();
}

function goNext() {
  session.i++;
  showItem();
}

function updateLearnStats() {
  const tn = now();
  let due = 0;
  let learnedN = 0;
  Object.keys(state.learned).forEach(k => {
    if (!BY_ID[k] || !inScope(BY_ID[k])) return;
    learnedN++;
    if (retention(state.learned[k], tn) <= THRESH) due++;
  });
  const total = viewMode === 'book' ? baseList().length : scopeCount(state.settings.level, state.settings.theme);
  let prog = '';
  if (screen === 'quiz' && session.total) {
    const stepInfo = (session.fromFlow && activeFlow && activeFlow.steps.length > 1)
      ? `　ステップ ${activeFlow.stepIdx + 1}/${activeFlow.steps.length}（${stepShort(curMode(), activeFlow.copyCounts)}）`
      : '';
    prog = `${stepInfo}　進行 ${Math.min(session.i + 1, session.total)} / ${session.total}`;
  }
  if (screen === 'learn' && learn) {
    const cm = COPY_MODES[learn.step] || COPY_MODES.copy;
    const pat = learn.curPattern || learn.pattern || ['en'];
    const isRetry = !!learn.retry;
    const cycles = learn.cycles || DEFAULT_COPY_COUNT;
    const unitLen = learn.unitLen || 1;
    const curNum = isRetry ? (learn.rep + 1) : (Math.floor(learn.rep / unitLen) + 1);
    const totNum = isRetry ? pat.length : cycles;
    const stepInfo = (activeFlow && activeFlow.steps.length > 1)
      ? `　ステップ ${activeFlow.stepIdx + 1}/${activeFlow.steps.length}（${cm.short}）`
      : '';
    prog = `${stepInfo}　単語 ${Math.min(learn.idx + 1, learn.queue.length)} / ${learn.queue.length}　${Math.min(curNum, totNum)}回目 / ${totNum}${isRetry ? '（やり直し）' : ''}`;
  }
  $('learnStats').textContent = `復習対象 ${due}語 ／ 学習済み ${learnedN} / ${total}語${prog}`;
}

// 画面ごとの表示切り替え
function setChrome() {
  $('modeChips').hidden = screen !== 'quiz';
  $('helpText').hidden = screen !== 'quiz';
  $('backHome').hidden = screen === 'home';
  cardEl.className = 'card' + (screen === 'home' ? ' home-card' : '');
  if (screen !== 'learn') $('typeArea').innerHTML = '';
  renderModeChips();
  renderHelp();
  updateLearnStats();
}

function renderModeChips() {
  $('modeChips').innerHTML = MODES.map(m =>
    `<button class="chip${curMode() === m.key ? ' on' : ''}" data-mode="${m.key}">${m.label}</button>`
  ).join('');
}

function renderHelp() {
  const m = curMode();
  let t = '※ヒントを使う・つづりを間違える・「わからない」を押すと不正解（要復習）として記録されます。間違えたときは、間違えずに答えられるまで同じ単語をやり直します。';
  if (m === 'match') t = '※間違えたら、ほかの選択肢から選び直します。数字キー 1〜8 でも選べます。';
  if (m === 'card') t = '※PCは [Space] で答え表示、[←] 忘れた / [→] 覚えている でも操作できます。';
  $('helpText').textContent = t;
}

// ---------- カード描画の振り分け ----------
function renderCard() {
  if (!cur) return;
  if (cur.copy) return renderCopy();
  $('typeArea').innerHTML = '';
  if (cur.phase === 'result') return renderResult();
  const m = curMode();
  if (m === 'match') return renderQMatch();
  if (m === 'card') return renderQCard();
  if (m === 'tap' || m === 'fill') return renderQTap();
  return renderQType();
}

function tagLine(w, extra) {
  return `<div class="tag-line"><span class="tag">${esc(w.pos)}</span>${extra || ''}</div>`;
}

// ---------- カードモード ----------
function renderQCard() {
  const w = cur.word;
  cardEl.innerHTML = `
    ${tagLine(w)}
    <div class="prompt">${jaHTML(w)}</div>
    <div id="cardAnswer" class="answer" style="display:${cur.revealed ? 'flex' : 'none'}">
      <div class="word-container"><div class="word">${esc(layoutOf(w.en))}</div>
      <button class="btn-audio" id="btnSpeak" aria-label="発音">🔊</button></div>
    </div>
    <div class="btn-group" id="cardButtons">
      ${cur.revealed
        ? `<button class="btn-danger" id="btnNg">忘れた [←]</button><button class="btn-success" id="btnOk">覚えている [→]</button>`
        : `<button class="btn-primary" id="btnReveal">英語を見る [Space]</button>`}
    </div>`;
  if (cur.revealed) {
    $('btnSpeak').onclick = () => speakEn(w, true);
    $('btnNg').onclick = () => cardAnswer(false);
    $('btnOk').onclick = () => cardAnswer(true);
  } else {
    $('btnReveal').onclick = revealCard;
  }
}
function revealCard() {
  if (!cur || cur.phase !== 'q' || curMode() !== 'card' || cur.revealed) return;
  cur.revealed = true;
  renderQCard();
  autoSpeak(cur.word);
}
function cardAnswer(ok) {
  if (!cur || cur.phase !== 'q' || !cur.revealed) return;
  if (!cur.practice) applyReview(cur.word.id, ok, 'card', false);
  ok ? session.ok++ : session.ng++;
  goNext();
}

// ---------- 共通：スロット(1文字ずつのボックス)表示 ----------
// getInfo(li, ch) -> {cls, ch}   li: アルファベットの通し番号
function slotsHTML(layout, getInfo, isSlot) {
  const test = isSlot || (c => /[A-Za-z]/.test(c));
  let li = 0;
  let html = '';
  for (const ch of layout) {
    if (test(ch)) {
      const info = getInfo(li, ch);
      html += `<span class="slot ${info.cls}">${esc(info.ch || '')}</span>`;
      li++;
    } else if (ch === ' ') {
      html += '<span class="sep gap"></span>';
    } else {
      html += `<span class="sep">${esc(ch)}</span>`;
    }
  }
  return html;
}

function sameMeaningNote(w) {
  const n = ALT[w.id].length;
  return n ? `<span class="tag soft">同じ意味の単語が他に${n}語あります（どれでも正解）</span>` : '';
}

// ---------- 意味クイズ（左に英単語、右の8つの選択肢から日本語の意味を選ぶ） ----------
function shuffled(a) {
  const r = a.slice();
  for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; }
  return r;
}
function matchOptions(w) {
  const parts = ja => ja.split(/[，、,]/).map(x => x.trim()).filter(Boolean);
  const mine = new Set(parts(w.ja));
  const pk = x => (x.pos || '').split('／')[0];
  const okw = x => x.id !== w.id && x.ja !== w.ja && !parts(x.ja).some(p => mine.has(p));
  // まぎらわしい選択肢：同じ級・同じ品詞 → 同じ品詞 → 全体 の順に集める
  const pools = w.bk ? [
    BOOK_WORDS[w.bk].filter(x => pk(x) === pk(w) && okw(x)),
    BOOK_WORDS[w.bk].filter(okw),
    WORDS.filter(x => pk(x) === pk(w) && okw(x)),
    WORDS.filter(okw)
  ] : [
    WORDS.filter(x => x.lv === w.lv && pk(x) === pk(w) && okw(x)),
    WORDS.filter(x => pk(x) === pk(w) && okw(x)),
    WORDS.filter(okw)
  ];
  const seen = new Set([w.ja]);
  const chosen = [];
  for (const pool of pools) {
    for (const x of shuffled(pool)) {
      if (seen.has(x.ja)) continue;
      seen.add(x.ja);
      chosen.push(x);
      if (chosen.length >= 7) break;
    }
    if (chosen.length >= 7) break;
  }
  return shuffled(chosen.map(x => ({ w: x, correct: false })).concat([{ w, correct: true }]));
}
function renderQMatch() {
  const w = cur.word;
  cur.opts = matchOptions(w);
  cur.done = false;
  $('typeArea').innerHTML = '';
  cardEl.innerHTML = `
    <div class="match">
      <div class="match-left">
        <div class="tag-line"><span class="tag">${esc(w.pos)}</span></div>
        <div class="match-word">${esc(layoutOf(w.en))}</div>
        <button class="btn-audio" id="btnSpeak" aria-label="発音">🔊</button>
        <div class="match-hint">意味を右から選んでください</div>
        ${ctxHTML(w).replace(/<div class="ctx-ja">.*?<\/div>/, '')}
      </div>
      <div class="match-right" id="matchOpts">
        ${cur.opts.map((o, i) => `<button class="opt" data-i="${i}"><span class="opt-n">${i + 1}</span><span class="opt-t">${jaHTML(o.w)}</span></button>`).join('')}
      </div>
    </div>
    <div class="msg" id="msg"></div>`;
  $('btnSpeak').onclick = () => speakEn(w, true);
  $('matchOpts').onclick = ev => {
    const b = ev.target.closest('button[data-i]');
    if (b) matchPick(Number(b.dataset.i));
  };
}
function matchPick(i) {
  if (!cur || cur.phase !== 'q' || !cur.opts || cur.done) return;
  const o = cur.opts[i];
  const btn = document.querySelector(`#matchOpts button[data-i="${i}"]`);
  if (!o || !btn || btn.disabled) return;
  const msg = $('msg');
  if (o.correct) {
    cur.done = true;
    btn.classList.add('right');
    document.querySelectorAll('#matchOpts button').forEach(b => { b.disabled = true; });
    beep(880, 0.12);
    msg.className = 'msg good';
    msg.textContent = '正解！';
    if (!cur.retryAttempt) {
      if (!cur.practice) applyReview(cur.word.id, !cur.mistake, 'match', false);
      cur.mistake ? session.ng++ : session.ok++;
    }
    updateLearnStats();
    autoSpeak(cur.word);
    const me = cur;
    setTimeout(() => { if (cur === me) goNext(); }, 750);
  } else {
    cur.mistake = true;
    btn.disabled = true;
    btn.classList.add('wrong');
    beep(180, 0.18);
    msg.className = 'msg bad';
    msg.textContent = 'ちがいます。ほかの選択肢から選び直してください';
  }
}

// ---------- タイピング（最初の文字ヒント付き / 完全） ----------
function fixedCount(n) { return n <= 2 ? 0 : n <= 5 ? 1 : n <= 9 ? 2 : 3; }

function renderQType() {
  const w = cur.word;
  const tgt = lettersOf(w.en);
  cur.prefixLen = curMode() === 'hint' ? fixedCount(tgt.length) : 0;
  const pre = tgt.slice(0, cur.prefixLen);
  cur.cands = [w].concat(ALT[w.id].map(i => BY_ID[i])).filter(c => lettersOf(c.en).startsWith(pre));
  cur.active = w;
  cur.full = pre;
  cur.validLen = pre.length;
  cur.wrongIdx = -1;
  cur.ghostIdx = -1;

  cardEl.innerHTML = `
    ${tagLine(w, sameMeaningNote(w))}
    <div class="prompt">${jaHTML(w)}</div>
    <div class="slots" id="slots"></div>
    <input id="typeInput" class="type-input" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="ここにスペルを入力">
    <div class="msg" id="msg"></div>
    <div class="btn-row">
      <button class="btn-secondary" id="btnHint">ヒント（不正解扱い）</button>
      <button class="btn-secondary" id="btnGiveUp">わからない</button>
    </div>`;
  const inp = $('typeInput');
  inp.addEventListener('input', onTypeInput);
  inp.addEventListener('compositionend', onTypeInput);
  $('slots').onclick = () => inp.focus();
  $('btnHint').onclick = () => {
    cur.hint = true;
    cur.ghostIdx = cur.full.length;
    $('btnHint').disabled = true;
    updateTyping();
    inp.focus();
  };
  $('btnGiveUp').onclick = () => {
    cur.hint = true;
    cur.assist = true;
    $('btnHint').disabled = true;
    $('btnGiveUp').disabled = true;
    updateTyping();
    inp.focus();
  };
  updateTyping();
  setTimeout(() => inp.focus(), 0);
}

function onTypeInput(ev) {
  if (!cur || cur.phase !== 'q' || ev.isComposing) return;
  const inp = $('typeInput');
  const w = cur.word;
  const tgt = lettersOf(w.en);
  const pre = tgt.slice(0, cur.prefixLen);
  let raw = inp.value.toLowerCase().replace(/[^a-z]/g, '');
  let full = pre + raw;

  let best = cur.cands[0], bestL = -1, done = null, valid = false;
  for (const c of cur.cands) {
    const L = lettersOf(c.en);
    let k = 0;
    while (k < L.length && k < full.length && L[k] === full[k]) k++;
    if (k > bestL) { bestL = k; best = c; }
    if (L.startsWith(full)) valid = true;
    if (L === full) done = c;
  }

  if (valid) {
    cur.wrongIdx = -1;
    cur.validLen = full.length;
    cur.active = done || best;
    if (full.length > cur.full.length) beep(660 + Math.min(full.length, 12) * 25, 0.06);
  } else {
    // 間違えた文字は赤で表示し、バックスペースで消すまで先へ進めない
    full = full.slice(0, bestL + 1);
    raw = full.slice(pre.length);
    inp.value = raw;
    cur.wrongIdx = bestL;
    cur.validLen = bestL;
    cur.active = best;
    if (!cur.mistake) beep(180, 0.18);
    cur.mistake = true;
  }
  cur.full = full;
  updateTyping();

  if (valid && done) {
    inp.blur();
    finishQuestion(!cur.mistake && !cur.hint);
  }
}

function updateTyping() {
  const L = lettersOf(cur.active.en);
  $('slots').innerHTML = slotsHTML(layoutOf(cur.active.en), (li, ch) => {
    if (li < cur.prefixLen) return { cls: 'fixed', ch };
    if (li === cur.wrongIdx) return { cls: 'bad', ch: cur.full[li] };
    if (li < cur.validLen) return { cls: 'ok', ch };
    if (cur.assist || li === cur.ghostIdx) return { cls: 'ghost', ch };
    return { cls: 'empty', ch: '' };
  });
  const msg = $('msg');
  if (cur.wrongIdx >= 0) { msg.className = 'msg bad'; msg.textContent = '間違えました。バックスペース(⌫)で消して入力し直してください'; }
  else if (cur.assist) { msg.className = 'msg warn'; msg.textContent = '答えをなぞってください（不正解として記録されます）'; }
  else if (cur.hint) { msg.className = 'msg warn'; msg.textContent = 'ヒントを使ったので不正解として記録されます'; }
  else if (cur.mistake) { msg.className = 'msg warn'; msg.textContent = 'つづりを間違えたので不正解として記録されます'; }
  else { msg.className = 'msg'; msg.textContent = ''; }
  void L;
}

// ---------- 並び替え（タップ式） ----------
function renderQTap() {
  const w = cur.word;
  const all = lettersOf(w.en).split('');
  cur.fill = curMode() === 'fill';
  let L = all;
  if (cur.fill) {
    // 文字埋め：1文字（長い単語は2文字）をランダムに抜く
    const k = Math.min(all.length >= 8 ? 2 : 1, all.length);
    const idx = all.map((_, i) => i);
    const pick = [];
    while (pick.length < k) pick.push(idx.splice(Math.floor(Math.random() * idx.length), 1)[0]);
    cur.fillPos = pick.sort((a, b) => a - b);
    L = cur.fillPos.map(p => all[p]);
  }
  const nDummy = cur.fill ? 2 : (all.length <= 3 ? 0 : all.length <= 7 ? 1 : 2);
  const alphabet = 'abcdefghijklmnopqrstuvwxyz'.split('').filter(c => L.indexOf(c) < 0);
  const dummies = [];
  while (dummies.length < nDummy && alphabet.length) {
    dummies.push(alphabet.splice(Math.floor(Math.random() * alphabet.length), 1)[0]);
  }
  const pool = L.concat(dummies);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  cur.target = L;
  cur.pool = pool;
  cur.used = {};
  cur.pos = 0;
  cur.hintPos = -1;

  cardEl.innerHTML = `
    ${tagLine(w)}
    <div class="prompt">${jaHTML(w)}</div>
    <div class="slots" id="slots"></div>
    <div class="msg" id="msg"></div>
    <div class="pool" id="pool"></div>
    <div class="btn-row">
      <button class="btn-secondary" id="btnHint">ヒント（不正解扱い）</button>
      <button class="btn-secondary" id="btnGiveUp">わからない</button>
    </div>`;
  $('pool').onclick = ev => {
    const b = ev.target.closest('button[data-i]');
    if (b) tapKey(Number(b.dataset.i), b);
  };
  $('btnHint').onclick = () => { cur.hint = true; cur.hintPos = cur.pos; updateTap(); };
  $('btnGiveUp').onclick = () => { cur.hint = true; cur.assist = true; $('btnGiveUp').disabled = true; updateTap(); };
  updateTap();
}

function updateTap() {
  const w = cur.word;
  if (cur.fill) {
    $('slots').innerHTML = slotsHTML(layoutOf(w.en), (li, ch) => {
      const k = cur.fillPos.indexOf(li);
      if (k < 0) return { cls: 'fixed', ch };
      if (k < cur.pos) return { cls: 'ok', ch };
      return { cls: 'blank' + (k === cur.pos ? ' next' : ''), ch: '' };
    });
  } else {
    $('slots').innerHTML = slotsHTML(layoutOf(w.en), (li, ch) =>
      li < cur.pos ? { cls: 'ok', ch } : { cls: 'empty', ch: '' });
  }
  const next = cur.target[cur.pos];
  const showHint = cur.assist || cur.hintPos === cur.pos;
  let hinted = false;
  $('pool').innerHTML = cur.pool.map((c, i) => {
    const used = !!cur.used[i];
    let cls = 'key';
    if (used) cls += ' used';
    else if (showHint && !hinted && c === next) { cls += ' hint'; hinted = true; }
    return `<button class="${cls}" data-i="${i}" ${used ? 'disabled' : ''}>${c}</button>`;
  }).join('');
  const msg = $('msg');
  if (cur.assist) { msg.className = 'msg warn'; msg.textContent = '光っている文字を順にタップしてください（不正解として記録され、やり直しになります）'; }
  else if (cur.hint) { msg.className = 'msg warn'; msg.textContent = 'ヒントを使ったので不正解として記録されます'; }
  else if (cur.mistake) { msg.className = 'msg warn'; msg.textContent = '間違えたので不正解として記録されます'; }
  else { msg.className = 'msg'; msg.textContent = ''; }
}

function tapKey(i, btn) {
  if (!cur || cur.phase !== 'q' || cur.used[i]) return;
  const ch = cur.pool[i];
  if (ch === cur.target[cur.pos]) {
    cur.used[i] = true;
    cur.pos++;
    beep(520 + cur.pos * 40, 0.07);
    updateTap();
    if (cur.pos >= cur.target.length) finishQuestion(!cur.mistake && !cur.hint);
  } else {
    cur.mistake = true;
    beep(180, 0.18);
    btn.classList.add('shake');
    setTimeout(() => btn.classList.remove('shake'), 400);
    updateTap();
  }
}

// ---------- 結果 ----------
function finishQuestion(ok) {
  cur.phase = 'result';
  cur.ok = ok;
  if (!cur.retryAttempt) {
    // 最初の答えだけを記録する（やり直しは記録しない）
    if (!cur.practice) cur.info = applyReview(cur.word.id, ok, curMode(), cur.hint);
    ok ? session.ok++ : session.ng++;
  }
  updateLearnStats();
  renderResult();
  autoSpeak(cur.word);
}

// 間違えたら、同じ単語をもう一度（間違えずに答えるまで次へ進めない）
function retryCurrent() {
  if (!cur || cur.phase !== 'result' || cur.ok) return;
  cur = { item: cur.item, word: cur.word, phase: 'q', practice: cur.practice, retryAttempt: true,
          mistake: false, hint: false, assist: false, ok: null, info: null, revealed: false };
  renderCard();
}

function renderResult() {
  const w = cur.word;
  const info = cur.info;
  let detail = cur.practice ? '練習問題です（この結果は記録されません）。'
    : cur.retryAttempt ? 'やり直しの結果は記録されません（最初の答えだけを記録しています）。' : '';
  if (info) {
    const dueTxt = info.due - info.t <= 0 ? 'すぐ' : fmtDur(info.due - info.t) + '後';
    detail = `定着度 <b>${pct(info.bBefore)}% → ${pct(info.bAfter)}%</b>${info.bAfter > info.bBefore ? ' ⬆' : '（変わらず）'}　／　その時の思い出しやすさ ${pct(info.R)}%<br>
      次の復習の目安：<b>${dueTxt}</b>（${fmtDate(info.due)}ごろ）`;
  }
  if (!cur.ok) detail += (detail ? '<br>' : '') + '<b>間違えずに答えられるまで、次の単語には進めません。</b>';
  cardEl.innerHTML = `
    <div class="result-mark ${cur.ok ? 'ok' : 'ng'}">${cur.ok ? '○ 正解！' : '× 間違えました'}</div>
    <div class="word-container">
      <div class="word">${esc(layoutOf(w.en))}</div>
      <button class="btn-audio" id="btnSpeak" aria-label="発音">🔊</button>
    </div>
    <div class="meaning-big">${jaHTML(w)}</div>
    <div class="result-info">${detail}</div>
    <div class="btn-group">
      <button class="btn-secondary" id="btnGraph">忘却曲線を見る</button>
      <button class="btn-primary" id="btnNext">${cur.ok ? '次へ [Enter]' : 'もう一度 [Enter]'}</button>
    </div>`;
  $('btnSpeak').onclick = () => speakEn(w, true);
  $('btnGraph').onclick = () => openDetail(w.id);
  $('btnNext').onclick = cur.ok ? goNext : retryCurrent;
}

function renderDone() {
  if (session.fromFlow && activeFlow) {
    const note = `${MODE_LABEL[curMode()]}おわり：正解 ${session.ok} / ${session.ok + session.ng}`;
    const nextIdx = activeFlow.stepIdx + 1;
    if (nextIdx < activeFlow.steps.length) {
      const nextStep = activeFlow.steps[nextIdx];
      return renderMsg(note, `次は「${stepLabel(nextStep, activeFlow.copyCounts)}」です。`, 'つづける', () => runFlowStep(nextIdx, false));
    }
    return finishFlow(note);
  }
  if (session.practiceBatch) {
    const note = `${MODE_LABEL[curMode()]}おわり：正解 ${session.ok} / ${session.ok + session.ng}`;
    const rest = session.chainRest || [];
    if (rest.length && session.practiceIds) {
      const ids = session.practiceIds;
      return renderMsg(note, `次は「${MODE_LABEL[rest[0]]}」です。`, 'つづける', () => startPractice(ids, rest));
    }
    return renderChoose(note);
  }
  const tn = now();
  const { nextDue, nextCount } = nextDueInfo();
  const sum = session.ok + session.ng;
  cardEl.innerHTML = `
    <div class="done-title">今回の復習はおしまいです 🎉</div>
    ${sum ? `<div class="result-info">復習：<b>${sum}問</b>（正解 ${session.ok} / 不正解 ${session.ng}）</div>` : ''}
    <div class="result-info">${nextDue < Infinity
      ? `次の復習：<b>${fmtDur(nextDue - tn)}後</b>（${fmtDate(nextDue)}ごろ、約${nextCount}語）`
      : 'まだ学習した単語がありません。'}</div>
    <div class="btn-group">
      <button class="btn-secondary" id="btnToGraph">定着度グラフを見る</button>
      <button class="btn-primary" id="btnHome2">ホームへ</button>
    </div>`;
  $('btnToGraph').onclick = () => switchTab('graph');
  $('btnHome2').onclick = renderHome;
}

// ==========================================
// ホーム画面
// ==========================================
const BATCH_PRESETS = [5, 10, 20];
let activeStudyTab = 'learn';

function batchChooserHTML() {
  const bs = state.settings.batchSize;
  const isCustom = BATCH_PRESETS.indexOf(bs) < 0;
  return `<div class="chips">
    ${BATCH_PRESETS.map(p => `<button class="chip${bs === p ? ' on' : ''}" data-batch="${p}">${p}単語</button>`).join('')}
    <span class="custom-box${isCustom ? ' on' : ''}">カスタム
      <input type="number" id="customN" min="1" max="100" value="${isCustom ? bs : ''}" placeholder="1〜100"> 単語</span>
  </div>`;
}
function bindBatchInput(onChange) {
  const ci = $('customN');
  ci.addEventListener('input', () => {
    const v = Math.max(1, Math.min(100, parseInt(ci.value, 10) || 0));
    if (!v) return;
    state.settings.batchSize = v;
    saveState();
    document.querySelectorAll('[data-batch]').forEach(b => b.classList.toggle('on', Number(b.dataset.batch) === v));
    ci.parentElement.classList.toggle('on', BATCH_PRESETS.indexOf(v) < 0);
    onChange(v);
  });
}

let flowEditorOpen = { learn: false, review: false };

function flowSummaryText(steps, counts) {
  return steps.length ? steps.map(k => stepShort(k, counts)).join(' → ') : '未設定（1つ以上選んでください）';
}

function copyCountRowHTML(kind, stepKey, count) {
  const m = COPY_MODES[stepKey];
  const isCustom = COPY_COUNT_PRESETS.indexOf(count) < 0;
  return `
          <div class="flow-copy-row" data-copy-row="${stepKey}">
            <span class="flow-preset-label">${m.rowLabel}</span>
            ${COPY_COUNT_PRESETS.map(n => `<button class="chip small${count === n ? ' on' : ''}" data-copy-count="${n}" data-copy-step="${stepKey}">${n}回</button>`).join('')}
            <span class="custom-box small${isCustom ? ' on' : ''}">カスタム
              <input type="number" class="copy-count-input" data-copy-input="${kind}" data-copy-step="${stepKey}" min="${MIN_COPY_COUNT}" max="${MAX_COPY_COUNT}" value="${isCustom ? count : ''}" placeholder="${MIN_COPY_COUNT}〜${MAX_COPY_COUNT}"> 回</span>
          </div>`;
}

function flowCustomizerHTML(kind) {
  const steps = getStudySteps(kind);
  const counts = getCopyCounts(kind);
  const open = !!flowEditorOpen[kind];
  const isSame = arr => steps.length === arr.length && steps.every((k, i) => k === arr[i]);
  const title = kind === 'review' ? '復習の流れ' : '学習の流れ';
  return `
    <div class="flow-box" data-flow-kind="${kind}">
      <div class="flow-head">
        <div class="flow-head-text">
          <div class="flow-title">${title}（${steps.length}ステップ）</div>
          <div class="flow-summary">${esc(flowSummaryText(steps, counts))}</div>
        </div>
        <button class="btn-secondary flow-toggle" data-flow-toggle="${kind}">${open ? '閉じる' : '⚙ カスタマイズ'}</button>
      </div>
      ${open ? `
        <div class="flow-editor">
          <div class="flow-sec-label">現在の順番（ドラッグまたは ← → で並び替え、× で削除）</div>
          <div class="flow-list">
            ${steps.length ? steps.map((k, i) => `
              <div class="flow-item" draggable="true" data-flow-idx="${i}">
                <span class="flow-grip" aria-hidden="true">⋮⋮</span>
                <span class="flow-num">${i + 1}</span>
                <span class="flow-name" data-step-key="${k}">${esc(stepShort(k, counts))}</span>
                <span class="flow-acts">
                  <button class="flow-act" data-flow-move="${i}:-1" ${i === 0 ? 'disabled' : ''} title="前へ" aria-label="前へ">←</button>
                  <button class="flow-act" data-flow-move="${i}:1" ${i === steps.length - 1 ? 'disabled' : ''} title="後ろへ" aria-label="後ろへ">→</button>
                  <button class="flow-act del" data-flow-del="${i}" title="削除" aria-label="削除">×</button>
                </span>
              </div>`).join('')
              : '<div class="flow-empty">ステップがありません。下のボタンから追加してください。</div>'}
          </div>
          <div class="flow-sec-label">ステップを追加${steps.length >= MAX_STUDY_STEPS ? `（最大${MAX_STUDY_STEPS}個）` : ''}</div>
          <div class="flow-add">
            ${STUDY_STEPS.map(s => `<button class="chip flow-add-btn" data-flow-add="${s.key}" ${steps.length >= MAX_STUDY_STEPS ? 'disabled' : ''}>＋ ${esc(stepShort(s.key, counts))}</button>`).join('')}
          </div>
          ${COPY_STEP_KEYS.map(k => copyCountRowHTML(kind, k, counts[k])).join('')}
          <div class="flow-presets">
            <span class="flow-preset-label">プリセット：</span>
            <button class="chip small${isSame(FLOW_PRESETS.default) ? ' on' : ''}" data-flow-preset="default">標準（${FLOW_PRESETS.default.length}ステップ）</button>
            <button class="chip small${isSame(FLOW_PRESETS.practice) ? ' on' : ''}" data-flow-preset="practice">並び替え→文字埋め→完全タイピング</button>
            <button class="chip small${isSame(FLOW_PRESETS.quick) ? ' on' : ''}" data-flow-preset="quick">意味クイズ→完全タイピング</button>
            <button class="chip small" data-flow-preset="clear">クリア</button>
          </div>
        </div>` : ''}
    </div>`;
}

function bindCopyCountInput(kind, onUpdate) {
  cardEl.querySelectorAll(`input[data-copy-input="${kind}"]`).forEach(inp => {
    const stepKey = inp.dataset.copyStep || 'copy';
    inp.addEventListener('input', () => {
      const raw = parseInt(inp.value, 10);
      if (!Number.isFinite(raw) || raw < MIN_COPY_COUNT) return;
      const v = sanitizeCopyCount(raw);
      setCopyCount(kind, v, stepKey);
      const counts = getCopyCounts(kind);
      const box = inp.closest('[data-flow-kind]');
      const row = inp.closest('[data-copy-row]');
      if (row) {
        row.querySelectorAll('button[data-copy-count]').forEach(b => b.classList.toggle('on', Number(b.dataset.copyCount) === v));
        inp.parentElement.classList.toggle('on', COPY_COUNT_PRESETS.indexOf(v) < 0);
      }
      if (box) {
        const sum = box.querySelector('.flow-summary');
        if (sum) sum.textContent = flowSummaryText(getStudySteps(kind), counts);
        box.querySelectorAll(`.flow-name[data-step-key="${stepKey}"]`).forEach(el => { el.textContent = stepShort(stepKey, counts); });
        const addBtn = box.querySelector(`button[data-flow-add="${stepKey}"]`);
        if (addBtn) addBtn.textContent = `＋ ${stepShort(stepKey, counts)}`;
      }
      if (onUpdate) onUpdate(counts);
    });
  });
}

function syncCopySettingInputs() {
  const er = $('enRetryCount');
  if (er) er.value = getRetryCount('en');
  const jr = $('jaRetryCount');
  if (jr) jr.value = getRetryCount('ja');
}

function renderHome() {
  screen = 'home';
  cur = null;
  learn = null;
  activeFlow = null;
  setChrome();
  syncCopySettingInputs();
  if (activeStudyTab === 'review') return renderHomeReview();
  if (activeStudyTab === 'test') return renderHomeTest();
  renderHomeLearn();
}

// ----- 「学習」タブ：未学習の単語を覚える -----
function renderHomeLearn() {
  const unl = categoryIds('new').length;
  const steps = getStudySteps('learn');
  const copyCounts = getCopyCounts('learn');
  const canStart = unl > 0 && steps.length > 0;
  const label = n => !unl ? '全単語を学習済みです' : !steps.length ? '学習の流れを1つ以上選んでください' : `${Math.min(n, unl)}単語を覚える`;
  const hasCopy = steps.some(isCopyStep);
  const noteOf = cs => steps.length
    ? `「${steps.map(k => stepShort(k, cs)).join('」→「')}」の順で学習します。${hasCopy ? 'タイピングを打ち終えた単語から順に学習記録に残ります。' : 'すべて終えると学習記録に残ります。'}`
    : '「カスタマイズ」から1つ以上のステップを追加してください。';
  cardEl.innerHTML = `
    <div class="home-sec">
      <h3>${viewMode === 'book' ? '本の単語・フレーズを覚える' : '新しい単語を覚える'}</h3>
      <div class="home-sub">未学習 ${unl}語 ／ 一度に覚える単語数を選んでください</div>
      ${batchChooserHTML()}
      ${flowCustomizerHTML('learn')}
      <button class="btn-success big" id="btnStartLearn" ${canStart ? '' : 'disabled'}>${label(state.settings.batchSize)}</button>
      ${viewMode === 'book' ? '<div class="home-note">同じ英単語が「忘却曲線 英単語」にもある場合は、学習記録（定着度）が共有されます。</div>' : ''}
      <div class="home-note" id="flowNote">${esc(noteOf(copyCounts))}</div>
    </div>`;
  $('btnStartLearn').onclick = () => startLearn(nextUnlearned(state.settings.batchSize), 'new', [], 'learn');
  bindBatchInput(v => { $('btnStartLearn').textContent = label(v); });
  bindCopyCountInput('learn', cs => { const el = $('flowNote'); if (el) el.textContent = noteOf(cs); });
}

// ----- 「復習」タブ：定着度の区分ごとに、復習・覚え直しをする -----
function renderHomeReview() {
  const cat = state.settings.reviewCat;
  const counts = {};
  CATS.forEach(c => counts[c.key] = categoryIds(c.key).length);
  const n = counts[cat];
  const steps = getStudySteps('review');
  const copyCounts = getCopyCounts('review');
  const canStart = n > 0 && steps.length > 0;
  const verb = cat === 'new' ? '覚える' : '復習する';
  const label = v => !n ? `${CAT_LABEL[cat]}の単語はありません` : !steps.length ? '復習の流れを1つ以上選んでください' : `${CAT_LABEL[cat]}の単語を${Math.min(v, n)}単語、${verb}`;
  const noteOf = cs => steps.length
    ? `学習済みの単語は、「${steps.map(k => stepShort(k, cs)).join('」→「')}」を終えると「再学習」として記録され、思い出しやすさが100%に戻り、定着度が少し上がります。`
    : '「カスタマイズ」から1つ以上のステップを追加してください。';
  cardEl.innerHTML = `
    <div class="home-sec">
      <h3>定着度の区分を選んで復習する</h3>
      <div class="home-sub">定着度（復習するたびに積み上がる記憶の強さ）で区分けしています。学習済みの単語は、定着度が低い順に出ます。</div>
      <div class="cat-grid">
        ${CATS.map(c => `<button class="cat${cat === c.key ? ' on' : ''}" data-cat="${c.key}"><span class="cat-n">${counts[c.key]}<small>語</small></span><span class="cat-l">${c.label}</span></button>`).join('')}
      </div>
      <div class="home-sub">一度に復習する単語数</div>
      ${batchChooserHTML()}
      ${flowCustomizerHTML('review')}
      <button class="btn-success big" id="btnStartReviewLearn" ${canStart ? '' : 'disabled'}>${label(state.settings.batchSize)}</button>
      <div class="home-note" id="flowNote">${esc(noteOf(copyCounts))}</div>
    </div>`;
  $('btnStartReviewLearn').onclick = () => startLearn(categoryIds(cat).slice(0, state.settings.batchSize), cat, [], 'review');
  bindBatchInput(v => { $('btnStartReviewLearn').textContent = label(v); });
  bindCopyCountInput('review', cs => { const el = $('flowNote'); if (el) el.textContent = noteOf(cs); });
}

// ----- 「忘却テスト」タブ：復習の時間が来た単語をテスト -----
function renderHomeTest() {
  const tn = now();
  const dueN = buildQueue().length;
  const { nextDue, nextCount } = nextDueInfo();
  cardEl.innerHTML = `
    <div class="home-sec">
      <h3>忘却テスト</h3>
      <div class="home-sub">忘れかけた（思い出しやすさが70%以下になった）単語をテストします。思い出せると定着度が積み上がります。結果は記録されます。</div>
      <div class="test-count"><b>${dueN}</b><span>語がテスト対象</span></div>
      ${!dueN && nextDue < Infinity ? `<div class="home-sub">次のテスト対象は ${fmtDur(nextDue - tn)}後（${fmtDate(nextDue)}ごろ、約${nextCount}語）</div>` : ''}
      <div class="home-sub">出題形式</div>
      <div class="chips" id="homeModes">
        ${MODES.map(m => `<button class="chip${state.settings.mode === m.key ? ' on' : ''}" data-mode="${m.key}">${m.label}</button>`).join('')}
      </div>
      <button class="btn-primary big" id="btnStartTest" ${dueN ? '' : 'disabled'}>${dueN ? `${dueN}語をテストする` : 'テストする単語はありません'}</button>
    </div>`;
  $('btnStartTest').onclick = () => startSession(buildQueue());
}

// ==========================================
// タイピングで覚える（英語を打つ → 日本語を打つ）
// ==========================================
const PUNCT_RE = /[\s，、,.。・【】\[\]()（）「」『』〜~…‥!?！？:：;；'"“”‘’\/／\-]/g;
const isJaSlot = ch => ch.normalize('NFKC').replace(PUNCT_RE, '') !== '';
const isIdeo = ch => /[\u3400-\u9FFF\uF900-\uFAFF]/.test(ch);
const isKana = ch => /[\u3041-\u3096\u30A1-\u30FA]/.test(ch);

function jaFirst(w) {
  const first = w.ja.split(/[，,、]/)[0].trim();
  return first || w.ja;
}
function jaTarget(w) { return state.settings.jaFirstOnly ? jaFirst(w) : w.ja; }

function normTyped(v, lang) {
  const s = v.normalize('NFKC');
  if (lang === 'en') return Array.from(s.toLowerCase().replace(/[^a-z]/g, ''));
  return Array.from(s.replace(PUNCT_RE, ''));
}

// ---------- カタカナ表記（発音の見当をつける補助。タイピングの画面だけに表示） ----------
// kn は「ア[ッ]プル」の形式。[ ] の中が強く読む場所。
//   卒業モード：1回目＝しっかり表示 → 途中＝うすく小さく → 最後＝隠す（ボタンで見られる）
//   定着度が50%以上の単語は、最初から隠す
function knLevel(w) {
  const mode = state.settings.kana;
  if (!w.kn || mode === 'off') return 'none';
  if (mode === 'always') return 'full';
  const rec = state.learned[w.id];
  if (rec && rec.B >= 0.5) return 'hidden';
  const isRetry = !!(learn && learn.retry);
  const pat = (learn && (learn.curPattern || learn.pattern)) || ['en'];
  const total = isRetry ? pat.length : (learn && learn.cycles ? learn.cycles : DEFAULT_COPY_COUNT);
  const cycleIdx = !learn ? 0 : isRetry ? learn.rep : Math.floor(learn.rep / (learn.unitLen || 1));
  return cycleIdx === 0 ? 'full' : cycleIdx < total - 1 ? 'light' : 'hidden';
}
function knHTML(kn) {
  return kn.split(' ').map(word => {
    let html = '';
    for (const ch of word) {
      if (ch === '[') html += '<b class="kn-s">';
      else if (ch === ']') html += '</b>';
      else html += esc(ch);
    }
    return `<span class="kn-w">${html}</span>`;
  }).join(' ');
}
// 例文：使われている英単語を青くハイライトする
function hlSentence(en, surf) {
  const e = esc(en);
  if (!surf) return e;
  const sf = esc(surf).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return e.replace(new RegExp('(^|[^A-Za-z])(' + sf + ')(?![A-Za-z])', 'i'), '$1<span class="hl">$2</span>');
}
const spkBtn = text => `<button class="btn-audio ex-spk" data-say="${esc(text)}" aria-label="例文を読み上げる">🔊</button>`;
function exHTML(w) {
  if (w.bk) return ctxHTML(w);                       // 本の単語は、本文の中の1文を例文にする
  const e = (typeof EXAMPLES !== 'undefined') ? EXAMPLES[w.id] : null;
  if (!e) return '';
  return `<div class="ex"><div class="ex-head"><span class="ex-t">例文</span>${spkBtn(e[0])}</div>
    <div class="ex-en">${hlSentence(e[0], e[2])}</div><div class="ex-ja">${esc(e[1])}</div></div>`;
}
// 本の単語・フレーズが出てくる文（本文）
function ctxHTML(w) {
  const b = w.bk ? BOOKS.find(x => x.id === w.bk) : null;
  if (!b || !w.ctx || !w.ctx.length) return '';
  const ln = b.lines[w.ctx[0].l];
  if (!ln) return '';
  const surf = esc(w.ctx[0].s);
  const en = esc(ln.en).replace(surf, `<mark>${surf}</mark>`);
  return `<div class="ctx"><div class="ctx-head"><span class="ctx-t">本文（例文）</span>${spkBtn(ln.en)}</div><div class="ctx-en">${en}</div><div class="ctx-ja">${esc(ln.ja)}</div></div>`;
}
function knBlock(w, level) {
  if (level === 'none') return '';
  if (level === 'hidden') return `<div class="kn-box" id="knBox"><button class="kn-peek" id="knPeek">カタカナを見る</button></div>`;
  return `<div class="kn-box" id="knBox"><div class="kn ${level}">${knHTML(w.kn)}</div>${level === 'full' ? '<div class="kn-cap">大きい字を強く読みます</div>' : ''}</div>`;
}

function startLearn(ids, cat, series, kind) {
  if (!ids.length) return;
  const flowKind = kind || (activeStudyTab === 'review' ? 'review' : 'learn');
  const steps = getStudySteps(flowKind);
  if (!steps.length) return;
  const copyCounts = getCopyCounts(flowKind);
  activeFlow = {
    ids: ids.slice(),
    cat: cat || 'new',
    series: (series || []).slice(),
    kind: flowKind,
    steps: steps.slice(),
    copyCounts,
    stepIdx: 0,
    recorded: {},
    recordOnFinish: true
  };
  lastBatch = {
    ids: ids.slice(),
    cat: activeFlow.cat,
    series: activeFlow.series.concat(ids),
    kind: flowKind,
    steps: steps.slice(),
    copyCounts
  };
  runFlowStep(0, true);
}

function runFlowStep(idx, isFirst) {
  if (!activeFlow) return;
  if (idx >= activeFlow.steps.length) {
    finishFlow('');
    return;
  }
  activeFlow.stepIdx = idx;
  const step = activeFlow.steps[idx];
  if (isCopyStep(step)) {
    const cm = COPY_MODES[step];
    const cycles = sanitizeCopyCount(activeFlow.copyCounts && activeFlow.copyCounts[step]);
    const pattern = makeCopyPattern(step, cycles);
    learn = {
      ids: activeFlow.ids.slice(),
      queue: activeFlow.ids.slice(),
      queuePatterns: null,
      step,
      pattern,
      curPattern: pattern,
      cycles,
      unitLen: cm.unit.length,
      idx: 0,
      rep: 0,
      wordMissedEn: false,
      wordMissedJa: false,
      missed: [],
      retry: false,
      cat: activeFlow.cat,
      series: activeFlow.series,
      recorded: activeFlow.recorded
    };
    screen = 'learn';
    session = { queue: [], i: 0, ok: 0, ng: 0, learned: 0, total: 0 };
    setChrome();
    if (isFirst) {
      const rest = activeFlow.steps.slice(idx + 1);
      const restNote = rest.length
        ? `<br>打ち終わったら、続けて「${rest.map(m => stepLabel(m, activeFlow.copyCounts)).join('」→「')}」で練習します。`
        : '';
      const enR = getRetryCount('en'), jaR = getRetryCount('ja');
      const usesEn = cm.unit.indexOf('en') >= 0, usesJa = cm.unit.indexOf('ja') >= 0;
      const hasRetry = (usesEn && enR > 0) || (usesJa && jaR > 0);
      let retryNote = '間違えても最後の打ち直しはありません。';
      if (hasRetry) {
        if (usesEn && usesJa) {
          retryNote = `間違えた単語は、最後に打ち直します（英語：${enR > 0 ? enR + '回' : 'なし'}／日本語：${jaR > 0 ? jaR + '回' : 'なし'}）。`;
        } else if (usesEn) {
          retryNote = `間違えた単語は、最後に英語を${enR}回打ち直します。`;
        } else {
          retryNote = `間違えた単語は、最後に日本語を${jaR}回打ち直します。`;
        }
      }
      const recNote = hasRetry
        ? '間違えずに打ち終えた単語から、順に学習記録に残ります。'
        : '打ち終えた単語から、順に学習記録に残ります。';
      renderMsg(`${activeFlow.ids.length}単語を${cm.label}で覚えます`,
        `1つの単語につき<b>${cycles}回</b>、「${cm.desc}」練習をします。<br>
         ${retryNote}<br>
         ${recNote}${restNote}`,
        'はじめる', nextLearnItem);
    } else {
      nextLearnItem();
    }
    return;
  }
  startSession(activeFlow.ids.map(id => ({ id, kind: 'review', practice: true })),
    { practiceBatch: true, practiceIds: activeFlow.ids, mode: step, fromFlow: true });
}

function recordFlowAll(flow) {
  if (!flow || !flow.recordOnFinish) return;
  const mode = flow.steps.length === 1 ? flow.steps[0] : 'custom';
  flow.ids.forEach(id => {
    if (flow.recorded[id]) return;
    if (!state.learned[id]) learnNew(id); else restudy(id, mode);
    flow.recorded[id] = true;
  });
  updateLearnStats();
}

function finishFlow(note) {
  recordFlowAll(activeFlow);
  activeFlow = null;
  renderChoose(note);
}

function renderMsg(title, body, btn, onNext) {
  cur = { phase: 'msg', onNext };
  $('typeArea').innerHTML = '';
  cardEl.innerHTML = `
    <div class="done-title">${title}</div>
    <div class="result-info">${body}</div>
    <div class="btn-group"><button class="btn-primary" id="btnMsg">${btn} [Enter]</button></div>`;
  $('btnMsg').onclick = onNext;
}

function nextLearnItem() {
  if (learn.idx >= learn.queue.length) {
    if (learn.missed.length) {
      const items = learn.missed.slice();
      learn.queue = items.map(x => x.id);
      learn.queuePatterns = items.map(x => x.pattern);
      learn.missed = [];
      learn.idx = 0;
      learn.rep = 0;
      learn.retry = true;
      learn.curPattern = learn.queuePatterns[0];
      updateLearnStats();
      return renderMsg('間違えた単語をもう一度', `間違えた${items.length}語を、間違えずに打てるまで繰り返します。`, 'つづける', nextLearnItem);
    }
    return finishLearn();
  }
  const id = learn.queue[learn.idx];
  learn.curPattern = learn.queuePatterns ? learn.queuePatterns[learn.idx] : learn.pattern;
  updateLearnStats();
  cur = { phase: 'q', copy: learn.curPattern[learn.rep], word: BY_ID[id], mistake: false, completed: false, composing: false, compStart: 0 };
  renderCard();
}

// 1語のタイピングを間違えずに終えたら、その場で学習記録に残す（途中でブラウザを閉じても、打ち終えた語は残る）
function recordLearned(id) {
  if (!learn || learn.recorded[id]) return;
  if (!state.learned[id]) learnNew(id); else restudy(id, learn.step || 'copy');
  learn.recorded[id] = true;
  updateLearnStats();
}
function finishLearn() {
  learn.ids.forEach(recordLearned);
  if (activeFlow) {
    const nextIdx = activeFlow.stepIdx + 1;
    if (nextIdx < activeFlow.steps.length) {
      const rest = activeFlow.steps.slice(nextIdx);
      renderMsg(`${learn.ids.length}単語を打ち終わりました 🎉`,
        `続けて「${rest.map(m => stepLabel(m, activeFlow.copyCounts)).join('」→「')}」で練習します。<br>（練習の結果は記録されません）`,
        'つづける', () => runFlowStep(nextIdx, false));
      return;
    }
    return finishFlow(`${learn.ids.length}単語を打ち終わりました`);
  }
  lastBatch = { ids: learn.ids.slice(), cat: learn.cat, series: learn.series.concat(learn.ids), kind: 'learn', steps: DEFAULT_STUDY_STEPS.slice() };
  renderChoose(`${learn.ids.length}単語を打ち終わりました`);
}

// 覚えた単語の練習。modes の順に、続けて行う
function startPractice(ids, modes) {
  startSession(ids.map(id => ({ id, kind: 'review', practice: true })),
    { practiceBatch: true, practiceIds: ids, chainRest: modes.slice(1), mode: modes[0] });
}

function renderCopy() {
  const w = cur.word, lang = cur.copy;
  const pat = learn.curPattern || learn.pattern;
  const isRetry = !!learn.retry;
  const cycles = learn.cycles || DEFAULT_COPY_COUNT;
  const unitLen = learn.unitLen || 1;
  const curNum = isRetry ? (learn.rep + 1) : (Math.floor(learn.rep / unitLen) + 1);
  const totNum = isRetry ? pat.length : cycles;
  const mixed = pat.indexOf('en') >= 0 && pat.indexOf('ja') >= 0;
  cur.layout = lang === 'en' ? layoutOf(w.en) : jaTarget(w);
  cur.isSlot = lang === 'en' ? (c => /[A-Za-z]/.test(c)) : isJaSlot;
  cur.tchars = lang === 'en'
    ? lettersOf(w.en).split('')
    : Array.from(cur.layout).filter(isJaSlot).map(c => c.normalize('NFKC'));
  cur.validLen = 0; cur.wrongIdx = -1; cur.wrongChar = ''; cur.comp = []; cur.compBad = false;

  const first = jaFirst(w);
  const restJa = w.ja.slice(first.length);
  const jaHtml = state.settings.jaFirstOnly && lang === 'ja' && restJa
    ? `<span class="hl">${rubyHTML(w, 0, first.length)}</span><span class="dim">${rubyHTML(w, first.length, w.ja.length)}</span>`
    : jaHTML(w);
  const cm = COPY_MODES[learn.step] || COPY_MODES.copy;
  const stageTxt = `${curNum}回目／${totNum}　${cm.short}（${lang === 'en' ? '英語を打つ' : '日本語を打つ'}）`;

  cardEl.innerHTML = `
    <div class="tag-line"><span class="tag new">${stageTxt}</span>${learn.retry ? '<span class="tag soft">やり直し</span>' : ''}</div>
    <div class="info-rows">
      <div class="irow"><span class="il">品詞</span><span class="iv">${esc(w.pos)}</span></div>
      <div class="irow"><span class="il">英語</span><span class="iv en${lang === 'en' ? ' target' : ''}"><span class="en-line"><span class="en-word">${esc(layoutOf(w.en))}</span><button class="btn-audio" id="btnSpeak" aria-label="発音">🔊</button></span>${knBlock(w, knLevel(w))}</span></div>
      <div class="irow"><span class="il">日本語</span><span class="iv ja${lang === 'ja' ? ' target' : ''}">${jaHtml}</span></div>
    </div>${exHTML(w)}`;
  $('btnSpeak').onclick = () => speakEn(w, true);
  if ($('knPeek')) $('knPeek').onclick = () => { $('knBox').innerHTML = `<div class="kn light">${knHTML(w.kn)}</div>`; };

  $('typeArea').innerHTML = `
    <div class="type-label">${lang === 'en' ? '↑ 上の英語を打ってください' : '↑ 上の日本語を打ってください（日本語入力をオンにして、変換したら Enter で確定）'}</div>
    <div class="slots" id="slots"></div>
    <input id="typeInput" class="type-input" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="${lang === 'en' ? 'ここに入力' : 'ここに入力（日本語）'}">
    <div class="rep-box" id="repBox">
      <div class="rep-text">${curNum}回目 / ${totNum}回${(mixed || (!isRetry && unitLen > 1)) ? `（${lang === 'en' ? '英語' : '日本語'}）` : ''}</div>
      <div class="rep-dots">${pat.map((p, i) => `<span class="rep-dot${i < learn.rep ? ' done' : i === learn.rep ? ' now' : ''}">${mixed ? (p === 'en' ? '英' : '日') : (i + 1)}</span>`).join('')}</div>
      <div class="rep-sub">単語 ${Math.min(learn.idx + 1, learn.queue.length)} / ${learn.queue.length}${learn.retry ? '（やり直し）' : ''}</div>
    </div>
    <div class="msg" id="msg"></div>`;
  const inp = $('typeInput');
  inp.addEventListener('compositionstart', () => { cur.composing = true; cur.compStart = inp.value.length; });
  inp.addEventListener('compositionend', () => { cur.composing = false; processCopy(); });
  inp.addEventListener('input', processCopy);
  $('slots').onclick = () => inp.focus();
  updateCopy();
  setTimeout(() => inp.focus(), 0);
}

function processCopy() {
  if (!cur || !cur.copy || cur.completed) return;
  const inp = $('typeInput');
  const lang = cur.copy;
  const T = cur.tchars;
  const raw = inp.value;
  let committedRaw = raw, compRaw = '';
  if (cur.composing && lang === 'ja') {
    committedRaw = raw.slice(0, cur.compStart);
    compRaw = raw.slice(cur.compStart);
  }
  const C = normTyped(committedRaw, lang);
  let lcp = 0;
  while (lcp < C.length && lcp < T.length && C[lcp] === T[lcp]) lcp++;

  if (lcp < C.length) {
    // 間違えた文字を赤く震わせ、バックスペースで消すまで先へ進めない
    inp.value = C.slice(0, lcp + 1).join('');
    cur.validLen = lcp;
    cur.wrongIdx = lcp;
    cur.wrongChar = C[lcp];
    cur.comp = []; cur.compBad = false;
    if (!cur.mistake) beep(180, 0.18);
    cur.mistake = true;
    updateCopy();
    return;
  }

  cur.wrongIdx = -1;
  cur.validLen = C.length;
  cur.comp = []; cur.compBad = false;
  if (compRaw) {
    // 変換前（ひらがな）が、答えのひらがなと合っているかだけ確認する。漢字の部分は確定後に判定
    const P = normTyped(compRaw, 'ja');
    cur.comp = P;
    const seg = T.slice(C.length, C.length + P.length);
    if (!seg.some(isIdeo)) {
      for (let i = 0; i < P.length; i++) {
        if (!isKana(P[i])) break;
        if (P[i] !== seg[i]) { cur.compBad = true; break; }
      }
    }
    if (cur.compBad) {
      if (!cur.mistake) beep(180, 0.18);
      cur.mistake = true;
    }
  }
  updateCopy();

  if (!cur.composing && C.length === T.length) { completeCopy(); return; }
  if (cur.validLen > (cur.lastValid || 0)) beep(520 + Math.min(cur.validLen, 12) * 30, 0.05);
  cur.lastValid = cur.validLen;
}

function updateCopy() {
  $('slots').innerHTML = slotsHTML(cur.layout, (li, ch) => {
    if (li < cur.validLen) return { cls: 'ok', ch };
    if (li === cur.wrongIdx) return { cls: 'bad', ch: cur.wrongChar };
    const ci = li - cur.validLen;
    if (cur.wrongIdx < 0 && ci < cur.comp.length) return { cls: cur.compBad ? 'bad' : 'comp', ch: cur.comp[ci] };
    const isNext = li === cur.validLen && cur.wrongIdx < 0 && !cur.comp.length;
    return { cls: 'ghost' + (isNext ? ' next' : ''), ch };
  }, cur.isSlot);
  const msg = $('msg');
  if (cur.completed) { msg.className = 'msg good'; msg.textContent = 'OK！'; }
  else if (cur.wrongIdx >= 0 || cur.compBad) { msg.className = 'msg bad'; msg.textContent = '間違えました。バックスペース(⌫)で消して打ち直してください'; }
  else { msg.className = 'msg'; msg.textContent = ''; }
}

function completeCopy() {
  if (cur.completed) return;
  cur.completed = true;
  const me = cur;
  const inp = $('typeInput');
  inp.blur();
  inp.disabled = true;
  updateCopy();
  beep(880, 0.12);
  autoSpeak(me.word);
  if (me.mistake) {
    if (me.copy === 'ja') learn.wordMissedJa = true;
    else learn.wordMissedEn = true;
  }
  setTimeout(() => {
    if (cur !== me || !learn) return;
    learn.rep++;
    const pat = learn.curPattern || learn.pattern;
    if (learn.rep >= pat.length) {
      const retryPat = buildRetryPattern(learn.step, learn.wordMissedEn, learn.wordMissedJa);
      if (retryPat.length && !learn.missed.some(x => x.id === me.word.id)) {
        learn.missed.push({ id: me.word.id, pattern: retryPat });
      }
      if (!retryPat.length) recordLearned(me.word.id);
      learn.rep = 0;
      learn.idx++;
      learn.wordMissedEn = false;
      learn.wordMissedJa = false;
    }
    nextLearnItem();
  }, 750);
}

// ---------- 覚えた後の選択画面 ----------
function renderChoose(note) {
  screen = 'choose';
  cur = null;
  setChrome();
  const ids = lastBatch ? lastBatch.ids : [];
  const cat = lastBatch ? lastBatch.cat : 'new';
  const size = state.settings.batchSize;
  const nextIds = categoryIds(cat, lastBatch ? lastBatch.series : []).slice(0, size);
  const isNew = cat === 'new';
  const usedCopy = lastBatch && lastBatch.steps && lastBatch.steps.some(isCopyStep);
  const doneVerb = isNew ? '覚えました' : (usedCopy ? '打ち直しました' : '復習しました');
  const nextVerb = isNew ? '覚える' : (usedCopy ? '打ち直す' : '復習する');
  cardEl.innerHTML = `
    <div class="done-title">${ids.length}単語を${doneVerb} 🎉</div>
    <div class="result-info">${note ? esc(note) + '<br>' : ''}${isNew
      ? `1回目の学習を記録しました（定着度 ${pct(B0)}% からスタート）。次の復習は約${fmtDur(-Math.log(THRESH) * S0 * H)}後が目安です。復習するたびに定着度が積み上がります。`
      : '再学習として記録しました（思い出しやすさが100%に戻り、定着度が少し上がりました）。'}</div>
    <div class="choose">
      <button class="btn-success big" id="chNext" ${nextIds.length ? '' : 'disabled'}>${nextIds.length
        ? `次の${nextIds.length}単語を${nextVerb}${isNew ? '' : `（${CAT_LABEL[cat]}）`} [Enter]`
        : (isNew ? '未学習の単語はありません' : `${CAT_LABEL[cat]}の残りはありません`)}</button>
      <div class="choose-title">この${ids.length}単語を練習する（練習の結果は記録されません）</div>
      <div class="btn-group">
        <button class="btn-secondary" data-practice="match">意味クイズ</button>
        <button class="btn-secondary" data-practice="tap">並び替え</button>
        <button class="btn-secondary" data-practice="fill">文字埋め</button>
        <button class="btn-secondary" data-practice="hint">最初の文字ヒント＋タイピング</button>
        <button class="btn-secondary" data-practice="type">完全タイピング</button>
      </div>
      <button class="btn-link" id="chHome">ホームへ</button>
    </div>`;
  $('chNext').onclick = () => startLearn(nextIds, cat, lastBatch.series, lastBatch.kind);
  $('chHome').onclick = renderHome;
  cardEl.querySelectorAll('[data-practice]').forEach(b => b.onclick = () => {
    startPractice(ids, [b.dataset.practice]);
  });
}

// ==========================================
// 定着度グラフ（一覧）
// ==========================================
let gFilter = 'all', gSort = 'Rasc', gQuery = '', gLimit = 300;
const FILTERS = [
  { key: 'all', label: 'すべて' },
  { key: 'due', label: '忘れかけ（復習の時間）' },
  { key: 'strong', label: '定着度80%以上' },
  { key: 'new', label: '未学習' }
];

// 定着度のひとこと
function levelOf(B) {
  if (B >= 0.8) return { cls: 'lv-high', text: 'ほぼ定着！ 長く覚えていられる状態です' };
  if (B >= 0.6) return { cls: 'lv-high', text: 'しっかり定着してきました' };
  if (B >= 0.3) return { cls: 'lv-mid', text: 'だいぶ覚えてきました。あと少し！' };
  return { cls: 'lv-start', text: '覚えたて。復習するたびに積み上がります' };
}
// 思い出しやすさのひとこと
function retrievalText(R) {
  if (R >= 0.7) return 'いま思い出せそうです';
  if (R >= 0.4) return '思い出しにくくなってきました';
  return '忘れかけています（復習のタイミング）';
}
function colorCls(B) {
  return B >= 0.8 ? 'lv-high' : B >= 0.5 ? 'lv-mid' : 'lv-start';
}

function renderGraphTab() {
  const tn = now();
  const scoped = baseList().filter(inScope);
  const N = scoped.length || 1;
  const rows = scoped.map(w => {
    const rec = state.learned[w.id];
    return { w, rec, R: rec ? retention(rec, tn) : null, B: rec ? rec.B : null };
  });
  const learned = rows.filter(r => r.rec);
  const sumR = learned.reduce((s, r) => s + r.B, 0);
  const avgLearned = learned.length ? sumR / learned.length : 0;
  const overall = sumR / N;
  const cHigh = learned.filter(r => r.B >= 0.8).length;
  const cMid = learned.filter(r => r.B >= 0.5 && r.B < 0.8).length;
  const cLow = learned.filter(r => r.B < 0.5).length;
  const cNew = scoped.length - learned.length;
  const cDue = learned.filter(r => r.R <= THRESH).length;

  $('summary').innerHTML = `
    <div class="kpi"><div class="kpi-v">${pct(overall)}%</div><div class="kpi-l">${scoped.length}語の定着度</div></div>
    <div class="kpi"><div class="kpi-v">${learned.length ? pct(avgLearned) + '%' : '-'}</div><div class="kpi-l">学習済み${learned.length}語の定着度（平均）</div></div>
    <div class="kpi"><div class="kpi-v">${cDue}</div><div class="kpi-l">忘れかけ（思い出しやすさ70%以下）</div></div>`;

  const seg = (n, cls) => n ? `<i class="${cls}" style="width:${n / N * 100}%"></i>` : '';
  $('stackbar').innerHTML = seg(cHigh, 'lv-high') + seg(cMid, 'lv-mid') + seg(cLow, 'lv-start') + seg(cNew, 'lv-new');
  $('legend').innerHTML = `
    <span><i class="lv-high"></i>80%以上 ${cHigh}語</span>
    <span><i class="lv-mid"></i>50〜80% ${cMid}語</span>
    <span><i class="lv-start"></i>50%未満 ${cLow}語</span>
    <span><i class="lv-new"></i>未学習 ${cNew}語</span>`;

  $('gFilter').innerHTML = FILTERS.map(f =>
    `<button class="chip${gFilter === f.key ? ' on' : ''}" data-filter="${f.key}">${f.label}</button>`).join('');

  const q = gQuery.trim().toLowerCase();
  let list = rows.filter(r => {
    if (gFilter === 'due' && !(r.rec && r.R <= THRESH)) return false;
    if (gFilter === 'strong' && !(r.rec && r.B >= 0.8)) return false;
    if (gFilter === 'new' && r.rec) return false;
    if (q && !(r.w.en.toLowerCase().includes(q) || r.w.ja.includes(q))) return false;
    return true;
  });
  const key = r => r.rec ? r.B : 2;   // 未学習は最後
  if (gSort === 'Rasc') list.sort((a, b) => key(a) - key(b) || a.w.id - b.w.id);
  else if (gSort === 'Rdesc') list.sort((a, b) => (b.rec ? b.B : -1) - (a.rec ? a.B : -1) || a.w.id - b.w.id);
  else if (gSort === 'due') list.sort((a, b) => (a.rec ? dueTime(a.rec) : Infinity) - (b.rec ? dueTime(b.rec) : Infinity) || a.w.id - b.w.id);
  else list.sort((a, b) => a.w.id - b.w.id);

  const shown = list.slice(0, gLimit);
  $('wordList').innerHTML = list.length ? shown.map(r => {
    const bar = r.rec
      ? `<span class="bar"><i class="${colorCls(r.B)}" style="width:${pct(r.B)}%"></i></span><span class="pc">${pct(r.B)}%</span>`
      : `<span class="bar"></span><span class="pc dim">未学習</span>`;
    return `<div class="row" data-id="${r.w.id}">
      <span class="no">${r.w.no || r.w.id}</span>
      <span class="en">${esc(layoutOf(r.w.en))}</span>
      <span class="ja">${esc(r.w.ja)}</span>${bar}</div>`;
  }).join('') + (list.length > gLimit ? `<button class="btn-secondary more-btn" id="gMore">さらに表示（残り${list.length - gLimit}語）</button>` : '')
    : '<div class="empty-list">該当する単語がありません</div>';
  if (list.length > gLimit) $('gMore').onclick = () => { gLimit += 300; renderGraphTab(); };
}

// ==========================================
// 単語ごとの忘却曲線グラフ
// ==========================================
const RANGES = { auto: null, '1d': 24, '3d': 72, '7d': 168, '30d': 720, '90d': 2160 };
const RANGE_LABEL = { auto: '自動', '1d': '1日', '3d': '3日', '7d': '7日', '30d': '30日', '90d': '90日' };
let detailId = null, detailRange = 'auto';

function chartSVG(rec, rangeKey) {
  const W = 680, HT = 330, ml = 48, mr = 18, mt = 20, mb = 56;
  const iw = W - ml - mr, ih = HT - mt - mb;
  const t0 = rec.first;
  const tn = Math.max(now(), t0);
  const due = dueTime(rec);
  const xMaxH = RANGES[rangeKey] || Math.max(24, ((Math.max(tn, due) - t0) / H) * 1.15);
  const tEnd = t0 + xMaxH * H;
  const X = ms => ml + iw * Math.min(Math.max((ms - t0) / H / xMaxH, 0), 1);
  const Y = r => mt + ih * (1 - r);
  let s = '';

  // 横線(%)
  [0, 0.25, 0.5, 0.75, 1].forEach(v => {
    s += `<line class="c-grid" x1="${ml}" x2="${W - mr}" y1="${Y(v)}" y2="${Y(v)}"/>
          <text class="c-ylab" x="${ml - 8}" y="${Y(v) + 4}" text-anchor="end">${v * 100}%</text>`;
  });
  s += `<line class="c-thresh" x1="${ml}" x2="${W - mr}" y1="${Y(THRESH)}" y2="${Y(THRESH)}"/>
        <text class="c-thlab" x="${W - mr - 4}" y="${Y(THRESH) - 5}" text-anchor="end">復習ライン（思い出しやすさ70%）</text>`;

  // 横軸(最初の学習からの経過時間)
  const steps = [1, 2, 3, 6, 12, 24, 48, 72, 168, 336, 720, 1440, 2160];
  const step = steps.find(v => xMaxH / v <= 8) || 2160;
  for (let h = 0; h <= xMaxH + 1e-9; h += step) {
    const t = t0 + h * H;
    const x = X(t);
    const lab = h === 0 ? '学習開始' : (step < 24 ? `${h}時間` : `${h / 24}日`);
    const d = new Date(t);
    const sub = step < 24 ? fmtDate(t) : `${d.getMonth() + 1}/${d.getDate()}`;
    s += `<line class="c-tick" x1="${x}" x2="${x}" y1="${Y(0)}" y2="${Y(0) + 5}"/>
          <text class="c-xlab" x="${x}" y="${Y(0) + 19}" text-anchor="middle">${lab}</text>
          <text class="c-xsub" x="${x}" y="${Y(0) + 33}" text-anchor="middle">${sub}</text>`;
  }

  // ① 定着度（積み上がる）：復習のたびに階段状に上がる
  const bPts = [{ t: rec.first, B: B0 }];
  rec.reviews.forEach(rv => bPts.push({ t: rv.t, B: rv.B1 != null ? rv.B1 : rec.B, from: rv.B0 != null ? rv.B0 : B0 }));
  const bPath = (ta, tb) => {
    // ta〜tb の範囲の階段グラフ
    let d = '', curB = B0, started = false;
    const put = (t, b) => { d += (started ? 'L' : 'M') + X(t).toFixed(1) + ',' + Y(b).toFixed(1); started = true; };
    bPts.forEach((p, i) => {
      if (i === 0) { curB = p.B; if (p.t >= ta && p.t <= tb) put(p.t, curB); return; }
      if (p.t > tb) return;
      if (p.t >= ta) { if (!started) put(ta, curB); put(p.t, curB); put(p.t, p.B); }
      curB = p.B;
    });
    if (!started) put(ta, curB);
    put(tb, curB);
    return d;
  };
  const pastEndB = Math.min(tn, tEnd);
  const dPast = bPath(t0, pastEndB);
  s += `<path class="c-barea" d="${dPast} L${X(pastEndB).toFixed(1)},${Y(0)} L${X(t0).toFixed(1)},${Y(0)} Z"/>`;
  s += `<path class="c-bline" d="${dPast}"/>`;
  if (tEnd > tn) s += `<path class="c-bline future" d="${bPath(tn, tEnd)}"/>`;
  // 定着度の数字（見やすい間隔でだけ表示）
  let lastLabX = -999;
  bPts.forEach((p, i) => {
    if (p.t > tEnd) return;
    const x = X(p.t);
    s += `<circle class="c-bdot" cx="${x}" cy="${Y(p.B)}" r="4"><title>${i === 0 ? '1回目の学習' : (i + 1) + '回目'} ${fmtDate(p.t)}／定着度 ${pct(p.B)}%</title></circle>`;
    if (x - lastLabX > 34) { s += `<text class="c-blab" x="${x + 5}" y="${Y(p.B) - 7}">${pct(p.B)}%</text>`; lastLabX = x; }
  });

  // ② 思い出しやすさ（時間で下がる）：復習のたびに100%に戻り、定着度が高いほどゆっくり下がる
  const segs = [];
  let start = rec.first, S = S0;
  rec.reviews.forEach(rv => { segs.push({ a: start, b: rv.t, S }); start = rv.t; S = rv.S1; });
  segs.push({ a: start, b: Infinity, S: rec.S });

  const pathOf = (seg, ta, tb) => {
    const n = 70;
    let d = '';
    for (let i = 0; i <= n; i++) {
      const t = ta + (tb - ta) * i / n;
      const r = Math.exp(-((t - seg.a) / H) / seg.S);
      d += (i ? 'L' : 'M') + X(t).toFixed(1) + ',' + Y(r).toFixed(1);
    }
    return d;
  };
  segs.forEach(seg => {
    const a = seg.a, b = Math.min(seg.b, tEnd);
    if (a >= tEnd || b <= a) return;
    const pastEnd = Math.min(b, tn);
    if (pastEnd > a) s += `<path class="c-line" d="${pathOf(seg, a, pastEnd)}"/>`;
    const fs = Math.max(a, tn);
    if (b > fs) s += `<path class="c-line future" d="${pathOf(seg, fs, b)}"/>`;
  });

  // 復習した時点（思い出した時の思い出しやすさ）
  rec.reviews.forEach((rv, i) => {
    if (rv.t > tEnd) return;
    const x = X(rv.t);
    s += `<line class="c-drop" x1="${x}" x2="${x}" y1="${Y(rv.R)}" y2="${Y(1)}"/>
          <circle class="c-dot ${rv.ok ? 'ok' : 'ng'}" cx="${x}" cy="${Y(rv.R)}" r="5.5">
            <title>${i + 2}回目 ${fmtDate(rv.t)}／その時の思い出しやすさ ${pct(rv.R)}%／${rv.restudy ? '再学習（タイピング）' : rv.ok ? '思い出せた' : '忘れた'}</title></circle>`;
  });
  // 1回目の学習
  s += `<circle class="c-dot first" cx="${X(t0)}" cy="${Y(1)}" r="5.5"><title>1回目の学習 ${fmtDate(t0)}</title></circle>`;

  // 次回復習の目安
  if (due <= tEnd && due >= t0) {
    const x = X(due), y = Y(THRESH);
    s += `<polygon class="c-due" points="${x},${y - 7} ${x + 7},${y} ${x},${y + 7} ${x - 7},${y}"><title>次回復習の目安 ${fmtDate(due)}</title></polygon>`;
  }

  // 現在
  if (tn <= tEnd) {
    const x = X(tn), R = retention(rec, tn), B = rec.B;
    const right = x > W - 190;
    const tx = x + (right ? -10 : 10);
    s += `<line class="c-now" x1="${x}" x2="${x}" y1="${mt}" y2="${Y(0)}"/>
          <circle class="c-nowdot" cx="${x}" cy="${Y(R)}" r="6.5"/>
          <circle class="c-nowdotb" cx="${x}" cy="${Y(B)}" r="6.5"/>
          <text class="c-nowlab b" x="${tx}" y="${mt + 14}" text-anchor="${right ? 'end' : 'start'}">いま 定着度 ${pct(B)}%</text>
          <text class="c-nowlab r" x="${tx}" y="${mt + 32}" text-anchor="${right ? 'end' : 'start'}">思い出しやすさ ${pct(R)}%</text>`;
  }

  return `<svg class="chart" viewBox="0 0 ${W} ${HT}" role="img" aria-label="定着度と思い出しやすさのグラフ">${s}</svg>`;
}

function openStory() {
  const b = curBook();
  if (!b) return;
  detailId = null;
  $('modalBody').innerHTML = `
    <div class="story-title">${esc(b.title)} <small>${esc(b.titleJa || '')}</small></div>
    <div class="story-note">${esc(b.note || '')}</div>
    <div class="story-lines">${b.lines.map((l, i) => `<div class="story-line"><span class="story-n">${i + 1}</span><div><div class="story-en">${esc(l.en)}</div><div class="story-ja">${esc(l.ja)}</div></div></div>`).join('')}</div>`;
  $('modal').hidden = false;
  document.body.classList.add('modal-open');
}
function openDetail(id) {
  detailId = id;
  renderDetail();
  $('modal').hidden = false;
  document.body.classList.add('modal-open');
}
function closeDetail() {
  $('modal').hidden = true;
  document.body.classList.remove('modal-open');
  detailId = null;
  if (!$('tab-graph').hidden) renderGraphTab();
}

function renderDetail() {
  const w = BY_ID[detailId];
  if (!w) return;
  const rec = state.learned[w.id];
  const head = `
    <div class="d-head">
      <div class="d-word">${esc(layoutOf(w.en))}</div>
      <button class="btn-audio" id="dSpeak" aria-label="発音">🔊</button>
      <span class="tag">${esc(w.pos)}</span>
    </div>
    <div class="d-ja">#${w.no || w.id}　${jaHTML(w)}</div>${exHTML(w)}`;

  if (!rec) {
    $('modalBody').innerHTML = head + `
      <div class="d-empty">この単語はまだ学習していません。<br>学習すると、ここに定着度と思い出しやすさのグラフが表示されます。</div>
      <div class="btn-group"><button class="btn-primary" id="dStudy">今すぐ学習する</button></div>`;
    $('dSpeak').onclick = () => speakEn(w, true);
    $('dStudy').onclick = () => { closeDetail(); switchTab('learn'); startLearn([w.id], 'new', [], 'learn'); };
    return;
  }

  const tn = now();
  const R = retention(rec, tn);
  const B = rec.B;
  const lv = levelOf(B);
  const due = dueTime(rec);
  const dueTxt = due <= tn ? 'いま復習のタイミングです' : `${fmtDur(due - tn)}後（${fmtDate(due)}ごろ）`;

  const rangeChips = Object.keys(RANGES).map(k =>
    `<button class="chip small${detailRange === k ? ' on' : ''}" data-range="${k}">${RANGE_LABEL[k]}</button>`).join('');

  let hist = `<tr><td>1</td><td>${fmtDate(rec.first)}</td><td>—</td><td>—</td><td>${pct(B0)}%</td><td>初回の学習</td></tr>`;
  rec.reviews.forEach((rv, i) => {
    const prev = i === 0 ? rec.first : rec.reviews[i - 1].t;
    hist += `<tr><td>${i + 2}</td><td>${fmtDate(rv.t)}</td><td>${fmtDur(rv.t - prev)}後</td><td>${pct(rv.R)}%</td>
      <td>${rv.B0 != null ? pct(rv.B0) + '% → <b>' + pct(rv.B1) + '%</b>' : '—'}</td>
      <td class="${rv.ok ? 'ok' : 'ng'}">${rv.restudy ? '再学習' : rv.ok ? '○' : '×'}${rv.hint ? '（ヒントあり）' : ''} <span class="dim">${esc(MODE_LABEL[rv.mode] || rv.mode)}</span></td></tr>`;
  });

  $('modalBody').innerHTML = head + `
    <div class="d-level ${lv.cls}">
      <div class="d-pct">${pct(B)}%</div>
      <div><div class="d-lvl-t">定着度（復習するたびに積み上がります）</div><div class="d-lvl-s">${lv.text}</div></div>
    </div>
    <div class="d-retr"><span>いまの思い出しやすさ</span><b>${pct(R)}%</b><span class="dim">${retrievalText(R)}</span></div>
    <div class="d-facts">
      <div><span>次の復習の目安</span><b>${dueTxt}</b></div>
      <div><span>思い出しやすさが70%に下がるまで</span><b>${fmtDur(-Math.log(THRESH) * rec.S * H)}</b></div>
      <div><span>学習回数</span><b>${rec.reviews.length + 1}回（復習${rec.reviews.length}回）</b></div>
    </div>
    <div class="d-range"><span>表示範囲</span>${rangeChips}</div>
    ${chartSVG(rec, detailRange)}
    <div class="chart-legend">
      <span><i class="ln g"></i>定着度（積み上がる）</span>
      <span><i class="ln"></i>思い出しやすさ（時間で下がる）</span>
      <span><i class="dot first"></i>初回の学習</span>
      <span><i class="dot ok"></i>思い出せた／再学習</span>
      <span><i class="dot ng"></i>忘れた</span>
      <span><i class="dia"></i>次回復習の目安</span>
      <span>実線＝これまで／破線＝今後の予測</span>
    </div>
    <div class="table-wrap"><table class="hist">
      <thead><tr><th>回</th><th>日時</th><th>前回から</th><th>その時の思い出しやすさ</th><th>定着度の変化</th><th>結果</th></tr></thead>
      <tbody>${hist}</tbody></table></div>
    <div class="btn-group"><button class="btn-primary" id="dReview">今すぐこの単語を復習する</button></div>
    <div class="note-small">※定着度は「記憶の二元理論」（ビョーク夫妻）、思い出しやすさはエビングハウスの忘却曲線をもとにした推定値です。</div>`;
  $('dSpeak').onclick = () => speakEn(w, true);
  $('dReview').onclick = () => { closeDetail(); switchTab('test'); startSession([{ id: w.id, kind: 'review' }]); };
}

// ==========================================
// タブ・設定・データ操作
// ==========================================
function switchTab(name) {
  const study = name !== 'graph';
  if (study && name !== activeStudyTab) {
    if (screen === 'learn' && !confirm('途中でやめると、まだ打ち終えていない単語は記録されません（打ち終えた単語は記録済みです）。タブを切り替えますか？')) return;
    activeStudyTab = name;
    document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
    $('tab-learn').hidden = false;
    $('tab-graph').hidden = true;
    renderHome();
    return;
  }
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  $('tab-learn').hidden = !study;
  $('tab-graph').hidden = study;
  if (name === 'graph') renderGraphTab();
  else {
    updateLearnStats();
    if (screen === 'home') renderHome();
  }
}

function renderTimeNow() {
  const off = state.offsetMs || 0;
  $('timeNow').textContent = off
    ? `仮想時刻：${fmtDate(now())}（実際より ${fmtDur(off)} 進めています）`
    : `現在の時刻：${fmtDate(now())}（時間は進めていません）`;
}

function exportRescue() {
  let raw = null;
  try { raw = localStorage.getItem(STORAGE_KEY + '_rescue'); } catch (e) { /* 無視 */ }
  if (!raw) { alert('退避したデータはありません'); return; }
  const a = document.createElement('a');
  a.setAttribute('href', 'data:text/json;charset=utf-8,' + encodeURIComponent(raw));
  a.setAttribute('download', 'kb7_rescue_data.json');
  document.body.appendChild(a); a.click(); a.remove();
}
function exportData() {
  state.lastExport = Date.now();
  saveState();
  renderBackupBanner();
  const str = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(state));
  const a = document.createElement('a');
  a.setAttribute('href', str);
  a.setAttribute('download', `kb7_progress_backup_${new Date().toISOString().slice(0, 10)}.json`);
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function importData(ev) {
  const file = ev.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    try {
      const imp = JSON.parse(e.target.result);
      if (!imp || typeof imp.learned !== 'object') { alert('ファイルの形式が正しくありません'); return; }
      migrateState(imp);
      if (confirm('現在の学習記録が上書きされます。よろしいですか？')) {
        const base = defaultState();
        state = Object.assign(base, imp, { settings: Object.assign(base.settings, imp.settings || {}) });
        state.settings.learnSteps = sanitizeSteps(state.settings.learnSteps, false);
        state.settings.reviewSteps = sanitizeSteps(state.settings.reviewSteps, false);
        const rawSet = imp.settings || {};
        COPY_STEP_KEYS.forEach(k => {
          const m = COPY_MODES[k];
          const leg = m.legacyProp ? rawSet[m.legacyProp] : null;
          state.settings[m.learnProp] = sanitizeCopyCount(rawSet[m.learnProp] != null ? rawSet[m.learnProp] : leg);
          state.settings[m.reviewProp] = sanitizeCopyCount(rawSet[m.reviewProp] != null ? rawSet[m.reviewProp] : leg);
        });
        state.settings.enRetryCount = sanitizeRetryCount(rawSet.enRetryCount);
        state.settings.jaRetryCount = sanitizeRetryCount(rawSet.jaRetryCount);
        state.settings.flowUpdatedAt = Number(state.settings.flowUpdatedAt) || Date.now();
        state.syncEpoch = Date.now();
        reconcileTwins();
        saveState();
        refreshAll();
        alert('学習記録をインポートしました');
      }
    } catch (err) {
      alert('ファイルの読み込みに失敗しました');
    }
  };
  reader.readAsText(file);
  ev.target.value = '';
}

function resetAll() {
  if (!confirm('これまでの学習記録がすべて消えます。よろしいですか？')) return;
  state = defaultState();
  state.syncEpoch = Date.now();
  saveState();
  refreshAll();
  alert('学習記録をリセットしました');
}

function refreshAll() {
  renderScopeBar();
  renderSaveInfo();
  renderBackupBanner();
  syncCopySettingInputs();
  $('jaFirst').checked = !!state.settings.jaFirstOnly;
  $('kanaMode').value = state.settings.kana || 'grad';
  $('homePage').value = state.settings.home || 'words';
  $('voiceMode').value = state.settings.voiceMode || 'auto';
  $('soundOn').checked = !!state.settings.sound;
  renderTimeNow();
  renderHome();
  if (!$('tab-graph').hidden) renderGraphTab();
}

// ==========================================
// イベント登録
// ==========================================
document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.tab)));
document.addEventListener('click', ev => {
  const b = ev.target.closest('button[data-say]');
  if (b) { ev.preventDefault(); speakWord(b.dataset.say); }
});

// localStorage の記録が空で、IndexedDB に控えがあるときは復元する
(function () {
  if (Object.keys(state.learned).length > 0 || loadNotice) return;
  idbKV.get('state').then(raw => {
    if (!raw) return;
    let st;
    try { st = parseSaved(raw); } catch (e) { return; }
    if (Object.keys(st.learned).length === 0 || Object.keys(state.learned).length > 0) return;
    state = st;
    loadNotice = 'ブラウザの保存データが消えていたため、控え（IndexedDB）から学習記録を復元しました。';
    saveState();
    refreshAll();
  }).catch(() => {});
})();

function setView(v) {
  if (v === viewMode || (v === 'book' && !BOOKS.length)) return;
  if (screen === 'learn' && !confirm('途中でやめると、まだ打ち終えていない単語は記録されません（打ち終えた単語は記録済みです）。ページを切り替えますか？')) return;
  viewMode = v;
  gLimit = 300;
  renderScopeBar();
  if (!$('tab-graph').hidden) renderGraphTab();
  else renderHome();
}
$('modeSwitch').addEventListener('click', () => setView(viewMode === 'book' ? 'words' : 'book'));
$('scopeBook').addEventListener('change', ev => {
  if (screen === 'learn' && !confirm('途中でやめると、まだ打ち終えていない単語は記録されません（打ち終えた単語は記録済みです）。本を切り替えますか？')) { renderScopeBar(); return; }
  state.settings.book = ev.target.value;
  saveState();
  gLimit = 300;
  renderScopeBar();
  if (!$('tab-graph').hidden) renderGraphTab(); else renderHome();
});
$('btnStory').addEventListener('click', openStory);
$('homePage').addEventListener('change', ev => { state.settings.home = ev.target.value; saveState(); });
function onScopeChange(level, theme) {
  if (screen === 'learn' && !confirm('途中でやめると、まだ打ち終えていない単語は記録されません（打ち終えた単語は記録済みです）。範囲を変えますか？')) { renderScopeBar(); return; }
  state.settings.level = level;
  state.settings.theme = theme;
  saveState();
  gLimit = 300;
  renderScopeBar();
  if (!$('tab-graph').hidden) renderGraphTab();
  else renderHome();
}
$('scopeLevel').addEventListener('change', ev => onScopeChange(ev.target.value, 'all'));
$('scopeTheme').addEventListener('change', ev => onScopeChange(state.settings.level, ev.target.value));

document.addEventListener('click', ev => {
  const b = ev.target.closest('button[data-mode]');
  if (b) {
    state.settings.mode = b.dataset.mode;
    if (screen === 'quiz' && session.mode) session.mode = b.dataset.mode;
    saveState();
    renderModeChips();
    renderHelp();
    if (screen === 'home') renderHome();
    else if (screen === 'quiz' && cur && cur.phase === 'q') {
      // 出題形式を変えたら、いまの問題を新しい形式でやり直す
      cur.mistake = false; cur.hint = false; cur.assist = false; cur.revealed = false;
      renderCard();
    }
    return;
  }
  const ct = ev.target.closest('button[data-cat]');
  if (ct) {
    state.settings.reviewCat = ct.dataset.cat;
    saveState();
    if (screen === 'home') renderHome();
    return;
  }
  const g = ev.target.closest('button[data-batch]');
  if (g) {
    state.settings.batchSize = Number(g.dataset.batch);
    saveState();
    if (screen === 'home') renderHome();
    return;
  }
  const ft = ev.target.closest('button[data-flow-toggle]');
  if (ft) {
    const k = ft.dataset.flowToggle;
    flowEditorOpen[k] = !flowEditorOpen[k];
    if (screen === 'home') renderHome();
    return;
  }
  const fbox = ev.target.closest('[data-flow-kind]');
  if (fbox) {
    const kind = fbox.dataset.flowKind;
    const steps = getStudySteps(kind).slice();
    const fa = ev.target.closest('button[data-flow-add]');
    if (fa) {
      if (steps.length < MAX_STUDY_STEPS && STUDY_STEP_MAP[fa.dataset.flowAdd]) {
        steps.push(fa.dataset.flowAdd);
        setStudySteps(kind, steps);
        if (screen === 'home') renderHome();
      }
      return;
    }
    const fd = ev.target.closest('button[data-flow-del]');
    if (fd) {
      const idx = Number(fd.dataset.flowDel);
      if (idx >= 0 && idx < steps.length) {
        steps.splice(idx, 1);
        setStudySteps(kind, steps);
        if (screen === 'home') renderHome();
      }
      return;
    }
    const fm = ev.target.closest('button[data-flow-move]');
    if (fm) {
      const parts = fm.dataset.flowMove.split(':').map(Number);
      const idx = parts[0], dir = parts[1], ni = idx + dir;
      if (idx >= 0 && idx < steps.length && ni >= 0 && ni < steps.length) {
        const tmp = steps[idx];
        steps[idx] = steps[ni];
        steps[ni] = tmp;
        setStudySteps(kind, steps);
        if (screen === 'home') renderHome();
      }
      return;
    }
    const fc = ev.target.closest('button[data-copy-count]');
    if (fc) {
      const stepKey = fc.dataset.copyStep || 'copy';
      const v = sanitizeCopyCount(fc.dataset.copyCount);
      setCopyCount(kind, v, stepKey);
      if (screen === 'home') renderHome();
      return;
    }
    const fp = ev.target.closest('button[data-flow-preset]');
    if (fp && FLOW_PRESETS[fp.dataset.flowPreset]) {
      setStudySteps(kind, FLOW_PRESETS[fp.dataset.flowPreset]);
      if (screen === 'home') renderHome();
      return;
    }
  }
});

let dragFlow = null;
function clearFlowDropMarks() {
  document.querySelectorAll('.flow-item.drop-before, .flow-item.drop-after, .flow-item.dragging').forEach(el => {
    el.classList.remove('drop-before', 'drop-after', 'dragging');
  });
}
function flowDropTarget(list, clientX, clientY) {
  const items = Array.from(list.querySelectorAll('.flow-item'));
  let best = null, bestDist = Infinity;
  items.forEach(el => {
    const r = el.getBoundingClientRect();
    const dx = clientX < r.left ? r.left - clientX : clientX > r.right ? clientX - r.right : 0;
    const dy = clientY < r.top ? r.top - clientY : clientY > r.bottom ? clientY - r.bottom : 0;
    const d = dx * dx + dy * dy;
    if (d < bestDist) { bestDist = d; best = el; }
  });
  return best;
}
document.addEventListener('dragstart', ev => {
  const item = ev.target.closest('.flow-item');
  if (!item) return;
  if (ev.target.closest('button')) { ev.preventDefault(); return; }
  const box = item.closest('[data-flow-kind]');
  if (!box) return;
  dragFlow = { kind: box.dataset.flowKind, fromIdx: Number(item.dataset.flowIdx) };
  ev.dataTransfer.effectAllowed = 'move';
  ev.dataTransfer.setData('text/plain', String(dragFlow.fromIdx));
  requestAnimationFrame(() => item.classList.add('dragging'));
});
document.addEventListener('dragover', ev => {
  if (!dragFlow) return;
  const box = ev.target.closest('[data-flow-kind]');
  if (!box || box.dataset.flowKind !== dragFlow.kind) return;
  const list = box.querySelector('.flow-list');
  if (!list || !list.contains(ev.target)) return;
  ev.preventDefault();
  ev.dataTransfer.dropEffect = 'move';
  const target = ev.target.closest('.flow-item') || flowDropTarget(list, ev.clientX, ev.clientY);
  box.querySelectorAll('.flow-item.drop-before, .flow-item.drop-after').forEach(el => {
    el.classList.remove('drop-before', 'drop-after');
  });
  if (!target || Number(target.dataset.flowIdx) === dragFlow.fromIdx) return;
  const r = target.getBoundingClientRect();
  target.classList.add(ev.clientX >= r.left + r.width / 2 ? 'drop-after' : 'drop-before');
});
document.addEventListener('drop', ev => {
  if (!dragFlow) return;
  const box = ev.target.closest('[data-flow-kind]');
  if (!box || box.dataset.flowKind !== dragFlow.kind) return;
  const list = box.querySelector('.flow-list');
  if (!list || !list.contains(ev.target)) return;
  ev.preventDefault();
  const target = ev.target.closest('.flow-item') || flowDropTarget(list, ev.clientX, ev.clientY);
  const { kind, fromIdx } = dragFlow;
  dragFlow = null;
  clearFlowDropMarks();
  if (!target) return;
  const targetIdx = Number(target.dataset.flowIdx);
  if (!Number.isFinite(fromIdx) || !Number.isFinite(targetIdx) || fromIdx === targetIdx) return;
  const r = target.getBoundingClientRect();
  let toIdx = ev.clientX >= r.left + r.width / 2 ? targetIdx + 1 : targetIdx;
  const steps = getStudySteps(kind).slice();
  if (fromIdx < 0 || fromIdx >= steps.length) return;
  const [moved] = steps.splice(fromIdx, 1);
  if (fromIdx < toIdx) toIdx--;
  if (toIdx === fromIdx) return;
  steps.splice(toIdx, 0, moved);
  setStudySteps(kind, steps);
  if (screen === 'home') renderHome();
});
document.addEventListener('dragend', () => {
  dragFlow = null;
  clearFlowDropMarks();
});

$('backHome').addEventListener('click', () => {
  if (screen === 'learn' && !confirm('途中でやめると、まだ打ち終えていない単語は記録されません（打ち終えた単語は記録済みです）。ホームに戻りますか？')) return;
  renderHome();
});

$('gFilter').addEventListener('click', ev => {
  const b = ev.target.closest('button[data-filter]');
  if (!b) return;
  gFilter = b.dataset.filter;
  gLimit = 300;
  renderGraphTab();
});
$('gQuery').addEventListener('input', ev => { gQuery = ev.target.value; gLimit = 300; renderGraphTab(); });
$('gSort').addEventListener('change', ev => { gSort = ev.target.value; gLimit = 300; renderGraphTab(); });
$('wordList').addEventListener('click', ev => {
  const row = ev.target.closest('.row');
  if (row) openDetail(Number(row.dataset.id));
});

$('modalClose').addEventListener('click', closeDetail);
$('modal').addEventListener('click', ev => { if (ev.target === $('modal')) closeDetail(); });
$('modalBody').addEventListener('click', ev => {
  const b = ev.target.closest('button[data-range]');
  if (b) { detailRange = b.dataset.range; renderDetail(); }
});

[['enRetryCount', 'en'], ['jaRetryCount', 'ja']].forEach(([id, lang]) => {
  const el = $(id);
  if (!el) return;
  el.addEventListener('change', ev => {
    const v = sanitizeRetryCount(ev.target.value);
    ev.target.value = v;
    setRetryCount(lang, v);
  });
});
$('jaFirst').addEventListener('change', ev => {
  state.settings.jaFirstOnly = ev.target.checked;
  saveState();
});
$('voiceMode').addEventListener('change', ev => { state.settings.voiceMode = ev.target.value; saveState(); });
$('btnSpeechTest').addEventListener('click', runSpeechTest);
$('kanaMode').addEventListener('change', ev => { state.settings.kana = ev.target.value; saveState(); });
$('soundOn').addEventListener('change', ev => { state.settings.sound = ev.target.checked; saveState(); });
$('btnExport').addEventListener('click', exportData);
$('btnRescue').addEventListener('click', exportRescue);
$('btnImport').addEventListener('click', () => $('importFile').click());
$('importFile').addEventListener('change', importData);
$('btnReset').addEventListener('click', resetAll);

document.querySelectorAll('[data-skip]').forEach(b => b.addEventListener('click', () => {
  const h = Number(b.dataset.skip);
  state.offsetMs = h === 0 ? 0 : (state.offsetMs || 0) + h * H;
  saveState();
  renderTimeNow();
  updateLearnStats();
  if (!$('tab-graph').hidden) renderGraphTab();
  if (screen === 'home') renderHome();
}));

// キーボード操作
document.addEventListener('keydown', ev => {
  if (!$('modal').hidden) {
    if (ev.key === 'Escape') closeDetail();
    return;
  }
  if ($('tab-learn').hidden) return;
  const tag = document.activeElement && document.activeElement.tagName;
  if (screen === 'choose' && ev.key === 'Enter' && !ev.isComposing && tag !== 'INPUT' && tag !== 'SELECT') {
    const btn = $('chNext');
    if (btn && !btn.disabled) {
      ev.preventDefault();
      btn.click();
    }
    return;
  }
  if (!cur) return;
  if (cur.phase === 'msg' && ev.key === 'Enter') {
    ev.preventDefault();
    cur.onNext();
  } else if (cur.phase === 'result' && ev.key === 'Enter') {
    ev.preventDefault();
    if (cur.ok) goNext(); else retryCurrent();
  } else if (cur.phase === 'q' && cur.opts && /^[1-8]$/.test(ev.key)) {
    matchPick(Number(ev.key) - 1);
  } else if (cur.phase === 'q' && !cur.copy && curMode() === 'card' && tag !== 'INPUT' && tag !== 'SELECT') {
    if (ev.code === 'Space') { ev.preventDefault(); revealCard(); }
    else if (ev.code === 'ArrowLeft') cardAnswer(false);
    else if (ev.code === 'ArrowRight') cardAnswer(true);
  }
});

// ==========================================
// 起動
// ==========================================
if ('speechSynthesis' in window) {
  refreshVoices();
  window.speechSynthesis.onvoiceschanged = refreshVoices;
}
// js/sync.js（Googleアカウントでの同期）が使う、アプリとの接続口
window.KB7 = {
  getState: () => state,
  // 同期で受け取った学習記録・流れ設定を反映する（学習中の画面は中断しない）
  applyRemote(learned, epoch, flow) {
    state.learned = learned;
    state.syncEpoch = epoch || 0;
    if (flow && typeof flow === 'object') {
      if (Array.isArray(flow.learnSteps)) state.settings.learnSteps = sanitizeSteps(flow.learnSteps, false);
      if (Array.isArray(flow.reviewSteps)) state.settings.reviewSteps = sanitizeSteps(flow.reviewSteps, false);
      COPY_STEP_KEYS.forEach(k => {
        const m = COPY_MODES[k];
        if (flow[m.learnProp] != null) state.settings[m.learnProp] = sanitizeCopyCount(flow[m.learnProp]);
        if (flow[m.reviewProp] != null) state.settings[m.reviewProp] = sanitizeCopyCount(flow[m.reviewProp]);
      });
      if (flow.enRetryCount != null) state.settings.enRetryCount = sanitizeRetryCount(flow.enRetryCount);
      if (flow.jaRetryCount != null) state.settings.jaRetryCount = sanitizeRetryCount(flow.jaRetryCount);
      if (flow.updatedAt != null) state.settings.flowUpdatedAt = Number(flow.updatedAt) || 0;
    }
    reconcileTwins();
    saveState({ quiet: true });
    this.refreshLight();
  },
  refreshLight() {
    updateLearnStats();
    renderSaveInfo();
    renderBackupBanner();
    if (screen === 'home') renderHome();
    if (!$('tab-graph').hidden) renderGraphTab();
  },
  migrateState, reconcileTwins, fmtDate, esc
};
refreshAll();
