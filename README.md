# LDCode · 游戏引擎开发工作台

LDCode 是产品名。底座仍是 freebuff 开源项目，不换底座。

私人开发工作台。红警式地图即界面：建筑是开发工具与环境，兵种是开发任务，工程车队是 Agent。表面在玩游戏，实际在开发应用。

面向 0 基础人员。界面全中文。模型走本地 Ollama。**仓库存本地，不上云。**

## 现在的状态：初步成型（等距地图已接上）

浏览器打开就是一张红警式的等距地图，不是文字清单：

- 地图：草地、土路、水泥基地、树林、湖。10 栋建筑按 `占地` 摆在地图上，颜色就是四个国家的颜色。
- 兵种：6 个单位在地图上巡逻，各自守在对应建筑旁。
- 工程车队：3 辆车沿路线在总指挥中心 → 战车工厂 → 工程师营地之间跑。
- 变色龙：站在地图上，头上有对话气泡。点它或点建筑，它就讲那个东西对应哪个工具。
- 右边：半身照 + 聊天（讲解员 / 工程师 / 修复员），下面是真工具台，看文件、跑命令、提交本地 git。
- 拖动平移，滚轮缩放，点建筑弹出物件卡片。

底层不加内容审查、不加行为拦截。工具白名单只管权限，不管内容。

## 快速开始（Windows）

1. 装 Node.js 18 或更新版本：https://nodejs.org
2. 双击 `启动LDCode.bat`（先跑 `node tools/bootstrap.js`，再起服务）
3. 浏览器自动打开 http://127.0.0.1:3000

也可以手动：`node tools/bootstrap.js` 再 `node runtime/server.js`。bootstrap 可重复跑，会补齐缺的部分；加 `--check` 只检查不写。

模型可选。装了 Ollama 且拉了模型，变色龙就走真模型；没装就走离线讲解，界面不空。

```bat
ollama serve
ollama pull qwen2.5-coder:7b
```

## 文件

| 文件 | 内容 |
| --- | --- |
| `index.html` / `app.css` / `app.js` | 等距地图界面：地形、兵种、工程车队、变色龙 NPC、镜头与交互 |
| `buildings.js` | 10 栋建筑的外观：分层体积、坡屋顶、烟囱、雷达、发光核心、国旗 |
| `tools/bootstrap.js` | 一键初始化：查 Node、建仓库、生成本机口令、查模型 |
| `tools/snapshot.js` | 生成 `snapshot.html`：界面、数据、头像打成一个文件 |
| `tools/preview-server.js` | 只读查看服务，只发快照页，没有接口 |
| `验证报告.md` | 检测项、结果、没验证的部分 |
| `runtime/server.js` | 本地底座服务器，零依赖 |
| `runtime/ldcode.config.json` | 底座配置：本地仓库、Windows 命令、模型地址 |
| `runtime/roles.json` | 变色龙的三种角色与边界 |
| `runtime/agents.json` | Agent 注册表（含变色龙） |
| `runtime/map-theme.json` | 23 条地图物件：国家、颜色、占地、外观 |
| `runtime/workflow.json` | 安装工作流 |
| `runtime/ollama.js` | Ollama 客户端 |
| `agents/*.md` | Agent 边界提示词，一角色一份 |
| `projects/dev-workbench/` | 本地代码仓库，第一次启动自动建 |
| `prototype/` | 早前的红警原型，留档，不参与运行 |

## 接口

服务器默认只监听 `127.0.0.1`，同网段的其他电脑连不上。要在局域网里临时看，启动前设环境变量 `LDCODE_HOST=0.0.0.0`（旧名 `FREEBUFF_HOST` 仍认）。

`POST /api/chat`、`POST /api/tool`、`GET /api/state` 要口令：请求头带 `X-Local-Token`。本机口令第一次启动时生成在 `runtime/.access-token`，不进 git；页面打开时自己取，不用手填。也认环境变量 `LDCODE_TOKEN`（旧名 `FREEBUFF_TOKEN` 仍认）。

| 路径 | 作用 | 要口令 |
| --- | --- | --- |
| `GET /api/session` | 本机：直接发本机口令。外网：只说「要口令」，不发口令 | 不要 |
| `GET /api/state` | 底座状态、Agent、地图物件、模型是否在线 | 要 |
| `POST /api/chat` | 按角色边界调模型；模型不在时返回离线讲解 | 要 |
| `POST /api/tool` | 白名单工具：读写文件、列目录、跑命令、git、看模型 | 要 |
| `GET /api/health` | 存活检查。没口令只回 `{"ok":true}` | 不要 |

## 外网访问（域名 / 手机操作）

开着电脑，用手机或别的电脑通过域名操作面板。一共四步：

1. 设一个自己记得住的口令（至少 16 个字符）。

```bash
node tools/remote-password.js 我的长口令在这里
```

2. 确认开关是开的：`runtime/ldcode.config.json` 里 `server.remoteAccess` 为 `true`（默认已开）。

3. 起底座，再用隧道把本机端口挂到外网（二选一）：

```bash
node runtime/server.js
# Cloudflare 隧道（要有域名，域名在 Cloudflare 托管）
cloudflared tunnel --url http://127.0.0.1:3000   # 不绑域名，先要一个 trycloudflare.com 临时地址
```

也可以用自己的域名 + 反向代理（Nginx / Caddy），转发到 `127.0.0.1:3000`。

4. 手机上打开那个 https 地址，会先出「远程访问 · 输入口令」的框，输对就进入完整面板，能写文件、跑命令。

安全规则（写死在 `runtime/server.js`）：

- 本机回环仍然只认本机口令；外网一律要外网口令，两个口令互不通用。
- 页面永远不会拿到外网口令，口令只存在你自己的浏览器里。
- 带 `CF-Connecting-IP` / `X-Forwarded-For` 等代理头的请求不算本机，避免隧道把公网请求变成本机。
- 同一来源 10 分钟内错 10 次口令，停 10 分钟。
- 口令文件、`.remote-token` 都不能被网页下载。

风险要知道：外网口令泄露等于别人能在你电脑上跑命令。不要在公共电脑上输，不要贴给别人。只在自己用的设备上开。最省事的做法是设完口令后，用完就把 `server.remoteAccess` 改回 `false`。

## 变色龙

一个模型，三种边界。切换角色就是换系统提示词，不是换模型。

| 角色 | 能做什么 | 颜色 |
| --- | --- | --- |
| 讲解员 | 只讲，不动手 | 尤里紫 `#7A4FBF` |
| 工程师 | 写代码、建目录、跑命令、提交 | 盟军蓝 `#2F6FD0` |
| 修复员 | 修 `runtime/`、`agents/`、配置与脚本 | 苏军红 `#B23A2E` |

边界提示词见 [agents/chameleon-npc.md](agents/chameleon-npc.md)。

## 手机查看（只读）

电脑不在手边时，用手机看地图：

```bash
node runtime/server.js          # 本机完整版，127.0.0.1:3000
node tools/snapshot.js          # 生成 snapshot.html
node tools/preview-server.js    # 只读查看服务，0.0.0.0:3000
```

两个服务不能同时占 3000。要同时跑，把完整版改成 `LDCODE_PORT=3001 node runtime/server.js`。

快照页只有地图和聊天记录，没有工具台，不能跑命令、不能写文件。

## 备份位置（Notion）

不在代码仓库里。在 Notion 工作空间「LD Platform的工作空间」。

| 内容 | 链接 |
| --- | --- |
| 需求页 LDCode V1（父页） | https://app.notion.com/p/LDCode-V1-431b6b21facc81e9aafffbfe4bae4f03 |
| 集成库「LDCode 工具 ↔ 地图建筑 一一集成表」 | https://app.notion.com/p/431b6b21facc81cba826fd4382403565 |
| 底座页 LDCode：openrt / freebuff（V1） | https://app.notion.com/p/LDCode-openrt-freebuff-V1-431b6b21facc8166b291cd2032457b16 |

集成库的 ID 也写在 `runtime/map-theme.json` 的 `notionDatabase` 字段，代码读这里。

## 核心规则

- 默认只在本机跑，跑命令、写文件要本地口令。
- 所有名称用双名称：`外部工具名 / 地图道具名`，例 `opencode / 兵工厂`。只写两段。
- 国家只有 4 个颜色位。一个国家 = 一种颜色，管住该国全部工具和程序。
- 只有功能重合 ≥ 70% 的工具才拆第二个国家、第二种颜色。
- 两个架构随时切换：游戏引擎模式 = 2D openrt 地图，鼠标点击建造；普通开发模式 = LDCode 面板（freebuff 底座），写代码、用 Agent。两端实时同步，不分主次。
- 每栋建筑内部的 skill 映射到地图，显示为技能标记。
- 架构师蓝图自带分段备份，同步到 Notion。

## 还没做

- openrt 地图渲染层，现在只有物件清单。
- 双向桥接的实际同步代码。
- 工作流执行器，`runtime/workflow.json` 目前只是步骤清单。
