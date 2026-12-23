# AI News Aggregator

一个基于 **Jamstack 静态快照架构** 的 AI 资讯聚合平台：后端通过 GitHub Actions 定时抓取多源 AI 资讯、去重过滤、提取正文并输出 JSON 快照；前端使用 React + Vite + Tailwind CSS 展示，支持站内正文阅读与 OpenAI 兼容接口的 AI 翻译，可零服务器成本部署到 GitHub Pages。

## ✨ 核心特性

- **多源聚合**：内置 13 个站点抓取器（`TechUrls`、`Buzzing`、`Iris`、`BestBlogs`、`Tophub`、`Zeli`、`AiHubToday`、`AiBase`、`AiHot`、`NewsNow`、`YouTube`、`Xinzhiyuan`、`WechatRss`），另支持 `WaytoAGI` 及可选的 **OPML RSS** 订阅源。
- **智能过滤与去重**：按 AI/科技关键词与噪声词筛选，跨源按标题和归一化 URL 去重，维护 24 小时、7 天及 20 天归档快照。
- **站内阅读抽屉（混合提取）**：优先读取后端预抓取的 `data/articles-24h.json`；本地开发模式回退到 Vite `/api/extract` 代理；静态部署环境回退到 `https://r.jina.ai/` 在线解析。
- **AI 翻译（前端自备 API Key）**：内置 DeepSeek、OpenAI、硅基流动、智谱 GLM、通义千问、OpenRouter 及自定义兼容接口，配置仅保存在浏览器 `localStorage`，不上传到项目后端。
- **自动化部署**：GitHub Actions 每 2 小时自动抓取数据、提交快照、构建前端并发布到 GitHub Pages。

---

## 📁 目录结构

```text
.
├── .github/workflows/
│   └── update-ai-news.yml      # GitHub Actions 定时抓取与 Pages 部署流水线
├── data/                       # 抓取生成的 JSON 快照与缓存（24h/7d/归档/翻译缓存）
├── feeds/
│   ├── follow.example.opml     # OPML 订阅源示例文件
│   └── follow.opml             # 本地自定义订阅源（已写入 .gitignore，不会提交）
├── src/                        # 后端抓取与数据处理（TypeScript / tsx）
│   ├── config.ts               # 全局配置（HTTP、RSS 规则、过滤关键词等）
│   ├── content/                # 正文提取模块（Cheerio + 缓存）
│   ├── fetchers/               # 各数据源抓取器
│   ├── filters/                # AI 相关性筛选与去重
│   ├── output/                 # JSON 快照写入
│   ├── translate/              # 标题翻译与缓存
│   ├── utils/                  # HTTP、URL、日期、哈希、文本工具
│   ├── generate-opml-json.ts   # 将 OPML 转为前端展示用的 opml-feeds.json
│   └── index.ts                # 后端主入口（Commander CLI）
├── test/                       # 抓取器测试脚本
├── web/                        # 前端应用（React 18 + Vite 5 + Tailwind CSS）
│   ├── src/
│   │   ├── components/         # 列表、卡片、阅读抽屉、AI 设置弹窗等组件
│   │   ├── hooks/              # 数据加载、阅读器、AI 设置、收藏/历史等 Hooks
│   │   └── utils/              # AI 翻译、导出、统计与格式化工具
│   └── vite.config.ts          # 开发代理（/data、/api/extract、/api/ai-proxy）
├── package.json
├── pnpm-lock.yaml              # lockfileVersion: 5.4（对应 pnpm 7）
└── tsconfig.json
```

---

## 🛠️ 环境要求

- **Node.js**：`>= 18.0.0`（GitHub Actions 中当前使用 `20`）
- **包管理器**：推荐 **`pnpm` v7**（仓库 `pnpm-lock.yaml` 为 `lockfileVersion: 5.4`，使用更高版本 pnpm 可能会改写 lockfile 格式）
- **Git**：用于克隆仓库与触发自动部署

检查本地环境：

```bash
node -v
npx pnpm@7 -v
```

> 若系统已全局安装 `pnpm@7`，下文中的 `npx pnpm@7` 可直接替换为 `pnpm`。

---

## 🚀 本地开发环境配置

### 1. 克隆仓库并安装依赖

```bash
git clone <你的仓库地址>
cd ai-news

# 安装根目录（后端抓取脚本）依赖
npx pnpm@7 install --frozen-lockfile

# 安装前端依赖
cd web
npx pnpm@7 install --frozen-lockfile
cd ..
```

> **提示**：务必加上 `--frozen-lockfile`，避免锁文件被意外升级或改写成 workspace 格式。

### 2. 运行数据抓取（可选）

仓库 `data/` 目录通常已包含最新快照，可直接启动前端预览。如需在本地重新抓取：

```bash
# 使用默认参数抓取（输出到 data/）
npx pnpm@7 run fetch

# 如需限制抓取与处理数量，加快本地调试（可按需调整）
npx pnpm@7 run fetch -- --translate-max-new 20 --content-max-new 10 --rss-max-feeds 10
```

### 3. 启动前端开发服务器

```bash
cd web
npx pnpm@7 run dev
```

启动后访问 `http://localhost:3000`。

> **开发模式说明**：`web/vite.config.ts` 中内置了三个本地中间件，无需额外起后端服务：
> - `/data/*`：直接映射读取根目录 `../data/*.json` 快照（避免把整个仓库暴露为 `publicDir`）。
> - `/api/extract?url=...`：本地轻量正文提取代理（仅开发模式生效，屏蔽内网/本机地址）。
> - `/api/ai-proxy`：本地 AI API 转发代理，解决部分接口浏览器直连时的 CORS 跨域问题。

### 4. 代码检查与构建

```bash
# 根目录类型检查 / 代码检查 / 测试 / 编译
npx pnpm@7 run typecheck
npx pnpm@7 run lint
npx pnpm@7 run test
npx pnpm@7 run build

# 前端生产构建（产物位于 web/dist/）
cd web
npx pnpm@7 run build
```

---

## ⚙️ 后端 CLI 参数说明

`pnpm run fetch`（即 `tsx src/index.ts`）支持以下参数：

| 参数 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `--output-dir <dir>` | `data` | 输出 JSON 快照目录 |
| `--window-hours <hours>` | `24` | 24 小时视图时间窗口 |
| `--archive-days <days>` | `20` | 归档保留天数 |
| `--translate-max-new <count>` | `80` | 单次运行最多新增英译中标题数 |
| `--content-max-new <count>` | `60` | 单次运行最多新增提取 24h 原文正文篇数 |
| `--rss-opml <path>` | `./feeds/follow.opml` | 可选的 OPML 订阅源文件路径 |
| `--rss-max-feeds <count>` | `0` | 最多抓取的 OPML 订阅源数量（`0` 表示全部） |

常用测试命令：

```bash
# 单独测试 OPML RSS 解析与抓取
npx pnpm@7 run fetch:opml

# 根据 feeds/follow.opml 生成 data/opml-feeds.json（供前端展示订阅源列表）
npx tsx src/generate-opml-json.ts
```

---

## 📡 可选：配置自定义 OPML RSS 订阅源

### 本地使用

1. 复制示例文件：
   ```bash
   cp feeds/follow.example.opml feeds/follow.opml
   ```
2. 编辑 `feeds/follow.opml`，按标准 OPML 2.0 格式添加你的 RSS 源。该文件已被 `.gitignore` 忽略，不会被提交到公开仓库。
3. 运行 `npx pnpm@7 run fetch` 会自动读取 `./feeds/follow.opml`。

### GitHub Actions 中使用

由于 `feeds/follow.opml` 不会提交到仓库，流水线支持通过 Secret 注入：

1. 将本地 `feeds/follow.opml` 编码为**单行 Base64**（避免换行导致解码失败）：
   ```bash
   # Linux
   base64 -w 0 feeds/follow.opml

   # macOS
   base64 -i feeds/follow.opml | tr -d '\n'
   ```
2. 打开 GitHub 仓库 → **Settings → Secrets and variables → Actions → New repository secret**：
   - Name：`FOLLOW_OPML_B64`
   - Secret：粘贴上一步生成的完整 Base64 字符串
3. 不配置该 Secret 也不影响主流程，流水线会自动跳过 OPML RSS 抓取。

---

## 🤖 可选：配置前端 AI 翻译接口

1. 打开页面右上角的 **AI 设置** 弹窗。
2. 选择服务商预设（或选择「自定义兼容接口」填写任意 OpenAI `/chat/completions` 兼容地址）：
   - DeepSeek（默认预设，`deepseek-chat`）
   - OpenAI（`gpt-4o-mini` 等）
   - 硅基流动（`Qwen/Qwen2.5-7B-Instruct` 等）
   - 智谱 GLM（`glm-4-flash` 等）
   - 通义千问（阿里云百炼兼容模式）
   - OpenRouter
   - 自定义兼容接口
3. 填入你的 API Key 并保存。

> **安全说明**：API Key 仅保存在当前浏览器的 `localStorage`（键名 `ai-news-ai-settings`）中，不会写入代码仓库或发送给本项目的静态托管服务器。在公共设备上使用后请及时清除。

---

## 🔑 环境变量说明

项目本身无需 `.env` 文件即可运行；以下变量主要用于构建与 GitHub Pages 部署：

| 变量名 | 作用域 | 说明 |
| :--- | :--- | :--- |
| `GITHUB_PAGES` | 构建时（Vite） | 设为 `true` 时，自动将 `base` 切换为 `/<仓库名>/`（若仓库名以 `.github.io` 结尾则为 `/`） |
| `GITHUB_REPOSITORY` | 构建时（Vite） | GitHub Actions 自动注入（如 `owner/repo`），用于推导 Pages 子路径 |
| `VITE_GITHUB_URL` | 前端运行时（Vite） | 页面右上角 GitHub 图标跳转地址 |

---

## ☁️ 部署指南

### 方式一：GitHub Actions + GitHub Pages（推荐，零服务器）

仓库已内置工作流 [.github/workflows/update-ai-news.yml](.github/workflows/update-ai-news.yml)，触发条件为：
- 推送到 `main` 分支
- 每 2 小时定时执行（`cron: "0 */2 * * *"`）
- 在 Actions 页面手动点击 `Run workflow`

部署步骤：

1. 将本项目 Fork 或推送到你的 GitHub 仓库，默认分支为 `main`。
2. 开启 **GitHub Pages**：
   - 进入仓库 **Settings → Pages**
   - **Build and deployment → Source** 选择 **`GitHub Actions`**
3. 确认 **Workflow 权限**（用于自动提交 `data/*.json` 快照）：
   - 进入仓库 **Settings → Actions → General**
   - 在 **Workflow permissions** 中选择 **`Read and write permissions`**
4. （可选）按上文添加 `FOLLOW_OPML_B64` Secret。
5. 进入仓库 **Actions** 页面，选中 `Update AI News Snapshot`，点击 **Run workflow** 触发首次构建与发布。
6. 流水线完成后，在 **Settings → Pages** 查看线上访问地址。

> 流水线构建时会自动将以下快照复制到 `web/dist/data/`：
> `latest-24h.json`、`latest-7d.json`、`source-status.json`，以及存在时的 `articles-24h.json`、`opml-feeds.json`。

### 方式二：部署到 Vercel / Netlify / 自建 Nginx

前端构建产物是纯静态文件，可托管到任意静态服务：

```bash
# 1. 在仓库根目录构建前端（根路径部署，无需 GITHUB_PAGES）
cd web
npx pnpm@7 install --frozen-lockfile
npx pnpm@7 run build

# 2. 手动复制数据快照到构建输出目录
mkdir -p dist/data
cp ../data/latest-24h.json dist/data/
cp ../data/latest-7d.json dist/data/
cp ../data/source-status.json dist/data/
cp ../data/articles-24h.json dist/data/ 2>/dev/null || true
cp ../data/opml-feeds.json dist/data/ 2>/dev/null || true
```

- 将 `web/dist` 作为发布目录上传到 Vercel / Netlify / 对象存储 / Nginx 即可。
- 如需自定义站点根目录，保持 `GITHUB_PAGES` 未设置，此时 Vite `base` 为 `/`。
- 静态部署不包含本地 `/api/extract` 与 `/api/ai-proxy` 中间件：正文在线兜底会自动使用 `https://r.jina.ai/`，AI 翻译会由浏览器直接请求所配置的服务商 API（需服务商支持 CORS）。

---

## ❓ 常见问题排查

### 1. 执行安装后 `pnpm-lock.yaml` 出现大量改动
仓库锁文件版本为 `lockfileVersion: 5.4`（pnpm v7）。若误用 pnpm v9/v10 执行了无参数安装，会升级锁文件格式。可还原后使用指定版本重装：

```bash
git checkout -- pnpm-lock.yaml web/pnpm-lock.yaml
npx pnpm@7 install --frozen-lockfile
```

### 2. GitHub Actions 在 `Prepare OPML (optional)` 报错 `base64: error: invalid input`
说明 `FOLLOW_OPML_B64` Secret 内容不完整或包含非法字符。重新用单行命令生成 Base64 并完整覆盖粘贴到 Secret（不要有多余引号或截断）：

```bash
base64 -w 0 feeds/follow.opml
```

### 3. 部分文章在站内阅读抽屉里提示无法提取正文
后端 `fetch` + `cheerio` 与本地代理均只解析静态 HTML，**不会执行 JavaScript，也不携带登录态/Cookie**。遇到以下情况无法提取完整正文属正常现象，请直接点击「打开原文」：
- 需要人机验证或风控拦截的页面（如 Cloudflare 验证页、微信公众号环境异常页）
- 登录墙 / 付费墙内容
- 纯前端渲染（SPA）页面
- 视频站（YouTube、B 站等）或 PDF 链接

### 4. 本地运行 `npm run preview` 时 `/data/*.json` 加载失败
`vite preview` 不会加载 `configureServer` 中定义的开发中间件。如需用 `preview` 模拟生产环境，请先执行一次快照复制（参考「方式二」第 2 步），将 JSON 复制到 `web/dist/data/` 后再预览。

### 5. GitHub Actions 中出现 Node.js 20 弃用警告
若看到 `actions/checkout@v4`、`actions/setup-node@v4`、`pnpm/action-setup@v4` 提示 Node.js 20 deprecation，这只是官方的兼容性提醒，通常不会直接导致构建失败；真正失败原因请展开报错步骤查看具体退出日志。

---

## 📄 开源协议

本项目基于 [MIT License](LICENSE) 开源。
