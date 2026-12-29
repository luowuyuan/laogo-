/* 帝王三国 · 网页正式版 · 启动（ui.js）
   页面模板 = 小程序 pages/index/index.wxml（page.wxml.js 内嵌），页面逻辑 = pages/index/index.js（page.js），
   引擎/舞台 = lib/dwsg-*.js 的浏览器全局版本；由 wx-web.js 挂载到 #app。不含任何小程序账号标识。 */
(function(){
  'use strict';
  function boot(){
    var el = document.getElementById('app');
    if(!el){ console.error('缺少 #app'); return; }
    if(!window.WXWeb){ console.error('wx-web.js 未加载'); return; }
    window.WXWeb.mount(el);
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();