// Only typed aggregates cross the worker boundary. Merchant labels are resolved by the mailer.
const resultLimit = 5;
const inputBytes = 6144;
const actions = {
	onboard: ["check_order_journey", "offer_catalog_help"],
	first: ["check_order_journey", "offer_catalog_help"],
	returned: ["verify_activity_channel", "check_order_journey"],
	idle7: ["check_return_blocker", "verify_activity_channel"],
	idle3: ["verify_activity_channel", "check_return_blocker"],
};
const suggestions = {
	offer_catalog_help: "请运营确认商品目录是否需要上架协助。",
	check_order_journey: "检查店铺公开入口和从浏览商品到下单的流程，确认是否需要协助。",
	check_return_blocker: "核实近期商品维护是否有阻碍，再决定是否需要协助。",
	verify_activity_channel: "请运营核实是否通过其他方式使用，补记已确认的情况。",
};
const reasonLabels = {
	onboard: "近期入驻",
	first: "近7日首次观测到商品建档",
	returned: "统计日恢复商品建档",
	idle3: "3–6天未观测到商品建档",
	idle7: "7–29天未观测到商品建档",
};
const leads = {
	merchant: ["先看商家侧，", "从入驻和建档来看，", "商家侧的情况是：", "再看商家侧，", "就商品建档而言，"],
	focus: ["接下来看跟进安排：", "关于接下来的跟进，", "跟进方面，", "再说跟进，", "把注意力转到运营跟进："],
	business: ["再看访客和订单，", "从生意侧来看，", "说到店铺的访客和订单，", "先看生意侧，", "访客和订单方面，"],
	health: ["最后看监测和统计限制：", "关于监测，", "监测方面，", "有几项信息要分开看：", "解读时也要留意监测和口径："],
};

function exactKeys(value, keys) {
	return value && typeof value === "object" && !Array.isArray(value) &&
		Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}
const count = (value) => Number.isSafeInteger(value) && value >= 0;
const date = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
	Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const counts = (value, keys) => exactKeys(value, keys) && Object.values(value).every(count);
const metrics = (value) => counts(value, ["pv", "uv", "orders"]);
const dated = (value, day) => value === null || (date(value) && value <= day);

function validInput(input) {
	if (!exactKeys(input, ["day", "lifecycle", "focusTotal", "focus", "business", "leader", "health"]) || !date(input.day)) return false;
	const {day, lifecycle, focusTotal, focus, business, leader, health} = input;
	return counts(lifecycle, ["newDay", "newWeek", "firstWeek", "returnedDay", "gap3", "gap7", "gap30", "unobserved"]) &&
		count(focusTotal) && Array.isArray(focus) && focus.length === Math.min(resultLimit, focusTotal) &&
		focus.every((row) => exactKeys(row, ["reason", "registered", "catalog", "lastCatalog", "pv7", "orders7", "lastOrder"]) &&
			typeof row.reason === "string" && Object.hasOwn(actions, row.reason) &&
			[row.catalog, row.pv7, row.orders7].every(count) && [row.registered, row.lastCatalog, row.lastOrder].every((value) => dated(value, day))) &&
		exactKeys(business, ["day", "week", "month", "active"]) && count(business.active) && [business.day, business.week, business.month].every(metrics) &&
		(business.active === 0 ? leader === null : exactKeys(leader, ["week", "month", "lastOrder", "lastCatalog"]) &&
			metrics(leader.week) && metrics(leader.month) && [leader.lastOrder, leader.lastCatalog].every((value) => dated(value, day))) &&
		exactKeys(health, ["checks", "failed", "estimate"]) && count(health.checks) && count(health.failed) && health.failed <= health.checks &&
		(health.estimate === null || (counts(health.estimate, ["incidents", "duration", "availabilityBp"]) && health.estimate.availabilityBp <= 10000));
}

function evidenceFor({lifecycle: l, focusTotal, focus, business: b, leader, health: h}, advice) {
	const metricsText = (m) => `${m.pv} 次浏览、${m.uv} 位去重访客、${m.orders} 单`;
	const latest = (value) => value || "未知";
	return {
		merchant: {
			R: `统计日新建 ${l.newDay} 家店铺档案，近7日共 ${l.newWeek} 家`,
			C: `近7日首次看到 ${l.firstWeek} 家店铺建档，统计日看到 ${l.returnedDay} 家恢复建档`,
			P: `距最近可见建档 3–6天的有 ${l.gap3} 家、7–29天的有 ${l.gap7} 家、30天及以上的有 ${l.gap30} 家，另有 ${l.unobserved} 家无可核实建档`,
		},
		focus: {
			F: focusTotal ? `优先关注 ${focus.length} 家店铺（共筛出 ${focusTotal} 家）` : "本期没有筛出需优先跟进的店铺",
			...Object.fromEntries(focus.map((row, i) => {
				const id = `S${i + 1}`;
				const facts = `@${id}@${reasonLabels[row.reason]}，档案日期 ${latest(row.registered)}，当前 ${row.catalog} 件商品，最近建档 ${latest(row.lastCatalog)}；近7日 ${row.pv7} 次浏览、${row.orders7} 单，最近订单 ${latest(row.lastOrder)}`;
				return [id, advice ? `${facts}。建议：${suggestions[advice[i]].slice(0, -1)}` : facts];
			})),
		},
		business: {
			B: `统计范围内，当日有 ${metricsText(b.day)}；近7日为 ${metricsText(b.week)}，近30日为 ${metricsText(b.month)}`,
			A: `近30日有 ${b.active} 家已归属店铺录得访客或订单`,
			...(leader ? {L: `@L@近7日有 ${metricsText(leader.week)}，近30日有 ${leader.month.orders} 单；最近订单 ${latest(leader.lastOrder)}，最近建档 ${latest(leader.lastCatalog)}`} : {}),
		},
		health: {
			H: `样本门面共采到 ${h.checks} 次探测，其中 ${h.failed} 次失败；` + (h.estimate
				? `估算故障 ${h.estimate.incidents} 次、${(h.estimate.duration / 60000).toFixed(1)} 分钟，可用率 ${(h.estimate.availabilityBp / 100).toFixed(2)}%`
				: "探测覆盖不足，全日故障次数、时长与可用率未知"),
			M: "商品建档不等于后台登录或编辑，登录、编辑和人工跟进历史未知；订单排除取消或删除，但无法区分测试与真实交易，也不代表商家后台活跃",
		},
	};
}

function validOutput(input, output) {
	if (!validInput(input) || !exactKeys(output, ["paragraphs", "advice"]) || !exactKeys(output.paragraphs, Object.keys(leads)) ||
		!Array.isArray(output.advice) || output.advice.length !== input.focus.length ||
		!output.advice.every((action, i) => actions[input.focus[i].reason].includes(action))) return false;
	const evidence = evidenceFor(input);
	return Object.entries(output.paragraphs).every(([section, paragraph]) => {
		if (typeof paragraph !== "string" || paragraph.length > 360 || !paragraph.endsWith("。")) return false;
		// shortcut: constrain editorial transitions, not factual claims; expand the phrase set if prose becomes repetitive.
		const parts = paragraph.slice(0, -1).split(/[。；]/);
		const required = Object.keys(evidence[section]);
		const seen = [];
		let hasLead = false;
		for (const sentence of parts) {
			const prefix = leads[section].find((lead) => sentence.startsWith(lead));
			hasLead ||= Boolean(prefix);
			const part = prefix ? sentence.slice(prefix.length) : sentence;
			const id = part.slice(1, -1);
			if (part !== `{${id}}` || !required.includes(id) || seen.includes(id)) return false;
			seen.push(id);
		}
		return hasLead && seen.length === required.length && (section !== "focus" || seen.every((id, i) => id === required[i]));
	});
}

module.exports = {actions, count, evidenceFor, inputBytes, leads, reasonLabels, resultLimit, suggestions, validInput, validOutput};
