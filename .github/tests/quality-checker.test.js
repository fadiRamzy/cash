// Report quality checker (فحص جودة التقرير). No dependencies:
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
  has(GOOD + '\nالمحل في في السوق', 'spelling');
  has(GOOD + '\nلاكن الحركة ضعيفة', 'spelling');
});

test('different structures are accepted and ids survive edits elsewhere', () => {
  hasNot('العميل/ محمد احمد علي\nفرع ببا\nتمت زيارة العميل يوم 3/12/2026', 'client-name');
  const a = run(GOOD + '\nالمحل في في السوق').find((f) => f.rule === 'spelling');
  const b = run('سطر جديد\n' + GOOD + '\nالمحل في في السوق').find((f) => f.rule === 'spelling');
  assert.strictEqual(a.id, b.id);
});

test('duplicate detection flags duplicated information, not repeated names, labels or prose', () => {
  const rec = 'الشركة : بنك مصر\nتاريخ المنح : 01/03/2025\nمبلغ القرض : 150,000 / 24\nقسط شهرى : 7,000';
  const dup = run(GOOD.replace(rec, rec + '\n' + rec)).find((f) => f.rule === 'duplicate-record');
  assert.ok(dup, 'duplicate-record expected');
  assert.ok(dup.title.includes('احتمال تكرار'));
  assert.ok(dup.explanation.includes('150,000') && dup.explanation.includes('7,000'), 'both entries shown');
  // Same bank with a different amount/installment/date is a separate facility, not a duplicate.
  hasNot(GOOD.replace(rec, rec + '\nالشركة : بنك مصر\nتاريخ المنح : 02/04/2026\nمبلغ القرض : 80,000 / 12\nقسط شهرى : 7,200'), 'duplicate-record');
  hasNot(GOOD.replace(rec, rec + '\nالشركة : بنك مصر\nتاريخ المنح : 02/04/2026\nمبلغ القرض : 150,000 / 24\nقسط شهرى : 7,000'), 'duplicate-record');
  // Same bank and amount but a different installment is not flagged either.
  hasNot(GOOD.replace(rec, rec + '\nالشركة : بنك مصر\nتاريخ المنح : 01/03/2025\nمبلغ القرض : 150,000 / 36\nقسط شهرى : 5,000'), 'duplicate-record');
  // The same record mentioned under the guarantor is a reference to another person's file.
  hasNot(GOOD.replace('السجل الائتماني للضامن الأول :\nلا يوجد سجل ائتماني', 'السجل الائتماني للضامن الأول :\n' + rec), 'duplicate-record');
  // Itemised money entries: matching label + amount + detail in one section.
  const entry = run(GOOD.replace('المصروفات : 20,000', 'المصروفات : 20,000\nايجار المحل : 2,000\nايجار المحل : 2,000')).find((f) => f.rule === 'duplicate-entry');
  assert.ok(entry && entry.title.includes('احتمال تكرار'));
  assert.ok(entry.explanation.includes('ايجار المحل : 2,000'));
  hasNot(GOOD.replace('المصروفات : 20,000', 'المصروفات : 20,000\nايجار المحل : 2,000\nايجار المحل : 3,000'), 'duplicate-entry');
  hasNot(GOOD.replace('المصروفات : 20,000', 'المصروفات : 20,000\nايجار : 2,000 المحل\nايجار : 2,000 السكن'), 'duplicate-entry');
  // Repeated prose sentences and headings are not duplicate information.
  const prose = 'السمعة في السوق المحلي طيبة جداً بين العملاء والتجار والجيران هنا';
  hasNot(GOOD + '\n' + prose + '\n' + prose + '\nتفاصيل النشاط :\nتفاصيل النشاط :', 'dup-line');
  hasNot(GOOD + '\n' + prose + '\n' + prose + '\nتفاصيل النشاط :\nتفاصيل النشاط :', 'duplicate-entry');
  // A guarantor named again in his own credit block is a legitimate reference;
  // the same name twice inside the guarantors list itself is a probable duplicate.
  hasNot(GOOD.replace('السجل الائتماني للضامن الأول :', 'السجل الائتماني للضامن الأول :\n1. خالد احمد علي - اخ العميل'), 'guarantor-duplicate');
  const gDup = run(GOOD.replace('1. خالد احمد علي - اخ العميل', '1. خالد احمد علي - اخ العميل\n2. خالد احمد علي - اخ العميل')).find((f) => f.rule === 'guarantor-duplicate');
  assert.ok(gDup && gDup.title.includes('احتمال تكرار'));
});

test('family relationships are presented in the standard format without inventing details', () => {
  const rel = [
    'نتيجة الفحص ( صلة القرابة ) :',
    'تبين بالفحص ان يوجد صلة قرابة لدي العميل وهي كالاتي:',
    '1. شقيق العميل ويدعى / اسامه محمد عبدالمولى - وهو ضامن لدينا في تمويل فعال باسم / محمد ناصر محمد على - نشاط / مشغل ملابس - مبلغ / 49,000 - كود العميل / 336683',
    '2. ابن العميل ويدعى / عمر محمد علي',
  ].join('\n');
  const out = Checker.analyze(rel, { today });
  assert.strictEqual(out.relationships.length, 2);
  const [first, second] = out.relationships;
  assert.strictEqual(first.relation, 'شقيق العميل');
  assert.strictEqual(first.name, 'اسامه محمد عبدالمولى');
  assert.strictEqual(first.role, 'ضامن');
  assert.strictEqual(first.financedCustomerName, 'محمد ناصر محمد على');
  assert.strictEqual(first.activity, 'مشغل ملابس');
  assert.strictEqual(first.amount, 49000);
  assert.strictEqual(first.customerCode, '336683');
  // Missing details stay missing and are labelled as such; the relative's role is not guessed.
  assert.strictEqual(second.role, null);
  assert.strictEqual(second.activity, null);
  assert.strictEqual(second.amount, null);
  assert.ok(second.text.includes('غير مذكور'));
  assert.strictEqual(out.relationshipsText,
    'تبين بالفحص ان يوجد صلة قرابة لدي العميل وهي كالاتي:\n\n' +
    '1. شقيق العميل ويدعى / اسامه محمد عبدالمولى - وهو ضامن لدينا في تمويل فعال باسم / محمد ناصر محمد على - نشاط / مشغل ملابس - مبلغ / 49,000 - كود العميل / 336683\n' +
    '2. ابن العميل ويدعى / عمر محمد علي - دوره غير مذكور في التقرير - بيانات أي تمويل مرتبط به غير مذكورة في التقرير');
  assert.ok(out.findings.some((f) => f.rule === 'relationship-format'));
  // No relationship stated: no entries and no invented standard text.
  const none = Checker.analyze(GOOD, { today });
  assert.deepStrictEqual(none.relationships, []);
  assert.strictEqual(none.relationshipsText, '');
  // A relative who is also listed as this report's guarantor gets the guarantor role.
  const matched = Checker.analyze([
    'اسماء الضمان :', '1. اسامه محمد عبدالمولى - اخ العميل',
    'نتيجة الفحص ( صلة القرابة ) :', 'شقيق العميل ويدعى / اسامه محمد عبدالمولى',
  ].join('\n'), { today });
  assert.strictEqual(matched.relationships[0].role, 'ضامن');
});

test('feature is renamed and the report page check button sits beside the copy button', () => {
  const main = fs.readFileSync(path.join(__dirname, '../../index.html'), 'utf8');
  const page = fs.readFileSync(path.join(__dirname, '../../quality/index.html'), 'utf8');
  const engine = fs.readFileSync(path.join(__dirname, '../../quality/checker.js'), 'utf8');
  const oldName = 'فاحص جودة ' + 'التقرير'; // built indirectly so this file stays free of the old name too
  for (const src of [main, page, engine]) {
    assert.ok(!src.includes(oldName), 'old feature name must be gone');
  }
  assert.ok(page.includes('<title>فحص جودة التقرير</title>'));
  assert.ok(page.includes('<h1>فحص جودة التقرير</h1>'));
  assert.ok(main.includes('>فحص جودة التقرير</a>'));
  assert.ok(main.includes('<script src="quality/checker.js"></script>'));
  const copyAt = main.indexOf('نسخ التقرير كاملاً');
  const checkAt = main.indexOf('فحص التقرير</button>');
  const editAt = main.indexOf('تعديل البيانات');
  assert.ok(copyAt > -1 && checkAt > copyAt && editAt > checkAt, 'check button must follow the copy button');
  assert.ok(main.includes('id="reportQualityResults"'));
  const fn = main.slice(main.indexOf('// فحص جودة التقرير الحالي'), main.indexOf('function copyReport'));
  assert.ok(fn.includes('buildPlainText()') && fn.includes('ReportChecker.analyze'));
  assert.ok(!fn.includes('copyReport(') && !fn.includes('resetFormData'), 'checking must not copy or reset the report');
});

test('credit-policy checks: document review for large financing and seasonal details', () => {
  const fin = (amt, extra) => ['الحالة : عميل جديد', 'التقييم النهائي :', 'تقييم العميل : ' + amt + ' / 24 شهر قسط شهري 6,000', extra || ''].filter(Boolean).join('\n');
  hasNot(fin('200,000'), 'doc-review-large-financing');
  has(fin('200,001'), 'doc-review-large-financing');
  has(fin('292,000'), 'doc-review-large-financing');
  hasNot(fin('292,001'), 'doc-review-large-financing');
  hasNot(fin('250,000', 'تمت مراجعة السجل التجاري للنشاط.'), 'doc-review-large-financing');
  hasNot(fin('250,000', 'السجل التجاري والبطاقة الضريبية تم فحصهما'), 'doc-review-large-financing');
  has(fin('250,000', 'المطلوب : سجل تجاري وبطاقة ضريبية'), 'doc-review-large-financing');
  has(fin('250,000', 'تم تقديم سجل تجاري'), 'doc-review-large-financing');
  const big = run(fin('250,000')).find((f) => f.rule === 'doc-review-large-financing');
  assert.ok(!big.explanation.includes('الموجود:') && !big.wanted.includes('غير مذكور في قسم'));
  assert.strictEqual(big.wanted, 'راجع توافر السجل التجاري أو البطاقة الضريبية للملف الجديد.');
  assert.strictEqual(big.applyMode, 'insert-after');
  assert.strictEqual(big.suggestion, '');

  has('تمويل موسمي لتربية المواشي\nتم فحص نشاط المواشي.', 'seasonal-livestock-count');
  hasNot('تمويل موسمي لتربية المواشي\nتم معاينة 150 رأس ماشية بالنشاط.', 'seasonal-livestock-count');
  hasNot('تمويل نشاط تجاري\nتم فحص النشاط.', 'seasonal-livestock-count');
  const stock = run('تمويل موسمي لتربية المواشي\nتم فحص نشاط المواشي.').find((f) => f.rule === 'seasonal-livestock-count');
  assert.strictEqual(stock.suggestion, '');
  assert.strictEqual(stock.wanted, 'اذكر عدد رؤوس الماشية التي تمت معاينتها.');

  has('قرض موسمي للمحاصيل الزراعية\nتم فحص الأرض الزراعية.', 'seasonal-agricultural-holding');
  hasNot('قرض موسمي للمحاصيل الزراعية\nمساحة الحيازة 5 فدان و12 قيراط و3 سهم.', 'seasonal-agricultural-holding');
  hasNot('تمويل نشاط زراعي\nتم فحص الأرض.', 'seasonal-agricultural-holding');
  // A complete ordinary report gains none of the new policy findings.
  hasNot(GOOD, 'doc-review-large-financing');
  hasNot(GOOD, 'seasonal-livestock-count');
  hasNot(GOOD, 'seasonal-agricultural-holding');
});

test('every finding carries concise actionable fields and the direct-manager label', () => {
  for (const f of run('تم زيارة العميل.')) {
    assert.strictEqual(typeof f.found, 'string', f.rule);
    assert.strictEqual(typeof f.wanted, 'string', f.rule);
    assert.strictEqual(typeof f.suggestion, 'string', f.rule);
    assert.ok(['replace', 'insert-after', 'none', 'spelling'].includes(f.applyMode), f.rule);
  }
  const dup = run('المحل في في السوق').find((f) => f.rule === 'spelling');
  assert.strictEqual(dup.suggestion, '');
  assert.strictEqual(dup.applyMode, 'spelling');
  assert.ok(dup.dedupeWords.includes('في'));
  assert.strictEqual(dup.findText, 'المحل في في السوق');
  const traffic = run('تمت زيارة المحل.').find((f) => f.rule === 'traffic');
  assert.ok(traffic.explanation.includes('المدير المباشر'));
  assert.ok(!run('تمت زيارة المحل.').some((f) => f.explanation.includes('قارئ')));
});

test('both interfaces expose selectable, editable, applyable findings without auto-applying', () => {
  const main = fs.readFileSync(path.join(__dirname, '../../index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '../../quality/app.js'), 'utf8');
  const page = fs.readFileSync(path.join(__dirname, '../../quality/index.html'), 'utf8');
  for (const src of [main, app]) {
    assert.ok(src.includes("type = 'checkbox'") || src.includes('cb.type'), 'finding checkboxes');
    assert.ok(src.includes('الانتقال إلى موضع الملاحظة'), 'goto action');
    assert.ok(src.includes('تطبيق التعديل'), 'apply action');
    assert.ok(src.includes('التعديل المقترح'), 'editable suggestion');
    assert.ok(!src.includes('الموجود'), 'no found/existing-text row in the UI');
    assert.ok(src.includes('المطلوب:'), 'required-correction instruction');
    assert.ok(src.includes('تم إضافة التعديل في التقرير المعدل'), 'immediate-update confirmation');
    assert.ok(src.includes('الأخطاء الإملائية'), 'combined spelling action');
  }
  assert.ok(main.includes('نسخ التقرير المعدل') && main.includes('id="reportQualityModified"'));
  assert.ok(main.includes('function copyModifiedReport()'));
  assert.ok(app.includes('function applyFinding') && app.includes('function applySelected'));
  assert.ok(page.includes('id="applySelected"'));
  // Applying is only wired to explicit button handlers, never to the initial check render.
  assert.ok(/addEventListener\('click'/.test(app));
  assert.ok(main.includes("applyBtn.addEventListener('click'"));
});

test('required corrections are short actionable instructions and suggestions start empty', () => {
  const found = run('تم زيارة العميل.');
  const byRule = Object.fromEntries(found.map((f) => [f.rule, f]));
  assert.strictEqual(byRule['no-income'].wanted, 'اذكر الدخل الشهري.');
  assert.strictEqual(byRule['no-expenses'].wanted, 'اذكر المصروفات الشهرية.');
  assert.strictEqual(byRule['field-inquiry'].wanted, 'وضح مصادر الاستعلام الميداني.');
  assert.strictEqual(byRule['no-net'].wanted, 'أضف التحليل المالي الدقيق وصافي الدخل.');
  for (const f of found) {
    assert.ok(f.wanted && f.wanted.length <= 110, f.rule + ' wanted too long: ' + f.wanted);
    assert.ok(!f.wanted.includes('غير مذكور في قسم'), f.rule);
    assert.strictEqual(f.suggestion, '', f.rule + ' suggestion must start empty');
  }
});

test('all spelling errors combine into one safe correction finding', () => {
  const text = 'لاكن اداره السوق تعمل في في نشاط الزياره\nقسط شهرى : 700';
  const out = run(text);
  const spelling = out.filter((f) => f.rule === 'spelling');
  assert.strictEqual(spelling.length, 1);
  assert.strictEqual(spelling[0].title, 'الأخطاء الإملائية');
  assert.strictEqual(spelling[0].suggestion, '');
  assert.strictEqual(spelling[0].applyMode, 'spelling');
  assert.deepStrictEqual(spelling[0].corrections, [
    { from: 'لاكن', to: 'لكن' }, { from: 'اداره', to: 'إدارة' }, { from: 'الزياره', to: 'الزيارة' },
  ]);
  assert.deepStrictEqual(spelling[0].dedupeWords, ['في']);
  for (const r of ['typo', 'hamza', 'dup-word', 'mixed-digits']) hasNot(text, r);
  // No factual/numerical value is ever part of an automatic spelling correction.
  assert.ok(spelling[0].corrections.every((c) => !/\d/.test(c.from + c.to)));
  assert.ok(run(GOOD.replace('قسط شهرى : 7,000', 'قسط شهرى : 700')).some((f) => f.rule === 'plan-short'), 'short-plan amount stays a manual finding');
});

test('family relationships name whose relative each person is', () => {
  const rel = [
    'نتيجة الفحص ( صلة القرابة ) :',
    'شقيق الضامن ويدعى / سامي محمود علي - وهو ضامن لدينا في تمويل فعال باسم / محمد ناصر محمد على - نشاط / مشغل ملابس - مبلغ / 49,000 - كود العميل / 336683',
    'والدة العميل وتدعى / فاطمة محمد حسن - وهي عميلة لدينا باسم / فاطمة محمد حسن - مبلغ / 75,000',
  ].join('\n');
  const out = Checker.analyze(rel, { today });
  assert.strictEqual(out.relationships[0].relation, 'شقيق الضامن');
  assert.strictEqual(out.relationships[0].name, 'سامي محمود علي');
  assert.strictEqual(out.relationships[0].financedCustomerName, 'محمد ناصر محمد على');
  assert.strictEqual(out.relationships[1].relation, 'والدة العميل');
  assert.ok(out.relationshipsText.includes('1. شقيق الضامن ويدعى / سامي محمود علي'));
  assert.ok(out.relationshipsText.includes('2. والدة العميل وتدعى / فاطمة محمد حسن'));
  const f = out.findings.find((x) => x.rule === 'relationship-format');
  assert.ok(f.suggestion.includes('شقيق الضامن ويدعى / سامي محمود علي'), 'reformulation prefilled for accept/edit');
  assert.strictEqual(f.applyMode, 'insert-after');
});

test('clear guarantor relationship in different Arabic wording is not flagged', () => {
  const variants = [
    '1. خالد احمد علي (شقيق العميل)',
    '1. خالد احمد علي وهو اخو العميل',
    '1. خالد احمد علي، صديق العميل',
    '1. خالد احمد علي اخ العميل',
    '1. خالد احمد علي : قريب العميل',
    '1. شقيق العميل خالد احمد علي',
    '1. اخو العميل ويدعى / خالد احمد علي',
    '1. خالد احمد علي - صلة القرابة بالعميل : ابن عم العميل',
  ];
  for (const v of variants) {
    const t = GOOD.replace('1. خالد احمد علي - اخ العميل', v);
    hasNot(t, 'guarantor-relation');
    assert.strictEqual(Checker.analyze(t, { today }).guarantors, 1, v);
  }
});

test('relationship clearly explained only in the relationship result is not flagged again', () => {
  const bare = GOOD.replace('1. خالد احمد علي - اخ العميل', '1. خالد احمد علي');
  const statements = [
    'تبين بالفحص ان خالد احمد علي هو شقيق العميل',
    'الضامن خالد احمد علي صديق العميل منذ سنوات',
    'نتيجة الفحص : الضامن اخو العميل',
    'خالد احمد علي وهو ابن عم العميل',
    'تبين عدم وجود صلة قرابة بين العميل والضامن خالد احمد علي',
  ];
  for (const s of statements) {
    const t = bare.replace('لا توجد صلة قرابة', s);
    hasNot(t, 'guarantor-relation');
    hasNot(t, 'relationship');
    hasNot(t, 'relationship-empty');
  }
  // Name-before-relation in the result is also picked up by the family parser.
  const fam = Checker.analyze('نتيجة الفحص ( صلة القرابة ) :\nخالد احمد علي وهو شقيق العميل', { today });
  assert.strictEqual(fam.relationships[0].relation, 'شقيق العميل');
  assert.strictEqual(fam.relationships[0].name, 'خالد احمد علي');
  const cousin = Checker.analyze('نتيجة الفحص ( صلة القرابة ) :\nابن عم الضامن ويدعى / كريم سامي محمود', { today });
  assert.strictEqual(cousin.relationships[0].relation, 'ابن الضامن');
});

test('truly missing or ambiguous guarantor relationship is still flagged', () => {
  const bare = GOOD.replace('1. خالد احمد علي - اخ العميل', '1. خالد احمد علي');
  // A bare "صلة" without saying what it is stays ambiguous.
  has(GOOD.replace('1. خالد احمد علي - اخ العميل', '1. خالد احمد علي - له صلة بالعميل'), 'guarantor-relation');
  // No relationship anywhere, and an empty result heading.
  has(bare.replace('لا توجد صلة قرابة\n', ''), 'guarantor-relation');
  has(bare.replace('لا توجد صلة قرابة\n', ''), 'relationship-empty');
  // No result section at all.
  has(bare.replace('نتيجة الفحص ( صلة القرابة ) :\nلا توجد صلة قرابة\n', ''), 'relationship');
  // A second guarantor without a stated relationship is flagged by name, even
  // when the first guarantor's relationship is clear...
  const two = GOOD.replace('1. خالد احمد علي - اخ العميل', '1. خالد احمد علي - اخ العميل\n2. محمود سيد حسن');
  const flagged = run(two).filter((f) => f.rule === 'guarantor-relation');
  assert.strictEqual(flagged.length, 1);
  assert.ok(flagged[0].title.includes('محمود سيد حسن'));
  // ...and a generic "الضامن شقيق العميل" does not clear him when there are two guarantors.
  has(two.replace('لا توجد صلة قرابة', 'تبين بالفحص ان الضامن شقيق العميل'), 'guarantor-relation');
});

test('cosmetic blank lines are not flagged; genuinely harmful formatting still is', () => {
  hasNot(GOOD + '\n\n\n\n\n\n', 'blank-lines');
  hasNot(GOOD.replace('اسم العميل : محمد احمد علي', 'اسم العميل  :   محمد    احمد   علي'), 'blank-lines');
  assert.deepStrictEqual(run(GOOD + '\n\n\n\n\n').filter((f) => f.rule === 'blank-lines'), []);
  // A single very long sentence with no break genuinely harms readability.
  const words = 'يصف التقرير حركة النشاط وتفاصيل المخزون والعملاء والبضاعة والمعاملات اليومية في السوق المحلي بشكل مفصل ويذكر الملاحظات'.split(' ');
  const sentence = Array.from({ length: 130 }, (_, i) => words[i % words.length]).join(' ');
  has(GOOD + '\n' + sentence, 'long');
  // Unbalanced parentheses materially affect understanding.
  has(GOOD + '\nالقرض (غير مكتمل الاقواس', 'parens');
});

test('credit record fields are reported individually, only the actually missing ones', () => {
  const recFields = (t) => run(t).filter((f) => f.rule === 'record-fields');
  // Only installment missing → installment only.
  let out = recFields(GOOD.replace('قسط شهرى : 7,000\n', ''));
  assert.strictEqual(out.length, 1);
  assert.strictEqual(out[0].wanted, 'استكمل القسط الشهري للسجل.');
  assert.deepStrictEqual(out[0].missingFields, ['القسط الشهري']);
  assert.ok(!out[0].wanted.includes('المبلغ') && !out[0].wanted.includes('تاريخ المنح'));
  assert.ok(out[0].title.includes('بنك مصر') && out[0].title.includes('للعميل'), out[0].title);
  // Only amount missing → amount only.
  out = recFields(GOOD.replace('مبلغ القرض : 150,000 / 24\n', ''));
  assert.strictEqual(out.length, 1);
  assert.strictEqual(out[0].wanted, 'استكمل مبلغ القرض للسجل.');
  assert.deepStrictEqual(out[0].missingFields, ['مبلغ القرض']);
  // Only grant date missing → date only.
  out = recFields(GOOD.replace('تاريخ المنح : 01/03/2025\n', ''));
  assert.strictEqual(out.length, 1);
  assert.strictEqual(out[0].wanted, 'استكمل تاريخ المنح للسجل.');
  assert.deepStrictEqual(out[0].missingFields, ['تاريخ المنح']);
  // Two missing fields → exactly those two.
  out = recFields(GOOD.replace('مبلغ القرض : 150,000 / 24\n', '').replace('قسط شهرى : 7,000\n', ''));
  assert.strictEqual(out.length, 1);
  assert.deepStrictEqual(out[0].missingFields, ['مبلغ القرض', 'القسط الشهري']);
  assert.strictEqual(out[0].wanted, 'استكمل مبلغ القرض والقسط الشهري للسجل.');
  assert.ok(!out[0].explanation.includes('تاريخ المنح'));
});

test('credit records are checked independently per record and borrower/guarantor', () => {
  const recFields = (t) => run(t).filter((f) => f.rule === 'record-fields');
  // Client record missing only its installment; the guarantor's own record
  // missing only its amount — two separate, correctly labelled findings.
  const t = GOOD
    .replace('قسط شهرى : 7,000\n', '')
    .replace('لا يوجد سجل ائتماني', 'الشركة : بنك القاهرة\nتاريخ المنح : 02/01/2026\nقسط شهرى : 3,000');
  const out = recFields(t);
  assert.strictEqual(out.length, 2);
  assert.ok(out[0].title.includes('للعميل') && out[0].title.includes('بنك مصر'));
  assert.deepStrictEqual(out[0].missingFields, ['القسط الشهري']);
  assert.ok(out[1].title.includes('للضامن') && out[1].title.includes('بنك القاهره'), out[1].title);
  assert.deepStrictEqual(out[1].missingFields, ['مبلغ القرض']);
  // A second, complete client record adds no finding; a second incomplete one
  // is reported under its own bank, not merged with the first.
  const second = 'الشركة : بنك الاسكندرية\nتاريخ المنح : 05/05/2026\nمبلغ القرض : 80,000 / 12\nقسط شهرى : 7,200';
  hasNot(GOOD.replace('قسط شهرى : 7,000', 'قسط شهرى : 7,000\n' + second), 'record-fields');
  const secondBad = recFields(GOOD.replace('قسط شهرى : 7,000', 'قسط شهرى : 7,000\nالشركة : بنك الاسكندرية\nقسط شهرى : 7,200'));
  assert.strictEqual(secondBad.length, 1);
  assert.ok(secondBad[0].title.includes('بنك الاسكندريه'));
  assert.deepStrictEqual(secondBad[0].missingFields, ['مبلغ القرض', 'تاريخ المنح']);
});

test('valid alternative credit-record formats are not treated as missing', () => {
  const alt = GOOD
    .replace('تاريخ المنح : 01/03/2025', 'تاريخ المنح : 01 مارس 2025')
    .replace('مبلغ القرض : 150,000 / 24', 'قيمة التمويل : 150 ألف جنيه / 24')
    .replace('قسط شهرى : 7,000', 'الدفعة الشهرية : 7,000 جنيه');
  hasNot(alt, 'record-fields');
  hasNot(alt, 'record-date');
  hasNot(GOOD.replace('تاريخ المنح : 01/03/2025', 'تاريخ المنح : 01.03.2025'), 'record-fields');
  hasNot(GOOD.replace('تاريخ المنح : 01/03/2025', 'تاريخ المنح : مارس 01 2025'), 'record-fields');
});

test('document policy applies to new files only, never assumed for renewals or unknown type', () => {
  const fin2 = (amt, typeLine, extra) => [typeLine, 'التقييم النهائي :', 'تقييم العميل : ' + amt + ' / 24 شهر قسط شهري 6,000', extra || ''].filter(Boolean).join('\n');
  // Boundaries for NEW files.
  hasNot(fin2('200,000', 'الحالة : عميل جديد'), 'doc-review-large-financing');
  has(fin2('200,001', 'الحالة : عميل جديد'), 'doc-review-large-financing');
  has(fin2('292,000', 'الحالة : عميل جديد'), 'doc-review-large-financing');
  hasNot(fin2('292,001', 'الحالة : عميل جديد'), 'doc-review-large-financing');
  // Renewals above EGP 200,000 (even with no documents mentioned) are exempt.
  hasNot(fin2('250,000', 'الحالة : عميل تجديد\nقيمة التجديد : 50,000 / 12'), 'doc-review-large-financing');
  hasNot(fin2('280,000', 'ملف تجديد'), 'doc-review-large-financing');
  hasNot(fin2('250,000', 'تقييم العمليات : تجديد العميل'), 'doc-review-large-financing');
  hasNot(fin2('250,000', 'الحالة : تجديد'), 'doc-review-large-financing');
  // Unknown type is never assumed new.
  hasNot(fin2('250,000', ''), 'doc-review-large-financing');
  hasNot(fin2('250,000', 'الحالة : عميل جديد\nقيمة التجديد : 50,000'), 'doc-review-large-financing');
  // Equivalent Arabic wording for new files, incl. the Operations Evaluation line.
  has(fin2('250,000', 'اول تعامل'), 'doc-review-large-financing');
  has(fin2('250,000', 'الحالة : عميل مستجد'), 'doc-review-large-financing');
  has(fin2('250,000', 'الحالة : جديد'), 'doc-review-large-financing');
  has(fin2('250,000', 'تقييم العمليات : ملف جديد'), 'doc-review-large-financing');
  // Amount stated only in Operations Evaluation follows the same file-type rule.
  has('الحالة : عميل جديد\nتقييم العمليات : 250,000 / 24 شهر قسط شهري 6,000', 'doc-review-large-financing');
  hasNot('الحالة : عميل تجديد\nتقييم العمليات : 250,000 / 24 شهر قسط شهري 6,000', 'doc-review-large-financing');
  // A reviewed document (either one) clears a new file; merely requesting it does not.
  hasNot(fin2('250,000', 'الحالة : عميل جديد', 'تم الاطلاع على البطاقة الضريبية وتوافرها.'), 'doc-review-large-financing');
  has(fin2('250,000', 'الحالة : عميل جديد', 'المطلوب : سجل تجاري'), 'doc-review-large-financing');
  const f = run(fin2('250,000', 'الحالة : عميل جديد')).find((x) => x.rule === 'doc-review-large-financing');
  assert.strictEqual(f.wanted, 'راجع توافر السجل التجاري أو البطاقة الضريبية للملف الجديد.');
  assert.strictEqual(f.explanation, 'راجع توافر السجل التجاري أو البطاقة الضريبية للملف الجديد.');
});

test('seasonal agricultural holding must state feddans, qirats and sahms', () => {
  const holding = (t) => run(t).find((f) => f.rule === 'seasonal-agricultural-holding');
  const base = 'قرض موسمي للمحاصيل الزراعية\n';
  hasNot(base + 'مساحة الحيازة 5 فدان و12 قيراط و3 سهم.', 'seasonal-agricultural-holding');
  hasNot(base + 'مساحة الحيازة 3 سهم و12 قيراط و5 فدان.', 'seasonal-agricultural-holding');
  hasNot(base + 'مساحة الحيازة الزراعية :\n5 فدان و12 قيراط و3 سهم', 'seasonal-agricultural-holding');
  hasNot(base + 'مساحة الحيازة خمسه فدان واثنا عشر قيراط وثلاثه سهم.', 'seasonal-agricultural-holding');
  hasNot(base + 'الحيازة فدانان و12 قيراط و3 سهم', 'seasonal-agricultural-holding');
  // Partial areas name only the missing units.
  let f = holding(base + 'مساحة الحيازة 5 فدان.');
  assert.ok(f);
  assert.deepStrictEqual(f.missingHolding, ['قيراط', 'سهم']);
  assert.strictEqual(f.wanted, 'استكمل مساحة الحيازة الزراعية بالقيراط والسهم.');
  f = holding(base + 'الحيازة الزراعية 5 فدان و12 قيراط.');
  assert.deepStrictEqual(f.missingHolding, ['سهم']);
  assert.strictEqual(f.wanted, 'استكمل مساحة الحيازة الزراعية بالسهم.');
  // No area at all asks for all three.
  f = holding(base + 'تم فحص الأرض الزراعية.');
  assert.deepStrictEqual(f.missingHolding, ['فدان', 'قيراط', 'سهم']);
  assert.strictEqual(f.wanted, 'استكمل مساحة الحيازة الزراعية بالفدان والقيراط والسهم.');
  // Ordinary (non-seasonal) loans are never checked for holding area.
  hasNot('تمويل نشاط زراعي لزراعة القمح\nمساحة الحيازة غير مذكورة', 'seasonal-agricultural-holding');
  hasNot('تمويل نشاط تجاري\nتم فحص الأرض الزراعية.', 'seasonal-agricultural-holding');
});

test('livestock count must be the number actually inspected, not general inventory', () => {
  hasNot('تمويل موسمي لتربية المواشي\nتمت معاينة 150 رأس ماشية بالنشاط.', 'seasonal-livestock-count');
  hasNot('تمويل مواشي\nتمت معاينة 50 رأس ماشية يمتلكها العميل أثناء الزيارة.', 'seasonal-livestock-count');
  hasNot('تمويل مواشي\nعدد الرؤوس المعاينة 40 رأسا.', 'seasonal-livestock-count');
  hasNot('تمويل مواشي\nتم عد 60 رأس ماشية أثناء المعاينة.', 'seasonal-livestock-count');
  has('تمويل موسمي لتربية المواشي\nتم فحص نشاط المواشي.', 'seasonal-livestock-count');
  // A general ownership/inventory figure does not satisfy the inspected count.
  has('تمويل موسمي لتربية المواشي\nيمتلك العميل 50 رأس ماشية في المزرعة.\nتم فحص نشاط المواشي أثناء الزيارة.', 'seasonal-livestock-count');
  has('تمويل مواشي\nعدد رؤوس الماشية التي يمتلكها العميل 50 رأسا.\nتم فحص النشاط.', 'seasonal-livestock-count');
  // Applies regardless of financing amount; a general livestock activity alone is not enough.
  has('تمويل مواشي بمبلغ 20,000\nتم فحص النشاط.', 'seasonal-livestock-count');
  const f = run('تمويل موسمي لتربية المواشي\nتم فحص نشاط المواشي.').find((x) => x.rule === 'seasonal-livestock-count');
  assert.strictEqual(f.wanted, 'اذكر عدد رؤوس الماشية التي تمت معاينتها.');
  // Ordinary loans with no livestock financing are untouched by this rule.
  hasNot('تمويل نشاط تجاري\nتم فحص النشاط.', 'seasonal-livestock-count');
});

test('mobile layout shows findings before the modified report; المطلوب changes color only', () => {
  const main = fs.readFileSync(path.join(__dirname, '../../index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '../../quality/app.js'), 'utf8');
  const page = fs.readFileSync(path.join(__dirname, '../../quality/index.html'), 'utf8');
  // Main panel: findings container precedes the modified report in the DOM at every width.
  assert.ok(main.indexOf('id="reportQualityFindings"') < main.indexOf('id="reportQualityModifiedWrap"'));
  // Its mobile block keeps comfortable spacing/controls directly under the findings.
  const mainMobileAt = main.indexOf('@media(max-width:640px)');
  const mainMobile = main.slice(mainMobileAt, mainMobileAt + 700);
  assert.ok(mainMobile.includes('.quality-results{margin:16px 18px 0;padding:14px}'), 'mobile quality panel block');
  assert.ok(mainMobile.includes('.quality-actions .quality-btn{min-height:44px'), 'touch-sized controls on mobile');
  assert.ok(mainMobile.includes('#reportQualityModifiedWrap{margin-top:20px}'), 'modified report directly below findings');
  // Standalone page: second card (findings) is pulled first below the desktop breakpoint.
  assert.ok(page.includes('@media(min-width:900px){#results{grid-template-columns:1fr 1fr}}'), 'desktop layout intact');
  const pageMobile = page.slice(page.indexOf('@media(max-width:899px)'));
  assert.ok(pageMobile.includes('#results{display:flex;flex-direction:column'), 'vertical mobile layout');
  assert.ok(pageMobile.includes('#results>section:nth-child(2){order:-1}'), 'findings card first on mobile');
  assert.ok(/<section class="card">[\s\S]*?id="edited"[\s\S]*?<\/section>\s*<section class="card" aria-live="polite">/.test(page),
    'findings card is the second section pulled first by the mobile order rule');
  // المطلوب: identical typography rules left untouched; the wanted rules set ONLY color.
  assert.ok(main.includes('.quality-structured p{font-size:13px}'));
  assert.ok(page.includes('.structured p{font-size:13px}'));
  const mainWanted = main.match(/\.quality-structured p\.quality-wanted\{([^}]*)\}/);
  const pageWanted = page.match(/\.structured p\.wanted\{([^}]*)\}/);
  assert.ok(mainWanted && pageWanted, 'wanted color rules present in both interfaces');
  assert.strictEqual(mainWanted[1].trim(), 'color:#143C73');
  assert.strictEqual(pageWanted[1].trim(), 'color:#143C73');
  assert.ok(main.includes("pWant.className = 'quality-wanted'"), 'main panel marks the المطلوب line');
  assert.ok(app.includes("el('p', 'wanted'"), 'standalone page marks the المطلوب line');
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
