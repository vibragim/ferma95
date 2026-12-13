#!/usr/bin/env node
// Выпуск обновления одной командой.
//
//   node tools/release.js patch            1.2.0 → 1.2.1 (исправления)
//   node tools/release.js minor            1.2.0 → 1.3.0 (новые возможности)
//   node tools/release.js 1.4.0            точная версия
//
// Опции:
//   -m "текст"     описание выпуска (попадёт в коммит; можно несколько -m — каждый с новой строки)
//   --dry-run      только показать, что будет сделано, ничего не менять
//   --no-push      поднять версию, проверить и закоммитить, но не отправлять на GitHub
//
// Что делает по шагам:
//   1. проверяет, что ветка main и на GitHub нет изменений новее ваших;
//   2. поднимает APP_VERSION в index.html и VERSION в sw.js (без этого телефоны не увидят обновление);
//   3. запускает тесты — при ошибке всё возвращает назад и останавливается;
//   4. коммитит только файлы сайта (index.html, sw.js, manifest.webmanifest, icons/);
//   5. отправляет на GitHub и ждёт, пока GitHub Pages начнёт отдавать новую версию.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const INDEX = path.join(ROOT, 'index.html');
const SW = path.join(ROOT, 'sw.js');
const SITE_FILES = ['index.html', 'sw.js', 'manifest.webmanifest', 'icons'];
const APP_RE = /const APP_VERSION = '([^']+)'/;
const SW_RE = /const VERSION = '([^']+)'/;
const WAIT_MS = 5 * 60 * 1000;

function fail(msg) { console.error('\n✗ ' + msg); process.exit(1); }
function step(msg) { console.log('\n→ ' + msg); }
function git(...args) { return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim(); }

// ---------- аргументы ----------
const args = process.argv.slice(2);
const opts = { dry: false, push: true, messages: [], target: null };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--dry-run') opts.dry = true;
  else if (a === '--no-push') opts.push = false;
  else if (a === '-m' || a === '--message') { if (args[i + 1] == null) fail('После -m нужен текст'); opts.messages.push(args[++i]); }
  else if (a === '-h' || a === '--help') { console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(1, 20).map(s => s.replace(/^\/\/ ?/, '')).join('\n')); process.exit(0); }
  else if (!opts.target) opts.target = a;
  else fail('Непонятный аргумент: ' + a);
}
if (!opts.target) fail('Укажите версию: patch, minor, major или точную, например 1.3.0. Справка: node tools/release.js --help');

// ---------- версии ----------
const parse = v => { const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v); return m ? m.slice(1).map(Number) : null; };
const cmp = (a, b) => { for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; };

const html = fs.readFileSync(INDEX, 'utf8');
const sw = fs.readFileSync(SW, 'utf8');
const appM = html.match(APP_RE), swM = sw.match(SW_RE);
if (!appM) fail('Не нашёл APP_VERSION в index.html');
if (!swM) fail('Не нашёл VERSION в sw.js');
if (appM[1] !== swM[1]) fail(`Версии уже расходятся: index.html ${appM[1]}, sw.js ${swM[1]}. Исправьте вручную и повторите.`);
const cur = parse(appM[1]);
if (!cur) fail('Текущая версия не в формате X.Y.Z: ' + appM[1]);

let next;
if (opts.target === 'patch') next = [cur[0], cur[1], cur[2] + 1];
else if (opts.target === 'minor') next = [cur[0], cur[1] + 1, 0];
else if (opts.target === 'major') next = [cur[0] + 1, 0, 0];
else if (parse(opts.target)) next = parse(opts.target);
else fail('Версия должна быть patch, minor, major или X.Y.Z, а не «' + opts.target + '»');
if (cmp(next, cur) <= 0) fail(`Новая версия ${next.join('.')} должна быть больше текущей ${cur.join('.')}`);
const from = cur.join('.'), to = next.join('.');

// ---------- проверки git ----------
step('Проверяю git');
let branch;
try { branch = git('rev-parse', '--abbrev-ref', 'HEAD'); } catch (e) { fail('Папка не связана с git. Сначала подключите репозиторий.'); }
if (branch !== 'main') fail('Выпуск делается из ветки main, сейчас: ' + branch);
const remote = git('remote', 'get-url', 'origin');
const rm = /github\.com[/:]([^/]+)\/([^/.]+)(\.git)?$/.exec(remote);
if (!rm) fail('origin не похож на репозиторий GitHub: ' + remote);
const siteUrl = `https://${rm[1].toLowerCase()}.github.io/${rm[2]}/`;
if (opts.push) {
  try { git('fetch', '-q', 'origin', 'main'); } catch (e) { fail('Не удалось связаться с GitHub (git fetch). Проверьте интернет.'); }
  const behind = Number(git('rev-list', '--count', 'HEAD..origin/main'));
  if (behind > 0) fail(`На GitHub есть ${behind} новых коммитов, которых нет здесь. Сначала заберите их: git pull --ff-only`);
}
// изменения вне файлов сайта не трогаем, но сообщаем о них
const dirtyOther = git('status', '--porcelain').split('\n').filter(Boolean)
  .filter(l => !SITE_FILES.some(f => l.slice(3).replace(/"/g, '').startsWith(f)));
if (dirtyOther.length) console.log('  Не войдут в выпуск (это не файлы сайта):\n' + dirtyOther.map(l => '    ' + l).join('\n'));

console.log(`  Версия: ${from} → ${to}`);
console.log(`  Сайт:   ${siteUrl}`);
console.log(`  Файлы:  ${SITE_FILES.join(', ')}`);
if (opts.dry) { console.log('\n(--dry-run) Ничего не изменено.'); process.exit(0); }

// ---------- поднять версию ----------
step('Поднимаю версию в index.html и sw.js');
fs.writeFileSync(INDEX, html.replace(APP_RE, `const APP_VERSION = '${to}'`));
fs.writeFileSync(SW, sw.replace(SW_RE, `const VERSION = '${to}'`));
const rollback = () => { fs.writeFileSync(INDEX, html); fs.writeFileSync(SW, sw); };

// ---------- тесты ----------
step('Запускаю тесты');
const t = spawnSync(process.execPath, [path.join(ROOT, 'tests', 'core.test.js')], { cwd: ROOT, encoding: 'utf8' });
const lastLine = (t.stdout || '').trim().split('\n').pop();
if (t.status !== 0) {
  rollback();
  console.log(t.stdout); console.error(t.stderr);
  fail('Тесты не прошли — версия возвращена на ' + from + ', ничего не отправлено.');
}
console.log('  ' + lastLine);

// ---------- коммит ----------
step('Создаю коммит');
try {
  git('add', '--', ...SITE_FILES.filter(f => fs.existsSync(path.join(ROOT, f))));
  const msg = ['Версия ' + to + (opts.messages.length ? ': ' + opts.messages[0] : ''), ...(opts.messages.length > 1 ? ['', ...opts.messages.slice(1)] : [])].join('\n');
  execFileSync('git', ['commit', '-q', '-F', '-'], { cwd: ROOT, input: msg, encoding: 'utf8' });
} catch (e) {
  rollback();
  try { git('reset', '-q', '--', ...SITE_FILES); } catch (_) { /* ничего */ }
  fail('Не удалось создать коммит: ' + (e.stderr || e.message));
}
console.log('  ' + git('log', '--oneline', '-1'));

if (!opts.push) { console.log(`\n✓ Версия ${to} закоммичена. На GitHub не отправлено (--no-push). Отправить: git push origin main`); process.exit(0); }

// ---------- отправка и ожидание сайта ----------
step('Отправляю на GitHub');
const p = spawnSync('git', ['push', 'origin', 'main'], { cwd: ROOT, encoding: 'utf8' });
if (p.status !== 0) fail('git push не прошёл. Коммит остался здесь, отправьте позже: git push origin main\n' + p.stderr);

step('Жду, пока GitHub Pages опубликует ' + to + ' (обычно 1–2 минуты)');
(async () => {
  const start = Date.now();
  let seen = '';
  while (Date.now() - start < WAIT_MS) {
    try {
      const r = await fetch(siteUrl + 'sw.js?t=' + Date.now(), { cache: 'no-store' });
      const m = (await r.text()).match(SW_RE);
      seen = m ? m[1] : 'нет версии';
      if (seen === to) {
        console.log(`\n✓ Готово: ${siteUrl} отдаёт версию ${to} (${Math.round((Date.now() - start) / 1000)} с).`);
        console.log('  На телефонах при следующем запуске с интернетом появится «Обновить».');
        return;
      }
    } catch (e) { seen = 'нет связи'; }
    process.stdout.write('.');
    await new Promise(r => setTimeout(r, 10000));
  }
  console.log(`\n! Отправлено, но за 5 минут сайт не обновился (сейчас: ${seen}). Проверьте вкладку Actions на GitHub.`);
  process.exitCode = 2;
})();
