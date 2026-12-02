const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const shareScript = readFileSync(join(__dirname, '../public/share-ui/share.js'), 'utf8');
const cases = [
  ['Vdfg', '98k', 'windows'],
  ['rgTX', '98k', 'android'],
  ['vPiD', 'mg', 'windows'],
  ['XBhQ', 'mg', 'windows'],
  ['RYI6', 'mg', 'android'],
  ['YeUq', 'yzy', 'windows'],
  ['oWc0', 'yzy', 'android'],
];
const windows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)';
const android = 'Mozilla/5.0 (Linux; Android 15; Pixel 9)';
const ios = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)';
const winInstaller = '98k-windows-x64-setup-v1.10.0.exe';
const tutorials = [
  file('guide', '推荐使用Clash!使用教程.txt', { size: 309 }),
  file('copy', '推荐使用clash!使用教程.txt', { size: 309 }),
];

function file(id, name, extra = {}) {
  return { id, name, path: '/', type: 'file', size: 1024, date: '2026-12-01T00:00:00Z', ...extra };
}

async function viewShare(key, objects, options = {}) {
  const {
    path = '/', locked = false, listError = false, isDir = true, name = '客户端',
    userAgent = 'Browser', maxTouchPoints = 0, storage = {},
  } = options;
  const requests = [];
  const listeners = new Map();
  const rendered = [];
  const wrap = { innerHTML: '' };
  const root = {
    set innerHTML(html) { rendered.push(html); },
    get innerHTML() { return rendered.at(-1); },
    addEventListener: (event, listener) => listeners.set(event, listener),
    querySelector: (selector) => selector === '.su-list-wrap' ? wrap : null,
  };
  function classList() {
    const entries = new Set();
    return {
      add: (name) => entries.add(name),
      toggle: (name, enable) => enable ? entries.add(name) : entries.delete(name),
      contains: (name) => entries.has(name),
    };
  }
  const document = {
    getElementById: () => root,
    querySelector: () => null,
    body: { classList: classList() },
    documentElement: { classList: classList() },
  };
  const pathname = '/s/' + key;
  const response = (data, code = 0) => ({ json: async () => ({ code, data }) });
  vm.runInNewContext(shareScript, {
    console,
    Intl: undefined,
    URLSearchParams,
    navigator: { userAgent, maxTouchPoints },
    sessionStorage: { getItem: (key) => storage[key] ?? null },
    location: { pathname, search: path === '/' ? '' : '?path=' + encodeURIComponent(path) },
    window: { __shareUI: { key }, addEventListener() {} },
    document,
    fetch: async (url, { method }) => {
      requests.push([method, url]);
      if (url === '/api/v3/site/config') return response({ title: '测试站点' });
      if (url === '/api/v3/share/info/' + key) {
        return response({ is_dir: isDir, locked, source: { id: 'single', name, size: 1024 } });
      }
      if (url === '/api/v3/share/list/' + key + encodeURIComponent(path)) {
        return listError ? response(null, 500) : response({ objects });
      }
      throw new Error('Unexpected request: ' + url);
    },
  }, { filename: 'share.js' });
  await new Promise((resolve) => setImmediate(resolve));
  return {
    html: root.innerHTML, rendered, requests, document,
    filter(value) {
      listeners.get('input')({ target: { matches: (selector) => selector === '.su-filter', value } });
      return wrap.innerHTML;
    },
  };
}

function section(html, name) {
  const startTag = [...html.matchAll(/<section\b[^>]*\bclass="([^"]*)"[^>]*>/g)]
    .find(([, classes]) => classes.split(/\s+/).includes(name));
  return startTag ? html.slice(startTag.index, html.indexOf('</section>', startTag.index)) : null;
}

function recommendation(html) {
  return section(html, 'su-recommendation');
}

function primaryDownload(html) {
  const button = [...html.matchAll(/<button\b[^>]*>/g)]
    .find(([tag]) => /\bclass="[^"]*\bsu-recommendation-primary\b/.test(tag));
  return button?.[0].match(/\bdata-dl="([^"]+)"/)?.[1];
}

function downloads(html) {
  return [...html.matchAll(/\bdata-dl="([^"]+)"/g)].map(([, id]) => id);
}

function assertFilesPreserved(html, objects, featured = []) {
  const ids = [...html.matchAll(/\bdata-(?:dl|note)="([^"]+)"/g)].map(([, id]) => id);
  for (const object of objects) {
    if (object.type === 'file') assert.ok(ids.includes(object.id), object.name + ' remains available');
  }
  for (const id of featured) assert.equal(ids.filter((value) => value === id).length, 1, id);
}

test('all seven exact keys promote only their own brand and platform', async (t) => {
  const objects = ['98k', 'mg', 'yzy'].flatMap((brand) => [
    file(brand + '-windows', brand + '-windows-x64-setup-v1.2.3.exe'),
    file(brand + '-android', brand + '-android-arm64-v8a-v1.2.3.apk'),
  ]);
  for (const [key, brand, platform] of cases) {
    await t.test(key, async () => {
      const { html } = await viewShare(key, objects);
      const id = brand + '-' + platform;
      assert.equal(primaryDownload(recommendation(html)), id);
      assert.deepEqual(downloads(recommendation(html)), [id]);
      assert.deepEqual(downloads(section(html, 'su-other-files')).sort(),
        objects.map(({ id }) => id).filter((value) => value !== id).sort());
      assertFilesPreserved(html, objects, [id]);
    });
  }
});

test('stable Windows filenames are case-insensitive and versions sort numerically', async () => {
  const objects = [
    file('older', '98k-windows-x64-setup-v1.9.0.exe'),
    file('current', '98K-Windows-x64-Setup-v1.10.0.EXE'),
    file('beta', '98k-windows-x64-setup-v2.0.0-beta.exe'),
    file('rc', '98k-windows-x64-setup-v2.0.0-rc.1.exe'),
    file('build', '98k-windows-x64-setup-v2.0.0+build.exe'),
  ];
  const { html } = await viewShare('Vdfg', objects);
  assert.equal(primaryDownload(recommendation(html)), 'current');
  const other = section(html, 'su-other-files');
  assert.match(other, /旧版本 · Windows 安装程序/);
  assert.deepEqual(downloads(other).sort(), ['beta', 'build', 'older', 'rc']);
  assertFilesPreserved(html, objects, ['current']);
});

test('only the best file per Windows format is promoted at the newest version', async (t) => {
  const objects = [
    file('old-zip', '98k-windows-x64-setup-v1.9.0.zip'),
    file('exe', winInstaller),
    file('alias', winInstaller.toUpperCase(), { date: '2026-12-02T00:00:00Z' }),
    file('zip', '98k-windows-x64-setup-v1.10.0.zip'),
    file('rar', '98k-windows-x64-setup-v1.10.0.rar'),
    file('7z', '98k-windows-x64-setup-v1.10.0.7z'),
  ];
  for (const [name, files, expected] of [
    ['with exe', objects, ['exe', 'zip', '7z', 'rar']],
    ['without exe', objects.filter(({ id }) => !['exe', 'alias'].includes(id)), ['zip', '7z', 'rar']],
    ['zip only', [objects[3]], ['zip']],
  ]) {
    await t.test(name, async () => {
      const { html } = await viewShare('Vdfg', files);
      const featured = recommendation(html);
      assert.equal(primaryDownload(featured), expected[0]);
      assert.deepEqual(downloads(featured), expected);
      assert.match(featured, expected[0] === 'zip' ? /下载 Windows 版（\.zip）/ : /下载 Windows 版<\/span>/);
      assertFilesPreserved(html, files, expected);
    });
  }
});

test('Android promotes only other ABIs at the selected arm64 version', async () => {
  const objects = [
    file('arm64-old', 'mg-android-arm64-v8a-v1.9.0.apk'),
    file('arm64', 'mg-android-arm64-v8a-v1.10.0.apk'),
    file('arm32-newer', 'mg-android-armeabi-v7a-v2.0.0.apk'),
    file('arm32', 'mg-android-armeabi-v7a-v1.10.0.apk'),
    file('x86', 'mg-android-x86_64-v1.10.0.apk'),
  ];
  const { html } = await viewShare('RYI6', objects);
  const featured = recommendation(html);
  assert.equal(primaryDownload(featured), 'arm64');
  assert.deepEqual(downloads(featured), ['arm64', 'arm32', 'x86']);
  assert.match(featured, /老款手机<\/b><small>32 位/);
  assert.match(featured, /模拟器 \/ 平板<\/b><small>x86/);
  assert.match(featured, /<p class="su-rec-help">不确定选哪个？直接点上方按钮，绝大多数手机都能用。<\/p>/);
  assert.match(featured, /「禁止安装未知来源应用」/);
  assert.doesNotMatch(featured.replace(/aria-label="[^"]*"/g, ''), /armeabi-v7a/);
  assert.match(section(html, 'su-other-files'), /旧版本 · 安卓安装包/);
  assertFilesPreserved(html, objects, ['arm64', 'arm32', 'x86']);
});

test('a single arm64 Android package does not show ABI guidance', async () => {
  const { html } = await viewShare('rgTX', [file('arm64', '98k-android-arm64-v8a-v1.0.0.apk')]);
  const featured = recommendation(html);
  assert.equal(primaryDownload(featured), 'arm64');
  assert.doesNotMatch(featured, /su-rec-help|不确定选哪个/);
});

test('Android falls back to the highest available ABI', async () => {
  const arm32 = file('arm32', 'yzy-android-armeabi-v7a-v1.0.0.apk');
  const x86 = file('x86', 'yzy-android-x86_64-v2.0.0.apk');
  const both = await viewShare('oWc0', [x86, arm32]);
  const x86Only = await viewShare('oWc0', [x86]);
  const paired = await viewShare('oWc0', [file('x86-paired', 'yzy-android-x86_64-v1.0.0.apk'), arm32]);
  assert.equal(primaryDownload(recommendation(both.html)), 'arm32');
  assert.equal(primaryDownload(recommendation(x86Only.html)), 'x86');
  assert.match(recommendation(both.html), /适合 2017 年前后的老机型/);
  assert.match(recommendation(x86Only.html), /电脑上的安卓模拟器、少数 x86 平板/);
  assert.deepEqual(downloads(recommendation(paired.html)), ['arm32', 'x86-paired']);
  for (const view of [both, x86Only, paired]) {
    assert.doesNotMatch(recommendation(view.html), /su-rec-help|不确定选哪个/);
  }
  assertFilesPreserved(both.html, [x86, arm32], ['arm32']);
  assertFilesPreserved(x86Only.html, [x86], ['x86']);
});

test('compatible groups and other files are optional only with an official package', async () => {
  const objects = [
    file('clash', 'Clash.Verge_2.5.10_x64-setup.exe'),
    file('clash-rar', 'Clash.Verge_2.5.10_x64-setup.rar'),
    file('clash-config', 'Clash.Verge_2.5.10_x64-setup.yaml'),
    file('hiddify', 'Hiddify-Windows.exe'),
    file('mihomo', 'mihomo-windows.zip'),
    file('other', 'attachment.bin'),
  ];
  const official = file('official', winInstaller);
  const ready = await viewShare('Vdfg', [official, ...objects]);
  const pending = await viewShare('Vdfg', objects);
  for (const [name, fold] of [['su-compatibility', 'compat'], ['su-other-files', 'other']]) {
    const closed = section(ready.html, name);
    assert.doesNotMatch(closed.split('>')[0], /\bis-open\b/);
    assert.match(closed, new RegExp('data-fold="' + fold + '" aria-expanded="false"'));
    const open = section(pending.html, name);
    assert.match(open.split('>')[0], /\bis-open is-static\b/);
    assert.doesNotMatch(open, /data-fold|可选/);
  }
  assert.match(pending.html, /su-official-pending/);
  assert.equal(recommendation(pending.html), null);
  assert.match(section(ready.html, 'su-other-files'), /旧版本安装包和其他资料，一般用不到。/);
  const pendingOther = section(pending.html, 'su-other-files');
  assert.match(pendingOther, /其他辅助资料与子文件夹，一般用不到。/);
  assert.doesNotMatch(pendingOther, /旧版本安装包/);
  assert.deepEqual(downloads(section(ready.html, 'su-compatibility')), ['clash', 'clash-rar', 'hiddify', 'mihomo']);
  assertFilesPreserved(ready.html, [official, ...objects], ['official']);
  assertFilesPreserved(pending.html, objects);
});

test('official notes, third-party tutorials and case-only duplicates stay available', async () => {
  const objects = [
    file('official', winInstaller),
    file('clash', 'Clash.Verge_2.5.10_x64-setup.exe'),
    ...tutorials,
    file('brand-guide', '98K-使用说明.txt'),
    file('exclusive-guide', '专属客户端.md'),
  ];
  const { html } = await viewShare('Vdfg', objects);
  const featured = recommendation(html);
  const compatible = section(html, 'su-compatibility');
  assert.match(featured, /su-rec-notes[\s\S]*data-note="brand-guide"/);
  assert.match(featured, /data-note="exclusive-guide"/);
  assert.doesNotMatch(featured, /data-note="guide"/);
  assert.match(compatible, /title="推荐使用Clash!使用教程.txt"/);
  assert.match(compatible, /通用客户端使用教程/);
  assert.match(compatible, /适用于第三方客户端 · TXT · <span class="su-nowrap">309 B<\/span>/);
  assert.doesNotMatch(featured, /su-nowrap/);
  assert.match(compatible, /data-note="guide"/);
  assert.doesNotMatch(compatible, /data-note="copy"/);
  assert.match(compatible, /data-dl="copy"[^>]*>[\s\S]*?下载副本/);
  assertFilesPreserved(html, objects, ['official', 'copy']);
  const noOfficial = await viewShare('Vdfg', objects.slice(1));
  assertFilesPreserved(noOfficial.html, objects.slice(1));
  assert.match(section(noOfficial.html, 'su-other-files'), /data-note="brand-guide"/);
  const noCompat = await viewShare('Vdfg', [objects[0], ...tutorials]);
  assertFilesPreserved(noCompat.html, [objects[0], ...tutorials]);
  assert.match(section(noCompat.html, 'su-other-files'), /data-note="guide"/);
});

test('the root title stays normalized while loading or after a list error', async () => {
  const name = '98KWinodws端';
  for (const listError of [false, true]) {
    const { html, rendered, document } = await viewShare('Vdfg', [], { name, listError });
    for (const frame of rendered.slice(1)) {
      assert.match(frame, /<h1>98K Windows 客户端下载<\/h1>/);
      assert.match(frame, /su-dl-center" data-brand="98k" data-platform="windows"/);
      assert.match(frame, /su-platforms/);
      assert.doesNotMatch(frame, /Winodws/);
    }
    assert.doesNotMatch(rendered[1], /su-recommendation|su-official-pending/);
    assert.equal(document.title, '98K Windows 客户端下载 - 测试站点');
    assert.ok(document.body.classList.contains('su-dl-page'));
    assert.ok(document.documentElement.classList.contains('su-dl-page'));
    if (listError) {
      assert.match(html, /data-reload/);
      assert.doesNotMatch(html, /su-recommendation|su-official-pending/);
    }
  }
  const sub = await viewShare('Vdfg', [], { name, path: '/sub' });
  assert.match(sub.html, /全部文件<\/a>[\s\S]*aria-current="page">sub/);
  assert.doesNotMatch(sub.html, /su-dl-center/);
  assert.ok(!sub.document.body.classList.contains('su-dl-page'));
});

test('platform navigation preserves the current alias and uses the canonical paired link', async () => {
  assert.match((await viewShare('Vdfg', [])).html, /href="\/s\/rgTX"/);
  assert.match((await viewShare('RYI6', [])).html, /href="\/s\/vPiD"/);
  const { html } = await viewShare('XBhQ', [], { userAgent: ios });
  assert.match(html, /aria-current="page" href="\/s\/XBhQ"/);
  assert.match(html, /href="\/s\/RYI6"/);
  assert.match(html, /data-copy-link="\/s\/vPiD"/);
});

function deviceHint(html) {
  return html.match(/<div class="su-hint"[\s\S]*?<button[^>]*data-hint-dismiss[\s\S]*?<\/button>/)?.[0];
}

test('cross-device hints follow platform, device and canonical dismissal state', async () => {
  assert.match(deviceHint((await viewShare('Vdfg', [], { userAgent: android })).html), /href="\/s\/rgTX"/);
  assert.equal(deviceHint((await viewShare('Vdfg', [], { userAgent: windows })).html), undefined);
  assert.match(deviceHint((await viewShare('rgTX', [], { userAgent: windows })).html), /href="\/s\/Vdfg"/);
  assert.doesNotMatch(deviceHint((await viewShare('rgTX', [], { userAgent: ios })).html), /href=|data-copy-link/);
  const ipad = await viewShare('Vdfg', [], { userAgent: 'Macintosh', maxTouchPoints: 5 });
  assert.match(deviceHint(ipad.html), /data-copy-link="\/s\/Vdfg"/);
  const dismissed = await viewShare('XBhQ', [], { userAgent: android, storage: { 'su-hint-off:vPiD': '1' } });
  assert.equal(deviceHint(dismissed.html), undefined);
});

test('emulator UA annotates x86 without changing the main download', async () => {
  const objects = [
    file('arm64', '98k-android-arm64-v8a-v1.0.0.apk'),
    file('x86', '98k-android-x86_64-v1.0.0.apk'),
  ];
  const { html } = await viewShare('rgTX', objects, { userAgent: android + ' sdk_gphone64_x86_64' });
  const featured = recommendation(html);
  assert.equal(primaryDownload(featured), 'arm64');
  assert.match(featured, /data-dl="x86"[^>]*>[\s\S]*?可能适合你的设备/);
  assertFilesPreserved(html, objects, ['arm64', 'x86']);
});

test('ordinary, locked, failed, and single-file routes preserve the appropriate UI', async (t) => {
  const official = file('official', winInstaller);
  for (const [name, key, options] of [
    ['unconfigured key', 'unrelated', {}],
    ['wrong key case', 'vdfg', {}],
    ['subdirectory view', 'Vdfg', { path: '/nested' }],
    ['locked share', 'Vdfg', { locked: true }],
    ['failed listing', 'Vdfg', { listError: true }],
    ['single-file share', 'Vdfg', { isDir: false, name: 'sample.exe' }],
  ]) {
    await t.test(name, async () => {
      const { html, requests } = await viewShare(key, [official], options);
      assert.doesNotMatch(html, /su-fatal/);
      assert.equal(recommendation(html), null);
      if (!options.listError) assert.doesNotMatch(html, /su-dl-center|su-platforms|su-hint|data-brand/);
      if (options.locked) assert.match(html, /su-lock-form/);
      if (options.isDir === false) assert.match(html, /su-single/);
      if (options.locked || options.isDir === false) {
        assert.ok(!requests.some(([, url]) => url.includes('/share/list/')));
      } else if (options.listError) {
        assert.match(html, /data-reload/);
      } else {
        assert.match(html, /全部文件/);
        assertFilesPreserved(html, [official]);
      }
    });
  }
  const unmatched = [
    file('compatible', 'ClashMetaForAndroid-v2.11.2-meta-arm64-v8a.apk'),
    file('other-brand', 'mg-windows-x64-setup-v1.2.3.exe'),
    file('preview', '98k-windows-x64-setup-v1.2.3-rc.1.exe'),
    file('nested', winInstaller, { path: '/nested' }),
    { ...official, id: 'folder', type: 'dir' },
  ];
  const pending = await viewShare('Vdfg', unmatched, { userAgent: android + ' MicroMessenger/8.0' });
  assert.equal(recommendation(pending.html), null);
  assert.match(pending.html, /su-banner[\s\S]*<div class="su-hint"/);
  assertFilesPreserved(pending.html, unmatched);
});

test('filter opens only matching panels and clearing it restores default folds', async () => {
  const objects = [
    file('official', winInstaller),
    file('clash', 'Clash-setup.exe'),
    file('clash-zip', 'Clash-setup.zip'),
    ...tutorials,
    ...Array.from({ length: 10 }, (_, index) => file('other-' + index, 'other-' + index + '.bin')),
  ];
  const view = await viewShare('Vdfg', objects);
  assert.match(view.html, /class="su-filter"/);
  assert.match(recommendation(view.html), /su-enter/);
  assert.match(section(view.html, 'su-compatibility'), /su-enter su-d1/);
  assert.match(section(view.html, 'su-other-files'), /su-enter su-d2/);
  const result = view.filter('Clash-setup.exe');
  assert.match(section(result, 'su-compatibility').split('>')[0], /is-open/);
  assert.match(result, /data-fold="compat" aria-expanded="true"/);
  assert.match(result, /data-dl="clash"/);
  assert.doesNotMatch(result, /data-dl="clash-zip"|su-enter/);
  assert.equal(section(result, 'su-other-files'), null);
  assert.match(view.filter('不存在'), /su-empty/);
  const restored = view.filter('  ');
  assert.match(restored, /data-fold="compat" aria-expanded="false"/);
  assert.match(restored, /data-fold="other" aria-expanded="false"/);
  assert.doesNotMatch(restored, /su-enter/);
});
