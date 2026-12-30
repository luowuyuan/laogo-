/* 自动生成：勿手改；请改 微信小程序/lib/dwsg-stage.js 后运行 node 工程/sync.js */
/* ============================================================================
 * 帝王三国 · 小程序战斗舞台（lib/dwsg-stage.js）
 * 把 工程/js/battle-view.js 的“逐帧实景演出”搬到 canvas：五路正对 · 三排对三排 ·
 * 缓慢入场令牌位移 · 入坑 · 蓄力 · 抛射/前冲 · 命中闪红飘字 · 破墙。
 * 纯逻辑 + canvas 2d 绘制（不依赖 wx / DOM），node 里也能跑。
 *   Stage.create(B)               建舞台
 *   Stage.frame(V, ts, hooks)     推进（到一个时息则 BE.stepBattle；done 时调 hooks.onSettle）
 *   Stage.draw(V, ctx, now)       画一帧（逻辑坐标 344×250，页面按容器宽度缩放）
 *   Stage.skip(V, hooks)          直接打完
 *   Stage.cycleSpeed(V)           慢/中/快
 *   Stage.hud(V)                  文本 HUD 数据
 * ========================================================================== */
'use strict';
var BE = window.BattleEngine;

var SPEEDS = [{ n: '慢', v: 400 }, { n: '中', v: 220 }, { n: '快', v: 110 }];
var SHORT = { '民兵': '民兵', '轻步兵': '轻步', '重步兵': '重步', '近卫兵': '近卫', '弓兵': '弓兵', '弩兵': '弩兵', '强弩兵': '强弩', '弩骑兵': '弩骑', '轻骑兵': '轻骑', '重骑兵': '重骑', '铁骑兵': '铁骑', '骁骑兵': '骁骑', '弩车': '弩车', '重弩车': '重弩', '投石车': '投石', '冲城车': '冲城' };
var CIRC = '①②③④⑤';
var FILL = { '步': '#dfe8d9', '弓': '#e4e1ef', '骑': '#f1e0cf', '车': '#ece2c6' };
var EDGE = { '步': '#6d9a63', '弓': '#8d84c4', '骑': '#c08850', '车': '#b49b55' };
var INK = '#26241f', SOFT = '#5b564b', LINE = '#c9bfa6', PAPER = '#f3eee1', RED = '#a8342a', GOLD = '#8a6a1f', GREEN = '#2f6b45';

// 逻辑画布：宽 344，5 路（每路：攻三排 + 中线 + 守三排），格子 38×36，行高 44
var G = { W: 344, H: 250, top: 34, laneH: 42, cellW: 38, cellH: 34, gap: 16 };

function fmt(n){ return BE.fmt(n); }
/* v5.7：令牌上的兵力用大数缩写（万/亿/兆/京…，大数取 1 位小数、≥100 取整；≥1e76 走 e 记法） */
var BIG_U = [[1e4,'万'],[1e8,'亿'],[1e12,'兆'],[1e16,'京'],[1e20,'垓'],[1e24,'秭'],[1e28,'穰'],[1e32,'沟'],[1e36,'涧'],[1e40,'正'],[1e44,'载'],[1e48,'极'],[1e52,'恒河沙'],[1e56,'阿僧祇'],[1e60,'那由他'],[1e64,'不可思议'],[1e68,'无量'],[1e72,'大数']];
function fmtK(n){
  n = Number(n); if(isNaN(n)) return '0'; if(!isFinite(n)) return n < 0 ? '-∞' : '∞';
  if(n < 0) return '-' + fmtK(-n);
  if(n < 10000) return String(Math.round(n));
  if(n >= 1e76) return n.toExponential(1).replace(/\.?0+e/, 'e').replace('e+', 'e');
  var idx = 0; for(var i = BIG_U.length - 1; i >= 0; i--){ if(n >= BIG_U[i][0]){ idx = i; break; } }
  var v = n / BIG_U[idx][0];
  var s = v >= 100 ? String(Math.round(v)) : v.toFixed(1).replace(/\.0$/, '');
  if(parseFloat(s) >= 10000 && idx < BIG_U.length - 1){ idx++; v = n / BIG_U[idx][0]; s = v >= 100 ? String(Math.round(v)) : v.toFixed(1).replace(/\.0$/, ''); }
  return s + BIG_U[idx][1];
}
function typeOf(unit){ return BE.UNITS[unit].type; }
function laneTop(lane){ return G.top + lane * G.laneH; }
function laneMid(lane){ return laneTop(lane) + G.cellH / 2; }

/* 成长强度徽记：70 黄星 / 80 紫星 / 90 橙星 / 100 红星 / 110 黄月 / 120 紫月 / 130 橙月 / 140 红月 / 150 黄日 / 160 紫日 / 170 橙日 / 180+ 红日（最高） */
var RANK_COLORS = [
  { key: 'yellow', name: '黄', css: '#d9a400' },
  { key: 'purple', name: '紫', css: '#8e44ad' },
  { key: 'orange', name: '橙', css: '#e0701a' },
  { key: 'red',    name: '红', css: '#b3261c' }
];
var RANK_SHAPES = ['star', 'moon', 'sun'];
var RANK_SHAPE_CN = { star: '星', moon: '月', sun: '日' };
function genRank(growth){
  growth = Number(growth) || 0;
  if(growth < 70) return null;
  var idx = Math.floor((growth - 70) / 10); if(idx > 11) idx = 11;
  var shape = RANK_SHAPES[Math.floor(idx / 4)];         // 0-3 星, 4-7 月, 8-11 日
  var color = RANK_COLORS[idx % 4];
  return { shape: shape, color: color.css, colorName: color.name, shapeCn: RANK_SHAPE_CN[shape], tier: idx + 1,
    label: color.name + RANK_SHAPE_CN[shape], min: 70 + idx * 10 };
}
function drawStar(ctx, cx, cy, r){
  ctx.beginPath();
  for(var i = 0; i < 10; i++){
    var ang = -Math.PI / 2 + i * Math.PI / 5, rad = (i % 2 === 0) ? r : r * 0.44;
    var x = cx + Math.cos(ang) * rad, y = cy + Math.sin(ang) * rad;
    if(i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath(); ctx.fill();
}
function drawMoon(ctx, cx, cy, r){
  // 外圆 r 与内圆 (cx + 0.5r, r*0.95) 交点：x=0.3475r, y=±0.9377r
  var aOut = 1.216;                       // 69.7°
  var aIn = 4.552;                        // 260.8°
  ctx.beginPath();
  ctx.arc(cx, cy, r, aOut, Math.PI * 2 - aOut, false);
  ctx.arc(cx + r * 0.5, cy, r * 0.95, aIn, 1.731, true);
  ctx.closePath(); ctx.fill();
}
function drawSun(ctx, cx, cy, r){
  ctx.beginPath();
  for(var i = 0; i < 8; i++){
    var a = i * Math.PI / 4;
    ctx.moveTo(cx + Math.cos(a) * r * 0.55, cy + Math.sin(a) * r * 0.55);
    ctx.lineTo(cx + Math.cos(a) * r * 1.08, cy + Math.sin(a) * r * 1.08);
  }
  ctx.lineWidth = Math.max(1, r * 0.32); ctx.lineCap = 'round'; ctx.strokeStyle = ctx.fillStyle;
  ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, r * 0.56, 0, Math.PI * 2); ctx.fill();
}
function drawRankIcon(ctx, rank, cx, cy, r){
  if(!rank) return;
  ctx.fillStyle = rank.color; ctx.strokeStyle = rank.color;
  if(rank.shape === 'star') drawStar(ctx, cx, cy, r);
  else if(rank.shape === 'moon') drawMoon(ctx, cx, cy, r);
  else drawSun(ctx, cx, cy, r);
}
/* 在 [x0, x1] 内画「徽记 + 武将名」，返回占用宽度 */
function drawGenName(ctx, g, x0, x1, y, opts){
  opts = opts || {};
  var name = (g && g.name) || '';
  var rank = genRank(g && g.growth);
  var fs = opts.fs || 8;
  var maxW = x1 - x0;
  ctx.font = (opts.bold ? 'bold ' : '') + fs + 'px sans-serif';
  ctx.textBaseline = 'middle';
  if(rank){
    var ir = fs * 0.44, ix = x0 + ir + 0.5;
    drawRankIcon(ctx, rank, ix, y, ir);
    var tx = ix + ir + 1.5;
    ctx.fillStyle = rank.color;
    ctx.textAlign = 'left';
    var room = x1 - tx, per = fs;
    var show = name; while(show.length > 1 && show.length * per > room) show = show.slice(0, -1);
    ctx.fillText(show, tx, y);
    ctx.textAlign = 'center';
    return (tx - x0) + show.length * per;
  }
  ctx.fillStyle = opts.color || SOFT; ctx.textAlign = 'center';
  var s2 = name; while(s2.length > 1 && s2.length * fs > maxW) s2 = s2.slice(0, -1);
  ctx.fillText(s2, (x0 + x1) / 2, y);
  return s2.length * fs;
}

function rectOf(sideKey, depth, lane){
  var sign = sideKey === 'atk' ? -1 : 1;
  var cx = G.W / 2 + sign * (G.gap / 2 + (depth + 0.5) * G.cellW);
  var cy = laneMid(lane);
  return { x: cx - G.cellW / 2, y: cy - G.cellH / 2, w: G.cellW, h: G.cellH, cx: cx, cy: cy };
}
// 令牌坐标：depth 0..2 为格位中心；depth 3..ENTRY_DEPTH(9.5) 是跑道（压缩到画布边缘）
function posOf(sideKey, depth, lane){
  var cy = laneMid(lane), cx = G.W / 2;
  var sign = sideKey === 'atk' ? -1 : 1;
  if(depth <= 2){
    return { x: cx + sign * (G.gap / 2 + (depth + 0.5) * G.cellW), y: cy };
  }
  var x2 = cx + sign * (G.gap / 2 + 2.5 * G.cellW);
  var edge = sideKey === 'atk' ? 24 : G.W - 24;
  var t = Math.min(1, (depth - 2) / (BE.ENTRY_DEPTH - 2));
  return { x: x2 + (edge - x2) * t, y: cy };
}

function create(B){
  return {
    B: B, p: 1, lastTs: 0, speedIdx: 1, running: true, done: false,
    prev: {}, arriving: {}, effects: [], floats: [], hits: {}, logIdx: 0,
    outcome: null, resultLines: [], tickSeen: -1
  };
}

/* ---------- 时息推进 ---------- */
function stepSim(V, ts, hooks){
  var prev = {};
  [V.B.atk, V.B.def].forEach(function(sd){ sd.squads.forEach(function(sq){ if(sq.count > 0 && sq.row >= 0 && sq.marching) prev[sq.id] = sq.pos; }); });
  BE.stepBattle(V.B);
  if(V.B.__afterStep) V.B.__afterStep(V.B);
  var arriving = {};
  [V.B.atk, V.B.def].forEach(function(sd){
    sd.squads.forEach(function(sq){ if(prev[sq.id] !== undefined && !sq.marching && sq.count > 0 && sq.row >= 0) arriving[sq.id] = true; });
  });
  V.prev = prev; V.arriving = arriving; V.p = 0;
  // 事件 → 特效时间表
  var n = 0;
  (V.B.events || []).forEach(function(ev){
    if(ev.k !== 'hit' && ev.k !== 'wall') return;
    var delay = Math.min(280, n * 42); n++;
    V.effects.push({ ev: ev, at: ts + delay });
  });
  if(V.B.done && !V.done) finish(V, hooks);
}
function finish(V, hooks){
  V.done = true; V.running = false; V.prev = {}; V.arriving = {}; V.p = 1;
  var out = null;
  try{ out = hooks && hooks.onSettle ? hooks.onSettle(V.B) : null; }catch(e){ out = null; }
  V.outcome = out;
  V.resultLines = out && out.settle ? out.settle : [];
}
function frame(V, ts, hooks){
  if(!V || V.done) return true;
  if(!V.lastTs) V.lastTs = ts;
  var dt = ts - V.lastTs; V.lastTs = ts;
  if(dt < 0) dt = 0;
  if(dt > 200) dt = 200;
  if(V.p >= 1){
    stepSim(V, ts, hooks);
    if(V.done) return true;
  }
  V.p += dt / SPEEDS[V.speedIdx].v;
  if(V.p > 1) V.p = 1;
  return false;
}
function skip(V, hooks){
  if(!V || V.done) return;
  var guard = 0;
  while(!V.B.done && guard++ < 8000){ BE.stepBattle(V.B); if(V.B.__afterStep) V.B.__afterStep(V.B); }
  finish(V, hooks);
}
function retreat(V, hooks){
  if(!V || V.done) return;
  BE.retreatBattle(V.B);
  finish(V, hooks);
}
function cycleSpeed(V){
  if(!V || V.done) return SPEEDS[V.speedIdx].n;
  V.speedIdx = (V.speedIdx + 1) % SPEEDS.length;
  return SPEEDS[V.speedIdx].n;
}
function newLogs(V){
  var out = [];
  if(V.B.log && V.B.log.length > V.logIdx){ out = V.B.log.slice(V.logIdx); V.logIdx = V.B.log.length; }
  return out;
}
function hud(V){
  var B = V.B;
  return {
    title: B.title || '',
    atkText: '攻 ' + fmt(BE.totalTroops(B.atk)) + '/' + fmt(B.atk.startTotal) + ' · 杀 ' + fmt(B.atk.kills),
    defText: '守 ' + fmt(BE.totalTroops(B.def)) + '/' + fmt(B.def.startTotal) + ' · 杀 ' + fmt(B.def.kills) + (B.def.isCity ? (' ｜ 墙 ' + fmt(B.def.wall)) : ''),
    tickText: '第 ' + B.tick + ' 时息',
    speedName: SPEEDS[V.speedIdx].n,
    done: V.done
  };
}

/* ---------- 绘制 ---------- */
function rr(ctx, x, y, w, h){ ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1); }

function drawCell(ctx, V, sideKey, d, lane, now){
  var B = V.B, side = sideKey === 'atk' ? B.atk : B.def;
  var sq = side.occ[d][lane];
  var r = rectOf(sideKey, d, lane);
  var key = sideKey + '-' + d + '-' + lane;
  if(!sq){
    ctx.strokeStyle = '#d8cfb8'; ctx.lineWidth = 1;
    rr(ctx, r.x, r.y, r.w, r.h);
    ctx.fillStyle = '#d8cfb8'; ctx.font = '10px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('·', r.cx, r.cy);
    return;
  }
  var t = typeOf(sq.unit);
  if(sq.marching || V.arriving[sq.id]){
    ctx.fillStyle = '#f8f4e9'; ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.strokeStyle = LINE; ctx.lineWidth = 1; ctx.setLineDash && ctx.setLineDash([3, 2]);
    rr(ctx, r.x, r.y, r.w, r.h);
    ctx.setLineDash && ctx.setLineDash([]);
    ctx.fillStyle = SOFT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    drawGenName(ctx, sq.gen, r.x + 2, r.x + r.w - 2, r.y + 9, { fs: 8, bold: true });
    ctx.fillStyle = SOFT; ctx.font = '8px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(SHORT[sq.unit] + ' 入坑中', r.cx, r.y + 21);
    return;
  }
  var flashing = V.hits[key] && V.hits[key] > now;
  ctx.fillStyle = flashing ? '#f2b8ae' : FILL[t];
  ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.strokeStyle = flashing ? RED : EDGE[t]; ctx.lineWidth = flashing ? 2 : 1;
  rr(ctx, r.x, r.y, r.w, r.h);
  ctx.fillStyle = INK; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  drawGenName(ctx, sq.gen, r.x + 1.5, r.x + r.w - 1.5, r.y + 7.5, { fs: 8, bold: true, color: SOFT });
  ctx.fillStyle = INK; ctx.font = 'bold 8px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(SHORT[sq.unit] + '×' + fmtK(sq.count), r.cx, r.y + 18);
  // 蓄力条（5 格）
  var n = Math.max(0, Math.min(5, Math.floor(sq.charge / BE.FULL * 5)));
  var bw = 5, bx = r.cx - (bw * 5) / 2;
  for(var i = 0; i < 5; i++){
    ctx.fillStyle = i < n ? GOLD : '#d8cfb8';
    ctx.fillRect(bx + i * bw, r.y + r.h - 6, bw - 1, 3);
  }
}

function drawTokens(ctx, V){
  var B = V.B;
  [B.atk, B.def].forEach(function(side){
    side.squads.forEach(function(sq){
      if(!(sq.count > 0 && sq.row >= 0)) return;
      if(!(sq.marching || V.arriving[sq.id])) return;
      var d0 = (V.prev[sq.id] !== undefined) ? V.prev[sq.id] : sq.pos;
      var d1 = sq.marching ? sq.pos : sq.row;
      var d = d0 + (d1 - d0) * V.p;
      var pos = posOf(side.key, d, sq.col);
      var t = typeOf(sq.unit);
      var w = 58, h = 26, x = pos.x - w / 2, y = pos.y - h / 2;
      ctx.fillStyle = 'rgba(255,255,255,.96)'; ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = INK; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      ctx.fillStyle = EDGE[t]; ctx.fillRect(x, y, 3, h);
      drawGenName(ctx, sq.gen, x + 4, x + w - 2, y + 6.5, { fs: 8, bold: true, color: INK });
      ctx.fillStyle = INK; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = 'bold 8px sans-serif'; ctx.fillText(SHORT[sq.unit] + '×' + fmtK(sq.count), pos.x + 1.5, y + 15.5);
      ctx.fillStyle = GOLD; ctx.font = '7px sans-serif'; ctx.fillText('速 ' + BE.UNITS[sq.unit].mov, pos.x + 1.5, y + 23);
    });
  });
}

function drawEffects(ctx, V, now){
  // 新命中事件 → 记闪红时段与飘字
  var live = [];
  for(var i = 0; i < V.effects.length; i++){
    var e = V.effects[i], ev = e.ev;
    var impactAt = e.at + (ev.k === 'hit' && !ev.ranged ? 110 : 180);
    if(now < e.at){ live.push(e); continue; }
    if(ev.k === 'hit'){
      var from = posOf(ev.from.side, ev.from.row, ev.from.col);
      var to = posOf(ev.to.side, ev.to.row, ev.to.col);
      var frac = Math.min(1, (now - e.at) / Math.max(1, impactAt - e.at));
      if(!ev.ranged){
        // 前冲：出手格轻微位移
        var m = Math.sin(Math.min(1, (now - e.at) / Math.max(1, impactAt - e.at)) * Math.PI) * 6;
        var dir = ev.from.side === 'atk' ? 1 : -1;
        drawLunge(ctx, ev.from, from.x + dir * m, from.y);
      } else {
        var px = from.x + (to.x - from.x) * frac, py = from.y + (to.y - from.y) * frac;
        ctx.fillStyle = INK; ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(ev.atype === '车' ? '◉' : '➶', px, py);
      }
      if(now >= impactAt){
        var key = ev.to.side + '-' + ev.to.row + '-' + ev.to.col;
        if(!V.hits[key] || V.hits[key] < impactAt){ V.hits[key] = impactAt + 360; V.floats.push({ x: to.x, y: to.y, text: ev.kills > 0 ? ('−' + fmt(ev.kills)) : '未破防', weak: !(ev.kills > 0), at: impactAt, dur: 760, wall: false }); }
      }
      if(now < impactAt + 400) live.push(e);
    } else if(ev.k === 'wall'){
      var ex = posOf(ev.from.side, ev.from.row, ev.from.col);
      var tx = G.W - 62, ty = 10;
      var fr2 = Math.min(1, (now - e.at) / Math.max(1, impactAt - e.at));
      ctx.fillStyle = INK; ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('◉', ex.x + (tx - ex.x) * fr2, ex.y + (ty - ex.y) * fr2);
      if(now >= impactAt){
        V.hits['__wall'] = impactAt + 360;
        V.floats.push({ x: tx, y: ty + 6, text: '城防 −' + fmt(ev.dmg), weak: false, at: impactAt, dur: 760, wall: true });
      }
      if(now < impactAt + 400) live.push(e);
    }
  }
  V.effects = live;
  // 飘字
  var fl = [];
  for(var j = 0; j < V.floats.length; j++){
    var f = V.floats[j];
    if(now < f.at){ fl.push(f); continue; }
    if(now > f.at + f.dur) continue;
    var k = (now - f.at) / f.dur;
    ctx.globalAlpha = Math.max(0, 1 - k * k);
    ctx.fillStyle = f.weak ? '#7c7463' : (f.wall ? GOLD : '#b3261e');
    ctx.font = (f.weak ? '' : 'bold ') + '12px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(f.text, f.x, f.y - 6 - 22 * k);
    ctx.globalAlpha = 1;
    fl.push(f);
  }
  V.floats = fl;
}
function drawLunge(ctx, from, x, y){
  var r = rectOf(from.side, from.row, from.col);
  ctx.fillStyle = 'rgba(168,52,42,.22)';
  ctx.fillRect(r.x + (x - r.cx), r.y, r.w, r.h);
}

function draw(V, ctx, now){
  var B = V.B;
  ctx.save();
  ctx.fillStyle = PAPER; ctx.fillRect(0, 0, G.W, G.H);
  // 顶栏
  ctx.fillStyle = SOFT; ctx.font = '10px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText('攻 →', 6, 12);
  ctx.textAlign = 'center'; ctx.fillText('⚔ 中线 ⚔', G.W / 2, 12);
  ctx.textAlign = 'right'; ctx.fillText('← 守', G.W - 6, 12);
  if(B.def.isCity){
    var wf = V.hits['__wall'] && V.hits['__wall'] > now;
    ctx.fillStyle = wf ? '#f2b8ae' : '#f3d9a0'; ctx.fillRect(G.W - 122, 5, 112, 13);
    ctx.strokeStyle = wf ? RED : GOLD; ctx.lineWidth = 1; ctx.strokeRect(G.W - 122.5, 5.5, 112, 13);
    ctx.fillStyle = INK; ctx.font = 'bold 9px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('城防 ' + fmt(B.def.wall), G.W - 66, 12);
  }
  // 中线
  ctx.strokeStyle = '#bdb298'; ctx.lineWidth = 1; ctx.setLineDash && ctx.setLineDash([4, 3]);
  ctx.beginPath(); ctx.moveTo(G.W / 2, G.top - 4); ctx.lineTo(G.W / 2, G.H - 6); ctx.stroke();
  ctx.setLineDash && ctx.setLineDash([]);
  // 各行
  for(var lane = 0; lane < BE.COLS; lane++){
    var ty = laneTop(lane);
    ctx.fillStyle = SOFT; ctx.font = '9px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(CIRC[lane], 4, ty + G.cellH / 2);
    // 跑道底纹
    ctx.fillStyle = 'rgba(0,0,0,.025)';
    ctx.fillRect(14, ty + 2, 30, G.cellH - 4);
    ctx.fillRect(G.W - 44, ty + 2, 30, G.cellH - 4);
    for(var d = 2; d >= 0; d--) drawCell(ctx, V, 'atk', d, lane, now);
    for(var d2 = 0; d2 <= 2; d2++) drawCell(ctx, V, 'def', d2, lane, now);
  }
  drawTokens(ctx, V);
  drawEffects(ctx, V, now);
  ctx.restore();
}

window.BattleStage = { G: G, SPEEDS: SPEEDS, SHORT: SHORT, RANK_COLORS: RANK_COLORS, genRank: genRank, drawRankIcon: drawRankIcon, drawGenName: drawGenName, create: create, frame: frame, draw: draw, skip: skip, retreat: retreat, cycleSpeed: cycleSpeed, hud: hud, newLogs: newLogs, posOf: posOf, rectOf: rectOf };