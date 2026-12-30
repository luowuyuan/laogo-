/* 自动生成：勿手改；请改 微信小程序/lib/dwsg-core.js 后运行 node 工程/sync.js */
/* 帝王三国 · 战斗内核（CommonJS 版，来自 工程/js/battle-core.js） */
(function(){
  'use strict';

  var ROWS = 3, COLS = 5, FULL = 100;
  var ENTRY_DEPTH = 9.5;   // 从本阵后方（距最前排 9.5 格 ≈ 跑道尽头）入场
  var MOVE_K = 5;          // 每时息移动 移速÷5 格（慢速行军）

  // 原版 16 兵种（hp 生命 / atk 攻击 / def 防御 / spd 攻速 / mov 移速 / pop 占人口）
  var UNITS = {
    '民兵':   {type:'步', tier:1, hp:100,  atk:8,   def:0,  spd:6,  mov:7,  pop:1},
    '轻步兵': {type:'步', tier:2, hp:450,  atk:20,  def:5,  spd:12, mov:7,  pop:1},
    '重步兵': {type:'步', tier:3, hp:850,  atk:45,  def:15, spd:10, mov:4,  pop:1},
    '近卫兵': {type:'步', tier:4, hp:1200, atk:40,  def:12, spd:10, mov:6,  pop:1},
    '弓兵':   {type:'弓', tier:1, hp:250,  atk:25,  def:0,  spd:7,  mov:7,  pop:1},
    '弩兵':   {type:'弓', tier:2, hp:300,  atk:30,  def:3,  spd:12, mov:6,  pop:1},
    '强弩兵': {type:'弓', tier:3, hp:500,  atk:60,  def:5,  spd:7,  mov:5,  pop:1},
    '弩骑兵': {type:'弓', tier:4, hp:750,  atk:50,  def:8,  spd:8,  mov:14, pop:1},
    '轻骑兵': {type:'骑', tier:1, hp:500,  atk:25,  def:3,  spd:8,  mov:22, pop:1},
    '重骑兵': {type:'骑', tier:2, hp:900,  atk:45,  def:10, spd:6,  mov:14, pop:1},
    '铁骑兵': {type:'骑', tier:3, hp:1300, atk:65,  def:15, spd:5,  mov:12, pop:1},
    '骁骑兵': {type:'骑', tier:4, hp:1100, atk:55,  def:12, spd:7,  mov:20, pop:1},
    '弩车':   {type:'车', tier:1, hp:200,  atk:120, def:0,  spd:5,  mov:3,  pop:3},
    '重弩车': {type:'车', tier:2, hp:350,  atk:200, def:0,  spd:4,  mov:2,  pop:3},
    '投石车': {type:'车', tier:3, hp:250,  atk:500, def:0,  spd:3,  mov:3,  pop:15},
    '冲城车': {type:'车', tier:4, hp:800,  atk:300, def:10, spd:6,  mov:2,  pop:8, siege:true}
  };

  var STRATEGY_NAME = {optimal:'最优', strong:'最强', wipe:'剿灭'};
  var STRATEGY_ORDER = ['optimal', 'strong', 'wipe'];
  var ROW_INDEX = {'步':0, '骑':0, '弓':1, '车':2};
  var CIRC = ['①', '②', '③', '④', '⑤'];

  // 兵种优先排：步/骑 → 第一排；弓 → 第二排；所有车（含冲城车）→ 第三排
  function prefRow(unitName){
    var u = UNITS[unitName];
    if(!u) throw new Error('未知兵种: ' + unitName);
    return ROW_INDEX[u.type];
  }

  // 相克：返回攻击方倍率与防守方防御倍率
  function counter(attName, defName){
    var at = UNITS[attName].type, dt = UNITS[defName].type;
    if(at === '车' || dt === '车') return {atk:1, def:1};   // 战车特殊：不参与相克
    var beats = {'骑':'步', '步':'弓', '弓':'骑'};
    if(beats[at] === dt) return {atk:1.5, def:1};           // 克制对方：攻 +50%
    if(beats[dt] === at){                                   // 被对方克制：攻 −50%
      return {atk:0.5, def: dt === '步' ? 1.5 : 1};         // 步兵遇弓：防御再 +50%
    }
    return {atk:1, def:1};
  }

  function mulberry32(a){
    return function(){
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  // 将领职业加成
  function classBonus(sq){
    var u = UNITS[sq.unit], cls = sq.gen.cls, b = {atk:0, def:0, hp:0};
    if(cls === '步' && u.type === '步'){ b.def += 0.20; b.hp += 0.15; }
    else if(cls === '弓' && u.type === '弓'){ b.atk += 0.30; }
    else if(cls === '骑' && u.type === '骑'){ b.atk += 0.15; b.def += 0.15; }
    else if(cls === '勇'){ b.hp += 0.35; }
    return b;
  }

  // 单兵三围（含科技、职业、城墙）
  function squadStats(sq, side){
    var u = UNITS[sq.unit], g = sq.gen, t = side.tech || {}, b = classBonus(sq);
    var ta = t.atk || 0, td = t.def || 0, th = t.hp || 0;
    var arm = (t.arm && t.arm[u.type]) || 0;     // v5.5：兵营黄金强化（该系兵种 攻/防/血 同加）
    ta += arm; td += arm; th += arm;
    if(u.type === '弓') ta += t.arc || 0;
    if(u.type === '骑'){ ta += t.cav || 0; td += t.cav || 0; }
    if(u.type === '步') td += t.inf || 0;
    var wall = side.isCity ? Math.min(side.wallMaxBonus || 0, (side.wall || 0) / 20000 * 0.01) : 0;
    return {
      atk: (g.wu * 0.05 + u.atk) * (1 + ta + b.atk),
      defBase: (g.zhi * 0.05 + u.def) * (1 + td + b.def),
      hp: (u.hp + (g.tong || 0) * 0.5) * (1 + th + b.hp),   // v5.37：统率影响士兵生命（每 1 统 +0.5 血，跟着装备/转生/突破一起长）
      wall: wall
    };
  }

  // 攻速（蓄力速度）
  function speedOf(sq, side){
    var u = UNITS[sq.unit], t = side.tech || {};
    return u.spd * (u.type === '车' ? (1 + (t.chariot || 0)) : 1);
  }
  // 移速（入场推进速度）
  function moveOf(sq, side){
    var u = UNITS[sq.unit], t = side.tech || {};
    return u.mov * (1 + (t.march || 0));
  }
  // 预计入坑时息数
  function etaTicks(unitName, row){
    var u = UNITS[unitName];
    return Math.max(1, Math.ceil((ENTRY_DEPTH - row) / (u.mov / MOVE_K) - 1e-9));
  }

  // 伤害计算（确定性）
  function dmgCalc(sq, side, target, foeSide){
    var a = squadStats(sq, side), t = squadStats(target, foeSide), c = counter(sq.unit, target.unit);
    var atkEff = a.atk * c.atk;
    var defEff = t.defBase * (1 + (c.def - 1) + t.wall);
    var kills = 0, breach = false;
    if(atkEff > defEff){
      breach = true;
      kills = Math.floor((atkEff - defEff) * sq.count / t.hp);
    } else {
      var ratio = defEff > 0 ? atkEff / defEff : 0;
      kills = Math.max(0, Math.min(5, Math.floor(ratio * 3)));
    }
    return {atk:a.atk, cAtk:c.atk, def:defEff, hp:t.hp, kills:kills, breach:breach, ratio: defEff > 0 ? atkEff / defEff : 0};
  }

  // 可达目标：同一路（col）前方没有「已入坑、活着」的敌方部队掩挡；入场途中的部队不可被攻击
  function reachableTargets(foe){
    var out = [];
    for(var i = 0; i < foe.squads.length; i++){
      var t = foe.squads[i];
      if(t.count <= 0 || t.row < 0 || t.marching) continue;
      var shielded = false;
      for(var r = 0; r < t.row; r++){
        var occ = foe.occ[r][t.col];
        if(occ && !occ.marching){ shielded = true; break; }
      }
      if(!shielded) out.push(t);
    }
    return out;
  }

  function pickTarget(sq, side, targets, foe){
    var best = null, bestV = -Infinity;
    for(var i = 0; i < targets.length; i++){
      var t = targets[i];
      var d = dmgCalc(sq, side, t, foe);
      var v;
      if(sq.strategy === 'strong'){
        v = squadStats(t, foe).atk * 1000 + d.kills;
      } else if(sq.strategy === 'wipe'){
        v = d.kills / Math.max(1, t.count) * 10000 + d.kills;
      } else {
        v = d.kills;
      }
      if(v > bestV){ bestV = v; best = t; }
    }
    return best;
  }

  function makeSide(spec, key){
    var side = {
      key: key, name: spec.name, tech: spec.tech || {}, isCity: !!spec.isCity,
      wall: spec.wall || 0, wallMaxBonus: spec.wallMaxBonus || 0,
      squads: [], occ: [], kills: 0, startTotal: 0, slotFreed: false
    };
    for(var r = 0; r < ROWS; r++){ side.occ.push([null, null, null, null, null]); }
    (spec.squads || []).forEach(function(s, i){
      var g = s.gen || {};
      side.squads.push({
        id: key + '-' + i, unit: s.unit, count: s.count, start: s.count, sideKey: key,
        gen: {name: g.name || ('将' + (i + 1)), cls: g.cls || '勇', wu: g.wu || 60, zhi: g.zhi || 60, lv: g.lv || 1, growth: g.growth || 0},
        strategy: s.strategy || 'optimal',
        row: -1, col: -1, pos: 0, marching: false, charge: 0, dead: false, kills: 0, idleLogged: false
      });
      side.startTotal += s.count;
    });
    return side;
  }

  function findSlot(side, pref){
    for(var r = pref; r < ROWS; r++){
      for(var c = 0; c < COLS; c++){
        if(!side.occ[r][c]) return {r:r, c:c};
      }
    }
    return null;
  }

  // 占坑：先拿到格位（occ 占住），但人还在场外，要走完 ENTRY_DEPTH - row 格才入坑
  function place(side, sq, slot){
    sq.row = slot.r; sq.col = slot.c;
    sq.pos = ENTRY_DEPTH; sq.marching = true; sq.charge = 0;
    side.occ[slot.r][slot.c] = sq;
  }

  function freeSlot(side, sq){
    if(sq.row >= 0 && side.occ[sq.row][sq.col] === sq){ side.occ[sq.row][sq.col] = null; }
    sq.row = -1; sq.col = -1;
  }

  function createBattle(cfg){
    var seed = cfg.seed || 20261226;
    var B = {
      title: cfg.title || '遭遇战', seed: seed, tick: 0, done: false,
      phase: 'ready', winner: null, retreat: false, log: [], events: [],
      rng: mulberry32(seed),
      atk: makeSide(cfg.atk, 'atk'), def: makeSide(cfg.def, 'def'),
      reward: cfg.reward || null, captureRate: cfg.captureRate || 0.25
    };
    [B.atk, B.def].forEach(function(side){
      side.squads.forEach(function(sq, i){
        if(i >= 5){ return; }                            // 一次出征最多 5 将，第 6 队起场外待命
        var slot = findSlot(side, prefRow(sq.unit));
        if(slot){ place(side, sq, slot); }
      });
    });
    pushLog(B, '═══ ' + B.title + ' ═══', 'l-hd');
    pushLog(B, '攻方 ' + B.atk.squads.length + ' 将 ' + fmt(B.atk.startTotal) + ' 兵   vs   守方 ' + B.def.squads.length + ' 将 ' + fmt(B.def.startTotal) + ' 兵' + (B.def.isCity ? '（城墙 ' + fmt(B.def.wall) + '）' : ''), 'l-sys');
    pushLog(B, '入场路线（移速 ÷ ' + MOVE_K + ' 格/时息，进坑后才蓄力）：', 'l-sys');
    pushLog(B, '【攻方】', 'l-ent'); logDeploy(B, B.atk);
    pushLog(B, '【守方】', 'l-ent'); logDeploy(B, B.def);
    return B;
  }

  function logDeploy(B, side){
    side.squads.forEach(function(sq){
      if(sq.row >= 0){
        pushLog(B, '  第' + (sq.row + 1) + '排' + CIRC[sq.col] + ' ' + sq.unit + '×' + fmt(sq.count) + '（' + genTag(sq) + '·移速' + UNITS[sq.unit].mov + '·约' + etaTicks(sq.unit, sq.row) + '时息入坑）', 'l-ent');
      } else if(sq.count > 0){
        pushLog(B, '  场外待命：' + sq.unit + '×' + fmt(sq.count) + '（' + genTag(sq) + '）', 'l-reinf');
      }
    });
  }

  function pushLog(B, text, cls){ B.log.push({t:text, c:cls || 'l-hit'}); if(B.log.length > 1500) B.log.splice(0, 300); }
  function genTag(sq){ return (sq.gen.cls === '勇' ? '勇士' : sq.gen.cls + '将') + '·' + sq.gen.name; }
  // v5.7 大数显示（与引擎 fmt 同一套规则）：<1万 千分位；1万/亿/兆/京 … 大数；再往上 1.23e80；∞
  var BIG_UNITS = [[1e4,'万'],[1e8,'亿'],[1e12,'兆'],[1e16,'京'],[1e20,'垓'],[1e24,'秭'],[1e28,'穰'],[1e32,'沟'],[1e36,'涧'],[1e40,'正'],[1e44,'载'],[1e48,'极'],[1e52,'恒河沙'],[1e56,'阿僧祇'],[1e60,'那由他'],[1e64,'不可思议'],[1e68,'无量'],[1e72,'大数']];
  function fmtTrim(v){ return (Math.round(v * 100) / 100).toFixed(2).replace(/\.?0+$/, ''); }
  function fmt(n){
    n = Number(n);
    if(isNaN(n)) return '0';
    if(!isFinite(n)) return n < 0 ? '-∞' : '∞';
    var neg = n < 0; if(neg) n = -n;
    if(n < 1e4) return (neg ? '-' : '') + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    if(n >= 1e76) return (neg ? '-' : '') + n.toExponential(2).replace(/\.?0+e/, 'e').replace('e+', 'e');
    var idx = 0;
    for(var i = BIG_UNITS.length - 1; i >= 0; i--){ if(n >= BIG_UNITS[i][0]){ idx = i; break; } }
    var s = fmtTrim(n / BIG_UNITS[idx][0]);
    if(parseFloat(s) >= 10000 && idx < BIG_UNITS.length - 1){ idx++; s = fmtTrim(n / BIG_UNITS[idx][0]); }
    return (neg ? '-' : '') + s + BIG_UNITS[idx][1];
  }

  // 破墙
  function wallHit(B, sq, side, foe){
    var u = UNITS[sq.unit], tech = side.tech || {}, b = classBonus(sq);
    var bonus = 1 + (tech.atk || 0) + ((tech.arm && tech.arm[u.type]) || 0) + b.atk;
    var dmg = Math.floor(u.atk * sq.count * bonus * 0.10 + (sq.unit === '投石车' ? sq.count : 0));
    if(!isFinite(dmg) || dmg > foe.wall) dmg = foe.wall;      // v5.7：大数溢出保护（不再出现 ∞ 破墙）
    var before = foe.wall;
    foe.wall = Math.max(0, foe.wall - dmg);
    pushLog(B, '[t=' + B.tick + '] ⛏ ' + genTag(sq) + '·' + sq.unit + ' 破墙 ' + fmt(dmg) + '（城墙 ' + fmt(before) + ' → ' + fmt(foe.wall) + '）', 'l-wall');
    B.events.push({k:'wall', from:{side:side.key, row:sq.row, col:sq.col}, dmg:dmg, after:foe.wall});
    if(before > 0 && foe.wall <= 0){
      pushLog(B, '[t=' + B.tick + '] ✦ 城门告破！守方城墙加成归零，进入内城战', 'l-wall');
      B.events.push({k:'break'});
    }
  }

  function act(B, sq, side, foe){
    var u = UNITS[sq.unit];
    // 冲城车：只能打城墙（站位仍在第三排）
    if(sq.unit === '冲城车'){
      if(foe.isCity && foe.wall > 0){ wallHit(B, sq, side, foe); }
      else if(!sq.idleLogged){ sq.idleLogged = true; pushLog(B, '[t=' + B.tick + '] ⏸ ' + genTag(sq) + '·冲城车 无墙可破，原地待命', 'l-sys'); }
      return;
    }
    var targets = reachableTargets(foe);
    if(!targets.length) return;
    var t = pickTarget(sq, side, targets, foe);
    var d = dmgCalc(sq, side, t, foe);
    var kills = d.kills;
    if(kills > 0 && d.breach){
      kills = Math.floor(kills * (0.9 + B.rng() * 0.2));   // 随机浮动 ±10%，由种子决定
    }
    kills = Math.max(0, Math.min(t.count, kills));
    var toPos = {side:foe.key, row:t.row, col:t.col};
    var fromPos = {side:side.key, row:sq.row, col:sq.col};
    t.count -= kills;
    sq.kills += kills; side.kills += kills;

    var atkTxt = '攻 ' + d.atk.toFixed(1) + (d.cAtk !== 1 ? '×' + d.cAtk : '');
    var line = '[t=' + B.tick + '] ⚔ ' + genTag(sq) + '·' + sq.unit + '×' + fmt(sq.count) + ' → ' +
               genTag(t) + '·' + t.unit + '×' + fmt(t.count + kills) +
               ' ｜ ' + atkTxt + ' ｜ 防 ' + d.def.toFixed(1) + ' ｜ ' +
               (d.breach ? ('击杀 ' + fmt(kills)) : ('未破防，击杀 ' + kills)) +
               '（余 ' + fmt(t.count) + '）';
    pushLog(B, line, kills > 0 ? 'l-hit' : 'l-sys');
    B.events.push({k:'hit', from:fromPos, to:toPos, kills:kills, breach:d.breach, ranged:(u.type === '弓' || u.type === '车'), atype:u.type});

    if(kills > 0 && t.count > 0 && t.count <= t.start * 0.3){
      pushLog(B, '  ↳ ' + genTag(t) + '·' + t.unit + ' 兵力不足三成，濒临溃散', 'l-kill');
    }
    if(t.count <= 0 && !t.dead){ killSquad(B, t, foe); }
    if(sq.unit === '投石车' && foe.isCity && foe.wall > 0){ wallHit(B, sq, side, foe); }
  }

  function killSquad(B, t, foe){
    var pos = {side:foe.key, row:t.row, col:t.col};
    t.dead = true; t.count = 0;
    freeSlot(foe, t);
    foe.slotFreed = true;
    pushLog(B, '[t=' + B.tick + '] ☠ ' + foe.name + ' ' + genTag(t) + '·' + t.unit + ' 全军覆没！', 'l-kill');
    B.events.push({k:'dead', at:pos});
  }

  // 后援补位：只有本方有部队被全歼、空出格子后，场外待命的部队才依次补入（同样要从场外走进坑）
  function tryDeploy(B, side){
    if(!side.slotFreed) return;
    var moved = true, any = false;
    while(moved){
      moved = false;
      for(var i = 0; i < side.squads.length; i++){
        var sq = side.squads[i];
        if(sq.count <= 0 || sq.row >= 0) continue;
        var slot = findSlot(side, prefRow(sq.unit));
        if(slot){
          place(side, sq, slot);
          pushLog(B, '[t=' + B.tick + '] ↻ 后援入场：' + side.name + ' ' + genTag(sq) + '·' + sq.unit + '×' + fmt(sq.count) + ' → 第' + (slot.r + 1) + '排' + CIRC[slot.c] + '（约' + etaTicks(sq.unit, slot.r) + '时息入坑）', 'l-reinf');
          B.events.push({k:'deploy', side:side.key, row:slot.r, col:slot.c});
          moved = true; any = true;
        }
      }
    }
    if(any) side.slotFreed = false;
  }

  function aliveSquads(side){
    var n = 0;
    for(var i = 0; i < side.squads.length; i++) if(side.squads[i].count > 0) n++;
    return n;
  }
  function fieldTotal(side){
    var n = 0;
    for(var i = 0; i < side.squads.length; i++){ var s = side.squads[i]; if(s.count > 0 && s.row >= 0 && !s.marching) n += s.count; }
    return n;
  }
  function totalTroops(side){
    var n = 0;
    for(var i = 0; i < side.squads.length; i++) n += Math.max(0, side.squads[i].count);
    return n;
  }

  function stepBattle(B){
    if(B.done) return B;
    B.tick++;
    B.events = [];
    var sides = [B.atk, B.def], foos = [B.def, B.atk];
    var si, i;

    // 1) 入场推进 / 入坑后蓄力
    for(si = 0; si < 2; si++){
      var sd = sides[si];
      for(i = 0; i < sd.squads.length; i++){
        var sq = sd.squads[i];
        if(sq.count <= 0 || sq.row < 0) continue;
        if(sq.marching){
          sq.pos -= moveOf(sq, sd) / MOVE_K;
          if(sq.pos <= sq.row + 1e-9){
            sq.pos = sq.row; sq.marching = false; sq.charge = 0;
            pushLog(B, '[t=' + B.tick + '] ⤓ 入坑：' + sd.name + ' ' + genTag(sq) + '·' + sq.unit + '×' + fmt(sq.count) + ' → 第' + (sq.row + 1) + '排' + CIRC[sq.col] + '（开始蓄力）', 'l-ent');
            B.events.push({k:'arrive', side:sd.key, row:sq.row, col:sq.col});
          }
        } else {
          sq.charge += speedOf(sq, sd);
        }
      }
    }

    // 2) 出手者：蓄力满 100，按蓄力高低 → 攻速 → 攻方先
    var actors = [];
    for(si = 0; si < 2; si++){
      (function(sIdex){
        sides[sIdex].squads.forEach(function(sq2){
          if(sq2.count > 0 && sq2.row >= 0 && !sq2.marching && sq2.charge >= FULL){
            actors.push({sq:sq2, side:sides[sIdex], foe:foos[sIdex], order:sIdex});
          }
        });
      })(si);
    }
    actors.sort(function(a, b){
      return (b.sq.charge - a.sq.charge) || (speedOf(b.sq, b.side) - speedOf(a.sq, a.side)) || (a.order - b.order);
    });

    for(var k = 0; k < actors.length; k++){
      var a = actors[k];
      if(a.sq.count <= 0 || a.sq.marching) continue;
      if(a.sq.charge < FULL) continue;
      a.sq.charge = Math.max(0, a.sq.charge - FULL);
      act(B, a.sq, a.side, a.foe);
      tryDeploy(B, a.foe);
      tryDeploy(B, a.side);
      if(aliveSquads(B.atk) === 0 || aliveSquads(B.def) === 0){ endBattle(B); return B; }
    }

    [B.atk, B.def].forEach(function(sd2){ tryDeploy(B, sd2); });

    // 3) 结束判定
    if(aliveSquads(B.atk) === 0 || aliveSquads(B.def) === 0){ endBattle(B); return B; }
    if(B.tick >= 4000){ endBattle(B, 'timeout'); return B; }
    return B;
  }

  function endBattle(B, reason){
    if(B.done) return B;
    B.done = true; B.phase = 'ended';
    var aTot = totalTroops(B.atk), dTot = totalTroops(B.def);
    if(reason === 'retreat'){ B.winner = 'def'; B.retreat = true; }
    else if(aliveSquads(B.atk) === 0 && aliveSquads(B.def) === 0){ B.winner = dTot >= aTot ? 'def' : 'atk'; }
    else if(aliveSquads(B.def) === 0){ B.winner = 'atk'; }
    else if(aliveSquads(B.atk) === 0){ B.winner = 'def'; }
    else { B.winner = aTot >= dTot ? 'atk' : 'def'; }

    summarize(B).forEach(function(l){ pushLog(B, l.t, l.c); });
    return B;
  }

  function summarize(B){
    var L = [];
    var atkLoss = B.atk.startTotal - totalTroops(B.atk);
    var defLoss = B.def.startTotal - totalTroops(B.def);
    var atkWound = Math.floor(atkLoss * 0.4), defWound = Math.floor(defLoss * 0.4);
    var atkDead = atkLoss - atkWound, defDead = defLoss - defWound;

    L.push({t:'────── 战 后 结 算 ──────', c:'l-hd'});
    var wTxt = B.retreat ? '攻方主动撤退 —— 守方胜' : (B.winner === 'atk' ? '★ 攻方胜' : '守方胜');
    L.push({t:'【结果】' + wTxt + '（共 ' + B.tick + ' 时息）', c: B.winner === 'atk' ? 'l-win' : 'l-lose'});
    L.push({t:'【攻方】' + B.atk.name + '：参战 ' + fmt(B.atk.startTotal) + ' → 存活 ' + fmt(totalTroops(B.atk)) + ' ｜ 阵亡 ' + fmt(atkDead) + ' ｜ 伤兵 ' + fmt(atkWound) + '（治疗约 ' + fmt(atkWound * 10) + ' 铜）', c:'l-res'});
    L.push({t:'【守方】' + B.def.name + '：参战 ' + fmt(B.def.startTotal) + ' → 存活 ' + fmt(totalTroops(B.def)) + ' ｜ 阵亡 ' + fmt(defDead) + ' ｜ 伤兵 ' + fmt(defWound), c:'l-res'});
    B.atk.squads.forEach(function(sq){
      if(sq.start > 0) L.push({t:'  攻·' + genTag(sq) + ' ' + sq.unit + '：' + fmt(sq.start) + ' → ' + fmt(Math.max(0, sq.count)) + ' ｜ 击杀 ' + fmt(sq.kills), c:'l-sys'});
    });
    B.def.squads.forEach(function(sq){
      if(sq.start > 0) L.push({t:'  守·' + genTag(sq) + ' ' + sq.unit + '：' + fmt(sq.start) + ' → ' + fmt(Math.max(0, sq.count)) + ' ｜ 击杀 ' + fmt(sq.kills), c:'l-sys'});
    });

    if(B.winner === 'atk' && !B.retreat){
      var r = B.reward || {};
      var exp, rep, cop, food, merit = 0;
      if(r.lv){ exp = 10 * r.lv * r.lv; rep = 20 * r.lv * r.lv; cop = 500 * r.lv * r.lv; food = 800 * r.lv * r.lv; }
      else { var base = B.def.startTotal; exp = Math.round(base * 0.3); rep = Math.round(base * 0.6); cop = base * 10; food = base * 14; merit = Math.round(base / 40); }
      L.push({t:'【战利品】经验 +' + fmt(exp) + ' ｜ 声望 +' + fmt(rep) + ' ｜ 铜钱 +' + fmt(cop) + ' ｜ 粮食 +' + fmt(food) + (merit ? ' ｜ 战功 +' + fmt(merit) : ''), c:'l-res'});
      var capped = [];
      B.def.squads.forEach(function(sq){ if(sq.dead && B.rng() < B.captureRate) capped.push(genTag(sq)); });
      L.push({t:'【俘虏】' + (capped.length ? capped.join('、') + '（被俘 · 可每时辰劝降 1 次）' : '无（敌将突围）'), c:'l-res'});
      if(B.def.isCity && B.def.wall > 0){
        L.push({t:'【城防】城门未破（城墙余 ' + fmt(B.def.wall) + '）：守军被击溃，但城池未下 —— 需带冲城车 / 投石车把城墙打完', c:'l-wall'});
      }
    } else if(B.retreat){
      L.push({t:'【撤退】主力保住：存活部队与伤兵随军返回，本次无战利品', c:'l-sys'});
    } else {
      L.push({t:'【败北】攻方残部退回封地；伤兵可回伤兵营治疗', c:'l-sys'});
    }
    return L;
  }

  // v4：增援 —— 战斗进行中往某方阵列里加一支部队（有空格就进场走跑道，没格就场外待命等补位）
  function addSquad(B, sideKey, spec){
    var side = B && B[sideKey];
    if(!side || B.done) return null;
    var g = spec.gen || {};
    var sq = {
      id: sideKey + '-' + side.squads.length + '-r' + Math.floor(B.rng() * 1e6), unit: spec.unit, count: spec.count, start: spec.count, sideKey: sideKey,
      gen: {name: g.name || ('援将' + (side.squads.length + 1)), cls: g.cls || '勇', wu: g.wu || 60, zhi: g.zhi || 60, lv: g.lv || 1, growth: g.growth || 0},
      strategy: spec.strategy || 'optimal',
      row: -1, col: -1, pos: 0, marching: false, charge: 0, dead: false, kills: 0, idleLogged: false
    };
    side.squads.push(sq); side.startTotal += spec.count;
    var slot = findSlot(side, prefRow(sq.unit));
    if(slot){
      place(side, sq, slot);
      pushLog(B, '[t=' + B.tick + '] ⇉ 增援入场：' + side.name + ' ' + genTag(sq) + '·' + sq.unit + '×' + fmt(sq.count) + ' → 第' + (slot.r + 1) + '排' + CIRC[slot.c] + '（约' + etaTicks(sq.unit, slot.r) + '时息入坑）', 'l-reinf');
      B.events.push({k:'deploy', side:sideKey, row:slot.r, col:slot.c});
    } else {
      side.slotFreed = true;
      pushLog(B, '[t=' + B.tick + '] ⇉ 增援场外待命：' + genTag(sq) + '·' + sq.unit + '×' + fmt(sq.count) + '（本方有空位即补入）', 'l-reinf');
    }
    return sq;
  }

  // v4：撤退 —— 攻方主动撤退（守方胜，残部随军返回）
  function retreatBattle(B){
    if(!B || B.done) return B;
    return endBattle(B, 'retreat');
  }

  window.BattleEngine = {
    ROWS:ROWS, COLS:COLS, FULL:FULL, UNITS:UNITS, STRATEGY_NAME:STRATEGY_NAME, STRATEGY_ORDER:STRATEGY_ORDER,
    ENTRY_DEPTH:ENTRY_DEPTH, MOVE_K:MOVE_K, CIRC:CIRC,
    prefRow:prefRow, counter:counter, classBonus:classBonus, squadStats:squadStats, dmgCalc:dmgCalc,
    reachableTargets:reachableTargets, pickTarget:pickTarget, createBattle:createBattle, addSquad:addSquad, retreatBattle:retreatBattle,
    stepBattle:stepBattle, endBattle:endBattle, tryDeploy:tryDeploy, speedOf:speedOf, moveOf:moveOf, etaTicks:etaTicks,
    aliveSquads:aliveSquads, fieldTotal:fieldTotal, totalTroops:totalTroops, fmt:fmt, genTag:genTag
  };
})();
