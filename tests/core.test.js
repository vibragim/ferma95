// Автотесты расчётного ядра. Запуск: node tests/core.test.js
// Ядро берётся прямо из index.html (блок <script id="core">), поэтому тестируется ровно тот код, что в приложении.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert/strict');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const m = html.match(/<script id="core">([\s\S]*?)<\/script>/);
if (!m) throw new Error('Не найден блок <script id="core"> в index.html');
const ctx = { console };
vm.createContext(ctx);
vm.runInContext(m[1], ctx);
const C = ctx.FarmCore;

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { failed++; console.log('  ✗ ' + name + '\n    ' + e.message); }
}
const NB = ' ';
const lot = (o) => Object.assign({ id: 'L' + Math.random(), name: 'L', group: 'big', heads: 10, price: 100000, date: '2026-01-10', weight: null, note: '', sales: [], deaths: [], records: [] }, o);
// массивы из vm-контекста имеют другой прототип — сравниваем по значению
const deq = (a, b, msg) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b, msg);

console.log('Форматирование и ввод');
test('деньги с пробелами и знаком', () => {
  assert.equal(C.money(123456700), '1' + NB + '234' + NB + '567' + NB + '₽');
  assert.equal(C.money(-50), '−0,50' + NB + '₽');
  assert.equal(C.money(100, { sign: true }), '+1' + NB + '₽');
  assert.equal(C.money(0, { sign: true }), '0' + NB + '₽');
});
test('даты ДД.ММ.ГГГГ', () => assert.equal(C.dateRu('2026-03-05'), '05.03.2026'));
test('разбор суммы', () => {
  assert.equal(C.parseMoney('62 000'), 6200000);
  assert.equal(C.parseMoney('62000,5'), 6200050);
  assert.equal(C.parseMoney(' 1 000.25 ₽'), 100025);
  assert.equal(C.parseMoney(''), null);
  assert.ok(Number.isNaN(C.parseMoney('12,345')));
  assert.ok(Number.isNaN(C.parseMoney('-5')));
  assert.ok(Number.isNaN(C.parseMoney('abc')));
});
test('целые и дробные числа', () => {
  assert.equal(C.parseIntStrict('35'), 35);
  assert.ok(Number.isNaN(C.parseIntStrict('3.5')));
  assert.equal(C.parseNum('195,5'), 195.5);
});
test('проверка дат', () => {
  assert.ok(C.isISO('2024-02-29'));
  assert.ok(!C.isISO('2026-02-29'));
  assert.ok(!C.isISO('2026-13-01'));
  assert.ok(!C.isISO('05.03.2026'));
});
test('склонение', () => {
  assert.equal(C.headsTxt(1), '1' + NB + 'голова');
  assert.equal(C.headsTxt(3), '3' + NB + 'головы');
  assert.equal(C.headsTxt(11), '11' + NB + 'голов');
  assert.equal(C.headsTxt(21), '21' + NB + 'голова');
});

console.log('Поголовье на дату');
test('партия, купленная позже даты, не учитывается', () => {
  assert.equal(C.headsAt(lot({ date: '2026-05-01' }), '2026-04-30'), 0);
  assert.equal(C.headsAt(lot({ date: '2026-05-01' }), '2026-05-01'), 10);
});
test('продажи и падёж до даты уменьшают, в тот же день — нет', () => {
  const l = lot({ sales: [{ id: 's', date: '2026-03-01', heads: 4, price: 1 }], deaths: [{ id: 'd', date: '2026-02-01', heads: 1, reason: '' }] });
  assert.equal(C.headsAt(l, '2026-01-31'), 10);
  assert.equal(C.headsAt(l, '2026-02-01'), 10);
  assert.equal(C.headsAt(l, '2026-02-02'), 9);
  assert.equal(C.headsAt(l, '2026-03-01'), 9);
  assert.equal(C.headsAt(l, '2026-03-02'), 5);
});

console.log('Распределение общих расходов');
test('поровну на голову между партиями', () => {
  const a = lot({ id: 'a', heads: 30 }), b = lot({ id: 'b', heads: 10 });
  const r = C.allocate(400000, [a, b], '2026-02-01');
  assert.equal(r.H, 40);
  deq(r.parts.map(p => p.share), [300000, 100000]);
});
test('сумма долей всегда точно равна расходу (остатки)', () => {
  const ls = [lot({ id: 'a', heads: 7 }), lot({ id: 'b', heads: 11 }), lot({ id: 'c', heads: 13 })];
  for (const amt of [1, 2, 99, 100001, 12345679, 31]) {
    const r = C.allocate(amt, ls, '2026-02-01');
    assert.equal(r.parts.reduce((s, p) => s + p.share, 0), amt, 'сумма ' + amt);
    for (const p of r.parts) assert.ok(Math.abs(p.share - amt * p.heads / r.H) < 1, 'доля отличается больше чем на копейку');
  }
});
test('учитывает проданных до даты и купленных позже', () => {
  const a = lot({ id: 'a', heads: 20, date: '2026-01-01', sales: [{ id: 's', date: '2026-03-01', heads: 15, price: 1 }] });
  const b = lot({ id: 'b', heads: 15, date: '2026-04-01' });
  deq(C.allocate(100000, [a, b], '2026-02-01').parts.map(p => [p.id, p.share]), [['a', 100000]]);
  const r = C.allocate(100000, [a, b], '2026-04-15');
  assert.equal(r.H, 20);
  deq(r.parts.map(p => [p.id, p.heads, p.share]), [['a', 5, 25000], ['b', 15, 75000]]);
});
test('нет голов на дату — расход не распределён', () => {
  const r = C.allocate(5000, [lot({ date: '2026-06-01' })], '2026-01-01');
  assert.equal(r.H, 0);
  assert.equal(r.parts.length, 0);
});

console.log('Итоги партий и фермы');
test('итог партии = выручка − покупка − расходы партии − доля общих', () => {
  const s = { lots: [lot({ id: 'a', heads: 10, price: 6000000, date: '2026-01-10',
    sales: [{ id: 's1', date: '2026-10-01', heads: 4, price: 17000000 }],
    deaths: [{ id: 'd1', date: '2026-02-01', heads: 1, reason: 'x' }],
    records: [{ id: 'r1', date: '2026-01-11', type: 'vac', cost: 300000, weight: null, note: '' }] })],
  entries: [{ id: 'e1', kind: 'exp', date: '2026-03-01', cat: 'Корм', amount: 900000, note: '' },
    { id: 'e2', kind: 'inc', date: '2026-03-01', cat: 'Субсидии', amount: 50000, note: '' },
    { id: 'e3', kind: 'exp', date: '2025-12-01', cat: 'Прочее', amount: 7000, note: '' }] };
  const c = C.compute(s);
  const L = c.lots.get('a');
  assert.equal(L.remaining, 5);
  assert.equal(L.revenue, 68000000);
  assert.equal(L.purchase, 60000000);
  assert.equal(L.lotExp, 300000);
  assert.equal(L.share, 900000);
  assert.equal(L.result, 68000000 - 60000000 - 300000 - 900000);
  assert.equal(L.perHead, Math.round(L.result / 10));
  assert.equal(L.complete, false);
  assert.equal(L.deathLoss, 6000000);
  assert.equal(c.unallocated, 7000);
  // общий итог фермы = итоги партий + прочие приходы − нераспределённое
  assert.equal(c.herd.total, c.herd.lotsResult + 50000 - 7000);
  assert.equal(c.herd.heads, 5);
  assert.equal(c.herd.dead, 1);
});
test('партия закрыта, когда осталось 0', () => {
  const s = { lots: [lot({ id: 'a', heads: 3, sales: [{ id: 's', date: '2026-05-01', heads: 2, price: 1 }], deaths: [{ id: 'd', date: '2026-03-01', heads: 1, reason: '' }] })], entries: [] };
  const L = C.compute(s).lots.get('a');
  assert.equal(L.remaining, 0);
  assert.equal(L.complete, true);
});
test('журнал подтягивает покупку, продажи и платные записи без дублей', () => {
  const s = { lots: [lot({ id: 'a', records: [
    { id: 'r1', date: '2026-02-01', type: 'feed', cost: 1000, weight: null, note: '' },
    { id: 'r2', date: '2026-02-02', type: 'weigh', cost: 0, weight: 300, note: '' }],
    sales: [{ id: 's1', date: '2026-09-01', heads: 2, price: 100 }] })], entries: [] };
  const j = C.buildJournal(s);
  deq(j.map(x => x.src).sort(), ['buy', 'rec', 'sale']);
  assert.equal(j.find(x => x.src === 'rec').cat, 'Корм');
  const ids = new Set(j.map(x => x.id));
  assert.equal(ids.size, j.length);
});
test('статьи и проценты', () => {
  const t = C.totals([
    { kind: 'exp', cat: 'Корм', amount: 300 }, { kind: 'exp', cat: 'Налоги', amount: 100 }, { kind: 'inc', cat: 'Субсидии', amount: 50 }]);
  assert.equal(t.exp, 400); assert.equal(t.inc, 50); assert.equal(t.net, -350);
  assert.equal(t.expByCat[0].cat, 'Корм');
  assert.equal(C.pct(300, 400), '75' + NB + '%');
});
test('пример: суммы сходятся, всё распределено, учёт непротиворечив', () => {
  const s = C.normalize(C.sampleState('2026-12-13'));
  const c = C.compute(s);
  assert.equal(s.lots.length, 2);
  assert.ok(s.lots[0].sales.length >= 1 && s.lots[0].deaths.length >= 1);
  const genExp = s.entries.filter(e => e.kind === 'exp').reduce((a, e) => a + e.amount, 0);
  const shares = [...c.lots.values()].reduce((a, l) => a + l.share, 0);
  assert.equal(shares + c.unallocated, genExp);
  assert.equal(c.unallocated, 0);
  const all = C.totals(c.journal);
  assert.equal(all.net, c.herd.total);
  assert.equal(c.herd.heads, 7 + 27);
});

test('пример: два рабочих, зарплаты 30 000 и 50 000 ₽ каждый месяц', () => {
  const s = C.sampleState('2026-12-13');
  const pay = s.entries.filter(e => e.cat === 'Работники');
  assert.equal(pay.filter(e => e.amount === 3000000).length, 9);
  assert.equal(pay.filter(e => e.amount === 5000000).length, 9);
  assert.equal(pay.length, 18);
});
test('итоги в целых рублях', () => {
  assert.equal(C.money(261654674, { whole: true }), '2' + NB + '616' + NB + '547' + NB + '₽');
  assert.equal(C.money(-40, { whole: true, sign: true }), '0' + NB + '₽');
});

console.log('Проверка данных из резерва');
test('принимает конверт резерва и голые данные', () => {
  const d = C.sampleState('2026-12-13');
  assert.equal(C.normalize({ app: 'ferma95', format: 1, data: d }).lots.length, 2);
  assert.equal(C.normalize(JSON.parse(JSON.stringify(d))).entries.length, d.entries.length);
});
test('отклоняет мусор и противоречия', () => {
  assert.throws(() => C.normalize(null));
  assert.throws(() => C.normalize({ lots: 'x', entries: [] }));
  assert.throws(() => C.normalize({ lots: [{ name: 'a', heads: 2, price: 1, date: '2026-01-01', sales: [{ date: '2026-02-01', heads: 3, price: 1 }] }], entries: [] }), /больше, чем куплено/);
  assert.throws(() => C.normalize({ lots: [{ heads: 1.5, price: 1, date: '2026-01-01' }], entries: [] }));
  assert.throws(() => C.normalize({ lots: [], entries: [{ kind: 'exp', date: '01.01.2026', amount: 5 }] }));
});
test('границы формы и загрузки совпадают: максимальные значения из формы проходят normalize', () => {
  const L = C.LIMITS;
  const maxMoney = C.parseMoney('999 999 999,99');
  assert.equal(maxMoney, L.money);
  assert.ok(Number.isNaN(C.parseMoney('1 000 000 000')), 'больше 9 цифр рублей форма не примет');
  const longNote = 'я'.repeat(L.note);
  const n = C.normalize({ lots: [{ name: 'н'.repeat(L.name), heads: L.heads, price: maxMoney, date: '2026-01-01', weight: L.weightForm, note: longNote,
    sales: [{ date: '2026-02-01', heads: L.heads, price: maxMoney }], deaths: [],
    records: [{ date: '2026-01-02', type: 'weigh', cost: maxMoney, weight: L.weightForm, note: longNote }] }],
    entries: [{ kind: 'exp', date: '2026-01-03', cat: 'Корм', amount: maxMoney, note: longNote }] });
  assert.equal(n.lots[0].records[0].note.length, L.note, 'заметка не обрезается');
  assert.equal(n.entries[0].note.length, L.note);
  assert.ok(Number.isSafeInteger(n.lots[0].heads * n.lots[0].price), 'сумма покупки без потери точности');
  assert.throws(() => C.normalize({ lots: [{ heads: L.heads + 1, price: 1, date: '2026-01-01' }], entries: [] }));
});
test('расход в день покупки делится на купленных в этот день', () => {
  const a = lot({ id: 'a', heads: 5, date: '2026-04-01' });
  deq(C.allocate(1000, [a], '2026-04-01').parts.map(p => p.share), [1000]);
});
test('неизвестная статья становится «Прочее», дубли id переименовываются', () => {
  const n = C.normalize({ lots: [], entries: [{ id: 'x', kind: 'exp', date: '2026-01-01', cat: 'Хакер', amount: 5 }, { id: 'x', kind: 'inc', date: '2026-01-01', cat: 'Субсидии', amount: 5 }] });
  assert.equal(n.entries[0].cat, 'Прочее');
  assert.notEqual(n.entries[0].id, n.entries[1].id);
});

console.log('Файлы приложения для телефона (PWA)');
const ROOT = path.join(__dirname, '..');
const pngSize = f => { const b = fs.readFileSync(f); return b.readUInt32BE(16) + 'x' + b.readUInt32BE(20); };
test('манифест читается, значки на месте и нужного размера', () => {
  const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
  assert.equal(m.display, 'standalone');
  assert.equal(m.start_url, './');
  const sizes = m.icons.map(i => i.sizes);
  assert.ok(sizes.includes('192x192') && sizes.includes('512x512'), 'нужны значки 192 и 512');
  assert.ok(m.icons.some(i => i.purpose === 'maskable'), 'нужен maskable-значок для Android');
  for (const i of m.icons) assert.equal(pngSize(path.join(ROOT, i.src)), i.sizes, i.src);
  assert.equal(pngSize(path.join(ROOT, 'icons/apple-touch-icon.png')), '180x180');
});
test('офлайн-служба кэширует только существующие файлы, версия совпадает с приложением', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const assets = JSON.parse(sw.match(/const ASSETS = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"'));
  for (const a of assets) if (a !== './') assert.ok(fs.existsSync(path.join(ROOT, a)), 'нет файла ' + a);
  const swVer = sw.match(/const VERSION = '([^']+)'/)[1];
  const appVer = html.match(/const APP_VERSION = '([^']+)'/)[1];
  assert.equal(swVer, appVer, 'поднимите VERSION в sw.js вместе с APP_VERSION в index.html');
  assert.ok(html.includes('<link rel="manifest" href="manifest.webmanifest">'));
});

console.log(`\nИтого: ${passed} пройдено, ${failed} провалено`);
process.exit(failed ? 1 : 0);
