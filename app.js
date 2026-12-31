'use strict';
/* מעקב הוצאות · גרסה 1
 * - הצעד הראשון הוא חיבור לגיליון (התחברות עם גוגל ובחירת הגיליון). בלי חיבור אין מסך בית.
 * - התקציב והקטגוריות נקראים מהגיליון (app/bridge.js, Google Sheets API).
 * - כל הוצאה נשמרת ביומן בגיליון ומעדכנת את התא הנכון בבקרה קבועה או בבקרה משתנה.
 * - מצב הדגמה קיים לפיתוח בלבד: כתובת עם ?demo.
 */

const COLORS = ['#BBD6FF', '#FFE49A', '#DDD3FF', '#EFE9DC', '#CBE6FF', '#FFEFC0', '#E8E3FF', '#C7DAFF', '#E6D3F0'];
const GROUPS = {
  'קניות': ['shopping-cart', 0], 'בילויים': ['cake-2', 1], 'שונות': ['shapes', 2], 'הוצאות בית': ['home-4', 3], 'בית': ['home-4', 3],
  'תקשורת': ['smartphone', 4], 'חינוך': ['graduation-cap', 5], 'תחבורה': ['car', 6], 'בריאות': ['heart-pulse', 7],
  'טיפוח ורפואה': ['heart-pulse', 7], 'בנקים ואשראי': ['bank', 8]
};
const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

/* ---------- עזרים ---------- */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad2 = n => String(n).padStart(2, '0');
const fmt = n => (n < 0 ? '−' : '') + '₪' + Math.abs(Math.round(n)).toLocaleString('en-US');   // S.hideAmt: הגדרה למכשיר הזה, מסתירה את סכום הקטגוריה ליד הכותרת
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* מצב פרטי */ } }
};
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const searchField = (id, ph, val, act, type) => `<div class="field srch"><i class="ri-search-line"></i><input id="${id}" type="${type || 'search'}" placeholder="${ph}" autocomplete="off" value="${esc(val)}"><button class="clr" data-act="${act}" aria-label="ניקוי החיפוש" ${val ? '' : 'hidden'}><i class="ri-close-circle-fill"></i></button></div>`;
const icon = n => n === 'coins' || n === 'money-dollar-circle' ? '<i class="ils" aria-hidden="true">₪</i>' : `<i class="ri-${n}-fill"></i>`;   // כסף מסומן ב-₪ ולא ב-$
const nowLocal = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
const parseDT = s => { const m = /^(\d+)-(\d+)-(\d+)T(\d+):(\d+)/.exec(s); return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]); };
// חודש פיננסי: אם החודש מתחיל ביום 10, ה-5 בפברואר שייך לינואר.
const finMonth = (d, start) => { let m = d.getMonth() + 1; if (d.getDate() < start) m = m === 1 ? 12 : m - 1; return m; };
const weekIdx = (d, start, m) => {
  const y = d.getFullYear(); let sd = new Date(y, m - 1, start); if (sd > d) sd = new Date(y - 1, m - 1, start);
  return Math.max(0, Math.min(4, Math.floor(Math.floor((d - sd) / 86400000) / 7)));
};
function whenText(dt) {
  const d = parseDT(dt), t = new Date(), y = new Date(); y.setDate(t.getDate() - 1);
  const same = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const day = same(d, t) ? 'היום' : same(d, y) ? 'אתמול' : `${DAYS[d.getDay()]}, ${d.getDate()} ב${MONTHS[d.getMonth()]}`;
  return { day, time: `${pad2(d.getHours())}:${pad2(d.getMinutes())}` };
}
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 2600); }

/* ---------- מצב ---------- */
const S = {
  cfg: LS.get('cfg', { sheetId: '', sheetName: '' }),
  month: null, current: { month: null, week: 0 }, startDay: 1,
  tab: 'var', period: 'month',
  data: { fixed: [], variable: [] }, entries: [],
  hideAmt: LS.get('hideAmt', false), screen: 'home', detailKey: null, sheet: null,
  order: LS.get('order', { g: {}, i: {} }), tags: LS.get('tags', {}),
  pending: LS.get('pending', []), lastSync: LS.get('lastSync', null),
  newVersion: '', who: LS.get('who', ''), eomRules: LS.get('eomRules', {}), decisions: LS.get('decisions', {}), deposits: LS.get('deposits', {}), ym: 0, curYm: 0, firstMonth: 0, locked: LS.get('locked', false), lockStage: 'welcome', pinEntry: '', pinMsg: '', pinFail: 0, pinUntil: 0, pinSetup: null, prefsTs: LS.get('prefsTs', 0), q: '', eq: '', error: null, loading: false, status: null, budgetCfg: null, preview: false, needAuth: false
};
const isLive = () => !!S.cfg.sheetId;
// מצב הדגמה קיים רק לפיתוח ולעיצוב (כתובת עם ?demo). משתמשת רגילה חייבת להתחבר לגיליון.
const DEV = new URLSearchParams(location.search).has('demo');

/* ---------- מצב הדגמה: תמונת מצב של הגיליון + הוצאות מקומיות ---------- */
const Demo = {
  snap: null,
  entries: () => LS.get('demoEntries', []),
  save: a => LS.set('demoEntries', a),
  async load() { if (!this.snap) this.snap = await (await fetch('data/snapshot.json')).json(); return this.snap; },
  budget(month) {
    const sd = this.snap.startDay || 1, now = new Date(), cm = finMonth(now, sd), mo = month || cm;
    const ents = this.entries().filter(e => finMonth(parseDT(e.dt), sd) === mo);
    const mk = (groups, isVar) => groups.map(g => ({
      name: g.name, items: g.items.map(it => {
        const es = ents.filter(e => e.key === it.key), o = { ...it, spent: es.reduce((a, e) => a + e.amount, 0) };
        if (isVar) { o.weeks = [0, 0, 0, 0, 0]; es.forEach(e => { o.weeks[weekIdx(parseDT(e.dt), sd, mo)] += e.amount; }); }
        return o;
      })
    }));
    return { ok: true, month: mo, ym: 202600 + mo, currentYm: 202600 + cm, firstMonth: 1, startDay: sd, currentMonth: cm, currentWeek: weekIdx(now, sd, cm), fixed: mk(this.snap.fixed, false), variable: mk(this.snap.variable, true) };
  }
};

/* ---------- תקשורת עם הגשר ---------- */
const authErr = msg => Object.assign(new Error(msg), { code: 'auth' });

/* התחברות עם גוגל (Google Identity Services). ההרשאה: רק קבצים שהמשתמשת בוחרת בבורר הקבצים (drive.file). */
const TOK = {   // ההרשאה נשמרת רק לתקופת הלשונית (sessionStorage), ולכן שורדת רענון ונעלמת בסגירה
  load() { try { const v = JSON.parse(sessionStorage.getItem('tok')); return v && v.t && v.e > Date.now() + 30000 ? v : null; } catch { return null; } },
  save(t, e) { try { sessionStorage.setItem('tok', JSON.stringify({ t, e })); } catch { /* מצב פרטי */ } },
  clear() { try { sessionStorage.removeItem('tok'); } catch { /* מצב פרטי */ } }
};
/* הכתובת של החשבון נשמרת במכשיר בלבד, כדי שגוגל לא תציג שוב בחירת חשבון בכל כניסה */
async function rememberAccount(tok) {
  try { const r = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: 'Bearer ' + tok } }); const j = await r.json(); if (j && j.email) LS.set('hint', j.email); } catch { /* לא קריטי */ }
}
const Auth = {
  tok: (TOK.load() || {}).t || null, exp: (TOK.load() || {}).e || 0, tc: null, _res: null, _rej: null,
  conf() { return window.APP_CONFIG || {}; },
  ready() { return !!this.conf().clientId; },
  valid() { return !!this.tok && Date.now() < this.exp - 30000; },
  init() {
    if (this.tc || !window.google || !google.accounts || !this.ready()) return;
    this.tc = google.accounts.oauth2.initTokenClient({
      client_id: this.conf().clientId, scope: 'https://www.googleapis.com/auth/drive.file openid email',
      callback: r => { if (r.error) { this._rej && this._rej(authErr(r.error)); return; } this.tok = r.access_token; this.exp = Date.now() + (r.expires_in || 3600) * 1000; TOK.save(this.tok, this.exp); LS.set('hadAuth', true); if (!LS.get('hint', '')) rememberAccount(this.tok); this._res && this._res(this.tok); },
      error_callback: e => this._rej && this._rej(authErr(e.type || 'popup'))
    });
  },
  request(prompt) {
    return new Promise((res, rej) => {
      this.init(); if (!this.tc) return rej(authErr('Google עדיין נטען או שחסרות הגדרות'));
      this._res = res; this._rej = rej; const hint = LS.get('hint', ''); this.tc.requestAccessToken(hint ? { prompt, hint } : { prompt });
    });
  },
  // אין חידוש אוטומטי בלי נגיעה של המשתמשת: חלון גוגל שנפתח לבד נחסם, ומציק. החידוש נעשה בנגיעה הראשונה או בכפתור "להתחבר לגיליון"
  token() { return this.valid() ? Promise.resolve(this.tok) : Promise.reject(authErr('פג תוקף ההתחברות')); },
  signIn() { return this.request(LS.get('hadAuth', false) ? '' : 'consent'); },          // בלחיצה של המשתמשת
  /* הרשאת קריאה בלבד ל-Google Sheets, נפרדת וזמנית: רק לייבוא קובץ תקציב קיים (בלי בורר הקבצים). נשמרת בזיכרון בלבד */
  readTok: null, readExp: 0,
  readValid() { return !!this.readTok && Date.now() < this.readExp - 30000; },
  requestRead() {
    return new Promise((res, rej) => {
      if (!window.google || !google.accounts || !this.ready()) return rej(authErr('Google עדיין נטען או שחסרות הגדרות'));
      const hint = LS.get('hint', '');
      const tc = google.accounts.oauth2.initTokenClient({
        client_id: this.conf().clientId, scope: 'https://www.googleapis.com/auth/spreadsheets.readonly',
        callback: r => { if (r.error) { rej(authErr(r.error)); return; } this.readTok = r.access_token; this.readExp = Date.now() + (r.expires_in || 3600) * 1000; res(r.access_token); },
        error_callback: e => rej(authErr(e.type || 'popup'))
      });
      tc.requestAccessToken(hint ? { prompt: '', hint } : { prompt: '' });
    });
  }
};

/* העדפות: נשמרות במכשיר ובגיליון (תא אחד בלשונית "הגדרות אפליקציה"); הגרסה החדשה יותר קובעת */
const reloadSoon = () => { clearTimeout(reloadSoon.t); reloadSoon.t = setTimeout(() => { if (isLive() && !S.locked) load(S.month, true); }, 900); };
const PT = { timer: null, pulled: false, busy: false };
const prefsNow = () => ({ ts: S.prefsTs, order: S.order, tags: S.tags, eomRules: S.eomRules, decisions: S.decisions, deposits: S.deposits });
function touchPrefs() {
  S.prefsTs = Date.now(); LS.set('prefsTs', S.prefsTs); LS.set('prefsDirty', true);
  clearTimeout(PT.timer); PT.timer = setTimeout(pushPrefs, 1500); PT.status = 'saving'; paintPrefs();
}
async function pushPrefs() {
  if (!isLive() || PT.busy || !LS.get('prefsDirty', false)) return;
  PT.busy = true; PT.status = 'saving'; paintPrefs();
  try {
    /* מיזוג לפני שמירה: כללים/החלטות/הפקדות שקיימים בגיליון ולא אצלי נשארים (איחוד לפי מפתח), כדי שמכשיר עם הגדרות ריקות לא ימחק כללים */
    const rem = (await call('prefs')).prefs;
    if (rem) {
      const mergeMonths = (r, l) => { const o = { ...r }; Object.keys(l || {}).forEach(m => { o[m] = { ...(r && r[m]), ...l[m] }; }); return o; };
      S.eomRules = { ...(rem.eomRules || {}), ...S.eomRules };
      S.decisions = mergeMonths(rem.decisions, S.decisions); S.deposits = mergeMonths(rem.deposits, S.deposits);
      LS.set('eomRules', S.eomRules); LS.set('decisions', S.decisions); LS.set('deposits', S.deposits);
    }
    await call('setPrefs', { prefs: prefsNow() }); LS.set('prefsDirty', false); PT.status = 'saved'; PT.at = Date.now(); LS.set('prefsSavedAt', PT.at); }
  catch (e) { PT.status = 'error'; if (e.code === 'auth') S.needAuth = true; /* יישלח בפעם הבאה */ }
  finally { PT.busy = false; paintPrefs(); }
}
/* חיווי שמירה של ההעדפות: שומר / נשמר (ומתי) / לא נשמר */
function prefsStatusHtml() {
  const pill = (c, t) => `<span class="sync ${c}">${t}</span>`;
  if (!isLive()) return pill('warn', 'נשמר במכשיר הזה בלבד');
  if (PT.status === 'saving') return pill('busy', 'שומר בגיליון…');
  if (PT.status === 'error' || LS.get('prefsDirty', false)) return pill('warn', 'עוד לא נשמר בגיליון, ינסה שוב אוטומטית');
  const at = PT.at || LS.get('prefsSavedAt', 0);
  return pill('ok', 'נשמר בגיליון אוטומטית' + (at ? ' · ' + agoText(at) : ''));
}
function paintPrefs() { const e = $('#ps'); if (e) e.innerHTML = prefsStatusHtml(); }
async function pullPrefs() {
  if (!isLive() || PT.pulled) return;
  try {
    const r = await call('prefs'); PT.pulled = true;
    const p = r.prefs;
    if (p && p.ts > S.prefsTs) {
      S.order = p.order || { g: {}, i: {} }; S.tags = p.tags || {}; S.eomRules = p.eomRules || {}; S.decisions = p.decisions || {}; S.deposits = p.deposits || {}; S.prefsTs = p.ts;
      LS.set('order', S.order); LS.set('tags', S.tags); LS.set('eomRules', S.eomRules); LS.set('decisions', S.decisions); LS.set('deposits', S.deposits); LS.set('prefsTs', S.prefsTs); LS.set('prefsDirty', false);
      render(); reloadSoon();
    } else if (!p || p.ts < S.prefsTs || LS.get('prefsDirty', false)) { if (!p) touchPrefs(); else LS.set('prefsDirty', true); pushPrefs(); }
  } catch (e) { /* בפעם הבאה */ }
}

function setupBridge() { Bridge.configure({ sheetId: S.cfg.sheetId, getToken: () => Auth.token() }); }
const call = (action, payload = {}) => S.locked ? Promise.reject(Object.assign(new Error('האפליקציה נעולה'), { code: 'locked' })) : Bridge.call(action, payload);

/* אנימציית חיבור לגיליון: מתחברת, קוראת את התקציב, מכינה את היומן, ואז האפליקציה עובדת */
function renderConn() {
  const c = S.conn, el = $('#conn');
  if (!c) { el.className = ''; el.innerHTML = ''; return; }
  const st = n => c.step > n ? 'done' : c.step === n ? 'act' : '';
  const done = c.step >= 4;
  el.className = 'on';
  el.innerHTML = `<div class="cn">
    <div class="cn-stage">
      <div class="cn-node"><img src="icon.svg" alt="" width="64" height="64"></div>
      <div class="cn-line ${done ? 'done' : ''}"><i class="cn-dot"></i></div>
      <div class="cn-node">${SHEETS_ICON}</div>
      ${done ? '<div class="cn-check"><span>✓</span>' + [0, 1, 2, 3, 4, 5, 6, 7].map(i => `<i style="--a:${i * 45}deg"></i>`).join('') + '</div>' : ''}
    </div>
    <h2>${done ? 'מחובר' : 'מחברים את הגיליון…'}</h2>
    <ul class="cn-steps">
      <li class="${st(1)}"><b></b>מתחברים לגיליון</li>
      <li class="${st(2)}"><b></b>${c.empty ? 'בודקים את הגיליון' : 'קוראים את התקציב'}${c.info ? `<small>${esc(c.info)}</small>` : ''}</li>
      <li class="${st(3)}"><b></b>מכינים את יומן ההוצאות</li>
    </ul>
    <p class="cn-sub">${done ? (c.empty ? 'הגיליון מוכן. השלב הבא: להגדיר בו את התקציב.' : 'מעכשיו כל הוצאה שמזינים נכנסת לגיליון, וכל שינוי בגיליון מופיע כאן.') : ''}</p></div>`;
}

/* חיבור בהדבקת קישור לא מביא שם: מבקשים אותו מגוגל פעם אחת ושומרים */
function ensureName() {
  if (S.cfg.sheetId && !S.cfg.sheetName && !ensureName.t) {
    ensureName.t = 1;
    call('fileTitle').then(r => { if (r && r.name) { S.cfg.sheetName = r.name; LS.set('cfg', S.cfg); render(); } }).catch(() => {}).finally(() => { ensureName.t = 0; });
  }
  return '';
}

async function connectFlow(quiet) {   // quiet: אחרי יצירת גיליון חדש אין מה "לחבר", רק טוענים בשקט (בלי מסך חיבור ובלי המתנות)
  const wait = ms => new Promise(r => quiet ? r() : setTimeout(r, ms));
  const R = () => { if (!quiet) renderConn(); };
  S.conn = { step: 1, info: '' }; R();
  try {
    await Promise.all([call('ping'), wait(800)]);
    S.conn.step = 2; R();
    const [b] = await Promise.all([call('budget', { rules: S.eomRules, decisions: S.decisions, deposits: S.deposits }), wait(900)]);
    const nv = b.variable.reduce((a, g) => a + g.items.length, 0), nf = b.fixed.reduce((a, g) => a + g.items.length, 0);
    S.conn.empty = nv + nf === 0; S.conn.info = S.conn.empty ? 'עדיין בלי תקציב' : `${nv} שוטפות ו-${nf} קבועות`; S.conn.step = 3; R();
    const [en] = await Promise.all([call('entries', { month: b.month }), wait(800)]);
    applyBudget(b); S.entries = en.entries; S.lastSync = Date.now(); LS.set('lastSync', S.lastSync); LS.set('cache', { b, en: en.entries });
    S.conn.step = 4; R(); await wait(1700);
    S.conn = null; renderConn(); S.screen = 'home'; render();
  } catch (err) {
    S.conn = null; renderConn();
    if (err.code === 'auth') S.needAuth = true;
    if (err.code === 'quota') { clearTimeout(load.qt); load.qt = setTimeout(() => { if (isLive() && !S.locked) load(S.month, true); }, 65000); }   // מנסה שוב לבד אחרי דקה
    S.error = err.code === 'quota' ? 'גוגל מאפשרת מספר מוגבל של פעולות בדקה, והגענו לגבול. הנתונים שלך בטוחים, והאפליקציה תתחבר שוב לבד בעוד דקה.' : err.code === 'access' ? 'אין גישה לגיליון. בחרי אותו שוב.' : err.code === 'auth' ? null : (err instanceof TypeError ? 'אין חיבור לאינטרנט.' : 'לא הצלחתי לקרוא את הגיליון: ' + err.message);
    if (/חסרה לשונית|לא נמצא/.test(err.message || '')) { S.cfg = { sheetId: '', sheetName: '' }; LS.set('cfg', S.cfg); setupBridge(); S.error = 'זה לא נראה כמו גיליון התקציב: ' + err.message; }
    render();
  }
}

/* מעבר לחשבון גוגל אחר: מנקים את ההתחברות והחשבון הזכור, וגוגל שואלת באיזה חשבון להתחבר */
async function switchAccount() {
  const n = (S.pending || []).length;
  if (n && !confirm(`יש ${n} הוצאות שעוד לא נשלחו לגיליון, והן יימחקו מהמכשיר אם תחליפי חשבון.\nלהחליף בכל זאת?`)) return;
  try {
    S.cfg = { sheetId: '', sheetName: '' }; S.needAuth = false; S.budgetCfg = null; S.data = { fixed: [], variable: [] }; S.entries = []; S.pending = []; S.lastSync = null; S.error = null; S.files = null; PT.pulled = false;
    ['cache', 'pending', 'lastSync', 'demoEntries', 'hadAuth', 'prefsDirty', 'hint'].forEach(k => { try { localStorage.removeItem(k); } catch { /* מצב פרטי */ } });
    if (Auth.tok && window.google && google.accounts) { try { google.accounts.oauth2.revoke(Auth.tok, () => {}); } catch { /* לא קריטי */ } }
    Auth.tok = null; Auth.exp = 0; TOK.clear(); LS.set('cfg', S.cfg); setupBridge();
    await Auth.request('select_account');
    S.needAuth = false; S.locked = false; LS.set('locked', false); S.screen = 'home'; S.error = null; await load();
  } catch (e) { toast('ההתחברות לא הושלמה'); render(); }
}

/* בורר הקבצים של גוגל: ההרשאה ניתנת רק לגיליון שנבחר */
async function pickSheet() {
  const c = Auth.conf();
  if (!Auth.ready() || !c.apiKey || !c.appId) { toast('חסרות הגדרות Google ב-config.js'); return; }
  try { if (!Auth.valid()) await Auth.signIn(); } catch (e) { toast('ההתחברות לא הושלמה'); return; }
  await new Promise(res => { if (window.gapi && gapi.load) gapi.load('picker', res); else setTimeout(res, 800); });
  if (!window.google || !google.picker) { toast('בורר הקבצים לא נטען, נסי שוב'); return; }
  const view = new google.picker.DocsView(google.picker.ViewId.SPREADSHEETS).setMode(google.picker.DocsViewMode.LIST);
  new google.picker.PickerBuilder().setAppId(c.appId).setOAuthToken(Auth.tok).setDeveloperKey(c.apiKey).setLocale('iw').addView(view)
    .setCallback(async d => {
      if (d.action !== google.picker.Action.PICKED) return;
      const f = d.docs[0]; S.cfg = { sheetId: f.id, sheetName: f.name }; LS.set('cfg', S.cfg); setupBridge();
      S.needAuth = false; S.budgetCfg = null; S.error = null;
      await connectFlow(); flush();
    }).build().setVisible(true);
}

/* הייבוא מקובץ קיים מוסתר מהלקוחות. כדי להפעיל אותו בשבילך: לפתוח את האפליקציה עם ?import בסוף הכתובת */
const SHOW_IMPORT = (() => { try { return /[?&]import\b/.test(location.search) || localStorage.getItem('showImport') === '1'; } catch (e) { return false; } })();
const monthSeq = () => (S.ord && S.ord.length ? S.ord : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
const prevMonth = () => { const q = monthSeq(), i = q.indexOf(S.month); return i > 0 ? q[i - 1] : null; };
const nextMonth = () => { const q = monthSeq(), i = q.indexOf(S.month); return i >= 0 && i < q.length - 1 ? q[i + 1] : null; };
/* רשימת חודשי התקציב (עד 12) עם שנה, לבחירה בתפריט נפתח */
function monthOptions() {
  const q = monthSeq(), i = Math.max(0, q.indexOf(S.month)), y0 = S.ym ? Math.floor(S.ym / 100) : new Date().getFullYear();
  return q.map((m, j) => { const t = y0 * 12 + (S.month - 1) + (j - i), mo = ((t % 12) + 12) % 12, yr = Math.floor(t / 12); return `<option value="${m}" ${m === S.month ? 'selected' : ''}>${MONTHS[mo]} ${yr}</option>`; }).join('');
}
function applyBudget(b) {
  S.ord = b.order || null; S.fmt = b.format || 1; S.ended = !!b.ended;
  S.ym = b.ym || 0; S.curYm = b.currentYm || 0; if (S.curYm && !LS.get('seenYm', 0)) LS.set('seenYm', S.curYm);   // התקנה ראשונה: בלי התרעה
  S.firstMonth = b.firstMonth || 0; S.month = b.month; S.startDay = b.startDay; S.current = { month: b.currentMonth, week: b.currentWeek };
  S.data = { fixed: b.fixed, variable: b.variable };
  S.preview = b.budgetFrozen === false;   // חודש עתידי: תצוגה מקדימה של התקציב
}

async function load(month, silent) {
  if (S.locked || S.wiz) return;   // באשף ההקמה והייבוא הגיליון לא מחובר, אז אין מה לטעון ברקע
  if (!isLive() && !DEV) { S.loading = false; render(); return; }
  S.loading = true; S.error = null; if (!silent) render();
  try {
    if (isLive()) {
      const b = await call('budget', { month, rules: S.eomRules, decisions: S.decisions, deposits: S.deposits });
      const en = await call('entries', { month: b.month });
      applyBudget(b); S.entries = en.entries; S.lastSync = Date.now(); LS.set('lastSync', S.lastSync); LS.set('cache', { b, en: en.entries });
      pullPrefs(); pushPrefs();
    } else {
      await Demo.load();
      const b = Demo.budget(month); applyBudget(b);
      S.entries = Demo.entries().filter(e => finMonth(parseDT(e.dt), b.startDay) === b.month);
    }
  } catch (err) {
    if (S.wiz) { S.loading = false; return; }   // טעינה שהתחילה לפני האשף: שגיאה שלה לא רלוונטית למסך ההקמה
    if (err.code === 'auth') { S.needAuth = true; S.error = null; }
    else S.error = err instanceof TypeError ? 'אין חיבור לגיליון כרגע.' : err.code === 'access' ? 'אין גישה לגיליון. בחרי אותו שוב בהגדרות.' : 'שגיאה מהגיליון: ' + err.message;
    const c = isLive() && LS.get('cache', null);
    if (c && !S.data.fixed.length && !S.data.variable.length) { applyBudget(c.b); S.entries = c.en; }
  }
  S.loading = false; render();
}

/* ---------- נתונים ---------- */
function findItem(key) {
  for (const [isVar, groups] of [[true, S.data.variable], [false, S.data.fixed]])
    for (const g of groups) for (const item of g.items) if (item.key === key) return { group: g.name, item, isVar };
  return null;
}
const gInfo = name => { const g = GROUPS[name]; return g ? { i: g[0], c: COLORS[g[1]] } : { i: 'folder-3', c: COLORS[3] }; };
function sortedGroups(groups, tab) {
  const ord = S.order.g[tab] || [];
  const gs = groups.slice().sort((a, b) => (ord.indexOf(a.name) + 1 || 99) - (ord.indexOf(b.name) + 1 || 99));
  return gs.map(g => {
    const io = S.order.i[tab + '|' + g.name] || [];
    return { ...g, items: g.items.slice().sort((a, b) => (io.indexOf(a.key) + 1 || 99) - (io.indexOf(b.key) + 1 || 99)) };
  });
}
function view(item, isVar) {
  const wk = isVar && S.period === 'week' && S.month === S.current.month;
  /* תצוגת שבוע: מה שנשאר מהחודש מתחלק שווה בשווה בין השבועות שנותרו (כולל הנוכחי).
     שבוע עם קנייה גדולה מקטין את מה שנשאר לשבועות הבאים, ואם החודש בחריגה, גם השבוע מראה את החריגה. */
  const monthLeft = item.budget + (item.carry || 0) - item.spent;
  const wkSpent = isVar ? ((item.weeks || [])[S.current.week] || 0) : 0, k = Math.max(1, ((item.weeks || []).length || 5) - S.current.week);
  const allow = (monthLeft + wkSpent) / k;                         // מה שהיה אפשר להוציא החודש בשבוע הזה, בתחילתו
  const weekly = Math.max(0, Math.round(allow));
  const carry = wk ? 0 : (item.carry || 0), planned = wk ? weekly : item.budget;
  const eff = planned + carry, budget = Math.max(0, eff), spent = wk ? wkSpent : item.spent;
  const p = budget > 0 ? spent / budget : (spent > 0 ? 2 : 0);
  const left = wk ? (monthLeft < 0 ? monthLeft : Math.max(0, Math.min(allow - wkSpent, monthLeft))) : eff - spent;   // חריגה שבועית בלבד לא הופכת לחריגה: היא מקטינה את מה שנשאר לשבועות הבאים
  const st = wk ? (left < -0.005 ? 'over' : p >= 0.8 ? 'warn' : 'ok') : (p > 1.0000001 || left < -0.005) ? 'over' : (isVar && p >= 0.8 && p < 1) ? 'warn' : 'ok';
  return { budget, eff, spent, p, st, carry, planned, left };
}
const tagsFor = key => { const set = new Set(S.tags[key] || []); S.entries.filter(e => e.key === key).forEach(e => (e.tags || []).forEach(t => set.add(t))); return [...set]; };

/* ---------- מסכים ---------- */
function agoText(ts) {
  if (!ts) return '';
  const m = Math.floor((Date.now() - ts) / 60000);
  if (m < 1) return 'עכשיו';
  if (m < 60) return 'לפני ' + m + ' דק׳';
  const d = new Date(ts), p = n => String(n).padStart(2, '0'), same = d.toDateString() === new Date().toDateString();
  return same ? 'בשעה ' + p(d.getHours()) + ':' + p(d.getMinutes()) : d.getDate() + '/' + (d.getMonth() + 1) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}
function syncPill() {
  if (!isLive()) return '';
  const busy = flushing || S.loading, n = S.pending.length, pill = (c, t) => `<span class="sync ${c}">${t}</span>`;
  const ago = agoText(S.lastSync), stale = S.lastSync && Date.now() - S.lastSync > 10 * 60000;
  if (S.needAuth) return pill('bad', 'לא מחובר' + (ago ? ' · עודכן ' + ago : ''));
  if (S.error) return /^אין חיבור/.test(S.error) ? pill('warn', 'אין חיבור' + (ago ? ' · עודכן ' + ago : '')) : pill('bad', 'שגיאה בגיליון');
  if (n) return busy ? pill('busy', 'שומר בגיליון…') : pill('warn', n + ' ממתינות');
  if (S.loading) return pill('busy', 'מתעדכן…');
  return stale ? pill('warn', 'עודכן ' + ago) : pill('ok', 'מעודכן ' + ago);
}

/* גרסה חדשה: בודקים אם הקובץ באתר שונה ממה שרץ עכשיו, ומציגים הודעה קטנה שלא חוסמת */
async function checkVersion() {
  try {
    const t = await (await fetch('app.js?v=' + Date.now(), { cache: 'no-store' })).text();
    const m = /\/\*v\*\/'([^']+)'/.exec(t);
    if (m && m[1] !== APP_VERSION && !S.newVersion) { S.newVersion = m[1]; if (S.screen === 'home' && !S.sheet) render(); }
  } catch { /* בלי רשת: לא קריטי */ }
}
function newVersionNotice() {
  return S.newVersion ? `<div class="banner soft nv"><i class="ri-refresh-fill"></i><span>יש גרסה חדשה של האפליקציה</span><button class="go" data-act="reloadApp">לרענון</button></div>` : '';
}
function newMonthNotice() {
  if (!isLive() || !S.curYm || S.ym !== S.curYm || S.month === S.firstMonth) return '';
  const seen = LS.get('seenYm', 0);
  if (!seen || seen >= S.curYm) return '';
  const prev = prevMonth() || (S.month === 1 ? 12 : S.month - 1);
  return `<div class="banner soft"><i class="ri-calendar-event-fill"></i><span>סיכום ${MONTHS[prev - 1]} מחכה לך</span><button class="go" data-act="summaryPrev">לסיכום</button><button class="x" data-act="dismissNew" aria-label="סגירה">${icon('close')}</button></div>`;
}
function banners() {
  let h = newVersionNotice() + newMonthNotice();
  if (!isLive() && DEV) h += `<div class="banner urgent"><i class="ri-link-unlink"></i><span><b>לא מחובר לגיליון</b></span><button class="go" data-act="pick">להתחבר לגיליון</button></div>`;
  if (S.ended && isLive()) h += `<div class="endcard"><i class="ri-calendar-check-fill"></i><b>תקופת הגיליון הסתיימה</b><p>כל חודשי התקציב בגיליון הזה נגמרו. כדי להמשיך לעקוב אחרי ההוצאות צריך גיליון חדש.</p><p><b>מה יקרה כשתקימי גיליון חדש:</b><br>• ייווצר קובץ חדש בדרייב שלך<br>• הסעיפים והתקציב יועתקו אליו<br>• היתרות יעברו לפי כללי סוף החודש<br>• הגיליון הנוכחי יישאר כמו שהוא, ואפשר לפתוח אותו</p><button class="btn" data-act="newYear">הקמת גיליון חדש</button></div>`;
  if (S.needAuth) h += `<div class="banner urgent"><i class="ri-link-unlink"></i><span><b>לא מחובר לגיליון</b></span><button class="go" data-act="signin">להתחבר לגיליון</button></div>`;
  if (S.pending.length) h += `<div class="banner"><i class="ri-cloud-off-fill"></i><span><b>${S.pending.length} הוצאות ממתינות</b> לסנכרון עם הגיליון.</span><button class="go" data-act="retry">נסי שוב</button></div>`;
  if (S.error) h += `<div class="banner err"><i class="ri-error-warning-fill"></i><span>${esc(S.error)}</span><button class="go" data-act="retry">נסי שוב</button></div>`;
  return h;
}

// חיפוש: שם קטגוריה או סעיף, וגם תגיות והערות של הוצאות (מה שהוקלד בהוספת הוצאה)
const hitText = (key, q) => {
  const t = (S.tags[key] || []).find(x => x.includes(q)); if (t) return 'תגית: ' + t;
  const e = S.entries.find(x => x.key === key && ((x.tags || []).some(y => y.includes(q)) || (x.note || '').includes(q)));
  if (!e) return '';
  const tag = (e.tags || []).find(y => y.includes(q));
  return tag ? 'תגית: ' + tag : 'הערה: ' + e.note;
};
const matchQ = (g, i, q) => !q || g.name.includes(q) || i.name.includes(q) || !!hitText(i.key, q);
function groupHtml(g, isVar, q) {
  const gi = gInfo(g.name);
  return `<section class="cat" data-g="${esc(g.name)}" style="--c:${gi.c}">
      <div class="ch"><span class="ci">${icon(gi.i)}</span><b>${esc(g.name)}</b>${S.hideAmt ? '' : `<span class="gs" title="הוצאת החודש">${fmt(g.items.reduce((a, i) => a + (i.spent || 0), 0))}</span>`}${q ? '' : `<span class="grip">${icon('draggable')}</span>`}</div>
      <div class="sg" data-g="${esc(g.name)}">${g.items.map(i => card(i, isVar)).join('')}</div></section>`;
}
function loadingHtml() {
  const card = (c, n) => `<section class="cat skc" style="--c:${c}"><div class="ch"><span class="ci">${SHEETS_ICON}</span><b>טוען מהגיליון<span class="dots"><i></i><i></i><i></i></span></b></div>
    <div class="sg">${Array.from({ length: n }, () => '<div class="sc sk0"><div class="sl"></div><div class="sl s2"></div></div>').join('')}</div></section>`;
  return `<div aria-live="polite">${card(COLORS[0], 3)}${card(COLORS[1], 2)}${card(COLORS[2], 2)}</div>`;
}
function catsHtml() {
  const q = S.q.trim();
  if (q) {   // חיפוש: גם בשוטפות וגם בקבועות בו זמנית
    const sec = (title, list, isVar) => { const gs = list.map(g => ({ ...g, items: g.items.filter(i => matchQ(g, i, q)) })).filter(g => g.items.length); return gs.length ? `<div class="secl">${title}</div>` + gs.map(g => groupHtml(g, isVar, q)).join('') : ''; };
    return sec('שוטפות', S.data.variable, true) + sec('קבועות', S.data.fixed, false) || '<div class="empty">לא נמצאה קטגוריה</div>';
  }
  const isVar = S.tab === 'var';
  const list = isVar ? S.data.variable : S.data.fixed;
  if (S.loading && !list.length) return loadingHtml();
  const groups = sortedGroups(list, S.tab);
  return groups.length ? groups.map(g => groupHtml(g, isVar, '')).join('') : (S.fmt === 2 ? emptyGuide() : '<div class="empty">אין שורות עם תקציב בעמודה F.<br>ממלאים סכומים בגיליון, והן יופיעו כאן.</div>');
}
function renderCats() {
  const el = $('#cats'); if (!el) return;
  el.innerHTML = catsHtml();
  const tb = $('#tabs'); if (tb) tb.hidden = !!S.q.trim();
  initSort();
  const off = !!S.q.trim(), c = window.Sortable && Sortable.get(el); if (c) c.option('disabled', off);
  el.querySelectorAll('.sg').forEach(g => { const x = window.Sortable && Sortable.get(g); if (x) x.option('disabled', off); });
}

function home() {
  const isVar = S.tab === 'var';
  const groups = sortedGroups(isVar ? S.data.variable : S.data.fixed, S.tab);
  const total = groups.reduce((a, g) => a + g.items.reduce((x, i) => x + i.budget, 0), 0);   // התקציב החודשי כמו שהוא, בלי גלגולים וחוסרים
  const cur = S.month === S.current.month;
  /* גיליון חדש בלי אף תקציב: אין מה לחפש או למיין, אז רק המדריך */
  const nb = S.fmt === 2 && !S.loading && !S.q.trim() && !sortedGroups(S.data.variable, 'var').length && !sortedGroups(S.data.fixed, 'fixed').length;
  return `
  <div class="top"><span class="app">מעקב הוצאות עם מאיה<span id="sp">${syncPill()}</span></span>${isLive() ? `<span class="gbs"><button class="gb ${S.loading ? 'spin' : ''}" data-act="refreshNow" aria-label="רענון נתונים">${icon('refresh')}</button><button class="gb" data-act="lock" aria-label="יציאה מהתקציב">${icon('lock')}</button></span>` : ''}</div>
  <div ${nb ? 'hidden' : ''}><div class="mt ${showSummary() ? 'hs' : ''}"><div class="mdd"><select id="mSel" aria-label="בחירת חודש" onchange="load(+this.value)">${monthOptions()}</select></div>
    ${showSummary() ? `<button class="sumbtn" data-act="summary">${icon('file-list-3')}סיכום ${S.curYm && S.ym < S.curYm ? (MONTHS[S.month - 1] || 'חודש') : 'החודש'}</button>` : ''}</div></div>
  ${banners()}
  <div ${nb ? 'hidden' : ''}>${searchField('hq', 'חיפוש לפי סעיף, תגית או הערה', S.q, 'clearQ')}
  <div id="tabs" ${S.q.trim() ? 'hidden' : ''}>
  <div class="seg"><button data-act="tab" data-v="var" class="${isVar ? 'on' : ''}">שוטפות</button><button data-act="tab" data-v="fixed" class="${!isVar ? 'on' : ''}">קבועות</button></div>
  ${isVar ? `<div class="seg sm"><button data-act="period" data-v="week" class="${S.period === 'week' ? 'on' : ''}" ${cur ? '' : 'disabled'}>שבוע</button><button data-act="period" data-v="month" class="${S.period === 'month' || !cur ? 'on' : ''}">חודש</button></div>` : ''}
  <div class="bu2"><span>תקציב ${isVar ? 'שוטפות' : 'קבועות'} <b class="num">${fmt(total)}</b>${S.preview ? ' · תצוגה מקדימה' : ''}</span></div>
  </div></div>
  <div class="cats" id="cats">${catsHtml()}</div>
  ${nav()}`;
}

function card(item, isVar) {
  const v = view(item, isVar);
  const alert = v.st === 'over' ? `<div class="al pink">חריגה של <span class="num">${fmt(v.left)}</span></div>` : v.st === 'warn' ? '<div class="al amb">מתקרבת לתקרה</div>' : '';
  return `<div class="sc ${v.st === 'over' ? 'ov' : ''}" data-act="open" data-k="${esc(item.key)}">
    <div class="tp"><div class="nm">${esc(item.name)}</div><button class="pls" data-act="add" data-k="${esc(item.key)}" aria-label="הוספת הוצאה ל${esc(item.name)}">+</button></div>
    <div class="am"><b class="num">${fmt(v.spent)}</b><span>נשאר <span class="num${v.left < -0.005 ? ' neg' : ''}">${fmt(v.left)}</span></span></div>
    ${v.p > 0 || v.st === 'over' ? `<div class="ln"><i style="width:${v.st === 'over' ? 100 : Math.min(100, v.p * 100)}%"></i></div>` : ""}${isVar && S.period === 'week' && S.month === S.current.month ? `<div class="mo">החודש: <span class="num">${fmt(item.spent)}</span> מתוך <span class="num">${fmt(Math.max(0, item.budget + (item.carry || 0)))}</span>${item.carry ? ` · כולל גלגול ${item.carry > 0 ? '+' : '−'}<span class="num">${fmt(Math.abs(item.carry)).replace('−', '')}</span>` : ''}</div>` : ''}${(() => { const q = S.q.trim(); return q && !item.name.includes(q) ? (h => h ? `<div class="mo">${esc(h)}</div>` : '')(hitText(item.key, q)) : ''; })()}${alert}</div>`;
}

function nav() {
  return `<nav class="nav"><button class="${S.screen === 'home' ? 'on' : ''}" data-act="home">${icon('home-5')}בית</button><button class="fab" data-act="fab" aria-label="הוספת הוצאה">+</button><button class="${S.screen === 'settings' || S.screen === 'eom' ? 'on' : ''}" data-act="settings">${icon('settings-3')}הגדרות</button></nav>`;
}

const EMPTY_ART = '<svg class="noexp" viewBox="0 0 120 84" width="108" height="76" aria-hidden="true"><rect x="8" y="10" width="104" height="66" rx="12" fill="none" stroke="currentColor" stroke-width="4"/><path d="M8 30 H112" stroke="currentColor" stroke-width="4"/><path d="M22 56 H46" stroke="currentColor" stroke-width="4" stroke-linecap="round"/><path d="M18 74 L102 8" stroke="#FAF8F4" stroke-width="10" stroke-linecap="round"/><path d="M18 74 L102 8" stroke="currentColor" stroke-width="4" stroke-linecap="round"/></svg>';   // כרטיס אשראי עם קו: אין הוצאות
/* מה יצר את המגולגל: חודשים קודמים של הסעיף, וההוצאות בכל חודש */
function carryPanel(item) {
  const v = S.carryV;
  if (!v || v.key !== item.key || v.month !== S.month) return '';
  if (v.loading) return '<div class="cpan"><p class="why">טוענת…</p></div>';
  if (v.err) return `<div class="cpan"><p class="why">${esc(v.err)}</p></div>`;
  const d = v.data, ms = d.months.filter(m => m.budget || m.carryIn || m.spent || m.entries.length);
  const mn = m => MONTHS[(m - 1) % 12];
  return `<div class="cpan"><p class="why">כך נוצר המגולגל. בכל חודש: תקציב ועוד מה שהגיע מקודם, פחות מה שהוצא.</p>
  ${d.opening ? `<div class="cmr"><span>יתרה מהקובץ הקודם</span><b class="num">${fmt(d.opening)}</b></div>` : ''}
  ${ms.map(m => `<div class="cmo"><div class="cmh"><b>${esc(mn(m.month))}</b><span class="num">עבר הלאה ${fmt(m.carryOut)}</span></div>
    <div class="cmr"><span>תקציב</span><span class="num">${fmt(m.budget)}</span></div>
    ${m.carryIn ? `<div class="cmr"><span>הגיע מקודם</span><span class="num">${fmt(m.carryIn)}</span></div>` : ''}
    <div class="cmr"><span>הוצאתי</span><span class="num">${fmt(m.spent)}</span></div>
    ${m.entries.map(e => `<div class="cme"><span>${esc(String(e.dt).slice(8, 10) + '/' + String(e.dt).slice(5, 7))}${e.note ? ' · ' + esc(e.note) : ''}${(e.tags || []).length ? ' · ' + esc(e.tags.join(', ')) : ''}</span><span class="num">${fmt(e.amount)}</span></div>`).join('')}</div>`).join('') || '<p class="why">אין חודשים קודמים להצגה.</p>'}
  <div class="cmr tot"><b>${ruleFor(item.key) === 'aside' ? (heldBefore(item.key, item.carry, item) >= item.carry - 0.005 ? 'בצד, לסעיף הזה' : 'אמור להיות בצד, לסעיף הזה') : heldBefore(item.key, item.carry, item) > 0.005 ? 'בצד, לסעיף הזה' : 'מגולגל לחודש הזה'}</b><b class="num">${fmt(d.total)}</b></div></div>`;
}

function detail() {
  const f = findItem(S.detailKey);
  if (!f) { S.screen = 'home'; return home(); }
  const { group, item, isVar } = f, gi = gInfo(group), v = view(item, isVar), eff = item.budget + (item.carry || 0), left = eff - item.spent;
  const all = S.entries.filter(e => e.key === item.key).sort((a, b) => b.dt.localeCompare(a.dt));
  if (S.tagFor !== item.key + '|' + S.month) { S.tagFor = item.key + '|' + S.month; S.tagF = ''; }
  const ents = S.tagF ? all.filter(e => (e.tags || []).includes(S.tagF)) : all;
  const multi = new Set(S.entries.map(e => e.by).filter(Boolean)).size > 1;
  const byTag = {}; all.forEach(e => (e.tags || []).forEach(t => { byTag[t] = (byTag[t] || 0) + e.amount; }));
  const tagRows = Object.entries(byTag).sort((a, b) => b[1] - a[1]);
  const mx = tagRows.length ? tagRows[0][1] : 1;
  const alert = v.st === 'over' ? `<div class="al pink" style="margin-top:12px">חריגה של <span class="num">${fmt(v.spent - v.budget)}</span></div>` : v.st === 'warn' ? '<div class="al amb" style="margin-top:12px">מתקרבת לתקרה</div>' : '';
  return `
  <div class="dh"><button class="gb" data-act="back" aria-label="חזרה">${icon('arrow-right-s')}</button></div>
  <div class="dt" style="--c:${gi.c}"><span class="ci">${icon(gi.i)}</span><div><b>${esc(item.name)}</b><span>${esc(group)} · ${MONTHS[S.month - 1]}</span></div></div>
  <div class="card dcard" style="--c:${gi.c}">
    <div class="dtop"><span class="ico">${icon('bank-card')}</span><div><small>הוצאתי החודש</small><b class="big num">${fmt(item.spent)}</b></div><span class="pct ${v.st === 'over' ? 'over' : ''}">${Math.round(eff > 0 ? item.spent / eff * 100 : (item.spent > 0 ? 100 : 0))}%</span></div>
    <div class="ln thick"><i style="width:${v.st === 'over' ? 100 : Math.min(100, eff > 0 ? item.spent / eff * 100 : (item.spent > 0 ? 100 : 0))}%;background:${v.st === 'over' ? 'var(--pink)' : 'var(--ink)'}"></i></div>
    ${item.carry ? `<p class="cx">${item.carry > 0 && heldBefore(item.key, item.carry, item) > 0.005 ? `הופקדו <span class="num">${fmt(heldBefore(item.key, item.carry, item))}</span> בחשבון הנפרד מחודשים קודמים. הם לא מתגלגלים, והם שמורים לסעיף הזה.` : item.carry > 0 ? ruleFor(item.key) === 'aside' ? ((S.deposits[S.ym] || {})[item.key] ? `נשארו <span class="num">${fmt(item.carry)}</span> מהחודש הקודם, והם בצד.` : `נשארו <span class="num">${fmt(item.carry)}</span> מהחודש הקודם. עוד לא סימנת שהפקדת אותם בצד.`) : `נשארו <span class="num">${fmt(item.carry)}</span> מהחודש הקודם, והם התווספו לתקציב החודש.` : `היה חוסר של <span class="num">${fmt(-item.carry)}</span> בחודש הקודם, והוא הופחת מהתקציב החודש.`}</p>` : ''}
    ${left < 0 && ruleFor(item.key) === 'aside' ? '<p class="cx neg">הסעיף בחריגה, ולכן אי אפשר להפקיד. ההפקדה תחכה עד שיהיה פלוס.</p>' : ''}
    <div class="dstats ${item.carry ? 'c3' : ''}"><div><small>התקציב</small><b class="num">${fmt(item.budget)}</b></div>${item.carry ? `<button class="cdet ${S.carryV && S.carryV.key === item.key && S.carryV.month === S.month ? 'on' : ''}" data-act="carryOpen" data-k="${esc(item.key)}"><small>${ruleFor(item.key) === 'aside' && item.carry > 0 ? (heldBefore(item.key, item.carry, item) >= item.carry - 0.005 ? 'בצד' : 'אמור להיות בצד') : heldBefore(item.key, item.carry, item) > 0.005 ? 'בצד' : 'מגולגל'} ${icon('arrow-down-s')}</small><b class="num">${item.carry > 0 ? '+' : '−'}${fmt(Math.abs(item.carry)).replace('−', '')}</b></button>` : ''}${left >= 0 ? `<div><small>נשאר</small><b class="num">${fmt(left)}</b></div>` : `<div class="ov"><small>חריגה</small><b class="num">${fmt(left)}</b></div>`}</div>
    ${carryPanel(item)}
    ${(() => {
      const d = (S.deposits[S.ym] || {})[item.key], dueAmt = left - heldBefore(item.key, item.carry, item), win = (S.curYm && S.ym < S.curYm) || showSummary() === 'now', isAside = ruleFor(item.key) === 'aside', can = dueAmt >= MIN_DEPOSIT && win;
      if (d) return `<div class="dpbox done">${icon('checkbox-circle')}<span>הופקד <b class="num">${fmt(d.amt)}</b> · ${esc(d.day)}${item.carry > 0.005 ? `<small style="display:block">בחשבון הנפרד אמורים להיות בסך הכול <span class="num">${fmt(left)}</span></small>` : ''}</span><button class="lnk" data-act="undepo" data-k="${esc(item.key)}">ביטול</button></div>`;
      return can ? `<div class="dpbox"><p class="why"><b>מומלץ להעביר את הכסף לחשבון נפרד עד שיידרש, כדי שלא יתערבב עם ההוצאות השוטפות.</b><br><br><b>בצד עכשיו: <span class="num">${fmt(heldBefore(item.key, item.carry, item))}</span></b><br>סמני "הפקדתי" רק אחרי שהעברת בפועל.</p><button class="chk" data-act="${isAside ? 'depo' : 'depoAside'}" data-k="${esc(item.key)}" data-v="${Math.round(dueAmt * 100) / 100}">${icon('coins')}הפקדתי <b class="num">${fmt(dueAmt)}</b></button></div>` : '';
    })()}
    ${v.st === 'warn' ? '<div class="al amb" style="margin-top:12px">מתקרבת לתקרה</div>' : ''}</div>
  ${tagRows.length ? `<div class="secl">לפי תגית</div><div class="tgl">${tagRows.map(([t, a]) => `<button class="tr ${S.tagF === t ? 'on' : ''}" data-act="tagF" data-v="${esc(t)}"><div><span>${esc(t)}</span><span class="tp2"><b class="num">${fmt(a)}</b><em>${Math.round(item.spent > 0 ? a / item.spent * 100 : 0)}%</em></span></div><div class="ln"><i style="width:${a / mx * 100}%"></i></div></button>`).join('')}</div>` : ''}
  ${S.tagF ? `<div class="tfl"><span>מציגה רק: <b>${esc(S.tagF)}</b> · <span class="num">${fmt(ents.reduce((x, e) => x + e.amount, 0))}</span></span><button data-act="tagF" data-v="${esc(S.tagF)}">הצגת הכול ${icon('close')}</button></div>` : ''}
  ${ents.length ? `<div class="secl secs"><span>ההוצאות החודש</span><b class="num">${fmt(ents.reduce((x, e) => x + e.amount, 0))}</b></div>` : ''}
  <div class="list">${ents.length ? ents.map(e => { const w = whenText(e.dt); return `<div class="e"><div>${esc(w.day)}<div class="tm"><span class="num">${w.time}</span></div>${(e.tags || []).length ? `<div class="etg">${e.tags.map(t => `<span>${esc(t)}</span>`).join('')}</div>` : ''}${e.note ? `<div class="en">${esc(e.note)}</div>` : ''}${multi && e.by ? `<div class="by">נוסף ע״י ${esc(e.by)}</div>` : ''}</div>
      <div class="ac"><b class="num">${fmt(e.amount)}</b><button data-act="edit" data-id="${esc(e.id)}" aria-label="עריכה">${icon('pencil')}</button><button data-act="del" data-id="${esc(e.id)}" aria-label="מחיקה">${icon('delete-bin-6')}</button></div></div>`; }).join('') : `<div class="emptyx">${EMPTY_ART}<p>עוד אין הוצאות החודש</p></div>`}</div>
  <div style="padding:var(--s4)"><button class="btn" data-act="add" data-k="${esc(item.key)}">+ הוספת הוצאה</button></div>
  ${nav()}`;
}

const EOM = { carry: 'לגלגל לחודש הבא', aside: 'לשים בצד', ask: 'לשאול' };
const EOM_HELP = [
  ['לגלגל לחודש הבא', 'היתרה עוברת לתקציב החודש הבא.'],
  ['לשים בצד', 'היתרה מועברת לחשבון נפרד. אם הסעיף בחריגה אי אפשר להפקיד, והחוסר מתגלגל עד שיהיה פלוס.'],
  ['לשאול', 'בסוף החודש האפליקציה שואלת מה לעשות.']
];
const eomRule = k => { const v = S.eomRules[k]; return v === 'box' ? 'aside' : v === 'part' ? 'ask' : EOM[v] ? v : ''; };   // ערכים מגרסאות קודמות
/* ---------- סיכום חודש: חריגות, היתרה שלא נוצלה, הפקדות בצד, והחלטות ---------- */
const LARGE_CARRY = 200;   // מגולגל מעל הסכום הזה מקבל התרעה עם המלצה להפקיד
const ruleFor = key => (S.decisions[S.ym] && S.decisions[S.ym][key]) || eomRule(key);
const nowDay = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return d.getDate() + '/' + (d.getMonth() + 1); };
/* סיכום החודש מופיע רק ביום האחרון של החודש הפיננסי (בהדגמה תמיד, לבדיקה) */
function showSummary() {
  if (DEV && !isLive()) return 'now';
  if (S.curYm && S.ym < S.curYm) return 'now';                       // צפייה בחודש שעבר: הסיכום שלו
  if (S.month !== S.current.month) return false;
  const t = new Date(), tm = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1);
  return finMonth(tm, S.startDay || 1) !== finMonth(t, S.startDay || 1) ? 'now' : false;   // היום האחרון של החודש
}
/* כמה מהמגולגל כבר הופקד בפועל בחשבון הנפרד (חודשים קודמים). מגולגל שלא סומן "הופקדתי" עדיין בחשבון הראשי, ולכן צריך להפקיד אותו */
function heldBefore(key, carry, it) {
  if (it && it.spent > it.budget + 0.005 && carry > 0.005) return 0;   // חריגה מהתקציב: משכו מהחשבון הנפרד, ולכן מפקידים מחדש את כל מה שנשאר
  let t = 0; Object.keys(S.deposits || {}).forEach(ym => { if (ym < S.ym && S.deposits[ym] && S.deposits[ym][key]) t += Number(S.deposits[ym][key].amt) || 0; });
  return Math.min(t, Math.max(0, carry || 0));
}
function summaryRows() {
  const rows = [];
  [['שוטפות', S.data.variable], ['קבועות', S.data.fixed]].forEach(([t, gs]) => gs.forEach(g => g.items.forEach(i => rows.push({ ...i, group: g.name, type: t, rule: ruleFor(i.key) }))));
  return rows;
}
function depToggle(key, val) {
  const d = (S.deposits[S.ym] || {})[key];
  return d ? `<button class="chk on" data-act="undepo" data-k="${esc(key)}" aria-label="ביטול סימון">${icon('check')}הופקד · ${esc(d.day)}</button>` : `<button class="chk" data-act="depo" data-k="${esc(key)}" data-v="${Math.round(val * 100) / 100}">${icon('coins')}הפקדתי</button>`;
}
const MIN_DEPOSIT = 20;   // על סכום קטן מזה אין טעם להציע להפקיד
function summaryScreen() {
  const rows = summaryRows(), dep = S.deposits[S.ym] || {};
  const left = r => r.budget + (r.carry || 0) - r.spent;     // היתרה (או החוסר) מול התקציב של החודש, כולל מה שגולגל אליו
  const E = 0.005, desc = (list, f) => list.slice().sort((x, y) => Math.abs(f(y)) - Math.abs(f(x)));   // מהסכום הגדול לקטן
  const over = desc(rows.filter(r => left(r) < -E), left), under = desc(rows.filter(r => Math.round(left(r)) >= 1), left);   // שארית של אגורות מוצגת כ-₪0, ולכן לא מופיעה
  const tag = r => ({ carry: 'מתגלגל', aside: 'לשים בצד', ask: 'לשאול' }[r.rule] || 'לא נבחר');
  const notAside = under.filter(r => r.rule !== 'aside');
  const unspent = notAside.reduce((a, r) => a + left(r), 0);
  const due = r => left(r) - heldBefore(r.key, r.carry, r);   // להפקדה: רק מה שחדש החודש, מה שהופקד קודם כבר בחשבון הנפרד
  const asideRows = rows.filter(r => r.rule === 'aside' && due(r) >= MIN_DEPOSIT).sort((x, y) => x.name.localeCompare(y.name, 'he'));   // לפי סדר האלף-בית
  const heldRows = rows.filter(r => r.rule === 'aside' && due(r) < MIN_DEPOSIT && heldBefore(r.key, r.carry, r) > E).sort((x, y) => x.name.localeCompare(y.name, 'he'));   // אין מה להפקיד החודש, אבל יש כסף בחשבון הנפרד
  const negAside = desc(rows.filter(r => r.rule === 'aside' && left(r) < -E), left);
  const askRows = desc(rows.filter(r => r.rule === 'ask' && left(r) > E), left);   // רק מי שבחרת עבורו "לשאול"
  const carryPos = rows.filter(r => r.rule === 'carry' && left(r) > E).reduce((a, r) => a + left(r), 0);
  const bigCarry = carryPos >= LARGE_CARRY;
  const done = S.curYm && S.ym < S.curYm;
  const amt = n => `<b class="num">${fmt(Math.abs(n))}</b>`;
  const rd = n => Math.round(n * 100) / 100;
  const toggle = (key, val) => { const d = dep[key]; return d ? `<button class="chk on" data-act="undepo" data-k="${esc(key)}" aria-label="ביטול סימון">${icon('check')}הופקד · ${esc(d.day)}</button>` : `<button class="chk" data-act="depo" data-k="${esc(key)}" data-v="${rd(val)}">${icon('coins')}הפקדתי</button>`; };
  const depRow = r => {
    const d = dep[r.key], held = heldBefore(r.key, r.carry, r) + (d ? Number(d.amt) || 0 : 0);   // אחרי "הפקדתי" הסכום שבצד כולל את ההפקדה של החודש
    const note = !d && r.carry > 0.005 && r.spent > r.budget + 0.005 ? ' · משכת מהחשבון הנפרד, מפקידים מחדש את מה שנשאר' : d || r.carry > 0.005 ? ` · בצד עכשיו ${fmt(held)}` : '';
    return `<div class="er"><span class="en2">${esc(r.name)}<small class="ea">${esc(r.group)}${note}</small></span><div class="dpr">${amt(d ? d.amt : due(r))}${toggle(r.key, due(r))}</div></div>`;
  };
  const carryBox = !bigCarry ? '' : dep._carry
    ? `<div class="dpbox done">${icon('checkbox-circle')}<span>הופקד <b class="num">${fmt(dep._carry.amt)}</b> · ${esc(dep._carry.day)}</span><button class="lnk" data-act="undepo" data-k="_carry">ביטול</button></div>`
    : `<div class="dpbox"><p class="why"><b>מומלץ להעביר את הכסף לחשבון נפרד עד שיידרש, כדי שלא יתערבב עם ההוצאות השוטפות.</b><br><br>סמני "הפקדתי" רק אחרי שהעברת בפועל.</p><button class="chk" data-act="depo" data-k="_carry" data-v="${rd(carryPos)}">${icon('coins')}הפקדתי <b class="num">${fmt(carryPos)}</b></button></div>`;
  const heldRow = r => `<div class="er"><span class="en2">${esc(r.name)}<small class="ea">${esc(r.group)}${r.carry > 0.005 && r.spent > r.budget + 0.005 ? ` · הוצאת ${fmt(r.spent - r.budget)} יותר מהתקציב, ומשכת אותם מהחשבון הנפרד` : ''}</small></span><div class="dpr"><span class="ea">בחשבון הנפרד</span>${amt(heldBefore(r.key, r.carry, r))}</div></div>`;
  const negRow = r => `<div class="er negrow"><span class="en2">${esc(r.name)}<small class="ea">${esc(r.group)}</small></span><b class="num neg">${fmt(left(r))}</b></div>`;
  const askRow = r => `<div class="er"><span class="en2">${esc(r.name)}<small class="ea">נשאר ${fmt(left(r))}</small></span><div class="seg3"><button data-act="decide" data-k="${esc(r.key)}" data-v="carry">לגלגל</button><button data-act="decide" data-k="${esc(r.key)}" data-v="aside">לשים בצד</button></div></div>`;
  const line = (r, val, note) => `<div class="al2"><span>${esc(r.name)}<small>${esc(r.group)}</small></span><span class="v">${note ? `<em>${note}</em>` : ''}<b class="num ${val < 0 ? 'neg' : ''}">${fmt(val)}</b></span></div>`;
  const lineD = r => `<div class="al2"><span>${esc(r.name)}<small>${esc(r.group)}</small></span><span class="v"><em>${tag(r)}</em><b class="num">${fmt(left(r))}</b>${dep[r.key] ? toggle(r.key, left(r)) : left(r) >= MIN_DEPOSIT ? `<button class="chk" data-act="depoAside" data-k="${esc(r.key)}" data-v="${rd(left(r))}">${icon('coins')}הפקדתי</button>` : ''}</span></div>`;
  const acc = (title, n, html, cls, sub, open) => `<details class="acc ${cls || ''}"${open ? ' open' : ''}><summary><span>${title}${sub ? `<small>${sub}</small>` : ''}</span><b class="num">${n}</b>${icon('arrow-down-s')}</summary><div class="accl">${html || '<p class="sp">אין</p>'}</div></details>`;
  const sec = (title, list, row, note) => list.length ? `<div class="secl">${title}</div><section class="sc2 eg sr">${note ? `<p class="sp" style="margin-top:0">${note}</p>` : ''}${list.map(row).join('')}</section>` : '';
  const showDeposit = asideRows.length || negAside.length || heldRows.length;
  return `
  <div class="dh"><button class="gb" data-act="home" aria-label="חזרה">${icon('arrow-right-s')}</button></div>
  <div class="dt"><div><b>סיכום ${MONTHS[S.month - 1] || ''}</b><span>${done ? 'החודש הסתיים' : 'החודש עוד לא הסתיים, הנתונים עד עכשיו'}</span></div></div>
  <div class="ps" id="ps">${prefsStatusHtml()}</div>
  <section class="sc2 accs">
    ${acc('חרגו מהתקציב', over.length, over.map(r => line(r, left(r), r.rule === 'carry' || r.rule === 'aside' || r.rule === 'ask' ? 'יגולגל כחוסר' : '')).join(''), 'over')}
    ${acc('הוצאו פחות מהמתוכנן', under.length, under.map(r => line(r, left(r), tag(r))).join(''))}
    <div class="acc x${S.unspOpen ? ' open' : ''}"><button class="accb" data-act="tgacc" aria-expanded="${!!S.unspOpen}"><span>נשאר כסף שלא הוצא<small>לא כולל מה שהופקד בצד</small></span><b class="num">${fmt(unspent)}</b>${icon('arrow-down-s')}</button>${carryBox}<div class="accl">${notAside.map(r => lineD(r)).join('') || '<p class="sp">אין</p>'}</div></div>
  </section>
  ${showDeposit ? `<div class="secl">כסף שנשאר בסעיפים שבחרת לשים בצד</div><section class="sc2 eg sr">${asideRows.length ? `<p class="sp">הפקדה לא נחשבת הוצאה: היא רק מונעת מהכסף להתערבב בשוטף, והיתרה ממשיכה לחודש הבא. סמני אחרי שהפקדת בפועל.</p>${asideRows.map(depRow).join('')}` : ''}${heldRows.length ? `<div class="subh">סעיפים עם יתרה בצד, ללא תקציב נוסף החודש</div>${heldRows.map(heldRow).join('')}` : ''}${negAside.length ? `<div class="subh">סעיפים בחריגה</div><p class="sp">אי אפשר להפקיד מינוס, אז החוסר מתגלגל לחודש הבא וההפקדה תחכה עד שיהיה פלוס.</p>${negAside.map(negRow).join('')}` : ''}</section>` : ''}
  ${sec('צריך להחליט', askRows, askRow, 'מה לעשות עם מה שנשאר בסעיפים האלה.')}
  ${nav()}`;
}
function eomItems() { return [['שוטפות', S.data.variable], ['קבועות', S.data.fixed]]; }
function eomCounts() {
  const c = { carry: 0, aside: 0, ask: 0 };
  eomItems().forEach(([, gs]) => gs.forEach(g => g.items.forEach(i => { const r = eomRule(i.key); if (r) c[r]++; })));
  return c;
}
const cnt = n => n === 1 ? 'סעיף אחד' : n + ' סעיפים';
function eomSummary() {   // מה שהוגדר עם וי, ואם יש סעיפים שעוד לא נבחרו: עיגול אדום עם המספר שלהם
  const c = eomCounts(), total = eomItems().reduce((n, [, gs]) => n + gs.reduce((m, g) => m + g.items.length, 0), 0), unsel = total - c.carry - c.aside - c.ask;
  const lines = [['carry', 'לגלגל לחודש הבא'], ['aside', 'לשים בצד'], ['ask', 'לשאול']].filter(([k]) => c[k] > 0);
  if (!lines.length && !unsel) return '<p class="sp" style="margin-top:0">עוד לא הוגדרו סעיפים.</p>';
  const rows = lines.map(([k, t]) => `<div class="eol"><i class="ri-checkbox-circle-fill"></i><b class="tg">${t}</b><b class="ecn">${cnt(c[k])}</b></div>`);
  if (unsel > 0) rows.push(`<div class="eol bad"><i class="ri-close-circle-fill"></i><b class="tg">${unsel === 1 ? 'לא נבחר' : 'לא נבחרו'}</b><b class="ecn">${cnt(unsel)}</b></div>`);
  return `<div class="eoml">${rows.join('')}</div>`;
}
function eomRows() {
  const q = S.eq.trim();
  const seg = k => `<div class="seg3">${Object.keys(EOM).map(v => `<button class="${eomRule(k) === v ? 'on' : ''}" data-act="eomSet" data-k="${esc(k)}" data-v="${v}">${EOM[v]}</button>`).join('')}</div>`;
  const left = i => `<small class="ea">תקציב <span class="num">${fmt(i.budget)}</span></small>`;   // רק התקציב, בלי המצב הנוכחי
  const out = eomItems().map(([t, gs]) => {
    const list = gs.map(g => ({ ...g, items: g.items.filter(i => matchQ(g, i, q)) })).filter(g => g.items.length);
    return list.length ? `<div class="secl">${t}</div>` + list.map(g => `<div class="sc2 eg"><div class="egh">${esc(g.name)}</div>${g.items.map(i => `<div class="er"><span class="en2">${esc(i.name)}${left(i)}</span>${seg(i.key)}</div>`).join('')}</div>`).join('') : '';
  }).join('');
  return out || (q ? '<div class="empty">לא נמצא סעיף</div>' : '<div class="empty">הסעיפים ייטענו אחרי החיבור לגיליון.</div>');
}
function eomScreen() {
  const all = []; eomItems().forEach(([, gs]) => gs.forEach(g => g.items.forEach(i => all.push(eomRule(i.key)))));
  const allCur = all.length && all.every(x => x === all[0]) ? all[0] : '';
  const segAll = `<div class="seg3">${Object.keys(EOM).map(v => `<button class="${allCur === v ? 'on' : ''}" data-act="eomAll" data-v="${v}">${EOM[v]}</button>`).join('')}</div>`;
  return `
  <div class="dh"><button class="gb" data-act="settings" aria-label="חזרה">${icon('arrow-right-s')}</button></div>
  <div class="dt"><div><b>סוף חודש</b><span>מה עושים עם היתרה בכל סעיף</span></div></div>
  <div class="ps" id="ps">${prefsStatusHtml()}</div>
  <section class="sc2 help">${EOM_HELP.map(([t, d]) => `<div class="hl"><b>${t}</b><span>${d}</span></div>`).join('')}</section>
  <section class="sc2 eg"><div class="er"><span class="en2"><b>עדכון סוף חודש לכל הסעיפים</b><small class="ea">בחירה כאן משנה את כולם</small></span>${segAll}</div></section>
  ${searchField('eq', 'חיפוש סעיף', S.eq, 'clearEq')}
  <div id="eomrows">${eomRows()}</div>
  <div class="foot">הבחירה נשמרת בגיליון, ומתעדכנת בכל המכשירים.</div>
  ${nav()}`;
}
function settings() {
  const live = isLive();
  const when = S.lastSync ? new Date(S.lastSync).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
  const c = S.budgetCfg, f2 = c && c.format === 2;
  const sheetUrl = live ? 'https://docs.google.com/spreadsheets/d/' + S.cfg.sheetId + '/edit' : '';
  const hasPin = !!PIN.get();
  const T = t => `<div class="secl">${t}</div>`;
  return `
  <div class="dh"><button class="gb" data-act="back" aria-label="חזרה">${icon('arrow-right-s')}</button></div>
  <div class="dt"><div><b>הגדרות</b></div></div>

  ${live ? T('התקציב') : ''}
  ${live ? `<section class="sc2">
    <div class="sh2">${icon('calendar-check')}<b>סוף חודש</b></div>
    <p class="sp">בסוף כל חודש נשארת יתרה בחלק מהסעיפים. כאן קובעים לכל סעיף מה לעשות איתה: להעביר לחודש הבא, להפריש בצד, או לשאול אותך כל פעם.</p>
    ${eomSummary()}
    <button class="btn sm o" data-act="eomScreen">${(() => { const k = eomCounts(); return k.carry + k.aside + k.ask > 0 ? 'עדכון סעיפים' : 'הגדרת הסעיפים'; })()}</button>
  </section>

  <section class="sc2">
    <div class="sh2">${icon('table')}<b>עמודת התקציב</b></div>
    ${budgetBlock()}
  </section>

  ${T('הגיליון שלי')}
  <section class="sc2">
    <div class="sh2">${icon('file-excel-2')}<b>הקובץ בדרייב</b></div>
    ${ensureName() || ''}<div class="fname">${esc(S.cfg.sheetName || S.cfg.sheetId)}</div>
    <div class="status"><span class="dot ${S.error ? 'bad' : 'ok'}"></span><b>${S.error ? 'יש בעיית חיבור' : 'מחובר'}</b></div>
    <p class="sp">סנכרון אחרון: ${esc(when)} · החודש מתחיל ביום ${S.startDay}</p>
    <p class="sp">בגיליון כותבים את התקציב ועורכים סעיפים. את ההוצאות מוסיפים מהאפליקציה.</p>
    <div class="brow">${!Auth.valid() ? '<button class="btn sm" data-act="signin">התחברות מחדש</button>' : ''}<a class="btn sm o" href="${esc(sheetUrl)}" target="_blank" rel="noopener">פתיחת הגיליון</a></div>
  </section>
  ${f2 ? periodCard(c, sheetUrl) : ''}

  ${T('אני והמכשיר')}
  <section class="sc2">
    <div class="sh2">${icon('user-3')}<b>השם שלי בגיליון</b></div>
    <p class="sp">מומלץ להגדיר שם כשהגיליון משותף לבני זוג. ליד כל הוצאה יופיע מי הוסיף אותה.</p>
    <input id="whoName" class="inp" type="text" maxlength="24" placeholder="למשל: מאיה" value="${esc(S.who)}" autocomplete="off">
  </section>

  <section class="sc2">
    <div class="sh2">${icon('eye')}<b>הצגת סכומי קטגוריה</b></div>
    <p class="sp">ליד שם כל קטגוריה מופיע סכום ההוצאות שלה החודש. אפשר להציג אותו או להסתיר. ההגדרה חלה רק על המכשיר הזה.</p>
    <div class="brow"><button class="btn sm ${S.hideAmt ? 'o' : ''}" data-act="showAmt">הצג</button><button class="btn sm ${S.hideAmt ? '' : 'o'}" data-act="hideAmt">הסתר</button></div>
  </section>

  <section class="sc2">
    <div class="sh2">${icon('lock')}<b>נעילה וקוד</b></div>
    <p class="sp"><b>קוד:</b> ${hasPin ? 'מבקשים אותו בכל כניסה לאפליקציה במכשיר הזה.' : 'קוד קצר שמבקשים בכל כניסה לאפליקציה במכשיר הזה. בלעדיו, מי שמחזיק במכשיר המחובר לגוגל יכול להיכנס.'}</p><p class="sp"><b>יציאה מהתקציב:</b> נועלת את האפליקציה עכשיו ומסתירה את הנתונים. הגיליון נשאר מחובר, וחוזרים פנימה עם ${hasPin ? 'הקוד' : 'גוגל'}.</p>
    <div class="brow"><button class="btn sm" data-act="lock">יציאה מהתקציב</button><button class="btn sm o" data-act="pinSetup">${hasPin ? 'שינוי קוד' : 'הגדרת קוד'}</button>${hasPin ? '<button class="btn sm danger" data-act="pinRemove">הסרת קוד</button>' : ''}</div>
  </section>

  ${T('מתקדם, רק לפעמים')}
  <details class="sc2 adv"${S.repairing || S.advOpen ? ' open' : ''}>
    <summary><span class="sh2" style="margin:0">${icon('tools')}<b>החלפה, ניתוק ושחזור</b></span></summary>
    <div class="advb">
      <p class="sp"><b>החלפת גיליון:</b> לחיבור לקובץ אחר, למשל אחרי שהתחלת תקופה חדשה או אם יש לך כמה קבצים.</p>
      <p class="sp"><b>הדבקת קישור:</b> לחיבור לגיליון שכבר חיברת פעם, אם הוא לא נמצא ברשימה.</p>
      <p class="sp"><b>ניתוק:</b> מנתק את האפליקציה מהגיליון במכשיר הזה. בגיליון עצמו כלום לא נמחק, ואפשר להתחבר אליו שוב.</p>
      <div class="brow">${Auth.ready() ? `<button class="btn sm o" data-act="start">החלפת גיליון</button><button class="btn sm o" data-act="pasteLink">הדבקת קישור</button><button class="btn sm danger" data-act="disconnect">ניתוק</button>` : ''}</div>
      ${f2 ? `<hr class="advh"><p class="sp"><b>שחזור לברירת מחדל:</b> מחזיר את הנוסחאות, הלשוניות וההגנות של הגיליון למצב המקורי, אם נמחקו או נהרסו. <b>התקציב וההוצאות לא נמחקים.</b> רק שינויים שעשית ידנית בדפי "קבועות" ו"משתנות" יימחקו.</p><button class="btn sm o" data-act="repair" ${S.repairing ? 'disabled' : ''}>${S.repairing ? '<i class="ri-loader-4-line busyi"></i> משחזרת, זה לוקח עד דקה…' : 'שחזור לברירת מחדל'}</button>` : ''}
    </div>
  </details>` : `
  ${T('חיבור')}
  <section class="sc2">
    <div class="sh2">${icon('links')}<b>חיבור לגיליון</b></div>
    <div class="status"><span class="dot"></span><b>לא מחובר</b></div>
    <p class="sp">מתחברים עם גוגל כדי ליצור גיליון או לפתוח את הגיליון הקיים.</p>
    ${!Auth.ready() ? '<p class="sp">חסרה הגדרת Google באפליקציה (קובץ config.js).</p>' : '<div class="brow"><button class="btn sm" data-act="start">התחברות עם גוגל</button></div>'}
  </section>`}

  ${!live && DEV ? `<section class="sc2"><div class="sh2">${icon('flask')}<b>הדגמה (פיתוח)</b></div><div class="brow"><button class="btn sm o" data-act="sample">הוצאות לדוגמה</button><button class="btn sm danger" data-act="resetDemo">איפוס</button></div></section>` : ''}
  <div class="foot">גרסה <span class="num">${APP_VERSION}</span></div>
  ${nav()}`;
}

/* ---------- נעילה: יציאה מהתקציב בלי לנתק את הגיליון ---------- */
const APP_VERSION = /*v*/'10.53 · 1.12';   // מתעדכן בכל שחרור, כדי לראות בטלפון שהגרסה החדשה נטענה
const PIN = {
  get() { return LS.get('pin', null); },
  async hash(pin, salt) { const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ':' + pin)); return [...new Uint8Array(h)].map(x => x.toString(16).padStart(2, '0')).join(''); },
  async set(pin) { const salt = [...crypto.getRandomValues(new Uint32Array(3))].join('-'); LS.set('pin', { s: salt, h: await this.hash(pin, salt) }); },
  async check(pin) { const p = this.get(); return !!p && (await this.hash(pin, p.s)) === p.h; },
  clear() { try { localStorage.removeItem('pin'); } catch { /* מצב פרטי */ } }
};
function lockApp() {
  closeSheet();
  // בכוונה בלי revoke: ביטול ההרשאה מוחק את הרשאת הגיליון, והכניסה הבאה הייתה מבקשת הרשאות ובחירת גיליון מחדש
  S.locked = true; LS.set('locked', true);
  S.data = { fixed: [], variable: [] }; S.entries = []; S.budgetCfg = null; S.q = ''; S.eq = ''; S.lastSync = null; S.error = null;
  Auth.tok = null; Auth.exp = 0; TOK.clear();
  ['cache', 'lastSync'].forEach(k => { try { localStorage.removeItem(k); } catch { /* מצב פרטי */ } });
  S.screen = 'home'; S.pinEntry = ''; S.pinMsg = ''; S.lockStage = 'welcome'; render();
}
async function finishUnlock() {
  try { await Auth.signIn(); } catch { S.pinMsg = 'ההתחברות לגוגל לא הושלמה. נסי שוב.'; S.error = S.lockStage === 'pin' ? null : S.pinMsg; render(); return; }
  S.locked = false; LS.set('locked', false); S.lockStage = 'welcome'; S.pinMsg = ''; S.pinEntry = ''; S.needAuth = false; S.error = null; render();
  await load(S.month); flush();
}
const pinDots = n => `<div class="dots4">${[0, 1, 2, 3].map(i => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</div>`;
const pinPad = () => `<div class="pinpad">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map(k => k === '' ? '<span></span>' : `<button data-act="${k === '⌫' ? 'pinDel' : 'pin'}" data-v="${k}">${k}</button>`).join('')}</div>`;
function lockScreen() {
  if (S.lockStage !== 'pin') return onboarding(true);
  return `<div class="dh"><button class="gb" data-act="lockBack" aria-label="חזרה">${icon('arrow-right-s')}</button></div>
  <div class="lockw" style="padding-top:var(--s3)"><div class="lk">${icon('lock')}</div><h2>הקלידי את הקוד</h2>
    ${pinDots(S.pinEntry.length)}<div class="pmsg">${esc(S.pinMsg)}</div>${pinPad()}<button class="lnk" data-act="pinForgot">שכחתי קוד</button></div>`;
}
async function resetPin() {
  if (!confirm('לאפס את הקוד? תתחברי מחדש עם גוגל והקוד יימחק. אפשר להגדיר קוד חדש בהגדרות. הנתונים בגיליון לא נפגעים.')) return;
  try { await Auth.request('select_account'); } catch { S.pinMsg = 'ההתחברות לגוגל לא הושלמה. הקוד לא אופס.'; render(); return; }
  PIN.clear(); S.pinFail = 0; S.pinUntil = 0; S.locked = false; LS.set('locked', false); S.lockStage = 'welcome'; S.pinMsg = ''; S.pinEntry = ''; S.needAuth = false; S.error = null;
  render(); toast('הקוד אופס. אפשר להגדיר קוד חדש בהגדרות.'); await load(S.month); flush();
}
function pinSetupScreen() {
  const st = S.pinSetup || { step: 1 };
  return `<div class="dh"><button class="gb" data-act="settings" aria-label="חזרה">${icon('arrow-right-s')}</button></div>
  <div class="lockw" style="padding-top:var(--s3)"><div class="lk">${icon('key-2')}</div><h2>${st.step === 1 ? 'בחרי קוד בן 4 ספרות' : 'הקלידי שוב לאישור'}</h2>
    ${pinDots(S.pinEntry.length)}<div class="pmsg">${esc(S.pinMsg)}</div>${pinPad()}</div>`;
}
async function pinPress(v) {
  if (S.pinUntil > Date.now()) return;
  S.pinEntry += v; S.pinMsg = '';
  if (S.pinEntry.length < 4) { render(); return; }
  const code = S.pinEntry; render();   // הספרה הרביעית מתמלאת לפני הבדיקה
  S.pinEntry = '';
  if (S.screen === 'pinsetup') {
    const st = S.pinSetup || (S.pinSetup = { step: 1, first: '' });
    if (st.step === 1) { st.first = code; st.step = 2; render(); return; }
    if (code === st.first) { await PIN.set(code); S.pinSetup = null; S.screen = 'settings'; render(); toast('הקוד נשמר'); }
    else { st.step = 1; st.first = ''; S.pinMsg = 'הקודים לא תואמים. נסי שוב.'; render(); }
    return;
  }
  if (await PIN.check(code)) { S.pinFail = 0; finishUnlock(); return; }
  S.pinFail++;
  if (S.pinFail >= 5) { S.pinUntil = Date.now() + 30000; S.pinFail = 0; S.pinMsg = 'יותר מדי ניסיונות. נסי שוב בעוד 30 שניות.'; } else S.pinMsg = 'קוד שגוי';
  render();
}

const ymLabel = ym => MONTHS[(ym % 100) - 1];
function budgetBlock() {
  if (!isLive()) return `<p class="sp">אחרי החיבור אפשר לבחור לאיזו עמודה בגיליון להתייחס. שינוי חל רק מהחודש הבא.</p>`;
  const c = S.budgetCfg;
  if (!c) return `<p class="sp">טוען…</p>`;
  if (c.format === 2 && !(c.columns && c.columns.length)) { c.columns = [{ col: 'E', header: 'מאזן קיים' }, { col: 'F', header: 'תקציב חדש' }]; c.current = c.current && c.current !== 'D' ? c.current : 'F'; }   // גרסת גשר ישנה במטמון: ברירת מחדל
  if (c.format === 2) return `<p class="sp">האפליקציה קוראת את סכום התקציב של כל סעיף מעמודה אחת בלשונית "התקציב" בגיליון. אפשר לבחור מאיזו עמודה, לפי הכותרת שלה בגיליון.</p>
    <div class="selw"><select id="cfgCol" class="sel">${c.columns.map(x => `<option value="${x.col}" ${x.col === c.current ? 'selected' : ''}>${esc(x.header)}${x.col === 'F' ? ' (ברירת מחדל)' : ''}</option>`).join('')}</select></div>
    <p class="sp">שינוי חל מהחודש הבא. החודש הנוכחי והחודשים שעברו נשארים כמו שהיו.</p>
    <button class="btn sm" data-act="saveCol">שמירה</button>`;
  const sel = c.pending ? c.pending.col : c.current;
  return `<div class="selw"><select id="cfgCol" class="sel">${c.columns.map(x => `<option value="${x.col}" ${x.col === sel ? 'selected' : ''}>${esc(x.header || 'עמודה ' + x.col)} · עמודה ${x.col}</option>`).join('')}</select></div>
    <p class="sp">בשימוש עכשיו: עמודה ${esc(c.current)}.${c.pending ? ` <b>מתוכנן: עמודה ${esc(c.pending.col)} מחודש ${esc(ymLabel(c.pending.from))}.</b>` : ''}<br>שינוי חל רק מחודש ${esc(ymLabel(c.nextYm))}. החודש הנוכחי והחודשים שעברו לא משתנים.</p>
    <button class="btn sm" data-act="saveCol">שמירה</button>`;
}


/* ---------- אשף: יצירת גיליון תקציב חדש ---------- */
function wizYms() { const n = new Date(), out = []; for (let i = -1; i < 6; i++) { const d = new Date(n.getFullYear(), n.getMonth() + i, 1); out.push(d.getFullYear() * 100 + d.getMonth() + 1); } return out; }
function migScreen() {
  const w = S.wiz, m = w.mig, sm = m.summary;
  const li = (n, t) => `<li><b class="num">${n}</b>${t}</li>`;
  return `<div class="top"><span class="app">מעקב הוצאות עם מאיה</span></div>
  <div class="wel wiz">
    <h2>העברה מקובץ קודם</h2>
    <div class="gname"><div class="gtag">${SHEETS_ICON.replace('width="56" height="72"', 'width="18" height="23"')}<span>הקובץ שנבחר:</span></div><b>${esc(m.name)}</b></div>
    ${!sm ? '<p class="sp">קוראת את הקובץ…</p>' : `<p>נמצאו בקובץ:</p>
    <ul class="msum">${li(sm.fixed + sm.variable, 'סעיפי הוצאות (' + sm.withBudget + ' עם תקציב)')}${li(sm.income, 'סעיפי הכנסה')}${li(sm.entries, 'הוצאות שהוזנו' + (sm.typed ? ' (מתוכן ' + sm.typed + ' שהוקלדו ישירות בגיליון)' : ''))}</ul>
    <p class="sp small">ייווצר גיליון חדש עם אותם סעיפים, תקציבים, יתרות, הערות והוצאות. הקובץ הקודם לא ישתנה.</p>`}
    ${S.error ? `<div class="hint" style="color:var(--pt)">${esc(S.error)}</div>` : ''}
    ${w.busy ? `<div class="prog" id="wizProg"><div class="pmsg" id="wizMsg">${esc(w.msg || 'מתחילה…')}</div><div class="pbar"><i id="wizBar" style="width:${w.pct || 0}%"></i></div><div class="ppct num" id="wizPct">${Math.round(w.pct || 0)}%</div><div class="psub">זה לוקח כחצי דקה. אפשר להשאיר את המסך פתוח.</div></div>`
    : `${sm ? '<button class="btn big" data-act="wizCreate">העברה ויצירת גיליון חדש</button>' : ''}<button class="lnk wback" data-act="migBack">חזרה</button>`}
  <div class="foot">גרסה <span class="num">${APP_VERSION}</span></div></div>`;
}
function wizard() {
  const w = S.wiz, yms = wizYms(), cur = new Date().getFullYear() * 100 + new Date().getMonth() + 1;
  if (w.mig) return migScreen();
  if (w.impOpen) return `<div class="top"><span class="app">מעקב הוצאות עם מאיה</span></div>
  <div class="wel wiz">
    <h2>ייבוא תקציב קיים</h2>
    <p>פתחי את הקובץ הקודם ב-Google Sheets, העתיקי את הקישור משורת הכתובת והדביקי כאן.</p>
    <input id="migUrl" class="sel" type="text" dir="ltr" placeholder="https://docs.google.com/spreadsheets/d/…" autocomplete="off" value="${esc(w.url || '')}" oninput="S.wiz.url = this.value" onpaste="setTimeout(() => { S.wiz.url = this.value; }, 0)" style="width:100%;padding:14px;text-align:left">
    <p class="sp small">גוגל תבקש הרשאה לקריאה בלבד של הקובץ. הקובץ הקודם לא ישתנה.</p>
    ${S.error ? `<div class="hint" style="color:var(--pt)">${esc(S.error)}</div>` : ''}
    <button class="btn big" data-act="migLoad">המשך</button>
    <button class="lnk wback" data-act="migBack">חזרה</button>
  <div class="foot">גרסה <span class="num">${APP_VERSION}</span></div></div>`;
  return `<div class="top"><span class="app">מעקב הוצאות עם מאיה</span></div>
  <div class="wel wiz">
    <h2>יצירת תקציב בדרייב</h2>
    <p>האפליקציה יוצרת גיליון ב-Google Drive שלך, שבו מגדירים תקציב. את ההוצאות מעדכנים בקלות דרך האפליקציה, והן נשמרות אוטומטית בגיליון.</p>
    <label class="lab">מאיזה חודש מתחיל התקציב?</label>
    <div class="selw"><select id="wizStart" class="sel">${yms.map(y => `<option value="${y}" ${y === w.startYm ? 'selected' : ''}>${MONTHS[(y % 100) - 1]} ${Math.floor(y / 100)}${y === cur ? ' (החודש)' : ''}</option>`).join('')}</select></div>
    <label class="lab">לכמה חודשים?</label>
    <div class="selw"><select id="wizMonths" class="sel">${[12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map(m => `<option value="${m}" ${m === w.months ? 'selected' : ''}>${m} חודשים</option>`).join('')}</select></div>
    <p class="sp small">בסוף התקופה האפליקציה תציע ליצור גיליון חדש ולהעביר אליו את היתרות.</p>
    ${S.error ? `<div class="hint" style="color:var(--pt)">${esc(S.error)}</div>` : ''}
    ${w.busy ? `<div class="prog" id="wizProg"><div class="pmsg" id="wizMsg">${esc(w.msg || 'מתחילה…')}</div><div class="pbar"><i id="wizBar" style="width:${w.pct || 0}%"></i></div><div class="ppct num" id="wizPct">${Math.round(w.pct || 0)}%</div><div class="psub">זה לוקח כחצי דקה. אפשר להשאיר את המסך פתוח.</div></div>`
    : `<button class="btn big" data-act="wizCreate">יצירת הגיליון</button>
    ${SHOW_IMPORT ? '<button class="lnk" data-act="migOpen" style="margin-top:var(--s4)">יש לי תקציב קיים לייבוא</button>' : ''}
    <button class="btn o" data-act="pick" style="margin-top:var(--s3)">יש לי גיליון ששיתפו איתי</button>
    <button class="lnk wback" data-act="wizCancel">חזרה</button>`}
  <div class="foot">גרסה <span class="num">${APP_VERSION}</span></div></div>`;
}
async function migLoad() {
  const w = S.wiz, inp = document.getElementById('migUrl'), val = (inp && inp.value) || w.url || '', m = /\/d\/([\w-]{20,})/.exec(val);
  if (!val.trim()) { S.error = 'השדה ריק. הדביקי את הקישור לקובץ הקודם.'; render(); return; }
  if (!m) { S.error = 'לא זיהיתי קישור של Google Sheets. פתחי את הקובץ הקודם, והעתיקי את הקישור משורת הכתובת.'; render(); return; }
  const id = m[1];
  try { await Auth.requestRead(); } catch (e) { S.error = 'ההרשאה לקריאת הקובץ לא ניתנה.'; render(); return; }
  w.impOpen = false; w.mig = { id: id, name: '', summary: null }; S.error = null; render();
  try {
    if (!Auth.valid()) await Auth.signIn().catch(() => null);
    Bridge.configure({ sheetId: '', getToken: () => Auth.token() });
    const r = await Bridge.call('migrate', { oldId: id, dryRun: true, readToken: Auth.readTok });
    w.mig.summary = r.summary; w.mig.name = r.summary.title || 'הקובץ שנבחר';
  } catch (err) { w.mig = null; w.impOpen = true; S.error = err.code === 'access' ? 'אין גישה לקובץ. ודאי שהתחברת עם החשבון שהקובץ נמצא בו.' : 'לא הצלחתי לקרוא את הקובץ: ' + (err.message || err); }
  render();
}
async function wizCreate() {
  const w = S.wiz; if (w.busy) return;
  try { await Auth.signIn(); } catch (e) { toast('ההתחברות לא הושלמה'); return; }
  w.busy = true; w.pct = 3; w.msg = 'מתחילה…'; S.error = null; render();
  let cap = 3;   // האחוז עולה לאט בין שלבים, כדי שהפס לא ייראה תקוע בשלב ארוך
  const paint = () => { const bar = document.getElementById('wizBar'); if (!bar) return; bar.style.width = w.pct + '%'; const m = document.getElementById('wizMsg'), p = document.getElementById('wizPct'); if (m) m.textContent = w.msg; if (p) p.textContent = Math.round(w.pct) + '%'; };
  const creep = setInterval(() => { if (w.pct < cap - 1) { w.pct += (cap - w.pct) * 0.08; paint(); } }, 400);
  try {
    Bridge.configure({ sheetId: '', getToken: () => Auth.token() });
    const onProgress = (pct, msg) => { w.pct = Math.max(w.pct, pct); cap = Math.min(99, pct + 22); w.msg = msg; paint(); };
    const r = w.mig ? await Bridge.call('migrate', { oldId: w.mig.id, readToken: Auth.readTok, onProgress: onProgress }) : await Bridge.createFile({ startYm: w.startYm, months: w.months, onProgress: onProgress });
    w.pct = 100; w.msg = 'הגיליון מוכן'; paint(); clearInterval(creep);
    S.cfg = { sheetId: r.id, sheetName: r.name }; LS.set('cfg', S.cfg); setupBridge();
    S.needAuth = false; S.budgetCfg = null; S.error = null; S.newFileUrl = r.url;
    await connectFlow(true); S.wiz = null; render(); flush();
    toast('הגיליון נוצר בדרייב שלך');
  } catch (err) { clearInterval(creep); w.busy = false; S.error = 'לא הצלחתי ליצור את הגיליון: ' + (err.message || err); render(); }
}


function periodCard(c, sheetUrl) {
  return `<section class="sc2">
    <div class="sh2">${icon('calendar-2')}<b>תקופת התקציב</b></div>
    <p class="sp">${ymLabel(c.startYm)} ${Math.floor(c.startYm / 100)} עד ${ymLabel(c.endYm)} ${Math.floor(c.endYm / 100)} (${c.months} חודשים).</p>
    ${c.ended ? '<p class="sp"><b>התקופה הסתיימה.</b> כדי להמשיך לעקוב צריך גיליון חדש.</p><button class="btn sm" data-act="newYear">פתיחת גיליון חדש</button>' : '<p class="sp">כשהתקופה תסתיים, האפליקציה תציע לך להקים גיליון חדש.</p>'}
  </section>`;
}

/* ---------- כניסה: מוצאים את הגיליון של המשתמשת, או יוצרים חדש ---------- */
async function startFlow() {
  try { if (!Auth.valid()) await Auth.signIn(); } catch (e) { toast('ההתחברות לא הושלמה'); return; }   // כבר מחוברת: בלי חלון גוגל (באייפון הוא נפתח בדפדפן)
  let files = [];
  try { Bridge.configure({ sheetId: '', getToken: () => Auth.token() }); files = await Bridge.listFiles(); } catch (e) { files = []; }
  S.error = null;
  if (!files.length) { S.wiz = { startYm: new Date().getFullYear() * 100 + new Date().getMonth() + 1, months: 12, busy: false }; render(); return; }
  if (files.length === 1) { await useFile(files[0]); return; }
  S.files = files; render();
}
async function useFile(f) {
  S.files = null; S.cfg = { sheetId: f.id, sheetName: f.name }; LS.set('cfg', S.cfg); setupBridge();
  S.needAuth = false; S.budgetCfg = null; S.error = null; await connectFlow(); flush();
}
function filesScreen() {
  return `<div class="top"><span class="app">מעקב הוצאות עם מאיה</span></div>
  <div class="wel wiz"><h2>איזה גיליון להפעיל?</h2><p>מצאנו כמה גיליונות שלך. בחרי את גיליון התקציב.</p>
    ${S.files.map(f => `<button class="btn o" data-act="useFile" data-k="${esc(f.id)}" style="margin-bottom:var(--s3)">${esc(f.name)}</button>`).join('')}
    <button class="btn o" data-act="pick" style="margin-bottom:var(--s3)">בחירת גיליון ששיתפו איתי</button>
    <button class="btn" data-act="wizStart">יצירת גיליון חדש</button>
    <button class="lnk" data-act="switchAcct" style="margin-top:var(--s3)">להתחבר עם חשבון גוגל אחר</button>
    <button class="lnk" data-act="filesBack" style="margin-top:var(--s3)">חזרה</button></div>`;
}

/* גיליון חדש בלי תקציב: מסבירים מה עושים */
function emptyGuide() {
  const url = 'https://docs.google.com/spreadsheets/d/' + S.cfg.sheetId + '/edit';
  const steps = [
    ['links', 'פתחי את הגיליון', 'העתיקי את הקישור ופתחי אותו במחשב.'],
    ['edit-2', 'התאימי את הסעיפים', 'בלשונית <b>"התקציב"</b> אפשר לשנות שמות, למחוק סעיפים מיותרים ולהוסיף שורות.'],
    ['money-dollar-circle', 'הגדירי סכומים', 'בעמודת <b>"תקציב חדש"</b>, הזיני סכום לכל סעיף הכנסה או הוצאה שרלוונטי לך.'],
    ['refresh', 'חזרי לאפליקציה', 'משכי למטה לרענון. הסעיפים שהגדרת להם תקציב יופיעו כאן.']
  ];
  return `<div class="guide"><div class="gh"><b>התקציב עדיין לא הוגדר</b><span>מומלץ להגדיר את התקציב במחשב.</span></div>
    <div class="gname"><div class="gtag">${SHEETS_ICON.replace('width="56" height="72"', 'width="18" height="23"')}<span>הגיליון שלך נשמר בדרייב בשם:</span></div><b>${esc(S.cfg.sheetName || '')}</b></div>
    <ol class="steps">${steps.map((t, i) => `<li><span class="sn">${i + 1}</span><div class="sb"><div class="st1"><b>${t[1]}</b></div><p>${t[2]}</p>${i === 0 ? `<button class="btn sm o gcopy" data-act="copyLink" data-k="${esc(url)}">${icon('links')}העתקת קישור לפתיחה במחשב</button>` : ''}</div></li>`).join('')}</ol></div>`;
}

const SHEETS_ICON = '<svg viewBox="0 0 40 52" width="56" height="72" aria-hidden="true"><path d="M4 0h20l16 16v32a4 4 0 0 1-4 4H4a4 4 0 0 1-4-4V4a4 4 0 0 1 4-4z" fill="#23A566"/><path d="M24 0l16 16H28a4 4 0 0 1-4-4z" fill="#188038"/><rect x="9" y="25" width="22" height="16" rx="1.5" fill="#fff"/><path d="M9 30.5h22M9 35.5h22M17.5 25v16" stroke="#23A566" stroke-width="1.6" fill="none"/></svg>';
function onboarding(locked) {
  const ready = Auth.ready();
  return `<div class="top"><span class="app">מעקב הוצאות עם מאיה</span></div>
  <div class="wel">
    <div class="hero" aria-hidden="true">
      <div class="doc">
        <div class="hr hr1"><span class="rk" style="background:#BBD6FF">${icon('shopping-cart')}</span><b>סופר</b><div class="bar"><i></i></div></div>
        <div class="hr hr2"><span class="rk" style="background:#FFE49A">${icon('restaurant')}</span><b>אוכל בחוץ</b><div class="bar"><i></i></div></div>
        <div class="hr hr3"><span class="rk" style="background:#DDD3FF">${icon('car')}</span><b>רכב</b><div class="bar"><i></i></div></div>
      </div>
      <div class="dbadge">${SHEETS_ICON}</div>
      <div class="chip c1">${icon('restaurant')}<span>קפה</span><span class="num">18 ₪</span></div>
      <div class="chip c2">${icon('shopping-cart')}<span>סופר</span><span class="num">240 ₪</span></div>
      <div class="chip c3">${icon('car')}<span>דלק</span><span class="num">150 ₪</span></div>
    </div>
    <h2>התקציב שלך, תמיד איתך</h2>
    <p>האפליקציה שמעדכנת את הגיליון שלך תוך כדי תנועה.</p>
    <ul class="pts">
      <li>${icon('check')}<span>התקציב נטען מהגיליון שלך</span></li>
      <li>${icon('check')}<span>כל הוצאה נרשמת בשורה הנכונה</span></li>
      <li>${icon('check')}<span>השינויים מתעדכנים בכל המכשירים</span></li>
    </ul>
    <div class="cta">
    ${locked ? `<div class="assure">${icon('lock')}האפליקציה נעולה והנתונים מוסתרים</div><button class="btn big" data-act="unlockStart">כניסה</button><button class="lnk" data-act="switchAcct" style="margin-top:var(--s3)">להתחבר עם חשבון גוגל אחר</button>` : ready ? `<div class="assure">${icon('lock')}האפליקציה רואה רק את הגיליון שתבחרי</div><button class="btn big" data-act="start">כניסה עם גוגל</button><div class="hint" style="text-align:center;margin-top:var(--s3)">בפעם הראשונה האפליקציה תיצור לך גיליון תקציב. אם כבר יש לך, היא תמצא אותו.</div><button class="btn o" data-act="pick" style="margin-top:var(--s3)">יש לי גיליון ששיתפו איתי</button>${false && Auth.conf().templateId ? `<a class="btn o tplbtn" href="https://docs.google.com/spreadsheets/d/${esc(Auth.conf().templateId)}/copy" target="_blank" rel="noopener">${icon('file-copy')}<span><b>אין לי גיליון עדיין</b><small>יצירת עותק מהתבנית</small></span></a>` : ''}` : '<div class="banner err" style="margin:0;text-align:right"><i class="ri-error-warning-fill"></i><span>האפליקציה עדיין לא הוגדרה מול Google, ולכן אי אפשר להתחבר. למנהלת: ממלאים את <b>config.js</b> (README, "הגדרת Google").</span></div>'}
    ${S.error ? `<div class="hint" style="margin-top:var(--s3);color:var(--pt);text-align:center">${esc(S.error)}</div>` : ''}
    </div>
  <div class="foot">גרסה <span class="num">${APP_VERSION}</span></div></div>`;
}

function render() {
  const a = $('#app');
  if (S.locked && isLive()) { a.innerHTML = lockScreen(); return; }
  if (S.wiz) { a.innerHTML = wizard(); return; }
  if (S.files) { a.innerHTML = filesScreen(); return; }
  if (!isLive() && !DEV) { a.innerHTML = onboarding(); return; }
  if (S.screen === 'pinsetup') { a.innerHTML = pinSetupScreen(); return; }
  a.innerHTML = S.screen === 'detail' ? detail() : S.screen === 'settings' ? settings() : S.screen === 'eom' ? eomScreen() : S.screen === 'summary' ? summaryScreen() : home();
  if (S.screen === 'home') initSort();
}

function initSort() {
  if (!window.Sortable) return;
  const cats = $('.cats');
  if (cats && !Sortable.get(cats)) new Sortable(cats, { handle: '.grip', animation: 180, onEnd() { S.order.g[S.tab] = [...cats.children].map(c => c.dataset.g); LS.set('order', S.order); touchPrefs(); } });
  document.querySelectorAll('.sg').forEach(g => !Sortable.get(g) && new Sortable(g, {
    animation: 180, filter: '.pls', preventOnFilter: false, delay: 220, delayOnTouchOnly: true,
    onEnd() { S.order.i[S.tab + '|' + g.dataset.g] = [...g.children].map(c => c.dataset.k); LS.set('order', S.order); touchPrefs(); }
  }));
}

/* ---------- גיליון הוספה / עריכה ---------- */
function openSheet(opts) {
  S.sheet = { mode: 'add', key: null, id: null, amount: '', dt: nowLocal(), tags: [], note: '', ...opts };
  renderSheet();
}
function closeSheet() { S.sheet = null; const L = $('#layer'); L.className = ''; L.innerHTML = ''; }

function catList(q) {
  q = (q || '').trim();
  const out = [];
  [[S.data.variable, 'שוטפות'], [S.data.fixed, 'קבועות']].forEach(([groups, kind]) => groups.forEach(g => {
    const items = g.items.filter(i => !q || i.name.includes(q) || g.name.includes(q));
    if (!items.length) return;
    out.push(`<div class="cg"><div class="cgh">${esc(g.name)}<span>${kind}</span></div>${items.map(i => `<button data-act="pickCat" data-k="${esc(i.key)}">${esc(i.name)}</button>`).join('')}</div>`);
  }));
  return out.join('') || '<div class="cn0">לא נמצאה קטגוריה</div>';
}
function renderSheet() {
  const sh = S.sheet; if (!sh) return;
  const f = sh.key ? findItem(sh.key) : null, gi = f ? gInfo(f.group) : { i: 'add-circle', c: '#eee' };
  const opts = (groups, isVar) => groups.map(g => `<optgroup label="${esc((isVar ? 'שוטפות · ' : 'קבועות · ') + g.name)}">${g.items.map(i => `<option value="${esc(i.key)}" ${i.key === sh.key ? 'selected' : ''}>${esc(i.name)}</option>`).join('')}</optgroup>`).join('');
  const tags = sh.key ? tagsFor(sh.key) : [];
  const L = $('#layer');
  L.className = 'on';
  L.innerHTML = `<div class="scrim" data-act="closeSheet"></div><div class="sheet" role="dialog" aria-label="הוספת הוצאה"><div class="grab"></div>
    <div class="shd" style="--c:${gi.c}"><span class="ci">${icon(gi.i)}</span><div><b>${f ? esc(f.item.name) : 'הוספת הוצאה'}</b><span class="s">${f ? `הוצאתי <span class="num">${fmt(f.item.spent)}</span> מתוך <span class="num">${fmt(f.item.budget)}</span>` : 'בחרי קטגוריה והקלידי סכום'}</span></div></div>
    <div class="amt num" id="amt">${esc(sh.amount || '0')}<u></u></div>
    ${sh.key ? '' : `${searchField('catq', 'חיפוש קטגוריה', '', 'clearCat', 'text')}<div class="cl" id="catl">${catList('')}</div>`}
    <div class="field">${icon('calendar')}<input id="dt" type="datetime-local" value="${esc(sh.dt)}"></div>
    <div class="field">${icon('chat-3')}<input id="note" type="text" maxlength="200" placeholder="הערה (לא חובה)" value="${esc(sh.note || '')}"></div>
    ${sh.key ? `<div class="lab">תגיות</div><div class="tgs">${tags.map(t => `<button data-act="tagToggle" data-v="${esc(t)}" class="${sh.tags.includes(t) ? 'on' : ''}">${esc(t)}</button>`).join('')}<button class="add" data-act="tagNew">+ תגית חדשה</button></div>` : ''}
    <div class="pad">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫'].map(k => `<button data-act="key" data-v="${k}"${k === '.' || k === '⌫' ? ' class="bare"' : ''}${k === '⌫' ? ' aria-label="מחיקה"' : ''}>${k === '⌫' ? icon('delete-back-2') : k}</button>`).join('')}</div>
    <button class="btn" data-act="save">${sh.mode === 'edit' ? 'שמירת שינויים' : 'הוספת הוצאה'}</button></div>`;
}

function pressKey(k) {
  const sh = S.sheet; let a = sh.amount;
  if (k === '⌫') a = a.slice(0, -1);
  else if (k === '.') { if (!a.includes('.')) a = (a || '0') + '.'; }
  else if (a.replace('.', '').length < 8 && !(a.includes('.') && a.split('.')[1].length >= 2)) a = (a === '0' ? '' : a) + k;
  sh.amount = a; const el = $('#amt'); if (el) el.innerHTML = esc(a || '0') + '<u></u>';
}

async function save() {
  const sh = S.sheet, amt = parseFloat(sh.amount);
  if (!sh.key) { toast('בחרי קטגוריה'); return; }
  if (!(amt > 0)) { toast('הקלידי סכום'); return; }
  const e = { id: sh.id || uid(), dt: sh.dt || nowLocal(), key: sh.key, amount: Math.round(amt * 100) / 100, tags: sh.tags, note: sh.note || '', by: sh.mode === 'edit' ? (sh.by || '') : (S.who || '') };
  if (sh.mode === 'add') {   // הוצאה שהתאריך שלה בחודש שכבר נגמר: מבקשים אישור
    const em = finMonth(parseDT(e.dt), S.startDay || 1);
    if (S.current && S.current.month && em !== S.current.month && parseDT(e.dt) < new Date() && !confirm(`בטוחה שאת רוצה להוסיף הוצאה לחודש ${MONTHS[em - 1] || ''}?\nהחודש הזה כבר נגמר.`)) return;
  }
  const known = new Set(S.tags[sh.key] || []); sh.tags.forEach(t => known.add(t)); S.tags[sh.key] = [...known]; LS.set('tags', S.tags); touchPrefs();
  const mode = sh.mode; closeSheet();
  await doOp(mode === 'edit' ? { op: 'upd', e } : { op: 'add', e });
}

/* ---------- הוספה, עריכה ומחיקה: מיד במסך, ואז לגיליון ---------- */
function localAdd(e) {
  const d = parseDT(e.dt);
  if (finMonth(d, S.startDay) !== S.month) return;
  S.entries.push(e);
  const f = findItem(e.key);
  if (f) { f.item.spent += e.amount; if (f.isVar) { const w = weekIdx(d, S.startDay, S.month); f.item.weeks[w] = (f.item.weeks[w] || 0) + e.amount; } }
}
function localDel(id) {
  const i = S.entries.findIndex(x => x.id === id); if (i < 0) return;
  const e = S.entries[i]; S.entries.splice(i, 1);
  const f = findItem(e.key);
  if (f) { f.item.spent -= e.amount; if (f.isVar) { const w = weekIdx(parseDT(e.dt), S.startDay, S.month); f.item.weeks[w] = (f.item.weeks[w] || 0) - e.amount; } }
}

async function doOp(op) {
  if (op.op === 'add') localAdd(op.e); else if (op.op === 'del') localDel(op.id); else { localDel(op.e.id); localAdd(op.e); }
  if (!isLive()) {
    let a = Demo.entries();
    if (op.op === 'add') a.push(op.e); else if (op.op === 'del') a = a.filter(x => x.id !== op.id); else a = a.map(x => x.id === op.e.id ? op.e : x);
    Demo.save(a); render(); toast(op.op === 'del' ? 'נמחק' : 'נשמר'); return;
  }
  S.pending.push(op); LS.set('pending', S.pending); render(); toast('נשמר, מסתנכרן לגיליון…'); flush();
}

let flushing = false;
async function flush() {
  if (S.locked || flushing || !isLive() || !S.pending.length) return;
  flushing = true; let offline = false;
  while (S.pending.length) {
    const op = S.pending[0];
    try {
      await call(op.op === 'add' ? 'add' : op.op === 'upd' ? 'update' : 'delete', op.op === 'del' ? { id: op.id } : { entry: op.e });
      S.pending.shift(); LS.set('pending', S.pending);
    } catch (err) {
      if (err instanceof TypeError) { offline = true; break; }
      if (err.code === 'auth') { S.needAuth = true; break; }
      S.pending.shift(); LS.set('pending', S.pending); toast('הגיליון דחה: ' + err.message);
    }
  }
  flushing = false;
  if (S.needAuth) { render(); return; }
  if (offline) { toast('אין חיבור. ההוצאה נשמרה בטלפון ותישלח כשיהיה'); render(); return; }
  await load(S.month); toast('נשמר בגיליון');
}

/* ---------- אירועים ---------- */
async function act(a, t) {
  const v = t.dataset.v, k = t.dataset.k, id = t.dataset.id;
  switch (a) {
    case 'tab': S.tab = v; render(); break;
    case 'period': S.period = v; render(); break;
    case 'carryOpen': {
      if (S.carryV && S.carryV.key === k && S.carryV.month === S.month) { S.carryV = null; render(); break; }
      S.carryV = { key: k, month: S.month, loading: true }; render();
      call('carryDetail', { month: S.month, key: k, rules: S.eomRules, decisions: S.decisions }).then(r => { S.carryV = { key: k, month: S.month, data: r }; render(); }).catch(e => { S.carryV = { key: k, month: S.month, err: 'לא הצלחתי לטעון: ' + (e.message || '') }; render(); });
      break; }
    case 'tagF': S.tagF = S.tagF === v ? '' : v; render(); break;
    case 'prev': if (prevMonth()) load(prevMonth()); break;
    case 'next': if (nextMonth()) load(nextMonth()); break;
    case 'open': S.detailKey = k; S.screen = 'detail'; window.scrollTo(0, 0); render(); break;
    case 'pasteLink': {
      const s = prompt('הדביקי כאן את הקישור לגיליון (מהדפדפן במחשב). הגיליון צריך להיות כבר מחובר פעם אחת דרך "החלפת גיליון".'); if (!s) break;
      const m = s.match(/\/d\/([a-zA-Z0-9_-]{20,})/) || s.trim().match(/^([a-zA-Z0-9_-]{25,})$/);
      if (!m) { toast('לא זיהיתי קישור של גיליון'); break; }
      try { await Auth.signIn(); } catch (e) { toast('ההתחברות לא הושלמה'); break; }
      S.cfg = { sheetId: m[1], sheetName: '' }; LS.set('cfg', S.cfg); setupBridge(); S.needAuth = false; S.budgetCfg = null; S.error = null;
      await connectFlow(); flush(); break;
    }
    case 'start': startFlow(); break;
    case 'useFile': { const f = (S.files || []).find(x => x.id === k); if (f) useFile(f); break; }
    case 'switchAcct': await switchAccount(); break;
    case 'filesBack': S.files = null; render(); break;
    case 'wizStart': S.files = null; S.wiz = { startYm: new Date().getFullYear() * 100 + new Date().getMonth() + 1, months: 12, busy: false }; S.error = null; window.scrollTo(0, 0); render(); break;
    case 'migBack': S.wiz.mig = null; S.wiz.impOpen = false; S.error = null; render(); break;
    case 'migOpen': S.wiz.impOpen = true; S.error = null; render(); break;
    case 'migLoad': migLoad(); break;
    case 'wizCancel': S.wiz = null; S.error = null; render(); break;
    case 'wizCreate': wizCreate(); break;
    case 'copyLink': { try { await navigator.clipboard.writeText(k); toast('הקישור הועתק'); } catch (e) { toast('לא הצלחתי להעתיק'); } break; }
    case 'repair': {
      if (!confirm('לשחזר את הגיליון לברירת מחדל? התקציב וההוצאות לא נמחקים. שינויים ידניים בדפי קבועות ומשתנות יימחקו.')) break;
      if (S.repairing) break;
      S.repairing = true; S.advOpen = true; render();   // מיד רואים שזה עובד, ואי אפשר ללחוץ פעמיים
      try { await call('repair'); toast('הגיליון שוחזר'); } catch (err) { toast('השחזור לא הצליח: ' + err.message); }
      S.repairing = false; render(); S.advOpen = false;
      break;
    }
    case 'newYear': {
      if (!confirm('לפתוח גיליון חדש שממשיך מהחודש שאחרי סוף התקופה? הסעיפים, התקציב וההעדפות יועתקו, והיתרות יעברו לפי כללי סוף החודש. הגיליון הנוכחי לא ישתנה.')) break;
      try {
        toast('פותחת גיליון חדש…');
        const r = await call('newYear', { rules: S.eomRules, decisions: S.decisions, deposits: S.deposits, prefs: prefsNow() });
        S.cfg = { sheetId: r.id, sheetName: r.name }; LS.set('cfg', S.cfg); setupBridge();
        S.decisions = {}; S.deposits = {}; LS.set('decisions', S.decisions); LS.set('deposits', S.deposits);
        S.budgetCfg = null; S.error = null; await connectFlow(); S.screen = 'settings'; render();
        toast('הגיליון החדש מוכן');
      } catch (err) { toast('לא הצלחתי לפתוח גיליון חדש: ' + err.message); }
      break;
    }
    case 'tgacc': S.unspOpen = !S.unspOpen; render(); break;
    case 'back': case 'home': S.screen = 'home'; render(); break;
    case 'settings':
      S.screen = 'settings'; window.scrollTo(0, 0); render();
      if (isLive() && Auth.valid()) { try { S.budgetCfg = await call('settings'); render(); } catch (err) { if (err.code === 'auth') { S.needAuth = true; render(); } else toast('לא הצלחתי לטעון הגדרות: ' + err.message); } }
      break;
    case 'summary': S.screen = 'summary'; window.scrollTo(0, 0); render(); break;
    case 'dismissNew': LS.set('seenYm', S.curYm); render(); break;
    case 'summaryPrev': LS.set('seenYm', S.curYm); await load(prevMonth() || (S.month === 1 ? 12 : S.month - 1)); S.screen = 'summary'; window.scrollTo(0, 0); render(); break;
    case 'depo': { (S.deposits[S.ym] = S.deposits[S.ym] || {})[k] = { amt: Number(v), day: nowDay(), at: Date.now() }; LS.set('deposits', S.deposits); touchPrefs(); reloadSoon(); render(); break; }
    case 'depoAside': (S.decisions[S.ym] = S.decisions[S.ym] || {})[k] = 'aside'; (S.deposits[S.ym] = S.deposits[S.ym] || {})[k] = { amt: Number(v), day: nowDay(), at: Date.now() }; LS.set('decisions', S.decisions); LS.set('deposits', S.deposits); touchPrefs(); reloadSoon(); render(); break;   // הפקדה מהרשימה: הסעיף עובר ל"לשים בצד" החודש
    case 'undepo': if (S.deposits[S.ym]) { delete S.deposits[S.ym][k]; LS.set('deposits', S.deposits); touchPrefs(); reloadSoon(); render(); } break;
    case 'decide': (S.decisions[S.ym] = S.decisions[S.ym] || {})[k] = v; LS.set('decisions', S.decisions); touchPrefs(); reloadSoon(); render(); break;
    case 'clearQ': { S.q = ''; const i = $('#hq'); if (i) { i.value = ''; i.focus(); } renderCats(); t.hidden = true; break; }
    case 'clearEq': { S.eq = ''; const i = $('#eq'); if (i) { i.value = ''; i.focus(); } const r = $('#eomrows'); if (r) r.innerHTML = eomRows(); t.hidden = true; break; }
    case 'clearCat': { const i = $('#catq'), l = $('#catl'); if (i) { i.value = ''; i.focus(); } if (l) l.innerHTML = catList(''); t.hidden = true; break; }
    case 'reloadApp': location.reload(); break;
    case 'refreshNow': if (S.loading) break; setupBridge(); S.lastSync = 0; await load(S.month); if (!S.error && !S.needAuth) toast('הנתונים עודכנו'); break;   // מנקה את הזיכרון של הגשר וקורא מחדש מהגיליון
    case 'showAmt': case 'hideAmt': S.hideAmt = a === 'hideAmt'; LS.set('hideAmt', S.hideAmt); render(); break;
    case 'lock': lockApp(); break;
    case 'unlockStart': if (PIN.get()) { S.lockStage = 'pin'; S.pinEntry = ''; S.pinMsg = ''; S.error = null; render(); } else finishUnlock(); break;
    case 'lockBack': S.lockStage = 'welcome'; S.pinEntry = ''; S.pinMsg = ''; render(); break;
    case 'pinForgot': resetPin(); break;
    case 'pin': pinPress(v); break;
    case 'pinDel': S.pinEntry = S.pinEntry.slice(0, -1); render(); break;
    case 'pinSetup': S.pinSetup = { step: 1, first: '' }; S.pinEntry = ''; S.pinMsg = ''; S.screen = 'pinsetup'; window.scrollTo(0, 0); render(); break;
    case 'pinRemove': if (confirm('להסיר את קוד הנעילה?')) { PIN.clear(); render(); toast('הקוד הוסר'); } break;
    case 'eomScreen': S.screen = 'eom'; window.scrollTo(0, 0); render(); break;
    case 'eomSet': S.eomRules[k] = v; LS.set('eomRules', S.eomRules); touchPrefs(); reloadSoon(); render(); break;
    case 'eomAll': eomItems().forEach(([, gs]) => gs.forEach(g => g.items.forEach(i => { S.eomRules[i.key] = v; }))); LS.set('eomRules', S.eomRules); touchPrefs(); render(); break;
    case 'pickCat': { const sh = S.sheet; sh.key = k; sh.tags = []; renderSheet(); break; }
    case 'saveCol': {
      const col = $('#cfgCol') && $('#cfgCol').value; if (!col) return;
      try { const r = await call('setBudgetColumn', { col }); toast(r.from ? 'עמודה ' + col + ' תחול מחודש ' + ymLabel(r.from) : 'נשמר. השינוי חל מהחודש הבא'); S.budgetCfg = await call('settings'); render(); }
      catch (err) { toast(err.message); }
      break;
    }
    case 'add': openSheet({ key: k }); break;
    case 'fab': openSheet({ key: S.screen === 'detail' ? S.detailKey : null }); break;
    case 'closeSheet': closeSheet(); break;
    case 'key': pressKey(v); break;
    case 'tagToggle': { const s = S.sheet, i = s.tags.indexOf(v); i < 0 ? s.tags.push(v) : s.tags.splice(i, 1); renderSheet(); break; }
    case 'tagNew': { const n = (prompt('שם התגית (למשל: רמי לוי)') || '').trim(); if (n) { const s = S.sheet; if (!s.tags.includes(n)) s.tags.push(n); S.tags[s.key] = [...new Set([...(S.tags[s.key] || []), n])]; LS.set('tags', S.tags); touchPrefs(); renderSheet(); } break; }
    case 'save': save(); break;
    case 'edit': { const e = S.entries.find(x => x.id === id); if (e) openSheet({ mode: 'edit', by: e.by || '', key: e.key, id: e.id, amount: String(e.amount), dt: e.dt, tags: [...(e.tags || [])], note: e.note || '' }); break; }
    case 'del': if (confirm('למחוק את ההוצאה?')) doOp({ op: 'del', id }); break;
    case 'retry': S.pending.length ? flush() : load(S.month); break;
    case 'signin': try { await Auth.signIn(); S.needAuth = false; await load(S.month); flush(); } catch (e) { toast('ההתחברות לא הושלמה'); } break;
    case 'pick': pickSheet(); break;
    case 'disconnect': {
      const n = S.pending.length;
      if (!confirm(n ? `יש ${n} הוצאות שעוד לא נשלחו לגיליון, והן יימחקו מהמכשיר אם תנתקי עכשיו.\nלנתק בכל זאת?` : 'לנתק את הגיליון? ההוצאות והתקציב נשארים בגיליון, והעותק שלהם יימחק מהמכשיר הזה.')) break;
      S.cfg = { sheetId: '', sheetName: '' }; S.needAuth = false; S.budgetCfg = null; S.data = { fixed: [], variable: [] }; S.entries = []; S.pending = []; S.lastSync = null; S.error = null;
      PT.pulled = false;
      ['cache', 'pending', 'lastSync', 'demoEntries', 'hadAuth', 'prefsDirty', 'hint'].forEach(k => { try { localStorage.removeItem(k); } catch { /* מצב פרטי */ } });
      if (Auth.tok && window.google && google.accounts) { try { google.accounts.oauth2.revoke(Auth.tok, () => {}); } catch { /* לא קריטי */ } }
      Auth.tok = null; Auth.exp = 0; TOK.clear(); LS.set('cfg', S.cfg); S.screen = 'home'; await load(); break;
    }
    case 'sample': sampleData(); break;
    case 'resetDemo': if (confirm('למחוק את כל ההוצאות של ההדגמה?')) { Demo.save([]); S.screen = 'home'; await load(S.month); } break;
  }
}
document.addEventListener('click', ev => { const t = ev.target.closest('[data-act]'); if (!t) return; ev.preventDefault(); act(t.dataset.act, t); });
document.addEventListener('input', ev => { const clr = ev.target.parentElement && ev.target.parentElement.querySelector('.clr'); if (clr) clr.hidden = !ev.target.value; if (ev.target.id === 'hq') { S.q = ev.target.value; renderCats(); return; } if (ev.target.id === 'whoName') { S.who = ev.target.value.trim().slice(0, 24); LS.set('who', S.who); return; } if (ev.target.id === 'eq') { S.eq = ev.target.value; const r = $('#eomrows'); if (r) r.innerHTML = eomRows(); return; } if (ev.target.id === 'catq') { const l = $('#catl'); if (l) l.innerHTML = catList(ev.target.value); return; } if (!S.sheet) return; if (ev.target.id === 'dt') S.sheet.dt = ev.target.value; else if (ev.target.id === 'note') S.sheet.note = ev.target.value; });
document.addEventListener('keydown', ev => { if (ev.target.id === 'catq' && ev.key === 'Enter') { ev.preventDefault(); const b = $('#catl button'); if (b) b.click(); } });
document.addEventListener('change', ev => { if (ev.target.id === 'selKey' && S.sheet) { S.sheet.key = ev.target.value || null; S.sheet.tags = []; renderSheet(); } });
/* חידוש התחברות בלחיצה הראשונה: כשההרשאה פגה, כל נגיעה באפליקציה מחדשת אותה (פעולה של משתמשת, כדי שהדפדפן לא יחסום) */
let renewing = false;
document.addEventListener('pointerdown', async ev => {
  if (S.locked || renewing || !isLive() || !Auth.ready() || Auth.valid()) return;
  if (ev.target.closest('[data-act="signin"],[data-act="pick"],[data-act="start"],[data-act="disconnect"]')) return;
  renewing = true;
  try { await Auth.signIn(); S.needAuth = false; await load(S.month, true); flush(); }
  catch { /* ההודעה האדומה נשארת, והכפתור בה מחבר */ }
  finally { renewing = false; }
});
window.addEventListener('online', () => { if (isLive()) flush(); });
// מעודכן כל הזמן: בחזרה לאפליקציה, וגם בזמן שהיא פתוחה, קוראים מחדש מהגיליון (הוצאות שהוזנו במקום אחר, עריכות בגיליון)
function refreshIfIdle() { if (isLive() && !S.locked && Date.now() - (S.lastSync || 0) > 40000 && !S.sheet && !flushing && !S.pending.length && !S.needAuth && !S.loading && document.visibilityState === 'visible') load(S.month, true); }
/* חזרה לאפליקציה אחרי הפסקה (יותר משתי דקות): חוזרים לחודש הנוכחי ולמסך הבית, כמו פתיחה חדשה */
function backToNow() {
  if (S.locked || !isLive()) return;
  if (S.hiddenAt && Date.now() - S.hiddenAt > (S.screen === 'summary' || S.screen === 'eom' ? 30 * 60000 : 15000) && !S.sheet) {   // בסיכום חודש נשארים עד חצי שעה, כדי שאפשר יהיה לעבור לבנק ולחזור   // חוזרים תמיד לחודש הנוכחי, אלא אם באמצע הוספת הוצאה
    S.hiddenAt = 0; S.screen = 'home'; S.q = ''; S.eq = ''; S.period = 'month';
    load(undefined, true);
  } else refreshIfIdle();
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') S.hiddenAt = Date.now(); else backToNow(); });
setTimeout(checkVersion, 12000); setInterval(checkVersion, 10 * 60 * 1000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkVersion(); });
window.addEventListener('pageshow', ev => { if (ev.persisted) backToNow(); });
setInterval(refreshIfIdle, 60000);
setInterval(() => { const e = $('#sp'); if (e) e.innerHTML = syncPill(); paintPrefs(); }, 20000);   // הזמן שליד "מעודכן" מתקדם גם בלי רענון

function sampleData() {
  const d = new Date(), day = n => { const x = new Date(d.getFullYear(), d.getMonth(), Math.max(1, d.getDate() - n), 9 + n, 15 + n); return `${x.getFullYear()}-${pad2(x.getMonth() + 1)}-${pad2(x.getDate())}T${pad2(x.getHours())}:${pad2(x.getMinutes())}`; };
  const mk = (key, amount, n, tags = []) => ({ id: uid(), dt: day(n), key, amount, tags, note: '' });
  const a = Demo.entries().concat([
    mk('var:0', 450, 0, ['רמי לוי']), mk('var:0', 220, 1, ['שופרסל']), mk('var:0', 400, 2, ['רמי לוי']), mk('var:2', 60, 1), mk('var:3', 120, 3),
    mk('var:23', 300, 2), mk('var:24', 520, 1), mk('var:24', 600, 3), mk('var:32', 200, 2), mk('var:34', 360, 1),
    mk('fixed:1', 80, 3), mk('fixed:2', 760, 2), mk('fixed:4', 1791, 4), mk('fixed:5', 313, 4), mk('fixed:6', 1200, 3)
  ]);
  Demo.save(a); S.screen = 'home'; load(S.month); toast('נוספו הוצאות לדוגמה');
}

/* ---------- עלייה ---------- */
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
setupBridge();
/* מסך פתיחה: נעלם כשהתוכן מוכן (אבל לא לפני חצי שנייה, כדי שלא יהבהב) */
const T0 = performance.now();
function hideSplash() {
  const el = document.getElementById('splash'); if (!el || new URLSearchParams(location.search).has('splash')) return;
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 450); }, Math.max(0, 500 - (performance.now() - T0)));
}
setTimeout(hideSplash, 8000);   // רשת בטחון
if (S.locked && isLive()) { render(); hideSplash(); } else { if (S.locked) { S.locked = false; LS.set('locked', false); } load().then(() => { hideSplash(); if (isLive()) flush(); }); }

document.addEventListener('change', e => {
  if (!S.wiz) return;
  if (e.target.id === 'wizStart') S.wiz.startYm = Number(e.target.value);
  if (e.target.id === 'wizMonths') S.wiz.months = Number(e.target.value);
  render();
});
