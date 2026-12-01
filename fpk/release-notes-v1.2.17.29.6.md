对照 29.1 / trim-cli 重做应用内升级：纠正 immediateStart 语义，去掉错误的 process.exit，提交后轮询升级任务状态，失败或超时会明确报错而不再卡在 100%。
