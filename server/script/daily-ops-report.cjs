const {actions, count, evidenceFor, reasonLabels, resultLimit, suggestions, validInput, validOutput} = require("../daily-ops-agent.cjs");
const {dayGap} = require("./daily-ops-facts.cjs");
const {probeShop} = require("./daily-ops-health.cjs");

const unknown = "未知";
const sum = (rows, field) => rows.reduce((total, row) => total + row[field], 0);
const firstThisWeek = (shop, day) => shop.activity.first && dayGap(day, shop.activity.first) < 7;
const recentPause = ({activity}) => activity.gap !== null && activity.gap >= 3 && activity.gap < 30;
function reportSummary(facts) {
	const {range, shops, totalVisits, orders} = facts;
	const active = shops.filter((shop) => shop.visits.pv30 || shop.orders.orders30).sort((a, b) =>
		b.orders.orders7 - a.orders.orders7 || b.visits.pv7 - a.visits.pv7 ||
		b.orders.orders30 - a.orders.orders30 || b.visits.pv30 - a.visits.pv30);
	const numberOf = (predicate) => shops.filter(predicate).length;
	const lifecycle = {
		newDay: numberOf((shop) => shop.registered === range.day),
		newWeek: numberOf((shop) => shop.new7),
		firstWeek: numberOf((shop) => firstThisWeek(shop, range.day)),
		returnedDay: numberOf((shop) => shop.activity.state === "returned"),
		gap3: numberOf((shop) => shop.activity.state === "idle3"),
		gap7: numberOf((shop) => recentPause(shop) && shop.activity.state === "idle7"),
		gap30: numberOf((shop) => shop.activity.gap >= 30),
		unobserved: numberOf((shop) => !shop.activity.last),
	};
	const window = (suffix) => ({pv: totalVisits[`pv${suffix}`], uv: totalVisits[`uv${suffix}`], orders: sum(orders, `orders${suffix}`)});
	return {active, lifecycle, business: {day: window(""), week: window("7"), month: window("30"), active: active.length}};
}

function followUpCandidates(facts) {
	const rank = {onboard: 0, returned: 1, first: 2, idle3: 3, idle7: 3};
	return facts.shops.flatMap((shop) => {
		const {activity, catalog, visits: {pv7}, orders: {orders7}} = shop;
		const reason = shop.new7 ? "onboard"
			: activity.state === "returned" ? "returned"
			: firstThisWeek(shop, facts.range.day) ? "first"
			: !orders7 && recentPause(shop) ? activity.state : null;
		if (!reason) return [];
		return [{shop, reason, daysSinceActivity: activity.gap, catalog, pv7, orders7}];
	}).sort((a, b) => rank[a.reason] - rank[b.reason] ||
		Number(Boolean(b.pv7 || b.orders7)) - Number(Boolean(a.pv7 || a.orders7)) ||
		(a.reason === "onboard" ? Number(Boolean(a.orders7)) - Number(Boolean(b.orders7)) : 0) ||
		b.orders7 - a.orders7 || b.pv7 - a.pv7 ||
		(a.daysSinceActivity ?? Infinity) - (b.daysSinceActivity ?? Infinity) || a.shop.id.localeCompare(b.shop.id));
}

async function analyze(facts, {candidates, health, env, enabled, fetchWorker = fetch}) {
	const rows = candidates.slice(0, resultLimit);
	const fallback = (status) => ({
		status,
		choices: rows.map((row) => ({...row, action: actions[row.reason][0]})),
	});
	if (!enabled) return fallback("规则回退 · 本次未调用 Agent");
	const {active: [leader], lifecycle, business} = reportSummary(facts);
	const input = {
		day: facts.range.day, lifecycle, focusTotal: candidates.length,
		focus: rows.map(({shop, reason, catalog, pv7, orders7}) => ({
			reason, registered: shop.registered, catalog, lastCatalog: shop.activity.last, pv7, orders7, lastOrder: shop.lastOrder,
		})),
		business,
		leader: leader ? {
			week: {pv: leader.visits.pv7, uv: leader.visits.uv7, orders: leader.orders.orders7},
			month: {pv: leader.visits.pv30, uv: leader.visits.uv30, orders: leader.orders.orders30},
			lastOrder: leader.lastOrder, lastCatalog: leader.activity.last,
		} : null,
		health: {checks: health.checks, failed: health.failed,
			estimate: health.available ? {incidents: health.incidents, duration: health.duration, availabilityBp: Math.round(health.availability * 100)} : null},
	};
	if (!validInput(input)) return fallback("规则回退 · 脱敏汇总未通过校验");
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
		if (response.status === 422) return fallback("规则回退 · Agent 段落或事实引用校验失败");
		if (response.status === 504) return fallback("规则回退 · Agent 超时");
		if (!response.ok) return fallback(`规则回退 · Agent HTTP ${response.status}`);
		const {result, usage} = await response.json();
		if (!validOutput(input, result)) return fallback("规则回退 · Agent 段落或事实引用校验失败");
		const evidence = evidenceFor(input, result.advice);
		return {
			status: "Agent 全文生成 · 段落与事实引用已校验",
			paragraphs: Object.fromEntries(Object.entries(result.paragraphs).map(([section, text]) =>
				[section, text.replace(/\{(\w+)\}/g, (_, id) => evidence[section][id])])),
			narrative: {paragraphs: Object.keys(result.paragraphs).length,
				factRefs: Object.values(evidence).reduce((n, section) => n + Object.keys(section).length, 0), candidates: rows.length},
			shops: Object.fromEntries([["L", leader], ...rows.map(({shop}, i) => [`S${i + 1}`, shop])]),
			usage: count(usage?.input) && count(usage?.output) ? {input: usage.input, output: usage.output} : undefined,
		};
	} catch (error) {
		if (error?.name === "TimeoutError") return fallback("规则回退 · Agent 超时");
		return fallback("规则回退 · Agent 响应不可用");
	}
}

function present(facts, {health, candidates, analysis, anonymize}) {
	const {range, shops, totalVisits, unknownVisits, orders, unknownOrders} = facts;
	const labels = new Map(shops.map((shop, index) => {
		if (anonymize) return [shop.id, `店铺${String(index + 1).padStart(3, "0")}`];
		const name = shop.name.replace(/[^\s@]+@[^\s@]+\.[^\s@]+|\+?\d[\d(). -]{6,}\d/gu, "〈联系方式已隐藏〉").trim();
		return [shop.id, name && name !== "〈联系方式已隐藏〉" ? name : "店铺名称未知"];
	}));
	const shopLabel = (shop) => ({name: labels.get(shop.id),
		// Only a verified short ID on the public storefront host can become a link.
		url: !anonymize && typeof shop.short === "string" && shop.short === shop.short.trim() && /^[a-z0-9-]+$/i.test(shop.short)
			? `https://maneki.cc/${shop.short}` : null});
	const {active, lifecycle: l} = reportSummary(facts);
	const windows = ["", "7", "30"];
	const business = (traffic, orderRows, unassigned = false) => windows.map((suffix) => ({
		pv: unassigned ? sum(traffic, `pv${suffix}`) : traffic[`pv${suffix}`],
		uv: unassigned ? null : traffic[`uv${suffix}`], orders: sum(orderRows, `orders${suffix}`),
	}));
	const rows = active.map((shop) => ({...shopLabel(shop), stats: business(shop.visits, [shop.orders]),
		evidence: `${shop.orders.orders7 ? "近7日有交易记录" : shop.orders.orders30 ? "近30日有交易记录" : "近30日无纳入订单"}；最近订单 ${shop.lastOrder || unknown}；最近建档 ${shop.activity.last || unknown}`}));
	rows.push({name: "总计", stats: business(totalVisits, orders)});
	if (unknownVisits.length || unknownOrders.length) {
		rows.push({name: "归属未知（已计入总数）", stats: business(unknownVisits, unknownOrders, true)});
	}
	const recent = shops.filter((shop) => shop.new7).sort((a, b) => b.registered.localeCompare(a.registered));
	return {
		title: "MANEKI 商家运营日报",
		date: `统计日 ${range.day}（${range.timezone === "Asia/Shanghai" ? "北京时间" : range.timezone}）；近7日、近30日均含统计日。`,
		status: analysis.status,
		paragraphs: analysis.paragraphs,
		refs: analysis.shops && Object.fromEntries(Object.entries(analysis.shops).filter(([, shop]) => shop).map(([ref, shop]) => [ref, shopLabel(shop)])),
		intro: `当日新增店铺档案 ${l.newDay} 家；${totalVisits.pv} 次浏览、${totalVisits.uv} 位去重访客、${sum(orders, "orders")} 单。`,
		focusIntro: `按入驻、近期建档与访客/订单证据筛选：展示 ${analysis.choices?.length ?? 0}/${candidates.length} 家。`,
		focus: analysis.choices?.map(({shop, reason, catalog, pv7, orders7, action}) => ({
			...shopLabel(shop), reason: reasonLabels[reason],
			facts: `档案 ${shop.registered || unknown}，当前 ${catalog} 件商品；最近建档 ${shop.activity.last || unknown}；近7日 ${pv7} 次浏览、${orders7} 单；最近订单 ${shop.lastOrder || unknown}${orders7 ? "（近7日有交易记录）" : ""}。`,
			advice: `建议：${suggestions[action]}`,
		})),
		merchant: [
			`近7日入驻 ${l.newWeek} 家、首次可见建档 ${l.firstWeek} 家；统计日恢复建档 ${l.returnedDay} 家。`,
			`距最近可见建档 3–6天 ${l.gap3} 家、7–29天 ${l.gap7} 家、30天及以上 ${l.gap30} 家；无可核实建档 ${l.unobserved} 家。`,
			"商品建档不代表后台登录、编辑或流失；登录、编辑与人工跟进历史未知。",
		],
		// shortcut: list at most eight recent registrations; add a separate detail view if more are needed.
		recent: recent.slice(0, 8).map((shop) => ({...shopLabel(shop), date: shop.registered, catalog: shop.catalog, lastCatalog: shop.activity.last || unknown})),
		recentHidden: Math.max(0, recent.length - 8),
		active: active.length,
		rows,
		health: `健康监控（${probeShop} 门面，${health.checks} 次探测）：` + (health.available
			? `估算故障 ${health.incidents} 次、${(health.duration / 60000).toFixed(1)} 分钟，可用率 ${health.availability.toFixed(2)}%。`
			: `全日故障次数、时长与可用率未知（${health.explanation}）。${health.checks ? `已观测 ${health.failed} 次探测失败。` : ""}`),
		notes: "入驻取档案创建日，商品数取当前目录；恢复建档指间隔至少7个完整无记录日后再次建档。访客跨店去重，总数不等于各店之和。订单排除取消或删除，测试与真实交易无法区分。",
	};
}

const refs = /@(S[1-5]|L)@/g;

function render(view) {
	const label = ({name, url}, linked) => name + (linked && url ? `（${url}）` : "");
	const lines = [view.title, view.date, view.status];
	if (view.paragraphs) {
		for (const paragraph of Object.values(view.paragraphs)) {
			lines.push("", paragraph.replace(refs, (_, id) => `「${label(view.refs[id], id !== "L")}」`));
		}
	} else {
		lines.push(view.intro, "", "优先跟进", view.focusIntro);
		for (const shop of view.focus) lines.push(`• ${label(shop, true)}｜${shop.reason}`, `  ${shop.facts}`, `  ${shop.advice}`);
		if (!view.focus.length) lines.push("本期暂无优先跟进商家。");
		lines.push("", "商家侧：商品建档与入驻", ...view.merchant, view.health);
	}
	lines.push("", "近7日新入驻");
	for (const row of view.recent) lines.push(`${row.name}：档案 ${row.date}，当前 ${row.catalog} 件商品，最近建档 ${row.lastCatalog}。`);
	if (!view.recent.length) lines.push("近7日无新增店铺档案。");
	if (view.recentHidden) lines.push(`另有 ${view.recentHidden} 家近期入驻未逐一列出。`);
	lines.push("", "附表：近30日有访客或订单的店铺", "店铺｜浏览 / 去重访客（当日 · 近7日 · 近30日）｜订单（当日 · 近7日 · 近30日）｜最近证据");
	if (!view.active) lines.push("近30日无已归属店铺的访客或订单。");
	for (const {name, stats, evidence} of view.rows) {
		lines.push(`${name}｜${stats.map(({pv, uv}) => `${pv}/${uv ?? unknown}`).join(" · ")}｜${stats.map((row) => row.orders).join(" · ")}${evidence ? `｜${evidence}` : ""}`);
	}
	lines.push("", `口径：${view.notes}`);
	return lines.join("\n");
}

module.exports = {analyze, followUpCandidates, present, refs, render};
