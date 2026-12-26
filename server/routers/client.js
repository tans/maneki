const Router = require("koa-router");
const crypto = require("crypto");
const monk = require("monk");
const config = require("../config").default;
const moment = require("moment");
const _ = require("lodash");
const utils = require("../utils");
const {decorateItems} = require("../promotions");
const UUID = require("uuid/v1");
const {gt} = require("lodash");
const router = new Router({prefix: "/client"});
const CUSTOMER_PASSWORD_RESET_TTL_MS = 10 * 60 * 1000;
const visibleCateQuery = {
	status: {$nin: [0, "0", -1, "-1"]},
	deleted: {$ne: true},
};

const getVisibleCateids = async (ctx, shopid) => {
	const cates = await ctx.db.CATE.find(
		{
			shopid: monk.id(shopid),
			...visibleCateQuery,
		},
		{fields: ["_id", "parentid"]},
	);
	const visibleCateIdMap = {};
	cates.forEach((cate) => {
		visibleCateIdMap[cate._id.toString()] = true;
	});
	return cates
		.filter((cate) => {
			return !cate.parentid || visibleCateIdMap[cate.parentid.toString()];
		})
		.map((cate) => cate._id);
};

const normalizeEmail = (email) => {
	return utils.toHalfWidth((email || "").trim()).toLowerCase();
};

const buildEmailQuery = (email) => {
	const rawEmail = (email || "").trim();
	const normalizedHalf = normalizeEmail(rawEmail);
	const normalizedFull = utils.toFullWidth(rawEmail).trim().toLowerCase();
	const candidates = _.uniq(
		[rawEmail, normalizedHalf, normalizedFull].filter(Boolean),
	);
	if (!candidates.length) {
		return null;
	}
	const escaped = candidates.map((value) => _.escapeRegExp(value));
	return new RegExp(`^(${escaped.join("|")})$`, "i");
};

const hashPasswordResetToken = (token) => {
	return crypto.createHash("sha256").update(token).digest("hex");
};

router.get("/", async (ctx) => {
	// await ctx.redirect("/client/shop/5f4078b3f511f7533c56ab5b");
	await ctx.redirect(config.homeUrl + "mine");
});

router.get("/short/logout", async (ctx) => {
	let shop = await ctx.db.SHOP.findOne({short: ctx.params.short});
	ctx.session["qrcode_" + shop._id.toString()] = null;
	await ctx.redirect(config.homeUrl + shop.short);
});

router.get("/short/password/reset", async (ctx) => {
	await ctx.render("client/password_reset");
});

router.post("/short/signin", async (ctx) => {
	const {email, password, shopid} = ctx.request.body;
	const normalizedEmail = normalizeEmail(email);
	const emailQuery = buildEmailQuery(email);
	if (!normalizedEmail || !emailQuery || !shopid) {
		return ctx.error("パラメータが不正です");
	}
	const qrcode = await ctx.db.QRCODE.findOne({
		email: emailQuery,
		shopid: monk.id(shopid),
	});

	if (!qrcode) {
		return ctx.error("メールアドレスが存在しません");
	}
	if (qrcode.password && !password) {
		return ctx.error("パスワードが必要です");
	}
	if (qrcode.password && qrcode.password !== password) {
		return ctx.error("パスワードが間違っています");
	}
	if (qrcode.waiting) {
		return ctx.error("承認待ちのため、店舗にご連絡ください。");
	}

	ctx.session["qrcode_" + qrcode.shopid.toString()] = qrcode.qrNo;
	return ctx.success({qrcode});
});

router.post("/short/password/forgot", async (ctx) => {
	const {email, shopid} = ctx.request.body;
	const normalizedEmail = normalizeEmail(email);
	const emailQuery = buildEmailQuery(email);

	if (!normalizedEmail || !emailQuery || !shopid) {
		return ctx.error("メールアドレスを入力してください");
	}

	const qrcode = await ctx.db.QRCODE.findOne({
		email: emailQuery,
		shopid: monk.id(shopid),
	});
	if (qrcode) {
		const shop = await ctx.db.SHOP.findOne(qrcode.shopid);
		const token = crypto.randomBytes(32).toString("hex");
		const tokenHash = hashPasswordResetToken(token);
		const expiresAt = new Date(Date.now() + CUSTOMER_PASSWORD_RESET_TTL_MS);
		await ctx.db.SYSTEM.update(
			{name: "customer_password_reset", qrcodeid: qrcode._id},
			{
				$set: {
					name: "customer_password_reset",
					qrcodeid: qrcode._id,
					shopid: qrcode.shopid,
					tokenHash,
					expiresAt,
					updatedAt: new Date(),
				},
			},
			{upsert: true},
		);

		const resetUrl =
			config.homeUrl +
			"client/short/password/reset?shopid=" +
			encodeURIComponent(qrcode.shopid.toString()) +
			"&short=" +
			encodeURIComponent((shop && (shop.shortname || shop.short)) || "") +
			"&token=" +
			encodeURIComponent(token);
		const mailResult = await utils.sendMail({
			to: qrcode.email,
			subject: "顧客パスワード再設定のご案内",
			text: [
				"顧客アカウントのパスワードを再設定するには、以下のリンクを開いてください。",
				resetUrl,
				"このリンクの有効期限は10分です。",
				"心当たりがない場合は、このメールを無視してください。",
			].join("\n\n"),
			html: [
				"<p>顧客アカウントのパスワードを再設定するには、以下のリンクを開いてください。</p>",
				`<p><a href="${resetUrl}">パスワードを再設定する</a></p>`,
				"<p>このリンクの有効期限は10分です。</p>",
				"<p>心当たりがない場合は、このメールを無視してください。</p>",
			].join(""),
		});
		if (!mailResult) {
			await ctx.db.SYSTEM.remove({
				name: "customer_password_reset",
				qrcodeid: qrcode._id,
				tokenHash,
			});
			return ctx.error(
				"メールを送信できませんでした。時間をおいて再度お試しください。",
			);
		}
	}

	return ctx.success(
		"登録されている場合は、パスワード再設定用のメールを送信しました。",
	);
});

router.post("/short/password/reset", async (ctx) => {
	const {token, newPassword, shopid} = ctx.request.body;
	if (!token || !shopid || !newPassword || String(newPassword).length < 8) {
		return ctx.error("パスワードは8文字以上で入力してください");
	}

	const reset = await ctx.db.SYSTEM.findOne({
		name: "customer_password_reset",
		shopid: monk.id(shopid),
		tokenHash: hashPasswordResetToken(String(token)),
		expiresAt: {$gt: new Date()},
	});
	if (!reset || !reset.qrcodeid) {
		return ctx.error("再設定リンクが無効または期限切れです");
	}

	const qrcode = await ctx.db.QRCODE.findOne({
		_id: reset.qrcodeid,
		shopid: monk.id(shopid),
	});
	if (!qrcode) {
		await ctx.db.SYSTEM.remove({_id: reset._id});
		return ctx.error("顧客アカウントが見つかりません");
	}

	await ctx.db.QRCODE.findOneAndUpdate(
		{_id: qrcode._id},
		{$set: {password: String(newPassword)}},
	);
	await ctx.db.SYSTEM.remove({_id: reset._id});

	return ctx.success("パスワードを変更しました。新しいパスワードでログインしてください。");
});

router.post("/short/signup", async (ctx) => {
	const {email, shopid, password, name, code, postcode, address, tel, fax} =
		ctx.request.body;
	const normalizedEmail = normalizeEmail(email);
	const emailQuery = buildEmailQuery(email);
	if (!normalizedEmail || !emailQuery || !shopid) {
		ctx.error("パラメータが不正です");
		return;
	}
	let qrcode = await ctx.db.QRCODE.findOne({
		email: emailQuery,
		shopid: monk.id(shopid),
	});
	if (qrcode) {
		ctx.error("メールアドレスが存在します");
		return;
	}
	qrcode = await ctx.db.QRCODE.insert({
		email: normalizedEmail,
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
		waiting: 0,
	});

	try {
		let shop = await ctx.db.SHOP.findOne({_id: monk.id(shopid)});
		console.log(shop);
		if (shop.mail) {
			await utils.sendMail({
				from: shop.name + "<maneki@minapp.xin>",
				to: shop.mail,
				subject: "新規得意先名様登録 " + name + "様",
				text: `email: ${email}\nname: ${name}\ncode: ${code}\npostcode: ${postcode}\naddress: ${address}\ntel: ${tel}\nfax: ${fax}`,
				html: `<b>email: ${email}</b><br>name: ${name}<br>code: ${code}<br>postcode: ${postcode}<br>address: ${address}<br>tel: ${tel}<br>fax: ${fax}`,
			});
		}
	} catch (err) {
		console.log(err);
	}

	return ctx.success({qrcode});
});

var setUUID = async (ctx, next) => {
	if (!ctx.session.uuid) {
		ctx.session.uuid = UUID();
	}
	ctx.state.uuid = ctx.session.uuid;
	await next();
};

router.get("/page/personal", async (ctx, next) => {
	await ctx.render("client/page/personal");
});

router.get("/feedback", setUUID, async (ctx) => {
	const {shopid, orderid} = ctx.request.query;
	if (!shopid) {
		ctx.body = "shopidが必要です";
		return;
	}
	const shop = await ctx.db.SHOP.findOne(shopid);
	if (!shop) {
		ctx.body = "店舗が見つかりません";
		return;
	}

	let order = null;
	if (orderid) {
		order = await ctx.db.ORDER.findOne(orderid);
		if (!order || order.shopid.toString() !== shopid) {
			order = null;
		}
	}

	await ctx.render("client/feedback", {shop, order});
});

router.post("/shop/:shopid/data", setUUID, async (ctx) => {
	const {qrNo, searchBand, searchKind, searchWord, nextid} = ctx.request.body;

	const shopid = monk.id(ctx.params.shopid);

	const searchQuery = {
		shopid: shopid,
		status: {$gte: 0},
		deleted: {$ne: true},
		// photo: { $exists: true },
	};

	if (searchBand && searchBand != "false") {
		searchQuery.cateid = monk.id(searchBand);
	}
	if (searchKind && searchKind != "false") {
		searchQuery.kind = searchKind;
	}

	if (searchWord && searchWord != "false") {
		searchQuery.desc = new RegExp(searchWord.trim());
	}
	if (nextid) {
		searchQuery._id = {
			$lt: monk.id(nextid),
		};
	}
	console.log(searchQuery);
	const total = await ctx.db.ITEM.count(searchQuery);
	const items = await ctx.db.ITEM.find(searchQuery, {
		sort: {_id: -1},
		limit: 200,
	});

	items.forEach((item) => {
		if (!qrNo) {
			delete item.price;
		}
	});
	await ctx.success({items: items, total});
});

router.get("/qrcode_edit", async (ctx) => {
	const {id} = ctx.request.query;
	if (!id) {
		return ctx.error("idがありません");
	}
	const qrcode = await ctx.db.QRCODE.findOne(monk.id(id));
	if (!qrcode) {
		return ctx.error("QRコードが見つかりません");
	}
	console.log(qrcode);
	await ctx.render("client/qrcode_edit", {
		qrcode: qrcode,
	});
});

router.get("/shop/:shopid", setUUID, async (ctx) => {
	const shop = await ctx.db.SHOP.findOne(ctx.params.shopid);
	ctx.state.shop = await ctx.db.SHOP.findOne(ctx.params.shopid);
	const {qrNo} = ctx.request.query;
	const start = new Date();

	const cates = await ctx.db.CATE.find(
		{
			shopid: monk.id(ctx.params.shopid),
			...visibleCateQuery,
		},
		{sort: {priority: -1}},
	);

	let qrcode = {};
	if (ctx.query.qrNo) {
		qrcode = await ctx.db.QRCODE.findOne({
			qrNo: parseInt(ctx.query.qrNo),
		});

		// if(qrcode && qrcode.url) {
		// 	return ctx.redirect(qrcode.url)
		// }
	}

	try {
		const forwarded = ctx.request.headers["x-forwarded-for"] || "";
		const ip = forwarded ? forwarded.split(",")[0].trim() : ctx.ip;
		ctx.db.VISIT.insert({
			shopid: shop._id,
			uuid: ctx.state.uuid || "",
			qrNo: qrcode && qrcode.qrNo ? qrcode.qrNo : null,
			path: ctx.path,
			query: ctx.query || {},
			userAgent: ctx.get("user-agent") || "",
			referer: ctx.get("referer") || "",
			ip: ip || "",
			createTime: new Date(),
		}).catch((error) => {
			console.log("visit track failed", error && error.message);
		});
	} catch (error) {
		console.log("visit track failed", error && error.message);
	}

	let itemQuery = {
		shopid: shop._id,
		status: {$ne: -1},
		deleted: {$ne: true},
	};

	if (qrcode && qrcode.role) {
		itemQuery.role = qrcode.role;
	}
	const items = await ctx.db.ITEM.find(itemQuery, {
		fields: ["cateids"],
		sort: {priority: -1},
	});

	catesObj = {};

	cates.forEach((cate) => {
		catesObj[cate._id.toString()] = cate;
	});
	items.forEach((item) => {
		item.cateids.forEach((cateid) => {
			cate = catesObj[cateid.toString()];
			if (cate) {
				cate.items = cate.items || [];
				cate.items.push(item);
				cate.cnt = cate.items.length;
			}
		});
	});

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
			"links",
			"shipping",
			"tax",
			"stockStatus",
			"showInfo",
			"facebook",
			"twitter",
			"site",
			"instagram",
		]),

		t: ctx.request.query.t ? ctx.request.query.t : 0,
		qrcode: qrcode,
		cates: cates,
		// items: items,
		qrNo: qrNo,
	});
});

const normalizeSearchWidth = (value) => String(value ?? "")
	.replace(/[\u3000\uFF01-\uFF5E\uFF61-\uFF9F]+/g, (run) => run.normalize("NFKC"))
	.normalize("NFC");

const kanaSearchVariants = new Map();
for (let code = 0xff61; code <= 0xff9d; code++) {
	const half = String.fromCharCode(code);
	for (const mark of ["", "\uff9e", "\uff9f"]) {
		const spelling = half + mark;
		const full = spelling.normalize("NFKC");
		if (Array.from(full).length === 1) {
			kanaSearchVariants.set(full, spelling);
		}
	}
}

const buildProductSearchPattern = (text) =>
	new RegExp(Array.from(text, (character) => {
		const point = character.codePointAt(0);
		const variants = [character];
		if (character === " ") variants.push("\u3000");
		if (point >= 0x21 && point <= 0x7e) {
			variants.push(String.fromCharCode(point + 0xfee0));
		}
		const kana = kanaSearchVariants.get(character);
		if (kana) variants.push(kana);
		const decomposed = character.normalize("NFD");
		if (decomposed !== character) variants.push(decomposed);
		const escaped = variants.map((spelling) => _.escapeRegExp(spelling));
		return escaped.length === 1 ? escaped[0] : "(?:" + escaped.join("|") + ")";
	}).join(""), "i");

const sortExactJanFirst = (items, keyword) => {
	const exact = [];
	const rest = [];
	for (const item of items) {
		(normalizeSearchWidth(item.jan).trim().toLowerCase() === keyword.toLowerCase()
			? exact : rest).push(item);
	}
	return exact.concat(rest);
};

router.post("/shop/:shopid/search", async (ctx) => {
	const {qrNo, searchWord} = ctx.request.body || {};
	const keyword = typeof searchWord === "string" ? normalizeSearchWidth(searchWord).trim() : "";
	if (!keyword) return ctx.success({items: []});
	if (Array.from(keyword).length > 80) return ctx.error("80文字以内で入力してください。");
	const pattern = buildProductSearchPattern(keyword);
	let qrcode = {};
	if (qrNo) {
		qrcode = await ctx.db.QRCODE.findOne({
			qrNo: parseInt(qrNo),
		});
	}

	let query = {
		shopid: monk.id(ctx.params.shopid),
		status: {$ne: -1},
		deleted: {$ne: true},
		$or: [{name: pattern}, {jan: pattern}],
	};
	if (qrcode && qrcode.role) {
		query.role = qrcode.role;
	}

	const visibleCateids = await getVisibleCateids(ctx, ctx.params.shopid);
	if (visibleCateids.length === 0) {
		return ctx.success({items: []});
	}
	query.cateids = {$in: visibleCateids};

	let items = await ctx.db.ITEM.find(query, {sort: {priority: -1}});
	await decorateItems(ctx.db, query.shopid, items, qrcode);

	ctx.success({items: sortExactJanFirst(items, keyword)});
});

router.post("/shop/:shopid/cate/:cateid/items", async (ctx) => {
	let {qrNo} = ctx.request.body;
	let qrcode = {};
	if (qrNo) {
		qrcode = await ctx.db.QRCODE.findOne({
			qrNo: parseInt(qrNo),
		});
	}
	console.log(qrcode);
	const visibleCateids = await getVisibleCateids(ctx, ctx.params.shopid);
	if (
		!visibleCateids.some((cateid) => {
			return cateid.toString() === ctx.params.cateid;
		})
	) {
		return ctx.success({items: []});
	}
	let query = {
		shopid: monk.id(ctx.params.shopid),
		status: {$gte: 0},
		deleted: {$ne: true},
		cateids: {$in: [monk.id(ctx.params.cateid)]},
	};

	if (qrcode && qrcode.role) {
		query.role = qrcode.role;
	}

	console.log(query);
	let items = await ctx.db.ITEM.find(query, {sort: {priority: -1}});
	await decorateItems(ctx.db, query.shopid, items, qrcode);
	ctx.success({items});
});

router.get("/qr/:qrNo", async (ctx) => {
	const qrNo = parseInt(ctx.params.qrNo);
	var qrcode = await ctx.db.QRCODE.findOne({qrNo: qrNo});
	if (!(qrcode && qrcode.shopid)) {
		return (ctx.body = "qrNo:" + qrNo + " 設定しない");
	}
	var shop = await ctx.db.SHOP.findOne(qrcode.shopid);
	var t = "";
	if (shop.mode == 1) {
		t = moment().add(20, "minutes").toDate().getTime();
		t = "&t=" + t;
	}

	ctx.redirect(
		config.homeUrl + "client/shop/" + qrcode.shopid + "?qrNo=" + qrNo + t,
	);
});

router.get("/order/:orderid", async (ctx) => {
	const order = await ctx.db.ORDER.findOne(ctx.params.orderid);
	await ctx.render("mine/order", {
		order,
	});
});

router.get("/shop/:shopid/stock/input", async (ctx) => {
	const shop = await ctx.db.SHOP.findOne(ctx.params.shopid);
	ctx.state.shop = await ctx.db.SHOP.findOne(ctx.params.shopid);
	const {qrNo} = ctx.request.query;
	const start = new Date();

	const cates = await ctx.db.CATE.find(
		{
			shopid: monk.id(ctx.params.shopid),
			...visibleCateQuery,
		},
		{sort: {priority: -1}},
	);
	const items = await ctx.db.ITEM.find(
		{
			shopid: shop._id,
			status: {$ne: -1},
			deleted: {$ne: true},
		},
		{sort: {_id: -1}},
	);

	catesObj = {};

	cates.forEach((cate) => {
		catesObj[cate._id.toString()] = cate;
	});
	items.forEach((item) => {
		item.cateids.forEach((cateid) => {
			cate = catesObj[cateid.toString()];
			if (cate) {
				cate.items = cate.items || [];
				cate.items.push(item);
			}
		});
	});

	let qrcode = {};
	if (ctx.query.qrNo) {
		qrcode = await ctx.db.QRCODE.findOne({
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
	const qrNo = parseInt(ctx.params.qrNo);
	var {t} = ctx.request.body;
	var qrcode = await ctx.db.QRCODE.findOneAndUpdate(
		{qrNo: qrNo},
		{$set: {lastAccess: new Date()}},
	);
	var shop = await ctx.db.SHOP.findOne(qrcode.shopid);

	if (t < new Date().getTime()) {
		ctx.success({
			t: "fail",
		});
		return;
	}
	ctx.success({
		t: "ok",
	});
});

module.exports = router;
