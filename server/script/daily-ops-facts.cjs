const DAY = 86400000;
const NO_SHOP = "";
const dateFormatters = new Map();

function localDay(date, timezone) {
	if (!dateFormatters.has(timezone)) {
		dateFormatters.set(timezone, new Intl.DateTimeFormat("sv-SE", {
			timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
		}));
	}
	return dateFormatters.get(timezone).format(date);
}

function shiftDay(day, offset) {
	return new Date(Date.parse(day) + offset * DAY).toISOString().slice(0, 10);
}

function startOfDay(day, timezone) {
	// Search for the first instant in the local calendar day, including DST transitions.
	const midnight = Date.parse(day);
	let low = midnight - DAY;
	let high = midnight + DAY;
	while (low < high) {
		const middle = Math.floor((low + high) / 2);
		if (localDay(middle, timezone) < day) low = middle + 1;
		else high = middle;
	}
	return new Date(high);
}

function reportRange(date, timezone, now = new Date()) {
	const today = localDay(now, timezone);
	const day = date || shiftDay(today, -1);
	if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day)) ||
		shiftDay(day, 0) !== day || day >= today) {
		throw new Error("报告日必须是已结束的有效日期（YYYY-MM-DD）");
	}
	return {
		day, timezone, today,
		start: startOfDay(day, timezone),
		end: startOfDay(shiftDay(day, 1), timezone),
		week: startOfDay(shiftDay(day, -6), timezone),
		month: startOfDay(shiftDay(day, -29), timezone),
	};
}

const asId = (value) => /^[a-f0-9]{24}$/i.test(String(value ?? "")) ? String(value).toLowerCase() : NO_SHOP;
const dayGap = (later, earlier) => (Date.parse(later) - Date.parse(earlier)) / DAY;
const clean = (value) => typeof value === "string"
	? value.replace(/[\p{Cc}\p{Cf}|]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 100)
	: "";
const zero = () => ({pv: 0, uv: 0, pv7: 0, uv7: 0, pv30: 0, uv30: 0});
const noOrders = () => ({orders: 0, orders7: 0, orders30: 0, all: 0, last: null, excluded: 0});

function activityFor(days, catalog, reportDay) {
	const ordered = [...new Set(days)].sort();
	const first = ordered.at(0) ?? null;
	const last = ordered.at(-1) ?? null;
	const prior = ordered.at(-2) ?? null;
	const gap = last === null ? null : dayGap(reportDay, last);
	const days7 = ordered.filter((day) => dayGap(reportDay, day) < 7).length;
	let state;
	if (!last) state = catalog ? "unknown" : "noEvidence";
	else if (last === reportDay && !prior) state = "first";
	else if (last === reportDay && dayGap(last, prior) >= 8) state = "returned";
	else if (gap >= 7) state = "idle7";
	else if (gap >= 3) state = "idle3";
	else if (days7 >= 2) state = "continued";
	else state = "recent";
	return {first, last, prior, gap, days7, state};
}

function visitStats(range, filter) {
	const sumSince = (date) => ({$sum: {$cond: [{$gte: ["$createTime", date]}, 1, 0]}});
	const groupVisitors = (shop) => [
		{$group: {
			_id: {shop, visitor: "$visitor"},
			pv: sumSince(range.start), pv7: sumSince(range.week), pv30: {$sum: 1},
		}},
		{$group: {
			_id: "$_id.shop",
			pv: {$sum: "$pv"}, pv7: {$sum: "$pv7"}, pv30: {$sum: "$pv30"},
			uv: {$sum: {$cond: [{$gt: ["$pv", 0]}, 1, 0]}},
			uv7: {$sum: {$cond: [{$gt: ["$pv7", 0]}, 1, 0]}}, uv30: {$sum: 1},
		}},
	];
	return [
		{$match: {...filter, createTime: {$gte: range.month, $lt: range.end}}},
		{$project: {
			shop: normalizedShop, createTime: 1,
			visitor: {$switch: {branches: [
				{case: {$gt: [{$ifNull: ["$uuid", ""]}, ""]}, then: ["uuid", "$uuid"]},
				{case: {$gt: [{$ifNull: ["$ip", ""]}, ""]}, then: ["ip", "$ip"]},
			], default: ["visit", "$_id"]}},
		}},
		{$facet: {shops: groupVisitors("$shop"), total: groupVisitors(null)}},
	];
}

const normalizedShop = {$toLower: {$convert: {input: "$shopid", to: "string", onError: "", onNull: ""}}};

function orderStats(range, filter) {
	const sumSince = (date) => ({$sum: {$cond: [{$and: ["$eligible", {$gte: ["$createTime", date]}]}, 1, 0]}});
	return [
		{$match: {...filter, createTime: {$type: "date", $lt: range.end}}},
		{$project: {
			shop: normalizedShop, createTime: 1,
			eligible: {$and: [{$ne: ["$deleted", true]}, {$not: [{$in: ["$status", [-1, "-1"]]}]}]},
		}},
		{$group: {
			_id: "$shop", orders: sumSince(range.start), orders7: sumSince(range.week),
			orders30: sumSince(range.month), all: {$sum: {$cond: ["$eligible", 1, 0]}},
			last: {$max: {$cond: ["$eligible", "$createTime", null]}},
			excluded: {$sum: {$cond: [
				{$and: [{$not: ["$eligible"]}, {$gte: ["$createTime", range.start]}]}, 1, 0,
			]}},
		}},
	];
}

async function readFacts(db, range, shopShort, ObjectId) {
	const aggregate = (collection, pipeline) => db.collection(collection)
		.aggregate(pipeline, {allowDiskUse: true, maxTimeMS: 15000}).toArray();
	const shopQuery = shopShort ? {$or: [{short: shopShort}, {shortname: shopShort}]} : {};
	const allShops = await db.collection("z03_shop").find(shopQuery, {
		projection: {_id: 1, name: 1, short: 1, shortname: 1}, maxTimeMS: 15000, sort: {_id: 1},
	}).toArray();
	if (shopShort && allShops.length !== 1) throw new Error("无法唯一定位店铺");
	const filter = shopShort ? {shopid: {$in: [allShops[0]._id, String(allShops[0]._id)]}} : {};
	const objectIdBoundary = (date) => ObjectId.createFromTime(date.getTime() / 1000);
	const itemPipeline = [
		{$match: filter},
		{$project: {shop: normalizedShop, created: "$createTime"}},
	];
	const [[visits], orders, items, removed, qrcodes] = await Promise.all([
		aggregate("z03_visit", visitStats(range, filter)),
		aggregate("z03_order", orderStats(range, filter)),
		aggregate("z03_item", itemPipeline),
		aggregate("z03_item_remove", itemPipeline),
		db.collection("qrcode").countDocuments({
			...filter, _id: {$gte: objectIdBoundary(range.start), $lt: objectIdBoundary(range.end)},
		}, {maxTimeMS: 15000}),
	]);
	return combineFacts({allShops, visits, orders, items, removed, qrcodes, range, shopShort});
}

function combineFacts({allShops, visits, orders, items, removed, qrcodes, range, shopShort}) {
	const shopRows = new Map();
	const shortCounts = new Map();
	for (const shop of allShops) {
		for (const short of new Set([shop.short, shop.shortname])) {
			shortCounts.set(short, (shortCounts.get(short) || 0) + 1);
		}
	}
	let missingRegistration = 0;
	for (const shop of allShops) {
		const created = shop._id?.getTimestamp?.();
		if (created >= range.end) continue;
		if (!(created instanceof Date)) missingRegistration += 1;
		const short = !shopShort && [shop.shortname, shop.short].find((value) => typeof value === "string" &&
			value === value.trim() && /^(?:[a-z][a-z0-9-]{1,30}[a-z0-9]|[0-9]{1,6})$/i.test(value) && shortCounts.get(value) === 1);
		shopRows.set(String(shop._id), {
			id: String(shop._id), name: clean(shop.name), short,
			registered: created instanceof Date ? localDay(created, range.timezone) : null,
			catalog: 0, evidence: [], visits: zero(), orders: noOrders(),
		});
	}
	const seenItems = new Set();
	for (const [rows, live] of [[items, true], [removed, false]]) {
		for (const item of rows) {
			const shop = shopRows.get(asId(item.shop));
			if (!shop) continue;
			if (live) shop.catalog += 1;
			const id = String(item._id);
			if (seenItems.has(id)) continue;
			seenItems.add(id);
			const created = item.created;
			const inserted = item._id?.getTimestamp?.();
			// The add-item route stamps a BSON Date. Copies can inherit an old
			// timestamp; accept it only when corroborated by the creation ID.
			if (!(created instanceof Date) || !(inserted instanceof Date) ||
				Math.abs(created - inserted) > 2000 || created >= range.end) continue;
			const day = localDay(created, range.timezone);
			if (shop.registered && day >= shop.registered) shop.evidence.push(day);
		}
	}
	const unknownVisits = [];
	const unknownOrders = [];
	for (const row of visits.shops) {
		const shop = shopRows.get(asId(row._id));
		if (shop) shop.visits = row;
		else unknownVisits.push(row);
	}
	for (const row of orders) {
		const shop = shopRows.get(asId(row._id));
		if (shop) shop.orders = row;
		else unknownOrders.push(row);
	}
	const shops = [...shopRows.values()].map(({evidence, ...shop}) => ({
		...shop,
		activity: activityFor(evidence, shop.catalog, range.day),
		lastOrder: shop.orders.last ? localDay(shop.orders.last, range.timezone) : null,
		new7: shop.registered !== null && dayGap(range.day, shop.registered) < 7,
	}));
	return {range, shops, totalVisits: visits.total[0] || zero(), unknownVisits, orders, unknownOrders, qrcodes, missingRegistration};
}

module.exports = {activityFor, combineFacts, dayGap, localDay, orderStats, readFacts, reportRange, shiftDay, startOfDay, visitStats};
