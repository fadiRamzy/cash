// Credit report quality checker. No dependencies:
//   node --test .github/tests/quality-checker.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const Checker = require('../../quality/checker.js');

const today = new Date(2026, 11, 30);
const run = (t) => Checker.analyze(t, { today }).findings;
const rules = (t) => run(t).map((f) => f.rule);
const has = (t, rule) => assert.ok(rules(t).includes(rule), rule + ' expected, got ' + rules(t));
const hasNot = (t, rule) => assert.ok(!rules(t).includes(rule), rule + ' not expected');

const GOOD = [
  'اسم العميل : محمد احمد علي', 'تاريخ الزيارة : 20/12/2026', 'الفرع : بني سويف', 'القائم بالزيارة : سامي محمود',
  'النشاط الأساسي : تجارة مواد غذائية', 'الحالة : عميل جديد',
  'اسماء الضمان :', '1. خالد احمد علي - اخ العميل',
  'السجل الائتماني للعميل :', 'الشركة : بنك مصر', 'تاريخ المنح : 01/03/2025', 'مبلغ القرض : 150,000 / 24', 'قسط شهرى : 7,000',
  'الضامن الأول :', 'السجل الائتماني للضامن الأول :', 'لا يوجد سجل ائتماني',
  'التزامات العميل الشهرية :', 'العميل : 7,000 جنيها', 'اجمالي الالتزامات الشهرية : 7,000',
  'نتيجة الفحص ( صلة القرابة ) :', 'لا توجد صلة قرابة',
  'تفاصيل النشاط :', 'عنوان النشاط : اهناسيا شارع السوق', 'تم زيارة المحل ويعمل منذ 5 سنوات، المكان ايجار والمخزون متنوع وحركة الزبائن جيدة.',
  'اجمالي الدخل : 60,000', 'المصروفات : 20,000', 'صافي الدخل : 40,000', 'بالسؤال من الجيران السمعة طيبة.',
  'المطلوب :', 'سجل تجاري وعقد الايجار',
  'التقييم النهائي :', 'تقييم العميل : 100,000 / 24 شهر قسط شهري 6,000',
].join('\n');

test('a complete report has no critical or important findings', () => {
  assert.deepStrictEqual(run(GOOD).filter((f) => f.severity !== 'optional'), []);
});

test('missing information is critical and names a section', () => {
  const found = run('تم زيارة العميل.').filter((f) => f.severity === 'critical').map((f) => f.rule);
  for (const r of ['client-name', 'visit-date', 'officer', 'activity', 'no-credit-history', 'no-obligations', 'no-income', 'no-final']) {
    assert.ok(found.includes(r), r);
  }
  for (const f of run('تم زيارة العميل.')) assert.ok(f.section && f.title && f.explanation);
  has(GOOD.replace('اسم العميل : محمد احمد علي', 'اسم العميل :'), 'client-name');
});

test('obligation totals, including Arabic digits and partner obligations', () => {
  has(GOOD.replace('اجمالي الالتزامات الشهرية : 7,000', 'اجمالي الالتزامات الشهرية : 6,000'), 'obligation-total');
  has(GOOD.replace('العميل : 7,000 جنيها', 'العميل : ٧٬٠٠٠ جنيها\nالنشاط في حالة وجود شركاء : 11,000'), 'obligation-total');
  hasNot(GOOD.replace('العميل : 7,000 جنيها', 'العميل : ٧٬٠٠٠ جنيها'), 'obligation-total');
  has(GOOD.replace('العميل : 7,000 جنيها', 'العميل : 1,000 جنيها'), 'obligation-records');
});

test('instalment plans, itemised totals, net income and capacity', () => {
  has(GOOD.replace('قسط شهرى : 7,000', 'قسط شهرى : 700'), 'plan-short');
  has(GOOD.replace('150,000 / 24', '150,000 / 60').replace('قسط شهرى : 7,000', 'قسط شهرى : 70,000'), 'plan-high');
  has(GOOD + '\nايجار : 2,000\nمرتبات : 3,000\nاجمالي : 9,000', 'sum-total');
  has(GOOD.replace('صافي الدخل : 40,000', 'صافي الدخل : 45,000'), 'net-math');
  has(GOOD.replace('قسط شهري 6,000', 'قسط شهري 35,000'), 'capacity');
  has(GOOD + '\nالمبيعات اليومية : 1,000\nالمبيعات الشهرية : 90,000', 'daily-monthly');
});

test('guarantors and their credit records', () => {
  has(GOOD.replace('1. خالد احمد علي - اخ العميل', '1. خالد احمد علي - اخ العميل\n2. محمود سيد حسن - صديق'), 'guarantor-credit-count');
  has(GOOD.replace('لا يوجد سجل ائتماني\n', '\n'), 'credit-empty-g1');
  has(GOOD.replace(' - اخ العميل', ''), 'guarantor-relation');
});

test('delays, contradictions, dates, language', () => {
  const late = GOOD.replace('قسط شهرى : 7,000', 'قسط شهرى : 7,000\nأيام التأخير : 45');
  has(late, 'delay');
  has(late + '\nالعميل منتظم في السداد', 'delay-contradiction');
  has(GOOD.replace('20/12/2026', '31/02/2026'), 'visit-date-invalid');
  has(GOOD.replace('20/12/2026', '20/12/2027'), 'visit-date-future');
  has(GOOD + '\nالمحل في في السوق', 'dup-word');
  has(GOOD + '\nلاكن الحركة ضعيفة', 'typo');
});

test('different structures are accepted and ids survive edits elsewhere', () => {
  hasNot('العميل/ محمد احمد علي\nفرع ببا\nتمت زيارة العميل يوم 3/12/2026', 'client-name');
  const a = run(GOOD + '\nالمحل في في السوق').find((f) => f.rule === 'dup-word');
  const b = run('سطر جديد\n' + GOOD + '\nالمحل في في السوق').find((f) => f.rule === 'dup-word');
  assert.strictEqual(a.id, b.id);
});

test('hostile and large input finishes quickly; no network or storage in the feature', () => {
  const t = Date.now();
  run(('1,'.repeat(5000) + ' ( قسط ' + ' '.repeat(5000) + '.'.repeat(5000) + '\n').repeat(10) + GOOD.repeat(20));
  assert.ok(Date.now() - t < 5000, 'took ' + (Date.now() - t));
  for (const f of ['checker.js', 'app.js']) {
    const src = fs.readFileSync(path.join(__dirname, '../../quality', f), 'utf8');
    assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|sendBeacon|localStorage|sessionStorage|indexedDB|innerHTML)\b/.test(src), f);
  }
});
