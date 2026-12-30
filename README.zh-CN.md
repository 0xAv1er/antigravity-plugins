# Antigravity Plugins

面向 **Google Antigravity**（桌面端与 CLI）的零依赖插件合集，包含模型调用遥测侧边栏与原生子代理转发壳。

[English](README.md) · 简体中文

## 插件列表

| 插件 | 版本 | 说明 | 文档 |
| :--- | :---: | :--- | :--- |
| **[mendeleev](./plugins/mendeleev)** | `1.0.2` | 101 号元素 `Md` 门捷列夫 — 100 点上下文构成矩阵、缓存命中率、TPS、TTFT、费用估算与配额池观测面板 | [中文](./plugins/mendeleev/README.zh-CN.md) · [EN](./plugins/mendeleev/README.md) |
| **[mcode-subagent](./plugins/mcode-subagent)** | `0.1.0` | 原生子代理薄壳（`mcode-worker`），将独立编码、审阅与调研任务委派给 MiniMax Code（`mcode`） | [中文](./plugins/mcode-subagent/README.zh-CN.md) · [EN](./plugins/mcode-subagent/README.md) |
| **[dsh-subagent](./plugins/dsh-subagent)** | `0.2.0` | 原生子代理薄壳（`dsh-worker`），将独立编码、审阅与调研任务委派给 DeepSeek Harness（`dsh`） | [中文](./plugins/dsh-subagent/README.zh-CN.md) · [EN](./plugins/dsh-subagent/README.md) |

## 安装

克隆仓库后通过 `agy` CLI 按需安装对应插件：

```bash
git clone https://github.com/0xAv1er/antigravity-plugins.git
cd antigravity-plugins

agy plugin install ./plugins/mendeleev
agy plugin install ./plugins/mcode-subagent
agy plugin install ./plugins/dsh-subagent
```

也可以直接将 `plugins/<name>` 目录复制到 `~/.gemini/config/plugins/<name>`（macOS/Linux）或 `%USERPROFILE%\.gemini\config\plugins\<name>`（Windows）。

## 校验与测试

```bash
# 校验仓库内的所有插件
for p in plugins/*; do agy plugin validate --strict "$p"; done

# 运行全部单元测试（Node.js 20+，零外部依赖）
node --test plugins/*/tests/*.mjs
```

## 许可协议

[MIT](./LICENSE) © 2026 [0xAv1er](https://github.com/0xAv1er)
