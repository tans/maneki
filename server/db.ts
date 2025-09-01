const monk = require("monk");
const config = require("./config").default;
console.log(config);
const _ = require("lodash");
const DB = monk(config.dbUrl);

const SHOP = DB.get("z03_shop");
const ITEM = DB.get("z03_item");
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

// ITEM.getStoreid = function (storename) {
// 	let storeid = "";
// 	for (let s in config.store) {
// 		if (config.store[s] == storename) {
// 			storeid = s;
// 		}
// 	}
// 	return storeid;
// };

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
	SHOP,
	ITEM,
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
};
