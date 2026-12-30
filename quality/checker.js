/* فحص جودة التقرير — محرك الفحص.
   Pure local text analysis: no DOM, no network, no storage.
   It only reports what it finds; it never edits the report or judges the client. */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ReportChecker = factory();
})(this, function () {
  'use strict';

  var SECTIONS = {
    basic: 'البيانات الأساسية والزيارة',
    guarantors: 'الضامنون',
    clientCredit: 'السجل الائتماني للعميل',
    guarantorCredit: 'السجل الائتماني للضامنين',
    obligations: 'الالتزامات الشهرية',
    relationship: 'نتيجة الفحص وصلة القرابة',
    visit: 'الزيارة الميدانية وتفاصيل النشاط',
    finance: 'الدخل والمصروفات والقدرة على السداد',
    docs: 'المستندات والاستعلامات المطلوبة',
    final: 'التقييم النهائي والتوصيات',
    general: 'التقرير ككل'
  };

  var AREAS = {
    customer: 'بيانات العميل والزيارة',
    credit: 'التاريخ الائتماني والالتزامات',
    guarantors: 'الضامنون وسجلاتهم',
    business: 'معاينة النشاط',
    finance: 'الدخل والمصروفات والسداد',
    docs: 'المستندات والاستعلامات',
    consistency: 'الأرقام والتناسق',
    language: 'اللغة والوضوح والتنسيق'
  };

  var ORDINALS = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس'];
  var NUM_SRC = '\\d{1,3}(?:[,٬.]\\d{3})+(?!\\d)(?:[.٫]\\d+)?|\\d+(?:[.٫]\\d+)?';
  var DATE_SRC = '\\d{1,4}\\s*[\\/\\-]\\s*\\d{1,2}\\s*[\\/\\-]\\s*\\d{1,4}';
  // Concrete relationship words only (never a bare "صلة", which states nothing).
  // Equivalent Arabic phrasings are matched with an optional definite article.
  var REL_TOKEN_SRC = '(?:ابنته|ابنها|ابنه|ابن|بنتها|بنت|اخوها|اخو|اخته|اخت|اخي|اخ|شقيقه|شقيق|زوجته|زوجها|زوجه|زوج|والدتها|والدها|والدته|والده|والد|اب|ام|عمته|عمه|عم|خالته|خاله|خال|جدته|جده|جد|حفيده|حفيد|صديقه|صديق|جاره|جار|قريبه|قريب|نسيبه|نسيب|صهر|حماته|حماها|حماه|حما|شريكته|شريكه|شريك|موظفه|موظف|زميلته|زميله|زميل)';
  var RELATIONS = new RegExp('(^|[\\s(\\-–—،\\/])(?:ال)?' + REL_TOKEN_SRC + '(?:ه|ها|ته|تها)?(?=$|[\\s)\\-–—،.\\/])');
  var REL_END = new RegExp('(?:ال)?' + REL_TOKEN_SRC + '(?:ه|ها|ته|تها)?(?:\\s+(?:العميل|الضامن|الضامنه|الضمان))?(?:\\s+(?:ويدعى|وتدعى|يدعى|تدعى|ويسمى|يسمى|اسمه|اسمها))?\\s*[:\\/\\-–—،]?\\s*$');

  function normalize(s) {
    return String(s)
      .replace(/[\u064B-\u065F\u0670\u0640\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '')
      .replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); })
      .replace(/[۰-۹]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); })
      .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
      .replace(/[ \t\u00A0]+/g, ' ')
      .trim();
  }

  // Drops list bullets and "1." / "2)" numbering so headings and labels start the line.
  function clean(n) {
    return n.replace(/^(?:[•●▪◾*\-–—_=#>|]+\s*|\d{1,2}\s*[.)\-–]\s+|[اأ]?(?:ولا|انيا|الثا|ابعا|امسا|ادسا|ابعا)\s*:\s*)+/, '')
      .replace(/^(?:اولا|ثانيا|ثالثا|رابعا|خامسا|سادسا|سابعا|ثامنا)\s*[:\-–]?\s*/, '').trim();
  }

  function parseNumbers(text) {
    var s = String(text).replace(new RegExp(DATE_SRC, 'g'), ' ');
    var re = new RegExp('(' + NUM_SRC + ')(\\s*(?:الف|الاف|مليون))?', 'g');
    var out = [], m;
    while ((m = re.exec(s))) {
      var raw = m[1];
      var grouped = /^\d{1,3}(?:[,٬.]\d{3})+/.test(raw);
      var v = grouped
        ? parseFloat(raw.replace(/[,٬.](?=\d{3})/g, '').replace('٫', '.'))
        : parseFloat(raw.replace('٫', '.'));
      if (m[2]) v *= /مليون/.test(m[2]) ? 1000000 : 1000;
      out.push(v);
    }
    return out;
  }
  function firstNumber(s) { var n = parseNumbers(s); return n.length ? n[0] : null; }
  function fmt(n) { return Number(Math.round(n * 100) / 100).toLocaleString('en-US'); }
  function differs(a, b) { return Math.abs(a - b) > Math.max(1, Math.abs(b) * 0.005); }

  var MONTH_NAMES = { 'يناير': 1, 'فبراير': 2, 'مارس': 3, 'ابريل': 4, 'مايو': 5, 'يونيو': 6, 'يوليو': 7, 'اغسطس': 8, 'سبتمبر': 9, 'اكتوبر': 10, 'نوفمبر': 11, 'ديسمبر': 12 };
  function makeDate(y, mo, d, raw) {
    if (y < 100) y += 2000;
    var date = new Date(y, mo - 1, d);
    var valid = date.getFullYear() === y && date.getMonth() === mo - 1 && date.getDate() === d;
    return { date: valid ? date : null, raw: raw };
  }
  function parseDate(text) {
    var m = String(text).match(new RegExp(DATE_SRC));
    if (m) {
      var p = m[0].split(/\s*[\/\-]\s*/).map(Number), y, mo, d;
      if (p[0] > 999) { y = p[0]; mo = p[1]; d = p[2]; } else { d = p[0]; mo = p[1]; y = p[2]; }
      return makeDate(y, mo, d, m[0]);
    }
    // Dotted day.month.year is the same date in another valid format, not a missing value.
    var dm = String(text).match(/(\d{1,2})\.(\d{1,2})\.(\d{2,4})(?!\d)/);
    if (dm && Number(dm[2]) >= 1 && Number(dm[2]) <= 12 && Number(dm[1]) >= 1 && Number(dm[1]) <= 31) {
      return makeDate(Number(dm[3]), Number(dm[2]), Number(dm[1]), dm[0]);
    }
    // Arabic month names: "01 مارس 2025" / "مارس 01 2025".
    var nt = normalize(text);
    var mm = nt.match(new RegExp('(\\d{1,2})\\s+(' + Object.keys(MONTH_NAMES).join('|') + ')\\s+(\\d{4})')) ||
             nt.match(new RegExp('(' + Object.keys(MONTH_NAMES).join('|') + ')\\s+(\\d{1,2})\\s+(\\d{4})'));
    if (mm) {
      if (MONTH_NAMES[mm[2]]) return makeDate(Number(mm[3]), MONTH_NAMES[mm[2]], Number(mm[1]), mm[0]);
      return makeDate(Number(mm[3]), MONTH_NAMES[mm[1]], Number(mm[2]), mm[0]);
    }
    return null;
  }

  function headingOf(c) {
    if (!c || c.length > 90) return null;
    var credit = /(السجل الائتماني|الاي ?سكور|اي ?سكور|i-?score)/i;
    if (/^(ال)?(ضامن|كفيل)\s*(رقم\s*)?(الاول|الثاني|الثالث|الرابع|الخامس|السادس|\d)\s*:?/.test(c)) return 'guarantorCredit';
    if (credit.test(c) && /^(ال)?(سجل|اي ?سكور|i-?score)/i.test(c)) return /ضامن|ضمان|كفيل/.test(c) ? 'guarantorCredit' : 'clientCredit';
    if (/^العميل\s*:?$/.test(c)) return 'clientCredit';
    if (/^(اسماء |بيانات )?(الضمان|الضامنين|الضامنون|الضمانات|الكفلاء)\s*:?/.test(c)) return 'guarantors';
    if (/^(التزامات (العميل|الشهريه|الاسره)|الالتزامات)/.test(c)) return 'obligations';
    if (/^(نتيجه|نتائج)\s+(الفحص|فحص)|^(فحص )?صله القرابه/.test(c)) return 'relationship';
    if (/^(نتائج الزياره|تفاصيل النشاط|تقرير الزياره الميدانيه\s*:?$|الزياره الميدانيه|فحص النشاط|معاينه النشاط|وصف النشاط)/.test(c)) return 'visit';
    if (/^(الدخل والمصروفات|التحليل المالي|القدره علي السداد|الدخل\s*:?$|المصروفات\s*:?$|الايرادات\s*:?$)/.test(c)) return 'finance';
    if (/^(المطلوب|المستندات|الطلبات|الاستعلامات المطلوبه)(?!\s*(مبلغ|:?\s*\d))/.test(c)) return 'docs';
    if (/^(التقييم النهائي|تقييم العميل|التوصيه|التوصيات|الراي النهائي)/.test(c)) return 'final';
    if (/^(معلومات العميل|البيانات الاساسيه|بيانات العميل)/.test(c)) return 'basic';
    return null;
  }

  function parseLines(text) {
    var section = 'basic', gIndex = 0;
    return String(text).replace(/\r\n?/g, '\n').split('\n').map(function (raw, i) {
      var n = normalize(raw), c = clean(n);
      var h = headingOf(c);
      if (h) {
        section = h;
        if (h === 'guarantorCredit') {
          var m = c.match(/(الاول|الثاني|الثالث|الرابع|الخامس|السادس|\d)/);
          if (m) {
            var k = ['الاول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس'].indexOf(m[1]);
            gIndex = k >= 0 ? k + 1 : Number(m[1]);
          }
        }
      }
      return { no: i + 1, raw: raw, n: n, c: c, section: section, heading: !!h,
               g: section === 'guarantorCredit' ? gIndex : 0 };
    });
  }

  function analyze(text, options) {
    var today = (options && options.today) || new Date();
    var lines = parseLines(text);
    var all = lines.map(function (l) { return l.n; }).join('\n');
    var findings = [], seen = {};

    function add(rule, severity, area, title, why, line, section) {
      var excerpt = line ? line.raw.trim().slice(0, 120) : '';
      // The id ignores line numbers so a dismissed finding stays dismissed after edits elsewhere.
      var id = rule + '|' + title + '|' + normalize(excerpt);
      if (seen[id]) return;
      seen[id] = 1;
      var key = section || (line ? line.section : 'general');
      var created = { id: id, rule: rule, severity: severity, area: area, title: title, explanation: why,
        section: SECTIONS[key], line: line ? line.no : null, excerpt: excerpt };
      findings.push(created);
      return created;
    }
    function find(re, list) { return (list || lines).filter(function (l) { return re.test(l.c); }); }
    function has(re) { return re.test(all); }
    function inSection(s) { return lines.filter(function (l) { return l.section === s; }); }
    function valueAfter(line, re) {
      var m = line.c.match(re);
      return m ? line.c.slice(m.index + m[0].length).replace(/^\s*[:\/\-–=]+\s*/, '').trim() : '';
    }
    // Value of a labelled field, also accepting the value on the following line.
    function field(re) {
      var hit = find(re)[0];
      if (!hit) return null;
      var v = valueAfter(hit, re);
      if (!v) {
        var next = lines[hit.no];
        if (next && next.c && !next.heading && !/^[^:]{1,40}:/.test(next.c)) v = next.c;
      }
      return { line: hit, value: v.replace(/^[:\s\-–]+$/, '') };
    }

    // ───── Customer and visit information ─────
    function required(rule, label, re, fallback, severity) {
      var f = field(re);
      if (f && f.value) return f;
      if (!f && fallback && has(fallback)) return null;
      add(rule, severity, 'customer', f ? label + ' فارغ' : 'لم يتم العثور على ' + label,
        f ? 'العنوان موجود في التقرير بدون قيمة.' : 'لم يظهر في التقرير ما يدل على ' + label + '. أضفه إن كان مكتوباً بصيغة لم يتعرف عليها الفاحص فتجاهل الملاحظة.',
        f ? f.line : null, 'basic');
      return f;
    }
    var client = required('client-name', 'اسم العميل', /(اسم العميل|^العميل\s*\/)/, /(السيد|السيده) ?\/ ?\S+ \S+/, 'critical');
    var visit = required('visit-date', 'تاريخ الزيارة', /(تاريخ الزياره( الميدانيه)?)/, /(تمت? زيار|قمنا بزياره)[^\n]*\d{1,2}\s*[\/\-]\s*\d{1,2}/, 'critical');
    required('branch', 'الفرع', /^(اسم )?الفرع|^فرع(?=\s*[:\/])/, /(^|\s)فرع \S+/, 'important');
    required('officer', 'اسم القائم بالزيارة', /(القائم(ه)? بالزياره( من (اداره المخاطر))?|مسئول المخاطر|مسؤول المخاطر|اسم الموظف)/, null, 'critical');
    var activity = required('activity', 'النشاط', /(النشاط (الاساسي|الرئيسي)|نوع النشاط|^النشاط(?=\s*[:\/]))/, /(يعمل (في|ب)|نشاط العميل)/, 'critical');
    if (!has(/(عميل جديد|عميل تجديد|تجديد|اول تعامل|اول مره|(حاله|الحاله)( العميل)?\s*:\s*\S)/)) {
      add('client-status', 'important', 'customer', 'حالة العميل غير محددة', 'لم يُذكر إن كان العميل جديداً أم تجديداً.', null, 'basic');
    }
    var renewalLine = find(/(عميل تجديد|الحاله\s*:\s*تجديد)/)[0];
    if (renewalLine && !has(/(قيمه التجديد|التمويل السابق|القرض السابق|تقييم العمليات|سابقه التعامل|التزامه بالسداد)/)) {
      add('renewal-history', 'important', 'customer', 'تجديد بدون بيانات التعامل السابق', 'العميل تجديد ولم تُذكر قيمة التجديد أو تقييم العمليات أو سلوك السداد السابق.', renewalLine);
    }

    var visitDate = null;
    if (visit && visit.value) {
      var vd = parseDate(visit.value);
      if (!vd) add('visit-date-format', 'important', 'customer', 'تاريخ الزيارة غير مقروء', 'اكتب التاريخ بصيغة يوم/شهر/سنة.', visit.line);
      else if (!vd.date) add('visit-date-invalid', 'important', 'consistency', 'تاريخ الزيارة غير صحيح', 'التاريخ «' + vd.raw + '» غير موجود في التقويم.', visit.line);
      else {
        visitDate = vd.date;
        var end = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
        if (vd.date >= end) add('visit-date-future', 'important', 'consistency', 'تاريخ الزيارة في المستقبل', 'راجع التاريخ المكتوب.', visit.line);
      }
    }

    lines.forEach(function (l) {
      var id = l.c.match(/(الرقم القومي|رقم قومي|بطاقه رقم)\D{0,10}(\d[\d ]{6,20}\d)/);
      if (id && id[2].replace(/ /g, '').length !== 14) add('national-id', 'important', 'consistency', 'الرقم القومي ليس 14 رقماً', 'عدد الأرقام المكتوبة ' + id[2].replace(/ /g, '').length + '.', l);
      var ph = l.c.match(/(موبايل|محمول|تليفون|هاتف)\D{0,10}(\d[\d ]{6,18}\d)/);
      if (ph && /^01/.test(ph[2]) && ph[2].replace(/ /g, '').length !== 11) add('phone', 'important', 'consistency', 'رقم المحمول ليس 11 رقماً', 'راجع رقم الهاتف.', l);
    });

    // ───── Guarantors ─────
    var guarantors = [], byName = {};
    function addGuarantor(rawName, line, ordinal) {
      var raw = String(rawName || '').trim();
      var rel = false;
      // Relation stated BEFORE the name: "شقيق العميل خالد احمد علي",
      // "اخو العميل ويدعى / خالد احمد علي". Strip it from the candidate name.
      var pre = raw.match(new RegExp('^(?:ال)?' + REL_TOKEN_SRC + '(?:ه|ها|ته|تها)?\\s+(?:العميل|الضامن|الضامنه)(?:\\s+(?:ويدعى|وتدعى|يدعى|تدعى|ويسمى|يسمى|اسمه|اسمها))?\\s*[:\\/\\-–—،]?\\s*(.+)$'));
      if (pre && pre[1].split(' ').filter(Boolean).length >= 2) { rel = true; raw = pre[1].trim(); }
      var parts = raw.split(/\s*(?:[\-–—(،]|صله القرابه\s*:?)\s*/);
      var candidate = (parts[0] || '').trim();
      var restText = parts.slice(1).join(' ');
      // Colon form: "خالد احمد علي : شقيق العميل".
      var colonAt = candidate.indexOf(':');
      if (colonAt > 0) {
        restText = candidate.slice(colonAt + 1) + ' ' + restText;
        candidate = candidate.slice(0, colonAt).trim();
      }
      // Relation stated after the name with no separator: "خالد احمد علي وهو شقيق العميل".
      var suffix = candidate.match(new RegExp('^(.*\\S)\\s+(?:وهو|وهي)?\\s*(?:[:\\-–—،]\\s*)?(?:ال)?' + REL_TOKEN_SRC + '(?:ه|ها|ته|تها)?(?:\\s+(?:العميل|الضامن|الضامنه|الضمان))?\\s*$'));
      if (suffix && suffix[1].split(' ').filter(Boolean).length >= 2) {
        rel = true;
        restText = candidate.slice(suffix[1].length) + ' ' + restText;
        candidate = suffix[1].trim();
      }
      var name = candidate.replace(/[:.]+$/, '').trim();
      if (name.split(' ').length < 2 || /\d|سجل|ائتماني|لا يوجد|صله/.test(name)) return;
      // A concrete relation word anywhere in the remainder (a bare "صلة" states nothing).
      if (!rel) rel = RELATIONS.test(restText) || RELATIONS.test(raw.slice(raw.indexOf(name) + name.length));
      var g = byName[name];
      if (g) {
        g.relation = g.relation || rel;
        g.occurrences.push(line);
        // Only a second entry for the same person inside the guarantors list itself is a
        // probable duplicate. Mentions in the guarantor's credit section or in the
        // relationship result are legitimate references to the same person, not duplicates.
        if (line.section === 'guarantors' && g.occurrences.some(function (o) { return o !== line && o.section === 'guarantors'; })) {
          add('guarantor-duplicate', 'important', 'guarantors', 'احتمال تكرار الضامن: ' + name,
            'احتمال تكرار: الاسم «' + name + '» ظهر في قائمة الضامنين مرتين كسجلين منفصلين — الأول في السطر ' + g.line.no + ': «' + g.line.raw.trim().slice(0, 80) + '»، والثاني في السطر ' + line.no + ': «' + line.raw.trim().slice(0, 80) + '». إن لم يكونا شخصين مختلفين يحملان الاسم نفسه، فتحقق إن كان أحد السجلين كُتب مرتين بالخطأ. مجرد ذكر الضامن نفسه في سجله الائتماني أو في نتيجة الفحص لا يُعد تكراراً.', line);
        }
        if (!g.ordinal) g.ordinal = ordinal;
        return;
      }
      byName[name] = { name: name, relation: rel, line: line, section: line.section, ordinal: ordinal, occurrences: [line] };
      guarantors.push(byName[name]);
    }
    lines.forEach(function (l, i) {
      var m = l.c.match(/^(?:اسم )?(?:ال)?(?:ضامن|كفيل)(?:\s*(?:الاول|الثاني|الثالث|الرابع|الخامس|\d))?\s*[:\/]\s*(.+)$/);
      if (m) { addGuarantor(m[1], l, l.g); return; }
      var numbered = /^\d{1,2}\s*[.)\-]/.test(l.n);
      if (l.section === 'guarantors' && !l.heading && (numbered || /[\-–—]/.test(l.c))) addGuarantor(l.c, l, 0);
      else if (l.section === 'guarantorCredit' && numbered && i && lines[i - 1].heading) addGuarantor(l.c, l, l.g);
    });
    var saysNoGuarantor = has(/(بدون ضامن|بدون ضمان|لا يوجد ضامن|لا يوجد ضمان)/);
    if (!guarantors.length && !saysNoGuarantor) {
      add('no-guarantor', 'important', 'guarantors', 'لم يتم التعرف على أي ضامن', 'إن كان التمويل بضامن فاذكر اسمه وصلته بالعميل، وإن كان بدون ضامن فاذكر ذلك صراحة.', null, 'guarantors');
    }
    // A guarantor's relationship counts as clearly stated when it is written in his
    // own entry (any wording/order), or in any other line that names him together
    // with a concrete relation, or — for a sole guarantor — in a line that clearly
    // links "الضامن" to "العميل" with that relation. Checked AFTER the relationship
    // section is parsed so a clear statement there suppresses the finding.
    function hasClearGuarantorRelation(g) {
      if (g.relation) return true;
      for (var li = 0; li < lines.length; li++) {
        var c = lines[li].c;
        var idx = c.indexOf(g.name);
        if (idx >= 0) {
          var before = c.slice(Math.max(0, idx - 60), idx);
          var after = c.slice(idx + g.name.length, idx + g.name.length + 60);
          if (RELATIONS.test(after)) return true;
          if (REL_END.test(before)) return true;
          // Explicit statement that there is no kinship for this named person.
          var noKin = /(لا (توجد|يوجد)|عدم وجود|انعدام)[^\n]{0,20}(صله قرابه|قرابه)|ليس (هناك )?(قريب|صله قرابه)|غير قريب|لا تربطهما (صله قرابه|قرابه)/;
          if (noKin.test(after) || noKin.test(before)) return true;
        }
      }
      if (guarantors.length === 1) {
        var linkRe = new RegExp('(?:الضامن|الكفيل)[^\\n]{0,40}(?:ال)?' + REL_TOKEN_SRC + '[^\\n]{0,30}العميل|(?:ال)?' + REL_TOKEN_SRC + '[^\\n]{0,30}(?:الضامن|الكفيل)[^\\n]{0,30}العميل|(صله|قرابه)[^\\n]{0,30}(?:الضامن|الكفيل)[^\\n]{0,30}بالعميل[^\\n]{0,30}(?:ال)?' + REL_TOKEN_SRC);
        var noneRe = /((لا (توجد|يوجد)|عدم وجود|انعدام)[^\n]{0,20}(صله قرابه|قرابه)|ليس (هناك )?(قريب|صله قرابه))[^\n]{0,40}(العميل|الضامن)|(العميل|الضامن)[^\n]{0,40}((لا (توجد|يوجد)|عدم وجود|انعدام)[^\n]{0,20}(صله قرابه|قرابه)|ليس (هناك )?(قريب|صله قرابه))/;
        for (var lj = 0; lj < lines.length; lj++) {
          var lc = lines[lj].c;
          if (linkRe.test(lc) || noneRe.test(lc)) return true;
        }
      }
      return false;
    }
    guarantors.forEach(function (g) {
      if (client && client.value && normalize(client.value).indexOf(g.name) === 0) {
        add('guarantor-is-client', 'important', 'consistency', 'اسم الضامن مطابق لاسم العميل', 'راجع اسم الضامن «' + g.name + '».', g.line);
      }
    });

    // ───── Credit records ─────
    var records = [], rec = null;
    var recStart = /^(الشركه|البنك|الجهه|اسم الجهه|اسم البنك|اسم الشركه|جهه التمويل)\s*[:\/]/;
    lines.forEach(function (l) {
      if (rec && (l.heading || l.section !== rec.section || l.g !== rec.g)) rec = null;
      if (recStart.test(l.c)) {
        rec = { line: l, section: l.section, g: l.g, lines: [] };
        records.push(rec);
      }
      if (rec) rec.lines.push(l);
    });
    function recValue(r, re) {
      for (var i = 0; i < r.lines.length; i++) {
        var m = r.lines[i].c.match(re);
        if (m) {
          var text = r.lines[i].c.slice(m.index + m[0].length);
          // Label on its own line with the value on the next (unlabelled) line.
          if (!text.trim() && i + 1 < r.lines.length && r.lines[i + 1].c && !/:/.test(r.lines[i + 1].c)) text = r.lines[i + 1].c;
          return { line: r.lines[i], text: text };
        }
      }
      return null;
    }
    records.forEach(function (r) {
      var name = valueAfter(r.line, recStart) || 'جهة غير مسماة';
      var label = name.slice(0, 50);
      var amount = recValue(r, /(مبلغ (القرض|التمويل|الممنوح)|قيمه (القرض|التمويل|الممنوح)|المبلغ|قرض بقيمه|تمويل بقيمه)\s*[:\/]?/);
      var inst = recValue(r, /(قسط( شهري)?|القسط( الشهري)?|الدفعه الشهريه|دفعه شهريه|السداد الشهري|المدفوع شهريا)\s*[:\/]?/);
      var date = recValue(r, /(تاريخ (المنح|القرض|التمويل|الاستلام|الصرف)|منح في|تاريخ صرف)\s*[:\/]?/);
      var delay = recValue(r, /((ايام )?(التاخير|التاخيرات|تاخير)( \(ايام\))?)\s*[:\/]?/);
      // Each field is judged independently for THIS record only, and in its own
      // valid formats (numeric, dotted, or Arabic month-name dates; "ألف" amounts).
      var dateParsed = date ? parseDate(date.text) : null;
      var datePresent = !!date && (!!dateParsed ||
        /\d/.test(date.text) && /(يناير|فبراير|مارس|ابريل|مايو|يونيو|يوليو|اغسطس|سبتمبر|اكتوبر|نوفمبر|ديسمبر)/.test(date.text));
      var missing = [];
      if (!amount || firstNumber(amount.text) === null) missing.push('مبلغ القرض');
      if (!inst || firstNumber(inst.text) === null) missing.push('القسط الشهري');
      if (!datePresent) missing.push('تاريخ المنح');
      if (missing.length) {
        var whoTxt = r.section === 'clientCredit' ? 'للعميل' :
          r.section === 'guarantorCredit' ? ('للضامن' + (r.g ? ' ' + ORDINALS[r.g - 1] : '')) : '';
        var rf2 = add('record-fields', 'important', 'credit',
          'بيانات ناقصة في سجل' + (whoTxt ? ' ' + whoTxt : '') + ': ' + label,
          'الناقص في هذا السجل فقط: ' + missing.join('، ') + '.', r.line);
        if (rf2) { rf2.missingFields = missing.slice(); rf2.recordWho = whoTxt; rf2.recordLabel = label; }
      }
      if (date) {
        var d = parseDate(date.text);
        if (d && !d.date) add('record-date', 'important', 'consistency', 'تاريخ منح غير صحيح', 'التاريخ «' + d.raw + '» غير موجود في التقويم.', date.line);
        else if (d && d.date > (visitDate || today)) add('record-date-future', 'important', 'consistency', 'تاريخ منح بعد تاريخ الزيارة', 'راجع تاريخ المنح أو تاريخ الزيارة.', date.line);
      }
      var a = amount && parseNumbers(amount.text), p = inst && firstNumber(inst.text);
      r.installment = p || 0;
      r.isGuarantee = /ضامن|كفيل/.test(r.line.c);
      // Identifying details kept for duplicate detection: a repeated bank name alone
      // proves nothing, so amount/installment/date/facility type are compared too.
      var typeM = name.match(/\(([^)]*)\)/);
      r.facilityType = typeM ? normalize(typeM[1]).replace(/^[:\/\s]+|[:\/\s]+$/g, '') : '';
      r.bankKey = normalize(name.replace(/\([^)]*\)/g, ' ')).replace(/^[:\/\s]+/, '').trim();
      r.amountVal = a && a.length ? a[0] : null;
      r.termMonths = a && a.length > 1 ? a[1] : null;
      r.dateKey = '';
      if (date) { var pd = parseDate(date.text); r.dateKey = normalize(pd ? pd.raw : date.text).replace(/\s+/g, ''); }
      var note = recValue(r, /(ملاحظات)\s*[:\/]?/);
      r.noteKey = note ? normalize(note.text).replace(/^[:\/\s\-–—]+/, '').replace(/^[—\-–]\s*/, '').trim() : '';
      if (r.noteKey === '—') r.noteKey = '';
      if (a && a.length && p) checkPlan(a, p, inst.line);
      var days = delay && firstNumber(delay.text);
      r.delayDays = days || 0;
      if (days > 0) add('delay', 'important', 'credit', 'تأخير ' + fmt(days) + ' يوم في سجل: ' + label, 'تأكد أن سبب التأخير وموقف السداد الحالي موضحان في التقرير.', delay.line);
    });
    function checkPlan(amounts, inst, line) {
      var principal = amounts[0], months = amounts[1];
      if (principal && inst >= principal && principal > 1000) {
        add('plan-installment', 'important', 'consistency', 'القسط لا يقل عن أصل المبلغ', 'القسط ' + fmt(inst) + ' والمبلغ ' + fmt(principal) + '.', line);
      } else if (months >= 3 && months <= 120 && principal > 1000) {
        var total = inst * months;
        if (total < principal * 0.99) add('plan-short', 'important', 'consistency', 'إجمالي الأقساط أقل من أصل المبلغ', fmt(inst) + ' × ' + fmt(months) + ' = ' + fmt(total) + ' وهو أقل من ' + fmt(principal) + '.', line);
        else if (total > principal * (1 + 0.6 * months / 12 + 0.1)) add('plan-high', 'important', 'consistency', 'إجمالي الأقساط مرتفع جداً مقارنة بالمبلغ', fmt(inst) + ' × ' + fmt(months) + ' = ' + fmt(total) + ' مقابل أصل ' + fmt(principal) + '. قد يكون خطأ كتابة.', line);
      }
    }
    // One-line plans such as "49,000 / 12 — قسط 4,083".
    lines.forEach(function (l) {
      var m = l.c.match(new RegExp('(' + NUM_SRC + ')\\s*(?:جنيه|ج)?\\s*[\\/\\\\]\\s*(\\d{1,3})(?![\\d\\/\\-])[^\\d]*?قسط[^\\d]*(' + NUM_SRC + ')'));
      if (m) checkPlan([firstNumber(m[1]), Number(m[2])], firstNumber(m[3]), l);
    });

    var noRecord = /(لا يوجد|لا توجد|بدون|ليس (له|لها|لديه))[^\n]{0,15}(سجل|سجلات|تعاملات) ?(ائتماني|ائتمانيه|سابقه)?|لا يوجد (اي ?سكور|i-?score)/i;
    var creditMentioned = records.length || inSection('clientCredit').length || has(noRecord) || has(/(اي ?سكور|i-?score|السجل الائتماني)/i);
    if (!creditMentioned) add('no-credit-history', 'critical', 'credit', 'التاريخ الائتماني للعميل غير مذكور', 'أضف سجلات العميل الائتمانية أو اذكر صراحة أنه لا يوجد سجل.', null, 'clientCredit');

    function creditBlock(list, who, who_key) {
      if (!list.length) return;
      var head = list[0];
      var recs = list.filter(function (l) { return recStart.test(l.c); });
      var none = list.filter(function (l) { return noRecord.test(l.c); });
      var placeholder = list.filter(function (l) { return /لم يتم ادخال سجلات/.test(l.c); });
      if (recs.length && none.length) add('record-contradiction', 'important', 'consistency', 'تعارض في السجل الائتماني ' + who, 'كُتب «لا يوجد سجل» مع وجود سجلات في نفس الجزء.', none[0]);
      var body = list.filter(function (l) { return !l.heading && l.c; });
      // Free-form records have no "الشركة:" label; figures or prose still count as content.
      var described = body.some(function (l) { return /(قرض|تمويل|قسط|بنك|شركه|سداد)/.test(l.c); });
      if (placeholder.length || (!recs.length && !none.length && !described)) {
        add('credit-empty-' + who_key, 'critical', who_key === 'client' ? 'credit' : 'guarantors', 'السجل الائتماني ' + who + ' غير مستكمل', 'لا توجد سجلات ولا إفادة بعدم وجود سجل.', placeholder[0] || head);
      }
    }
    creditBlock(inSection('clientCredit'), 'للعميل', 'client');
    var blocks = {};
    inSection('guarantorCredit').forEach(function (l) { (blocks[l.g] = blocks[l.g] || []).push(l); });
    Object.keys(blocks).forEach(function (k) {
      creditBlock(blocks[k], k > 0 ? 'للضامن ' + ORDINALS[k - 1] : 'للضامنين', 'g' + k);
    });
    if (guarantors.length) {
      var numberedBlocks = Object.keys(blocks).filter(function (k) { return k > 0; }).length;
      var inline = find(/(ضامن|ضمان|كفيل)[^\n]*(سكور|سجل|ائتماني)|(سكور|سجل ائتماني)[^\n]*(ضامن|ضمان|كفيل)/).length;
      if (!Object.keys(blocks).length && !inline) {
        add('guarantor-credit', 'critical', 'guarantors', 'السجل الائتماني للضامنين غير مذكور', 'أضف سجل كل ضامن أو اذكر أنه لا يوجد له سجل.', null, 'guarantorCredit');
      } else if (numberedBlocks && numberedBlocks < guarantors.length) {
        add('guarantor-credit-count', 'critical', 'guarantors', 'ضامن بدون سجل ائتماني', 'عدد الضامنين ' + guarantors.length + ' بينما المذكور سجلات ' + numberedBlocks + ' فقط.', null, 'guarantorCredit');
      }
    }
    var delayed = records.filter(function (r) { return r.delayDays > 0; });
    var cleanClaim = find(/(لا (يوجد|توجد)( اي)? (تاخير|تاخيرات|تعثر|مديونيات متعثره|متاخرات)|منتظم في السداد|ملتزم بالسداد)/)[0];
    if (delayed.length && cleanClaim) {
      add('delay-contradiction', 'important', 'consistency', 'تعارض بين إفادة الانتظام والتأخيرات المسجلة', 'يوجد سجل بتأخير ' + fmt(delayed[0].delayDays) + ' يوم مع عبارة تفيد بعدم وجود تأخير أو تعثر.', cleanClaim);
    }

    // ───── Duplicate information (credit records and itemised entries) ─────
    // A repeated bank name, label, heading or sentence is NOT a duplicate. Information is
    // flagged only when several identifying details match for the same person/section and
    // no stated detail conflicts. Wording stays cautious ("احتمال تكرار") because two
    // genuinely separate facilities could in principle share a bank and an amount.
    function recSummary(r) {
      var parts = [valueAfter(r.line, recStart) || 'جهة غير مسماة'];
      if (r.amountVal !== null && r.amountVal !== undefined) parts.push('مبلغ ' + fmt(r.amountVal) + (r.termMonths ? ' / ' + r.termMonths : ''));
      if (r.installment) parts.push('قسط ' + fmt(r.installment));
      if (r.dateKey) parts.push('تاريخ منح ' + r.dateKey);
      return parts.join(' — ').slice(0, 120);
    }
    records.forEach(function (r2, j) {
      for (var i = 0; i < j; i++) {
        var r1 = records[i];
        // Same owner only: a facility mentioned again under another person/section is a reference, not a duplicate record.
        if (r1.section !== r2.section || r1.g !== r2.g) continue;
        if (!r1.amountVal || r1.amountVal !== r2.amountVal) continue; // the amount must match; the bank name alone never counts
        var pairs = [[r1.bankKey, r2.bankKey], [r1.installment, r2.installment], [r1.dateKey, r2.dateKey], [r1.facilityType, r2.facilityType]];
        var matches = 1, conflicts = 0; // the matching amount already counted
        pairs.forEach(function (fd) {
          if (fd[0] && fd[1]) { if (fd[0] === fd[1]) matches++; else conflicts++; }
        });
        if (r1.termMonths && r2.termMonths && r1.termMonths !== r2.termMonths) conflicts++;
        if (r1.noteKey && r2.noteKey && r1.noteKey !== r2.noteKey) conflicts++;
        if (conflicts || matches < 3) continue;
        var who = r2.section === 'guarantorCredit' ? 'للضامن ' + (r2.g ? ORDINALS[r2.g - 1] : '') :
          r2.section === 'clientCredit' ? 'للعميل' : '';
        add('duplicate-record', 'important', 'credit', 'احتمال تكرار سجل ائتماني: ' + (valueAfter(r2.line, recStart) || 'جهة غير مسماة').slice(0, 50),
          'احتمال تكرار: ظهر السجل نفسه مرتين' + (who ? ' ' + who : '') + ' — الأول في السطر ' + r1.line.no + ': «' + recSummary(r1) + '»، والثاني في السطر ' + r2.line.no + ': «' + recSummary(r2) + '». تتطابق الجهة والمبلغ' +
          (r1.installment && r2.installment ? ' والقسط' : '') + (r1.dateKey ? ' والتاريخ' : '') +
          ' ولا تختلف أي من البيانات المذكورة في السجلين، فتحقق إن كان سجلاً واحداً كُتب مرتين أم تسهيلين منفصلين متطابقين فعلاً. تكرار اسم البنك وحده لم يُحتسب تكراراً.', r2.line);
        break;
      }
    });

    // Itemised money entries (expenses, income, assets, liabilities, obligations, ...):
    // the label AND the amount (and any stated detail) must match within the same section.
    var recordLineNos = {};
    records.forEach(function (r) { r.lines.forEach(function (l) { recordLineNos[l.no] = 1; }); });
    function stripNums(s) {
      return normalize(String(s).replace(/\d[\d,٬.٫]*\d|\d+/g, ' ').replace(/(جنيه|جنيها|جنيهات)/g, ' '))
        .replace(/[^\u0621-\u064A0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
    }
    var itemEntries = [];
    lines.forEach(function (l) {
      if (l.heading || !l.c || recordLineNos[l.no]) return;
      // Credit/guarantor records are handled above; the relationship section holds references to other people's facilities.
      if (l.section === 'guarantors' || l.section === 'guarantorCredit' || l.section === 'clientCredit' || l.section === 'relationship') return;
      var label = '', detail = '', amount = null, key = '';
      var cm = l.c.match(/^([^:\d]{2,60}):\s*(.+)$/);
      if (cm) {
        label = cm[1].trim();
        amount = firstNumber(cm[2]);
        detail = stripNums(cm[2]);
        key = stripNums(label + ' ' + detail);
      } else {
        // Colon-less short entry such as "ايجار المحل 2,000 شهريا". Prose sentences never qualify.
        var words = l.c.split(/\s+/).filter(Boolean);
        if (words.length < 2 || words.length > 10 || /[.!؟?؛]\s*$/.test(l.c)) return;
        amount = firstNumber(l.c);
        label = '';
        detail = '';
        key = stripNums(l.c);
      }
      if (amount === null || amount < 100) return;
      var labelText = label || l.c;
      if (/(اجمالي|مجموع|صافي|عدد|كود|رقم|تاريخ|مده|نسبه)/.test(labelText)) return;
      // Basic-data fields legitimately restated elsewhere in the report are references, not duplicate entries.
      if (/(اسم العميل|تاريخ الزياره|القائم بالزياره|مسئول المخاطر|النشاط الاساسي|النشاط الرئيسي|عنوان النشاط|موقع النشاط|الرقم القومي)/.test(labelText)) return;
      itemEntries.push({ line: l, label: label, detail: detail, amount: amount, key: key, scope: l.section });
    });
    itemEntries.forEach(function (e2, j) {
      for (var i = 0; i < j; i++) {
        var e1 = itemEntries[i];
        if (e1.scope !== e2.scope || e1.amount !== e2.amount) continue;
        var detailConflict = !!(e1.detail && e2.detail && e1.detail !== e2.detail);
        var sameLabel = !!(e1.label && e1.label === e2.label);
        if (detailConflict) continue;
        if (e1.key !== e2.key && !sameLabel) continue;
        add('duplicate-entry', 'important', e2.line.section === 'obligations' ? 'credit' : 'finance',
          'احتمال تكرار بند: ' + (e2.label || e2.line.c.slice(0, 50)),
          'احتمال تكرار: ورد البند نفسه مرتين في قسم «' + SECTIONS[e2.line.section] + '» — الأول في السطر ' + e1.line.no + ': «' + e1.line.raw.trim().slice(0, 80) + '»، والثاني في السطر ' + e2.line.no + ': «' + e2.line.raw.trim().slice(0, 80) + '». يتطابق اسم البند وقيمته' +
          (e1.detail && e1.detail === e2.detail ? ' وتفاصيله المذكورة' : '') +
          '، فتحقق إن كان بنداً واحداً كُتب مرتين أم بندين منفصلين لهما القيمة نفسها. تكرار الاسم أو الوصف وحده دون تطابق القيمة لم يُحتسب تكراراً.', e2.line);
        break;
      }
    });

    // ───── Monthly obligations ─────
    var oblig = inSection('obligations'), declared = null, parts = [], totalLine = null;
    oblig.forEach(function (l) {
      var m = l.c.match(/^([^:\d]{2,60}):\s*(.*)$/);
      if (!m) return;
      var nums = parseNumbers(m[2]);
      if (/(اجمالي|مجموع)/.test(m[1])) { if (nums.length) { declared = nums[0]; totalLine = l; } return; }
      if (!/(العميل|زوج|النشاط|شركاء|اسره|والد|ابن|اخ)/.test(m[1])) return;
      if (!m[2].trim()) {
        if (/^العميل/.test(m[1])) add('obligation-empty', 'critical', 'credit', 'التزامات العميل الشهرية فارغة', 'اكتب القيمة أو «لا يوجد».', l);
        return;
      }
      if (!nums.length) return;
      var v = /\+/.test(m[2]) ? m[2].split('+').reduce(function (s, p) { return s + (firstNumber(p) || 0); }, 0) : nums[0];
      parts.push({ label: m[1].trim(), value: v, line: l });
    });
    var sum = parts.reduce(function (s, p) { return s + p.value; }, 0);
    if (declared !== null && parts.length && differs(declared, sum)) {
      add('obligation-total', 'important', 'consistency', 'إجمالي الالتزامات لا يطابق البنود',
        'المكتوب ' + fmt(declared) + ' بينما مجموع البنود ' + fmt(sum) + ' (' + parts.map(function (p) { return p.label + ' ' + fmt(p.value); }).join(' + ') + ').', totalLine);
    }
    if (!has(/(التزام|مديونيه|مديونيات|اقساط شهريه|قسط شهري)/)) {
      add('no-obligations', 'critical', 'credit', 'الالتزامات الشهرية غير مذكورة', 'اذكر التزامات العميل الشهرية أو أنه لا توجد التزامات.', null, 'obligations');
    }
    var ownInst = records.filter(function (r) { return r.section === 'clientCredit' && !r.isGuarantee; })
      .reduce(function (s, r) { return s + r.installment; }, 0);
    var clientPart = parts.filter(function (p) { return /العميل/.test(p.label); })[0];
    if (clientPart && ownInst && clientPart.value < ownInst && differs(clientPart.value, ownInst)) {
      add('obligation-records', 'important', 'consistency', 'التزام العميل أقل من مجموع أقساط سجله',
        'المكتوب ' + fmt(clientPart.value) + ' ومجموع أقساط السجلات ' + fmt(ownInst) + '. تأكد إن كانت بعض القروض منتهية ووضح ذلك.', clientPart.line);
    }

    // ───── Other itemised totals ─────
    lines.forEach(function (l, i) {
      if (l.section === 'obligations') return;
      var m = l.c.match(/^((?:اجمالي|مجموع)[^:\d]{0,40}):\s*(.+)$/);
      if (!m) return;
      var items = [];
      for (var j = i - 1; j >= 0; j--) {
        var it = lines[j].c.match(/^([^:\d]{2,40}):\s*(\d[^:]*)$/);
        if (!it || lines[j].heading || /(اجمالي|مجموع|صافي|تاريخ|رقم|مده)/.test(it[1])) break;
        items.push(firstNumber(it[2]));
      }
      var stated = firstNumber(m[2]);
      var total = items.reduce(function (s, v) { return s + v; }, 0);
      if (items.length >= 2 && stated !== null && differs(stated, total)) {
        add('sum-total', 'important', 'consistency', 'إجمالي لا يطابق مجموع البنود السابقة', 'المكتوب ' + fmt(stated) + ' ومجموع ' + items.length + ' بنود قبله ' + fmt(total) + '.', l);
      }
    });

    // ───── Income, expenses, repayment capacity ─────
    function money(re) {
      var hits = find(re);
      for (var i = 0; i < hits.length; i++) {
        var m = hits[i].c.match(re);
        var v = firstNumber(hits[i].c.slice(m.index + m[0].length));
        if (v !== null && v >= 100) return { value: v, line: hits[i] };
      }
      return null;
    }
    var income = money(/(اجمالي الدخل|اجمالي الايرادات|الدخل الشهري|الايراد الشهري)/);
    var sales = money(/(المبيعات الشهريه|مبيعات شهريه|اجمالي المبيعات)/);
    var daily = money(/(المبيعات اليوميه|مبيعات يوميه|الايراد اليومي|الدخل اليومي)/);
    var expenses = money(/(اجمالي المصروفات|اجمالي المصاريف|المصروفات الشهريه|المصاريف الشهريه|المصروفات|المصاريف)/);
    var net = money(/(صافي الدخل|صافي الربح|صافي الارباح|صافي الايراد)/);

    if (!has(/(الدخل|دخل شهري|ايراد|مبيعات|ربح|ارباح|مكسب)/)) add('no-income', 'critical', 'finance', 'لا توجد بيانات دخل أو مبيعات', 'لا يمكن مراجعة القدرة على السداد بدون الدخل أو المبيعات.', null, 'finance');
    if (!has(/(مصروف|مصاريف|تكاليف|تكلفه التشغيل|ايجار شهري|مرتبات|اجور)/)) add('no-expenses', 'important', 'finance', 'المصروفات غير مذكورة', 'اذكر مصروفات النشاط والأسرة.', null, 'finance');
    if (!net && !has(/(صافي|الربح الشهري|هامش (ال)?ربح|القدره علي السداد)/)) add('no-net', 'important', 'finance', 'صافي الدخل غير محدد', 'لم يظهر صافي الدخل أو هامش الربح أو القدرة على السداد.', null, 'finance');

    if (income && expenses && net && differs(net.value, income.value - expenses.value)) {
      add('net-math', 'important', 'consistency', 'صافي الدخل لا يطابق الدخل ناقص المصروفات',
        fmt(income.value) + ' − ' + fmt(expenses.value) + ' = ' + fmt(income.value - expenses.value) + ' بينما المكتوب ' + fmt(net.value) + '.', net.line);
    }
    var gross = income || sales;
    if (gross && net && net.value > gross.value) add('net-over-gross', 'important', 'consistency', 'صافي الربح أكبر من إجمالي الدخل أو المبيعات', fmt(net.value) + ' أكبر من ' + fmt(gross.value) + '.', net.line);
    if (daily && sales && (sales.value < daily.value * 20 * 0.95 || sales.value > daily.value * 31 * 1.05)) {
      add('daily-monthly', 'important', 'consistency', 'المبيعات اليومية لا تتناسب مع الشهرية', fmt(daily.value) + ' يومياً تعادل من ' + fmt(daily.value * 20) + ' إلى ' + fmt(daily.value * 31) + ' شهرياً، والمكتوب ' + fmt(sales.value) + '.', sales.line);
    }

    var finalLines = inSection('final');
    var proposed = null;
    finalLines.forEach(function (l) {
      var m = l.c.match(new RegExp('قسط( شهري)?( قدره)?\\s*[:\\-]?\\s*(' + NUM_SRC + ')'));
      if (m && !proposed) proposed = { value: firstNumber(m[3]), line: l };
    });
    if (proposed && net) {
      var existing = declared !== null ? declared : sum;
      if (existing + proposed.value > net.value) {
        add('capacity', 'important', 'finance', 'الالتزامات مع القسط المقترح تتجاوز صافي الدخل',
          'الالتزامات ' + fmt(existing) + ' + القسط ' + fmt(proposed.value) + ' = ' + fmt(existing + proposed.value) + ' وصافي الدخل ' + fmt(net.value) + '. راجع الأرقام؛ القرار يظل لك.', proposed.line);
      }
    }

    // ───── Credit-policy completeness checks (quality only — never approval rules) ─────
    // A. NEW files only, requested financing above EGP 200,000 up to EGP 292,000
    // inclusive: remind to review availability of the commercial register OR the
    // tax card (never both). Renewal files are exempt from this rule, and an
    // unknown file type is never assumed to be new. Merely mentioning (or
    // requesting) a document does not count as reviewing it. This is a reminder
    // to review the document — never an automatic credit decision.
    function addFinancingCandidate(v, line) {
      if (v === null || v === undefined) return;
      if (!financingCandidates.some(function (c) { return c.value === v && c.line.no === line.no; })) financingCandidates.push({ value: v, line: line });
    }
    var financingCandidates = [];
    lines.forEach(function (l) {
      var labelled = l.c.match(/(المبلغ المقترح|مبلغ التمويل المقترح|قيمه التمويل المقترح|التمويل المطلوب|المبلغ المطلوب)\s*[:\/]?\s*(.*)$/);
      if (labelled) addFinancingCandidate(firstNumber(labelled[2]), l);
      var opsAmount = l.c.match(/^تقييم العمليات\s*[:\/]?\s*(.*)$/);
      if (opsAmount) addFinancingCandidate(firstNumber(opsAmount[1]), l);
      if (l.section === 'final') {
        var plan = l.c.match(new RegExp('(' + NUM_SRC + ')\\s*(?:جنيه)?\\s*(?:/|\\\\|\\-)\\s*(\\d{1,3})(?![\\d\\/\\-])'));
        if (plan) addFinancingCandidate(firstNumber(plan[1]), l);
        var amt = l.c.match(/(المبلغ|مبلغ التمويل|قيمه التمويل|مبلغ القرض)\s*[:\/]?\s*(\d.*)$/);
        if (amt) addFinancingCandidate(firstNumber(amt[2]), l);
      }
    });
    var docPhrase = '(?:السجل التجاري|سجل تجاري|البطاقه الضريبيه|بطاقه الضريبيه|بطاقه ضريبيه)';
    var reviewVerb = '(?:مراجع|فحص|اطلاع|اطلع|تحقق|معاين|راجع|شاهد)';
    var docReviewed = new RegExp(reviewVerb + '[^\\n]{0,80}' + docPhrase).test(all) ||
      new RegExp(docPhrase + '[^\\n]{0,80}' + reviewVerb).test(all);
    // File type from the report context (status field, Operations Evaluation,
    // renewal amount, or equivalent Arabic wording anywhere). A renewal signal
    // always wins over a new-file signal: never assume a renewal is new, and
    // never treat an unknown type as new.
    var renewalSignal = /(عميل تجديد|ملف تجديد|عميل مجدد|ملف مجدد|حاله تجديد|(?:الحاله|نوع العميل|تصنيف العميل)\s*[:\/]\s*تجديد|تجديد (?:العميل|الملف)|اعاده تجديد|تجديدي|قيمه التجديد\s*[:\/]\s*\S|تقييم العمليات\s*[:\/]\s*(?:عميل\s+)?تجديد)/.test(all);
    var newFileSignal = /(عميل جديد|ملف جديد|عميل مستجد|ملف مستجد|حاله جديده|حاله جديد|(?:الحاله|نوع العميل|تصنيف العميل)\s*[:\/]\s*جديد(?:ه)?(?=$|[\s\/\-،])|اول تعامل|اول مره|تعامل اول|فتح ملف جديد|تقييم العمليات\s*[:\/]\s*(?:عميل\s+)?جديد(?:ه)?(?=$|[\s\/\-،]))/.test(all);
    var isNewFile = newFileSignal && !renewalSignal;
    var largeCandidate = null;
    for (var ci = 0; ci < financingCandidates.length; ci++) {
      var cv = financingCandidates[ci].value;
      if (cv > 200000 && cv <= 292000) { largeCandidate = financingCandidates[ci]; break; }
    }
    if (largeCandidate && isNewFile && !docReviewed) {
      add('doc-review-large-financing', 'important', 'docs', 'مراجعة السجل التجاري أو البطاقة الضريبية غير مذكورة لتمويل ' + fmt(largeCandidate.value),
        'راجع توافر السجل التجاري أو البطاقة الضريبية للملف الجديد.', largeCandidate.line);
    }

    // B. Seasonal financing (all amounts). Only loans the report itself identifies as seasonal
    // (or livestock financing) are checked; ordinary loans are never treated as seasonal.
    function isSeasonalText(c) {
      return /(تمويل|قرض)[^\n]{0,40}موسم/.test(c) || /موسم[^\n]{0,40}(تمويل|قرض|زراع|حصاد|تربيه|مواشي)/.test(c) ||
        /نشاط موسمي|دوره موسميه|موسم زراعي/.test(c);
    }
    var seasonalLines = lines.filter(function (l) { return isSeasonalText(l.c); });
    var livestockLines = lines.filter(function (l) { return /(مواشي|ماشيه|رؤوس|رءوس|روس|ثروه حيوانيه|ابقار|جاموس|اغنام|ماعز)/.test(l.c); });
    var livestockFinancing = /(تمويل|قرض)[^\n]{0,30}(مواشي|ماشيه|ثروه حيوانيه|ابقار|جاموس|اغنام|ماعز)/.test(all) || /(مواشي|ماشيه|ثروه حيوانيه|ابقار|جاموس|اغنام|ماعز)[^\n]{0,30}(تمويل|قرض)/.test(all);
    var NUMWORD = '(?:احد عشر|اثنا عشر|واحد|واحده|اثنان|اثنتان|اثنين|ثلاثه|ثلاث|اربعه|اربع|خمسه|خمس|خمسون|خمسين|سته|ست|سبعه|سبع|ثمانيه|ثمان|تسعه|تسع|عشره|عشر|عشرون|عشرين|ثلاثون|مائه|مئه)';
    if ((seasonalLines.length || livestockFinancing) && livestockLines.length) {
      // Only a count the report ties to the inspection itself counts. A general
      // ownership/inventory figure ("يمتلك 50 رأس ماشية") is not an inspected
      // count unless the report clearly says those heads were inspected.
      var HEAD_UNIT = '(?:رأس|راس|رؤوس|رءوس|روس)';
      var inspectedPatterns = [
        new RegExp('(?:معاين|فحص|مشاهد|عاين|شاهد|اطلع)[^\\n0-9]{0,60}(?:\\d[\\d,]*|' + NUMWORD + ')\\s*' + HEAD_UNIT),
        new RegExp('\\d[\\d,]*\\s*' + HEAD_UNIT + '[^\\n]{0,50}(?:تمت? معاينتها|تمت? مشاهدتها|تم فحصها|فحصها|معاينته|شاهدناها|عايناها)'),
        new RegExp('(?:عدد الرؤوس|عدد الروس)[^\\n]{0,40}(?:معاين|مشاهد|مفحوص)[^\\n]{0,30}(?:\\d|' + NUMWORD + ')'),
        new RegExp('(?:تم عد|عد|جرد)(?=\\s*\\d)[^\\n]{0,30}\\d[\\d,]*\\s*' + HEAD_UNIT),
        new RegExp('\\d[\\d,]*\\s*' + HEAD_UNIT + '[^\\n]{0,40}المعاين')
      ];
      var hasInspectedCount = livestockLines.some(function (l) {
        return inspectedPatterns.some(function (re) { return re.test(l.c); });
      });
      if (!hasInspectedCount) {
        // Prefer the inspection sentence (e.g. "تم فحص نشاط المواشي") as the anchor to replace.
        var stockLine = null;
        for (var si = 0; si < livestockLines.length; si++) {
          if (/(فحص|معاينه|زيار|اطلع)/.test(livestockLines[si].c)) { stockLine = livestockLines[si]; break; }
        }
        if (!stockLine) stockLine = livestockLines[0];
        add('seasonal-livestock-count', 'important', 'business', 'عدد رؤوس الماشية المعاينة غير مذكور',
          'اذكر عدد رؤوس الماشية التي تمت معاينتها.', stockLine);
      }
    }
    function holdingWantedText(missing) {
      var parts = missing.map(function (u) { return 'ال' + u; });
      return 'استكمل مساحة الحيازة الزراعية بال' + parts[0].slice(2) + (parts.length > 1 ? ' و' + parts.slice(1).join(' و') : '') + '.';
    }
    var agriLines = lines.filter(function (l) { return /(زراع|محاصيل|فلاح|حيازه زراعيه|ارض زراعيه)/.test(l.c); });
    if (seasonalLines.length && agriLines.length) {
      // The holding area must state feddans, qirats AND sahms. Each unit is
      // checked independently in an area context (either order, any digits);
      // only the missing/unclear units are requested.
      var unitRe = function (forms, dual) {
        // Number before/after the unit, or the dual form itself (فدانان = two feddans).
        return new RegExp('(?:(?:\\d[\\d,.]*|' + NUMWORD + ')\\s*(?:' + forms + '))|(?:(?:' + forms + ')\\s*[:\\/]?\\s*(?:\\d|' + NUMWORD + '))|(?:' + dual + ')');
      };
      var unitDefs = [
        { label: 'فدان', re: unitRe('فدان|فدادين', 'فدانان') },
        { label: 'قيراط', re: unitRe('قيراط|قيراطا', 'قيراطان') },
        { label: 'سهم', re: unitRe('سهم|اسهم', 'سهمان') }
      ];
      function isHoldingLine(l, idx) {
        if (!/(فدان|قيراط|سهم|اسهم)/.test(l.c)) return false;
        if (/(حيازه|مساحه|ارض)/.test(l.c)) return true;
        if (idx > 0 && /(حيازه|مساحه|ارض)/.test(lines[idx - 1].c)) return true;
        return unitDefs.filter(function (u) { return u.re.test(l.c); }).length >= 2;
      }
      var holdingLines = lines.filter(isHoldingLine);
      var missingHolding = unitDefs.filter(function (u) {
        return !holdingLines.some(function (l) { return u.re.test(l.c); });
      }).map(function (u) { return u.label; });
      if (missingHolding.length) {
        var holdingWanted = holdingWantedText(missingHolding);
        var hf = add('seasonal-agricultural-holding', 'important', 'business',
          missingHolding.length === 3 ? 'مساحة الحيازة الزراعية غير مذكورة' : 'مساحة الحيازة الزراعية غير مكتملة',
          holdingWanted, holdingLines[0] || agriLines[0]);
        if (hf) hf.missingHolding = missingHolding.slice();
      }
    }

    // ───── Business inspection ─────
    function need(rule, severity, area, re, title, why, section) {
      if (!has(re)) add(rule, severity, area, title, why, null, section);
    }
    var addr = field(/(عنوان النشاط( الجغرافي)?|موقع النشاط( التفصيلي)?|العنوان)/);
    if (addr && !addr.value) add('address', 'critical', 'business', 'عنوان النشاط فارغ', 'اكتب العنوان التفصيلي للنشاط.', addr.line, 'visit');
    else if (!addr) need('address', 'critical', 'business', /(شارع|قريه|عزبه|ميدان|بجوار|امام|الكائن|مركز \S+)/, 'عنوان النشاط غير مذكور', 'اكتب العنوان التفصيلي للنشاط.', 'visit');
    need('inspection', 'critical', 'business', /(زياره النشاط|تم(ت)? (زياره|معاينه)|بالمعاينه|اثناء الزياره|نتائج الزياره|تفاصيل النشاط|اليه العمل|المحل|الورشه|المصنع|المزرعه|المخزن)/, 'لا يوجد وصف لمعاينة النشاط', 'صف ما تم مشاهدته أثناء الزيارة.', 'visit');
    need('tenure', 'important', 'business', /(منذ|خبره|سنوات|سنه|سنين|عام(ا)? )/, 'عمر النشاط أو الخبرة غير مذكور', 'اذكر منذ متى يعمل العميل في النشاط.', 'visit');
    need('premises', 'important', 'business', /(ملك|مملوك|ايجار|مستاجر|تمليك|حيازه)/, 'حيازة مقر النشاط غير مذكورة', 'اذكر إن كان المقر ملكاً أم إيجاراً ولمن.', 'visit');
    need('stock', 'important', 'business', /(مخزون|بضاعه|بضائع|خامات|معدات|ماكينات|رءوس|روس (مواشي|ماشيه)|مواشي|اصول)/, 'المخزون أو الأصول غير موصوفة', 'صف المخزون أو المعدات وقيمتها التقريبية.', 'visit');
    need('traffic', 'optional', 'business', /(حركه|زبائن|عملاء|اقبال|رواج)/, 'حركة البيع أثناء الزيارة غير موصوفة', 'وصف الحركة يساعد المدير المباشر على تقييم النشاط.', 'visit');
    if (activity && activity.value) {
      var mainAct = field(/(النشاط الرئيسي)/), basicAct = field(/(النشاط الاساسي)/);
      if (mainAct && basicAct && mainAct.value && basicAct.value && mainAct.line !== basicAct.line) {
        var words = function (s) { return s.split(/[\s\/،,\-–]+/).map(function (w) { return w.replace(/^(و)?ال/, ''); }).filter(function (w) { return w.length > 2; }); };
        var other = words(mainAct.value);
        if (!words(basicAct.value).some(function (w) { return other.indexOf(w) >= 0; })) {
          add('activity-mismatch', 'important', 'consistency', 'وصف النشاط مختلف بين موضعين', '«' + basicAct.value.slice(0, 40) + '» في البيانات و«' + mainAct.value.slice(0, 40) + '» في الزيارة.', mainAct.line);
        }
      }
    }

    // ───── Documents, inquiries, final assessment ─────
    need('documents', 'important', 'docs', /(مستند|سجل تجاري|بطاقه ضريبيه|رخصه|عقد|كشف حساب|ايصال|فواتير|حيازه زراعيه)/, 'المستندات غير مذكورة', 'اذكر المستندات المقدمة والمطلوبة.', 'docs');
    var relBody = inSection('relationship');
    var relHeadingPresent = relBody.some(function (l) { return l.heading; });
    function relAfterHeading(l) {
      var ci = l.c.indexOf(':');
      return ci >= 0 ? l.c.slice(ci + 1).trim() : '';
    }
    // Content on following lines, or stated on the heading line itself after ":".
    var relBodyHasContent = relBody.some(function (l) { return (!l.heading && l.c) || (l.heading && relAfterHeading(l)); });
    // Equivalent wordings of a stated relationship result, anywhere in the
    // report: a kinship phrase, the inquiry system, an explicit "no kinship",
    // or a concrete relation linking a person to the customer/guarantor.
    function isRelStatement(l) {
      if (!l.c) return false;
      var c = l.c;
      if (l.heading) { c = relAfterHeading(l); if (!c) return false; }
      if (/(قرابه|الدلتا)/.test(c)) return true;
      if (l.section === 'relationship' && RELATIONS.test(c) && /(العميل|الضامن|الضامنه)/.test(c)) return true;
      if (RELATIONS.test(c) && /(العميل)/.test(c) && /(الضامن|الكفيل|ويدعى|وتدعى|يدعى|تدعى)/.test(c)) return true;
      return false;
    }
    var relExplained = lines.some(isRelStatement);
    if (!relHeadingPresent && !relExplained) {
      add('relationship', 'important', 'docs', 'نتيجة فحص صلة القرابة غير مذكورة', 'اذكر نتيجة الفحص على نظام الشركة.', null, 'relationship');
    }
    if (relBody.length && !relBodyHasContent && !relExplained) {
      add('relationship-empty', 'important', 'docs', 'قسم نتيجة الفحص فارغ', 'العنوان موجود بدون نتيجة.', relBody[0]);
    }

    // ───── Family relationships: standardised presentation ─────
    // Relatives detected in the relationship result are re-presented in one consistent
    // wording and returned in `relationships`. Nothing is invented: a detail the report
    // does not state is shown as "غير مذكور". The financed customer's name, activity,
    // amount and code belong to that financed customer — not to the relative/guarantor.
    var relationships = [], relationshipsText = '';
    (function () {
      // Boundaries keep "عم" from matching inside "عميل/العميل" and "اخ" inside longer words.
      var REL_RAW = /(?:^|[\s/:،\-])(شقيقة|شقيق|أخته|اخته|أخت|اخت|أخوه|اخوه|أخوه|أخو|اخو|أخ|اخ|زوجته|زوجها|زوجة|زوجه|زوج|والدته|والدتها|والدة|والده|والد|ابنته|ابنة|ابنها|ابنه|ابن|بنتها|بنت|عمه|عمته|عم|خاله|خالته|خال|جدته|جدة|جده|جد|حفيده|حفيد|حماه|حماها|حماته|حما|قريبة|قريبه|قريب|نسيب|نسيبه|صهر)(?=$|[\s/:،.\-])/;
      // Base relation only; "whose relative" (العميل / الضامن / الضامنة) is parsed from the
      // text following the relation word so a name is never shown without it.
      var REL_BASE = {
        'شقيق': 'شقيق', 'شقيقه': 'شقيقة', 'اخت': 'شقيقة', 'اخته': 'شقيقة',
        'اخ': 'شقيق', 'اخو': 'شقيق', 'اخي': 'شقيق', 'اخوه': 'شقيق',
        'زوج': 'زوج', 'زوجها': 'زوج', 'زوجه': 'زوجة',
        'والد': 'والد', 'والده': 'والدة', 'والدته': 'والدة',
        'ابن': 'ابن', 'ابنه': 'ابن', 'ابنها': 'ابن', 'ابنته': 'ابنة', 'بنت': 'ابنة', 'بنتها': 'ابنة',
        'عم': 'عم', 'عمه': 'عم', 'عمته': 'عمة', 'خال': 'خال', 'خاله': 'خال', 'خالته': 'خالة',
        'جد': 'جد', 'جده': 'جدة', 'جدته': 'جدة', 'حفيد': 'حفيد', 'حفيده': 'حفيدة',
        'حما': 'حما', 'حماه': 'حما', 'حماها': 'حما',
        'قريب': 'قريب', 'قريبه': 'قريبة', 'نسيب': 'نسيب', 'صهر': 'صهر'
      };
      var FEMALE = { 'شقيقه': 1, 'اخت': 1, 'اخته': 1, 'زوجه': 1, 'والده': 1, 'والدته': 1, 'ابنته': 1, 'عمه': 1, 'خاله': 1, 'قريبه': 1 };
      function cleanName(s) {
        s = String(s || '').split(/\s+-\s+/)[0].split(/\s+(?:وهو|وهي|وهذا|وهذه)\s+/)[0];
        s = s.replace(/\s+(?:ضامن|كفيل|عميل لدينا|صاحب تمويل).*$/, '');
        return s.replace(/[\/,.:؛-]+$/g, '').replace(/\s+/g, ' ').trim();
      }
      function cleanField(s) {
        s = String(s || '').split(/\s+-\s+/)[0].split(/\s+(?:مبلغ|كود العميل|كود|وهو|وهي)\s+/)[0];
        return s.replace(/[\/,.:؛-]+$/g, '').replace(/\s+/g, ' ').trim().slice(0, 50);
      }
      function validName(s) {
        return !!s && s.split(' ').filter(Boolean).length >= 2 && !/\d/.test(s) && s.length <= 60 &&
          !/(نشاط|مبلغ|كود|تمويل فعال|صله قرابه)/.test(normalize(s));
      }
      function fieldAfter(raw, re) {
        var m = raw.match(re);
        if (!m) return '';
        var v = cleanName(m[1]);
        return validName(v) ? v : '';
      }

      var raws = [];
      relBody.forEach(function (l) {
        if (l.heading || !l.raw.trim()) return;
        var t = l.raw.trim().replace(/^[•●▪\-–—*]+\s*/, '').replace(/^\d{1,2}\s*[.)\-–]\s*/, '').trim();
        if (!t) return;
        var starts = REL_RAW.test(t) || /(ويدعى|وتدعى|يدعى|تدعى)/.test(t);
        if (!starts && raws.length && /(نشاط|مبلغ|كود|باسم|ضامن|كفيل|عميل لدينا|تمويل)/.test(normalize(t))) {
          raws[raws.length - 1].text += ' - ' + t; // continuation line carrying the previous relative's details
          return;
        }
        if (starts) raws.push({ text: t, line: l });
      });

      var parsed = [];
      raws.forEach(function (r) {
        var raw = r.text, norm = normalize(raw);
        var relM = raw.match(REL_RAW);
        var relNorm = relM ? normalize(relM[1]) : '';
        var whose = 'العميل';
        if (relM) {
          // Whose relative: the first العميل/الضامن/الضامنة in the head of the phrase
          // after the relation word — also inside chains like "ابن عم الضامن".
          var head = raw.slice(relM.index + relM[0].length).split(/\s+(?:ويدعى|وتدعى|يدعى|تدعى|وهو|وهي|اسمه|اسمها)\s+/)[0];
          var wm = head.match(/(العميل|الضامن|الضامنة|الضامنه)(?=$|[\s/:،.\-])/);
          if (wm) whose = wm[1] === 'الضامنه' ? 'الضامنة' : wm[1];
        }
        var relation = relM ? ((REL_BASE[relNorm] || relM[1].trim()) + ' ' + whose) : 'صلة قرابة بالعميل';
        var name = fieldAfter(raw, /(?:ويدعى|وتدعى|يدعى|تدعى|ويسمى|يسمى)\s*\/?\s*:?\s*([^\-–—،,؛;]+)/) ||
                   fieldAfter(raw, /(?:اسمه|اسمها|الاسم)\s*\/?\s*:?\s*([^\-–—،,؛;]+)/);
        if (!name && relM) {
          var rest = raw.slice(relM.index + relM[0].length);
          // Strip a leading chain of relation/whose words: "ابن عم الضامن خالد...".
          for (var stripN = 0; stripN < 4; stripN++) {
            var stripped = rest.replace(/^\s*(?:لدى|عند|العميل|الضامن|الضامنة|الضامنه|عم|عمه|عمته|خال|خاله|خالته|ابن|ابنه|بنت|زوج|زوجه|والد|والده|اخ|اخت|شقيق|شقيقه|قريب|قريبه)\s+/, '');
            if (stripped === rest) break;
            rest = stripped;
          }
          rest = rest.replace(/^\s*[\/\-:،]\s*/, '');
          var cand = cleanName(rest);
          if (validName(cand)) name = cand;
        }
        if (!name && relM) {
          // Name stated BEFORE the relation: "خالد احمد علي وهو شقيق العميل".
          var beforeRel = raw.slice(0, relM.index).replace(/[\s\-–—,،/]+$/, '')
            .replace(/\s+(?:وهو|وهي)$/, '').replace(/^(?:الضامن|الكفيل)\s+/, '').trim();
          if (beforeRel.split(' ').filter(Boolean).length <= 5 && !/(تبين|بالفحص|نتيجه|يوجد|صله)/.test(normalize(beforeRel))) {
            var cand2 = cleanName(beforeRel);
            if (validName(cand2)) name = cand2;
          }
        }
        if (!name) return;

        var financed = fieldAfter(raw, /(?:تمويل\s*(?:فعال|نشط|قائم)|ضامن[^-\n]{0,40}?|كفيل[^-\n]{0,40}?|عميل\s*(?:لدينا\s*)?)\s+باسم\s*\/?\s*:?\s*([^\-–—،,؛;]+)/) ||
                       fieldAfter(raw, /باسم\s*\/?\s*:?\s*([^\-–—،,؛;]+)/);
        var actM = raw.match(/(?:نشاطه|نشاطها|النشاط|نشاط)\s*\/?\s*:?\s*([^\-–—،,؛;]+)/);
        var activity = actM ? cleanField(actM[1]) : '';
        if (activity.length < 2 || /^(العميل|نشاط)$/.test(activity)) activity = '';
        var amtM = raw.match(/(?:مبلغ\s*(?:التمويل|القرض)?|مبلغه|مبلغها|قيمة التمويل|قيمه التمويل)\s*\/?\s*:?\s*(\d[\d,٬.٫]*\d|\d+)/);
        var amount = amtM ? firstNumber(amtM[1]) : null;
        var codeM = raw.match(/(?:كود العميل|كود|رقم العميل)\s*\/?\s*:?\s*(\d[\d\s]*\d|\d+)/);
        var code = codeM ? codeM[1].replace(/\s+/g, '') : '';

        var nameNorm = normalize(name);
        var asGuarantor = /(ضامن|كفيل)/.test(norm);
        var asCustomer = /(وهو عميل|وهي عميل|عميل لدينا|لديه تمويل|لها تمويل|له تمويل|صاحب تمويل)/.test(norm);
        if (guarantors.some(function (g) { return g.name === nameNorm; })) asGuarantor = true;
        if (client && client.value && normalize(client.value) === nameNorm) asCustomer = true;

        var rec = {
          relation: relation, name: name, female: !!FEMALE[relNorm],
          asGuarantor: asGuarantor, asCustomer: asCustomer, active: /(فعال|نشط|قائم)/.test(norm),
          financedCustomerName: financed || null, activity: activity || null,
          amount: amount, customerCode: code || null, line: r.line
        };
        var existing = null;
        parsed.forEach(function (p) { if (normalize(p.name) === nameNorm) existing = p; });
        if (existing) {
          ['financedCustomerName', 'activity', 'amount', 'customerCode'].forEach(function (k) { if (!existing[k] && rec[k]) existing[k] = rec[k]; });
          existing.asGuarantor = existing.asGuarantor || rec.asGuarantor;
          existing.asCustomer = existing.asCustomer || rec.asCustomer;
          existing.active = existing.active || rec.active;
        } else parsed.push(rec);
      });

      relationships = parsed.map(function (p) {
        var pronoun = p.female ? 'وهي' : 'وهو';
        var parts = [];
        if (p.asGuarantor && p.asCustomer) {
          parts.push(pronoun + (p.female ? ' ضامنة وعميلة لدينا' : ' ضامن وعميل لدينا') +
            (p.financedCustomerName && normalize(p.financedCustomerName) !== normalize(p.name) ? ' في تمويل باسم / ' + p.financedCustomerName : ''));
        } else if (p.asGuarantor) {
          parts.push(p.financedCustomerName
            ? pronoun + (p.female ? ' ضامنة' : ' ضامن') + ' لدينا في تمويل ' + (p.active ? 'فعال ' : '') + 'باسم / ' + p.financedCustomerName
            : pronoun + (p.female ? ' ضامنة لدينا' : ' ضامن لدينا'));
        } else if (p.asCustomer) {
          parts.push(pronoun + (p.female ? ' عميلة لدينا' : ' عميل لدينا') +
            (p.financedCustomerName && normalize(p.financedCustomerName) !== normalize(p.name) ? ' باسم / ' + p.financedCustomerName : ''));
        } else {
          parts.push('دوره' + (p.female ? 'ا' : '') + ' غير مذكور في التقرير');
        }
        if (p.financedCustomerName || p.activity || p.amount !== null || p.customerCode) {
          if (p.activity) parts.push('نشاط / ' + p.activity);
          else if (p.financedCustomerName) parts.push('نشاط العميل المموّل غير مذكور في التقرير');
          if (p.amount !== null) parts.push('مبلغ / ' + fmt(p.amount));
          else if (p.financedCustomerName) parts.push('مبلغ التمويل غير مذكور في التقرير');
          if (p.customerCode) parts.push('كود العميل / ' + p.customerCode);
          else if (p.financedCustomerName) parts.push('كود العميل غير مذكور في التقرير');
        } else {
          parts.push('بيانات أي تمويل مرتبط به غير مذكورة في التقرير');
        }
        return {
          relation: p.relation, name: p.name,
          role: p.asGuarantor && p.asCustomer ? 'ضامن وعميل' : p.asGuarantor ? 'ضامن' : p.asCustomer ? 'عميل' : null,
          financedCustomerName: p.financedCustomerName, activity: p.activity,
          amount: p.amount, customerCode: p.customerCode, line: p.line.no,
          text: p.relation + (p.female ? ' وتدعى / ' : ' ويدعى / ') + p.name + ' - ' + parts.join(' - ')
        };
      });

      if (relationships.length) {
        relationshipsText = 'تبين بالفحص ان يوجد صلة قرابة لدي العميل وهي كالاتي:\n\n' +
          relationships.map(function (r, i) { return (i + 1) + '. ' + r.text; }).join('\n');
        add('relationship-format', 'optional', 'docs', 'صلة القرابة بالعميل — الصيغة الموحدة المقترحة',
          relationshipsText + '\n\nتنبيه: اسم العميل المموّل ونشاطه ومبلغ تمويله وكود عميله — عند ذكرها أعلاه — تخص ذلك العميل المموّل نفسه، ولا تُعد التزامات شخصية للقريب أو الضامن ما لم ينص التقرير صراحة على خلاف ذلك. الفاحص لا يعدّل التقرير تلقائياً؛ عدّل الصيغة يدوياً إن لزم.',
          parsed[0].line, 'relationship');
      }
    })();
    // Deferred until the relationship section has been read: a relationship clearly
    // stated there (or anywhere naming this guarantor) is not missing.
    guarantors.forEach(function (g) {
      if (!hasClearGuarantorRelation(g)) {
        add('guarantor-relation', 'important', 'guarantors', 'صلة الضامن غير مذكورة: ' + g.name, 'لم تُكتب صلة هذا الضامن بالعميل.', g.line);
      }
    });
    need('field-inquiry', 'optional', 'docs', /(استعلام ميداني|بالسؤال|سؤال الجيران|الجيران|الموردين|المورد|اهل المنطقه|تم الاستعلام)/, 'الاستعلام الميداني غير مذكور', 'يمكن ذكر نتيجة سؤال الجيران أو الموردين.', 'docs');

    var verdict = field(/(^تقييم العميل|^التوصيه|^الراي النهائي)/);
    var finalBody = finalLines.filter(function (l) {
      return !l.heading && l.c && !/(القائم(ه)? بالزياره)/.test(l.c) && !/^(تقييم العميل|التوصيه)\s*:?$/.test(l.c);
    });
    if (!(verdict && verdict.value) && !finalBody.length) {
      add('no-final', 'critical', 'customer', 'التقييم النهائي غير مكتوب', 'اكتب تقييمك وتوصيتك. الفاحص لا يقترح قراراً.', verdict ? verdict.line : null, 'final');
    }

    // ───── Empty labels and placeholders ─────
    lines.forEach(function (l, i) {
      if (/(\.{4,}|…{2,}|؟{2,}|\?{2,}|x{3,}|_{3,})/i.test(l.raw)) add('placeholder', 'important', 'language', 'جزء غير مستكمل', 'يوجد رمز يدل على بيان لم يُكتب.', l);
      var m = l.c.match(/^(تقييم العمليات|قيمه التجديد|النشاط الرئيسي|المبلغ المقترح|القسط)\s*:\s*$/);
      var next = lines[i + 1];
      if (m && (!next || !next.c || next.heading)) add('empty-label', 'important', 'language', 'حقل بدون قيمة: ' + l.raw.trim().slice(0, 40), 'العنوان مكتوب بدون بيان.', l);
    });

    checkLanguage(lines, add);

    // Concise actionable view of every finding, plus the exact text (or anchor) an explicit
    // apply action may replace/insert after.
    // Short actionable instruction per finding (المطلوب). The suggested-edit field stays
    // empty by default so the employee writes the correction himself; the only prefilled
    // suggestion is the family-relationship reformulation, which he may accept or edit.
    var WANTED = {
      'client-name': 'اذكر اسم العميل كاملاً.', 'visit-date': 'اذكر تاريخ الزيارة باليوم والشهر والسنة.',
      'branch': 'اذكر الفرع.', 'officer': 'اذكر اسم القائم بالزيارة.', 'activity': 'اذكر النشاط الأساسي للعميل.',
      'client-status': 'حدد حالة العميل: جديد أم تجديد.',
      'renewal-history': 'اذكر قيمة التجديد وتقييم العمليات وسلوك السداد السابق.',
      'visit-date-format': 'صحح تاريخ الزيارة بصيغة يوم/شهر/سنة.', 'visit-date-invalid': 'صحح تاريخ الزيارة غير الصحيح.',
      'visit-date-future': 'راجع تاريخ الزيارة المكتوب في المستقبل.',
      'national-id': 'صحح الرقم القومي إلى 14 رقماً.', 'phone': 'صحح رقم المحمول إلى 11 رقماً.',
      'no-guarantor': 'اذكر اسم الضامن وصلته بالعميل، أو اذكر أنه بدون ضامن.',
      'guarantor-relation': 'اذكر صلة الضامن بالعميل.', 'guarantor-is-client': 'راجع اسم الضامن؛ يبدو مطابقاً لاسم العميل.',
      'guarantor-credit': 'اذكر السجل الائتماني للضامن أو أنه لا يوجد له سجل.',
      'guarantor-credit-count': 'اذكر السجل الائتماني لكل ضامن مذكور.',
      // 'record-fields' wanted text is built per record from its actually-missing fields.
      'record-date': 'صحح تاريخ المنح غير الصحيح.', 'record-date-future': 'راجع تاريخ المنح بعد تاريخ الزيارة.',
      'delay': 'وضح سبب التأخير وموقف السداد الحالي.',
      'delay-contradiction': 'وحد إفادة الانتظام مع التأخيرات المسجلة.',
      'record-contradiction': 'وحد إفادة «لا يوجد سجل» مع السجلات المذكورة.',
      'no-credit-history': 'اذكر السجل الائتماني للعميل أو أنه لا يوجد سجل.',
      'duplicate-record': 'تأكد من التكرار واحذف النسخة المكررة يدوياً إن ثبت أنه سجل واحد كُتب مرتين.',
      'duplicate-entry': 'تأكد من التكرار واحذف النسخة المكررة يدوياً إن ثبت أنه بند واحد كُتب مرتين.',
      'guarantor-duplicate': 'تأكد من التكرار واحذف سجل الضامن المكرر يدوياً إن ثبت أنه الشخص نفسه.',
      'no-obligations': 'اذكر الالتزامات الشهرية أو أنها لا توجد.', 'obligation-empty': 'اكتب قيمة التزامات العميل أو «لا يوجد».',
      'obligation-total': 'صحح إجمالي الالتزامات ليتطابق مع مجموع البنود.',
      'obligation-records': 'وضح الفرق بين التزام العميل ومجموع أقساط سجله.',
      'sum-total': 'صحح الإجمالي ليتطابق مع مجموع البنود السابقة.',
      'no-income': 'اذكر الدخل الشهري.', 'no-expenses': 'اذكر المصروفات الشهرية.',
      'no-net': 'أضف التحليل المالي الدقيق وصافي الدخل.',
      'net-math': 'صحح صافي الدخل ليتطابق مع الدخل ناقص المصروفات.',
      'net-over-gross': 'راجع صافي الدخل الأكبر من إجمالي الدخل أو المبيعات.',
      'daily-monthly': 'راجع تناسب المبيعات اليومية مع المبيعات الشهرية.',
      'capacity': 'راجع الأرقام؛ الالتزامات مع القسط المقترح تتجاوز صافي الدخل.',
      'plan-installment': 'راجع القسط غير المتناسب مع أصل المبلغ.',
      'plan-short': 'راجع إجمالي الأقساط الأقل من أصل المبلغ.',
      'plan-high': 'راجع إجمالي الأقساط المرتفع جداً مقارنة بالمبلغ.',
      'address': 'اذكر عنوان النشاط التفصيلي.', 'inspection': 'صف معاينة النشاط وما تمت مشاهدته أثناء الزيارة.',
      'tenure': 'اذكر مدة عمل العميل في النشاط.', 'premises': 'اذكر حيازة مقر النشاط: ملك أم إيجاراً ولمن.',
      'stock': 'صف المخزون أو الأصول وقيمتها التقريبية.', 'traffic': 'صف حركة البيع أثناء الزيارة.',
      'activity-mismatch': 'وحد وصف النشاط بين البيانات الأساسية والزيارة.',
      'documents': 'اذكر المستندات المقدمة والمطلوبة.', 'relationship': 'اذكر نتيجة فحص صلة القرابة.',
      'relationship-empty': 'اذكر نتيجة فحص صلة القرابة بدل ترك القسم فارغاً.',
      'field-inquiry': 'وضح مصادر الاستعلام الميداني.', 'no-final': 'اكتب التقييم النهائي والتوصية.',
      'stretched': 'صحح الحروف المكررة في الكلمة.', 'punct': 'صحح علامات الترقيم المكررة في السطر.',
      'parens': 'أكمل الأقواس الناقصة في السطر.', 'long': 'قسم النص الطويل إلى نقاط أو جمل أقصر.',
      'placeholder': 'استكمل الجزء الناقص بدلاً من الرمز المكتوب.',
      'empty-label': 'اكتب قيمة الحقل بدل تركه فارغاً.',
      'doc-review-large-financing': 'راجع توافر السجل التجاري أو البطاقة الضريبية للملف الجديد.',
      'seasonal-livestock-count': 'اذكر عدد رؤوس الماشية التي تمت معاينتها.',
      'seasonal-agricultural-holding': 'اذكر مساحة الحيازة الزراعية بالفدان والقيراط والسهم.',
      'relationship-format': 'راجع صلة القرابة وأضف الصيغة المقترحة إلى التقرير المعدل إن كانت صحيحة، أو عدّلها أولاً.'
    };
    var INSERT_AFTER = { 'doc-review-large-financing': 1, 'seasonal-agricultural-holding': 1, 'delay': 1, 'renewal-history': 1 };
    function enrichFinding(f) {
      var lineObj = f.line ? lines[f.line - 1] : null;
      var rawLine = lineObj ? lineObj.raw.trim() : '';
      var found = f.excerpt || '';
      var wanted = WANTED[f.rule] || (/^credit-empty-/.test(f.rule) ? 'اذكر السجل الائتماني أو اذكر أنه لا يوجد سجل.' : '');
      var suggestion = '';
      var mode = 'none', findText = rawLine;
      if (f.rule === 'duplicate-record' || f.rule === 'duplicate-entry' || f.rule === 'guarantor-duplicate') {
        found = f.explanation; mode = 'none';
      } else if (f.rule === 'relationship-format') {
        suggestion = relationshipsText || '';
        var head = null;
        for (var hi = 0; hi < lines.length; hi++) { if (lines[hi].heading && lines[hi].section === 'relationship') { head = lines[hi]; break; } }
        if (head) { mode = 'insert-after'; findText = head.raw.trim(); }
      } else if (f.rule === 'seasonal-agricultural-holding' && f.missingHolding && f.missingHolding.length) {
        // Only the missing/unclear holding units — a complete area is never flagged.
        wanted = holdingWantedText(f.missingHolding);
      } else if (f.rule === 'record-fields' && f.missingFields && f.missingFields.length) {
        // Only the fields actually missing in THIS record — never fields already present.
        wanted = 'استكمل ' + f.missingFields.join(' و') + ' للسجل.';
      } else if (f.rule === 'spelling') {
        var parts = (f.corrections || []).map(function (c) { return c.from + ' ← ' + c.to; });
        (f.dedupeWords || []).forEach(function (w) { parts.push('تكرار «' + w + '»'); });
        if (f.normalizeDigits) parts.push('توحيد شكل الأرقام');
        wanted = 'صحح الأخطاء الإملائية: ' + parts.join('، ') + '.';
        mode = 'spelling';
      } else if (f.rule === 'seasonal-livestock-count') {
        mode = rawLine && /(معاين|فحص|زيار|مواشي|ماشيه)/.test(lineObj.c) ? 'replace' : (rawLine ? 'insert-after' : 'none');
      } else if (INSERT_AFTER[f.rule]) {
        mode = rawLine ? 'insert-after' : 'none';
      } else if (rawLine) {
        mode = 'replace';
      }
      if (mode === 'none' && !findText && f.rule !== 'relationship-format') {
        var secKey = null;
        Object.keys(SECTIONS).forEach(function (k) { if (SECTIONS[k] === f.section) secKey = k; });
        var anchor = null;
        if (secKey) {
          for (var ai = 0; ai < lines.length; ai++) { if (lines[ai].heading && lines[ai].section === secKey) { anchor = lines[ai]; break; } }
          if (!anchor) for (var aj = 0; aj < lines.length; aj++) { if (lines[aj].section === secKey) { anchor = lines[aj]; break; } }
        }
        if (anchor) { mode = 'insert-after'; findText = anchor.raw.trim(); }
      }
      if (!wanted) wanted = 'استكمال أو تصحيح البيان الموضح في الملاحظة.';
      f.found = found;
      f.wanted = wanted;
      f.suggestion = suggestion;
      f.findText = findText;
      f.applyMode = mode;
    }
    findings.forEach(enrichFinding);

    var order = { critical: 0, important: 1, optional: 2 };
    findings.sort(function (a, b) { return order[a.severity] - order[b.severity] || (a.line || 1e9) - (b.line || 1e9); });
    return { findings: findings, words: (all.match(/\S+/g) || []).length, guarantors: guarantors.length, records: records.length, relationships: relationships, relationshipsText: relationshipsText };
  }

  function checkLanguage(lines, add) {
    var typos = { 'انشاء الله': 'إن شاء الله', 'إنشاء الله': 'إن شاء الله', 'لاكن': 'لكن', 'هاذا': 'هذا', 'هاذه': 'هذه', 'ذالك': 'ذلك', 'اللذى': 'الذي', 'إلى حين ما': 'إلى حين', 'مبلع': 'مبلغ', 'العمبل': 'العميل', 'النشلط': 'النشاط', 'الزباره': 'الزيارة', 'الزيارةة': 'الزيارة', 'الأئتماني': 'الائتماني', 'الإئتماني': 'الائتماني' };
    // Common dropped hamza / taa marbuta; reported once as a single optional note.
    var soft = { 'اداره': 'إدارة', 'الاداره': 'الإدارة', 'الحاله': 'الحالة', 'الشركه': 'الشركة', 'الزياره': 'الزيارة', 'نتيجه': 'نتيجة', 'اجمالي': 'إجمالي', 'الشهريه': 'الشهرية', 'اسماء': 'أسماء', 'القرابه': 'القرابة', 'زياره': 'زيارة', 'اقساط': 'أقساط' };
    var L = '\u0621-\u065F';
    var arabicDigits = null, latinDigits = null;
    // All safe spelling/writing corrections are collected and applied together as one
    // "الأخطاء الإملائية" finding instead of one finding per word. Uncertain factual
    // numbers are never included here, so they can never be guessed automatically.
    var corrections = {}, correctionOrder = [], dedupeWords = {}, firstSpellingLine = null;
    function noteCorrection(from, to, line) {
      if (!from || !to || from === to) return;
      if (!corrections.hasOwnProperty(from)) { corrections[from] = to; correctionOrder.push(from); }
      if (!firstSpellingLine) firstSpellingLine = line;
    }
    function noteDedupe(word, line) {
      if (!word) return;
      dedupeWords[word] = 1;
      if (!firstSpellingLine) firstSpellingLine = line;
    }

    lines.forEach(function (l) {
      var raw = l.raw;
      Object.keys(typos).forEach(function (w) {
        if (new RegExp('(^|[^' + L + '])' + w + '($|[^' + L + '])').test(raw)) noteCorrection(w, typos[w], l);
      });
      (raw.match(/[\u0621-\u065F]+/g) || []).forEach(function (w) {
        var bare = w.replace(/^و/, '');
        if (soft.hasOwnProperty(bare)) noteCorrection(bare, soft[bare], l);
      });
      var dup = raw.match(new RegExp('(^|\\s)([' + L + ']{2,})[ \\t]+\\2(?=$|[\\s،.,])'));
      if (dup) noteDedupe(dup[2], l);
      if (/([\u0621-\u064A])\1{3,}/.test(raw)) add('stretched', 'optional', 'language', 'حروف مكررة', 'يوجد حرف مكرر أكثر من اللازم.', l);
      if (/([،,؛:!؟?])\1+|(^|[^.])\.\.($|[^.])/.test(raw)) add('punct', 'optional', 'language', 'علامات ترقيم مكررة', 'راجع علامات الترقيم في السطر.', l);
      if ((raw.match(/\(/g) || []).length !== (raw.match(/\)/g) || []).length) add('parens', 'optional', 'language', 'أقواس غير مكتملة', 'عدد أقواس الفتح لا يساوي أقواس الإغلاق.', l);
      var longest = l.n.split(/[.!؟?؛]/).reduce(function (m, s) { return Math.max(s.split(' ').length, m); }, 0);
      if (longest > 60) add('long', 'optional', 'language', 'جملة أو فقرة طويلة جداً', 'تقسيمها إلى نقاط يسهل القراءة (' + longest + ' كلمة متصلة).', l);
      // No generic repeated-line warning: a repeated sentence, heading or necessary
      // reference is not duplicated information. Genuine duplicates are detected
      // contextually above (duplicate-record / duplicate-entry / guarantor-duplicate).
      if (/[٠-٩]/.test(raw)) arabicDigits = arabicDigits || l;
      if (/\d/.test(raw)) latinDigits = latinDigits || l;
    });
    var corrList = correctionOrder.map(function (w) { return { from: w, to: corrections[w] }; });
    var dedupes = Object.keys(dedupeWords);
    var digitsFix = !!(arabicDigits && latinDigits);
    if (corrList.length || dedupes.length || digitsFix) {
      var parts = corrList.map(function (c) { return c.from + ' ← ' + c.to; });
      dedupes.forEach(function (w) { parts.push('تكرار «' + w + '»'); });
      if (digitsFix) parts.push('توحيد شكل الأرقام');
      var sf = add('spelling', 'optional', 'language', 'الأخطاء الإملائية',
        'صحح الأخطاء الإملائية: ' + parts.join('، ') + '.', firstSpellingLine || arabicDigits);
      if (sf) { sf.corrections = corrList; sf.dedupeWords = dedupes; sf.normalizeDigits = digitsFix; }
    }
    // Blank lines and spacing are cosmetic layout: never findings on their own.
    // Formatting is reported only when it genuinely harms readability (above).
  }

  return { analyze: analyze, normalize: normalize, parseNumbers: parseNumbers, SECTIONS: SECTIONS, AREAS: AREAS };
});
