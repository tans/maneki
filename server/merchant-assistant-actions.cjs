const moment = require("moment");
const monk = require("monk");

class ActionError extends Error {}

const japanTime = (time) => moment.utc(time).utcOffset(540);
const text = (value) => typeof value === "string" ? value.slice(0, 120) : "";
const roundedMoney = (value) => Math.round((Number(value) || 0) * 100) / 100;
const visible = {deleted: {$ne: true}};
const failure = (message) => { throw new ActionError(message); };

function orderPeriod(period, now) {
	const today = japanTime(now).startOf("day");
	const periods = {
		today: () => today.clone(),
		this_week: () => today.clone().startOf("isoWeek"),
		last_week: () => today.clone().startOf("isoWeek").subtract(1, "week"),
		this_month: () => today.clone().startOf("month"),
	};
	if (!Object.hasOwn(periods, period)) failure("集計期間を指定してください。");
	const start = periods[period]();
	const end = period === "last_week" ? start.clone().add(1, "week") : japanTime(now);
	return {
		from: start.format("YYYY-MM-DD"),
		to: end.clone().subtract(period === "last_week" ? 1 : 0, "millisecond").format("YYYY-MM-DD"),
		createTime: {$gte: start.toDate(), $lt: end.toDate()},
	};
}

async function orderSummary(db, shop, period, now) {
	const {from, to, createTime} = orderPeriod(period, now);
	const asNumber = (input) => ({$convert: {input, to: "double", onError: 0, onNull: 0}});
	const [result] = await db.ORDER.aggregate([
		{$match: {shopid: shop._id, ...visible, status: {$ne: -1}, createTime}},
		{$project: {
			subtotal: asNumber("$total"),
			lineTotal: {$sum: {$map: {input: {$ifNull: ["$items", []]}, as: "item",
				in: {$multiply: [asNumber("$$item.price"), asNumber("$$item.cnt")]}}}},
			shipping: asNumber("$shipping"),
			tax: asNumber("$tax"),
		}},
		{$project: {base: {$cond: [{$ne: ["$subtotal", 0]}, "$subtotal", "$lineTotal"]}, shipping: 1, tax: 1}},
		{$group: {_id: null, orders: {$sum: 1}, revenue: {$sum: {
			$add: ["$base", "$shipping", {$divide: [{$multiply: ["$base", "$tax"]}, 100]}],
		}}}},
	], {maxTimeMS: 3000});
	return {from, to, currency: "JPY", orders: result?.orders ?? 0, revenueIncludingTaxAndShipping: roundedMoney(result?.revenue)};
}

const schema = (properties = {}, required = Object.keys(properties)) => ({
	type: "object", properties, required, additionalProperties: false,
});
const choice = (...values) => ({type: typeof values[0] === "number" ? "integer" : "string", enum: values});
const string = (maxLength) => ({type: "string", maxLength, minLength: 1});
const objectId = {type: "string", pattern: "^[a-fA-F0-9]{24}$"};
const integer = (minimum, maximum) => ({type: "integer", minimum, maximum});

const tools = {
	order_summary: {
		description: "Query actual order count and sales in JPY, with tax and shipping, excluding canceled and deleted orders. Japan time, week starts Monday.",
		parameters: schema({period: choice("today", "this_week", "last_week", "this_month")}),
		run: (db, shop, {period}, now) => orderSummary(db, shop, period, now),
	},
	shop_overview: {
		description: "Read this shop's name, business status, product count, category count and number of assigned customer QR codes.",
		parameters: schema(),
		async run(db, shop) {
			const filter = {shopid: shop._id, ...visible};
			const [products, categories, assignedCustomerCodes] = await Promise.all([
				db.ITEM.count(filter), db.CATE.count(filter), db.QRCODE.count({shopid: shop._id}),
			]);
			return {name: text(shop.name), status: shop.status, products, categories, assignedCustomerCodes};
		},
	},
	search_products: {
		description: "Find up to 12 items by literal name or code, or pass an empty query to list items. Includes regular price, stock and status.",
		parameters: schema({query: {type: "string", maxLength: 100}}),
		async run(db, shop, {query}) {
			const filter = {shopid: shop._id, ...visible};
			if (query.trim()) {
				const regex = {$regex: query.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i"};
				filter.$or = [{name: regex}, {code: regex}];
			}
			const products = await db.ITEM.find(filter, {
				fields: ["name", "code", "price", "unit", "stock", "status"], sort: {priority: -1, _id: 1}, limit: 13,
			});
			return {hasMore: products.length > 12, products: products.slice(0, 12).map((item) => ({
				id: String(item._id), name: text(item.name), code: text(item.code), unit: text(item.unit),
				regularPrice: item.price ?? null, stock: item.stock ?? null, status: item.status ?? null,
			}))};
		},
	},
	list_categories: {
		description: "List up to 25 categories and their IDs for the current shop.",
		parameters: schema(),
		async run(db, shop) {
			const categories = await db.CATE.find({shopid: shop._id, ...visible}, {
				fields: ["name", "status"], sort: {priority: -1, _id: 1}, limit: 26,
			});
			return {hasMore: categories.length > 25, categories: categories.slice(0, 25).map((category) => ({
				id: String(category._id), name: text(category.name), status: category.status ?? null,
			}))};
		},
	},
	prepare_shop_update: {
		description: "Prepare a shop name or open/closed status change for the merchant to confirm. Status 1=open, -1=closed. Do not claim it was applied.",
		parameters: schema({field: choice("name", "status"), value: {anyOf: [string(120), choice(-1, 1)]}}),
		async prepare(db, shop, {field, value}) {
			const labels = field === "name" ? ["店舗名", null] : ["営業状態", {"-1": "OFF", 0: "OFF", 1: "ON"}];
			return change("SHOP", {_id: shop._id}, shop, field, value, ...labels);
		},
	},
	prepare_category_create: {
		description: "Prepare creation of one top-level category. Do not claim it was created.",
		parameters: schema({name: string(120)}),
		async prepare(db, shop, {name}) {
			return {
				summary: `カテゴリを追加「${name}」`,
				create: {shopid: shop._id, name, status: 1, priority: 0},
			};
		},
	},
	prepare_category_rename: {
		description: "Prepare a category rename. Look up the current category first. Do not claim it was applied.",
		parameters: schema({id: objectId, name: string(120)}),
		async prepare(db, shop, {id, name}) {
			return recordChange(db, shop, "CATE", id, "name", name, "カテゴリ名");
		},
	},
	prepare_product_update: {
		description: "Prepare a single product name, regular price, or listing status change. Search to identify the product first. Status 1=available, 0=out of stock, -1=hidden. Do not claim it was applied.",
		parameters: schema({id: objectId, field: choice("name", "price", "status"), value: {anyOf: [string(120), integer(-1, 100000000)]}}),
		async prepare(db, shop, {id, field, value}) {
			const labels = {
				name: ["商品名", null],
				price: ["通常価格", null],
				status: ["表示状態", {"-1": "非表示", 0: "在庫切れ", 1: "在庫あり"}],
			};
			return recordChange(db, shop, "ITEM", id, field, value, ...labels[field]);
		},
	},
};

function change(collection, filter, record, field, value, label, values) {
	if (field === "name" && typeof value !== "string") failure("名前を文字で指定してください。");
	if (field === "price" && (!Number.isInteger(value) || value < 0)) failure("通常価格を0以上の整数で指定してください。");
	const validStatuses = collection === "SHOP" ? [-1, 1] : [-1, 0, 1];
	if (field === "status" && !validStatuses.includes(value)) failure("状態の指定が不正です。");
	const before = record[field];
	if (before === value) failure("すでに指定された値です。");
	const display = (entry) => values?.[entry] ?? (entry == null || entry === "" ? "未設定" : text(String(entry)));
	const target = field === "name" ? label : `${label}（${text(record.name)}）`;
	return {
		summary: `${target}：${display(before)} → ${display(value)}`,
		collection, filter: {...filter, [field]: before === undefined ? {$exists: false} : before},
		set: {[field]: value},
	};
}

async function recordChange(db, shop, collection, id, field, value, label, labels) {
	const filter = {_id: monk.id(id), shopid: shop._id, ...visible};
	const record = await db[collection].findOne(filter);
	if (!record) failure("現在の店舗で対象が見つかりません。");
	return change(collection, {...filter, name: record.name}, record, field, value, label, labels);
}

function normalize(schema, value) {
	if (schema.anyOf) {
		for (const type of schema.anyOf) {
			const result = normalize(type, value);
			if (result !== undefined) return result;
		}
		return;
	}
	if (schema.enum) return schema.enum.includes(value) ? value : undefined;
	if (schema.type === "integer") return Number.isInteger(value) && value >= schema.minimum && value <= schema.maximum ? value : undefined;
	if (typeof value !== "string") return;
	const trimmed = value.trim();
	if (schema.pattern) return new RegExp(schema.pattern).test(trimmed) ? trimmed : undefined;
	return trimmed.length >= (schema.minLength ?? 0) && trimmed.length <= schema.maxLength ? trimmed : undefined;
}

function toolArguments(spec, params) {
	if (!params || typeof params !== "object" || Array.isArray(params) ||
		Object.keys(params).length !== spec.required.length) failure("操作の入力が不正です。");
	const result = {};
	for (const [field, type] of Object.entries(spec.properties)) {
		const value = normalize(type, params[field]);
		if (value === undefined) failure("操作の入力が不正です。");
		result[field] = value;
	}
	return result;
}

async function evaluateTool(db, shop, name, params, now = Date.now()) {
	if (typeof name !== "string" || !Object.hasOwn(tools, name)) failure("この操作には対応していません。");
	const tool = tools[name];
	const input = toolArguments(tool.parameters, params);
	if (tool.prepare) return {proposal: await tool.prepare(db, shop, input)};
	return {data: await tool.run(db, shop, input, now)};
}

async function applyProposal(db, proposal) {
	if (proposal.create) {
		const existing = await db.CATE.findOne({shopid: proposal.create.shopid, name: proposal.create.name, ...visible});
		if (existing) failure("同じ名前のカテゴリがすでにあります。");
		await db.CATE.insert(proposal.create);
		return;
	}
	const updated = await db[proposal.collection].findOneAndUpdate(proposal.filter, {$set: proposal.set}, {fields: ["_id"]});
	if (!updated) failure("対象が変更されています。もう一度依頼してください。");
}

const merchantTools = Object.entries(tools).map(([name, {description, parameters}]) => ({name, description, parameters}));
module.exports = {merchantTools, evaluateTool, applyProposal, ActionError};
