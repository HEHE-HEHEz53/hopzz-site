#!/usr/bin/env node
/**
 * StyleKit MCP+（@local/stylekit-mcp-plus）
 * ---------------------------------------
 * 自带实现、零依赖的 StyleKit MCP 服务。相比官方包多做了这些事：
 *
 *   官方 5 个工具的能力：
 *     stylekit_search_styles   搜风格
 *     stylekit_get_style       取风格（tokens / recipe / brief）
 *     stylekit_list_assets     列资产（本插件支持 style 类）
 *     stylekit_get_asset       取单个风格
 *     stylekit_lint_code       检查代码是否符合风格
 *
 *   额外增加：
 *     stylekit_css             直接生成可粘贴的 CSS 变量（亮/暗）
 *     stylekit_save_css        生成并写进工作区文件，返回绝对路径
 *     stylekit_compare         2~4 个风格横向对比
 *     stylekit_status          自检：站点连通、缓存、工具清单
 *
 * 设计：
 *   - 零外部依赖（node 内置 fetch），不用启动子进程，冷启动 < 50ms
 *   - 目录与风格数据缓存 5 分钟；全部请求超时 15 秒
 *   - stdout 只走 JSON-RPC（一行一条），日志走 stderr
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const VERSION = '1.2.0';
const BASE = process.env.STYLEKIT_BASE || 'https://www.stylekit.top';
const CACHE_TTL = 5 * 60 * 1000;
const HTTP_TIMEOUT = 15000;

function log(...args) {
  process.stderr.write(`[stylekit-plus] ${args.join(' ')}\n`);
}

// ---------------------------------------------------------------- HTTP 缓存

const cache = new Map();

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_TTL) {
    cache.delete(key);
    return null;
  }
  return hit.value;
}

async function httpJson(path) {
  const url = BASE + path;
  const hit = cacheGet(url);
  if (hit) return hit;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HTTP_TIMEOUT);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json', 'User-Agent': `stylekit-mcp-plus/${VERSION}` },
    });
    if (!res.ok) throw new Error(`${path} → HTTP ${res.status}`);
    const data = await res.json();
    cache.set(url, { at: Date.now(), value: data });
    return data;
  } catch (err) {
    const msg = err?.name === 'AbortError' ? `超时（${HTTP_TIMEOUT}ms）` : String(err?.message ?? err);
    throw new Error(`访问 StyleKit 失败：${msg}`);
  } finally {
    clearTimeout(timer);
  }
}

async function catalogue() {
  const data = await httpJson('/api/styles');
  const items = Array.isArray(data.styles) ? data.styles : [];
  return items;
}

async function styleOf(slug) {
  const key = String(slug || '').trim();
  if (!key) throw new Error('slug 不能为空');
  const data = await httpJson(`/api/styles/${encodeURIComponent(key)}`);
  if (!data || !data.slug) throw new Error(`没有找到风格：${key}`);
  return data;
}

// ---------------------------------------------------------------- 格式化

function paletteLine(style) {
  const colors = style.colors || {};
  const accents = Array.isArray(colors.accent) ? colors.accent.join(' / ') : '-';
  return `**Palette**: primary ${colors.primary || '-'}, secondary ${colors.secondary || '-'}, accents ${accents}`;
}

function bullet(list) {
  return (Array.isArray(list) ? list : []).map((item) => `- ${item}`).join('\n');
}

function pickRecipe(style, component) {
  const recipes = (style.recipes && Array.isArray(style.recipes.recipes)) ? style.recipes.recipes : [];
  if (!recipes.length) return null;
  if (component) {
    const found = recipes.find((r) => String(r.id || r.name || '').toLowerCase() === String(component).toLowerCase());
    if (found) return found;
  }
  return recipes[0];
}

function styleProfile(style, include = []) {
  const parts = [
    `# ${style.name || style.slug}${style.nameEn ? ` (${style.nameEn})` : ''} — \`${style.slug}\``,
    '',
    style.description || '',
    '',
    paletteLine(style),
    '',
    `**Do**:\n${bullet(style.doList)}`,
    '',
    `**Don't**:\n${bullet(style.dontList)}`,
  ];

  if (include.includes('tokens') && style.tokens) {
    parts.push('', '## Tokens', '```json', JSON.stringify(style.tokens, null, 2), '```');
  }

  if (include.includes('recipe')) {
    const recipe = pickRecipe(style, include.component);
    if (recipe) {
      parts.push('', `## Recipe · ${recipe.name || recipe.id || 'component'}`, '```', String(recipe.code || '').trim(), '```');
    } else {
      parts.push('', '## Recipe', '（这个风格没有提供组件配方）');
    }
  }

  if (include.includes('brief')) {
    const brief = {
      slug: style.slug,
      name: style.name,
      nameEn: style.nameEn,
      styleType: style.styleType,
      keywords: style.keywords,
      philosophy: style.philosophy,
      aiRules: style.aiRules,
      globalCss: style.globalCss,
      components: style.components,
      readiness: style.readiness,
      accessibility: style.accessibility,
    };
    parts.push('', '## Implementation brief', '```json', JSON.stringify(brief, null, 2), '```');
  }

  parts.push('', `安装主题：\`npx shadcn add ${BASE}/r/${style.slug}.json\``);
  return parts.join('\n');
}

// ---------------------------------------------------------------- 工具定义

const TOOLS = [
  {
    name: 'stylekit_search_styles',
    description: 'Search StyleKit design styles by keyword/category, with pagination. Exact slug/name matches rank first.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Keyword to match (slug, name, description, keywords)' },
        category: { type: 'string', description: 'Category filter, e.g. modern / retro / minimal / expressive' },
        limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Page size (default 15)' },
        offset: { type: 'integer', minimum: 0, description: 'Results to skip' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'stylekit_get_style',
    description:
      'Get one style profile, optionally with design tokens, one component recipe, and the implementation brief.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'Style slug, e.g. "neumorphism"' },
        include: {
          type: 'array',
          items: { type: 'string', enum: ['tokens', 'recipe', 'brief'] },
          description: 'Extra sections to attach',
        },
        component: { type: 'string', description: 'Recipe id when include contains "recipe"' },
      },
      required: ['slug'],
      additionalProperties: false,
    },
  },
  {
    name: 'stylekit_list_assets',
    description: 'List public StyleKit assets. This plugin supports kind="style"; other kinds are not mirrored by the HTTP catalogue.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['style'], description: 'Asset namespace (only style is supported)' },
        query: { type: 'string', description: 'Search text' },
        offset: { type: 'integer', minimum: 0 },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'stylekit_get_asset',
    description: 'Retrieve one style asset by kind and id (kind="style").',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['style'] },
        id: { type: 'string', description: 'Style slug' },
      },
      required: ['kind', 'id'],
      additionalProperties: false,
    },
  },
  {
    name: 'stylekit_lint_code',
    description:
      'Check whether code follows a style: reports forbidden classes (with reasons) and missing required classes. JSX/HTML class attributes are parsed; variant prefixes like dark:/md:/hover: are stripped before matching.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'Style slug' },
        code: { type: 'string', description: 'Source code or a bare class string', maxLength: 100000 },
        checkRequired: {
          type: 'array',
          items: { type: 'string', enum: ['button', 'card', 'input'] },
          description: 'Also report missing required classes for these components',
        },
      },
      required: ['slug', 'code'],
      additionalProperties: false,
    },
  },
  {
    name: 'stylekit_css',
    description:
      'Generate ready-to-paste CSS custom properties for a style (light + dark). Use when you need actual CSS variables instead of design prose.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string' },
        scope: { type: 'string', enum: ['root', 'class'], description: ':root variables or a .sk-<slug> class' },
      },
      required: ['slug'],
      additionalProperties: false,
    },
  },
  {
    name: 'stylekit_save_css',
    description: 'Generate a style\'s CSS variables and write them into the workspace. Returns the absolute path.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string' },
        path: { type: 'string', description: 'Target path (default design/stylekit/<slug>.css)' },
      },
      required: ['slug'],
      additionalProperties: false,
    },
  },
  {
    name: 'stylekit_compare',
    description: 'Compare 2-4 styles side by side (palette / category / keywords) to pick one.',
    inputSchema: {
      type: 'object',
      properties: {
        slugs: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 4 },
      },
      required: ['slugs'],
      additionalProperties: false,
    },
  },
  {
    name: 'stylekit_status',
    description: 'Diagnostics: site connectivity, catalogue size, cache age, tool list.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
];

// ---------------------------------------------------------------- 搜索

function searchStyles(items, { query, category, limit = 15, offset = 0 }) {
  const q = String(query || '').trim().toLowerCase();
  const cat = String(category || '').trim().toLowerCase();
  let rows = items;

  if (cat) {
    rows = rows.filter((s) => {
      const value = String(s.category || '').toLowerCase();
      const tags = (s.tags || []).map((t) => String(t).toLowerCase());
      return value === cat || tags.includes(cat);
    });
  }

  if (q) {
    rows = rows.filter((s) => {
      const hay = [
        s.slug,
        s.name,
        s.nameEn,
        s.description,
        s.descriptionEn,
        (s.keywords || []).join(' '),
        (s.tags || []).join(' '),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
    rows = rows.slice().sort((a, b) => {
      const exact = (s) =>
        String(s.slug).toLowerCase() === q || String(s.name).toLowerCase() === q ? 0 : 1;
      return exact(a) - exact(b);
    });
  }

  const total = rows.length;
  return { total, rows: rows.slice(offset, offset + limit) };
}

function styleLine(s) {
  const tags = [s.category, ...(s.tags || [])].filter(Boolean).slice(0, 3).join(' · ');
  return `- **${s.name}**${s.nameEn ? ` (${s.nameEn})` : ''} — \`${s.slug}\`${tags ? ` · ${tags}` : ''}\n  ${s.description || ''}`;
}

// ---------------------------------------------------------------- Lint

function extractClasses(code) {
  const text = String(code || '');
  const tokens = new Set();
  const attrRe = /class(?:Name)?\s*=\s*(?:"([^"]*)"|'([^']*)'|\{`([^`]*)`\}|\{"([^"]*)"\})/g;
  let match;
  while ((match = attrRe.exec(text))) {
    const raw = match[1] || match[2] || match[3] || match[4] || '';
    raw.split(/\s+/).forEach((t) => {
      const clean = t.trim();
      if (clean) tokens.add(clean);
    });
  }
  if (!tokens.size) {
    text.split(/\s+/).forEach((t) => {
      const clean = t.trim();
      if (clean && !clean.includes('<') && !clean.includes('>')) tokens.add(clean);
    });
  }
  return [...tokens];
}

function stripVariant(token) {
  const parts = String(token).split(':');
  return parts[parts.length - 1];
}

function lintCode(style, code, checkRequired = []) {
  const forbidden = (style.tokens && style.tokens.forbidden) || {};
  const classList = Array.isArray(forbidden.classes) ? forbidden.classes : [];
  const patterns = Array.isArray(forbidden.patterns) ? forbidden.patterns.map((p) => {
    try {
      return new RegExp(p);
    } catch {
      return null;
    }
  }).filter(Boolean) : [];
  const reasons = forbidden.reasons || {};

  const tokens = extractClasses(code);
  const violations = [];
  for (const token of tokens) {
    const base = stripVariant(token);
    let hit = classList.includes(base) || classList.includes(token);
    if (!hit) hit = patterns.some((re) => re.test(token) || re.test(base));
    if (hit) {
      violations.push({
        className: token,
        baseClassName: base,
        reason: reasons[base] || reasons[token] || '这个风格的 tokens.forbidden 里列了它',
        fix: '改用该风格 tokens 里定义的写法（见 stylekit_get_style include:["tokens"]）',
      });
    }
  }

  const required = (style.tokens && style.tokens.required) || {};
  const codeText = String(code || '');
  const missing = [];
  for (const component of checkRequired) {
    const need = Array.isArray(required[component]) ? required[component] : [];
    for (const cls of need) {
      if (!codeText.includes(cls)) missing.push({ component, className: cls });
    }
  }

  return { violations, missing, checked: tokens.length };
}

function lintReport(style, result) {
  const status = result.violations.length === 0 ? 'pass' : 'fail';
  const lines = [
    `# Lint report — \`${style.slug}\``,
    '',
    `Status: **${status}** · checked ${result.checked} classes`,
    '',
  ];
  if (!result.violations.length) {
    lines.push('没有发现 tokens.forbidden 里的写法。');
  } else {
    lines.push('| 类名 | 原因 | 建议 |', '| --- | --- | --- |');
    for (const v of result.violations) {
      lines.push(`| \`${v.className}\` | ${v.reason} | ${v.fix} |`);
    }
  }
  if (result.missing.length) {
    lines.push('', '**缺少的必需类**：');
    for (const m of result.missing) lines.push(`- ${m.component}: \`${m.className}\``);
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------- CSS

function cssVarBlock(vars, indent = '  ') {
  return Object.entries(vars || {})
    .map(([key, value]) => `${indent}--sk-${key}: ${value};`)
    .join('\n');
}

async function buildCss(slug, scope) {
  const theme = await httpJson(`/r/${encodeURIComponent(slug)}.json`);
  const vars = theme.cssVars || {};
  const light = vars.light || {};
  const dark = vars.dark || {};
  const selector = scope === 'class' ? `.sk-${slug}` : ':root';
  const parts = [
    `/* StyleKit · ${theme.title || slug} (${slug}) */`,
    `/* tokens: ${BASE}/r/${slug}.json */`,
    '',
    `${selector} {`,
    cssVarBlock(light),
    '}',
  ];
  if (Object.keys(dark).length) {
    const darkSelector = scope === 'class' ? `[data-theme="dark"] .sk-${slug}` : '[data-theme="dark"]';
    parts.push('', `${darkSelector} {`, cssVarBlock(dark), '}');
  }
  return parts.join('\n');
}

// ---------------------------------------------------------------- 工具分发

async function callTool(name, args) {
  if (name === 'stylekit_search_styles') {
    const items = await catalogue();
    const { total, rows } = searchStyles(items, {
      query: args.query,
      category: args.category,
      limit: Math.min(Math.max(Number(args.limit) || 15, 1), 50),
      offset: Math.max(Number(args.offset) || 0, 0),
    });
    const text =
      `# StyleKit styles${args.query ? ` matching "${args.query}"` : ''}\n` +
      `Found ${total}${total > rows.length ? ` (showing ${rows.length})` : ''} · source: ${BASE}/api/styles\n\n` +
      (rows.length ? rows.map(styleLine).join('\n') : '（没有匹配的风格）');
    return { content: [{ type: 'text', text }] };
  }

  if (name === 'stylekit_get_style') {
    const style = await styleOf(args.slug);
    const include = Array.isArray(args.include) ? args.include : [];
    return { content: [{ type: 'text', text: styleProfile(style, [...include, args.component ? 'recipe' : '']) }] };
  }

  if (name === 'stylekit_list_assets') {
    if (args.kind && args.kind !== 'style') {
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: `这个插件只镜像了 style 目录（HTTP 接口没有暴露 ${args.kind} 资产）。用 stylekit_search_styles 浏览风格。`,
          },
        ],
      };
    }
    const items = await catalogue();
    const { total, rows } = searchStyles(items, {
      query: args.query,
      limit: Math.min(Math.max(Number(args.limit) || 20, 1), 100),
      offset: Math.max(Number(args.offset) || 0, 0),
    });
    return {
      content: [
        {
          type: 'text',
          text: `# style assets（${rows.length}/${total}）\n\n` + rows.map(styleLine).join('\n'),
        },
      ],
    };
  }

  if (name === 'stylekit_get_asset') {
    if (args.kind && args.kind !== 'style') {
      return {
        isError: true,
        content: [{ type: 'text', text: `只支持 kind="style"，收到 ${args.kind}` }],
      };
    }
    const style = await styleOf(args.id);
    return { content: [{ type: 'text', text: styleProfile(style, ['tokens']) }] };
  }

  if (name === 'stylekit_lint_code') {
    const style = await styleOf(args.slug);
    const result = lintCode(style, args.code, Array.isArray(args.checkRequired) ? args.checkRequired : []);
    return { content: [{ type: 'text', text: lintReport(style, result) }] };
  }

  if (name === 'stylekit_css') {
    const css = await buildCss(String(args.slug || '').trim(), args.scope === 'class' ? 'class' : 'root');
    return { content: [{ type: 'text', text: css }] };
  }

  if (name === 'stylekit_save_css') {
    const slug = String(args.slug || '').trim();
    const css = await buildCss(slug, 'root');
    const rel = String(args.path || '').trim() || join('design', 'stylekit', `${slug}.css`);
    const target = resolve(process.cwd(), rel);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, css, 'utf8');
    return { content: [{ type: 'text', text: `已写入 ${target}\n（${css.length} 字符）` }] };
  }

  if (name === 'stylekit_compare') {
    const slugs = (Array.isArray(args.slugs) ? args.slugs : []).map((s) => String(s).trim()).filter(Boolean);
    if (slugs.length < 2) throw new Error('至少传 2 个 slug');
    const rows = [];
    for (const slug of slugs) {
      const s = await styleOf(slug);
      rows.push({
        name: s.name || slug,
        slug,
        type: s.styleType || '-',
        category: s.category || '-',
        primary: (s.colors && s.colors.primary) || '-',
        secondary: (s.colors && s.colors.secondary) || '-',
        accents: s.colors && Array.isArray(s.colors.accent) ? s.colors.accent.join(' / ') : '-',
        keywords: (s.keywords || []).slice(0, 6).join('、') || '-',
      });
    }
    const header = '| 风格 | slug | 类别 | 主色 | 辅色 | 强调色 | 关键词 |';
    const sep = '| --- | --- | --- | --- | --- | --- | --- |';
    const body = rows
      .map((r) => `| ${r.name} | \`${r.slug}\` | ${r.category} / ${r.type} | \`${r.primary}\` | \`${r.secondary}\` | ${r.accents} | ${r.keywords} |`)
      .join('\n');
    return { content: [{ type: 'text', text: `# 风格对比\n\n${header}\n${sep}\n${body}` }] };
  }

  if (name === 'stylekit_status') {
    let siteOk = false;
    let siteNote = '';
    let count = 0;
    try {
      const started = Date.now();
      const items = await catalogue();
      count = items.length;
      siteOk = count > 0;
      siteNote = `目录拉取 ${Date.now() - started}ms`;
    } catch (err) {
      siteNote = String(err?.message ?? err);
    }
    const oldest = [...cache.values()].reduce((min, v) => Math.min(min, v.at), Date.now());
    const info = {
      version: VERSION,
      base: BASE,
      siteOk,
      siteNote,
      catalogueSize: count,
      cacheEntries: cache.size,
      cacheAgeMs: Date.now() - oldest,
      cacheTtlMs: CACHE_TTL,
      node: process.version,
      cwd: process.cwd(),
      tools: TOOLS.map((t) => t.name),
    };
    return { content: [{ type: 'text', text: '```json\n' + JSON.stringify(info, null, 2) + '\n```' }] };
  }

  throw new Error(`未知工具：${name}`);
}

// ---------------------------------------------------------------- JSON-RPC

function sendOut(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

async function handleMessage(msg) {
  // 通知类消息（notifications/*）没有 id，也永远不回包
  if (typeof msg.method === 'string' && msg.method.startsWith('notifications/')) return;

  if (msg.method === 'initialize') {
    sendOut({
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'stylekit-mcp-plus', version: VERSION },
      },
    });
    return;
  }

  if (msg.method === 'tools/list') {
    sendOut({ jsonrpc: '2.0', id: msg.id, result: { tools: TOOLS } });
    return;
  }

  if (msg.method === 'tools/call') {
    const id = msg.id;
    const params = msg.params || {};
    try {
      const result = await callTool(params.name, params.arguments || {});
      sendOut({ jsonrpc: '2.0', id, result });
    } catch (err) {
      log('工具调用失败:', err?.message ?? err);
      sendOut({
        jsonrpc: '2.0',
        id,
        result: { isError: true, content: [{ type: 'text', text: String(err?.message ?? err) }] },
      });
    }
    return;
  }

  if (msg.method === 'ping') {
    sendOut({ jsonrpc: '2.0', id: msg.id, result: {} });
    return;
  }

  if (msg.id !== undefined) {
    sendOut({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `不支持的方法：${msg.method}` } });
  }
}

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buf += chunk;
  let index;
  while ((index = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, index).trim();
    buf = buf.slice(index + 1);
    if (!line) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      continue;
    }
    void handleMessage(msg);
  }
});

process.stdin.on('end', () => process.exit(0));
process.on('SIGTERM', () => process.exit(0));
process.on('SIGINT', () => process.exit(0));

log(`v${VERSION} 就绪（${BASE}）`);
