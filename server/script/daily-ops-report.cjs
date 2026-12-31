const {actions, candidateLimit, resultLimit, suggestions, validOutput, count} = require("../daily-ops-agent.cjs");
const {activityLabels, dayGap} = require("./daily-ops-facts.cjs");
const {probeShop} = require("./daily-ops-health.cjs");

const unknown = "未知";
const sum = (rows, field) => rows.reduce((total, row) => total + row[field], 0);

function followUpCandidates(facts) {
	const priorities = {idle7: 3, onboard: 2, idle3: 1};
	return facts.shops.flatMap((shop) => {
		const since = shop.registered ? dayGap(facts.range.day, shop.registered) : null;
		let reason = shop.activity.state;
		if (shop.new7 && since >= 3 && (shop.catalog === 0 || !shop.short) && !shop.activity.last) reason = "onboard";
		if (!Object.hasOwn(priorities, reason)) return [];
		return [{
			shop, reason, daysSinceRegistration: since, daysSinceActivity: shop.activity.gap,
			catalog: shop.catalog, pv7: shop.visits.pv7, orders7: shop.orders.orders7,
		}];
	}).sort((a, b) =>
		Number(Boolean(b.orders7 || b.pv7)) - Number(Boolean(a.orders7 || a.pv7)) ||
		priorities[b.reason] - priorities[a.reason] ||
		b.orders7 - a.orders7 || b.pv7 - a.pv7 ||
		(a.daysSinceActivity ?? 0) - (b.daysSinceActivity ?? 0) ||
		a.shop.id.localeCompare(b.shop.id));
}

async function analyze(candidates, {env, enabled, fetchWorker = fetch}) {
	const rows = candidates.slice(0, candidateLimit);
	const input = {candidates: rows.map(({shop, ...facts}, i) => ({...facts, shop: `S${i + 1}`}))};
	const fallback = (status) => ({
		status,
		choices: rows.slice(0, resultLimit).map((row) => ({...row, action: actions[row.reason][0]})),
	});
	if (!rows.length) return fallback("无待跟进候选");
	if (!enabled) return fallback("规则回退 · 本次未调用 Agent");
	const key = env.MANEKI_ASSISTANT_INTERNAL_KEY;
	try {
		if (!key || key.length < 32) return fallback("规则回退 · Agent 配置不可用");
		const url = new URL(env.MANEKI_ASSISTANT_INTERNAL_URL);
		if (url.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
			url.username || url.password || url.search || url.hash) return fallback("规则回退 · Agent 配置不可用");
		url.pathname = "/daily-ops";
		const response = await fetchWorker(url, {
			method: "POST", redirect: "error",
			headers: {"content-type": "application/json", authorization: "Bearer " + key},
			body: JSON.stringify(input), signal: AbortSignal.timeout(20000),
		});
		if (!response.ok) return fallback(`规则回退 · Agent HTTP ${response.status}`);
		const {result, usage} = await response.json();
		if (!validOutput(input, result)) return fallback("规则回退 · Agent 输出校验失败");
		return {
			status: "Agent 已排序并通过事实校验",
			choices: result.priorities.map(({shop, action}) => ({...rows[Number(shop.slice(1)) - 1], action})),
			usage: count(usage?.input) && count(usage?.output) ? {input: usage.input, output: usage.output} : undefined,
		};
	} catch (error) {
		if (error?.name === "TimeoutError") return fallback("规则回退 · Agent 超时");
		return fallback("规则回退 · Agent 响应不可用");
	}
}

function render(facts, {health, candidates, analysis, anonymize}) {
	const {range, shops, totalVisits, unknownVisits, orders, unknownOrders, qrcodes} = facts;
	const labelById = new Map(shops.map((shop, index) => [shop.id, anonymize
		? `店铺${String(index + 1).padStart(3, "0")}`
		: `${shop.name}（短ID ${shop.short || "未设置"}，ID ${shop.id}）`]));
	const label = (shop) => labelById.get(shop.id);
	const recent = shops.filter((shop) => shop.new7);
	const newYesterday = recent.filter((shop) => shop.registered === range.day);
	const withVisits = shops.filter((shop) => shop.visits.pv > 0).sort((a, b) => b.visits.pv - a.visits.pv);
	const withOrders = shops.filter((shop) => shop.orders.orders > 0).sort((a, b) => b.orders.orders - a.orders.orders);
	const visitorPairs = (v) => `${v.pv}/${v.uv} | ${v.pv7}/${v.uv7} | ${v.pv30}/${v.uv30}`;
	const orderCells = (o) => `${o.orders} | ${o.orders7} | ${o.orders30}`;
	const badPv = sum(unknownVisits, "pv");
	const badOrders = sum(unknownOrders, "orders");
	const lines = [
		"MANEKI 商家运营日报",
		`统计日 ${range.day}（${range.timezone}）`,
		`范围 ${range.start.toISOString()} 至 ${range.end.toISOString()}（不含结束点）`,
		"",
		"今日需要跟进",
		`待核实店铺 ${candidates.length} 家，展示 ${analysis.choices.length} 家。运营建议来源 · ${analysis.status}`,
	];
	for (const [index, row] of analysis.choices.entries()) {
		const basis = row.reason === "onboard"
			? `入驻 ${row.daysSinceRegistration} 天，短ID ${row.shop.short ? "已设置" : "未设置"}，当前目录 ${row.catalog} 件，尚无可观测使用`
			: `最近可观测使用 ${row.shop.activity.last}，相隔 ${row.daysSinceActivity} 天；近7日 PV ${row.pv7}、纳入订单 ${row.orders7} 单`;
		lines.push(`${index + 1}. ${label(row.shop)} · ${basis}。 ${suggestions[row.action]}`);
	}
	if (!analysis.choices.length) lines.push("暂无符合当前规则的跟进候选。");
	lines.push(
		"人工跟进记录 · 尚无可核实来源，无法判断「3天未跟进」。",
		"",
		"入驻与使用",
		`昨日新增店铺档案 ${newYesterday.length} 家，近7日 ${recent.length} 家（含昨日），注册日期未知 ${facts.missingRegistration} 家。`,
		`昨日新增二维码记录 ${qrcodes} 条，按二维码文档创建时间单独统计。`,
		...Object.entries(activityLabels).map(([state, title]) =>
			`${title} ${shops.filter((shop) => shop.activity.state === state).length} 家`),
		"",
		"近7日入驻进度",
		"店铺 | 注册日 | 短ID状态 | 当前目录 | 纳入订单（截至统计日） | 测试/真实",
		...recent.map((shop) => `${label(shop)} | ${shop.registered} | ${shop.short ? "已设置" : "未设置"} | ${shop.catalog} | ${shop.orders.all} | 未知`),
	);
	if (!recent.length) lines.push("无近7日新增档案。");
	lines.push(
		"",
		"昨日有访客的店铺",
		`已归属 ${withVisits.length} 家、${totalVisits.pv - badPv} PV；归属未知 ${badPv} PV；范围总计 ${totalVisits.pv} PV / ${totalVisits.uv} UV。`,
		"店铺 | 昨日 PV/UV | 7日 PV/UV | 30日 PV/UV",
		...withVisits.map((shop) => `${label(shop)} | ${visitorPairs(shop.visits)}`),
	);
	if (!withVisits.length) lines.push("昨日无已归属的访客店铺。");
	const totalOrders = sum(orders, "orders");
	lines.push(
		`范围近7日 ${totalVisits.pv7} PV / ${totalVisits.uv7} UV，近30日 ${totalVisits.pv30} PV / ${totalVisits.uv30} UV。`,
		"",
		"昨日有订单的店铺",
		`已归属 ${withOrders.length} 家、${totalOrders - badOrders} 单；归属未知 ${badOrders} 单；范围总计 ${totalOrders} 单，排除取消或删除 ${sum(orders, "excluded")} 单。`,
		"店铺 | 昨日 | 7日 | 30日 | 最后纳入订单日",
		...withOrders.map((shop) => `${label(shop)} | ${orderCells(shop.orders)} | ${shop.lastOrder || unknown}`),
	);
	if (!withOrders.length) lines.push("昨日无已归属的下单店铺。");
	lines.push(
		`范围近7日 ${sum(orders, "orders7")} 单，近30日 ${sum(orders, "orders30")} 单。`,
		"",
		"逐商家事实",
		"店铺 | 注册日 | 目录件数（当前） | 首次/最近可观测使用 | 使用状态 | 昨日/7日/30日 PV/UV | 昨日/7日/30日订单 | 最后纳入订单日",
		...shops.map((shop) => `${label(shop)} | ${shop.registered || unknown} | ${shop.catalog} | ${shop.activity.first || unknown}/${shop.activity.last || unknown} | ${activityLabels[shop.activity.state]} | ${visitorPairs(shop.visits).replaceAll(" | ", "；")} | ${orderCells(shop.orders).replaceAll(" | ", "；")} | ${shop.lastOrder || unknown}`),
		"",
		`健康监控（${probeShop} 门面探测） · 有结果 ${health.checks} 次。`,
		health.available
			? `估算故障 ${health.incidents} 次、${(health.duration / 60000).toFixed(1)} 分钟，可用率 ${health.availability.toFixed(2)}%。`
			: `全日故障次数、时长与可用率未知 · ${health.explanation}。${health.checks ? `已采集探测中有 ${health.failed} 次失败。` : ""}`,
		"",
		"统计口径",
		"注册取店铺 ObjectId 的档案创建日，可能包含后台代建。目录取当前商品记录，历史日报无法还原当时目录。",
		"可观测使用取现存及归档商品的显式建档时间并核对文档创建时间。登录、设置修改、商品编辑无可靠历史。首次表示最早可见记录。恢复须在统计日出现记录，且之前存在记录并间隔至少7个完整无记录日。持续使用须近7日有至少2个观测日，3天及以上间隔优先归入互斥的待核实组。",
		"PV 按访问记录，UV 依次按访客 UUID、IP、单次访问标识去重。范围 UV 跨店独立去重，店铺 UV 不求和。",
		"订单按唯一文档和创建时间统计，按查询时状态排除取消（-1）或标记删除（true），包含状态缺失的旧订单。测试与真实没有可靠标识，无法拆分。",
		"7日和30日窗口均含昨日。运营清单仅供人工核实和决策。",
	);
	return lines.join("\n");
}

module.exports = {analyze, followUpCandidates, render};
