const Router = require("koa-router");
const _ = require("lodash");
const moment = require("moment");
const monk = require("monk");
const utils = require("../utils");

const router = new Router({ prefix: "/mine" });
checkLogin = async (ctx, next) => {
	if (ctx.session.shop) {
		ctx.state.shop = await ctx.db.SHOP.findOne(ctx.session.shop._id);
		if (ctx.state.shop) {
			return await next();
		}
	}
	return ctx.redirect("/mine/sign");
};

router.get("/", checkLogin, async (ctx) => {
	let printers = await ctx.db.PRINTER.find({ shopid: ctx.state.shop._id });
	let qrcodes = await ctx.db.QRCODE.find(
		{ shopid: ctx.state.shop._id },
		{ sort: { name: 1 } }
	);
	qrcodes = qrcodes
		.map((i) => {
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
	await ctx.render("mine/mine", { printers, qrcodes, layout: "mine_layout" });
});
router.get("/sign", async (ctx) => {
	if (ctx.session.shop) {
		ctx.state.shop = await ctx.db.SHOP.findOne(ctx.session.shop._id);
		if (ctx.state.shop) {
			return ctx.redirect("/mine/");
		}
	}
	await ctx.render("mine/sign");
});

router.get("/password", checkLogin, async (ctx) => {
	await ctx.render("mine/password", { layout: "mine_layout" });
});
router.get("/signup", async (ctx) => {
	if (ctx.session.shop) {
		ctx.state.shop = await ctx.db.SHOP.findOne(ctx.session.shop._id);
		if (ctx.state.shop) {
			return ctx.redirect("/mine/");
		}
	}
	await ctx.render("mine/signup");
});

router.get("/items", checkLogin, async (ctx) => {
	await ctx.render("mine/items", { layout: "mine_layout" });
});

router.get("/items_recent", checkLogin, async (ctx) => {
	await ctx.render("mine/items_recent", { layout: "mine_layout" });
});

router.get("/photo/manage", checkLogin, async (ctx) => {
	await ctx.render("mine/photo_manage", { layout: "mine_layout" });
});
router.get("/orders", checkLogin, async (ctx) => {
	const orders = await ctx.db.ORDER.find(
		{
			shopid: ctx.state.shop._id,
			_id: {
				$gt: utils.objectIdWithTimestamp(
					moment().add(-30, "day").toDate().getTime()
				),
			},
		},
		{ sort: { _id: -1 } }
	);

	for (order of orders) {
		if (order.qrNo) {
			order.qrcode = await ctx.db.QRCODE.findOne({ qrNo: order.qrNo });
		}

		for (item of order.items) {
			let item2 = await ctx.db.ITEM.findOne(item._id, {
				fields: ["desc"],
			});
			if (item2) {
				item.desc = item2.desc;
			}
		}
	}
	const filter = {
		shopid: ctx.state.shop._id,
		_id: {
			$gt: utils.objectIdWithTimestamp(
				moment().add(-30, "day").toDate().getTime()
			),
		},
	};
	const days = _.range(0, 31)
		.map((i) => moment().add(-i, "day").format("YYYY-MM-DD"))
		.reverse();

	const todayFilter = {
		shopid: ctx.state.shop._id,
		_id: {
			$gt: utils.objectIdWithTimestamp(
				moment().startOf("D").toDate().getTime()
			),
		},
	};

	let group = await ctx.db.ORDER.aggregate([
		{ $match: filter },
		{
			$group: {
				_id: {
					date: {
						$dateToString: { format: "%Y-%m-%d", date: "$_id" },
					},
				},
				cnt: {
					$sum: 1,
				},
			},
		},
	]);
	let series = group.map((i) => {
		return {
			date: i._id.date,
			value: i.cnt,
		};
	});

	let fullfilSeries = days.map((day) => {
		var finded = _.find(series, function (s) {
			return s.date == day;
		});
		return {
			time: day,
			value: finded ? finded.value : 0,
		};
	});
	const count = await ctx.db.ORDER.count();
	const todayCount = await ctx.db.ORDER.count(todayFilter);

	await ctx.render("mine/orders", {
		orders,
		layout: "mine_layout",
		series: fullfilSeries,
		count,
		todayCount,
	});
});



router.get("/settings", checkLogin, async (ctx) => {
	const fields = [
		"_id",
		"email",
		"name",
		"tel",
		"desc",
		"address",
		"concat",
		"tips",
		"logo",
	];
	await ctx.render("mine/settings", {
		shop: _.pick(ctx.state.shop, fields),
		layout: "mine_layout",
	});
});

router.get("/items_csv", checkLogin, async (ctx) => {
	await ctx.render("mine/items_csv", {
		layout: "mine_layout",
	});
});
router.get("/qrcodes", checkLogin, async (ctx) => {
	let qrcodes = await ctx.db.QRCODE.find({ shopid: ctx.state.shop._id });
	const group = await ctx.db.ORDER.aggregate([
		{
			$group: {
				_id: "$qrNo",
				sales: { $sum: 1 },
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
				"MM-DD HH:mm"
			);
		}
		qrcode.isActive = qrcode.lastAccess
			? moment(qrcode.lastAccess).diff(new Date(), "minutes") < 30
			: false;
	}

	qrcodes.sort((a, b) => {
		return a.sales < b.sales ? 1 : -1;
	});
	await ctx.render("mine/qrcodes", {
		layout: "mine_layout",
		qrcodes: qrcodes,
	});
});
module.exports = router;
