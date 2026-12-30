/* ============================================================================
 * 帝王三国 · 网页正式版 · 迷你运行时（wx-web.js）
 * 让「微信小程序的 WXML 模板 + pages/index/index.js 页面逻辑」直接在浏览器里跑：
 *   - window.Page(cfg) 捕获页面配置；window.__page 为页面实例（data / setData / 生命周期 / 事件）
 *   - window.wx 提供页面用到的接口：本地存储 → localStorage、showToast / showModal（网页样式）、
 *     getWindowInfo、createSelectorQuery（取 #bcanvas 真 canvas 节点）
 *   - WXML 解释器：支持 {{表达式}}、wx:if / wx:elif / wx:else、wx:for(+for-item / for-index)、block、
 *     view / text / scroll-view / input / canvas、bindtap（data-* → dataset，保持原始类型）、bindinput
 *   - 增量 DOM 调和：同位置同标签复用节点（canvas 位图、输入焦点、滚动位置都不会丢）
 * ========================================================================== */
(function(){
  'use strict';

  var templateRoot = null, rootEl = null, page = null, pendingAfter = false;

  /* ---------------- 表达式求值 ---------------- */
  var exprCache = {};
  function evalExpr(code, scope){
    var fn = exprCache[code];
    if(!fn){ fn = exprCache[code] = new Function('__s', 'with(__s){ return (' + code + '); }'); }
    try{ return fn(scope); }catch(e){ return undefined; }
  }
  function interp(str, scope){
    if(str === undefined || str === null) return '';
    var whole = /^\s*\{\{([\s\S]+?)\}\}\s*$/.exec(str);
    if(whole && str.indexOf('{{', 2) < 0) return evalExpr(whole[1], scope);
    return String(str).replace(/\{\{([\s\S]+?)\}\}/g, function(_, e){ var v = evalExpr(e, scope); return (v === undefined || v === null) ? '' : String(v); });
  }
  function fixStyle(s){
    return String(s || '').replace(/(-?\d+(?:\.\d+)?)rpx/g, 'calc(var(--u) * $1)');
  }

  /* ---------------- WXML 解析 ---------------- */
  function parseWXML(src){
    src = String(src || '').replace(/<!--[\s\S]*?-->/g, '');
    var i = 0, n = src.length;
    var root = { tag: '#root', attrs: {}, children: [] };
    var stack = [root];
    while(i < n){
      var lt = src.indexOf('<', i);
      if(lt < 0){ addText(src.slice(i)); break; }
      if(lt > i) addText(src.slice(i, lt));
      if(src.charAt(lt + 1) === '/'){
        var end = src.indexOf('>', lt);
        if(stack.length > 1) stack.pop();
        i = end + 1; continue;
      }
      var m = /^<([a-zA-Z][a-zA-Z0-9\-]*)/.exec(src.slice(lt));
      if(!m){ i = lt + 1; continue; }
      var tag = m[1], j = lt + m[0].length;
      var attrs = {};
      var selfClose = false;
      while(j < n){
        while(j < n && /\s/.test(src.charAt(j))) j++;
        if(src.charAt(j) === '>'){ j++; break; }
        if(src.charAt(j) === '/' && src.charAt(j + 1) === '>'){ selfClose = true; j += 2; break; }
        var am = /^([^\s=\/>]+)/.exec(src.slice(j));
        if(!am){ j++; continue; }
        var name = am[1]; j += name.length;
        while(j < n && /\s/.test(src.charAt(j))) j++;
        var val = '';
        if(src.charAt(j) === '='){
          j++;
          while(j < n && /\s/.test(src.charAt(j))) j++;
          var q = src.charAt(j);
          if(q === '"' || q === "'"){
            var close = src.indexOf(q, j + 1);
            if(close < 0) close = n;
            val = src.slice(j + 1, close);
            j = close + 1;
          } else {
            var vm = /^[^\s>]+/.exec(src.slice(j));
            val = vm ? vm[0] : ''; j += val.length;
          }
        }
        attrs[name] = val;
      }
      var node = { tag: tag, attrs: attrs, children: [] };
      stack[stack.length - 1].children.push(node);
      var voidTag = (tag === 'input');
      if(!selfClose && !voidTag) stack.push(node);
      i = j;
    }
    function addText(t){
      if(!t || /^\s+$/.test(t)) return;
      stack[stack.length - 1].children.push({ tag: '#text', text: t });
    }
    return root;
  }

  /* ---------------- 虚拟 DOM 生成（含 wx:if / wx:for） ---------------- */
  var HTML_TAG = { view: 'div', text: 'span', 'scroll-view': 'div', canvas: 'canvas', input: 'input' };

  function buildChildren(node, scope, out){
    var chain = null;
    node.children.forEach(function(ch){
      if(ch.tag === '#text'){
        if(/^\s+$/.test(ch.text)){ return; }
        out.push({ text: String(interp(ch.text, scope)) });
        chain = null; return;
      }
      var a = ch.attrs;
      if(a['wx:if'] !== undefined){
        var ok = !!interp(a['wx:if'], scope);
        chain = { matched: ok };
        if(ok) expandNode(ch, scope, out);
        return;
      }
      if(a['wx:elif'] !== undefined){
        if(chain && chain.matched) return;
        var ok2 = !!interp(a['wx:elif'], scope);
        if(chain) chain.matched = ok2;
        if(ok2) expandNode(ch, scope, out);
        return;
      }
      if(a['wx:else'] !== undefined){
        if(chain && chain.matched) return;
        if(chain) chain.matched = true;
        expandNode(ch, scope, out);
        return;
      }
      chain = null;
      expandNode(ch, scope, out);
    });
  }
  function expandNode(ch, scope, out){
    var a = ch.attrs;
    if(a['wx:for'] !== undefined){
      var list = interp(a['wx:for'], scope);
      var itemName = a['wx:for-item'] || 'item', idxName = a['wx:for-index'] || 'index';
      if(Array.isArray(list)){
        list.forEach(function(it, i){
          var sc = Object.create(scope); sc[itemName] = it; sc[idxName] = i;
          emitElement(ch, sc, out);
        });
      } else if(typeof list === 'number'){
        for(var k = 0; k < list; k++){ var sc2 = Object.create(scope); sc2[itemName] = k; sc2[idxName] = k; emitElement(ch, sc2, out); }
      }
      return;
    }
    emitElement(ch, scope, out);
  }
  function emitElement(ch, scope, out){
    var a = ch.attrs;
    if(a['wx:if'] !== undefined && !interp(a['wx:if'], scope)) return;   // wx:for + wx:if 同时存在
    if(ch.tag === 'block'){ buildChildren(ch, scope, out); return; }
    var htmlTag = HTML_TAG[ch.tag] || 'div';
    var v = { tag: htmlTag, cls: String(interp(a['class'] || '', scope) || ''), style: fixStyle(interp(a['style'] || '', scope)),
      id: '', placeholder: null, maxlength: null, value: undefined, ds: null, tap: null, input: null, scroll: (ch.tag === 'scroll-view'), children: [] };
    var ds = null;
    Object.keys(a).forEach(function(k){
      if(k === 'class' || k === 'style') return;
      if(k.indexOf('data-') === 0){
        if(!ds) ds = {};
        ds[k.slice(5)] = interp(a[k], scope);
      } else if(k === 'id'){ v.id = String(interp(a[k], scope)); }
      else if(k === 'placeholder' && htmlTag === 'input'){ v.placeholder = String(interp(a[k], scope)); }
      else if(k === 'maxlength' && htmlTag === 'input'){ v.maxlength = interp(a[k], scope); }
      else if(k === 'value' && htmlTag === 'input'){ v.value = interp(a[k], scope); }
    });
    v.ds = ds;
    if(a.bindtap) v.tap = a.bindtap;
    if(a.bindinput) v.input = a.bindinput;
    buildChildren(ch, scope, v.children);
    out.push(v);
  }

  /* ---------------- DOM 创建 / 增量调和 ---------------- */
  function createNode(v){
    if(v.text !== undefined) return document.createTextNode(v.text);
    var el = document.createElement(v.tag);
    if(v.tag === 'input'){
      el.addEventListener('input', function(){
        var h = el.__bindInput, p = window.__page;
        if(h && p && typeof p[h] === 'function') p[h]({ detail: { value: el.value } });
      });
    }
    patchProps(el, v, null);
    var frag = document.createDocumentFragment();
    v.children.forEach(function(c){ frag.appendChild(createNode(c)); });
    el.appendChild(frag);
    return el;
  }
  function patchProps(el, v, prev){
    if(el.className !== v.cls) el.className = v.cls;
    if(el.__style !== v.style){ if(v.style) el.setAttribute('style', v.style); else el.removeAttribute('style'); el.__style = v.style; }
    if(v.id && el.id !== v.id) el.id = v.id;
    if(v.tag === 'input'){
      if(v.placeholder !== null && el.placeholder !== v.placeholder) el.placeholder = v.placeholder;
      if(v.maxlength !== null && v.maxlength !== '') el.maxLength = Number(v.maxlength) || 20;
      // 只在「绑定的数据值发生变化」时才写回 input.value：避免重渲染把用户正在输入、尚未回写 data 的文本冲掉
      var val = (v.value === undefined || v.value === null) ? '' : String(v.value);
      if(el.__boundVal !== val){ el.__boundVal = val; if(el.value !== val){ try{ el.value = val; }catch(e){} } }
    }
    if(v.scroll && !el.__scroll){ el.__scroll = true; el.setAttribute('data-scroll', '1'); }
    el.__ds = v.ds; el.__tap = v.tap; el.__bindInput = v.input;
  }
  function patchChildren(parent, vnodes){
    for(var i = 0; i < vnodes.length; i++){
      var v = vnodes[i], cur = parent.childNodes[i] || null;
      if(!cur){ parent.appendChild(createNode(v)); continue; }
      if(v.text !== undefined){
        if(cur.nodeType === 3){ if(cur.nodeValue !== v.text) cur.nodeValue = v.text; }
        else parent.replaceChild(document.createTextNode(v.text), cur);
        continue;
      }
      if(cur.nodeType !== 1 || cur.tagName.toLowerCase() !== v.tag){
        parent.replaceChild(createNode(v), cur);
        continue;
      }
      patchProps(cur, v, null);
      patchChildren(cur, v.children);
    }
    while(parent.childNodes.length > vnodes.length) parent.removeChild(parent.lastChild);
  }

  var needScrollTopReset = false;
  function render(){
    if(!page || !rootEl || !templateRoot) return;
    var out = [];
    buildChildren(templateRoot, page.data, out);
    patchChildren(rootEl, out);
    if(needScrollTopReset){
      needScrollTopReset = false;
      var m = rootEl.querySelector('.main'); if(m) m.scrollTop = 0;
    }
    if(page.data && page.data.battle){
      var lg = rootEl.querySelector('.b-log'); if(lg) lg.scrollTop = lg.scrollHeight;
    }
  }
  function flush(){ render(); }

  /* ---------------- data 路径 patch ---------------- */
  function applyPatch(data, patch){
    Object.keys(patch).forEach(function(k){
      if(k.indexOf('.') < 0 && k.indexOf('[') < 0){ data[k] = patch[k]; return; }
      var seg = k.replace(/\[(\d+)\]/g, '.$1').split('.');
      var o = data;
      for(var i = 0; i < seg.length - 1; i++){
        if(o[seg[i]] === null || o[seg[i]] === undefined) o[seg[i]] = {};
        o = o[seg[i]];
      }
      o[seg[seg.length - 1]] = patch[k];
    });
  }

  /* ---------------- wx 接口 ---------------- */
  var toastEl = null, toastTimer = null;
  function showToast(o){
    if(!toastEl){ toastEl = document.createElement('div'); toastEl.className = 'wx-toast'; document.body.appendChild(toastEl); }
    toastEl.textContent = (o && o.title) || '';
    toastEl.classList.add('on');
    if(toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function(){ if(toastEl) toastEl.classList.remove('on'); }, 1600);
  }
  function showModal(o){
    o = o || {};
    var mask = document.createElement('div'); mask.className = 'wx-mask';
    var box = document.createElement('div'); box.className = 'wx-modal';
    var t = document.createElement('div'); t.className = 't'; t.textContent = o.title || '提示';
    var c = document.createElement('div'); c.className = 'c'; c.textContent = o.content || '';
    var ops = document.createElement('div'); ops.className = 'ops2';
    function done(confirm){
      if(mask.parentNode) document.body.removeChild(mask);
      if(typeof o.success === 'function') o.success({ confirm: confirm, cancel: !confirm });
    }
    if(o.showCancel !== false){
      var bc = document.createElement('button'); bc.type = 'button'; bc.className = 'b2'; bc.textContent = o.cancelText || '取消';
      bc.onclick = function(){ done(false); }; ops.appendChild(bc);
    }
    var bk = document.createElement('button'); bk.type = 'button'; bk.className = 'b2 ok'; bk.textContent = o.confirmText || '确定';
    bk.onclick = function(){ done(true); }; ops.appendChild(bk);
    box.appendChild(t); box.appendChild(c); box.appendChild(ops); mask.appendChild(box);
    mask.addEventListener('click', function(ev){ if(ev.target === mask) done(false); });
    document.body.appendChild(mask);
  }
  function winInfo(){
    var w = Math.min(document.documentElement.clientWidth || window.innerWidth || 375, 430);
    return { windowWidth: w, windowHeight: window.innerHeight, pixelRatio: window.devicePixelRatio || 1 };
  }

  window.wx = {
    getStorageSync: function(k){ try{ var v = localStorage.getItem(k); return v === null ? '' : v; }catch(e){ return ''; } },
    setStorageSync: function(k, v){ try{ localStorage.setItem(k, v); }catch(e){} },
    removeStorageSync: function(k){ try{ localStorage.removeItem(k); }catch(e){} },
    getWindowInfo: winInfo,
    getSystemInfoSync: winInfo,
    showToast: showToast,
    showModal: showModal,
    createSelectorQuery: function(){
      var self = { _sel: null };
      self.in = function(){ return self; };
      self.select = function(sel){ self._sel = sel; return self; };
      self.fields = function(){ return self; };
      self.exec = function(cb){
        var r = null;
        try{
          var el = rootEl ? rootEl.querySelector(self._sel) : null;
          if(el){ var rect = el.getBoundingClientRect(); r = { node: el, width: el.clientWidth || rect.width, height: el.clientHeight || rect.height }; }
        }catch(e){ r = null; }
        if(typeof cb === 'function') cb([r]);
      };
      return self;
    }
  };
  window.Page = function(cfg){ window.__pageCfg = cfg; };

  function mount(el){
    rootEl = el;
    templateRoot = parseWXML(window.__WXML || '');
    var cfg = window.__pageCfg;
    if(!cfg){ console.error('wx-web: Page() 未注册'); return null; }
    var inst = {};
    Object.keys(cfg).forEach(function(k){ inst[k] = cfg[k]; });
    inst.data = JSON.parse(JSON.stringify(cfg.data || {}));
    inst.setData = function(patch, cb){
      if(patch && typeof patch === 'object'){
        if(patch.tab !== undefined || patch.started !== undefined) needScrollTopReset = true;
        applyPatch(this.data, patch);
      }
      flush();
      if(typeof cb === 'function') cb.call(this);
    };
    page = inst; window.__page = inst;
    // 点击代理：找最近的带 bindtap 的节点
    rootEl.addEventListener('click', function(ev){
      var el = ev.target;
      while(el && el !== rootEl && !(el.__tap)) el = el.parentElement;
      if(el && el.__tap && el !== rootEl){
        var p = window.__page;
        if(p && typeof p[el.__tap] === 'function') p[el.__tap]({ currentTarget: { dataset: el.__ds || {} } });
      }
    });
    // 初始渲染 + 生命周期
    render();
    if(typeof inst.onLoad === 'function') inst.onLoad();
    if(typeof inst.onShow === 'function') inst.onShow();
    window.addEventListener('pagehide', function(){ if(typeof inst.onHide === 'function') inst.onHide(); });
    window.addEventListener('beforeunload', function(){ if(typeof inst.onUnload === 'function') inst.onUnload(); });
    return inst;
  }

  window.WXWeb = { mount: mount, render: render, parseWXML: parseWXML, interp: interp,
    build: function(src, data){ var out = []; buildChildren(parseWXML(src), data, out); return out; } };
})();