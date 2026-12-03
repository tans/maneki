const assert = require("node:assert/strict");
const {decorateItems, ensureBatchIds, parseJapanTime, quoteCart} = require("../promotions");

const shop = {_id: "shop1", tax: 10, shipping: 400};
const qr = {shopid: shop._id, qrNo: 123, discount: 90};
const promotion = {
	_id: "1234567890abcdef12345678",
	shopid: shop._id,
	rate: 80,
	startsAt: parseJapanTime("2026-12-01T09:00"),
	endsAt: parseJapanTime("2026-12-02T09:00"),
	disabled: false,
};
const db = {
	PROMOTION: {
		find: async (query) => {
			return query.shopid === promotion.shopid &&
				query._id.$in.includes(promotion._id) &&
				query.disabled === promotion.disabled &&
				promotion.startsAt <= query.startsAt.$lte &&
				promotion.endsAt > query.endsAt.$gt
				? [promotion] : [];
		},
	},
	QRCODE: {
		findOne: async (query) => query.shopid === qr.shopid && query.qrNo === qr.qrNo ? qr : null,
	},
};
const base = {_id: "item1", name: "単品", price: 1000, promotionId: promotion._id, promotionPricing: true};
const caseItem = {
	_id: "item2", name: "箱入り", price: 1000, promotionId: promotion._id, promotionPricing: true,
	batchs: [{name: "1箱", number: 10, price: "8000"}],
};
const regular = {_id: "item3", name: "対象外", price: 1000};

async function main() {
	assert.equal(promotion.startsAt.toISOString(), "2026-12-01T00:00:00.000Z");
	assert.equal(parseJapanTime("2026-02-30T09:00"), null);
	ensureBatchIds(caseItem);
	const batchId = caseItem.batchs[0].batchId;
	ensureBatchIds(caseItem);
	assert.equal(caseItem.batchs[0].batchId, batchId);

	const catalogAt = async (now, qrcode = qr, shopid = shop._id) => {
		const items = structuredClone([base, caseItem, regular]);
		await decorateItems(db, shopid, items, qrcode, now);
		return items;
	};
	assert.deepEqual((await catalogAt(new Date(+promotion.startsAt - 1))).map((item) => item.price), [900, 900, 900]);
	const active = await catalogAt(promotion.startsAt);
	assert.deepEqual(active.map((item) => item.price), [800, 800, 900]);
	assert.deepEqual(active[0].promotion, {id: promotion._id, rate: 80});
	assert.equal(active[0].originalPrice, 1000);
	assert.equal(active[1].batchs[0].price, 6400);
	assert.equal(active[1].batchs[0].originalPrice, 8000);
	assert.equal((await catalogAt(promotion.endsAt))[0].price, 900);
	assert.equal((await catalogAt(promotion.endsAt, null))[0].price, 1000);
	assert.equal((await catalogAt(promotion.startsAt, qr, "shop2"))[0].price, 1000);

	const itemsById = new Map([base, caseItem, regular].map((item) => [item._id, item]));
	const cart = {
		qrNo: qr.qrNo, total: 8100, tax: 10, shipping: 400,
		items: [
			{_id: base._id, name: base.name, cnt: 1, price: 800},
			{_id: caseItem._id, name: "箱入り 1箱", batchstock: 10, cnt: 1, price: 6400},
			{_id: regular._id, name: regular.name, cnt: 1, price: 900},
		],
	};
	const activeCart = await quoteCart(db, shop, cart, itemsById, promotion.startsAt);
	assert.equal(activeCart.changed, false);
	assert.equal(activeCart.lines[1].batchId, batchId);
	assert.deepEqual(activeCart.lines[1].promotion, {id: promotion._id, rate: 80});
	assert.equal(activeCart.lines[1].originalPrice, 8000);
	const expiredCart = await quoteCart(db, shop, cart, itemsById, promotion.endsAt);
	assert.equal(expiredCart.changed, true);
	assert.equal(expiredCart.total, 9800);
	assert.deepEqual(expiredCart.lines.map((line) => line.price), [900, 8000, 900]);
	assert.equal(expiredCart.lines[0].promotion, undefined);
	promotion.disabled = true;
	assert.deepEqual(await quoteCart(db, shop, cart, itemsById, promotion.startsAt), expiredCart);
	promotion.disabled = false;
	const afterUnlink = new Map(itemsById);
	afterUnlink.set(base._id, {...base, promotionId: null});
	assert.equal((await quoteCart(db, shop, cart, afterUnlink, promotion.startsAt)).lines[0].price, 900);
	assert.equal(await quoteCart(db, shop, {...cart, items: [cart.items[2]]}, itemsById, promotion.startsAt), null);
	await assert.rejects(
		quoteCart(db, shop, {...cart, items: [{...cart.items[1], batchId: "missing"}]}, itemsById, promotion.startsAt),
		/規格/,
	);
	assert.equal(cart.items[0].price, 800);
	console.log("Promotion pricing checks passed");
}

main().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
