# Antigravity Plugins

Zero-dependency plugins for **Google Antigravity** (Desktop & CLI) — telemetry side panels and thin native subagent wrappers.

English · [简体中文](README.zh-CN.md)

## Plugins

| Plugin | Version | Description | Docs |
| :--- | :---: | :--- | :--- |
| **[mendeleev](./plugins/mendeleev)** | `1.0.2` | Element 101 `Md` — LLM telemetry side panel with 100-dot context breakdown, cache hit rate, TPS, TTFT, cost & quota pools | [EN](./plugins/mendeleev/README.md) · [中文](./plugins/mendeleev/README.zh-CN.md) |
| **[mcode-subagent](./plugins/mcode-subagent)** | `0.1.0` | Thin native Antigravity subagent (`mcode-worker`) delegating coding, review & research to MiniMax Code (`mcode`) | [EN](./plugins/mcode-subagent/README.md) · [中文](./plugins/mcode-subagent/README.zh-CN.md) |
| **[dsh-subagent](./plugins/dsh-subagent)** | `0.2.0` | Thin native Antigravity subagent (`dsh-worker`) delegating coding, review & research to DeepSeek Harness (`dsh`) | [EN](./plugins/dsh-subagent/README.md) · [中文](./plugins/dsh-subagent/README.zh-CN.md) |

## Install

Clone the repository and install any plugin with the `agy` CLI:

```bash
git clone https://github.com/0xAv1er/antigravity-plugins.git
cd antigravity-plugins

agy plugin install ./plugins/mendeleev
agy plugin install ./plugins/mcode-subagent
agy plugin install ./plugins/dsh-subagent
```

Or copy a plugin directory directly into `~/.gemini/config/plugins/<name>` (macOS/Linux) or `%USERPROFILE%\.gemini\config\plugins\<name>` (Windows).

## Validate & Test

```bash
# Validate every plugin in the repository
for p in plugins/*; do agy plugin validate --strict "$p"; done

# Run all unit tests (Node.js 20+, zero dependencies)
node --test plugins/*/tests/*.mjs
```

## License

[MIT](./LICENSE) © 2026 [0xAv1er](https://github.com/0xAv1er)
