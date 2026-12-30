/* 自动生成：勿手改；请改 微信小程序/pages/index/index.js 后运行 node 工程/sync.js */
/* ============================================================================
 * 帝王三国 · 单机文字版（微信小程序）—— pages/index/index.js
 * 逻辑全部复用 lib/dwsg-engine.js（与网页版 v3 同一套引擎）+ lib/dwsg-stage.js（canvas 逐帧战斗演出）。
 * 页面只负责：把引擎状态翻成 view-model（vm_xxx）→ setData → WXML 渲染；点击事件 onTap 分发回引擎。
 * ========================================================================== */
var E = window.GameEngine;
var Stage = window.BattleStage;
var CIRC = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫';
var PAGE_SIZE = 8;
var FLAVOR = { '魏': '中原许昌 · 上将如云', '蜀汉': '益州成都 · 五虎诸葛', '吴': '江东建业 · 水陆并进', '汉': '洛阳长安 · 吕布董卓', '燕': '幽州蓟城 · 白马公孙', '赵': '冀州邺城 · 袁绍颜良', '齐': '青徐临淄 · 高顺陈宫' };

var S = null;
var startName = '', startNation = '汉';
var lastKey = '';
var lastTab = 'fief', startedSent = false;
var autosaveAt = 0;
var battle = null;          // {V, ctx, canvas, dpr, scale, timer, finished, logs:[], meta}
var tickTimer = null;
var canvasH = 170;

/* ================= 小工具 ================= */
function fmt(n){ return E.fmt(n); }
function secTxt(ms){ return (Math.max(0, ms) / 1000).toFixed(1) + ' 秒'; }
function pctOf(doneAt, total, now){ var p = 1 - (doneAt - now) / Math.max(1, total); return Math.max(0, Math.min(100, Math.round(p * 100))); }
function clsName(g){ return g.cls === '勇' ? '勇士' : g.cls + '将'; }
function costText(c){ return fmt(c.copper) + '铜/' + fmt(c.food) + '粮'; }
function myNation(){ return S.player.nation; }
function famousOfNation(nat){ return E.FAMOUS_ORDER.filter(function(n){ return E.FAMOUS[n].nation === nat; }); }
function cname(id){ return E.CITY_MAP[id] ? E.CITY_MAP[id].n : ''; }
// 资源点每秒收益文字（粮 / 铜 / 强化石 / 增幅石 / 黄金 各自独立累加）
function resGainText(g){
  var a = [];
  if(g.food > 0) a.push('粮+' + E.fmtRate(g.food));
  if(g.copper > 0) a.push('铜+' + E.fmtRate(g.copper));
  if(g.stone_enh > 0) a.push('强化石+' + E.fmtRate(g.stone_enh));
  if(g.stone_amp > 0) a.push('增幅石+' + E.fmtRate(g.stone_amp));
  if(g.gold > 0) a.push('黄金+' + E.fmtRate(g.gold));
  return a.length ? (a.join(' ') + '（每秒）') : '暂无资源点收益';
}
function jobText(j){ var nm = E.BUILDINGS[j.type] ? E.BUILDINGS[j.type].name : '工程'; return j.action === 'build' ? ('建 ' + nm + ' Lv1') : (j.action === 'up' ? ('升 ' + nm + ' → Lv' + j.lv) : ('拆 ' + nm)); }
// v5.5：封地只剩 书院 + 步/弓/骑/车四大兵营（不再有产粮/产铜/人口建筑）
function plotEffect(S, fief, b){
  if(b.type === 'school') return '可研科技至 Lv' + b.lv;
  var tier = b.lv >= 10 ? 4 : (b.lv >= 7 ? 3 : (b.lv >= 4 ? 2 : 1));
  var enh = E.barrackEnhOf(S, b.type);
  return '可招 1–' + tier + ' 阶 · 强化 ' + enh + ' 阶（+' + Math.round(enh * E.BARRACK_ENH_STEP * 100) + '%）';
}
function attackableNations(){ return E.PLAYABLE_NATIONS.filter(function(n){ return n !== myNation(); }).concat(['黄巾']); }
function expLabel(exp){
  if(exp.kind === 'bandit') return '征讨 黄巾·' + E.banditAt(S, Number(exp.targetId)).lv + ' 级（' + E.banditLabel(Number(exp.targetId)) + '）';
  if(exp.kind === 'boss') return '挑战 黄巾天公营（Boss）';
  if(exp.kind === 'resource'){ var p = E.resourceById(S, exp.targetId); return '夺取 ' + cname(p.city) + ' 郊 ' + E.RES_TYPES[p.type].name + ' Lv' + p.lv; }
  return '攻城 ' + cname(exp.cityId) + '（' + E.CITY_MAP[exp.cityId].nation + '·' + E.CITY_MAP[exp.cityId].k + '）';
}
function targetTitle(kind, tid){
  if(kind === 'bandit'){ var c = E.banditAt(S, Number(tid)); return '黄巾营 · ' + c.lv + ' 级（' + E.banditLabel(Number(tid)) + (c.loot ? ' ◆携宝' : '') + '）'; }
  if(kind === 'boss') return '黄巾天公营（Boss）';
  if(kind === 'resource'){ var p = E.resourceById(S, tid); return '夺取 ' + cname(p.city) + ' 郊 ' + E.RES_TYPES[p.type].name + ' Lv' + p.lv; }
  var ci = E.CITY_MAP[tid]; return '攻城 · ' + ci.n + '（' + ci.k + ' · ' + E.NATIONS[S.cityState[ci.c].owner].name + '）';
}
/* v5.10 战前情报：敌方兵种克制提示（骑克步 / 步克弓 / 弓克骑；战车不参与克制）与守将三维 */
function counterHint(squads){
  var beat = { '步': '弓', '弓': '骑', '骑': '步' }, seen = {}, tips = [];
  (squads || []).forEach(function(q){ var u = E.UNITS[q.unit]; if(!u || u.type === '车') return; if(!seen[u.type]){ seen[u.type] = 1; tips.push(beat[u.type] + '克' + u.type); } });
  return tips.length ? ('克制提示：' + tips.join('，')) : '敌方全是战车（不参与克制）';
}
function targetIntel(kind, target){
  var sq = [];
  if(kind === 'bandit'){ var c = E.banditAt(S, Number(target)); sq = E.banditSquads(c ? c.lv : 1); }
  else if(kind === 'boss'){ sq = E.bossSquads(); }
  else if(kind === 'resource'){ var p = E.resourceById(S, target); if(p) sq = E.resourceGarrison(p.lv); }
  else if(kind === 'siege'){ var ci = E.CITY_MAP[target]; if(ci) sq = E.cityGarrison(ci); }
  if(!sq.length) return '';
  var t = 0, g = sq[0].gen || {};
  sq.forEach(function(q){ t += q.count; });
  return '守军 ' + fmt(t) + '（' + sq.map(function(q){ return q.unit + '×' + fmt(q.count); }).join('、') + '）｜ 守将 武' + fmt(g.wu || 0) + ' 智' + fmt(g.zhi || 0) + '｜ ' + counterHint(sq);
}
function pager(page, total){
  var pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  var pg = Math.min(pages - 1, Math.max(0, page || 0));
  return { pg: pg, pages: pages, label: (pg + 1) + ' / ' + pages, prevOff: pg <= 0, nextOff: pg >= pages - 1 };
}

var HELP_LIST = [
 {
  "t": "目标",
  "d": "攻下 7 国 + 黄巾共 8 座都城即称帝，可在【地图】开新朝进入下一周目：城池重归各国，武将 / 装备 / 资源 / 城建保留。每多一周目全军 攻/防/血 +5%，无上限。"
 },
 {
  "t": "兵种",
  "d": "步兵 / 弓兵 / 骑兵 / 战车 四系 16 兵种，兵营等级决定可招阶数。克制：骑→步、步→弓、弓→骑，战车无克制。属性看 攻 / 防 / 血 / 蓄力（越高出手越快）/ 移速。武将三维：武力→攻击、智力→防御、统率→统兵上限；另有「医」影响士兵阵亡率（用医书提升，医越高伤员越多、阵亡越少）。"
 },
 {
  "t": "征兵",
  "d": "兵营【招100】排队招募：每 10 兵 1 秒、至少 10 秒，队列最多 8 批，可取消全额返还。"
 },
 {
  "t": "装备",
  "d": "武器→武、铠甲→智、马→统，另三件还加士兵生命。强化只吃强化石（无上限；每级加成随品质升：白 5% / 绿 6% / 蓝 7% / 紫 8% / 橙 10% / 红 12%）；增幅只吃增幅石（每重全属性 +8%，无上限）；紫装起带词条；宝石孔随品质 白0/绿1/蓝1/紫2/橙2/红3；同武将同品质三件套 → 全军 攻/防/血 +1%×品质。背包【一键分解】拆未穿戴 ≤蓝装，【一键合成】把 3 件同部位同品质合成高一色。"
 },
 {
  "t": "宝石",
  "d": "破军石（攻）/ 玄甲石（防）/ 长生石（血）各 5 级，每级全军 +1%；3 颗同种同级合成高一级。"
 },
 {
  "t": "武将",
  "d": "无数量上限。突破只吃突破丹（无上限）；转生花黄金（无上限）；兵书无上限。等级上限 Lv60。"
 },
 {
  "t": "城池",
  "d": "城池守军对齐黄巾等级：小城 ≈20 级黄巾、县城 24、郡城 28、州城 33、都城 38（指数上升），城墙同步加强。地图页点己方城池：可【委任城主】（城主不上阵，也不出现在武将 / 编队 / 装备候选里）、【征收】（30 分钟一次，倍率 = 1 + 城主成长/100，无城主 ×0.5）、【城建升级】（铜+粮，每级基础税率 +10%，无上限）。城建与城主在城破易主时清空。"
 },
 {
  "t": "资源点",
  "d": "占领 1 小时，总储量制（采完即枯竭，重归黄巾换新矿）：铜 12,000 / 粮 24,000 / 强化石 24 / 增幅石 8 / 黄金 6（均 ×等级），再乘「最高已剿黄巾等级」倍数（Lv10 → ×10、Lv30 → ×30）。"
 },
 {
  "t": "七国之乱",
  "d": "一支队伍连打无限波（每 3 波升一档兵种、兵力 ×1.3^波），兵死光为止；战利品按波数线性给（铜 200+150×波、粮 300+220×波、金 5+3×波），每 3 波 +1 国运点、每 5 波 强化石×2+增幅石×1、每 8 波 名将令、每 15 波红装。"
 },
 {
  "t": "国策",
  "d": "破城 +1 国运点（七国之乱也给）。六项各无上限：军功/坚城/休养每级 攻/防/血 +2%，轻徭/贡金 铜粮·黄金战利品 +5%/级，屯田兵役 征兵耗时 −3%/级。"
 },
 {
  "t": "称号",
  "d": "五虎上将、卧龙凤雏、无双猛将、天工、兵圣、商贾巨富、富甲一方、一统天下共 8 个，达成立即永久加属性。"
 },
 {
  "t": "每日",
  "d": "每天 3 条委托，全领完可领【每日大赏】：名将令 ×1 + 黄金 200，连续 7 天送红装 + 黄金 500。名将令在背包使用，随机招揽一名未归降名将。"
 },
 {
  "t": "离线",
  "d": "离线每满 1 分钟 铜粮各 +(10 + 占领城池数 ×2)，5 分钟起算、最多累计 8 小时。"
 },
 {
  "t": "商城",
  "d": "只用黄金买消耗品（宝箱 / 求贤令 / 宝石袋 / 国运令 / 突破丹 / 兵书 / 洗髓丹 / 强化石 / 增幅石）；属性不卖，全靠肝和爆。"
 }
];
var helpOpen = false;
var cheatOpen = false;

/* ================= 存档 ================= */
function loadSave(){
  try{ var raw = wx.getStorageSync(E.SAVE_KEY); if(raw){ var s = E.deserialize(typeof raw === 'string' ? raw : JSON.stringify(raw)); if(s) return s; } }catch(e){}
  return null;
}
function saveGame(){ if(!S) return false; try{ wx.setStorageSync(E.SAVE_KEY, E.serialize(S)); return true; }catch(e){ return false; } }

/* ================= view-model ================= */
function vmRes(S){
  var r = E.rates(S);
  return { ruler: S.ruler.name, nation: myNation(), lv: E.rulerLevel(S), rep: fmt(S.ruler.rep), troops: fmt(E.troopTotal(S)),
    food: fmt(S.res.food), copper: fmt(S.res.copper), gold: fmt(S.gold),
    foodInc: '+' + E.fmtRate(r.food), copperInc: '+' + E.fmtRate(r.copper), goldInc: r.gold > 0 ? ('+' + E.fmtRate(r.gold) + '/秒') : '', captiveN: (S.captives || []).length };
}
function vmStart(){
  return { name: startName, nation: startNation, nations: E.PLAYABLE_NATIONS.map(function(n){
    var nf = E.NATIONS[n], cap = E.CITY_MAP[E.cityIdOf(n, 0)];
    return { name: n, full: nf.full, cap: cap.n, fam: famousOfNation(n).length, on: startNation === n, fh: FLAVOR[n] || '' };
  }) };
}
function vm_fief(){
  var now = Date.now(), fief = E.curFief(S), city = E.CITY_MAP[fief.city];
  var tabs = S.fiefs.map(function(f, i){ var c = E.CITY_MAP[f.city]; return { i: i, on: i === S.cur, label: c.n + (i === 0 ? '·主城' : '') }; });
  var slots = [];
  for(var i = 0; i < E.SLOTS; i++){
    var b = fief.slots[i], busy = fief.job && fief.job.slot === i;
    slots.push({ i: i, circ: CIRC[i], sel: S.sel === i, cls: busy ? 'busy' : (b ? ('b-' + E.BUILDINGS[b.type].cls) : 'empty'),
      name: busy ? E.BUILDINGS[fief.job.type].name : (b ? E.BUILDINGS[b.type].name : '空地'), lv: (b && !busy) ? ('Lv' + b.lv) : '',
      effect: busy ? '⟳ 施工中' : (b ? plotEffect(S, fief, b) : '点击建造') });
  }
  var sel = S.sel, sb = fief.slots[sel], op = {};
  if(fief.job && fief.job.slot === sel){
    op = { mode: 'job', head: '第 ' + (sel + 1) + ' 格 · 施工中', text: jobText(fief.job), pct: pctOf(fief.job.doneAt, fief.job.total, now), left: secTxt(fief.job.doneAt - now) };
  } else if(!sb){
    var c1 = E.buildCost(S, 1);
    op = { mode: 'empty', head: '第 ' + (sel + 1) + ' 格 · 空地', jobNote: fief.job ? ('施工中：' + jobText(fief.job) + '（余 ' + secTxt(fief.job.doneAt - now) + '）') : '',
      builds: E.BUILD_ORDER.map(function(t){ var r = E.canBuild(S, fief.city, sel, t); return { t: t, name: E.BUILDINGS[t].name, cost: costText(c1), can: r.ok }; }) };
  } else {
    var B2 = E.BUILDINGS[sb.type], up = E.canUpgrade(S, fief.city, sel), dm = E.canDemolish(S, fief.city, sel);
    op = { mode: 'built', head: '第 ' + (sel + 1) + ' 格 · ' + B2.name + ' Lv' + sb.lv + '（上限 Lv' + B2.max + '）', desc: B2.desc, effect: '当前：' + plotEffect(S, fief, sb),
      showUp: sb.lv < B2.max, up: { can: up.ok, cost: costText(E.buildCost(S, sb.lv + 1)), next: sb.lv + 1 }, showDm: dm.ok, dmRefund: dm.ok ? fmt(dm.refund.copper) : '',
      upReason: (up && !up.ok && up.code !== 'max') ? up.reason : '', jobNote: fief.job ? ('施工中：' + jobText(fief.job) + '（余 ' + secTxt(fief.job.doneAt - now) + '）') : '' };
  }
  var jobs = [];
  S.fiefs.forEach(function(f, idx){ if(f.job) jobs.push({ i: idx, text: cname(f.city) + ' 第' + (f.job.slot + 1) + '格 ' + jobText(f.job), pct: pctOf(f.job.doneAt, f.job.total, now), left: secTxt(f.job.doneAt - now) }); });
  return { tabs: tabs, cityLine: city.n + ' · ' + city.k + ' · 书院 + 四大兵营', slots: slots, op: op, jobs: jobs };
}
function vm_tech(){
  var now = Date.now(), sl = E.schoolLevel(S);
  var rows = E.TECH_ORDER.map(function(k){
    var t = E.TECHS[k], cur = S.techs[k] || 0, c = E.techCost(k, cur), cr = E.canResearch(S, k);
    return { k: k, name: t.name, kind: t.kind, eff: t.eff, cur: cur, maxed: cur >= t.max, costText: cur >= t.max ? '—' : (fmt(c.copper) + '铜 ' + fmt(c.food) + '粮'), can: cr.ok, reason: cr.ok ? '' : cr.reason };
  });
  // v5.1：科技即时升级，不再有研究中状态（旧档残留由引擎 deserialize/tick 立即结算）
  return { sl: sl, rows: rows, researching: null };
}
function vm_barrack(){
  // v5.5：四大兵营可用黄金强化本系兵种基础属性（每阶 攻/防/血 +10%，无上限，黄金指数消耗）
  var now = Date.now(), bs = E.barrackSummary(S);
  var barracks = E.ARM_ORDER.map(function(k){
    var lv = bs[k], tier = lv >= 10 ? 4 : (lv >= 7 ? 3 : (lv >= 4 ? 2 : (lv >= 1 ? 1 : 0)));
    var enh = E.barrackEnhOf(S, k), ce = E.canBarrackEnh(S, k), cost = E.barrackEnhCost(S, k);
    return { arm: k, name: E.BUILDINGS[k].name, lv: lv, tierText: tier ? ('1–' + tier + ' 阶') : '—', enh: enh,
      enhText: E.ARM_NAME[k] + ' 强化 ' + enh + ' 阶：本系攻/防/血 +' + Math.round(enh * E.BARRACK_ENH_STEP * 100) + '% · 统兵 +' + (2 * enh) + '%',
      enhCost: fmt(cost), canEnh: ce.ok, enhReason: ce.ok ? '' : ce.reason };
  });
  var tactics = E.ARM_ORDER.map(function(k){
    var lv = E.tacticOf(S, k), ct = E.tacticCost(S, k), cr = E.canRaiseTactic(S, k);
    return { arm: k, name: E.ARM_NAME[k], lv: lv, max: E.TACTIC_MAX, eff: '本系 攻/防/血 +' + Math.round(lv * E.TACTIC_STEP * 100) + '%',
      costText: fmt(ct.copper) + '铜 ' + ct.stone + '石', can: cr.ok, reason: cr.ok ? '' : cr.reason, maxed: lv >= E.TACTIC_MAX };
  });
  var sgCt = E.siegeCost(S), sgCan = E.canUpSiege(S), sgLv = E.siegeLvOf(S);
  var siege = { lv: sgLv, max: E.SIEGE_MAX, eff: '攻城削墙 ' + (sgLv * 5) + '%、守军 −' + (sgLv * 2) + '%',
    costText: fmt(sgCt.copper) + '铜 ' + sgCt.stone + '石', can: sgCan.ok, reason: sgCan.ok ? '' : sgCan.reason, maxed: sgLv >= E.SIEGE_MAX };
  var units = E.UNIT_ORDER.map(function(u){
    var U = E.UNITS[u], bk = E.UNIT_TYPE_BUILDING[U.type], bl = E.bestBarrack(S, u), req = E.TIER_REQ[U.tier], c = E.unitCost(S, u), ok = E.canRecruit(S, u, 100);
    return { u: u, type: U.type, tier: U.tier, pop: U.pop, cu: fmt(c.copper), fd: fmt(c.food), locked: bl < req,
      stats: '攻 ' + U.atk + ' ｜ 防 ' + U.def + ' ｜ 血 ' + U.hp + ' ｜ 蓄力 ' + U.spd + ' ｜ 移速 ' + U.mov, 
      unlock: bl < req ? ('需' + E.BUILDINGS[bk].name + ' Lv' + req) : (E.BUILDINGS[bk].name + ' Lv' + bl), can: ok.ok, reason: ok.reason || '' };
  });
  var q = S.recruitQ.map(function(x, i){
    var total = Math.max(1000, x.doneAt - (x.startAt || x.doneAt - 10000));
    var pct = Math.max(0, Math.min(100, Math.floor((now - (x.startAt || x.doneAt - total)) * 100 / total)));
    return { i: i, text: x.unit + ' ×' + fmt(x.count), pct: pct, left: secTxt(Math.max(0, x.doneAt - now)) + ' 后入伍' };
  });
  var army = E.armySummary(S).map(function(a){
    return { unit: a.unit, count: fmt(a.count), raw: a.count, wounded: fmt(a.wounded), marching: fmt(a.marching), pop: fmt(a.pop),
      canTreat: a.wounded > 0, treatCost: fmt(a.wounded * 10), treatOk: S.res.copper >= a.wounded * 10,
      canDis: a.count > 0, dis100: fmt(Math.min(100, a.count)) };
  });
  // v5.1：征兵即时入伍，队列恒为空（q 仅兼容旧档残留）；v5.5：无人口上限，顶栏改显「带甲」
  return { barracks: barracks, units: units, q: q, army: army, tactics: tactics, siege: siege, popText: '带甲 ' + fmt(E.troopTotal(S)) };
}
function vm_gen(){
  var now = Date.now();
  var govOf = {}; Object.keys(S.cityState || {}).forEach(function(cid){ var cs = S.cityState[cid]; if(cs && cs.gov) govOf[cs.gov] = cid; });   // v5.20 城主不上武将页
  var list = S.generals.filter(function(g){ return !govOf[g.id]; }).map(function(g){
    var h = E.canBreakthrough(S, g.id), bt = g.bt || 0;
    var rc = E.canRebirth(S, g.id), hit = E.squadOfGen(S, g.id), capG = E.genCapacity(S, g);
    // v5.6：带兵显示「实带 / 统兵上限」（实带按兵池实扣，不再拿目标值充数）
    var tkG = hit ? E.squadTakeOf(S, g.id) : null, setQ = E.equipSetOf(S, g);
    var teamTxt = hit ? (hit.army.name + ' · ' + hit.sq.unit + ' ' + fmt(Math.min(tkG ? tkG.take : 0, capG)) + '/' + fmt(capG)) : '未编入部队';
    var eqs = E.EQUIP_SLOTS.map(function(sl){
      var eid = g.equip ? g.equip[sl] : null, e = eid ? E.equipById(S, eid) : null;
      return { slot: sl, label: E.EQUIP_SLOT_NAME[sl], has: !!e, text: e ? E.equipLabel(e) : '—' };
    });
    // v5.7：三维 / 战力 / 经验一律走 fmt（大数显示：万/亿/兆/京…）
  return { id: g.id, famous: !!g.famous, name: clsName(g) + '·' + g.name, lv: g.lv, bt: bt, growth: g.growth, power: fmt(E.genPower(S, g)), equips: eqs,
      state: g.state === 'march' ? '出征中' : (E.genInFormation(S, g.id) ? '编队中' : '空闲'), stateCls: g.state === 'march' ? 'no' : (E.genInFormation(S, g.id) ? '' : 'ok'),
      wu: fmt(E.genWu(S, g)), zhi: fmt(E.genZhi(S, g)), tong: fmt(E.genTong(S, g)), capacity: fmt(capG), exp: fmt(g.exp), expNeed: fmt(E.genExpNeed(g.lv)), luck: g.btLuck || 0,
      canBt: h.ok, btReason: h.reason || '', btRate: Math.round(Math.min(1, 0.55 + (g.btLuck || 0) / 100) * 100), btCost: fmt(2000 * (bt + 1)),
      pojun: S.items.pojun || 0, bingshu: S.items.bingshu || 0, yishu: S.items.yishu || 0, jingyan: S.items.jingyan || 0, xisui: S.items.xisui || 0,
      med: (g.med || 0), medMax: E.MED_MAX || 55, medFull: (g.med || 0) >= (E.MED_MAX || 55), medPct: Math.min(E.MED_MAX || 55, (g.med || 0)),
      re: g.re || 0, reMult: E.rebirthMultText(g.re || 0), reCost: fmt(E.rebirthCost(S, g)), canRe: rc.ok, reReason: rc.ok ? '' : rc.reason,
      teamTxt: teamTxt,
      setTxt: setQ >= 2 ? ('套装 · ' + E.EQUIP_Q[setQ].name + ' 3/3（全军 攻/防/血 +' + setQ + '%）') : '',
      canDismiss: g.state !== 'march' };
  });
  var captives = (S.captives || []).map(function(c){
    var cr = E.canPersuade(S, c.id);
    return { id: c.id, name: clsName(c) + '·' + c.name, famous: !!c.famous, lv: c.lv || 1, growth: c.growth, wu: fmt(c.wu), zhi: fmt(c.zhi), tong: fmt(c.tong),
      from: c.from || '—', tame: c.tame || 0, rate: Math.round(E.captiveRate(S, c) * 100), cost: fmt(E.captiveCost(S, c)),
      can: cr.ok, reason: cr.ok ? '' : cr.reason };
  });
  var cd = Math.max(0, (S.tavern.cdUntil || 0) - now);
  var tav = S.tavern.list.map(function(g, i){
    var cr = E.canRecruitGen(S, i);
    return { i: i, name: g.name, grade: g.growth >= 85 ? '上将' : (g.growth >= 76 ? '良才' : ''), cls: clsName(g), growth: g.growth, wu: fmt(g.wu), zhi: fmt(g.zhi), tong: fmt(g.tong),
      cap1: fmt(Math.max(50, g.tong * 3 - 30)), price: fmt(g.price), can: cr.ok, reason: cr.reason || '' };
  });
  var pending = (S.famousPending || []).map(function(p){
    var f = E.FAMOUS[p.name] || {}, cf = E.canClaimFamous(S, p.name);
    return { name: p.name, city: cname(p.city), growth: f.growth || '?', wu: f.wu || '?', zhi: f.zhi || '?', tong: f.tong || '?', can: cf.ok, reason: cf.reason || '' };
  });
  var ling = [
    { key: 'xianling', n: S.items.xianling || 0, label: '求贤令×' + (S.items.xianling || 0) + '（保底≥76）' },
    { key: 'gaoxian', n: S.items.gaoxian || 0, label: '高级求贤令×' + (S.items.gaoxian || 0) + '（保底≥85）' },
    { key: 'huangbang', n: S.items.huangbang || 0, label: '招皇榜×' + (S.items.huangbang || 0) + '（保底≥92）' }
  ];
  return { cap: isFinite(E.genCap(S)) ? E.genCap(S) : '无上限', captives: captives, list: list, pending: pending, govN: Object.keys(govOf).length, govText: Object.keys(govOf).length ? ('城主 ' + Object.keys(govOf).length + ' 人在外任职（【地图】→ 己方城池可撤任）') : '',
    tavern: { canRefresh: cd <= 0, cdText: cd > 0 ? ('冷却 ' + secTxt(cd)) : '', list: tav, ling: ling,
      canDaily: E.canDailyFree(S, now).ok, dailyLeft: E.canDailyFree(S, now).ok ? 1 : 0 } };
}
function vm_bag(){
  var eqs = S.equips || [];
  var sel = S.bagSel ? E.equipById(S, S.bagSel) : null;
  var pick = null;
  if(sel){
    var selSlots = E.gemSlotsOf(sel), selGems = (sel.gems || []);
    var govIdsB = {}; Object.keys(S.cityState || {}).forEach(function(cid){ var csb = S.cityState[cid]; if(csb && csb.gov) govIdsB[csb.gov] = 1; });
    pick = { eid: sel.id, label: E.equipLabel(sel), slotName: E.EQUIP_SLOT_NAME[sel.slot],
      gemSlots: selSlots, gemUsed: selGems.length, gemFull: selGems.length >= selSlots,
      onGems: selGems.map(function(k, i){ return { i: i, name: E.gemName(k) }; }),
      gemOpts: E.gemList(S).map(function(g){ return { k: g.k, name: g.name + ' Lv' + g.lv + '（×' + g.n + ' · ' + g.attr + ' +' + g.step + '%）' }; }),
      gens: S.generals.filter(function(g){ return !govIdsB[g.id]; }).map(function(g){
      var cur = g.equip ? g.equip[sel.slot] : null, ce = cur ? E.equipById(S, cur) : null;
      return { id: g.id, name: (g.famous ? '★ ' : '') + clsName(g) + '·' + g.name + ' Lv' + g.lv,
        cur: ce ? ('该部位已穿 ' + E.equipLabel(ce) + '（替换后旧装回背包）') : '该部位空', can: g.state !== 'march', reason: g.state === 'march' ? '出征中' : '' };
    }) };
  }
  var equips = eqs.map(function(e){
    var st = E.equipStats(e), owner = e.owner ? E.genById(S, e.owner) : null;
    var ce = E.canEnhance(S, e.id), ca = E.canAmplify(S, e.id), c = E.enhCost(S, e), ac = E.ampCost(S, e);
    var dv = E.deconstructValue(e) || {stone_enh:0, stone_amp:0, copper:0};
    var gslot = E.gemSlotsOf(e);
    return { id: e.id, q: e.q, qname: E.EQUIP_Q[e.q || 1].name, name: e.name, lv: e.lv || 1, slot: e.slot, slotName: E.EQUIP_SLOT_NAME[e.slot], label: E.equipLabel(e), hp: fmt(st.hp || 0),
      gemSlots: gslot, gemUsed: (e.gems || []).length, gemText: E.equipGemText(e), setHint: E.equipSetOf(S, E.genById(S, e.owner)) >= 2 ? '套装 3/3' : '',
      wu: fmt(st.wu), zhi: fmt(st.zhi), tong: fmt(st.tong), enh: e.enh || 0, amp: e.amp || 0,
      affix: E.equipAffixText(e),
      ownerName: owner ? (clsName(owner) + '·' + owner.name) : '', equipped: !!owner,
      canEnh: ce.ok, enhReason: ce.ok ? '' : ce.reason, enhStone: c.stone, enhCopper: fmt(c.copper),
      enhBtn: '强化 +' + ((e.enh || 0) + 1),
      canAmp: ca.ok, ampReason: ca.ok ? '' : ca.reason, ampStone: ac.stone, ampCopper: fmt(ac.copper), ampReq: E.ampReqEnh(e),
      ampBtn: '增幅 ' + ((e.amp || 0) + 1) + ' 重',
      canDrop: !owner, canDecon: !owner, deconBtn: '分解（石' + dv.stone_enh + (dv.stone_amp ? '·增' + dv.stone_amp : '') + '·铜' + fmt(dv.copper) + '）',
      canCombine: false, combineBtn: '', combineSlot: e.slot, combineQ: e.q || 1, picking: S.bagSel === e.id };
  });
  // v5.9：同部位同品质未穿戴装备 ≥3 件 → 组里等级最低的那件显示「合成」按钮
  (function(){
    var grp = {};
    equips.forEach(function(x){ if(!x.equipped){ var k = x.slot + '_' + x.q; (grp[k] = grp[k] || []).push(x); } });
    Object.keys(grp).forEach(function(k){
      if(grp[k].length < 3) return;
      if((grp[k][0].q || 1) >= 6) return;   // v5.34：红色已是最高品质，不再显示合成（E.EQUIP_Q[7] 不存在，之前会崩）
      var arr = grp[k].slice().sort(function(a, b){ return a.lv - b.lv; });
      arr[0].canCombine = true;
      arr[0].combineBtn = '合成 3→1（' + E.EQUIP_Q[arr[0].q + 1].name + '）';
    });
  })();
  var items = [];
  E.ITEM_ORDER.forEach(function(k){
    var it = E.ITEMS[k]; if(it.kind === 'buff') return;
    var n = S.items[k] || 0; if(n < 1) return;
    var usable = k === 'xianling' || k === 'gaoxian' || k === 'huangbang' || k === 'guoyun' || k === 'mingjiang' || it.kind === 'chest';
    var hint = it.kind === 'chest' ? '点【打开】' : (it.kind === 'mat' ? '在装备栏用于强化/增幅' : '在【武将】页对武将使用');
    items.push({ k: k, name: it.name, n: n, desc: it.desc, use: usable, hint: hint, chest: it.kind === 'chest', mat: it.kind === 'mat' });
  });
  var gems = E.gemList(S).map(function(g){
    return { k: g.k, name: g.name, lv: g.lv, attr: g.attr, n: g.n, step: g.step, canCombine: g.canCombine,
      btn: g.canCombine ? ('合成 3→1（' + g.nextName + '）') : '' };
  });
  return { equips: equips, eqCount: equips.length, equippedCount: equips.filter(function(e){ return e.equipped; }).length,
    pick: pick, items: items, gems: gems, gemCount: gems.length, gemTotal: gems.reduce(function(a, b){ return a + b.n; }, 0), setN: E.equipSetBonus(S).n,
    stoneEnh: S.items.stone_enh || 0, stoneAmp: S.items.stone_amp || 0, copper: fmt(S.res.copper),
    ampMax: E.AMP_MAX };
}
function vm_shop(){
  var items = E.shopOrder().map(function(k){
    var it = E.ITEMS[k], cb = E.canBuy(S, k), cur = it.kind === 'buff' ? (S.buffs[it.buffKey] || 0) : 0, own = S.items[k] || 0;
    return { k: k, name: it.name, price: it.price, desc: it.desc, extra: it.kind === 'buff' ? ('已叠 ' + cur) : (own > 0 ? ('已有 ' + own) : ''), can: cb.ok, reason: cb.ok ? '' : cb.reason };
  });
  var inv = [];
  E.ITEM_ORDER.forEach(function(k){
    var it = E.ITEMS[k]; if(it.kind === 'buff') return;
    var n = S.items[k] || 0; if(n < 1) return;
    inv.push({ k: k, name: it.name, n: n, desc: it.desc,
      use: (k === 'xianling' || k === 'gaoxian' || k === 'huangbang'), hint: (k === 'pojun') ? '武将页突破用' : '武将页使用' });
  });
  return { gold: fmt(S.gold), items: items, inv: inv,
    buffText: '当前增益：演武令 ' + (S.buffs.yanwu || 0) + ' 重（统兵 +' + (5 * (S.buffs.yanwu || 0)) + '%）｜ 强兵令 ' + (S.buffs.qiangbing || 0) + ' 重（攻防 +' + (4 * (S.buffs.qiangbing || 0)) + '%）' };
}
function vm_map(){
  var mn = S.mapNation || myNation();
  var achL = E.achList(S), vp = E.victoryProgress(S);
  var empire = { progress: '称帝进度 ' + vp.got + '/' + vp.total + (vp.missing.length ? ('（未攻下：' + vp.missing.join('、') + '）') : '（已一统！）'), won: !!(S.emperor && S.emperor.won), cycle: S.cycle || 1, canCycle: E.canNewCycle(S) };
  var ach = { list: achL, doneN: achL.filter(function(a){ return a.done; }).length, total: achL.length };
  var codex = { famous: E.codexFamousN(S), famousTotal: E.FAMOUS_ORDER.length, bonus: Math.round(E.codexBonus(S) * 100), equip: E.codexEquipN(S), equipTotal: 6,
    txt: '图鉴：名将 ' + E.codexFamousN(S) + '/' + E.FAMOUS_ORDER.length + '（每 10 名全军 攻/防/血 +1%，现 +' + Math.round(E.codexBonus(S) * 100) + '%）｜ 装备品质 ' + E.codexEquipN(S) + '/6' };
  var ttL = E.titleList(S);
  var titles = { list: ttL, done: ttL.filter(function(x){ return x.done; }).length, total: ttL.length, bonus: (function(){ var b = E.titleBonus(S), parts = []; if(b.atk) parts.push('攻/防/血 +' + Math.round(b.atk * 100) + '%'); if(b.tax) parts.push('铜粮战利品 +' + Math.round(b.tax * 100) + '%'); return parts.join('、') || '暂无'; })() };
  var qsP = E.dailyQuests(S, Date.now());
  var questPanel = { day: qsP.day, list: qsP.list.map(function(q, i){ var cc = E.canClaimQuest(S, i, Date.now()); return { i: i, name: q.name, text: q.cur + '/' + q.need + q.unit, gold: q.gold, copper: fmt(q.copper), food: fmt(q.food), done: !!q.done, claimed: !!q.claimed, can: cc.ok }; }), doneN: qsP.list.filter(function(q){ return q.done; }).length, claimedN: qsP.list.filter(function(q){ return q.claimed; }).length, total: qsP.list.length, bigClaimed: !!qsP.bigClaimed, streak: qsP.streak || 0, bigCan: E.canClaimBigQuest(S, Date.now()).ok, bigReason: E.canClaimBigQuest(S, Date.now()).reason || '', mingjiang: S.items.mingjiang || 0 };
  var natList = E.NAT_POLICIES.map(function(po){
    var lv = E.natOf(S, po.id), cu = E.canUpNat(S, po.id);
    return { id: po.id, name: po.name, desc: po.desc, lv: lv, max: E.NAT_MAX, can: cu.ok, reason: cu.ok ? '' : cu.reason, maxed: lv >= E.NAT_MAX };
  });
  var natPanel = { pts: E.natPtsOf(S), list: natList, hint: '攻破一座城 +1 国运点（当前 ' + E.natPtsOf(S) + ' 点）；每级国策消耗 1 点，各项上限 ' + E.NAT_MAX + ' 级。' };
  var change = { cost: E.CHANGE_NATION_GOLD, gold: fmt(S.gold), busy: (S.expeditions || []).length > 0 || (S.battleQueue || []).length > 0,
    opts: E.PLAYABLE_NATIONS.filter(function(n){ return n !== myNation(); }).map(function(n){ var cr = E.canChangeNation(S, n); return { n: n, can: cr.ok, reason: cr.ok ? '' : cr.reason }; }) };
  var chips = E.PLAYABLE_NATIONS.concat(['黄巾']).map(function(n){
    return { key: n, label: E.NATIONS[n].name + (n === myNation() ? '·我' : '') + ' ' + E.citiesOfNation(n).length, on: mn === n, mine: n === myNation() };
  });
  chips.push({ key: '__res', label: '资源点 ' + S.resources.length, on: mn === '__res', mine: false });
  var head = '我军：' + E.NATIONS[myNation()].name + '（' + S.ruler.name + '）｜ 名将 ' + Object.keys(S.famousTaken || {}).length + '/' + E.FAMOUS_ORDER.length;
  if(mn === '__res'){
    var nowR = Date.now();
    var mineRes = S.resources.filter(function(p){ return p.owner === '我'; });
    var pr0 = E.resPointRates(S);
    var pg0 = pager(S.mapPage, S.resources.length);
    var rlist = S.resources.slice(pg0.pg * PAGE_SIZE, pg0.pg * PAGE_SIZE + PAGE_SIZE).map(function(p){
      var ty = E.RES_TYPES[p.type], mine = p.owner === '我';
      var left = Math.max(0, Math.ceil(((p.expireAt || 0) - nowR) / 60000));
      var total = E.resYield(p.type, p.lv), remain = p.remain === undefined ? 0 : Math.floor(p.remain), per = total / 3600;
      return { id: p.id, text: cname(p.city) + ' 郊 · ' + ty.name + ' Lv' + p.lv, owned: mine,
        rate: mine ? ('已采 ' + fmt(total - remain) + '/' + fmt(total) + ty.ch + '（' + (Math.round(per * 1000) / 1000) + '/秒，约 ' + left + ' 分到期）') : ('占后 1 小时共 ' + fmt(total) + ty.ch + '（≈' + fmt(per) + '/秒），采尽即枯竭') };
    });
    return { mn: mn, chips: chips, head: head, mode: 'res', change: change, empire: empire, ach: ach, codex: codex, nat: natPanel, titles: titles, quests: questPanel, res: { hint: '已占 ' + mineRes.length + '/' + E.RES_N + ' · ' + resGainText(pr0), pager: pg0, list: rlist } };
  }
  var nat = mn, list = E.citiesOfNation(nat);
  var mineCnt = 0; list.forEach(function(ct){ if(E.isMine(S, ct.c)) mineCnt++; });
  var pg = pager(S.mapPage, list.length);
  var rows = list.slice(pg.pg * PAGE_SIZE, pg.pg * PAGE_SIZE + PAGE_SIZE).map(function(ct){
    var st = S.cityState[ct.c], gt = 0; E.cityGarrison(ct).forEach(function(g){ gt += g.count; });
    var mine = E.isMine(S, ct.c), fief = mine ? E.fiefOf(S, ct.c) : null;
    var govG0 = mine ? E.govOf(S, ct.c) : null;
    return { c: ct.c, n: ct.n, meta: ct.k + ' · ' + ct.talent + ' ｜ 守军 ' + fmt(gt) + ' ｜ 墙 ' + fmt(st.wall) + (mine ? (' ｜ ' + (govG0 ? ('城主 ' + clsName(govG0) + '·' + govG0.name) : '无城主')) : ''), mine: mine, sel: S.mapSel === ct.c,
      govTxt: mine ? (govG0 ? ('城主 ' + clsName(govG0) + '·' + govG0.name) : '无城主') : '', hasGov: !!govG0,
      mg: (ct.mg && !mine && !E.famousNameTaken(S, ct.mg)) ? ct.mg : '', hasFief: !!fief, fiefLv: fief ? fief.city === S.home ? '主城' : '' : '' };
  });
  var sc = E.CITY_MAP[S.mapSel] || E.CITY_MAP[E.cityIdOf(nat, 0)], detail = null;
  if(sc){
    var css = S.cityState[sc.c], gar = E.cityGarrison(sc), gt2 = 0; gar.forEach(function(g){ gt2 += g.count; });
    var mineS = E.isMine(S, sc.c);
    var capHere = sc.mg ? (S.captives || []).filter(function(c){ return c.famous === sc.mg; })[0] : null;
    var mgText = sc.mg ? (mineS ? (sc.mg + '（客居本国，不可招）') : (capHere ? (sc.mg + '（在押·俘虏营，可劝降）') : (E.famousNameTaken(S, sc.mg) ? (sc.mg + '（已归降）') : ('★ ' + sc.mg + '（' + E.FAMOUS[sc.mg].nation + '名将 · 成长 ' + E.FAMOUS[sc.mg].growth + '）')))) : '无';
    var txI = mineS ? E.taxInfo(S, sc.c) : null;
    var govG = mineS ? E.govOf(S, sc.c) : null;
    detail = { c: sc.c, n: sc.n, title: sc.n + ' · ' + sc.k + ' · ' + E.NATIONS[sc.nation].name + (mineS ? '（我军）' : '') + ' ｜ 城墙 ' + fmt(css.wall) + '/' + fmt(css.wallMax),
      gar: '守军 ' + fmt(gt2) + '：' + gar.map(function(g){ return g.unit + '×' + fmt(g.count); }).join('、'), mg: mgText, mine: mineS,
      govText: mineS ? (govG ? ('城主：' + clsName(govG) + '·' + govG.name + '（成长 ' + govG.growth + ' · 征收 ×' + (1 + (govG.growth || 0) / 100).toFixed(2) + '）') : '城主：未设（征收 ×0.5）') : '',
      hasGov: !!govG,
      taxText: mineS && txI ? ('本次可征：铜 +' + fmt(txI.copper) + ' 粮 +' + fmt(txI.food) + ' ｜ ' + (txI.ready ? '可征收' : ('冷却 ' + Math.ceil(txI.left / 60000) + ' 分'))) : '',
      taxReady: !!(txI && txI.ready),
      dev: E.cityDevOf(S, sc.c), devMax: E.CITY_DEV_MAX,
      devText: mineS ? ('城建 Lv' + E.cityDevOf(S, sc.c) + '（基础税率 +' + Math.round(E.cityDevOf(S, sc.c) * E.CITY_DEV_STEP * 100) + '%）') : '',
      devCan: mineS && E.canDevCity(S, sc.c).ok, devReason: mineS ? (E.canDevCity(S, sc.c).reason || '') : '',
      devCostText: mineS ? ('铜 ' + fmt(E.cityDevCost(S, sc.c).copper) + ' · 粮 ' + fmt(E.cityDevCost(S, sc.c).food)) : '',
      govOpts: mineS ? S.generals.filter(function(g){ return g.state !== 'march' && !E.govCityOf(S, g.id); }).slice(0, 12).map(function(g){ return { id: g.id, name: clsName(g) + '·' + g.name + ' 成长' + g.growth }; }) : [],
      govUsedN: Object.keys(S.cityState || {}).filter(function(cid){ return S.cityState[cid] && S.cityState[cid].gov; }).length };
  }
  var nowTax = Date.now(), taxReadyN = 0, taxCopper = 0, taxFood = 0;
  Object.keys(S.cityState || {}).forEach(function(cid){ if(!E.isMine(S, cid)) return; var ti = E.taxInfo(S, cid, nowTax); if(ti && ti.ready){ taxReadyN++; taxCopper += ti.copper; taxFood += ti.food; } });
  var taxAll = { n: taxReadyN, copper: fmt(taxCopper), food: fmt(taxFood) };
  return { mn: mn, chips: chips, head: head, mode: 'city', change: change, empire: empire, ach: ach, codex: codex, nat: natPanel, titles: titles, quests: questPanel, taxAll: taxAll, city: { name: E.NATIONS[nat].name + ' · ' + list.length + ' 城（已据 ' + mineCnt + '）', pager: pg, list: rows, detail: detail } };
}
function vmExpBandit(){
  var lv = Math.max(1, S.banditLv || 1), cells = [];
  for(var i = 0; i < E.BANDIT_PAGE; i++){
    var c = E.banditAt(S, i) || { lv: lv, loot: 0 };
    cells.push({ i: i, lv: c.lv, loot: c.loot, name: E.banditLabel(i), sel: S.banditSel === i, cls: c.lv <= 3 ? 'lv1' : (c.lv <= 6 ? 'lv2' : (c.lv <= 9 ? 'lv3' : 'lv4')) });
  }
  var sq = E.banditSquads(lv), bt = 0; sq.forEach(function(q){ bt += q.count; });
  var gar = sq.map(function(q){ return q.unit + '×' + fmt(q.count); }).join('、');
  var sel = null, bsel = (S.banditSel === undefined || S.banditSel === null) ? -1 : S.banditSel;
  if(bsel >= 0 && bsel < cells.length && E.banditAt(S, bsel)){
    var bc = E.banditAt(S, bsel);
    sel = { idx: bsel, title: '黄巾营地 · ' + bc.lv + ' 级 @ ' + E.banditLabel(bsel), loot: !!bc.loot, gar: '守军 ' + fmt(bt) + '（' + E.banditUnitTier(bc.lv) + ' 阶兵）：' + gar, intel: targetIntel('bandit', bsel) };
  }
  return { cells: cells, lv: lv, canDown: lv > 1, tier: E.banditUnitTier(lv),
    lvText: '守军 ' + fmt(bt) + '（' + E.banditUnitTier(lv) + ' 阶兵）：' + gar,
    boss: { total: fmt(E.bossTotal()), text: '黄巾天公营（Boss）：守军 ' + fmt(E.bossTotal()) + '，守将 ×1.25；胜者保底 1 件橙/红装备 + 黄金 + 强化石/增幅石' },
    dropText: 'v5.19 掉落：每场按权重抽 ' + E.banditDropRolls(lv, false) + ' 次（◆携宝营地 +2 次）—— 装备（等级 = 黄巾等级）、宝石、强化石、增幅石、全部商城道具、黄金、铜钱都有机会，等级越高越容易出稀有货。', sel: sel };
}
function vmExpCity(){
  var atk = attackableNations(), cn = atk.indexOf(S.cityNation) >= 0 ? S.cityNation : '黄巾';
  var chips = atk.map(function(n){
    var all = E.citiesOfNation(n), mine = 0; all.forEach(function(ct){ if(E.isMine(S, ct.c)) mine++; });
    return { key: n, label: E.NATIONS[n].name + ' ' + (all.length - mine), on: cn === n };
  });
  var allC = E.citiesOfNation(cn), targets = allC.filter(function(ct){ return !E.isMine(S, ct.c); });
  var pg = pager(S.cityPage, targets.length);
  var list = targets.slice(pg.pg * PAGE_SIZE, pg.pg * PAGE_SIZE + PAGE_SIZE).map(function(ct){
    var st = S.cityState[ct.c], gt = 0; E.cityGarrison(ct).forEach(function(g){ gt += g.count; });
    return { c: ct.c, text: ct.n + '（' + ct.k + '·' + E.NATIONS[st.owner].name + '）｜ 守军 ' + fmt(gt) + ' ｜ 墙 ' + fmt(st.wall), mg: (ct.mg && !E.famousNameTaken(S, ct.mg)) ? ct.mg : '' };
  });
  return { chips: chips, name: E.NATIONS[cn].name + ' · 可攻 ' + targets.length + ' 城（已占 ' + (allC.length - targets.length) + '）', pager: pg, list: list };
}
function vmExpRes(){
  var mine = S.resources.filter(function(p){ return p.owner === '我'; });
  var owned = S.resources.filter(function(p){ return p.owner !== '我'; });
  var pr = E.resPointRates(S);
  var pg = pager(S.resPage, owned.length);
  var list = owned.slice(pg.pg * PAGE_SIZE, pg.pg * PAGE_SIZE + PAGE_SIZE).map(function(p){
    var gt = 0; E.resourceGarrison(p.lv).forEach(function(g){ gt += g.count; });
    var t = E.RES_TYPES[p.type];
    return { id: p.id, text: cname(p.city) + ' 郊 · ' + t.name + ' Lv' + p.lv + ' ｜ 流寇 ' + fmt(gt) + ' ｜ 占后 ' + t.ch + ' +' + fmt(E.resYield(p.type, p.lv)) + '/秒 × 1 小时' };
  });
  return { hint: '已占 ' + mine.length + '/' + E.RES_N + ' · ' + resGainText(pr) + ' · 各点独立计时 1 小时', name: '资源点 · 未占 ' + owned.length + ' 处', pager: pg, list: list };
}
function vmExpForm(){
  var exp = S.exp;
  if(exp.armyId){
    var a = E.armyById(S, exp.armyId);
    if(!a){ exp.armyId = null; return vmExpForm(); }
    // v5.6：编队行一律按「实带」说话 —— 实带 = armyTake 按兵池实扣（目标 ≠ 实带）；进度条、满编标记、缺口提示都以实带为准
    var tk = E.armyTake(S, a), squads = a.squads.map(function(sq, idx){
      var g = E.genById(S, sq.gid); if(!g) return null;
      var cap = E.genCapacity(S, g), t = tk[idx] || {cap: cap, want: 0, take: 0};
      var full = t.take >= cap, poolN = Math.max(0, Math.round(S.troops[sq.unit] || 0));
      return { idx: idx, gid: sq.gid, title: clsName(g) + '·' + g.name, lv: g.lv, bt: g.bt || 0, wu: fmt(E.genWu(S, g)), zhi: fmt(E.genZhi(S, g)), unit: sq.unit, mov: E.unitMoveSpeed(S, sq.unit).toFixed(1),
        count: fmt(sq.count), cap: fmt(cap), have: fmt(t.take), lack: fmt(Math.max(0, cap - t.take)), poolN: fmt(poolN), full: full,
        pct: Math.round(100 * Math.min(1, t.take / Math.max(1, cap))),
        tip: full ? '' : (t.want < cap ? ('目标未设满（现设 ' + fmt(t.want) + '）—— 点「满编」设满目标 ' + fmt(cap)) : ('兵池不足：目标 ' + fmt(t.want) + '，' + sq.unit + ' 只够带 ' + fmt(t.take) + '（兵池 ×' + fmt(poolN) + '）—— 去【兵营】补招')),
        state: g.state === 'march' ? '出征中' : '待命' };
    }).filter(Boolean);
    var free = S.generals.filter(function(g){ return !a.squads.some(function(sq){ return sq.gid === g.id; }) && !E.govCityOf(S, g.id); }).map(function(g){
      return { id: g.id, famous: !!g.famous, text: (g.famous ? '★ ' : '') + clsName(g) + '·' + g.name + ' Lv' + fmt(g.lv) + (g.bt ? (' 突' + g.bt) : '') + ' ｜ 武' + fmt(E.genWu(S, g)) + ' 智' + fmt(E.genZhi(S, g)) + ' 统' + fmt(E.genTong(S, g)) + ' ｜ 统兵 ' + fmt(E.genCapacity(S, g)) + (g.state === 'march' ? ' · 出征中' : '') };
    });
    return { mode: 'edit', target: targetTitle(exp.kind, exp.target), intel: targetIntel(exp.kind, exp.target), name: a.name, squads: squads, free: free, full: a.squads.length >= 5 };
  }
  var armies = (S.armies || []).map(function(a){
    var marching = false;
    // v5.6：队伍摘要按「实带」显示（兵池不够时如实写 实带/目标）
    var tkA = E.armyTake(S, a);
    var sum = a.squads.map(function(sq, idx){
      var g = E.genById(S, sq.gid); if(!g) return ''; if(g.state === 'march') marching = true;
      var t = tkA[idx] || {want: 0, take: 0};
      return clsName(g) + '·' + g.name + ' ' + sq.unit + '×' + fmt(t.take) + (t.take < t.want ? ('（目标 ' + fmt(t.want) + '）') : '');
    }).filter(Boolean).join(' ｜ ');
    var plan = E.armyPlan(S, a.id);
    var stateTxt = marching ? '出征中' : (plan.ok ? (plan.short && plan.short.length ? ('兵池缺：' + plan.short.join('、')) : '可满编出征') : plan.reason);
    return { id: a.id, name: a.name, summary: sum || '（空队，点编辑编入武将）', n: a.squads.length, can: !marching && plan.ok, stateTxt: stateTxt };
  });
  return { mode: 'pick', target: targetTitle(exp.kind, exp.target), intel: targetIntel(exp.kind, exp.target), armies: armies };
}
function vm_exp(){
  var now = Date.now();
  var marching = S.expeditions.map(function(exp){
    var who = (exp.squads || []).map(function(s){ var g = s.gid ? E.genById(S, s.gid) : null; return (g ? (clsName(g) + '·' + g.name + ' ') : '') + s.unit + '×' + fmt(s.count); }).join('、');
    return { id: exp.id, label: expLabel(exp), who: who, pct: pctOf(exp.arriveAt, Math.max(1, exp.arriveAt - exp.departAt), now), left: secTxt(exp.arriveAt - now) };
  });
  var lo = S.lastOutcome, outcome = lo ? { title: lo.title, win: lo.win, meta: '用时 ' + lo.tick + ' 时息', lines: (lo.settle || []) } : null;
  var endless = { best: S.endlessBest || 0, runs: S.endlessRuns || 0, armies: (S.armies || []).map(function(a){ var ok = E.endlessArmyOk(S, a.id); return { id: a.id, name: a.name, n: (a.squads || []).length, can: ok.ok, reason: ok.ok ? '' : ok.reason }; }) };
  var stuckN = E.stuckMarchCount(S);
  var pendingBattle = (S.battleQueue || []).length;
  var out = { pendingBattle: pendingBattle, marching: marching, form: S.exp ? vmExpForm() : null, sub: S.exp ? '' : (S.expTab || 'bandit'), outcome: outcome, endless: endless, stuck: stuckN, stuckText: stuckN ? ('有 ' + stuckN + ' 名武将卡在「出征中」状态（无法编队/换装）—— 点【修复出征状态】把他们放回空闲') : '', log: S.logs.map(function(l){ return { t: l.text, c: l.cls }; }).slice(-60) };
  if(!S.exp){
    if(out.sub === 'bandit') out.bandit = vmExpBandit();
    else if(out.sub === 'city') out.city = vmExpCity();
    else out.resource = vmExpRes();
  }
  return out;
}
var VM = { fief: vm_fief, tech: vm_tech, barrack: vm_barrack, gen: vm_gen, bag: vm_bag, shop: vm_shop, map: vm_map, exp: vm_exp };

function structKey(S){
  if(!S) return 'start';
  var bd = ''; for(var i = 0; i < S.bandits.length; i++) bd += S.bandits[i].lv + (S.bandits[i].loot ? '◆' : '') + ',';
  var rs = S.resources.map(function(p){ return p.id + p.owner + p.type + p.lv; }).join('');
  return [S.tab, S.expTab, S.cur, S.sel, S.mapPage, S.mapNation, S.cityPage, S.cityNation, S.resPage, S.banditSel, S.banditLv || 1,
    JSON.stringify(S.fiefs).length, S.recruitQ.length, S.research ? S.research.key : '-', JSON.stringify(S.techs).length, JSON.stringify(S.troops).length,
    bd, rs, S.expeditions.length, (S.battleQueue || []).length, S.lastOutcome ? (S.lastOutcome.title + S.lastOutcome.tick) : '-',
    S.exp ? (S.exp.kind + ':' + S.exp.target) : '-', JSON.stringify(S.formation), S.mapSel, S.logs.length, S.banditKills, JSON.stringify(S.equips || []), S.bagSel || '',
    JSON.stringify(S.generals).length, (S.tavern ? (S.tavern.list.map(function(g){ return g.id; }).join(',') + (S.tavern.cdUntil > Date.now() ? 'c' : '')) : ''),
    JSON.stringify(S.items), JSON.stringify(S.buffs), S.gold, S.ruler.rep, S.fiefs.length, S.generals.length, (S.famousPending || []).length, JSON.stringify(S.captives || []),
    S.player.nation, JSON.stringify(S.armies || []), JSON.stringify(S.barrackEnh || {}), S.exp ? (S.exp.armyId || '') : '-', S.troops['民兵'] + '/' + (S.troops['近卫兵'] || 0) + '/' + (S.troops['强弩兵'] || 0) + '/' + (S.troops['重步兵'] || 0)].join('|');
}

/* ================= 页面 ================= */
window.Page({
  data: {
    started: false, start: { name: '', nation: '汉', nations: [] }, res: {}, tab: 'fief',
    fief: null, tech: null, barrack: null, gen: null, shop: null, map: null, exp: null, battle: null, canvasH: 170
  },

  onLoad: function(){
    var info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
    canvasH = Math.round(Stage.G.H * ((info.windowWidth || 375) - 24) / Stage.G.W);
    this.setData({ canvasH: canvasH });
    var saved = loadSave();
    S = saved || null;
    if(saved){ E.tick(S, Date.now()); var rp0 = E.repairMarch(S); var og = E.applyOffline(S, Date.now()); if(og && og.ok) wx.showModal({ title: '离线收益', content: '离线 ' + og.mins + ' 分钟（上限 8 小时）：铜 +' + fmt(og.copper) + '、粮 +' + fmt(og.food), showCancel: false }); }
    this.refresh();
  },
  onShow: function(){
    var self = this;
    if(tickTimer) clearInterval(tickTimer);
    tickTimer = setInterval(function(){ self.onTick(); }, 250);
  },
  onHide: function(){ if(tickTimer){ clearInterval(tickTimer); tickTimer = null; } },
  onUnload: function(){ if(tickTimer) clearInterval(tickTimer); if(battle) this.stopBattleLoop(); },

  refresh: function(){
    if(!S){ startedSent = false; lastTab = 'fief'; this.setData({ started: false, tab: 'fief', start: vmStart() }); return; }
    var patch = { res: vmRes(S), helpOpen: helpOpen, cheatOpen: cheatOpen, battlePending: (S.battleQueue || []).length };
    if(!startedSent){ patch.started = true; startedSent = true; }
    if(S.tab !== lastTab){ patch.tab = S.tab; lastTab = S.tab; }   // v5.36：只在切换时重发 tab，网页端不再每 tick 把列表滚回顶部
    if(helpOpen){ patch.help = { list: HELP_LIST }; if(cheatOpen) patch.cheat = { list: (E.CHEAT_LIST || []) }; }   // v5.36：只在打开时才塞大数组，避免每 tick 重渲染导致网页版滚动被复位
    try{ patch[S.tab] = VM[S.tab](); }catch(err){
      console.error('[VM]' + S.tab + ' 渲染出错', err);
      patch[S.tab] = null;
      wx.showToast({ title: '界面出错：' + (err && err.message ? err.message : err), icon: 'none' });
    }
    this.setData(patch);
    lastKey = structKey(S);
  },
  onTick: function(){
    if(!S) return;
    var now = Date.now();
    if(battle){ E.tick(S, now); return; }        // 战斗中：只推进时间（让增援/其他部队抵达排队）
    E.tick(S, now);
    this.refresh();
    this.maybeOpenBattle();
    if(now - autosaveAt > 20000){ autosaveAt = now; saveGame(); }
  },

  /* ---------- 开局 ---------- */
  onNameInput: function(e){ startName = String(e.detail.value || '').slice(0, 8); },
  startGo: function(){
    S = E.newGame(Date.now(), { name: startName, nation: startNation });
    saveGame();
    this.refresh();
  },

  /* ---------- 点击分发 ---------- */
  onTap: function(e){
    var d = e.currentTarget.dataset || {}, act = d.act, v = d.v;
    if(!S){
      if(act === 'pickNation'){ startNation = v; this.setData({ start: vmStart() }); return; }
      return;
    }
    var now = Date.now(), r, self = this;
    switch(act){
      case 'tab': S.tab = v; S.exp = null; this.refresh(); break;
      case 'help': helpOpen = !helpOpen; this.refresh(); break;
      case 'cheat': cheatOpen = !cheatOpen; this.refresh(); break;
      case 'cheatadd': { var cr = E.cheatAdd(S, v); if(!cr.ok) wx.showToast({ title: cr.reason, icon: 'none' }); else wx.showToast({ title: '已加', icon: 'none' }); this.refresh(); break; }
      case 'save': saveGame(); wx.showToast({ title: '已存档', icon: 'none' }); break;
      case 'load': { var s = loadSave(); if(s){ S = s; E.tick(S, now); this.refresh(); wx.showToast({ title: '已读档', icon: 'none' }); } else wx.showToast({ title: '没有存档', icon: 'none' }); break; }
      case 'reset':
        wx.showModal({ title: '重开', content: '确定重开？当前进度将清空，重新选择名号与国家。', success: function(res){
          if(!res.confirm) return;
          try{ wx.removeStorageSync(E.SAVE_KEY); }catch(err){}
          S = null; startNation = '汉'; startName = ''; self.refresh();
        } });
        break;
      /* 封地 */
      case 'fiefbtn': S.cur = Number(v); S.sel = 0; this.refresh(); break;
      case 'slot': S.sel = Number(v); this.refresh(); break;
      case 'build': r = E.startBuild(S, E.curFief(S).city, S.sel, v, now); if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' }); this.refresh(); break;
      case 'up': r = E.startUpgrade(S, E.curFief(S).city, S.sel, now); if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' }); this.refresh(); break;
      case 'demolish': r = E.startDemolish(S, E.curFief(S).city, S.sel, now); if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' }); this.refresh(); break;
      /* 科技 / 兵营 */
      case 'research': r = E.startResearch(S, v, now); if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' }); else wx.showToast({ title: '研究完成 Lv' + r.lv, icon: 'none' }); this.refresh(); break;
      case 'recruit': r = E.startRecruit(S, v, 100, now); if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' }); else wx.showToast({ title: v + ' ×100 开始招募（' + r.secs + ' 秒后入伍）', icon: 'none' }); this.refresh(); break;
      case 'cancel': E.cancelRecruit(S, Number(v)); this.refresh(); break;
      case 'treat': r = E.treatWounded(S, v, 999999); if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' }); this.refresh(); break;
      /* 武将 */
      case 'claimfamous': r = E.claimFamous(S, v); if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' }); this.refresh(); break;
      case 'persuade': {
        var pcap = E.captiveById(S, v), pr = E.persuadeCaptive(S, v);
        if(!pr.ok) wx.showToast({ title: pr.reason, icon: 'none' });
        else if(pr.success) wx.showModal({ title: '劝降成功', content: (pcap && pcap.famous ? '名将 ' : '') + pr.name + ' 愿降，已编入我军！可在武将列表查看。', showCancel: false });
        else wx.showModal({ title: '劝降未成', content: pr.name + ' 不肯归顺（本次几率 ' + Math.round(pr.rate * 100) + '%），已押回营中；下次几率提升至 ' + Math.round(pr.nextRate * 100) + '%。', showCancel: false });
        this.refresh(); break;
      }
      case 'releasecap': {
        var rcap = E.captiveById(S, v), relId = v, relName = rcap ? (clsName(rcap) + '·' + rcap.name) : '';
        wx.showModal({ title: '释放俘虏', content: '确定将 ' + relName + ' 放归？' + (rcap && rcap.famous ? '名将放归后远走，需再攻其城方能再擒。' : '放走后不再回来。'), success: function(res){
          if(!res.confirm || !S) return;
          var rr = E.releaseCaptive(S, relId); if(!rr.ok) wx.showToast({ title: rr.reason, icon: 'none' });
          self.refresh();
        } });
        break;
      }
      case 'bt': r = E.breakthrough(S, v); if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' }); this.refresh(); break;
      case 'usekey': r = E.useItem(S, v, d.gid); if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' }); this.refresh(); break;
      case 'useitem': {
        var ukey = v, isChest = E.ITEMS[ukey] && E.ITEMS[ukey].kind === 'chest';
        r = E.useItem(S, ukey);
        if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' });
        else if(isChest) wx.showModal({ title: '开箱所得', content: r.msg || '……', showCancel: false });
        else if(r.msg) wx.showToast({ title: r.msg, icon: 'none' });
        this.refresh(); break;
      }
      /* 背包 / 装备 */
      case 'bagsel': S.bagSel = (S.bagSel === v) ? null : v; this.refresh(); break;
      case 'equipgo': {
        var eidQ = d.eid;
        r = E.equipItem(S, v, eidQ);
        if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' });
        else S.bagSel = null;
        this.refresh(); break;
      }
      case 'unequip': r = E.unequipItem(S, v); if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' }); this.refresh(); break;
      case 'dropequip': {
        var deq = E.equipById(S, v), deqLbl = deq ? E.equipLabel(deq) : '';
        wx.showModal({ title: '丢弃装备', content: '确定丢弃【' + deqLbl + '】？丢弃后不可找回。', success: function(res){
          if(!res.confirm || !S) return;
          var rdq = E.dropEquip(S, v); if(!rdq.ok) wx.showToast({ title: rdq.reason, icon: 'none' });
          self.refresh();
        } });
        break;
      }
      case 'deconall': { var dr = E.deconstructAll(S, 3); if(!dr.ok) wx.showToast({ title: dr.reason, icon: 'none' }); else wx.showModal({ title: '一键分解 ' + dr.n + ' 件（≤蓝）', content: '强化石 +' + dr.stone_enh + (dr.stone_amp ? ('、增幅石 +' + dr.stone_amp) : '') + '、铜 +' + fmt(dr.copper), showCancel: false }); this.refresh(); break; }
      case 'combineall': { var cr0 = E.combineAll(S); if(!cr0.ok) wx.showToast({ title: cr0.reason, icon: 'none' }); else wx.showToast({ title: '一键合成 ' + cr0.n + ' 次', icon: 'none' }); this.refresh(); break; }
      case 'deeq': {
        var dqe = E.equipById(S, v), dqLbl = dqe ? E.equipLabel(dqe) : '', dqV = dqe ? E.deconstructValue(dqe) : null;
        if(!dqe || !dqV) break;
        wx.showModal({ title: '分解装备', content: '分解【' + dqLbl + '】→ 强化石×' + dqV.stone_enh + (dqV.stone_amp ? (' 增幅石×' + dqV.stone_amp) : '') + ' 铜+' + fmt(dqV.copper) + '。确定？', success: function(res){
          if(!res.confirm || !S) return;
          var rdq2 = E.deconstructEquip(S, v); if(!rdq2.ok) wx.showToast({ title: rdq2.reason, icon: 'none' });
          self.refresh();
        } });
        break;
      }
      case 'tactic': r = E.raiseTactic(S, v); if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' }); else wx.showToast({ title: E.ARM_NAME[v] + '阵法 ' + r.lv + ' 级', icon: 'none' }); this.refresh(); break;
      case 'siege': r = E.upSiege(S); if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' }); else wx.showToast({ title: '投石车 Lv' + r.lv, icon: 'none' }); this.refresh(); break;
      case 'socket': r = E.socketGem(S, S.bagSel, v); if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' }); else wx.showToast({ title: '镶嵌成功：' + E.gemName(v), icon: 'none' }); this.refresh(); break;
      case 'unsocket': r = E.unsocketGem(S, S.bagSel, Number(v)); if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' }); else wx.showToast({ title: '已卸下 ' + E.gemName(r.gem), icon: 'none' }); this.refresh(); break;
      case 'combgem': r = E.combineGem(S, v); if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' }); else wx.showToast({ title: '合成成功：' + E.gemName(r.gem), icon: 'none' }); this.refresh(); break;
      case 'bigq': r = E.claimBigQuest(S); if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' }); else wx.showModal({ title: '每日大赏（连续 ' + r.streak + ' 天）', content: r.lines.join('、'), showCancel: false }); this.refresh(); break;
      case 'claimq': r = E.claimQuest(S, Number(v)); if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' }); else wx.showToast({ title: '委托奖励：金+' + r.gold + ' 铜+' + fmt(r.copper) + ' 粮+' + fmt(r.food), icon: 'none' }); this.refresh(); break;
      case 'nat': r = E.upNat(S, v); if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' }); else wx.showToast({ title: E.natPolicy(v).name + ' → ' + r.lv + ' 级', icon: 'none' }); this.refresh(); break;
      case 'devcity': { var dv = E.devCity(S, v); if(!dv.ok) wx.showToast({ title: dv.reason, icon: 'none' }); else wx.showToast({ title: '城建 → Lv' + dv.lv, icon: 'none' }); this.refresh(); break; }
      case 'taxall': { var tar = E.collectTaxAll(S, now); if(!tar.ok) wx.showToast({ title: tar.reason, icon: 'none' }); else wx.showModal({ title: '一键征收 ' + tar.n + ' 城', content: '铜 +' + fmt(tar.copper) + '、粮 +' + fmt(tar.food), showCancel: false }); this.refresh(); break; }
      case 'tax': { var tr = E.collectTax(S, v); if(!tr.ok) wx.showToast({ title: tr.reason, icon: 'none' }); else wx.showToast({ title: '征收：铜+' + fmt(tr.copper) + ' 粮+' + fmt(tr.food), icon: 'none' }); this.refresh(); break; }
      case 'gov': { var gr = E.appointGov(S, v, d.g); if(!gr.ok) wx.showToast({ title: gr.reason, icon: 'none' }); else wx.showToast({ title: '已委任城主', icon: 'none' }); this.refresh(); break; }
      case 'ungov': { var ur = E.unappointGov(S, v); if(!ur.ok) wx.showToast({ title: ur.reason, icon: 'none' }); this.refresh(); break; }
      case 'combine': {
        var csr = E.canCombineEquip(S, d.slot, Number(d.q));
        if(!csr.ok){ wx.showToast({ title: csr.reason, icon: 'none' }); break; }
        wx.showModal({ title: '装备合成', content: '消耗 3 件' + E.EQUIP_Q[csr.q].name + '·' + E.EQUIP_SLOT_NAME[csr.slot] + ' → 1 件' + E.EQUIP_Q[csr.nextQ].name + '·' + E.EQUIP_SLOT_NAME[csr.slot] + '（取最高等级 Lv' + csr.lv + '，强化/增幅归零）。确定？', success: function(res){
          if(!res.confirm || !S) return;
          var rcb = E.combineEquip(S, d.slot, Number(d.q)); if(!rcb.ok) wx.showToast({ title: rcb.reason, icon: 'none' });
          else wx.showToast({ title: '合成成功：' + E.equipLabel(rcb.equip), icon: 'none' });
          self.refresh();
        } });
        break;
      }
      case 'dropitem': {
        var dit = E.ITEMS[v], din = String(d.n) === 'all' ? -1 : 1, dicnt = din < 0 ? (S.items[v] || 0) : 1;
        if(!dit || (S.items[v] || 0) < 1) break;
        wx.showModal({ title: '丢弃物品', content: '确定丢弃 ' + dit.name + ' ×' + dicnt + '？丢弃后不可找回。', success: function(res){
          if(!res.confirm || !S) return;
          var rdi = E.dropItem(S, v, din); if(!rdi.ok) wx.showToast({ title: rdi.reason, icon: 'none' });
          self.refresh();
        } });
        break;
      }
      case 'enh': r = E.enhanceEquip(S, v); if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' }); else wx.showToast({ title: '强化成功 +' + r.enh, icon: 'none' }); this.refresh(); break;
      case 'amp': r = E.amplifyEquip(S, v); if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' }); else wx.showToast({ title: '增幅成功 ' + r.amp + ' 重', icon: 'none' }); this.refresh(); break;
      case 'tavhire': r = E.recruitGen(S, Number(v)); if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' }); this.refresh(); break;
      case 'tavrefresh': r = E.refreshTavern(S, now); if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' }); this.refresh(); break;
      case 'dailyfree': {
        r = E.dailyFreePull(S, now);
        if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' });
        else wx.showToast({ title: '每日试炼：免费求贤已用', icon: 'none' });
        this.refresh(); break;
      }
      /* 商城 */
      case 'buy': r = E.buyItem(S, v); if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' }); this.refresh(); break;
      /* 遣散 */
      case 'dismissgen':
        wx.showModal({ title: '遣散武将', content: '令该武将下野（解甲归田）？名将下野后会重回故城，日后可再讨。', success: function(res){
          if(!res.confirm || !S) return;
          var rd = E.dismissGen(S, v); if(!rd.ok) wx.showToast({ title: rd.reason, icon: 'none' });
          self.refresh();
        } });
        break;
      case 'dismissTroop':
        r = E.dismissTroops(S, v, String(d.amt) === 'all' ? -1 : 100);
        if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' });
        this.refresh(); break;
      /* 地图 */
      case 'mapnation': S.mapNation = v; S.mapPage = 0; S.resPage = 0; this.refresh(); break;
      case 'mapcity': S.mapSel = v; this.refresh(); break;
      case 'mappage': {
        var curM = S.mapNation || myNation();
        var totalM = (curM === '__res') ? S.resources.length : E.citiesOfNation(curM).length;
        var p = pager((S.mapPage || 0) + Number(v), totalM); S.mapPage = p.pg; this.refresh(); break;
      }
      case 'openfief': wx.showToast({ title: '已取消开封地：封地只在主城一处', icon: 'none' }); break;
      /* v5.5：兵营黄金强化 / 武将转生 / 背水一战 */
      case 'benh': r = E.barrackEnh(S, v); if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' }); else wx.showToast({ title: E.ARM_NAME[v] + '强化 ' + r.enh + ' 阶（+' + (r.enh * 10) + '%）', icon: 'none' }); this.refresh(); break;
      case 'rebirth': {
        var rbc = E.canRebirth(S, v), rbg = E.genById(S, v);
        if(!rbc.ok){ wx.showToast({ title: rbc.reason, icon: 'none' }); break; }
        wx.showModal({ title: '武将转生', content: '令 ' + clsName(rbg) + '·' + rbg.name + ' 第 ' + ((rbg.re || 0) + 1) + ' 次转生：等级重置为 Lv1（已练出的等级成长不丢），全部属性（天赋/等级/突破/兵书）动态 ' + E.rebirthMultText((rbg.re || 0) + 1) + '，耗 ' + fmt(rbc.cost) + ' 黄金？', success: function(res){
          if(!res.confirm || !S) return;
          var rr = E.rebirth(S, v); if(!rr.ok) wx.showToast({ title: rr.reason, icon: 'none' });
          self.refresh();
        } });
        break;
      }
      case 'changeprep':
        r = E.canChangeNation(S, v);
        if(!r.ok){ wx.showToast({ title: r.reason, icon: 'none' }); break; }
        wx.showModal({ title: '改换门庭', content: '投奔「' + v + '」国：率全部城池改旗易帜，花费 ' + E.CHANGE_NATION_GOLD + ' 黄金；之后可讨伐包括故国在内的其他国家。', success: function(res){
          if(!res.confirm || !S) return;
          var rc = E.changeNation(S, v); if(!rc.ok) wx.showToast({ title: rc.reason, icon: 'none' });
          self.refresh();
        } });
        break;
      case 'newcycle':
        if(!E.canNewCycle(S)){ wx.showToast({ title: '尚未称帝（先攻下 8 座都城）', icon: 'none' }); break; }
        wx.showModal({ title: '开新朝', content: '开启第 ' + ((S.cycle || 1) + 1) + ' 周目：天下城池重归各国，武将 / 装备 / 资源保留，重新逐鹿天下。确定？', success: function(res){
          if(!res.confirm || !S) return;
          var rn = E.startNewCycle(S); if(!rn.ok) wx.showToast({ title: rn.reason, icon: 'none' });
          self.refresh();
        } });
        break;
      case 'expsiege': S.tab = 'exp'; S.exp = { kind: 'siege', target: v }; S.formation = []; this.refresh(); break;
      case 'expres': S.tab = 'exp'; S.exp = { kind: 'resource', target: v }; S.formation = []; this.refresh(); break;
      /* 出征 */
      case 'exptab': S.expTab = v; this.refresh(); break;
      case 'tobattle': { this.maybeOpenBattle(); if(!battle) wx.showToast({ title: '没有待打的战斗', icon: 'none' }); this.refresh(); break; }
      case 'repair': { var rep2 = E.repairMarch(S); if(!rep2.ok) wx.showToast({ title: '没有卡住的武将', icon: 'none' }); else wx.showToast({ title: '已放出 ' + rep2.n + ' 名武将' + (rep2.dropped ? ('、清理 ' + rep2.dropped + ' 场异常战斗') : ''), icon: 'none' }); this.maybeOpenBattle(); this.refresh(); break; }
      case 'endless': { try{ var er = E.runEndless(S, v, now); if(!er.ok) wx.showToast({ title: er.reason, icon: 'none' }); else wx.showModal({ title: '七国之乱 · 第 ' + er.runs + ' 次出征', content: er.lines.join(' / '), showCancel: false }); }catch(err0){ console.error('[endless]', err0); wx.showModal({ title: '七国之乱出错', content: String(err0 && err0.message || err0), showCancel: false }); } this.refresh(); break; }
      case 'bandit': S.banditSel = Number(v); this.refresh(); break;
      case 'banditlv': r = E.banditLvStep(S, Number(v)); if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' }); this.refresh(); break;
      case 'cityfilter': S.cityNation = v; S.cityPage = 0; this.refresh(); break;
      case 'citypage': {
        var cn = attackableNations().indexOf(S.cityNation) >= 0 ? S.cityNation : '黄巾';
        var tg = E.citiesOfNation(cn).filter(function(ct){ return !E.isMine(S, ct.c); });
        S.cityPage = pager((S.cityPage || 0) + Number(v), tg.length).pg; this.refresh(); break;
      }
      case 'respage': {
        var owned = S.resources.filter(function(pp){ return pp.owner !== '我'; });
        S.resPage = pager((S.resPage || 0) + Number(v), owned.length).pg; this.refresh(); break;
      }
      case 'expbandit': S.exp = { kind: 'bandit', target: String(v) }; S.formation = []; this.refresh(); break;
      case 'expboss': S.exp = { kind: 'boss', target: '0' }; S.formation = []; this.refresh(); break;
      case 'armynew': {
        r = E.armyAdd(S, now);
        if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' });
        else if(S.exp) S.exp.armyId = r.id;
        this.refresh(); break;
      }
      case 'armyedit': if(S.exp){ S.exp.armyId = v; this.refresh(); } break;
      case 'armyback': if(S.exp){ S.exp.armyId = null; this.refresh(); } break;
      case 'armydel':
        r = E.armyDelete(S, v);
        if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' });
        if(S.exp && S.exp.armyId === v) S.exp.armyId = null;
        this.refresh(); break;
      case 'armygo': {
        if(!S.exp) break;
        r = E.startArmyExpedition(S, S.exp.kind, S.exp.target, v, now);
        if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' });
        else { S.exp = null; S.formation = []; E.tick(S, now); }
        this.refresh();
        this.maybeOpenBattle(); break;
      }
      case 'addgen': {
        if(!S.exp || !S.exp.armyId) break;
        r = E.armyAddGen(S, S.exp.armyId, v);
        if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' });
        this.refresh(); break;
      }
      case 'frm':
        if(S.exp && S.exp.armyId){ r = E.armyRemoveGen(S, S.exp.armyId, Number(v)); if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' }); }
        this.refresh(); break;
      case 'formclear':
        if(S.exp && S.exp.armyId){ var ax = E.armyById(S, S.exp.armyId); if(ax) ax.squads = []; }
        this.refresh(); break;
      case 'funit': {
        if(!S.exp || !S.exp.armyId) break;
        var fi = Number(v), dir = Number(d.dir), aa = E.armyById(S, S.exp.armyId), slot = aa && aa.squads[fi]; if(!slot) break;
        var cands = E.UNIT_ORDER.filter(function(u){ return E.bestBarrack(S, u) >= E.TIER_REQ[E.UNITS[u].tier]; });
        if(!cands.length) break;
        var at = cands.indexOf(slot.unit); if(at < 0) at = 0;
        var nx = cands[(at + (dir < 0 ? -1 : 1) + cands.length) % cands.length];
        E.armySetUnit(S, S.exp.armyId, fi, nx);
        this.refresh(); break;
      }
      case 'fnum':
        if(S.exp && S.exp.armyId){ E.armySetCount(S, S.exp.armyId, Number(v), d.amt); this.refresh(); }
        break;
      case 'armyrefill':
        if(S.exp && S.exp.armyId){ r = E.armyRefill(S, S.exp.armyId); if(!r.ok) wx.showToast({ title: r.reason, icon: 'none' }); this.refresh(); }
        break;
      case 'back': S.exp = null; S.formation = []; this.refresh(); break;
      case 'breinfopen':
        if(battle){ battle.reinfOpen = !battle.reinfOpen; this.setData({ 'battle.reinfOpen': battle.reinfOpen, 'battle.armies': this.battleReinfVm() }); }
        break;
      case 'breinf': {
        if(!battle || battle.V.done || !S.battleCtx) break;
        var bcx = S.battleCtx, nowR = Date.now();
        var rin = E.startArmyExpedition(S, bcx.kind, bcx.targetId, v, nowR);
        if(!rin.ok){ wx.showToast({ title: rin.reason, icon: 'none' }); break; }
        E.tick(S, nowR);
        this.tryReinforce();
        battle.reinfOpen = false;
        this.setData({ 'battle.reinfOpen': false, 'battle.armies': this.battleReinfVm() });
        break;
      }
      case 'bretreat':
        if(battle && !battle.V.done){
          wx.showModal({ title: '鸣金收兵', content: '撤退？残部带回封地，此战无战利品，伤兵入营；仍在路上的其他队伍抵达后会继续接战。', success: function(res){
            if(!res.confirm || !battle || battle.V.done) return;
            Stage.retreat(battle.V, { onSettle: function(B){ return E.settleBattle(S, B); } });
            self.finishBattleUi();
          } });
        }
        break;
      /* 战斗 */
      case 'bspd': if(battle){ Stage.cycleSpeed(battle.V); this.pushHud(); } break;
      case 'bskip': if(battle && !battle.V.done){ Stage.skip(battle.V, { onSettle: function(B){ return E.settleBattle(S, B); } }); this.finishBattleUi(); } break;
      case 'bclose': this.closeBattle(); break;
      default: break;
    }
  },

  /* ================= 战斗舞台 ================= */
  maybeOpenBattle: function(){
    if(battle || !S) return;
    if(!S.battleQueue || !S.battleQueue.length) return;
    var exp = S.battleQueue.shift();
    var B;
    try{ B = E.prepBattle(S, exp); }catch(e){ wx.showToast({ title: '开战异常', icon: 'none' }); return; }
    var title = (S.battleCtx && S.battleCtx.title) || '';
    var V = Stage.create(B);
    battle = { V: V, ctx: null, canvas: null, dpr: 2, scale: 1, timer: null, finished: false, logs: [], meta: { title: title }, id: S.expSeq };
    var self = this;
    this.setData({ battle: { title: title, atkText: '', defText: '', tickText: '', speedName: '中', logs: [], done: false, win: false, resultLines: [], canvasH: canvasH, reinfOpen: false, armies: this.battleReinfVm() } }, function(){
      self.bindCanvas();
    });
  },
  bindCanvas: function(){
    var self = this;
    if(!battle) return;
    wx.createSelectorQuery().in(this).select('#bcanvas').fields({ node: true, size: true }).exec(function(res){
      var r = res && res[0];
      if(!battle) return;
      if(r && r.node){
        var canvas = r.node, ctx = canvas.getContext('2d');
        var info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
        var dpr = info.pixelRatio || 2;
        var w = r.width || (info.windowWidth - 24), h = r.height || canvasH;
        canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
        battle.canvas = canvas; battle.ctx = ctx; battle.dpr = dpr; battle.scale = w / Stage.G.W;
      }
      self.startBattleLoop();
    });
  },
  startBattleLoop: function(){
    var self = this;
    if(!battle) return;
    if(battle.timer) clearInterval(battle.timer);
    this.pushHud();
    this.drawBattle();
    battle.timer = setInterval(function(){ self.battleStep(); }, 40);
  },
  drawBattle: function(){
    if(!battle) return;
    var ctx = battle.ctx;
    if(ctx){
      ctx.setTransform(battle.dpr * battle.scale, 0, 0, battle.dpr * battle.scale, 0, 0);
      Stage.draw(battle.V, ctx, Date.now());
    }
  },
  battleStep: function(){
    if(!battle) return;
    var V = battle.V, ts = Date.now();
    if(V.done){ this.finishBattleUi(); return; }
    var t0 = V.B.tick;
    Stage.frame(V, ts, { onSettle: function(B){ return E.settleBattle(S, B); } });
    if(!V.done) this.tryReinforce();
    this.drawBattle();
    if(V.B.tick !== t0 || V.done) this.pushHud();
  },
  battleReinfVm: function(){
    if(!S) return [];
    return (S.armies || []).map(function(a){
      var marching = false, sum = a.squads.map(function(sq){ var g = E.genById(S, sq.gid); if(!g) return ''; if(g.state === 'march') marching = true; return clsName(g) + '·' + g.name + ' ' + sq.unit + '×' + fmt(sq.count); }).filter(Boolean).join(' ｜ ');
      var plan = E.armyPlan(S, a.id);
      return { id: a.id, name: a.name, summary: sum || '（空队）', can: !marching && plan.ok, stateTxt: marching ? '出征中' : (plan.ok ? '可增援' : plan.reason) };
    });
  },
  tryReinforce: function(){
    if(!battle || !S.battleQueue || !S.battleQueue.length) return;
    var ctx = S.battleCtx || {};
    var nexp = S.battleQueue[0];
    if(!ctx.exp || String(nexp.kind) !== String(ctx.kind) || String(nexp.targetId) !== String(ctx.targetId)) return;   // 其它目标继续排队
    S.battleQueue.shift();
    var r = E.reinforceBattle(S, battle.V.B, nexp);
    if(!r.ok && r.reason) battle.logs.push({ t: '（增援未成：' + r.reason + '）', c: 'l-sys' });
  },
  pushHud: function(){
    if(!battle) return;
    var V = battle.V, h = Stage.hud(V);
    var nl = Stage.newLogs(V);
    if(nl.length){
      for(var i = 0; i < nl.length; i++) battle.logs.push({ t: nl[i].t, c: nl[i].c });
      if(battle.logs.length > 50) battle.logs = battle.logs.slice(-50);
    }
    this.setData({
      'battle.atkText': h.atkText, 'battle.defText': h.defText, 'battle.tickText': h.tickText, 'battle.speedName': h.speedName,
      'battle.logs': battle.logs, 'battle.done': V.done
    });
    if(V.done) this.finishBattleUi();
  },
  finishBattleUi: function(){
    if(!battle || battle.finished) return;
    battle.finished = true;
    if(battle.timer){ clearInterval(battle.timer); battle.timer = null; }
    var V = battle.V, out = V.outcome;
    var nl = Stage.newLogs(V);
    for(var i = 0; i < nl.length; i++) battle.logs.push({ t: nl[i].t, c: nl[i].c });
    var res = out ? out.settle : [];
    for(var j = 0; j < res.length; j++) battle.logs.push({ t: res[j], c: 'l-res' });
    if(battle.logs.length > 50) battle.logs = battle.logs.slice(-50);
    this.drawBattle();
    this.setData({ 'battle.logs': battle.logs, 'battle.done': true, 'battle.win': !!(out && out.win), 'battle.resultLines': res.slice(0, 3) });
  },
  stopBattleLoop: function(){ if(battle && battle.timer){ clearInterval(battle.timer); battle.timer = null; } },
  closeBattle: function(){
    if(!battle) return;
    this.stopBattleLoop();
    battle = null;
    this.setData({ battle: null });
    this.refresh();
    this.maybeOpenBattle();
  }
});

function availFor(S, idx, unit){
  var used = 0;
  (S.formation || []).forEach(function(f, i){ if(i !== idx && f.unit === unit) used += f.count; });
  return Math.max(0, (S.troops[unit] || 0) - used);
}