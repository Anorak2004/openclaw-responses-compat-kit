# OpenClaw Responses Compat 使用指南

这个目录是可迁移的完整包，用于在第三方中转站上稳定使用 OpenClaw 的 `openai-responses`：

- 强制 `store=true`
- 清洗不兼容的历史 item id（`reasoning/function_call`）

---

## 目录结构

- `install-responses-compat-plugin.sh`：安装/更新插件并修改 `~/.openclaw/openclaw.json`
- `verify-responses-compat.sh`：检查是否生效
- `uninstall-responses-compat.sh`：回滚
- `responses-compat-plugin/`：插件本体
  - `index.js`
  - `openclaw.plugin.json`
  - `package.json`

---

## 新机器部署步骤

> 前提：新机器已安装 OpenClaw，且 `~/.openclaw/openclaw.json` 已存在。  
> 建议先确认模型可正常调用一次。

1. 进入本目录

```bash
cd /path/to/openclaw-responses-compat-kit
```

2. 执行安装脚本

```bash
bash install-responses-compat-plugin.sh
```

3. 重启网关

```bash
systemctl --user restart openclaw-gateway.service
```

> 如果你不是 systemd 启动网关，请按你的方式重启 `openclaw gateway` 进程。

4. 验证

```bash
bash verify-responses-compat.sh
```

看到日志里有类似：

- `responses-compat listening on http://127.0.0.1:18796`

即表示插件工作中。

---

## 日常更新（openclaw update 后）

每次升级 OpenClaw 后，重新执行以下两步即可：

```bash
bash install-responses-compat-plugin.sh
systemctl --user restart openclaw-gateway.service
```

---

## 回滚

如果要移除插件并恢复原始上游地址：

```bash
bash uninstall-responses-compat.sh
systemctl --user restart openclaw-gateway.service
```

脚本会：

- 从 `plugins.entries` / `plugins.installs` 移除 `responses-compat`
- 将 `models.providers.codex.baseUrl` 恢复为 `upstreamBaseUrl`
- 备份旧配置文件

---

## 配置说明（自动写入）

安装后会写入：

- `models.providers.codex.baseUrl` -> `http://127.0.0.1:18796/...`
- `plugins.entries.responses-compat.enabled = true`
- `plugins.entries.responses-compat.config`，默认：
  - `listenHost: 127.0.0.1`
  - `listenPort: 18796`
  - `forceStore: true`
  - `stripIds: true`
  - `dropItemReferences: false`
  - `debugLog: false`

如需调试可临时改 `debugLog: true`，验证后建议改回 `false`。
