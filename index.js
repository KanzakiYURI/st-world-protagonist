/**
 * 世界主角实时档案 (World Protagonist) v1.4.0 - SillyTavern Third-Party Extension
 *
 * 核心功能：
 * 1. 开局自动/一键选定一名除 {{user}} 以外的角色作为「世界主角」，写入当前聊天专属世界书（蓝灯常驻）。
 * 2. 独立选角与命运维度（均支持随机或手动锁定），剧情由「处境 + 性格 + 处事方式」自然生长：
 *    - 身份来源（原住民 / 意外来客·含穿越者）与穿越前所在（含自定义）
 *    - 今世起点 / 阶层定位（高位权贵 / 中层立身 / 微末寒门）
 *    - 主角性别倾向（随机 / 仅女性 / 仅男性）
 *    - 五大网文主角性格（稳健苟道 / 洒脱乐子人 / 冷峻枭雄 / 风流倜傥 / 嚣张纨绔·外狂内缜）
 *    - 与 {{user}} 的命运纠缠度（通用命运论版：随机 / 随缘 / 轻度 / 重度 / 纠缠不清）
 * 3. 高密度写实角色卡模板 + 以「故事内时间流逝」驱动成长与烟火日常。
 * 4. 正文后以 `<protagonist_pov>...</protagonist_pov>` 包裹约 200 字主角当时经历；相遇/同场时直接融入主线正文。
 * 5. 三处独立三态显示控制（直接显示 / 折叠收起 / 完全隐藏无法查看），支持防剧透盲盒玩法且切换即时生效。
 */

(() => {
    'use strict';

    const MODULE_NAME = 'world_protagonist';
    const PROMPT_KEY = 'world_protagonist_rules';
    const ENTRY_COMMENT_PREFIX = '【世界主角档案】';
    const MAX_HISTORY_SNAPSHOTS = 10;

    const DEFAULT_SETTINGS = Object.freeze({
        enabled: true,
        injectRules: true,
        originMode: 'random',           // 'random' | 'native' | 'outsider'
        isekaiOriginMode: 'random',     // 'random' | 'modern' | 'ancient' | 'xianxia' | 'western_fantasy' | 'cyber_scifi' | 'apocalypse' | 'custom'
        isekaiCustomOrigin: '',
        startingTierMode: 'random',     // 'random' | 'high' | 'mid' | 'low'
        genderMode: 'random',           // 'random' | 'female' | 'male'
        personalityMode: 'random',      // 'random' | 'cautious' | 'witty' | 'ruthless' | 'gallant' | 'arrogant_sharp' | 'free'
        entanglementMode: 'random',     // 'random' | 'serendipity' | 'light' | 'heavy' | 'inextricable'
        pacingMode: 'standard',         // 'standard' | 'compact' | 'relaxed'
        includeIntimateFields: true,
        povDisplayMode: 'show',         // 'show' | 'collapse' | 'hide'
        syncDisplayMode: 'collapse',    // 'show' | 'collapse' | 'hide'
        panelDisplayMode: 'show',       // 'show' | 'collapse' | 'hide'
        povWordCount: 200,
        injectDepth: 1,
        syncMode: 'tag',                // 'tag' | 'silent_ai' | 'manual'
        silentUpdateInterval: 1,
        stripSyncBlockAfterSave: false,
        maxChronicleItems: 8,
    });

    const ISEKAI_ORIGIN_DEFS = Object.freeze({
        modern: '现代都市 / 地球（如普通社畜、医学生、工程师、退伍兵、商人等，自带现代常识、科学/管理思维与现代生活习惯）',
        ancient: '古代历史 / 武侠王朝（如江湖客、落魄书生、边军斥候、朝堂谋士等，带着古人狠劲、礼法记忆与武学/权谋底蕴）',
        xianxia: '修仙 / 高武玄幻界（如散修、剑修、丹师、魔道余孽等，自带修行见识、灵觉直觉与弱肉强食的冷峻观）',
        western_fantasy: '西幻 / 魔法与剑世界（如佣兵、法师学徒、圣殿弃徒、炼金术士等，习惯契约精神、魔导逻辑或骑士荣耀）',
        cyber_scifi: '赛博朋克 / 未来星际科幻（如黑客、义体佣兵、公司逃亡者、星舰技师等，具备高危警戒心与科技拆解思维）',
        apocalypse: '末世废土 / 无限流副本（从丧尸废土或残酷规则副本脱身的老油条，极度警惕、擅长求生与拆解致命规则）',
    });

    const STARTING_TIER_DEFS = Object.freeze({
        high: {
            label: '高位权贵·显赫起点',
            rule: '【高位权贵·显赫起点】：今世/穿越后身处权力、名望或资源上层（如朝堂要员、世家嫡系、宗门高层/真传、财阀继承人、要塞执政官等）。起手握有体面头衔与可观筹码，但同时深陷高层倾轧、派系暗算或沉重枷锁，开局即在高烈度棋局之中。',
        },
        mid: {
            label: '中层立身·烟火常人',
            rule: '【中层立身·烟火常人】：今世/穿越后在社会中游拥有体面营生或立足之地（如基层官吏、商行管事、宗门普通弟子、中坚佣兵、都市中产/技术骨干、小族子弟等）。衣食无忧、有一定人脉与见识，但受困于阶层天花板，上行艰难、稍有不慎便跌落。',
        },
        low: {
            label: '微末寒门·孤身求生',
            rule: '【微末寒门·孤身求生】：今世/穿越后出身贫寒、家道中落，或是无亲无故的孤儿、流民、弃徒、底层欠债者/黑户。开局几乎没有靠山与容错率，却也最无包袱、最通底层暗流与生存法则——全凭自己从泥泞里撕出一条路。',
        },
    });

    const PERSONALITY_DEFS = Object.freeze({
        cautious: {
            label: '稳健苟道·谨慎务实型',
            core: '【稳健苟道·谨慎务实型】：极度惜命、克制理智、不爱出风头、凡事必留三手后路与底牌；没有把握绝不轻易涉险，平时爱低调打磨实力、盘点家当、过安稳小日子，一旦被逼到墙角或确认稳赚则出手果断、不留后患。',
            intimate: '欲望底色：外冷内热、闷骚且性欲极旺；绝不因美色落入算计陷阱，但对绝对信任的亲密之人/红颜有着极强的隐秘占有欲与持久贪恋，私下温存与平日克制反差极强。',
        },
        witty: {
            label: '洒脱机智·烟火乐子人型',
            core: '【洒脱机智·烟火乐子人型】：表面松弛油滑、嘴欠爱吐槽、能演戏装傻就绝不硬拼；骨子里心思极细、看人极准且守着自己的底线；爱吃爱逛、爱凑热闹或顺手占小便宜，常在烟火日常里顺藤摸瓜撞见线索，认真起来反差极强。',
            intimate: '欲望底色：本性食色性也、精力充沛且性欲旺盛，平时就爱嘴花花调侃顺手占点便宜，真到亲密相处时热烈黏人、花样多又极会拿捏气氛。',
        },
        ruthless: {
            label: '冷峻果决·枭雄野心型',
            core: '【冷峻果决·枭雄野心型】：目标感极强、情绪极稳、恩怨分明、绝不圣母；对敌人狠、对自己更狠，敢在关键节点押上重注搏大局；日常克制微冷，闲暇多在复盘局势、磨砺技艺或收拢人心，偶尔露出的旧执念极具宿命感。',
            intimate: '欲望底色：表面禁欲冷峻，骨子里野性本能与性欲极强、掌控欲与侵略性十足；越是在权谋博弈与高压之后，越渴望在私密中以滚烫强势的占有彻底释放。',
        },
        gallant: {
            label: '风流多情·倜傥撩人型',
            core: '【风流多情·倜傥撩人型】：眉眼带笑、嘴甜会哄、极懂察言观色与拿捏人心分寸，浑身透着松弛优雅又带点侵略性的魅力；讲究进退有度的撩拨、直球偏爱与真出事时的护短担当；日常爱品酒赏景、给心仪之人挑小玩意，善在情债与修罗场间游刃有余地端水周旋。',
            intimate: '欲望底色：天生多情且性欲旺盛、体力与兴致俱佳，热衷风月情调与步步挑逗，贪恋温香软玉，对各色美人各有偏爱与缠绵手段。',
        },
        arrogant_sharp: {
            label: '嚣张纨绔·外狂内缜型',
            core: '【嚣张纨绔·外狂内缜型】：表面带着混世魔王般的纨绔子弟气焰——目中无人、嚣张跋扈、出手阔绰爱讲排场、谁的面子都不卖；内在实则心思极其缜密、眼毒手稳、极善借“狂傲纨绔”做掩护，看似冲动砸钱掀桌，实则早就把各方底细、退路与利弊算得门清；且骨子里极其护短，嘴上挑剔嫌弃身边人，谁敢动他认定的自己人或红颜一根汗毛，必借题发挥十倍奉还。',
            intimate: '欲望底色：好色风流且性欲极旺、毫不遮掩，见到绝色美人便挪不开眼、明目张胆地撩拨惦记与霸道护食（哪怕身处低谷也改不了一身狂气与猎艳心思），私下占有欲强且极护自家红颜。',
        },
    });

    const ENTANGLEMENT_DEFS = Object.freeze({
        serendipity: {
            label: '随缘·命轨无常',
            rule: '【随缘·命轨无常】：双方之间的因果丝线完全自由、不受预设束缚，命运既不刻意拉近，也不刻意隔开。轨迹的聚散全随世事流转与当下机缘——可能久久相隔、各自走过漫长岁月而不见一面，也可能在某段时光里因缘际会、屡屡相逢，一切皆无定数。',
        },
        light: {
            label: '轻度·尘缘浅交',
            rule: '【轻度·尘缘浅交】：双方始终以各自的命途为主，因果牵引较弱且保持松弛距离。命运只在偶发的节点或大势余波中，让两条轨迹轻轻擦过或短暂停留，留下若隐若现的印记与交集，彼此仍是独立流淌的河，不轻易相互捆绑。',
        },
        heavy: {
            label: '重度·因果相牵',
            rule: '【重度·因果相牵】：两条命途之间存在清晰的宿命引力。无论各自走向何方，因果线总会在关键的转折、风波或抉择点上将彼此的轨迹拉近、交错乃至共振——一方掀起的涟漪常会顺着因果波及另一方，使两人的际遇持续相互影响。',
        },
        inextricable: {
            label: '纠缠不清·宿命死结',
            rule: '【纠缠不清·宿命死结】：双方的命运被一根极难斩断的宿命死结牢牢系在一起。即便暂时分道扬镳或各自抽身，世界的巧合、变数与因果引力仍会一次次将两条轨迹重新拽回交汇处，使彼此成为对方人生中反复出现、挥之不去的核心变量。',
        },
    });

    function getPersonalityRuleText(key, includeIntimate) {
        const def = PERSONALITY_DEFS[key];
        if (!def) return '';
        return includeIntimate ? `${def.core}${def.intimate}` : def.core;
    }

    const PACING_DEFS = Object.freeze({
        standard: '【标准小说节奏（按故事内时间校准）】：张弛有度，不强行速通也不原地停滞。短时间（几分钟～数小时）严禁违背常识地原地暴涨实力，可写紧凑小遭遇/试探/线索，也可穿插有烟火气的日常休整与生活癖好；中时间（半天～数天）推进完整的博弈、冲突、感情拉扯或资源收获；长时间/跳时间（一周～数月）按跨度成比例兑现积累到位后的实力突破、位阶跃升或格局改写，并开启新阶段目标。',
        compact: '【紧凑推进节奏（按故事内时间校准）】：在严格尊重故事内时间逻辑的前提下，提高麻烦、机缘与情感交锋的密度，减少空白期；日常片段多附带伏笔或微小积累，中长跨度下成长与破局衔接更紧。',
        relaxed: '【舒缓写实节奏（按故事内时间校准）】：保留更充裕的生活留白、修炼打磨与市井烟火气；大事件与实力/阶层突破需要更长的故事内时间沉淀与铺垫，厚积薄发。',
    });

    /**
     * 档案字段定义（分组排布，参照高密度写实人物卡格式）
     */
    const PROFILE_SECTIONS = [
        {
            title: '【基础信息】',
            fields: [
                { key: 'name', label: '姓名', aliases: ['姓名', '名字', '角色名', '主角名'] },
                { key: 'gender', label: '性别', aliases: ['性别'] },
                { key: 'age', label: '年龄', aliases: ['年龄', '年纪', '岁数'] },
                { key: 'originType', label: '身份类型', aliases: ['身份类型', '来源类型', '来源'] },
                { key: 'previousWorld', label: '穿越前所在', aliases: ['穿越前所在', '穿越前世界', '前世所在', '原世界', '来历世界'], omitIfEmptyOrNative: true },
                { key: 'startingTier', label: '今世起点', aliases: ['今世起点', '起点阶层', '阶层定位', '开局阶层', '开局起点'] },
                { key: 'personalityType', label: '主角性格', aliases: ['主角性格', '性格模板', '性格流派'] },
                { key: 'entanglement', label: '与user命运纠缠', aliases: ['与user命运纠缠', '与user纠缠度', '与{{user}}命运纠缠', '与{{user}}纠缠度', '命运纠缠度', '命运纠缠', '纠缠度'] },
                { key: 'identity', label: '身份', aliases: ['身份', '身份背景', '背景', '身世', '现世身份', '职业身份'] },
            ],
        },
        {
            title: '【实力与器物】',
            fields: [
                { key: 'powerLevel', label: '实力/位阶与积累', aliases: ['实力/位阶与积累', '实力与位阶', '实力位阶', '修为', '境界', '实力', '位阶', '等级', '实力与积累'] },
                { key: 'abilities', label: '功法/能力与持有资源', aliases: ['功法/能力与持有资源', '功法', '能力与持有资源', '能力与资源', '能力', '技能与装备', '持有物品', '持有资源', '装备与资源'] },
            ],
        },
        {
            title: '【形象与气质】',
            fields: [
                { key: 'heightWeight', label: '身高体重', aliases: ['身高体重', '身高 体重', '身高/体重', '身高与体重'] },
                { key: 'measurements', label: '三围/体格', aliases: ['三围/体格', '三围 罩杯', '三围罩杯', '三围', '体格', '身材比例'] },
                { key: 'appearance', label: '容貌', aliases: ['容貌', '外貌特征', '外貌', '相貌', '长相'] },
                { key: 'physique', label: '身材', aliases: ['身材', '体态', '身段', '气质与身材'] },
            ],
        },
        {
            title: '【性格、习惯与过往】',
            fields: [
                { key: 'personality', label: '性格与核心执念', aliases: ['性格与核心执念', '性格', '性格特点', '核心执念'] },
                { key: 'style', label: '处事风格', aliases: ['处事风格', '行事风格', '处事方式', '生活习惯', '习惯与风格'] },
                { key: 'lifeHistory', label: '人生经历', aliases: ['人生经历', '过往经历', '履历', '生平'] },
                { key: 'secret', label: '不为人知的秘密', aliases: ['不为人知的秘密', '秘密', '隐秘', '隐藏秘密'] },
                { key: 'kink', label: '性癖', aliases: ['性癖', '私密倾向', '情欲癖好', '亲密偏好'], intimateOnly: true },
                { key: 'sexualHistory', label: '性经历', aliases: ['性经历', '感情与私密经历', '情感经历', '亲密经历'], intimateOnly: true },
            ],
        },
        {
            title: '【实时动态追踪】',
            fields: [
                { key: 'timeAnchor', label: '当前时间锚点', aliases: ['当前时间锚点', '时间锚点', '当前时间', '故事时间', '时间'] },
                { key: 'location', label: '当前位置', aliases: ['当前位置', '初始位置', '所在地点', '地点', '位置'] },
                { key: 'status', label: '当前状态与处境', aliases: ['当前状态与处境', '初始位置与开局处境', '当前状态', '当前处境', '状态', '处境'] },
                { key: 'relationships', label: '关键人际与势力', aliases: ['关键人际与势力', '关键人际', '人际关系', '红颜与人际', '人际与势力', '势力关系'] },
                { key: 'goal', label: '独立主线目标', aliases: ['独立主线目标', '主线目标与进展', '主线目标', '当前目标', '目标'] },
                { key: 'intersection', label: '与世界局势的潜在交集', aliases: ['与世界局势的潜在交集', '与世界的潜在交集', '潜在交集', '交集伏笔'] },
            ],
        },
    ];

    const ALL_FIELDS = PROFILE_SECTIONS.flatMap(sec => sec.fields);
    const CHRONICLE_ALIASES = ['新增经历', '本轮经历', '最新经历', '最新动态', '近期经历', '近期经历时间线', '大事记'];
    const SYNC_SUMMARY_RE = /世界主角(?:建档|初始档案|档案建立|档案更新|状态更新|档案同步)/;
    const POV_HEADER_RE = /^【世界主角\s*[·•\-:：]\s*([^】]+)】/;
    const POV_TAG_RE = /<(?:world_)?protagonist_pov>([\s\S]*?)<\/(?:world_)?protagonist_pov>/i;

    let isInternalGenerating = false;
    let isSyncInProgress = false;
    let initialized = false;
    let panelEditorExpandedInCollapseMode = false;

    function getCtx() {
        return globalThis.SillyTavern?.getContext?.() ?? null;
    }

    function getSettings() {
        const ctx = getCtx();
        if (!ctx) return { ...DEFAULT_SETTINGS };
        if (!ctx.extensionSettings[MODULE_NAME]) {
            ctx.extensionSettings[MODULE_NAME] = {};
        }
        const store = ctx.extensionSettings[MODULE_NAME];
        for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
            if (store[k] === undefined) {
                store[k] = v;
            }
        }
        return store;
    }

    function saveSettings() {
        const ctx = getCtx();
        ctx?.saveSettingsDebounced?.();
    }

    function isBlindBoxActive() {
        return getSettings().panelDisplayMode === 'hide';
    }

    function notify(type, message, { blindSafeMessage = null } = {}) {
        const text = isBlindBoxActive() && blindSafeMessage ? blindSafeMessage : message;
        const prefix = '[世界主角] ';
        if (globalThis.toastr && typeof globalThis.toastr[type] === 'function') {
            globalThis.toastr[type](text, '世界主角实时档案');
        } else {
            console.log(`${prefix}[${type}] ${text}`);
        }
    }

    function createEmptyProfile() {
        const obj = { chronicle: [] };
        for (const f of ALL_FIELDS) {
            obj[f.key] = '';
        }
        return obj;
    }

    function normalizeProfile(raw) {
        const base = createEmptyProfile();
        if (!raw || typeof raw !== 'object') return base;
        for (const f of ALL_FIELDS) {
            if (typeof raw[f.key] === 'string') {
                base[f.key] = raw[f.key];
            }
        }
        if (!base.identity && typeof raw.background === 'string') {
            base.identity = raw.background;
        }
        base.chronicle = Array.isArray(raw.chronicle)
            ? raw.chronicle.map(s => String(s).trim()).filter(Boolean)
            : [];
        return base;
    }

    function getChatState(createIfMissing = false) {
        const ctx = getCtx();
        if (!ctx || !ctx.chatMetadata) return null;
        if (!ctx.chatMetadata[MODULE_NAME] && createIfMissing) {
            ctx.chatMetadata[MODULE_NAME] = {
                bookName: '',
                entryUid: null,
                profile: createEmptyProfile(),
                rawText: '',
                turnCounter: 0,
                lastSyncedMesId: null,
                history: [],
            };
        }
        const state = ctx.chatMetadata[MODULE_NAME];
        if (state) {
            state.profile = normalizeProfile(state.profile);
            if (!Array.isArray(state.history)) {
                state.history = [];
            }
        }
        return state || null;
    }

    async function saveChatState() {
        const ctx = getCtx();
        if (typeof ctx?.saveMetadata === 'function') {
            await ctx.saveMetadata();
        }
    }

    function hasActiveProtagonist(state) {
        if (!state) return false;
        const name = (state.profile?.name || '').trim();
        const raw = (state.rawText || '').trim();
        return Boolean(name || raw.length > 20);
    }

    function formatProfileToText(profile) {
        const settings = getSettings();
        const norm = normalizeProfile(profile);
        const name = (norm.name || '').trim() || '未命名';
        const isNative = /原住民/.test(norm.originType || '') && !/来客|穿越/.test(norm.originType || '');

        const lines = [`<世界主角·${name}>`];

        for (const section of PROFILE_SECTIONS) {
            const sectionLines = [];
            for (const f of section.fields) {
                if (f.intimateOnly && !settings.includeIntimateFields) continue;
                const val = (norm[f.key] || '').trim();
                if (!val) continue;
                if (f.omitIfEmptyOrNative && (isNative || /^(?:无|无（原住民）|不适用|N\/A)$/i.test(val))) {
                    continue;
                }
                sectionLines.push(`${f.label}：${val}`);
            }

            const isDynamicSec = section.title === '【实时动态追踪】';
            if (isDynamicSec && norm.chronicle.length > 0) {
                sectionLines.push('近期经历时间线：');
                norm.chronicle.forEach((item, idx) => {
                    sectionLines.push(`${idx + 1}. ${item}`);
                });
            }

            if (sectionLines.length > 0) {
                lines.push(section.title);
                lines.push(...sectionLines);
                lines.push('');
            }
        }

        while (lines.length > 1 && lines[lines.length - 1] === '') {
            lines.pop();
        }
        lines.push(`</世界主角·${name}>`);
        return lines.join('\n');
    }

    function parseFieldsFromText(text) {
        const result = {
            fields: {},
            chronicleAdds: [],
            hasAnyField: false,
        };
        if (!text || typeof text !== 'string') return result;

        const cleaned = text
            .replace(/<\/?world_protagonist_(?:profile|update)>/gi, '')
            .replace(/<\/?details[^>]*>/gi, '')
            .replace(/<summary[^>]*>[\s\S]*?<\/summary>/gi, '')
            .replace(/<\/?世界主角[·•\-][^>\n]*>/gi, '')
            .replace(/\r\n/g, '\n')
            .trim();

        if (!cleaned) return result;

        const aliasMap = new Map();
        for (const f of ALL_FIELDS) {
            for (const alias of f.aliases) {
                aliasMap.set(alias, f.key);
            }
        }
        const chronicleSet = new Set(CHRONICLE_ALIASES);
        const sectionHeaderRe = /^【(?:世界主角档案|基础信息|实力与器物|形象与气质|性格、习惯与过往|实时动态追踪)】$/;

        const lines = cleaned.split('\n');
        let currentSection = null;

        for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line) continue;
            if (sectionHeaderRe.test(line) || /^---+$/.test(line)) {
                currentSection = null;
                continue;
            }
            if (/^<\/?[^>\n]{2,40}>$/.test(line)) {
                continue;
            }

            const normalized = line
                .replace(/^[-*•]\s*/, '')
                .replace(/^\*\*(.+?)\*\*/, '$1');

            const colonMatch = normalized.match(/^([^：:\n]{2,18})[：:]\s*(.*)$/);
            if (colonMatch) {
                const rawKey = colonMatch[1].replace(/\*/g, '').trim();
                const val = colonMatch[2].replace(/^\*\*\s*/, '').replace(/\s*\*\*$/, '').trim();

                if (chronicleSet.has(rawKey)) {
                    currentSection = 'chronicle';
                    if (val && val !== '无' && val !== '无变化') {
                        result.chronicleAdds.push(val);
                        result.hasAnyField = true;
                    }
                    continue;
                }

                const mappedKey = aliasMap.get(rawKey);
                if (mappedKey) {
                    currentSection = mappedKey;
                    if (val && val !== '无变化' && val !== '不变') {
                        result.fields[mappedKey] = val;
                        result.hasAnyField = true;
                    }
                    continue;
                }

                // 忽略旧版已删除的流派字段行，避免拼接到上一字段
                if (['主角流派', '流派', '成长流派', '流派模板'].includes(rawKey)) {
                    currentSection = null;
                    continue;
                }
            }

            if (currentSection === 'chronicle') {
                const item = line.replace(/^(?:\d+[.、)）]|[-*•])\s*/, '').trim();
                if (item && item !== '无' && item !== '无变化') {
                    result.chronicleAdds.push(item);
                    result.hasAnyField = true;
                }
            } else if (currentSection && result.fields[currentSection] !== undefined) {
                result.fields[currentSection] = `${result.fields[currentSection]} ${line}`.trim();
            }
        }

        return result;
    }

    function pushHistorySnapshot(state) {
        if (!state || !hasActiveProtagonist(state)) return;
        const snapshot = {
            ts: Date.now(),
            profile: JSON.parse(JSON.stringify(state.profile)),
            rawText: state.rawText || '',
        };
        state.history.push(snapshot);
        if (state.history.length > MAX_HISTORY_SNAPSHOTS) {
            state.history.shift();
        }
    }

    function applyParsedDataToState(state, parsed, isFullProfile) {
        const settings = getSettings();
        const maxChronicle = Math.max(2, Number(settings.maxChronicleItems) || 8);

        pushHistorySnapshot(state);

        if (isFullProfile) {
            const fresh = createEmptyProfile();
            for (const [k, v] of Object.entries(parsed.fields)) {
                fresh[k] = v;
            }
            if (parsed.chronicleAdds.length > 0) {
                fresh.chronicle = parsed.chronicleAdds.slice(-maxChronicle);
            }
            state.profile = fresh;
        } else {
            for (const [k, v] of Object.entries(parsed.fields)) {
                if (v && v !== '无变化' && v !== '不变') {
                    state.profile[k] = v;
                }
            }
            if (parsed.chronicleAdds.length > 0) {
                const list = Array.isArray(state.profile.chronicle) ? state.profile.chronicle : [];
                for (const item of parsed.chronicleAdds) {
                    if (!list.includes(item)) {
                        list.push(item);
                    }
                }
                state.profile.chronicle = list.slice(-maxChronicle);
            }
        }

        state.rawText = formatProfileToText(state.profile);
    }

    function extractSyncBlocks(messageText) {
        if (!messageText || typeof messageText !== 'string') {
            return { profileBlock: null, updateBlock: null };
        }

        let profileBlock = null;
        let updateBlock = null;

        const xmlProfile = messageText.match(/<world_protagonist_profile>([\s\S]*?)<\/world_protagonist_profile>/i);
        if (xmlProfile) {
            profileBlock = { fullMatch: xmlProfile[0], inner: xmlProfile[1].trim() };
        }

        if (!profileBlock) {
            const detailsProfile = messageText.match(/<details[^>]*>\s*<summary[^>]*>[^<]*世界主角(?:建档|初始档案|档案建立)[^<]*<\/summary>([\s\S]*?)<\/details>/i);
            if (detailsProfile) {
                profileBlock = { fullMatch: detailsProfile[0], inner: detailsProfile[1].trim() };
            }
        }

        const xmlUpdate = messageText.match(/<world_protagonist_update>([\s\S]*?)<\/world_protagonist_update>/i);
        if (xmlUpdate) {
            updateBlock = { fullMatch: xmlUpdate[0], inner: xmlUpdate[1].trim() };
        }

        if (!updateBlock) {
            const detailsUpdate = messageText.match(/<details[^>]*>\s*<summary[^>]*>[^<]*世界主角(?:档案更新|状态更新|档案同步)[^<]*<\/summary>([\s\S]*?)<\/details>/i);
            if (detailsUpdate) {
                updateBlock = { fullMatch: detailsUpdate[0], inner: detailsUpdate[1].trim() };
            }
        }

        return { profileBlock, updateBlock };
    }

    async function runSlashCommand(cmd) {
        const ctx = getCtx();
        if (!ctx) return '';
        if (typeof ctx.executeSlashCommandsWithOptions === 'function') {
            const res = await ctx.executeSlashCommandsWithOptions(cmd, {
                handleParserErrors: false,
                handleExecutionErrors: false,
            });
            return res?.pipe ?? '';
        }
        if (typeof ctx.executeSlashCommands === 'function') {
            const res = await ctx.executeSlashCommands(cmd);
            return res?.pipe ?? '';
        }
        return '';
    }

    async function ensureChatLorebook() {
        const ctx = getCtx();
        if (!ctx) return '';

        let bookName = ctx.chatMetadata?.world_info || '';
        if (!bookName) {
            const pipeResult = await runSlashCommand('/getchatbook');
            bookName = (ctx.chatMetadata?.world_info || String(pipeResult || '')).trim();
        }
        return bookName;
    }

    function createStandardEntry(uid, { comment, key, content }) {
        return {
            uid,
            key: Array.isArray(key) ? key : [],
            keysecondary: [],
            comment: comment || ENTRY_COMMENT_PREFIX,
            content: content || '',
            constant: true,
            vectorized: false,
            selective: true,
            selectiveLogic: 0,
            addMemo: true,
            order: 105,
            position: 1,
            disable: false,
            ignoreBudget: true,
            excludeRecursion: true,
            preventRecursion: true,
            delayUntilRecursion: false,
            probability: 100,
            useProbability: true,
            depth: 4,
            group: '',
            groupOverride: false,
            groupWeight: 100,
            scanDepth: null,
            caseSensitive: null,
            matchWholeWords: null,
            useGroupScoring: null,
            automationId: '',
            role: null,
            sticky: 0,
            cooldown: 0,
            delay: 0,
            displayIndex: uid,
        };
    }

    async function syncStateToWorldInfo(state) {
        const ctx = getCtx();
        if (!ctx || !state) return false;

        const content = (state.rawText || formatProfileToText(state.profile)).trim();
        if (!content) return false;

        const bookName = await ensureChatLorebook();
        if (!bookName) {
            notify('error', '无法获取或创建当前聊天的世界书，请先打开一个角色对话。');
            return false;
        }

        state.bookName = bookName;
        const name = (state.profile?.name || '').trim();
        const entryComment = name ? `${ENTRY_COMMENT_PREFIX}${name}` : `${ENTRY_COMMENT_PREFIX}当前主角`;
        const entryKeys = Array.from(new Set([name, '世界主角', '主角'].filter(Boolean)));

        if (typeof ctx.loadWorldInfo === 'function' && typeof ctx.saveWorldInfo === 'function') {
            let bookData = await ctx.loadWorldInfo(bookName);
            if (!bookData || typeof bookData !== 'object') {
                bookData = { entries: {} };
            }
            if (!bookData.entries || typeof bookData.entries !== 'object') {
                bookData.entries = {};
            }

            let targetEntry = null;
            if (state.entryUid !== null && state.entryUid !== undefined) {
                targetEntry = bookData.entries[String(state.entryUid)] || null;
            }
            if (!targetEntry) {
                targetEntry = Object.values(bookData.entries).find(
                    e => e && typeof e.comment === 'string' && e.comment.startsWith(ENTRY_COMMENT_PREFIX),
                ) || null;
            }

            if (!targetEntry) {
                const existingUids = Object.keys(bookData.entries)
                    .map(k => Number(k))
                    .filter(n => Number.isInteger(n) && n >= 0);
                const nextUid = existingUids.length > 0 ? Math.max(...existingUids) + 1 : 0;
                targetEntry = createStandardEntry(nextUid, {
                    comment: entryComment,
                    key: entryKeys,
                    content,
                });
                bookData.entries[String(nextUid)] = targetEntry;
                state.entryUid = nextUid;
            } else {
                targetEntry.comment = entryComment;
                targetEntry.key = entryKeys;
                targetEntry.content = content;
                targetEntry.constant = true;
                targetEntry.disable = false;
                targetEntry.position = 1;
                targetEntry.order = 105;
                targetEntry.ignoreBudget = true;
                state.entryUid = targetEntry.uid;
            }

            await ctx.saveWorldInfo(bookName, bookData, true);
            if (typeof ctx.reloadEditor === 'function') {
                try {
                    ctx.reloadEditor(bookName);
                } catch {
                    // 编辑器未打开时忽略
                }
            }
            await saveChatState();
            return true;
        }

        const safeBook = bookName.replace(/"/g, '\\"');
        if (state.entryUid === null || state.entryUid === undefined) {
            const uidStr = await runSlashCommand(`/createentry file="${safeBook}" key="${entryKeys.join(',')}"`);
            const parsedUid = Number(uidStr);
            if (!Number.isNaN(parsedUid)) {
                state.entryUid = parsedUid;
            }
        }
        if (state.entryUid !== null && state.entryUid !== undefined) {
            const safeContent = content.replace(/\|/g, '｜');
            await runSlashCommand(`/setentryfield file="${safeBook}" uid=${state.entryUid} field=content ${safeContent}`);
            await runSlashCommand(`/setentryfield file="${safeBook}" uid=${state.entryUid} field=comment "${entryComment}"`);
            await runSlashCommand(`/setentryfield file="${safeBook}" uid=${state.entryUid} field=constant 1`);
            await runSlashCommand(`/setentryfield file="${safeBook}" uid=${state.entryUid} field=position 1`);
            await runSlashCommand(`/setentryfield file="${safeBook}" uid=${state.entryUid} field=order 105`);
            await saveChatState();
            return true;
        }

        return false;
    }

    /**
     * 拼装各项选角约束文本（已移除流派框框，聚焦来源/起点/性别/五大性格）
     */
    function buildSelectionRules(settings) {
        const lines = [];
        const incInt = Boolean(settings.includeIntimateFields);

        // 1. 身份来源 + 穿越前所在
        let isekaiDetail = '';
        if (settings.isekaiOriginMode === 'custom' && (settings.isekaiCustomOrigin || '').trim()) {
            isekaiDetail = `穿越前所在必须设定为「${settings.isekaiCustomOrigin.trim()}」`;
        } else if (ISEKAI_ORIGIN_DEFS[settings.isekaiOriginMode]) {
            isekaiDetail = `穿越前所在必须设定为：${ISEKAI_ORIGIN_DEFS[settings.isekaiOriginMode]}`;
        } else {
            isekaiDetail = [
                '穿越前所在从以下世界池中自然随机挑选 1 项（可制造鲜明文化/思维反差）：',
                ...Object.values(ISEKAI_ORIGIN_DEFS).map(v => `    * ${v}`),
            ].join('\n');
        }

        if (settings.originMode === 'native') {
            lines.push('1. 身份来源：必须选择「世界原住民」（本世界原本存在的人物或本土角色），不选择意外来客/穿越者，无需填写「穿越前所在」。');
        } else if (settings.originMode === 'outsider') {
            lines.push(
                '1. 身份来源：必须选择「意外来客（穿越者）」（魂穿、肉身穿越或时空错位降临本世界的外来者），需给出合理落脚点并在言行日常中自然保留原世界思维习惯与小动作。',
                `   - ${isekaiDetail}`,
            );
        } else {
            lines.push(
                '1. 身份来源：从「世界原住民」（本土人物）或「意外来客（穿越者）」（魂穿/肉身穿越/时空错位降临）中自然随机二选一。若抽中意外来客（穿越者），须写明「穿越前所在」并在后续日常与抉择中保留原世界习惯：',
                `   - ${isekaiDetail}`,
            );
        }

        // 2. 今世起点 / 阶层定位
        if (STARTING_TIER_DEFS[settings.startingTierMode]) {
            lines.push(`2. 今世起点（现世阶层）：必须采用 ${STARTING_TIER_DEFS[settings.startingTierMode].rule}`);
        } else {
            lines.push(
                '2. 今世起点（原住民这一世或穿越者降临后的现世阶层）：从以下三档中自然随机选定 1 档：',
                `   - ${STARTING_TIER_DEFS.high.rule}`,
                `   - ${STARTING_TIER_DEFS.mid.rule}`,
                `   - ${STARTING_TIER_DEFS.low.rule}`,
            );
        }

        // 3. 性别倾向
        if (settings.genderMode === 'female') {
            lines.push('3. 性别：必须为「女性」。');
        } else if (settings.genderMode === 'male') {
            lines.push('3. 性别：必须为「男性」。');
        } else {
            lines.push('3. 性别：男女皆可，根据世界观氛围自然随机决定。');
        }

        // 4. 五大主角性格
        if (PERSONALITY_DEFS[settings.personalityMode]) {
            lines.push(`4. 主角性格：必须采用 ${getPersonalityRuleText(settings.personalityMode, incInt)}`);
        } else if (settings.personalityMode === 'free') {
            lines.push('4. 主角性格：不限模板，自由塑造立体鲜明、有血有肉的独立人格。');
        } else {
            lines.push(
                '4. 主角性格：从以下五大鲜明性格中【自然随机选定 1 种】作为核心底色（切勿混杂）：',
                `   - ${getPersonalityRuleText('cautious', incInt)}`,
                `   - ${getPersonalityRuleText('witty', incInt)}`,
                `   - ${getPersonalityRuleText('ruthless', incInt)}`,
                `   - ${getPersonalityRuleText('gallant', incInt)}`,
                `   - ${getPersonalityRuleText('arrogant_sharp', incInt)}`,
            );
        }

        // 5. 与 {{user}} 的命运纠缠度（通用命运论，不安排主角具体行为）
        const fateNote = '（纠缠度仅代表世界与因果丝线对两条轨迹交汇的引力尺度，不替主角预设立场与行为；每次交汇或产生因果波及后，主角如何反应与抉择，一律由其当下处境、性格与处事风格自然决定。）';
        if (ENTANGLEMENT_DEFS[settings.entanglementMode]) {
            lines.push(`5. 与 {{user}} 的命运纠缠度：必须采用 ${ENTANGLEMENT_DEFS[settings.entanglementMode].rule}${fateNote}`);
        } else {
            lines.push(
                `5. 与 {{user}} 的命运纠缠度：从以下四档命运牵引中【自然随机选定 1 档】${fateNote}`,
                `   - ${ENTANGLEMENT_DEFS.serendipity.rule}`,
                `   - ${ENTANGLEMENT_DEFS.light.rule}`,
                `   - ${ENTANGLEMENT_DEFS.heavy.rule}`,
                `   - ${ENTANGLEMENT_DEFS.inextricable.rule}`,
            );
        }

        return lines;
    }

    function buildProfileTemplateLines(settings) {
        const lines = [
            '姓名：',
            '性别：',
            '年龄：',
            '身份类型：世界原住民 / 意外来客（穿越者）',
            '穿越前所在：（若为意外来客/穿越者必填具体前世世界与原身份；若为原住民省略本行）',
            '今世起点：高位权贵·显赫起点 / 中层立身·烟火常人 / 微末寒门·孤身求生',
            '主角性格：稳健苟道·谨慎务实型 / 洒脱机智·烟火乐子人型 / 冷峻果决·枭雄野心型 / 风流多情·倜傥撩人型 / 嚣张纨绔·外狂内缜型',
            '与user命运纠缠：随缘·命轨无常 / 轻度·尘缘浅交 / 重度·因果相牵 / 纠缠不清·宿命死结',
            '身份：（具体职位、派系归属、出身来路）',
            '实力/位阶与积累：（自适应当前世界观，写明当前层次、天赋长短板与当前瓶颈/积累）',
            '功法/能力与持有资源：（列出具体招式/功法/技能/装备名称、属性品阶与局限/代价）',
            '身高体重：（如 165cm，48kg 或 182cm，74kg）',
            '三围/体格：（女性写具体三围罩杯与比例；男性写肩宽体格与线条）',
            '容貌：（具象五官、肤色神态、发饰衣着细节与标志性特征，拒绝空泛形容）',
            '身材：（体态线条、着装气质与行走仪态）',
            '性格与核心执念：（鲜明性格底色、欲望倾向、弱点与非做不可的执念）',
            '处事风格：（待人接物方式、算计/行事习惯及具象生活小癖好/反差细节）',
            '人生经历：（带关键年龄节点与转折的简明履历）',
            '不为人知的秘密：（暗藏的致命隐秘、真实目的或足以搅动大局的未爆伏笔）',
        ];

        if (settings.includeIntimateFields) {
            lines.push(
                '性癖：（贴合人设反差感、旺盛欲望与隐藏渴望的亲密偏好）',
                '性经历：（明确情感与亲密过往，贴合其年龄、性格与出身）',
            );
        }

        lines.push(
            '当前时间锚点：（当前故事所处的日期/天数与时段，用于后续按时间流逝校准成长）',
            '当前位置：',
            '当前状态与处境：',
            '关键人际与势力：（重要盟友、对头、上下级或已结识的红颜/暧昧关系）',
            '独立主线目标：',
            '与世界局势的潜在交集：',
            '新增经历：（1句概括开局此刻正在发生的事）',
        );

        return lines;
    }

    function updatePromptInjection() {
        const ctx = getCtx();
        if (!ctx || typeof ctx.setExtensionPrompt !== 'function') return;

        const settings = getSettings();
        const posInChat = ctx.extension_prompt_types?.IN_CHAT ?? 1;
        const roleSystem = ctx.extension_prompt_roles?.SYSTEM ?? 0;

        if (!settings.enabled || !settings.injectRules) {
            ctx.setExtensionPrompt(PROMPT_KEY, '', posInChat, settings.injectDepth, false, roleSystem);
            return;
        }

        const state = getChatState(false);
        const active = hasActiveProtagonist(state);
        const targetWords = Math.max(80, Math.min(600, Number(settings.povWordCount) || 200));
        const minWords = Math.max(60, targetWords - 30);
        const maxWords = targetWords + 30;
        const pacingRule = PACING_DEFS[settings.pacingMode] || PACING_DEFS.standard;

        const parts = [];

        if (!active) {
            parts.push(
                '【世界主角系统 · 开局建档指令】',
                '当前世界尚未选定「世界主角」。你必须在本轮回复中从除 {{user}} 以外的人物里选定 1 名角色作为本世界的「世界主角」：',
                ...buildSelectionRules(settings),
                '6. 写作颗粒度硬要求：绝对不能选择 {{user}}；禁止干瘪空洞的标签堆砌！实力须写出长短板，能力/功法/装备须给具体名称与限制，容貌体态须具象传神，处事风格须带具体生活小癖好，人生经历须带年龄节点，秘密须能牵动后续大局。',
                '7. 在本轮正文结束后，按以下可折叠格式输出完整初始档案（插件会自动提取并写入聊天世界书）：',
                '<details><summary>【世界主角建档】</summary>',
                ...buildProfileTemplateLines(settings),
                '</details>',
            );
        } else {
            const p = state.profile || {};
            const protagName = p.name || '世界主角';
            const metaTags = [p.originType, p.startingTier, p.personalityType, p.entanglement]
                .map(s => (s || '').trim())
                .filter(Boolean)
                .join(' · ');
            const timeAnchorHint = p.timeAnchor ? `；上次时间锚点：${p.timeAnchor}` : '';
            const prevWorldHint = p.previousWorld ? `；穿越前所在：${p.previousWorld}（日常与抉择请自然保留原世界思维习惯与反差）` : '';

            // 匹配对应命运纠缠度法则提醒
            let fateRuleHint = '';
            const entText = (p.entanglement || '').trim();
            if (entText) {
                const matchedDef = Object.values(ENTANGLEMENT_DEFS).find(d => entText.includes(d.label.split('·')[0]));
                fateRuleHint = matchedDef
                    ? `\n【命运纠缠法则】${matchedDef.rule}（仅决定世界与因果让两条轨迹交汇的引力强弱，不替主角预设具体行动，相遇后如何反应仍全由其处境、性格与处事风格自然生发。）`
                    : `\n【命运纠缠法则】当前与 {{user}} 命运纠缠度为「${entText}」，请保持对应的因果交汇引力，但不替主角预设具体行动。`;
            }

            parts.push(
                `【世界主角系统 · 每轮叙事与实时同步（当前主角：${protagName}${metaTags ? ` | ${metaTags}` : ''}）】`,
                `当前世界主角已锁定并载入世界书，严禁重新选角或替换主角；严格遵循世界书档案设定${prevWorldHint}${timeAnchorHint}。${fateRuleHint}`,
            );
        }

        parts.push(
            '',
            '【自然发展驱动原则与每轮主角经历规则（强制执行）】',
            '1. 相遇 / 同场直接融入正文（最高优先级）：当「世界主角」与 {{user}} 相遇或处于同一场景（迎面撞见、同处一地、同行、交谈、交锋或直接交互）时，【严禁】再在正文后输出 `<protagonist_pov>` 独立板块（也严禁写出“因同场故省略”之类的元说明）；直接将世界主角自然无缝地融入主线正文之中，让他带着此前在幕后攒下的真实状态、伤势、物品、人际与秘密与 {{user}} 同场互动。',
            `2. 异地幕后经历（专属标签包裹）：若「世界主角」本轮未与 {{user}} 同处一场景，必须在主线正文完全结束后，用专属标签 \`<protagonist_pov>\` 与 \`</protagonist_pov>\` 包裹输出约 ${targetWords} 字（${minWords}~${maxWords}字）的小说化实时经历，严格使用如下格式：`,
            '<protagonist_pov>',
            '【世界主角 · 角色名】',
            '（此处写约 200 字同时间线下的实时经历）',
            '</protagonist_pov>',
            '3. 处境 × 性格 × 处事方式自然驱动：严禁套用僵化剧本套路！主角的一切决策、破局手段、日常消遣、人际与风月互动，必须自然地从他此刻的「实时处境与阶层起点」「主角性格」「处事风格」「能力短板」以及（若为来客）「穿越前习性」中生长出来。',
            `4. 时间驱动与张弛节奏：先对比档案中的「当前时间锚点」与本轮正文实际时间流逝，再决定推进幅度。${pacingRule}`,
            '5. 日常与事件融合：允许并鼓励在风波间隙适度穿插符合其性格与小癖好的日常生活（吃饭、休整、修炼打磨、逛市集、品酒风月、盘点筹码等），让人物活在烟火气里；但日常须带性格细节、微小积累或暗线伏笔，避免连续多段毫无波澜的空洞流水账。一旦当前阶段目标达成，自然衔接更高一阶的新目标。',
        );

        if (active && settings.syncMode === 'tag') {
            parts.push(
                '',
                '【实时档案更新规则（仅变动项）】',
                '若本轮故事时间推进，或主角的位置、状态、实力/位阶积累、功法/持有资源、关键人际/红颜羁绊、主线目标、秘密状态或经历发生变化（无论是正文同场互动还是异地幕后经历），请在整条回复最末尾附加以下折叠块（未变动的字段省略；完全无变化则不输出）：',
                '<details><summary>【世界主角档案更新】</summary>',
                '当前时间锚点：（故事时间推进时更新）',
                '当前位置：（如有变化填写）',
                '当前状态与处境：（如有变化填写）',
                '实力/位阶与积累：（如有修炼积累、瓶颈松动或突破跃升填写）',
                '功法/能力与持有资源：（如有新获功法、底牌、装备或消耗填写）',
                '关键人际与势力：（如有新结识盟友、仇敌或红颜羁绊进展填写）',
                '独立主线目标：（如有推进或切换新阶段目标填写）',
                '不为人知的秘密：（仅在秘密暴露或新增重大隐秘时填写）',
                ...(settings.includeIntimateFields ? ['性经历：（仅在发生实质亲密关系变化时填写）'] : []),
                '新增经历：（用1句精炼的话概括本轮关键新事件或重要日常收获）',
                '</details>',
            );
        }

        const promptText = parts.join('\n');
        ctx.setExtensionPrompt(PROMPT_KEY, promptText, posInChat, Number(settings.injectDepth) || 1, false, roleSystem);
    }

    async function rollNewProtagonistViaAI() {
        const ctx = getCtx();
        if (!ctx || typeof ctx.generateQuietPrompt !== 'function') {
            notify('error', '当前 SillyTavern 版本不支持 generateQuietPrompt。');
            return;
        }
        if (isInternalGenerating || isSyncInProgress) {
            notify('warning', '正在处理中，请稍候…');
            return;
        }

        const settings = getSettings();
        const quietPrompt = [
            '请根据当前世界观、角色卡设定、已启用世界书与现有聊天内容，选定一名除 {{user}} 以外的角色作为本局的「世界主角」，并撰写高密度写实人物档案。',
            ...buildSelectionRules(settings),
            '6. 写作要求：拒绝空泛标签堆砌！实力须写明天赋长短板，能力/功法/装备须有具体名称、属性品阶与局限，容貌体态须具象传神，处事风格须写具体生活癖好，人生经历须带年龄节点，秘密须能牵动后续大局。',
            '请只输出标准纯文本人物档案，不要输出任何开场白、解释或多余对话，严格按以下字段逐行输出：',
            ...buildProfileTemplateLines(settings),
        ].join('\n');

        isInternalGenerating = true;
        setButtonsBusy(true);
        notify('info', '正在选定世界主角并写入当前聊天世界书…');

        try {
            const output = await ctx.generateQuietPrompt({ quietPrompt });
            if (!output || !output.trim()) {
                notify('warning', 'AI 未返回有效档案内容，请检查 API 连接。');
                return;
            }

            const state = getChatState(true);
            const parsed = parseFieldsFromText(output);
            if (parsed.hasAnyField) {
                applyParsedDataToState(state, parsed, true);
            } else {
                pushHistorySnapshot(state);
                state.rawText = output.trim();
            }

            const ok = await syncStateToWorldInfo(state);
            updatePromptInjection();
            refreshUI();

            if (ok) {
                notify(
                    'success',
                    `已选定世界主角「${state.profile.name || '已建档'}」并写入聊天世界书！`,
                    { blindSafeMessage: '已选定本局世界主角并在后台写入聊天世界书（盲盒模式已隐藏详情）。' },
                );
            }
        } catch (err) {
            console.error('[WorldProtagonist] rollNewProtagonistViaAI error:', err);
            notify('error', `选角生成失败：${err?.message || err}`);
        } finally {
            isInternalGenerating = false;
            setButtonsBusy(false);
        }
    }

    async function silentUpdateProtagonistViaAI(latestMessageText = '') {
        const ctx = getCtx();
        if (!ctx || typeof ctx.generateQuietPrompt !== 'function') {
            notify('error', '当前 SillyTavern 版本不支持 generateQuietPrompt。');
            return;
        }
        if (isInternalGenerating || isSyncInProgress) return;

        const state = getChatState(false);
        if (!hasActiveProtagonist(state)) {
            await rollNewProtagonistViaAI();
            return;
        }

        const settings = getSettings();
        const currentProfileText = state.rawText || formatProfileToText(state.profile);
        let snippet = latestMessageText;
        if (!snippet && Array.isArray(ctx.chat) && ctx.chat.length > 0) {
            snippet = ctx.chat.slice(-4).map(m => `${m.name || (m.is_user ? 'User' : 'AI')}: ${m.mes}`).join('\n\n');
        }

        const quietPrompt = [
            '你是世界书档案维护助手。请根据【现有世界主角档案】和【最新剧情片段】，提取世界主角在最新一轮中发生的时间推进、状态、积累突破与经历变化。',
            '注意：仅当对应字段确实发生变化时才输出该行；无变化的字段直接省略。若本轮完全没有任何变化，请只回复「无变化」。',
            '禁止输出任何解释、寒暄或多余文字，仅按以下格式输出有变动的行：',
            '当前时间锚点：',
            '当前位置：',
            '当前状态与处境：',
            '实力/位阶与积累：',
            '功法/能力与持有资源：',
            '关键人际与势力：',
            '独立主线目标：',
            '不为人知的秘密：',
            ...(settings.includeIntimateFields ? ['性经历：'] : []),
            '新增经历：（用1句精炼的话总结本轮关键新事件或重要日常收获）',
            '',
            '【现有世界主角档案】',
            currentProfileText,
            '',
            '【最新剧情片段】',
            snippet.slice(-3000),
        ].join('\n');

        isInternalGenerating = true;
        setButtonsBusy(true);

        try {
            const output = await ctx.generateQuietPrompt({ quietPrompt });
            const trimmed = (output || '').trim();
            if (!trimmed || /^无变化[。！!.]?$/.test(trimmed)) {
                notify(
                    'info',
                    `主角「${state.profile.name || '世界主角'}」本轮档案无变动。`,
                    { blindSafeMessage: '世界主角本轮档案无变动。' },
                );
                return;
            }

            const parsed = parseFieldsFromText(trimmed);
            if (!parsed.hasAnyField) {
                return;
            }

            applyParsedDataToState(state, parsed, false);
            const ok = await syncStateToWorldInfo(state);
            updatePromptInjection();
            refreshUI();

            if (ok) {
                notify(
                    'success',
                    `已实时更新「${state.profile.name || '世界主角'}」的世界书档案！`,
                    { blindSafeMessage: '世界主角档案已在后台实时同步更新。' },
                );
            }
        } catch (err) {
            console.error('[WorldProtagonist] silentUpdateProtagonistViaAI error:', err);
            notify('error', `后台档案同步失败：${err?.message || err}`);
        } finally {
            isInternalGenerating = false;
            setButtonsBusy(false);
        }
    }

    // =========================================================================
    // 聊天气泡三态可见性引擎（直接显示 / 折叠收起 / 完全隐藏无法查看）
    // =========================================================================

    function isSyncDetailsElement(el) {
        if (!el || el.tagName !== 'DETAILS') return false;
        const summaryText = el.querySelector('summary')?.textContent || '';
        return SYNC_SUMMARY_RE.test(summaryText);
    }

    function applySyncDetailsMode(el, mode) {
        el.classList.add('wp-sync-details');
        if (mode === 'hide') {
            el.classList.add('wp-force-hide');
            el.open = false;
        } else if (mode === 'show') {
            el.classList.remove('wp-force-hide');
            el.open = true;
        } else {
            el.classList.remove('wp-force-hide');
            el.open = false;
        }
    }

    function applyPovWrapperMode(wrapper, mode) {
        wrapper.classList.remove('wp-pov-mode-show', 'wp-pov-mode-collapse', 'wp-pov-mode-hide');
        if (mode === 'hide') {
            wrapper.classList.add('wp-pov-mode-hide');
            wrapper.classList.remove('wp-expanded');
        } else if (mode === 'collapse') {
            wrapper.classList.add('wp-pov-mode-collapse');
            wrapper.classList.remove('wp-expanded');
            const bar = wrapper.querySelector('.wp-pov-collapse-bar');
            if (bar) {
                const label = wrapper.dataset.wpTitle || '世界主角幕后经历';
                bar.textContent = `▶ ${label}（点击展开）`;
            }
        } else {
            wrapper.classList.add('wp-pov-mode-show');
        }
    }

    /**
     * 规范化空白用于比对 DOM 文本与原始消息片段
     */
    function normalizeCompact(str) {
        return String(str || '').replace(/\s+/g, '').trim();
    }

    /**
     * 从指定消息 DOM 查找对应的 chat[mesId] 原始文本
     */
    function getRawMessageTextForElement(mesTextEl, explicitMesId) {
        const ctx = getCtx();
        if (!ctx || !Array.isArray(ctx.chat)) return '';
        let idx = explicitMesId;
        if (idx === undefined || idx === null) {
            const mesRoot = mesTextEl?.closest?.('.mes');
            const attr = mesRoot?.getAttribute?.('mesid');
            if (attr !== null && attr !== undefined && attr !== '') {
                idx = Number(attr);
            }
        }
        if (typeof idx === 'number' && !Number.isNaN(idx) && ctx.chat[idx]?.mes) {
            return String(ctx.chat[idx].mes);
        }
        return '';
    }

    /**
     * 查找并包装单条消息 DOM 中的「世界主角幕后经历」段落（幂等，不修改原始聊天文本 chat[i].mes）
     * 支持三级精准识别：
     * 1. DOM 内保留的 <protagonist_pov> / <world_protagonist_pov> 节点
     * 2. 结合 chat[mesId].mes 中 <protagonist_pov>...</protagonist_pov> 内容精准定位（兼容 DOMPurify 剥离自定义标签）
     * 3. 兼容旧版未带标签的 `【世界主角 · 角色名】` 标题匹配
     */
    function ensurePovWrappedInMesText(mesTextEl, explicitMesId) {
        if (!mesTextEl) return null;
        const existing = mesTextEl.querySelector('.wp-pov-wrapper');
        if (existing) return existing;

        const children = Array.from(mesTextEl.children);
        let nodesToWrap = [];
        let matchedTitle = '';

        // 1. 直接存在自定义标签节点 <protagonist_pov> / <world_protagonist_pov>
        const directTagIdx = children.findIndex(
            el => el && (el.tagName === 'PROTAGONIST_POV' || el.tagName === 'WORLD_PROTAGONIST_POV'),
        );
        if (directTagIdx !== -1) {
            const tagEl = children[directTagIdx];
            const text = (tagEl.textContent || '').trim();
            const m = text.match(POV_HEADER_RE);
            matchedTitle = m ? `【世界主角 · ${m[1].trim()}】` : '【世界主角幕后经历】';
            let startIdx = directTagIdx;
            if (startIdx > 0 && children[startIdx - 1].tagName === 'HR') {
                startIdx -= 1;
            }
            nodesToWrap = children.slice(startIdx, directTagIdx + 1);
        }

        // 2. 从原始 chat[mesId].mes 解析 <protagonist_pov>...</protagonist_pov> 并定位对应 DOM 节点
        if (nodesToWrap.length === 0) {
            const rawMes = getRawMessageTextForElement(mesTextEl, explicitMesId);
            const tagMatch = rawMes.match(POV_TAG_RE);
            if (tagMatch && tagMatch[1]) {
                const innerRaw = tagMatch[1].trim();
                const innerLines = innerRaw.split('\n').map(s => s.trim()).filter(Boolean);
                const firstLine = innerLines[0] || '';
                const titleMatch = firstLine.match(POV_HEADER_RE);
                matchedTitle = titleMatch ? `【世界主角 · ${titleMatch[1].trim()}】` : '【世界主角幕后经历】';

                const firstProbe = normalizeCompact(firstLine).slice(0, 18);
                const secondProbe = innerLines[1] ? normalizeCompact(innerLines[1]).slice(0, 18) : '';

                let startIdx = -1;
                for (let i = 0; i < children.length; i++) {
                    const child = children[i];
                    if (isSyncDetailsElement(child) || child.classList.contains('wp-pov-wrapper')) continue;
                    const compact = normalizeCompact(child.textContent);
                    if (!compact) continue;
                    if ((firstProbe && compact.includes(firstProbe)) || (secondProbe && compact.includes(secondProbe))) {
                        startIdx = i;
                        break;
                    }
                }

                if (startIdx !== -1) {
                    if (startIdx > 0 && children[startIdx - 1].tagName === 'HR') {
                        startIdx -= 1;
                    }
                    let endIdx = children.length;
                    for (let i = startIdx + 1; i < children.length; i++) {
                        if (isSyncDetailsElement(children[i])) {
                            endIdx = i;
                            break;
                        }
                    }
                    nodesToWrap = children.slice(startIdx, endIdx);
                }
            }
        }

        // 3. 兼容旧版未带标签的 `【世界主角 · 角色名】` 标题匹配
        if (nodesToWrap.length === 0) {
            let headerIdx = -1;
            for (let i = 0; i < children.length; i++) {
                const child = children[i];
                if (isSyncDetailsElement(child) || child.classList.contains('wp-pov-wrapper')) continue;
                const text = (child.textContent || '').trim();
                const m = text.match(POV_HEADER_RE);
                if (m) {
                    headerIdx = i;
                    matchedTitle = `【世界主角 · ${m[1].trim()}】`;
                    break;
                }
            }
            if (headerIdx !== -1) {
                let startIdx = headerIdx;
                if (startIdx > 0 && children[startIdx - 1].tagName === 'HR') {
                    startIdx -= 1;
                }
                let endIdx = children.length;
                for (let i = headerIdx + 1; i < children.length; i++) {
                    if (isSyncDetailsElement(children[i])) {
                        endIdx = i;
                        break;
                    }
                }
                nodesToWrap = children.slice(startIdx, endIdx);
            }
        }

        if (nodesToWrap.length === 0) return null;

        const wrapper = document.createElement('div');
        wrapper.className = 'wp-pov-wrapper';
        wrapper.dataset.wpTitle = matchedTitle || '【世界主角幕后经历】';

        const bar = document.createElement('div');
        bar.className = 'wp-pov-collapse-bar';
        bar.setAttribute('role', 'button');
        bar.setAttribute('tabindex', '0');
        bar.textContent = `▶ ${wrapper.dataset.wpTitle}（点击展开）`;

        const toggleExpand = () => {
            if (!wrapper.classList.contains('wp-pov-mode-collapse')) return;
            const expanded = wrapper.classList.toggle('wp-expanded');
            bar.textContent = expanded
                ? `▼ ${wrapper.dataset.wpTitle}（点击收起）`
                : `▶ ${wrapper.dataset.wpTitle}（点击展开）`;
        };
        bar.addEventListener('click', toggleExpand);
        bar.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                toggleExpand();
            }
        });

        const body = document.createElement('div');
        body.className = 'wp-pov-body';

        mesTextEl.insertBefore(wrapper, nodesToWrap[0]);
        for (const node of nodesToWrap) {
            body.appendChild(node);
        }
        wrapper.appendChild(bar);
        wrapper.appendChild(body);
        return wrapper;
    }

    /**
     * 对指定消息（或整个聊天列表）应用当前的显示/折叠/隐藏设置
     */
    function applyMessageVisibility(mesId) {
        try {
            const settings = getSettings();
            const selector = mesId !== undefined
                ? `.mes[mesid="${mesId}"] .mes_text`
                : '.mes .mes_text';

            document.querySelectorAll(selector).forEach(mesTextEl => {
                // 1. 处理建档 / 档案更新 <details> 同步块
                mesTextEl.querySelectorAll('details').forEach(det => {
                    if (isSyncDetailsElement(det)) {
                        applySyncDetailsMode(det, settings.syncDisplayMode);
                    }
                });

                // 2. 处理末尾 <protagonist_pov> 世界主角幕后经历
                const wrapper = ensurePovWrappedInMesText(mesTextEl, mesId);
                if (wrapper) {
                    applyPovWrapperMode(wrapper, settings.povDisplayMode);
                }
            });
        } catch (err) {
            console.warn('[WorldProtagonist] applyMessageVisibility error:', err);
        }
    }

    async function handleAssistantMessage(mesId, { isEditOrSwipe = false } = {}) {
        const settings = getSettings();
        if (!settings.enabled) return;
        if (isInternalGenerating || isSyncInProgress) return;

        const ctx = getCtx();
        if (!ctx || !Array.isArray(ctx.chat) || ctx.chat.length === 0) return;

        const index = typeof mesId === 'number' && ctx.chat[mesId] ? mesId : ctx.chat.length - 1;
        const msg = ctx.chat[index];
        if (!msg || msg.is_user || msg.is_system) return;
        if (!msg.mes || typeof msg.mes !== 'string') return;

        applyMessageVisibility(index);

        const state = getChatState(true);
        if (!state) return;

        if (!isEditOrSwipe && state.lastSyncedMesId === index && settings.syncMode !== 'manual') {
            return;
        }

        const { profileBlock, updateBlock } = extractSyncBlocks(msg.mes);

        isSyncInProgress = true;
        try {
            let didUpdate = false;

            if (profileBlock) {
                const parsed = parseFieldsFromText(profileBlock.inner);
                if (parsed.hasAnyField) {
                    applyParsedDataToState(state, parsed, true);
                    didUpdate = true;
                }
            }

            if (updateBlock) {
                const parsed = parseFieldsFromText(updateBlock.inner);
                if (parsed.hasAnyField) {
                    applyParsedDataToState(state, parsed, !hasActiveProtagonist(state));
                    didUpdate = true;
                }
            }

            if (didUpdate) {
                state.lastSyncedMesId = index;
                const ok = await syncStateToWorldInfo(state);

                if (ok && settings.stripSyncBlockAfterSave) {
                    let newMes = msg.mes;
                    if (updateBlock) {
                        newMes = newMes.replace(updateBlock.fullMatch, '').trim();
                    }
                    if (profileBlock && settings.syncMode === 'tag') {
                        newMes = newMes.replace(profileBlock.fullMatch, '').trim();
                    }
                    if (newMes !== msg.mes) {
                        msg.mes = newMes;
                        if (typeof ctx.saveChat === 'function') {
                            await ctx.saveChat();
                        }
                        if (typeof ctx.updateMessageBlock === 'function') {
                            ctx.updateMessageBlock(index, msg);
                        }
                    }
                }

                updatePromptInjection();
                refreshUI();
                setTimeout(() => applyMessageVisibility(index), 50);

                if (ok) {
                    const actionLabel = profileBlock ? '建档并写入' : '实时更新';
                    notify(
                        'success',
                        `已${actionLabel}「${state.profile.name || '世界主角'}」的世界书档案`,
                        { blindSafeMessage: `世界主角档案已在后台${actionLabel}至聊天世界书。` },
                    );
                }
                return;
            }

            if (settings.syncMode === 'silent_ai' && !isEditOrSwipe) {
                state.lastSyncedMesId = index;
                state.turnCounter = (Number(state.turnCounter) || 0) + 1;
                const interval = Math.max(1, Number(settings.silentUpdateInterval) || 1);
                await saveChatState();

                if (!hasActiveProtagonist(state)) {
                    isSyncInProgress = false;
                    await rollNewProtagonistViaAI();
                    return;
                }

                if (state.turnCounter % interval === 0) {
                    isSyncInProgress = false;
                    await silentUpdateProtagonistViaAI(msg.mes);
                    return;
                }
            }
        } catch (err) {
            console.error('[WorldProtagonist] handleAssistantMessage error:', err);
        } finally {
            isSyncInProgress = false;
        }
    }

    async function saveManualProfileFromUI() {
        const textarea = document.getElementById('wp_profile_editor');
        if (!textarea) return;
        const text = textarea.value.trim();
        if (!text) {
            notify('warning', '档案内容为空，未写入世界书。');
            return;
        }

        const state = getChatState(true);
        if (!state) {
            notify('error', '请先打开一个角色对话后再保存。');
            return;
        }

        pushHistorySnapshot(state);
        const parsed = parseFieldsFromText(text);
        if (parsed.hasAnyField) {
            const fresh = createEmptyProfile();
            for (const [k, v] of Object.entries(parsed.fields)) {
                fresh[k] = v;
            }
            fresh.chronicle = parsed.chronicleAdds;
            state.profile = fresh;
        }
        state.rawText = text;

        const ok = await syncStateToWorldInfo(state);
        updatePromptInjection();
        refreshUI();
        if (ok) {
            notify('success', '手动编辑已保存并同步到当前聊天世界书！');
        }
    }

    async function undoLastProfileSnapshot() {
        const state = getChatState(false);
        if (!state || !Array.isArray(state.history) || state.history.length === 0) {
            notify('info', '没有可回退的历史档案快照。');
            return;
        }

        const prev = state.history.pop();
        state.profile = normalizeProfile(prev.profile);
        state.rawText = prev.rawText || formatProfileToText(state.profile);

        const ok = await syncStateToWorldInfo(state);
        updatePromptInjection();
        refreshUI();
        if (ok) {
            notify('success', '已回退至上一版世界主角档案并写回世界书。');
        }
    }

    async function resetCurrentChatProtagonist() {
        const ctx = getCtx();
        const state = getChatState(false);
        if (!ctx || !state) {
            notify('info', '当前聊天尚未建档。');
            return;
        }

        if (state.bookName && state.entryUid !== null && state.entryUid !== undefined) {
            try {
                if (typeof ctx.loadWorldInfo === 'function' && typeof ctx.saveWorldInfo === 'function') {
                    const bookData = await ctx.loadWorldInfo(state.bookName);
                    const entry = bookData?.entries?.[String(state.entryUid)];
                    if (entry) {
                        entry.disable = true;
                        entry.comment = `[已归档停用] ${entry.comment}`;
                        await ctx.saveWorldInfo(state.bookName, bookData, true);
                        ctx.reloadEditor?.(state.bookName);
                    }
                }
            } catch (err) {
                console.warn('[WorldProtagonist] disable old entry failed:', err);
            }
        }

        ctx.chatMetadata[MODULE_NAME] = {
            bookName: state.bookName || '',
            entryUid: null,
            profile: createEmptyProfile(),
            rawText: '',
            turnCounter: 0,
            lastSyncedMesId: null,
            history: [],
        };

        await saveChatState();
        updatePromptInjection();
        refreshUI();
        notify('success', '已重置本局世界主角！旧条目已自动停用，下一轮或点击「立即选角建档」即可重新选定。');
    }

    function setButtonsBusy(busy) {
        const ids = ['wp_btn_roll', 'wp_btn_sync_now', 'wp_btn_save_manual', 'wp_btn_undo', 'wp_btn_reset'];
        for (const id of ids) {
            const el = document.getElementById(id);
            if (el) el.disabled = busy;
        }
    }

    function refreshUI() {
        const settings = getSettings();
        const state = getChatState(false);

        const setChecked = (id, val) => {
            const el = document.getElementById(id);
            if (el) el.checked = Boolean(val);
        };
        const setValue = (id, val) => {
            const el = document.getElementById(id);
            if (el && document.activeElement !== el) el.value = val;
        };

        setChecked('wp_enabled', settings.enabled);
        setChecked('wp_inject_rules', settings.injectRules);
        setChecked('wp_include_intimate', settings.includeIntimateFields);
        setChecked('wp_strip_tags', settings.stripSyncBlockAfterSave);

        setValue('wp_origin_mode', settings.originMode);
        setValue('wp_isekai_origin_mode', settings.isekaiOriginMode);
        setValue('wp_isekai_custom', settings.isekaiCustomOrigin || '');
        setValue('wp_starting_tier_mode', settings.startingTierMode);
        setValue('wp_gender_mode', settings.genderMode);
        setValue('wp_personality_mode', settings.personalityMode);
        setValue('wp_entanglement_mode', settings.entanglementMode);
        setValue('wp_pacing_mode', settings.pacingMode);
        setValue('wp_pov_display_mode', settings.povDisplayMode);
        setValue('wp_sync_display_mode', settings.syncDisplayMode);
        setValue('wp_panel_display_mode', settings.panelDisplayMode);
        setValue('wp_sync_mode', settings.syncMode);
        setValue('wp_pov_words', settings.povWordCount);
        setValue('wp_inject_depth', settings.injectDepth);
        setValue('wp_silent_interval', settings.silentUpdateInterval);
        setValue('wp_max_chronicle', settings.maxChronicleItems);

        const hideIsekai = settings.originMode === 'native';
        const isekaiWrap = document.getElementById('wp_isekai_origin_wrap');
        if (isekaiWrap) isekaiWrap.classList.toggle('wp-hidden', hideIsekai);

        const customWrap = document.getElementById('wp_isekai_custom_wrap');
        if (customWrap) {
            customWrap.classList.toggle('wp-hidden', hideIsekai || settings.isekaiOriginMode !== 'custom');
        }

        const silentRow = document.getElementById('wp_silent_interval_wrap');
        if (silentRow) {
            silentRow.classList.toggle('wp-hidden', settings.syncMode !== 'silent_ai');
        }

        const badge = document.getElementById('wp_status_badge');
        const meta = document.getElementById('wp_status_meta');
        const editor = document.getElementById('wp_profile_editor');
        const editorBodyWrap = document.getElementById('wp_editor_body_wrap');
        const editorCollapseBar = document.getElementById('wp_editor_collapse_bar');
        const editorLockedNotice = document.getElementById('wp_editor_locked_notice');

        const active = hasActiveProtagonist(state);
        const panelMode = settings.panelDisplayMode;

        if (badge && meta) {
            if (panelMode === 'hide') {
                badge.textContent = active
                    ? '🔒 盲盒隐藏模式 · 世界主角已激活'
                    : '🔒 盲盒隐藏模式 · 等待选定世界主角';
                meta.textContent = active ? '后台实时同步中' : '开局自动选定';
            } else if (active) {
                const p = state.profile || {};
                const name = p.name || '已建档角色';
                const tags = [p.originType, p.startingTier, p.personalityType, p.entanglement]
                    .map(s => (s || '').trim())
                    .filter(Boolean);
                const suffix = tags.length > 0 ? `（${tags.join(' · ')}）` : '';
                badge.textContent = `当前主角：${name}${suffix}`;
                meta.textContent = state.bookName ? `已绑定：聊天世界书 #${state.entryUid ?? '?'}` : '待同步世界书';
            } else {
                badge.textContent = '当前聊天尚未选定世界主角';
                meta.textContent = '开局自动选定或点下方按钮';
            }
        }

        if (editorBodyWrap && editorCollapseBar && editorLockedNotice) {
            if (panelMode === 'hide') {
                editorBodyWrap.classList.add('wp-hidden');
                editorCollapseBar.classList.add('wp-hidden');
                editorLockedNotice.classList.remove('wp-hidden');
            } else if (panelMode === 'collapse') {
                editorLockedNotice.classList.add('wp-hidden');
                editorCollapseBar.classList.remove('wp-hidden');
                editorBodyWrap.classList.toggle('wp-hidden', !panelEditorExpandedInCollapseMode);
                editorCollapseBar.textContent = panelEditorExpandedInCollapseMode
                    ? '▼ 收起当前世界主角档案'
                    : '▶ 点击展开查看 / 编辑当前世界主角档案';
            } else {
                editorLockedNotice.classList.add('wp-hidden');
                editorCollapseBar.classList.add('wp-hidden');
                editorBodyWrap.classList.remove('wp-hidden');
            }
        }

        if (editor && document.activeElement !== editor) {
            editor.value = panelMode === 'hide' ? '' : (state?.rawText || '');
        }

        const undoBtn = document.getElementById('wp_btn_undo');
        if (undoBtn) {
            const count = state?.history?.length || 0;
            undoBtn.textContent = count > 0 ? `↩️ 回退上一版 (${count})` : '↩️ 回退上一版';
        }
    }

    function mountSettingsUI() {
        if (document.getElementById('world_protagonist_settings')) return;

        const container =
            document.getElementById('extensions_settings2') ||
            document.getElementById('extensions_settings');
        if (!container) return;

        const html = `
<div id="world_protagonist_settings" class="extension_container">
    <div class="inline-drawer">
        <div class="inline-drawer-toggle inline-drawer-header">
            <b>世界主角实时档案 (World Protagonist)</b>
            <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
        </div>
        <div class="inline-drawer-content">
            <div class="wp-status-bar">
                <span id="wp_status_badge" class="wp-status-badge">加载中…</span>
                <span id="wp_status_meta" class="wp-status-meta"></span>
            </div>

            <div class="wp-section">
                <label class="wp-checkbox-row">
                    <input id="wp_enabled" type="checkbox" />
                    <span>启用世界主角系统（每个聊天独立存档）</span>
                </label>
                <label class="wp-checkbox-row">
                    <input id="wp_inject_rules" type="checkbox" />
                    <span>由插件自动注入选角、命运纠缠、时间节奏与幕后经历规则</span>
                </label>
                <label class="wp-checkbox-row">
                    <input id="wp_include_intimate" type="checkbox" />
                    <span>包含亲密/私密设定（强欲望底色、性癖与性经历）</span>
                </label>
                <label class="wp-checkbox-row">
                    <input id="wp_strip_tags" type="checkbox" />
                    <span>写入世界书后自动清理消息内的同步标签（省 Token）</span>
                </label>
            </div>

            <div class="wp-sub-title">🎭 主角生成与命运牵引（由处境 × 性格 × 处事方式自然发展）</div>
            <div class="wp-grid">
                <div class="wp-field">
                    <label for="wp_origin_mode">开局选角来源</label>
                    <select id="wp_origin_mode" class="text_pole">
                        <option value="random">随机（原住民 / 意外来客）</option>
                        <option value="native">仅限世界原住民</option>
                        <option value="outsider">仅限意外来客（含穿越者）</option>
                    </select>
                </div>
                <div class="wp-field" id="wp_isekai_origin_wrap">
                    <label for="wp_isekai_origin_mode">穿越前所在（来客生效）</label>
                    <select id="wp_isekai_origin_mode" class="text_pole">
                        <option value="random">随机选择</option>
                        <option value="modern">现代都市 / 地球</option>
                        <option value="ancient">古代历史 / 武侠王朝</option>
                        <option value="xianxia">修仙 / 高武玄幻界</option>
                        <option value="western_fantasy">西幻 / 魔法与剑世界</option>
                        <option value="cyber_scifi">赛博朋克 / 星际科幻</option>
                        <option value="apocalypse">末世废土 / 无限流副本</option>
                        <option value="custom">自定义填写…</option>
                    </select>
                </div>
                <div class="wp-field wp-full-row wp-hidden" id="wp_isekai_custom_wrap">
                    <label for="wp_isekai_custom">自定义穿越前所在</label>
                    <input id="wp_isekai_custom" class="text_pole" type="text" placeholder="例如：维多利亚克苏鲁伦敦、大明嘉靖年间、星际佣兵团…" />
                </div>
                <div class="wp-field">
                    <label for="wp_starting_tier_mode">今世起点 / 阶层定位</label>
                    <select id="wp_starting_tier_mode" class="text_pole">
                        <option value="random">随机（三档随机抽选）</option>
                        <option value="high">高位权贵·显赫起点</option>
                        <option value="mid">中层立身·烟火常人</option>
                        <option value="low">微末寒门·孤身求生</option>
                    </select>
                </div>
                <div class="wp-field">
                    <label for="wp_gender_mode">主角性别倾向</label>
                    <select id="wp_gender_mode" class="text_pole">
                        <option value="random">随机（男女皆可）</option>
                        <option value="female">仅女性</option>
                        <option value="male">仅男性</option>
                    </select>
                </div>
                <div class="wp-field">
                    <label for="wp_personality_mode">主角性格模板</label>
                    <select id="wp_personality_mode" class="text_pole">
                        <option value="random">随机（五大性格随机抽选）</option>
                        <option value="cautious">稳健苟道·谨慎务实型</option>
                        <option value="witty">洒脱机智·烟火乐子人型</option>
                        <option value="ruthless">冷峻果决·枭雄野心型</option>
                        <option value="gallant">风流多情·倜傥撩人型</option>
                        <option value="arrogant_sharp">嚣张纨绔·外狂内缜型</option>
                        <option value="free">自由发挥（不限性格）</option>
                    </select>
                </div>
                <div class="wp-field">
                    <label for="wp_entanglement_mode">与 user 的命运纠缠度</label>
                    <select id="wp_entanglement_mode" class="text_pole">
                        <option value="random">随机（四档命运随机抽选）</option>
                        <option value="serendipity">随缘·命轨无常（可久别亦可常遇）</option>
                        <option value="light">轻度·尘缘浅交（各自独立偶交错）</option>
                        <option value="heavy">重度·因果相牵（关键节点频交织）</option>
                        <option value="inextricable">纠缠不清·宿命死结（难断牵引）</option>
                    </select>
                </div>
                <div class="wp-field wp-full-row">
                    <label for="wp_pacing_mode">剧情推进节奏（按故事时间）</label>
                    <select id="wp_pacing_mode" class="text_pole">
                        <option value="standard">标准小说节奏（张弛有度）</option>
                        <option value="compact">紧凑推进节奏（事件偏密）</option>
                        <option value="relaxed">舒缓写实节奏（侧重日常沉淀）</option>
                    </select>
                </div>
            </div>

            <div class="wp-sub-title">👁️ 显示 / 折叠 / 防剧透隐藏设置（切换即时生效）</div>
            <div class="wp-grid">
                <div class="wp-field">
                    <label for="wp_pov_display_mode">聊天内 200 字幕后经历 (&lt;protagonist_pov&gt;)</label>
                    <select id="wp_pov_display_mode" class="text_pole">
                        <option value="show">直接显示</option>
                        <option value="collapse">折叠收起（点击可展开）</option>
                        <option value="hide">完全隐藏（无法查看）</option>
                    </select>
                </div>
                <div class="wp-field">
                    <label for="wp_sync_display_mode">聊天内建档/更新同步块</label>
                    <select id="wp_sync_display_mode" class="text_pole">
                        <option value="collapse">折叠收起（默认）</option>
                        <option value="show">直接展开显示</option>
                        <option value="hide">完全隐藏（无法查看）</option>
                    </select>
                </div>
                <div class="wp-field wp-full-row">
                    <label for="wp_panel_display_mode">本面板主角信息与档案编辑框</label>
                    <select id="wp_panel_display_mode" class="text_pole">
                        <option value="show">直接显示（可查看与编辑）</option>
                        <option value="collapse">折叠收起（点击可展开）</option>
                        <option value="hide">完全隐藏（盲盒防剧透，无法查看）</option>
                    </select>
                </div>
            </div>

            <div class="wp-sub-title">⚙️ 同步与高级参数</div>
            <div class="wp-grid">
                <div class="wp-field">
                    <label for="wp_sync_mode">档案实时更新模式</label>
                    <select id="wp_sync_mode" class="text_pole">
                        <option value="tag">折叠标签同步（零额外费用）</option>
                        <option value="silent_ai">后台 AI 静默总结（正文零标签）</option>
                        <option value="manual">仅手动按钮更新</option>
                    </select>
                </div>
                <div class="wp-field">
                    <label for="wp_pov_words">幕后经历目标字数</label>
                    <input id="wp_pov_words" class="text_pole" type="number" min="80" max="600" step="10" />
                </div>
                <div class="wp-field">
                    <label for="wp_inject_depth">规则注入深度 (@D)</label>
                    <input id="wp_inject_depth" class="text_pole" type="number" min="0" max="10" step="1" />
                </div>
                <div class="wp-field">
                    <label for="wp_max_chronicle">经历时间线保留条数</label>
                    <input id="wp_max_chronicle" class="text_pole" type="number" min="2" max="20" step="1" />
                </div>
                <div class="wp-field" id="wp_silent_interval_wrap">
                    <label for="wp_silent_interval">静默总结频率（每 N 轮）</label>
                    <input id="wp_silent_interval" class="text_pole" type="number" min="1" max="10" step="1" />
                </div>
            </div>

            <div class="wp-btn-row">
                <button id="wp_btn_roll" class="menu_button" type="button" title="立即调用当前模型选定一名世界主角并写入聊天世界书">🎲 立即选角建档</button>
                <button id="wp_btn_sync_now" class="menu_button" type="button" title="立即调用当前模型根据最新剧情更新主角世界书档案">🔄 同步最新剧情</button>
            </div>
            <div class="wp-btn-row">
                <button id="wp_btn_undo" class="menu_button" type="button" title="恢复到上一次更新前的档案版本">↩️ 回退上一版</button>
                <button id="wp_btn_reset" class="menu_button" type="button" title="停用旧档案条目并重置当前聊天的世界主角">🗑️ 重置本局主角</button>
            </div>

            <div class="wp-section">
                <button id="wp_editor_collapse_bar" class="menu_button wp-full-btn wp-hidden" type="button">
                    ▶ 点击展开查看 / 编辑当前世界主角档案
                </button>
                <div id="wp_editor_locked_notice" class="wp-locked-notice wp-hidden">
                    🔒 当前处于「完全隐藏（盲盒防剧透）」模式，无法查看主角详情与档案内容。后台仍会实时维护并写入世界书；随时将上方「本面板主角信息与档案编辑框」切回「直接显示」或「折叠收起」即可揭晓。
                </div>
                <div id="wp_editor_body_wrap">
                    <label for="wp_profile_editor" style="display:block;font-size:0.85em;margin-bottom:4px;opacity:0.9;">
                        当前世界主角档案（可随时手动修改并写回世界书）
                    </label>
                    <textarea id="wp_profile_editor" class="text_pole wp-textarea" placeholder="尚未建档。开始对话首轮会自动选角建档，或直接点击上方「🎲 立即选角建档」。"></textarea>
                    <div class="wp-btn-row">
                        <button id="wp_btn_save_manual" class="menu_button" type="button">💾 保存手动修改并写入世界书</button>
                    </div>
                </div>
                <div class="wp-hint">
                    提示：档案会自动写入当前对话专属的「聊天世界书（Chat Lore）」并设为蓝灯常驻。异地经历由 &lt;protagonist_pov&gt; 标签包裹，相遇时直接融入正文；隐藏仅在界面不可见，原文仍保留给 AI 作为上下文记忆不断档。
                </div>
            </div>
        </div>
    </div>
</div>`;

        container.insertAdjacentHTML('beforeend', html);

        const bindChange = (id, handler) => {
            const el = document.getElementById(id);
            if (el) el.addEventListener('change', handler);
        };

        bindChange('wp_enabled', (e) => {
            getSettings().enabled = e.target.checked;
            saveSettings();
            updatePromptInjection();
        });
        bindChange('wp_inject_rules', (e) => {
            getSettings().injectRules = e.target.checked;
            saveSettings();
            updatePromptInjection();
        });
        bindChange('wp_include_intimate', (e) => {
            getSettings().includeIntimateFields = e.target.checked;
            saveSettings();
            updatePromptInjection();
        });
        bindChange('wp_strip_tags', (e) => {
            getSettings().stripSyncBlockAfterSave = e.target.checked;
            saveSettings();
        });
        bindChange('wp_origin_mode', (e) => {
            getSettings().originMode = e.target.value;
            saveSettings();
            updatePromptInjection();
            refreshUI();
        });
        bindChange('wp_isekai_origin_mode', (e) => {
            getSettings().isekaiOriginMode = e.target.value;
            saveSettings();
            updatePromptInjection();
            refreshUI();
        });
        const customInput = document.getElementById('wp_isekai_custom');
        if (customInput) {
            customInput.addEventListener('input', (e) => {
                getSettings().isekaiCustomOrigin = e.target.value;
                saveSettings();
                updatePromptInjection();
            });
        }
        bindChange('wp_starting_tier_mode', (e) => {
            getSettings().startingTierMode = e.target.value;
            saveSettings();
            updatePromptInjection();
        });
        bindChange('wp_gender_mode', (e) => {
            getSettings().genderMode = e.target.value;
            saveSettings();
            updatePromptInjection();
        });
        bindChange('wp_personality_mode', (e) => {
            getSettings().personalityMode = e.target.value;
            saveSettings();
            updatePromptInjection();
        });
        bindChange('wp_entanglement_mode', (e) => {
            getSettings().entanglementMode = e.target.value;
            saveSettings();
            updatePromptInjection();
        });
        bindChange('wp_pacing_mode', (e) => {
            getSettings().pacingMode = e.target.value;
            saveSettings();
            updatePromptInjection();
        });
        bindChange('wp_pov_display_mode', (e) => {
            getSettings().povDisplayMode = e.target.value;
            saveSettings();
            applyMessageVisibility();
        });
        bindChange('wp_sync_display_mode', (e) => {
            getSettings().syncDisplayMode = e.target.value;
            saveSettings();
            applyMessageVisibility();
        });
        bindChange('wp_panel_display_mode', (e) => {
            getSettings().panelDisplayMode = e.target.value;
            if (e.target.value !== 'collapse') {
                panelEditorExpandedInCollapseMode = false;
            }
            saveSettings();
            refreshUI();
        });
        bindChange('wp_sync_mode', (e) => {
            getSettings().syncMode = e.target.value;
            saveSettings();
            updatePromptInjection();
            refreshUI();
        });
        bindChange('wp_pov_words', (e) => {
            getSettings().povWordCount = Math.max(80, Math.min(600, Number(e.target.value) || 200));
            saveSettings();
            updatePromptInjection();
        });
        bindChange('wp_inject_depth', (e) => {
            getSettings().injectDepth = Math.max(0, Math.min(10, Number(e.target.value) || 1));
            saveSettings();
            updatePromptInjection();
        });
        bindChange('wp_silent_interval', (e) => {
            getSettings().silentUpdateInterval = Math.max(1, Math.min(10, Number(e.target.value) || 1));
            saveSettings();
        });
        bindChange('wp_max_chronicle', (e) => {
            getSettings().maxChronicleItems = Math.max(2, Math.min(20, Number(e.target.value) || 8));
            saveSettings();
        });

        document.getElementById('wp_editor_collapse_bar')?.addEventListener('click', () => {
            panelEditorExpandedInCollapseMode = !panelEditorExpandedInCollapseMode;
            refreshUI();
        });

        document.getElementById('wp_btn_roll')?.addEventListener('click', () => rollNewProtagonistViaAI());
        document.getElementById('wp_btn_sync_now')?.addEventListener('click', () => silentUpdateProtagonistViaAI());
        document.getElementById('wp_btn_save_manual')?.addEventListener('click', () => saveManualProfileFromUI());
        document.getElementById('wp_btn_undo')?.addEventListener('click', () => undoLastProfileSnapshot());
        document.getElementById('wp_btn_reset')?.addEventListener('click', () => resetCurrentChatProtagonist());
    }

    function registerSlashCommands() {
        const ctx = getCtx();
        if (!ctx?.SlashCommandParser || !ctx?.SlashCommand) return;
        try {
            ctx.SlashCommandParser.addCommandObject(ctx.SlashCommand.fromProps({
                name: 'wp-roll',
                callback: async () => {
                    await rollNewProtagonistViaAI();
                    return '';
                },
                helpString: '立即为当前对话选定一名世界主角并写入聊天世界书。',
            }));

            ctx.SlashCommandParser.addCommandObject(ctx.SlashCommand.fromProps({
                name: 'wp-sync',
                callback: async () => {
                    await silentUpdateProtagonistViaAI();
                    return '';
                },
                helpString: '立即根据最新剧情同步更新当前世界主角的世界书档案。',
            }));
        } catch (err) {
            console.warn('[WorldProtagonist] registerSlashCommands skipped:', err);
        }
    }

    function bindEvents() {
        const ctx = getCtx();
        if (!ctx?.eventSource || !ctx?.event_types) return;
        const { eventSource, event_types } = ctx;

        const onChatChanged = () => {
            panelEditorExpandedInCollapseMode = false;
            updatePromptInjection();
            refreshUI();
            setTimeout(() => applyMessageVisibility(), 150);
        };

        if (event_types.CHAT_CHANGED) {
            eventSource.on(event_types.CHAT_CHANGED, onChatChanged);
        }
        if (event_types.MESSAGE_RECEIVED) {
            eventSource.on(event_types.MESSAGE_RECEIVED, (mesId) => {
                return handleAssistantMessage(mesId, { isEditOrSwipe: false });
            });
        }
        if (event_types.MESSAGE_SWIPED) {
            eventSource.on(event_types.MESSAGE_SWIPED, (mesId) => {
                return handleAssistantMessage(mesId, { isEditOrSwipe: true });
            });
        }
        if (event_types.MESSAGE_EDITED) {
            eventSource.on(event_types.MESSAGE_EDITED, (mesId) => {
                return handleAssistantMessage(mesId, { isEditOrSwipe: true });
            });
        }
        if (event_types.CHARACTER_MESSAGE_RENDERED) {
            eventSource.on(event_types.CHARACTER_MESSAGE_RENDERED, (mesId) => {
                applyMessageVisibility(mesId);
            });
        }
    }

    function init() {
        if (initialized) return;
        const ctx = getCtx();
        if (!ctx) {
            setTimeout(init, 300);
            return;
        }
        initialized = true;
        getSettings();
        mountSettingsUI();
        registerSlashCommands();
        bindEvents();
        updatePromptInjection();
        refreshUI();
        setTimeout(() => applyMessageVisibility(), 250);
        console.log('[WorldProtagonist] v1.4.0 插件初始化完成');
    }

    if (typeof globalThis.jQuery === 'function') {
        globalThis.jQuery(() => init());
    } else if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
