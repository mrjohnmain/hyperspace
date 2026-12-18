









export const BOOTSTRAP_SOURCE = String.raw`
(function (payload) {
  
  
  var _eval = eval;
  var _JSON = JSON;
  var _stringify = _JSON.stringify;
  var _parse = _JSON.parse;
  var _Promise = Promise;
  var _Object = Object;
  var _Array = Array;
  var _String = String;
  var _Number = Number;
  var _Boolean = Boolean;
  var _Math = Math;
  var _RegExp = RegExp;
  var _Error = Error;
  var _TypeError = TypeError;
  var _Proxy = typeof Proxy === 'function' ? Proxy : null;
  var _Symbol = typeof Symbol === 'function' ? Symbol : null;
  var _Map = typeof Map === 'function' ? Map : null;
  var _Set = typeof Set === 'function' ? Set : null;

  var limits = payload.limits;
  var MAX_STRING = limits.maxOutputChars > 0 ? _Math.min(65536, _Math.max(1024, limits.maxOutputChars)) : 1024;
  var MAX_ERRORS = 40;
  var MAX_ERROR_CHARS = 300;
  var MAX_LIST = 5000;

  function capString(value, limit) {
    var s = _String(value);
    var n = typeof limit === 'number' ? limit : MAX_STRING;
    if (s.length > n) return s.slice(0, n);
    return s;
  }
  function replaceLoneSurrogates(s) {
    
    return s.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '\uFFFD');
  }
  function cleanString(value, limit) {
    return replaceLoneSurrogates(capString(value, limit));
  }
  function hasOwn(obj, key) { return _Object.prototype.hasOwnProperty.call(obj, key); }
  function keysOf(obj) { return _Object.keys(obj); }
  function arrayLikeToArray(v) {
    if (!v) return [];
    if (_Array.isArray(v)) return v.slice();
    var out = [];
    var n = _Number(v.length);
    if (isFinite(n) && n >= 0) { for (var i = 0; i < n && i < MAX_LIST; i++) out.push(v[i]); return out; }
    return [];
  }

  function errorToString(err) {
    try {
      if (err == null) return _String(err);
      var name = '';
      var message = '';
      if (typeof err === 'string') return cleanString(err, MAX_ERROR_CHARS);
      
      if (hasOwn(err, 'name') || typeof err.name === 'string') name = _String(err.name || '');
      if (hasOwn(err, 'message') || typeof err.message === 'string') message = _String(err.message || '');
      var text = name && message ? name + ': ' + message : (message || name || _String(err));
      text = text.replace(/[\r\n]+/g, ' ');
      return cleanString(text, MAX_ERROR_CHARS);
    } catch (e) { return 'Error: <unprintable exception>'; }
  }
  function isResourceError(err) {
    var s = errorToString(err).toLowerCase();
    return s.indexOf('interrupted') >= 0 || s.indexOf('out of memory') >= 0 || s.indexOf('stack overflow') >= 0 || s.indexOf('allocation') >= 0;
  }

  
  var elementSpecs = payload.elements || [];
  var allElements = [];
  var elementsByKey = Object.create(null);
  var elementsById = Object.create(null);
  var handlersByKey = Object.create(null);

  var styleNameCache = Object.create(null);
  function stylePropertyName(name) {
    var n = _String(name).trim();
    if (!n) return '';
    if (n.charAt(0) === '-') return n; 
    var cached = styleNameCache[n];
    if (cached) return cached;
    var out = n.replace(/-([a-z])/g, function (_, c) { return c.toUpperCase(); });
    styleNameCache[n] = out;
    return out;
  }
  function parseStyle(text) {
    var out = Object.create(null);
    var src = _String(text || '');
    var start = 0;
    var depth = 0;
    
    for (var i = 0; i <= src.length; i++) {
      var ch = i < src.length ? src.charAt(i) : ';';
      if (ch === '(') depth++;
      else if (ch === ')') depth = _Math.max(0, depth - 1);
      if (ch === ';' && depth === 0) {
        var part = src.slice(start, i);
        start = i + 1;
        var colon = part.indexOf(':');
        if (colon < 0) continue;
        var pname = part.slice(0, colon).trim().toLowerCase();
        var pval = part.slice(colon + 1).trim();
        if (!pname || pname.length > 128 || pval.length > 2048) continue;
        out[stylePropertyName(pname)] = cleanString(pval, 2048);
      }
    }
    return out;
  }
  function cloneStyle(style) {
    var out = {};
    var ks = keysOf(style);
    for (var i = 0; i < ks.length; i++) out[ks[i]] = style[ks[i]];
    return out;
  }
  function formatStyle(style) {
    var parts = [];
    var ks = keysOf(style);
    for (var i = 0; i < ks.length; i++) {
      var k = ks[i];
      var v = style[k];
      if (v === '' || v == null) continue;
      var css = k.charAt(0) === '-' ? k : k.replace(/[A-Z]/g, function (c) { return '-' + c.toLowerCase(); });
      parts.push(css + ': ' + v);
    }
    return parts.join('; ');
  }

  function datasetKey(name) { 
    return _String(name).slice(5).replace(/-([a-z0-9])/gi, function (_, c) { return c.toUpperCase(); });
  }
  function datasetAttr(key) { 
    return 'data-' + _String(key).replace(/[A-Z]/g, function (c) { return '-' + c.toLowerCase(); });
  }

  function attrName(name) { return _String(name || '').toLowerCase(); }
  function readAttr(el, name) {
    var n = attrName(name);
    if (n === 'style' && el && el._styleTarget) { var st = formatStyle(el._styleTarget); return st || null; }
    var a = el._a;
    return hasOwn(a, n) ? a[n] : null;
  }

  function isOptionElement(el) { return el && el._tag === 'option'; }
  function isSelectElement(el) { return el && el._tag === 'select'; }
  function isInputElement(el) { return el && el._tag === 'input'; }
  function isTextAreaElement(el) { return el && el._tag === 'textarea'; }
  function isButtonElement(el) { return el && el._tag === 'button'; }
  function isControlElement(el) {
    return isInputElement(el) || isTextAreaElement(el) || isSelectElement(el) || isButtonElement(el);
  }
  function inputType(el) {
    if (isInputElement(el)) {
      var t = readAttr(el, 'type');
      return t ? _String(t).trim().toLowerCase() : 'text';
    }
    if (isButtonElement(el)) {
      var bt = readAttr(el, 'type');
      return bt ? _String(bt).trim().toLowerCase() : 'submit';
    }
    return '';
  }
  function hasAttr(el, name) { return readAttr(el, name) !== null; }

  function formOwner(el) {
    if (!isControlElement(el)) {
      
    }
    var formAttr = readAttr(el, 'form');
    if (formAttr) {
      var byId = elementsById[formAttr];
      if (byId && byId._tag === 'form') return byId;
      return null;
    }
    var p = el._parent;
    while (p) { if (p._tag === 'form') return p; p = p._parent; }
    return null;
  }

  function descendants(root, pred, out) {
    out = out || [];
    if (!root) return out;
    var ch = root._children;
    for (var i = 0; i < ch.length; i++) {
      var c = ch[i];
      if (pred(c)) out.push(c);
      descendants(c, pred, out);
    }
    return out;
  }
  function allDescendants(root) { return descendants(root, function () { return true; }, []); }

  function optionList(select) {
    if (!isSelectElement(select)) return [];
    return descendants(select, isOptionElement, []);
  }
  function optionDisabled(option) {
    if (hasAttr(option, 'disabled')) return true;
    var p = option._parent;
    while (p && p !== option._parent) { } 
    p = option._parent;
    while (p && !isSelectElement(p)) {
      if (p._tag === 'optgroup' && hasAttr(p, 'disabled')) return true;
      p = p._parent;
    }
    return false;
  }
  function selectedOptions(select) {
    var opts = optionList(select);
    var out = [];
    for (var i = 0; i < opts.length; i++) if (opts[i]._selected) out.push(opts[i]);
    return out;
  }
  function selectValue(select) {
    var sels = selectedOptions(select);
    if (!sels.length) return select._multiple ? [] : '';
    if (select._multiple) {
      var vals = [];
      for (var i = 0; i < sels.length; i++) vals.push(optionValue(sels[i]));
      return vals;
    }
    return optionValue(sels[0]);
  }
  function optionValue(option) {
    var v = readAttr(option, 'value');
    return v === null ? _String(option._text || '') : v;
  }
  function selectIndex(select) {
    var opts = optionList(select);
    for (var i = 0; i < opts.length; i++) if (opts[i]._selected) return i;
    return -1;
  }

  function markDirty(el) {
    var d = currentDispatch;
    if (!d || !el) return;
    if (el._baseD !== d) {
      el._baseD = d;
      el._base = snapshotElement(el);
    }
    if (d.dirtyList.indexOf(el) < 0 && d.dirtyList.length < MAX_LIST) d.dirtyList.push(el);
  }

  function snapshotElement(el) {
    return {
      text: getText(el),
      innerHTML: el._innerHTML,
      className: readAttr(el, 'class') || '',
      hidden: hasAttr(el, 'hidden'),
      style: cloneStyle(el._styleTarget),
      value: isControlElement(el) ? controlValue(el) : undefined,
      checked: isCheckable(el) ? !!el._checked : undefined,
      disabled: isControlElement(el) ? !!el._disabled : undefined,
      customValidity: isControlElement(el) ? el._customValidity : undefined
    };
  }

  function isCheckable(el) { return isInputElement(el) && (inputType(el) === 'checkbox' || inputType(el) === 'radio'); }

  function controlValue(el) {
    if (isSelectElement(el)) return selectValue(el);
    return el._value;
  }

  function getText(el) {
    if (el._textSet) return el._text;
    
    var chunks = [];
    if (el._text) chunks.push(el._text);
    var ch = el._children || [];
    for (var i = 0; i < ch.length; i++) { var t = getText(ch[i]); if (t) chunks.push(t); }
    return chunks.join('');
  }

  function setText(el, value) {
    markDirty(el);
    el._text = cleanString(value == null ? '' : _String(value), MAX_STRING);
    el._textSet = true;
    
    
    if (el._children && el._children.length) {
      for (var i = 0; i < el._children.length; i++) { el._children[i]._parent = null; }
      el._children = [];
    }
  }

  
  var selectorCache = Object.create(null);
  var selectorCacheKeys = [];
  function splitSelectorList(src) {
    var out = [];
    var start = 0, paren = 0, bracket = 0, quote = '';
    for (var i = 0; i < src.length; i++) {
      var c = src.charAt(i);
      if (quote) { if (c === quote) quote = ''; continue; }
      if (c === '"' || c === "'") { quote = c; continue; }
      if (c === '(') paren++;
      else if (c === ')') paren = _Math.max(0, paren - 1);
      else if (c === '[') bracket++;
      else if (c === ']') bracket = _Math.max(0, bracket - 1);
      else if (c === ',' && paren === 0 && bracket === 0) { out.push(src.slice(start, i)); start = i + 1; }
    }
    out.push(src.slice(start));
    return out;
  }

  function parseCompound(src) {
    var comp = { tag: null, id: null, classes: [], attrs: [], pseudos: [] };
    var i = 0, n = src.length;
    
    var m = /^([a-zA-Z][a-zA-Z0-9_-]*|\*)/.exec(src);
    if (m) { comp.tag = m[1].toLowerCase(); i = m[0].length; }
    while (i < n) {
      var c = src.charAt(i);
      if (c === '#') {
        var mi = /^#([a-zA-Z0-9_-]+)/.exec(src.slice(i)); if (!mi) return null;
        comp.id = mi[1]; i += mi[0].length; continue;
      }
      if (c === '.') {
        var mc = /^\.([a-zA-Z0-9_-]+)/.exec(src.slice(i)); if (!mc) return null;
        comp.classes.push(mc[1]); i += mc[0].length; continue;
      }
      if (c === '[') {
        var end = findAttributeEnd(src, i); if (end < 0) return null;
        var body = src.slice(i + 1, end).trim();
        var am = /^([a-zA-Z_][a-zA-Z0-9_:.-]*)(?:\s*([~|^$*]?=)\s*(?:'([^']*)'|"([^"]*)"|([^\s]+)))?(?:\s*(i))?$/i.exec(body);
        if (!am) return null;
        comp.attrs.push({ name: am[1].toLowerCase(), op: am[2] || null, value: am[3] !== undefined ? am[3] : (am[4] !== undefined ? am[4] : (am[5] !== undefined ? am[5] : null)), ci: !!am[6] });
        i = end + 1; continue;
      }
      if (c === ':') {
        if (src.charAt(i + 1) === ':') { 
          var pe = /^::[a-zA-Z-]+/.exec(src.slice(i)); if (!pe) return null; i += pe[0].length; continue;
        }
        var mp = /^:([a-zA-Z-]+)(?:\(([^()]*(?:\([^()]*\)[^()]*)*)\))?/.exec(src.slice(i)); if (!mp) return null;
        comp.pseudos.push({ name: mp[1].toLowerCase(), arg: mp[2] !== undefined ? mp[2].trim() : null });
        i += mp[0].length; continue;
      }
      return null; 
    }
    return comp;
  }
  function findAttributeEnd(src, start) {
    var quote = '';
    for (var i = start + 1; i < src.length; i++) {
      var c = src.charAt(i);
      if (quote) { if (c === quote) quote = ''; continue; }
      if (c === '"' || c === "'") { quote = c; continue; }
      if (c === ']') return i;
    }
    return -1;
  }

  function parseSelector(src) {
    src = _String(src || '').trim();
    if (!src || src.length > 1024) return null;
    if (hasOwn(selectorCache, src)) return selectorCache[src];
    var parts = [];
    var i = 0, n = src.length;
    var expectCompound = true;
    while (i < n) {
      
      var ws = false;
      while (i < n && /\s/.test(src.charAt(i))) { ws = true; i++; }
      if (i >= n) break;
      var combinator = null;
      var c = src.charAt(i);
      if (c === '>' || c === '+' || c === '~') { combinator = c; i++; while (i < n && /\s/.test(src.charAt(i))) i++; }
      else if (parts.length && ws) combinator = ' ';
      if (expectCompound && combinator) return cacheSelector(src, null);
      
      var start = i, quote = '', paren = 0, bracket = 0;
      while (i < n) {
        c = src.charAt(i);
        if (quote) { if (c === quote) quote = ''; i++; continue; }
        if (c === '"' || c === "'") { quote = c; i++; continue; }
        if (c === '(') { paren++; i++; continue; }
        if (c === ')') { paren--; i++; continue; }
        if (c === '[') { bracket++; i++; continue; }
        if (c === ']') { bracket--; i++; continue; }
        if (paren === 0 && bracket === 0 && (/\s/.test(c) || c === '>' || c === '+' || c === '~')) break;
        i++;
      }
      var compText = src.slice(start, i);
      if (!compText) return cacheSelector(src, null);
      var comp = parseCompound(compText);
      if (!comp) return cacheSelector(src, null);
      if (parts.length) parts.push({ combinator: combinator || ' ', compound: comp });
      else parts.push({ combinator: null, compound: comp });
      expectCompound = false;
    }
    if (!parts.length) return cacheSelector(src, null);
    return cacheSelector(src, parts);
  }
  function cacheSelector(src, parts) {
    if (selectorCacheKeys.length > 64) { var old = selectorCacheKeys.shift(); delete selectorCache[old]; }
    if (!hasOwn(selectorCache, src)) selectorCacheKeys.push(src);
    selectorCache[src] = parts;
    return parts;
  }
  function parseSelectorList(src) {
    var list = splitSelectorList(_String(src || ''));
    var out = [];
    for (var i = 0; i < list.length && i < 32; i++) {
      var p = parseSelector(list[i].trim());
      if (p) out.push(p);
    }
    return out;
  }

  function classTokens(el) {
    var c = readAttr(el, 'class') || '';
    var parts = c.split(/\s+/);
    var out = [];
    for (var i = 0; i < parts.length; i++) if (parts[i]) out.push(parts[i]);
    return out;
  }
  function elementChildren(el) { return el && el._children ? el._children : []; }
  function previousElementSibling(el) {
    var p = el._parent; if (!p) return null;
    var ch = p._children; var idx = ch.indexOf(el);
    for (var i = idx - 1; i >= 0; i--) if (ch[i]._tag) return ch[i];
    return null;
  }
  function nthChildIndex(el) {
    var p = el._parent; if (!p) return 1;
    return p._children.indexOf(el) + 1;
  }
  function parseNth(arg) {
    if (!arg) return null;
    arg = arg.replace(/\s+/g, '').toLowerCase();
    if (arg === 'odd') return { a: 2, b: 1 };
    if (arg === 'even') return { a: 2, b: 0 };
    var m = /^([+-]?\d*)n([+-]\d+)?$/.exec(arg);
    if (m) { var a = m[1] === '' || m[1] === '+' ? 1 : (m[1] === '-' ? -1 : _Number(m[1])); return { a: a, b: m[2] ? _Number(m[2]) : 0 }; }
    if (/^[+-]?\d+$/.test(arg)) return { a: 0, b: _Number(arg) };
    return null;
  }
  function matchesNth(index, nth) {
    if (!nth) return false;
    if (nth.a === 0) return index === nth.b;
    var diff = index - nth.b;
    return diff % nth.a === 0 && diff / nth.a >= 0;
  }

  function attrValueForSelector(el, name) {
    if (name === 'class') return readAttr(el, 'class');
    if (name === 'id') return readAttr(el, 'id');
    if (name === 'checked') return isCheckable(el) && el._checked ? '' : null;
    if (name === 'disabled') return el._disabled ? '' : null;
    if (name === 'selected') return isOptionElement(el) && el._selected ? '' : null;
    return readAttr(el, name);
  }

  function matchesCompound(el, comp) {
    if (comp.tag && comp.tag !== '*' && el._tag !== comp.tag) return false;
    if (comp.id !== null && (readAttr(el, 'id') || '') !== comp.id) return false;
    if (comp.classes.length) {
      var cls = classTokens(el);
      for (var i = 0; i < comp.classes.length; i++) if (cls.indexOf(comp.classes[i]) < 0) return false;
    }
    for (var ai = 0; ai < comp.attrs.length; ai++) {
      var a = comp.attrs[ai];
      var actual = attrValueForSelector(el, a.name);
      if (a.op === null) { if (actual === null) return false; continue; }
      if (actual === null) return false;
      var av = _String(actual), bv = _String(a.value == null ? '' : a.value);
      if (a.ci) { av = av.toLowerCase(); bv = bv.toLowerCase(); }
      var ok = false;
      if (a.op === '=') ok = av === bv;
      else if (a.op === '~=') ok = (' ' + av.split(/\s+/).join(' ') + ' ').indexOf(' ' + bv + ' ') >= 0;
      else if (a.op === '|=') ok = av === bv || av.slice(0, bv.length + 1) === bv + '-';
      else if (a.op === '^=') ok = av.slice(0, bv.length) === bv;
      else if (a.op === '$=') ok = bv.length === 0 || av.slice(-bv.length) === bv;
      else if (a.op === '*=') ok = av.indexOf(bv) >= 0;
      if (!ok) return false;
    }
    for (var pi = 0; pi < comp.pseudos.length; pi++) {
      var ps = comp.pseudos[pi];
      var pn = ps.name;
      if (pn === 'first-child') { if (nthChildIndex(el) !== 1) return false; }
      else if (pn === 'last-child') { var p = el._parent; if (!p || p._children.indexOf(el) !== p._children.length - 1) return false; }
      else if (pn === 'only-child') { var p2 = el._parent; if (!p2 || p2._children.length !== 1) return false; }
      else if (pn === 'nth-child') { if (!matchesNth(nthChildIndex(el), parseNth(ps.arg))) return false; }
      else if (pn === 'checked') { if (!(isCheckable(el) && el._checked) && !(isOptionElement(el) && el._selected)) return false; }
      else if (pn === 'disabled') { if (!el._disabled && !(isOptionElement(el) && optionDisabled(el))) return false; }
      else if (pn === 'enabled') { if (el._disabled || !isControlElement(el)) return false; }
      else if (pn === 'required') { if (!hasAttr(el, 'required')) return false; }
      else if (pn === 'optional') { if (hasAttr(el, 'required')) return false; }
      else if (pn === 'read-only') { if (!hasAttr(el, 'readonly') && isControlElement(el)) return false; }
      else if (pn === 'read-write') { if (hasAttr(el, 'readonly') || !isControlElement(el)) return false; }
      else if (pn === 'valid' || pn === 'invalid') {
        if (!isControlElement(el)) return false;
        var vv = computeValidity(el, true).valid;
        if ((pn === 'valid') !== vv) return false;
      } else if (pn === 'not') {
        var inner = parseCompound(ps.arg || '');
        if (inner && matchesCompound(el, inner)) return false;
      } else if (pn === 'is' || pn === 'where') {
        var found = false; var ss = splitSelectorList(ps.arg || '');
        for (var si = 0; si < ss.length; si++) { var ip = parseSelector(ss[si].trim()); if (ip && matchesParts(el, ip, ip.length - 1)) { found = true; break; } }
        if (!found) return false;
      } else {
        
        return false;
      }
    }
    return true;
  }

  function matchesParts(el, parts, index) {
    if (index < 0) return true;
    if (!matchesCompound(el, parts[index].compound)) return false;
    if (index === 0) return true;
    var comb = parts[index].combinator;
    if (comb === ' ') {
      var p = el._parent;
      while (p) { if (matchesParts(p, parts, index - 1)) return true; p = p._parent; }
      return false;
    }
    if (comb === '>') { return el._parent ? matchesParts(el._parent, parts, index - 1) : false; }
    if (comb === '+' || comb === '~') {
      var prev = previousElementSibling(el);
      if (comb === '+') return prev ? matchesParts(prev, parts, index - 1) : false;
      while (prev) { if (matchesParts(prev, parts, index - 1)) return true; prev = previousElementSibling(prev); }
      return false;
    }
    return false;
  }

  function matchesSelectorList(el, src) {
    var list = parseSelectorList(src);
    for (var i = 0; i < list.length; i++) if (matchesParts(el, list[i], list[i].length - 1)) return true;
    return false;
  }
  function queryWithin(root, src, firstOnly) {
    var list = parseSelectorList(src);
    if (!list.length) return firstOnly ? null : [];
    var out = [];
    
    for (var i = 0; i < allElements.length; i++) {
      var el = allElements[i];
      if (root && !isDescendantOf(el, root)) continue;
      var matched = false;
      for (var li = 0; li < list.length; li++) if (matchesParts(el, list[li], list[li].length - 1)) { matched = true; break; }
      if (matched) { if (firstOnly) return el; out.push(el); }
    }
    return firstOnly ? null : out;
  }
  function isDescendantOf(el, root) { var p = el._parent; while (p) { if (p === root) return true; p = p._parent; } return false; }

  
  var documentFacade = null;

  function resetRadioGroup(radio, skipMark) {
    if (!isInputElement(radio) || inputType(radio) !== 'radio' || !radio._checked) return;
    var owner = formOwner(radio); var name = readAttr(radio, 'name'); if (!name) return;
    for (var i = 0; i < allElements.length; i++) {
      var other = allElements[i];
      if (other === radio || !isInputElement(other) || inputType(other) !== 'radio') continue;
      if (readAttr(other, 'name') !== name) continue;
      if (formOwner(other) !== owner) continue;
      if (other._checked) { if (!skipMark) markDirty(other); other._checked = false; }
    }
  }

  function makeStyle(el) {
    var target = el._styleTarget;
    function setValue(name, value) {
      name = stylePropertyName(name);
      if (!name || name.length > 128) return;
      markDirty(el);
      var v = value == null ? '' : cleanString(_String(value), 2048);
      if (v === '') delete target[name]; else target[name] = v;
    }
    if (_Proxy) return new _Proxy(target, {
      set: function (t, prop, value) { if (typeof prop === 'string') { setValue(prop, value); return true; } t[prop] = value; return true; },
      deleteProperty: function (t, prop) { if (typeof prop === 'string' && hasOwn(t, prop)) { markDirty(el); delete t[prop]; } return true; }
    });
    
    var fallback = {
      setProperty: setValue,
      removeProperty: function (name) { var n = stylePropertyName(name); if (hasOwn(target, n)) { markDirty(el); delete target[n]; } return ''; },
      getPropertyValue: function (name) { var n = stylePropertyName(name); return hasOwn(target, n) ? target[n] : ''; }
    };
    ['display', 'visibility', 'color', 'backgroundColor', 'width', 'height', 'opacity', 'position', 'overflow'].forEach(function (p) {
      _Object.defineProperty(fallback, p, { enumerable: true, get: function () { return target[p] || ''; }, set: function (v) { setValue(p, v); } });
    });
    return fallback;
  }

  class Element {
    constructor(spec) {
      this._key = cleanString(spec.key == null ? '' : _String(spec.key), 128);
      this._tag = cleanString(spec.tag == null ? '' : _String(spec.tag), 64).toLowerCase();
      this._a = Object.create(null);
      var attrs = spec.attributes || {};
      var ak = keysOf(attrs);
      for (var i = 0; i < ak.length; i++) {
        var an = attrName(ak[i]);
        if (!an || an.length > 128) continue;
        this._a[an] = cleanString(attrs[ak[i]] == null ? '' : _String(attrs[ak[i]]), 2048);
      }
      this._text = cleanString(spec.text == null ? '' : _String(spec.text), MAX_STRING);
      this._textSet = false;
      this._innerHTML = '';
      this._children = [];
      this._parent = null;
      this._listeners = Object.create(null);
      this._inline = Object.create(null);
      this._styleTarget = parseStyle(this._a.style || '');
      delete this._a.style; 
      this._styleCssTextAtInit = formatStyle(this._styleTarget);
      this._style = makeStyle(this);
      this._dataset = Object.create(null);
      var dkeys = keysOf(this._a);
      for (var di = 0; di < dkeys.length; di++) if (dkeys[di].slice(0, 5) === 'data-') this._dataset[datasetKey(dkeys[di])] = this._a[dkeys[di]];
      this._value = this._a.value !== undefined ? this._a.value : '';
      if (isTextAreaElement(this)) this._value = this._text;
      if (isCheckable(this) && this._value === '') this._value = 'on';
      this._valueDirty = false;
      this._checked = isCheckable(this) && hasAttr(this, 'checked');
      this._selected = isOptionElement(this) && hasAttr(this, 'selected');
      this._disabled = false; 
      this._multiple = isSelectElement(this) && hasAttr(this, 'multiple');
      this._customValidity = '';
      this._validity = null;
      this._validationMessage = '';
      this._baseD = null; this._base = null;
      this._checkingValidity = false;
      this._form = null; 
    }
    get key() { return this._key; }
    get tagName() { return this._tag.toUpperCase(); }
    get nodeName() { return this.tagName; }
    get localName() { return this._tag; }
    get nodeType() { return 1; }
    get namespaceURI() { return this._tag === 'svg' ? 'http://www.w3.org/2000/svg' : 'http://www.w3.org/1999/xhtml'; }
    get ownerDocument() { return documentFacade; }
    get parentElement() { return this._parent; }
    get parentNode() { return this._parent; }
    get children() { return this._children.slice(); }
    get childNodes() { return this._children.slice(); }
    get childElementCount() { return this._children.length; }
    get firstElementChild() { return this._children[0] || null; }
    get lastElementChild() { return this._children[this._children.length - 1] || null; }
    get firstChild() { return this.firstElementChild; }
    get lastChild() { return this.lastElementChild; }
    get id() { return readAttr(this, 'id') || ''; }
    set id(v) { setAttributeInternal(this, 'id', v); }
    get name() { return readAttr(this, 'name') || ''; }
    set name(v) { setAttributeInternal(this, 'name', v); }
    get type() { if (isSelectElement(this)) return this._multiple ? 'select-multiple' : 'select-one'; if (isTextAreaElement(this)) return 'textarea'; return inputType(this); }
    set type(v) { setAttributeInternal(this, 'type', v); }
    get className() { return readAttr(this, 'class') || ''; }
    set className(v) { markDirty(this); setAttributeInternal(this, 'class', v == null ? '' : _String(v)); }
    get classList() { var el = this; return {
      add: function () { var toks = validateClassTokens(arguments); classListMutate(el, toks, true); },
      remove: function () { var toks = validateClassTokens(arguments); classListMutate(el, toks, false); },
      toggle: function (token, force) { return classListToggle(el, token, force); },
      contains: function (token) { return classTokens(el).indexOf(_String(token)) >= 0; },
      replace: function (a, b) { return classListReplace(el, a, b); },
      item: function (i) { return classTokens(el)[i] || null; },
      get length() { return classTokens(el).length; },
      get value() { return readAttr(el, 'class') || ''; },
      toString: function () { return readAttr(el, 'class') || ''; }
    }; }
    get hidden() { return hasAttr(this, 'hidden'); }
    set hidden(v) { markDirty(this); if (v) setAttributeInternal(this, 'hidden', ''); else removeAttributeInternal(this, 'hidden'); }
    get required() { return hasAttr(this, 'required'); }
    set required(v) { if (v) setAttributeInternal(this, 'required', ''); else removeAttributeInternal(this, 'required'); }
    get readOnly() { return hasAttr(this, 'readonly'); }
    set readOnly(v) { if (v) setAttributeInternal(this, 'readonly', ''); else removeAttributeInternal(this, 'readonly'); }
    get disabled() { return !!this._disabled; }
    set disabled(v) { markDirty(this); this._disabled = !!v; if (v) setAttributeInternal(this, 'disabled', '', true); else removeAttributeInternal(this, 'disabled', true); }
    get checked() { return !!this._checked; }
    set checked(v) { if (!isCheckable(this)) { this._checked = !!v; return; } markDirty(this); this._checked = !!v; resetRadioGroup(this); }
    get defaultChecked() { return hasAttr(this, 'checked'); }
    set defaultChecked(v) { if (v) setAttributeInternal(this, 'checked', ''); else removeAttributeInternal(this, 'checked'); }
    get value() { if (isSelectElement(this)) { var v = selectValue(this); return this._multiple ? (_Array.isArray(v) ? (v[0] || '') : '') : v; } return this._value; }
    set value(v) { setControlValue(this, v); }
    get defaultValue() { return readAttr(this, 'value') || ''; }
    set defaultValue(v) { setAttributeInternal(this, 'value', v); }
    get selected() { return isOptionElement(this) ? !!this._selected : false; }
    set selected(v) { setOptionSelected(this, !!v); }
    get selectedIndex() { return isSelectElement(this) ? selectIndex(this) : -1; }
    set selectedIndex(v) { setSelectIndex(this, v); }
    get multiple() { return isSelectElement(this) ? this._multiple : hasAttr(this, 'multiple'); }
    set multiple(v) { this._multiple = !!v; if (v) setAttributeInternal(this, 'multiple', ''); else removeAttributeInternal(this, 'multiple'); }
    get options() { if (!isSelectElement(this)) return undefined; return optionList(this); }
    get selectedOptions() { if (!isSelectElement(this)) return undefined; return selectedOptions(this); }
    get length() { if (isSelectElement(this)) return optionList(this).length; if (this._tag === 'form') return formControls(this).length; return undefined; }
    get textContent() { return getText(this); }
    set textContent(v) { setText(this, v); }
    get innerText() { return getText(this); }
    set innerText(v) { setText(this, v); }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) { markDirty(this); this._innerHTML = cleanString(v == null ? '' : _String(v), MAX_STRING); if (this._children && this._children.length && this._innerHTML === '') { for (var i=0;i<this._children.length;i++) this._children[i]._parent = null; this._children = []; } }
    get outerHTML() { return this._innerHTML; }
    get style() { return this._style; }
    set style(v) { if (typeof v === 'string') { markDirty(this); this._styleTarget = parseStyle(v); this._style = makeStyle(this); } }
    get dataset() { return this._dataset; }
    get attributes() { var out = []; var ks = keysOf(this._a); for (var i=0;i<ks.length;i++) out.push({ name: ks[i], value: this._a[ks[i]] }); out.length = ks.length; return out; }
    get title() { return readAttr(this, 'title') || ''; }
    set title(v) { setAttributeInternal(this, 'title', v); }
    get placeholder() { return readAttr(this, 'placeholder') || ''; }
    set placeholder(v) { setAttributeInternal(this, 'placeholder', v); }
    get href() { return readAttr(this, 'href') || ''; }
    set href(v) { setAttributeInternal(this, 'href', v); }
    get src() { return readAttr(this, 'src') || ''; }
    set src(v) { setAttributeInternal(this, 'src', v); }
    get alt() { return readAttr(this, 'alt') || ''; }
    set alt(v) { setAttributeInternal(this, 'alt', v); }
    get action() { return readAttr(this, 'action') || ''; }
    set action(v) { setAttributeInternal(this, 'action', v); }
    get method() { return readAttr(this, 'method') || ''; }
    set method(v) { setAttributeInternal(this, 'method', v); }
    get enctype() { return readAttr(this, 'enctype') || ''; }
    set enctype(v) { setAttributeInternal(this, 'enctype', v); }
    get target() { return readAttr(this, 'target') || ''; }
    set target(v) { setAttributeInternal(this, 'target', v); }
    get noValidate() { return hasAttr(this, 'novalidate'); }
    set noValidate(v) { if (v) setAttributeInternal(this, 'novalidate', ''); else removeAttributeInternal(this, 'novalidate'); }
    get form() { return formOwner(this); }
    get labels() {
      var out = [];
      var id = readAttr(this, 'id');
      for (var i=0;i<allElements.length;i++) if (allElements[i]._tag === 'label') {
        var l = allElements[i];
        if ((id && readAttr(l, 'for') === id) || isDescendantOf(this, l)) out.push(l);
      }
      return out;
    }
    get formAction() { return readAttr(this, 'formaction') || ''; }
    set formAction(v) { setAttributeInternal(this, 'formaction', v); }
    get formMethod() { return readAttr(this, 'formmethod') || ''; }
    set formMethod(v) { setAttributeInternal(this, 'formmethod', v); }
    get formNoValidate() { return hasAttr(this, 'formnovalidate'); }
    set formNoValidate(v) { if (v) setAttributeInternal(this, 'formnovalidate', ''); else removeAttributeInternal(this, 'formnovalidate'); }
    get min() { return readAttr(this, 'min') || ''; }
    set min(v) { setAttributeInternal(this, 'min', v); }
    get max() { return readAttr(this, 'max') || ''; }
    set max(v) { setAttributeInternal(this, 'max', v); }
    get step() { return readAttr(this, 'step') || ''; }
    set step(v) { setAttributeInternal(this, 'step', v); }
    get minLength() { var v = readAttr(this, 'minlength'); return v === null ? -1 : _Number(v); }
    set minLength(v) { setAttributeInternal(this, 'minlength', v); }
    get maxLength() { var v = readAttr(this, 'maxlength'); return v === null ? -1 : _Number(v); }
    set maxLength(v) { setAttributeInternal(this, 'maxlength', v); }
    get pattern() { return readAttr(this, 'pattern') || ''; }
    set pattern(v) { setAttributeInternal(this, 'pattern', v); }
    get cols() { var v = readAttr(this, 'cols'); return v === null ? 20 : _Number(v); }
    set cols(v) { setAttributeInternal(this, 'cols', v); }
    get rows() { var v = readAttr(this, 'rows'); return v === null ? 2 : _Number(v); }
    set rows(v) { setAttributeInternal(this, 'rows', v); }
    get size() { var v = readAttr(this, 'size'); return v === null ? 20 : _Number(v); }
    set size(v) { setAttributeInternal(this, 'size', v); }
    get htmlFor() { return readAttr(this, 'for') || ''; }
    set htmlFor(v) { setAttributeInternal(this, 'for', v); }
    get control() { if (this._tag !== 'label') return undefined; var id = readAttr(this, 'for'); if (id) return elementsById[id] || null; return descendants(this, isControlElement, [])[0] || null; }

    getAttribute(name) { return readAttr(this, name); }
    getAttributeNames() { return keysOf(this._a); }
    hasAttribute(name) { return hasAttr(this, name); }
    setAttribute(name, value) { markDirty(this); setAttributeInternal(this, name, value); }
    removeAttribute(name) { markDirty(this); removeAttributeInternal(this, name); }
    toggleAttribute(name, force) { var has = hasAttr(this, name); var want = force === undefined ? !has : !!force; if (want === has) return has; if (want) this.setAttribute(name, ''); else this.removeAttribute(name); return want; }

    getRootNode() { return documentFacade; }
    closest(selector) { var el = this; while (el) { if (matchesSelectorList(el, selector)) return el; el = el._parent; } return null; }
    matches(selector) { return matchesSelectorList(this, selector); }
    contains(other) { if (other === this) return true; var p = other && other._parent; while (p) { if (p === this) return true; p = p._parent; } return false; }
    compareDocumentPosition() { return 0; }
    getElementsByTagName(tag) { return queryWithin(this, _String(tag || '*').toLowerCase(), false); }
    getElementsByClassName(cls) { var sel = '.' + _String(cls || '').trim().split(/\s+/).join('.'); return queryWithin(this, sel, false); }
    getElementsByName(name) { return getElementsByName(name, this); }
    querySelector(selector) { return queryWithin(this, selector, true); }
    querySelectorAll(selector) { return queryWithin(this, selector, false); }

    appendChild(child) { if (child && typeof child === 'object') { if (child._parent) { var pc = child._parent._children; var pi = pc.indexOf(child); if (pi >= 0) pc.splice(pi, 1); } child._parent = this; this._children.push(child); if (isOptionElement(child) && isSelectElement(this)) initSelect(this); } return child; }
    removeChild(child) { if (child && child._parent === this) { var i = this._children.indexOf(child); if (i >= 0) this._children.splice(i, 1); child._parent = null; } return child; }
    remove() { if (this._parent) { var p = this._parent; var i = p._children.indexOf(this); if (i >= 0) p._children.splice(i, 1); this._parent = null; } }
    cloneNode() { return null; }

    addEventListener(type, listener, options) { addListener(this, type, listener, options); }
    removeEventListener(type, listener, options) { removeListener(this, type, listener, options); }
    dispatchEvent(event) { return dispatchSynthetic(this, event); }

    focus() { }
    blur() { }
    click() { if (this._disabled) return; var ev = new EventFacade('click', { bubbles: true, cancelable: true }); dispatchSynthetic(this, ev); }
    requestSubmit(submitter) { if (isControlElement(this)) { var f = formOwner(this); if (f) return requestSubmitFacade(f, submitter || this); return false; } return requestSubmitFacade(this, submitter); }
    reset() { if (this._tag === 'form') formReset(this); }
    submit() { if (this._tag === 'form') {  var action = readAttr(this, 'action'); if (action) recordNavigation(action); } }

    get elements() { if (this._tag !== 'form' && this._tag !== 'fieldset') return undefined; return formControls(this); }
    get namedItem() { return undefined; }

    get checkValidityForm() { return undefined; }
    get validity() { return validityObject(this); }
    get validationMessage() { return this._validationMessage || (isControlElement(this) ? validationMessageFor(this) : ''); }
    get willValidate() { return willValidate(this); }
    setCustomValidity(message) { if (isControlElement(this)) { markDirty(this); this._customValidity = message == null ? '' : cleanString(_String(message), 1024); this._validationMessage = this._customValidity; } }
    checkValidity() { if (this._tag === 'form' || this._tag === 'fieldset') return formCheckValidity(this); return elementCheckValidity(this); }
    reportValidity() { if (this._tag === 'form' || this._tag === 'fieldset') return formCheckValidity(this); return elementCheckValidity(this); }

    getClientRects() { return []; }
    getBoundingClientRect() { return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: function () { return {}; } }; }
    scrollIntoView() { }
    scroll() { }
    scrollTo() { }

    toString() { return '[object HTML' + (this._tag ? this._tag.charAt(0).toUpperCase() + this._tag.slice(1) : '') + 'Element]'; }
  }

  function validateClassTokens(args) { var out = []; for (var i=0;i<args.length;i++) { var t = _String(args[i]); if (!t || /\s/.test(t)) throw new _Error('class token must not contain whitespace'); out.push(t); } return out; }
  function classListMutate(el, tokens, add) { markDirty(el); var cls = classTokens(el); var changed = false; for (var i=0;i<tokens.length;i++) { var idx = cls.indexOf(tokens[i]); if (add && idx < 0) { cls.push(tokens[i]); changed = true; } else if (!add && idx >= 0) { cls.splice(idx, 1); changed = true; } } if (changed) setAttributeInternal(el, 'class', cls.join(' ')); }
  function classListToggle(el, token, force) { token = _String(token); if (!token || /\s/.test(token)) throw new _Error('invalid token'); var cls = classTokens(el); var idx = cls.indexOf(token); var want = force === undefined ? idx < 0 : !!force; if (want === (idx >= 0)) return want; markDirty(el); if (want) cls.push(token); else cls.splice(idx, 1); setAttributeInternal(el, 'class', cls.join(' ')); return want; }
  function classListReplace(el, oldTok, newTok) { oldTok = _String(oldTok); newTok = _String(newTok); var cls = classTokens(el); var idx = cls.indexOf(oldTok); if (idx < 0) return false; markDirty(el); cls[idx] = newTok; setAttributeInternal(el, 'class', cls.join(' ')); return true; }

  function setAttributeInternal(el, name, value, noRefresh) {
    markDirty(el);
    var n = attrName(name); if (!n || n.length > 128) return;
    var v = cleanString(value == null ? '' : _String(value), 2048);
    if (n === 'style') { el._styleTarget = parseStyle(v); el._style = makeStyle(el); el._a.style = v; } 
    if (n === 'style') { delete el._a.style; } 
    else el._a[n] = v;
    if (n === 'data-') { }
    if (n.slice(0,5) === 'data-') el._dataset[datasetKey(n)] = v;
    if (n === 'class') {  }
    if (n === 'multiple' && isSelectElement(el)) { el._multiple = true; initSelect(el); }
    if (n === 'value' && isControlElement(el) && !el._valueDirty) el._value = v;
    if (n === 'checked' && isCheckable(el)) el._checked = true;
    if (n === 'selected' && isOptionElement(el)) setOptionSelected(el, true);
    if (n === 'disabled') { if (!noRefresh) el._disabled = true; }
    if (n === 'id') {  elementsById[v] = el; }
  }
  function removeAttributeInternal(el, name, noRefresh) {
    markDirty(el);
    var n = attrName(name); if (!n) return;
    if (n === 'style') { el._styleTarget = Object.create(null); el._style = makeStyle(el); }
    delete el._a[n];
    if (n.slice(0,5) === 'data-') delete el._dataset[datasetKey(n)];
    if (n === 'multiple' && isSelectElement(el)) { el._multiple = false; initSelect(el); }
    if (n === 'checked' && isCheckable(el)) el._checked = false;
    if (n === 'selected' && isOptionElement(el)) setOptionSelected(el, false);
    if (n === 'disabled') { if (!noRefresh) el._disabled = false; }
  }

  function setControlValue(el, v, fromPatch) {
    if (isSelectElement(el)) {
      if (!fromPatch) markDirty(el);
      var opts = optionList(el);
      if (_Array.isArray(v)) {
        for (var i=0;i<opts.length;i++) setOptionSelected(el && opts[i], v.indexOf(optionValue(opts[i])) >= 0, true);
      } else {
        var target = v == null ? '' : _String(v);
        var found = false;
        for (var j=0;j<opts.length;j++) {
          var match = optionValue(opts[j]) === target;
          if (match && (el._multiple || !found)) { setOptionSelected(opts[j], true, true); found = true; }
          else setOptionSelected(opts[j], false, true);
        }
      }
      return;
    }
    if (!isControlElement(el)) return;
    if (!fromPatch) markDirty(el);
    el._value = v == null ? '' : cleanString(_String(v), MAX_STRING);
    el._valueDirty = true;
  }

  function setOptionSelected(option, selected, silent) {
    if (!isOptionElement(option)) return;
    var select = null; var p = option._parent; while (p) { if (isSelectElement(p)) { select = p; break; } p = p._parent; }
    if (select) markDirty(select);
    if (selected && select && !select._multiple) {
      var opts = optionList(select);
      for (var i=0;i<opts.length;i++) if (opts[i] !== option && opts[i]._selected) { opts[i]._selected = false; }
    }
    if (option._selected !== !!selected) { option._selected = !!selected; }
    void silent;
  }

  function setSelectIndex(select, v) {
    if (!isSelectElement(select)) return;
    markDirty(select);
    var i = _Number(v); if (!isFinite(i)) i = -1; i = i < 0 ? -1 : _Math.floor(i);
    var opts = optionList(select);
    for (var j=0;j<opts.length;j++) opts[j]._selected = (j === i);
  }

  function formControls(formOrFieldset) {
    var arr = [];
    if (!formOrFieldset) return arr;
    if (formOrFieldset._tag === 'form') {
      for (var i=0;i<allElements.length;i++) { var el = allElements[i]; if (isControlElement(el) && formOwner(el) === formOrFieldset) arr.push(el); }
    } else {
      descendants(formOrFieldset, isControlElement, arr);
    }
    
    for (var j=0;j<arr.length;j++) { var name = readAttr(arr[j], 'name') || readAttr(arr[j], 'id'); if (name && arr[name] === undefined) arr[name] = arr[j]; }
    arr.namedItem = function (n) { return arr[n] || null; };
    arr.item = function (i) { return arr[i] || null; };
    return arr;
  }

  
  function firstLegend(fieldset) { var ch = fieldset._children; for (var i=0;i<ch.length;i++) if (ch[i]._tag === 'legend') return ch[i]; return null; }
  function disabledByFieldset(el) {
    var p = el._parent;
    while (p) {
      if (p._tag === 'fieldset' && hasAttr(p, 'disabled')) {
        var legend = firstLegend(p);
        if (!(legend && (legend === el || isDescendantOf(el, legend)))) return true;
      }
      p = p._parent;
    }
    return false;
  }
  function computeDisabled(el) { return hasAttr(el, 'disabled') || disabledByFieldset(el); }

  function initSelect(select) {
    if (!isSelectElement(select)) return;
    select._multiple = hasAttr(select, 'multiple');
    var opts = optionList(select); var any = false;
    for (var i=0;i<opts.length;i++) if (opts[i]._selected) { any = true; break; }
    if (!select._multiple && opts.length && !any) {
      var chosen = -1;
      for (var j=0;j<opts.length;j++) if (!optionDisabled(opts[j])) { chosen = j; break; }
      if (chosen < 0) chosen = 0;
      opts[chosen]._selected = true;
    }
    
    if (!select._multiple) { var seen = false; for (var k=0;k<opts.length;k++) if (opts[k]._selected) { if (seen) opts[k]._selected = false; else seen = true; } }
  }

  function formAssociatedControls(form) { return formControls(form); } 

  
  function makeEvent(type, init) {
    var e = new EventFacade(type, init || {});
    return e;
  }
  class EventFacade {
    constructor(type, init) {
      init = init || {};
      this.type = _String(type || '');
      this.bubbles = !!init.bubbles;
      this.cancelable = !!init.cancelable;
      this.composed = !!init.composed;
      this.detail = init.detail;
      this.submitter = init.submitter || null;
      this.target = null; this.currentTarget = null; this.srcElement = null;
      this.defaultPrevented = false; this._stopped = false; this._immediatelyStopped = false;
      this.eventPhase = 0; this.isTrusted = false; this.timeStamp = 0;
      this._returnValue = true;
    }
    get returnValue() { return this._returnValue; }
    set returnValue(v) { if (v === false) this.preventDefault(); else this._returnValue = true; }
    preventDefault() { if (this.cancelable) { this.defaultPrevented = true; this._returnValue = false; } }
    stopPropagation() { this._stopped = true; }
    stopImmediatePropagation() { this._stopped = true; this._immediatelyStopped = true; }
    composedPath() { if (!this.target) return []; var out = []; var p = this.target; while (p) { out.push(p); p = p._parent; } if (documentFacade) out.push(documentFacade); out.push(windowFacade); return out; }
    get AT_TARGET() { return 2; } get BUBBLING_PHASE() { return 3; } get CAPTURING_PHASE() { return 1; }
  }
  EventFacade.AT_TARGET = 2; EventFacade.BUBBLING_PHASE = 3; EventFacade.CAPTURING_PHASE = 1; EventFacade.NONE = 0;
  class CustomEventFacade extends EventFacade { constructor(type, init) { super(type, init); this.detail = init && hasOwn(init, 'detail') ? init.detail : null; } }
  class KeyboardEventFacade extends EventFacade { constructor(type, init) { super(type, init); init = init || {}; this.key = init.key || ''; this.code = init.code || ''; this.keyCode = init.keyCode || 0; this.which = init.which || this.keyCode; this.altKey=!!init.altKey; this.ctrlKey=!!init.ctrlKey; this.metaKey=!!init.metaKey; this.shiftKey=!!init.shiftKey; } }
  class MouseEventFacade extends EventFacade { constructor(type, init) { super(type, init); init = init || {}; this.button = init.button || 0; this.buttons = init.buttons || 0; this.clientX = init.clientX || 0; this.clientY = init.clientY || 0; this.altKey=!!init.altKey; this.ctrlKey=!!init.ctrlKey; this.metaKey=!!init.metaKey; this.shiftKey=!!init.shiftKey; } }
  class InputEventFacade extends EventFacade { constructor(type, init) { super(type, init); this.data = init && init.data || null; this.inputType = init && init.inputType || ''; } }

  function addListener(target, type, listener, options) {
    if (!listener || (typeof listener !== 'function' && typeof listener !== 'object')) return;
    type = _String(type || '').toLowerCase(); if (!type || type.length > 64) return;
    var capture = false, once = false;
    if (typeof options === 'boolean') capture = options;
    else if (options) { capture = !!options.capture; once = !!options.once; }
    var list = target._listeners[type]; if (!list) { list = []; target._listeners[type] = list; }
    for (var i=0;i<list.length;i++) if (list[i].listener === listener && list[i].capture === capture) return; 
    if (list.length < 128) list.push({ listener: listener, capture: capture, once: once });
  }
  function removeListener(target, type, listener, options) {
    type = _String(type || '').toLowerCase(); var list = target._listeners[type]; if (!list) return;
    var capture = typeof options === 'boolean' ? options : !!(options && options.capture);
    for (var i=0;i<list.length;i++) if (list[i].listener === listener && list[i].capture === capture) { list.splice(i, 1); return; }
  }

  var windowFacade = null; 

  function eventState() { return currentDispatch || registrationState; }

  function outputValue(v, depth, seen) {
    if (v === undefined) return undefined;
    if (v === null) return null;
    var t = typeof v;
    if (t === 'boolean') return v;
    if (t === 'number') return typeof v === 'number' && isFinite(v) ? v : null;
    if (t === 'string') return cleanString(v, MAX_STRING);
    if (t === 'bigint') return cleanString(_String(v) + 'n', MAX_STRING);
    if (t !== 'object') return undefined; 
    if (depth >= 4) return undefined;
    seen = seen || [];
    if (seen.indexOf(v) >= 0) return undefined;
    seen.push(v);
    if (_Array.isArray(v)) { var arr = []; for (var i=0;i<v.length && i<32;i++) { var av = outputValue(v[i], depth+1, seen); arr.push(av === undefined ? null : av); } return arr; }
    
    if (v instanceof Element) return undefined;
    var out = {}; var ks = keysOf(v); var n = 0;
    for (var j=0;j<ks.length && n<32;j++) { var k = ks[j]; if (k.length > 128 || k === '__proto__' || k === 'constructor' || k === 'prototype') continue; var pv = outputValue(v[k], depth+1, seen); if (pv !== undefined) { out[k] = pv; n++; } }
    return out;
  }

  function noteError(err) { var d = eventState(); if (!d) return; if (d.errors.length >= MAX_ERRORS) { if (!d.errorsOverflow) { d.errorsOverflow = true; d.errors.push('Further errors suppressed.'); } return; } d.errors.push(errorToString(err)); }

  function callListener(fn, thisArg, event) {
    var r;
    try {
      if (typeof fn === 'function') r = fn.call(thisArg, event);
      else if (fn && typeof fn.handleEvent === 'function') r = fn.handleEvent(event);
      else return undefined;
    } catch (err) { noteError(err); return undefined; }
    if (r && typeof r.then === 'function') {
      
      
      try { _Promise.resolve(r).then(undefined, function (e) { noteError(e); }); } catch (e2) { noteError(e2); }
    }
    return r;
  } callListener._isFacade = true;

  function invokeInline(el, event) {
    var fn = el._inline && el._inline[event.type];
    if (typeof fn !== 'function') return undefined;
    var r = callListener(fn, el, event);
    if (event.cancelable && r === false) event.preventDefault();
    return r;
  }

  function invokeAtTargetPhase(node, event, capturing) {
    if (event._immediatelyStopped) return;
    var listeners = node._listeners && node._listeners[event.type];
    if (listeners && listeners.length) {
      var copy = listeners.slice();
      for (var i=0;i<copy.length;i++) {
        if (event._immediatelyStopped) break;
        var rec = copy[i];
        if (!!rec.capture !== !!capturing) {
          
          if (!(node === event.target)) continue;
        }
        if (rec.once) removeListener(node, event.type, rec.listener, { capture: rec.capture });
        event.currentTarget = node; event.eventPhase = node === event.target ? 2 : (capturing ? 1 : 3);
        callListener(rec.listener, node, event);
      }
    }
    
  }

  function invokeInlineAndListeners(node, event, capturing) {
    if (event._immediatelyStopped) return;
    
    if (node instanceof Element && !capturing) {
      event.currentTarget = node; event.eventPhase = node === event.target ? 2 : 3;
      var r = invokeInline(node, event);
      if (event.type && !capturing && node === event.target) { 
        recordDetail(r);
      } else if (r !== undefined) recordDetail(r);
    }
    invokeAtTargetPhase(node, event, capturing);
  }

  function recordDetail(r) { var d = eventState(); if (!d || d.detailSet) return; var o; try { o = outputValue(r, 0, []); } catch (e) { return; } if (o === undefined) return; d.detail = o; d.detailSet = true; }

  function dispatchEventFacade(target, event) {
    
    var path = []; var p = target;
    while (p) { path.unshift(p); p = p._parent; }
    var full = [windowPseudo, documentFacade].concat(path);
    
    if (target === documentFacade) full = [windowPseudo, documentFacade];
    else if (target === windowPseudo) full = [windowPseudo];
    event.target = target; event.srcElement = target;
    
    for (var i=0;i<full.length - 1;i++) {
      if (event._stopped) break;
      invokeInlineAndListeners(full[i], event, true);
    }
    
    if (!event._stopped) {
      if (event.bubbles) {
        for (var j=full.length - 1;j>=0;j--) {
          if (event._stopped) break;
          invokeInlineAndListeners(full[j], event, false);
        }
      } else {
        invokeInlineAndListeners(target, event, false);
      }
    }
    event.currentTarget = null; event.eventPhase = 0;
    return !(event.cancelable && event.defaultPrevented);
  }

  function dispatchSynthetic(target, event) {
    if (!event || typeof event.type !== 'string') throw new _TypeError('dispatchEvent requires an Event');
    var e = event;
    if (!(e instanceof EventFacade)) {
      
      var wrap = new EventFacade(e.type, { bubbles: !!e.bubbles, cancelable: !!e.cancelable, detail: e.detail, submitter: e.submitter });
      e = wrap;
    }
    e.defaultPrevented = false; e._stopped = false; e._immediatelyStopped = false; e._returnValue = true;
    return dispatchEventFacade(target, e);
  }

  var windowPseudo = { _listeners: Object.create(null), _isWindow: true };

  
  var VALIDITY_FIELDS = ['valueMissing', 'typeMismatch', 'patternMismatch', 'tooLong', 'tooShort', 'rangeUnderflow', 'rangeOverflow', 'stepMismatch', 'badInput'];
  function willValidate(el) {
    if (!isControlElement(el)) return false;
    if (el._disabled) return false;
    if (hasAttr(el, 'readonly')) return false;
    if (isButtonElement(el)) return false;
    var t = inputType(el);
    if (isInputElement(el) && (t === 'hidden' || t === 'button' || t === 'submit' || t === 'reset' || t === 'image')) return false;
    return true;
  }
  function computeValidity(el, ignoreReentry) {
    var out = { valueMissing: false, typeMismatch: false, patternMismatch: false, tooLong: false, tooShort: false, rangeUnderflow: false, rangeOverflow: false, stepMismatch: false, badInput: false, customError: false, valid: true };
    if (!isControlElement(el)) return out;
    var custom = el._customValidity || '';
    var supplied = el._validity;
    if (supplied) {
      for (var i=0;i<VALIDITY_FIELDS.length;i++) { var f = VALIDITY_FIELDS[i]; if (supplied[f]) out[f] = true; }
      if (typeof supplied.valid === 'boolean') out.valid = supplied.valid;
      else { var any = false; for (var j=0;j<VALIDITY_FIELDS.length;j++) if (out[VALIDITY_FIELDS[j]]) { any = true; break; } if (any) out.valid = false; }
    }
    if (custom) { out.customError = true; out.valid = false; }
    return out;
  }
  function validityObject(el) { return computeValidity(el); }
  function validationMessageFor(el) { var v = computeValidity(el); if (v.valid) return ''; return el._customValidity || 'Constraints validation failed.'; }
  function elementCheckValidity(el) {
    if (!isControlElement(el)) return true;
    var v = computeValidity(el);
    el._validationMessage = v.valid ? '' : (el._customValidity || 'Constraints validation failed.');
    if (!v.valid && !el._checkingValidity) {
      el._checkingValidity = true;
      try {
        var ev = new EventFacade('invalid', { bubbles: false, cancelable: true });
        dispatchEventFacade(el, ev); 
      } catch (e) {  }
      finally { el._checkingValidity = false; }
    }
    return v.valid;
  }
  function formCheckValidity(form) { var controls = formControls(form); var ok = true; for (var i=0;i<controls.length;i++) { var c = controls[i]; if (!willValidate(c)) continue; if (!elementCheckValidity(c)) ok = false; } return ok; }

  
  function successfulControls(form) {
    var controls = form ? formControls(form) : allElements.filter(function (e) { return isControlElement(e); });
    var out = [];
    for (var i=0;i<controls.length;i++) {
      var c = controls[i];
      var name = readAttr(c, 'name'); if (!name) continue;
      if (c._disabled) continue;
      if (isButtonElement(c)) continue;
      var t = inputType(c);
      if (isInputElement(c) && (t === 'button' || t === 'submit' || t === 'reset' || t === 'image' || t === 'file')) continue; 
      if (isCheckable(c) && !c._checked) continue;
      if (isSelectElement(c)) {
        var opts = selectedOptions(c); var any = false;
        for (var j=0;j<opts.length;j++) if (!optionDisabled(opts[j])) { out.push([name, optionValue(opts[j])]); any = true; }
        continue;
      }
      var v = isCheckable(c) ? (c._value === '' ? 'on' : c._value) : c._value;
      out.push([name, v == null ? '' : _String(v)]);
    }
    return out;
  }

  class FormDataFacade {
    constructor(form) {
      this._entries = [];
      if (form !== undefined && form !== null) {
        if (!(form instanceof Element) || form._tag !== 'form') throw new _TypeError('FormData requires a form element');
        var pairs = successfulControls(form);
        for (var i=0;i<pairs.length;i++) this._entries.push([cleanString(pairs[i][0], MAX_STRING), cleanString(pairs[i][1], MAX_STRING)]);
      }
    }
    append(name, value) { assertFormDataName(name); this._entries.push([cleanString(_String(name), MAX_STRING), cleanString(_String(value), MAX_STRING)]); }
    delete(name) { name = _String(name); this._entries = this._entries.filter(function (p) { return p[0] !== name; }); }
    get(name) { name = _String(name); for (var i=0;i<this._entries.length;i++) if (this._entries[i][0] === name) return this._entries[i][1]; return null; }
    getAll(name) { name = _String(name); var out = []; for (var i=0;i<this._entries.length;i++) if (this._entries[i][0] === name) out.push(this._entries[i][1]); return out; }
    has(name) { name = _String(name); for (var i=0;i<this._entries.length;i++) if (this._entries[i][0] === name) return true; return false; }
    set(name, value) { assertFormDataName(name); name = _String(name); var first = -1; for (var i=0;i<this._entries.length;i++) if (this._entries[i][0] === name) { if (first < 0) first = i; } if (first < 0) { this._entries.push([cleanString(name, MAX_STRING), cleanString(_String(value), MAX_STRING)]); return; } var next = this._entries.filter(function (p, idx) { return p[0] !== name || idx === first; }); next[first] = [cleanString(name, MAX_STRING), cleanString(_String(value), MAX_STRING)]; 
      
      var rebuilt = []; var placed = false;
      for (var j=0;j<this._entries.length;j++) { if (this._entries[j][0] !== name) { rebuilt.push(this._entries[j]); } else if (!placed) { rebuilt.push([cleanString(name, MAX_STRING), cleanString(_String(value), MAX_STRING)]); placed = true; } }
      this._entries = rebuilt; }
    forEach(callback, thisArg) { if (typeof callback !== 'function') throw new _TypeError('callback required'); var e = this._entries.slice(); for (var i=0;i<e.length;i++) callback.call(thisArg, e[i][1], e[i][0], this); }
    entries() { return this._entries.slice(); }
    keys() { return this._entries.map(function (p) { return p[0]; }); }
    values() { return this._entries.map(function (p) { return p[1]; }); }
    [_Symbol ? _Symbol.iterator : '@@iterator']() { return this.entries()[_Symbol ? _Symbol.iterator : '@@iterator'](); }
    toString() { return '[object FormData]'; }
  }
  function assertFormDataName(name) { if (name === undefined || name === null) throw new _TypeError('name required'); }

  function percentEncode(s) { return encodeURIComponent(_String(s)).replace(/[!'()*]/g, function (c) { return '%' + c.charCodeAt(0).toString(16).toUpperCase(); }); }
  function encodeQuery(entries) { return entries.map(function (p) { return percentEncode(p[0]) + '=' + percentEncode(p[1]); }).join('&'); }

  class URLSearchParamsFacade {
    constructor(init) {
      this._entries = [];
      if (typeof init === 'string') {
        var src = init.charAt(0) === '?' ? init.slice(1) : init;
        if (src) { var parts = src.split('&'); for (var i=0;i<parts.length;i++) { if (!parts[i]) continue; var eq = parts[i].indexOf('='); var k = eq < 0 ? parts[i] : parts[i].slice(0, eq); var v = eq < 0 ? '' : parts[i].slice(eq + 1); this._entries.push([decodeQueryPart(k), decodeQueryPart(v)]); } }
      } else if (init instanceof URLSearchParamsFacade) { this._entries = init._entries.slice(); }
      else if (init && typeof init === 'object') { if (_Array.isArray(init)) { for (var j=0;j<init.length;j++) { if (!_Array.isArray(init[j]) || init[j].length < 2) throw new _TypeError('sequence pairs required'); this._entries.push([_String(init[j][0]), _String(init[j][1])]); } } else { var ks = keysOf(init); for (var kk=0;kk<ks.length;kk++) this._entries.push([ks[kk], _String(init[ks[kk]])]); } }
    }
    append(k, v) { this._entries.push([_String(k), _String(v)]); }
    delete(k) { k = _String(k); this._entries = this._entries.filter(function (p) { return p[0] !== k; }); }
    get(k) { k = _String(k); for (var i=0;i<this._entries.length;i++) if (this._entries[i][0] === k) return this._entries[i][1]; return null; }
    getAll(k) { k = _String(k); var out = []; for (var i=0;i<this._entries.length;i++) if (this._entries[i][0] === k) out.push(this._entries[i][1]); return out; }
    has(k) { return this.get(k) !== null; }
    set(k, v) { k = _String(k); var found = false; var out = []; for (var i=0;i<this._entries.length;i++) { if (this._entries[i][0] === k) { if (!found) { out.push([k, _String(v)]); found = true; } } else out.push(this._entries[i]); } if (!found) out.push([k, _String(v)]); this._entries = out; }
    sort() { this._entries.sort(function (a, b) { return a[0] < b[0] ? -1 : (a[0] > b[0] ? 1 : 0); }); }
    forEach(cb, thisArg) { var e = this._entries.slice(); for (var i=0;i<e.length;i++) cb.call(thisArg, e[i][1], e[i][0], this); }
    entries() { return this._entries.slice(); }
    keys() { return this._entries.map(function (p) { return p[0]; }); }
    values() { return this._entries.map(function (p) { return p[1]; }); }
    [_Symbol ? _Symbol.iterator : '@@iterator']() { return this.entries()[_Symbol ? _Symbol.iterator : '@@iterator'](); }
    toString() { return encodeQuery(this._entries); }
  }
  function decodeQueryPart(s) { try { return decodeURIComponent(_String(s).replace(/\+/g, ' ')); } catch (e) { return _String(s); } }

  
  var locationState = { href: payload.pageUrl || '' };
  function recordNavigation(url) { var d = eventState(); var u = cleanString(_String(url == null ? '' : url), 2048); locationState.href = u; if (d && ('navigation' in d)) d.navigation = u; return u; }
  var locationFacade = {
    get href() { return locationState.href; },
    set href(v) { recordNavigation(v); },
    get protocol() { try { return new _URL(locationState.href).protocol; } catch (e) { return ''; } },
    get host() { try { return new _URL(locationState.href).host; } catch (e) { return ''; } },
    get hostname() { try { return new _URL(locationState.href).hostname; } catch (e) { return ''; } },
    get pathname() { try { return new _URL(locationState.href).pathname; } catch (e) { return ''; } },
    get search() { try { return new _URL(locationState.href).search; } catch (e) { return ''; } },
    get hash() { try { return new _URL(locationState.href).hash; } catch (e) { return ''; } },
    get origin() { try { return new _URL(locationState.href).origin; } catch (e) { return ''; } },
    assign: function (u) { return recordNavigation(u); },
    replace: function (u) { return recordNavigation(u); },
    reload: function () { },
    toString: function () { return locationState.href; }
  };
  
  function _URL(u) { return _parseURL(u); }
  function _parseURL(u) {
    var m = /^([a-zA-Z][a-zA-Z0-9+.-]*:)?(?:\/\/([^/?#]*))?([^?#]*)(\?[^#]*)?(#.*)?$/.exec(_String(u));
    if (!m) throw new _Error('invalid URL');
    var authority = m[2] || ''; var authSplit = authority.split('@'); var hostPart = authSplit[authSplit.length - 1] || '';
    return { protocol: m[1] || '', host: hostPart, hostname: hostPart.split(':')[0], pathname: m[3] || '', search: m[4] || '', hash: m[5] || '', origin: (m[1] && hostPart) ? m[1] + '//' + hostPart : '' };
  }
  var historyFacade = {
    get length() { return 0; },
    get state() { return null; },
    pushState: function (state, title, url) { if (url !== undefined && url !== null) recordNavigation(url); },
    replaceState: function (state, title, url) { if (url !== undefined && url !== null) recordNavigation(url); },
    go: function () { }, back: function () { }, forward: function () { }
  };

  
  class ResponseFacade {
    constructor(data) {
      this.status = _Number(data.status) || 0;
      this.ok = !!data.ok;
      this.statusText = '';
      this.url = cleanString(data.url == null ? '' : _String(data.url), 2048);
      this.type = 'basic';
      this.redirected = false;
      this.bodyUsed = false;
      this._body = cleanString(data.body == null ? '' : _String(data.body), limits.maxResponseChars);
      var h = data.headers || {}; var lower = Object.create(null);
      var hk = keysOf(h); for (var i=0;i<hk.length;i++) lower[_String(hk[i]).toLowerCase()] = cleanString(h[hk[i]], 2048);
      this._headersObj = lower;
      this.headers = {
        get: function (name) { name = _String(name || '').toLowerCase(); return hasOwn(lower, name) ? lower[name] : null; },
        has: function (name) { return hasOwn(lower, _String(name || '').toLowerCase()); },
        forEach: function (cb, thisArg) { var ks = keysOf(lower); for (var j=0;j<ks.length;j++) cb.call(thisArg, lower[ks[j]], ks[j], this); },
        entries: function () { return keysOf(lower).map(function (k) { return [k, lower[k]]; }); },
        keys: function () { return keysOf(lower); },
        values: function () { var ks = keysOf(lower); var out = []; for (var k=0;k<ks.length;k++) out.push(lower[ks[k]]); return out; }
      };
    }
    text() { this.bodyUsed = true; return _Promise.resolve(this._body); }
    json() { this.bodyUsed = true; var body = this._body; return _Promise.resolve().then(function () { return _JSON.parse(body); }); }
    clone() { return new ResponseFacade({ status: this.status, ok: this.ok, url: this.url, headers: {}, body: this._body }); }
    arrayBuffer() { return _Promise.resolve(new ArrayBuffer(0)); }
    blob() { return _Promise.resolve({}); }
  }

  function headersToObject(h) {
    var out = Object.create(null);
    if (!h) return out;
    if (h instanceof URLSearchParamsFacade) { h.forEach(function (v, k) { out[k] = v; }); return out; }
    if (_Array.isArray(h)) { for (var i=0;i<h.length;i++) { if (_Array.isArray(h[i]) && h[i].length >= 2) out[_String(h[i][0])] = _String(h[i][1]); } return out; }
    var ks = keysOf(h); for (var j=0;j<ks.length;j++) out[_String(ks[j])] = _String(h[ks[j]]); return out;
  }
  function bodyToString(body, headers) {
    if (body === undefined || body === null) return undefined;
    if (typeof body === 'string') return body;
    if (body instanceof FormDataFacade) { return encodeQuery(body._entries); } 
    if (body instanceof URLSearchParamsFacade) return body.toString();
    if (typeof body.toString === 'function' && body.toString !== _Object.prototype.toString) return _String(body.toString());
    return _String(body);
  }

  function currentNetwork() { var d = eventState(); return { d: d, allowed: !!(d && d.networkAllowed && d.networkCallbackPresent) }; }
  function networkNote(msg, url) { noteError('Network blocked or failed: ' + cleanString(_String(msg), 120) + (url ? ' (' + cleanString(_String(url), 120) + ')' : '')); }

  function requestOut(url, opts, methodOverride) {
    var cn = currentNetwork(); var d = cn.d;
    if (!cn.allowed) { networkNote('access is not available', url); return _Promise.reject(new _Error('Network access is unavailable')); }
    if (d.requestCount >= d.maxRequests) { networkNote('request limit exceeded', url); return _Promise.reject(new _Error('Network request limit exceeded')); }
    var method = _String(methodOverride || (opts && opts.method) || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'POST') { networkNote('method not allowed', url); return _Promise.reject(new _Error('Only GET and POST requests are supported')); }
    var headers;
    try { headers = headersToObject(opts && opts.headers); } catch (e) { networkNote('invalid headers', url); return _Promise.reject(new _Error('Invalid headers')); }
    var body;
    try { body = bodyToString(opts && opts.body, headers); } catch (e2) { networkNote('invalid body', url); return _Promise.reject(new _Error('Invalid body')); }
    
    if (body !== undefined && body.length > d.maxRequestBodyChars) { networkNote('request body too large', url); return _Promise.reject(new _Error('Request body too large')); }
    
    var req = { url: _String(url == null ? '' : url), method: method, headers: headers, ...(body !== undefined ? { body: body } : {}) };
    var reqJson;
    try { reqJson = _stringify(req); if (typeof reqJson !== 'string' || reqJson.length > d.maxRequestBodyChars + 8192) { networkNote('request too large', url); return _Promise.reject(new _Error('Request too large')); } } catch (e3) { networkNote('request not serialisable', url); return _Promise.reject(new _Error('Request not serialisable')); }
    d.requestCount++;
    var hp = null;
    try { hp = control.hostFetch(reqJson); } catch (e4) { networkNote(errorToString(e4), url); return _Promise.reject(new _Error(errorToString(e4))); }
    if (!hp || typeof hp.then !== 'function') { networkNote('host bridge unavailable', url); return _Promise.reject(new _Error('Network bridge unavailable')); }
    return hp.then(function (raw) {
      var out;
      try { out = _parse(raw); } catch (e5) { networkNote('invalid host response', url); throw new _Error('Network response could not be read'); }
      if (!out || out.ok !== true) { var msg = out && out.error ? _String(out.error) : 'Network request failed'; 
        throw new _Error(msg); }
      return new ResponseFacade(out.response);
    }, function (err) { networkNote(errorToString(err), url); throw err; });
  }

  function fetchFacade(input, opts) {
    var url = typeof input === 'string' ? input : (input && typeof input.url === 'string' ? input.url : _String(input || ''));
    return requestOut(url, opts || {}, undefined);
  }

  class XMLHttpRequestFacade {
    constructor() { this.readyState = 0; this.status = 0; this.statusText = ''; this.responseText = ''; this.response = ''; this.responseType = ''; this.responseURL = ''; this.timeout = 0; this.withCredentials = false; this._method = 'GET'; this._url = ''; this._headers = Object.create(null); this._listeners = Object.create(null); this.onreadystatechange = null; this.onload = null; this.onerror = null; this.onabort = null; this.ontimeout = null; this.onloadend = null; this._sent = false; this._aborted = false; this._responseHeaders = Object.create(null); }
    open(method, url, async, user, password) { if (this._sent) { this._sent = false; } this._method = _String(method || 'GET').toUpperCase(); this._url = _String(url || ''); this.readyState = 1; this._headers = Object.create(null); this.status = 0; this.responseText = ''; this.response = ''; this._sent = false; this._aborted = false; this._setReady(1); }
    setRequestHeader(name, value) { if (this.readyState !== 1 || this._sent) throw new _Error('setRequestHeader requires an opened request'); name = _String(name); if (!name || /[^\x00-\xff]/.test(name)) throw new _Error('invalid header name'); var v = _String(value); 
      if (name.length > 256 || v.length > 4096) throw new _Error('header too large'); var key = name.toLowerCase(); this._headers[key] = (this._headers[key] ? this._headers[key] + ', ' : '') + v; }
    getResponseHeader(name) { name = _String(name || '').toLowerCase(); return hasOwn(this._responseHeaders, name) ? this._responseHeaders[name] : null; }
    getAllResponseHeaders() { var ks = keysOf(this._responseHeaders); var out = []; for (var i=0;i<ks.length;i++) out.push(ks[i] + ': ' + this._responseHeaders[ks[i]] + '\r\n'); return out.join(''); }
    overrideMimeType() { }
    abort() { if (this._sent) { this._aborted = true; this.readyState = 0; this.status = 0; this._fire('abort'); this._fire('loadend'); } }
    addEventListener(type, listener, options) { addListener(this, type, listener, options); }
    removeEventListener(type, listener, options) { removeListener(this, type, listener, options); }
    dispatchEvent(event) { return dispatchSynthetic(this, event); }
    send(body) {
      if (this.readyState !== 1 || this._sent) throw new _Error('send requires an opened request');
      this._sent = true;
      var opts = { method: this._method, headers: this._headers, body: body };
      var self = this;
      this._setReady(2); this._setReady(3);
      var p = requestOut(this._url, opts, this._method);
      p.then(function (resp) {
        if (self._aborted) return;
        self.status = resp.status; self.statusText = resp.statusText || ''; self.responseURL = resp.url; self._responseHeaders = resp._headersObj || Object.create(null);
        self.responseText = resp._body; self.response = self.responseType === 'json' ? tryParseJson(resp._body) : resp._body;
        self.readyState = 4; self._setReady(4); self._fire('load'); self._fire('loadend');
      }, function (err) {
        if (self._aborted) return;
        self.status = 0; self.statusText = ''; self.responseText = ''; self.response = ''; self.readyState = 4; self._setReady(4); self._fire('error'); self._fire('loadend');
      });
    }
    _setReady(state) { this.readyState = state; this._fire('readystatechange'); }
    _fire(type) { var ev = new EventFacade(type, { bubbles: false, cancelable: false }); ev.target = this; ev.currentTarget = this; var on = this['on' + type]; if (typeof on === 'function') { try { on.call(this, ev); } catch (e) { noteError(e); } } var ls = this._listeners[type]; if (ls) { var c = ls.slice(); for (var i=0;i<c.length;i++) { if (c[i].once) this.removeEventListener(type, c[i].listener, { capture: c[i].capture }); try { if (typeof c[i].listener === 'function') c[i].listener.call(this, ev); else if (c[i].listener && typeof c[i].listener.handleEvent === 'function') c[i].listener.handleEvent(ev); } catch (e2) { noteError(e2); } } } }
  }
  function tryParseJson(s) { try { return _JSON.parse(s); } catch (e) { return null; } }

  
  function getElementsByName(name, root) {
    name = _String(name == null ? '' : name); var out = [];
    var scope = root ? allDescendants(root) : allElements;
    for (var i=0;i<scope.length;i++) if ((readAttr(scope[i], 'name') || '') === name) out.push(scope[i]);
    return out;
  }
  function getElementsByTagNameImpl(root, tag) { return queryWithin(root, _String(tag == null ? '*' : tag).toLowerCase(), false); }
  function namedCollection(arr, nameFn) {
    for (var i=0;i<arr.length;i++) { var n = nameFn(arr[i]); if (n && arr[n] === undefined) arr[n] = arr[i]; }
    arr.namedItem = function (n) { return this[n] || null; };
    arr.item = function (i) { return this[i] || null; };
    return arr;
  }

  documentFacade = {
    nodeType: 9, nodeName: '#document', documentElement: null, body: null, head: null,
    title: '', readyState: 'complete', visibilityState: 'visible', hidden: false, activeElement: null,
    defaultView: null, 
    getElementById: function (id) { id = _String(id == null ? '' : id); var e = elementsById[id]; return e || null; },
    getElementsByName: function (name) { return getElementsByName(name, null); },
    getElementsByTagName: function (tag) { return getElementsByTagNameImpl(null, tag); },
    getElementsByClassName: function (cls) { return getElementsByNameWithClass(cls); },
    querySelector: function (sel) { return queryWithin(null, sel, true); },
    querySelectorAll: function (sel) { return queryWithin(null, sel, false); },
    createElement: function (tag) { return createElementFacade(tag); },
    createTextNode: function (text) { return { nodeType: 3, textContent: cleanString(_String(text == null ? '' : text), MAX_STRING), data: cleanString(_String(text == null ? '' : text), MAX_STRING) }; },
    createDocumentFragment: function () { return createElementFacade('#fragment'); },
    get forms() { return namedCollection(allElements.filter(function (e) { return e._tag === 'form'; }), function (f) { return readAttr(f, 'name') || readAttr(f, 'id'); }); },
    get images() { return namedCollection(allElements.filter(function (e) { return e._tag === 'img'; }), function (f) { return readAttr(f, 'name') || readAttr(f, 'id'); }); },
    get links() { return namedCollection(allElements.filter(function (e) { return e._tag === 'a'; }), function (f) { return readAttr(f, 'name') || readAttr(f, 'id'); }); },
    scripts: [],
    currentScript: null,
    addEventListener: function (type, listener, options) { addListener(documentFacade, type, listener, options); },
    removeEventListener: function (type, listener, options) { removeListener(documentFacade, type, listener, options); },
    dispatchEvent: function (event) { return dispatchSynthetic(documentFacade, event); },
    hasFocus: function () { return true; },
    focus: function () { }, blur: function () { },
    write: function () { }, writeln: function () { },
    _listeners: Object.create(null)
  };
  function getElementsByNameWithClass(cls) { var sel = '.' + _String(cls || '').trim().split(/\s+/).filter(Boolean).join('.'); return queryWithin(null, sel, false); }

  var createdCount = 0;
  function createElementFacade(tag) {
    tag = cleanString(tag == null ? '' : _String(tag), 64).toLowerCase();
    var spec = { key: '__created' + (++createdCount), tag: tag, attributes: {}, text: '' };
    var el = new Element(spec);
    
    allElements.push(el);
    el._disabled = false;
    return el;
  }

  
  function sameValue(a, b) {
    if (_Array.isArray(a) || _Array.isArray(b)) {
      if (!_Array.isArray(a) || !_Array.isArray(b) || a.length !== b.length) return false;
      for (var i=0;i<a.length;i++) if (a[i] !== b[i]) return false;
      return true;
    }
    return a === b;
  }
  function styleDelta(base, cur) {
    var out = {}; var seen = Object.create(null); var ks = keysOf(base); for (var i=0;i<ks.length;i++) seen[ks[i]] = true; var ks2 = keysOf(cur); for (var j=0;j<ks2.length;j++) seen[ks2[j]] = true; var all = keysOf(seen); var n=0;
    for (var k=0;k<all.length;k++) { var key = all[k]; var bv = hasOwn(base, key) ? base[key] : ''; var cv = hasOwn(cur, key) ? cur[key] : ''; if (bv !== cv) { out[key] = cleanString(cv, 512); n++; if (n >= 64) break; } }
    return out;
  }
  function elementDelta(base, el) {
    var out = {};
    var text = getText(el); if (text !== base.text) out.textContent = cleanString(text, MAX_STRING);
    if (el._innerHTML !== base.innerHTML) out.innerHTML = cleanString(el._innerHTML, MAX_STRING);
    var cls = readAttr(el, 'class') || ''; if (cls !== base.className) out.className = cleanString(cls, MAX_STRING);
    var hid = hasAttr(el, 'hidden'); if (hid !== base.hidden) out.hidden = hid;
    var sd = styleDelta(base.style, el._styleTarget); if (keysOf(sd).length) out.style = sd;
    return out;
  }
  function controlDelta(base, el) {
    var out = {};
    var v = controlValue(el); if (!sameValue(v, base.value)) { if (_Array.isArray(v)) { var arr = []; for (var i=0;i<v.length && i<128;i++) arr.push(cleanString(v[i], MAX_STRING)); out.value = arr; } else out.value = cleanString(v, MAX_STRING); }
    if (isCheckable(el)) { var ck = !!el._checked; if (ck !== base.checked) out.checked = ck; }
    var dis = !!el._disabled; if (dis !== base.disabled) out.disabled = dis;
    var cust = el._customValidity || ''; if (cust !== (base.customValidity || '')) out.customValidity = cleanString(cust, 1024);
    return out;
  }

  function trimResultToCap(result, cap) {
    if (cap < 16) cap = 16;
    var json;
    try { json = _stringify(result); } catch (e) { return '{"prevented":false,"controlMutations":{},"elementMutations":{},"errors":["result was not serialisable"]}'; }
    if (json.length <= cap) return json;
    
    var cloned = _parse(json); 
    var caps = [1024, 256, 64, 16];
    for (var c=0;c<caps.length;c++) { shortenStrings(cloned, caps[c]); try { json = _stringify(cloned); } catch (e2) { break; } if (json.length <= cap) return json; }
    
    cloned = { prevented: !!result.prevented, controlMutations: result.controlMutations || {}, elementMutations: {}, errors: result.errors || [] };
    if (result.navigation) cloned.navigation = result.navigation;
    if (result.detail !== undefined) cloned.detail = result.detail;
    if (result.timedOut) cloned.timedOut = true;
    shortenStrings(cloned, 64);
    
    if (_stringify(cloned).length > cap) { cloned.detail = undefined; delete cloned.detail; }
    if (_stringify(cloned).length > cap) { cloned.navigation = undefined; delete cloned.navigation; }
    if (_stringify(cloned).length > cap) {
      var keys = keysOf(cloned.controlMutations); for (var i=0;i<keys.length && _stringify(cloned).length > cap;i++) delete cloned.controlMutations[keys[i]];
    }
    if (_stringify(cloned).length > cap) { cloned.controlMutations = {}; cloned.errors = ['Output exceeded maxOutputChars']; }
    if (_stringify(cloned).length > cap) { cloned.errors = []; }
    return _stringify(cloned);
  }
  function shortenStrings(obj, max, depth) {
    if (!obj || depth > 6) return;
    if (typeof obj === 'string') return; 
    var keys = _Array.isArray(obj) ? obj.map(function (_, i) { return _String(i); }) : keysOf(obj);
    for (var i=0;i<keys.length;i++) { var k = keys[i]; var v = obj[k]; if (typeof v === 'string') { if (v.length > max) obj[k] = v.slice(0, max); } else if (v && typeof v === 'object') shortenStrings(v, max, (depth || 0) + 1); }
  }

  
  var registrationState = { errors: [], dirtyList: [], detail: undefined, detailSet: false, finalized: false, networkAllowed: false, networkCallbackPresent: false, requestCount: 0, maxRequests: 0, maxRequestBodyChars: 0, navigation: undefined };
  var currentDispatch = registrationState;

  function applyControlPatch(el, patch) {
    if (!el || !patch || typeof patch !== 'object') return;
    if (hasOwn(patch, 'disabled')) { el._disabled = !!patch.disabled; if (patch.disabled) el._a.disabled = ''; else delete el._a.disabled; }
    if (hasOwn(patch, 'value')) setControlValue(el, patch.value, true);
    if (hasOwn(patch, 'checked') && isCheckable(el)) { el._checked = !!patch.checked; resetRadioGroup(el, true); }
    if (hasOwn(patch, 'customValidity')) el._customValidity = patch.customValidity == null ? '' : cleanString(_String(patch.customValidity), 1024);
    if (hasOwn(patch, 'validity')) {
      if (patch.validity && typeof patch.validity === 'object') { var v = { valid: typeof patch.validity.valid === 'boolean' ? !!patch.validity.valid : true }; for (var i=0;i<VALIDITY_FIELDS.length;i++) { var f = VALIDITY_FIELDS[i]; if (patch.validity[f]) v[f] = true; } el._validity = v; }
      else el._validity = null;
    }
    el._validationMessage = validationMessageFor(el);
  }

  function resolveDispatchTarget(key, type, submitterKey) {
    var errors = [];
    var el = elementsByKey[key] || null;
    if (!el) { errors.push('Element not found: ' + cleanString(_String(key == null ? '' : key), 80)); return { target: null, submitter: null, errors: errors }; }
    var target = el; var submitter = null;
    if (type === 'submit') {
      if (el._tag === 'form') target = el;
      else if (isControlElement(el)) { var f = formOwner(el); if (f) { target = f; submitter = el; } else { errors.push('Submit event target is not associated with a form'); } }
      else { errors.push('Submit event target is not a form'); }
      if (submitterKey !== undefined && submitterKey !== null && submitterKey !== '') { var s = elementsByKey[submitterKey] || null; if (s && isControlElement(s)) submitter = s; else errors.push('Submitter not found: ' + cleanString(_String(submitterKey), 80)); }
    } else if (type === 'reset') {
      if (el._tag === 'form') target = el;
      else if (isControlElement(el)) { var rf = formOwner(el); if (rf) target = rf; else target = el; }
    }
    return { target: target, submitter: submitter, errors: errors };
  }

  function startDispatch(payload) {
    payload = payload || {};
    var d = { key: cleanString(_String(payload.key || ''), 128), type: payload.type, errors: [], dirtyList: [], detail: undefined, detailSet: false, navigation: undefined, prevented: false, event: null, target: null, submitter: null, finalized: false, networkAllowed: !!payload.allowNetwork, networkCallbackPresent: !!payload.networkCallbackPresent, requestCount: 0, maxRequests: limits.maxRequests, maxRequestBodyChars: limits.maxRequestBodyChars };
    currentDispatch = d;
    
    for (var ri=0;ri<allElements.length;ri++) if (isControlElement(allElements[ri])) allElements[ri]._validity = null;
    
    locationState.href = payload.pageUrl || locationState.href; 
    
    var controls = payload.controls || {}; var cks = keysOf(controls);
    for (var ck=0;ck<cks.length;ck++) { var key = cks[ck]; var el = elementsByKey[key]; if (!el || !isControlElement(el)) { d.errors.push('Control not found: ' + cleanString(_String(key), 80)); continue; } applyControlPatch(el, controls[key]); }
    var resolved = resolveDispatchTarget(d.key, d.type, payload.submitter);
    for (var re=0;re<resolved.errors.length;re++) d.errors.push(resolved.errors[re]);
    if (!resolved.target) { d.finalized = true; return _stringify({ ok: false }); }
    d.target = resolved.target; d.submitter = resolved.submitter;
    var cancelable = d.type === 'submit' || d.type === 'click' || d.type === 'reset';
    var ev = new EventFacade(d.type, { bubbles: true, cancelable: cancelable, submitter: d.submitter });
    d.event = ev;
    if (d.type === 'submit') { 
    }
    
    dispatchEventFacade(d.target, ev);
    return _stringify({ ok: true });
  }

  function finishDispatch() {
    var d = currentDispatch;
    if (!d || d === registrationState) return _stringify({ prevented: false, controlMutations: {}, elementMutations: {}, errors: ['No active dispatch'] });
    var controlMutations = Object.create(null); var elementMutations = Object.create(null);
    for (var di=0;di<d.dirtyList.length;di++) { var el = d.dirtyList[di]; if (el._key === '__proto__' || el._key === 'constructor' || el._key === 'prototype') continue; if (!el._base) continue; if (isControlElement(el)) { var cd = controlDelta(el._base, el); if (keysOf(cd).length) controlMutations[el._key] = cd; } var ed = elementDelta(el._base, el); if (keysOf(ed).length) elementMutations[el._key] = ed; }
    var result = { prevented: !!(d.event && d.event.defaultPrevented), controlMutations: controlMutations, elementMutations: elementMutations, errors: d.errors.slice() };
    if (d.detailSet) result.detail = d.detail;
    if (d.navigation !== undefined) result.navigation = d.navigation;
    if (d.type === 'reset' && !result.prevented && d.target && d.target._tag === 'form') {
      
      formReset(d.target, d);
      
      for (var ri=0;ri<d.dirtyList.length;ri++) { var el2 = d.dirtyList[ri]; if (isControlElement(el2)) { var cd2 = controlDelta(el2._base, el2); if (keysOf(cd2).length) controlMutations[el2._key] = cd2; else delete controlMutations[el2._key]; } var ed2 = elementDelta(el2._base, el2); if (keysOf(ed2).length) elementMutations[el2._key] = ed2; else delete elementMutations[el2._key]; }
    }
    var cap = limits.maxOutputChars;
    var json = trimResultToCap(result, cap);
    d.finalized = true;
    currentDispatch = registrationState;
    return json;
  }

  function formReset(form, d) {
    
    var controls = formControls(form);
    for (var i=0;i<controls.length;i++) { var c = controls[i]; markDirty(c); if (isSelectElement(c)) selectDefault(c); else if (isCheckable(c)) c._checked = hasAttr(c, 'checked'); else if (isTextAreaElement(c)) c._value = c._text; else if (isInputElement(c) || isButtonElement(c)) c._value = readAttr(c, 'value') || (isCheckable(c) ? 'on' : ''); }
  }
  function selectDefault(select) { var opts = optionList(select); select._multiple = hasAttr(select, 'multiple'); for (var i=0;i<opts.length;i++) opts[i]._selected = hasAttr(opts[i], 'selected'); initSelect(select); }

  function requestSubmitFacade(form, submitter) {
    if (!form || form._tag !== 'form') return false;
    var ev = new EventFacade('submit', { bubbles: true, cancelable: true, submitter: submitter || null });
    dispatchEventFacade(form, ev);
    return !ev.defaultPrevented;
  }

  
  var control = {
    compileHandlers: function () { return _stringify(compileHandlers()); },
    startDispatch: function (json) { return startDispatch(_parse(json)); },
    finishDispatch: function () { return finishDispatch(); },
    outputLimit: function () { return limits.maxOutputChars; },
    registrationErrors: function () { return _stringify({ errors: registrationState.errors.slice() }); },
    
    hostFetch: null
  };

  
  

  
  var positional = [];
  for (var ei=0;ei<elementSpecs.length;ei++) {
    var espec = elementSpecs[ei];
    var eel = new Element(espec);
    positional.push(eel);
    allElements.push(eel);
    if (!hasOwn(elementsByKey, eel._key)) elementsByKey[eel._key] = eel;
    var eid = readAttr(eel, 'id'); if (eid && !hasOwn(elementsById, eid)) elementsById[eid] = eel;
  }
  var firstByKey = Object.create(null);
  for (var fi=0;fi<positional.length;fi++) if (!hasOwn(firstByKey, positional[fi]._key)) firstByKey[positional[fi]._key] = positional[fi];
  for (var li=0;li<positional.length;li++) {
    var lsp = elementSpecs[li]; var childEl = positional[li];
    var parentEl = null;
    if (lsp && lsp.parent) { parentEl = firstByKey[_String(lsp.parent)] || null; if (parentEl === childEl) parentEl = null; }
    childEl._parent = parentEl;
    if (parentEl) parentEl._children.push(childEl);
  }
  
  var bodyEl = new Element({ key: '__body', tag: 'body', attributes: {}, text: '' });
  var htmlEl = new Element({ key: '__html', tag: 'html', attributes: {}, text: '' });
  htmlEl._children.push(bodyEl); bodyEl._parent = htmlEl;
  for (var ti=0;ti<positional.length;ti++) if (!positional[ti]._parent) { positional[ti]._parent = bodyEl; bodyEl._children.push(positional[ti]); }
  documentFacade.body = bodyEl; documentFacade.documentElement = htmlEl; documentFacade.head = new Element({ key: '__head', tag: 'head', attributes: {}, text: '' }); documentFacade.head._parent = htmlEl; htmlEl._children.unshift(documentFacade.head);
  
  for (var di2=0;di2<positional.length;di2++) positional[di2]._disabled = computeDisabled(positional[di2]);
  for (var si2=0;si2<positional.length;si2++) if (isSelectElement(positional[si2])) initSelect(positional[si2]);
  
  for (var ni=0;ni<positional.length;ni++) if (positional[ni]._tag === 'form') {
    var form = positional[ni]; var cs = formControls(form);
    for (var ci=0;ci<cs.length;ci++) { var cn = readAttr(cs[ci], 'name') || readAttr(cs[ci], 'id'); if (cn && !(cn in form)) { try { form[cn] = cs[ci]; } catch (e) { } } }
  }
  
  function queueMicrotaskFacade(cb) { if (typeof cb !== 'function') throw new _TypeError('queueMicrotask requires a function'); _Promise.resolve().then(cb); }

  documentFacade.defaultView = globalThis;
  globalThis.window = globalThis;
  globalThis.self = globalThis;
  globalThis.document = documentFacade;
  globalThis.location = locationFacade;
  globalThis.history = historyFacade;
  globalThis.navigator = { userAgent: 'HyperSpace isolated form executor', appName: 'HyperSpace', platform: '', language: 'en', languages: ['en'], cookieEnabled: false, onLine: true, maxTouchPoints: 0 };
  globalThis.screen = { width: 0, height: 0, availWidth: 0, availHeight: 0, colorDepth: 24, pixelDepth: 24 };
  globalThis.performance = { now: function () { return 0; } };
  globalThis.console = { log: function () { }, info: function () { }, debug: function () { }, warn: function () { }, error: function () { }, trace: function () { }, dir: function () { }, group: function () { }, groupEnd: function () { } };
  globalThis.queueMicrotask = queueMicrotaskFacade;
  globalThis.Event = EventFacade;
  globalThis.CustomEvent = CustomEventFacade;
  globalThis.KeyboardEvent = KeyboardEventFacade;
  globalThis.MouseEvent = MouseEventFacade;
  globalThis.InputEvent = InputEventFacade;
  globalThis.FormData = FormDataFacade;
  globalThis.URLSearchParams = URLSearchParamsFacade;
  globalThis.Response = ResponseFacade;
  globalThis.XMLHttpRequest = XMLHttpRequestFacade;
  globalThis.fetch = fetchFacade;
  globalThis.addEventListener = function (type, listener, options) { addListener(windowPseudo, type, listener, options); };
  globalThis.removeEventListener = function (type, listener, options) { removeListener(windowPseudo, type, listener, options); };
  globalThis.dispatchEvent = function (event) { return dispatchSynthetic(windowPseudo, event); };
  globalThis.focus = function () { };
  globalThis.blur = function () { };
  globalThis.getComputedStyle = function (el) { return el && el.style ? el.style : {}; };
  globalThis.requestAnimationFrame = undefined;
  globalThis.cancelAnimationFrame = undefined;
  globalThis.setTimeout = undefined;
  globalThis.clearTimeout = undefined;
  globalThis.setInterval = undefined;
  globalThis.clearInterval = undefined;
  globalThis.localStorage = undefined;
  globalThis.sessionStorage = undefined;
  

  function compileHandlers() {
    var errors = [];
    if (payload.truncated) { errors.push('Execution snapshot is truncated; scripts and inline handlers were not run.'); return { errors: errors }; }
    var handlers = payload.handlers || [];
    for (var hi=0;hi<handlers.length;hi++) {
      var h = handlers[hi];
      var el2 = elementsByKey[_String(h.key || '')];
      if (!el2) continue;
      var evName = _String(h.event || '').toLowerCase();
      if (!/^[a-z][a-z0-9_-]*$/.test(evName)) { errors.push('Inline handler has an invalid event name.'); if (errors.length >= MAX_ERRORS) break; continue; }
      var code = _String(h.code || '');
      if (!code.trim()) continue;
      var fn;
      try { fn = _eval('(function (event) {\n' + code + '\n})'); }
      catch (err) { if (isResourceError(err)) throw err; errors.push('on' + evName + ' handler: ' + errorToString(err)); if (errors.length >= MAX_ERRORS) break; continue; }
      if (typeof fn !== 'function') { errors.push('on' + evName + ' handler did not compile.'); continue; }
      if (!el2._inline[evName]) el2._inline[evName] = fn; 
    }
    return { errors: errors };
  }

  return control;

})
`;
