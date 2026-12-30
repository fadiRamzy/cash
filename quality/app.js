/* واجهة فحص جودة التقرير. Everything stays in memory: no storage, no network. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var original = $('original'), edited = $('edited');
  var dismissed = {}, selected = {}, findings = [], checkedOriginal = null, timer = null, toastTimer = null;
  var GROUPS = [['critical', 'معلومات حرجة ناقصة'], ['important', 'ملاحظات مهمة'], ['optional', 'تحسينات اختيارية']];

  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text; // textContent only: report text is never parsed as HTML
    return n;
  }

  function button(label, onClick) {
    var b = el('button', 'small', label);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }

  function lineStart(no) {
    var parts = edited.value.split('\n');
    return parts.slice(0, no - 1).join('\n').length + (no > 1 ? 1 : 0);
  }

  function selectInEdited(start, end) {
    edited.focus();
    edited.setSelectionRange(start, end);
    var style = getComputedStyle(edited);
    // Measure the text above the selection so wrapped lines are counted.
    var probe = edited.cloneNode();
    probe.removeAttribute('id');
    probe.style.cssText = 'position:absolute;visibility:hidden;height:0;min-height:0;width:' + edited.offsetWidth + 'px';
    probe.value = edited.value.slice(0, start);
    document.body.appendChild(probe);
    edited.scrollTop = Math.max(0, probe.scrollHeight - parseFloat(style.lineHeight) * 3);
    probe.remove();
    edited.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function goToLine(no) {
    var parts = edited.value.split('\n');
    var start = lineStart(no);
    selectInEdited(start, start + (parts[no - 1] || '').length);
  }

  function locate(f) {
    var needle = f.findText || f.excerpt || '';
    if (!needle) return -1;
    var idx = edited.value.indexOf(needle, f.line ? lineStart(f.line) : 0);
    return idx < 0 ? edited.value.indexOf(needle) : idx;
  }

  function goToFinding(f) {
    var idx = locate(f);
    if (idx < 0) {
      if (f.line) goToLine(f.line); else toast('تعذر العثور على موضع الملاحظة في التقرير المعدل');
      return;
    }
    selectInEdited(idx, idx + (f.findText || f.excerpt).length);
  }

  function escapeRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  // Applies every safe spelling correction of one combined finding in a single action.
  // Factual numbers are never guessed; digit-script normalization keeps the same values.
  function applySpellingText(f, text) {
    var out = text;
    (f.corrections || []).forEach(function (c) {
      [[c.from, c.to], ['و' + c.from, 'و' + c.to]].forEach(function (pr) {
        out = out.replace(new RegExp('(^|[^\\u0621-\\u065F])' + escapeRe(pr[0]) + '(?=$|[^\\u0621-\\u065F])', 'g'), '$1' + pr[1]);
      });
    });
    (f.dedupeWords || []).forEach(function (word) {
      out = out.replace(new RegExp('(^|\\s)(' + escapeRe(word) + ')\\s+\\2(?=$|[\\s،.,])', 'g'), '$1$2');
    });
    if (f.normalizeDigits) {
      out = out.replace(/[٠-٩]/g, function (ch) { return String(ch.charCodeAt(0) - 0x0660); })
               .replace(/[۰-۹]/g, function (ch) { return String(ch.charCodeAt(0) - 0x06F0); });
    }
    return out;
  }

  function confirmApplied() {
    var status = $('applyStatus');
    if (status) status.textContent = 'تم إضافة التعديل في التقرير المعدل';
    toast('تم إضافة التعديل في التقرير المعدل');
  }

  // Applies one explicitly confirmed correction to the edited copy only; the original never changes.
  function applyFinding(f, replacement, skipInspect) {
    if (f.applyMode === 'spelling') {
      edited.value = applySpellingText(f, edited.value);
      delete selected[f.id];
      if (!skipInspect) { inspect(); confirmApplied(); }
      return true;
    }
    replacement = String(replacement || '').trim();
    if (!replacement) { toast('اكتب التعديل المقترح أولاً'); return false; }
    if (f.applyMode !== 'replace' && f.applyMode !== 'insert-after') {
      toast('لا يوجد نص بديل جاهز لهذه الملاحظة؛ انتقل إلى موضعها وعدّل التقرير المعدل يدوياً');
      return false;
    }
    var idx = locate(f);
    if (idx < 0) { toast('تعذر العثور على موضع الملاحظة في التقرير المعدل'); return false; }
    var text = edited.value;
    if (f.applyMode === 'insert-after') {
      var nl = text.indexOf('\n', idx);
      edited.value = nl === -1 ? text + '\n' + replacement : text.slice(0, nl) + '\n' + replacement + text.slice(nl);
    } else {
      var needle = f.findText || f.excerpt;
      edited.value = text.slice(0, idx) + replacement + text.slice(idx + needle.length);
    }
    delete selected[f.id];
    if (!skipInspect) inspect();
    if (!skipInspect) confirmApplied();
    return true;
  }

  function applySelected() {
    var edits = {};
    document.querySelectorAll('textarea.suggestion-input').forEach(function (ta) {
      edits[ta.getAttribute('data-finding-id')] = ta.value;
    });
    var list = findings.filter(function (f) { return selected[f.id] && !dismissed[f.id]; });
    if (!list.length) { toast('حدد ملاحظة واحدة على الأقل أولاً'); return; }
    // Apply from the bottom up so earlier line offsets stay valid.
    list.sort(function (a, b) { return (b.line || 0) - (a.line || 0); });
    var applied = 0;
    list.forEach(function (f) { if (applyFinding(f, edits[f.id], true)) applied++; });
    inspect();
    if (applied) confirmApplied(); else toast('تعذر تطبيق التعديلات المحددة');
  }

  function card(f, isDismissed) {
    var box = el('article', 'item ' + f.severity + (isDismissed ? ' dismissed' : ''));
    box.appendChild(el('h4', '', f.title));
    box.appendChild(el('div', 'meta', 'القسم: ' + f.section + (f.line ? ' — سطر ' + f.line : '') + ' • ' + ReportChecker.AREAS[f.area]));
    box.appendChild(el('p', '', f.explanation));
    var suggestionTa = null;
    if (!isDismissed) {
      var structured = el('div', 'structured');
      structured.appendChild(el('p', 'wanted', 'المطلوب: ' + (f.wanted || '—')));
      box.appendChild(structured);

      var selLabel = el('label', 'finding-select');
      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'finding-select-input';
      cb.checked = !!selected[f.id];
      cb.addEventListener('change', function () {
        if (cb.checked) selected[f.id] = true; else delete selected[f.id];
      });
      selLabel.appendChild(cb);
      selLabel.appendChild(document.createTextNode(' تحديد هذه الملاحظة'));
      box.appendChild(selLabel);

      box.appendChild(el('div', 'suggestion-label', 'التعديل المقترح:'));
      suggestionTa = el('textarea', 'suggestion-input');
      suggestionTa.rows = 2;
      suggestionTa.value = f.suggestion || '';
      suggestionTa.placeholder = 'اكتب النص البديل هنا ثم اختر «تطبيق التعديل»';
      suggestionTa.setAttribute('aria-label', 'التعديل المقترح');
      suggestionTa.setAttribute('data-finding-id', f.id);
      box.appendChild(suggestionTa);
    } else if (f.excerpt) {
      box.appendChild(el('div', 'excerpt', f.excerpt));
    }
    var actions = el('div', 'actions');
    if (f.line || f.findText) actions.appendChild(button('الانتقال إلى موضع الملاحظة', function () { goToFinding(f); }));
    if (!isDismissed) {
      actions.appendChild(button(f.applyMode === 'spelling' ? 'تطبيق تصحيح الأخطاء الإملائية' : 'تطبيق التعديل', function () { applyFinding(f, suggestionTa.value); }));
    }
    actions.appendChild(button(isDismissed ? 'استرجاع' : 'تجاهل', function () {
      if (isDismissed) delete dismissed[f.id]; else dismissed[f.id] = true;
      delete selected[f.id];
      render();
    }));
    box.appendChild(actions);
    return box;
  }

  $('applySelected').addEventListener('click', applySelected);

  function render() {
    Object.keys(selected).forEach(function (id) {
      if (!findings.some(function (f) { return f.id === id; })) delete selected[id];
    });
    var active = findings.filter(function (f) { return !dismissed[f.id]; });
    var gone = findings.filter(function (f) { return dismissed[f.id]; });
    var count = { critical: 0, important: 0, optional: 0 };
    var perArea = {};
    active.forEach(function (f) { count[f.severity]++; perArea[f.area] = (perArea[f.area] || 0) + 1; });

    var v = $('verdict');
    var level = count.critical ? 'critical' : count.important ? 'important' : 'good';
    v.className = 'verdict ' + level;
    v.textContent = (level === 'critical' ? 'التقرير يحتاج استكمال قبل النسخ' :
      level === 'important' ? 'التقرير يحتاج مراجعة' : 'لا توجد ملاحظات مؤثرة قائمة') +
      ' — حرجة: ' + count.critical + ' • مهمة: ' + count.important + ' • اختيارية: ' + count.optional;

    var areas = $('areas');
    areas.textContent = '';
    Object.keys(ReportChecker.AREAS).forEach(function (k) {
      areas.appendChild(el('span', 'chip' + (perArea[k] ? ' has' : ''), ReportChecker.AREAS[k] + (perArea[k] ? ' (' + perArea[k] + ')' : ' ✓')));
    });

    var list = $('findings');
    list.textContent = '';
    GROUPS.forEach(function (g) {
      var items = active.filter(function (f) { return f.severity === g[0]; });
      if (!items.length) return;
      var group = el('div', 'group');
      group.appendChild(el('h3', '', g[1] + ' (' + items.length + ')'));
      items.forEach(function (f) { group.appendChild(card(f, false)); });
      list.appendChild(group);
    });

    var box = $('dismissed');
    var wasOpen = box.querySelector('details') && box.querySelector('details').open;
    box.textContent = '';
    if (gone.length) {
      var d = el('details');
      d.open = !!wasOpen;
      d.appendChild(el('summary', '', 'الملاحظات المتجاهلة (' + gone.length + ')'));
      gone.forEach(function (f) { d.appendChild(card(f, true)); });
      box.appendChild(d);
    }
  }

  function inspect() {
    clearTimeout(timer);
    findings = ReportChecker.analyze(edited.value).findings;
    render();
  }

  function editsPending() {
    return checkedOriginal !== null && edited.value !== checkedOriginal;
  }

  $('check').addEventListener('click', function () {
    if (!original.value.trim()) { toast('الصق التقرير أولاً'); return; }
    if (original.value !== checkedOriginal) {
      if (editsPending() && !window.confirm('تغير التقرير الأصلي. سيتم استبدال تعديلاتك بالنص الجديد. هل تريد المتابعة؟')) return;
      checkedOriginal = original.value;
      edited.value = original.value;
      dismissed = {};
      selected = {};
    }
    $('results').classList.remove('hidden');
    inspect();
    $('results').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  edited.addEventListener('input', function () {
    clearTimeout(timer);
    timer = setTimeout(inspect, 700);
  });

  function copy(text) {
    if (!text) { toast('لا يوجد نص للنسخ'); return; }
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;top:-9999px;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) {}
      ta.remove();
      toast(ok ? 'تم النسخ ✓' : 'تعذر النسخ، يرجى النسخ يدوياً');
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast('تم النسخ ✓'); }, fallback);
    } else fallback();
  }

  $('copyOriginal').addEventListener('click', function () { copy(original.value); });
  $('copyEdited').addEventListener('click', function () { copy(edited.value); });

  $('clear').addEventListener('click', function () {
    if (original.value && !window.confirm('مسح التقرير والتعديلات؟')) return;
    clearTimeout(timer);
    original.value = edited.value = '';
    checkedOriginal = null;
    dismissed = {};
    selected = {};
    findings = [];
    $('results').classList.add('hidden');
  });

  // Nothing is saved, so warn before leaving with a report on screen.
  window.addEventListener('beforeunload', function (e) {
    if (original.value || editsPending()) { e.preventDefault(); e.returnValue = ''; }
  });
})();
