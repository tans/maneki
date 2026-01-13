const Router = require("koa-router");
const monk = require("monk");
const db = require("../db");

const router = new Router({prefix: "/admin"});

// 最新の店舗・注文・商品情報を取得
router.get("/dashboard", async (ctx) => {
	try {
		let shopsMap = {};
		const latestShops = await db.SHOP.find(
			{},
			{sort: {_id: -1}, limit: 50},
		);
		latestShops.forEach((shop) => {
			shop.createdAt = shop._id.getTimestamp();
			shopsMap[shop._id.toString()] = shop;
		});

		const latestOrders = await db.ORDER.find(
			{},
			{sort: {_id: -1}, limit: 50},
		);
		for (let order of latestOrders) {
			order.createdAt = order._id.getTimestamp();
			order.shopname = shopsMap[order.shopid.toString()]?.name;
			if (!order.shopname) {
				shopsMap[order.shopid.toString()] = await db.SHOP.findOne({
					_id: order.shopid,
				});
				order.shopname = shopsMap[order.shopid.toString()]?.name;
			}
		}
		const latestItems = await db.ITEM.find(
			{},
			{sort: {_id: -1}, limit: 50},
		);
		latestItems.forEach((item) => {
			item.createdAt = item._id.getTimestamp();
		});
		console.log(latestShops);
		return await ctx.render("admin/index", {
			shops: latestShops,
			orders: latestOrders,
			items: latestItems,
		});
	} catch (err) {
		console.log(err);
		ctx.error("サーバーエラー");
	}
});

module.exports = router;
