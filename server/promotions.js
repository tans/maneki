const {randomUUID} = require("crypto");

const validId = (value) => /^[a-f0-9]{24}$/i.test(String(value || ""));
const number = (value) => {
	if (typeof value === "number") return value;
	return typeof value === "string" && value.trim() ? Number(value) : NaN;
};

function parseJapanTime(value) {
	if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value)) {
		return null;
	}
	const local = new Date(value + ":00Z");
	if (!Number.isFinite(+local) || local.toISOString().slice(0, 16) !== value) return null;
	return new Date(+local - 9 * 60 * 60 * 1000);
}

function priceFor(value, customerRate, promotion) {
	const base = number(value);
	const rate = number(customerRate);
	const customerPrice = rate > 0 ? Math.round(base * rate / 100) : base;
	const salePrice = promotion ? Math.round(base * promotion.rate / 100) : Infinity;
	return salePrice < customerPrice
		? {price: salePrice, promotion: {id: promotion._id, rate: promotion.rate}}
		: {price: customerPrice};
}

async function activeById(db, shopid, items, now) {
	const ids = [...new Set(items.map((item) => item.promotionId).filter(validId).map(String))];
	if (!ids.length) return new Map();
	// Promotion IDs on products are stored as strings.
	const promotions = await db.PROMOTION.find({
		shopid,
		_id: {$in: ids},
		disabled: false,
		startsAt: {$lte: now},
		endsAt: {$gt: now},
	});
	return new Map(promotions.map((promotion) => [String(promotion._id), promotion]));
}

const managed = (item) => item.promotionPricing === true || Boolean(item.promotionId);

async function decorateItems(db, shopid, items, qrcode, now = new Date()) {
	const promotions = await activeById(db, shopid, items, now);
	for (const item of items) {
		delete item.originalPrice;
		delete item.promotion;
		const promotion = promotions.get(String(item.promotionId));
		const rate = qrcode && (!managed(item) || String(qrcode.shopid) === String(shopid))
			? qrcode.discount
			: null;
		if (!promotion) {
			if (managed(item)) {
				const {price} = priceFor(item.price, rate, null);
				if (Number.isFinite(price)) item.price = price;
			} else if (rate) {
				item.price = Math.round(item.price * rate / 100);
			}
			continue;
		}
		const regularPrice = number(item.price);
		const base = priceFor(item.price, rate, promotion);
		if (Number.isFinite(base.price)) item.price = base.price;
		if (base.promotion) {
			item.originalPrice = regularPrice;
			item.promotion = base.promotion;
		}
		for (const batch of item.batchs || []) {
			delete batch.originalPrice;
			delete batch.promotion;
			const regularBatchPrice = number(batch.price);
			const quote = priceFor(batch.price, null, promotion);
			if (Number.isFinite(quote.price)) batch.price = quote.price;
			if (quote.promotion) {
				batch.originalPrice = regularBatchPrice;
				batch.promotion = quote.promotion;
			}
		}
	}
}

async function annotateActivePromotions(db, shopid, items, now = new Date()) {
	const promotions = await activeById(db, shopid, items, now);
	for (const item of items) {
		delete item.promotion;
		const promotion = promotions.get(String(item.promotionId));
		if (promotion) item.promotion = {id: promotion._id, rate: promotion.rate};
	}
	return items;
}

// Batch prices have historically been independent of QR customer discounts.
function findBatch(item, line) {
	const batches = item.batchs || [];
	if (line.batchId) return batches.find((batch) => batch.batchId === line.batchId);
	const label = line.color ? item.name + " " + line.color.name : item.name;
	const matches = batches.filter((batch) =>
		line.name === label + " " + batch.name &&
		String(line.batchstock || 1) === String(batch.number || 1),
	);
	return matches.length === 1 ? matches[0] : null;
}

async function quoteCart(db, shop, order, itemsById, now) {
	const items = order.items.map((line) => itemsById.get(String(line._id)));
	if (!items.some((item) => item && managed(item))) return null;
	const promotions = await activeById(db, shop._id, items.filter(Boolean), now);
	const qrNo = number(order.qrNo);
	const qrcode = Number.isSafeInteger(qrNo)
		? await db.QRCODE.findOne({shopid: shop._id, qrNo})
		: null;
	let total = 0;
	let totalCnt = 0;
	const lines = order.items.map((line, index) => {
		const item = items[index];
		if (!item) throw new Error("カートの商品が見つかりません");
		const cnt = number(line.cnt);
		if (!Number.isSafeInteger(cnt) || cnt <= 0) throw new Error("商品の数量が不正です");
		let quote = {price: number(line.price)};
		if (managed(item)) {
			const batch = findBatch(item, line);
			if (!batch && (line.batchId || item.batchs?.length)) {
				throw new Error("規格を確認できません。商品をカートに入れ直してください");
			}
			const regularPrice = number(batch ? batch.price : item.price);
			quote = priceFor(
				regularPrice,
				batch ? null : qrcode?.discount,
				promotions.get(String(item.promotionId)),
			);
			if (quote.promotion) quote.originalPrice = regularPrice;
			if (batch) {
				quote.batchId = batch.batchId;
				quote.batchstock = batch.number || 1;
			}
		}
		if (!Number.isFinite(quote.price) || quote.price < 0) throw new Error("商品の単価が不正です");
		total += quote.price * cnt;
		totalCnt += cnt;
		return quote;
	});
	const shipping = total < 10000 ? Number(shop.shipping) || 0 : 0;
	const tax = Number(shop.tax) || 0;
	const changed = lines.some((line, index) => line.price !== number(order.items[index].price)) ||
		total !== Number(order.total || 0) ||
		shipping !== Number(order.shipping || 0) ||
		tax !== Number(order.tax || 0);
	return {lines, total, totalCnt, shipping, tax, changed};
}

function ensureBatchIds(item) {
	const used = new Set();
	for (const batch of item.batchs || []) {
		if (!batch.batchId || used.has(batch.batchId)) batch.batchId = randomUUID();
		used.add(batch.batchId);
	}
}

module.exports = {
	annotateActivePromotions,
	decorateItems,
	ensureBatchIds,
	managed,
	parseJapanTime,
	quoteCart,
	validId,
};
