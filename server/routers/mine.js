const Router = require("koa-router");
const _ = require("lodash");
const moment = require("moment");
const monk = require("monk");
const utils = require("../utils");
const config = require("../config").default;
const iconv = require("iconv-lite");

const router = new Router({prefix: "/mine"});
// Include the top-level routes, static directories and common system URLs.
const reservedShortnames = new Set([
	"about", "account", "admin", "api", "assets", "auth", "cdn", "client", "css",
	"dashboard", "docs", "features", "health", "healthz", "help", "img", "js",
	"lib", "login", "logout", "mine", "order", "photo", "pos", "privacy", "qr",
	"qrcode", "register", "review", "robots", "settings", "shop", "short",
	"signin", "signup", "sitemap", "static", "status", "support", "terms", "www",
]);

checkLogin = async (ctx, next) => {
	if (ctx.session.shop) {
		let shop = await ctx.db.SHOP.findOne(ctx.session.shop._id);
		if (shop) {
			ctx.state.shop = shop;
			ctx.state.shopPageUrl =
				config.homeUrl + (shop.shortname || shop.short || "shop/" + shop._id);
			delete shop.password;
			return await next();
		} else {
			return ctx.redirect(config.homeUrl + "mine/sign");
		}
	}
	return ctx.redirect(config.homeUrl + "mine/sign");
};

require("../merchant-assistant.cjs").mountMerchantAssistant(router, checkLogin, config);

router.get("/", checkLogin, async (ctx) => {
	await ctx.redirect(config.homeUrl + "mine/settings");
	return;
	// let printers = await ctx.db.PRINTER.find({shopid: ctx.state.shop._id});
	// let qrcodes = await ctx.db.QRCODE.find(
	// 	{shopid: ctx.state.shop._id},
	// 	{sort: {name: 1}}
	// );
	// qrcodes = qrcodes
	// 	.map((i) => {
	// 		i.name = i.name.trim();
	// 		return i;
	// 	})
	// 	.sort(function (a, b) {
	// 		a.name = a.name || '';
	// 		b.name = b.name || '';
	// 		if (a.name.replace(/\d/g, "") == b.name.replace(/\d/g, "")) {
	// 			return parseInt(a.name.replace(/\D/g, "")) >
	// 				parseInt(b.name.replace(/\D/g, ""))
	// 				? 1
	// 				: -1;
	// 		} else {
	// 			return a > b ? 1 : -1;
	// 		}
	// 	});
	// await ctx.render("mine/mine", {printers, qrcodes, layout: "mine_layout"});
});
router.get("/sign", async (ctx) => {
	if (ctx.session.shop) {
		ctx.state.shop = await ctx.db.SHOP.findOne(ctx.session.shop._id);
		if (ctx.state.shop) {
			return ctx.redirect(config.homeUrl + "mine/");
		}
	}

	await ctx.render("mine/sign");
});

router.get("/password", checkLogin, async (ctx) => {
	await ctx.render("mine/password", {layout: "mine_layout"});
});
router.get("/password/reset", async (ctx) => {
	await ctx.render("mine/password_reset");
});
router.get("/signup", async (ctx) => {
	if (ctx.session.shop) {
		ctx.state.shop = await ctx.db.SHOP.findOne(ctx.session.shop._id);
		if (ctx.state.shop) {
			return ctx.redirect(config.homeUrl + "mine/");
		}
	}
	await ctx.render("mine/signup");
});

router.get("/items", checkLogin, async (ctx) => {
	await ctx.render("mine/items", {layout: "mine_layout"});
});

router.get("/promotions", checkLogin, async (ctx) => {
	await ctx.render("mine/promotions", {layout: "mine_layout"});
});

router.get("/items_adjust_order", checkLogin, async (ctx) => {
	await ctx.render("mine/items_adjust_order", {layout: "mine_layout"});
});

router.get("/item_define", checkLogin, async (ctx) => {
	await ctx.render("mine/item_define", {layout: "mine_layout"});
});

router.get("/item/:itemid", checkLogin, async (ctx) => {
	let itemid = ctx.params.itemid;
	console.log(itemid);
	if (itemid == "new") {
		itemid = "";
	}

	ctx.state.itemid = itemid;
	await ctx.render("mine/item_edit", {layout: "mine_layout"});
});
router.get("/cates", checkLogin, async (ctx) => {
	await ctx.render("mine/cates", {layout: "mine_layout"});
});

router.get("/items_recent", checkLogin, async (ctx) => {
	await ctx.render("mine/items_recent", {layout: "mine_layout"});
});

router.get("/photo/manage", checkLogin, async (ctx) => {
	await ctx.render("mine/photo_manage", {layout: "mine_layout"});
});
router.get("/analytics", checkLogin, async (ctx) => {
	const shopId = ctx.state.shop._id;
	const {startDate, endDate} = ctx.request.query;
	const todayStart = moment().startOf("day");
	const weekStart = moment().startOf("isoWeek");
	const defaultStart = moment().add(-29, "days").startOf("day");
	const defaultEnd = moment().endOf("day");
	const validDatePattern = /^\d{4}-\d{2}-\d{2}$/;
	let rangeStart =
		startDate && validDatePattern.test(startDate)
			? moment(startDate, "YYYY-MM-DD").startOf("day")
			: defaultStart.clone();
	let rangeEnd =
		endDate && validDatePattern.test(endDate)
			? moment(endDate, "YYYY-MM-DD").endOf("day")
			: defaultEnd.clone();
	if (rangeEnd.isBefore(rangeStart)) {
		const tempStart = rangeStart.clone();
		rangeStart = rangeEnd.clone().startOf("day");
		rangeEnd = tempStart.clone().endOf("day");
	}

	const baseFilter = {
		shopid: shopId,
		deleted: {$ne: true},
		status: {$ne: -1},
		createTime: {
			$gte: rangeStart.toDate(),
			$lte: rangeEnd.toDate(),
		},
	};

	const orders = await ctx.db.ORDER.find(baseFilter, {
		sort: {createTime: -1},
	});
	const visits = await ctx.db.VISIT.find(
		{
			shopid: shopId,
			createTime: {
				$gte: rangeStart.toDate(),
				$lte: rangeEnd.toDate(),
			},
		},
		{sort: {createTime: -1}},
	);
	const qrcodes = await ctx.db.QRCODE.find({shopid: shopId});
	const qrMap = {};
	qrcodes.forEach((qr) => {
		qrMap[qr.qrNo] = qr;
	});

	const calcOrderTotal = (order) => {
		const itemTotal = (order.items || []).reduce((sum, item) => {
			return sum + (Number(item.price) || 0) * (Number(item.cnt) || 0);
		}, 0);
		const base = Number(order.total) || itemTotal;
		const shipping = Number(order.shipping) || 0;
		const taxRate = Number(order.tax) || 0;
		return base + shipping + (base * taxRate) / 100;
	};

	const summary = {
		totalRevenue: 0,
		totalOrders: orders.length,
		totalItems: 0,
		avgOrderValue: 0,
		todayRevenue: 0,
		todayOrders: 0,
		weekRevenue: 0,
		weekOrders: 0,
		totalVisitors: 0,
		totalVisits: 0,
		todayVisitors: 0,
		todayVisits: 0,
		weekVisitors: 0,
		weekVisits: 0,
		uniqueCustomers: 0,
		repeatCustomers: 0,
		avgItemsPerOrder: 0,
	};
	const dailyMap = {};
	const visitorDailyMap = {};
	const hourlyRevenue = new Array(24).fill(0);
	const itemMap = {};
	const customerMap = {};
	const totalVisitorSet = new Set();
	const todayVisitorSet = new Set();
	const weekVisitorSet = new Set();

	for (const order of orders) {
		const created = order.createTime
			? moment(order.createTime)
			: moment(order._id.getTimestamp());
		const total = calcOrderTotal(order);
		const itemsCnt = (order.items || []).reduce((sum, item) => {
			return sum + (Number(item.cnt) || 0);
		}, 0);

		summary.totalRevenue += total;
		summary.totalItems += itemsCnt;
		if (created.isSameOrAfter(todayStart)) {
			summary.todayOrders += 1;
			summary.todayRevenue += total;
		}
		if (created.isSameOrAfter(weekStart)) {
			summary.weekOrders += 1;
			summary.weekRevenue += total;
		}

		const dayKey = created.format("YYYY-MM-DD");
		if (!dailyMap[dayKey]) {
			dailyMap[dayKey] = {revenue: 0, orders: 0};
		}
		dailyMap[dayKey].revenue += total;
		dailyMap[dayKey].orders += 1;

		hourlyRevenue[created.hour()] += total;

		for (const item of order.items || []) {
			const key = (item._id || item.name || "").toString();
			if (!itemMap[key]) {
				itemMap[key] = {
					name: item.name || "名称未設定の商品",
					code: item.code,
					qty: 0,
					revenue: 0,
				};
			}
			itemMap[key].qty += Number(item.cnt) || 0;
			itemMap[key].revenue +=
				(Number(item.price) || 0) * (Number(item.cnt) || 0);
		}

		if (order.qrNo) {
			const key = order.qrNo.toString();
			if (!customerMap[key]) {
				customerMap[key] = {
					qrNo: order.qrNo,
					name: qrMap[order.qrNo]?.name || `No.${order.qrNo}`,
					count: 0,
					revenue: 0,
				};
			}
			customerMap[key].count += 1;
			customerMap[key].revenue += total;
		}
	}

	if (summary.totalOrders > 0) {
		summary.avgOrderValue = summary.totalRevenue / summary.totalOrders;
		summary.avgItemsPerOrder = summary.totalItems / summary.totalOrders;
	}
	summary.uniqueCustomers = Object.keys(customerMap).length;
	summary.repeatCustomers = Object.values(customerMap).filter(
		(c) => c.count > 1,
	).length;

	for (const visit of visits) {
		const created = visit.createTime
			? moment(visit.createTime)
			: moment(visit._id.getTimestamp());
		const dayKey = created.format("YYYY-MM-DD");
		const visitorKey = visit.uuid
			? `uuid:${visit.uuid}`
			: visit.ip
				? `ip:${visit.ip}`
				: `visit:${visit._id.toString()}`;

		if (!visitorDailyMap[dayKey]) {
			visitorDailyMap[dayKey] = {visits: 0, visitorSet: new Set()};
		}
		visitorDailyMap[dayKey].visits += 1;
		visitorDailyMap[dayKey].visitorSet.add(visitorKey);
		summary.totalVisits += 1;
		totalVisitorSet.add(visitorKey);

		if (created.isSameOrAfter(todayStart)) {
			summary.todayVisits += 1;
			todayVisitorSet.add(visitorKey);
		}
		if (created.isSameOrAfter(weekStart)) {
			summary.weekVisits += 1;
			weekVisitorSet.add(visitorKey);
		}
	}
	summary.totalVisitors = totalVisitorSet.size;
	summary.todayVisitors = todayVisitorSet.size;
	summary.weekVisitors = weekVisitorSet.size;

	const trends = [];
	const visitorTrends = [];
	const trendDays = Math.max(
		rangeEnd.clone().startOf("day").diff(rangeStart.clone().startOf("day"), "days") +
			1,
		1,
	);
	for (let i = 0; i < trendDays; i++) {
		const day = rangeStart.clone().add(i, "days").startOf("day");
		const key = day.format("YYYY-MM-DD");
		trends.push({
			label: day.format("MM/DD"),
			revenue: Math.round((dailyMap[key]?.revenue || 0) * 100) / 100,
			orders: dailyMap[key]?.orders || 0,
		});
		visitorTrends.push({
			label: day.format("MM/DD"),
			visits: visitorDailyMap[key] ? visitorDailyMap[key].visits || 0 : 0,
			visitors:
				visitorDailyMap[key] && visitorDailyMap[key].visitorSet
					? visitorDailyMap[key].visitorSet.size
					: 0,
		});
	}

	const topItems = Object.values(itemMap)
		.sort((a, b) => b.revenue - a.revenue)
		.slice(0, 6);
	const topCustomers = Object.values(customerMap)
		.sort((a, b) => b.revenue - a.revenue)
		.slice(0, 5);

	const analytics = {
		summary,
		trends,
		visitorTrends,
		hourlyRevenue,
		topItems,
		topCustomers,
		range: {
			startDate: rangeStart.format("YYYY-MM-DD"),
			endDate: rangeEnd.format("YYYY-MM-DD"),
			days: trendDays,
		},
	};
	await ctx.render("mine/analytics", {
		layout: "mine_layout",
		analytics,
		startDate: rangeStart.format("YYYY-MM-DD"),
		endDate: rangeEnd.format("YYYY-MM-DD"),
	});
});
router.get("/orders", checkLogin, async (ctx) => {
	const {qrNo, startDate, endDate} = ctx.request.query;
	const filter = {
		shopid: ctx.state.shop._id,
	};

	let limit = 50;
	if (qrNo && qrNo > 1) {
		limit = 100;
		filter.qrNo = parseInt(qrNo);
	}

	if (startDate && startDate > "0") {
		limit = 100;
		filter.createTime = Object.assign(filter.createTime || {}, {
			$gt: moment(new Date(startDate)).startOf("day").toDate(),
		});
	}
	if (endDate && endDate > "0") {
		limit = 100;
		filter.createTime = Object.assign(filter.createTime || {}, {
			$lt: moment(new Date(endDate)).endOf("day").toDate(),
		});
	}

	console.log(filter);
	const orders = await ctx.db.ORDER.find(filter, {
		sort: {_id: -1},
		limit: limit,
	});
	let cache = {};
	for (order of orders) {
		if (order.qrNo) {
			if (cache[order.qrNo]) {
				order.qrcode = cache[order.qrNo];
			} else {
				let qr = await ctx.db.QRCODE.findOne({qrNo: order.qrNo});
				cache[order.qrNo] = qr;
				order.qrcode = qr;
			}
		}

		// for (item of order.items) {
		//   let item2=await ctx.db.ITEM.findOne(item._id, {
		//     fields: ["desc"],
		//   });
		//   if (item2) {
		//     item.desc=item2.desc;
		//   }
		// }
	}
	let qrs = await ctx.db.QRCODE.find({shopid: ctx.state.shop._id});

	qrs.sort(function (a, b) {
		if (a.name.replace(/\d/g, "") == b.name.replace(/\d/g, "")) {
			return parseInt(a.name.replace(/\D/g, "")) >
				parseInt(b.name.replace(/\D/g, ""))
				? 1
				: -1;
		} else {
			return a > b ? 1 : -1;
		}
	});

	await ctx.render("mine/orders", {
		orders,
		qrs,
		layout: "mine_layout",
		qrNo: qrNo,
		startDate: startDate,
		endDate: endDate,
	});
});

router.get("/reviews", checkLogin, async (ctx) => {
	await ctx.render("mine/reviews", {layout: "mine_layout"});
});

router.get("/settings", checkLogin, async (ctx) => {
	const fields = [
		"_id",
		"email",
		"mail",
		"maildesc",
		"name",
		"tel",
		"tax",
		"status",
		"color",
		"stockStatus",
		"showInfo",
		"desc",
		"address",
		"dandang",
		"tips",
		"logo",
		"banners",
		"links",
		"postcode",
		"facebook",
		"twitter",
		"site",
		"instagram",
	];

	let printers = await ctx.db.PRINTER.find({shopid: ctx.state.shop._id});
	let qrcodes = await ctx.db.QRCODE.find(
		{shopid: ctx.state.shop._id},
		{sort: {name: 1}},
	);
	qrcodes = qrcodes
		.map((i) => {
			i.name = i.name || "";
			i.name = i.name.trim();
			return i;
		})
		.sort(function (a, b) {
			if (a.name.replace(/\d/g, "") == b.name.replace(/\d/g, "")) {
				return parseInt(a.name.replace(/\D/g, "")) >
					parseInt(b.name.replace(/\D/g, ""))
					? 1
					: -1;
			} else {
				return a > b ? 1 : -1;
			}
		});

	await ctx.render("mine/settings", {
		shop: ctx.state.shop,
		printers,
		qrcodes,
		layout: "mine_layout",
	});
});

router.post("/settings/short-id", checkLogin, async (ctx) => {
	if (!ctx.is("application/json")) return ctx.error("リクエスト形式が正しくありません。");

	const {shortId} = ctx.request.body || {};
	const input = typeof shortId === "string" ? shortId.trim() : "";
	const shortname = input.toLowerCase();
	if (reservedShortnames.has(shortname)) {
		return ctx.error("この短縮IDはシステムで予約されています。");
	}
	// IDs starting with a letter stay outside the legacy numeric ID range.
	if (!/^[a-zA-Z][a-zA-Z0-9-]{1,30}[a-zA-Z0-9]$/.test(input)) {
		return ctx.error("短縮IDは英字で始め、半角英数字とハイフンで3〜32文字にしてください。末尾にハイフンは使えません。");
	}

	const shop = ctx.state.shop;
	const created = "短縮IDを作成しました。";
	const alreadyCreated = "この店舗には短縮IDが設定されています。";
	const unavailable = "この短縮IDはすでに使用されています。";
	if (shop.shortname) {
		return shop.shortname === shortname ? ctx.success(created) : ctx.error(alreadyCreated);
	}

	const match = new RegExp(`^${shortname}$`, "i");
	const conflict = await ctx.db.SHOP.findOne(
		{_id: {$ne: shop._id}, $or: [{short: match}, {shortname: match}]},
		{projection: {_id: 1}},
	);
	if (conflict) return ctx.error(unavailable);

	await ctx.db.ensureShopShortnameIndex();
	try {
		const updated = await ctx.db.SHOP.findOneAndUpdate(
			{_id: shop._id, shortname: {$in: [null, "", shortname]}},
			{$set: {shortname}},
			{projection: {_id: 1}},
		);
		return updated ? ctx.success(created) : ctx.error(alreadyCreated);
	} catch (error) {
		if (error.code === 11000) return ctx.error(unavailable);
		throw error;
	}
});

router.get("/items_stock", checkLogin, async (ctx) => {
	await ctx.render("mine/items_stock", {
		layout: "mine_layout",
	});
});

router.get("/stockchange", checkLogin, async (ctx) => {
	let stocks = await ctx.db.STOCK.find(
		{shopid: ctx.state.shop._id},
		{sort: {_id: -1}},
	);
	await ctx.render("mine/stockchange", {
		layout: "mine_layout",
		stocks,
	});
});

router.get("/items_csv", checkLogin, async (ctx) => {
	await ctx.render("mine/items_csv", {
		layout: "mine_layout",
	});
});
router.get("/qrcodes", checkLogin, async (ctx) => {
	let qrcodes = await ctx.db.QRCODE.find(
		{shopid: ctx.state.shop._id},
		{sort: {_id: -1}},
	);
	const group = await ctx.db.ORDER.aggregate([
		{
			$group: {
				_id: "$qrNo",
				sales: {$sum: 1},
			},
		},
	]);

	const groupObj = {};
	group.forEach((g) => {
		groupObj[g._id] = g.sales;
	});
	for (qrcode of qrcodes) {
		qrcode.sales = groupObj[qrcode.qrNo] || 0;
		if (qrcode.lastAccess) {
			qrcode.lastAccessTime = moment(qrcode.lastAccess).format(
				"MM-DD HH:mm",
			);
		}
		qrcode.createTime = moment(qrcode._id.getTimestamp()).format(
			"YYYY-MM-DD HH:mm",
		);
		qrcode.isActive = qrcode.lastAccess
			? moment(qrcode.lastAccess).diff(new Date(), "minutes") < 30
			: false;
	}

	await ctx.render("mine/qrcodes", {
		layout: "mine_layout",
		qrcodes: qrcodes,
	});
});

router.get("/orders/export", checkLogin, async (ctx) => {
	let qrs = await ctx.db.QRCODE.find({shopid: ctx.state.shop._id});

	qrs.sort(function (a, b) {
		if (a.name.replace(/\d/g, "") == b.name.replace(/\d/g, "")) {
			return parseInt(a.name.replace(/\D/g, "")) >
				parseInt(b.name.replace(/\D/g, ""))
				? 1
				: -1;
		} else {
			return a > b ? 1 : -1;
		}
	});

	await ctx.render("mine/orders_export", {
		layout: "mine_layout",
		qrs,
	});
});

router.get("/qrcode/action/export", checkLogin, async (ctx) => {
	let qrcodes = await ctx.db.QRCODE.find({shopid: ctx.state.shop._id});
	let csv = qrcodes
		.map(function (qrcode) {
			return [
				qrcode.qrNo,
				qrcode.name,
				qrcode.dandang,
				qrcode.email,
				qrcode.code,
				qrcode.address,
				qrcode.tel,
				qrcode.fax,
				qrcode.post,
				qrcode.role,
				qrcode.discount,
			].join(",");
		})
		.join("\n");

	csv =
		"番号, 得意先名, 営業担当, メール, 得意先コード, 住所, TEL, FAX, 郵便番号, キャラ,割引   \n" +
		csv;
	ctx.type = "text/csv; charset=Shift_JIS";
	ctx.attachment(`qrcodes.csv`);
	ctx.body = iconv.encode(csv, "Shift_JIS");
});

router.get("/order/:orderid", checkLogin, async (ctx) => {
	let order = await ctx.db.ORDER.findOne(ctx.params.orderid);
	console.log(order);
	await ctx.render("mine/order", {
		order,
		layout: "mine_layout",
	});
});

router.get("/order/action/export", checkLogin, async (ctx) => {
	let {rule} = ctx.query;
	// rule = escape(rule);
	let addMaohao = (name) => {
		if (typeof name == "undefined") {
			name = "";
		}
		return '"' + name + '"';
	};
	rule = JSON.parse(rule);

	const startDate = moment(rule.time.split("~")[0].trim())
		.startOf("day")
		.toDate();
	const endDate = moment(rule.time.split("~")[1].trim())
		.endOf("day")
		.toDate();

	const filter = {
		shopid: ctx.state.shop._id,
		createTime: {$gt: startDate, $lt: endDate},
		deleted: {$ne: true},
	};
	if (rule.qrNo && rule.qrNo > 0) {
		filter.qrNo = rule.qrNo;
	}
	console.log(filter);
	const orders = await ctx.db.ORDER.find(filter);
	const qrcodes = {};

	let csv = orders.map(async function (order) {
		if (order.qrNo) {
			if (qrcodes[order.qrNo]) {
				order.qrName = qrcodes[order.qrNo];
			} else {
				let qr = await ctx.db.QRCODE.findOne({qrNo: order.qrNo});
				qrcodes[order.qrNo] = qr;
				order.qrName = qr.name;
				order.qr = qr;
			}
		}

		var all = await Promise.all(
			order.items.map(async (item) => {
				const i = await ctx.db.ITEM.findOne(item._id);
				return [
					moment(order.createTime).format("YYYY-MM-DD"),
					i.code,
					addMaohao(order.qrName),
					addMaohao(item.price),
					order.qr.code,
					addMaohao(item.name),
					addMaohao(item.cnt),
				].join(",");
			}),
		);

		return all.join("\n");
	});
	csv = await Promise.all(csv);
	// console.log(csv);
	csv = csv.join("\n");

	csv =
		"日付,商品コード ,得意先名,商品価格,得意先コード,商品名前,数量\n" + csv;
	ctx.type = "text/csv; charset=Shift_JIS";
	ctx.attachment(`${ctx.state.shop.name}-${rule.time}-${rule.format}.csv`);
	ctx.body = iconv.encode(csv, "Shift_JIS");
});

module.exports = router;
