# MANEKI 商家运营日报

生产入口为 `server/script/send_daily_ops_report.cjs`。现有 server105 cron 按 Asia/Shanghai 06:00 运行，统计上一个完整自然日，7日和30日窗口含统计日。脚本从 `DEV_REPORT_EMAIL` 读取既有收件人，沿用 `DEV_PREVIEW_EMAIL` 回退和 `MAIL_FROM`。线上入口不接受调试参数。

```sh
cd /data/jst03/server
/root/.bun/bin/bun script/send_daily_ops_report.cjs --dry-run --date YYYY-MM-DD
```

预览默认脱敏。加 `--with-agent` 会实际调用一次模型，仍不发邮件、不写投递记录。`--with-shop-names` 渲染和定时邮件相同的数据库显示名，只用于私下验收，不可把输出粘贴到 Git、工单或回执。`--shop-short SHORT` 可预览单店。日报边界不随 Agent 时区变化。

- **商家侧**。入驻取 `z03_shop._id` 的档案创建日；后台登录、编辑和人工跟进历史未知。仅对现存及归档商品中可被 ObjectId 创建时间佐证（相差至多2秒）的 BSON 建档时间做统计。恢复建档指统计日有记录且之前至少7个完整自然日无记录。不把建档间隔当成流失。先关注近7日入驻、恢复和首次建档，再关注近30天有过建档但已有3天以上未观测到建档、且近7日无纳入订单的店铺。更早的建档只做汇总。
- **访客及订单**。访客由 MongoDB 聚合，每次访问一个 PV，UV 依 UUID、IP、访问 ID 分级去重，IP 及访客标识不离开数据库。范围 UV 独立计算。取消状态 `-1` 和删除标记 `true` 排除，按当前存储状态与订单创建时间统计。测试订单没有可信字段，真实及测试无法拆分。
- **Agent**。确定性规则选最多5家商家、固定优先级与统计事实。`maneki-assistant` 只看到匿名序号和白名单聚合字段，返回每家一条允许的建议代码；不接收真实店名、短ID或联系方式。经双端校验后，本地按编号匹配建议，以数据库名称渲染。Agent 失败时，相同商家用规则建议。
- **投递**。私有目录 `server/.daily-ops-outbox/` 按日保存准备好的邮件、模型尝试及投递确认。重跑复用同一正文及日期键，不再调用模型。不确定投递结果时在 Resend 的 24 小时去重期内复用同一请求，已确认投递跳过。保留待确认目录，避免通过移除状态或手工补发处理超期邮件。
- **监控**。`monitor_shinki_health.cjs --report-only` 只探测 SHINKI 门面并追加简化采样到 `server/script/monitor_shinki_health.log`，不走通知及商家数据路径。5 分钟采样，8 分钟以上间隔或缺少日界覆盖时全日故障和可用率标未知。已有告警入口与状态文件独立。

部署前记录 Git HEAD 和 cron，备份变更文件，核实生产 checkout 可 fast-forward。变更只需重启 `maneki-assistant`，日报和采样由 cron 读取脚本。验收用 dry-run，保留 06:00 的正常任务作为实际投递入口。
