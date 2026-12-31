const {localDay, startOfDay} = require("./daily-ops-facts.cjs");

const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;
const id = (value) => typeof value === "string" && /^[0-9a-f]{24}$/.test(value) ? value : "";
const bsonId = (value) => id(value?._bsontype === "ObjectId" ? value.toHexString() : value);
const timezone = "Asia/Shanghai";

function monthRange(month, now = new Date()) {
	const today = localDay(now, timezone);
	const shift = (value, offset) => {
		const date = new Date(`${value}-01T00:00:00Z`);
		date.setUTCMonth(date.getUTCMonth() + offset);
		return date.toISOString().slice(0, 7);
	};
	month ||= shift(today.slice(0, 7), -1);
	if (!monthPattern.test(month) || month < "1900-01" || month >= today.slice(0, 7)) {
		throw new Error("月报月份必须是已结束的 YYYY-MM");
	}
	const boundary = (value) => startOfDay(`${value}-01`, timezone);
	return {month, today, timezone, prior: boundary(shift(month, -1)), start: boundary(month), end: boundary(shift(month, 1))};
}

const email = (value) => typeof value === "string" && value.length <= 254 &&
	/^[\w.!#$%&'*+/=?^`{|}~-]+@[a-z\d](?:[a-z\d.-]*[a-z\d])?\.[a-z]{2,}$/i.test(value.trim())
	? value.trim().toLowerCase() : "";
const safeLabel = (value) => typeof value === "string" ? value.replace(/[\p{Cc}\p{Cf}]/gu, " ").trim().slice(0, 90) : "";
const currencies = new Set(Intl.supportedValuesOf("currency"));
const digits = (code) => new Intl.NumberFormat("en", {style: "currency", currency: code}).resolvedOptions().maximumFractionDigits;

function readConfig(config) {
	if (!config || typeof config !== "object" || Array.isArray(config)) throw new Error("月报配置无效");
	return new Map(Object.entries(config).map(([shopId, row]) => {
		if (!id(shopId) || !row || Object.getPrototypeOf(row) !== Object.prototype ||
			Object.keys(row).some((key) => !["ownerEmail", "language", "label", "currencyByMonth", "currencyByOrder"].includes(key)) ||
			(row.ownerEmail !== undefined && !email(row.ownerEmail)) ||
			(row.language !== undefined && !["ja", "en"].includes(row.language)) ||
			(row.label !== undefined && !safeLabel(row.label)) ||
			[row.currencyByMonth, row.currencyByOrder].some((mapping, i) => mapping !== undefined &&
				(!mapping || Object.getPrototypeOf(mapping) !== Object.prototype || Object.entries(mapping)
					.some(([key, code]) => !(i ? id(key) : monthPattern.test(key)) || !currencies.has(code))))) {
			throw new Error("月报店铺配置无效");
		}
		return [shopId, {...row, ownerEmail: email(row.ownerEmail), label: safeLabel(row.label)}];
	}));
}

// Legacy submissions can carry arbitrary fields. Trust only currency backed by operator-reviewed evidence.
function currencyFor(config, order) {
	return config?.currencyByOrder?.[bsonId(order._id)] || config?.currencyByMonth?.[localDay(order.createTime, timezone).slice(0, 7)];
}

function minor(value, currency) {
	const scale = digits(currency);
	const str = typeof value === "number" ? value.toFixed(scale) : typeof value === "string" ? value.trim() : "";
	if (!/^\d+(?:\.\d+)?$/.test(str)) return null;
	const [whole, fraction = ""] = str.split(".");
	if (/[1-9]/.test(fraction.slice(scale))) return null;
	const units = Number(whole + fraction.slice(0, scale).padEnd(scale, "0"));
	if (!Number.isSafeInteger(units) || (typeof value === "number" && Math.abs(Number(str) - value) > 1e-9)) return null;
	return units;
}
const quantity = (value) => typeof value === "number" || (typeof value === "string" && /^\d+$/.test(value)) ? Number(value) : NaN;
const eligible = (order) => order.status !== -1 && order.status !== "-1" && order.deleted !== true;
const counter = (map, key, initial) => {
	if (!map.has(key)) map.set(key, initial);
	return map.get(key);
};
const stats = () => ({records: 0, included: 0, cancelled: 0, removed: 0, unpriced: 0, money: new Map()});
const maxTimeMS = 15000;
const queryOptions = (projection) => ({projection, maxTimeMS});
const shopFilter = (shop) => ({shopid: {$in: [shop._id, bsonId(shop._id)]}});

function productLabel(item, live) {
	const name = safeLabel(item.name);
	const publicName = live && typeof item.status === "number" && item.status >= 0 && item.deleted !== true && !item.hide;
	const jan = typeof item.jan === "string" || Number.isSafeInteger(item.jan) ? String(item.jan).trim() : "";
	const validJan = /^(?:\d{8}|\d{13})$/.test(jan) && [...jan].reverse().reduce((sum, digit, i) => sum + Number(digit) * (i % 2 ? 3 : 1), 0) % 10 === 0;
	return {
		label: publicName && !/@|https?:|www\.|\d[\d ()-]{8,}\d/i.test(name) ? name : "",
		jan: validJan ? jan : "",
		code: typeof item.code === "string" && /^(?=.*[a-z])[a-z\d][a-z\d._/-]{0,39}$/i.test(item.code) ? item.code : "",
	};
}

async function listShops(db, range) {
	const shops = await db.collection("z03_shop").find({}, {...queryOptions({_id: 1, email: 1}), sort: {_id: 1}}).toArray();
	return shops.filter((shop) => shop._id?.getTimestamp?.() < range.end && bsonId(shop._id));
}

async function collectShop(db, shop, range, config) {
	const [current, prior] = [stats(), stats()];
	const belongs = (row) => bsonId(row.shopid) === bsonId(shop._id);
	const [live, archived] = await Promise.all(["z03_item", "z03_item_remove"].map(async (name) =>
		(await db.collection(name).find(shopFilter(shop), queryOptions({shopid: 1, createTime: 1, name: 1, jan: 1, code: 1, status: 1, deleted: 1, hide: 1})).toArray()).filter(belongs)));
	const items = new Map([...archived, ...live].map((item) => [bsonId(item._id), item]).filter(([key]) => key));
	const liveIds = new Set(live.map((item) => bsonId(item._id)).filter(Boolean));
	const created = [...items.values()].filter((item) => {
		const inserted = item._id?.getTimestamp?.();
		return item.createTime instanceof Date && inserted && Math.abs(inserted - item.createTime) <= 2000 &&
			item.createTime >= range.start && item.createTime < range.end;
	}).length;
	const product = new Map();
	let unmatchedLines = 0;
	let unpricedLines = 0;
	const orders = db.collection("z03_order").find({...shopFilter(shop), createTime: {$gte: range.prior, $lt: range.end}},
		queryOptions({shopid: 1, createTime: 1, status: 1, deleted: 1, total: 1, "items._id": 1, "items.cnt": 1, "items.price": 1}));
	for await (const order of orders) {
		if (!belongs(order) || !(order.createTime instanceof Date) || order.createTime < range.prior || order.createTime >= range.end) continue;
		const value = order.createTime >= range.start ? current : prior;
		value.records++;
		if (!eligible(order)) {
			if (order.status === -1 || order.status === "-1") value.cancelled++;
			else value.removed++;
			continue;
		}
		value.included++;
		const currency = currencyFor(config, order);
		const subtotal = currency ? minor(order.total, currency) : null;
		if (currency) {
			const entry = counter(value.money, currency, {orders: 0, priced: 0, sum: 0n});
			entry.orders++;
			if (subtotal !== null) { entry.sum += BigInt(subtotal); entry.priced++; }
		}
		if (subtotal === null) value.unpriced++;
		if (value !== current) continue;
		if (!Array.isArray(order.items) || !order.items.length) { unmatchedLines++; continue; }
		for (const line of order.items) {
			const key = bsonId(line?._id);
			const count = quantity(line?.cnt);
			if (!items.has(key) || !Number.isSafeInteger(count) || count < 1) { unmatchedLines++; continue; }
			const entry = product.get(key) || counter(product, key, {...productLabel(items.get(key), liveIds.has(key)), count: 0n, money: new Map()});
			entry.count += BigInt(count);
			const price = currency ? minor(line.price, currency) : null;
			if (price === null) unpricedLines++;
			else entry.money.set(currency, (entry.money.get(currency) || 0n) + BigInt(price) * BigInt(count));
		}
	}
	return {current, prior, created, catalog: live.length,
		withoutLines: !unmatchedLines && liveIds.size === live.length ? [...liveIds].filter((key) => !product.has(key)).length : null,
		product, unmatchedLines, unpricedLines, active: current.records > 0 || created > 0};
}

module.exports = {bsonId, collectShop, digits, email, listShops, minor, monthRange, readConfig};
