# 开发可视化游戏引擎主题

私人开发工作台。红警式 2D 地图即界面：建筑是开发工具与环境，兵种是开发任务，工程车队是 Agent。表面在玩游戏，实际在开发应用。

面向 0 基础人员。界面全中文。底层模型只走本地 Ollama。

## 文档

| 文件 | 内容 |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | 开发架构图（六层）+ 数据流 |
| [集成问题.md](集成问题.md) | 16 条集成问题，含必须先定的 5 条 |
| [需求记录.md](需求记录.md) | 第 1-10 段需求原文 + 重点提取 |
| [agents/](agents/) | Agent 边界提示词，每个兵工厂一份 |
| [runtime/](runtime/) | Agent 注册表、安装工作流、Ollama 客户端 |

## 核心规则

- 所有名称用双名称：`Agent 工程师 / 工程车队`。
- 同功能、不同平台 → 用国家和颜色区分（opencode、qwen coder 是两个国家）。
- 两套环境互相桥接：图形化端 = openrt 地图，正常开发端 = freebuff 底座工作台。任一端新增的内容映射到另一端。
- 每栋建筑内部的 skill 映射到地图，显示为技能标记。
- 架构师蓝图自带分段备份，同步到 Notion。
- 框架本身不加约束：无内置审查、无行为限制、模型与工具自由绑定。

## Agent 模型

同一模型、同一框架，用三样东西区分：

1. **边界** — 系统提示词里的职责与禁区。
2. **能力** — 可调用的工具集。
3. **技能** — 可加载的 skill 目录。

见 [agents/README.md](agents/README.md) 与 [runtime/agents.json](runtime/agents.json)。

## 本地运行

```bash
ollama serve
ollama pull qwen2.5-coder:7b
python3 -m http.server 3000
```

需允许页面来源访问 Ollama：

```bash
export OLLAMA_ORIGINS="http://localhost:3000,http://127.0.0.1:3000"
```

## 状态

架构与文档阶段。地图界面、工作流执行器、双向桥接未实现。
