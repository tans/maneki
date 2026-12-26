const monk = require("monk");
const config = require("./config").default;
const _ = require("lodash");
const DB = monk(config.dbUrl);

const SHOP = DB.get("z03_shop");
let shopShortnameIndex;
const ensureShopShortnameIndex = () => {
	if (!shopShortnameIndex) {
		shopShortnameIndex = SHOP.createIndex(
			{shortname: 1},
			{
				name: "unique_shop_shortname",
				unique: true,
				collation: {locale: "en", strength: 2},
				partialFilterExpression: {shortname: {$gt: ""}},
			},
		).catch((error) => {
			shopShortnameIndex = undefined;
			throw error;
		});
	}
	return shopShortnameIndex;
};
const ITEM = DB.get("z03_item");
const PROMOTION = DB.get("z03_promotion");
const ITEM_REMOVE = DB.get("z03_item_remove");
const CATE = DB.get("z03_cate");
const ORDER = DB.get("z03_order");
const QRCODE = DB.get("qrcode"); //复用maneki的二维码
const PRINTER = DB.get("z03_printer");
const SYSTEM = DB.get("system");
const PHOTO = DB.get("z03_photo");
const SESSION = DB.get("z03_session");
const LOG = DB.get("z03_log");
const POS = DB.get("z03_pos");
const STOCK = DB.get("z03_stock");
const REVIEW = DB.get("z03_review");
const REVIEW_IMAGE = DB.get("z03_review_image");
const VISIT = DB.get("z03_visit");

ITEM.rebuildSoldQtyStats = async () => {
	await ITEM.update(
		{},
		{
			$set: {
				soldQty: 0,
			},
		},
		{multi: true},
	);

	const groupedByItemId = await ORDER.aggregate([
		{
			$match: {
				status: {$ne: -1},
			},
		},
		{
			$unwind: "$items",
		},
		{
			$match: {
				"items._id": {$exists: true, $ne: null},
			},
		},
		{
			$group: {
				_id: "$items._id",
				soldQty: {
					$sum: {
						$ifNull: ["$items.cnt", 0],
					},
				},
			},
		},
	]);

	for (const group of groupedByItemId) {
		const itemid = group && group._id ? group._id.toString() : "";
		if (!itemid) {
			continue;
		}
		await ITEM.findOneAndUpdate(
			{_id: monk.id(itemid)},
			{
				$set: {
					soldQty: Number(group.soldQty) || 0,
				},
			},
		);
	}

	const groupedByCode = await ORDER.aggregate([
		{
			$match: {
				status: {$ne: -1},
			},
		},
		{
			$unwind: "$items",
		},
		{
			$match: {
				"items._id": {$exists: false},
				"items.code": {$exists: true, $ne: ""},
			},
		},
		{
			$group: {
				_id: {
					shopid: "$shopid",
					code: "$items.code",
				},
				soldQty: {
					$sum: {
						$ifNull: ["$items.cnt", 0],
					},
				},
			},
		},
	]);

	for (const group of groupedByCode) {
		const shopid =
			group && group._id && group._id.shopid
				? group._id.shopid.toString()
				: "";
		const code =
			group && group._id && group._id.code
				? group._id.code.toString().trim()
				: "";
		if (!shopid || !code) {
			continue;
		}
		await ITEM.update(
			{
				shopid: monk.id(shopid),
				code: code,
			},
			{
				$inc: {
					soldQty: Number(group.soldQty) || 0,
				},
			},
			{multi: true},
		);
	}
};

CATE.statItemCnt = async function (options) {
	if (options.cateid) {
		let cateid = monk.id(options.cateid);
		let cnt = await ITEM.count({cateids: {$in: [cateid]}});
		await CATE.findOneAndUpdate(
			{_id: cateid},
			{
				$set: {
					cnt: cnt,
				},
			},
		);
	}

	if (options.shopid) {
		let shopid = monk.id(options.shopid);
		console.log(shopid);
		let cates = await CATE.find({shopid: shopid});
		for (let cate of cates) {
			let cnt = await ITEM.count({cateids: {$in: [cate._id]}});
			console.log(cnt);
			await CATE.findOneAndUpdate(
				{_id: cate._id},
				{
					$set: {
						cnt: cnt,
					},
				},
			);
		}
	}
};

CATE.syncPhoto = async (options) => {
	if (options.cateid) {
		let cateid = monk.id(options.cateid);
		let item = await ITEM.find({
			cateids: {$in: [cateid]},
			photo: {$exists: true},
		});

		await CATE.findOneAndUpdate(
			{
				_id: cate._id,
			},
			{
				$set: {
					photo: item.photo,
				},
			},
		);
	}

	if (options.shopid) {
		let shopid = monk.id(options.shopid);

		let cates = await CATE.find({shopid: shopid});
		for (let cate of cates) {
			let item = await ITEM.findOne({
				cateids: {$in: [cate._id]},
				photo: {$exists: true},
			});

			if (item && item.photo) {
				await CATE.findOneAndUpdate(
					{
						_id: cate._id,
					},
					{
						$set: {
							photo: item.photo,
						},
					},
				);
			}
		}
	}
};

const getOrderNo = async (shopid) => {
	const shop = await SHOP.findOneAndUpdate(
		{_id: shopid},
		{
			$inc: {orderNo: 1},
		},
		{fields: {orderNo: 1}},
	);

	return _.padStart(shop.orderNo.toString(), 10, "0");
};

const nextQrNo = async () => {
	const qrcode = await QRCODE.findOne({}, {sort: {qrNo: -1}});
	return Number(qrcode.qrNo) + 1;
};

LOG.insert2 = async (msg) => {
	return await LOG.insert({msg: msg});
};

module.exports = {
	getOrderNo,
	nextQrNo,
	ensureShopShortnameIndex,
	SHOP,
	ITEM,
	PROMOTION,
	ITEM_REMOVE,
	CATE,
	ORDER,
	QRCODE,
	SYSTEM,
	PRINTER,
	PHOTO,
	LOG,
	POS,
	STOCK,
	SESSION,
	REVIEW,
	REVIEW_IMAGE,
	VISIT,
};
