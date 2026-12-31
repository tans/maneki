# MANEKI 商家运营日报

生产入口为 `server/script/send_daily_ops_report.cjs`。现有 server105 cron 按 Asia/Shanghai 06:00 运行，统计上一个完整自然日，7日和30日窗口含统计日。脚本从 `DEV_REPORT_EMAIL` 读取既有收件人，沿用 `DEV_PREVIEW_EMAIL` 回退和 `MAIL_FROM`。线上入口不接受调试参数。

```sh
cd /data/jst03/server
/root/.bun/bin/bun script/send_daily_ops_report.cjs --dry-run --date YYYY-MM-DD
```

预览只查询数据库并脱敏输出。加 `--with-agent` 会实际消耗一次模型调用，仍不发送邮件、不写投递记录。增加 `--shop-short SHORT` 可预览单店。日报的实际边界不随 Agent 日本时区设置变化。

- **注册与使用**。注册采用 `z03_shop._id` 档案创建时间，二维码文档单列。历史没有登录、设置修改、商品编辑或人工跟进事件。可观测使用取 `z03_item` 及归档 `z03_item_remove` 的 BSON Date `createTime`，要求与商品文档 ObjectId 创建时间相差至多2秒，用于排除继承旧日期的复制品。按商品 ID 和运营日去重，不能确定记录是否覆盖全部使用或是否 100% 由商家本人操作。持续使用要求 7 日内有至少 2 个观测日且距最后使用不足 3 天。重新活跃要求统计日有观测、此前确有观测且其间至少有 7 个完整无观测日。
- **访客及订单**。访客由 MongoDB 聚合，每次访问一个 PV，UV 依 UUID、IP、访问 ID 分级去重，IP 及访客标识不离开数据库。范围 UV 独立计算。取消状态 `-1` 和删除标记 `true` 排除，按当前存储状态与订单创建时间统计。测试订单没有可信字段，真实及测试无法拆分。
- **Agent**。沿用 `maneki-assistant` 及其内网密钥、Pi SDK、模型网关。最多 12 家匿名候选，输入最多 6 KiB，单次请求，模型输出上限 512 tokens，无工具和 SDK 重试。运营清单的店铺、统计数字和依据由确定性代码渲染。Agent 仅选出次序及准许的建议代码。不可用时自动回退，日报记录来源，任务日志记录网关提供的用量（如有）。
- **投递**。私有目录 `server/.daily-ops-outbox/` 按日保存准备好的邮件、模型尝试及投递确认。重跑复用同一正文及日期键，不再调用模型。不确定投递结果时在 Resend 的 24 小时去重期内复用同一请求，已确认投递跳过。保留待确认目录，避免通过移除状态或手工补发处理超期邮件。
- **监控**。`monitor_shinki_health.cjs --report-only` 只探测 SHINKI 门面并追加简化采样到 `server/script/monitor_shinki_health.log`，不走通知及商家数据路径。5 分钟采样，8 分钟以上间隔或缺少日界覆盖时全日故障和可用率标未知。已有告警入口与状态文件独立。

部署前记录 Git HEAD 和 cron，备份变更文件，核实生产 checkout 可 fast-forward。变更只需重启 `maneki-assistant`，日报和采样由 cron 读取脚本。验收用 dry-run，保留 06:00 的正常任务作为实际投递入口。
