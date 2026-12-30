/* 自动生成：勿手改；请改 微信小程序/lib/dwsg-engine.js 后运行 node 工程/sync.js */
/* 帝王三国 · 游戏引擎（CommonJS 版，来自 工程/js/game.js） */
/* ============================================================================
 * 帝王三国 · 单机文字版 v3 —— 游戏引擎（js/game.js）
 * 依赖：battle-core（工程/js/battle-core.js 的 CommonJS 副本 lib/dwsg-core.js）
 * 纯逻辑、无 DOM，可被 node 直接抽出跑自检。
 *
 * v3 变更（用户 2026-12 需求）：
 *  - 资源只剩【粮】【铜】+【黄金】：彻底移除 木材/铁矿（相关建筑/科技/产出/造价/掉落全部去掉）
 *  - 开局先选【君主名 + 国家】：7 个可玩国家 汉 / 蜀汉 / 吴 / 魏 / 燕 / 赵 / 齐（各 45 城 = 315 城）+ 黄巾贼 15 城 = 330 城
 *    同一个国家不能攻城（只能打别国与黄巾）
 *  - 酒馆默认刷新成长 ≤70；更高成长靠【求贤令 / 高级求贤令 / 招皇榜】换一批；酒馆不出名将
 *  - 名将（唯一）只通过“刷城”掉落：攻破驻有名将的城池 → 名将归降（已得过的不会再有；名额满则暂留城中待招）
 * ========================================================================== */
(function(){
  'use strict';
  var BE = window.BattleEngine;
  var UNITS = BE.UNITS;
  var UNIT_ORDER = ['民兵','轻步兵','重步兵','近卫兵','弓兵','弩兵','强弩兵','弩骑兵','轻骑兵','重骑兵','铁骑兵','骁骑兵','弩车','重弩车','投石车','冲城车'];
  var UNIT_TYPE_BUILDING = {'步':'inf', '弓':'arc', '骑':'cav', '车':'cha'};
  var TIER_REQ = {1:1, 2:4, 3:7, 4:10};
  var SAVE_KEY = 'dwsg_v3';
  var DUR = 10000;          // 统一冷却：10 秒
  var TAVERN_CAP = 70;      // 酒馆默认刷新成长上限
  /* ================= v5.8 数值上限（所有成长轴的硬顶；旧档读档时 clamp 到这里） ================= */
  var GEN_LV_MAX = 60;        // 武将等级上限
  var GEN_LV_MAX_LIVES = 4;   // 最多 4 世（1 + 3 次转生）→ lvN 上限 59×4 = 236
  var BT_MAX = 999;           // v5.25：突破无上限（有突破丹就能一直突）
  var BINGSHU_MAX = 999;      // v5.25：兵书无上限
  var REBIRTH_MAX = 999;      // v5.25：转生无上限
  var BUFF_MAX = 20;          // 演武令 / 强兵令 / 将印 叠加上限
  var TECH_MAX = 10;          // 科技等级上限（书院上限同）
  var BARRACK_ENH_MAX = 999;  // v5.25：兵营强化无上限
  var EQUIP_ENH_MAX = 999;    // v5.25：装备强化无上限
  var EQUIP_LV_MAX = 30;      // 装备等级上限
  var BANDIT_LV_MAX = 30;     // 黄巾等级上限

  /* ================= 建筑（v5.5：只剩 书院 + 步/弓/骑/车 四大兵营 = 5 类；取消资源建筑 / 大厅 / 开封地） ================= */
  var SLOTS = 5;
  var BUILDINGS = {
    school: {name:'书院',   max:10, unique:true, cls:'school', desc:'研究科技（科技等级 ≤ 书院等级，上限 Lv10）'},
    inf:    {name:'步兵营', max:10, unique:true, cls:'bar',    desc:'步兵系募兵（1/4/7/10 级解锁 1–4 阶）；可用黄金在【兵营】页强化步兵系兵种基础属性'},
    arc:    {name:'弓兵营', max:10, unique:true, cls:'bar',    desc:'弓兵系募兵（1/4/7/10 级解锁 1–4 阶）；可用黄金在【兵营】页强化弓兵系兵种基础属性'},
    cav:    {name:'骑兵营', max:10, unique:true, cls:'bar',    desc:'骑兵系募兵（1/4/7/10 级解锁 1–4 阶）；可用黄金在【兵营】页强化骑兵系兵种基础属性'},
    cha:    {name:'战车营', max:10, unique:true, cls:'bar',    desc:'战车系募兵（1/4/7/10 级解锁 1–4 阶）；可用黄金在【兵营】页强化战车系兵种基础属性'}
  };
  var BUILD_ORDER = ['school','inf','arc','cav','cha'];
  var ARM_ORDER = ['inf','arc','cav','cha'];
  var ARM_UNIT_TYPE = {inf:'步', arc:'弓', cav:'骑', cha:'车'};
  var ARM_NAME = {inf:'步兵系', arc:'弓兵系', cav:'骑兵系', cha:'战车系'};

  /* ================= 科技（v5.5：取消资源建筑后，去掉 人口/产量 类科技，剩 10 项，无上限） ================= */
  var TECHS = {
    conscript:   {name:'征召技巧', eff:'征兵铜粮消耗 −3%/级', max:TECH_MAX, kind:'内政'},
    architecture:{name:'建筑学',   eff:'建造/升级铜粮耗费 −3%/级', max:TECH_MAX, kind:'内政'},
    iron:        {name:'铸铁技术', eff:'士兵攻击 +4%/级', max:TECH_MAX, kind:'军事'},
    armor:       {name:'甲胄制造', eff:'士兵防御 +3%/级', max:TECH_MAX, kind:'军事'},
    herb:        {name:'药草研究', eff:'士兵生命 +5%/级', max:TECH_MAX, kind:'军事'},
    formation:   {name:'阵法技巧', eff:'步兵防御 +5%/级', max:TECH_MAX, kind:'兵种'},
    ballistics:  {name:'抛射技巧', eff:'弓兵攻击 +6%/级', max:TECH_MAX, kind:'兵种'},
    riding:      {name:'驾驭技巧', eff:'骑兵攻防 +3%/级', max:TECH_MAX, kind:'兵种'},
    chariot:     {name:'战车设计', eff:'战车攻速 +3%/级', max:TECH_MAX, kind:'兵种'},
    command:     {name:'统帅能力', eff:'将领统兵 +5%/级', max:TECH_MAX, kind:'将领'}
  };
  var TECH_ORDER = ['conscript','architecture','iron','armor','herb','formation','ballistics','riding','chariot','command'];

  /* ================= 商城道具（10 件，黄金购买；不卖名将、不卖加速） ================= */
  var ITEMS = {
    xianling: {name:'求贤令',   price:30,  kind:'use', desc:'酒馆换一批：必出 1 名成长 ≥76 的良才（最高 84）'},
    gaoxian:  {name:'高级求贤令', price:80, kind:'use', desc:'酒馆换一批：必出 1 名成长 ≥85 的上将（最高 91）'},
    huangbang:{name:'招皇榜',   price:200, kind:'use', desc:'酒馆换一批：必出 1 名成长 ≥92 的绝世奇才（最高 96）'},
    pojun:    {name:'突破丹',   price:88,  kind:'gen', desc:'武将突破的材料：每次突破消耗 1 颗（上限 10 阶；在【武将】页点【突破】）'},
    bingshu:  {name:'兵书',     price:60,  kind:'gen', desc:'指定武将 武/智/统 随机一项 +3（单独累计、每项上限 +30，洗髓不洗掉；在【武将】页使用）'},
    jingyan:  {name:'经验书',   price:40,  kind:'gen', desc:'指定武将 经验 +600（在【武将】页使用）'},
    xisui:    {name:'洗髓丹',   price:50,  kind:'gen', desc:'重随指定武将天赋三维：按成长重算、只升不降；等级成长 / 突破 / 兵书加成原样保留（在【武将】页使用）'},
    yanwu:    {name:'演武令',   price:150, kind:'buff', buffKey:'yanwu',    max:BUFF_MAX, desc:'全军武将统兵上限永久 +5%（最多叠 20 重）'},
    qiangbing:{name:'强兵令',   price:150, kind:'buff', buffKey:'qiangbing',max:BUFF_MAX, desc:'我军士兵攻击与防御永久 +4%（最多叠 20 重）'},
    jiangyin: {name:'将印',     price:180, kind:'buff', buffKey:'jiangyin', max:BUFF_MAX, desc:'武将上限永久 +1（最多叠 20 重）'},
    chest_bronze:{name:'青铜宝箱', price:60, kind:'chest', desc:'【背包】打开：铜钱 + 随机道具，约半数得 Lv1~2 白/绿装备，小概率强化石、黄金'},
    chest_silver:{name:'白银宝箱', price:180, kind:'chest', desc:'【背包】打开：必得 1 件 Lv2~4 绿/蓝装备 + 强化石×1~2 + 铜钱（35% 附赠增幅石）'},
    chest_gold:  {name:'黄金宝箱', price:480, kind:'chest', desc:'【背包】打开：必得 1 件 Lv4~6 蓝/紫装备（25% 再出一件紫~红）+ 增幅石 + 强化石×2~3 + 黄金'},
    yishu:{name:'医书', price:70, kind:'gen', desc:'指定武将 医 +1（医越高，士兵越多转为伤兵、越少阵亡，无上限）'},
    mingjiang:{name:'名将令', price:0, kind:'use', desc:'每日大赏奖励：使用后从尚未归降的名将里随机招揽 1 名（需将领名额）'},
    gem_bag:{name:'宝石袋', price:120, kind:'chest', desc:'【背包】打开：必得 1 颗随机 1~3 级宝石（40% 再得 1 颗）'},
    guoyun:{name:'国运令', price:300, kind:'use', desc:'立即获得 2 点国运点（在地图页【国策】面板点策）'},
    stone_enh:{name:'强化石', price:25, kind:'mat', desc:'装备强化材料：在【背包】页对装备点【强化】，每次 +1、最高 +15'},
    stone_amp:{name:'增幅石', price:80, kind:'mat', desc:'装备增幅材料：强化到 +3/+6/+9/+12/+15 后可在【背包】页点【增幅】（上限 5 重，每重全属性 +8%）'}
  };
  var ITEM_ORDER = ['xianling','gaoxian','huangbang','pojun','bingshu','yishu','jingyan','xisui','yanwu','qiangbing','chest_bronze','chest_silver','chest_gold','gem_bag','guoyun','stone_enh','stone_amp'];
  // v5.14：经验书下架（战斗经验已够用），仍保留在 ITEMS 里供旧档道具使用
  var SHOP_HIDE = ['jingyan','yanwu','qiangbing','jiangyin'];   // v5.17：加属性类道具一律下架（全靠肝 / 靠爆）
  function shopOrder(){ return ITEM_ORDER.filter(function(k){ return SHOP_HIDE.indexOf(k) < 0; }); }
  var LOOT_POOL = ['pojun','bingshu','jingyan','xisui','xianling','gaoxian','chest_bronze','stone_enh'];

  /* ================= 世界：国度 / 城池（v5.13：7 国 × 60 城 + 黄巾 20 城 = 440 城） ================= */
  var PLAYABLE_NATIONS = ['汉','蜀汉','吴','魏','燕','赵','齐'];
  var NATIONS = {
    '汉':  {name:'汉',    color:'#8a6a1f', full:'大汉朝廷', capitalName:'洛阳'},
    '蜀汉':{name:'蜀汉',  color:'#2f6b45', full:'蜀汉',     capitalName:'成都'},
    '吴':  {name:'吴',    color:'#a8342a', full:'东吴',     capitalName:'建业'},
    '魏':  {name:'魏',    color:'#3c5a86', full:'曹魏',     capitalName:'许昌'},
    '燕':  {name:'燕',    color:'#4a5a7a', full:'燕（公孙瓒）', capitalName:'蓟'},
    '赵':  {name:'赵',    color:'#5b564b', full:'赵（袁绍）', capitalName:'邺'},
    '齐':  {name:'齐',    color:'#7a5a3a', full:'齐（青徐）', capitalName:'临淄'},
    '黄巾':{name:'黄巾',  color:'#9a7b2a', full:'黄巾贼',   capitalName:'广宗'}
  };
  var CITY_KINDS = {
    '小城': {wall:240000,  garrison:[['轻步兵',600],['弩兵',600]],                              rep:200,  fiefCost:3000,  gold:80,  gw:60,  gz:55,  glv:10},
    '县城': {wall:360000,  garrison:[['轻步兵',900],['弩兵',750],['重骑兵',450]],                rep:400,  fiefCost:5000,  gold:120, gw:75,  gz:65,  glv:15},
    '郡城': {wall:520000, garrison:[['重步兵',1050],['强弩兵',900],['重骑兵',750],['弩车',300]],  rep:600,  fiefCost:8000,  gold:180, gw:90,  gz:80,  glv:20},
    '州城': {wall:700000, garrison:[['近卫兵',1800],['强弩兵',1500],['铁骑兵',1200],['重弩车',450]], rep:900, fiefCost:12000, gold:260, gw:105, gz:95,  glv:25},
    '都城': {wall:900000, garrison:[['近卫兵',3000],['强弩兵',2250],['铁骑兵',2250],['重弩车',750],['投石车',750]], rep:1200, fiefCost:20000, gold:400, gw:120, gz:105, glv:30}
  };
  // 每国 45 城（下标 0 都城；1–4 州城；5–14 郡城；15–34 县城；35–44 小城）
  var CITY_NAMES = {
    '汉': ['洛阳','长安','弘农','河内','河东','平阳','太原','上党','西河','雁门','云中','五原','朔方','上郡','北地','安定','天水','陇西','武都','金城','西平','武威','张掖','酒泉','敦煌','居延','冯翊','扶风','京兆','新丰','蓝田','华阴','蒲坂','安邑','临汾','绛邑','闻喜','高都','长子','屯留','壶关','晋阳','离石','平周','休屠','武功','郿县','陈仓','汧县','临泾','朝那','乌氏','泾阳','阴盘','漆县','栒邑','鄜县','高陵','云阳','怀德'],
    '蜀汉':['成都','汉中','梓潼','江州','南郑','褒中','成固','沔阳','白水','葭萌','剑阁','阴平','汶山','雒县','绵竹','什邡','涪县','郫县','临邛','严道','广都','新都','宕渠','宣汉','汉昌','阆中','安汉','枳县','临江','永安','涪陵','垫江','乐城','南广','朱提','堂琅','汉阳','邛都','会无','姑复','叶榆','不韦','牂牁','且兰','夜郎','汉嘉','江原','繁县','新繁','广柔','蚕陵','平康','安乡','晋寿','白帝','巫县','朐忍','汉丰','羊渠','南浦'],
    '魏':  ['许昌','陈留','颍川','汝南','宛','谯郡','梁国','陈国','沛国','阳翟','襄城','昆阳','定陵','鄢陵','扶沟','阳夏','柘城','宁陵','睢阳','虞城','下邑','苦县','城父','山桑','蒙县','考城','东昏','平舆','新蔡','定颍','上蔡','新息','召陵','征羌','南顿','长平','西华','扶乐','鄄城','濮阳','范县','东阿','谷城','临邑','卢县','颍阴','长社','新郑','苑陵','中牟','阳武','封丘','酸枣','长垣','山阳','任城','东平','济北','泰山','武原'],
    '吴':  ['建业','吴郡','会稽','柴桑','豫章','庐江','吴县','嘉兴','海盐','余杭','钱塘','富春','山阴','余姚','上虞','句章','鄞县','章安','永宁','松阳','建安','南平','侯官','丹徒','曲阿','毗陵','无锡','阳羡','江乘','秣陵','湖熟','句容','于潜','故鄣','乌程','长城','安吉','原乡','鄱阳','庐陵','皖城','居巢','芜湖','宣城','泾县','丹阳','石城','临城','宁国','怀安','黟县','歙县','始新','新定','寿昌','桐庐','建德','吴兴','临水','安吴'],
    '燕':  ['蓟','涿郡','范阳','良乡','固安','安次','泉州','雍奴','渔阳','潞县','广阳','昌平','军都','密云','狐奴','无终','徐无','俊靡','土垠','右北平','令支','肥如','阳乐','白狼','柳城','昌黎','辽东','襄平','辽阳','辽队','新昌','安市','平郭','汶县','房县','沓氏','乐浪','带方','玄菟','高显','望平','候城','上谷','沮阳','涿鹿','涿县','方城','临渝','海阳','迁民','徒河','无虑','险渎','居就','辽西','绥中','兴城','汤池','安昌','广宁'],
    '赵':  ['邺','南皮','渤海','信都','常山','真定','中山','卢奴','安喜','巨鹿','瘿陶','杨氏','下曲阳','广平','斥丘','阳平','馆陶','邯郸','易阳','清河','甘陵','贝丘','东武城','灵县','平原','高唐','乐陵','厌次','河间','乐成','弓高','武垣','中水','成平','博陵','安平','南和','任县','曲周','曲梁','肥乡','涉县','武安','魏县','元城','斥漳','曲安','平恩','清渊','繁阳','内黄','顿丘','观城','卫县','修武','温县','轵县','沁水','端氏','泫氏'],
    '齐':  ['临淄','北海','下邳','彭城','琅琊','剧县','平寿','营陵','都昌','安丘','淳于','高密','即墨','不其','胶东','莒县','东莞','诸县','姑幕','东武','平昌','广固','济南','东平陵','历城','著县','菅县','梁邹','东朝阳','乐安','博昌','高苑','千乘','利县','蓼城','般阳','广饶','临朐','朱虚','昌安','东莱','掖县','黄县','曲成','牟平','蒙阴','沂水','盖县','莱芜','牟县','平度','长广','挺县','观阳','昌阳','奉高','博县','梁父','嬴县','平陆'],
    '黄巾':['广宗','黑山营','白波谷','葛陂营','波才营','曼成营','赵弘营','韩忠营','程远志营','邓茂营','管亥营','刘辟营','龚都营','裴元绍营','周仓营','张牛角营','卜己营','于毒营','眭固营','白绕营']
  };
  var NATION_PREFIX = {'汉':'han','蜀汉':'shu','吴':'wu','魏':'wei','燕':'yan','赵':'zhao','齐':'qi','黄巾':'hj'};
  function kindOfIdx(i, isHj){
    if(isHj) return i === 0 ? '都城' : (i <= 4 ? '郡城' : '小城');
    if(i === 0) return '都城';
    if(i <= 4) return '州城';
    if(i <= 14) return '郡城';
    if(i <= 34) return '县城';
    return '小城';
  }
  var TALENTS = ['产钱','增粮','增兵'];
  var CITIES = [];
  PLAYABLE_NATIONS.concat(['黄巾']).forEach(function(nat){
    var names = CITY_NAMES[nat], isHj = (nat === '黄巾');
    names.forEach(function(nm, i){
      CITIES.push({c: NATION_PREFIX[nat] + (i < 10 ? '0' : '') + i, n: nm, k: kindOfIdx(i, isHj), nation: nat, idx: i, talent: TALENTS[(i + (isHj ? 1 : 0)) % 3], mg: null});
    });
  });
  var CITY_MAP = {};
  CITIES.forEach(function(c){ CITY_MAP[c.c] = c; });
  function cityIdOf(nat, idx){ var pre = NATION_PREFIX[nat]; return pre + (idx < 10 ? '0' : '') + idx; }

  /* ================= 名将（唯一；只在“刷城”时归降） ================= */
  // 格式：姓名 职业 成长 武 智 统（每国前 12 城各驻 1 名：都城 → 州城 → 郡城）
  var FAMOUS_RAW = {
    '汉': ['皇甫嵩 步 90 88 82 92','朱儁 步 88 84 78 88','卢植 弓 89 78 92 86','董卓 骑 91 92 64 90','吕布 骑 99 100 30 60','华雄 骑 86 90 40 70','张奂 骑 85 80 72 82','段颎 骑 86 82 70 84','李傕 骑 82 84 50 76','郭汜 骑 80 82 48 74','徐荣 步 83 82 74 80','何进 步 78 70 55 80'],
    '蜀汉':['刘备 步 92 76 88 92','关羽 骑 97 97 76 94','张飞 骑 96 98 45 88','赵云 骑 95 96 76 90','马超 骑 94 97 48 86','黄忠 弓 93 95 62 84','诸葛亮 弓 98 62 100 96','庞统 步 90 55 95 84','法正 步 87 50 94 82','姜维 骑 93 92 88 90','魏延 步 90 92 66 86','马岱 骑 84 86 60 78','关平 步 86 88 60 78','关兴 骑 86 86 58 78','张苞 骑 86 88 54 78','王平 步 85 84 70 82','马谡 步 84 50 90 78','廖化 步 82 82 60 76','张翼 步 82 80 62 76','严颜 弓 83 84 64 78'],
    '吴':  ['孙权 步 91 72 88 94','周瑜 弓 95 80 96 92','鲁肃 步 86 55 90 84','吕蒙 步 90 82 88 88','陆逊 弓 94 74 96 92','甘宁 骑 92 95 56 84','太史慈 弓 92 94 64 84','黄盖 步 86 84 70 82','程普 骑 84 82 70 82','周泰 步 85 90 50 78','凌统 步 84 86 58 78','丁奉 弓 83 84 66 76','孙坚 骑 92 94 68 88','孙策 骑 94 95 66 88','徐盛 步 85 84 66 80','潘璋 步 83 82 58 78','朱然 步 84 80 70 80','蒋钦 弓 82 80 62 76','张昭 步 86 40 94 82','顾雍 步 85 35 92 80'],
    '魏':  ['曹操 骑 95 80 94 98','司马懿 步 96 70 99 96','张辽 骑 94 95 80 92','徐晃 步 90 92 72 88','夏侯惇 骑 90 92 66 86','夏侯渊 骑 91 93 60 86','张郃 骑 90 90 78 88','典韦 步 88 96 40 76','许褚 步 88 97 38 76','郭嘉 弓 92 45 98 82','荀彧 步 90 40 97 88','曹仁 步 88 88 70 88','乐进 步 88 90 60 82','于禁 步 88 88 68 84','李典 步 85 82 74 80','庞德 骑 90 94 56 82','曹洪 骑 84 86 52 78','曹真 骑 86 84 70 84','荀攸 弓 86 45 95 80','贾诩 步 88 40 96 84'],
    '燕':  ['公孙瓒 骑 90 90 70 88','严纲 骑 80 82 52 74','田楷 步 78 74 64 76','单经 骑 77 78 56 72','邹丹 步 76 74 58 72','关靖 步 78 60 82 76','公孙越 骑 76 78 54 72','公孙范 骑 75 76 52 70','田畴 步 80 64 86 78','鲜于辅 骑 79 78 66 76','阎柔 骑 80 80 64 76','齐周 步 73 70 60 70','田豫 步 84 82 80 82','公孙度 步 86 82 74 86','公孙康 骑 82 82 62 78','公孙恭 步 78 70 66 74','刘虞 步 82 60 84 84','鲜于银 骑 76 78 56 72','王松 步 76 74 56 72','阎志 骑 75 76 54 72'],
    '赵':  ['袁绍 步 90 80 82 92','颜良 骑 88 94 42 76','文丑 骑 88 93 44 76','高览 步 84 86 60 80','审配 步 82 62 86 82','沮授 步 84 50 92 84','田丰 步 84 45 94 82','许攸 步 80 44 88 76','麹义 弓 84 82 76 82','淳于琼 骑 76 74 50 72','吕旷 骑 76 76 52 70','吕翔 骑 75 74 50 70','袁尚 骑 82 84 60 78','袁熙 骑 80 78 60 76','袁谭 步 80 80 58 76','高干 步 82 82 64 78','郭图 步 80 45 88 76','辛评 步 80 40 86 76','牵招 步 82 82 70 80','张南 骑 76 78 50 72'],
    '齐':  ['陶谦 步 80 66 76 84','孔融 步 78 40 86 76','高顺 步 87 90 66 84','陈宫 步 84 56 92 82','臧霸 步 84 86 66 82','陈登 步 82 56 90 82','张闿 骑 74 76 50 68','曹豹 骑 72 72 46 68','侯成 骑 74 76 48 68','宋宪 骑 74 76 48 68','魏续 骑 73 74 46 68','陈珪 步 77 40 86 74','张超 步 78 76 60 74','孙观 步 80 82 58 76','尹礼 步 78 80 56 74','吴敦 骑 76 78 52 72','昌豨 步 78 80 54 74','武安国 步 80 82 52 74','王朗 步 80 50 86 78','笮融 步 78 76 60 74'],
    '黄巾':['张角 弓 90 60 94 90','张宝 步 82 70 78 80','张梁 步 80 74 68 78','波才 步 78 78 54 74','张曼成 步 78 80 50 74','赵弘 弓 76 72 58 72','韩忠 步 75 74 52 70','管亥 骑 80 86 40 72']
  };
  var FAMOUS = {};       // name -> {name, cls, growth, wu, zhi, tong}
  var FAMOUS_ORDER = [];
  // 名将“客居”他国：蜀汉将 → 驻魏城；魏将 → 驻吴城；吴将 → 驻蜀汉城；燕↔赵、赵↔齐、齐↔燕；汉将 → 驻黄巾 0–11 城；黄巾将 → 驻黄巾 12–19 城
  // 这样每个玩家都能打到“本国名将”（流落在别国/黄巾），且黄巾 20 城住满 汉+黄巾 20 员名将（人人可讨）
  var FAMOUS_HOST = {'汉':'黄巾', '蜀汉':'魏', '魏':'吴', '吴':'蜀汉', '燕':'赵', '赵':'齐', '齐':'燕', '黄巾':'黄巾'};
  PLAYABLE_NATIONS.concat(['黄巾']).forEach(function(nat){
    var host = FAMOUS_HOST[nat];
    FAMOUS_RAW[nat].forEach(function(line, i){
      var p = line.split(' ');
      var f = {name:p[0], cls:p[1], growth:+p[2], wu:+p[3], zhi:+p[4], tong:+p[5], nation:nat};
      FAMOUS[f.name] = f; FAMOUS_ORDER.push(f.name);
      var ct = CITY_MAP[cityIdOf(host, (host === '黄巾' && nat === '黄巾') ? i + 12 : i)];
      if(ct) ct.mg = f.name;
    });
  });

  /* ================= v5.4 黄巾：无上限单页（手动拨等级，1 级起，上=降 / 下=升） / 资源点（5 类 × 40 坑，占领限时 1 小时） ================= */
  var BANDIT_ROWS = ['幽州','冀州','并州','凉州','司隶','豫州','兖州','徐州','荆州','扬州'];
  var BANDIT_PAGE = 12;       // 单页营地数（不再有 10×10 矩阵、不再有等级上限）
  var BANDIT_LV_MIN = 1;
  // v5.8 黄巾数值：等级上限 30；每级兵力 ×1.22（原 1.3）；每 3 级跨一个兵种等级，队数随阶 1→5
  var BANDIT_BASE = 150;      // 1 级每队兵力
  var BANDIT_GROW = 1.22;     // 每升 1 级，每队兵力 ×1.22（30 级单队 ≈ 4.8 万）
  var BANDIT_TIER_UNITS = {
    1: ['民兵', '弓兵', '轻骑兵'],
    2: ['轻步兵', '弩兵', '重骑兵'],
    3: ['重步兵', '强弩兵', '铁骑兵'],
    4: ['近卫兵', '弩骑兵', '骁骑兵']
  };
  // v5.8 资源点：5 类 × 40 坑；每秒产出 = 等级 × per（下调到合理量级）
  // v5.18：资源点改为「占领 1 小时内的总储量」制（挖完即枯竭，重归黄巾换新矿）
  var RES_TYPES = {
    food: {name:'粮田', ch:'粮', total:24000},
    copper: {name:'铜矿', ch:'铜', total:12000},
    stone_enh: {name:'强化石矿', ch:'强化石', total:24},
    stone_amp: {name:'增幅石矿', ch:'增幅石', total:8},
    gold: {name:'金矿', ch:'黄金', total:6},
  };
  var RES_ORDER = ['food','copper','stone_enh','stone_amp','gold'];
  var RES_N = 40;                    // 资源点坑位 40 个
  var RES_LEVEL_MAX = 5;             // 资源点等级 1–5
  var RES_HOLD_MS = 3600 * 1000;     // 占领持续时间：1 小时
  // v5.8 统一战利品标准（打城 / 剿黄巾 / 夺资源点 同一套）：按「歼敌战力 = Σ 兵力 × 兵种等级」结算（系数下调防爆）
  var LOOT_STD = {copper:1, food:1.5, rep:0.05, gold:0.002};
  // v5.8 黄金消耗：兵营强化（20 阶封顶，每阶 ×1.3）/ 武将转生（3 次封顶，倍率 ×1.5^re，费用 500×3^re）
  var BARRACK_ENH_STEP = 0.10;      // 每强化 1 阶：该系兵种基础属性（攻/防/血）+10%（上限 20 阶）
  var BARRACK_ENH_BASE = 40;        // 第 1 阶 40 黄金
  var BARRACK_ENH_GROW = 1.3;       // 每阶 ×1.3（20 阶合计 ≈ 25,100 黄金）
  var REBIRTH_BASE = 500;           // 第 1 次转生 500 黄金
  var REBIRTH_GROW = 3;             // 每次 ×3（500 / 1500 / 4500）
  var REBIRTH_MULT_GROW = 1.5;      // 每次转生属性 ×1.5（最高 ×3.375）
  // v5.8 黄巾守将三维：55 × 1.10^(lv−1)（30 级 ≈ 872）
  var BANDIT_GEN_BASE = 55, BANDIT_GEN_GROW = 1.10;
  var BANDIT_COUNT_CAP = 1e300;     // 兵力/三维上限：防 double 溢出成 Infinity（配合「大数」显示）
  var EXP_PER_LV2 = 40;             // v5.7 战斗经验 = 40 × 等效等级²（约一仗升一级；不再按兵力线性 → 不会一仗升几千级）
  var POP_BUFF_KEYS = ['yanwu','qiangbing','jiangyin'];

  /* ================= 小工具 · v5.7 大数显示（万 / 亿 / 兆 / 京 …） =================
     万进制：1万=1e4、1亿=1e8、1兆=1e12 … 每级 ×1e4；1e72=大数，再往上用 1.23e80 记法；∞ 显示 ∞。
     <1万 仍按千分位（3,480），与旧版一致。 */
  var BIG_UNITS = [[1e4,'万'],[1e8,'亿'],[1e12,'兆'],[1e16,'京'],[1e20,'垓'],[1e24,'秭'],[1e28,'穰'],[1e32,'沟'],[1e36,'涧'],[1e40,'正'],[1e44,'载'],[1e48,'极'],[1e52,'恒河沙'],[1e56,'阿僧祇'],[1e60,'那由他'],[1e64,'不可思议'],[1e68,'无量'],[1e72,'大数']];
  function fmtTrim(v){
    var s = (Math.round(v * 100) / 100).toFixed(2);
    return s.replace(/\.?0+$/, '');
  }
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
  function fmtRate(n){ n = Number(n) || 0; return Math.abs(n) >= 1e4 ? fmt(n) : (Math.round(n * 10) / 10).toFixed(1); }
  function clone(o){ return JSON.parse(JSON.stringify(o)); }
  function clamp(v, a, b){ return Math.max(a, Math.min(b, v)); }
  function nowOf(nowMs){ return (nowMs === undefined || nowMs === null) ? Date.now() : nowMs; }
  function pushLog(S, text, cls){
    S.logs.push({text: text, cls: cls || 'l-sys'});
    if(S.logs.length > 300) S.logs.splice(0, S.logs.length - 300);
  }
  function rnd(S){ S.rngSeed = (Math.imul(S.rngSeed || 20261226, 1664525) + 1013904223) >>> 0; return S.rngSeed / 4294967296; }
  function pick(S, arr){ return arr[Math.floor(rnd(S) * arr.length) % arr.length]; }
  function isMine(S, cityId){ return !!(S && S.player && S.cityState[cityId] && S.cityState[cityId].owner === S.player.nation); }
  function citiesOfNation(nat){ return CITIES.filter(function(c){ return c.nation === nat; }); }
  function nationsOfPlayer(S){ return S && S.player ? S.player.nation : null; }

  /* ================= 新开局（先选 君主名 + 国家） ================= */
  // v5.5：封地只留 书院 + 四大兵营（共 5 格，每格限 1 座）；不再有资源建筑 / 大厅 / 开封地
  var INIT_BUILDINGS = [['school',2],['inf',4],['arc',4],['cav',4],['cha',4]];
  function newGame(nowMs, opts){
    var now = nowOf(nowMs);
    opts = opts || {};
    var name = String(opts.name || '').trim().slice(0, 8) || '无名';
    var nation = (PLAYABLE_NATIONS.indexOf(opts.nation) >= 0) ? opts.nation : '汉';
    var home = cityIdOf(nation, 0);
    var slots = INIT_BUILDINGS.map(function(b){ return {type:b[0], lv:b[1]}; });
    for(var i = slots.length; i < SLOTS; i++) slots.push(null);
    var techs = {}, troops = {}, wounded = {}, items = {};
    TECH_ORDER.forEach(function(k){ techs[k] = 0; });
    UNIT_ORDER.forEach(function(u){ troops[u] = 0; wounded[u] = 0; });
    ITEM_ORDER.forEach(function(k){ items[k] = 0; });
    var cityState = {};
    CITIES.forEach(function(c){
      var k = CITY_KINDS[c.k];
      cityState[c.c] = {owner: c.nation, wall: k.wall, wallMax: k.wall, wallMaxBonus: +(k.wall / 20000 * 0.01).toFixed(4), gov: null, taxAt: 0};
    });
    var S = {
      ver: 3, rngSeed: 20261226, lastTick: now, home: home,
      player: {name: name, nation: nation},
      ruler: {name: name, rep: 0},
      gold: 300,
      res: {food: 3000, copper: 3000},
      items: items, buffs: {yanwu:0, qiangbing:0, jiangyin:0},
      barrackEnh: {inf:0, arc:0, cav:0, cha:0},
      fiefs: [{city: home, slots: slots, job: null, rq: []}], cur: 0,
      recruitQ: [], recruitDoneAt: 0, research: null,
      techs: techs, troops: troops, wounded: wounded,
      cityState: cityState,
      bandits: [], banditLv: 1, banditKills: 0, banditSel: null,
      resources: [], acc: {enh:0, amp:0, gold:0},
      famousTaken: {}, famousPending: [],
      expeditions: [], battleQueue: [], lastOutcome: null, logs: [],
      tab: 'fief', expTab: 'bandit', cityPage: 0, resPage: 0, sel: 0, mapSel: home, mapPage: 0, mapNation: nation, cityNation: null,
      exp: null, formation: [], armies: [], armySeq: 1, expSeq: 1, genSeq: 1, generals: [], captives: [], equips: [], equipSeq: 1, bagSel: null, gems: {}, tactic: {inf:0, arc:0, cav:0, cha:0}, siegeLv: 0, equipDex: {}, nat: {}, natPts: 0, titles: {}, taxN: 0, quests: null, lastSeenAt: 0, banditBest: 1,
      tavern: {list: [], cdUntil: 0},
      cycle: 1, emperor: {won: false, at: 0, cycle: 1}, stats: {wins: 0, losses: 0}
    };
    S.bandits = genBanditPage(S, S.banditLv);
    S.resources = genResources(S);
    S.troops['民兵'] = 400; S.troops['轻步兵'] = 200; S.troops['弓兵'] = 150;
    S.items.chest_bronze = 1; S.items.stone_enh = 2;
    rollEquip(S, 1, 1, 'weapon');
    rollEquip(S, 1, 1, 'armor');
    S.generals.push(mkGeneral('张顺', '步', 72, 78, 82, 70, S));
    S.generals.push(mkGeneral('王虎', '弓', 86, 62, 70, 72, S));
    S.tavern = rollTavern(S);
    pushLog(S, '【开局】' + name + ' 于 ' + NATIONS[nation].name + '·' + CITY_MAP[home].n + ' 起兵。', 'l-ok');
    return S;
  }

  /* ================= 武将 / 突破 / 酒馆 ================= */
  var GEN_NAMES = ['张顺','李敢','赵统','孙朗','陈武','马忠','张翼','关索','孙乾','简雍','糜芳','李典','曹真','曹休','王双','郝昭','郭淮','文聘','李通','朱灵','田豫','牵招','陈到','张嶷','句扶','吴懿','雷铜','孟达','张任','张南','焦触','胡车儿','张绣','成廉','曹性','潘凤','俞涉','纪灵','张勋','桥蕤','李丰','陈兰','雷薄','邢道荣','刘贤','巩志','金旋','韩玄','杨龄','霍峻','蒋琬','费祎','董允','郭攸之','向宠','彭脱','卜己','张牛角','张燕','于毒','眭固','白绕','刘封','傅士仁','糜竺','孙静','吴景','徐琨','全柔','贺齐','董袭','凌操','是仪','胡综','薛综','严峻','程秉','阚泽','陆绩','张温','吾粲','朱据','孙韶','孙桓','徐详','是仪','杜袭','赵俨','辛毗','杨阜','高堂隆','华歆','王朗','钟繇','陈群','满宠','田畴','卫兹','鲍信','乔瑁','王匡','张邈','张超','许汜','王楷'];
  var CLS_LIST = ['步', '步', '弓', '弓', '骑', '骑', '勇'];

  // v5.6：武将三维改为「底账 + 动态公式」——mkGeneral 只记天赋底子(talent) 与累计升级次数(lvN)，三维由 recalcGen 派生；
  // 转生倍率 2^re 不再烘焙进数值，而是 genWu/genZhi/genTong 实时相乘 → 升级/突破/兵书/转生的先后顺序不影响最终属性。
  function mkGeneral(name, cls, wu, zhi, tong, growth, S, famous){
    var g = {id: 'g' + (S.genSeq++), name: name, cls: cls, wu: 0, zhi: 0, tong: 0,
             lv: 1, exp: 0, growth: Math.round(growth), bt: 0, btLuck: 0, re: 0, state: 'idle', equip: {weapon:null, armor:null, mount:null},
             talent: {wu: Math.max(1, Math.round(wu)), zhi: Math.max(1, Math.round(zhi)), tong: Math.max(1, Math.round(tong))},
             lvN: 0, lvB: {wu:0, zhi:0, tong:0}, btB: {wu:0, zhi:0, tong:0}, bkB: {wu:0, zhi:0, tong:0}};   // v5.4：btB=突破累计、bkB=兵书累计；v5.6：talent=天赋底、lvN=累计升级次数（转生不清零）
    g.med = 0;   // v5.38：医（降低士兵阵亡率）
    if(famous) g.famous = true;
    return recalcGen(g);
  }
  function genById(S, id){ for(var i = 0; i < S.generals.length; i++) if(S.generals[i].id === id) return S.generals[i]; return null; }
  function famousOwned(S, name){ return (S.generals || []).some(function(g){ return g.name === name && g.famous; }); }
  function famousNameTaken(S, name){
    if(!name || S.famousTaken[name]) return true;
    if(famousOwned(S, name)) return true;
    if((S.captives || []).some(function(c){ return c.famous === name; })) return true;
    return (S.famousPending || []).some(function(p){ return p.name === name; });
  }
  function mkFamous(S, name){
    var f = FAMOUS[name]; if(!f) return null;
    return mkGeneral(f.name, f.cls, f.wu, f.zhi, f.tong, f.growth, S, true);
  }
  function canClaimFamous(S, name){
    var p = (S.famousPending || []).filter(function(x){ return x.name === name; })[0];
    if(!p) return {ok:false, reason:'没有待招的名将'};
    if(S.generals.length >= genCap(S)) return {ok:false, reason:'将领名额已满 ' + S.generals.length + '/' + genCap(S) + '（君主每升 2 级 +1，商城管【将印】可再 +1）'};
    return {ok:true};
  }
  function claimFamous(S, name){
    var r = canClaimFamous(S, name); if(!r.ok) return r;
    var g = mkFamous(S, name); if(!g) return {ok:false, reason:'名将数据缺失'};
    S.famousPending = S.famousPending.filter(function(x){ return x.name !== name; });
    S.generals.push(g);
    pushLog(S, '【名将归降】' + genTagText(g) + ' 加入我军（成长 ' + g.growth + '，武 ' + g.wu + ' 智 ' + g.zhi + ' 统 ' + g.tong + '）', 'l-ok');
    return {ok:true, gid:g.id};
  }
  /* ================= v4.1 俘虏营：阵擒 / 城破被俘 → 押入营中 → 劝降（铜钱 + 几率，失败涨归心）/ 释放 ================= */
  var CAPTIVE_TAME_STEP = 0.15;
  function captiveById(S, cid){ var a = S.captives || []; for(var i = 0; i < a.length; i++) if(a[i].id === cid) return a[i]; return null; }
  function captiveRate(S, cap){
    if(!cap) return 0;
    var base = cap.famous ? 0.25 : 0.55;
    var r = base + (rulerLevel(S) - 1) * 0.03 + (cap.tame || 0) * CAPTIVE_TAME_STEP;
    return Math.max(0.05, Math.min(0.98, r));
  }
  function captiveCost(S, cap){ if(!cap) return 0; return cap.famous ? (1200 + (cap.lv || 1) * 80) : (150 + (cap.lv || 1) * 60); }
  function captureFamous(S, name, from){
    var f = FAMOUS[name]; if(!f) return null;
    S.captives = S.captives || [];
    if(famousNameTaken(S, name)) return null;
    var cap = {id:'c' + (S.genSeq++), name:f.name, cls:f.cls, wu:f.wu, zhi:f.zhi, tong:f.tong, lv:1, growth:f.growth, famous:f.name, tame:0, from:from || '', at:Date.now()};
    S.captives.push(cap);
    S.famousTaken[name] = 1;
    S.famousPending = (S.famousPending || []).filter(function(p){ return p.name !== name; });
    return cap;
  }
  function captureEnemy(S, e, from){
    S.captives = S.captives || [];
    var lv = e.lv || 1;
    var cap = {id:'c' + (S.genSeq++), name:e.name, cls:e.cls, wu:Math.round(e.wu), zhi:Math.round(e.zhi), tong:Math.round((e.wu + e.zhi) / 2), lv:lv,
               growth: Math.max(45, Math.min(78, 40 + lv)), tame:0, from:from || '', at:Date.now()};
    S.captives.push(cap);
    return cap;
  }
  function canPersuade(S, cid){
    var cap = captiveById(S, cid);
    if(!cap) return {ok:false, reason:'俘虏不存在'};
    var cost = captiveCost(S, cap);
    if(S.generals.length >= genCap(S)) return {ok:false, reason:'将领名额已满 ' + S.generals.length + '/' + genCap(S) + '（先遣散或将印 +1）', cap:cap, cost:cost};
    if((S.res.copper || 0) < cost) return {ok:false, reason:'铜钱不足（需 ' + fmt(cost) + '）', cap:cap, cost:cost};
    return {ok:true, cap:cap, cost:cost, rate:captiveRate(S, cap)};
  }
  function persuadeCaptive(S, cid){
    var r = canPersuade(S, cid); if(!r.ok) return r;
    var cap = r.cap, pct = Math.round(r.rate * 100) + '%';
    S.res.copper -= r.cost;
    if(rnd(S) < r.rate){
      var g = mkGeneral(cap.name, cap.cls, cap.wu, cap.zhi, cap.tong, cap.growth, S, !!cap.famous);
      g.lv = cap.lv || 1;
      S.captives = S.captives.filter(function(x){ return x.id !== cid; });
      S.generals.push(g);
      if(cap.famous) S.famousTaken[cap.famous] = 1;
      pushLog(S, '【劝降】' + (cap.famous ? '名将 ' : '') + genTagText(g) + ' 归顺我军（Lv' + g.lv + ' 成长 ' + g.growth + ' 武 ' + g.wu + ' 智 ' + g.zhi + ' 统 ' + g.tong + '）', 'l-ok');
      return {ok:true, success:true, gid:g.id, name:g.name, rate:r.rate, cost:r.cost};
    }
    cap.tame = (cap.tame || 0) + 1;
    pushLog(S, '【劝降】' + genTagText(cap) + ' 不从（本次 ' + pct + ' 未成），押回营中看管，归心渐动（下次 ' + Math.round(captiveRate(S, cap) * 100) + '%）', 'l-sys');
    return {ok:true, success:false, name:cap.name, rate:r.rate, nextRate:captiveRate(S, cap), cost:r.cost};
  }
  function releaseCaptive(S, cid){
    var cap = captiveById(S, cid);
    if(!cap) return {ok:false, reason:'俘虏不存在'};
    S.captives = S.captives.filter(function(x){ return x.id !== cid; });
    if(cap.famous) delete S.famousTaken[cap.famous];
    pushLog(S, '【释放】' + (cap.famous ? '名将 ' : '') + genTagText(cap) + ' 被放归' + (cap.famous ? '（若其故城仍在他国手中，日后再讨仍可再擒）' : ''), 'l-sys');
    return {ok:true, name:cap.name};
  }
  /* ================= v5.8 装备系统：6 色品质 · 装备等级(≤30) · 强化(≤+15) · 增幅(≤5 重) · 穿戴/卸下/丢弃 =================
   品质倍率：白1 / 绿1.5 / 蓝2 / 紫2.5 / 橙3 / 红4
   部位→属性：武器→武力，铠甲→智力，马→统帅；白装 Lv1 基础：武器 6 / 铠甲 4 / 马 9
   属性公式：round( 基础 × (1 + 0.15×(等级−1)) × 品质倍率 × (1 + 0.08×强化次数) × (1 + 0.08×增幅重数) )
   装备等级 = 掉落它的黄巾等级（上限 30） */
  var EQUIP_SLOTS = ['weapon','armor','mount'];
  var EQUIP_SLOT_NAME = {weapon:'武器', armor:'铠甲', mount:'马'};
  var EQUIP_ATTR = {weapon:'wu', armor:'zhi', mount:'tong'};
  var EQUIP_BASE = {weapon:6, armor:4, mount:9};
  var EQUIP_HP_BASE = {weapon:200, armor:600, mount:300};   // v5.38：装备另给士兵生命（数值=同公式）
  var EQUIP_LV_STEP = 0.15, EQUIP_ENH_STEP = 0.08, EQUIP_AMP_STEP = 0.08;
  // v5.39：强化每级加成随品质上升（白 5% / 绿 6% / 蓝 7% / 紫 8% / 橙 10% / 红 12%）
  var EQUIP_ENH_STEP_Q = [null, 0.05, 0.06, 0.07, 0.08, 0.10, 0.12];
  function enhStepOf(e){ return EQUIP_ENH_STEP_Q[Math.max(1, Math.min(6, (e && e.q) || 1))] || EQUIP_ENH_STEP; }
  var EQUIP_Q = [null,
    {name:'白', mult:1, pw:0}, {name:'绿', mult:1.5, pw:1}, {name:'蓝', mult:2, pw:2},
    {name:'紫', mult:2.5, pw:3}, {name:'橙', mult:3, pw:4}, {name:'红', mult:4, pw:5}];
  /* v5.10 装备词条：紫及以上装备附带词条（穿戴后全军生效）；橙 1 条、红 2 条 */
  var EQUIP_AFFIX = [
    {id:'atk', name:'锋锐', desc:'全军士兵攻击 +2%', step:0.02},
    {id:'def', name:'坚守', desc:'全军士兵防御 +2%', step:0.02},
    {id:'hp',  name:'铁骨', desc:'全军士兵生命 +2%', step:0.02}
  ];
  function affixOf(id){ for(var i = 0; i < EQUIP_AFFIX.length; i++) if(EQUIP_AFFIX[i].id === id) return EQUIP_AFFIX[i]; return null; }
  function equipAffixText(e){ return (e && e.affixes && e.affixes.length) ? e.affixes.map(function(id){ var a = affixOf(id); return a ? a.name : id; }).join('·') : ''; }
  var EQUIP_NAMES = {
    weapon: ['铁剑','钢刀','青釭剑','龙胆亮银枪','方天画戟','轩辕剑'],
    armor: ['布甲','皮甲','铁叶甲','明光铠','兽面吞头铠','天蚕宝甲'],
    mount: ['黄骠马','西凉马','大宛良驹','照夜玉狮子','赤兔','的卢']
  };
  var MED_MAX = 55;   // v5.39：医 上限（阵亡率最低降到 5%）
  var AMP_MAX = 999, AMP_STEP = EQUIP_AMP_STEP;     // v5.25：增幅无上限（每重 +8%）
  function equipById(S, eid){ var a = S.equips || []; for(var i = 0; i < a.length; i++) if(a[i].id === eid) return a[i]; return null; }
  function equipAttrName(e){ return EQUIP_SLOT_NAME[e.slot] ? (EQUIP_ATTR[e.slot] === 'wu' ? '武' : (EQUIP_ATTR[e.slot] === 'zhi' ? '智' : '统')) : ''; }
  function equipStats(e){
    if(!e || !EQUIP_BASE[e.slot]) return {wu:0, zhi:0, tong:0, hp:0};
    var qm = (EQUIP_Q[e.q] || EQUIP_Q[1]).mult, lv = Math.min(EQUIP_LV_MAX, Math.max(1, e.lv || 1));
    var enh = Math.min(EQUIP_ENH_MAX, Math.max(0, e.enh || 0)), amp = Math.min(AMP_MAX, Math.max(0, e.amp || 0));
    var es = enhStepOf(e);
    var val = Math.ceil(EQUIP_BASE[e.slot] * (1 + EQUIP_LV_STEP * (lv - 1)) * qm * (1 + es * enh) * (1 + EQUIP_AMP_STEP * amp) - 1e-9);
    var k = EQUIP_ATTR[e.slot];
    var hval = Math.ceil(EQUIP_HP_BASE[e.slot] * (1 + EQUIP_LV_STEP * (lv - 1)) * qm * (1 + es * enh) * (1 + EQUIP_AMP_STEP * amp) - 1e-9);
    return {wu: k === 'wu' ? val : 0, zhi: k === 'zhi' ? val : 0, tong: k === 'tong' ? val : 0, hp: hval};
  }
  function equipLabel(e){
    if(!e) return '';
    var af = equipAffixText(e), gt = equipGemText(e);
    return (EQUIP_Q[e.q || 1] ? EQUIP_Q[e.q || 1].name : '白') + '·' + (e.name || '') + ' Lv' + Math.max(1, e.lv || 1) + (e.enh ? ('+' + e.enh) : '') + (e.amp ? (' 增幅' + e.amp + '重') : '') + (af ? (' [' + af + ']') : '') + (gt ? (' 镶:' + gt) : '');
  }
  // 掉落品质权重：随等级缓慢升品质（高等级更容易出紫/橙/红），但低级也可能一发入魂出红（刷宝）
  function rollEquipQ(S, lv){
    lv = Math.max(1, lv || 1);
    var w = [];
    w[1] = Math.max(6, 100 - lv * 4);
    w[2] = Math.max(8, 60 - lv * 2);
    w[3] = 30 + lv * 0.6;
    w[4] = 10 + lv * 0.8;
    w[5] = 2 + lv * 0.5;
    w[6] = 0.5 + lv * 0.25;
    var tot = 0, i; for(i = 1; i <= 6; i++) tot += w[i];
    var r = rnd(S) * tot;
    for(i = 1; i <= 6; i++){ r -= w[i]; if(r <= 0) return i; }
    return 1;
  }
  // rollEquip(S, qMin, qMax, slotForce, lvForce)：qMin/qMax 可指定品质区间（宝箱用）；省略则按等级随机品质
  function rollEquip(S, qMin, qMax, slotForce, lvForce){
    if(!S.equips) S.equips = [];
    if(!S.equipSeq) S.equipSeq = S.equips.length + 1;
    var lv = Math.min(EQUIP_LV_MAX, Math.max(1, Math.floor(lvForce || 1)));
    var q;
    if(qMax === null || qMax === undefined){
      q = rollEquipQ(S, lv);
      if(qMin) q = Math.max(qMin, q);
    } else {
      qMin = Math.max(1, Math.min(6, qMin || 1)); qMax = Math.min(6, Math.max(qMin, qMax));
      q = qMin + Math.min(qMax - qMin, Math.floor(rnd(S) * (qMax - qMin + 1)));
    }
    var slot = EQUIP_SLOTS.indexOf(slotForce) >= 0 ? slotForce : EQUIP_SLOTS[Math.floor(rnd(S) * EQUIP_SLOTS.length) % EQUIP_SLOTS.length];
    var e = {id:'e' + (S.equipSeq++), slot:slot, q:q, lv:lv, name:EQUIP_NAMES[slot][q - 1], enh:0, amp:0, owner:null, affixes: [], gems: []};
    if(!S.equipDex) S.equipDex = {}; if(!S.equipDex[q]) S.equipDex[q] = 1;   // v5.12 装备品质图鉴
    // v5.10 词条：紫以上有 1 条（红装 2 条，不重复）
    if(q >= 4){
      var picks = EQUIP_AFFIX.map(function(a){ return a.id; });
      e.affixes.push(picks.splice(Math.floor(rnd(S) * picks.length), 1)[0]);
      if(q >= 6 && picks.length) e.affixes.push(picks.splice(Math.floor(rnd(S) * picks.length), 1)[0]);
    }
    S.equips.push(e);
    return e;
  }
  // 黄巾掉落：装备等级 = 黄巾等级，部位随机、品质按等级随机
  function dropEquipByLv(S, lv){ return rollEquip(S, 0, null, null, lv); }
  /* ================= v5.12 宝石系统（镶嵌 · 合成） =================

     3 种宝石 × 5 级：破军石（全军士兵攻击 +1%/级）/ 玄甲石（防御 +1%/级）/ 长生石（生命 +1%/级），穿戴后全军生效。

     宝石孔随装备品质：白 0 / 绿 1 / 蓝 1 / 紫 2 / 橙 2 / 红 3；镶嵌免费、可随时卸下放回背包。

     合成：3 颗同种同级 → 1 颗高一级（Lv5 封顶）。掉落：黄巾 / 天公营 / 破城，等级随目标等级走。 */

  var GEMS = [

    {id:'atk', name:'破军石', attr:'攻'},

    {id:'def', name:'玄甲石', attr:'防'},

    {id:'hp',  name:'长生石', attr:'血'}

  ];

  var GEM_MAX = 5, GEM_STEP = 0.01, GEM_COMBINE_N = 3;

  var GEM_SLOTS = [0, 0, 1, 1, 2, 2, 3];      // 索引 = 品质 1..6

  function gemOf(id){ for(var i = 0; i < GEMS.length; i++) if(GEMS[i].id === id) return GEMS[i]; return null; }

  function gemKey(id, lv){ return id + lv; }

  function gemParse(k){

    var m = /^([a-z]+)([0-9]+)$/.exec(String(k || ''));

    if(!m) return null;

    var g = gemOf(m[1]), lv = +m[2];

    if(!g || !(lv >= 1 && lv <= GEM_MAX)) return null;

    return {id:g.id, lv:lv, def:g};

  }

  function gemName(k){ var p = gemParse(k); return p ? (p.def.name + ' Lv' + p.lv) : ''; }

  function gemStep(lv){ return Math.max(0, Math.min(GEM_MAX, lv | 0)) * GEM_STEP; }

  function gemLvFor(lv){ return Math.max(1, Math.min(GEM_MAX, Math.ceil((lv || 1) / 6))); }

  function addGem(S, id, lv, n){

    if(!S.gems) S.gems = {};

    var k = gemKey(id, lv);

    S.gems[k] = (S.gems[k] || 0) + (n || 1);

    return k;

  }

  function gemCount(S, k){ return (S.gems && S.gems[k]) || 0; }

  function gemList(S){

    var out = [];

    GEMS.forEach(function(g){

      for(var lv = 1; lv <= GEM_MAX; lv++){

        var k = gemKey(g.id, lv), n = gemCount(S, k);

        if(n < 1) continue;

        out.push({k:k, id:g.id, lv:lv, n:n, name:g.name, attr:g.attr, step:Math.round(gemStep(lv) * 100),

          canCombine: lv < GEM_MAX && n >= GEM_COMBINE_N, nextKey: lv < GEM_MAX ? gemKey(g.id, lv + 1) : '',

          nextName: lv < GEM_MAX ? (g.name + ' Lv' + (lv + 1)) : ''});

      }

    });

    return out;

  }

  function gemSlotsOf(e){ return GEM_SLOTS[Math.max(1, Math.min(6, (e && e.q) || 1))]; }

  function equipGemText(e){

    return (e && e.gems && e.gems.length) ? e.gems.map(function(k){ return gemName(k); }).join('·') : '';

  }

  function canSocketGem(S, eid, k){

    var e = equipById(S, eid); if(!e) return {ok:false, reason:'无此装备'};

    var g = gemParse(k); if(!g) return {ok:false, reason:'无此宝石'};

    if(!e.gems) e.gems = [];

    if(e.gems.length >= gemSlotsOf(e)) return {ok:false, reason:'宝石孔已满（' + gemSlotsOf(e) + ' 孔）'};

    if(gemCount(S, k) < 1) return {ok:false, reason:'宝石不足'};

    return {ok:true, slot: gemSlotsOf(e) - e.gems.length};

  }

  function socketGem(S, eid, k){

    var r = canSocketGem(S, eid, k); if(!r.ok) return r;

    var e = equipById(S, eid);

    S.gems[k] -= 1; if(S.gems[k] <= 0) delete S.gems[k];

    e.gems.push(k);

    pushLog(S, '【镶嵌】' + equipLabel(e) + ' 镶上 ' + gemName(k) + '（' + e.gems.length + '/' + gemSlotsOf(e) + ' 孔）', 'l-ok');

    return {ok:true, eid:eid, gem:k};

  }

  function unsocketGem(S, eid, idx){

    var e = equipById(S, eid); if(!e) return {ok:false, reason:'无此装备'};

    if(!e.gems || !e.gems[idx]) return {ok:false, reason:'该孔没有宝石'};

    var k = e.gems.splice(idx, 1)[0], gp = gemParse(k);

    addGem(S, gp.id, gp.lv, 1);

    pushLog(S, '【卸宝石】' + equipLabel(e) + ' 卸下 ' + gemName(k) + '，放回背包', 'l-sys');

    return {ok:true, gem:k};

  }

  function canCombineGem(S, k){

    var p = gemParse(k); if(!p) return {ok:false, reason:'无此宝石'};

    if(p.lv >= GEM_MAX) return {ok:false, reason:'已是最高级（Lv' + GEM_MAX + '）'};

    if(gemCount(S, k) < GEM_COMBINE_N) return {ok:false, reason:'需 ' + GEM_COMBINE_N + ' 颗同种同级'};

    return {ok:true, next: gemKey(p.id, p.lv + 1)};

  }

  function combineGem(S, k){

    var r = canCombineGem(S, k); if(!r.ok) return r;

    S.gems[k] -= GEM_COMBINE_N; if(S.gems[k] <= 0) delete S.gems[k];

    var p = gemParse(k); addGem(S, p.id, p.lv + 1, 1);

    pushLog(S, '【合宝石】' + GEM_COMBINE_N + ' 颗 ' + gemName(k) + ' → ' + gemName(r.next), 'l-ok');

    return {ok:true, gem:r.next};

  }

  function rollGem(S, lv){

    var g = GEMS[Math.floor(rnd(S) * GEMS.length) % GEMS.length];

    return addGem(S, g.id, Math.max(1, Math.min(GEM_MAX, lv || 1)), 1);

  }

  function equipGemBonus(S){

    var b = {atk:0, def:0, hp:0};

    (S.equips || []).forEach(function(e){

      if(!e.owner || !e.gems || !e.gems.length) return;

      e.gems.forEach(function(k){ var p = gemParse(k); if(p) b[p.id] += gemStep(p.lv); });

    });

    return b;

  }



  /* ================= v5.12 装备套装（同品质三件套） =================

     同一武将 武器 / 铠甲 / 马 三部位都穿同品质（绿及以上）→ 全军 攻/防/血 各 +1% × 品质（红装套 +6%）。 */

  function equipSetOf(S, g){

    if(!g || !g.equip) return 0;

    var qs = EQUIP_SLOTS.map(function(sl){ var eid = g.equip[sl]; if(!eid) return 0; var e = equipById(S, eid); return e ? (e.q || 1) : 0; });

    return (qs[0] >= 2 && qs[0] === qs[1] && qs[1] === qs[2]) ? qs[0] : 0;

  }

  function equipSetBonus(S){

    var b = {atk:0, def:0, hp:0, n:0};

    (S.generals || []).forEach(function(g){

      var q = equipSetOf(S, g);

      if(q >= 2){ var st = q * 0.01; b.atk += st; b.def += st; b.hp += st; b.n++; }

    });

    return b;

  }



  /* ================= v5.12 兵种阵法（四大兵营各 10 级） =================

     每级让本系兵种 攻/防/血 各 +2%（最高 +20%）；消耗 铜 + 强化石。 */

  var TACTIC_MAX = 999, TACTIC_STEP = 0.02;   // v5.25：阵法无上限

  function tacticOf(S, arm){ return Math.max(0, Math.min(TACTIC_MAX, ((S.tactic || {})[arm]) || 0)); }

  function tacticCost(S, arm){ var lv = tacticOf(S, arm); return {copper: Math.round(1000 * Math.pow(1.6, lv)), stone: 1 + Math.floor(lv / 3)}; }

  function canRaiseTactic(S, arm){

    if(!ARM_NAME[arm]) return {ok:false, reason:'未知兵营'};

    if(!(barrackSummary(S)[arm] >= 1)) return {ok:false, reason:'需先建成' + BUILDINGS[arm].name};

    if(tacticOf(S, arm) >= TACTIC_MAX) return {ok:false, reason:ARM_NAME[arm] + ' 阵法已满（' + TACTIC_MAX + ' 级）'};

    var c = tacticCost(S, arm);

    if(S.res.copper < c.copper) return {ok:false, reason:'铜钱不足（需 ' + fmt(c.copper) + '）'};

    if((S.items.stone_enh || 0) < c.stone) return {ok:false, reason:'强化石不足（需 ' + c.stone + '）'};

    return {ok:true, cost:c};

  }

  function raiseTactic(S, arm){

    var r = canRaiseTactic(S, arm); if(!r.ok) return r;

    S.res.copper -= r.cost.copper; S.items.stone_enh -= r.cost.stone;

    if(!S.tactic) S.tactic = {inf:0, arc:0, cav:0, cha:0};

    S.tactic[arm] = (S.tactic[arm] || 0) + 1;
    bumpQuest(S, 'tactic', 1);   // v5.15 每日委托

    var n = S.tactic[arm];

    pushLog(S, '【阵法】' + ARM_NAME[arm] + ' 阵法 → 第 ' + n + ' 级（本系 攻/防/血 各 +' + (n * TACTIC_STEP * 100) + '%，−铜' + fmt(r.cost.copper) + ' −强化石×' + r.cost.stone + '）', 'l-tech');

    return {ok:true, lv:n, cost:r.cost};

  }



  /* ================= v5.12 攻城器械（投石车）0–10 级 =================

     每级：攻城时削掉 5% 城墙（最多削一半）、守军兵力 −2%（最多 −20%）；消耗 铜 + 强化石。 */

  var SIEGE_MAX = 10, SIEGE_WALL_STEP = 0.05, SIEGE_DEF_STEP = 0.02;

  function siegeLvOf(S){ return Math.max(0, Math.min(SIEGE_MAX, S.siegeLv || 0)); }

  function siegeCost(S){ return {copper: Math.round(2000 * Math.pow(1.7, siegeLvOf(S))), stone: 2}; }

  function siegeWallCut(S, wall){ return Math.floor((wall || 0) * Math.min(0.5, siegeLvOf(S) * SIEGE_WALL_STEP)); }

  function canUpSiege(S){

    if(siegeLvOf(S) >= SIEGE_MAX) return {ok:false, reason:'攻城器械已满（' + SIEGE_MAX + ' 级）'};

    var c = siegeCost(S);

    if(S.res.copper < c.copper) return {ok:false, reason:'铜钱不足（需 ' + fmt(c.copper) + '）'};

    if((S.items.stone_enh || 0) < c.stone) return {ok:false, reason:'强化石不足（需 ' + c.stone + '）'};

    return {ok:true, cost:c};

  }

  function upSiege(S){

    var r = canUpSiege(S); if(!r.ok) return r;

    S.res.copper -= r.cost.copper; S.items.stone_enh -= r.cost.stone;

    S.siegeLv = siegeLvOf(S) + 1;

    pushLog(S, '【攻城器械】投石车 → Lv' + S.siegeLv + '（攻城削墙 ' + (S.siegeLv * 5) + '%、守军 −' + (S.siegeLv * 2) + '%）', 'l-tech');

    return {ok:true, lv:S.siegeLv, cost:r.cost};

  }



  /* ================= v5.15 每日委托（每天 3 条，日日不同） =================

     完成条件由平时行为自动推进（剿黄巾 / 讨天公营 / 征收 / 强化 / 征兵 / 研阵 / 破城），

     完成后在【地图】页领取 黄金 + 铜 + 粮。每日 0 点（本地日期）重随。 */

  var QUEST_POOL = [

    {id:'kill',   name:'剿灭黄巾',   need:5,   unit:'次', gold:80,  copper:1500, food:1500},

    {id:'boss',   name:'讨伐天公营', need:1,   unit:'次', gold:60,  copper:800,  food:800},

    {id:'tax',    name:'城池征收',   need:3,   unit:'次', gold:60,  copper:800,  food:800},

    {id:'enh',    name:'强化装备',   need:2,   unit:'次', gold:60,  copper:800,  food:800},

    {id:'rec',    name:'征兵入伍',   need:300, unit:'兵', gold:60,  copper:800,  food:800},

    {id:'tactic', name:'研习阵法',   need:1,   unit:'次', gold:80,  copper:800,  food:800},

    {id:'siege',  name:'攻破城池',   need:1,   unit:'座', gold:120, copper:1200, food:1200}

  ];

  function questDef(id){ for(var i = 0; i < QUEST_POOL.length; i++) if(QUEST_POOL[i].id === id) return QUEST_POOL[i]; return null; }

  function dailyQuests(S, nowMs){

    var k = dayKey(nowMs);

    if(!S.quests || S.quests.day !== k){

      var prevQ = S.quests || {};
      var pool = QUEST_POOL.slice(), list = [];

      for(var i = 0; i < 3 && pool.length; i++){

        var q = pool.splice(Math.floor(rnd(S) * pool.length) % pool.length, 1)[0];

        list.push({id:q.id, name:q.name, need:q.need, unit:q.unit, gold:q.gold, copper:q.copper, food:q.food, cur:0, done:0, claimed:0});

      }

      S.quests = {day: k, list: list, bigClaimed: 0, streak: prevQ.streak || 0, prevDay: prevQ.prevDay || ''};

    }

    if(S.quests.bigClaimed === undefined) S.quests.bigClaimed = 0;
    if(S.quests.streak === undefined) S.quests.streak = 0;
    if(S.quests.prevDay === undefined) S.quests.prevDay = '';
    return S.quests;

  }

  function bumpQuest(S, id, n, nowMs){

    var qs = dailyQuests(S, nowMs);

    (qs.list || []).forEach(function(q){

      if(q.id === id && !q.done){ q.cur = Math.min(q.need, (q.cur || 0) + (n || 1)); if(q.cur >= q.need) q.done = 1; }

    });

  }

  function canClaimQuest(S, idx, nowMs){

    var qs = dailyQuests(S, nowMs), q = qs.list[idx];

    if(!q) return {ok:false, reason:'无此委托'};

    if(q.claimed) return {ok:false, reason:'已领取'};

    if(!q.done) return {ok:false, reason:'尚未完成（' + q.cur + '/' + q.need + '）'};

    return {ok:true, gold:q.gold, copper:q.copper, food:q.food};

  }

  function claimQuest(S, idx, nowMs){

    var r = canClaimQuest(S, idx, nowMs); if(!r.ok) return r;

    var q = dailyQuests(S, nowMs).list[idx];

    q.claimed = 1; S.gold += r.gold; S.res.copper += r.copper; S.res.food += r.food;

    pushLog(S, '【每日委托】' + q.name + ' 完成：黄金 +' + r.gold + ' 铜 +' + fmt(r.copper) + ' 粮 +' + fmt(r.food), 'l-ok');

    return {ok:true, gold:r.gold, copper:r.copper, food:r.food};

  }


  /* ================= v5.24 卡出征修复 =================

     把所有「状态是出征中、但已不在任何待战部队里」的武将放回空闲；

     并清掉队列里已经没有任何可上阵武将的异常战斗，避免一直开不了战。 */

  function pendingMarchIds(S){

    var ids = {};

    (S.expeditions || []).forEach(function(e){ (e.squads || []).forEach(function(sq){ if(sq.gid) ids[sq.gid] = 1; }); });

    (S.battleQueue || []).forEach(function(e){ (e.squads || []).forEach(function(sq){ if(sq.gid) ids[sq.gid] = 1; }); });

    return ids;

  }

  function stuckMarchCount(S){

    var ids = pendingMarchIds(S), n = 0;

    (S.generals || []).forEach(function(g){ if(g.state === 'march' && !ids[g.id]) n++; });

    return n;

  }

  function repairMarch(S){

    var ids = pendingMarchIds(S), n = 0;

    (S.generals || []).forEach(function(g){ if(g.state === 'march' && !ids[g.id]){ g.state = 'idle'; n++; } });

    var before = (S.battleQueue || []).length, refund = 0;

    S.battleQueue = (S.battleQueue || []).filter(function(e){

      var okSquad = (e.squads || []).some(function(sq){ var g = sq.gid ? genById(S, sq.gid) : null; return g && g.state === 'march'; });
      if(!okSquad){ (e.squads || []).forEach(function(sq){ S.troops[sq.unit] = (S.troops[sq.unit] || 0) + (sq.count || 0); refund += (sq.count || 0); }); }   // v5.27：清理异常战斗时把兵退回兵池
      return okSquad;

    });

    var dropped = before - S.battleQueue.length;

    if(n || dropped) pushLog(S, '【修复】放出 ' + n + ' 名卡在出征状态的武将' + (dropped ? ('，清理 ' + dropped + ' 场异常战斗并退回 ' + fmt(refund) + ' 兵') : ''), 'l-sys');

    return {ok: n > 0 || dropped > 0, n: n, dropped: dropped, refund: refund};

  }

  /* ================= v5.33 作弊器（调试 / 挽回存档用） ================= */
  var CHEAT_LIST = [
    {k:'copper', name:'铜 +100万'}, {k:'food', name:'粮 +100万'}, {k:'gold', name:'黄金 +5000'},
    {k:'stone_enh', name:'强化石 +200'}, {k:'stone_amp', name:'增幅石 +100'},
    {k:'pojun', name:'突破丹 +20'}, {k:'bingshu', name:'兵书 +20'}, {k:'xisui', name:'洗髓丹 +20'},
    {k:'natPts', name:'国运点 +20'}, {k:'mingjiang', name:'名将令 +5'}, {k:'gem', name:'各色宝石 +5'},
    {k:'tactic', name:'四阵法 +5 级'}, {k:'dev', name:'己方全城城建 +5'}
  ];
  function cheatAdd(S, key){
    switch(key){
      case 'copper': S.res.copper = (S.res.copper || 0) + 1e6; break;
      case 'food': S.res.food = (S.res.food || 0) + 1e6; break;
      case 'gold': S.gold = (S.gold || 0) + 5000; break;
      case 'stone_enh': S.items.stone_enh = (S.items.stone_enh || 0) + 200; break;
      case 'stone_amp': S.items.stone_amp = (S.items.stone_amp || 0) + 100; break;
      case 'pojun': S.items.pojun = (S.items.pojun || 0) + 20; break;
      case 'bingshu': S.items.bingshu = (S.items.bingshu || 0) + 20; break;
      case 'xisui': S.items.xisui = (S.items.xisui || 0) + 20; break;
      case 'natPts': S.natPts = (S.natPts || 0) + 20; break;
      case 'mingjiang': S.items.mingjiang = (S.items.mingjiang || 0) + 5; break;
      case 'gem': GEMS.forEach(function(g){ for(var lv = 1; lv <= GEM_MAX; lv++) addGem(S, g.id, lv, 5); }); break;
      case 'tactic': ARM_ORDER.forEach(function(a){ S.tactic = S.tactic || {}; S.tactic[a] = (S.tactic[a] || 0) + 5; }); break;
      case 'dev': Object.keys(S.cityState || {}).forEach(function(cid){ if(isMine(S, cid)) S.cityState[cid].dev = (S.cityState[cid].dev || 0) + 5; }); break;
      default: return {ok:false, reason:'无此选项'};
    }
    pushLog(S, '【作弊器】' + (CHEAT_LIST.filter(function(x){ return x.k === key; })[0] || {name:key}).name, 'l-sys');
    return {ok:true};
  }

  /* ================= v5.30 收益随「已剿最高黄巾等级」成长 =================
     lootScale = 最高已剿黄巾等级：Lv1 → ×1、Lv10 → ×10、Lv30 → ×30（上限 30 级）。
     城池征收与资源点总储量都乘这个系数（城主成长、城建税率另算）。 */
  function lootScale(S){ return Math.max(1, Math.min(BANDIT_LV_MAX, S.banditBest || 1)); }   // v5.31：直接用最高黄巾等级当倍率（Lv1 ×1 → Lv30 ×30）

  /* ================= v5.26 城池养成（城建等级 → 提高基础税率） =================

     己方城池可花 铜 + 粮 升级城建（上限 30 级，费用每级 ×1.5）：每级 基础税率 +10%，

     即 taxYield 的基数 ×(1 + 0.10×城建等级)，再乘城主成长倍率。城破易主会掉回 0 级。 */

  var CITY_DEV_MAX = 999, CITY_DEV_STEP = 0.10, CITY_DEV_GROW = 1.5;   // v5.25：城建无上限

  var CITY_DEV_COST = {

    '小城': {copper:800,   food:400},

    '县城': {copper:1500,  food:750},

    '郡城': {copper:3000,  food:1500},

    '州城': {copper:6000,  food:3000},

    '都城': {copper:12000, food:6000}

  };

  function cityDevOf(S, cityId){ var cs = (S.cityState || {})[cityId]; return Math.max(0, Math.min(CITY_DEV_MAX, (cs && cs.dev) || 0)); }

  function cityDevCost(S, cityId){

    var c = CITY_MAP[cityId], base = CITY_DEV_COST[c ? c.k : '小城'] || CITY_DEV_COST['小城'];

    var lv = cityDevOf(S, cityId), k = Math.pow(CITY_DEV_GROW, lv);

    return {copper: Math.round(base.copper * k), food: Math.round(base.food * k)};

  }

  function canDevCity(S, cityId){

    if(!CITY_MAP[cityId]) return {ok:false, reason:'无此城'};

    if(!isMine(S, cityId)) return {ok:false, reason:'只能经营己方城池'};

    if(cityDevOf(S, cityId) >= CITY_DEV_MAX) return {ok:false, reason:'城建已满（' + CITY_DEV_MAX + ' 级）'};

    var c = cityDevCost(S, cityId);

    if(S.res.copper < c.copper) return {ok:false, reason:'铜钱不足（需 ' + fmt(c.copper) + '）'};

    if(S.res.food < c.food) return {ok:false, reason:'粮食不足（需 ' + fmt(c.food) + '）'};

    return {ok:true, cost:c, lv: cityDevOf(S, cityId) + 1};

  }

  function devCity(S, cityId){

    var r = canDevCity(S, cityId); if(!r.ok) return r;

    S.res.copper -= r.cost.copper; S.res.food -= r.cost.food;

    S.cityState[cityId].dev = (S.cityState[cityId].dev || 0) + 1;

    pushLog(S, '【城建】' + CITY_MAP[cityId].n + ' 城建 → ' + S.cityState[cityId].dev + ' 级（基础税率 +' + Math.round(S.cityState[cityId].dev * CITY_DEV_STEP * 100) + '%）', 'l-buy');

    return {ok:true, lv:S.cityState[cityId].dev, cost:r.cost};

  }

  /* ================= v5.20 一键征收：把所有可征收的己方城池一次收完 ================= */

  function collectTaxAll(S, nowMs){

    var n = 0, copper = 0, food = 0;

    Object.keys(S.cityState || {}).forEach(function(cid){

      if(!isMine(S, cid)) return;

      var info = taxInfo(S, cid, nowMs);

      if(!info || !info.ready) return;

      var r = collectTax(S, cid, nowMs);

      if(r.ok){ n++; copper += r.copper; food += r.food; }

    });

    if(n > 0) pushLog(S, '【一键征收】' + n + ' 城共得：铜 +' + fmt(copper) + ' 粮 +' + fmt(food), 'l-buy');

    return {ok:n > 0, n:n, copper:copper, food:food, reason: n > 0 ? '' : '没有可征收的城池（都在冷却中）'};

  }

  /* v5.20 一键分解：分解所有未穿戴、且品质 ≤ maxQ（默认蓝）的装备 */

  function deconstructAll(S, maxQ){

    var cap = (maxQ === undefined || maxQ === null) ? 3 : maxQ;

    var list = (S.equips || []).filter(function(e){ return !e.owner && (e.q || 1) <= cap; });

    if(!list.length) return {ok:false, reason:'没有可分解的装备（未穿戴且品质 ≤ ' + EQUIP_Q[cap].name + '）', n:0};

    var st = 0, am = 0, cu = 0;

    list.forEach(function(e){

      var v = deconstructValue(e); if(!v) return;

      st += v.stone_enh; am += v.stone_amp || 0; cu += v.copper;

    });

    S.items.stone_enh = (S.items.stone_enh || 0) + st;

    if(am) S.items.stone_amp = (S.items.stone_amp || 0) + am;

    S.res.copper += cu;

    var ids = list.map(function(e){ return e.id; });

    S.equips = (S.equips || []).filter(function(e){ return ids.indexOf(e.id) < 0; });

    if(ids.indexOf(S.bagSel) >= 0) S.bagSel = null;

    pushLog(S, '【一键分解】' + list.length + ' 件（≤' + EQUIP_Q[cap].name + '）→ 强化石×' + st + (am ? (' 增幅石×' + am) : '') + ' 铜+' + fmt(cu), 'l-sys');

    return {ok:true, n:list.length, stone_enh:st, stone_amp:am, copper:cu};

  }

  /* v5.20 一键合成：反复把「3 件同部位同品质的未穿戴装备」合成到更高品质，直到再也合不了 */

  function combineAll(S){

    var made = 0, guard = 0;

    while(guard++ < 200){

      var done = false;

      for(var q = 1; q <= 5 && !done; q++){

        for(var si = 0; si < EQUIP_SLOTS.length; si++){

          var sl = EQUIP_SLOTS[si];

          var r = canCombineEquip(S, sl, q);

          if(r.ok){ combineEquip(S, sl, q); made++; done = true; break; }

        }

      }

      if(!done) break;

    }

    if(!made) return {ok:false, reason:'没有可合成的（需 3 件同部位同品质未穿戴装备）', n:0};

    return {ok:true, n:made};

  }

  /* ================= v5.19 黄巾全物品加权掉落 =================

     每个等级、每个营地的黄巾都按权重掉东西：强化石 / 增幅石 / 装备（按黄巾等级）/ 宝石 / 全部商城道具 / 黄金。

     掉落次数 = 1 + ⌊(等级−1)/6⌋，◆携宝营地 +2 次；等级越高，稀有物（高阶道具、宝箱、宝石）权重越大。 */

  var BANDIT_DROP_ITEMS = [

    {k:'stone_enh',    w:24},

    {k:'stone_amp',    w:9},

    {k:'pojun',        w:7},

    {k:'bingshu',      w:7},
    {k:'yishu',        w:6},

    {k:'jingyan',      w:5},

    {k:'xisui',        w:5},

    {k:'xianling',     w:4},

    {k:'gaoxian',      w:2.4},

    {k:'huangbang',    w:1.2},

    {k:'chest_bronze', w:3.5},

    {k:'chest_silver', w:1.8},

    {k:'chest_gold',   w:0.6},

    {k:'gem_bag',      w:1.8},

    {k:'guoyun',       w:0.5},

    {k:'mingjiang',    w:0.12},

    {k:'yanwu',        w:0.25},

    {k:'qiangbing',    w:0.25},


  ];

  function banditDropRolls(lv, loot){ return 1 + Math.floor((Math.max(1, lv || 1) - 1) / 6) + (loot ? 2 : 0); }

  function banditLootDrop(S, lv, loot){

    var L = Math.max(1, Math.min(BANDIT_LV_MAX, lv || 1));

    var rolls = banditDropRolls(L, loot);

    var boost = 1 + L * 0.07;                  // 等级越高，稀有物权重越大

    var lines = [], eqs = [], gems = [], items = [], gold = 0, copper = 0;

    for(var i = 0; i < rolls; i++){

      var tbl = [

        {kind:'equip', w:26},

        {kind:'gold',  w:8},

        {kind:'copper', w:10}

      ];

      BANDIT_DROP_ITEMS.forEach(function(it){ tbl.push({kind:'item', k: it.k, w: it.w * (it.w < 6 ? boost : 1)}); });

      tbl.push({kind:'gem', w:9 * boost});

      var tot = 0; tbl.forEach(function(x){ tot += x.w; });

      var r = rnd(S) * tot, pickX = tbl[0];

      for(var j = 0; j < tbl.length; j++){ r -= tbl[j].w; if(r <= 0){ pickX = tbl[j]; break; } }

      if(pickX.kind === 'equip'){ eqs.push(dropEquipByLv(S, L)); }

      else if(pickX.kind === 'gold'){ var gg = 1 + Math.floor(rnd(S) * (10 + L * 4)); gold += gg; }

      else if(pickX.kind === 'copper'){ var cc = 60 + Math.floor(rnd(S) * (120 + L * 30)); copper += cc; }

      else if(pickX.kind === 'gem'){ gems.push(rollGem(S, gemLvFor(L))); }

      else { var n = 1 + (rnd(S) < 0.25 ? 1 : 0); S.items[pickX.k] = (S.items[pickX.k] || 0) + n; items.push(ITEMS[pickX.k].name + (n > 1 ? ('×' + n) : '')); }

    }

    if(copper) S.res.copper += copper;

    if(gold) S.gold += gold;

    if(eqs.length) lines.push('装备 ' + eqs.map(function(e){ return '【' + equipLabel(e) + '】'; }).join('、'));

    if(gems.length) lines.push('宝石 ' + gems.map(function(g){ return gemName(g); }).join('、'));

    if(items.length) lines.push('道具 ' + items.join('、'));

    if(copper) lines.push('铜 +' + fmt(copper));

    if(gold) lines.push('黄金 +' + fmt(gold));

    return lines.length ? ('◆ 掉落：' + lines.join(' ｜ ')) : '';

  }

  /* ================= v5.17 七国之乱（无限本） =================

     一支队伍连打无限波（每 3 波升一档兵种、兵力 ×1.25^波），直到兵力打光为止；引擎内直接跑完。

     每清 1 波按歼敌战力结算 铜/粮/黄金；每 5 波 +1 国运点；每 10 波 名将令 ×1；每 20 波 红装一件。

     打不过就死兵——所以它是「招兵 → 打七国之乱 → 招兵」的无限循环，也是后期唯一无止境的目标。 */

  var ENDLESS_MAX_WAVES = 200;

  function endlessWaveSquads(wave){

    var tier = 1 + (Math.floor((wave - 1) / 3) % 4);

    var units = BANDIT_TIER_UNITS[tier];

    var n = Math.min(5, 1 + Math.floor(wave / 4));

    var total = 200 * Math.pow(1.3, wave - 1);   // v5.35：每波 ×1.3（更陡，30 波需真本事）

    var per = Math.max(1, Math.round(total / n));

    var out = [];

    for(var i = 0; i < n; i++) out.push({unit: units[i % units.length], count: per});

    return out;

  }

  function endlessArmyOk(S, armyId){

    var army = armyById(S, armyId);

    if(!army) return {ok:false, reason:'先去【出征】新建一支队伍'};

    if((S.expeditions || []).length || (S.battleQueue || []).length) return {ok:false, reason:'有部队还在外面，先打完再来'};

    var takes = armyTake(S, army);

    var any = takes.some(function(x){ return x.take > 0; });

    if(!any) return {ok:false, reason:'这支队伍没兵可带（去【兵营】招兵，且武将需空闲）'};

    return {ok:true, army: army, takes: takes};

  }

  function runEndless(S, armyId, nowMs){

    var okr = endlessArmyOk(S, armyId); if(!okr.ok) return okr;

    var army = okr.army, takes = okr.takes;

    S.troops = S.troops || {};

    var pool = [];

    (army.squads || []).forEach(function(sq, i){

      var tk = takes[i]; if(!tk || tk.take <= 0) return;

      pool.push({gid: sq.gid, unit: sq.unit, count: tk.take, gen: genSpecFor(S, {gid: sq.gid, unit: sq.unit, count: tk.take})});

      S.troops[sq.unit] = Math.max(0, (S.troops[sq.unit] || 0) - tk.take);

    });

    var wave = 0, killed = 0, copper = 0, food = 0, gold = 0, pts = 0, mj = 0, reds = [];
    var tStart = Date.now();

    while(wave < ENDLESS_MAX_WAVES){
      if(Date.now() - tStart > 1200) break;   // v5.27：单次最多算 1.2 秒，避免卡界面（可再次出征续打）

      var alive = pool.filter(function(x){ return x.count > 0; });

      if(!alive.length) break;

      var w = wave + 1, defSquads = endlessWaveSquads(w), defTotal = 0;

      defSquads.forEach(function(d){ defTotal += d.count; });

      var B = BE.createBattle({title:'七国之乱 · 第 ' + w + ' 波', seed: 20261231 + w,

        atk: {name: S.player.name + '军', tech: engineTech(S), squads: alive.map(function(x){ return {unit: x.unit, count: x.count, gen: x.gen}; })},

        def: {name:'七国叛军', squads: defSquads}});

      var g2 = 0;

      while(!B.done && g2++ < 20000) BE.stepBattle(B);

      B.atk.squads.forEach(function(sq, i){ if(alive[i]) alive[i].count = Math.max(0, sq.count); });

      if(B.winner !== 'atk') break;

      wave = w; killed += defTotal;

      copper += 200 + 150 * w; food += 300 + 220 * w; gold += 5 + 3 * w;   // v5.35：收益按波数线性（不再随兵力指数膨胀）

      if(w % 3 === 0) pts += 1;
      if(w % 5 === 0){ S.items.stone_enh = (S.items.stone_enh || 0) + 2; S.items.stone_amp = (S.items.stone_amp || 0) + 1; }

      if(w % 8 === 0) mj += 1;

      if(w % 15 === 0) reds.push(equipLabel(rollEquip(S, 6, 6, null, EQUIP_LV_MAX)));

    }

    pool.forEach(function(x){ if(x.count > 0) S.troops[x.unit] = (S.troops[x.unit] || 0) + x.count; });

    var survivors = 0; pool.forEach(function(x){ survivors += x.count; });

    S.res.copper += copper; S.res.food += food; S.gold += gold;

    if(pts) S.natPts = (S.natPts || 0) + pts;

    if(mj) S.items.mingjiang = (S.items.mingjiang || 0) + mj;

    S.endlessBest = Math.max(S.endlessBest || 0, wave);

    S.endlessRuns = (S.endlessRuns || 0) + 1;

    var expGain = wave > 0 ? Math.round(EXP_PER_LV2 * Math.pow(6 + wave * 0.6, 2)) : 0;

    if(expGain){ (army.squads || []).forEach(function(sq){ var gg = genById(S, sq.gid); if(gg) addGenExp(S, gg, expGain); }); }

    var lines = ['守住 ' + wave + ' 波（歼敌 ' + fmt(killed) + '，余兵 ' + fmt(survivors) + '）',

      '铜 +' + fmt(copper) + ' ｜ 粮 +' + fmt(food) + ' ｜ 黄金 +' + fmt(gold)];

    if(pts) lines.push('国运点 +' + pts);

    if(mj) lines.push('名将令 ×' + mj);

    if(reds.length) lines.push('红装：' + reds.join('、'));

    if(expGain) lines.push('参战武将经验 +' + fmt(expGain));

    pushLog(S, '【七国之乱】第 ' + S.endlessRuns + ' 次出征：' + lines.join(' ｜ ') + '（最佳 ' + S.endlessBest + ' 波）', 'l-ok');

    return {ok:true, waves: wave, killed: killed, survivors: survivors, copper: copper, food: food, gold: gold,

      pts: pts, mingjiang: mj, reds: reds, best: S.endlessBest, runs: S.endlessRuns, exp: expGain, lines: lines};

  }

  /* v5.16 每日大赏：3 条委托全领 → 领【名将令 ×1 + 黄金 200】；连续 7 天再送 红装 + 黄金 500 */
  function canClaimBigQuest(S, nowMs){
    var qs = dailyQuests(S, nowMs);
    if(qs.bigClaimed) return {ok:false, reason:'今日大赏已领（明日再来）'};
    var all = (qs.list || []).length > 0 && qs.list.every(function(q){ return q.claimed; });
    if(!all) return {ok:false, reason:'先完成并领取今日全部委托'};
    return {ok:true, streak: (qs.streak || 0) + 1};
  }
  function claimBigQuest(S, nowMs){
    var r = canClaimBigQuest(S, nowMs); if(!r.ok) return r;
    var qs = dailyQuests(S, nowMs), now = nowOf(nowMs);
    qs.bigClaimed = 1;
    var yday = dayKey(now - 24 * 3600 * 1000);
    qs.streak = (qs.prevDay === yday) ? ((qs.streak || 0) + 1) : 1;
    qs.prevDay = qs.day;
    S.items.mingjiang = (S.items.mingjiang || 0) + 1;
    S.gold += 200;
    var lines = ['名将令 ×1', '黄金 +200'];
    if(qs.streak % 7 === 0){
      var re7 = rollEquip(S, 6, 6, null, EQUIP_LV_MAX);
      S.gold += 500;
      lines.push('连续 ' + qs.streak + ' 日大赏：红装【' + equipLabel(re7) + '】、黄金 +500');
    }
    pushLog(S, '【每日大赏】连续 ' + qs.streak + ' 天完成全部委托：' + lines.join('、'), 'l-ok');
    return {ok:true, streak: qs.streak, lines: lines, mingjiang: S.items.mingjiang};
  }
  /* v5.16 名将令：随机招揽一名尚未归降的名将 */
  function mingjiangCandidates(S){
    var out = [];
    FAMOUS_ORDER.forEach(function(n){ if(!famousNameTaken(S, n)) out.push(n); });
    return out;
  }
  function canUseMingjiang(S){
    if((S.items.mingjiang || 0) < 1) return {ok:false, reason:'没有名将令'};
    if(S.generals.length >= genCap(S)) return {ok:false, reason:'将领名额已满 ' + S.generals.length + '/' + genCap(S) + '（商城管将印可 +1）'};
    var c = mingjiangCandidates(S);
    if(!c.length) return {ok:false, reason:'所有名将都已归降'};
    return {ok:true, left: c.length};
  }
  function useMingjiang(S){
    var r = canUseMingjiang(S); if(!r.ok) return r;
    var c = mingjiangCandidates(S);
    var name = c[Math.floor(rnd(S) * c.length) % c.length];
    S.items.mingjiang--;
    var g = mkFamous(S, name);
    if(!g) return {ok:false, reason:'名将数据缺失'};
    S.generals.push(g);
    S.famousTaken[name] = 1;
    S.famousPending = (S.famousPending || []).filter(function(p){ return p.name !== name; });
    var txt = '名将令：' + genTagText(g) + ' 应召而来（成长 ' + g.growth + ' 武 ' + fmt(genWu(S, g)) + ' 智 ' + fmt(genZhi(S, g)) + ' 统 ' + fmt(genTong(S, g)) + '）';
    pushLog(S, '【名将令】' + txt, 'l-win');
    return {ok:true, gid:g.id, name:name, msg:txt};
  }

  /* ================= v5.15 离线收益（最多累计 8 小时） =================

     离线每满 1 分钟：铜 + 粮 各 (10 + 占领城池数×2)；不足 5 分钟不结算。 */

  var OFFLINE_CAP = 8 * 3600 * 1000;

  function applyOffline(S, nowMs){

    var now = nowOf(nowMs), last = S.lastSeenAt || S.lastTick || now;

    var el = Math.max(0, Math.min(OFFLINE_CAP, now - last));

    S.lastSeenAt = now;

    if(el < 5 * 60 * 1000) return {ok:false, ms:el};

    var mine = 0;

    Object.keys(S.cityState || {}).forEach(function(c){ if(S.cityState[c] && S.cityState[c].owner === S.player.nation) mine++; });

    var mins = Math.floor(el / 60000), per = 10 + mine * 2;

    var copper = mins * per, food = mins * per;

    S.res.copper += copper; S.res.food += food;

    pushLog(S, '【离线收益】离线 ' + mins + ' 分钟（上限 8 小时）：铜 +' + fmt(copper) + ' 粮 +' + fmt(food), 'l-ok');

    return {ok:true, ms:el, mins:mins, copper:copper, food:food};

  }

  /* v5.15/5.17 周目加成：每多一周目，全军 攻/防/血 +5%（v5.17 起无限叠加） */

  function cycleBonus(S){ return Math.max(0, (S.cycle || 1) - 1) * 0.05; }   // v5.17：无限叠加（每通关一次 +5%）

  /* ================= v5.14 称号系统（成就称号：达成即永久生效） =================

     8 个称号，各有全军/战利品加成；达成时奖 100 黄金并写入编年。 */

  var TITLES = [

    {id:'wuhu',     name:'五虎上将', desc:'集齐 关羽·张飞·赵云·马超·黄忠 → 全军 攻/防/血 +5%', bonus:{atk:0.05, def:0.05, hp:0.05},

      check:function(S){ return ['关羽','张飞','赵云','马超','黄忠'].every(function(n){ return !!S.famousTaken[n]; }); }},

    {id:'shuangbi', name:'卧龙凤雏', desc:'集齐 诸葛亮·庞统 → 全军 攻/防/血 +3%', bonus:{atk:0.03, def:0.03, hp:0.03},

      check:function(S){ return ['诸葛亮','庞统'].every(function(n){ return !!S.famousTaken[n]; }); }},

    {id:'wushuang', name:'无双猛将', desc:'讨伐天公营 10 次 → 全军士兵攻击 +8%', bonus:{atk:0.08},

      check:function(S){ return (S.bossKills || 0) >= 10; }},

    {id:'tiangong', name:'天工', desc:'四大兵营强化全部满阶（各 20 阶）→ 全军 攻/防/血 +6%', bonus:{atk:0.06, def:0.06, hp:0.06},

      check:function(S){ return ARM_ORDER.every(function(a){ return barrackEnhOf(S, a) >= BARRACK_ENH_MAX; }); }},

    {id:'bingsheng', name:'兵圣', desc:'四大阵法全部满级（各 10 级）→ 全军 攻/防/血 +5%', bonus:{atk:0.05, def:0.05, hp:0.05},

      check:function(S){ return ARM_ORDER.every(function(a){ return tacticOf(S, a) >= TACTIC_MAX; }); }},

    {id:'shanggu',  name:'商贾巨富', desc:'黄金持有达到 100,000 → 铜粮战利品 +10%', bonus:{tax:0.10},

      check:function(S){ return (S.gold || 0) >= 100000; }},

    {id:'fujia',    name:'富甲一方', desc:'城池征收满 30 次 → 铜粮战利品 +5%', bonus:{tax:0.05},

      check:function(S){ return (S.taxN || 0) >= 30; }},

    {id:'yitong',   name:'一统天下', desc:'称帝（攻下八方都城）→ 全军 攻/防/血 +10%', bonus:{atk:0.10, def:0.10, hp:0.10},

      check:function(S){ return !!(S.emperor && S.emperor.won); }}

  ];

  function titleOf(id){ for(var i = 0; i < TITLES.length; i++) if(TITLES[i].id === id) return TITLES[i]; return null; }

  function checkTitles(S){

    if(!S.titles) S.titles = {};

    var got = [];

    TITLES.forEach(function(tt){ if(!S.titles[tt.id] && tt.check(S)){ S.titles[tt.id] = 1; got.push(tt); } });

    got.forEach(function(tt){ S.gold += 100; pushLog(S, '【称号】获得称号「' + tt.name + '」' + tt.desc + '（+100 黄金）', 'l-win'); });

    return got;

  }

  function titleBonus(S){

    var b = {atk:0, def:0, hp:0, tax:0};

    TITLES.forEach(function(tt){

      if(S.titles && S.titles[tt.id]) for(var k in tt.bonus) b[k] += tt.bonus[k];

    });

    return b;

  }

  function titleList(S){

    return TITLES.map(function(tt){ return {id:tt.id, name:tt.name, desc:tt.desc, done: !!(S.titles && S.titles[tt.id])}; });

  }

  /* ================= v5.13 国策（国家科技） =================

     攻破城池 +1 国运点，点国策（6 项，各 10 级）：军功 / 坚城 / 休养（全军攻防血 +2%/级）、轻徭（铜粮战利品 +5%/级）、

     贡金（黄金战利品 +5%/级）、屯田兵役（征兵耗时 −3%/级）。 */

  var NAT_POLICIES = [

    {id:'atk',  name:'军功爵制', desc:'全军士兵攻击 +2%/级'},

    {id:'def',  name:'坚城固守', desc:'全军士兵防御 +2%/级'},

    {id:'hp',   name:'休养生息', desc:'全军士兵生命 +2%/级'},

    {id:'tax',  name:'轻徭薄赋', desc:'铜粮战利品 +5%/级'},

    {id:'gold', name:'四方贡金', desc:'黄金战利品 +5%/级'},

    {id:'rec',  name:'屯田兵役', desc:'征兵耗时 −3%/级'}

  ];

  var NAT_MAX = 10;

  function natPolicy(id){ for(var i = 0; i < NAT_POLICIES.length; i++) if(NAT_POLICIES[i].id === id) return NAT_POLICIES[i]; return null; }

  function natOf(S, id){ return Math.max(0, Math.min(NAT_MAX, ((S.nat || {})[id]) || 0)); }

  function natPtsOf(S){ return S.natPts || 0; }

  function canUpNat(S, id){

    var p = natPolicy(id); if(!p) return {ok:false, reason:'无此国策'};

    if(natOf(S, id) >= NAT_MAX) return {ok:false, reason:'已满级（' + NAT_MAX + ' 级）'};

    if(natPtsOf(S) < 1) return {ok:false, reason:'国运点不足（攻破城池 +1）'};

    return {ok:true, lv: natOf(S, id) + 1};

  }

  function upNat(S, id){

    var r = canUpNat(S, id); if(!r.ok) return r;

    S.nat = S.nat || {}; S.nat[id] = (S.nat[id] || 0) + 1; S.natPts = natPtsOf(S) - 1;

    pushLog(S, '【国策】' + natPolicy(id).name + ' → ' + S.nat[id] + ' 级（' + natPolicy(id).desc + '）', 'l-tech');

    return {ok:true, lv:S.nat[id], left:natPtsOf(S)};

  }


  /* ================= v5.13 城主征收 =================

     己方城池可委任城主（空闲武将）；城主每 30 分钟可【征收】一次铜粮：

     基数按城类（小城 300 / 县城 500 / 郡城 900 / 州城 1,600 / 都城 3,000 铜，粮为一半），

     无城主 ×0.5，有城主 ×(1 + 城主等级×1%)。 */

  var TAX_CD = 30 * 60 * 1000;

  var CITY_TAX = {

    '小城': {copper:300,  food:150},

    '县城': {copper:500,  food:250},

    '郡城': {copper:900,  food:450},

    '州城': {copper:1600,  food:800},

    '都城': {copper:3000,  food:1500},

  };

  function cityTaxBase(cityId){ var c = CITY_MAP[cityId]; return CITY_TAX[c ? c.k : '小城'] || CITY_TAX['小城']; }

  function govOf(S, cityId){ var cs = (S.cityState || {})[cityId]; return cs && cs.gov ? genById(S, cs.gov) : null; }

  function govCityOf(S, gid){ var m = S.cityState || {}; for(var k in m) if(m[k] && m[k].gov === gid) return k; return null; }

  function taxYield(S, cityId){

    var base = cityTaxBase(cityId), g = govOf(S, cityId);

    var dev = cityDevOf(S, cityId), devMult = 1 + dev * CITY_DEV_STEP;   // v5.22 城建：每级基础税率 +10%
    var mult = (g ? (1 + (g.growth || 0) / 100) : 0.5) * devMult * lootScale(S);   // v5.20 按成长 · v5.22 城建 · v5.30 按最高黄巾等级

    return {copper: Math.round(base.copper * mult), food: Math.round(base.food * mult), mult: mult, gov: g, dev: dev};

  }

  function taxInfo(S, cityId, nowMs){

    var cs = (S.cityState || {})[cityId]; if(!cs) return null;

    var now = nowOf(nowMs), y = taxYield(S, cityId), next = cs.taxAt ? (cs.taxAt + TAX_CD) : 0;

    return {ready: now >= next, left: Math.max(0, next - now), copper: y.copper, food: y.food, mult: y.mult,

      gov: y.gov ? (y.gov.name + ' Lv' + y.gov.lv) : '', govId: cs.gov || null};

  }

  function canAppointGov(S, cityId, gid){

    if(!isMine(S, cityId)) return {ok:false, reason:'只能委任己方城池' };

    var g = genById(S, gid); if(!g) return {ok:false, reason:'无此武将'};

    if(g.state === 'march') return {ok:false, reason:genTagText(g) + ' 出征中'};

    var other = govCityOf(S, gid);

    if(other && other !== cityId) return {ok:false, reason:genTagText(g) + ' 已在 ' + CITY_MAP[other].n + ' 任城主'};

    return {ok:true};

  }

  function appointGov(S, cityId, gid){

    var r = canAppointGov(S, cityId, gid); if(!r.ok) return r;

    S.cityState[cityId].gov = gid;
    (S.armies || []).forEach(function(a){ a.squads = (a.squads || []).filter(function(sq){ return sq.gid !== gid; }); });   // v5.20：上任即离开编队（城主不参战）

    var g = genById(S, gid);

    pushLog(S, '【城主】' + CITY_MAP[cityId].n + ' 委任 ' + genTagText(g) + ' 为城主（征收 ×' + (1 + 0.01 * (g.lv || 1)).toFixed(2) + '）', 'l-sys');

    return {ok:true};

  }

  function unappointGov(S, cityId){

    var cs = (S.cityState || {})[cityId]; if(!cs || !cs.gov) return {ok:false, reason:'该城未设城主'};

    cs.gov = null;

    return {ok:true};

  }

  function collectTax(S, cityId, nowMs){

    var info = taxInfo(S, cityId, nowMs); if(!info) return {ok:false, reason:'无此城'};

    if(!isMine(S, cityId)) return {ok:false, reason:'不是我军城池'};

    if(!info.ready) return {ok:false, reason:'征收冷却中（余 ' + Math.ceil(info.left / 60000) + ' 分）'};

    var cs = S.cityState[cityId];

    S.res.copper += info.copper; S.res.food += info.food;

    cs.taxAt = nowOf(nowMs); S.taxN = (S.taxN || 0) + 1; checkTitles(S); bumpQuest(S, 'tax', 1, nowMs);   // v5.15

    pushLog(S, '【征收】' + CITY_MAP[cityId].n + (info.gov ? '（城主 ' + info.gov + '）' : '（未设城主 ×0.5）') + '：铜 +' + fmt(info.copper) + ' 粮 +' + fmt(info.food), 'l-buy');

    return {ok:true, copper:info.copper, food:info.food};

  }

  /* ================= v5.12 图鉴：名将收集加成 + 装备品质图鉴 =================

     每收集 10 名名将 → 全军 攻/防/血 各 +1%（最多 +10%）；装备 6 色品质首见记入图鉴。 */

  var CODEX_STEP = 0.01, CODEX_CAP = 0.10;

  function codexFamousN(S){ return Object.keys(S.famousTaken || {}).length; }

  function codexBonus(S){ return Math.min(CODEX_CAP, Math.floor(codexFamousN(S) / 10) * CODEX_STEP); }

  function codexEquipN(S){ return Object.keys(S.equipDex || {}).length; }

  function equipBonus(S, g){
    var b = {wu:0, zhi:0, tong:0, hp:0};
    if(!g || !g.equip) return b;
    EQUIP_SLOTS.forEach(function(sl){
      var eid = g.equip[sl]; if(!eid) return;
      var e = equipById(S, eid); if(!e) return;
      var st = equipStats(e); b.wu += st.wu; b.zhi += st.zhi; b.tong += st.tong; b.hp += (st.hp || 0);
    });
    return b;
  }
  /* ================= v5.6 武将三维「动态公式」 =================
     底账（存盘）：talent 天赋底（洗髓只升不降）｜btB 突破累计｜bkB 兵书累计｜growth 成长｜lvN 累计升级次数（转生不清零）｜re 转生次数
     派生（recalcGen 随时重算）：lvB = lvN × lvGainOf(g)（按“当前成长”算 → 突破越早越划算，且突破时全部已升级数一起回溯）
                                g.wu/zhi/tong = talent + lvB + btB + bkB   ← 「基数」，不含转生倍率
     对外（页面/战斗/统兵/战力一律走这三个）：genWu = round(基数 × 1.5^re) + 装备加成
     因此：先练满再转生 == 先转生再练满（只要最终 等级数/突破/兵书/转生次数 相同，属性逐点相同）；
           转生后新升的级、新突破、新吃的兵书，都自动吃 ×1.5^re。
     v5.8：re 上限 3（倍率最高 ×3.375）；bt 上限 10；lvN 上限 236（Lv60 × 4 世）；兵书每项 ≤ 30。 */
  function genMult(g){ return Math.pow(REBIRTH_MULT_GROW, Math.min(REBIRTH_MAX, Math.max(0, (g && g.re) || 0))); }
  function recalcGen(g){
    if(!g) return g;
    if(!g.talent || typeof g.talent.wu !== 'number') g.talent = {wu: Math.max(1, Math.round(g.wu || 1)), zhi: Math.max(1, Math.round(g.zhi || 1)), tong: Math.max(1, Math.round(g.tong || 1))};
    g.talent.wu = Math.max(1, Math.round(g.talent.wu || 1)); g.talent.zhi = Math.max(1, Math.round(g.talent.zhi || 1)); g.talent.tong = Math.max(1, Math.round(g.talent.tong || 1));
    if(!g.btB) g.btB = {wu: 2 * (g.bt || 0), zhi: 1 * (g.bt || 0), tong: 1 * (g.bt || 0)};
    if(!g.bkB) g.bkB = {wu:0, zhi:0, tong:0};
    if(typeof g.lvN !== 'number' || !(g.lvN >= 0)) g.lvN = Math.max(0, (g.lv || 1) - 1);
    g.lvN = Math.floor(g.lvN);
    // v5.8 上限裁剪（旧档兼容的最后一层保险）
    if(g.re > REBIRTH_MAX) g.re = REBIRTH_MAX;
    if((g.bt || 0) > BT_MAX) g.bt = BT_MAX;
    var gMax = 99 + 2 * (g.bt || 0);   // 名将最高成长 99（吕布），招皇榜 96 → 突破 10 阶 +20 后上限 119
    if((g.growth || 0) > gMax) g.growth = gMax;
    var lvNMax = (GEN_LV_MAX - 1) * GEN_LV_MAX_LIVES;
    if(g.lvN > lvNMax) g.lvN = lvNMax;
    g.bkB.wu = Math.min(BINGSHU_MAX, g.bkB.wu || 0); g.bkB.zhi = Math.min(BINGSHU_MAX, g.bkB.zhi || 0); g.bkB.tong = Math.min(BINGSHU_MAX, g.bkB.tong || 0);
    var lg = lvGainOf(g);
    g.lvB = {wu: lg.wu * g.lvN, zhi: lg.zhi * g.lvN, tong: lg.tong * g.lvN};
    g.wu = g.talent.wu + g.lvB.wu + (g.btB.wu || 0) + (g.bkB.wu || 0);
    g.zhi = g.talent.zhi + g.lvB.zhi + (g.btB.zhi || 0) + (g.bkB.zhi || 0);
    g.tong = g.talent.tong + g.lvB.tong + (g.btB.tong || 0) + (g.bkB.tong || 0);
    return g;
  }
  function genWu(S, g){ return Math.round((g.wu || 0) * genMult(g)) + equipBonus(S, g).wu; }
  function genZhi(S, g){ return Math.round((g.zhi || 0) * genMult(g)) + equipBonus(S, g).zhi; }
  function genTong(S, g){ return Math.round((g.tong || 0) * genMult(g)) + equipBonus(S, g).tong; }
  function canEquipItem(S, gid, eid){
    var g = genById(S, gid); if(!g) return {ok:false, reason:'武将不存在'};
    var e = equipById(S, eid); if(!e) return {ok:false, reason:'装备不存在'};
    if(g.state === 'march') return {ok:false, reason:genTagText(g) + ' 出征中，不能换装'};
    return {ok:true};
  }
  function equipItem(S, gid, eid){
    var r = canEquipItem(S, gid, eid); if(!r.ok) return r;
    var g = genById(S, gid), e = equipById(S, eid);
    if(e.owner === gid){ if(!g.equip) g.equip = {weapon:null, armor:null, mount:null}; g.equip[e.slot] = eid; return {ok:true, same:true}; }
    if(e.owner){ var og = genById(S, e.owner); if(og && og.equip && og.equip[e.slot] === eid) og.equip[e.slot] = null; }
    if(!g.equip) g.equip = {weapon:null, armor:null, mount:null};
    var oldId = g.equip[e.slot];
    if(oldId){ var oe = equipById(S, oldId); if(oe && oe.owner === gid) oe.owner = null; }
    g.equip[e.slot] = eid; e.owner = gid;
    pushLog(S, '【装备】' + genTagText(g) + ' 换上 ' + equipLabel(e) + '（武+' + equipStats(e).wu + ' 智+' + equipStats(e).zhi + ' 统+' + equipStats(e).tong + '）', 'l-ok');
    return {ok:true};
  }
  function unequipItem(S, eid){
    var e = equipById(S, eid); if(!e) return {ok:false, reason:'装备不存在'};
    if(!e.owner) return {ok:false, reason:'该装备未穿戴'};
    var g = genById(S, e.owner);
    if(g && g.state === 'march') return {ok:false, reason:genTagText(g) + ' 出征中，不能卸装'};
    if(g && g.equip && g.equip[e.slot] === eid) g.equip[e.slot] = null;
    e.owner = null;
    pushLog(S, '【卸下】' + (g ? genTagText(g) + ' 卸下 ' : '') + equipLabel(e) + '，放回背包', 'l-sys');
    return {ok:true};
  }
  function unequipAll(S, gid){
    var g = genById(S, gid); if(!g || !g.equip) return;
    EQUIP_SLOTS.forEach(function(sl){ var eid = g.equip[sl]; if(eid){ var e = equipById(S, eid); if(e && e.owner === gid) e.owner = null; } g.equip[sl] = null; });
  }
  function enhCost(S, e){ return {stone:1, copper: 200 * ((e.enh || 0) + 1) * (e.q || 1) * Math.max(1, e.lv || 1)}; }
  function canEnhance(S, eid){
    var e = equipById(S, eid); if(!e) return {ok:false, reason:'装备不存在'};
    if((e.enh || 0) >= EQUIP_ENH_MAX) return {ok:false, reason:'已强化至顶（+' + EQUIP_ENH_MAX + '）'};
    var c = enhCost(S, e);   // v5.25：只吃强化石，不要铜钱
    if((S.items.stone_enh || 0) < c.stone) return {ok:false, reason:'强化石不足（需 ' + c.stone + '）'};
    return {ok:true, cost:c};
  }
  function enhanceEquip(S, eid){
    var r = canEnhance(S, eid); if(!r.ok) return r;
    var e = equipById(S, eid);
    S.items.stone_enh -= r.cost.stone; e.enh = (e.enh || 0) + 1;
    bumpQuest(S, 'enh', 1);   // v5.15 每日委托
    var st = equipStats(e);
    pushLog(S, '【强化】' + equipLabel(e) + ' 强化成功（武+' + st.wu + ' 智+' + st.zhi + ' 统+' + st.tong + '，−强化石×' + r.cost.stone + '）', 'l-ok');
    return {ok:true, enh:e.enh, stats:st};
  }
  function ampReqEnh(e){ return ((e.amp || 0) + 1) * 3; }
  function ampCost(S, e){ return {stone:(e.amp || 0) + 1, copper: 0}; }   // v5.25 增幅只吃增幅石
  function canAmplify(S, eid){
    var e = equipById(S, eid); if(!e) return {ok:false, reason:'装备不存在'};
    if((e.amp || 0) >= AMP_MAX) return {ok:false, reason:'已增幅至顶（' + AMP_MAX + ' 重）'};
    var req = ampReqEnh(e);
    if((e.enh || 0) < req) return {ok:false, reason:'需先强化至 +' + req + ' 才能增幅第 ' + ((e.amp || 0) + 1) + ' 重'};
    var c = ampCost(S, e);
    if((S.items.stone_amp || 0) < c.stone) return {ok:false, reason:'增幅石不足（需 ' + c.stone + '）'};
    return {ok:true, cost:c, req:req};
  }
  function amplifyEquip(S, eid){
    var r = canAmplify(S, eid); if(!r.ok) return r;
    var e = equipById(S, eid);
    S.items.stone_amp -= r.cost.stone; e.amp = (e.amp || 0) + 1;
    var st = equipStats(e);
    pushLog(S, '【增幅】' + equipLabel(e) + ' 增幅成功 → ' + e.amp + ' 重（全属性 ×' + (1 + e.amp * AMP_STEP).toFixed(2) + '，武+' + st.wu + ' 智+' + st.zhi + ' 统+' + st.tong + '）', 'l-ok');
    return {ok:true, amp:e.amp, stats:st};
  }
  /* ================= v5.9 装备分解 / 三合一合成（多余装备的去处） =================
     分解：未穿戴装备 → 强化石 = 品质 + ⌊强化/3⌋；紫/橙/红 额外 +1 增幅石；铜 = 60×等级×品质
     合成：3 件同部位同品质的未穿戴装备 → 1 件高一品质（取三者最高等级，强化/增幅归零）；红色封顶不再合成 */
  function deconstructValue(e){
    if(!e || !EQUIP_BASE[e.slot]) return null;
    var q = e.q || 1, enh = e.enh || 0, lv = e.lv || 1;
    return { stone_enh: q + Math.floor(enh / 3), stone_amp: (q >= 4 ? 1 : 0), copper: Math.round(60 * lv * q) };
  }
  function canDeconstruct(S, eid){
    var e = equipById(S, eid); if(!e) return {ok:false, reason:'装备不存在'};
    if(e.owner) return {ok:false, reason:'穿戴中的装备不能分解（先卸下）'};
    return {ok:true, value: deconstructValue(e)};
  }
  function deconstructEquip(S, eid){
    var r = canDeconstruct(S, eid); if(!r.ok) return r;
    var e = equipById(S, eid), v = r.value;
    S.items.stone_enh = (S.items.stone_enh || 0) + v.stone_enh;
    if(v.stone_amp) S.items.stone_amp = (S.items.stone_amp || 0) + v.stone_amp;
    S.res.copper += v.copper;
    S.equips = S.equips.filter(function(x){ return x.id !== eid; });
    if(S.bagSel === eid) S.bagSel = null;
    pushLog(S, '【分解】' + equipLabel(e) + ' → 强化石×' + v.stone_enh + (v.stone_amp ? (' 增幅石×' + v.stone_amp) : '') + ' 铜+' + fmt(v.copper), 'l-sys');
    return {ok:true, value:v};
  }
  function combineCandidates(S, slot, q){
    return (S.equips || []).filter(function(e){ return !e.owner && e.slot === slot && (e.q || 1) === q; })
      .sort(function(a, b){ return (a.lv || 1) - (b.lv || 1); });
  }
  function canCombineEquip(S, slot, q){
    if(!EQUIP_BASE[slot]) return {ok:false, reason:'部位无效'};
    q = q || 1;
    if(q >= 6) return {ok:false, reason:'红色已是最高品质，不能再合成'};
    var list = combineCandidates(S, slot, q);
    if(list.length < 3) return {ok:false, reason:'需要 3 件同部位同品质的未穿戴装备（当前 ' + list.length + '）'};
    return {ok:true, slot: slot, q: q, have: list.length, ids: [list[0].id, list[1].id, list[2].id],
      lv: Math.max(list[0].lv || 1, list[1].lv || 1, list[2].lv || 1), nextQ: q + 1, nextName: EQUIP_Q[q + 1].name};
  }
  function combineEquip(S, slot, q){
    var r = canCombineEquip(S, slot, q); if(!r.ok) return r;
    var used = r.ids;
    S.equips = S.equips.filter(function(e){ return used.indexOf(e.id) < 0; });
    if(used.indexOf(S.bagSel) >= 0) S.bagSel = null;
    var ne = rollEquip(S, r.nextQ, r.nextQ, slot, r.lv);
    pushLog(S, '【合成】3 件' + EQUIP_Q[r.q].name + '·' + EQUIP_SLOT_NAME[slot] + ' → ' + equipLabel(ne), 'l-ok');
    return {ok:true, equip: ne};
  }
  /* ================= v5.4 背包丢弃 ================= */
  function dropEquip(S, eid){
    var e = equipById(S, eid); if(!e) return {ok:false, reason:'装备不存在'};
    if(e.owner) return {ok:false, reason:'装备穿戴中，请先卸下再丢弃'};
    var lbl = equipLabel(e);
    S.equips = S.equips.filter(function(x){ return x.id !== eid; });
    if(S.bagSel === eid) S.bagSel = null;
    pushLog(S, '【丢弃】' + lbl + ' 已丢弃', 'l-sys');
    return {ok:true, label:lbl};
  }
  // n：正整数=丢 n 个，-1（或 'all'）=全丢
  function dropItem(S, key, n){
    if(!ITEMS[key]) return {ok:false, reason:'未知物品'};
    var have = S.items[key] || 0;
    if(have < 1) return {ok:false, reason:'没有' + ITEMS[key].name};
    var cnt = (n === -1 || n === 'all' || n === undefined) ? have : Math.min(have, Math.max(1, Math.floor(n)));
    S.items[key] = have - cnt;
    pushLog(S, '【丢弃】' + ITEMS[key].name + ' ×' + cnt + ' 已丢弃', 'l-sys');
    return {ok:true, name:ITEMS[key].name, count:cnt};
  }
  /* ================= v5 宝箱（背包内打开） ================= */
  function openChest(S, key){
    var it = ITEMS[key];
    if(!it || it.kind !== 'chest') return {ok:false, reason:'这不是宝箱'};
    if((S.items[key] || 0) < 1) return {ok:false, reason:'没有' + it.name};
    S.items[key]--;
    var lines = [];
    function gainItem(k, n){ S.items[k] = (S.items[k] || 0) + n; lines.push(ITEMS[k].name + ' ×' + n); }
    if(key === 'chest_bronze'){
      var cop = 150 + Math.floor(rnd(S) * 350); S.res.copper += cop; lines.push('铜 +' + fmt(cop));
      if(rnd(S) < 0.55){ var e1 = rollEquip(S, 1, 2, null, 1 + Math.floor(rnd(S) * 2)); lines.push('装备【' + equipLabel(e1) + '】'); }
      if(rnd(S) < 0.65) gainItem('stone_enh', 1);
      if(rnd(S) < 0.25){ var gd1 = 5 + Math.floor(rnd(S) * 20); S.gold += gd1; lines.push('黄金 +' + gd1); }
    } else if(key === 'chest_silver'){
      var e2 = rollEquip(S, 2, 3, null, 2 + Math.floor(rnd(S) * 3)); lines.push('装备【' + equipLabel(e2) + '】');
      gainItem('stone_enh', 1 + Math.floor(rnd(S) * 2));
      var cop2 = 400 + Math.floor(rnd(S) * 500); S.res.copper += cop2; lines.push('铜 +' + fmt(cop2));
      if(rnd(S) < 0.35) gainItem('stone_amp', 1);
    } else if(key === 'gem_bag'){
      var gLv1 = 1 + Math.floor(rnd(S) * 3), gK1 = rollGem(S, gLv1);
      lines.push('宝石 ' + gemName(gK1));
      if(rnd(S) < 0.4){ var gK2 = rollGem(S, 1 + Math.floor(rnd(S) * 3)); lines.push('宝石 ' + gemName(gK2)); }
    } else {
      var e3 = rollEquip(S, 3, 4, null, 4 + Math.floor(rnd(S) * 3)); lines.push('装备【' + equipLabel(e3) + '】');
      if(rnd(S) < 0.25){ var e4 = rollEquip(S, 4, 6, null, 4 + Math.floor(rnd(S) * 3)); lines.push('额外装备【' + equipLabel(e4) + '】'); }
      gainItem('stone_amp', 1);
      gainItem('stone_enh', 2 + Math.floor(rnd(S) * 2));
      var gd3 = 60 + Math.floor(rnd(S) * 80); S.gold += gd3; lines.push('黄金 +' + gd3);
    }
    pushLog(S, '【开箱】' + it.name + '：' + lines.join('、'), 'l-ok');
    return {ok:true, lines:lines, msg:lines.join('、')};
  }
  // v5.8：君主等级带来的名额贡献封顶 40；将印最多 20 重
  function genCap(S){ return Infinity; }   // v5.21：武将上限直接解锁（不再受君主等级/将印限制）
  function rulerLevel(S){ return 1 + Math.floor(Math.sqrt(Math.max(0, S.ruler.rep) / 100)); }
  /* ================= v5.10 称帝（一统天下）与二周目 =================
     条件：把 7 国 + 黄巾 共 8 座都城全部拿下 → 称帝（奖 5,000 黄金）→ 可「开新朝」进入下一周目（城池重归各国，武将/装备/资源保留） */
  function capitalCities(){ return PLAYABLE_NATIONS.concat(['黄巾']).map(function(n){ return cityIdOf(n, 0); }); }
  function victoryProgress(S){
    var caps = capitalCities(), got = 0, missing = [];
    caps.forEach(function(c){ if(isMine(S, c)) got++; else missing.push(CITY_MAP[c].n + '（' + (CITY_MAP[c].nation) + '）'); });
    return { got: got, total: caps.length, missing: missing };
  }
  function checkEmperor(S){
    if(S.emperor && S.emperor.won) return null;
    var vp = victoryProgress(S);
    if(vp.got >= vp.total){
      S.emperor = { won: true, at: Date.now(), cycle: S.cycle || 1 };
      S.gold += 5000;
      pushLog(S, '【称帝】攻下 8 方都城，天下一统！黄金 +5,000。（地图页可「开新朝」进入下一周目）', 'l-ok');
      return S.emperor;
    }
    return null;
  }
  function canNewCycle(S){ return !!(S.emperor && S.emperor.won); }
  function startNewCycle(S){
    if(!canNewCycle(S)) return {ok:false, reason:'尚未称帝（需先攻下其余 7 国与黄巾的都城）'};
    S.cycle = (S.cycle || 1) + 1;
    CITIES.forEach(function(c){ var k = CITY_KINDS[c.k]; S.cityState[c.c] = {owner: c.nation, wall: k.wall, wallMax: k.wall, wallMaxBonus: +(k.wall / 20000 * 0.01).toFixed(4), gov: null, taxAt: 0}; });
    S.emperor = { won: false, at: 0, cycle: S.cycle };
    S.home = cityIdOf(S.player.nation, 0);
    pushLog(S, '【新朝】第 ' + S.cycle + ' 周目开启：天下城池重归各国，武将 / 装备 / 资源保留。', 'l-ok');
    return {ok:true, cycle: S.cycle};
  }
  /* ================= v5.10 成就（里程碑，达成自动发黄金） ================= */
  var ACHIEVEMENTS = [
    {id:'first_win', name:'初战告捷',   desc:'首次战斗获胜', gold:50, check:function(S){ return (S.stats && S.stats.wins || 0) >= 1; }},
    {id:'wins_100',  name:'身经百战',   desc:'累计获胜 100 场', gold:200, check:function(S){ return (S.stats && S.stats.wins || 0) >= 100; }},
    {id:'lv30',      name:'初露锋芒',   desc:'任一武将达到 Lv30', gold:100, check:function(S){ return (S.generals || []).some(function(g){ return (g.lv || 1) >= 30; }); }},
    {id:'lv60',      name:'登峰造极',   desc:'任一武将达到 Lv60', gold:300, check:function(S){ return (S.generals || []).some(function(g){ return (g.lv || 1) >= GEN_LV_MAX; }); }},
    {id:'bt10',      name:'十阶破限',   desc:'任一武将突破满 10 阶', gold:200, check:function(S){ return (S.generals || []).some(function(g){ return (g.bt || 0) >= BT_MAX; }); }},
    {id:'re3',       name:'三转归一',   desc:'任一武将转生满 3 次', gold:500, check:function(S){ return (S.generals || []).some(function(g){ return (g.re || 0) >= REBIRTH_MAX; }); }},
    {id:'red_eq',    name:'红装加身',   desc:'拥有一件红色装备', gold:300, check:function(S){ return (S.equips || []).some(function(e){ return (e.q || 1) >= 6; }); }},
    {id:'famous10',  name:'将星璀璨',   desc:'麾下有 10 名名将', gold:500, check:function(S){ return (S.generals || []).filter(function(g){ return g.famous; }).length >= 10; }},
    {id:'city20',    name:'开疆拓土',   desc:'攻占他国 / 黄巾城池 20 座', gold:400, check:function(S){ var n = 0; Object.keys(S.cityState || {}).forEach(function(k){ var cs = S.cityState[k]; if(cs && cs.owner === S.player.nation && CITY_MAP[k] && CITY_MAP[k].nation !== S.player.nation) n++; }); return n >= 20; }},
    {id:'gold10k',   name:'富甲一方',   desc:'黄金达到 10,000', gold:200, check:function(S){ return (S.gold || 0) >= 10000; }},
    {id:'barrack20', name:'兵强马壮',   desc:'任一系兵营强化到 20 阶', gold:300, check:function(S){ return ARM_ORDER.some(function(a){ return ((S.barrackEnh || {})[a] || 0) >= BARRACK_ENH_MAX; }); }},
    {id:'tech10',    name:'学究天人',   desc:'任一科技升到 Lv10', gold:200, check:function(S){ return TECH_ORDER.some(function(k){ return ((S.techs || {})[k] || 0) >= TECH_MAX; }); }},
    {id:'equip_full',name:'宝甲齐全',   desc:'任一武将三部位齐备', gold:150, check:function(S){ return (S.generals || []).some(function(g){ return g.equip && EQUIP_SLOTS.every(function(sl){ return !!g.equip[sl]; }); }); }},
    {id:'emperor',   name:'天下一统',   desc:'攻下 8 方都城，称帝', gold:1000, check:function(S){ return !!(S.emperor && S.emperor.won); }},
    {id:'cycle2',    name:'新朝再起',   desc:'开启第 2 周目', gold:500, check:function(S){ return (S.cycle || 1) >= 2; }}
  ];
  function checkAchievements(S){
    if(!S.ach) S.ach = {};
    var got = [];
    ACHIEVEMENTS.forEach(function(a){
      if(S.ach[a.id]) return;
      var ok = false; try{ ok = !!a.check(S); }catch(e){ ok = false; }
      if(ok){ S.ach[a.id] = 1; S.gold += a.gold; got.push(a); pushLog(S, '【成就】' + a.name + '（' + a.desc + '）达成 → 黄金 +' + a.gold, 'l-ok'); }
    });
    return got;
  }
  function achList(S){ return ACHIEVEMENTS.map(function(a){ return {id:a.id, name:a.name, desc:a.desc, gold:a.gold, done: !!(S.ach && S.ach[a.id])}; }); }
  /* ================= v5.10 每日试炼：每日首胜额外奖励 + 每日免费求贤 1 次 ================= */
  function dayKey(nowMs){ var d = new Date(nowMs === undefined ? Date.now() : nowMs); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
  function dailyOf(S, nowMs){
    var k = dayKey(nowMs);
    if(!S.daily || S.daily.day !== k) S.daily = {day: k, firstWin: 0, freePull: 0};
    return S.daily;
  }
  function canDailyFree(S, nowMs){ var d = dailyOf(S, nowMs); return {ok: !d.freePull, reason: d.freePull ? '今日免费求贤已用过' : ''}; }
  function dailyFreePull(S, nowMs){
    var d = dailyOf(S, nowMs);
    if(d.freePull) return {ok:false, reason:'今日免费求贤已用过（明日重置）'};
    d.freePull = 1;
    S.tavern = rollTavern(S, 85, 91);
    S.tavern.cdUntil = 0;
    pushLog(S, '【每日试炼】免费求贤：酒馆换了一批，保底 1 名成长 ≥85 的上将。', 'l-ok');
    return {ok:true};
  }
  // 统兵上限（原版公式 × 突破 × 演武令）—— v5.5：封地只剩主城一处（取消开封地），不再有 fiefCap / hall
  function genCapacity(S, g){
    var cmd = 1 + (S.techs.command || 0) * 0.05;
    var enhSum = 0; ARM_ORDER.forEach(function(a){ enhSum += barrackEnhOf(S, a); });
    cmd *= (1 + 0.02 * enhSum);   // v5.38：兵营强化每阶额外 +2% 统兵
    var bt = 1 + 0.08 * (g.bt || 0);
    var yw = 1 + 0.05 * ((S.buffs && S.buffs.yanwu) || 0);
    // v5.6：等级项用「累计升级次数 lvN」而非显示等级 lv —— 否则先练后转(lv=1) 与 先转后练(lv=20) 统兵会天差地别
    var lvN = (typeof g.lvN === 'number') ? g.lvN : Math.max(0, (g.lv || 1) - 1);
    return Math.max(50, Math.round((20 * lvN + (genTong(S, g) * 3 - 30)) * cmd * bt * yw));
  }
  function genExpNeed(lv){ return 80 * lv * lv; }
  function genTagText(g){ return (g.cls === '勇' ? '勇士' : g.cls + '将') + '·' + g.name; }
  function genInFormation(S, gid){ return (S.formation || []).some(function(f){ return f.gid === gid; }) || (S.armies || []).some(function(a){ return a.squads.some(function(sq){ return sq.gid === gid; }); }); }
  function genPower(S, g){
    // v5.6：等级项同样用累计升级次数 lvN（不是显示等级 lv）→ 先练后转 与 先转后练 战力一致
    var lvN = (typeof g.lvN === 'number') ? g.lvN : Math.max(0, (g.lv || 1) - 1);
    return Math.round(genWu(S, g) * 1.5 + genZhi(S, g) * 1.1 + genTong(S, g) * 1.3 + g.growth * 2 + lvN * 12 + (g.bt || 0) * 45);
  }
  function lvGainOf(g){ return {wu: Math.max(1, Math.round(g.growth / 11)), zhi: Math.max(1, Math.round(g.growth / 13)), tong: Math.max(1, Math.round(g.growth / 16))}; }
  // v5.4：武将「附加三维」= 升级累计(lvB) + 突破累计(btB) + 兵书累计(bkB)；洗髓只重随天赋底子，附加部分原样保留（不再被洗掉）
  function genExtras(g){
    var lv = g.lvB || {wu:0,zhi:0,tong:0}, bt = g.btB || {wu:0,zhi:0,tong:0}, bk = g.bkB || {wu:0,zhi:0,tong:0};
    return {wu: (lv.wu||0) + (bt.wu||0) + (bk.wu||0), zhi: (lv.zhi||0) + (bt.zhi||0) + (bk.zhi||0), tong: (lv.tong||0) + (bt.tong||0) + (bk.tong||0)};
  }
  // 按成长 + 职业重算「天赋三维」底子（与酒馆 rollGeneral 同一套公式；r1/r2/r3 为 0–1 随机数）
  function talentOf(g, r1, r2, r3){
    var base = 34 + g.growth * 0.55 + r1 * 18;
    return {
      wu: Math.round(base + (g.cls === '弓' || g.cls === '骑' ? 10 : 0) + r2 * 6),
      zhi: Math.round(base + (g.cls === '步' ? 10 : 0) + r3 * 6),
      tong: Math.round(base + (g.cls === '勇' ? 14 : (g.cls === '骑' ? 8 : 0)) + ((r2 + r3) / 2) * 6)
    };
  }
  /* v5.7 性能：累计经验闭式解（S2(m)=Σk²）→ 一次算到目标等级；不再逐级 while（打高级黄巾一仗升几千级会卡死） */
  function expSumSq(m){ return m * (m + 1) * (2 * m + 1) / 6; }                      // Σ_{k=1..m} k²
  function expCum(lv){ return 80 * expSumSq(Math.max(0, (lv || 1) - 1)); }            // 从 Lv1 升到 Lv 的累计经验
  function lvOfExp(total){                                                           // 累计经验 → 等级（倍增定界 + 二分，O(log lv)）
    if(!(total > 0)) return 1;
    var lo = 1, hi = 2;
    while(expCum(hi) <= total && hi < 1e150) hi = hi * 2;
    while(hi - lo > 1){ var mid = Math.floor((lo + hi) / 2); if(expCum(mid) <= total) lo = mid; else hi = mid; }
    return lo;
  }
  function addGenExp(S, g, amt){
    amt = Number(amt) || 0; if(!(amt > 0)) return [];
    var oldLv = g.lv || 1;
    if(oldLv >= GEN_LV_MAX){ g.lv = GEN_LV_MAX; g.exp = 0; return []; }   // v5.8：Lv60 封顶，不再吃经验
    var base = expCum(oldLv);
    var total = base + Math.max(0, g.exp || 0) + amt;
    if(!isFinite(total)) total = 1e300;
    var nl = Math.min(GEN_LV_MAX, lvOfExp(total));   // v5.8：等级上限 Lv60
    if(nl > oldLv){
      g.lv = nl; g.exp = (nl >= GEN_LV_MAX) ? 0 : Math.max(0, total - expCum(nl));
      g.lvN = (g.lvN || 0) + (nl - oldLv);          // v5.6：只累加「升级次数」，三维由 recalcGen 按当前成长重算
      recalcGen(g);
      var ups = nl - oldLv;
      return [genTagText(g) + (ups > 1 ? (' 连升 ' + fmt(ups) + ' 级 → Lv' + fmt(nl)) : (' 升至 Lv' + fmt(nl))) + (nl >= GEN_LV_MAX ? '（已达等级上限 Lv' + GEN_LV_MAX + '）' : '') + '（武 ' + fmt(genWu(S, g)) + ' 智 ' + fmt(genZhi(S, g)) + ' 统 ' + fmt(genTong(S, g)) + '）'];
    }
    g.exp = Math.max(0, total - base);
    return [];
  }

  // 酒馆候选（非名将）：默认成长 ≤70；minG 用于 求贤令(76–84)/高级求贤令(85–91)/招皇榜(92–96) 保底
  function rollGeneral(S, minG, maxG){
    var used = {};
    S.generals.forEach(function(g){ used[g.name] = 1; });
    (S.tavern && S.tavern.list || []).forEach(function(g){ used[g.name] = 1; });
    var pool = GEN_NAMES.filter(function(n){ return !used[n] && !FAMOUS[n]; });
    var name = pool.length ? pick(S, pool) : (pick(S, GEN_NAMES) + '·副');
    var cls = pick(S, CLS_LIST);
    var r = rnd(S), growth;
    if(minG){
      var hi = maxG || 96;
      growth = Math.min(hi, minG + Math.floor(rnd(S) * 4));
    } else {
      if(r < 0.34) growth = 40 + Math.floor(rnd(S) * 16);          // 40–55
      else if(r < 0.64) growth = 55 + Math.floor(rnd(S) * 8);      // 55–62
      else if(r < 0.82) growth = 62 + Math.floor(rnd(S) * 6);      // 62–67
      else growth = 67 + Math.floor(rnd(S) * 4);                   // 67–70
      growth = Math.min(TAVERN_CAP, growth);
    }
    var base = 34 + growth * 0.55 + rnd(S) * 18;
    var wu = base + (cls === '弓' || cls === '骑' ? 10 : 0) + rnd(S) * 6;
    var zhi = base + (cls === '步' ? 10 : 0) + rnd(S) * 6;
    var tong = base + (cls === '勇' ? 14 : (cls === '骑' ? 8 : 0)) + rnd(S) * 6;
    var g = mkGeneral(name, cls, wu, zhi, tong, growth, S);
    g.price = Math.round(700 + growth * growth * 0.7 + (wu + zhi + tong) * 3);
    return g;
  }
  function rollTavern(S, minG, maxG){
    var list = [];
    for(var i = 0; i < 3; i++) list.push(rollGeneral(S));
    if(minG){
      var hi = rollGeneral(S, minG, maxG);
      list[Math.floor(rnd(S) * 3) % 3] = hi;
    }
    return {list: list, cdUntil: 0};
  }
  function refreshTavern(S, nowMs){
    var now = nowOf(nowMs);
    if(S.tavern && now < (S.tavern.cdUntil || 0)) return {ok:false, reason:'换一批冷却中（余 ' + Math.ceil((S.tavern.cdUntil - now) / 1000) + ' 秒）'};
    var keep = (S.tavern && S.tavern.cdUntil) || 0;
    S.tavern = rollTavern(S);
    S.tavern.cdUntil = Math.max(keep, now + DUR);
    return {ok:true};
  }
  function canRecruitGen(S, idx){
    var g = S.tavern.list[idx];
    if(!g) return {ok:false, reason:'没有这位武将'};
    if(S.generals.length >= genCap(S)) return {ok:false, reason:'将领名额已满 ' + S.generals.length + '/' + genCap(S) + '（君主每升 2 级 +1，商城管【将印】可再 +1）'};
    if(S.res.copper < g.price) return {ok:false, code:'copper', reason:'铜钱不足（需 ' + fmt(g.price) + '）'};
    return {ok:true};
  }
  function recruitGen(S, idx){
    var r = canRecruitGen(S, idx);
    if(!r.ok) return r;
    var g = S.tavern.list[idx];
    S.res.copper -= g.price;
    S.generals.push(g);
    S.tavern.list.splice(idx, 1);
    pushLog(S, '【酒馆】' + genTagText(g) + ' 加入我军（成长 ' + g.growth + '，武 ' + g.wu + ' 智 ' + g.zhi + ' 统 ' + g.tong + '，−' + fmt(g.price) + '铜）', 'l-ok');
    return {ok:true};
  }
  // 突破：消耗 1 颗突破丹 + 铜；成功率 55% + 祝福值（每次失败 +20，最多 80 → 必成）；成功清零祝福值
  // v5.4：突破无阶数上限、成长无封顶（每阶成长 +3，可一路突破到红太阳），突破丹可无限吃
  function canBreakthrough(S, gid){
    var g = genById(S, gid); if(!g) return {ok:false, reason:'无此武将'};
    if((g.bt || 0) >= BT_MAX) return {ok:false, reason:genTagText(g) + ' 已满阶（' + BT_MAX + ' 阶）'};
    if((S.items.pojun || 0) < 1) return {ok:false, reason:'缺少突破丹'};
    return {ok:true, cost:0, rate: Math.min(1, 0.55 + (g.btLuck || 0) / 100)};
  }
  function breakthrough(S, gid){
    var r = canBreakthrough(S, gid); if(!r.ok) return r;
    var g = genById(S, gid);
    S.items.pojun--;
    var ok = rnd(S) < r.rate;
    if(ok){
      g.bt = (g.bt || 0) + 1; g.btLuck = 0;
      if(!g.btB) g.btB = {wu:0, zhi:0, tong:0};
      g.growth = (g.growth || 0) + 2; g.btB.wu += 2; g.btB.zhi += 1; g.btB.tong += 1;
      recalcGen(g);   // v5.8：成长 +2 后，全部已升的级数按新成长重算（突破即时回溯，先突破后升级 与 先升级后突破 结果相同）
      pushLog(S, '【突破成功】' + genTagText(g) + ' 突破 ' + g.bt + ' 阶！成长 +2 → ' + g.growth + '，武+2 智+1 统+1（已升等级按新成长回溯），武 ' + fmt(genWu(S, g)) + ' 智 ' + fmt(genZhi(S, g)) + ' 统 ' + fmt(genTong(S, g)) + '，统兵上限 ' + fmt(genCapacity(S, g)) + '，战力 ' + fmt(genPower(S, g)), 'l-ok');
      return {ok:true, success:true, g:g};
    }
    g.btLuck = Math.min(80, (g.btLuck || 0) + 20);
    pushLog(S, '【突破失败】' + genTagText(g) + ' 突破未成，祝福值 +20 → ' + g.btLuck + '（下次成功率 ' + Math.round(Math.min(1, 0.55 + g.btLuck / 100) * 100) + '%）', 'l-bad');
    return {ok:true, success:false, g:g};
  }

  /* ================= v5.8 武将转生（黄金 · 最多 3 次 · 倍率 ×1.5^re · 与先后顺序无关） =================
     转生只做三件事：re+1、等级重置 Lv1、经验清零；底账（talent 天赋 / lvN 累计升级次数 / btB 突破累计 / bkB 兵书累计 / growth）原样保留。
     属性由 genWu/genZhi/genTong 实时 = round(基数 × 1.5^re) + 装备 —— 所以：
       · 先练满(Lv/突破/兵书)再转生 → 已练出来的成长不会丢，直接 ×1.5^re；
       · 先转生再练 → 新得的成长同样 ×1.5^re；两种顺序只要最终 升级次数/突破/兵书/转生次数 相同，属性逐点相同。
     黄金消耗 = 500 × 3^已转生次数（500 / 1500 / 4500）；最多 3 次（×1.5 / ×2.25 / ×3.375）。 */
  function rebirthCost(S, g){ return Math.round(REBIRTH_BASE * Math.pow(REBIRTH_GROW, Math.min(REBIRTH_MAX, (g && g.re) || 0))); }
  function canRebirth(S, gid){
    var g = genById(S, gid); if(!g) return {ok:false, reason:'无此武将'};
    if(g.state === 'march') return {ok:false, reason:genTagText(g) + ' 出征中，不能转生'};
    if((g.re || 0) >= REBIRTH_MAX) return {ok:false, reason:genTagText(g) + ' 已转生 ' + REBIRTH_MAX + ' 次（上限）'};
    var c = rebirthCost(S, g);
    if(S.gold < c) return {ok:false, reason:'黄金不足（需 ' + fmt(c) + ' 黄金）'};
    return {ok:true, cost:c};
  }
  function rebirthMultText(re){ return '×' + (Math.round(Math.pow(REBIRTH_MULT_GROW, Math.min(REBIRTH_MAX, re)) * 1000) / 1000); }
  function rebirth(S, gid){
    var r = canRebirth(S, gid); if(!r.ok) return r;
    var g = genById(S, gid);
    S.gold -= r.cost;
    g.re = (g.re || 0) + 1;
    g.lv = 1; g.exp = 0;                    // 等级重置、经验清零；lvN（累计升级次数）不清零 → 已练出的成长不因转生而丢失
    recalcGen(g);
    (S.armies || []).forEach(function(a){ a.squads.forEach(function(sq){ if(sq.gid === gid) sq.count = Math.min(sq.count || 0, genCapacity(S, g)); }); });
    pushLog(S, '【转生】' + genTagText(g) + ' 第 ' + g.re + ' 次转生（等级重置为 Lv1，全部成长动态 ' + rebirthMultText(g.re) + '）→ 武 ' + fmt(genWu(S, g)) + ' 智 ' + fmt(genZhi(S, g)) + ' 统 ' + fmt(genTong(S, g)) + '（统兵 ' + fmt(genCapacity(S, g)) + '，−' + fmt(r.cost) + ' 黄金）', 'l-ok');
    return {ok:true, re: g.re, g: g, cost: r.cost};
  }

  /* ================= v4：遣散（武将下野 / 兵池遣散） ================= */
  function canDismissGen(S, gid){
    var g = genById(S, gid); if(!g) return {ok:false, reason:'无此武将'};
    if(g.state === 'march') return {ok:false, reason:genTagText(g) + ' 正在出征途中，不能遣散'};
    return {ok:true};
  }
  function dismissGen(S, gid){
    var r = canDismissGen(S, gid); if(!r.ok) return r;
    var g = genById(S, gid);
    unequipAll(S, gid);
    S.generals = S.generals.filter(function(x){ return x.id !== gid; });
    (S.armies || []).forEach(function(a){ a.squads = a.squads.filter(function(sq){ return sq.gid !== gid; }); });
    if(g.famous){ delete S.famousTaken[g.name]; S.famousPending = (S.famousPending || []).filter(function(p){ return p.name !== g.name; }); }
    pushLog(S, '【下野】' + genTagText(g) + (g.famous ? ' 解甲归田（名将重回故城，日后可再讨）' : ' 解甲归田'), 'l-sys');
    return {ok:true};
  }
  function canDismissTroops(S, unit, count){
    if(!UNITS[unit]) return {ok:false, reason:'未知兵种'};
    var have = S.troops[unit] || 0;
    if(have < 1) return {ok:false, reason:'兵池没有' + unit};
    return {ok:true, count: Math.min(have, count > 0 ? count : have)};
  }
  function dismissTroops(S, unit, count){
    var r = canDismissTroops(S, unit, count); if(!r.ok) return r;
    S.troops[unit] -= r.count;
    pushLog(S, '【遣散】' + unit + ' ×' + fmt(r.count) + ' 解甲归田（兵池余 ' + fmt(S.troops[unit]) + '）', 'l-sys');
    return {ok:true, count:r.count};
  }

  /* ================= v4：换国（带着基业改换门庭） ================= */
  var CHANGE_NATION_GOLD = 200;
  function canChangeNation(S, nat){
    if(PLAYABLE_NATIONS.indexOf(nat) < 0) return {ok:false, reason:'只能投奔七国之一'};
    if(nat === S.player.nation) return {ok:false, reason:'已经是' + NATIONS[nat].name + '了'};
    if((S.expeditions || []).length || (S.battleQueue || []).length) return {ok:false, reason:'有部队在外，待其归队后才能换国'};
    if(S.gold < CHANGE_NATION_GOLD) return {ok:false, reason:'黄金不足（换国需 ' + CHANGE_NATION_GOLD + ' 黄金）'};
    return {ok:true, cost: CHANGE_NATION_GOLD};
  }
  function changeNation(S, nat){
    var r = canChangeNation(S, nat); if(!r.ok) return r;
    var old = S.player.nation, cnt = 0;
    S.gold -= CHANGE_NATION_GOLD;
    Object.keys(S.cityState || {}).forEach(function(cid){ if(S.cityState[cid].owner === old){ S.cityState[cid].owner = nat; cnt++; } });
    S.player.nation = nat; S.mapNation = nat; S.cityNation = null;
    pushLog(S, '【换国】' + S.ruler.name + ' 率 ' + cnt + ' 城改换门庭：' + NATIONS[old].name + ' → ' + NATIONS[nat].name + '（−' + CHANGE_NATION_GOLD + ' 黄金），从此可讨伐 ' + NATIONS[old].name + ' 故地。', 'l-buy');
    return {ok:true, from: old, to: nat, cities: cnt};
  }

  /* ================= v4：部队（队伍预设：一队 ≤5 将；武将与兵种/目标兵力配一次，之后每次出征按队伍走，出征时自动按兵池补兵） ================= */
  var ARMY_MAX = 6;
  function armyById(S, id){ var a = S.armies || []; for(var i = 0; i < a.length; i++) if(a[i].id === id) return a[i]; return null; }
  function genInAnyArmy(S, gid){ return (S.armies || []).some(function(a){ return a.squads.some(function(sq){ return sq.gid === gid; }); }); }
  function defaultUnitFor(S, g){
    var seq = {'步':['民兵','轻步兵','重步兵','近卫兵'], '弓':['弓兵','弩兵','强弩兵','弩骑兵'], '骑':['轻骑兵','重骑兵','铁骑兵','骁骑兵'], '勇':['弩车','重弩车','投石车','冲城车']};
    var arr = seq[g.cls] || seq['步'];
    for(var i = arr.length - 1; i >= 0; i--){ if(bestBarrack(S, arr[i]) >= TIER_REQ[UNITS[arr[i]].tier]) return arr[i]; }
    return arr[0];
  }
  function armyAdd(S, nowMs, name){
    if(!S.armies) S.armies = [];
    if(!S.armySeq) S.armySeq = 1;
    if(S.armies.length >= ARMY_MAX) return {ok:false, reason:'最多保存 ' + ARMY_MAX + ' 支队伍'};
    var a = {id: 'a' + (S.armySeq++), name: (name || ('第' + (S.armies.length + 1) + '队')).slice(0, 6), squads: []};
    S.armies.push(a);
    pushLog(S, '【部队】新编 ' + a.name + '（可编 1–5 名武将，配好兵种与目标兵力）', 'l-sys');
    return {ok:true, id:a.id};
  }
  function armyDelete(S, id){
    var a = armyById(S, id); if(!a) return {ok:false, reason:'队伍不存在'};
    S.armies = (S.armies || []).filter(function(x){ return x.id !== id; });
    pushLog(S, '【部队】解散 ' + a.name, 'l-sys');
    return {ok:true};
  }
  function armyAddGen(S, id, gid){
    var a = armyById(S, id); if(!a) return {ok:false, reason:'队伍不存在'};
    var g = genById(S, gid); if(!g) return {ok:false, reason:'无此武将'};
    if(a.squads.length >= 5) return {ok:false, reason:'一队最多 5 名武将'};
    if(a.squads.some(function(sq){ return sq.gid === gid; })) return {ok:false, reason:'该武将已在本队'};
    a.squads.push({gid: gid, unit: defaultUnitFor(S, g), count: genCapacity(S, g)});
    return {ok:true};
  }
  function armyRemoveGen(S, id, idx){ var a = armyById(S, id); if(!a || !a.squads[idx]) return {ok:false, reason:'无此位置'}; a.squads.splice(idx, 1); return {ok:true}; }
  function armySetUnit(S, id, idx, unit){
    var a = armyById(S, id), sq = a && a.squads[idx]; if(!sq) return {ok:false, reason:'无此位置'};
    if(!UNITS[unit]) return {ok:false, reason:'未知兵种'};
    var g = genById(S, sq.gid); if(!g) return {ok:false, reason:'无此武将'};
    sq.unit = unit; sq.count = Math.min(Math.max(1, sq.count || 0), genCapacity(S, g));
    return {ok:true};
  }
  function armySetCount(S, id, idx, val){
    var a = armyById(S, id), sq = a && a.squads[idx]; if(!sq) return {ok:false, reason:'无此位置'};
    var g = genById(S, sq.gid); if(!g) return {ok:false, reason:'无此武将'};
    var cap = genCapacity(S, g);
    if(val === 'max') sq.count = cap; else sq.count = Math.max(0, Math.min(cap, (sq.count || 0) + Number(val)));
    return {ok:true};
  }
  function armyRefill(S, id){
    var a = armyById(S, id); if(!a) return {ok:false, reason:'队伍不存在'};
    var capByUnit = {};
    a.squads.forEach(function(sq){ var g = genById(S, sq.gid); if(!g) return; sq.count = genCapacity(S, g); capByUnit[sq.unit] = (capByUnit[sq.unit] || 0) + sq.count; });
    var miss = [];
    for(var u in capByUnit){ var have = S.troops[u] || 0; if(have < capByUnit[u]) miss.push(u + ' 缺 ' + fmt(capByUnit[u] - have)); }
    if(miss.length) pushLog(S, '【补兵】' + a.name + ' 全额配兵，兵池尚缺：' + miss.join('、') + '（出征时按兵池实有带出）', 'l-sys');
    else pushLog(S, '【补兵】' + a.name + ' 全额配兵：兵池充足，可满编出征', 'l-ok');
    return {ok:true, miss: miss};
  }
  /* v5.6：编队的「目标兵力 count」只是目标，真正能带多少要看兵池 —— 这里按队伍顺序从兵池实扣，算出每格 上限/目标/实带 take。
     armyPlan、页面编队行 都用同一套口径：实带 take = min(目标, 上限, 兵池轮到本格时剩余)；出征中的将不占兵池，take=0。 */
  function armyTake(S, a){
    var remain = {}; UNIT_ORDER.forEach(function(u){ remain[u] = S.troops[u] || 0; });
    var out = [];
    ((a && a.squads) || []).forEach(function(sq){
      var g = genById(S, sq.gid);
      var cap = g ? genCapacity(S, g) : 0;
      var want = g ? Math.min(Math.max(0, sq.count || 0), cap) : 0;
      var take = (g && g.state === 'idle') ? Math.min(want, remain[sq.unit] || 0) : 0;
      remain[sq.unit] = Math.max(0, (remain[sq.unit] || 0) - take);
      out.push({cap: cap, want: want, take: take});
    });
    return out;
  }
  function squadTakeOf(S, gid){
    var as = S.armies || [];
    for(var i = 0; i < as.length; i++){
      var sqs = as[i].squads || [];
      for(var j = 0; j < sqs.length; j++) if(sqs[j].gid === gid){
        var tk = armyTake(S, as[i])[j] || {cap: 0, want: 0, take: 0};
        return {army: as[i], sq: sqs[j], idx: j, cap: tk.cap, want: tk.want, take: tk.take};
      }
    }
    return null;
  }
  function armyPlan(S, id){
    var a = armyById(S, id); if(!a) return {ok:false, reason:'队伍不存在'};
    if(!a.squads.length) return {ok:false, reason:'队伍里还没有武将'};
    var tk = armyTake(S, a);
    var list = [], short = [], march = [];
    a.squads.forEach(function(sq, i){
      var g = genById(S, sq.gid); if(!g) return;
      if(g.state !== 'idle'){ march.push(genTagText(g)); return; }
      var t = tk[i] || {cap:0, want:0, take:0};
      if(t.take < t.want) short.push(sq.unit + ' 缺 ' + fmt(t.want - t.take));
      if(t.take > 0) list.push({gid: sq.gid, unit: sq.unit, count: t.take});
    });
    if(march.length) return {ok:false, reason:'行军中：' + march.join('、')};
    if(!list.length) return {ok:false, reason:'兵池不足：队伍配兵凑不齐' + (short.length ? '（' + short.join('、') + '）' : '')};
    return {ok:true, list:list, short:short, full: !short.length};
  }
  function startArmyExpedition(S, kind, targetId, armyId, nowMs){
    if(!armyById(S, armyId)) return {ok:false, reason:'请先选择或新建一支队伍'};
    var plan = armyPlan(S, armyId); if(!plan.ok) return plan;
    return startExpedition(S, kind, targetId, plan.list, nowMs);
  }

  /* ================= v5.11：背水一战已移除（数值封顶后无需用铜粮硬换满编；征兵改为排队招募） ================= */
  function squadOfGen(S, gid){
    var as = S.armies || [];
    for(var i = 0; i < as.length; i++){
      var sqs = as[i].squads || [];
      for(var j = 0; j < sqs.length; j++) if(sqs[j].gid === gid) return {army: as[i], sq: sqs[j]};
    }
    return null;
  }
  /* ================= 商城 / 道具 ================= */
  function canBuy(S, key){
    var it = ITEMS[key];
    if(!it) return {ok:false, reason:'未知商品'};
    if(it.kind === 'buff'){
      var cur = (S.buffs[it.buffKey] || 0);
      if(cur >= it.max) return {ok:false, reason:'已达叠加上限（' + it.max + ' 重）'};
    }
    if(S.gold < it.price) return {ok:false, reason:'黄金不足（需 ' + it.price + '）'};
    return {ok:true, price: it.price};
  }
  function buyItem(S, key){
    var r = canBuy(S, key);
    if(!r.ok) return r;
    var it = ITEMS[key];
    S.gold -= it.price;
    if(it.kind === 'buff'){
      S.buffs[it.buffKey] = (S.buffs[it.buffKey] || 0) + 1;
      pushLog(S, '【商城】购买 ' + it.name + '（−' + it.price + '黄金），当前 ' + S.buffs[it.buffKey] + ' 重。', 'l-buy');
      return {ok:true, buff:true};
    }
    S.items[key] = (S.items[key] || 0) + 1;
    pushLog(S, '【商城】购买 ' + it.name + ' ×1（−' + it.price + '黄金）', 'l-buy');
    return {ok:true};
  }
  // 使用道具：xianling/gaoxian/huangbang 无需 gid；bingshu/jingyan/xisui 需 gid（pojun 走 breakthrough）
  var LING_CFG = {xianling:{min:76, max:84, name:'求贤令'}, gaoxian:{min:85, max:91, name:'高级求贤令'}, huangbang:{min:92, max:96, name:'招皇榜'}};
  function useItem(S, key, gid){
    var it = ITEMS[key];
    if(!it) return {ok:false, reason:'未知道具'};
    if((S.items[key] || 0) < 1) return {ok:false, reason:'没有' + it.name + '（去【商城】购买）'};
    var g, msg = '';
    if(LING_CFG[key]){
      var cfg = LING_CFG[key];
      S.items[key]--;
      S.tavern = rollTavern(S, cfg.min, cfg.max);
      pushLog(S, '【' + cfg.name + '】酒馆换了一批，必有一位成长 ≥' + cfg.min + ' 的武将。', 'l-ok');
      return {ok:true, msg:'酒馆已换一批（保底成长 ≥' + cfg.min + '）'};
    }
    if(it.kind === 'chest') return openChest(S, key);
    if(key === 'mingjiang') return useMingjiang(S);
    if(key === 'guoyun'){
      S.items[key]--; S.natPts = (S.natPts || 0) + 2;
      pushLog(S, '【国运令】国运点 +2（当前 ' + S.natPts + ' 点）', 'l-ok');
      return {ok:true, msg:'国运点 +2（当前 ' + S.natPts + ' 点）'};
    }
    g = genById(S, gid);
    if(!g) return {ok:false, reason:'请在【武将】页选择一名武将'};
    if(key === 'bingshu'){
      if(!g.bkB) g.bkB = {wu:0, zhi:0, tong:0};
      // v5.8：武/智/统 每项兵书累计上限 +30；随机抽一项未满的
      var bkKeys = ['wu','zhi','tong'].filter(function(k){ return (g.bkB[k] || 0) < BINGSHU_MAX; });
      if(!bkKeys.length) return {ok:false, reason:genTagText(g) + ' 的兵书已满（武/智/统 各 +' + BINGSHU_MAX + ' 上限）'};
      S.items[key]--;
      var bkKey = bkKeys[Math.floor(rnd(S) * bkKeys.length)], which = ['wu','zhi','tong'].indexOf(bkKey);
      g.bkB[bkKey] += 3;   // v5.4：兵书加成单独记账，洗髓时保留；v5.6：走 recalcGen 动态派生（转生倍率实时生效）
      recalcGen(g);
      msg = genTagText(g) + ' 研读兵书：' + ['武 +3', '智 +3', '统 +3'][which] + '（洗髓不洗掉）→ 武 ' + fmt(genWu(S, g)) + ' 智 ' + fmt(genZhi(S, g)) + ' 统 ' + fmt(genTong(S, g));
    } else if(key === 'yishu'){
      S.items[key]--;
      if((g.med || 0) >= MED_MAX) return {ok:false, reason:genTagText(g) + ' 的医术已满（' + MED_MAX + '）'};
      g.med = (g.med || 0) + 1;
      msg = genTagText(g) + ' 研读医书：医 +1 → ' + g.med + '（阵亡率 −' + g.med + '%）';
    } else if(key === 'jingyan'){
      S.items[key]--;
      var ups = addGenExp(S, g, 600);
      msg = genTagText(g) + ' 经验 +600' + (ups.length ? ('；' + ups.join('；')) : '');
    } else if(key === 'xisui'){
      // v5.6 洗髓：只重随「天赋底 talent」（逐项只升不降）；等级成长(lvN×当前成长) / 突破累计 / 兵书累计 / 转生倍率 全部照旧，再走 recalcGen 重算 → 洗完绝不低于洗前
      S.items[key]--;
      if(!g.talent) recalcGen(g);
      var nt = talentOf(g, rnd(S), rnd(S), rnd(S));
      g.talent = {wu: Math.max(g.talent.wu, nt.wu), zhi: Math.max(g.talent.zhi, nt.zhi), tong: Math.max(g.talent.tong, nt.tong)};
      recalcGen(g);
      msg = genTagText(g) + ' 洗髓重随：武 ' + fmt(genWu(S, g)) + ' 智 ' + fmt(genZhi(S, g)) + ' 统 ' + fmt(genTong(S, g)) + '（等级/突破/兵书/转生加成保留，天赋只升不降）';
    } else {
      return {ok:false, reason:'该道具请在对应位置使用'};
    }
    pushLog(S, '【' + it.name + '】' + msg, 'l-ok');
    return {ok:true, msg:msg};
  }

  /* ================= 封地 / 建筑查询 ================= */
  function fiefOf(S, cityId){ for(var i = 0; i < S.fiefs.length; i++) if(S.fiefs[i].city === cityId) return S.fiefs[i]; return null; }
  function curFief(S){ return S.fiefs[S.cur] || S.fiefs[0]; }
  function schoolLevel(S){ var m = 0; S.fiefs.forEach(function(f){ f.slots.forEach(function(b){ if(b && b.type === 'school' && b.lv > m) m = b.lv; }); }); return m; }
  function hasBuilding(fief, type){ return fief.slots.some(function(b){ return b && b.type === type; }); }
  function bestBarrack(S, unit){
    var bk = UNIT_TYPE_BUILDING[UNITS[unit].type], m = 0;
    S.fiefs.forEach(function(f){ f.slots.forEach(function(b){ if(b && b.type === bk && b.lv > m) m = b.lv; }); });
    return m;
  }
  function barrackSummary(S){
    var out = {inf:0, arc:0, cav:0, cha:0};
    S.fiefs.forEach(function(f){ f.slots.forEach(function(b){ if(b && out[b.type] !== undefined && b.lv > out[b.type]) out[b.type] = b.lv; }); });
    return out;
  }
  /* ---------- v5.8：兵营黄金强化（每系每阶 +10% 攻/防/血，上限 20 阶；黄金 40×1.3^n） ---------- */
  function barrackEnhOf(S, arm){ return ((S.barrackEnh && S.barrackEnh[arm]) || 0); }
  function barrackEnhCost(S, arm){ return Math.round(BARRACK_ENH_BASE * Math.pow(BARRACK_ENH_GROW, Math.min(BARRACK_ENH_MAX, barrackEnhOf(S, arm)))); }
  function barrackEnhBonus(S, arm){ return barrackEnhOf(S, arm) * BARRACK_ENH_STEP; }
  function canBarrackEnh(S, arm){
    if(!ARM_NAME[arm]) return {ok:false, reason:'未知兵营'};
    if(!(barrackSummary(S)[arm] >= 1)) return {ok:false, reason:'需先建成' + BUILDINGS[arm].name};
    if(barrackEnhOf(S, arm) >= BARRACK_ENH_MAX) return {ok:false, reason:ARM_NAME[arm] + ' 强化已满（' + BARRACK_ENH_MAX + ' 阶）'};
    var c = barrackEnhCost(S, arm);
    if(S.gold < c) return {ok:false, reason:'黄金不足（需 ' + fmt(c) + ' 黄金）'};
    return {ok:true, cost:c};
  }
  function barrackEnh(S, arm){
    var r = canBarrackEnh(S, arm); if(!r.ok) return r;
    S.gold -= r.cost;
    if(!S.barrackEnh) S.barrackEnh = {inf:0, arc:0, cav:0, cha:0};
    S.barrackEnh[arm] = (S.barrackEnh[arm] || 0) + 1;
    var n = S.barrackEnh[arm];
    pushLog(S, '【兵营强化】' + ARM_NAME[arm] + ' → 第 ' + n + ' 阶（攻/防/血各 +' + (n * BARRACK_ENH_STEP * 100) + '%，−' + fmt(r.cost) + ' 黄金）', 'l-buy');
    return {ok:true, enh:n, cost:r.cost};
  }
  // v5.5：全兵总员（兵池 + 伤兵 + 在外）—— 不再有人口上限（房屋已取消），顶栏显示「带甲」
  function marchingCount(S, unit){
    var n = 0;
    (S.expeditions || []).forEach(function(e){ (e.plan || []).forEach(function(p){ if(p.unit === unit) n += p.count; }); });
    (S.battleQueue || []).forEach(function(e){ (e.plan || []).forEach(function(p){ if(p.unit === unit) n += p.count; }); });
    return n;
  }
  function troopTotal(S){
    var n = 0;
    UNIT_ORDER.forEach(function(u){ n += (S.troops[u] || 0) + (S.wounded[u] || 0) + marchingCount(S, u); });
    (S.recruitQ || []).forEach(function(q){ n += q.count; });
    return Math.round(n);
  }
  // 每秒产出（v5.5：封地不再产粮铜，只靠资源点各点独立每秒收益：粮 / 铜 / 强化石 / 增幅石 / 黄金）
  function rates(S){
    var pr = resPointRates(S);
    return {
      food: +pr.food.toFixed(3), copper: +pr.copper.toFixed(3),
      stone_enh: +pr.stone_enh.toFixed(3), stone_amp: +pr.stone_amp.toFixed(3), gold: +pr.gold.toFixed(3)
    };
  }

  /* ================= 造价（全部 10 秒冷却；只有 铜/粮） ================= */
  function buildCost(S, L){
    var dis = Math.max(0.5, 1 - (S.techs.architecture || 0) * 0.03);
    return {copper: Math.round(120 * L * L * dis), food: Math.round(80 * L * L * dis), secs: 0};   // v5：营造即时
  }
  function demolishRefund(fief, slot){
    var b = fief.slots[slot]; if(!b) return {copper:0, secs: 0};
    var inv = 0; for(var L = 1; L <= b.lv; L++) inv += 120 * L * L;
    return {copper: Math.floor(inv * 0.30), secs: 0};
  }
  function techCost(key, curLv){
    var L = curLv;
    return {copper: L === 0 ? 150 : 120 * L * L, food: L === 0 ? 80 : 80 * L * L, secs: 0};   // v5.1：科技即时
  }
  function unitCost(S, unit){
    var u = UNITS[unit], c = Math.round((u.atk + u.hp / 2) * 0.5);
    var dis = Math.max(0.5, 1 - (S.techs.conscript || 0) * 0.03);
    return {copper: Math.max(1, Math.round(c * dis)), food: Math.max(1, Math.round(c * 0.6 * dis))};
  }
  function afford(S, c){
    if(S.res.copper < c.copper) return {ok:false, code:'copper', reason:'铜钱不足（需 ' + fmt(c.copper) + '）'};
    if(S.res.food < c.food) return {ok:false, code:'food', reason:'粮食不足（需 ' + fmt(c.food) + '）'};
    return {ok:true};
  }
  function pay(S, c){ S.res.copper -= c.copper; S.res.food -= c.food; }

  /* ================= 建筑校验 / 动作（每封地同时 1 个工程，10 秒） ================= */
  function canBuild(S, cityId, slot, type){
    var B = BUILDINGS[type], fief = fiefOf(S, cityId);
    if(!B) return {ok:false, code:'none', reason:'未知建筑'};
    if(!fief) return {ok:false, code:'none', reason:'此处没有封地'};
    if(slot < 0 || slot >= SLOTS) return {ok:false, code:'none', reason:'格位无效'};
    if(fief.slots[slot]) return {ok:false, code:'occ', reason:'该格已有建筑'};
    if(fief.job) return {ok:false, code:'busy', reason:'本封地正在施工（' + (BUILDINGS[fief.job.type] ? BUILDINGS[fief.job.type].name : '工程') + '）—— 等它完工再建'};
    if(B.unique && hasBuilding(fief, type)) return {ok:false, code:'unique', reason:'主城限 1 座' + B.name};
    var c = buildCost(S, 1), af = afford(S, c);
    if(!af.ok) return af;
    return {ok:true, cost:c};
  }
  function canUpgrade(S, cityId, slot){
    var fief = fiefOf(S, cityId); if(!fief) return {ok:false, code:'none', reason:'此处没有封地'};
    var b = fief.slots[slot];
    if(!b) return {ok:false, code:'none', reason:'这里是空地'};
    var B = BUILDINGS[b.type], next = b.lv + 1;
    if(next > B.max) return {ok:false, code:'max', reason:'已达上限 Lv' + B.max};
    if(fief.job) return {ok:false, code:'busy', reason:'本封地正在施工（' + (BUILDINGS[fief.job.type] ? BUILDINGS[fief.job.type].name : '工程') + '）—— 等它完工再升'};
    var c = buildCost(S, next), af = afford(S, c);
    if(!af.ok) return af;
    return {ok:true, cost:c, next:next};
  }
  function canDemolish(S, cityId, slot){
    var fief = fiefOf(S, cityId); if(!fief) return {ok:false, code:'none', reason:'此处没有封地'};
    var b = fief.slots[slot];
    if(!b) return {ok:false, code:'none', reason:'这里是空地'};
    if(fief.job) return {ok:false, code:'busy', reason:'本封地正在施工，等完工再拆'};
    return {ok:true, refund: demolishRefund(fief, slot)};
  }
  // v5：营造 / 升级 / 拆除全部即时完成（旧档里残留的 fief.job 由 applyFiefJob 结算）
  function applyFiefJob(S, fief, j){
    if(!BUILDINGS[j.type]) return;                     // v5.5：旧档里已取消的建筑（房屋/农场/大厅…）直接作废
    var cn = CITY_MAP[fief.city].n;
    if(j.action === 'build'){ if(!fief.slots[j.slot]) fief.slots[j.slot] = {type:j.type, lv:1}; pushLog(S, '【竣工】' + cn + ' 第' + (j.slot + 1) + '格 ' + BUILDINGS[j.type].name + ' Lv1 建成', 'l-ok'); }
    else if(j.action === 'up'){ if(fief.slots[j.slot]){ fief.slots[j.slot].lv = j.lv; pushLog(S, '【竣工】' + cn + ' ' + BUILDINGS[j.type].name + ' 升至 Lv' + j.lv, 'l-ok'); } }
    else if(j.action === 'demolish'){ fief.slots[j.slot] = null; S.res.copper += j.refund || 0; pushLog(S, '【拆除】' + cn + ' ' + BUILDINGS[j.type].name + ' 已拆，返还 ' + fmt(j.refund || 0) + ' 铜', 'l-sys'); }
  }
  function startBuild(S, cityId, slot, type, nowMs){
    var r = canBuild(S, cityId, slot, type);
    if(!r.ok) return r;
    pay(S, r.cost);
    var fief = fiefOf(S, cityId);
    fief.slots[slot] = {type:type, lv:1};
    pushLog(S, '【营造】' + CITY_MAP[cityId].n + ' 第' + (slot + 1) + '格 ' + BUILDINGS[type].name + ' Lv1 建成（−' + fmt(r.cost.copper) + '铜 −' + fmt(r.cost.food) + '粮）', 'l-ok');
    return {ok:true, instant:true};
  }
  function startUpgrade(S, cityId, slot, nowMs){
    var r = canUpgrade(S, cityId, slot);
    if(!r.ok) return r;
    var fief = fiefOf(S, cityId), b = fief.slots[slot], oldLv = b.lv;
    pay(S, r.cost);
    b.lv = r.next;
    pushLog(S, '【营造】' + CITY_MAP[cityId].n + ' ' + BUILDINGS[b.type].name + ' Lv' + oldLv + ' → Lv' + r.next + '（−' + fmt(r.cost.copper) + '铜 −' + fmt(r.cost.food) + '粮）', 'l-ok');
    return {ok:true, instant:true, lv:r.next};
  }
  function startDemolish(S, cityId, slot, nowMs){
    var r = canDemolish(S, cityId, slot);
    if(!r.ok) return r;
    var fief = fiefOf(S, cityId), b = fief.slots[slot], oldLv = b.lv;
    fief.slots[slot] = null; S.res.copper += r.refund.copper;
    pushLog(S, '【拆除】' + CITY_MAP[cityId].n + ' ' + BUILDINGS[b.type].name + ' Lv' + oldLv + ' 已拆，返还 ' + fmt(r.refund.copper) + ' 铜', 'l-sys');
    return {ok:true, instant:true, refund:r.refund.copper};
  }

  /* ================= 征兵（v5.11 恢复排队招兵：每 10 兵 1 秒、至少 10 秒；队列最多 8 批，可取消全额返还） ================= */
  function recruitSecs(count){ return Math.max(10, Math.ceil((count || 0) / 10)); }
  function recruitSecsOf(S, count){ return Math.max(5, Math.ceil(recruitSecs(count) * (1 - natOf(S, 'rec') * 0.03))); }   // v5.13 国策：屯田兵役
  function canRecruit(S, unit, count){
    if(!UNITS[unit]) return {ok:false, code:'none', reason:'未知兵种'};
    count = Math.floor(count);
    if(!(count > 0)) return {ok:false, code:'none', reason:'数量须大于 0'};
    var u = UNITS[unit], bk = UNIT_TYPE_BUILDING[u.type], bl = bestBarrack(S, unit), req = TIER_REQ[u.tier];
    if(bl < req) return {ok:false, code:'barrack', reason:'需' + BUILDINGS[bk].name + ' Lv' + req + '（当前 ' + bl + '）'};
    if(S.recruitQ.length >= 8) return {ok:false, code:'queue', reason:'招募队列已满（最多 8 批）'};
    var cost = unitCost(S, unit), tc = cost.copper * count, tf = cost.food * count;
    if(S.res.copper < tc) return {ok:false, code:'copper', reason:'铜钱不足（需 ' + fmt(tc) + '）'};
    if(S.res.food < tf) return {ok:false, code:'food', reason:'粮食不足（需 ' + fmt(tf) + '）'};
    return {ok:true, copper:tc, food:tf, secs: recruitSecsOf(S, count), barrackLv:bl};
  }
  function startRecruit(S, unit, count, nowMs){
    var now = nowOf(nowMs);
    count = Math.floor(count);
    var r = canRecruit(S, unit, count);
    if(!r.ok) return r;
    S.res.copper -= r.copper; S.res.food -= r.food;
    bumpQuest(S, 'rec', count, nowMs);   // v5.15 每日委托
    var doneAt = now + r.secs * 1000;
    S.recruitQ.push({unit: unit, count: count, startAt: now, doneAt: doneAt});
    pushLog(S, '【征兵】' + unit + ' ×' + fmt(count) + ' 开始招募（约 ' + r.secs + ' 秒后入伍，−' + fmt(r.copper) + '铜 −' + fmt(r.food) + '粮）', 'l-buy');
    return {ok:true, queued:true, secs:r.secs, doneAt:doneAt, count:count};
  }
  function cancelRecruit(S, idx){
    var q = S.recruitQ[idx]; if(!q) return {ok:false, reason:'无此任务'};
    var c = unitCost(S, q.unit);
    S.res.copper += c.copper * q.count; S.res.food += c.food * q.count;
    S.recruitQ.splice(idx, 1);
    pushLog(S, '【取消】招募 ' + q.unit + ' ×' + fmt(q.count) + ' 已取消并全额返还', 'l-sys');
    return {ok:true};
  }

  /* ================= 科技（v5.1：即时升级；书院等级与铜粮仍为限制） ================= */
  function canResearch(S, key){
    if(!TECHS[key]) return {ok:false, code:'none', reason:'未知科技'};
    var cur = S.techs[key] || 0, sl = schoolLevel(S);
    if(cur >= TECHS[key].max) return {ok:false, code:'max', reason:'已满级'};
    if(sl <= cur) return {ok:false, code:'school', reason: sl === 0 ? '需先建书院' : ('需书院 Lv' + (cur + 1) + '（当前 Lv' + sl + '）')};
    if(S.research) return {ok:false, code:'researching', reason:'已有研究在进行（' + TECHS[S.research.key].name + '）'};
    var c = techCost(key, cur), af = afford(S, c);
    if(!af.ok) return af;
    return {ok:true, cost:c};
  }
  function startResearch(S, key, nowMs){
    var now = nowOf(nowMs);
    var r = canResearch(S, key);
    if(!r.ok) return r;
    S.res.copper -= r.cost.copper; S.res.food -= r.cost.food;
    S.techs[key] = (S.techs[key] || 0) + 1;
    pushLog(S, '【研究】' + TECHS[key].name + ' → Lv' + S.techs[key] + '（−' + fmt(r.cost.copper) + '铜 −' + fmt(r.cost.food) + '粮）', 'l-tech');
    return {ok:true, instant:true, lv:S.techs[key]};
  }
  function treatWounded(S, unit, count){
    var have = S.wounded[unit] || 0;
    count = Math.max(0, Math.min(have, Math.floor(count)));
    if(!count) return {ok:false, reason:'没有可治疗的伤兵'};
    var cost = count * 10;
    if(S.res.copper < cost) return {ok:false, reason:'铜钱不足（需 ' + fmt(cost) + '）'};
    S.res.copper -= cost; S.wounded[unit] -= count; S.troops[unit] = (S.troops[unit] || 0) + count;
    pushLog(S, '【疗伤】' + unit + ' ×' + fmt(count) + ' 归队（−' + fmt(cost) + '铜）', 'l-ok');
    return {ok:true};
  }

  /* ================= 世界：黄巾（v5.4 无上限单页 · 手动拨等级） ================= */
  function banditAt(S, idx){ return (S.bandits || [])[idx] || null; }
  function banditLabel(idx){ idx = Math.max(0, idx | 0); return BANDIT_ROWS[idx % BANDIT_ROWS.length] + (idx + 1) + '号营'; }
  function rollBanditLoot(S, lv){ return rnd(S) < Math.min(0.35, 0.05 + lv * 0.012) ? 1 : 0; }
  function genBanditPage(S, lv){
    lv = Math.max(BANDIT_LV_MIN, Math.min(BANDIT_LV_MAX, Math.floor(lv || 1)));
    var arr = [];
    for(var i = 0; i < BANDIT_PAGE; i++) arr.push({lv: lv, loot: rollBanditLoot(S, lv)});
    return arr;
  }
  // 手动拨等级：整页换成 lv 级（下=+1 / 上=−1，1–30 级封顶），重新随机 ◆携宝
  function banditSetLv(S, lv){
    lv = Math.max(BANDIT_LV_MIN, Math.min(BANDIT_LV_MAX, Math.floor(lv || 1)));
    S.banditLv = lv; S.bandits = genBanditPage(S, lv); S.banditSel = null;
    return lv;
  }
  function banditLvStep(S, dir){
    var cur = Math.max(BANDIT_LV_MIN, S.banditLv || 1), nxt = Math.max(BANDIT_LV_MIN, Math.min(BANDIT_LV_MAX, cur + (dir < 0 ? -1 : 1)));
    if(nxt === cur) return {ok:false, lv:cur, reason: dir < 0 ? '已是 1 级黄巾，不能再倒退' : ('已是 ' + BANDIT_LV_MAX + ' 级黄巾（上限）')};
    banditSetLv(S, nxt);
    pushLog(S, '【黄巾】营地换为 ' + nxt + ' 级黄巾（' + (dir < 0 ? '上·倒退 −1 级' : '下·上调 +1 级') + '），携宝营地重新随机', 'l-sys');
    return {ok:true, lv:nxt};
  }
  // 灭亡一个补一个：同格立刻重聚一股同级黄巾（◆携宝重新随机）
  function respawnBandit(S, idx){
    var lv = (S.bandits[idx] && S.bandits[idx].lv) || S.banditLv || 1;
    S.bandits[idx] = {lv: lv, loot: rollBanditLoot(S, lv)};
    return S.bandits[idx];
  }
  /* v5.3 黄巾数值：每 3 级跨一个兵种等级（1–3 民兵 / 4–6 轻步兵 / 7–9 重步兵 / 10–13 近卫兵系），每级兵力指数上升，队数随阶 1→5；13 级起附一队投石车（v5.4 等级无上限） */
  function banditBand(lv){ return Math.floor((Math.max(1, lv) - 1) / 3); }                       // 0..∞
  function banditUnitTier(lv){ return Math.min(4, banditBand(lv) + 1); }            // 1..4
  // v5.8：等级 1–30 封顶；每队兵力 150×1.22^(lv−1)（30 级 ≈ 4.8 万）
  function banditSquadCount(lv){ lv = Math.min(BANDIT_LV_MAX, Math.max(1, lv || 1)); return Math.max(1, Math.round(BANDIT_BASE * Math.pow(BANDIT_GROW, lv - 1))); }
  // v5.8：黄巾守将三维 55 × 1.10^(lv−1)（30 级 ≈ 872）
  function banditGenStat(lv){ lv = Math.min(BANDIT_LV_MAX, Math.max(1, lv || 1)); return Math.max(1, Math.round(BANDIT_GEN_BASE * Math.pow(BANDIT_GEN_GROW, lv - 1))); }
  function banditSquadN(lv){ return Math.min(5, banditBand(lv) + 1); }              // 1 队 → 5 队
  function banditSquads(lv){
    var tier = banditUnitTier(lv), units = BANDIT_TIER_UNITS[tier].slice();
    if(lv >= 13) units.push('投石车');                                               // 13 级起：多一队攻城器械
    var n = banditSquadN(lv), cnt = banditSquadCount(lv), bi = banditBand(lv);
    var names = ['黄巾头目', '黄巾渠帅', '黄巾力士', '黄巾将领', '黄巾大帅', '黄巾天公'];
    var out = [], gs = banditGenStat(lv), gz = Math.round(gs * 0.9);
    for(var i = 0; i < n; i++){
      var unit = units[i % units.length];
      var c = unit === '投石车' ? Math.max(20, Math.round(cnt / 8)) : cnt;
      out.push({unit: unit, count: c, gen: mkEnemyGen(names[(bi + i) % names.length], unit, gs, gz, 5 + lv * 2)});
    }
    return out;
  }
  function banditTotal(lv){ var t = 0; banditSquads(lv).forEach(function(q){ t += q.count; }); return t; }
  /* v5.10 黄巾天公营（Boss 关）：30 级黄巾加强版（兵力 ×1.6、守将三维更高），保底橙/红装备 */
  function bossSquads(){
    var lv = BANDIT_LV_MAX, base = banditSquads(lv), gs = Math.round(banditGenStat(lv) * 1.25), gz = Math.round(banditGenStat(lv) * 1.1);
    return base.map(function(q){ return {unit: q.unit, count: Math.max(1, Math.round(q.count * 1.6)), gen: mkEnemyGen('黄巾天公', q.unit, gs, gz, 5 + lv * 2)}; });
  }
  function bossTotal(){ var t = 0; bossSquads().forEach(function(q){ t += q.count; }); return t; }

  /* ================= 世界：资源点（5 类 × 40 坑；随机类别与等级；每次占领只持续 1 小时） ================= */
  function rollResType(S){ return RES_ORDER[Math.floor(rnd(S) * RES_ORDER.length) % RES_ORDER.length]; }
  function rollResLv(S){ return 1 + Math.floor(rnd(S) * RES_LEVEL_MAX); }
  function genResources(S){
    var list = [], id = 1, locs = [];
    PLAYABLE_NATIONS.concat(['黄巾']).forEach(function(nat){ for(var i = 0; i < 5; i++) locs.push(cityIdOf(nat, i)); });   // 7 国 × 5 城 + 黄巾 5 城 = 40 坑
    // 类别均衡随机：5 类各 8 处洗牌，避免全图偏科；等级 1–5 随机
    var pool = []; RES_ORDER.forEach(function(t){ for(var k = 0; k < Math.floor(RES_N / RES_ORDER.length); k++) pool.push(t); });
    for(var i = pool.length - 1; i > 0; i--){ var j = Math.floor(rnd(S) * (i + 1)); var tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp; }
    locs.forEach(function(cid, ci){
      list.push({id:'r' + id++, city:cid, type: pool[ci % pool.length], lv: rollResLv(S), owner:'黄巾', expireAt:0, takenAt:0});
    });
    return list;
  }
  function rerollResource(S, p){
    p.type = rollResType(S); p.lv = rollResLv(S); p.owner = '黄巾'; p.expireAt = 0; p.takenAt = 0; p.remain = 0; p.scale = 1;
    return p;
  }
  // 占领满 1 小时：重归黄巾，并随机换上新的类别与等级（可再被夺取）
  function expireResource(S, p){
    rerollResource(S, p);
    pushLog(S, '【资源点】' + CITY_MAP[p.city].n + ' 郊 占领期满 1 小时，重归黄巾，另换新矿 → ' + RES_TYPES[p.type].name + ' Lv' + p.lv, 'l-sys');
    return p;
  }
  function resourceById(S, id){ for(var i = 0; i < S.resources.length; i++) if(S.resources[i].id === id) return S.resources[i]; return null; }
  function resYield(type, lv){ return RES_TYPES[type] ? lv * RES_TYPES[type].total : 0; }   // v5.18：该点 1 小时总储量（等级 × 单级储量）
  function resPerSec0(type, lv, scale){ return resYield(type, lv) * (scale || 1) / (RES_HOLD_MS / 1000); }        // 储量的均摊每秒 (总储量 × 系数 / 3600)
  function resPerSec(p){
    if(!p || p.owner !== '我') return 0;
    if(p.remain !== undefined && p.remain <= 0) return 0;
    return resPerSec0(p.type, p.lv, p.scale);
  }
  // 资源点独立每秒收益：每个已占点各自计时、各自计入（粮 / 铜 / 强化石 / 增幅石 / 黄金）
  function resPointRates(S){
    var r = {food:0, copper:0, stone_enh:0, stone_amp:0, gold:0};
    (S.resources || []).forEach(function(p){ if(p.owner === '我' && RES_TYPES[p.type]) r[p.type] += resPerSec(p); });
    return r;
  }
  // 守军：等级即兵种阶级（Lv1 民兵系 → Lv4/5 近卫兵系），兵力按等级指数上升
  function resourceGarrison(lv){
    var tier = Math.max(1, Math.min(4, lv));
    var units = BANDIT_TIER_UNITS[tier];
    var cnt = Math.round(80 * Math.pow(1.5, lv - 1));
    var names = ['护矿头目', '流寇首领', '守点渠帅'];
    return units.map(function(u, i){
      return {unit: u, count: cnt, gen: mkEnemyGen(names[i % 3], u, 52 + lv * 4 + i * 2, 44 + lv * 3, 4 + lv * 2)};
    });
  }

  /* ================= 世界：守军 / 敌将 ================= */
  var CLS_OF_TYPE = {'步':'步', '弓':'弓', '骑':'骑', '车':'勇'};
  function mkEnemyGen(name, unit, wu, zhi, lv){ return {name:name, cls: CLS_OF_TYPE[UNITS[unit].type], wu:wu, zhi:zhi, lv:lv}; }
  /* v5.26：城池守军按「等效黄巾等级」生成——小城 20 级、县城 24、郡城 28、州城 33、都城 38（指数上升） */
  var CITY_LV = {'小城':20, '县城':24, '郡城':28, '州城':33, '都城':38};
  function cityGarrisonSquads(city){
    var clv = CITY_LV[city.k] || 20;
    var tier = Math.max(1, Math.min(4, 1 + Math.floor((clv - 1) / 3)));
    var units = BANDIT_TIER_UNITS[tier];
    var per = Math.max(1, Math.round(BANDIT_BASE * Math.pow(BANDIT_GROW, clv - 1)));
    var n = Math.min(5, 3 + Math.floor((clv - 20) / 6));
    var out = [];
    for(var i = 0; i < n; i++) out.push([units[i % units.length], per]);
    return out;
  }
  function cityGarrison(city){
    var k = CITY_KINDS[city.k], clv = CITY_LV[city.k] || 20;
    var gs = Math.max(1, Math.round(BANDIT_GEN_BASE * Math.pow(BANDIT_GEN_GROW, clv - 1)));
    var names = ['守将·' + city.n + '校尉', '守将·' + city.n + '都尉', '守将·' + city.n + '司马', '守将·' + city.n + '将军', '守将·' + city.n + '大将'];
    return cityGarrisonSquads(city).map(function(g, i){
      return {unit: g[0], count: g[1], gen: mkEnemyGen(names[i % names.length], g[0], gs + i * 2, Math.round(gs * 0.9) + i * 2, clv + i * 2)};
    });
  }
  var PGEN = {'步':{name:'都尉甲', wu:82, zhi:78}, '弓':{name:'都尉乙', wu:92, zhi:62}, '骑':{name:'都尉丙', wu:90, zhi:64}, '车':{name:'都尉丁', wu:84, zhi:70}};
  function playerGen(S, unit){
    var t = UNITS[unit].type, p = PGEN[t], lv = 20 + (rulerLevel(S) - 1) * 5, b = 10 + (rulerLevel(S) - 1) * 6;
    return {name:p.name, cls: (t === '车' ? '勇' : t), wu:p.wu + b, zhi:p.zhi + b, tong: Math.round((p.wu + p.zhi) / 2) + b, lv:lv, growth:0};
  }

  /* ================= 世界：开封（v5.5：取消开封地——只有主城一处封地，此函数仅保留返回原因，不再新增封地） ================= */
  function canOpenFief(S, cityId){
    return {ok:false, code:'gone', reason:'本版已取消开封地：封地只在主城一处（书院 + 步/弓/骑/车四大兵营）'};
  }
  function openFief(S, cityId){ return canOpenFief(S, cityId); }

  /* ================= 编队 / 出征（统一 10 秒抵达） ================= */
  function unitMoveSpeed(S, unit){
    return Math.max(1, BE.moveOf({unit: unit}, {tech: {march: 0}}));
  }
  // 编队平均移速 = 各队移速之和 ÷ 编队队数（展示用；整队统一行进、同时抵达/入场）
  function formationSpeed(S, formation){
    var list = (formation || []).filter(function(f){ return f && f.unit; });
    if(!list.length) return 0;
    var sum = 0; list.forEach(function(f){ sum += unitMoveSpeed(S, f.unit); });
    return +(sum / list.length).toFixed(2);
  }
  function expeditionSeconds(){ return 0; }   // v5：无行军耗时，出发即开战
  function targetCity(kind, targetId, S){
    if(kind === 'siege') return targetId;
    if(kind === 'resource'){ var p = S ? resourceById(S, targetId) : null; return p ? p.city : null; }
    return null;
  }
  function canExpedition(S, kind, targetId, formation){
    var list = (formation || []).filter(function(f){ return f && f.gid; });
    if(!list.length) return {ok:false, reason:'尚未编队：先选 1–5 名空闲武将加入编队'};
    if(list.length > 5) return {ok:false, reason:'一队最多 5 名武将（5 支部队）'};
    var seen = {}, byUnit = {};
    for(var i = 0; i < list.length; i++){
      var f = list[i], g = genById(S, f.gid);
      if(!g) return {ok:false, reason:'武将不存在'};
      if(seen[f.gid]) return {ok:false, reason:genTagText(g) + ' 不能重复编入两队'};
      seen[f.gid] = 1;
      if(g.state !== 'idle') return {ok:false, reason:genTagText(g) + ' 正在出征途中'};
      if(!UNITS[f.unit]) return {ok:false, reason:genTagText(g) + ' 还没选兵种'};
      if(!(f.count > 0)) return {ok:false, reason:genTagText(g) + ' 还没分配兵力'};
      if(f.count > genCapacity(S, g)) return {ok:false, reason:genTagText(g) + ' 带兵超过统兵上限 ' + fmt(genCapacity(S, g))};
      byUnit[f.unit] = (byUnit[f.unit] || 0) + f.count;
    }
    for(var u in byUnit){
      if(byUnit[u] > (S.troops[u] || 0)) return {ok:false, reason:'兵池不足：' + u + ' 需 ' + fmt(byUnit[u]) + '，现有 ' + fmt(S.troops[u] || 0)};
    }
    if(kind === 'bandit'){
      var idx = Number(targetId), c = banditAt(S, idx);
      if(!c || idx < 0 || idx >= (S.bandits || []).length) return {ok:false, reason:'没有这个黄巾营地'};
    } else if(kind === 'siege'){
      var ct = CITY_MAP[targetId];
      if(!ct) return {ok:false, reason:'未知城池'};
      var own = S.cityState[targetId].owner;
      if(own === S.player.nation) return {ok:false, reason:'同国城池不可攻伐（' + NATIONS[ct.nation].name + ' 是我军本国）'};
    } else if(kind === 'resource'){
      var p = resourceById(S, targetId);
      if(!p) return {ok:false, reason:'没有这个资源点'};
      if(p.owner === '我') return {ok:false, reason:'此资源点已归我军（占领中，到期后重归黄巾才可再夺）'};
    } else if(kind === 'boss'){
      /* v5.10 黄巾天公营（Boss）：常驻可挑战，无额外校验 */
    } else return {ok:false, reason:'未知出征类型'};
    return {ok:true, list:list, counts:byUnit};
  }
  function startExpedition(S, kind, targetId, formation, nowMs){
    var now = nowOf(nowMs);
    var r = canExpedition(S, kind, targetId, formation);
    if(!r.ok) return r;
    var list = r.list.map(function(f){ return {gid: f.gid, unit: f.unit, count: Math.floor(f.count)}; });
    var avg = formationSpeed(S, list);
    var plan = list.map(function(s){ return {unit: s.unit, count: s.count}; });
    list.forEach(function(s){ S.troops[s.unit] -= s.count; genById(S, s.gid).state = 'march'; });
    var cityId = targetCity(kind, targetId, S);
    var exp = {id: S.expSeq++, kind: kind, targetId: targetId, plan: plan, squads: list, speed: avg, departAt: now, arriveAt: now, cityId: cityId};   // v5：无行军耗时，出发即抵达
    S.expeditions.push(exp);
    var label;
    if(kind === 'bandit') label = '征讨 黄巾·' + banditAt(S, Number(targetId)).lv + ' 级（' + banditLabel(Number(targetId)) + '）';
    else if(kind === 'boss') label = '挑战 黄巾天公营（Boss）';
    else if(kind === 'resource'){ var p = resourceById(S, targetId); label = '夺取 ' + CITY_MAP[p.city].n + ' 郊 ' + RES_TYPES[p.type].name + ' Lv' + p.lv; }
    else label = '攻城 ' + CITY_MAP[cityId].n + '（' + CITY_MAP[cityId].nation + '·' + CITY_MAP[cityId].k + '）';
    pushLog(S, '【出征】' + label + '：' + list.map(function(s){ return genTagText(genById(S, s.gid)) + '·' + s.unit + '×' + fmt(s.count); }).join('、') +
      '；编队平均移速 ' + avg.toFixed(1) + ' → 即刻进场（整队同时入场）。', 'l-buy');
    return {ok:true, arriveAt: now, secs: 0, speed: avg, instant: true};
  }

  /* ================= 战斗准备 / 结算 ================= */
  function genSpecFor(S, s){
    var g = s.gid ? genById(S, s.gid) : null;
    return g ? {name:g.name, cls:g.cls, wu:genWu(S, g), zhi:genZhi(S, g), tong:genTong(S, g), hp: equipBonus(S, g).hp || 0, lv:g.lv, growth:g.growth || 0} : playerGen(S, s.unit);
  }
  function prepBattle(S, exp){
    var defSpec, title, cityId = exp.cityId, bandit = null, city = null, res = null;
    if(exp.kind === 'bandit'){
      bandit = banditAt(S, Number(exp.targetId));
      title = '剿灭黄巾 · ' + bandit.lv + ' 级（' + banditLabel(Number(exp.targetId)) + (bandit.loot ? ' ◆携宝' : '') + '）';
      defSpec = {name:'黄巾军', squads: banditSquads(bandit.lv)};
    } else if(exp.kind === 'boss'){
      title = '剿灭黄巾 · 天公营（Boss）';
      defSpec = {name:'黄巾天公军', squads: bossSquads()};
    } else if(exp.kind === 'resource'){
      res = resourceById(S, exp.targetId);
      title = '夺取' + RES_TYPES[res.type].name + ' · ' + res.lv + ' 级（' + CITY_MAP[res.city].n + ' 郊）';
      defSpec = {name:'流寇守军', squads: resourceGarrison(res.lv)};
    } else {
      city = CITY_MAP[cityId];
      var cs0 = S.cityState[cityId];
      title = '攻占' + city.k + ' · ' + city.n + '（' + NATIONS[cs0.owner].name + '）';
      var slv = siegeLvOf(S), wcut = siegeWallCut(S, cs0.wall);
      var cgSquads = cityGarrison(city);
      if(slv > 0) cgSquads.forEach(function(sq){ sq.count = Math.max(1, Math.round(sq.count * (1 - Math.min(0.20, slv * SIEGE_DEF_STEP)))); });
      defSpec = {name: city.n + '守军', squads: cgSquads, isCity:true, wall: Math.max(0, cs0.wall - wcut), wallMaxBonus: cs0.wallMaxBonus};
    }
    // v4：城里的名将披挂上阵（挂在守军最强的一队上）—— 只要在战场打败他这队，就有机会当场阵擒
    if(city && city.mg && !famousNameTaken(S, city.mg)){
      var f = FAMOUS[city.mg], strongest = 0;
      defSpec.squads.forEach(function(sq, i){ if(sq.count > defSpec.squads[strongest].count) strongest = i; });
      var baseSq = defSpec.squads[strongest];
      baseSq.gen = {name: f.name, cls: f.cls, wu: f.wu, zhi: f.zhi, lv: 20 + (rulerLevel(S) - 1) * 3, growth: f.growth || 0};
      baseSq.famous = city.mg;
    }
    var sqSpec = exp.squads || exp.plan.map(function(p){ return {gid:null, unit:p.unit, count:p.count}; });
    var atkSquads = sqSpec.map(function(s){ return {unit: s.unit, count: s.count, gen: genSpecFor(S, s)}; });
    var B = BE.createBattle({ title: title, seed: 20261226 + (S.expSeq || 1) + Object.keys(S.logs || {}).length, atk: {name: S.player.name + '军', tech: engineTech(S), squads: atkSquads}, def: defSpec });
    B.atk.squads.forEach(function(sq, i){ var sp = sqSpec[i]; if(sp) sq.meta = {gid: sp.gid || null}; });
    B.def.squads.forEach(function(sq, i){ var sp = defSpec.squads[i]; if(sp) sq.meta = sp.famous ? {famous: sp.famous} : {enemy: {name: sp.gen.name, cls: sp.gen.cls, wu: sp.gen.wu, zhi: sp.gen.zhi, lv: sp.gen.lv}}; });
    B.__afterStep = function(bb){ battleAfterStep(S, bb); };
    S.battleCtx = {exp: exp, title: title, cityId: cityId, kind: exp.kind, targetId: exp.targetId};
    return B;
  }

  /* v4：战场抓将 —— 敌方任何一个武将的队伍被打光，当场判定一次“阵擒”（名将 30%+，守将/头目 12%+，我方主将等级越高越易擒） */
  function battleAfterStep(S, B){
    if(!B || !B.def || !B.def.squads) return;
    var topLv = 0;
    (B.atk.squads || []).forEach(function(sq){ var m = sq.meta; if(m && m.gid){ var g = genById(S, m.gid); if(g && g.lv > topLv) topLv = g.lv; } });
    var lvBonus = Math.min(0.12, topLv * 0.004);
    B.def.squads.forEach(function(sq){
      var m = sq.meta; if(!m || m.checked || sq.count > 0) return;
      m.checked = true;
      var isFam = !!m.famous;
      if(isFam && famousNameTaken(S, m.famous)) return;
      var chance = (isFam ? 0.30 : 0.12) + lvBonus;
      var who = isFam ? FAMOUS[m.famous].name : m.enemy.name, pct = Math.round(chance * 100) + '%';
      if(rnd(S) >= chance){
        B.log.push({t:'✕ 敌将 ' + who + ' 队覆灭，阵擒未成，突围而去（该次几率 ' + pct + '）', c:'l-sys'});
        return;
      }
      var cap = isFam ? captureFamous(S, m.famous, B.title) : captureEnemy(S, m.enemy, B.title);
      if(!cap) return;
      var crPct = Math.round(captiveRate(S, cap) * 100) + '%';
      B.log.push({t:'★★ 阵擒！战场上击败 ' + (cap.famous ? '名将 ' : '敌将 ') + genTagText(cap) + '，押入俘虏营（成长 ' + cap.growth + ' 武 ' + cap.wu + ' 智 ' + cap.zhi + ' 统 ' + cap.tong + '；【武将】页→俘虏营 可劝降，初始几率 ' + crPct + ' · 铜 ' + fmt(captiveCost(S, cap)) + '）', c:'l-win'});
      pushLog(S, '【阵擒】' + B.title + '：' + (cap.famous ? '名将 ' : '敌将 ') + genTagText(cap) + ' 被击败，押入俘虏营（【武将】页可劝降，几率 ' + crPct + '）', 'l-ok');
    });
  }

  /* v4：增援 —— 战斗进行中，另一支队伍抵达同一目标，直接加入攻方阵列（有空位就从跑道走入，满员则场外待命等补位） */
  function reinforceBattle(S, B, exp){
    if(!B || B.done || !exp) return {ok:false, reason:'战斗已结束'};
    var specs = exp.squads || (exp.plan || []).map(function(p){ return {gid:null, unit:p.unit, count:p.count}; });
    if(!specs.length) return {ok:false, reason:'无兵可增'};
    var added = 0, txt = [];
    specs.forEach(function(sp){
      if(!(sp.count > 0)) return;
      var sq = BE.addSquad(B, 'atk', {unit: sp.unit, count: sp.count, gen: genSpecFor(S, sp)});
      if(sq){ sq.meta = {gid: sp.gid || null, reinforce: true}; added += sp.count;
        var g = sp.gid ? genById(S, sp.gid) : null;
        txt.push((g ? genTagText(g) : '义军') + '·' + sp.unit + '×' + fmt(sp.count)); }
    });
    if(added <= 0) return {ok:false, reason:'无可上阵的援兵'};
    B.log.push({t:'⇉ 增援抵达！' + txt.join('、') + ' 杀入战场（共 ' + fmt(added) + ' 兵）', c:'l-reinf'});
    pushLog(S, '【增援】' + B.title + '：援军 ' + fmt(added) + ' 兵杀入战场', 'l-buy');
    return {ok:true, added: added};
  }
  /* v4：撤退 —— 攻方主动撤退，残部带回封地 */
  function retreatBattle(S, B){
    if(!B || B.done) return {ok:false, reason:'战斗已结束'};
    BE.retreatBattle(B);
    return {ok:true};
  }

  /* ================= v5.3 统一战利品标准：打城 / 剿黄巾 / 夺资源点 都按同一套「歼敌战力」结算 =================
     歼敌战力 = Σ(每队起始兵力 × 兵种等级 tier 1–4)
     铜 ×5 ｜ 粮 ×7 ｜ 声望 ×0.3 ｜ 黄金 ×0.05（必掉，至少 1） */
  function forceScore(squads){
    var sc = 0;
    (squads || []).forEach(function(q){
      var u = UNITS[q.unit]; if(!u) return;
      var n = (q.start !== undefined && q.start !== null) ? q.start : (q.count || 0);
      sc += Math.max(0, n) * u.tier;
    });
    return Math.round(sc);
  }
  function spoilsOf(score){
    var s = Math.max(1, Math.round(score || 0));
    return {score: s, copper: Math.round(s * LOOT_STD.copper), food: Math.round(s * LOOT_STD.food), rep: Math.round(s * LOOT_STD.rep), gold: Math.max(1, Math.round(s * LOOT_STD.gold))};
  }
  function applySpoils(S, L){
    var tx = +(1 + natOf(S, 'tax') * 0.05 + titleBonus(S).tax).toFixed(4), gx = +(1 + natOf(S, 'gold') * 0.05).toFixed(4);   // v5.13 国策：轻徭 / 贡金；v5.14 称号
    var cL = Math.round(L.copper * tx), fL = Math.round(L.food * tx), gL = Math.round(L.gold * gx);
    S.res.copper += cL; S.res.food += fL; S.ruler.rep += L.rep; S.gold += gL;
    return '战利品（歼敌战力 ' + fmt(L.score) + '）：铜 +' + fmt(cL) + ' ｜ 粮 +' + fmt(fL) + ' ｜ 黄金 +' + fmt(gL) + ' ｜ 声望 +' + fmt(L.rep) + ((tx > 1 || gx > 1) ? ('（国策加成：铜粮 ×' + tx + '、黄金 ×' + gx + '）') : '');
  }

  // v5.7：战斗经验只认「等效等级」：黄巾 = 其等级；资源点 = 等级×3；城 = 城类 glv（小城10 / 县城15 / 郡城20 / 州城25 / 都城30）
  function expGainOf(S, ctx){
    ctx = ctx || {};
    var kind = ctx.kind || (ctx.exp && ctx.exp.kind);
    if(kind === 'bandit'){ var c = banditAt(S, Number(ctx.targetId)); var bl = Math.max(1, c ? c.lv : 1); return Math.round(EXP_PER_LV2 * bl * bl); }
    if(kind === 'boss') return Math.round(EXP_PER_LV2 * BANDIT_LV_MAX * BANDIT_LV_MAX * 1.5);
    if(kind === 'resource'){ var p = resourceById(S, ctx.targetId); var rl = Math.max(1, (p ? p.lv : 1) * 3); return Math.round(EXP_PER_LV2 * rl * rl); }
    var city = CITY_MAP[ctx.cityId], K = city ? CITY_KINDS[city.k] : null;
    var cl = K ? K.glv : 10; return Math.round(EXP_PER_LV2 * cl * cl);
  }
  function settleBattle(S, B){
    var ctx = S.battleCtx || {};
    var exp = ctx.exp || {};
    var kind = ctx.kind || exp.kind;
    var cityId = ctx.cityId;
    var title = ctx.title || '';
    var win = (B.winner === 'atk' && !B.retreat);
    var defTotal = B.def.startTotal;
    var expGain = win ? expGainOf(S, ctx) : 20;   // v5.7：经验按「等效等级² × 40」给（不再按守方兵力线性给 → 不会一仗升几千级）
    // v5.3 统一战利品：无论打城 / 剿黄巾 / 夺资源点，都按守方「歼敌战力」同一套公式结算（黄金必掉）
    var spoil = spoilsOf(forceScore(B.def.squads));
    var lossTxt = [], genTxt = [], lvTxt = [];
    // v4：按每队的 meta 结算（含行军途中增援进来的队伍；老档没 meta 则退回按顺序对 exp.squads）
    var fallbackSpec = exp.squads || (exp.plan || []).map(function(p){ return {gid:null, unit:p.unit, count:p.count}; });
    var fbIdx = 0;
    B.atk.squads.forEach(function(sq){
      var m = sq.meta || fallbackSpec[fbIdx++] || {};
      var start = (sq.meta ? sq.start : (m.count || sq.start || 0)), alive = Math.max(0, sq.count);
      var gm0 = m.gid ? genById(S, m.gid) : null;
      var medV = gm0 ? (gm0.med || 0) : 0;   // v5.38：医 越高，伤员越多、阵亡越少
      var woundRate = Math.min(0.95, 0.4 + 0.01 * medV);
      var loss = Math.max(0, start - alive), wound = Math.floor(loss * woundRate), dead = loss - wound;
      S.troops[sq.unit] = (S.troops[sq.unit] || 0) + alive;
      S.wounded[sq.unit] = (S.wounded[sq.unit] || 0) + wound;
      lossTxt.push(sq.unit + ' ' + fmt(start) + ' → ' + fmt(alive) + '（阵亡 ' + fmt(dead) + ' ｜ 伤兵 ' + fmt(wound) + '）');
      var g = m.gid ? genById(S, m.gid) : null;
      if(g){
        g.state = 'idle';
        var ups = addGenExp(S, g, expGain);
        ups.forEach(function(x){ lvTxt.push(x); });
        genTxt.push(genTagText(g) + ' 经验 +' + fmt(expGain) + '（Lv' + fmt(g.lv) + '，统兵 ' + fmt(genCapacity(S, g)) + '）');
      }
    });

    var captured = false, cleared = false, settle = [];
    if(win){
      settle.push(applySpoils(S, spoil));
      // v5.10 每日试炼：每天第一场胜利额外奖励
      (function(){ var dd = dailyOf(S); if(!dd.firstWin){ dd.firstWin = 1; S.gold += 100; S.res.copper += 1000; S.res.food += 1000; settle.push('★ 每日首胜：额外 黄金 +100、铜 +1,000、粮 +1,000'); } })();
      if(kind === 'bandit'){
        var idx = Number(ctx.targetId), cell = banditAt(S, idx), L = cell.lv;
        // v5.19：全物品加权掉落（装备 / 宝石 / 强化石 / 增幅石 / 全部商城道具 / 黄金 / 铜）
        var dropTxt = banditLootDrop(S, L, !!cell.loot);
        if(dropTxt) settle.push(dropTxt);
        cleared = true; S.banditKills = (S.banditKills || 0) + 1;
        S.banditBest = Math.max(S.banditBest || 1, L || 1);   // v5.30：记录已剿最高黄巾等级
        bumpQuest(S, 'kill', 1);   // v5.15 每日委托
        var nc = respawnBandit(S, idx);
        settle.push('黄巾溃散，' + banditLabel(idx) + ' 又聚起一股' + nc.lv + ' 级流寇' + (nc.loot ? '（◆携宝）' : '') + '。');
        pushLog(S, '【战利品】' + title + ' → 铜+' + fmt(spoil.copper) + ' 粮+' + fmt(spoil.food) + ' 黄金+' + fmt(spoil.gold) + ' 声望+' + fmt(spoil.rep) + (dropTxt ? (' ｜ ' + dropTxt) : ''), 'l-ok');
      } else if(kind === 'boss'){
        // v5.10 天公营（Boss）：保底 1 件橙/红装备（35% 红）+ 1 件 30 级装备 + 黄金 + 强化石/增幅石
        var bq = rnd(S) < 0.35 ? 6 : 5;
        var beq = rollEquip(S, bq, bq, null, EQUIP_LV_MAX);
        var beq2 = dropEquipByLv(S, EQUIP_LV_MAX);
        var bgold = 200 + Math.floor(rnd(S) * 200);
        S.gold += bgold;
        S.items.stone_enh = (S.items.stone_enh || 0) + 2;
        S.items.stone_amp = (S.items.stone_amp || 0) + 1;
        S.bossKills = (S.bossKills || 0) + 1;
        S.banditBest = Math.max(S.banditBest || 1, BANDIT_LV_MAX);   // 天公营 = 30 级
        bumpQuest(S, 'boss', 1);   // v5.15 每日委托
        var bgem = rollGem(S, rnd(S) < 0.35 ? 5 : 4);
        settle.push('★★ 天公营溃散！缴获 【' + equipLabel(beq) + '】、装备 【' + equipLabel(beq2) + '】、宝石 ' + gemName(bgem) + '、黄金 +' + fmt(bgold) + '、强化石×2、增幅石×1（累计讨伐 ' + S.bossKills + ' 次）');
        pushLog(S, '【天公营】' + title + ' 取胜：缴获 ' + equipLabel(beq) + ' 等战利品（累计 ' + S.bossKills + ' 次）', 'l-ok');
        cleared = true;
      } else if(kind === 'resource'){
        var p = resourceById(S, ctx.targetId);
        var nowT = S.lastTick || Date.now();
        if(p){ p.owner = '我'; p.takenAt = nowT; p.expireAt = nowT + RES_HOLD_MS; p.scale = lootScale(S); p.remain = Math.round(resYield(p.type, p.lv) * p.scale); }
        cleared = true;
        var rty = RES_TYPES[p.type], rps = resPerSec(p);
        settle.push('★ 占领 ' + CITY_MAP[p.city].n + ' 郊 ' + rty.name + ' Lv' + p.lv + '：' + rty.ch + ' +' + fmt(rps) + '/秒，持续 1 小时（到期重归黄巾，随机另换新矿）');
        pushLog(S, '【资源点】' + CITY_MAP[p.city].n + ' 郊 ' + rty.name + '（Lv' + p.lv + '）归入我军：' + rty.ch + ' +' + fmt(rps) + '/秒，占领 1 小时（到期可再夺）', 'l-ok');
      } else {
        var city = CITY_MAP[cityId], k = CITY_KINDS[city.k], cs = S.cityState[cityId];
        if(B.def.wall <= 0){
          captured = true; cs.owner = S.player.nation; cs.wall = 0;
          cs.gov = null; cs.taxAt = 0; cs.dev = 0; S.natPts = (S.natPts || 0) + 1;   // v5.13：新占城池重置城主、国运点 +1；v5.22 城建归零
          bumpQuest(S, 'siege', 1);   // v5.15 每日委托
          settle.push('◆ 国运点 +1（当前 ' + S.natPts + '）——【地图】页可点国策');
          S.ruler.rep += k.rep;
          settle.push('破城另加：声望 +' + fmt(k.rep));
          settle.push('★ 城门告破 —— ' + city.n + ' 已归我军！');
          pushLog(S, '【破城】' + city.n + ' 归入我军（黄金 +' + fmt(spoil.gold) + '，声望 +' + fmt(spoil.rep + k.rep) + '）', 'l-ok');
          if(rnd(S) < 0.5){
            var eqLv = { '小城':2, '郡城':4, '州城':6, '都城':8 }[k] || 3;   // v5.4：破城缴获装备的等级 = 城类（小城2/郡城4/州城6/都城8）
            var eqc = dropEquipByLv(S, eqLv);
            settle.push('◆ 缴获装备：' + equipLabel(eqc));
          }
          if(rnd(S) < 0.3){ S.items.chest_bronze = (S.items.chest_bronze || 0) + 1; settle.push('◆ 缴获 青铜宝箱 ×1'); }
          if(rnd(S) < 0.35){ var cg = rollGem(S, gemLvFor(({ '小城':2, '郡城':4, '州城':6, '都城':8 }[k] || 3) * 3)); settle.push('◆ 缴获宝石：' + gemName(cg)); }
          // 名将城破被俘（唯一；战场没擒到的话，破城时再给一次机会）→ 押入俘虏营，可劝降
          if(city.mg && !famousNameTaken(S, city.mg)){
            var fcap = captureFamous(S, city.mg, city.n + ' 城破');
            if(fcap){
              settle.push('★★ 名将' + fcap.name + ' 城破被俘！押入俘虏营（【武将】页→俘虏营 劝降，初始几率 ' + Math.round(captiveRate(S, fcap) * 100) + '% · 铜 ' + fmt(captiveCost(S, fcap)) + '）');
              pushLog(S, '【俘虏】' + city.n + ' 城破，名将 ' + fcap.name + ' 被俘，押入俘虏营（【武将】页可劝降）', 'l-ok');
            }
          }
        } else {
          cs.wall = B.def.wall;
          settle.push('城门未破（城墙余 ' + fmt(B.def.wall) + '）：守军溃散，城池未下 —— 可再攻（城将未擒可再战再擒）。');
        }
        if(captured && checkEmperor(S)) settle.push('★★★ 天下一统 —— 称帝！黄金 +5,000（地图页可「开新朝」进入下一周目）');
      }
    } else {
      settle.push('我军失利，残部退回封地，伤兵入营。');
      if(B.retreat) settle[settle.length - 1] = '我军撤退，残部退回封地。';
    }
    settle.push('战损：' + lossTxt.join('；'));
    if(genTxt.length) settle.push('武将：' + genTxt.join('；'));
    if(lvTxt.length) settle.push('升级：' + lvTxt.join('；'));

    var rep = {time: Date.now(), kind: kind, title: title, win: win, captured: captured, cleared: cleared, tick: B.tick, settle: settle};
    S.lastOutcome = rep;
    if(!S.stats) S.stats = {wins: 0, losses: 0};
    if(win) S.stats.wins++; else S.stats.losses++;
    checkAchievements(S);
    S.battleCtx = null;
    pushLog(S, '【战果】' + title + ' —— ' + (win ? (captured ? '破城占领' : (kind === 'bandit' ? '剿灭' : (kind === 'resource' ? '占领资源点' : '击溃守军，城门未破'))) : (B.retreat ? '撤退' : '战败')), win ? 'l-ok' : 'l-bad');
    return rep;
  }
  function resolveExpedition(S, exp){
    var B = prepBattle(S, exp);
    var guard = 0;
    while(!B.done && guard++ < 8000){ BE.stepBattle(B); if(B.__afterStep) B.__afterStep(B); }
    return settleBattle(S, B);
  }
  function runQueuedBattles(S){
    var out = [];
    while(S.battleQueue && S.battleQueue.length){
      var exp = S.battleQueue.shift();
      out.push(resolveExpedition(S, exp));
    }
    return out;
  }

  /* ================= 时间推进（真实时间：资源按秒累积 + 10 秒冷却完成 + 抵达排队） ================= */
  function tick(S, nowMs){
    var now = nowOf(nowMs);
    if(!S.lastTick) S.lastTick = now;
    var dt = (now - S.lastTick) / 1000;
    if(dt < 0) dt = 0;
    if(dt > 3600) dt = 3600;
    if(dt > 0){
      S.lastTick = now;
      var r = rates(S);
      S.res.food += r.food * dt; S.res.copper += r.copper * dt;
      // v5.3：强化石 / 增幅石 / 黄金 每秒产出（可能是小数）先入累加器，满 1 入账
      var acc = S.acc || (S.acc = {enh:0, amp:0, gold:0});
      acc.enh = (acc.enh || 0) + (r.stone_enh || 0) * dt; acc.amp = (acc.amp || 0) + (r.stone_amp || 0) * dt; acc.gold = (acc.gold || 0) + (r.gold || 0) * dt;
      var ne = Math.floor(acc.enh); if(ne > 0){ S.items.stone_enh = (S.items.stone_enh || 0) + ne; acc.enh -= ne; }
      var na = Math.floor(acc.amp); if(na > 0){ S.items.stone_amp = (S.items.stone_amp || 0) + na; acc.amp -= na; }
      var ng = Math.floor(acc.gold); if(ng > 0){ S.gold += ng; acc.gold -= ng; }
    }
    // ⑤ 资源点：每个已占点独立计时，满 1 小时到期 → 重归黄巾并随机换类别 / 等级
    (S.resources || []).forEach(function(p){
      if(p.owner !== '我') return;
      if(p.expireAt && now >= p.expireAt){ expireResource(S, p); return; }
      if(p.remain === undefined){ p.scale = p.scale || lootScale(S); p.remain = Math.round(resYield(p.type, p.lv) * p.scale); }
      p.remain = Math.max(0, p.remain - resPerSec0(p.type, p.lv, p.scale) * dt);
      if(p.remain <= 0){ var oTy = RES_TYPES[p.type].name; expireResource(S, p); pushLog(S, '【资源点】' + CITY_MAP[p.city].n + ' 郊 ' + oTy + ' 已采尽，重归黄巾，另换新矿 → ' + RES_TYPES[p.type].name + ' Lv' + p.lv, 'l-sys'); }
    });
    if(!S.battleQueue) S.battleQueue = [];
    // ① 建筑（每封地一个工程）
    S.fiefs.forEach(function(fief){
      var j = fief.job;
      if(j && now >= j.doneAt){ fief.job = null; applyFiefJob(S, fief, j); }
    });
    // ② 征兵（v5.11 排队：到期批次入伍）
    for(var qi = S.recruitQ.length - 1; qi >= 0; qi--){
      var rq = S.recruitQ[qi];
      if(!rq.doneAt) rq.doneAt = now;
      if(now >= rq.doneAt){
        S.recruitQ.splice(qi, 1);
        S.troops[rq.unit] = (S.troops[rq.unit] || 0) + rq.count;
        pushLog(S, '【入伍】' + rq.unit + ' ×' + fmt(rq.count) + ' 入伍', 'l-ok');
      }
    }
    // ③ 科技（v5.1 即时：仅旧档残留研究中会立刻完成）
    if(S.research){
      var k = S.research.key; S.research = null; S.techs[k] = (S.techs[k] || 0) + 1;
      pushLog(S, '【科技】' + TECHS[k].name + ' 升至 Lv' + S.techs[k], 'l-tech');
    }
    // ④ 抵达 → 排队开战
    for(var i = S.expeditions.length - 1; i >= 0; i--){
      if(now >= S.expeditions[i].arriveAt){
        var exp = S.expeditions.splice(i, 1)[0];
        S.battleQueue.push(exp);
        pushLog(S, '【抵达】远征军抵达目标，即将开战。', 'l-sys');
      }
    }
    checkAchievements(S);
    checkTitles(S);
    S.lastSeenAt = now;   // v5.15 离线收益锚点
    return S;
  }

  /* ================= 对战斗内核的接口 ================= */
  function equipAffixBonus(S){
    var b = {atk: 0, def: 0, hp: 0};
    (S.equips || []).forEach(function(e){
      if(!e.owner || !e.affixes || !e.affixes.length) return;
      e.affixes.forEach(function(id){ var a = affixOf(id); if(a) b[a.id] += a.step; });
    });
    return b;
  }
  function engineTech(S){
    var t = S.techs, qb = 0.04 * ((S.buffs && S.buffs.qiangbing) || 0);
    // v5.5：四大兵营用黄金强化「兵种基础属性」—— arm 为 兵种类型(步/弓/骑/车) → 攻/防/血 统一加成
    var arm = {};
    ARM_ORDER.forEach(function(a){ arm[ARM_UNIT_TYPE[a]] = +(barrackEnhBonus(S, a) + tacticOf(S, a) * TACTIC_STEP).toFixed(4); });
    var ab = equipAffixBonus(S);   // v5.10 装备词条（穿戴着才生效）
    var gb2 = equipGemBonus(S), sb2 = equipSetBonus(S), cb2 = codexBonus(S);   // v5.12 宝石 / 套装 / 图鉴
    var nb2 = natOf(S, 'atk') * 0.02, nd2 = natOf(S, 'def') * 0.02, nh2 = natOf(S, 'hp') * 0.02;   // v5.13 国策
    var tb2 = titleBonus(S);   // v5.14 称号
    var cyc = cycleBonus(S);   // v5.15 周目加成
    return {
      atk: +((t.iron || 0) * 0.04 + qb + ab.atk + gb2.atk + sb2.atk + cb2 + nb2 + tb2.atk + cyc).toFixed(4),
      def: +((t.armor || 0) * 0.03 + qb + ab.def + gb2.def + sb2.def + cb2 + nd2 + tb2.def + cyc).toFixed(4),
      hp:  +((t.herb || 0) * 0.05 + ab.hp + gb2.hp + sb2.hp + cb2 + nh2 + tb2.hp + cyc).toFixed(4),
      arc: +((t.ballistics || 0) * 0.06).toFixed(4),
      cav: +((t.riding || 0) * 0.03).toFixed(4),
      inf: +((t.formation || 0) * 0.05).toFixed(4),
      chariot: +((t.chariot || 0) * 0.03).toFixed(4),
      arm: arm,
      march: 0
    };
  }
  function armySummary(S){
    var list = [];
    UNIT_ORDER.forEach(function(u){
      var n = S.troops[u] || 0, w = S.wounded[u] || 0, m = marchingCount(S, u);
      if(n > 0 || w > 0 || m > 0) list.push({unit:u, count:n, wounded:w, marching:m, pop:(n + w + m) * UNITS[u].pop});
    });
    return list;
  }

  /* ================= 存读档 ================= */
  function serialize(S){
    var c = clone(S); return JSON.stringify(c);
  }
  function deserialize(str){
    try{
      var S = JSON.parse(str);
      if(!S || S.ver !== 3 || !S.fiefs || !S.fiefs.length || !S.cityState || !S.player) return null;
      S.logs = S.logs || []; S.battleQueue = S.battleQueue || []; S.expeditions = S.expeditions || [];
      S.items = S.items || {}; S.buffs = S.buffs || {yanwu:0, qiangbing:0, jiangyin:0};
      ITEM_ORDER.forEach(function(k){ if(S.items[k] === undefined) S.items[k] = 0; });
      POP_BUFF_KEYS.forEach(function(k){ if(S.buffs[k] === undefined) S.buffs[k] = 0; });
      delete S.buffs.tuntian; delete S.buffs.fengdi;                     // v5.5：屯田策 / 封地令 已取消
      // v5.5 科技：资源建筑取消 → 去掉 人口/产量 类科技
      TECH_ORDER.forEach(function(k){ if(S.techs[k] === undefined) S.techs[k] = 0; });
      ['engineering','farming','irrigation','trade','minting'].forEach(function(k){ delete S.techs[k]; });
      S.barrackEnh = S.barrackEnh || {inf:0, arc:0, cav:0, cha:0};
      ARM_ORDER.forEach(function(k){ if(!(S.barrackEnh[k] >= 0)) S.barrackEnh[k] = 0; if(S.barrackEnh[k] > BARRACK_ENH_MAX) S.barrackEnh[k] = BARRACK_ENH_MAX; });
      // v5.8 上限裁剪：科技 ≤ 10、增益 ≤ 20 重
      TECH_ORDER.forEach(function(k){ if((S.techs[k] || 0) > TECH_MAX) S.techs[k] = TECH_MAX; });
      POP_BUFF_KEYS.forEach(function(k){ if((S.buffs[k] || 0) > BUFF_MAX) S.buffs[k] = BUFF_MAX; });
      UNIT_ORDER.forEach(function(u){ if(S.troops[u] === undefined) S.troops[u] = 0; if(S.wounded[u] === undefined) S.wounded[u] = 0; });
      S.fiefs.forEach(function(f){ if(!('job' in f)) f.job = null; if(!f.rq) f.rq = []; });
      // v5.5 封地迁移：取消开封地 + 取消资源建筑/大厅 → 只留主城一处，5 格 = 书院 + 步/弓/骑/车四大兵营（各取旧档所有封地里的最高等级，重复的丢弃）
      (function(){
        var best = {}, home = S.home || S.fiefs[0].city;
        S.fiefs.forEach(function(f){ (f.slots || []).forEach(function(b){ if(b && BUILDINGS[b.type] && (!best[b.type] || b.lv > best[b.type])) best[b.type] = b.lv; }); });
        var slots = BUILD_ORDER.map(function(t){ return best[t] ? {type:t, lv: best[t]} : null; });
        var oldN = S.fiefs.length;
        S.fiefs = [{city: home, slots: slots, job: null, rq: []}];
        if(oldN > 1) pushLog(S, '【改制】取消封地与资源建筑：诸封地合并至主城，只留 书院 + 步/弓/骑/车 四大兵营（各取最高等级）', 'l-sys');
      })();
      S.recruitQ = S.recruitQ || []; S.research = S.research || null;
      S.gems = S.gems || {};                          // v5.12 宝石背包
      Object.keys(S.gems).forEach(function(k){ if(!gemParse(k) || !(S.gems[k] > 0)) delete S.gems[k]; });
      S.tactic = S.tactic || {inf:0, arc:0, cav:0, cha:0};   // v5.12 阵法
      ARM_ORDER.forEach(function(a){ S.tactic[a] = Math.max(0, Math.min(TACTIC_MAX, S.tactic[a] || 0)); });
      S.siegeLv = Math.max(0, Math.min(SIEGE_MAX, S.siegeLv || 0));
      S.equipDex = S.equipDex || {};
      S.cityState = S.cityState || {};
      CITIES.forEach(function(c){ if(!S.cityState[c.c]){ var kk = CITY_KINDS[c.k]; S.cityState[c.c] = {owner: c.nation, wall: kk.wall, wallMax: kk.wall, wallMaxBonus: +(kk.wall / 20000 * 0.01).toFixed(4), gov: null, taxAt: 0}; } });   // v5.13：旧档补齐新增城池
      S.nat = S.nat || {}; S.natPts = S.natPts || 0;   // v5.13 国策
      S.titles = S.titles || {}; S.taxN = S.taxN || 0;   // v5.14 称号
      S.endlessBest = S.endlessBest || 0; S.endlessRuns = S.endlessRuns || 0;   // v5.17 七国之乱
      S.banditBest = Math.max(1, Math.min(BANDIT_LV_MAX, S.banditBest || 1));   // v5.30 已剿最高黄巾等级
      Object.keys(S.cityState).forEach(function(cid){ var cd = S.cityState[cid]; if(cd && !(cd.dev >= 0)) cd.dev = 0; if(cd && cd.dev > CITY_DEV_MAX) cd.dev = CITY_DEV_MAX; });   // v5.22 城建等级
      S.lastSeenAt = S.lastSeenAt || S.lastTick || 0;     // v5.15 离线收益
      NAT_POLICIES.forEach(function(p){ S.nat[p.id] = Math.max(0, Math.min(NAT_MAX, S.nat[p.id] || 0)); });
      Object.keys(S.cityState).forEach(function(cid){ var cst = S.cityState[cid]; if(!cst) return;
        if(cst.gov && (!genById(S, cst.gov) || govCityOf(S, cst.gov) !== cid)) cst.gov = null;
        if(!(cst.taxAt >= 0)) cst.taxAt = 0; });
      S.generals = S.generals || [];
      S.equips = S.equips || []; S.equipSeq = S.equipSeq || (S.equips.length + 1); S.bagSel = S.bagSel || null;
      // v5.4 装备迁移：去掉宝物部位；旧装备（固定 bwu…）→ 新 {lv, q, slot, name}；穿戴中/背包选中的失效装备一并清掉
      var validEq = {};
      S.equips = S.equips.filter(function(e){ return e && EQUIP_BASE[e.slot]; }).map(function(e){
        if(e.owner === undefined) e.owner = null; if(!(e.enh >= 0)) e.enh = 0; if(!(e.amp >= 0)) e.amp = 0;
        if(!(e.q >= 1 && e.q <= 6)) e.q = 1; if(!(e.lv >= 1)) e.lv = 1;
        // v5.8 上限裁剪：强化 ≤ +15、增幅 ≤ 5 重、装备等级 ≤ 30
        if(e.enh > EQUIP_ENH_MAX) e.enh = EQUIP_ENH_MAX;
        if(e.amp > AMP_MAX) e.amp = AMP_MAX;
        if(e.lv > EQUIP_LV_MAX) e.lv = EQUIP_LV_MAX;
        if(!Array.isArray(e.affixes)) e.affixes = [];   // v5.10：旧装备无词条
        if(!Array.isArray(e.gems)) e.gems = [];         // v5.12：旧装备无宝石
        e.gems = e.gems.filter(function(k){ return !!gemParse(k); }).slice(0, gemSlotsOf(e));
        e.name = EQUIP_NAMES[e.slot][e.q - 1];
        delete e.bwu; delete e.bzhi; delete e.btong;
        validEq[e.id] = 1; return e;
      });
      if(S.bagSel && !validEq[S.bagSel]) S.bagSel = null;
      var genSet = {}; S.generals.forEach(function(g){ genSet[g.id] = 1; });
      S.equips.forEach(function(e){ if(e.owner && !genSet[e.owner]) e.owner = null; });
      S.generals.forEach(function(g){ if(g.bt === undefined) g.bt = 0; if(g.btLuck === undefined) g.btLuck = 0; if(g.state !== 'march') g.state = 'idle';
        if(!(g.re >= 0)) g.re = 0;
        if(!g.equip) g.equip = {};
        delete g.equip.treasure;
        EQUIP_SLOTS.forEach(function(sl){ if(!g.equip[sl] || !validEq[g.equip[sl]]) g.equip[sl] = null; });
        if(!g.btB) g.btB = {wu: 2 * g.bt, zhi: 1 * g.bt, tong: 1 * g.bt};       // 旧档回填：突破累计（v5.8：每阶 武+2 智+1 统+1）
        if((g.lv || 1) > GEN_LV_MAX) g.lv = GEN_LV_MAX;                          // v5.8：等级封顶 Lv60
        if(!g.bkB) g.bkB = {wu:0, zhi:0, tong:0};
        if(!g.lvB){ var lg0 = lvGainOf(g), n0 = Math.max(0, (g.lv || 1) - 1); g.lvB = {wu: lg0.wu * n0, zhi: lg0.zhi * n0, tong: lg0.tong * n0}; }
        // v5.6 迁移：旧档（≤v5.5）g.wu = 2^re × 天赋 + 突破累计 + 兵书累计 + 等级成长累计(仅未转生者保留，转生过的已清零)
        //   → 反解出 天赋底 talent = (g.wu − 突破/兵书累计 − 等级成长累计) / 2^re；累计升级次数 lvN = 等级成长累计 / 当前成长增量；再走 recalcGen 重算
        if(!g.talent || typeof g.talent.wu !== 'number'){
          var mult0 = Math.pow(2, Math.max(0, g.re || 0));
          var keepW0 = (g.btB.wu || 0) + (g.bkB.wu || 0), keepZ0 = (g.btB.zhi || 0) + (g.bkB.zhi || 0), keepT0 = (g.btB.tong || 0) + (g.bkB.tong || 0);
          g.talent = {
            wu: Math.max(1, Math.round(((g.wu || 1) - keepW0 - (g.lvB.wu || 0)) / mult0)),
            zhi: Math.max(1, Math.round(((g.zhi || 1) - keepZ0 - (g.lvB.zhi || 0)) / mult0)),
            tong: Math.max(1, Math.round(((g.tong || 1) - keepT0 - (g.lvB.tong || 0)) / mult0))
          };
          var lgM = lvGainOf(g);
          g.lvN = (g.re > 0) ? Math.max(0, Math.round((g.lvB.wu || 0) / Math.max(1, lgM.wu))) : Math.max(0, (g.lv || 1) - 1);
        }
        recalcGen(g);
      });
      S.famousTaken = S.famousTaken || {}; S.famousPending = S.famousPending || [];
      S.captives = S.captives || [];
      S.captives.forEach(function(c){ if(c.tame === undefined) c.tame = 0; if(!c.from) c.from = ''; if(!c.lv) c.lv = 1; });
      // v5.4 黄巾：旧档 100 格矩阵 / 异级营地 → 重建为当前等级的单页；v5.8：等级 1–30 封顶
      S.banditLv = Math.max(BANDIT_LV_MIN, Math.min(BANDIT_LV_MAX, Math.floor(S.banditLv || 1)));
      var bBad = !Array.isArray(S.bandits) || S.bandits.length !== BANDIT_PAGE || S.bandits.some(function(c){ return !c || c.lv !== S.banditLv; });
      if(bBad) S.bandits = genBanditPage(S, S.banditLv);
      if(S.banditSel !== null && !(S.banditSel >= 0 && S.banditSel < BANDIT_PAGE)) S.banditSel = null;
      // v5.3：资源点改为 40 坑 × 5 类（旧档 48 处粮/铜 自动重建；缺 expireAt 的在场点补满 1 小时）
      var resBad = !Array.isArray(S.resources) || S.resources.length !== RES_N || S.resources.some(function(p){ return !p || !RES_TYPES[p.type]; });
      if(resBad) S.resources = genResources(S);
      S.resources.forEach(function(p){
        if(p.expireAt === undefined || p.expireAt === null) p.expireAt = 0;
        if(p.remain === undefined) p.remain = (p.owner === '我') ? Math.max(0, resYield(p.type, p.lv)) : 0;   // v5.18 储量
        if(p.takenAt === undefined || p.takenAt === null) p.takenAt = 0;
        if(p.owner === '我' && !p.expireAt) p.expireAt = (S.lastTick || Date.now()) + RES_HOLD_MS;
        if(p.owner !== '我'){ p.owner = '黄巾'; p.expireAt = 0; }
      });
      S.acc = S.acc || {enh:0, amp:0, gold:0}; if(S.acc.enh === undefined) S.acc.enh = 0; if(S.acc.amp === undefined) S.acc.amp = 0; if(S.acc.gold === undefined) S.acc.gold = 0;
      if(!S.tavern || !S.tavern.list || !S.tavern.list.length) S.tavern = rollTavern(S);
      if(!S.formation) S.formation = [];
      S.armies = S.armies || []; S.armies.forEach(function(a){ a.squads = a.squads || []; });
      if(!S.armySeq) S.armySeq = S.armies.length + 1;
      if(S.expTab !== 'bandit' && S.expTab !== 'city' && S.expTab !== 'resource') S.expTab = 'bandit';
      if(['fief','tech','barrack','gen','bag','shop','map','exp'].indexOf(S.tab) < 0) S.tab = 'exp';
      S.cur = 0; S.sel = Math.max(0, Math.min(S.slots ? S.slots.length - 1 : SLOTS - 1, Math.min(S.sel === undefined ? 0 : S.sel, SLOTS - 1)));
      S.fiefs.forEach(function(f){ if(f.job){ var jj = f.job; f.job = null; applyFiefJob(S, f, jj); } });
      (S.expeditions || []).forEach(function(e){ if(e.arriveAt > Date.now()) e.arriveAt = 0; });
      if(S.research){ S.techs[S.research.key] = (S.techs[S.research.key] || 0) + 1; S.research = null; }
      S.recruitQ = (S.recruitQ || []).filter(function(q){ return q && q.unit && q.count > 0; });
      S.recruitQ.forEach(function(q){ if(!q.doneAt) q.doneAt = Date.now(); if(!q.startAt) q.startAt = q.doneAt; });
      if(!S.lastTick) S.lastTick = Date.now();
      // v5.10 新字段兜底
      if(!(S.cycle >= 1)) S.cycle = 1;
      if(!S.emperor) S.emperor = {won: false, at: 0, cycle: S.cycle};
      if(!S.stats) S.stats = {wins: 0, losses: 0};
      if(!S.ach) S.ach = {};
      return S;
    } catch(e){ return null; }
  }
    function famousAllAssigned(){
    return FAMOUS_ORDER.every(function(n){ return CITIES.some(function(c){ return c.mg === n; }); });
  }

  /* ================= 自检 ================= */
  function selfTest(){
    var errs = [];
    function chk(name, cond){ if(!cond) errs.push(name); }
    var T0 = 5000000;
    // —— 世界数据 ——
    chk('7 国 + 黄巾 = 8 势力', PLAYABLE_NATIONS.length === 7 && Object.keys(NATIONS).length === 8 && PLAYABLE_NATIONS.every(function(n){ return NATIONS[n]; }));
    var n7 = PLAYABLE_NATIONS.reduce(function(s, n){ return s + citiesOfNation(n).length; }, 0);
    chk('7 国合计 420（三百多）城', n7 === 420 && n7 >= 300);
    chk('全国 440 城 = 420 + 黄巾 20（v5.13 每国 45 → 60）', CITIES.length === 440 && citiesOfNation('黄巾').length === 20 && PLAYABLE_NATIONS.every(function(n){ return citiesOfNation(n).length === 60; }));
    (function(){
      var seen = {}, dup = 0; CITIES.forEach(function(c){ if(seen[c.n]) dup++; seen[c.n] = 1; });
      chk('城名无重复', dup === 0);
    })();
    chk('5 建筑（书院 + 步/弓/骑/车四大兵营；无资源建筑/大厅）', Object.keys(BUILDINGS).length === 5 && BUILD_ORDER.join() === 'school,inf,arc,cav,cha' && SLOTS === 5 && !BUILDINGS.hall && !BUILDINGS.house && !BUILDINGS.farm && !BUILDINGS.market && !BUILDINGS.mint);
    chk('10 科技（去掉 人口/产量 类）', TECH_ORDER.length === 10 && !TECHS.engineering && !TECHS.farming && !TECHS.irrigation && !TECHS.trade && !TECHS.minting);
    chk('商城 14 件在售（v5.38：加入医书；已下架 演武令/强兵令/将印/经验书）', shopOrder().length === 14 && shopOrder().every(function(k){ return ITEMS[k]; }) && shopOrder().indexOf('jingyan') < 0 && shopOrder().indexOf('gem_bag') >= 0 && shopOrder().indexOf('guoyun') >= 0 && !ITEMS.tuntian && !ITEMS.fengdi);
    chk('无木/铁 资源体系', !BUILDINGS.lumber && !BUILDINGS.mine && !TECHS.logging && !TECHS.smelting && !ITEMS.shenjiang);
    chk('名将名册 ≥ 80 且唯一分配（且不驻本国城池）', FAMOUS_ORDER.length >= 80 && famousAllAssigned() && new Set(FAMOUS_ORDER).size === FAMOUS_ORDER.length &&
      CITIES.every(function(c){ return !c.mg || c.nation === '黄巾' || FAMOUS[c.mg].nation !== c.nation; }));
    chk('黄巾 20 城驻满 汉12 + 黄巾8 = 20 员名将（人人可讨）', citiesOfNation('黄巾').filter(function(c){ return !!c.mg; }).length === 20);

    var S = newGame(T0, {name:'测试君', nation:'魏'});
    chk('开局君主名/国家生效', S.player.name === '测试君' && S.player.nation === '魏' && S.ruler.name === '测试君');
    chk('开局主城 = 本国都城（魏·许昌）', S.fiefs.length === 1 && S.fiefs[0].city === cityIdOf('魏', 0) && CITY_MAP[S.fiefs[0].city].n === '许昌');
    chk('资源只有 粮/铜', Object.keys(S.res).sort().join() === 'copper,food' && S.res.wood === undefined && S.res.iron === undefined);
    chk('开局主城封地 = 5 格：书院 Lv2 + 步/弓/骑/车四大兵营 Lv4（取消人口上限）', S.fiefs[0].slots.length === 5 && S.fiefs[0].slots.map(function(b){ return b.type + b.lv; }).join() === 'school2,inf4,arc4,cav4,cha4' && S.fiefs.length === 1);
    chk('开局 2 武将 + 酒馆 3 人', S.generals.length === 2 && S.tavern.list.length === 3);
    chk('统兵上限 216', genCapacity(S, S.generals[0]) === 216);
    // —— 同国不可攻 / 异国可攻 ——
    var sameCity = cityIdOf('魏', 5);
    chk('同国城池不可攻城', canExpedition(S, 'siege', sameCity, [{gid:S.generals[0].id, unit:'民兵', count:10}]).ok === false);
    var enemyCity = cityIdOf('蜀汉', 0);
    chk('异国城池可攻城', canExpedition(S, 'siege', enemyCity, [{gid:S.generals[0].id, unit:'民兵', count:10}]).ok === true);
    // —— 酒馆：默认 ≤70、不出名将；求贤令/高级求贤令/招皇榜 ——
    var capOk = true, noFam = true;
    for(var ti = 0; ti < 30; ti++){ var t2 = rollTavern(S); t2.list.forEach(function(g){ if(g.growth > 70) capOk = false; if(FAMOUS[g.name]) noFam = false; }); }
    chk('酒馆默认刷新成长 ≤70', capOk);
    chk('酒馆不刷名将', noFam);
    S.gold = 5000; S.items = S.items || {};
    buyItem(S, 'xianling'); chk('求贤令：保底 ≥76（≤84）', useItem(S, 'xianling').ok && S.tavern.list.some(function(x){ return x.growth >= 76 && x.growth <= 84; }) && S.tavern.list.every(function(x){ return !FAMOUS[x.name]; }));
    buyItem(S, 'gaoxian'); chk('高级求贤令：保底 ≥85（≤91）', useItem(S, 'gaoxian').ok && S.tavern.list.some(function(x){ return x.growth >= 85 && x.growth <= 91; }));
    buyItem(S, 'huangbang'); chk('招皇榜：保底 ≥92（≤96）', useItem(S, 'huangbang').ok && S.tavern.list.some(function(x){ return x.growth >= 92 && x.growth <= 96; }) && S.tavern.list.every(function(x){ return !FAMOUS[x.name]; }));
    // —— 黄巾（v5.4 无上限单页 · 手动拨等级：上=倒退−1 / 下=上调+1） ——
    chk('黄巾单页 12 营、初始 1 级', S.banditLv === 1 && S.bandits.length === BANDIT_PAGE && S.bandits.length === 12 && S.bandits.every(function(c){ return c.lv === 1 && (c.loot === 0 || c.loot === 1); }));
    var nPos = 0;
    for(var k2 = 0; k2 < 80; k2++){ if(S.bandits[k2 % BANDIT_PAGE].loot) nPos++; respawnBandit(S, k2 % BANDIT_PAGE); }
    chk('灭亡一个补一个：同格重聚同级黄巾、◆携宝随机（80 次内既有携宝也有普通）', S.bandits.every(function(c){ return c.lv === 1; }) && nPos > 0 && nPos < 80);
    var lvs1 = banditLvStep(S, 1);
    chk('下（+1 级）：整页换为 2 级黄巾', lvs1.ok && S.banditLv === 2 && S.bandits.every(function(c){ return c.lv === 2; }));
    banditLvStep(S, 1); banditLvStep(S, 1);
    chk('再下两级 → 4 级黄巾（每 3 级跨兵种阶：轻步兵）', S.banditLv === 4 && banditSquads(4)[0].unit === '轻步兵');
    banditSetLv(S, 40);
    chk('v5.8 黄巾等级上限 30：拨 40 被截到 30（5 队+投石车，单队 ' + banditSquadCount(30) + '，数值有限）', S.banditLv === 30 && S.bandits.every(function(c){ return c.lv === 30; }) && banditSquadCount(30) === Math.round(150 * Math.pow(1.22, 29)) && isFinite(banditTotal(30)) && banditSquads(30).length === 5 && banditSquads(30).some(function(q){ return q.unit === '投石车'; }) && banditLvStep(S, 1).ok === false && S.banditLv === 30);
    banditSetLv(S, 2);
    var ds1 = banditLvStep(S, -1);
    chk('上（−1 级）：2 → 1 级；1 级再上被边界挡住不越界', ds1.ok && S.banditLv === 1 && banditLvStep(S, -1).ok === false && S.banditLv === 1 && S.bandits.length === BANDIT_PAGE && S.bandits.every(function(c){ return c.lv === 1; }));
    // —— 资源点（v5.3：5 类 × 40 坑，随机类别与等级） ——
    chk('资源点 40 坑 5 类（粮/铜/强化石/增幅石/黄金），等级 1–5', S.resources.length === RES_N && S.resources.length === 40 && S.resources.every(function(p){ return !!RES_TYPES[p.type] && p.lv >= 1 && p.lv <= RES_LEVEL_MAX; }) && RES_ORDER.every(function(t){ return S.resources.some(function(p){ return p.type === t; }); }));
    chk('初始资源点全属黄巾且未占领、无到期时间', S.resources.every(function(p){ return p.owner === '黄巾' && !p.expireAt; }));
    // —— 产出按秒 ——
    var r0 = rates(S);
    chk('封地不产粮铜：开局每秒产出全 0（只靠资源点 / 战斗），无木铁字段', r0.copper === 0 && r0.food === 0 && r0.gold === 0 && r0.wood === undefined && r0.iron === undefined);
    var copT0 = S.res.copper, foodT0 = S.res.food;
    tick(S, T0 + 1000);
    chk('tick 1 秒无资源点：铜粮不变（不再有封地被动产出）', S.res.copper === copT0 && S.res.food === foodT0);
    // —— v5.5 建筑：书院 / 四大兵营 即时升级 ——
    var home = S.home;
    S.res.copper = 50000; S.res.food = 50000;
    var up = startUpgrade(S, home, 1, T0 + 20000);
    chk('升级步兵营即时：Lv4 → Lv5（无工程、无等待）', up.ok === true && up.instant === true && S.fiefs[0].slots[1].lv === 5 && S.fiefs[0].job === null);
    chk('同系兵营每城限 1 座（不能再建第二座步兵营）', canBuild(S, home, 0, 'inf').ok === false && hasBuilding(S.fiefs[0], 'inf') === true);
    chk('己方城池不能开封地（功能已取消）', openFief(S, cityIdOf('魏', 5)).ok === false && S.fiefs.length === 1);
    // —— 征兵（v5.11 排队招募：每 10 兵 1 秒、至少 10 秒）——
    var nb = S.troops['民兵'] || 0;
    chk('可征民兵 100：10 兵/秒、至少 10 秒（100→10 秒，5→10 秒，250→25 秒）', canRecruit(S, '民兵', 100).ok === true && canRecruit(S, '民兵', 100).secs === 10 && canRecruit(S, '民兵', 5).secs === 10 && canRecruit(S, '民兵', 250).secs === 25);
    var bc0 = S.res.copper, bf0 = S.res.food;
    var rcr = startRecruit(S, '民兵', 100, T0 + 40000);
    chk('征兵排队：先扣铜粮、兵池未到账（队列 1 批、10 秒后入伍）', rcr.ok === true && rcr.queued === true && rcr.secs === 10 && S.recruitQ.length === 1 && S.troops['民兵'] === nb && S.recruitQ[0].doneAt === T0 + 50000 && S.res.copper < bc0 && S.res.food < bf0);
    var cn0 = cancelRecruit(S, 0);
    chk('招募可取消并全额返还铜粮', cn0.ok === true && S.recruitQ.length === 0 && S.res.copper === bc0 && S.res.food === bf0);
    startRecruit(S, '民兵', 100, T0 + 40000);
    tick(S, T0 + 49999);
    chk('征兵未到点不入伍', (S.troops['民兵'] || 0) === nb && S.recruitQ.length === 1);
    tick(S, T0 + 50000);
    chk('征兵到点入伍：兵池 +100、队列清空', S.troops['民兵'] === nb + 100 && S.recruitQ.length === 0);
    S.res.copper = 0; S.res.food = 0;
    chk('征兵受资源限制：铜粮不足即拒绝', canRecruit(S, '民兵', 100).ok === false);
    S.res.copper = 500000; S.res.food = 500000;
    // —— 科技（v5.1 即时）——
    S.techs.conscript = 0;
    chk('可研究征召技巧', canResearch(S, 'conscript').ok === true && techCost('conscript', 0).secs === 0);
    var rte = startResearch(S, 'conscript', T0 + 60000);
    chk('研究即时完成 → Lv1（无研究中状态、可立刻再研究）', rte.ok === true && rte.instant === true && S.techs.conscript === 1 && S.research === null && canResearch(S, 'iron').ok === true);
    chk('科技受资源限制：铜粮不足即拒绝', (function(){ S.res.copper = 0; var x = canResearch(S, 'iron').ok === false; S.res.copper = 500000; return x; })());
    // —— 酒馆换一批 10 秒冷却 ——
    S.tavern.cdUntil = 0;
    chk('酒馆换一批', refreshTavern(S, T0 + 80000).ok === true);
    chk('10 秒内不能再换（冷却）', refreshTavern(S, T0 + 85000).ok === false);
    chk('10 秒后可换', refreshTavern(S, T0 + 90000).ok === true);
    var n0 = S.generals.length, c0 = S.res.copper;
    chk('酒馆招将', recruitGen(S, 0).ok && S.generals.length === n0 + 1 && S.res.copper < c0);
    // —— 编队平均移速 / 统一 10 秒 ——
    chk('平均移速 = (重步4 + 强弩5) ÷ 2 = 4.5', formationSpeed(S, [{unit:'重步兵'}, {unit:'强弩兵'}]) === 4.5);
    chk('出征无行军耗时（即时）', expeditionSeconds() === 0);
    // —— 出征黄巾 ——
    var g1 = S.generals[0], g2 = S.generals[1];
    var idx1 = -1; for(var i2 = 0; i2 < S.bandits.length; i2++){ if(S.bandits[i2].lv === 1){ idx1 = i2; break; } }
    chk('单页里有 1 级黄巾', idx1 >= 0);
    S.troops['重步兵'] = 400; S.troops['强弩兵'] = 400;
    var fm = [{gid:g1.id, unit:'重步兵', count:216}, {gid:g2.id, unit:'强弩兵', count:180}];
    var rr = startExpedition(S, 'bandit', idx1, fm, T0 + 100000);
    chk('出征扣兵且武将行军中', rr.ok && S.troops['重步兵'] === 184 && g1.state === 'march' && S.expeditions.length === 1);
    chk('行军无耗时：arriveAt = 出发时刻', rr.arriveAt === T0 + 100000 && rr.secs === 0);
    chk('行军中武将不能再用', canExpedition(S, 'bandit', idx1, fm).ok === false);
    tick(S, T0 + 100000);
    chk('同刻抵达进入待战队列', S.expeditions.length === 0 && S.battleQueue.length === 1);
    var rep0 = S.ruler.rep;
    var ob = runQueuedBattles(S);
    chk('战斗结算且剿灭', ob.length === 1 && ob[0].win === true && ob[0].cleared === true);
    chk('剿匪得声望', S.ruler.rep > rep0);
    chk('战后武将归队', g1.state === 'idle' && g2.state === 'idle');
    chk('黄巾格已补新营（仍为 1 级）', !!S.bandits[idx1] && S.bandits[idx1].lv === 1 && S.banditLv === 1 && S.bandits.length === BANDIT_PAGE);
    chk('黄巾击杀数 +1', S.banditKills === 1);
    // —— 资源点夺取（v5.3：5 类 40 坑，占 1 小时到期） ——
    S.troops['重步兵'] = 216; S.troops['强弩兵'] = 180;
    var p1 = S.resources[0];
    p1.type = 'copper'; p1.lv = 1; p1.owner = '黄巾'; p1.expireAt = 0;      // 固定成 Lv1 铜矿，便于断言
    var copPre = rates(S).copper;
    var rp = startExpedition(S, 'resource', p1.id, [{gid:g1.id, unit:'重步兵', count:216}, {gid:g2.id, unit:'强弩兵', count:180}], T0 + 120000);
    chk('可出征资源点', rp.ok === true);
    tick(S, T0 + 130000);
    var ores = runQueuedBattles(S)[0];
    chk('资源点战斗胜利并占领', ores.win === true && p1.owner === '我');
    chk('v5.25 资源点：每小时总储量（铜矿 Lv1 总量 ' + RES_TYPES.copper.total + ' → 均摊 ' + (RES_TYPES.copper.total / 3600).toFixed(2) + '/秒）', Math.abs((rates(S).copper - copPre) - RES_TYPES.copper.total / 3600) < 1e-3 && p1.remain > RES_TYPES.copper.total - 100 && p1.remain <= RES_TYPES.copper.total);
    chk('资源点占领计时 1 小时（expireAt = 占领时刻 + 3600000）', p1.expireAt === (T0 + 130000) + RES_HOLD_MS && p1.takenAt === T0 + 130000);
    chk('资源点战利品按统一标准结算（铜/粮/黄金/声望同套 + 持续 1 小时提示）', ores.settle.some(function(s){ return s.indexOf('战利品（歼敌战力') === 0 && s.indexOf('黄金 +') >= 0; }) && ores.settle.some(function(s){ return s.indexOf('持续 1 小时') >= 0; }));
    chk('已占资源点不能再打', canExpedition(S, 'resource', p1.id, [{gid:g1.id, unit:'民兵', count:1}]).ok === false);
    // 到期：1 小时后重归黄巾并随机换新矿，收益停止；其他已占点不受影响
    p1.owner = '我'; p1.expireAt = T0 + 130000 + RES_HOLD_MS;
    var r2b = S.resources[1]; r2b.owner = '我'; r2b.type = 'gold'; r2b.lv = 2; r2b.expireAt = T0 + 130000 + RES_HOLD_MS * 2; r2b.remain = 1e9;   // 储量人为留足，只看到期逻辑
    tick(S, p1.expireAt + 1000);
    chk('资源点占领满 1 小时到期：重归黄巾、收益停止（另一金矿点仍照常产出）', p1.owner === '黄巾' && Math.abs(rates(S).copper - copPre) < 0.01 && Math.abs(resPointRates(S).gold - RES_TYPES.gold.total * 2 / 3600) < 1e-9 && resPointRates(S).copper === 0);
    chk('到期重随心矿：类别在 5 类内、等级 1–5、可再次出征', !!RES_TYPES[p1.type] && p1.lv >= 1 && p1.lv <= RES_LEVEL_MAX && p1.expireAt === 0 && canExpedition(S, 'resource', p1.id, [{gid:g1.id, unit:'民兵', count:1}]).ok === true);
    r2b.owner = '黄巾'; r2b.expireAt = 0;   // 还原，不影响后续
    // —— 商城 / 道具 / 突破 ——
    S.gold = 2000; S.res.copper = 500000; S.items.pojun = 0;
    var gd0 = S.gold;
    chk('买突破丹', buyItem(S, 'pojun').ok && S.gold === gd0 - 88 && S.items.pojun === 1);
    var gr0 = g1.growth, cap0 = genCapacity(S, g1);
    g1.btLuck = 80;
    var bt1 = breakthrough(S, g1.id);
    chk('突破成功：成长+2 并升 1 阶（v5.8）', bt1.ok && bt1.success === true && g1.bt === 1 && g1.growth === gr0 + 2 && g1.btLuck === 0);
    chk('突破后统兵上限提高 8%', genCapacity(S, g1) === Math.round(cap0 * 1.08) || genCapacity(S, g1) > cap0);
    S.items.pojun = 0;
    chk('没突破丹不能突破', canBreakthrough(S, g1.id).ok === false);
    S.gold = 20000; S.items.pojun = 30; S.res.copper = 5000000;
    var btTop0 = g1.bt, btCount = 0;
    for(var bti = 0; bti < 30; bti++){ g1.btLuck = 80; var btr = breakthrough(S, g1.id); if(btr.ok && btr.success) btCount++; }
    chk('v5.25 突破无上限：连点 30 次都成功（成长 ' + gr0 + ' → ' + g1.growth + '）', btCount === 30 && g1.bt === btTop0 + 30 && g1.growth === gr0 + 2 * (btTop0 + 30));
    buyItem(S, 'bingshu');
    var sum0 = g1.wu + g1.zhi + g1.tong;
    chk('用兵书：三维之和 +3 且单独记入兵书累计', useItem(S, 'bingshu', g1.id).ok && g1.wu + g1.zhi + g1.tong === sum0 + 3 && (g1.bkB.wu + g1.bkB.zhi + g1.bkB.tong) === 3);
    buyItem(S, 'jingyan');
    var e0 = g1.lv * 100000 + g1.exp;
    chk('用经验书：经验/等级提升', useItem(S, 'jingyan', g1.id).ok && (g1.lv * 100000 + g1.exp > e0));
    buyItem(S, 'xisui');
    var xsPre = {wu: g1.wu, zhi: g1.zhi, tong: g1.tong, ex: genExtras(g1)};
    chk('用洗髓丹：三维只升不降（不再比没洗髓还低）', useItem(S, 'xisui', g1.id).ok && g1.wu >= xsPre.wu && g1.zhi >= xsPre.zhi && g1.tong >= xsPre.tong);
    var xsEx = genExtras(g1);
    chk('洗髓后兵书/突破/等级成长加成原样保留（不被洗掉）', (g1.bkB.wu + g1.bkB.zhi + g1.bkB.tong) === 3 && xsEx.wu === xsPre.ex.wu && xsEx.zhi === xsPre.ex.zhi && xsEx.tong === xsPre.ex.tong && (g1.wu - xsEx.wu) >= (xsPre.wu - xsPre.ex.wu) && (g1.zhi - xsEx.zhi) >= (xsPre.zhi - xsPre.ex.zhi) && (g1.tong - xsEx.tong) >= (xsPre.tong - xsPre.ex.tong));
    var capBefore = genCapacity(S, S.generals[1]), atkBefore = engineTech(S).atk;
    chk('已下架 屯田策 / 封地令（商城买不到）', !ITEMS.tuntian && !ITEMS.fengdi && buyItem(S, 'tuntian').ok === false && buyItem(S, 'fengdi').ok === false);
    chk('买演武令', buyItem(S, 'yanwu').ok && S.buffs.yanwu === 1 && genCapacity(S, S.generals[1]) > capBefore);
    chk('买强兵令', buyItem(S, 'qiangbing').ok && engineTech(S).atk > atkBefore);
    S.gold = 0;
    chk('黄金不足不能买', buyItem(S, 'pojun').ok === false);
    S.gold = 5000;
    // —— 刷城掉名将（唯一）：攻黄巾小城（idx 5–11，驻汉室名将 华雄/张奂/…；小城城防弱适合自检）——
    S.generals.forEach(function(g){ g.talent.tong = 300000; recalcGen(g); });   // v5.26：城防已对齐 20 级黄巾
    while(S.generals.length < 4) S.generals.push(mkGeneral('测试将' + S.genSeq, '骑', 80, 70, 300000, 70, S));
    var gs = S.generals;
    var hjCap = cityIdOf('黄巾', 5);
    var mgName = CITY_MAP[hjCap].mg;
    chk('黄巾小城曼成营驻客将名将（' + mgName + '）', CITY_MAP[hjCap].n === '曼成营' && !!FAMOUS[mgName] && FAMOUS[mgName].nation === '汉');
    S.troops['近卫兵'] = 800; S.troops['强弩兵'] = 300; S.troops['投石车'] = 300; S.troops['冲城车'] = 300;
    var T1 = T0 + 200000;
    S.cityState[hjCap].wall = 20000;   // v5.25：测试用薄墙（真实城墙已加强）
    S.troops['近卫兵'] = 80000; S.troops['强弩兵'] = 20000; S.troops['投石车'] = 20000; S.troops['冲城车'] = 20000;
    var r2 = startExpedition(S, 'siege', hjCap, [{gid:gs[0].id, unit:'近卫兵', count:80000}, {gid:gs[1].id, unit:'强弩兵', count:20000}], T1);
    chk('可对黄巾城池攻城', r2.ok === true);
    tick(S, T1 + 10000);
    var o2 = runQueuedBattles(S)[0];
    chk('无器械：守军溃但城门未破', o2.win === true && o2.captured === false && S.cityState[hjCap].owner === '黄巾');
    var gold1 = S.gold;
    S.troops['近卫兵'] = 80000; S.troops['强弩兵'] = 20000; S.troops['投石车'] = 20000; S.troops['冲城车'] = 20000;
    var r3 = startExpedition(S, 'siege', hjCap, [{gid:gs[0].id, unit:'近卫兵', count:80000}, {gid:gs[1].id, unit:'强弩兵', count:20000}, {gid:gs[2].id, unit:'投石车', count:20000}, {gid:gs[3].id, unit:'冲城车', count:20000}], T1 + 30000);
    chk('带器械可攻城', r3.ok === true);
    tick(S, T1 + 40000);
    var o3 = runQueuedBattles(S)[0];
    chk('破城占领曼成营', o3.captured === true && S.cityState[hjCap].owner === '魏' && o3.win === true && isMine(S, hjCap));
    chk('破城得黄金', S.gold > gold1);
    var mgOwned0 = S.generals.some(function(g){ return g.name === mgName && g.famous; });
    var mgCap0 = S.captives.filter(function(c){ return c.famous === mgName; })[0];
    chk('名将落入俘虏营（战场阵擒或城破被俘，未直接入队）', mgOwned0 || !!mgCap0);
    if(!mgOwned0 && mgCap0){
      S.res.copper = 99999999; if(S.generals.length >= genCap(S)) S.buffs.jiangyin = (S.buffs.jiangyin || 0) + 5;
      for(var mgTry = 0; mgTry < 60 && S.captives.some(function(c){ return c.id === mgCap0.id; }); mgTry++) persuadeCaptive(S, mgCap0.id);
    }
    chk('名将唯一到手（俘虏营劝降归顺，名册仅 1 人，famousTaken=1）', S.generals.filter(function(g){ return g.name === mgName; }).length === 1 && S.generals.some(function(g){ return g.name === mgName && g.famous; }) && S.famousTaken[mgName] === 1 && S.logs.some(function(l){ return l.text.indexOf(mgName) >= 0 && (l.text.indexOf('阵擒') >= 0 || l.text.indexOf('俘虏') >= 0 || l.text.indexOf('劝降') >= 0); }));
    chk('已得名将不会重复掉（famousNameTaken）', famousNameTaken(S, mgName) === true);
    chk('开封地功能已取消：攻下城池后封地仍只有主城 1 处', S.fiefs.length === 1 && openFief(S, hjCap).ok === false && canOpenFief(S, hjCap).ok === false && S.fiefs.length === 1);
    // —— 伤兵疗伤 ——
    S.wounded['民兵'] = 10; S.res.copper = 1000;
    var m0 = S.troops['民兵'] || 0;
    chk('疗伤', treatWounded(S, '民兵', 10).ok && S.wounded['民兵'] === 0 && S.troops['民兵'] === m0 + 10);
    // —— 存读档 ——
    var S2 = deserialize(serialize(S));
    chk('存读档往返', !!S2 && S2.fiefs.length === 1 && S2.fiefs[0].slots.length === 5 && S2.cityState[hjCap].owner === '魏' && S2.bandits.length === BANDIT_PAGE && S2.banditLv === S.banditLv && S2.generals.length === S.generals.length && S2.player.nation === '魏' && S2.famousTaken[mgName] === 1 && Array.isArray(S2.captives));
    tick(S2, S2.lastTick + 2000);
    chk('读档后离线产出照常累积', S2.lastTick === S.lastTick + 2000);
    // ================= v4 新功能自检 =================
    // 遣散
    var dg = S.generals[S.generals.length - 1], gCnt = S.generals.length, tb0 = S.troops['民兵'] || 0;
    S.troops['民兵'] = tb0 + 37;
    chk('遣散士兵 37', dismissTroops(S, '民兵', 37).ok && S.troops['民兵'] === tb0);
    chk('遣散武将（下野）', dismissGen(S, dg.id).ok && S.generals.length === gCnt - 1 && !genById(S, dg.id));
    // 上限无硬顶 + 将印 / 封地令
    var gc0 = genCap(S);
    S.gold = 5000;
    chk('买将印 → 武将上限 +1（无硬顶）', buyItem(S, 'jiangyin').ok && genCap(S) === gc0 + 1);
    S.buffs.jiangyin = 50; chk('v5.21 武将名额已解锁（genCap = Infinity），将印不再影响名额', genCap(S) === Infinity);
    chk('v5.8 科技上限 10 且书院上限 10、兵营上限 10', TECHS.conscript.max === 10 && BUILDINGS.school.max === 10 && BUILDINGS.inf.max === 10 && BUILDINGS.cha.max === 10);
    // 换国
    S.gold = 5000; var oldNat = S.player.nation;
    chk('黄金不足不能换国', (function(){ var gg = S.gold; S.gold = 0; var rr0 = canChangeNation(S, '蜀汉').ok === false; S.gold = gg; return rr0; })());
    var chg = changeNation(S, '蜀汉');
    chk('换国：魏 → 蜀汉，城池随迁', chg.ok && S.player.nation === '蜀汉' && S.cityState[hjCap].owner === '蜀汉' && isMine(S, hjCap) && oldNat === '魏');
    chk('换国后原国旧城随迁、可打别国（吴）', S.cityState[cityIdOf('魏', 5)].owner === '蜀汉' && canExpedition(S, 'siege', cityIdOf('吴', 5), [{gid:S.generals[0].id, unit:'民兵', count:10}]).ok === true && canExpedition(S, 'siege', cityIdOf('蜀汉', 5), [{gid:S.generals[0].id, unit:'民兵', count:10}]).ok === false);
    changeNation(S, '魏'); S.player.nation = '魏'; S.cityState[hjCap].owner = '魏'; S.mapNation = '魏';   // 还原，后续断言沿用魏
    // 部队（队伍预设）
    var ar = armyAdd(S, T0 + 300000, '先锋队');
    chk('新建部队', ar.ok && armyById(S, ar.id) && S.armies.length === 1);
    chk('队伍加将（自动给默认兵种+目标兵力）', armyAddGen(S, ar.id, gs[0].id).ok && armyById(S, ar.id).squads.length === 1 && armyById(S, ar.id).squads[0].count === genCapacity(S, gs[0]));
    armyAddGen(S, ar.id, gs[1].id);
    chk('一队最多 5 将', (function(){ while(armyById(S, ar.id).squads.length < 5){ var gx = mkGeneral('补将' + S.genSeq, '步', 60, 60, 60, 60, S); S.generals.push(gx); armyAddGen(S, ar.id, gx.id); } return armyAddGen(S, ar.id, S.generals[0].id).ok === false || armyById(S, ar.id).squads.length === 5; })());
    armyById(S, ar.id).squads.length = 2;
    armySetUnit(S, ar.id, 0, '近卫兵'); armySetCount(S, ar.id, 0, 'max'); armySetCount(S, ar.id, 1, 'max'); armySetUnit(S, ar.id, 1, '强弩兵');
    chk('改兵种/一键满编（补兵）', armyById(S, ar.id).squads[0].unit === '近卫兵' && armyRefill(S, ar.id).ok);
    S.troops['近卫兵'] = 800; S.troops['强弩兵'] = 300;
    var aIdx = -1; for(var i3 = 0; i3 < S.bandits.length; i3++){ if(S.bandits[i3].lv === 1){ aIdx = i3; break; } }
    var arExp = startArmyExpedition(S, 'bandit', aIdx, ar.id, T0 + 310000);
    chk('按队伍出征（自动按兵池补兵：目标 5970 只带出 800）', arExp.ok && S.expeditions.length === 1 && S.expeditions[0].squads.length === 2 && S.expeditions[0].squads[0].unit === '近卫兵' && S.expeditions[0].squads[0].count === Math.min(800, genCapacity(S, gs[0])));
    // 增援 + 撤退：第二队抵达同一目标时第一场还在打 → 并入同一场战斗
    var gar = armyAdd(S, T0 + 310000, '援军').id; armyAddGen(S, gar, S.generals[2].id); armySetUnit(S, gar, 0, '强弩兵'); S.troops['强弩兵'] = 500;
    S.expeditions[0].arriveAt = T0 + 320000 + 5000;
    startArmyExpedition(S, 'bandit', aIdx, gar, T0 + 320000); S.expeditions[S.expeditions.length - 1].arriveAt = T0 + 320000 + 20000;
    tick(S, T0 + 320000 + 5000);
    var rrB = prepBattle(S, S.battleQueue[0]);
    S.battleQueue[0].arriveAt = 0;
    var nAtk0 = rrB.atk.squads.length;
    for(var st = 0; st < 6 && !rrB.done; st++){ BE.stepBattle(rrB); if(rrB.__afterStep) rrB.__afterStep(rrB); }
    var rExp = S.expeditions.pop(); rExp.arriveAt = 0;
    var rinf = reinforceBattle(S, rrB, rExp);
    chk('增援：战斗中并入同一场（攻方队列 +1）', rinf.ok && rrB.atk.squads.length === nAtk0 + 1 && (function(){ var sq = rrB.atk.squads[nAtk0]; return sq.row >= 0 && sq.marching && sq.pos > 0; })());
    var rt = retreatBattle(S, rrB);
    chk('撤退：攻方主动撤退 → 守方胜，战斗结束', rt.ok && rrB.done && rrB.retreat === true && rrB.winner === 'def');
    var rOut = settleBattle(S, rrB);
    chk('撤退结算：无占领、残部带回、武将归队', rOut.win === false && rOut.cleared === false && rOut.settle.some(function(s){ return s.indexOf('撤退') >= 0; }) && gs[0].state === 'idle' && (S.troops['近卫兵'] || 0) > 0);
    S.battleQueue = []; S.expeditions = [];
    // 战场抓将：把一名守军队伍打光 → 当场判定阵擒 → 押入俘虏营（多次试验必有成功）
    var gotCap = false, capId = null, bg = S.generals.length, bc0 = (S.captives || []).length;
    for(var tries = 0; tries < 60 && !gotCap; tries++){
      var gz = cityIdOf('黄巾', 6); S.cityState[gz].owner = '黄巾'; S.cityState[gz].wall = CITY_KINDS[CITY_MAP[gz].k].wall;
      S.troops['近卫兵'] = 800;
      var eb = prepBattle(S, {kind:'siege', targetId: gz, cityId: gz, squads:[{gid: gs[0].id, unit:'近卫兵', count:800}], plan:[{unit:'近卫兵', count:800}]});
      var dm = eb.def.squads[eb.def.squads.length - 1];
      dm.count = 0; battleAfterStep(S, eb);
      if(S.captives.length === bc0 + 1){ gotCap = true; capId = S.captives[S.captives.length - 1].id; }
    }
    chk('战场抓将：敌将队被打光即阵擒，押入俘虏营（不入名册）', gotCap && S.generals.length === bg);
    S.res.copper = 99999999; if(S.generals.length >= genCap(S)) S.buffs.jiangyin = (S.buffs.jiangyin || 0) + 6;
    var cp0 = canPersuade(S, capId);
    chk('俘虏可劝降（显示成功率与铜钱花费）', cp0.ok && cp0.rate > 0 && cp0.rate <= 0.98 && cp0.cost > 0);
    var cu0 = S.res.copper, gN0 = S.generals.length, pOk = false, pFail = 0;
    for(var pTry = 0; pTry < 80; pTry++){
      var pr = persuadeCaptive(S, capId); if(!pr.ok) break;
      if(pr.success){ pOk = true; break; } else pFail++;
    }
    chk('劝降：失败涨归心、成功入队并移出俘虏营', pOk && S.generals.length === gN0 + 1 && !S.captives.some(function(c){ return c.id === capId; }) && S.res.copper < cu0 && (pFail === 0 || S.logs.some(function(l){ return l.text.indexOf('不从') >= 0; })));
    var fakeC = {id:'c' + (S.genSeq++), name:'试俘', cls:'步', wu:60, zhi:50, tong:55, lv:5, growth:50, tame:0, from:'test', at:Date.now()};
    S.captives.push(fakeC);
    chk('释放俘虏：移出俘虏营', releaseCaptive(S, fakeC.id).ok && !S.captives.some(function(c){ return c.id === fakeC.id; }));
    chk('v5.21 武将名额已解锁（无上限）：塞满 200 名武将仍可劝降', (function(){
      var gk = {id:'c' + (S.genSeq++), name:'试俘2', cls:'步', wu:60, zhi:50, tong:55, lv:5, growth:50, tame:0, from:'test', at:Date.now()};
      S.captives.push(gk);
      while(S.generals.length < 200) S.generals.push(mkGeneral('塞位' + S.genSeq, '步', 60, 60, 60, 60, S));
      var rr = canPersuade(S, gk.id); var ok = genCap(S) === Infinity && rr.ok === true;
      releaseCaptive(S, gk.id);
      while(S.generals.length > gN0 + 1) S.generals.pop();
      return ok;
    })());
    S.battleQueue = []; S.expeditions = []; gs[0].state = 'idle';
    // ================= v5 自检：即时营造 / 即时出征 / 装备 · 强化 · 增幅 / 背包开箱 =================
    var fv = S.fiefs[0], es = 4;                      // v5.5：5 格已满，先拆 战车营 再原地重建
    S.res.copper = 99999999; S.res.food = 99999999;
    chk('拆除即时：战车营拆除后变空地并返还铜', (function(){ var rd = startDemolish(S, fv.city, es, T0 + 499999); return rd.ok && rd.instant && fv.slots[es] === null && rd.refund > 0; })());
    var b1 = startBuild(S, fv.city, es, 'cha', T0 + 500000);
    chk('营造即时：空地重建 战车营 立刻 Lv1（无施工 job）', b1.ok && b1.instant && fv.slots[es] && fv.slots[es].type === 'cha' && fv.slots[es].lv === 1 && !fv.job);
    var b2 = startUpgrade(S, fv.city, es, T0 + 500001);
    chk('升级即时：立刻 Lv2（无施工 job）', b2.ok && b2.instant && fv.slots[es].lv === 2 && !fv.job);
    var b3 = startDemolish(S, fv.city, es, T0 + 500002);
    chk('拆除即时：立刻清空并返还铜', b3.ok && b3.instant && fv.slots[es] === null);
    S.troops['民兵'] = 500;
    var iFast = -1; for(var ib = 0; ib < S.bandits.length; ib++){ if(S.bandits[ib].lv === 1){ iFast = ib; break; } }
    var ef = startExpedition(S, 'bandit', iFast, [{gid: gs[0].id, unit:'民兵', count: 100}], T0 + 510000);
    chk('行军无耗时：arriveAt = 出发时刻', ef.ok && ef.arriveAt === T0 + 510000 && S.expeditions.length === 1 && S.expeditions[0].arriveAt === T0 + 510000);
    tick(S, T0 + 510000);
    chk('同刻 tick 即抵达 battleQueue', S.battleQueue.length === 1 && S.expeditions.length === 0);
    S.battleQueue = []; gs[0].state = 'idle';
    (function(){ var Sg = newGame(T0 + 400000, {name:'gift', nation:'汉'});
      chk('开局送 2 件白装 + 青铜宝箱 + 强化石', Sg.equips.length === 2 && Sg.equips[0].id !== Sg.equips[1].id && Sg.equips[0].slot === 'weapon' && Sg.equips[1].slot === 'armor' && Sg.equips.every(function(e){ return e.owner === null; }) && Sg.items.chest_bronze === 1 && Sg.items.stone_enh === 2);
      chk('装备新公式（v5.8：白 Lv1 布甲 智+4、武器 武+6）', Sg.equips[0].lv === 1 && Sg.equips[0].q === 1 && equipStats(Sg.equips[0]).wu === 6 && equipStats(Sg.equips[0]).zhi === 0 && equipStats(Sg.equips[1]).zhi === 4 && equipStats(Sg.equips[1]).wu === 0 && equipStats(Sg.equips[1]).tong === 0);
    })();
    var gw = gs[0], ew = S.equips.filter(function(e){ return e.slot === 'weapon'; })[0], oldWu = gw.wu, oldCap = genCapacity(S, gw);
    chk('穿戴装备', equipItem(S, gw.id, ew.id).ok && ew.owner === gw.id && gw.equip.weapon === ew.id);
    chk('装备属性生效（战斗武 + 统兵/战力）', genWu(S, gw) > oldWu && genCapacity(S, gw) >= oldCap && genSpecFor(S, {gid: gw.id, unit:'民兵'}).wu === genWu(S, gw));
    var ewu0 = equipStats(ew).wu;
    S.items.stone_enh = 5; S.res.copper = 99999999;
    chk('强化 +1：消耗强化石与铜、属性提升', enhanceEquip(S, ew.id).ok && ew.enh === 1 && S.items.stone_enh === 4 && equipStats(ew).wu > ewu0);
    S.items.stone_amp = 5;
    chk('增幅需强化达标（+1 时被拒）', canAmplify(S, ew.id).ok === false && canAmplify(S, ew.id).reason.indexOf('强化至 +3') >= 0);
    while(ew.enh < 3) enhanceEquip(S, ew.id);
    var st0 = equipStats(ew).wu, ampR = amplifyEquip(S, ew.id);
    chk('强化到 +3 → 增幅 1 重（全属性提升、消耗增幅石）', ampR.ok && ew.amp === 1 && S.items.stone_amp === 4 && equipStats(ew).wu > st0);
    chk('卸下装备 → 回背包、属性回落', unequipItem(S, ew.id).ok && ew.owner === null && genWu(S, gw) === oldWu && genCapacity(S, gw) === oldCap && gw.equip.weapon === null);
    equipItem(S, gw.id, ew.id);
    S.items.chest_bronze = 1; var eqN0 = S.equips.length, cn0 = S.res.copper;
    var opB = useItem(S, 'chest_bronze');
    chk('背包开青铜宝箱：消耗宝箱并产出奖励', opB.ok && S.items.chest_bronze === 0 && (S.equips.length >= eqN0 || S.res.copper > cn0) && opB.msg.length > 0);
    S.items.chest_gold = 1; var eqN1 = S.equips.length;
    var opG = useItem(S, 'chest_gold');
    chk('黄金宝箱必出装备 + 增幅石', opG.ok && S.equips.length >= eqN1 + 1 && (S.items.stone_amp || 0) >= 1);
    var gdis = mkGeneral('带装将' + S.genSeq, '步', 60, 60, 60, 60, S); S.generals.push(gdis);
    equipItem(S, gdis.id, ew.id);
    chk('遣散武将后装备自动卸回背包', dismissGen(S, gdis.id).ok && ew.owner === null);
    chk('商城有宝箱/强化石/增幅石', ['chest_bronze','chest_silver','chest_gold','stone_enh','stone_amp'].every(function(k){ return !!ITEMS[k] && ITEMS[k].price > 0; }));
    // 存读档带上部队 / 装备
    var S3 = deserialize(serialize(S));
    chk('存读档保留部队、装备与上限加成（v5.8：将印 50 读档裁到 20）', !!S3 && S3.armies.length === S.armies.length && S3.armies[0].squads.length === 2 && S3.buffs.jiangyin === 20 && S3.equips.length === S.equips.length && !!S3.generals[0].equip);
    // ================= v5.3 资源点 / 黄巾指数 / 统一战利品 自检 =================
    // 资源点：5 类倍率（每秒 = 等级 × 倍率）
    chk('v5.30 资源点基准储量（× lootScale 才是实际值）：铜 12000 / 粮 24000 / 强化石 24 / 增幅石 8 / 黄金 6', RES_TYPES.copper.total === 12000 && RES_TYPES.food.total === 24000 && RES_TYPES.stone_enh.total === 24 && RES_TYPES.stone_amp.total === 8 && RES_TYPES.gold.total === 6 && RES_ORDER.length === 5 && RES_N === 40 && RES_HOLD_MS === 3600000);
    chk('resYield = 等级 × 单级总储量（Lv3：铜 36000 / 粮 72000 / 强化石 72 / 增幅石 24 / 黄金 18；再乘 lootScale）', Math.abs(resYield('copper', 3) - 36000) < 1e-9 && Math.abs(resYield('food', 3) - 72000) < 1e-9 && Math.abs(resYield('stone_enh', 3) - 72) < 1e-9 && Math.abs(resYield('stone_amp', 3) - 24) < 1e-9 && Math.abs(resYield('gold', 3) - 18) < 1e-9);
    // 黄巾：每级指数上升 + 每 3 级跨兵种等级
    chk('黄巾每级兵力指数上升（每队 ×' + BANDIT_GROW + '：Lv1 150 → Lv13 ' + banditSquadCount(13) + '）', banditSquadCount(1) === BANDIT_BASE && banditSquadCount(2) === Math.round(BANDIT_BASE * BANDIT_GROW) && banditSquadCount(13) > 10 * banditSquadCount(1) && banditSquadCount(12) > 5 * banditSquadCount(1));
    (function(){
      var okInc = true, okRatio = true;
      for(var L = 2; L <= 13; L++) if(!(banditTotal(L) > banditTotal(L - 1))) okInc = false;
      for(var L2 = 2; L2 <= 13; L2++){ var q = banditSquadCount(L2) / banditSquadCount(L2 - 1); if(q < 1.17 || q > 1.27) okRatio = false; }
      chk('黄巾总兵力逐级递增、每队兵力逐级 ×1.22 左右（v5.8）', okInc && okRatio && banditTotal(1) === 150 && banditTotal(13) > banditTotal(10) * 1.6);
    })();
    chk('黄巾每 3 级跨兵种等级：Lv1 民兵 / Lv4 轻步兵 / Lv7 重步兵 / Lv10 近卫兵 / Lv13 近卫兵系+投石车', banditUnitTier(1) === 1 && banditUnitTier(3) === 1 && banditUnitTier(4) === 2 && banditUnitTier(6) === 2 && banditUnitTier(7) === 3 && banditUnitTier(9) === 3 && banditUnitTier(10) === 4 && banditUnitTier(13) === 4 &&
      banditSquads(1)[0].unit === '民兵' && banditSquads(4)[0].unit === '轻步兵' && banditSquads(7)[0].unit === '重步兵' && banditSquads(10)[0].unit === '近卫兵' && banditSquads(13).some(function(q){ return q.unit === '投石车'; }));
    chk('黄巾队数随阶增长（1 / 2 / 3 / 4 / 5 队）', banditSquads(1).length === 1 && banditSquads(4).length === 2 && banditSquads(7).length === 3 && banditSquads(10).length === 4 && banditSquads(13).length === 5);
    // 统一战利品
    chk('统一战利品公式（v5.8）：战力 1000 → 铜 1000 / 粮 1500 / 声望 50 / 黄金 2（必掉，战力再低也 ≥1 金）', (function(){ var a = spoilsOf(1000), z = spoilsOf(0); return a.copper === 1000 && a.food === 1500 && a.rep === 50 && a.gold === 2 && z.gold >= 1; })());
    chk('歼敌战力 = Σ 兵力 × 兵种等级（轻步 400 + 弩 400 = 1600）', forceScore([{unit:'轻步兵', count:400}, {unit:'弩兵', start:400, count:100}]) === 1600);
    // 实打一场：1 级黄巾（民兵×150），黄金必掉、收益=统一标准
    (function(){
      var S7 = newGame(T0 + 950000, {name:'v53b', nation:'蜀汉'});
      var i7 = -1; for(var k7 = 0; k7 < S7.bandits.length; k7++){ if(S7.bandits[k7].lv === 1){ i7 = k7; break; } }
      S7.troops['民兵'] = 800;
      var g7 = S7.generals[0], gold7 = S7.gold, rep7 = S7.ruler.rep, cop7 = S7.res.copper;
      var ok7 = startExpedition(S7, 'bandit', i7, [{gid: g7.id, unit: '民兵', count: 200}], T0 + 960000).ok;
      tick(S7, T0 + 960000);
      var o7 = runQueuedBattles(S7)[0];
      var ex7 = spoilsOf(banditTotal(1) * 1);
      chk('1 级黄巾（民兵×150）可胜，黄金必掉且收益 = 统一标准（铜 150 / 粮 225 / 声望 8 / 黄金 1，v5.8）+ v5.10 首胜成就 50 金 + 每日首胜 100 金', ok7 && o7 && o7.win === true && S7.gold === gold7 + ex7.gold + 50 + 100 && S7.ach && S7.ach.first_win === 1 && ex7.gold === 1 && ex7.copper === 150 && ex7.food === 225 && Math.round(S7.ruler.rep) === Math.round(rep7) + 8 && S7.res.copper > cop7 + 140 + 1000 && o7.settle[0].indexOf('战利品（歼敌战力 150）') === 0);
      // 多个资源点独立每秒收益：各自计时、各自入账（粮/铜即时，石/金走小数累加器）
      S7.resources.forEach(function(p){ p.owner = '黄巾'; p.expireAt = 0; });
      var ra = S7.resources[0], rb = S7.resources[1], rc = S7.resources[2], rd = S7.resources[3];
      var t7 = T0 + 970000;
      ra.type = 'copper'; ra.lv = 2; ra.owner = '我'; ra.expireAt = t7 + 3600000;
      rb.type = 'stone_enh'; rb.lv = 2; rb.owner = '我'; rb.expireAt = t7 + 1800000;     // 另一个点提前到期
      rc.type = 'gold'; rc.lv = 3; rc.owner = '我'; rc.expireAt = t7 + 3600000;
      rd.type = 'food'; rd.lv = 1; rd.owner = '我'; rd.expireAt = t7 + 3600000;
      tick(S7, t7);                                         // 校准 lastTick（避免 dt 包含前面战斗的 10 秒）
      var pr7 = resPointRates(S7);
      chk('多个资源点独立每秒收益（v5.30：基准值 × lootScale）', Math.abs(pr7.copper - 24000 / 3600) < 1e-9 && Math.abs(pr7.food - 24000 / 3600) < 1e-9 && Math.abs(pr7.stone_enh - 48 / 3600) < 1e-9 && pr7.stone_amp === 0 && Math.abs(pr7.gold - 18 / 3600) < 1e-9);
      var c7 = S7.res.copper, f7 = S7.res.food, e7 = S7.items.stone_enh || 0, g7b = S7.gold, rr7 = rates(S7), a7b = S7.items.stone_amp || 0;
      tick(S7, t7 + 1000);
      chk('tick 1 秒：铜/粮按 rates 增加（v5.18 储量均摊，石/金不再一秒入账）', Math.abs((S7.res.copper - c7) - rr7.copper) < 0.01 && Math.abs((S7.res.food - f7) - rr7.food) < 0.01 && S7.items.stone_enh === e7 && S7.gold === g7b && (S7.items.stone_amp || 0) === a7b);
      tick(S7, rb.expireAt + 500);
      chk('各点独立到期：强化石矿到点归黄巾 → 强化石收益归零；铜/粮/金矿仍在产出', rb.owner === '黄巾' && resPointRates(S7).stone_enh === 0 && Math.abs(resPointRates(S7).copper - 24000 / 3600) < 1e-9 && Math.abs(resPointRates(S7).gold - 18 / 3600) < 1e-9 && Math.abs(resPointRates(S7).food - 24000 / 3600) < 1e-9);
      var acc7 = S7.acc.enh;
      tick(S7, ra.expireAt + 1000);
      chk('其余点到 1 小时后同样到期：重归黄巾并重随类别等级，资源点收益清零', ra.owner === '黄巾' && rc.owner === '黄巾' && rd.owner === '黄巾' && ra.expireAt === 0 && !!RES_TYPES[rc.type] && rc.lv >= 1 && rc.lv <= 5 && resPointRates(S7).copper + resPointRates(S7).gold + resPointRates(S7).food === 0);
      chk('到期后强化石小数累加器清空（不再增长）', typeof acc7 === 'number' && S7.acc.enh >= 0 && S7.acc.enh < 1);
    })();
    // ================= v5.4 自检：装备重做（6 色 / 等级 / 新公式 / 无限强化）/ 黄巾掉装 / 丢弃 / 突破洗髓兵书 =================
    (function(){
      var Se = newGame(T0 + 600000, {name:'v54', nation:'吴'});
      var w1 = rollEquip(Se, 1, 1, 'weapon', 1), a1 = rollEquip(Se, 1, 1, 'armor', 1), m1 = rollEquip(Se, 1, 1, 'mount', 1);
      chk('装备新基础（v5.8）：白 Lv1 武器 武6 / 铠甲 智4 / 马 统9（各管一维，武器→武 铠甲→智 马→统）', equipStats(w1).wu === 6 && equipStats(w1).zhi === 0 && equipStats(a1).zhi === 4 && equipStats(a1).wu === 0 && equipStats(a1).tong === 0 && equipStats(m1).tong === 9 && equipStats(m1).zhi === 0 && EQUIP_ATTR.weapon === 'wu' && EQUIP_ATTR.armor === 'zhi' && EQUIP_ATTR.mount === 'tong');
      var q2w = rollEquip(Se, 2, 2, 'weapon', 1), q6w = rollEquip(Se, 6, 6, 'weapon', 1);
      chk('6 色品质倍率 v5.8：白1 绿1.5 蓝2 紫2.5 橙3 红4（绿 Lv1 武9、红 Lv1 武24）', EQUIP_Q.length === 7 && EQUIP_Q[2].mult === 1.5 && EQUIP_Q[3].mult === 2 && EQUIP_Q[4].mult === 2.5 && EQUIP_Q[5].mult === 3 && EQUIP_Q[6].mult === 4 && equipStats(q2w).wu === 9 && equipStats(q6w).wu === 24 && EQUIP_NAMES.weapon.length === 6 && EQUIP_NAMES.armor.length === 6 && EQUIP_NAMES.mount.length === 6);
      chk('只有 3 个部位（武器 / 铠甲 / 马，无宝物）', EQUIP_SLOTS.length === 3 && EQUIP_SLOTS.join(',') === 'weapon,armor,mount' && !EQUIP_BASE.treasure && !EQUIP_SLOT_NAME.treasure);
      var lv3 = rollEquip(Se, 3, 3, 'weapon', 3);
      chk('装备公式 v5.8：基础 × (1+0.15×(等级−1)) × 品质，向上取整（蓝·Lv3 武器 = 6×1.3×2 = 15.6 → 16）', lv3.lv === 3 && lv3.q === 3 && equipStats(lv3).wu === Math.ceil(6 * 1.3 * 2 - 1e-9));
      lv3.enh = 2;
      chk('v5.39 强化：蓝装每 +1 乘 (1+0.07×次数)（+2 → 15.6×1.14 → 18）', equipStats(lv3).wu === Math.ceil(6 * 1.3 * 2 * 1.14 - 1e-9));
      lv3.amp = 1;
      chk('增幅乘在强化之后（1 重 ×1.08）', equipStats(lv3).wu === Math.ceil(6 * 1.3 * 2 * 1.14 * 1.08 - 1e-9) && ampReqEnh(lv3) === 6);
      lv3.enh = 30; Se.items.stone_enh = 5; Se.res.copper = 99999999;
      chk('v5.25 强化无上限：+30 的装备还能继续强化到 +31（只吃强化石）', enhanceEquip(Se, lv3.id).ok === true && lv3.enh === 31 && Se.items.stone_enh === 4 && equipStats(lv3).wu > equipStats({slot:'weapon', q:3, lv:3, enh:30, amp:1}).wu);
      lv3.enh = 15; lv3.amp = 0;
      // 黄巾掉装：装备等级 = 黄巾等级，部位/品质随机，1–6 品都有几率
      var drops = [], qs = {}, slotSeen = {};
      for(var di = 0; di < 300; di++){ var de = dropEquipByLv(Se, 1); drops.push(de); qs[de.q] = (qs[de.q] || 0) + 1; slotSeen[de.slot] = 1; }
      chk('黄巾 1 级掉装：装备等级 = 1、部位随机（武器/铠甲/马都有）、品质随机（1–6 品均有几率 → 刷宝）', drops.every(function(e){ return e.lv === 1; }) && slotSeen.weapon && slotSeen.armor && slotSeen.mount && qs[1] > 0 && qs[2] > 0 && (qs[3] || 0) + (qs[4] || 0) + (qs[5] || 0) + (qs[6] || 0) > 0);
      var d13 = dropEquipByLv(Se, 13);
      chk('13 级黄巾掉 13 级装备，数值 = 基础 × (1+0.15×12) × 品质（向上取整）', d13.lv === 13 && equipStats(d13)[EQUIP_ATTR[d13.slot]] === Math.ceil(EQUIP_BASE[d13.slot] * (1 + 0.15 * 12) * EQUIP_Q[d13.q].mult - 1e-9));
      var d40 = dropEquipByLv(Se, 40);
      chk('v5.8 装备等级上限 30：40 级黄巾也只掉 Lv30 装备', d40.lv === 30);
      // 丢弃
      var bagN = Se.equips.length, dTarget = Se.equips[Se.equips.length - 1];
      chk('背包丢弃装备：从背包移除', dropEquip(Se, dTarget.id).ok && Se.equips.length === bagN - 1 && !equipById(Se, dTarget.id));
      var keepE = Se.equips[0]; equipItem(Se, Se.generals[0].id, keepE.id);
      chk('穿戴中的装备不能直接丢弃（先卸下）', dropEquip(Se, keepE.id).ok === false && !!equipById(Se, keepE.id));
      Se.items.pojun = 3;
      chk('背包丢弃物品：丢 1 个 / 全丢 / 空时拒绝', dropItem(Se, 'pojun', 1).ok && Se.items.pojun === 2 && dropItem(Se, 'pojun', 'all').ok && Se.items.pojun === 0 && dropItem(Se, 'pojun', 1).ok === false);
      // 旧档迁移：宝物部位 / 旧 bwu 字段 / 100 格黄巾矩阵 → 自动迁移
      var oldS = JSON.parse(serialize(Se));
      oldS.equips.push({id:'e900', slot:'treasure', q:3, name:'三略', bwu:2, bzhi:4, btong:4, enh:2, amp:1, owner:null});
      oldS.generals[0].equip.treasure = 'e900';
      oldS.equips.push({id:'e901', slot:'weapon', q:2, name:'钢刀', bwu:8, bzhi:0, btong:0, enh:3, amp:0, owner:Se.generals[0].id});
      oldS.generals[0].equip.weapon = 'e901';
      oldS.bandits = []; for(var oi = 0; oi < 100; oi++) oldS.bandits.push({lv: 1 + (oi % 13), loot: oi % 5 === 0 ? 1 : 0});
      oldS.banditLv = 7;
      var mig = deserialize(JSON.stringify(oldS));
      chk('旧档迁移：宝物装备清除并卸下、旧装备转为新结构（补 lv/q/name）', !!mig && !mig.equips.some(function(e){ return e.slot === 'treasure'; }) && !mig.generals[0].equip.treasure && !!equipById(mig, 'e901') && equipById(mig, 'e901').lv === 1 && equipById(mig, 'e901').q === 2 && equipById(mig, 'e901').name === '钢刀' && equipById(mig, 'e901').owner && mig.bandits.length === BANDIT_PAGE && mig.bandits.every(function(c){ return c.lv === 7; }));
      // 突破无限 / 兵书 / 洗髓
      var Sx = newGame(T0 + 610000, {name:'v54b', nation:'汉'});
      var g = Sx.generals[0], g0 = g.growth;
      Sx.items.pojun = 60; Sx.res.copper = 99999999;
      var btOk = true, btSuccess = 0;
      for(var i = 0; i < 60; i++){ g.btLuck = 80; if(breakthrough(Sx, g.id).success) btSuccess++; }
      chk('v5.25 突破无上限：60 颗突破丹连突 60 次全部成功（成长 ' + g0 + ' → ' + g.growth + '）', btOk && btSuccess === 60 && g.bt === 60 && g.growth === g0 + 120 && g.btB.wu === 120 && g.btB.zhi === 60 && g.btB.tong === 60);
      Sx.items.bingshu = 1;
      useItem(Sx, 'bingshu', g.id);
      chk('兵书：三维 +3 并单独记入兵书累计', g.bkB.wu + g.bkB.zhi + g.bkB.tong === 3);
      Sx.items.bingshu = 200;
      for(var bi54 = 0; bi54 < 200; bi54++) useItem(Sx, 'bingshu', g.id);
      Sx.items.bingshu = 1; chk('v5.25 兵书无上限：200 本兵书之后仍可继续研读', (g.bkB.wu + g.bkB.zhi + g.bkB.tong) >= 400 && useItem(Sx, 'bingshu', g.id).ok === true);
      Sx.items.bingshu = 0;
      Sx.items.jingyan = 3; for(var ji = 0; ji < 3; ji++) useItem(Sx, 'jingyan', g.id);
      var preW = g.wu, preZ = g.zhi, preT = g.tong, exPre = genExtras(g);
      var bkTotal0 = g.bkB.wu + g.bkB.zhi + g.bkB.tong;
      Sx.items.xisui = 200;
      var noDrop = true, keepExtra = true;
      for(var xi = 0; xi < 200; xi++){
        var bw = g.wu, bz = g.zhi, bt = g.tong, exb = genExtras(g);
        useItem(Sx, 'xisui', g.id);
        var exa = genExtras(g);
        if(g.wu < bw || g.zhi < bz || g.tong < bt) noDrop = false;
        if(g.wu - exa.wu < bw - exb.wu || g.zhi - exa.zhi < bz - exb.zhi || g.tong - exa.tong < bt - exb.tong) noDrop = false;
        if(exa.wu !== exb.wu || exa.zhi !== exb.zhi || exa.tong !== exb.tong) keepExtra = false;
        if(g.bkB.wu + g.bkB.zhi + g.bkB.tong !== bkTotal0) keepExtra = false;
      }
      chk('洗髓连洗 200 次：三维只升不降（不再出现比没洗髓还低）', noDrop && g.wu >= preW && g.zhi >= preZ && g.tong >= preT);
      chk('洗髓 200 次：兵书 + 突破 + 等级成长加成原样保留（不被洗掉）', keepExtra && genExtras(g).wu === exPre.wu && genExtras(g).zhi === exPre.zhi && genExtras(g).tong === exPre.tong);
      chk('洗髓按成长重算天赋：高成长（红太阳）洗出的底子远高于初始', (g.wu - genExtras(g).wu) > (preW - exPre.wu) && g.lv >= 1);
    })();
    // ================= v5.5 自检：资源建筑取消 / 兵营黄金强化 / 武将黄金转生 / 背水一战 =================
    (function(){
      var S5 = newGame(T0 + 700000, {name:'v55', nation:'齐'});
      // —— 兵营黄金强化（每系每阶 +10% 攻/防/血，无上限，黄金指数消耗）——
      chk('四大兵营初始强化 0 阶、每阶步长 10%、首阶 40 金、每阶 ×1.3（v5.8）', barrackEnhOf(S5, 'inf') === 0 && BARRACK_ENH_STEP === 0.10 && barrackEnhCost(S5, 'inf') === 40 && BARRACK_ENH_GROW === 1.3 && ARM_ORDER.join() === 'inf,arc,cav,cha' && ARM_UNIT_TYPE.inf === '步' && ARM_UNIT_TYPE.cha === '车');
      S5.gold = 0;
      chk('黄金不足不能强化兵营', canBarrackEnh(S5, 'inf').ok === false && barrackEnh(S5, 'inf').ok === false && barrackEnhOf(S5, 'inf') === 0);
      S5.gold = 100000;
      var be1 = barrackEnh(S5, 'inf');
      chk('兵营强化 1 阶：扣 40 黄金 → 步兵系 攻/防/血 +10%（其它系不变）', be1.ok && be1.cost === 40 && S5.gold === 100000 - 40 && barrackEnhOf(S5, 'inf') === 1 && Math.abs(barrackEnhBonus(S5, 'inf') - 0.1) < 1e-9 && engineTech(S5).arm['步'] === 0.1 && engineTech(S5).arm['弓'] === 0 && engineTech(S5).arm['骑'] === 0 && engineTech(S5).arm['车'] === 0);
      chk('v5.25 兵营强化费用无上限：第 2 阶 52；第 11 阶 40×1.3^10；第 31 阶 40×1.3^30', barrackEnhCost(S5, 'inf') === Math.round(40 * 1.3) && barrackEnhCost({barrackEnh:{inf:10}}, 'inf') === Math.round(40 * Math.pow(1.3, 10)) && barrackEnhCost({barrackEnh:{inf:30}}, 'inf') === Math.round(40 * Math.pow(1.3, 30)));
      var sInf0 = BE.squadStats({unit:'民兵', gen:{wu:50, zhi:50, cls:'步'}, count:100}, {tech:{}});
      var sInf1 = BE.squadStats({unit:'民兵', gen:{wu:50, zhi:50, cls:'步'}, count:100}, {tech: engineTech(S5)});
      var sArc0 = BE.squadStats({unit:'弓兵', gen:{wu:50, zhi:50, cls:'弓'}, count:100}, {tech:{}});
      var sArc1 = BE.squadStats({unit:'弓兵', gen:{wu:50, zhi:50, cls:'弓'}, count:100}, {tech: engineTech(S5)});
      chk('兵营强化进入战斗：步兵 攻 8→(8+2.5)×1.1、防 2.5×1.2→2.5×1.3、血 100×1.15→100×1.25，弓兵不受步兵强化影响',
        Math.abs(sInf0.atk - 10.5) < 1e-9 && Math.abs(sInf1.atk - 10.5 * 1.1) < 1e-9 &&
        Math.abs(sInf0.defBase - 2.5 * 1.2) < 1e-9 && Math.abs(sInf1.defBase - 2.5 * 1.3) < 1e-9 &&
        Math.abs(sInf0.hp - 115) < 1e-9 && Math.abs(sInf1.hp - 125) < 1e-9 &&
        JSON.stringify(sArc1) === JSON.stringify(sArc0));
      barrackEnh(S5, 'cav');
      chk('骑兵营强化只加骑兵系（arm 骑 = 0.1）', engineTech(S5).arm['骑'] === 0.1 && engineTech(S5).arm['步'] === 0.1 && engineTech(S5).arm['弓'] === 0);
      S5.gold = 1e15;
      for(var bi5 = 0; bi5 < 29; bi5++) barrackEnh(S5, 'inf');
      chk('v5.25 兵营强化无上限：连点 30 次到 30 阶（+300%），还能继续点', barrackEnhOf(S5, 'inf') === 30 && Math.abs(barrackEnhBonus(S5, 'inf') - 3) < 1e-9 && engineTech(S5).arm['步'] === 3 && canBarrackEnh(S5, 'inf').ok === true);

      // —— 武将三维动态公式 / 转生（v5.6：基底 × 2^re 实时相乘，与先后顺序无关）——
      var S6 = newGame(T0 + 710000, {name:'v55b', nation:'燕'});
      var g6 = S6.generals[0], lg6 = lvGainOf(g6);
      chk('武将动态公式：初始 Lv1 三维 = 天赋底（talent），lvN=0，genWu=基数×2^0', g6.lvN === 0 && g6.wu === g6.talent.wu && g6.zhi === g6.talent.zhi && g6.tong === g6.talent.tong && genWu(S6, g6) === g6.talent.wu && g6.lv === 1 && genMult(g6) === 1);
      chk('三维实时派生：g.wu = 天赋 + lvN×lvGain + btB + bkB（不靠累加，全由 recalcGen 重算）', (function(){ var t = g6.wu; addGenExp(S6, g6, genExpNeed(1) + genExpNeed(2)); return g6.lv === 3 && g6.lvN === 2 && g6.wu === g6.talent.wu + 2 * lg6.wu && g6.zhi === g6.talent.zhi + 2 * lg6.zhi && g6.tong === g6.talent.tong + 2 * lg6.tong && g6.wu > t; })());
      // 对照将：与 g6 同天赋同成长，两条路线（先练满再转生 vs 先转生再练满）最终 升级次数/突破/兵书/转生次数 完全相同
      var S7 = newGame(T0 + 715000, {name:'v55b2', nation:'燕'});
      var gA = S7.generals[0];
      var gB = JSON.parse(JSON.stringify(gA)); gB.id = 'g' + (S7.genSeq++); gB.name = '对照将'; S7.generals.push(gB);
      gA.name = '先练后转'; gB.name = '先转后练';
      S7.gold = 1e9; S7.items.pojun = 10; S7.res.copper = 1e12;
      function lvUp(g, n){ for(var i = 0; i < n; i++) addGenExp(S7, g, genExpNeed(g.lv)); }
      // 路线 A：突破 3 次 → 升 19 级 → 兵书 → 转生 2 次
      for(var i = 0; i < 3; i++){ gA.btLuck = 80; breakthrough(S7, gA.id); }
      lvUp(gA, 19);
      gA.bkB.wu += 3; recalcGen(gA);
      var rbA1 = rebirth(S7, gA.id), rbA2 = rebirth(S7, gA.id);
      // 路线 B：转生 2 次 → 突破 3 次 → 升 19 级 → 兵书
      var rbB1 = rebirth(S7, gB.id), rbB2 = rebirth(S7, gB.id);
      for(var i = 0; i < 3; i++){ gB.btLuck = 80; breakthrough(S7, gB.id); }
      lvUp(gB, 19);
      gB.bkB.wu += 3; recalcGen(gB);
      chk('转生顺序无关：先突破3+升19级+兵书 再转生2次 ｜ 先转生2次 再突破3+升19级+兵书 → 武/智/统/统兵/战力 逐项相同且 = 基数×2.25',
        rbA1.ok && rbA2.ok && rbB1.ok && rbB2.ok && gA.re === 2 && gB.re === 2 && gA.lvN === 19 && gB.lvN === 19 && gA.bt === 3 && gB.bt === 3 &&
        genWu(S7, gA) === genWu(S7, gB) && genZhi(S7, gA) === genZhi(S7, gB) && genTong(S7, gA) === genTong(S7, gB) &&
        genCapacity(S7, gA) === genCapacity(S7, gB) && genPower(S7, gA) === genPower(S7, gB) &&
        genWu(S7, gA) === Math.round((gA.talent.wu + 19 * lvGainOf(gA).wu + gA.btB.wu + gA.bkB.wu) * 2.25) &&
        gA.lv === 1 && gB.lv === 20 && gA.btB.wu === 6 && gA.bkB.wu === 3);
      var wA7 = genWu(S7, gA), lgA7 = lvGainOf(gA), baseA7 = gA.wu;
      addGenExp(S7, gA, genExpNeed(gA.lv));
      chk('转生后新得的成长动态吃倍率：转生 2 次后再升 1 级 → 武 = round(基数×2.25)，比升级前高 +' + (genWu(S7, gA) - wA7), gA.lv === 2 && gA.lvN === 20 && genWu(S7, gA) === Math.round(gA.wu * 2.25) && gA.wu === baseA7 + lgA7.wu && genWu(S7, gA) > wA7);
      var wB7 = genWu(S7, gB), g7bt0 = gB.bt;
      gB.btLuck = 80; breakthrough(S7, gB.id);
      chk('转生后再突破：成长 +2 且全部已升级数（lvN=19）按新成长回溯并 ×2.25', (function(){ var lgNew = lvGainOf(gB); return gB.bt === g7bt0 + 1 && genWu(S7, gB) === Math.round((gB.talent.wu + gB.lvN * lgNew.wu + gB.btB.wu + gB.bkB.wu) * 2.25) && genWu(S7, gB) > wB7; })());
      // 旧（v5.5）公式对比：先练满再转生会丢掉全部等级成长 → 新公式下转生属性只升不降
      var gC = mkGeneral('转生测', '骑', 60, 50, 40, 60, S7); S7.generals.push(gC);
      addGenExp(S7, gC, genExpNeed(1) + genExpNeed(2) + genExpNeed(3));
      var wC = genWu(S7, gC), zC = genZhi(S7, gC), tC = genTong(S7, gC);
      S7.gold = 499;
      chk('黄金不足不能转生（v5.8：第 1 次 500 金 = 500×3^0）', canRebirth(S7, gC.id).ok === false && rebirthCost(S7, gC) === 500 && rebirth(S7, gC.id).ok === false && gC.re === 0);
      S7.gold = 100000;
      var rbC = rebirth(S7, gC.id);
      chk('转生：等级重置 Lv1、经验清零、三维 = 转生前 ×1.5（等级成长不丢：lvN 保留）', rbC.ok && gC.lv === 1 && gC.exp === 0 && gC.re === 1 && gC.lvN === 3 && S7.gold === 100000 - 500 && genWu(S7, gC) === Math.round(wC * 1.5) && genZhi(S7, gC) === Math.round(zC * 1.5) && genTong(S7, gC) === Math.round(tC * 1.5) && genMult(gC) === 1.5);
      chk('v5.25 转生费用无上限：第 2 次 1500（500×3^1）、第 11 次 500×3^10', rebirthCost(S7, gC) === 1500 && (function(){ var save = gC.re; gC.re = 10; var c = rebirthCost(S7, gC); gC.re = save; return c === 500 * Math.pow(3, 10); })());
      var rbC2 = rebirth(S7, gC.id);
      chk('转生最多 3 次：第 2 次后全部成长 ×2.25（第 2 次 1500 金）', rbC2.ok && gC.re === 2 && genWu(S7, gC) === Math.round(wC * 2.25) && genZhi(S7, gC) === Math.round(zC * 2.25) && genTong(S7, gC) === Math.round(tC * 2.25) && S7.gold === 100000 - 500 - 1500);
      S7.items.xisui = 10;
      var reNoDrop = true, xW = genWu(S7, gC), xZ = genZhi(S7, gC), xT = genTong(S7, gC);
      for(var x6 = 0; x6 < 10; x6++){ useItem(S7, 'xisui', gC.id); if(genWu(S7, gC) < xW || genZhi(S7, gC) < xZ || genTong(S7, gC) < xT) reNoDrop = false; }
      chk('转生后洗髓：三维只升不降（洗的是天赋底，×2^re 倍率实时仍在）、等级成长保留', reNoDrop && gC.re === 2 && genWu(S7, gC) >= xW && gC.lvN === 3 && gC.wu === gC.talent.wu + gC.lvB.wu + gC.btB.wu + gC.bkB.wu);
      var gD = mkGeneral('三转', '步', 50, 50, 50, 60, S7); S7.generals.push(gD); S7.gold = 1e12;
      var okAll = true, cntD = 0;
      for(var i = 0; i < 12; i++){ if(i < REBIRTH_MAX && rebirthCost(S7, gD) !== 500 * Math.pow(3, i)) okAll = false; if(rebirth(S7, gD.id).ok) cntD++; }
      chk('v5.25 转生无上限：连点 12 次全部成功（倍率 ×1.5^12）', okAll && cntD === 12 && gD.re === 12 && Math.abs(genMult(gD) - Math.pow(1.5, 12)) < 1e-6 && gD.lv === 1);

      // —— 旧档 v5.5 迁移 ——
      var old55 = JSON.parse(serialize(S5));
      old55.fiefs = [
        {city: old55.home, slots: [{type:'hall',lv:10},{type:'house',lv:10},{type:'farm',lv:10},{type:'market',lv:4},{type:'mint',lv:2},{type:'school',lv:3},{type:'inf',lv:4},{type:'arc',lv:4},{type:'cav',lv:4},{type:'cha',lv:4},{type:'house',lv:8},{type:'farm',lv:6}], job:{action:'up', type:'farm', slot:2, lv:11}, rq:[]},
        {city: 'cOldFief', slots: [{type:'inf',lv:7},{type:'school',lv:1},{type:'hall',lv:12},{type:'cha',lv:2}], job:null, rq:[]}
      ];
      old55.sel = 11; old55.cur = 1;
      delete old55.barrackEnh; old55.buffs.tuntian = 3; old55.buffs.fengdi = 2; old55.techs.engineering = 5; old55.techs.farming = 9; old55.techs.irrigation = 4; old55.techs.trade = 3; old55.techs.minting = 2;
      old55.generals.forEach(function(g){ delete g.re; });
      var m55 = deserialize(JSON.stringify(old55));
      chk('旧档迁移：多封地合并为 1 处主城 5 格（书院取最高 Lv3、步兵营取最高 Lv7、弓/骑/车 Lv4），大厅/房屋/农场/市场/钱庄与旧施工任务作废', !!m55 && m55.fiefs.length === 1 && m55.fiefs[0].city === old55.home && m55.fiefs[0].slots.length === 5 && m55.fiefs[0].slots.map(function(b){ return b ? b.type + b.lv : '-'; }).join() === 'school3,inf7,arc4,cav4,cha4' && m55.fiefs[0].job === null && m55.fiefs[0].slots.every(function(b){ return b && BUILDINGS[b.type]; }));
      chk('旧档迁移：删屯田策/封地令/人口产量科技，兵营强化补 0，武将 re 补 0，封地/格位索引归位（v5.8：将印超 20 裁到 20）', !('tuntian' in m55.buffs) && !('fengdi' in m55.buffs) && m55.buffs.jiangyin === Math.min(BUFF_MAX, old55.buffs.jiangyin) && m55.techs.engineering === undefined && m55.techs.farming === undefined && m55.techs.irrigation === undefined && m55.techs.trade === undefined && m55.techs.minting === undefined && m55.techs.conscript === old55.techs.conscript && typeof m55.techs.iron === 'number' && m55.barrackEnh.inf === 0 && m55.barrackEnh.cha === 0 && m55.generals.every(function(g){ return g.re === 0; }) && m55.cur === 0 && m55.sel <= 4 && ITEM_ORDER.every(function(k){ return k in m55.items; }));
      chk('旧档迁移后仍可正常读秒 / 用黄金强化兵营（引擎不崩；v5.8 每阶 ×1.3 → 第 2 阶 52）', (function(){ tick(m55, (m55.lastTick || 0) + 1000); m55.gold = 1000; var cA = barrackEnhCost(m55, 'inf'); var okE = barrackEnh(m55, 'inf').ok === true && barrackEnhOf(m55, 'inf') === 1 && cA === 40 && barrackEnhCost(m55, 'inf') === 52; tick(m55, m55.lastTick + 1000); return okE && isFinite(m55.res.copper) && isFinite(m55.res.food); })());
      // —— v5.6 旧档迁移：旧公式（g.wu 已把 ×2^re 烘焙进数值；转生过的等级成长已被清零）→ 反解 talent 天赋底 / lvN 累计升级次数，再重算 ——
      var legacy = JSON.parse(JSON.stringify(old55));
      legacy.armies = []; legacy.formation = []; legacy.expeditions = []; legacy.battleQueue = [];
      legacy.generals = [
        {id:'gLeg1', name:'旧未转', cls:'步', lv:5, exp:0, growth:77, bt:1, btLuck:0, re:0, state:'idle', equip:{weapon:null,armor:null,mount:null}, btB:{wu:3,zhi:2,tong:2}, bkB:{wu:0,zhi:0,tong:0}, lvB:{wu:28,zhi:24,tong:20}, wu:151, zhi:136, tong:122},
        {id:'gLeg2', name:'旧已转', cls:'骑', lv:1, exp:0, growth:77, bt:1, btLuck:0, re:2, state:'idle', equip:{weapon:null,armor:null,mount:null}, btB:{wu:3,zhi:2,tong:2}, bkB:{wu:6,zhi:0,tong:0}, lvB:{wu:0,zhi:0,tong:0}, wu:489, zhi:442, tong:402}
      ];
      delete legacy.generals[0].talent; delete legacy.generals[1].talent;
      var m56 = deserialize(JSON.stringify(legacy));
      chk('旧档迁移 v5.6：反解天赋底 talent / 累计升级次数 lvN（未转生者按 lv−1 还原升级次数、已转生者 lvN 从等级成长反推），未转生者三维与旧档一致',
        !!m56 && m56.generals.length === 2 && (function(){
          var a = m56.generals[0], b = m56.generals[1];
          // 迁移后：天赋底还原为 120/110/100；未转生者三维与旧档逐点一致；已转生者按 v5.8 新倍率 ×1.5^re（re=2 → ×2.25）
          return a.talent.wu === 120 && a.talent.zhi === 110 && a.talent.tong === 100 && a.lvN === 4 && genWu(m56, a) === 151 && genZhi(m56, a) === 136 && genTong(m56, a) === 122 &&
                 b.talent.wu === 120 && b.talent.zhi === 110 && b.talent.tong === 100 && b.lvN === 0 && b.re === 2 && genWu(m56, b) === Math.round(129 * 2.25) && genZhi(m56, b) === Math.round(112 * 2.25) && genTong(m56, b) === Math.round(102 * 2.25);
        })());
      chk('旧档迁移后转生一次：旧已转武将（talent 120 + 突破3 + 兵书6 = 129）→ re 3，武 = round(129×3.375) = ' + Math.round(129 * 3.375) + '；旧未转武将三维不降',
        (function(){ m56.gold = 1e6; var rb = rebirth(m56, 'gLeg2'); return rb.ok && m56.generals[1].re === 3 && genWu(m56, m56.generals[1]) === Math.round(129 * 3.375) && genWu(m56, m56.generals[0]) === 151 && m56.generals[0].re === 0; })());
    })();

    // ================= v5.7：大数显示 / 闭式升级（卡顿修复）/ 成长再平衡 =================
    (function(){
      // 1) 大数显示：万 / 亿 / 兆 / 京 … 大数，再往上科学记法；∞
      chk('大数显示 v5.7：<1万 千分位；1万/亿/兆/京/垓/秭/穰/沟/涧/正/载/极/恒河沙/阿僧祇/那由他/不可思议/无量/大数；再往上 1.23e80；∞',
        fmt(0) === '0' && fmt(3480) === '3,480' && fmt(-3480) === '-3,480' && fmt(9999) === '9,999' && fmt(10000) === '1万' && fmt(15000) === '1.5万' && fmt(123456) === '12.35万' &&
        fmt(99999999) === '1亿' && fmt(123456789) === '1.23亿' && fmt(1e12) === '1兆' && fmt(1e16) === '1京' && fmt(1e20) === '1垓' && fmt(1e24) === '1秭' && fmt(1e28) === '1穰' &&
        fmt(1e32) === '1沟' && fmt(1e36) === '1涧' && fmt(1e40) === '1正' && fmt(1e44) === '1载' && fmt(1e48) === '1极' && fmt(1e52) === '1恒河沙' && fmt(1e56) === '1阿僧祇' &&
        fmt(1e60) === '1那由他' && fmt(1e64) === '1不可思议' && fmt(1e68) === '1无量' && fmt(1e72) === '1大数' && fmt(1e76) === '1e76' && fmt(1.5e80) === '1.5e80' &&
        fmt(-25000) === '-2.5万' && fmt(Infinity) === '∞' && fmt(-Infinity) === '-∞' && fmt(NaN) === '0');
      var big57 = 0; (function(){ for(var i = 0; i < 60; i++) big57 = big57 * 1000 + 7; })();
      chk('大数显示不含科学计数串 / 超长小数（任意大数都能读）', fmt(big57).indexOf('e+') < 0 && fmt(15000) === '1.5万' && fmt(15000).indexOf('.00') < 0 && fmt(8.18750000003e13) === '81.88兆');
      chk('fmtRate 大数：<1万 保留 1 位小数；≥1万 走大数单位', fmtRate(3.14159) === '3.1' && fmtRate(15000) === '1.5万' && fmtRate(250000000) === '2.5亿');

      // 2) 闭式升级：一次吃海量经验也只产出 1 条「连升 N 级」文本，等级与累计经验公式严格一致
      var S57 = newGame(T0 + 730000, {name:'v57', nation:'汉'});
      var g57 = S57.generals[0];
      var t57 = Date.now(), ups57 = addGenExp(S57, g57, 40 * 400 * 400 * 3000);
      var ms57 = Date.now() - t57;
      chk('addGenExp 闭式升级 + v5.8 等级上限 Lv60：一次吃 1.92e9 经验 → 只产出 1 条日志（连升 ' + (g57.lv - 1) + ' 级 → Lv' + g57.lv + '），封顶 Lv60、exp 归 0、耗时 ' + ms57 + 'ms',
        ups57.length === 1 && ups57[0].indexOf('连升') >= 0 && g57.lv === GEN_LV_MAX && g57.exp === 0 && ms57 < 300 && g57.lvN === GEN_LV_MAX - 1 && addGenExp(S57, g57, 1e9).length === 0 && g57.lv === GEN_LV_MAX);
      var g57b = mkGeneral('闭式二', '步', 70, 70, 70, 70, S57); S57.generals.push(g57b);
      var ups1 = addGenExp(S57, g57b, genExpNeed(1));
      chk('addGenExp v5.7：刚好升 1 级 → 1 条「升至 Lv2」；经验不足不升级返回空、经验累加', ups1.length === 1 && ups1[0].indexOf('升至 Lv2') >= 0 && g57b.lv === 2 && g57b.exp === 0 && addGenExp(S57, g57b, 10).length === 0 && g57b.exp === 10);

      // 3) 平衡：经验按等效等级²；黄巾三维指数成长；黄巾兵力去掉 1e12 硬顶
      banditSetLv(S57, 13);
      chk('战斗经验 v5.7 = 40×等效等级²：黄巾 13 级 = ' + expGainOf(S57, {kind:'bandit', targetId:'0'}) + '（= 6760）；资源点 Lv5 = ' + expGainOf(S57, {kind:'resource', targetId:(S57.resources[0] || {}).id}) + '；不再按守方兵力线性给（旧：13 级一仗 2923、400 级一仗 8.25e11 → 一仗升几千级）',
        expGainOf(S57, {kind:'bandit', targetId:'0'}) === 40 * 169 && expGainOf(S57, {kind:'resource', targetId:'0'}) > 0 && expGainOf(S57, {kind:'bandit', targetId:'0'}) < 100000);
      var anyCity = CITIES[0];
      chk('战斗经验（城）：按城类 glv 给 40×glv²（' + anyCity.n + ' ' + anyCity.k + ' → ' + expGainOf(S57, {kind:'siege', cityId: anyCity.c}) + '）', expGainOf(S57, {kind:'siege', cityId: anyCity.c}) === 40 * CITY_KINDS[anyCity.k].glv * CITY_KINDS[anyCity.k].glv);
      chk('黄巾兵力 v5.8：1 级 ' + banditSquadCount(1) + '，13 级 ' + banditSquadCount(13) + '，30 级 ' + fmt(banditSquadCount(30)) + '（150×1.22^(lv−1)，等级 1–30 封顶）',
        banditSquadCount(1) === BANDIT_BASE && banditSquadCount(13) === Math.round(150 * Math.pow(1.22, 12)) && banditSquadCount(30) === Math.round(150 * Math.pow(1.22, 29)) && banditSquadCount(99999) === banditSquadCount(30) && banditSquadCount(30) < 1e6);
      chk('黄巾守将三维 v5.8：1 级 ' + banditGenStat(1) + '；13 级 ' + banditGenStat(13) + '；20 级 ' + banditGenStat(20) + '；30 级 ' + banditGenStat(30) + '（55×1.10^(lv−1)，上限 30 级）',
        banditSquads(1)[0].gen.wu === 55 && banditSquads(1)[0].gen.zhi === Math.round(55 * 0.9) && banditGenStat(20) === Math.round(55 * Math.pow(1.10, 19)) &&
        banditSquads(30)[0].gen.wu === banditGenStat(30) && banditSquads(30)[0].gen.zhi === Math.round(banditGenStat(30) * 0.9) && banditGenStat(30) === Math.round(55 * Math.pow(1.10, 29)) && banditGenStat(99999) === banditGenStat(30) && banditGenStat(30) < 10000);
      chk('v5.25 转生倍率无上限（re 20 → ×1.5^20，仍为有限数）', (function(){ var gg = {talent:{wu:10,zhi:10,tong:10}, lvN:0, bt:0, btB:{wu:0,zhi:0,tong:0}, bkB:{wu:0,zhi:0,tong:0}, growth:70, re:20, exp:0, lv:1}; recalcGen(gg); return isFinite(genMult(gg)) && Math.abs(genMult(gg) - Math.pow(1.5, 20)) < 1e-3 && gg.re === 20; })());

      // 4) 满配武将 vs 30 级黄巾（上限状态）实战回归：结算文本短、不卡
      g57.talent = {wu: 80, zhi: 70, tong: 80}; g57.lvN = 236; g57.bt = 10; g57.btB = {wu:20, zhi:10, tong:10}; g57.bkB = {wu:30, zhi:30, tong:30}; g57.equip = {weapon:null, armor:null, mount:null}; g57.growth = 116;
      g57.re = 3; recalcGen(g57); g57.lv = 60;
      var aid57 = armyAdd(S57, T0 + 731000, '压测队').id;
      armyAddGen(S57, aid57, g57.id); armySetUnit(S57, aid57, 0, '近卫兵');
      S57.troops['近卫兵'] = 1e9;
      var a57 = armyById(S57, aid57); a57.squads[0].count = genCapacity(S57, g57);
      banditSetLv(S57, 30);
      var tRun = Date.now();
      var ex57 = startArmyExpedition(S57, 'bandit', 0, aid57, T0 + 732000);
      tick(S57, T0 + 732000);
      var q57 = S57.battleQueue.shift(), done57 = false, lines57 = 0, chars57 = 0, win57 = false, ticks57 = 0;
      if(ex57.ok && q57){
        var B57 = prepBattle(S57, q57);
        while(!B57.done && ticks57 < 5000){ BE.stepBattle(B57); ticks57++; }
        var out57 = settleBattle(S57, B57);
        win57 = !!out57.win; lines57 = (out57.settle || []).length;
        chars57 = (out57.settle || []).join('').length;
      }
      var ms57run = Date.now() - tRun;
      chk('v5.8 满配武将 vs 30 级黄巾（守军 ' + fmt(banditSquadCount(30)) + '×5 队、守将三维 ' + fmt(banditGenStat(30)) + '、带兵 ' + genCapacity(S57, g57) + '）→ 打得动；结算 ' + lines57 + ' 行 / ' + chars57 + ' 字，全程 ' + ms57run + 'ms',
        ex57.ok && win57 && lines57 > 0 && lines57 <= 14 && chars57 < 4000 && ms57run < 600 && S57.lastOutcome && JSON.stringify(S57.lastOutcome).length < 4000);
      chk('30 级黄巾实战后状态体积正常（不再被升级日志撑爆）', serialize(S57).length < 60000);
    })();

    // ================= v5.9：装备分解 / 三合一合成 =================
    (function(){
      var S9 = newGame(T0 + 800000, {name:'v59', nation:'汉'});
      var w = rollEquip(S9, 1, 1, 'weapon', 5); w.enh = 3; w.amp = 0;
      var dv = deconstructValue(w);
      chk('v5.9 分解返还：白 Lv5 强化+3 → 强化石 ' + dv.stone_enh + '、铜 ' + dv.copper, dv.stone_enh === 2 && dv.copper === 300 && dv.stone_amp === 0);
      var stone0 = S9.items.stone_enh || 0, cop0 = S9.res.copper;
      var dr = deconstructEquip(S9, w.id);
      chk('v5.9 分解：装备从背包移除、强化石/铜入账', dr.ok && !equipById(S9, w.id) && (S9.items.stone_enh || 0) === stone0 + dv.stone_enh && S9.res.copper === cop0 + dv.copper);
      var w2 = rollEquip(S9, 2, 2, 'weapon', 1); equipItem(S9, S9.generals[0].id, w2.id);
      chk('v5.9 穿戴中不能分解', canDeconstruct(S9, w2.id).ok === false);
      var b1 = rollEquip(S9, 3, 3, 'weapon', 2), b2 = rollEquip(S9, 3, 3, 'weapon', 5), b3 = rollEquip(S9, 3, 3, 'weapon', 3);
      var cq = canCombineEquip(S9, 'weapon', 3);
      chk('v5.9 三合一：3 件蓝·武器可合成（取最高等级 ' + cq.lv + ' → 紫·武器）', cq.ok && cq.lv === 5 && cq.nextQ === 4 && cq.ids.length === 3);
      var cr = combineEquip(S9, 'weapon', 3);
      chk('v5.9 合成结果：紫·武器 Lv5，3 件材料被消耗', cr.ok && cr.equip.q === 4 && cr.equip.slot === 'weapon' && cr.equip.lv === 5 && !equipById(S9, b1.id) && !equipById(S9, b2.id) && !equipById(S9, b3.id));
      chk('v5.9 红色封顶不再合成 / 不足 3 件被拒', canCombineEquip(S9, 'weapon', 6).ok === false && canCombineEquip(S9, 'armor', 1).ok === false);
    })();

    // ================= v5.10：称帝 / 二周目 / 成就 / 每日试炼 / 天公营 / 词条 =================
    (function(){
      var S10 = newGame(T0 + 900000, {name:'v510', nation:'魏'});
      chk('v5.10 称帝进度：开局 1/8（仅本国都城），未称帝不能开新朝', (function(){ var vp = victoryProgress(S10); return vp.got === 1 && vp.total === 8 && canNewCycle(S10) === false && startNewCycle(S10).ok === false; })());
      capitalCities().forEach(function(c){ S10.cityState[c].owner = '魏'; });
      var g10 = S10.gold;
      checkEmperor(S10);
      checkAchievements(S10);
      chk('v5.10 称帝：8 座都城全占 → 称帝（黄金 +5000）+ 成就「天下一统」+1000', !!(S10.emperor && S10.emperor.won) && S10.gold === g10 + 5000 + 1000 && S10.ach.emperor === 1);
      var nCy = startNewCycle(S10);
      checkAchievements(S10);
      chk('v5.10 开新朝（二周目）：cycle=2、城池重归各国、武将保留、成就「新朝再起」', nCy.ok && S10.cycle === 2 && S10.cityState[capitalCities()[0]].owner !== '魏' && S10.generals.length === 2 && S10.ach.cycle2 === 1);
      // 每日试炼：免费求贤
      var dNow = T0 + 900000;
      chk('v5.10 每日免费求贤：当天可用 1 次、再点被拒、次日重置', canDailyFree(S10, dNow).ok === true && dailyFreePull(S10, dNow).ok === true && dailyFreePull(S10, dNow).ok === false && canDailyFree(S10, dNow + 86400000).ok === true);
      // 天公营（Boss）
      var bs10 = bossSquads(), bs30 = banditSquads(BANDIT_LV_MAX);
      chk('v5.10 黄巾天公营：与 30 级黄巾同队数、每队兵力 ×1.6、守将三维更高', bs10.length === bs30.length && bs10[0].count === Math.round(bs30[0].count * 1.6) && bs10[0].gen.wu === Math.round(banditGenStat(BANDIT_LV_MAX) * 1.25) && bossTotal() > banditTotal(BANDIT_LV_MAX));
      chk('v5.10 天公营可出征（canExpedition boss）', (function(){ S10.troops['民兵'] = 900; var g = S10.generals[0]; return canExpedition(S10, 'boss', '0', [{gid: g.id, unit: '民兵', count: 100}]).ok === true; })());
      // 装备词条
      var e1 = rollEquip(S10, 1, 1, 'weapon', 1), e4 = rollEquip(S10, 4, 4, 'weapon', 1), e6 = rollEquip(S10, 6, 6, 'weapon', 1);
      chk('v5.10 装备词条：白装无词条、紫装 1 条、红装 2 条（不重复）', e1.affixes.length === 0 && e4.affixes.length === 1 && e6.affixes.length === 2 && e6.affixes[0] !== e6.affixes[1]);
      var atk0 = engineTech(S10).atk, def0 = engineTech(S10).def, hp0 = engineTech(S10).hp;
      equipItem(S10, S10.generals[0].id, e4.id);
      var tch = engineTech(S10);
      chk('v5.10 装备词条：穿戴后 engineTech 吃词条（+0.02 对应项），卸下后恢复', (tch.atk > atk0 || tch.def > def0 || tch.hp > hp0) && Math.abs(((tch.atk - atk0) + (tch.def - def0) + (tch.hp - hp0)) - 0.02) < 1e-9);
      unequipItem(S10, e4.id);
      chk('v5.10 卸下带词条装备 → 词条加成消失', Math.abs(engineTech(S10).atk - atk0) < 1e-9 && Math.abs(engineTech(S10).def - def0) < 1e-9 && Math.abs(engineTech(S10).hp - hp0) < 1e-9);
    })();

    // ================= v5.12 自检：名将扩容 / 宝石 / 套装 / 阵法 / 攻城器械 / 图鉴 =================
    (function(){
      chk('v5.12 名将扩容：92 → 140 员（蜀/魏/吴/燕/赵/齐 各 20、汉 12、黄巾 8）', FAMOUS_ORDER.length === 140 && PLAYABLE_NATIONS.every(function(n){ return FAMOUS_RAW[n].length === (n === '汉' ? 12 : 20); }) && FAMOUS_RAW['黄巾'].length === 8 && FAMOUS_ORDER.every(function(n, i){ return FAMOUS_ORDER.indexOf(n) === i; }));
      var Sg = newGame(T0 + 900000, {name:'v512', nation:'蜀汉'});
      var w1 = rollEquip(Sg, 2, 2, 'weapon', 1), a4 = rollEquip(Sg, 4, 4, 'armor', 1), m6 = rollEquip(Sg, 6, 6, 'mount', 1);
      chk('v5.12 宝石孔随品质：绿1 / 紫2 / 红3，白装 0 孔', gemSlotsOf(w1) === 1 && gemSlotsOf(a4) === 2 && gemSlotsOf(m6) === 3 && GEM_SLOTS[1] === 0 && gemSlotsOf({q:1}) === 0);
      addGem(Sg, 'atk', 3, 1); addGem(Sg, 'def', 1, 3);
      chk('v5.12 宝石背包：addGem 计数正确、gemList 列出 2 种', gemCount(Sg, 'atk3') === 1 && gemCount(Sg, 'def1') === 3 && gemList(Sg).length === 2);
      var rc1 = combineGem(Sg, 'def1');
      chk('v5.12 3 颗同级同种合成高一级（def1 ×3 → def2 ×1）', rc1.ok === true && gemCount(Sg, 'def1') === 0 && gemCount(Sg, 'def2') === 1 && canCombineGem(Sg, 'def2').ok === false);
      var atkBefore = engineTech(Sg).atk;
      var sc1 = socketGem(Sg, w1.id, 'atk3');
      chk('v5.12 镶嵌：绿装 1 孔镶上破军石 Lv3 → 背包 −1、装备记载（未穿戴不加成）', sc1.ok === true && w1.gems.length === 1 && gemCount(Sg, 'atk3') === 0 && equipGemBonus(Sg).atk === 0 && Math.abs(engineTech(Sg).atk - atkBefore) < 1e-9);
      equipItem(Sg, Sg.generals[0].id, w1.id);
      chk('v5.12 宝石穿戴后才生效（未穿戴时 engineTech 不吃）', Math.abs(engineTech(Sg).atk - (atkBefore + 0.03)) < 1e-9);
      chk('v5.12 已满孔不能再镶、卸下宝石回到背包', socketGem(Sg, w1.id, 'def2').ok === false && unsocketGem(Sg, w1.id, 0).ok === true && w1.gems.length === 0 && gemCount(Sg, 'atk3') === 1);
      unequipItem(Sg, w1.id);
      // 套装：三部位同品质（紫）→ 全军 攻/防/血 各 +3%
      var w4 = rollEquip(Sg, 4, 4, 'weapon', 1), a4b = rollEquip(Sg, 4, 4, 'armor', 1), m4 = rollEquip(Sg, 4, 4, 'mount', 1);
      var gS = Sg.generals[0];
      equipItem(Sg, gS.id, w4.id); equipItem(Sg, gS.id, a4b.id); equipItem(Sg, gS.id, m4.id);
      chk('v5.12 套装：紫装三件套 → 全军 攻/防/血 各 +4%（+1%×品质）、套装计数 1', equipSetOf(Sg, gS) === 4 && equipSetBonus(Sg).n === 1 && Math.abs(equipSetBonus(Sg).atk - 0.04) < 1e-9);
      // 阵法
      Sg.res.copper = 1e9; Sg.items.stone_enh = 50;
      var armBefore = engineTech(Sg).arm['步'];
      var rt1 = raiseTactic(Sg, 'inf');
      chk('v5.12 阵法：步兵阵 Lv1 → 本系 攻/防/血 +2%（进 engineTech.arm）', rt1.ok === true && tacticOf(Sg, 'inf') === 1 && Math.abs(engineTech(Sg).arm['步'] - (armBefore + 0.02)) < 1e-9);
      Sg.res.copper = 0;
      chk('v5.12 阵法受铜钱/强化石限制', canRaiseTactic(Sg, 'inf').ok === false);
      Sg.res.copper = 1e9; Sg.items.stone_enh = 0;
      chk('v5.12 阵法缺强化石也拒绝', canRaiseTactic(Sg, 'inf').ok === false);
      // 攻城器械
      Sg.items.stone_enh = 50;
      var su = upSiege(Sg), wallTest = 1000;
      chk('v5.12 攻城器械：投石车 Lv1 → 削墙 5%（1000 → 50 削）', su.ok === true && siegeLvOf(Sg) === 1 && siegeWallCut(Sg, wallTest) === 50);
      Sg.siegeLv = SIEGE_MAX;
      chk('v5.12 攻城器械上限 10 级（削墙封顶一半、守军 −20%）', canUpSiege(Sg).ok === false && siegeWallCut(Sg, 1000) === 500);
      // 图鉴
      Sg.famousTaken = {}; for(var fi = 0; fi < 12; fi++) Sg.famousTaken['f' + fi] = 1;
      chk('v5.12 图鉴：名将 12 员 → 全军 攻/防/血 +1%（每 10 名 +1%，封顶 +10%）', codexFamousN(Sg) === 12 && Math.abs(codexBonus(Sg) - 0.01) < 1e-9 && codexEquipN(Sg) >= 1);
      Sg.famousTaken = {}; for(var fj = 0; fj < 130; fj++) Sg.famousTaken['g' + fj] = 1;
      chk('v5.12 图鉴加成封顶 +10%', Math.abs(codexBonus(Sg) - 0.10) < 1e-9);
    })();

    // ================= v5.13 自检：城池扩容 / 国策 / 城主征收 =================
    (function(){
      chk('v5.13 城池扩容：每国 60 城（共 440）', PLAYABLE_NATIONS.every(function(n){ return citiesOfNation(n).length === 60; }) && CITIES.length === 440);
      var Sn = newGame(T0 + 910000, {name:'v513', nation:'魏'});
      var cidN = cityIdOf('魏', 3), baseTax = CITY_TAX['州城'];
      var tx0 = taxInfo(Sn, cidN, T0 + 910000);
      chk('v5.28 城主征收：新占城池可立即征收，未设城主 ×0.5（州城 ' + baseTax.copper + ' 铜 → 一半）', tx0.ready === true && tx0.copper === Math.round(baseTax.copper * 0.5) && tx0.food === Math.round(baseTax.food * 0.5));
      var rc0 = collectTax(Sn, cidN, T0 + 910001);
      chk('v5.13 征收后进入 30 分钟冷却', rc0.ok === true && rc0.copper === Math.round(baseTax.copper * 0.5) && collectTax(Sn, cidN, T0 + 910002).ok === false && taxInfo(Sn, cidN, T0 + 910002).ready === false);
      var gn = Sn.generals[0];
      var ap = appointGov(Sn, cidN, gn.id);
      var tx1 = taxInfo(Sn, cidN, T0 + 910000 + TAX_CD + 1);
      chk('v5.13/5.20 委任城主：征收 ×(1+成长/100)、冷却后可再征', ap.ok === true && govOf(Sn, cidN) && Math.abs(tx1.mult - (1 + gn.growth / 100)) < 1e-9 && tx1.ready === true && tx1.copper > 800);
      var rc1 = collectTax(Sn, cidN, T0 + 910000 + TAX_CD + 2);
      chk('v5.13 有城主征收全额到账', rc1.ok === true && rc1.copper === tx1.copper && rc1.food === tx1.food);
      var other = cityIdOf('魏', 4);
      chk('v5.13 一名武将只能任一城城主', canAppointGov(Sn, other, gn.id).ok === false && canAppointGov(Sn, cityIdOf('吴', 1), gn.id).ok === false);
      Sn.natPts = 2;
      chk('v5.13 国策：军功爵制 Lv1（全军攻 +2%）、点数 −1', upNat(Sn, 'atk').ok === true && natOf(Sn, 'atk') === 1 && natPtsOf(Sn) === 1);
      var atkNat = engineTech(Sn).atk;
      chk('v5.13 国策攻入 engineTech（Lv1 = +0.02）', Math.abs(atkNat - 0.02) < 1e-9);
      Sn.natPts = 0;
      chk('v5.13 无国运点不能点国策', canUpNat(Sn, 'def').ok === false);
      Sn.nat = {atk:0,def:0,hp:0,tax:10,gold:10,rec:0}; Sn.natPts = 30;
      var spo = applySpoils(Sn, {copper: 1000, food: 1000, gold: 100, rep: 10, score: 1});
      chk('v5.13 国策轻徭/贡金：战利品铜粮 ×1.5、黄金 ×1.5', spo.indexOf('轻徭') >= 0 || spo.indexOf('×1.5') >= 0);
      Sn.nat.rec = 10;
      chk('v5.13 国策屯田兵役：征兵 100（原 10 秒）→ 7 秒', recruitSecsOf(Sn, 100) === 7);
    })();

    // ================= v5.14 自检：称号 / 商城调整 =================
    (function(){
      var St = newGame(T0 + 920000, {name:'v514', nation:'魏'});
      chk('v5.14 初始无称号', titleList(St).filter(function(x){ return x.done; }).length === 0 && titleBonus(St).atk === 0);
      ['关羽','张飞','赵云','马超','黄忠'].forEach(function(n){ St.famousTaken[n] = 1; });
      var goldB4 = St.gold, g1 = checkTitles(St);
      chk('v5.14 五虎上将：集齐五虎 → 获得称号、攻/防/血 +5%、奖 100 黄金', g1.length === 1 && g1[0].id === 'wuhu' && St.titles.wuhu === 1 && Math.abs(titleBonus(St).atk - 0.05) < 1e-9 && Math.abs(engineTech(St).atk - 0.05) < 1e-9 && St.gold === goldB4 + 100);
      chk('v5.14 称号不重复发放', checkTitles(St).length === 0 && St.gold === goldB4 + 100);
      ARM_ORDER.forEach(function(a){ St.barrackEnh[a] = BARRACK_ENH_MAX; });
      chk('v5.14 天工：四营强化满阶 → 获得称号', checkTitles(St).some(function(x){ return x.id === 'tiangong'; }) && St.titles.tiangong === 1);
      ARM_ORDER.forEach(function(a){ St.tactic[a] = TACTIC_MAX; });
      chk('v5.14 兵圣：四阵法满级 → 获得称号', checkTitles(St).some(function(x){ return x.id === 'bingsheng'; }) && St.titles.bingsheng === 1);
      chk('v5.14 商城：在售 13 件（宝石袋 / 国运令 上架、经验书与加属性道具下架）', shopOrder().length === 14 && shopOrder().indexOf('gem_bag') >= 0 && shopOrder().indexOf('guoyun') >= 0 && shopOrder().indexOf('jingyan') < 0 && !!ITEMS.jingyan);
      St.items.gem_bag = 1; var og = useItem(St, 'gem_bag');
      chk('v5.14 宝石袋：开出宝石进背包', og.ok === true && gemList(St).length >= 1);
      St.items.guoyun = 1; var gyBefore = natPtsOf(St), og2 = useItem(St, 'guoyun');
      chk('v5.14 国运令：国运点 +2', og2.ok === true && natPtsOf(St) === gyBefore + 2);
    })();

    // ================= v5.15 自检：每日委托 / 离线收益 / 周目加成 =================
    (function(){
      var Sq = newGame(T0 + 930000, {name:'v515', nation:'魏'});
      var q1 = dailyQuests(Sq, T0 + 930000);
      chk('v5.15 每日委托：每天 3 条、互不重复', q1.list.length === 3 && q1.list.map(function(x){ return x.id; }).sort().join() === q1.list.map(function(x){ return x.id; }).sort().filter(function(v, i, a){ return a.indexOf(v) === i; }).join());
      var sameDay = dailyQuests(Sq, T0 + 930000 + 3600000);
      chk('v5.15 同一天委托不变', sameDay.list[0].id === q1.list[0].id && sameDay.list[2].id === q1.list[2].id);
      var qid = q1.list[0].id, need = q1.list[0].need;
      chk('v5.15 未完成不能领', canClaimQuest(Sq, 0, T0 + 930000).ok === false && claimQuest(Sq, 0, T0 + 930000).ok === false);
      bumpQuest(Sq, qid, need, T0 + 930000);
      var g0 = Sq.gold, c0 = Sq.res.copper, f0 = Sq.res.food;
      var cq = claimQuest(Sq, 0, T0 + 930000);
      chk('v5.15 完成后可领奖（金 + 铜 + 粮）且不能重复领', cq.ok === true && Sq.gold === g0 + cq.gold && Sq.res.copper === c0 + cq.copper && Sq.res.food === f0 + cq.food && claimQuest(Sq, 0, T0 + 930000).ok === false && dailyQuests(Sq, T0 + 930000).list[0].claimed === 1);
      var qNext = dailyQuests(Sq, T0 + 930000 + 36 * 3600 * 1000);
      chk('v5.15 隔天委托重随（进度清零）', qNext.day !== q1.day && qNext.list.every(function(x){ return x.cur === 0 && !x.claimed; }));
      var So = newGame(T0 + 940000, {name:'v515b', nation:'魏'});
      So.lastSeenAt = T0 + 940000; var o1 = applyOffline(So, T0 + 940000 + 6 * 60000);
      chk('v5.15 离线收益：6 分钟 → 铜粮到账（10+城数×2）/分', o1.ok === true && o1.mins === 6 && o1.copper > 0 && o1.food === o1.copper);
      So.lastSeenAt = T0 + 940000; var o2 = applyOffline(So, T0 + 940000 + 60000);
      chk('v5.15 离线不足 5 分钟不结算', o2.ok === false);
      So.lastSeenAt = T0 + 940000; var o3 = applyOffline(So, T0 + 940000 + 24 * 3600 * 1000);
      chk('v5.15 离线收益封顶 8 小时（480 分钟）', o3.ok === true && o3.mins === 480);
      chk('v5.15/5.17 周目加成：第 1 周目 0、第 3 周目 +10%、无限叠加（20 周目 +95%）', cycleBonus({cycle:1}) === 0 && Math.abs(cycleBonus({cycle:3}) - 0.10) < 1e-9 && Math.abs(cycleBonus({cycle:20}) - 0.95) < 1e-9);
    })();

    // ================= v5.16 自检：每日大赏 / 名将令 =================
    (function(){
      var Sb = newGame(T0 + 950000, {name:'v516', nation:'魏'});
      var qb = dailyQuests(Sb, T0 + 950000);
      qb.list[0].cur = qb.list[0].need; qb.list[0].done = 1; qb.list[0].claimed = 1;
      chk('v5.16 每日大赏：未领完全部委托时拒绝', canClaimBigQuest(Sb, T0 + 950000).ok === false);
      qb.list.forEach(function(x){ x.cur = x.need; x.done = 1; x.claimed = 1; });
      var gBefore = Sb.gold, cb = claimBigQuest(Sb, T0 + 950000);
      chk('v5.16 每日大赏：领到 名将令 ×1 + 黄金 200，连签 1 天', cb.ok === true && cb.streak === 1 && Sb.items.mingjiang === 1 && Sb.gold === gBefore + 200 && canClaimBigQuest(Sb, T0 + 950000).ok === false);
      var gN0 = Sb.generals.length, um = useMingjiang(Sb);
      chk('v5.16 名将令：招揽一名未归降名将、名将令 −1', um.ok === true && Sb.generals.length === gN0 + 1 && Sb.items.mingjiang === 0 && Sb.famousTaken[um.name] === 1 && famousOwned(Sb, um.name));
      chk('v5.16 没有名将令时不可用', canUseMingjiang(Sb).ok === false && useMingjiang(Sb).ok === false);
      Sb.items.mingjiang = 1; Sb.generals = Sb.generals.slice(0, 2);
      chk('v5.21 武将名额解锁后名将令不再受名额限制', genCap(Sb) === Infinity && canUseMingjiang(Sb).ok === true);
    })();

    // ================= v5.17 自检：七国之乱（无限本）/ 周目无限叠加 / 商城下架属性道具 =================
    (function(){
      chk('v5.35 七国之乱波次：兵力 ×1.3^波、每 3 波升一档兵种', endlessWaveSquads(1)[0].count === 200 && endlessWaveSquads(2)[0].count === 260 && endlessWaveSquads(4)[0].unit !== endlessWaveSquads(1)[0].unit);
      var Sz = newGame(T0 + 970000, {name:'v517', nation:'魏'});
      Sz.troops['民兵'] = 5000;
      var gz = Sz.generals[0];
      var az = armyAdd(Sz, T0 + 970000, '无限队');
      armyAddGen(Sz, az.id, gz.id); armySetUnit(Sz, az.id, 0, '民兵');
      var rz = runEndless(Sz, az.id, T0 + 970000);
      chk('v5.17 七国之乱：至少守 1 波、记录最佳波数、有战利品与经验', rz.ok === true && rz.waves >= 1 && Sz.endlessBest === rz.waves && Sz.endlessRuns === 1 && Sz.res.copper > 0 && Sz.res.food > 0 && rz.exp > 0 && rz.killed > 0);
      chk('v5.17 七国之乱：出战的兵会真死（战后兵池 < 5000）', (Sz.troops['民兵'] || 0) < 5000);
      chk('v5.17 商城下架加属性道具（演武令/强兵令/将印/经验书），在售 13 件', shopOrder().length === 14 && ['yanwu','qiangbing','jiangyin','jingyan'].every(function(k){ return shopOrder().indexOf(k) < 0; }) && !!ITEMS.yanwu);
      chk('v5.17 周目加成无限叠加（第 11 周目 +50%、第 21 周目 +100%）', Math.abs(cycleBonus({cycle:11}) - 0.50) < 1e-9 && Math.abs(cycleBonus({cycle:21}) - 1.00) < 1e-9);
    })();

    // ================= v5.19 自检：黄巾全物品加权掉落 =================
    (function(){
      chk('v5.19 黄巾掉落次数：Lv1 1 次、Lv30 5 次、携宝营地 +2 次', banditDropRolls(1, false) === 1 && banditDropRolls(30, false) === 5 && banditDropRolls(1, true) === 3);
      var Sd = newGame(T0 + 980000, {name:'v519', nation:'魏'});
      var got = {};
      for(var i = 0; i < 600; i++){ var txt = banditLootDrop(Sd, 1 + (i % 30), i % 4 === 0); if(txt.indexOf('装备') >= 0) got.eq = 1; if(txt.indexOf('宝石') >= 0) got.gem = 1; if(txt.indexOf('道具') >= 0) got.item = 1; if(txt.indexOf('铜 +') >= 0) got.copper = 1; if(txt.indexOf('黄金 +') >= 0) got.gold = 1; }
      chk('v5.19 600 次掉落样本：装备 / 宝石 / 道具 / 铜 / 黄金 五类都会出', !!got.eq && !!got.gem && !!got.item && !!got.copper && !!got.gold);
      var anyItem = false, anyEquip = Sd.equips.length > 0, anyGem = false;
      Object.keys(Sd.items).forEach(function(k){ if(Sd.items[k] > 0) anyItem = true; });
      Object.keys(Sd.gems).forEach(function(k){ if(Sd.gems[k] > 0) anyGem = true; });
      chk('v5.19 掉落真实入账（装备 / 宝石 / 物品栏）', anyEquip && anyGem && anyItem);
      chk('v5.19 掉落池覆盖全部商城道具（v5.21 去掉已作废的将印）', ['xianling','gaoxian','huangbang','pojun','bingshu','jingyan','xisui','yanwu','qiangbing','chest_bronze','chest_silver','chest_gold','gem_bag','guoyun','mingjiang','stone_enh','stone_amp'].every(function(k){ return BANDIT_DROP_ITEMS.some(function(x){ return x.k === k; }); }));
    })();

    // ================= v5.20 自检：一键征收 / 城主 / 一键分解与合成 =================
    (function(){
      var Sv = newGame(T0 + 990000, {name:'v520', nation:'魏'});
      var cidV = cityIdOf('魏', 3), gv = Sv.generals[0];
      var inArmy = armyAdd(Sv, T0 + 990000, '测试队'); armyAddGen(Sv, inArmy.id, gv.id);
      appointGov(Sv, cidV, gv.id);
      chk('v5.20 委任城主：从编队里摘出（不再参战）', armyById(Sv, inArmy.id).squads.length === 0 && govCityOf(Sv, gv.id) === cidV);
      var tv = taxYield(Sv, cidV);
      chk('v5.20 城池征收加成按成长算（成长 ' + gv.growth + ' → ×' + (1 + gv.growth / 100).toFixed(2) + '）', Math.abs(tv.mult - (1 + gv.growth / 100)) < 1e-9);
      var allr = collectTaxAll(Sv, T0 + 990000);
      chk('v5.20 一键征收：一次收完所有可征城池（60 城）', allr.ok === true && allr.n === 60 && allr.copper > 0 && allr.food > 0 && collectTaxAll(Sv, T0 + 990001).ok === false);
      for(var i = 0; i < 5; i++) rollEquip(Sv, 1, 1, 'weapon', 1);
      var eqN0 = Sv.equips.length, st0 = Sv.items.stone_enh || 0;
      var da = deconstructAll(Sv, 1);
      chk('v5.20 一键分解：未穿戴白装全部拆成强化石（' + da.n + ' 件）', da.ok === true && da.n === eqN0 && Sv.equips.length === 0 && (Sv.items.stone_enh || 0) === st0 + eqN0);
      chk('v5.20 一键分解：没有可拆的装备时给出原因', deconstructAll(Sv, 1).ok === false);
      for(var j = 0; j < 3; j++) rollEquip(Sv, 1, 1, 'armor', 1);
      var ca2 = combineAll(Sv);
      chk('v5.20 一键合成：3 件白甲 → 1 件绿甲', ca2.ok === true && ca2.n === 1 && Sv.equips.some(function(e){ return e.q === 2 && e.slot === 'armor'; }));
    })();

    // ================= v5.22 自检：城池养成（城建升级提高基础税率） =================
    (function(){
      var Sc2 = newGame(T0 + 1000000, {name:'v522', nation:'魏'});
      var cidD = cityIdOf('魏', 3), gd = Sc2.generals[0];
      Sc2.res.copper = 1e7; Sc2.res.food = 1e7;
      var t0d = taxYield(Sc2, cidD);
      var dc1 = devCity(Sc2, cidD);
      var t1d = taxYield(Sc2, cidD);
      chk('v5.22 城建升级：Lv1 → 基础税率 +10%（征收基数 ×1.10）', dc1.ok === true && cityDevOf(Sc2, cidD) === 1 && Math.abs(t1d.copper / t0d.copper - 1.10) < 0.02);
      chk('v5.22 城建费用逐级 ×1.5', cityDevCost(Sc2, cidD).copper === Math.round(CITY_DEV_COST['州城'].copper * 1.5));
      appointGov(Sc2, cidD, gd.id);
      var t2d = taxYield(Sc2, cidD);
      chk('v5.22 城主成长 × 城建税率叠加', Math.abs(t2d.mult - (1 + gd.growth / 100) * 1.10) < 1e-9);
      Sc2.cityState[cidD].dev = CITY_DEV_MAX;
      chk('v5.22 城建上限 30 级', canDevCity(Sc2, cidD).ok === false && canDevCity(Sc2, cidD).reason.indexOf('已满') >= 0);
      chk('v5.22 只能经营己方城池', canDevCity(Sc2, cityIdOf('吴', 1)).ok === false);
    })();

    // ================= v5.24 自检：卡出征修复 =================
    (function(){
      var Sr = newGame(T0 + 1010000, {name:'v524', nation:'魏'});
      var gr = Sr.generals[0]; gr.state = 'march';
      chk('v5.24 识别卡在出征中的武将', stuckMarchCount(Sr) === 1);
      var rp = repairMarch(Sr);
      chk('v5.24 修复：不在任何部队里的「出征中」武将回到空闲', rp.ok === true && rp.n === 1 && gr.state === 'idle' && stuckMarchCount(Sr) === 0);
      var ga2 = Sr.generals[1]; ga2.state = 'march';
      Sr.expeditions = [{id:'x1', kind:'bandit', targetId:0, squads:[{gid: ga2.id, unit:'民兵', count:10}], arriveAt: T0 + 1020000}];
      chk('v5.24 真在出征的武将不被误放', stuckMarchCount(Sr) === 0 && repairMarch(Sr).ok === false && ga2.state === 'march');
    })();

    // ================= v5.30 自检：征收 / 资源点随最高黄巾等级成长 =================
    (function(){
      var Sl = newGame(T0 + 1020000, {name:'v530', nation:'魏'});
      chk('v5.31 lootScale = 最高黄巾等级：未剿 ×1、Lv10 ×10、Lv30 ×30', lootScale(Sl) === 1 && lootScale({banditBest:10}) === 10 && lootScale({banditBest:30}) === 30);
      var cidL = cityIdOf('魏', 3);
      var tA = taxYield(Sl, cidL).copper;
      Sl.banditBest = 30;
      var tB = taxYield(Sl, cidL).copper;
      chk('v5.31 征收随最高黄巾等级放大（Lv1 → Lv30 约 ×30）', Math.abs(tB / tA - 30) < 0.1);
      var pr = Sl.resources[0]; pr.type = 'copper'; pr.lv = 1; pr.owner = '我'; pr.scale = lootScale(Sl); pr.remain = Math.round(resYield('copper', 1) * pr.scale); pr.expireAt = (Sl.lastTick || 0) + RES_HOLD_MS;
      chk('v5.31 资源点按占领时的系数算收益（Lv30 → 每秒 12000×30/3600）', Math.abs(resPerSec(pr) - 12000 * 30 / 3600) < 1e-6);
    })();
    return errs;
  }

  window.GameEngine = {
    VERSION: '5.39', SAVE_KEY: SAVE_KEY, SLOTS: SLOTS, DUR: DUR, TAVERN_CAP: TAVERN_CAP,
    GEN_LV_MAX: GEN_LV_MAX, BT_MAX: BT_MAX, BINGSHU_MAX: BINGSHU_MAX, REBIRTH_MAX: REBIRTH_MAX, BUFF_MAX: BUFF_MAX,
    TECH_MAX: TECH_MAX, BARRACK_ENH_MAX: BARRACK_ENH_MAX, EQUIP_ENH_MAX: EQUIP_ENH_MAX, EQUIP_LV_MAX: EQUIP_LV_MAX, BANDIT_LV_MAX: BANDIT_LV_MAX,
    BIG_UNITS: BIG_UNITS, BANDIT_GEN_BASE: BANDIT_GEN_BASE, BANDIT_GEN_GROW: BANDIT_GEN_GROW, BANDIT_COUNT_CAP: BANDIT_COUNT_CAP, EXP_PER_LV2: EXP_PER_LV2,
    expCum: expCum, lvOfExp: lvOfExp, expGainOf: expGainOf, banditGenStat: banditGenStat,
    ARM_ORDER: ARM_ORDER, ARM_UNIT_TYPE: ARM_UNIT_TYPE, ARM_NAME: ARM_NAME,
    BARRACK_ENH_STEP: BARRACK_ENH_STEP, BARRACK_ENH_BASE: BARRACK_ENH_BASE, BARRACK_ENH_GROW: BARRACK_ENH_GROW,
    REBIRTH_BASE: REBIRTH_BASE, REBIRTH_GROW: REBIRTH_GROW, POP_BUFF_KEYS: POP_BUFF_KEYS,
    UNITS: UNITS, UNIT_ORDER: UNIT_ORDER, BUILDINGS: BUILDINGS, BUILD_ORDER: BUILD_ORDER,
    TECHS: TECHS, TECH_ORDER: TECH_ORDER, ITEMS: ITEMS, ITEM_ORDER: ITEM_ORDER, LOOT_POOL: LOOT_POOL,
    UNIT_TYPE_BUILDING: UNIT_TYPE_BUILDING, TIER_REQ: TIER_REQ,
    PLAYABLE_NATIONS: PLAYABLE_NATIONS, NATIONS: NATIONS, CITY_KINDS: CITY_KINDS, CITIES: CITIES, CITY_MAP: CITY_MAP,
    citiesOfNation: citiesOfNation, cityIdOf: cityIdOf, isMine: isMine,
    FAMOUS: FAMOUS, FAMOUS_ORDER: FAMOUS_ORDER, FAMOUS_HOST: FAMOUS_HOST, mkFamous: mkFamous, claimFamous: claimFamous, canClaimFamous: canClaimFamous, famousNameTaken: famousNameTaken,
    BANDIT_ROWS: BANDIT_ROWS, BANDIT_PAGE: BANDIT_PAGE, BANDIT_LV_MIN: BANDIT_LV_MIN,
    BANDIT_BASE: BANDIT_BASE, BANDIT_GROW: BANDIT_GROW, BANDIT_TIER_UNITS: BANDIT_TIER_UNITS,
    banditBand: banditBand, banditUnitTier: banditUnitTier, banditSquadCount: banditSquadCount, banditSquadN: banditSquadN, banditTotal: banditTotal,
    bossSquads: bossSquads, bossTotal: bossTotal,
    RES_TYPES: RES_TYPES, RES_ORDER: RES_ORDER, RES_N: RES_N, RES_LEVEL_MAX: RES_LEVEL_MAX, RES_HOLD_MS: RES_HOLD_MS,
    resYield: resYield, resPointRates: resPointRates, rerollResource: rerollResource, expireResource: expireResource,
    LOOT_STD: LOOT_STD, forceScore: forceScore, spoilsOf: spoilsOf, applySpoils: applySpoils,
    newGame: newGame, tick: tick, rates: rates, fmt: fmt, fmtRate: fmtRate,
    rulerLevel: rulerLevel, fiefOf: fiefOf, curFief: curFief, schoolLevel: schoolLevel,
    bestBarrack: bestBarrack, barrackSummary: barrackSummary, troopTotal: troopTotal,
    barrackEnhOf: barrackEnhOf, barrackEnhCost: barrackEnhCost, barrackEnhBonus: barrackEnhBonus, canBarrackEnh: canBarrackEnh, barrackEnh: barrackEnh,
    rebirthCost: rebirthCost, canRebirth: canRebirth, rebirth: rebirth, rebirthMultText: rebirthMultText, genMult: genMult, recalcGen: recalcGen,
    capitalCities: capitalCities, victoryProgress: victoryProgress, checkEmperor: checkEmperor, canNewCycle: canNewCycle, startNewCycle: startNewCycle,
    ACHIEVEMENTS: ACHIEVEMENTS, checkAchievements: checkAchievements, achList: achList,
    dayKey: dayKey, dailyOf: dailyOf, canDailyFree: canDailyFree, dailyFreePull: dailyFreePull,
    squadOfGen: squadOfGen, squadTakeOf: squadTakeOf, armyTake: armyTake,
    buildCost: buildCost, techCost: techCost, unitCost: unitCost, demolishRefund: demolishRefund,
    canBuild: canBuild, canUpgrade: canUpgrade, canDemolish: canDemolish, startBuild: startBuild, startUpgrade: startUpgrade, startDemolish: startDemolish,
    canRecruit: canRecruit, startRecruit: startRecruit, cancelRecruit: cancelRecruit,
    canResearch: canResearch, startResearch: startResearch, treatWounded: treatWounded,
    mkGeneral: mkGeneral, genById: genById, genCap: genCap, genCapacity: genCapacity, genExpNeed: genExpNeed, genTagText: genTagText,
    genInFormation: genInFormation, genPower: genPower, addGenExp: addGenExp, rollGeneral: rollGeneral, rollTavern: rollTavern,
    refreshTavern: refreshTavern, canRecruitGen: canRecruitGen, recruitGen: recruitGen,
    canBreakthrough: canBreakthrough, breakthrough: breakthrough,
    canBuy: canBuy, buyItem: buyItem, useItem: useItem,
    banditAt: banditAt, banditLabel: banditLabel, genBanditPage: genBanditPage, banditSetLv: banditSetLv, banditLvStep: banditLvStep, respawnBandit: respawnBandit, banditSquads: banditSquads,
    resourceById: resourceById, resPerSec: resPerSec, resPerSec0: resPerSec0, resourceGarrison: resourceGarrison, genResources: genResources,
    cityGarrison: cityGarrison,
    canOpenFief: canOpenFief, openFief: openFief, targetCity: targetCity,
    unitMoveSpeed: unitMoveSpeed, formationSpeed: formationSpeed, expeditionSeconds: expeditionSeconds,
    canExpedition: canExpedition, startExpedition: startExpedition, prepBattle: prepBattle, settleBattle: settleBattle,
    resolveExpedition: resolveExpedition, runQueuedBattles: runQueuedBattles,
    dismissGen: dismissGen, canDismissGen: canDismissGen, dismissTroops: dismissTroops, canDismissTroops: canDismissTroops,
    captiveById: captiveById, captiveRate: captiveRate, captiveCost: captiveCost, canPersuade: canPersuade, persuadeCaptive: persuadeCaptive, releaseCaptive: releaseCaptive, captureFamous: captureFamous, captureEnemy: captureEnemy, CAPTIVE_TAME_STEP: CAPTIVE_TAME_STEP,
    EQUIP_SLOTS: EQUIP_SLOTS, EQUIP_SLOT_NAME: EQUIP_SLOT_NAME, EQUIP_Q: EQUIP_Q, EQUIP_NAMES: EQUIP_NAMES, EQUIP_BASE: EQUIP_BASE, EQUIP_ATTR: EQUIP_ATTR, AMP_MAX: AMP_MAX, AMP_STEP: AMP_STEP,
    equipById: equipById, equipStats: equipStats, equipLabel: equipLabel, equipAttrName: equipAttrName, rollEquip: rollEquip, rollEquipQ: rollEquipQ, dropEquipByLv: dropEquipByLv, dropEquip: dropEquip, dropItem: dropItem, equipBonus: equipBonus, genWu: genWu, genZhi: genZhi, genTong: genTong, genExtras: genExtras,
    deconstructValue: deconstructValue, canDeconstruct: canDeconstruct, deconstructEquip: deconstructEquip,
    combineCandidates: combineCandidates, canCombineEquip: canCombineEquip, combineEquip: combineEquip,
    EQUIP_AFFIX: EQUIP_AFFIX, affixOf: affixOf, equipAffixText: equipAffixText, equipAffixBonus: equipAffixBonus,
    GEMS: GEMS, GEM_MAX: GEM_MAX, GEM_STEP: GEM_STEP, GEM_COMBINE_N: GEM_COMBINE_N, GEM_SLOTS: GEM_SLOTS,
    gemOf: gemOf, gemKey: gemKey, gemParse: gemParse, gemName: gemName, gemStep: gemStep, gemLvFor: gemLvFor,
    addGem: addGem, gemCount: gemCount, gemList: gemList, gemSlotsOf: gemSlotsOf, equipGemText: equipGemText,
    canSocketGem: canSocketGem, socketGem: socketGem, unsocketGem: unsocketGem,
    canCombineGem: canCombineGem, combineGem: combineGem, rollGem: rollGem, equipGemBonus: equipGemBonus,
    equipSetOf: equipSetOf, equipSetBonus: equipSetBonus,
    TACTIC_MAX: TACTIC_MAX, TACTIC_STEP: TACTIC_STEP, tacticOf: tacticOf, tacticCost: tacticCost, canRaiseTactic: canRaiseTactic, raiseTactic: raiseTactic,
    SIEGE_MAX: SIEGE_MAX, SIEGE_WALL_STEP: SIEGE_WALL_STEP, SIEGE_DEF_STEP: SIEGE_DEF_STEP, siegeLvOf: siegeLvOf, siegeCost: siegeCost, siegeWallCut: siegeWallCut, canUpSiege: canUpSiege, upSiege: upSiege,
    codexFamousN: codexFamousN, codexBonus: codexBonus, codexEquipN: codexEquipN,
    BANDIT_DROP_ITEMS: BANDIT_DROP_ITEMS, banditDropRolls: banditDropRolls, banditLootDrop: banditLootDrop,
    ENDLESS_MAX_WAVES: ENDLESS_MAX_WAVES, endlessWaveSquads: endlessWaveSquads, endlessArmyOk: endlessArmyOk, runEndless: runEndless,
    CITY_DEV_MAX: CITY_DEV_MAX, CITY_DEV_STEP: CITY_DEV_STEP, CITY_DEV_COST: CITY_DEV_COST, cityDevOf: cityDevOf, cityDevCost: cityDevCost, canDevCity: canDevCity, devCity: devCity,
    MED_MAX: MED_MAX, EQUIP_ENH_STEP_Q: EQUIP_ENH_STEP_Q, enhStepOf: enhStepOf,
    CITY_LV: CITY_LV, cityGarrisonSquads: cityGarrisonSquads, lootScale: lootScale, CHEAT_LIST: CHEAT_LIST, cheatAdd: cheatAdd,
    pendingMarchIds: pendingMarchIds, stuckMarchCount: stuckMarchCount, repairMarch: repairMarch,
    collectTaxAll: collectTaxAll, deconstructAll: deconstructAll, combineAll: combineAll,
    canClaimBigQuest: canClaimBigQuest, claimBigQuest: claimBigQuest, mingjiangCandidates: mingjiangCandidates, canUseMingjiang: canUseMingjiang, useMingjiang: useMingjiang,
    QUEST_POOL: QUEST_POOL, questDef: questDef, dailyQuests: dailyQuests, bumpQuest: bumpQuest, canClaimQuest: canClaimQuest, claimQuest: claimQuest,
    OFFLINE_CAP: OFFLINE_CAP, applyOffline: applyOffline, cycleBonus: cycleBonus,
    TITLES: TITLES, titleOf: titleOf, checkTitles: checkTitles, titleBonus: titleBonus, titleList: titleList, shopOrder: shopOrder, SHOP_HIDE: SHOP_HIDE,
    NAT_POLICIES: NAT_POLICIES, NAT_MAX: NAT_MAX, natPolicy: natPolicy, natOf: natOf, natPtsOf: natPtsOf, canUpNat: canUpNat, upNat: upNat,
    TAX_CD: TAX_CD, CITY_TAX: CITY_TAX, cityTaxBase: cityTaxBase, govOf: govOf, govCityOf: govCityOf, taxYield: taxYield, taxInfo: taxInfo,
    canAppointGov: canAppointGov, appointGov: appointGov, unappointGov: unappointGov, collectTax: collectTax, recruitSecsOf: recruitSecsOf,
    equipItem: equipItem, unequipItem: unequipItem, canEquipItem: canEquipItem,enhanceEquip: enhanceEquip, canEnhance: canEnhance, amplifyEquip: amplifyEquip, canAmplify: canAmplify,
    enhCost: enhCost, ampCost: ampCost, ampReqEnh: ampReqEnh, openChest: openChest, applyFiefJob: applyFiefJob,
    CHANGE_NATION_GOLD: CHANGE_NATION_GOLD, canChangeNation: canChangeNation, changeNation: changeNation,
    ARMY_MAX: ARMY_MAX, armyById: armyById, armyAdd: armyAdd, armyDelete: armyDelete, armyAddGen: armyAddGen, armyRemoveGen: armyRemoveGen, armySetUnit: armySetUnit, armySetCount: armySetCount, armyRefill: armyRefill, armyPlan: armyPlan, startArmyExpedition: startArmyExpedition, genInAnyArmy: genInAnyArmy,
    battleAfterStep: battleAfterStep, reinforceBattle: reinforceBattle, retreatBattle: retreatBattle,
    engineTech: engineTech, armySummary: armySummary, serialize: serialize, deserialize: deserialize, selfTest: selfTest
  };
})();