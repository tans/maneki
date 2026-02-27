const Router = require("koa-router");
const monk = require("monk");
const moment = require("moment");
const db = require("../db");

const router = new Router({prefix: "/admin"});

// 最新の店舗・注文・商品情報を取得
router.get("/dashboard", async (ctx) => {
	try {
		const now = moment();
		const startToday = now.clone().startOf("day");
		const start7Days = now.clone().subtract(6, "days").startOf("day");
		const start30Days = now.clone().subtract(29, "days").startOf("day");

		const recentOrders = await db.ORDER.find({
			createTime: {$gte: start30Days.toDate()},
		});

		const calcOrderTotal = (order) => {
			const itemTotal = (order.items || []).reduce((sum, item) => {
				return sum + (Number(item.price) || 0) * (Number(item.cnt) || 0);
			}, 0);
			const base = Number(order.total) || itemTotal || Number(order.price) || 0;
			const shipping = Number(order.shipping) || 0;
			const taxRate = Number(order.tax) || 0;
			return base + shipping + (base * taxRate) / 100;
		};

		const summary = {
			todayOrders: 0,
			todayRevenue: 0,
			last7Orders: 0,
			last7Revenue: 0,
			last30Orders: 0,
			last30Revenue: 0,
			todayVisitors: 0,
			last7Visitors: 0,
			last30Visitors: 0,
			shopCount: await db.SHOP.count({}),
			itemCount: await db.ITEM.count({}),
		};
		const visitorSetToday = new Set();
		const visitorSet7Days = new Set();
		const visitorSet30Days = new Set();
		const visitorDailyMap = {};

		recentOrders.forEach((order) => {
			const created = order.createTime
				? moment(order.createTime)
				: moment(order._id.getTimestamp());
			const total = calcOrderTotal(order);
			const dayKey = created.format("YYYY-MM-DD");
			const visitorKey = order.uuid
				? `uuid:${order.uuid}`
				: order.qrNo
					? `qr:${order.qrNo}`
					: `order:${order._id.toString()}`;

			if (!visitorDailyMap[dayKey]) {
				visitorDailyMap[dayKey] = {
					visits: 0,
					visitorSet: new Set(),
				};
			}
			visitorDailyMap[dayKey].visits += 1;
			visitorDailyMap[dayKey].visitorSet.add(visitorKey);
			visitorSet30Days.add(visitorKey);

			if (created.isSameOrAfter(startToday)) {
				summary.todayOrders += 1;
				summary.todayRevenue += total;
				visitorSetToday.add(visitorKey);
			}
			if (created.isSameOrAfter(start7Days)) {
				summary.last7Orders += 1;
				summary.last7Revenue += total;
				visitorSet7Days.add(visitorKey);
			}
			summary.last30Orders += 1;
			summary.last30Revenue += total;
		});
		summary.todayVisitors = visitorSetToday.size;
		summary.last7Visitors = visitorSet7Days.size;
		summary.last30Visitors = visitorSet30Days.size;

		const visitorTrend = [];
		for (let i = 29; i >= 0; i--) {
			const day = now.clone().subtract(i, "days").startOf("day");
			const key = day.format("YYYY-MM-DD");
			const dayData = visitorDailyMap[key];
			visitorTrend.push({
				label: day.format("MM/DD"),
				uniqueVisitors: dayData ? dayData.visitorSet.size : 0,
				visits: dayData ? dayData.visits : 0,
			});
		}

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
			summary,
			visitorTrend,
		});
	} catch (err) {
		console.log(err);
		ctx.error("サーバーエラー");
	}
});

module.exports = router;
