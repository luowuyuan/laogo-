// 微信小程序版 逻辑自检（node，不需要微信开发者工具）
// 1) lib/dwsg-engine.js selfTest（与网页版同一套引擎）
// 2) lib/dwsg-stage.js：逐帧演出 / 画布绘制（假 ctx）/ 跳过 / 打空
// 3) pages/index/index.js：用假的 Page / wx 跑一整条流程（选国 → 建房 10 秒 → 出征黄巾 → 战斗 → 结算 → 存档）
const path = require('path');
const root = path.join(__dirname, '..');

let fails = 0;
function expect(name, cond){ if(cond){ console.log('  ✔', name); } else { fails++; console.log('  ✘ FAIL:', name); } }

// ---------- 1) 引擎 ----------
const E = require(path.join(root, 'lib/dwsg-engine.js'));
const errs = E.selfTest();
console.log('GameEngine.selfTest =>', errs.length ? ('FAIL: ' + errs.join(' / ')) : 'OK');
if(errs.length) process.exit(1);
expect('440 城 / 140 名将（v5.13 每国 60 城；v5.12 名将 6 国各 20 + 汉 12 + 黄巾 8）', E.CITIES.length === 440 && E.FAMOUS_ORDER.length === 140);

// ---------- 2) 战斗舞台 ----------
const Stage = require(path.join(root, 'lib/dwsg-stage.js'));
function fakeCtx(){
  const calls = { texts: 0, rects: 0, list: [] };
  const fn = function(){ calls.rects++; };
  const ctx = new Proxy(calls, {
    get(t, k){
      if(k === 'calls') return calls;
      if(k === 'fillText') return function(s){ calls.texts++; calls.list.push(String(s)); calls.rects++; };
      if(k in t) return t[k];
      return fn;
    },
    set(t, k, v){ t[k] = v; return true; }
  });
  return ctx;
}
(function(){
  const S = E.newGame(1000000, { name: '测试', nation: '魏' });
  const idx = S.bandits.findIndex(function(c){ return c.lv === 1; });
  S.troops['民兵'] = 800;
  const r = E.startExpedition(S, 'bandit', idx, [{ gid: S.generals[0].id, unit: '民兵', count: 200 }], 1000000);
  expect('出征成功', r.ok);
  E.tick(S, 1010000);
  const exp = S.battleQueue.shift();
  const B = E.prepBattle(S, exp);
  const V = Stage.create(B);
  const ctx = fakeCtx();
  let ts = 2000000, guard = 0;
  Stage.draw(V, ctx, ts);
  expect('首帧可绘制（有格子绘制调用 ' + ctx.calls.rects + ' 次）', ctx.calls.rects > 100);
  expect('战场令牌显示带兵武将名（' + S.generals[0].name + '）', ctx.calls.list.some(function(s){ return s.indexOf(S.generals[0].name) >= 0; }));
  expect('战斗队伍携带武将成长值', B.atk.squads[0].gen.growth === S.generals[0].growth);
  var rk = Stage.genRank;
  expect('成长徽记：69 无 / 70 黄星 / 80 紫星 / 90 橙星 / 100 红星', rk(69) === null && rk(70).label === '黄星' && rk(80).label === '紫星' && rk(90).label === '橙星' && rk(100).label === '红星');
  expect('成长徽记：110 黄月 / 120 紫月 / 130 橙月 / 140 红月', rk(110).shape === 'moon' && rk(110).label === '黄月' && rk(120).label === '紫月' && rk(130).label === '橙月' && rk(140).label === '红月');
  expect('成长徽记：150 黄日 / 160 紫日 / 170 橙日 / 180+ 红日（最高）', rk(150).shape === 'sun' && rk(150).label === '黄日' && rk(160).label === '紫日' && rk(170).label === '橙日' && rk(180).label === '红日' && rk(999).label === '红日');
  // 逐帧推进：每 40ms 一帧，直到打完或 20000 帧
  let moved = false, prevX = null, ticks = 0;
  while(!V.done && guard++ < 30000){
    ts += 40;
    Stage.frame(V, ts, { onSettle: function(b){ return E.settleBattle(S, b); } });
    Stage.draw(V, ctx, ts);
    if(V.B.atk.squads[0] && V.B.atk.squads[0].marching){
      const x = Stage.posOf('atk', V.B.atk.squads[0].pos, V.B.atk.squads[0].col).x;
      if(prevX !== null && Math.abs(x - prevX) > 0.05) moved = true;
      prevX = x;
    }
    if(V.B.tick !== ticks) ticks = V.B.tick;
  }
  expect('逐帧推进到战斗结束（时息 ' + V.B.tick + '，帧 ' + guard + '）', V.done && V.outcome && V.outcome.win === true && V.outcome.cleared === true);
  expect('入场令牌有缓慢移动（位置逐帧变化）', moved);
  expect('HUD 文本', Stage.hud(V).tickText.indexOf('时息') >= 0 && Stage.hud(V).atkText.indexOf('攻 ') === 0);
  expect('结算行已写入 resultLines', V.resultLines.length > 0 && V.resultLines.some(function(s){ return s.indexOf('战损') >= 0; }));
  // skip 路径
  const exp2 = (function(){ const S2 = E.newGame(3000000, { name: 'x', nation: '汉' }); const i2 = S2.bandits.findIndex(function(c){ return c.lv === 1; }); S2.troops['民兵'] = 600; E.startExpedition(S2, 'bandit', i2, [{ gid: S2.generals[0].id, unit: '民兵', count: 200 }], 3000000); E.tick(S2, 3010000); return S2.battleQueue.shift(); })();
  (function(){ /* 复用上一步的 S 不必要 */ })();
})();
(function(){
  const S = E.newGame(3000000, { name: 'x', nation: '汉' });
  const i2 = S.bandits.findIndex(function(c){ return c.lv === 1; });
  S.troops['民兵'] = 600;
  E.startExpedition(S, 'bandit', i2, [{ gid: S.generals[0].id, unit: '民兵', count: 200 }], 3000000);
  E.tick(S, 3010000);
  const B = E.prepBattle(S, S.battleQueue.shift());
  const V = Stage.create(B);
  Stage.cycleSpeed(V);
  expect('速度切换 中→快', Stage.hud(V).speedName === '快');
  Stage.skip(V, { onSettle: function(b){ return E.settleBattle(S, b); } });
  expect('直接打完 → 结束', V.done && !!V.outcome);
})();

// v5.7：战场令牌 / HUD / 结算的大数显示（万/亿…；不再出现 "k" 缩写或 1e+xx 科学计数串） + 高级黄巾一仗不卡
(function(){
  const S = E.newGame(3100000, { name: '大数', nation: '汉' });
  const i = S.bandits.findIndex(function(c){ return c.lv === 1; });
  const g0 = S.generals[0];
  g0.re = 3; E.recalcGen(g0); g0.lv = 1;   // v5.8：转生上限 3
  g0.lvN = 236; g0.bt = 10; g0.growth = 116; E.recalcGen(g0); g0.lv = 60;
  S.troops['近卫兵'] = 5e9; S.troops['民兵'] = 5e9;
  E.banditSetLv(S, 30);   // v5.8：黄巾上限 30 级（单队 ≈ 4.8 万）
  const A = E.armyAdd(S, 3100000, '大数队').id; E.armyAddGen(S, A, g0.id); E.armySetUnit(S, A, 0, '近卫兵');
  const ex = E.startArmyExpedition(S, 'bandit', 0, A, 3100000);
  E.tick(S, 3100000);
  const B = E.prepBattle(S, S.battleQueue.shift());
  const V = Stage.create(B); const ctx = fakeCtx();
  Stage.draw(V, ctx, 3200000);
  const joined = ctx.calls.list.join('|');
  const hud = Stage.hud(V);
  expect('战场令牌大数显示：兵力走万/亿单位（' + ctx.calls.list.filter(function(s){ return s.indexOf('×') >= 0; }).slice(0, 2).join(' ') + '）', !!ex.ok && (joined.indexOf('万') >= 0 || joined.indexOf('亿') >= 0) && !/[0-9]e\+/.test(joined) && !/\dk\b/.test(joined) && (hud.atkText.indexOf('万') >= 0 || hud.atkText.indexOf('亿') >= 0));
  const t0 = Date.now(); let n = 0;
  while(!V.B.done && n < 5000){ Stage.frame(V, 3200000 + (++n) * 400, { onSettle: function(b){ return E.settleBattle(S, b); } }); }
  Stage.skip(V, { onSettle: function(b){ return E.settleBattle(S, b); } });
  const o = V.outcome || {};
  expect('100 级黄巾（守军 ' + E.fmt(E.banditSquadCount(100)) + '×5 队）打完：结算 ' + (o.settle || []).length + ' 行 / ' + (o.settle || []).join('').length + ' 字，' + (Date.now() - t0) + 'ms，无科学计数串', V.done && (o.settle || []).length > 0 && (o.settle || []).length <= 14 && (o.settle || []).join('').indexOf('e+') < 0 && Date.now() - t0 < 1500);
})();

// ---------- 3) 页面逻辑（假 Page / wx） ----------
let NOW = 5000000;
const RealNow = Date.now;
Date.now = function(){ return NOW; };
let intervals = [], nextTimer = 1;
const realSetInterval = global.setInterval, realClearInterval = global.clearInterval;
global.setInterval = function(fn, ms){ const id = nextTimer++; intervals.push({ id: id, fn: fn, ms: ms, cleared: false }); return id; };
global.clearInterval = function(id){ intervals.forEach(function(t){ if(t.id === id) t.cleared = true; }); };
function fireIntervals(dt){
  NOW += dt;
  intervals.filter(function(t){ return !t.cleared; }).forEach(function(t){ try{ t.fn(); }catch(e){ console.log('interval err', e.message); } });
}
const store = {}, toasts = [], modals = [];
global.wx = {
  getStorageSync: function(k){ return store[k] === undefined ? '' : store[k]; },
  setStorageSync: function(k, v){ store[k] = v; },
  removeStorageSync: function(k){ delete store[k]; },
  showToast: function(o){ toasts.push((o && o.title) || ''); },
  showModal: function(o){ modals.push({ title: (o && o.title) || '', content: (o && o.content) || '' }); if(o && o.success) o.success({ confirm: true }); },
  getWindowInfo: function(){ return { windowWidth: 375, pixelRatio: 2 }; },
  createSelectorQuery: function(){ const q = { in: function(){ return q; }, select: function(){ return q; }, fields: function(){ return q; }, exec: function(cb){ if(cb) cb([]); } }; return q; }
};
let pageCfg = null;
global.Page = function(cfg){ pageCfg = cfg; };
require(path.join(root, 'pages/index/index.js'));
expect('Page 注册成功', !!pageCfg && typeof pageCfg.onTap === 'function');

const page = Object.create(pageCfg);
page.data = JSON.parse(JSON.stringify(pageCfg.data));
page.setData = function(patch, cb){
  Object.keys(patch).forEach(function(k){
    if(k.indexOf('.') < 0){ page.data[k] = patch[k]; return; }
    const seg = k.split('.'); let o = page.data;
    for(let i = 0; i < seg.length - 1; i++){ if(o[seg[i]] === undefined || o[seg[i]] === null) o[seg[i]] = {}; o = o[seg[i]]; }
    o[seg[seg.length - 1]] = patch[k];
  });
  if(cb) cb();
};
function tap(act, v, extra){ page.onTap({ currentTarget: { dataset: Object.assign({ act: act, v: v }, extra || {}) } }); }

page.onLoad();
expect('无存档进入选国界面（7 国）', page.data.started === false && page.data.start.nations.length === 7);
page.onNameInput({ detail: { value: '孟德' } });
tap('pickNation', '魏');
expect('选魏 → on', page.data.start.nation === '魏' && page.data.start.nations.filter(function(n){ return n.on; }).length === 1);
page.startGo();
expect('起兵：孟德·魏·许昌，封地 VM 渲染（v5.5：5 格 = 书院 + 四大兵营；顶栏显带甲）', page.data.started && page.data.res.ruler === '孟德' && page.data.res.nation === '魏' && page.data.fief && page.data.fief.slots.length === 5 && page.data.fief.cityLine.indexOf('许昌') >= 0 && page.data.res.troops === '750' && page.data.res.fief === undefined && page.data.res.pop === undefined);

page.onShow();
// 封地（v5.5）：5 格 = 书院 + 步/弓/骑/车四大兵营，无资源建筑；营造 / 升级 / 拆除即时
expect('封地 5 格：书院 / 步兵营 / 弓兵营 / 骑兵营 / 战车营', page.data.fief.slots.map(function(s){ return s.name; }).join() === '书院,步兵营,弓兵营,骑兵营,战车营' && page.data.fief.slots[0].lv === 'Lv2' && page.data.fief.slots[1].lv === 'Lv4' && page.data.fief.op.mode === 'built');
tap('slot', 4);
expect('选第 5 格（战车营）→ 已建面板（可升级 / 可拆除）', page.data.fief.op.mode === 'built' && page.data.fief.op.showUp === true && page.data.fief.op.showDm === true && page.data.fief.op.head.indexOf('战车营') >= 0);
tap('demolish');
expect('拆除即时：战车营 → 空地、返还铜（op 转空地面板，只有 5 类建筑可选）', page.data.fief.slots[4].name === '空地' && page.data.fief.op.mode === 'empty' && page.data.fief.op.builds.length === 5 && page.data.fief.jobs.length === 0);
tap('build', 'inf');
expect('同系兵营已建 → 不能再建第二座步兵营（仍空地）', page.data.fief.slots[4].name === '空地' && page.data.fief.op.mode === 'empty');
tap('build', 'cha');
expect('重建战车营 → 立即 Lv1（无施工 job）', page.data.fief.slots[4].name === '战车营' && page.data.fief.slots[4].lv === 'Lv1' && page.data.fief.jobs.length === 0 && page.data.fief.op.mode === 'built');
tap('up');
expect('升级战车营 → 立即 Lv2（无等待）', page.data.fief.slots[4].lv === 'Lv2' && page.data.fief.jobs.length === 0);

// 科技 / 兵营
tap('tab', 'tech');
expect('科技 10 项（去掉 人口/产量 类）', page.data.tech.rows.length === 10 && page.data.tech.rows.every(function(r){ return ['engineering','farming','irrigation','trade','minting'].indexOf(r.k) < 0; }));
tap('research', 'conscript');
expect('研究即时完成 → Lv1（无研究中状态、无等待）', page.data.tech.rows.filter(function(r){ return r.k === 'conscript'; })[0].cur === 1 && page.data.tech.researching === null);
tap('research', 'iron');
expect('可连续研究：再点另一项立即 Lv1', page.data.tech.rows.filter(function(r){ return r.k === 'iron'; })[0].cur === 1);
tap('tab', 'barrack');
expect('兵营 16 兵种 + 四大兵营黄金强化栏', page.data.barrack.units.length === 16 && page.data.barrack.barracks.length === 4 && page.data.barrack.barracks.every(function(b){ return b.enh === 0 && b.enhCost === '40' && b.canEnh === true; }));
 expect('v5.12/5.25 兵营页：四大兵营阵法（无上限）+ 攻城器械（投石车 10 级）', page.data.barrack.tactics.length === 4 && page.data.barrack.tactics.every(function(x){ return x.lv === 0 && x.max >= 99; }) && page.data.barrack.siege.lv === 0 && page.data.barrack.siege.max === 10);
const m0 = page.data.barrack.army.filter(function(a){ return a.unit === '民兵'; })[0];
// v5.11：征兵恢复排队（每 10 兵 1 秒、至少 10 秒，队列最多 8 批，可取消全额返还）
tap('recruit', '民兵');
const mQ = page.data.barrack.army.filter(function(a){ return a.unit === '民兵'; })[0];
expect('征兵排队：点招 100 → 队列 1 批（余 10 秒入伍），兵池暂未到账', page.data.barrack.q.length === 1 && page.data.barrack.q[0].text.indexOf('民兵') >= 0 && parseInt(mQ.count.replace(/,/g,''), 10) === parseInt(m0.count.replace(/,/g,''), 10));
const qBefore = page.data.barrack.q.length;
tap('cancel', 0);
expect('招募可取消（队列清空，铜粮全额返还）', page.data.barrack.q.length === 0 && qBefore === 1);
tap('recruit', '民兵');
fireIntervals(11000);
const m1 = page.data.barrack.army.filter(function(a){ return a.unit === '民兵'; })[0];
expect('10 秒到点入伍 → 民兵 ' + m0.count + ' → ' + m1.count + '（+100，队列清空）', parseInt(m1.count.replace(/,/g,''), 10) === parseInt(m0.count.replace(/,/g,''), 10) + 100 && page.data.barrack.q.length === 0);
tap('dismissTroop', '民兵', { amt: '100' });
const m2 = page.data.barrack.army.filter(function(a){ return a.unit === '民兵'; })[0];
expect('遣散 100 民兵（兵池 ' + m1.count + ' → ' + m2.count + '）', parseInt(m2.count.replace(/,/g,'')) === parseInt(m1.count.replace(/,/g,'')) - 100);

// 商城 / 武将 / 酒馆
tap('tab', 'shop');
expect('商城 13 件（v5.17 下架 演武令/强兵令/将印；仍含宝石袋/国运令/宝箱/强化石/增幅石）', page.data.shop.items.length === 13 && page.data.shop.items.some(function(i){ return i.k === 'gem_bag'; }) && page.data.shop.items.some(function(i){ return i.k === 'guoyun'; }) && !page.data.shop.items.some(function(i){ return i.k === 'jingyan' || i.k === 'yanwu' || i.k === 'qiangbing' || i.k === 'jiangyin'; }) && ['chest_bronze','chest_silver','chest_gold','stone_enh','stone_amp'].every(function(k){ return page.data.shop.items.some(function(i){ return i.k === k; }); }) && !page.data.shop.items.some(function(i){ return i.k === 'fengdi' || i.k === 'tuntian'; }) && page.data.shop.buffText.indexOf('封地令') < 0 && page.data.shop.buffText.indexOf('屯田策') < 0);
tap('buy', 'huangbang'); tap('buy', 'xianling');
expect('买 招皇榜 + 求贤令', page.data.shop.inv.some(function(i){ return i.k === 'huangbang'; }) && page.data.shop.inv.some(function(i){ return i.k === 'xianling'; }));
tap('tab', 'gen');
expect('武将卡 2 人 + 酒馆 3 人（全 ≤70 且非名将）', page.data.gen.list.length === 2 && page.data.gen.tavern.list.length === 3 && page.data.gen.tavern.list.every(function(g){ return g.growth <= 70 && !E.FAMOUS[g.name]; }));
expect('武将页含俘虏营（初始 0 人，提供劝降/释放入口）', Array.isArray(page.data.gen.captives) && page.data.gen.captives.length === 0 && page.data.res.captiveN === 0);
const tBefore = toasts.length;
tap('persuade', 'c-not-exist');
expect('劝降入口可点：无此俘虏时给出提示（不崩）', toasts.length === tBefore + 1 && toasts[toasts.length - 1].indexOf('俘虏不存在') >= 0);
const gdismiss = page.data.gen.list[0].id;
tap('dismissgen', gdismiss);
expect('遣散武将（下野）→ 武将 2 → 1', page.data.gen.list.length === 1 && page.data.gen.list[0].id !== gdismiss);
tap('useitem', 'huangbang');
expect('招皇榜 → 酒馆必出成长 ≥92', page.data.gen.tavern.list.some(function(g){ return g.growth >= 92 && g.growth <= 96; }));
tap('useitem', 'xianling');
expect('求贤令 → 保底 ≥76', page.data.gen.tavern.list.some(function(g){ return g.growth >= 76 && g.growth <= 84; }));

// 背包 / 装备 / 强化 / 增幅 / 宝箱
tap('tab', 'bag');
expect('背包：开局 2 件白装 + 青铜宝箱 + 强化石×2', page.data.bag.equips.length === 2 && page.data.bag.equips[0].id !== page.data.bag.equips[1].id && page.data.bag.items.some(function(i){ return i.k === 'chest_bronze'; }) && page.data.bag.stoneEnh === 2);
 expect('v5.12 背包有宝石面板与孔位信息（初始无宝石）', Array.isArray(page.data.bag.gems) && page.data.bag.gems.length === 0 && page.data.bag.equips.every(function(e){ return typeof e.gemSlots === 'number' && e.gemSlots === 0; }));
const eq0 = page.data.bag.equips[0];
tap('bagsel', eq0.id);
expect('点【装备给…】→ 出现武将选择面板', !!page.data.bag.pick && page.data.bag.pick.eid === eq0.id && page.data.bag.pick.gens.length === 1);
tap('equipgo', page.data.bag.pick.gens[0].id, { eid: eq0.id });
expect('装备给武将 → 已穿戴 1 件', page.data.bag.equippedCount === 1 && page.data.bag.equips[0].equipped === true && page.data.bag.pick === null);
tap('enh', eq0.id);
expect('强化 +1 成功（耗 1 强化石）', page.data.bag.equips[0].enh === 1 && page.data.bag.stoneEnh === 1);
tap('amp', eq0.id);
expect('增幅未到 +3 被拒并给出原因（仍 0 重）', page.data.bag.equips[0].amp === 0 && page.data.bag.equips[0].ampReason.indexOf('强化至 +3') >= 0);
tap('unequip', eq0.id);
expect('卸下 → 回背包（已穿戴 0）', page.data.bag.equippedCount === 0 && page.data.bag.equips[0].equipped === false);
tap('useitem', 'chest_bronze');
expect('背包打开青铜宝箱 → 消耗宝箱并弹窗展示所得', !page.data.bag.items.some(function(i){ return i.k === 'chest_bronze'; }) && modals.length > 0 && modals[modals.length - 1].title === '开箱所得' && modals[modals.length - 1].content.length > 0);
// v5.4：背包丢弃（装备 / 物品）
const bagEqN = page.data.bag.equips.length;
const dropEq = page.data.bag.equips.filter(function(e){ return e.canDrop; })[0];
expect('装备卡显示等级 + 丢弃按钮（穿戴中不可丢）', !!dropEq && dropEq.lv >= 1 && typeof dropEq.name === 'string' && page.data.bag.equips.every(function(e){ return e.canDrop === !e.equipped; }));
tap('dropequip', dropEq.id);
expect('丢弃装备 → 从背包移除（确认弹窗）', page.data.bag.equips.length === bagEqN - 1 && !page.data.bag.equips.some(function(e){ return e.id === dropEq.id; }) && modals[modals.length - 1].title === '丢弃装备');
const enhBefore = page.data.bag.stoneEnh;
tap('dropitem', 'stone_enh', { n: '1' });
expect('丢弃物品：强化石 −1（确认弹窗）', page.data.bag.stoneEnh === enhBefore - 1 && modals[modals.length - 1].title === '丢弃物品');
// v5.9：装备分解（UI）
const bagEqN2 = page.data.bag.equips.length;
const decEq = page.data.bag.equips.filter(function(e){ return e.canDecon; })[0];
const enhStone0 = page.data.bag.stoneEnh;
tap('deeq', decEq.id);
expect('v5.9 分解装备（UI）：装备移除、强化石增加（确认弹窗）', !!decEq && page.data.bag.equips.length === bagEqN2 - 1 && !page.data.bag.equips.some(function(e){ return e.id === decEq.id; }) && page.data.bag.stoneEnh >= enhStone0 + 1 && modals[modals.length - 1].title === '分解装备');

// 地图
tap('tab', 'map');
expect('地图：9 个分组 chip（8 势力 + 资源点）', page.data.map.chips.length === 9 && page.data.map.mode === 'city' && page.data.map.city.list.length === 8);
expect('地图含换国入口（6 个可选他国）', !!page.data.map.change && page.data.map.change.opts.length === 6 && page.data.map.change.cost === 200);
 expect('v5.13 国策面板：6 项国策 + 国运点计数', page.data.map.nat && page.data.map.nat.list.length === 6 && page.data.map.nat.pts === 0);
 expect('v5.14 称号面板：8 个称号（初始全未获得）', page.data.map.titles && page.data.map.titles.list.length === 8 && page.data.map.titles.done === 0);
 expect('v5.15 每日委托面板：3 条委托（初始进度 0）', page.data.map.quests && page.data.map.quests.list.length === 3 && page.data.map.quests.list.every(function(q){ return q.can === false && !q.claimed; }));
 expect('v5.16 每日大赏：初始不可领（需先领完 3 条委托）', page.data.map.quests.bigClaimed === false && page.data.map.quests.bigCan === false && page.data.map.quests.streak === 0);
 tap('mapcity', page.data.map.city.list[0].c);
 expect('v5.13 己方城池详情：城主位 / 征收文案 / 可委任武将', /城主/.test(page.data.map.city.detail.govText) && /本次可征/.test(page.data.map.city.detail.taxText) && page.data.map.city.detail.govOpts.length > 0);
 tap('tax', page.data.map.city.detail.c);
 expect('v5.13 征收成功（铜粮增加、进入冷却）', page.data.map.city.detail.taxReady === false && parseInt(page.data.res.copper.replace(/,/g,''), 10) > 0);
expect('本国页面不标 ★名将（本国客将不可招）', page.data.map.city.list.every(function(c){ return !c.mg; }));
tap('mapnation', '黄巾');
expect('切黄巾：列表里有 ★名将 与 攻城入口', page.data.map.city.list.some(function(c){ return !!c.mg; }));

// 出征：黄巾单页（v5.4：手动拨等级，上=倒退 / 下=加 1）→ 编队 → 出发
tap('tab', 'exp');
expect('出征：黄巾单页 12 营、初始 1 级', page.data.exp.bandit.cells.length === 12 && page.data.exp.bandit.lv === 1 && page.data.exp.bandit.canDown === false);
tap('banditlv', -1);
expect('1 级再点「上」被边界挡住（仍 1 级）', page.data.exp.bandit.lv === 1);
tap('banditlv', 1);
expect('点「下」→ 整页换成 2 级黄巾', page.data.exp.bandit.lv === 2 && page.data.exp.bandit.cells.every(function(c){ return c.lv === 2; }) && page.data.exp.bandit.canDown === true);
tap('banditlv', 1); tap('banditlv', 1);
expect('连点「下」→ 4 级（跨兵种阶）', page.data.exp.bandit.lv === 4 && page.data.exp.bandit.tier === 2);
tap('banditlv', -1); tap('banditlv', -1); tap('banditlv', -1);
expect('连点「上」三次 → 回到 1 级、不越界', page.data.exp.bandit.lv === 1 && page.data.exp.bandit.cells.every(function(c){ return c.lv === 1; }));
const i1 = page.data.exp.bandit.cells.filter(function(c){ return c.lv === 1; })[0].i;
tap('bandit', i1);
expect('选中 1 级营地 → 出现征讨', page.data.exp.bandit.sel && page.data.exp.bandit.sel.idx === i1);
expect('v5.17 出征页有七国之乱（无限本）面板', page.data.exp.endless && page.data.exp.endless.best === 0 && Array.isArray(page.data.exp.endless.armies));
 tap('expbandit', i1);
expect('进入队伍选择（尚无队伍）', !!page.data.exp.form && page.data.exp.form.mode === 'pick' && page.data.exp.form.armies.length === 0);
tap('armynew');
expect('新建队伍 → 进编队编辑（自动给默认兵种与满编目标兵力）', page.data.exp.form.mode === 'edit' && page.data.exp.form.squads.length === 0);
tap('addgen', page.data.exp.form.free[0].id);
expect('编入 1 名武将（目标兵力按统兵上限）', page.data.exp.form.squads.length === 1 && parseInt(page.data.exp.form.squads[0].count.replace(/,/g,''), 10) === parseInt(page.data.exp.form.squads[0].cap.replace(/,/g,''), 10));
let fuTries = 0;
while(fuTries++ < 20 && page.data.exp.form.squads[0].poolN === '0') tap('funit', 0, { dir: 1 });
expect('切换兵种到兵池有货的兵种（' + page.data.exp.form.squads[0].unit + '，兵池 ' + page.data.exp.form.squads[0].poolN + '）', page.data.exp.form.squads[0].poolN !== '0');
tap('fnum', 0, { amt: '-500' });
expect('减兵到 0 后可点补满；v5.11 背水一战已移除（编队行无 lsCan/lsText）', page.data.exp.form.squads[0].count === '0' && page.data.exp.form.squads[0].lsCan === undefined && page.data.exp.form.squads[0].lsText === undefined);
tap('armyrefill');
tap('armyback');
expect('返回队伍列表：1 支队伍可出征', page.data.exp.form.mode === 'pick' && page.data.exp.form.armies.length === 1 && page.data.exp.form.armies[0].can === true);
expect('出征页提示：无行军耗时（出征即开战）', page.data.exp.marching.length === 0);
tap('armygo', page.data.exp.form.armies[0].id);
expect('按队伍出发（自动补兵）→ 即刻开战，battle 弹出', !!page.data.battle && page.data.battle.title.indexOf('黄巾') >= 0 && page.data.exp && page.data.exp.marching.length === 0 && page.data.exp.form === null);
tap('breinfopen');
expect('战斗内可展开增援面板（唯一队伍出征中→不可选）', page.data.battle.reinfOpen === true && page.data.battle.armies.length === 1 && page.data.battle.armies[0].can === false);
tap('breinfopen');
// 驱动战斗（无 canvas：ctx 为 null，只走逻辑 + HUD）
let bg = 0;
while(page.data.battle && !page.data.battle.done && bg++ < 4000) fireIntervals(40);
expect('逐帧打到结束（' + bg + ' 帧）', !!page.data.battle && page.data.battle.done === true);
expect('结算：胜 + 战利品/战损进日志', page.data.battle.win === true && page.data.battle.logs.some(function(l){ return l.t.indexOf('战损') >= 0; }) && page.data.battle.logs.some(function(l){ return l.t.indexOf('战利品') >= 0; }));
tap('bclose');
expect('返回 → 战斗关闭，出征页刷新', page.data.battle === null && page.data.exp.outcome && page.data.exp.outcome.title.indexOf('黄巾') >= 0);

// —— 第二战：同一支已保存的队伍直接再出征 → 开战后鸣金撤退 ——
tap('tab', 'exp');
const i2 = page.data.exp.bandit.cells.filter(function(c){ return c.lv === 1; })[0].i;
tap('bandit', i2); tap('expbandit', i2);
expect('第二次出征：队伍已保存，无需重配', page.data.exp.form.mode === 'pick' && page.data.exp.form.armies.length === 1);
tap('armygo', page.data.exp.form.armies[0].id);
expect('第二次：出发即刻再开战且未结束', !!page.data.battle && page.data.battle.done === false);
tap('bretreat');
expect('鸣金撤退 → 守方胜，战报含「撤退」', page.data.battle.done === true && page.data.battle.win === false && page.data.battle.logs.some(function(l){ return l.t.indexOf('撤退') >= 0; }));
tap('bclose');
expect('撤退结算：败、无占领，可再战', page.data.battle === null && page.data.exp.outcome && page.data.exp.outcome.win === false);

// 存档 / 重开
tap('save');
expect('存档 dwsg_v3', typeof store[E.SAVE_KEY] === 'string' && !!E.deserialize(store[E.SAVE_KEY]));
tap('reset');
expect('重开 → 回选国界面', page.data.started === false && page.data.start.nations.length === 7);
tap('pickNation', '蜀汉'); page.onNameInput({ detail: { value: '玄德' } }); page.startGo();
['fief', 'tech', 'barrack', 'gen', 'bag', 'shop', 'map', 'exp'].forEach(function(t){ tap('tab', t); });
expect('再开 蜀汉·玄德 + 8 页签全部渲染（含背包）', page.data.res.nation === '蜀汉' && page.data.res.ruler === '玄德' && page.data.fief.cityLine.indexOf('成都') >= 0 && page.data.exp.bandit.cells.length === 12 && Array.isArray(page.data.bag.equips) && page.data.bag.equips.length === 2 && page.data.bag.equips[0].id !== page.data.bag.equips[1].id);

// v5.5：兵营黄金强化（指数消耗） + 武将黄金转生（等级重置、基础属性翻倍、指数消耗）
tap('tab', 'barrack');
expect('新档兵营：四大兵营 0 阶强化（首阶 40 金、+0%）、兵池带甲 750', page.data.barrack.barracks.length === 4 && page.data.barrack.barracks.every(function(b){ return b.enh === 0 && b.enhCost === '40' && b.canEnh === true && b.enhText.indexOf('强化 0 阶') >= 0 && b.enhText.indexOf('+0%') >= 0; }) && page.data.barrack.popText === '带甲 750' && page.data.res.gold === '300');
tap('benh', 'inf');
expect('兵营黄金强化 v5.8：步兵营 1 阶（+10%、扣 40 金 → 金 260、下阶 52 金 = 40×1.3、其它营不变）', page.data.barrack.barracks[0].enh === 1 && page.data.barrack.barracks[0].enhText.indexOf('+10%') >= 0 && page.data.barrack.barracks[0].enhCost === '52' && page.data.barrack.barracks[1].enh === 0 && page.data.res.gold === '260');
tap('tab', 'gen');
const reG0 = page.data.gen.list[0];
expect('武将页 v5.8：初始未转生、转生 1 次 500 金（500×3^0）；金 260 不足不可转；未编入部队（v5.11 无背水按钮）', reG0.re === 0 && reG0.reCost === '500' && reG0.canRe === false && reG0.reReason.indexOf('黄金不足') >= 0 && reG0.canLS === undefined && reG0.teamTxt === '未编入部队' && page.data.gen.list.every(function(g){ return g.canLS === undefined; }));
const reWu = Number(reG0.wu), reZhi = Number(reG0.zhi), reTong = Number(reG0.tong), reId = reG0.id;
// v5.8：改存档给足黄金（600）再读回，测试转生
tap('save');
var sv0 = E.deserialize(store[E.SAVE_KEY]); sv0.gold = 600; store[E.SAVE_KEY] = E.serialize(sv0);
page.onLoad(); page.onShow(); tap('tab', 'gen');
const reG0b = page.data.gen.list.filter(function(g){ return g.id === reId; })[0];
expect('v5.8 给足黄金后：金 600 可转生（500 金）', reG0b && reG0b.canRe === true && reG0b.reCost === '500' && page.data.res.gold === '600');
tap('rebirth', reId);
const reG1 = page.data.gen.list.filter(function(g){ return g.id === reId; })[0];
expect('转生（v5.8 倍率 ×1.5^re / 成本 500×3^re）：等级重置 Lv1、武/智/统 ×1.5、转生 1 次、下次 1,500 金（金 600→100、确认弹窗写「动态 ×1.5」）', reG1.lv === 1 && Number(reG1.wu) === Math.round(reWu * 1.5) && Number(reG1.zhi) === Math.round(reZhi * 1.5) && Number(reG1.tong) === Math.round(reTong * 1.5) && reG1.re === 1 && reG1.reMult === '×1.5' && reG1.reCost === '1,500' && page.data.res.gold === '100' && modals[modals.length - 1].title === '武将转生' && modals[modals.length - 1].content.indexOf('动态 ×1.5') >= 0 && modals[modals.length - 1].content.indexOf('等级成长不丢') >= 0);
expect('黄金不足（100 < 1500）→ 再转生被拒并提示原因', reG1.canRe === false && reG1.reReason.indexOf('黄金不足') >= 0);
tap('rebirth', reId);
expect('点转生但黄金不足 → 不变（仍 1 次、金 100）', page.data.gen.list.filter(function(g){ return g.id === reId; })[0].re === 1 && page.data.res.gold === '100');

// v5.6：编队「实带」口径 + 背水一战「无条件带满」（重开一局，干净铜粮）
tap('reset'); tap('pickNation', '蜀汉'); page.onNameInput({ detail: { value: '玄德' } }); page.startGo();
tap('tab', 'gen');
const gid2 = page.data.gen.list.filter(function(g){ return g.id !== page.data.gen.list[0].id; })[0].id;
const gRec = page.data.gen.list.filter(function(g){ return g.id === gid2; })[0];
tap('tab', 'exp');
const ci6 = page.data.exp.bandit.cells[0].i;
tap('bandit', ci6); tap('expbandit', ci6);
tap('armynew');
tap('addgen', gid2);
const row0 = page.data.exp.form.squads[0];
const rowCap = Number(row0.cap.replace(/,/g, '')), rowHave = Number(row0.have.replace(/,/g, ''));
expect('编队行按「实带」显示：目标 = 统兵上限 ' + rowCap + '，但弓将默认弩兵、兵池 0 → 实带 0 / 标「缺 N」/ 有缺口提示（不冒充满编）', page.data.exp.form.mode === 'edit' && page.data.gen.list.length >= 0 && row0.count === row0.cap && row0.full === false && rowCap === Number(gRec.capacity.replace(/,/g, '')) && row0.poolN === '0' && rowHave === 0 && row0.pct === 0 && row0.lack === row0.cap && row0.tip.indexOf('兵池不足') >= 0 && row0.lsCan === undefined);
expect('武将页带兵文案 = 实带/上限（0/' + rowCap + '），且无背水按钮', (function(){ tap('tab', 'gen'); const g = page.data.gen.list.filter(function(x){ return x.id === row0.gid; })[0]; const ok = g.teamTxt.indexOf(' 0/' + rowCap) >= 0 && g.canLS === undefined; tap('tab', 'exp'); return ok; })());
tap('armyback');

Date.now = RealNow; global.setInterval = realSetInterval; global.clearInterval = realClearInterval;
intervals.forEach(function(t){ realClearInterval(t.id); });
console.log(fails ? ('TEST FAILED (' + fails + ')') : 'MINI PROGRAM LOGIC OK');
process.exit(fails ? 1 : 0);