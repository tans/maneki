const {actions, resultLimit, suggestions, validOutput, count} = require("../daily-ops-agent.cjs");
const {dayGap} = require("./daily-ops-facts.cjs");
const {probeShop} = require("./daily-ops-health.cjs");

const unknown = "未知";
const sum = (rows, field) => rows.reduce((total, row) => total + row[field], 0);
const firstThisWeek = (shop, day) => shop.activity.first && dayGap(day, shop.activity.first) < 7;
const recentPause = ({activity}) => activity.gap !== null && activity.gap >= 3 && activity.gap < 30;
const reasonLabels = {
	onboard: "近期入驻",
	first: "近7日首次观测到商品建档",
	returned: "统计日恢复商品建档",
	idle3: "3–6天未观测到商品建档",
	idle7: "7–29天未观测到商品建档",
};

function followUpCandidates(facts) {
	const rank = {onboard: 0, returned: 1, first: 2, idle3: 3, idle7: 3};
	return facts.shops.flatMap((shop) => {
		const {activity, catalog, visits: {pv7}, orders: {orders7}} = shop;
		const reason = shop.new7 ? "onboard"
			: activity.state === "returned" ? "returned"
			: firstThisWeek(shop, facts.range.day) ? "first"
			: !orders7 && recentPause(shop) ? activity.state : null;
		if (!reason) return [];
		return [{shop, reason, daysSinceRegistration: shop.registered ? dayGap(facts.range.day, shop.registered) : null,
			daysSinceActivity: activity.gap, catalog, pv7, orders7}];
	}).sort((a, b) => rank[a.reason] - rank[b.reason] ||
		Number(Boolean(b.pv7 || b.orders7)) - Number(Boolean(a.pv7 || a.orders7)) ||
		(a.reason === "onboard" ? Number(Boolean(a.orders7)) - Number(Boolean(b.orders7)) : 0) ||
		b.orders7 - a.orders7 || b.pv7 - a.pv7 ||
		(a.daysSinceActivity ?? Infinity) - (b.daysSinceActivity ?? Infinity) || a.shop.id.localeCompare(b.shop.id));
}

async function analyze(candidates, {env, enabled, fetchWorker = fetch}) {
	const rows = candidates.slice(0, resultLimit);
	const input = {candidates: rows.map(({reason, daysSinceRegistration, daysSinceActivity, catalog, pv7, orders7}, i) =>
		({shop: `S${i + 1}`, reason, daysSinceRegistration, daysSinceActivity, catalog, pv7, orders7}))};
	const fallback = (status) => ({
		status,
		choices: rows.map((row) => ({...row, action: actions[row.reason][0]})),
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
		const advice = new Map(result.priorities.map(({shop, action}) => [shop, action]));
		return {
			status: "Agent 建议通过校验",
			choices: rows.map((row, i) => ({...row, action: advice.get(`S${i + 1}`)})),
			usage: count(usage?.input) && count(usage?.output) ? {input: usage.input, output: usage.output} : undefined,
		};
	} catch (error) {
		if (error?.name === "TimeoutError") return fallback("规则回退 · Agent 超时");
		return fallback("规则回退 · Agent 响应不可用");
	}
}

function render(facts, {health, candidates, analysis, anonymize}) {
	const {range, shops, totalVisits, unknownVisits, orders, unknownOrders} = facts;
	const labels = new Map(shops.map((shop, index) => {
		if (anonymize) return [shop.id, `店铺${String(index + 1).padStart(3, "0")}`];
		const name = shop.name.replace(/[^\s@]+@[^\s@]+\.[^\s@]+|\+?\d[\d(). -]{6,}\d/gu, "〈联系方式已隐藏〉").trim();
		return [shop.id, name && name !== "〈联系方式已隐藏〉" ? name : "店铺名称未知"];
	}));
	const label = (shop) => labels.get(shop.id);
	const active = shops.filter((shop) => shop.visits.pv30 || shop.orders.orders30).sort((a, b) =>
		b.orders.orders7 - a.orders.orders7 || b.visits.pv7 - a.visits.pv7 ||
		b.orders.orders30 - a.orders.orders30 || b.visits.pv30 - a.visits.pv30);
	const catalogDate = (shop) => `最近建档 ${shop.activity.last || unknown}`;
	const orderDate = (shop) => `最近订单 ${shop.lastOrder || unknown}`;
	const trading = (shop) => shop.orders.orders7 ? "近7日有交易记录"
		: shop.orders.orders30 ? "近30日有交易记录" : "近30日无纳入订单";
	const numberOf = (predicate) => shops.filter(predicate).length;
	const newlyRegistered = numberOf((shop) => shop.registered === range.day);
	const lines = [
		"MANEKI 商家运营日报",
		`统计日 ${range.day}（${range.timezone === "Asia/Shanghai" ? "北京时间" : range.timezone}）；近7日、近30日均含统计日。`,
		`当日新增店铺档案 ${newlyRegistered} 家；${totalVisits.pv} 次浏览、${totalVisits.uv} 位去重访客、${sum(orders, "orders")} 单。`,
		"",
		"优先跟进",
		`按入驻、近期建档与访客/订单证据筛选：展示 ${analysis.choices.length}/${candidates.length} 家；${analysis.status}。`,
	];
	for (const {shop, reason, catalog, pv7, orders7, action} of analysis.choices) {
		const link = !anonymize && shop.short ? ` · https://maneki.cc/${shop.short}` : "";
		lines.push(
			`• ${label(shop)}｜${reasonLabels[reason]}${link}`,
			`  档案 ${shop.registered || unknown}，当前 ${catalog} 件商品；${catalogDate(shop)}；近7日 ${pv7} 次浏览、${orders7} 单；${orderDate(shop)}${orders7 ? "（近7日有交易记录）" : ""}。`,
			`  建议：${suggestions[action]}`,
		);
	}
	if (!analysis.choices.length) lines.push("本期暂无优先跟进商家。");
	lines.push(
		"",
		"商家侧：商品建档与入驻",
		`近7日入驻 ${numberOf((shop) => shop.new7)} 家、首次可见建档 ${numberOf((shop) => firstThisWeek(shop, range.day))} 家；统计日恢复建档 ${numberOf((shop) => shop.activity.state === "returned")} 家。`,
		`距最近可见建档 3–6天 ${numberOf((shop) => shop.activity.state === "idle3")} 家、7–29天 ${numberOf((shop) => recentPause(shop) && shop.activity.state === "idle7")} 家、30天及以上 ${numberOf((shop) => shop.activity.gap >= 30)} 家；无可核实建档 ${numberOf((shop) => !shop.activity.last)} 家。`,
		"以上只反映可核实的商品建档，不代表后台登录、编辑或流失；登录、编辑与人工跟进历史未知。",
		"",
		"生意侧：近30日有访客或订单的店铺",
		"店铺｜浏览 / 去重访客（当日 · 近7日 · 近30日）｜订单（当日 · 近7日 · 近30日）｜最近证据",
	);
	const traffic = ({pv, uv, pv7, uv7, pv30, uv30}) => `${pv}/${uv} · ${pv7}/${uv7} · ${pv30}/${uv30}`;
	const orderCounts = (rows) => ["orders", "orders7", "orders30"].map((field) => sum(rows, field)).join(" · ");
	for (const shop of active) {
		lines.push(`${label(shop)}｜${traffic(shop.visits)}｜${orderCounts([shop.orders])}｜${trading(shop)}；${orderDate(shop)}；${catalogDate(shop)}`);
	}
	if (!active.length) lines.push("近30日无已归属店铺的访客或订单。");
	lines.push(`总计｜${traffic(totalVisits)}｜${orderCounts(orders)}`);
	if (unknownVisits.length || unknownOrders.length) {
		const pv = ["pv", "pv7", "pv30"].map((field) => sum(unknownVisits, field)).join(" · ");
		lines.push(`归属未知（已计入总数）｜浏览 ${pv}｜订单 ${orderCounts(unknownOrders)}`);
	}
	lines.push(
		"",
		"口径：入驻取档案创建日，商品数取当前目录；恢复建档指间隔至少7个完整无记录日后再次建档。访客跨店去重，总数不等于各店之和。订单排除取消或删除，测试与真实交易无法区分。",
		`健康监控（${probeShop} 门面，${health.checks} 次探测）：` + (health.available
			? `估算故障 ${health.incidents} 次、${(health.duration / 60000).toFixed(1)} 分钟，可用率 ${health.availability.toFixed(2)}%。`
			: `全日故障次数、时长与可用率未知（${health.explanation}）。${health.checks ? `已观测 ${health.failed} 次探测失败。` : ""}`),
	);
	return lines.join("\n");
}

module.exports = {analyze, followUpCandidates, render};
