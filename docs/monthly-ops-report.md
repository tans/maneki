# MANEKI 商家经营月报

独立入口 `server/script/send_monthly_ops_report.cjs`，按 `Asia/Shanghai` 上一完整自然月统计：`[上月1日 00:00, 本月1日 00:00)`。现库没有可靠店铺时区或语言字段；日文默认，人工确认有明确语言偏好可设 `ja` / `en`。不依赖日报排程或 outbox。

```sh
cd /data/jst03/server
/root/.bun/bin/bun script/send_monthly_ops_report.cjs --dry-run --with-agent
/root/.bun/bin/bun script/send_monthly_ops_report.cjs --dry-run --month YYYY-MM --html --shop-index 1
```

`--dry-run` 不写 outbox、不发任何邮件。输出真实但脱敏的日文样例（默认挑当月纳入订单最多的一家；`--shop-index` 按店铺档案 ID 排序、从 1 起），范围计数在 stderr。`shops` 是月末前有 BSON ObjectId 店铺档案的数量；`eligible` 是配置和当前注册邮箱一致的店，`unverified` 是其余；`noActivity` 指未观测到当月订单记录或可佐证商品建档的店（不等于无访问/无经营），`noActivityEligible` 是其中已核验的数量。读取异常单列 `failedShops`，计数不足时退出非零。无活动店不被排除出获批范围。

## 口径及隐私

- **注文**：按同店、有效 BSON 订单创建时间计，依据当前取消 `-1`、删除 `true` 排除（取消优先去重）。不能核实测试、退货、真实成交或支付状态。仅汇总记录中的 `total` 小计，不含税/送料、不等于到账；同币种用有效金额的订单计算平均，当月/前月覆盖不全或基期为零时不算金额环比。订单记录本身没有可信币种，不能读客户端任意字段或从 `¥` 标记猜测；仅接受运维独立核实的订单币种或完整店铺月份币种，无证据单列为未知，不相加。
- **商品**：只纳入同店商品或归档商品 `_id` 与订单明细对应的数量与记载单价；数量不换算荷姿。各榜最多 5 条，金额榜分币种，不按未知币种汇总。外发用非个人的同店商品 ID，预览替换为匿名序号；不使用订单自带的商品名称。目录是查询时的现状；可核实新增使用 BSON `createTime` 与 ObjectId 时间相互佐证（2 秒内），不冒充公开上新日期。只在无未匹配明细且现行目录 ID 完整时列出现行商品无纳入订单记录数量，不推断历史目录或整月可售状态。
- **得意先**：现有下单流程没有可核验的同店客户账户关系。全部纳入订单列为未归属，采购人数、首次/复购、复购率、主要客户和集中度、上月有本月无、最近采购与频度显示未知。禁用 QR、IP、UUID、个人名称等身份推断，不判流失。
- **正文**：独立 worker 路由仅接收报告语言与同店数值聚合；不传店名、店铺 ID、商品 ID、订单明细或任何个人资料。模型选择三章的事实顺序与衔接，worker 和邮件端验证事实引用必须完整、合法且不重复；最终文句、数字、标签和 HTML 在本地渲染。模型失败使用日文或英文规则版，无外链资源。

## 审批、排程和回滚

配置可设 `MONTHLY_OPS_CONFIG` 指向仓库外、权限 `0600` 的 JSON；未配置不核准任何店。每条 `ownerEmail` 必须是 Tan 明确核准且与 `z03_shop.email` 当前值配对的地址，不使用注册欢迎邮件、其他联系邮箱或自报核验字段。审批后的可选 `label` 仅能填授权的公开商号，不填姓名、联系方式等；不填则用「貴店」。以下为结构示意（非真实批准数据）：

```json
{
  "000000000000000000000001": {
    "ownerEmail": "owner@example.invalid",
    "label": "承認済店舗名",
    "language": "ja",
    "currencyByMonth": {"2026-10": "JPY"},
    "currencyByOrder": {"000000000000000000000002": "USD"}
  }
}
```

`currencyByOrder` 优先，混币月不设整月默认值（除非默认与逐笔例外都经核实）。内部地址只从既有 `DEV_REPORT_EMAIL`（同日报回退 `DEV_PREVIEW_EMAIL`）中的唯一 QQ 地址继承；有多个时由 `MONTHLY_OPS_INTERNAL_EMAIL` 选择其中已授权的 Tan QQ。没有有效内部配置时不启动正式投递。地址与审批范围不进日志。

server105 本地时区 UTC+8，`0 7 1 * *`，与日报每日 06:00 独立。初次部署在月报 cron 行显式设置 `MONTHLY_OPS_SEND_ENABLED=false`：月初仅统计范围，不准备投递或写 outbox。只有 Tan 审批真实脱敏样例和范围后，才配置批准文件并调整月报行；开关仅接受精确字符串 `true`，启用后每家获批店铺生成同一主题、文本、HTML，店主与 Tan 分别单独 To，无 CC/BCC。

每店每月一份私有冻结内容，两个角色分别使用独立且固定的 Resend 幂等键和回执。每次尝试前再核对店主和审批；被冻结的地址或发件配置变更时阻止该角色，绝不重绑。角色失败不会中止另一方；在 Resend 幂等安全窗口内可由运维带同样已审批配置运行 `--retry`（只读最近结束月份已有冻结内容，不创建新投递）；超过窗口须先核实服务方回执，禁止清空状态重发。日志含汇总，不记地址、正文或订单。`server/.monthly-ops-outbox/` 不能与日报目录混用。

回滚先禁用/移除月报 cron 行；保留原日报、月报 outbox 和凭据。若需撤销代码，使用 Git revert 并只重启 `maneki-assistant` 以撤掉新的内部路由。自动检查：`node --test server/test/*.test.cjs`。
