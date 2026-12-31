/**
 * 世界主角实时档案 (World Protagonist) - SillyTavern Third-Party Extension
 *
 * 核心功能：
 * 1. 开局自动/一键选定一名除 {{user}} 以外的角色作为「世界主角」（原住民或意外来客），写入当前聊天专属世界书（蓝灯常驻）。
 * 2. 每轮自动在正文末尾附加约 200 字的主角实时幕后经历；若主角与 {{user}} 处于同一场景则自动省略。
 * 3. 每轮回复后实时解析并合并更新主角的位置、状态、持有资源、关系、主线进展与经历时间线，即时写回聊天世界书。
 * 4. 支持「折叠标签零额外费用同步」「后台 AI 静默总结」「纯手动编辑」三种模式，支持历史快照一键回退。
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
        originMode: 'random', // 'random' | 'native' | 'outsider'
        archetypeMode: 'random', // 'random' | 'progression' | 'antihero' | 'prophet' | 'free'
        povWordCount: 200,
        injectDepth: 1,
        syncMode: 'tag', // 'tag' | 'silent_ai' | 'manual'
        silentUpdateInterval: 1,
        stripSyncBlockAfterSave: false,
        maxChronicleItems: 8,
    });

    const ARCHETYPE_DEFS = Object.freeze({
        progression: {
            label: '底层破局·升级掌控型',
            rule: '【底层破局·升级掌控型】：开局处于弱势、被轻视或身处绝境，凭韧性、机缘、独特天赋或吃透底层规则步步破局、积攒筹码，打破资源与阶层壁垒；讲究算清账、靠自己稳步变强，绝不靠无脑嘴炮或天降光环。',
        },
        antihero: {
            label: '清醒利己·道德灰区型',
            rule: '【清醒利己·道德灰区型】：不圣母、不轻易交心、重视利弊权衡与底牌留存；可偏稳健苟道发育，也可带锋芒、狠辣或偏执手腕，在残酷世界里靠清醒头脑与布局谋求生路与主导权。',
        },
        prophet: {
            label: '先知·局外人破局型',
            rule: '【先知·局外人破局型】：手握某种“世界之外的视角”（如前世记忆/重生、残缺剧本/预知片段、现代或异世知识、或外来者隐秘情报）；前期善用信息差避险牟利、提前落子，中后期因蝴蝶效应导致既定轨迹偏离失控而被迫在未知局势中硬扛破局。',
        },
    });

    function getArchetypeInstruction(mode) {
        if (mode === 'progression' || mode === 'antihero' || mode === 'prophet') {
            return `主角流派必须采用 ${ARCHETYPE_DEFS[mode].rule}`;
        }
        if (mode === 'free') {
            return '主角流派不限，可根据当前世界观氛围自由塑造最贴合的独立主角人格。';
        }
        return [
            '主角流派须从以下三大主流流派中【自然随机选定 1 种】作为核心底色（切勿三者混杂，须特征鲜明）：',
            `  - ${ARCHETYPE_DEFS.progression.rule}`,
            `  - ${ARCHETYPE_DEFS.antihero.rule}`,
            `  - ${ARCHETYPE_DEFS.prophet.rule}`,
        ].join('\n');
    }

    const FIELD_ORDER = [
        { key: 'name', label: '姓名', aliases: ['姓名', '名字', '角色名', '主角名'] },
        { key: 'originType', label: '身份类型', aliases: ['身份类型', '来源类型', '来源', '类型'] },
        { key: 'archetype', label: '主角流派', aliases: ['主角流派', '流派', '主角类型', '成长流派', '流派模板'] },
        { key: 'background', label: '身份背景', aliases: ['身份背景', '背景', '身世', '身份'] },
        { key: 'appearance', label: '外貌特征', aliases: ['外貌特征', '外貌', '形象'] },
        { key: 'personality', label: '性格与核心执念', aliases: ['性格与核心执念', '性格特点', '性格', '核心执念'] },
        { key: 'abilities', label: '能力与持有资源', aliases: ['能力与持有资源', '能力与资源', '能力', '持有物品', '持有资源', '装备与资源'] },
        { key: 'location', label: '当前位置', aliases: ['当前位置', '初始位置', '所在地点', '地点', '位置'] },
        { key: 'status', label: '当前状态与处境', aliases: ['当前状态与处境', '初始位置与开局处境', '当前状态', '当前处境', '状态', '处境'] },
        { key: 'relationships', label: '关键人际与势力', aliases: ['关键人际与势力', '关键人际', '人际关系', '人际与势力', '势力关系'] },
        { key: 'goal', label: '独立主线目标', aliases: ['独立主线目标', '主线目标与进展', '主线目标', '当前目标', '目标'] },
        { key: 'intersection', label: '与世界局势的潜在交集', aliases: ['与世界局势的潜在交集', '与世界的潜在交集', '潜在交集', '交集伏笔'] },
    ];

    const CHRONICLE_ALIASES = ['新增经历', '本轮经历', '最新经历', '最新动态', '近期经历', '大事记'];

    let isInternalGenerating = false;
    let isSyncInProgress = false;
    let initialized = false;

    /**
     * 安全获取 SillyTavern 上下文
     */
    function getCtx() {
        return globalThis.SillyTavern?.getContext?.() ?? null;
    }

    /**
     * 显示通知
     */
    function notify(type, message) {
        const prefix = '[世界主角] ';
        if (globalThis.toastr && typeof globalThis.toastr[type] === 'function') {
            globalThis.toastr[type](message, '世界主角实时档案');
        } else {
            console.log(`${prefix}[${type}] ${message}`);
        }
    }

    /**
     * 读取并补全扩展全局设置
     */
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

    /**
     * 创建空白主角数据结构
     */
    function createEmptyProfile() {
        return {
            name: '',
            originType: '',
            archetype: '',
            background: '',
            appearance: '',
            personality: '',
            abilities: '',
            location: '',
            status: '',
            relationships: '',
            goal: '',
            intersection: '',
            chronicle: [],
        };
    }

    /**
     * 读取当前聊天的元数据状态（严禁缓存 chatMetadata 引用，始终实时从 getContext 获取）
     */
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
        if (state && !state.profile) {
            state.profile = createEmptyProfile();
        }
        if (state && !Array.isArray(state.profile.chronicle)) {
            state.profile.chronicle = [];
        }
        if (state && !Array.isArray(state.history)) {
            state.history = [];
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

    /**
     * 将结构化档案序列化为整洁的世界书条目正文
     */
    function formatProfileToText(profile) {
        const lines = ['【世界主角档案】'];
        for (const field of FIELD_ORDER) {
            const val = (profile[field.key] || '').trim();
            if (val) {
                lines.push(`${field.label}：${val}`);
            }
        }
        const chronicle = Array.isArray(profile.chronicle)
            ? profile.chronicle.map(s => String(s).trim()).filter(Boolean)
            : [];
        if (chronicle.length > 0) {
            lines.push('近期经历时间线：');
            chronicle.forEach((item, idx) => {
                lines.push(`${idx + 1}. ${item}`);
            });
        }
        return lines.join('\n');
    }

    /**
     * 从文本块中解析结构化字段（支持全量建档和增量更新，兼容中英文冒号与 Markdown 加粗）
     */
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
            .replace(/\r\n/g, '\n')
            .trim();

        if (!cleaned) return result;

        // 建立别名 -> 目标字段映射
        const aliasMap = new Map();
        for (const f of FIELD_ORDER) {
            for (const alias of f.aliases) {
                aliasMap.set(alias, f.key);
            }
        }
        const chronicleSet = new Set(CHRONICLE_ALIASES);

        const lines = cleaned.split('\n');
        let currentSection = null; // null | 'chronicle' | fieldKey

        for (let rawLine of lines) {
            const line = rawLine.trim();
            if (!line) continue;
            if (/^【世界主角档案】$/.test(line) || /^---+$/.test(line)) continue;

            // 去除开头的无序/有序列表符和加粗符号以识别字段名
            const normalized = line
                .replace(/^[-*•]\s*/, '')
                .replace(/^\*\*(.+?)\*\*/, '$1');

            const colonMatch = normalized.match(/^([^：:\n]{2,16})[：:]\s*(.*)$/);
            if (colonMatch) {
                const rawKey = colonMatch[1].replace(/\*/g, '').trim();
                const val = colonMatch[2].replace(/^\*\*\s*/, '').replace(/\s*\*\*$/, '').trim();

                if (chronicleSet.has(rawKey) || rawKey === '近期经历时间线') {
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
            }

            // 续行处理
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

    /**
     * 将快照压入撤销栈
     */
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

    /**
     * 将解析出的全量或增量数据合并进当前聊天状态
     */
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

    /**
     * 从 AI 消息中提取建档块或更新块
     */
    function extractSyncBlocks(messageText) {
        if (!messageText || typeof messageText !== 'string') {
            return { profileBlock: null, updateBlock: null };
        }

        let profileBlock = null;
        let updateBlock = null;

        // 1. 匹配 <world_protagonist_profile>...</world_protagonist_profile>
        const xmlProfile = messageText.match(/<world_protagonist_profile>([\s\S]*?)<\/world_protagonist_profile>/i);
        if (xmlProfile) {
            profileBlock = { fullMatch: xmlProfile[0], inner: xmlProfile[1].trim() };
        }

        // 2. 匹配 <details><summary>...世界主角建档...</summary>...</details>
        if (!profileBlock) {
            const detailsProfile = messageText.match(/<details[^>]*>\s*<summary[^>]*>[^<]*世界主角(?:建档|初始档案|档案建立)[^<]*<\/summary>([\s\S]*?)<\/details>/i);
            if (detailsProfile) {
                profileBlock = { fullMatch: detailsProfile[0], inner: detailsProfile[1].trim() };
            }
        }

        // 3. 匹配 <world_protagonist_update>...</world_protagonist_update>
        const xmlUpdate = messageText.match(/<world_protagonist_update>([\s\S]*?)<\/world_protagonist_update>/i);
        if (xmlUpdate) {
            updateBlock = { fullMatch: xmlUpdate[0], inner: xmlUpdate[1].trim() };
        }

        // 4. 匹配 <details><summary>...世界主角档案更新...</summary>...</details>
        if (!updateBlock) {
            const detailsUpdate = messageText.match(/<details[^>]*>\s*<summary[^>]*>[^<]*世界主角(?:档案更新|状态更新|档案同步)[^<]*<\/summary>([\s\S]*?)<\/details>/i);
            if (detailsUpdate) {
                updateBlock = { fullMatch: detailsUpdate[0], inner: detailsUpdate[1].trim() };
            }
        }

        return { profileBlock, updateBlock };
    }

    /**
     * 安全执行 SillyTavern 斜杠命令
     */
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

    /**
     * 确保当前聊天绑定了专属的聊天世界书（Chat Lore），避免不同存档之间互相覆盖
     */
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

    /**
     * 构造标准的 SillyTavern World Info 条目对象
     */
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
            position: 1, // After Char Defs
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

    /**
     * 将当前聊天的世界主角档案实时写入/更新到聊天专属世界书（蓝灯常驻）
     */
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

        // 优先使用原生 loadWorldInfo + saveWorldInfo API（速度快、支持多行与特殊字符且可即时刷新编辑器）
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

        // 兜底方案：通过斜杠命令写入（兼容极老版本 ST）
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
     * 构造并更新动态注入到提示词中的规则
     */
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

        let originRule = '身份来源从「世界原住民」（本世界原本存在的人物或本土角色）或「意外来客」（外来者/穿越者/突发闯入者）中自然随机二选一。';
        if (settings.originMode === 'native') {
            originRule = '身份来源必须选择「世界原住民」（当前世界原本存在的人物或本土角色），不要选择意外来客。';
        } else if (settings.originMode === 'outsider') {
            originRule = '身份来源必须选择「意外来客」（来自异界、远方或突发闯入本世界的外来者），并给出合理融入当前世界观的抵达契机。';
        }

        const archetypeRule = getArchetypeInstruction(settings.archetypeMode);
        const parts = [];

        if (!active) {
            parts.push(
                '【世界主角系统 · 开局建档指令】',
                '当前世界尚未选定「世界主角」。你必须在本轮回复中从除 {{user}} 以外的人物里选定 1 名角色作为本世界的「世界主角」：',
                `1. ${originRule}`,
                `2. ${archetypeRule}`,
                '3. 不得选择 {{user}}；须具备独立人格、鲜明性格与缺陷、贴合世界观的能力资源与可持续推进的独立主线目标，严禁塑造成无脑圣母或围着 {{user}} 转的工具人。',
                '4. 在本轮正文结束后，按以下可折叠格式输出完整初始档案（插件会自动提取并写入世界书）：',
                '<details><summary>【世界主角建档】</summary>',
                '姓名：',
                '身份类型：世界原住民 / 意外来客',
                '主角流派：底层破局·升级掌控型 / 清醒利己·道德灰区型 / 先知·局外人破局型',
                '身份背景：',
                '外貌特征：',
                '性格与核心执念：',
                '能力与持有资源：',
                '当前位置：',
                '当前状态与处境：',
                '关键人际与势力：',
                '独立主线目标：',
                '与世界局势的潜在交集：',
                '新增经历：',
                '</details>',
            );
        } else {
            const protagName = state.profile?.name || '世界主角';
            const protagArchetype = (state.profile?.archetype || '').trim();
            const archetypeHint = protagArchetype
                ? `；行文与抉择必须持续贴合其「${protagArchetype}」的核心行为逻辑与爽感/张力`
                : '';
            parts.push(
                `【世界主角系统 · 每轮叙事与实时同步（当前主角：${protagName}${protagArchetype ? ` · ${protagArchetype}` : ''}）】`,
                `当前世界主角已锁定并载入世界书，严禁重新选角或替换主角；严格遵循世界书中的【世界主角档案】并保持连续性${archetypeHint}。`,
            );
        }

        parts.push(
            '',
            '【每轮幕后经历规则（强制执行）】',
            '1. 同场豁免判定（最高优先级）：若本轮正文中「世界主角」已与 {{user}} 处于同一场景（同处一地、彼此在场、同行、交谈、交战或直接交互），则【完全不要】输出幕后经历段落，也严禁写出“因同场故省略”之类的说明。',
            `2. 异地幕后描写：若「世界主角」本轮未与 {{user}} 同处一场景，必须在正文末尾用分隔线 \`---\` 隔开，以 \`【世界主角 · 角色名】\` 为标题，用约 ${targetWords} 字（${minWords}~${maxWords}字）的小说化笔触描写他在同一时间线下的实时经历、行动、遭遇或心理暗流，推进其独立主线。`,
        );

        if (active && settings.syncMode === 'tag') {
            parts.push(
                '',
                '【实时档案更新规则（仅变动项）】',
                '若本轮剧情（含正文同场互动或末尾幕后经历）导致世界主角的位置、状态、持有资源、关键人际、主线目标发生变动，或产生了值得记录的新经历，请在整条回复最末尾附加以下折叠块（未变动的字段可省略；若本轮完全无任何变化则不输出此块）：',
                '<details><summary>【世界主角档案更新】</summary>',
                '当前位置：（如有变化填写）',
                '当前状态与处境：（如有变化填写）',
                '能力与持有资源：（如有增减变化填写）',
                '关键人际与势力：（如有变化填写）',
                '独立主线目标：（如有推进变化填写）',
                '新增经历：（用1句精炼的话概括本轮新发生的关键事件）',
                '</details>',
            );
        }

        const promptText = parts.join('\n');
        ctx.setExtensionPrompt(PROMPT_KEY, promptText, posInChat, Number(settings.injectDepth) || 1, false, roleSystem);
    }

    /**
     * 使用后台静默生成（generateQuietPrompt）一键选定主角并写入世界书
     */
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
        let originHint = '身份类型从「世界原住民」或「意外来客」中自然随机二选一';
        if (settings.originMode === 'native') {
            originHint = '身份类型必须为「世界原住民」（当前世界原本存在的人物或本土角色）';
        } else if (settings.originMode === 'outsider') {
            originHint = '身份类型必须为「意外来客」（外来者/穿越者/突发闯入本世界的异乡人）';
        }

        const archetypeHint = getArchetypeInstruction(settings.archetypeMode);

        const quietPrompt = [
            '请根据当前世界观、角色卡设定、已启用世界书与现有聊天内容，选定一名除 {{user}} 以外的角色作为本局的「世界主角」。',
            `1. ${originHint}。`,
            `2. ${archetypeHint}`,
            '3. 必须拥有独立于 {{user}} 的性格、缺陷、能力资源与独立主线目标，有“活人感”和真实代价，不围着 {{user}} 转。',
            '请只输出标准纯文本人物档案，不要输出任何开场白、解释或多余对话，严格使用以下字段逐行输出：',
            '【世界主角档案】',
            '姓名：',
            '身份类型：世界原住民 / 意外来客',
            '主角流派：底层破局·升级掌控型 / 清醒利己·道德灰区型 / 先知·局外人破局型',
            '身份背景：',
            '外貌特征：',
            '性格与核心执念：',
            '能力与持有资源：',
            '当前位置：',
            '当前状态与处境：',
            '关键人际与势力：',
            '独立主线目标：',
            '与世界局势的潜在交集：',
            '新增经历：',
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
                notify('success', `已选定世界主角「${state.profile.name || '已建档'}」并写入聊天世界书！`);
            }
        } catch (err) {
            console.error('[WorldProtagonist] rollNewProtagonistViaAI error:', err);
            notify('error', `选角生成失败：${err?.message || err}`);
        } finally {
            isInternalGenerating = false;
            setButtonsBusy(false);
        }
    }

    /**
     * 使用后台静默生成（generateQuietPrompt）根据最新剧情增量更新世界主角档案
     */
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

        const currentProfileText = state.rawText || formatProfileToText(state.profile);
        let snippet = latestMessageText;
        if (!snippet && Array.isArray(ctx.chat) && ctx.chat.length > 0) {
            const recent = ctx.chat.slice(-4).map(m => `${m.name || (m.is_user ? 'User' : 'AI')}: ${m.mes}`).join('\n\n');
            snippet = recent;
        }

        const quietPrompt = [
            '你是世界书档案维护助手。请根据【现有世界主角档案】和【最新剧情片段】，提取世界主角在最新一轮中发生的状态与经历变化。',
            '注意：仅当主角的位置、状态/伤势、能力资源、关键人际、主线目标或经历确实发生变化时才填写对应字段；无变化的字段直接省略。如果本轮完全没有任何与世界主角相关的变化，请只回复「无变化」。',
            '禁止输出任何解释、寒暄或多余文字，仅按以下格式输出有变动的行：',
            '当前位置：',
            '当前状态与处境：',
            '能力与持有资源：',
            '关键人际与势力：',
            '独立主线目标：',
            '新增经历：（用1句精炼的话总结本轮关键新动态）',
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
                notify('info', `主角「${state.profile.name || '世界主角'}」本轮档案无变动。`);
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
                notify('success', `已实时更新「${state.profile.name || '世界主角'}」的世界书档案！`);
            }
        } catch (err) {
            console.error('[WorldProtagonist] silentUpdateProtagonistViaAI error:', err);
            notify('error', `后台档案同步失败：${err?.message || err}`);
        } finally {
            isInternalGenerating = false;
            setButtonsBusy(false);
        }
    }

    /**
     * 美化聊天气泡中已渲染的折叠同步块
     */
    function styleRenderedDetails(mesId) {
        try {
            const selector = mesId !== undefined ? `.mes[mesid="${mesId}"] .mes_text details` : '.mes .mes_text details';
            document.querySelectorAll(selector).forEach(el => {
                const summary = el.querySelector('summary')?.textContent || '';
                if (/世界主角(?:建档|初始档案|档案建立|档案更新|状态更新|档案同步)/.test(summary)) {
                    el.classList.add('wp-sync-details');
                }
            });
        } catch {
            // 忽略 DOM 美化错误
        }
    }

    /**
     * 处理收到 / 重骰 / 编辑 AI 消息后的实时同步
     */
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

        styleRenderedDetails(index);

        const state = getChatState(true);
        if (!state) return;

        // 防止同一条消息重复自动触发（手动编辑/重骰除外）
        if (!isEditOrSwipe && state.lastSyncedMesId === index && settings.syncMode !== 'manual') {
            return;
        }

        const { profileBlock, updateBlock } = extractSyncBlocks(msg.mes);

        isSyncInProgress = true;
        try {
            let didUpdate = false;

            // 1. 只要检测到明确建档块（无论何种模式），优先解析并写入世界书
            if (profileBlock) {
                const parsed = parseFieldsFromText(profileBlock.inner);
                if (parsed.hasAnyField) {
                    applyParsedDataToState(state, parsed, true);
                    didUpdate = true;
                }
            }

            // 2. 检测到增量更新块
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

                // 可选：同步完成后从消息原文移除更新标签以节省 Token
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

                if (ok) {
                    const actionLabel = profileBlock ? '建档并写入' : '实时更新';
                    notify('success', `已${actionLabel}「${state.profile.name || '世界主角'}」的世界书档案`);
                }
                return;
            }

            // 3. 若处于「后台 AI 静默总结模式」且本条消息未带标签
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

    /**
     * 手动保存面板编辑框中的文本到世界书
     */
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

    /**
     * 回退到上一版档案快照
     */
    async function undoLastProfileSnapshot() {
        const state = getChatState(false);
        if (!state || !Array.isArray(state.history) || state.history.length === 0) {
            notify('info', '没有可回退的历史档案快照。');
            return;
        }

        const prev = state.history.pop();
        state.profile = prev.profile || createEmptyProfile();
        state.rawText = prev.rawText || formatProfileToText(state.profile);

        const ok = await syncStateToWorldInfo(state);
        updatePromptInjection();
        refreshUI();
        if (ok) {
            notify('success', '已回退至上一版世界主角档案并写回世界书。');
        }
    }

    /**
     * 重置当前聊天的世界主角绑定（不删除世界书文件，仅重置状态并在世界书条目中停用旧条目）
     */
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

    /**
     * 刷新设置面板显示状态
     */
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
        setValue('wp_origin_mode', settings.originMode);
        setValue('wp_archetype_mode', settings.archetypeMode);
        setValue('wp_sync_mode', settings.syncMode);
        setValue('wp_pov_words', settings.povWordCount);
        setValue('wp_inject_depth', settings.injectDepth);
        setValue('wp_silent_interval', settings.silentUpdateInterval);
        setValue('wp_max_chronicle', settings.maxChronicleItems);
        setChecked('wp_strip_tags', settings.stripSyncBlockAfterSave);

        const silentRow = document.getElementById('wp_silent_interval_wrap');
        if (silentRow) {
            silentRow.classList.toggle('wp-hidden', settings.syncMode !== 'silent_ai');
        }

        const badge = document.getElementById('wp_status_badge');
        const meta = document.getElementById('wp_status_meta');
        const editor = document.getElementById('wp_profile_editor');

        if (badge && meta) {
            if (hasActiveProtagonist(state)) {
                const name = state.profile?.name || '已建档角色';
                const tags = [state.profile?.originType, state.profile?.archetype]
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

        if (editor && document.activeElement !== editor) {
            editor.value = state?.rawText || '';
        }

        const undoBtn = document.getElementById('wp_btn_undo');
        if (undoBtn) {
            const count = state?.history?.length || 0;
            undoBtn.textContent = count > 0 ? `↩️ 回退上一版 (${count})` : '↩️ 回退上一版';
        }
    }

    /**
     * 挂载设置 UI 到 SillyTavern 扩展抽屉
     */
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
                    <span>由插件自动注入选角与每轮幕后经历规则</span>
                </label>
                <label class="wp-checkbox-row">
                    <input id="wp_strip_tags" type="checkbox" />
                    <span>写入世界书后自动清理消息内的同步标签（省 Token）</span>
                </label>
            </div>

            <div class="wp-grid">
                <div class="wp-field">
                    <label for="wp_origin_mode">开局选角来源</label>
                    <select id="wp_origin_mode" class="text_pole">
                        <option value="random">随机（原住民 / 意外来客）</option>
                        <option value="native">仅限世界原住民</option>
                        <option value="outsider">仅限意外来客</option>
                    </select>
                </div>
                <div class="wp-field">
                    <label for="wp_archetype_mode">主角流派模板</label>
                    <select id="wp_archetype_mode" class="text_pole">
                        <option value="random">随机（三大主流随机抽选）</option>
                        <option value="progression">底层破局·升级掌控型</option>
                        <option value="antihero">清醒利己·道德灰区型</option>
                        <option value="prophet">先知·局外人破局型</option>
                        <option value="free">自由发挥（不限流派）</option>
                    </select>
                </div>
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
                <label for="wp_profile_editor" style="display:block;font-size:0.85em;margin-bottom:4px;opacity:0.9;">
                    当前世界主角档案（可随时手动修改并写回世界书）
                </label>
                <textarea id="wp_profile_editor" class="text_pole wp-textarea" placeholder="尚未建档。开始对话首轮会自动选角建档，或直接点击上方「🎲 立即选角建档」。"></textarea>
                <div class="wp-btn-row">
                    <button id="wp_btn_save_manual" class="menu_button" type="button">💾 保存手动修改并写入世界书</button>
                </div>
                <div class="wp-hint">
                    提示：档案会自动写入当前对话专属的「聊天世界书（Chat Lore）」并设为蓝灯常驻，不同角色与不同存档之间互不干扰。如果只希望本插件维护世界书而用你自己的规则世界书，取消勾选「由插件自动注入规则」即可。
                </div>
            </div>
        </div>
    </div>
</div>`;

        container.insertAdjacentHTML('beforeend', html);

        // 绑定设置变更事件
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
        bindChange('wp_strip_tags', (e) => {
            getSettings().stripSyncBlockAfterSave = e.target.checked;
            saveSettings();
        });
        bindChange('wp_origin_mode', (e) => {
            getSettings().originMode = e.target.value;
            saveSettings();
            updatePromptInjection();
        });
        bindChange('wp_archetype_mode', (e) => {
            getSettings().archetypeMode = e.target.value;
            saveSettings();
            updatePromptInjection();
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

        document.getElementById('wp_btn_roll')?.addEventListener('click', () => rollNewProtagonistViaAI());
        document.getElementById('wp_btn_sync_now')?.addEventListener('click', () => silentUpdateProtagonistViaAI());
        document.getElementById('wp_btn_save_manual')?.addEventListener('click', () => saveManualProfileFromUI());
        document.getElementById('wp_btn_undo')?.addEventListener('click', () => undoLastProfileSnapshot());
        document.getElementById('wp_btn_reset')?.addEventListener('click', () => resetCurrentChatProtagonist());
    }

    /**
     * 注册便捷斜杠命令：/wp-roll、/wp-sync
     */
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

    /**
     * 绑定 SillyTavern 生命周期事件
     */
    function bindEvents() {
        const ctx = getCtx();
        if (!ctx?.eventSource || !ctx?.event_types) return;
        const { eventSource, event_types } = ctx;

        const onChatChanged = () => {
            updatePromptInjection();
            refreshUI();
            setTimeout(() => styleRenderedDetails(), 150);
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
                styleRenderedDetails(mesId);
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
        console.log('[WorldProtagonist] 插件初始化完成');
    }

    if (typeof globalThis.jQuery === 'function') {
        globalThis.jQuery(() => init());
    } else if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
