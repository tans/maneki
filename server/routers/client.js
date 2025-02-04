const Router=require("koa-router");
const monk=require("monk");
const config=require("../config");
const moment=require("moment");
const _=require("lodash");
const utils=require("../utils");
const UUID=require("uuid/v1");
const { gt }=require("lodash");
const router=new Router({ prefix: "/client" });

router.get("/", async (ctx) => {
	// await ctx.redirect("/client/shop/5f4078b3f511f7533c56ab5b");
	await ctx.redirect(config.homeUrl+"mine");
});


router.get('/short/logout', async (ctx) => {
	let shop=await ctx.db.SHOP.findOne({ short: ctx.params.short });
	ctx.session['qrcode_'+shop._id.toString()]=null;
	await ctx.redirect(config.homeUrl+shop.short);
})

router.post('/short/signin', async (ctx) => {
	const { email, password, shopid }=ctx.request.body;
	const qrcode=await ctx.db.QRCODE.findOne({ email, shopid: monk.id(shopid) })

	if (!qrcode) {
		return ctx.error('メールアドレスが存在しません');
	}
	if (qrcode.password&&qrcode.password!==password) {
		return ctx.error('パスワードが間違っています');
	}

	ctx.session['qrcode_'+qrcode.shopid.toString()]=qrcode.qrNo;
	return ctx.success({ qrcode });
})

router.post('/short/signup', async (ctx) => {
	const { email, shopid, password, name, code, postcode, address, tel, fax }=ctx.request.body;
	let qrcode=await ctx.db.QRCODE.findOne({ email, shopid: monk.id(shopid) })
	if (qrcode) {
		ctx.error('メールアドレスが存在します');
		return;
	}
	qrcode=await ctx.db.QRCODE.insert({
		email,
		password,
		shopid: monk.id(shopid),
		qrNo: await ctx.db.nextQrNo(),
		name,
		dandang: "",
		code,
		postcode,
		address,
		tel,
		fax,
		role: "",
		waiting: 0
	})

	try {
		let shop=await ctx.db.SHOP.findOne({ _id: monk.id(shopid) });
		console.log(shop);
		if (shop.email) {
			await utils.sendMail({
				from: shop.name+"<support@maneki.cc>",
				to: shop.email,
				subject: "新規得意先名様登録 "+name+"様",
				text: `email: ${email}\nname: ${name}\ncode: ${code}\npostcode: ${postcode}\naddress: ${address}\ntel: ${tel}\nfax: ${fax}`,
				html: `<b>email: ${email}</b><br>name: ${name}<br>code: ${code}<br>postcode: ${postcode}<br>address: ${address}<br>tel: ${tel}<br>fax: ${fax}`,
			});
		}
	} catch (err) {
		console.log(err);
	}

	return ctx.success({ qrcode });
})

var setUUID=async (ctx, next) => {
	if (!ctx.session.uuid) {
		ctx.session.uuid=UUID();
	}
	ctx.state.uuid=ctx.session.uuid;
	await next();
};

router.get("/page/personal", async (ctx, next) => {
	await ctx.render("client/page/personal");
});

router.post("/shop/:shopid/data", setUUID, async (ctx) => {
	const { qrNo, searchBand, searchKind, searchWord, nextid }=ctx.request.body;
	// const cates = await ctx.db.CATE.find(
	// 	{
	// 		shopid: monk.id(ctx.params.shopid),
	// 		status: { $gt: 0 },
	// 		deleted: { $ne: true },
	// 	},
	// 	{ sort: { priority: -1 } }
	// );
	const shopid=monk.id(ctx.params.shopid);

	const searchQuery={
		shopid: shopid,
		status: { $gte: 0 },
		deleted: { $ne: true },
		// photo: { $exists: true },
	};

	if (searchBand&&searchBand!="false") {
		searchQuery.cateid=monk.id(searchBand);
	}
	if (searchKind&&searchKind!="false") {
		searchQuery.kind=searchKind;
	}

	if (searchWord&&searchWord!="false") {
		searchQuery.desc=new RegExp(searchWord.trim());
	}
	if (nextid) {
		searchQuery._id={
			$lt: monk.id(nextid),
		};
	}
	console.log(searchQuery);
	const total=await ctx.db.ITEM.count(searchQuery);
	const items=await ctx.db.ITEM.find(searchQuery, {
		sort: { _id: -1 },
		limit: 200,
	});

	// catesObj = {};

	// cates.forEach((cate) => {
	// 	catesObj[cate._id.toString()] = cate;
	// });
	items.forEach((item) => {
		if (!qrNo) {
			delete item.price;
		}
		// cate = catesObj[item.cateid.toString()];
		// cate.items = cate.items || [];
		// cate.items.push(item);
	});
	await ctx.success({ items: items, total });
});

router.get("/shop/:shopid/cart", setUUID, async (ctx) => {
	const { qrNo }=ctx.request.query;
});
router.get("/shop/:shopid", setUUID, async (ctx) => {
	const shop=await ctx.db.SHOP.findOne(ctx.params.shopid);
	ctx.state.shop=await ctx.db.SHOP.findOne(ctx.params.shopid);
	const { qrNo }=ctx.request.query;
	const start=new Date();
	// const cates = await ctx.db.CATE.find(
	// 	{ shopid: shop._id },
	// 	{ fields: ["name", "_id"] }
	// );

	const cates=await ctx.db.CATE.find(
		{
			shopid: monk.id(ctx.params.shopid),
			status: { $ne: "0" },
			deleted: { $ne: true },
		},
		{ sort: { priority: -1 } }
	);

	let qrcode={};
	if (ctx.query.qrNo) {
		qrcode=await ctx.db.QRCODE.findOne({
			qrNo: parseInt(ctx.query.qrNo),
		});

		// if(qrcode && qrcode.url) {
		// 	return ctx.redirect(qrcode.url)
		// }
	}

	let itemQuery={
		shopid: shop._id,
		status: { $ne: -1 },
		deleted: { $ne: true },
		cateid: { $in: cates.map((c) => c._id) },
	};

	if (qrcode&&qrcode.role) {
		itemQuery.role=qrcode.role;
	}
	const items=await ctx.db.ITEM.find(itemQuery, {
		fields: ["cateid"],
		sort: { priority: -1 },
	});

	// const items = await ctx.db.ITEM.find(
	// 	{
	// 		shopid: shop._id,
	// 		status: { $gte: 0 },
	// 		deleted: { $ne: true },
	// 		photo: { $exists: true },
	// 		cateid: { $in: cates.map((c) => c._id) },
	// 	},
	// 	{ sort: { _id: -1 }, limit: 100 }
	// );

	catesObj={};

	cates.forEach((cate) => {
		catesObj[cate._id.toString()]=cate;
	});
	items.forEach((item) => {
		cate=catesObj[item.cateid.toString()];
		cate.items=cate.items||[];
		cate.items.push(item);
		cate.cnt=cate.items.length;
	});

	console.log(new Date()-start);
	console.log(shop);
	await ctx.render("client/shop", {
		shop: _.pick(shop, [
			"_id",
			"name",
			"desc",
			"tel",
			"postcode",
			"dandang",
			"address",
			"status",
			"mode",
			"tips",
			"fontsize",
			"color",
			"logo",
			"banners",
			"shipping",
			"tax",
			"stockStatus",
			"showInfo",
			"facebook",
			"twitter",
			"site",
			"instagram",
		]),

		t: ctx.request.query.t? ctx.request.query.t:0,
		qrcode: qrcode,
		cates: cates,
		// items: items,
		qrNo: qrNo,
	});
});

router.post("/shop/:shopid/search", async (ctx) => {
	const shop=await ctx.db.SHOP.findOne(ctx.params.shopid);
	const { qrNo, searchWord }=ctx.request.body;
	let qrcode={};
	if (qrNo) {
		qrcode=await ctx.db.QRCODE.findOne({
			qrNo: parseInt(qrNo),
		});
	}

	let query={
		shopid: monk.id(ctx.params.shopid),
		status: { $ne: -1 },
		deleted: { $ne: true },
		$or: [
			{ name: new RegExp(searchWord.toLowerCase()) },
			{ name: new RegExp(searchWord.toUpperCase()) },
			{ name: new RegExp(utils.toFullWidth(searchWord)) },
			{ name: new RegExp(utils.toHalfWidth(searchWord)) },
			{ jan: new RegExp(searchWord) }
		],
	};
	if (qrcode&&qrcode.role) {
		query.role=qrcode.role;
	}

	console.log(query);
	let items=await ctx.db.ITEM.find(query, { sort: { priority: -1 } });
	if (qrcode.discount) {
		for (let item of items) {
			item.price=Math.round((item.price*qrcode.discount)/100);
		}
	}

	ctx.success({ items });
});

router.post("/shop/:shopid/cate/:cateid/items", async (ctx) => {
	let { qrNo }=ctx.request.body;
	let qrcode={};
	if (qrNo) {
		qrcode=await ctx.db.QRCODE.findOne({
			qrNo: parseInt(qrNo),
		});
	}
	console.log(qrcode);
	let query={
		shopid: monk.id(ctx.params.shopid),
		status: { $gte: 0 },
		deleted: { $ne: true },
		cateid: monk.id(ctx.params.cateid),
	};

	if (qrcode&&qrcode.role) {
		query.role=qrcode.role;
	}

	console.log(query);
	let items=await ctx.db.ITEM.find(query, { sort: { priority: -1 } });
	if (qrcode.discount) {
		for (let item of items) {
			item.price=Math.round((item.price*qrcode.discount)/100);
		}
	}
	ctx.success({ items });
});

// router.get("/shop/:shopid/view", setUUID, async ctx => {
// 	const shop = await ctx.db.SHOP.findOne(ctx.params.shopid);
// 	ctx.state.shop = await ctx.db.SHOP.findOne(ctx.params.shopid);

// 	const cates = await ctx.db.CATE.find(
// 		{ shopid: monk.id(ctx.params.shopid) , status: { '&gte':0} },
// 		{ sort: { priority: -1 } }
// 	);
// 	const items = await ctx.db.ITEM.find(
// 		{ shopid: monk.id(ctx.params.shopid) , status: { '&gte':0} },
// 		{ sort: { priority: -1 } }
// 	);

// 	items.forEach(item => {
// 		cates.forEach(cate => {
// 			if (cate._id.toString() == item.cateid.toString()) {
// 				cate.items = cate.items || [];
// 				cate.items.push(item);
// 			}
// 		});
// 	});
// 	ctx.state.menu = cates;
// 	console.log(ctx.query);
// 	let qrcode = {};
// 	if (ctx.query.qrNo) {
// 		qrcode = await ctx.db.QRCODE.findOne({
// 			qrNo: parseInt(ctx.query.qrNo)
// 		});
// 	}
// 	await ctx.render("client/view", {
// 		shop: _.pick(shop, [
// 			"_id",
// 			"name",
// 			"desc",
// 			"tel",
// 			"address",
// 			"status",
// 			"fontsize",
// 			"mode",
// 			"tips",
// 			"logo"
// 		]),
// 		t: ctx.request.query.t?ctx.request.query.t:0,
// 		qrcode: qrcode
// 	});
// });

router.get("/qr/:qrNo", async (ctx) => {
	const qrNo=parseInt(ctx.params.qrNo);
	var qrcode=await ctx.db.QRCODE.findOne({ qrNo: qrNo });
	if (!(qrcode&&qrcode.shopid)) {
		return (ctx.body="qrNo:"+qrNo+" 設定しない");
	}
	var shop=await ctx.db.SHOP.findOne(qrcode.shopid);
	var t="";
	if (shop.mode==1) {
		t=moment().add(20, "minutes").toDate().getTime();
		t="&t="+t;
	}

	ctx.redirect(
		config.homeUrl+"client/shop/"+qrcode.shopid+"?qrNo="+qrNo+t
	);
});

router.get("/order/:orderid", async (ctx) => {
	const order=await ctx.db.ORDER.findOne(ctx.params.orderid);
	await ctx.render("mine/order", {
		order,
	});
});

router.get("/shop/:shopid/stock/input", async (ctx) => {
	const shop=await ctx.db.SHOP.findOne(ctx.params.shopid);
	ctx.state.shop=await ctx.db.SHOP.findOne(ctx.params.shopid);
	const { qrNo }=ctx.request.query;
	const start=new Date();

	const cates=await ctx.db.CATE.find(
		{
			shopid: monk.id(ctx.params.shopid),
			status: { $ne: -1 },
			deleted: { $ne: true },
		},
		{ sort: { priority: -1 } }
	);
	const items=await ctx.db.ITEM.find(
		{
			shopid: shop._id,
			status: { $ne: -1 },
			deleted: { $ne: true },
			// photo: { $exists: true },
			cateid: { $in: cates.map((c) => c._id) },
		},
		{ sort: { _id: -1 } }
	);

	catesObj={};

	cates.forEach((cate) => {
		catesObj[cate._id.toString()]=cate;
	});
	items.forEach((item) => {
		cate=catesObj[item.cateid.toString()];
		cate.items=cate.items||[];
		cate.items.push(item);
	});

	let qrcode={};
	if (ctx.query.qrNo) {
		qrcode=await ctx.db.QRCODE.findOne({
			qrNo: parseInt(ctx.query.qrNo),
		});
	}

	await ctx.render("client/stock", {
		shop: _.pick(shop, [
			"_id",
			"name",
			"desc",
			"tel",
			"address",
			"status",
			"mode",
			"tips",
			"fontsize",
			"logo",
		]),
		qrcode: qrcode,
		cates: cates,
		qrNo: qrNo,
	});
});

router.post("/qr/:qrNo/live", async (ctx) => {
	const qrNo=parseInt(ctx.params.qrNo);
	var { t }=ctx.request.body;
	var qrcode=await ctx.db.QRCODE.findOneAndUpdate(
		{ qrNo: qrNo },
		{ $set: { lastAccess: new Date() } }
	);
	var shop=await ctx.db.SHOP.findOne(qrcode.shopid);

	if (t<new Date().getTime()) {
		ctx.success({
			t: "fail",
		});
		return;
	}
	ctx.success({
		t: "ok",
	});
});

module.exports=router;
