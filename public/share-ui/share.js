/*
 * share-ui：Cloudreve 3.8.3 分享页（/s/:id）的下载界面。
 *
 * statics/index.html 只在 /s/:id 上加载本脚本，替代原 React 分享页；其余路由、预览子路由
 * （/s/:id/text 等）以及带 ?classic=1 的请求仍走原版前端。这里只调用 Cloudreve 原有的
 * /api/v3 接口，不改动数据和链接格式，目录导航沿用原版的 ?path= 参数。
 */
(() => {
  'use strict';

  const KEY = window.__shareUI.key;
  const CLASSIC_URL = window.__shareUI.classicUrl || `${location.pathname}?classic=1`;
  const API = '/api/v3';
  const NOTE_MAX = 256 * 1024; // 不超过此大小的 txt/md 置顶为「使用说明」，可展开查看
  const FILTER_MIN = 9; // 条目多于此数时显示筛选框
  const BRANDS = {
    '98k': { name: '98K', mark: '98K', spaced: true },
    mg: { name: '芒果云', mark: '芒', spaced: false },
    yzy: { name: '云之翼', mark: '翼', spaced: false },
  };
  const OFFICIAL_SHARES = new Map([
    ['Vdfg', { brand: '98k', platform: 'Windows', pair: 'rgTX' }],
    ['rgTX', { brand: '98k', platform: 'Android', pair: 'Vdfg' }],
    ['vPiD', { brand: 'mg', platform: 'Windows', pair: 'RYI6' }],
    ['XBhQ', { brand: 'mg', platform: 'Windows', pair: 'RYI6', canonical: 'vPiD' }],
    ['RYI6', { brand: 'mg', platform: 'Android', pair: 'vPiD' }],
    ['YeUq', { brand: 'yzy', platform: 'Windows', pair: 'oWc0' }],
    ['oWc0', { brand: 'yzy', platform: 'Android', pair: 'YeUq' }],
  ]);
  const RELEASE_RE = {
    Windows: /^(98k|mg|yzy)-windows-x64-setup-v(\d{1,4})\.(\d{1,4})\.(\d{1,4})\.(exe|zip|7z|rar)$/i,
    Android: /^(98k|mg|yzy)-android-(arm64-v8a|armeabi-v7a|x86_64)-v(\d{1,4})\.(\d{1,4})\.(\d{1,4})\.apk$/i,
  };
  const WINDOWS_FORMATS = ['exe', 'zip', '7z', 'rar'];
  const ANDROID_ABIS = {
    'arm64-v8a': { title: '大多数手机', detail: '64 位 · 推荐', meta: '适用于绝大多数安卓手机', label: '大多数手机版' },
    'armeabi-v7a': { title: '老款手机', detail: '32 位', meta: '适合 2017 年前后的老机型', label: '老款 32 位手机版' },
    x86_64: { title: '模拟器 / 平板', detail: 'x86', meta: '电脑上的安卓模拟器、少数 x86 平板', label: '模拟器版' },
  };
  const ANDROID_ARCHITECTURES = Object.keys(ANDROID_ABIS);
  const COMPATIBLE_CLIENT_NAME =
    /^(?:clash(?:metaforandroid)?|flclash|v2rayn[g]?|mihomo|hiddify|nekobox|nekoray|sing-?box|karing)(?:[.\s_-]|$)/i;
  const PENDING_COPY = {
    title: '专属客户端即将上线',
    description: '上线后会在这里优先提供下载：本站账号登录即用，无需导入订阅。现在可以先用下方的通用客户端。',
  };
  const COMPATIBLE_FILE_KINDS = new Set(['win', 'android', 'archive']);

  // 文案取自原版前端 locales/zh-CN/common.json 的 errors
  const ERRORS = {
    401: '请先登录',
    403: '此操作被禁止',
    404: '资源不存在',
    40005: '签名过期，请刷新页面后重试',
    40007: '当前用户组无法进行此操作',
    40016: '路径不存在',
    40044: '文件不存在',
    40058: '分享不存在或已过期',
    40069: '提取码不正确',
    40070: '此分享无法预览',
    50001: '服务器数据库操作失败',
    50002: '下载链接签名失败',
    50004: '服务器读写失败',
    50005: '服务器内部错误',
    50010: '存储节点不可用',
  };

  // rank 决定同名多格式文件里谁是主按钮：安装程序 < 其他 < 压缩包
  const KINDS = [
    { key: 'win', label: 'Windows 安装程序', rank: 0, exts: ['exe', 'msi'] },
    { key: 'android', label: '安卓安装包', rank: 0, exts: ['apk', 'apks', 'xapk'] },
    { key: 'mac', label: 'macOS 安装包', rank: 0, exts: ['dmg', 'pkg'] },
    { key: 'ios', label: 'iOS 安装包', rank: 0, exts: ['ipa'] },
    { key: 'linux', label: 'Linux 安装包', rank: 0, exts: ['deb', 'rpm', 'appimage'] },
    { key: 'archive', label: '压缩包', rank: 2, exts: ['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz'] },
    { key: 'text', label: '文本文档', rank: 1, exts: ['txt', 'md', 'log'] },
    { key: 'config', label: '配置文件', rank: 1, exts: ['conf', 'yaml', 'yml', 'json', 'ini', 'toml'] },
    { key: 'image', label: '图片', rank: 1, exts: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg', 'heic'] },
    { key: 'video', label: '视频', rank: 1, exts: ['mp4', 'mkv', 'mov', 'avi', 'webm', 'flv'] },
    { key: 'audio', label: '音频', rank: 1, exts: ['mp3', 'flac', 'wav', 'm4a', 'ogg', 'aac'] },
    { key: 'pdf', label: 'PDF 文档', rank: 1, exts: ['pdf'] },
    { key: 'doc', label: 'Office 文档', rank: 1, exts: ['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'] },
  ];
  const KIND_BY_EXT = {};
  KINDS.forEach((k) => k.exts.forEach((e) => { KIND_BY_EXT[e] = k; }));
  const OTHER_KIND = { key: 'other', label: '文件', rank: 1 };

  const ICONS = {
    windows: '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>',
    phone: '<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 17.5h2"/>',
    spark: '<path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9z"/>',
    'user-check': '<circle cx="10" cy="8" r="3.5"/><path d="M3.5 19.5a6.5 6.5 0 0 1 11.2-4.5M15 17.5l2 2 3.5-4"/>',
    bolt: '<path d="M13 3 5 13.5h6L10.5 21 19 10.5h-6z"/>',
    layers: '<path d="m12 4 8.5 4.5L12 13 3.5 8.5z"/><path d="m3.5 12.5 8.5 4.5 8.5-4.5"/>',
    grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
    close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
    cloud: '<path d="M7 18.5a4.5 4.5 0 0 1-.4-8.98A6 6 0 0 1 18.2 8.6 4.5 4.5 0 0 1 17.5 18.5z"/>',
    folder: '<path d="M3.5 7.5a2 2 0 0 1 2-2h3.6l2 2.2h7.4a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
    file: '<path d="M14 3.5H7.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V8z"/><path d="M14 3.5V8h4.5"/>',
    doc: '<path d="M14 3.5H7.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V8z"/><path d="M14 3.5V8h4.5M9 12.5h6M9 16h4"/>',
    download: '<path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19.5h14"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    chevron: '<path d="m9.5 6 6 6-6 6"/>',
    'chevron-down': '<path d="m6 9.5 6 6 6-6"/>',
    lock: '<rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
    unlock: '<rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 7.6-1.7"/>',
    alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5h.01"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.5h.01"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
    files: '<path d="M8 3.5h6.5L19 8v9.5a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-12a2 2 0 0 1 2-2z"/><path d="M14.5 3.5V8H19"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    archive: '<rect x="3.5" y="4.5" width="17" height="4.5" rx="1.5"/><path d="M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4"/>',
  };

  const root = document.getElementById('root');
  const state = {
    config: null,
    info: null,
    path: '/',
    objects: [],
    loading: false,
    error: null,
    filter: '',
    folds: { compat: null, other: null },
    entered: false,
    seq: 0,
    files: new Map(), // 按钮 data-* 里的 id → 文件对象
  };

  class ApiError extends Error {
    constructor(code, message) {
      super(message);
      this.code = code;
    }
  }

  const apiError = (code, msg) => new ApiError(code, ERRORS[code] || msg || `请求失败（错误码 ${code}）`);

  async function api(method, path, body) {
    let res;
    try {
      res = await fetch(API + path, {
        method,
        credentials: 'same-origin',
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      throw new ApiError(-1, '网络连接失败，请检查网络后重试');
    }
    let json;
    try {
      json = await res.json();
    } catch (e) {
      throw new ApiError(res.status, `服务器响应异常（HTTP ${res.status}）`);
    }
    // 203 是 Cloudreve 的「部分成功」，与原版前端一致视为成功
    if (json.code !== 0 && json.code !== 203) throw apiError(json.code, json.msg);
    return json.data;
  }

  // ---------- 工具 ----------

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));

  const icon = (name, cls) => `<svg class="su-ic${cls ? ` ${cls}` : ''}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

  function fmtSize(n) {
    if (!(n >= 1024)) return `${n || 0} B`;
    const units = ['KB', 'MB', 'GB', 'TB'];
    let i = -1;
    do {
      n /= 1024;
      i += 1;
    } while (n >= 1024 && i < units.length - 1);
    return `${n.toFixed(1)} ${units[i]}`;
  }

  function fmtDate(s) {
    const d = new Date(s);
    if (!s || Number.isNaN(d.getTime()) || d.getFullYear() < 2000) return '';
    const p = (x) => String(x).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  const fmtNum = (n) => Number(n || 0).toLocaleString('zh-CN');

  // 与原版前端一致：分享内文件的完整路径
  const fullPath = (o) => (o.path === '/' ? `/${o.name}` : `${o.path}/${o.name}`);

  // 兼容原版前端写入的 ?path=%252F...（二次编码）
  function normalizePath(raw) {
    let p = raw || '/';
    if (/^%2f/i.test(p)) {
      try { p = decodeURIComponent(p); } catch (e) { p = '/'; }
    }
    if (p[0] !== '/') p = `/${p}`;
    if (p.length > 1) p = p.replace(/\/+$/, '');
    return p || '/';
  }

  const dirUrl = (p) => location.pathname + (p === '/' ? '' : `?path=${encodeURIComponent(p)}`);

  function describe(o) {
    const dot = o.name.lastIndexOf('.');
    const ext = dot > 0 ? o.name.slice(dot + 1).toLowerCase() : '';
    return Object.assign({}, o, {
      ext,
      base: dot > 0 ? o.name.slice(0, dot) : o.name,
      kind: KIND_BY_EXT[ext] || OTHER_KIND,
    });
  }

  const collator = typeof Intl !== 'undefined' && Intl.Collator
    ? new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })
    : { compare: (a, b) => (a < b ? -1 : a > b ? 1 : 0) };

  const siteTitle = () => (state.config && state.config.title) || window.subTitle || '文件分享';

  // 输入已转义；URL 只取 ASCII 字符，并在转义后的引号/尖括号和句尾标点处截断
  function linkify(escaped) {
    return escaped.replace(/https?:\/\/[\w\-.~:/?#[\]@!$&'()*+,;=%]+/g, (m) => {
      const cut = m.search(/&(?:quot|lt|gt|#39);/);
      let url = cut >= 0 ? m.slice(0, cut) : m;
      url = url.replace(/[.,:!?)\]]+$/, '');
      if (url.length < 11) return m;
      return `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>${m.slice(url.length)}`;
    });
  }

  // 下载接口返回带 Content-Disposition: attachment 的签名链接，用 <a download> 触发不会离开本页
  function triggerDownload(url) {
    const a = document.createElement('a');
    a.href = url;
    a.download = '';
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function decodeText(buf) {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch (e) {
      try { return new TextDecoder('gbk').decode(buf); } catch (e2) { return new TextDecoder().decode(buf); }
    }
  }

  let toastTimer;
  function toast(msg, type) {
    let el = document.querySelector('.su-toast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'su-toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.dataset.type = type || 'info';
    el.classList.add('is-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('is-show'), 3600);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
      ta.remove();
      return ok;
    }
  }

  // 微信、QQ 等内置浏览器通常会拦截安装包下载
  function inAppName() {
    const ua = navigator.userAgent;
    if (/MicroMessenger/i.test(ua)) return '微信';
    if (/\sQQ\//i.test(ua)) return 'QQ';
    if (/Weibo/i.test(ua)) return '微博';
    if (/DingTalk/i.test(ua)) return '钉钉';
    return '';
  }

  // ---------- 渲染：公共部分 ----------

  function badge(f, cls) {
    const label = f.ext && f.ext.length <= 4 ? esc(f.ext.toUpperCase()) : icon('file');
    return `<span class="su-badge${cls ? ` ${cls}` : ''}" data-kind="${f.kind.key}">${label}</span>`;
  }

  const chip = (name, text) => `<span class="su-chip">${icon(name)}${text}</span>`;

  function banner() {
    const app = inAppName();
    if (!app) return '';
    return `<div class="su-banner" role="note">${icon('alert')}<div><b>${app}内置浏览器可能无法下载文件</b>`
      + '请点击右上角「···」，选择「在浏览器中打开」后再下载。</div>'
      + '<button type="button" class="su-btn su-btn-sm su-btn-soft" data-copy-link>复制本页链接</button></div>';
  }

  function render({ heroIcon, title, meta, body, appAttrs = '', heroMark, heroExtra = '' }) {
    document.documentElement.classList.toggle('su-dl-page', Boolean(heroMark));
    document.body.classList.toggle('su-dl-page', Boolean(heroMark));
    root.innerHTML = `<div class="su-app${heroMark ? ' su-dl-center' : ''}"${appAttrs}>
  <header class="su-hero"><div class="su-wrap">
    <div class="su-top">${icon('cloud')}<span>${esc(siteTitle())}</span></div>
    <div class="su-hero-main">
      ${heroMark || `<div class="su-hero-icon">${heroIcon}</div>`}
      <div class="su-hero-text"><h1>${title}</h1><div class="su-hero-meta">${meta || ''}</div></div>
    </div>${heroExtra}
  </div></header>
  <main class="su-wrap su-main">${banner()}${body}</main>
  <footer class="su-wrap su-foot"><a href="${esc(CLASSIC_URL)}">切换到经典界面</a></footer>
</div>`;
  }

  const skeletonRows = (n) => '<div class="su-skel-row"><span class="su-skel su-skel-badge"></span><span class="su-skel su-skel-line"></span></div>'.repeat(n);

  function renderLoading() {
    render({
      heroIcon: icon('cloud'),
      title: '<span class="su-skel su-skel-title"></span>',
      meta: '<span class="su-skel su-skel-meta"></span>',
      body: `<section class="su-card su-card-pad">${skeletonRows(3)}</section>`,
    });
  }

  function renderError(err) {
    const missing = err.code === 40058 || err.code === 404;
    document.title = `${missing ? '分享不存在' : '加载失败'} - ${siteTitle()}`;
    render({
      heroIcon: icon('alert'),
      title: missing ? '分享不存在或已失效' : '页面加载失败',
      body: `<section class="su-card"><div class="su-empty">${icon(missing ? 'files' : 'alert')}
        <p>${missing ? '链接可能已被取消、已过期或不完整，请向分享者确认。' : esc(err.message)}</p>
        ${missing ? '' : '<button type="button" class="su-btn su-btn-primary" data-reload>重新加载</button>'}
      </div></section>`,
    });
  }

  // ---------- 加密分享 ----------

  function renderLocked(error) {
    const nick = state.info.creator && state.info.creator.nick;
    document.title = `加密分享 - ${siteTitle()}`;
    render({
      heroIcon: icon('lock'),
      title: `${nick ? `${esc(nick)} 的` : ''}加密分享`,
      meta: chip('lock', '输入提取码后即可查看和下载'),
      body: `<section class="su-card su-card-pad">
        <form class="su-lock-form" autocomplete="off" novalidate>
          <label class="su-label" for="su-pwd">提取码</label>
          <div class="su-input-row">
            <input id="su-pwd" class="su-input" name="password" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="请输入提取码">
            <button type="submit" class="su-btn su-btn-primary">${icon('unlock')}<span>提取文件</span></button>
          </div>
          <p class="su-error" role="alert">${esc(error || '')}</p>
        </form>
      </section>`,
    });
    const input = root.querySelector('#su-pwd');
    if (input) input.focus();
  }

  async function unlock(form) {
    const input = form.elements.password;
    const errorEl = form.querySelector('.su-error');
    const pwd = input.value.trim();
    if (!pwd) {
      errorEl.textContent = '请输入提取码';
      input.focus();
      return;
    }
    const btn = form.querySelector('button[type="submit"]');
    setBusy(btn, '验证中…');
    try {
      const info = await api('GET', `/share/info/${encodeURIComponent(KEY)}?password=${encodeURIComponent(pwd)}`);
      if (info.locked) {
        errorEl.textContent = '提取码不正确，请重新输入';
        input.select();
        return;
      }
      state.info = info;
      openShare();
    } catch (e) {
      errorEl.textContent = e.message;
    } finally {
      if (btn.isConnected) restore(btn);
    }
  }

  // ---------- 目录分享 ----------

  function resolveRelease(client, objects) {
    const windows = client.platform === 'Windows';
    const formats = windows ? WINDOWS_FORMATS : ANDROID_ARCHITECTURES;
    const packages = [];
    for (const file of objects) {
      if (file.type !== 'file' || file.path !== '/') continue;
      const match = RELEASE_RE[client.platform].exec(file.name);
      if (!match || match[1].toLowerCase() !== client.brand) continue;
      packages.push({
        file,
        version: (windows ? match.slice(2, 5) : match.slice(3, 6)).map(Number),
        format: (windows ? match[5] : match[2]).toLowerCase(),
      });
    }
    if (!packages.length) return null;

    const compareVersions = (a, b) => a.version[0] - b.version[0] || a.version[1] - b.version[1] || a.version[2] - b.version[2];
    const compareFormats = (a, b) => formats.indexOf(a.format) - formats.indexOf(b.format);
    const lowercase = ({ file }) => Number(file.name === file.name.toLowerCase());
    packages.sort((a, b) => (windows
      ? compareVersions(b, a) || compareFormats(a, b)
      : compareFormats(a, b) || compareVersions(b, a))
      || lowercase(b) - lowercase(a) || (Date.parse(b.file.date) || 0) - (Date.parse(a.file.date) || 0));

    const [primary, ...remaining] = packages;
    const selected = new Set([primary.format]);
    const additional = [];
    for (const pkg of remaining) {
      if (compareVersions(pkg, primary) !== 0 || selected.has(pkg.format)) continue;
      selected.add(pkg.format);
      additional.push(pkg);
    }
    const featured = new Set([primary, ...additional].map(({ file }) => file.id));
    const history = new Set(remaining.filter(({ file }) => !featured.has(file.id)).map(({ file }) => file.id));
    return { primary, backups: windows ? additional : [], alternatives: windows ? [] : additional, history, featured };
  }

  function brandTitle(client) {
    const { name, spaced } = BRANDS[client.brand];
    return name + (spaced ? ' ' : '');
  }

  function downloadCenterTitle(client) {
    return client.platform === 'Windows'
      ? `${BRANDS[client.brand].name} Windows 客户端下载` : `${brandTitle(client)}安卓客户端下载`;
  }

  function brandMark(client, size) {
    const { mark } = BRANDS[client.brand];
    return `<span class="su-brand-mark su-brand-mark-${size}" aria-hidden="true"${mark.length === 1 ? ' data-len="1"' : ''}>${mark}</span>`;
  }

  function platformsHtml(client) {
    return `<nav class="su-platforms" aria-label="选择设备平台">${['Windows', 'Android'].map((platform) => {
      const active = client.platform === platform;
      const windows = platform === 'Windows';
      const url = active ? location.pathname : `/s/${client.pair}`;
      return `<a class="su-platform${active ? ' is-current' : ''}"${active ? ' aria-current="page"' : ''} href="${esc(url)}">${icon(windows ? 'windows' : 'phone')}<span class="su-pf-long">${windows ? 'Windows 电脑' : '安卓手机'}</span><span class="su-pf-short">${windows ? 'Windows' : '安卓'}</span></a>`;
    }).join('')}</nav>`;
  }

  function deviceKind() {
    const ua = navigator.userAgent || '';
    if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
    if (/Android/i.test(ua)) return 'android';
    if (/Windows NT/i.test(ua)) return 'windows';
    if (/Macintosh|X11|Linux|CrOS/i.test(ua)) return 'desktop';
    return 'unknown';
  }

  function hintStorageKey(client) {
    return 'su-hint-off:' + (client.canonical || KEY);
  }

  function deviceHintHtml(client) {
    try {
      if (sessionStorage.getItem(hintStorageKey(client)) === '1') return '';
    } catch (e) { /* Storage can be disabled in an embedded browser. */ }

    const windows = client.platform === 'Windows';
    const device = deviceKind();
    const copy = `<button type="button" class="su-btn su-btn-sm su-btn-soft" data-copy-link="/s/${client.canonical || KEY}">复制本页链接</button>`;
    const pair = (label) => `<a class="su-btn su-btn-sm su-btn-soft" href="/s/${client.pair}">${label}${icon('chevron')}</a>`;
    let title;
    let description;
    let actions = '';
    if (windows && device === 'android') {
      title = '你正在用手机打开 Windows 版下载页';
      description = 'Windows 安装包需要在电脑上安装，手机请下载安卓版。';
      actions = pair('前往安卓版');
    } else if (windows && device === 'ios') {
      title = '这是 Windows 电脑版下载页';
      description = '安装包需要在电脑上安装。可以复制链接，稍后在电脑上打开。';
      actions = copy;
    } else if (!windows && (device === 'windows' || device === 'desktop')) {
      title = '安卓安装包需要装在手机上';
      description = '可以复制链接发到手机上打开；电脑上使用请下载 Windows 版。';
      actions = copy + pair('前往 Windows 版');
    } else if (!windows && device === 'ios') {
      title = '这是安卓手机版下载页';
      description = '本页的安装包只适用于安卓手机，iPhone 和 iPad 无法安装。';
    } else {
      return '';
    }
    return `<div class="su-hint" role="note">${icon('info')}
      <div class="su-hint-body"><b>${title}</b><span>${description}</span></div>
      <div class="su-hint-actions">${actions}
        <button type="button" class="su-hint-close" data-hint-dismiss aria-label="知道了，不再提示">${icon('close')}</button>
      </div>
    </div>`;
  }

  function installTipHtml(windows) {
    const copy = windows
      ? `<b>Windows 可能会拦一下，这是正常的。</b> 安装包由本站官方发布，暂未购买商业代码签名，首次运行时 Windows 可能弹出「Windows 已保护你的电脑」。
        <ol><li>点击 <kbd class="su-kbd">更多信息</kbd></li><li>再点击 <kbd class="su-kbd">仍要运行</kbd>，按提示完成安装即可。</li></ol>`
      : '<b>安装前，允许浏览器安装应用。</b> 首次安装从网页下载的 APK 时，系统会提示「禁止安装未知来源应用」。按提示进入设置，允许当前浏览器安装，返回后继续即可。';
    return `<div class="su-install-tip" id="su-install-tip"><div class="su-install-inner"><div class="su-install-card">${copy}</div></div></div>`;
  }

  function alternativesHtml(backups, alternatives) {
    if (backups.length) {
      return `<div class="su-rec-backup">下载被浏览器拦截？ ${backups.map(({ file, format }) =>
        `<button type="button" class="su-link" data-dl="${esc(file.id)}">改下 .${format} 压缩包</button>`).join(' / ')}</div>`;
    }
    if (!alternatives.length) return '';
    const emulator = deviceKind() === 'android' && /x86_64|x86|sdk_gphone|Emulator|Android SDK built/i.test(navigator.userAgent);
    return `<div class="su-abi" role="group" aria-label="其他机型的安装包"><span class="su-abi-label">其他机型</span>
      ${alternatives.map(({ file, format }) => {
        const { title, detail, label } = ANDROID_ABIS[format];
        const maybe = emulator && format === 'x86_64' ? '<em class="su-abi-maybe">可能适合你的设备</em>' : '';
        return `<button type="button" class="su-abi-chip" data-dl="${esc(file.id)}" aria-label="下载${label}（${format}）"><b>${title}</b><small>${detail}</small>${maybe}</button>`;
      }).join('')}
    </div>`;
  }

  function recommendationHtml(client, { primary, backups, alternatives }, notes, enter) {
    const windows = client.platform === 'Windows';
    const { file, format, version } = primary;
    const label = windows ? '下载 Windows 版' + (format === 'exe' ? '' : `（.${format}）`) : '下载安卓版';
    const description = windows ? '64 位 Windows' : ANDROID_ABIS[format].meta;
    const benefits = [
      ['user-check', '本站账号直接登录', '不用复制订阅链接，也不用手动配置'],
      ['bolt', '节点自动同步，一键连接', '内置防失联入口，换线路不用找客服'],
      ['layers', '套餐、公告、工单随手查', '都在客户端里，有新版本也会自动提示'],
    ];
    return `<section class="su-card su-recommendation${enter ? ' su-enter' : ''}" aria-labelledby="su-recommendation-title">
      <div class="su-rec-grid">
        <div class="su-rec-head">
          <div class="su-rec-eyebrow">${brandMark(client, 'sm')}
            <span class="su-rec-badge">${icon('spark')}官方专属</span><span class="su-rec-eyebrow-text">推荐使用</span>
          </div>
          <h2 id="su-recommendation-title">${brandTitle(client)}专属客户端</h2>
          <p class="su-rec-lead">本站自研，用本站账号登录就能用。日常使用选它就够了。</p>
        </div>
        <div class="su-rec-action">
          <button type="button" class="su-btn su-btn-cta su-recommendation-primary" data-dl="${esc(file.id)}">${icon('download')}<span>${label}</span></button>
          <div class="su-rec-meta">v${version.join('.')} · ${description} · ${fmtSize(file.size)}</div>
          ${alternativesHtml(backups, alternatives)}
          ${!windows && alternatives.length > 0 && format === 'arm64-v8a'
            ? '<p class="su-rec-help">不确定选哪个？直接点上方按钮，绝大多数手机都能用。</p>' : ''}
          <button type="button" class="su-install-toggle" data-install aria-expanded="false" aria-controls="su-install-tip">
            ${icon('info')}<span>首次安装提示</span>${icon('chevron-down', 'su-caret')}
          </button>
        </div>
        <ul class="su-rec-benefits">${benefits.map(([mark, title, detail]) =>
          `<li>${icon(mark)}<div><b>${title}</b><span>${detail}</span></div></li>`).join('')}</ul>
      </div>
      ${installTipHtml(windows)}
      <div class="su-rec-notes">${notesHtml(notes)}</div>
      <div class="su-retry-host"></div>
    </section>`;
  }

  function classify(objects, featured) {
    const folders = [];
    const notes = [];
    const groups = new Map();
    objects.forEach((o) => {
      if (o.type === 'dir') {
        folders.push(o);
        return;
      }
      const f = describe(o);
      state.files.set(f.id, f);
      if (featured && featured.has(f.id)) return;
      if (f.kind.key === 'text' && f.size <= NOTE_MAX) {
        notes.push(f);
        return;
      }
      // 同名不同格式（如 xxx.exe / xxx.rar）合并成一项，提供多个下载按钮
      const k = f.base.toLowerCase();
      if (!groups.has(k)) groups.set(k, { base: f.base, files: [] });
      groups.get(k).files.push(f);
    });
    const list = Array.from(groups.values());
    list.forEach((g) => g.files.sort((a, b) => a.kind.rank - b.kind.rank || collator.compare(a.ext, b.ext)));
    list.sort((a, b) => collator.compare(a.base, b.base));
    folders.sort((a, b) => collator.compare(a.name, b.name));
    notes.sort((a, b) => collator.compare(a.name, b.name));
    return { folders, notes, groups: list };
  }

  function noteHtml(f, label, { tutorial = false, copies = [] } = {}) {
    const title = tutorial ? '通用客户端使用教程' : esc(f.base);
    const titleAttr = tutorial ? ` title="${esc(f.name)}"` : '';
    const size = fmtSize(f.size);
    const sizeHtml = tutorial ? `<span class="su-nowrap">${size}</span>` : size;
    return `<div class="su-note${f.kind.key === 'config' ? ' su-note-mono' : ''}">
      <div class="su-note-head">
        <span class="su-note-icon">${icon('doc')}</span>
        <div class="su-note-info"><div class="su-note-title"${titleAttr}>${title}</div><div class="su-note-sub">${label} · ${esc(f.ext.toUpperCase())} · ${sizeHtml}</div></div>
        <button type="button" class="su-btn su-btn-sm su-btn-note" data-note="${esc(f.id)}" aria-expanded="false"><span class="su-closed-label">查看</span><span class="su-open-label">收起</span>${icon('chevron-down', 'su-caret')}</button>
      </div>
      <div class="su-note-body"><div class="su-note-text"></div>
        <div class="su-note-foot"><button type="button" class="su-link" data-dl="${esc(f.id)}">${icon('download')}<span>下载此文件</span></button>${copies.map((copy) =>
          `<button type="button" class="su-link" data-dl="${esc(copy.id)}" title="${esc(copy.name)}">${icon('download')}<span>下载副本</span></button>`).join('')}</div>
      </div>
    </div>`;
  }

  function folderHtml(o) {
    const p = fullPath(o);
    const date = fmtDate(o.date);
    return `<li><a class="su-item" href="${esc(dirUrl(p))}" data-nav="${esc(p)}">
      <span class="su-badge" data-kind="folder">${icon('folder')}</span>
      <div class="su-item-body"><div class="su-item-name">${esc(o.name)}</div><div class="su-item-meta">文件夹${date ? ` · ${date}` : ''}</div></div>
      ${icon('chevron', 'su-item-go')}
    </a></li>`;
  }

  function groupHtml(g, compact = false) {
    const main = g.files[0];
    const multi = g.files.length > 1;
    const meta = [main.history && '旧版本', main.kind.label, fmtSize(main.size), fmtDate(main.date)].filter(Boolean).join(' · ');
    const buttons = g.files.map((f, i) => {
      const text = multi && f.ext ? `下载 .${esc(f.ext)}` : '下载';
      const variant = compact ? 'su-btn-sm su-btn-outline' : i === 0 ? 'su-btn-primary' : 'su-btn-outline';
      return `<button type="button" class="su-btn ${variant}" data-dl="${esc(f.id)}" title="${esc(f.name)}（${fmtSize(f.size)}）">${icon('download')}<span>${text}</span></button>`;
    }).join('');
    return `<li><div class="su-item">
      ${badge(main)}
      <div class="su-item-body"><div class="su-item-name" title="${esc(main.name)}">${esc(multi ? g.base : main.name)}</div><div class="su-item-meta">${esc(meta)}</div></div>
      <div class="su-item-actions">${buttons}</div>
    </div></li>`;
  }

  const fileRows = (folders, groups, compact = false) =>
    `<ul class="su-list${compact ? ' su-list-compact' : ''}">${folders.map(folderHtml).join('')}${groups.map((g) => groupHtml(g, compact)).join('')}</ul>`;

  const notesHtml = (notes) => notes.length
    ? `<div class="su-notes">${notes.map((f) => noteHtml(f, f.tutorial ? '适用于第三方客户端' : '使用说明', f)).join('')}</div>` : '';

  function archiveTip(groups, compact = false) {
    const hasAlt = groups.some((g) => g.files.length > 1 && g.files[0].kind.rank === 0
      && g.files.some((f) => f.kind.key === 'archive'));
    if (!hasAlt) return '';
    const copy = compact ? '同一软件提供安装程序和压缩包两种格式。若浏览器拦截 .exe 或提示有风险，可以改下压缩包，解压后运行。'
      : '同一软件提供安装程序和压缩包两种格式。若浏览器拦截 .exe 下载或提示有风险，可改为下载压缩包，解压后运行。';
    return `<div class="su-tip">${icon('info')}<span>${copy}</span></div>`;
  }

  function routeNote(f, client, official, compatible) {
    if (/专属|官方|自研/.test(f.name) || f.name.toLowerCase().startsWith(client.brand + '-')) {
      return official ? 'official' : 'other';
    }
    return compatible ? 'compat' : 'other';
  }

  function dedupeNotes(notes) {
    const unique = new Map();
    notes.forEach((file) => {
      const key = `${file.name.toLowerCase()}\0${file.size}`;
      const first = unique.get(key);
      if (first) first.copies.push(file);
      else unique.set(key, { ...file, copies: [] });
    });
    return [...unique.values()];
  }

  function downloadCenterView(client, view, release) {
    const compatible = [];
    const other = [];
    for (const group of view.groups) {
      const knownClient = COMPATIBLE_CLIENT_NAME.test(group.base);
      const packages = [];
      const attachments = [];
      for (const file of group.files) {
        if (knownClient && COMPATIBLE_FILE_KINDS.has(file.kind.key)) packages.push(file);
        else attachments.push({ ...file, history: release && release.history.has(file.id) });
      }
      if (packages.length) compatible.push({ base: group.base, files: packages });
      if (attachments.length) other.push({ base: group.base, files: attachments });
    }
    const notes = { compat: [], other: [], official: [] };
    for (const note of dedupeNotes(view.notes)) {
      const destination = routeNote(note, client, Boolean(release), compatible.length > 0);
      note.tutorial = destination === 'compat';
      notes[destination].push(note);
    }
    return { ...view, groups: other, notes: notes.other, compatible, tutorials: notes.compat, officialNotes: notes.official, release };
  }

  function foldHtml(fold, { folders = [], groups, notes, official, filtered, enter }) {
    const compat = fold === 'compat';
    const name = compat ? 'compatibility' : 'other-files';
    const title = compat ? '通用兼容客户端' : official ? '历史版本与其他文件' : '其他文件';
    const copy = !compat ? (official ? '旧版本安装包和其他资料，一般用不到。' : '其他辅助资料与子文件夹，一般用不到。')
      : official ? 'Clash、v2rayN 等第三方通用工具，需要自行导入订阅链接。已经用惯了可以在这里下载；不确定的话，用上方的专属客户端就好。'
        : '以下为第三方通用工具，导入本站订阅链接后即可使用。不清楚怎么用的话，先看看下方的使用教程。';
    const open = !official || filtered || Boolean(state.folds[fold]);
    const count = compat ? `${groups.length} 款` : `${folders.length + groups.length + notes.length} 项`;
    const titleTag = official ? 'span' : 'h2';
    const textTag = official ? 'span' : 'div';
    const head = `<span class="su-fold-icon">${icon(compat ? 'grid' : 'files')}</span>
      <${textTag} class="su-fold-text"><${titleTag} class="su-fold-title" id="su-${name}-title">${title}${compat && official ? '<span class="su-tag">可选</span>' : ''}</${titleTag}>
        <span class="su-fold-desc">${copy}</span>
      </${textTag}>`;
    const header = official
      ? `<h2 class="su-fold-h"><button type="button" class="su-fold-head" data-fold="${fold}" aria-expanded="${open}" aria-controls="su-${fold}-panel">
          ${head}<span class="su-fold-toggle"><span class="su-closed-label">展开 ${count}</span><span class="su-open-label">收起</span>${icon('chevron-down', 'su-caret')}</span>
        </button></h2>`
      : `<div class="su-fold-head is-static">${head}</div>`;
    const entry = enter ? ` su-enter ${compat ? 'su-d1' : 'su-d2'}` : '';
    return `<section class="su-card su-fold su-${name}${open ? ' is-open' : ''}${official ? '' : ' is-static'}${entry}" aria-labelledby="su-${name}-title">
      ${header}
      <div class="su-fold-panel" id="su-${fold}-panel"><div class="su-fold-inner">
        ${notesHtml(notes)}${archiveTip(groups, true)}${folders.length || groups.length ? fileRows(folders, groups, true) : ''}
      </div></div>
    </section>`;
  }

  const noMatchesHtml = () => `<div class="su-empty">${icon('search')}<p>没有找到包含「${esc(state.filter.trim())}」的文件</p></div>`;
  const emptyFolderHtml = () => `<div class="su-empty">${icon('folder')}<p>这个文件夹是空的</p></div>`;

  function downloadCenterListHtml(view, query, hit, enter) {
    const filterGroups = (groups) => query ? groups.map((g) => ({ ...g, files: g.files.filter((f) => hit(f.name)) }))
      .filter((g) => g.files.length) : groups;
    const filterNotes = (notes) => notes.filter((f) => hit(f.name) || f.copies.some((copy) => hit(copy.name)));
    const compatible = filterGroups(view.compatible);
    const tutorials = filterNotes(view.tutorials);
    const groups = filterGroups(view.groups);
    const folders = view.folders.filter((folder) => hit(folder.name));
    const notes = filterNotes(view.notes);
    const options = { official: Boolean(view.release), filtered: Boolean(query), enter };
    const compat = compatible.length || tutorials.length
      ? foldHtml('compat', { ...options, groups: compatible, notes: tutorials }) : '';
    const other = folders.length || groups.length || notes.length
      ? foldHtml('other', { ...options, folders, groups, notes }) : '';
    if (compat || other) return compat + other;
    return query ? noMatchesHtml() : view.release ? '' : emptyFolderHtml();
  }

  function listHtml(view, enter = false) {
    const q = state.filter.trim().toLowerCase();
    const hit = (name) => !q || name.toLowerCase().includes(q);
    if (view.compatible) return downloadCenterListHtml(view, q, hit, enter);
    const folders = view.folders.filter((o) => hit(o.name));
    const groups = view.groups.filter((g) => g.files.some((f) => hit(f.name)));
    if (folders.length || groups.length) return fileRows(folders, groups);
    if (q) return noMatchesHtml();
    return view.notes.length ? '' : emptyFolderHtml();
  }

  function crumbsHtml(count) {
    const parts = state.path.split('/').filter(Boolean);
    const countHtml = count ? `<span class="su-count">${count} 项</span>` : '';
    if (!parts.length) return `<nav class="su-crumbs" aria-label="当前位置"><span aria-current="page">全部文件</span>${countHtml}</nav>`;
    let acc = '';
    const links = [`<a href="${esc(dirUrl('/'))}" data-nav="/">全部文件</a>`];
    parts.forEach((name, i) => {
      acc += `/${name}`;
      links.push(i === parts.length - 1
        ? `<span aria-current="page">${esc(name)}</span>`
        : `<a href="${esc(dirUrl(acc))}" data-nav="${esc(acc)}">${esc(name)}</a>`);
    });
    return `<nav class="su-crumbs" aria-label="当前位置">${links.join(icon('chevron'))}${countHtml}</nav>`;
  }

  function renderDownloadCenter(client, view, tools) {
    const enter = !state.entered;
    const feature = view.release ? recommendationHtml(client, view.release, view.officialNotes, enter)
      : `<div class="su-official-pending" role="note">${brandMark(client, 'md')}
        <div><b>${brandTitle(client)}${PENDING_COPY.title}</b><span>${PENDING_COPY.description}</span></div>
      </div>`;
    const body = deviceHintHtml(client) + feature
      + `<div class="su-dl-tools">${tools.join('')}</div><div class="su-list-wrap su-dl-stack">${listHtml(view, enter)}</div>`;
    state.entered = true;
    return body;
  }

  function renderDir() {
    const info = state.info;
    const files = state.objects.filter((o) => o.type !== 'dir');
    const ready = !state.loading && !state.error;
    const client = info && info.is_dir && !info.locked && state.path === '/' ? OFFICIAL_SHARES.get(KEY) : null;
    const release = client && ready ? resolveRelease(client, files) : null;
    const classified = classify(state.objects, release && release.featured);
    const view = client && ready ? downloadCenterView(client, classified, release) : classified;

    const chips = [];
    if (!client && ready && files.length) {
      chips.push(chip('files', `${files.length} 个文件 · ${fmtSize(files.reduce((s, o) => s + (o.size || 0), 0))}`));
    }
    chips.push(chip('download', `已下载 ${fmtNum(info.downloads)} 次`));
    const latest = ready ? Math.max(0, ...files.map((o) => Date.parse(o.date) || 0)) : 0;
    if (latest && fmtDate(latest)) chips.push(chip('clock', `更新于 ${fmtDate(latest)}`));
    if (info.expire > 0) chips.push(chip('clock', `${Math.max(1, Math.ceil(info.expire / 86400))} 天后失效`));

    const tools = [];
    if (ready && classified.folders.length + classified.groups.length > FILTER_MIN) {
      tools.push(`<label class="su-search">${icon('search')}<input type="search" class="su-filter" placeholder="筛选文件" value="${esc(state.filter)}" aria-label="筛选文件"></label>`);
    }
    const group = state.config && state.config.user && state.config.user.group;
    if (ready && group && group.allowArchiveDownload && state.objects.length) {
      tools.push(`<button type="button" class="su-btn su-btn-sm su-btn-soft" data-archive>${icon('archive')}<span>打包下载</span></button>`);
    }

    const source = (info.source && info.source.name) || '分享';
    const title = client ? downloadCenterTitle(client) : source;
    document.title = `${title} - ${siteTitle()}`;
    const hero = client ? {
      appAttrs: ` data-brand="${client.brand}" data-platform="${client.platform.toLowerCase()}"`,
      heroMark: brandMark(client, 'hero'),
      heroExtra: platformsHtml(client),
    } : { heroIcon: icon('folder') };
    state.view = view;
    if (client && ready) {
      render({ ...hero, title: esc(title), meta: chips.join(''), body: renderDownloadCenter(client, view, tools) });
      return;
    }

    let content;
    if (state.loading) {
      content = `<div class="su-list">${skeletonRows(3)}</div>`;
    } else if (state.error) {
      content = `<div class="su-empty">${icon('alert')}<p>${esc(state.error.message)}</p>
        ${state.path === '/' ? '<button type="button" class="su-btn su-btn-primary" data-reload>重新加载</button>'
        : `<a class="su-btn su-btn-soft" href="${esc(dirUrl('/'))}" data-nav="/">返回全部文件</a>`}</div>`;
    } else {
      content = notesHtml(view.notes) + archiveTip(view.groups) + `<div class="su-list-wrap">${listHtml(view)}</div>`;
    }

    const header = client ? '' : `<div class="su-card-head">
      ${crumbsHtml(ready ? state.objects.length : 0)}
      ${tools.length ? `<div class="su-tools">${tools.join('')}</div>` : ''}
    </div>`;
    render({
      ...hero,
      title: esc(title),
      meta: chips.join(''),
      body: `<section class="su-card">${header}${content}</section>`,
    });
  }

  async function loadDir(path, push) {
    const seq = ++state.seq;
    if (push) history.pushState(null, '', dirUrl(path));
    state.path = path;
    state.loading = true;
    state.error = null;
    state.filter = '';
    renderDir();
    try {
      const data = await api('GET', `/share/list/${encodeURIComponent(KEY)}${encodeURIComponent(path)}`);
      if (seq !== state.seq) return;
      state.objects = (data && data.objects) || [];
    } catch (e) {
      if (seq !== state.seq) return;
      state.objects = [];
      state.error = e;
    }
    state.loading = false;
    renderDir();
  }

  async function archiveAll(btn) {
    const items = [];
    const dirs = [];
    state.objects.forEach((o) => (o.type === 'dir' ? dirs : items).push(o.id));
    setBusy(btn, '正在打包…');
    try {
      const url = await api('POST', `/share/archive/${encodeURIComponent(KEY)}`, { items, dirs, path: state.path });
      triggerDownload(url);
      toast('打包完成，已开始下载');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      restore(btn);
    }
  }

  // ---------- 单文件分享 ----------

  function renderFile() {
    const info = state.info;
    const f = describe({
      id: '__share__', name: (info.source && info.source.name) || '文件', size: (info.source && info.source.size) || 0, path: '/', type: 'file',
    });
    state.files.clear();
    state.files.set(f.id, f);

    const preview = info.preview && f.kind.key === 'image'
      ? `<div class="su-preview"><img src="${API}/share/preview/${encodeURIComponent(KEY)}" alt="${esc(f.name)}"></div>` : '';
    const viewer = (f.kind.key === 'text' || f.kind.key === 'config') && f.size <= NOTE_MAX
      ? `<div class="su-notes">${noteHtml(f, '文件内容')}</div>` : '';

    const chips = [chip('download', `已下载 ${fmtNum(info.downloads)} 次`)];
    if (fmtDate(info.create_date)) chips.push(chip('clock', `分享于 ${fmtDate(info.create_date)}`));
    if (info.expire > 0) chips.push(chip('clock', `${Math.max(1, Math.ceil(info.expire / 86400))} 天后失效`));

    render({
      heroIcon: icon('file'),
      title: esc(f.name),
      meta: chips.join(''),
      body: `<section class="su-card su-single">
        ${preview || badge(f, 'su-badge-lg')}
        <div class="su-single-meta">${esc(f.kind.label)} · ${fmtSize(f.size)}</div>
        <button type="button" class="su-btn su-btn-primary su-btn-lg su-btn-block" data-dl="${f.id}">${icon('download')}<span>下载文件</span><span class="su-btn-size">${fmtSize(f.size)}</span></button>
        <div class="su-retry-host"></div>
        ${viewer}
      </section>`,
    });
  }

  // ---------- 下载与查看 ----------

  const original = new WeakMap();

  function setBusy(btn, text) {
    if (!original.has(btn)) original.set(btn, btn.innerHTML);
    if (btn.classList.contains('su-abi-chip')) btn.style.minWidth = btn.getBoundingClientRect().width + 'px';
    btn.disabled = true;
    btn.classList.remove('is-done');
    btn.innerHTML = `<span class="su-spin"></span><span>${esc(text)}</span>`;
  }

  function restore(btn) {
    if (original.has(btn)) btn.innerHTML = original.get(btn);
    if (btn.classList.contains('su-abi-chip')) btn.style.minWidth = '';
    btn.disabled = false;
    btn.classList.remove('is-done');
  }

  function retryHost(btn) {
    const box = btn.closest('.su-note-body, .su-single, .su-recommendation, li');
    if (!box) return null;
    return box.querySelector('.su-retry-host, .su-note-foot, .su-item-body');
  }

  async function startDownload(btn, f) {
    if (!f || btn.disabled) return;
    setBusy(btn, btn.classList.contains('su-recommendation-primary') ? '正在获取下载链接…' : '准备中…');
    try {
      const q = state.info.is_dir ? `?path=${encodeURIComponent(fullPath(f))}` : '';
      const url = await api('PUT', `/share/download/${encodeURIComponent(KEY)}${q}`);
      triggerDownload(url);
      btn.disabled = false;
      btn.classList.add('is-done');
      btn.innerHTML = `${icon('check')}<span>已开始下载</span>`;
      setTimeout(() => { if (btn.isConnected) restore(btn); }, 4000);
      toast('已开始下载，请在浏览器的下载列表中查看');
      const host = retryHost(btn);
      if (host) {
        const old = host.querySelector('.su-retry');
        if (old) old.remove();
        host.insertAdjacentHTML('beforeend',
          `<div class="su-retry">${icon('check')}<span>${esc(f.name)} 下载已开始。没有反应？</span><a href="${esc(url)}">点此重新下载</a></div>`);
      }
    } catch (e) {
      restore(btn);
      toast(e.message, 'error');
      if (e.code === 401) {
        setTimeout(() => {
          location.href = `/login?redirect=${encodeURIComponent(location.pathname + location.search)}`;
        }, 1200);
      }
    }
  }

  async function fetchText(f) {
    const q = state.info.is_dir ? `?path=${encodeURIComponent(fullPath(f))}` : '';
    let res;
    try {
      res = await fetch(`${API}/share/content/${encodeURIComponent(KEY)}${q}`, { credentials: 'same-origin' });
    } catch (e) {
      throw new ApiError(-1, '网络连接失败，请检查网络后重试');
    }
    const text = decodeText(await res.arrayBuffer());
    // 出错时接口返回 {code,msg} JSON；正常时直接是文件内容
    if ((res.headers.get('content-type') || '').includes('application/json')) {
      let j = null;
      try { j = JSON.parse(text); } catch (e) { j = null; }
      if (j && typeof j.code === 'number' && 'msg' in j && j.code !== 0) throw apiError(j.code, j.msg);
    }
    if (!res.ok) throw new ApiError(res.status, `读取失败（HTTP ${res.status}）`);
    return text;
  }

  async function toggleNote(btn, f) {
    const box = btn.closest('.su-note');
    if (box.classList.contains('is-open')) {
      box.classList.remove('is-open');
      btn.setAttribute('aria-expanded', 'false');
      return;
    }
    const textEl = box.querySelector('.su-note-text');
    if (!textEl.dataset.loaded) {
      setBusy(btn, '读取中…');
      try {
        const text = (await fetchText(f)).trim();
        textEl.innerHTML = text ? linkify(esc(text)) : '（空文件）';
        textEl.dataset.loaded = '1';
      } catch (e) {
        toast(e.message, 'error');
        return;
      } finally {
        restore(btn);
      }
    }
    box.classList.add('is-open');
    btn.setAttribute('aria-expanded', 'true');
  }

  // ---------- 入口 ----------

  function openShare() {
    const info = state.info;
    document.title = `${(info.source && info.source.name) || '分享'} - ${siteTitle()}`;
    if (info.is_dir) loadDir(state.path, false);
    else renderFile();
  }

  root.addEventListener('click', (e) => {
    const t = e.target;
    const nav = t.closest('[data-nav]');
    if (nav) {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      loadDir(nav.getAttribute('data-nav'), true);
      return;
    }
    const dl = t.closest('[data-dl]');
    if (dl) {
      startDownload(dl, state.files.get(dl.getAttribute('data-dl')));
      return;
    }
    const note = t.closest('[data-note]');
    if (note) {
      if (!note.disabled) toggleNote(note, state.files.get(note.getAttribute('data-note')));
      return;
    }
    const arc = t.closest('[data-archive]');
    if (arc) {
      if (!arc.disabled) archiveAll(arc);
      return;
    }
    if (t.closest('[data-reload]')) {
      location.reload();
      return;
    }
    const fold = t.closest('[data-fold]');
    if (fold) {
      if (state.filter.trim()) return;
      const open = fold.closest('.su-fold').classList.toggle('is-open');
      state.folds[fold.getAttribute('data-fold')] = open;
      fold.setAttribute('aria-expanded', String(open));
      return;
    }
    const install = t.closest('[data-install]');
    if (install) {
      const open = install.closest('.su-recommendation').classList.toggle('is-tip-open');
      install.setAttribute('aria-expanded', String(open));
      return;
    }
    const dismiss = t.closest('[data-hint-dismiss]');
    if (dismiss) {
      const hint = dismiss.closest('.su-hint');
      try {
        sessionStorage.setItem(hintStorageKey(OFFICIAL_SHARES.get(KEY)), '1');
      } catch (e) { /* Dismiss even if storage is unavailable. */ }
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) hint.remove();
      else {
        hint.classList.add('is-leaving');
        setTimeout(() => hint.remove(), 180);
      }
      return;
    }
    const copy = t.closest('[data-copy-link]');
    if (copy) {
      const path = copy.getAttribute('data-copy-link');
      const success = path ? '链接已复制，可以发到其他设备上打开' : '链接已复制，请粘贴到浏览器中打开';
      copyText(path ? location.origin + path : location.href).then((ok) =>
        toast(ok ? success : '复制失败，请手动复制地址栏中的链接', ok ? 'info' : 'error'));
    }
  });

  root.addEventListener('submit', (e) => {
    if (e.target.matches('.su-lock-form')) {
      e.preventDefault();
      unlock(e.target);
    }
  });

  root.addEventListener('input', (e) => {
    if (e.target.matches('.su-filter') && state.view) {
      state.filter = e.target.value;
      const wrap = root.querySelector('.su-list-wrap');
      if (wrap) wrap.innerHTML = listHtml(state.view);
    }
  });

  window.addEventListener('popstate', () => {
    if (state.info && state.info.is_dir && !state.info.locked) {
      loadDir(normalizePath(new URLSearchParams(location.search).get('path')), false);
    }
  });

  async function start() {
    document.documentElement.lang = 'zh-CN';
    document.body.classList.add('su-page');
    const theme = document.querySelector('meta[name="theme-color"]');
    if (theme) theme.setAttribute('content', '#3341cc');
    renderLoading();

    const params = new URLSearchParams(location.search);
    state.path = normalizePath(params.get('path'));
    const pwd = params.get('password') || '';
    // 串行请求：Cloudreve 用 Cookie 存会话，site/config（写入 CSRF 标记）与 share/info（写入解锁状态）
    // 并发时后返回的 Set-Cookie 会覆盖前一个
    try {
      state.config = await api('GET', '/site/config');
    } catch (e) {
      state.config = null;
    }

    let info;
    try {
      info = await api('GET', `/share/info/${encodeURIComponent(KEY)}${pwd ? `?password=${encodeURIComponent(pwd)}` : ''}`);
    } catch (e) {
      renderError(e);
      return;
    }
    state.info = info;
    if (info.locked) renderLocked(pwd ? '提取码不正确，请重新输入' : '');
    else openShare();
  }

  start().catch((err) => {
    console.error(err);
    root.innerHTML = `<div class="su-fatal">页面加载出错。<a href="${esc(CLASSIC_URL)}">切换到经典界面</a></div>`;
  });
})();
