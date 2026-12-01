# 柠檬音乐 v1.2.17.29.6

相对 **v1.2.17.29.5** 的修复版本。对照 **v1.2.17.29.1** 与 trim-cli 行为重做应用内升级。

## 原因说明

- `immediateStart` 对应 CLI 的 `--no-start`：只影响「升级完成后是否自动启用应用」，**不是**「是否启动升级任务」。
- 29.1 与 29.4 的升级提交逻辑几乎相同；29.5 里猜测式改 `immediateStart`、乱试 start RPC、以及 `process.exit` 容易和守护进程抢停进程。
- 真正的问题是：任务提交后若守护进程未真正执行/失败，前端会永久停在「应用即将重启… / 100%」，没有任何超时与报错。

## 更新内容

- 恢复「由应用中心 stop → upgrade → start」路径，去掉主动 `process.exit` 与无效 start 探测
- `immediateStart: true`（升级后自动启用，符合应用内更新体验）
- 提交后轮询 `update/status` / `common/task-status`，失败或约 3 分钟无进展会明确报错
- 兼容 `update/info` 先返回依赖任务的情况

## 若你当前仍卡在 100%

当前进程里的旧逻辑不会自愈，请：

1. 刷新关于页；若仍显示安装中，可忽略
2. 到 [Release v1.2.17.29.6](https://github.com/jia070310/lemon-muisc/releases/tag/v1.2.17.29.6) 下载 FPK
3. **飞牛应用中心 → 手动安装** 一次 29.6

之后的应用内更新才会走新逻辑。

## 安装 / 更新

- x86：`lemon-music-1.2.17.29.6-x86.fpk`
- ARM：`lemon-music-1.2.17.29.6-arm.fpk`
