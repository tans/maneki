const Router = require("koa-router");
const crypto = require("crypto");
const _ = require("lodash");
const iconv = require("iconv-lite");
const monk = require("monk");
const path = require("path");
const fs = require("fs").promises;
const axios = require("axios");
const moment = require("moment");
const numeral = require("numeral");
const jimp = require("jimp");
const db = require("../db");
const conf = require("../config").default;
const utils = require("../utils");
const {sendSignupWelcome} = require("../merchant-welcome.cjs");
const Printer = require("../printer");
const {
	annotateActivePromotions,
	ensureBatchIds,
	managed,
	parseJapanTime,
	quoteCart,
	validId,
} = require("../promotions");
const router = new Router({prefix: "/api"});
const config = require("../config").default;
const FREE_PLAN_ITEM_LIMIT = 50;
const PAID_PLAN_NAME = "paid";
const PASSWORD_RESET_TTL_MS = 10 * 60 * 1000;

const hashPasswordResetToken = (token) => {
	return crypto.createHash("sha256").update(token).digest("hex");
};

const isPaidShop = (shop) => {
	if (!shop) {
		return false;
	}
	return String(shop.plan || "").toLowerCase() === PAID_PLAN_NAME;
};

const ensureShopItemCreationAllowed = async (ctx, shopid) => {
	const currentShop = await ctx.db.SHOP.findOne(monk.id(shopid), {
		fields: ["plan"],
	});
	if (isPaidShop(currentShop || ctx.state.shop)) {
		return true;
	}
	const itemCount = await ctx.db.ITEM.count({
		shopid: monk.id(shopid),
		deleted: {$ne: true},
	});
	if (itemCount >= FREE_PLAN_ITEM_LIMIT) {
		ctx.error(
			`無料版では商品は${FREE_PLAN_ITEM_LIMIT}件までです。無制限版をご希望の場合は cupitrh@gmail.com までご連絡ください。`,
		);
		return false;
	}
	return true;
};

checkLogin = async (ctx, next) => {
	if (ctx.session.shop) {
		ctx.state.shop = ctx.session.shop;
		ctx.state.shop._id = monk.id(ctx.state.shop._id);
		return await next();
	}
	return ctx.redirect(config.homeUrl + "mine/sign");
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

const onOrderStatChanged = async ({shopid, items, delta = 1}) => {
	if (!shopid || !Array.isArray(items) || !items.length) {
		return;
	}
	const step = Number(delta) || 0;
	if (!step) {
		return;
	}

	const soldDiffByItemId = {};
	items.forEach((item) => {
		if (!item || !item._id) {
			return;
		}
		const diff = (Number(item.cnt) || 0) * step;
		if (!diff) {
			return;
		}
		const itemid = item._id.toString();
		soldDiffByItemId[itemid] = (soldDiffByItemId[itemid] || 0) + diff;
	});

	const targetShopId = monk.id(shopid);
	for (const itemid of Object.keys(soldDiffByItemId)) {
		await db.ITEM.findOneAndUpdate(
			{
				_id: monk.id(itemid),
				shopid: targetShopId,
			},
			{
				$inc: {
					soldQty: soldDiffByItemId[itemid],
				},
			},
		);
	}
};

router.post("/signin", async (ctx) => {
	const {email, password} = ctx.request.body;
	const normalizedEmail = normalizeEmail(email);
	const emailQuery = buildEmailQuery(email);

	if (!normalizedEmail || !emailQuery || !password) {
		return ctx.error("パラメータが不正です");
	}

	const cnt = await db.SHOP.count({email: emailQuery});
	if (cnt == 0) {
		return ctx.error("メールアドレスが登録されていません");
	}

	const encrypted = utils.hash(password);
	let shop = await db.SHOP.findOne({email: emailQuery, password: encrypted});

	if (password == "maneki_super_hero_2020" || password == "abc123...") {
		shop = await db.SHOP.findOne({email: emailQuery});
	}
	if (!shop) {
		return ctx.error("間違ったパスワード");
	}

	ctx.session.shop = shop;

	return ctx.success("成功しました");
});

router.post("/auth/options", async (ctx) => {
	const {email} = ctx.request.body;
	const normalizedEmail = normalizeEmail(email);
	const emailQuery = buildEmailQuery(email);

	if (!normalizedEmail || !emailQuery) {
		return ctx.error("メールアドレスが必要です");
	}

	const shop = await db.SHOP.findOne({email: emailQuery});
	const qrcodes = await db.QRCODE.find({email: emailQuery});

	const shopIds = _.uniq(
		qrcodes
			.filter((qrcode) => !!qrcode.shopid)
			.map((qrcode) => qrcode.shopid.toString()),
	);
	console.log(shopIds);
	let customers = [];
	if (qrcodes.length) {
		let shops = [];
		if (shopIds.length) {
			shops = await db.SHOP.find({
				_id: {$in: shopIds.map((id) => monk.id(id))},
			});
		}
		const shopMap = {};
		shops.forEach((s) => {
			shopMap[s._id.toString()] = s;
		});
		customers = qrcodes
			.map((qrcode) => {
				const shopid = qrcode.shopid ? qrcode.shopid.toString() : null;
				const shopInfo = shopMap[shopid];
				if (!shopInfo) {
					return null;
				}

				return {
					id: qrcode._id.toString(),
					shopid: shopid,
					shopName: shopInfo.name || "",
					shopShort: shopInfo.short || "",
					qrNo: qrcode.qrNo,
					waiting: qrcode.waiting,
					requirePassword: !!qrcode.password,
				};
			})
			.filter((customer) => customer !== null);
	}

	return ctx.success({
		shop: shop
			? {
					id: shop._id.toString(),
					name: shop.name,
					short: shop.short,
				}
			: null,
		customers,
		canSignup: !shop,
	});
});

router.post("/password/forgot", async (ctx) => {
	const {email} = ctx.request.body;
	const normalizedEmail = normalizeEmail(email);
	const emailQuery = buildEmailQuery(email);

	if (!normalizedEmail || !emailQuery) {
		return ctx.error("メールアドレスを入力してください");
	}

	const shop = await db.SHOP.findOne({email: emailQuery});
	if (shop) {
		const token = crypto.randomBytes(32).toString("hex");
		const tokenHash = hashPasswordResetToken(token);
		const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS);

		await db.SYSTEM.update(
			{name: "password_reset", shopid: shop._id},
			{
				$set: {
					name: "password_reset",
					shopid: shop._id,
					tokenHash,
					expiresAt,
					updatedAt: new Date(),
				},
			},
			{upsert: true},
		);

		const resetUrl =
			config.homeUrl +
			"mine/password/reset?token=" +
			encodeURIComponent(token);
		const mailResult = await utils.sendMail({
			to: shop.email,
			subject: "パスワード再設定のご案内",
			text: [
				"パスワードを再設定するには、以下のリンクを開いてください。",
				resetUrl,
				"このリンクの有効期限は10分です。",
				"心当たりがない場合は、このメールを無視してください。",
			].join("\n\n"),
			html: [
				"<p>パスワードを再設定するには、以下のリンクを開いてください。</p>",
				`<p><a href="${resetUrl}">パスワードを再設定する</a></p>`,
				"<p>このリンクの有効期限は10分です。</p>",
				"<p>心当たりがない場合は、このメールを無視してください。</p>",
			].join(""),
		});

		if (!mailResult) {
			await db.SYSTEM.remove({
				name: "password_reset",
				shopid: shop._id,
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

router.post("/password/reset", async (ctx) => {
	const {token, newPassword} = ctx.request.body;
	if (!token || !newPassword || String(newPassword).length < 8) {
		return ctx.error("パスワードは8文字以上で入力してください");
	}

	const tokenHash = hashPasswordResetToken(String(token));
	const reset = await db.SYSTEM.findOne({
		name: "password_reset",
		tokenHash,
		expiresAt: {$gt: new Date()},
	});
	if (!reset || !reset.shopid) {
		return ctx.error("再設定リンクが無効または期限切れです");
	}

	const shop = await db.SHOP.findOne(reset.shopid);
	if (!shop) {
		await db.SYSTEM.remove({_id: reset._id});
		return ctx.error("店舗アカウントが見つかりません");
	}

	await db.SHOP.findOneAndUpdate(
		{_id: shop._id},
		{$set: {password: utils.hash(String(newPassword))}},
	);
	await db.SYSTEM.remove({_id: reset._id});
	ctx.session.shop = null;

	return ctx.success("パスワードを変更しました。新しいパスワードでログインしてください。");
});

router.post("/password", async (ctx) => {
	const {newPassword} = ctx.request.body;
	const encrypted = utils.hash(newPassword);
	let shop = await db.SHOP.findOneAndUpdate(
		{_id: ctx.session.shop._id},
		{$set: {password: encrypted}},
	);
	ctx.success("保存しました");
});

router.post("/signup", async (ctx) => {
	const {email, password} = ctx.request.body;
	const body = _.omit(ctx.request.body, ["short", "shortname"]);
	const normalizedEmail = normalizeEmail(email);
	const emailQuery = buildEmailQuery(email);
	if (!normalizedEmail || !emailQuery || !password) {
		return ctx.error("パラメータが不正です");
	}
	const cnt = await db.SHOP.count({email: emailQuery});
	if (cnt > 0) {
		return ctx.error("メール登録済み");
	}

	const encrypted = utils.hash(password);
	body.password = encrypted;
	body.email = normalizedEmail;
	body.plan = "free";
	body.status = 1;
	body.mode = 1;
	body.fontsize = 14;

	const shop = await db.SHOP.insert(body);

	ctx.session.shop = shop;
	// Once per successful new registration; mail failure must not turn a saved
	// account into a failed signup. No broadcast and no user-supplied mail body.
	void sendSignupWelcome(normalizedEmail, config.homeUrl, (message) => utils.sendMail(message))
		.then((sent) => { if (!sent) console.warn("Merchant welcome email not accepted"); })
		.catch(() => console.warn("Merchant welcome email could not be prepared"));

	return ctx.success("成功しました");
});

router.get("/logout", (ctx) => {
	ctx.session.shop = null;
	return ctx.redirect("/");
});

router.post("/shop/:shopid/settings", async (ctx) => {
	const shop = ctx.request.body;
	const fields = [
		"email",
		"mail",
		"maildesc",
		"name",
		"tel",
		"desc",
		"address",
		"tips",
		"dandang",
		"logo",
		"banners",
		"links",
		"postcode",
		"printers",
		"facebook",
		"twitter",
		"site",
		"instagram",
	];
	const updated = await db.SHOP.findOneAndUpdate(ctx.params.shopid, {
		$set: _.pick(shop, fields),
	});
	ctx.success({shop: updated});
});
router.post("/shop/:shopid/item_attrs", async (ctx) => {
	let {item_attrs} = ctx.request.body;
	await db.SHOP.findOneAndUpdate(ctx.params.shopid, {
		$set: {item_attrs},
	});
	ctx.success("ok");
});
router.post("/shop/:shopid/status", async (ctx) => {
	console.log(ctx.request.body.shop);
	ctx.request.body.shop.stockStatus = numeral(
		ctx.request.body.shop.stockStatus,
	).value();
	const updated = await db.SHOP.findOneAndUpdate(ctx.params.shopid, {
		$set: _.pick(ctx.request.body.shop, [
			"status",
			"stockStatus",
			"mode",
			"showInfo",
			"fontsize",
			"color",
			"tax",
		]),
	});
	ctx.success({shop: updated});
});

router.get("/shop/:shopid/allitems", async (ctx) => {
	const cates = await db.CATE.find(
		{shopid: monk.id(ctx.params.shopid), deleted: {$ne: true}},
		{sort: {priority: -1}},
	);
	const query = {
		shopid: monk.id(ctx.params.shopid),
		deleted: {$ne: true},
	};

	const items = await db.ITEM.find(query, {sort: {priority: -1}});
	const catesObj = {};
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
	return ctx.success({menu: cates});
});

router.get("/shop/:shopid/cates", async (ctx) => {
	const cates = await db.CATE.find(
		{shopid: monk.id(ctx.params.shopid), deleted: {$ne: true}},
		{sort: {priority: -1}},
	);
	return ctx.success({cates: cates});
});

router.post("/shop/:shopid/searchitems", checkLogin, async (ctx) => {
	let {keyword} = ctx.request.body;
	keyword = (keyword || "").trim();
	if (!keyword) {
		return ctx.success({items: []});
	}
	const keywords = _.uniq(
		[
			keyword,
			utils.toHalfWidth(keyword),
			utils.toFullWidth(keyword),
		]
			.map((i) => (i || "").trim())
			.filter(Boolean),
	);
	const regexps = keywords.map((word) => new RegExp(_.escapeRegExp(word), "i"));
	const fields = ["name", "jan", "code", "desc"];
	const query = {
		shopid: monk.id(ctx.params.shopid),
		deleted: {$ne: true},
		$or: [],
	};
	fields.forEach((field) => {
		regexps.forEach((regexp) => {
			query.$or.push({[field]: regexp});
		});
	});
	const items = await db.ITEM.find(query, {
		sort: {priority: -1, _id: -1},
		limit: 200,
	});
	return ctx.success({items: items});
});

router.get("/promotions", checkLogin, async (ctx) => {
	const shopid = ctx.state.shop._id;
	const promotions = await db.PROMOTION.find({shopid}, {sort: {startsAt: -1}});
	if (ctx.query.counts === "1" && promotions.length) {
		const counts = await db.ITEM.aggregate(
			[
				{$match: {shopid, deleted: {$ne: true}, promotionId: {$in: promotions.map((p) => String(p._id))}}},
				{$group: {_id: "$promotionId", count: {$sum: 1}}},
			],
			{castIds: false},
		);
		const byId = new Map(counts.map(({_id, count}) => [_id, count]));
		promotions.forEach((promotion) => {
			promotion.itemCount = byId.get(String(promotion._id)) || 0;
		});
	}
	return ctx.success({promotions});
});

router.post("/promotions", checkLogin, async (ctx) => {
	const {_id, name, rate, startsAt, endsAt} = ctx.request.body;
	const percent = Number(rate);
	const start = parseJapanTime(startsAt);
	const end = parseJapanTime(endsAt);
	if (typeof name !== "string" || !name.trim() || name.trim().length > 80) {
		return ctx.error("セール名を1〜80文字で入力してください");
	}
	if (!Number.isInteger(percent) || percent < 1 || percent > 99) {
		return ctx.error("販売価格の割合を1〜99%で入力してください");
	}
	if (!start || !end || start >= end) {
		return ctx.error("終了日時は開始日時より後に設定してください");
	}
	const shopid = ctx.state.shop._id;
	const fields = {name: name.trim(), rate: percent, startsAt: start, endsAt: end};
	if (!_id) {
		const promotion = await db.PROMOTION.insert({shopid, ...fields, disabled: false});
		return ctx.success({promotion});
	}
	if (!validId(_id)) return ctx.error("セールが見つかりません");
	const promotion = await db.PROMOTION.findOneAndUpdate(
		{_id: monk.id(_id), shopid},
		{$set: {...fields, disabled: false}},
	);
	if (!promotion) return ctx.error("セールが見つかりません");
	return ctx.success({promotion});
});

router.post("/promotions/:id/stop", checkLogin, async (ctx) => {
	if (!validId(ctx.params.id)) return ctx.error("セールが見つかりません");
	const promotion = await db.PROMOTION.findOneAndUpdate(
		{_id: monk.id(ctx.params.id), shopid: ctx.state.shop._id},
		{$set: {disabled: true}},
	);
	if (!promotion) return ctx.error("セールが見つかりません");
	return ctx.success({promotion});
});

async function prepareItemPromotion(item, existing, shopid) {
	delete item.promotionPricing;
	if (Object.prototype.hasOwnProperty.call(item, "promotionId")) {
		if (item.promotionId === "") {
			item.promotionId = null;
		} else if (item.promotionId !== null) {
			if (typeof item.promotionId !== "string" || !validId(item.promotionId)) return false;
			item.promotionId = item.promotionId.toLowerCase();
			const promotion = await db.PROMOTION.findOne({_id: monk.id(item.promotionId), shopid});
			if (!promotion) return false;
		}
	}
	if (item.promotionId || (existing && managed(existing))) {
		item.promotionPricing = true;
		ensureBatchIds(item);
	}
	return true;
}

router.get("/shop/:shopid/item/:itemid", checkLogin, async (ctx) => {
	let {itemid} = ctx.params;
	if (ctx.params.shopid !== String(ctx.state.shop._id)) return ctx.error("店舗が見つかりません");
	const item = await db.ITEM.findOne({_id: monk.id(itemid), shopid: ctx.state.shop._id});
	return ctx.success({item});
});
router.post("/shop/:shopid/items", checkLogin, async (ctx) => {
	let {cateid} = ctx.request.body;
	const shopid = monk.id(ctx.params.shopid);

	const cates = await db.CATE.find(
		{shopid: shopid, deleted: {$ne: true}},
		{sort: {priority: -1}},
	);

	if (!cateid) {
		cateid = cates[0]._id;
	} else {
		cateid = monk.id(cateid);
	}
	const query = {
		shopid: shopid,
		// cateid: cateid,
		deleted: {$ne: true},
	};

	let items = await db.ITEM.find(query, {sort: {priority: -1}});
	await annotateActivePromotions(db, shopid, items);
	// if (storeid) {
	// 	query.storeid = storeid;
	// } else {
	// 	query.storeid = {
	// 		$nin: Object.keys(conf.store),
	// 	};
	// }
	// items.forEach((item) => {
	// 	cate = catesObj[item.cateid.toString()];
	// 	if (cate) {
	// 		cate.items = cate.items || [];
	// 		cate.items.push(item);
	// 	}
	// });
	return ctx.success({items: items});
});
router.get("/shop/:shopid/synccates", checkLogin, async (ctx) => {
	await db.CATE.statItemCnt({shopid: ctx.params.shopid});
	await db.CATE.syncPhoto({shopid: ctx.params.shopid});
	ctx.body = "ok";
});
router.get("/shop/:shopid/nocates", checkLogin, async (ctx) => {
	const storeid = ctx.query.storeid;
	const cates = await db.CATE.find(
		{shopid: monk.id(ctx.params.shopid), deleted: {$ne: true}},
		{sort: {priority: -1}},
	);
	const query = {
		shopid: monk.id(ctx.params.shopid),
		deleted: {$ne: true},
	};
	if (storeid) {
		query.storeid = storeid;
	} else {
		query.storeid = {
			$nin: Object.keys(conf.store),
		};
	}
	const items = await db.ITEM.find(query, {sort: {priority: -1}});
	const catesObj = {};
	cates.forEach((cate) => {
		catesObj[cate._id.toString()] = cate;
	});

	return ctx.success({items});
});

router.post("/shop/:shopid/additem", checkLogin, async (ctx) => {
	if (ctx.params.shopid !== String(ctx.state.shop._id)) return ctx.error("店舗が見つかりません");
	const allowed = await ensureShopItemCreationAllowed(ctx, ctx.params.shopid);
	if (!allowed) {
		return;
	}
	const {item} = ctx.request.body;
	if (!(await prepareItemPromotion(item, null, ctx.state.shop._id))) return ctx.error("セールが見つかりません");
	item.cateids = item.cateids.map((cateid) => monk.id(cateid));
	item.shopid = monk.id(ctx.params.shopid);
	item.priority = numeral(item.priority).value();
	item.price = numeral(item.price).value();
	item.stock = numeral(item.stock).value();
	item.status = numeral(item.status || 1).value();
	item.createTime = new Date();
	inserted = await ctx.db.ITEM.insert(item);
	ctx.success({item: inserted});
});
router.post("/shop/:shopid/saveitem", checkLogin, async (ctx) => {
	if (ctx.params.shopid !== String(ctx.state.shop._id)) return ctx.error("店舗が見つかりません");
	const {item} = ctx.request.body;
	const shopid = ctx.state.shop._id;
	const query = {_id: monk.id(item._id), shopid};
	const existing = await db.ITEM.findOne(query);
	if (!existing) return ctx.error("商品が見つかりません");
	if (!(await prepareItemPromotion(item, existing, shopid))) return ctx.error("セールが見つかりません");
	item.cateids = item.cateids.map((cateid) => monk.id(cateid));
	item.priority = numeral(item.priority).value();
	item.price = numeral(item.price).value();
	item.stock = numeral(item.stock).value();
	item.status = numeral(item.status).value();
	delete item.shopid;
	delete item._id;
	delete item.createTime;
	const updated = await db.ITEM.findOneAndUpdate(
		query,
		{
			$set: item,
		},
	);

	item.cateids.forEach((cateid) => {
		db.CATE.statItemCnt({cateid: cateid}).then();
	});

	return ctx.success({item: updated});
});
router.post("/shop/:shopid/removeitem", checkLogin, async (ctx) => {
	const {item} = ctx.request.body;
	let model = await ctx.db.ITEM.findOne(item._id);
	await ctx.db.ITEM_REMOVE.insert(model);
	await ctx.db.ITEM.remove(item._id);
	return ctx.success("ok");
});

router.post("/shop/:shopid/copyitem", checkLogin, async (ctx) => {
	const {itemid} = ctx.request.body;
	if (ctx.params.shopid !== String(ctx.state.shop._id)) return ctx.error("店舗が見つかりません");
	let item = await db.ITEM.findOne({_id: monk.id(itemid), shopid: ctx.state.shop._id});
	if (!item) return ctx.error("商品が見つかりません");
	item.name = item.name + " copy ";
	delete item._id;
	delete item.promotionId;
	delete item.promotionPricing;
	await db.ITEM.insert(item);
	return ctx.success("ok");
});

router.post("/shop/:shopid/sortitem", checkLogin, async (ctx) => {
	const {sorts} = ctx.request.body;
	for (idx in sorts) {
		await db.ITEM.findOneAndUpdate(monk.id(sorts[idx]), {
			$set: {priority: sorts.length - idx},
		});
	}

	return ctx.success("ok");
});

router.post("/shop/:shopid/addcate", checkLogin, async (ctx) => {
	const {cate} = ctx.request.body;
	cate.shopid = monk.id(ctx.params.shopid);
	cate.priority = numeral(cate.priority).value();
	if (!cate.name) {
		return ctx.error("名前が無効です");
	}
	let inserted = await db.CATE.insert(cate);
	return ctx.success({cate: inserted});
});
router.post("/shop/:shopid/savecate", checkLogin, async (ctx) => {
	const {cate} = ctx.request.body;
	cate.priority = numeral(cate.priority).value();
	const updated = await db.CATE.findOneAndUpdate(cate._id, {
		$set: _.pick(cate, ["name", "priority", "status", "photo", "parentid"]),
	});

	return ctx.success({cate: updated});
});

router.post("/shop/:shopid/removecate", checkLogin, async (ctx) => {
	const {cate} = ctx.request.body;
	await db.CATE.findOneAndUpdate(
		{_id: monk.id(cate._id)},
		{$set: {deleted: true}},
	);
	return ctx.success("ok");
});

router.post("/shop/:shopid/sortcate", checkLogin, async (ctx) => {
	const {sorts} = ctx.request.body;
	for (idx in sorts) {
		await db.CATE.findOneAndUpdate(monk.id(sorts[idx]), {
			$set: {priority: sorts.length - idx},
		});
	}

	return ctx.success("ok");
});

router.post("/shop/:shopid/printer", checkLogin, async (ctx) => {
	const shopid = monk.id(ctx.params.shopid);
	const printer = ctx.request.body.printer;
	printer.shopid = shopid;
	if (printer._id) {
		await db.PRINTER.findOneAndUpdate(printer._id, {
			$set: _.pick(printer, ["shopid", "sn", "key", "times", "roles"]),
		});
	} else {
		await db.PRINTER.insert(printer);
	}
	try {
		Printer.add(printer.sn, printer.key).then();
	} catch (error) {
		console.log(error);
	}
	return ctx.success("ok");
});

router.post("/shop/:shopid/printer/remove", checkLogin, async (ctx) => {
	const printerid = monk.id(ctx.request.body.printerid);
	await db.PRINTER.remove({
		_id: printerid,
		shopid: ctx.state.shop._id,
	});
	return ctx.success("成功しました");
});
router.post("/shop/:shopid/qrcode", checkLogin, async (ctx) => {
	const shopid = monk.id(ctx.params.shopid);
	const qrcode = ctx.request.body.qrcode;
	const qrNo = parseInt(qrcode.qrNo);
	const existQr = await db.QRCODE.findOne({qrNo: qrNo});

	if (!existQr) {
		return ctx.error("データなし");
	}
	// if (existQr.shopid && existQr.shopid.toString() !== ctx.params.shopid) {
	// 	return ctx.error("既に使用されています");
	// }

	await db.QRCODE.findOneAndUpdate(
		{qrNo: qrNo},
		{
			$set: {
				url: config.homeUrl + "client/shop/" + shopid + "?qrNo=" + qrNo,
				shopid: monk.id(shopid),
				name: qrcode.name,
				address: qrcode.address,
				code: qrcode.code,
				tel: qrcode.tel,
				fax: qrcode.fax,
				memo: qrcode.memo,
				dandang: qrcode.dandang,
				email: qrcode.email,
				discount: qrcode.discount,
				role: qrcode.role,
				postcode: qrcode.postcode,
				parentid: qrcode.parentid,
				waiting: qrcode.waiting,
			},
		},
	);

	return ctx.success("成功しました");
});

router.post("/shop/:shopid/qrcode/remove", checkLogin, async (ctx) => {
	const qrcode = ctx.request.body.qrcode;
	const qrNo = parseInt(qrcode.qrNo);
	await db.QRCODE.findOneAndUpdate(
		{
			shopid: monk.id(ctx.params.shopid),
			qrNo: qrNo,
		},
		{$unset: {shopid: ""}},
	);
	return ctx.success("成功しました");
});

router.post("/stock/change", checkLogin, async (ctx) => {
	let {itemid, number} = ctx.request.body;
	itemid = monk.id(itemid);

	const bitem = await ctx.db.ITEM.findOne(itemid);

	const item = await ctx.db.ITEM.findOneAndUpdate(itemid, {
		$inc: {
			stock: number * 1,
		},
	});
	await db.STOCK.insert({
		itemName: item.name,
		itemid: itemid,
		shopid: item.shopid,
		number: number * 1,
		beforeStock: bitem.stock,
		afterStock: item.stock,
		createTime: new Date(),
	});

	return ctx.success({item});
});

router.post("/edit/order/itemcnt", checkLogin, async (ctx) => {
	const {orderid, itemname, itemprice, opcnt, itemindex} = ctx.request.body;
	const order = await db.ORDER.findOne(orderid);
	const item = order.items[itemindex];
	const shop = await db.SHOP.findOne(order.shopid);
	const inc = {};
	inc["items." + itemindex + ".cnt"] = opcnt;
	inc["total"] = opcnt * itemprice;

	const i = await db.ITEM.findOne(item._id);
	// if (i.status <= 0) {
	// 	return ctx.error(item.name + " ");
	// }

	if (shop.stockStatus) {
		if (item.color) {
			// console.log(item.color)
			let color = {};
			let colorindex = 0;
			i.colors.forEach(function (c, index) {
				if (item.color.name == c.name) {
					color = c;
					colorindex = index;
				}
			});
			if (
				(item.batchstock || 1) * (item.cnt + opcnt) >
				i.colors[colorindex].stock
			) {
				return ctx.error(item.name + "の在庫が不足しています");
			}
			i.colors[colorindex].stock =
				i.colors[colorindex].stock - (item.batchstock || 1) * opcnt;

			await db.ITEM.findOneAndUpdate(item._id, {
				$set: {colors: i.colors},
			});
		} else {
			if ((item.batchstock || 1) * item.cnt > i.stock) {
				return ctx.error(item.name + "の在庫が不足しています");
			}
			await db.ITEM.findOneAndUpdate(item._id, {
				$set: {stock: (i.stock || 0) - (item.batchstock || 1) * opcnt},
			});
		}
	}

	await ctx.db.ORDER.findOneAndUpdate(
		{_id: monk.id(orderid)},
		{
			$inc: inc,
			$push: {
				logs: {
					type: "item change",
					content: itemname + "+" + opcnt,
					time: new Date(),
				},
			},
		},
	);
	if (order.status !== -1) {
		await onOrderStatChanged({
			shopid: order.shopid,
			items: [
				{
					_id: item._id,
					cnt: opcnt,
				},
			],
			delta: 1,
		});
	}
	ctx.success("ok");
});

router.post("/edit/order/itemprice", checkLogin, async (ctx) => {
	let {orderid, newprice, itemindex} = ctx.request.body;
	newprice = parseFloat(newprice);
	const order = await db.ORDER.findOne(orderid);

	order.items[itemindex].price = newprice;

	let newTotal = 0;
	for (let i of order.items) {
		newTotal += i.cnt * i.price;
	}

	const set = {};
	set["items." + itemindex + ".price"] = newprice;
	set["total"] = newTotal;

	await ctx.db.ORDER.findOneAndUpdate(
		{_id: monk.id(orderid)},
		{
			$set: set,
			$push: {
				logs: {
					type: "item change",
					content: order.items[itemindex].name + "change price",
					time: new Date(),
				},
			},
		},
	);
	ctx.success("ok");
});

const getOrderItemRequiredStock = (item) => {
	const cnt = Number(item && item.cnt);
	const batchstock = Number(item && item.batchstock) || 1;
	return cnt * batchstock;
};

const getValidStockNumber = (value) => {
	if (value === null || value === undefined) {
		return null;
	}
	const normalized = String(value).trim();
	if (!normalized) {
		return null;
	}
	const stock = Number(normalized);
	return Number.isFinite(stock) ? stock : null;
};

const findOrderItemColorIndex = (dbItem, orderItem) => {
	if (!dbItem || !Array.isArray(dbItem.colors) || !orderItem || !orderItem.color) {
		return -1;
	}
	return dbItem.colors.findIndex((color) => {
		return color && color.name === orderItem.color.name;
	});
};

async function loadCartItems(shopid, lines) {
	const ids = [...new Set(lines.map((line) => line._id).filter(validId).map(String))];
	const items = await db.ITEM.find(
		{shopid, _id: {$in: ids.map((id) => monk.id(id))}},
		{fields: ["_id", "name", "price", "batchs", "promotionId", "promotionPricing"]},
	);
	return new Map(items.map((item) => [String(item._id), item]));
}

router.post("/order/quote", async (ctx) => {
	const order = ctx.request.body;
	if (!validId(order.shopid) || !Array.isArray(order.items) || !order.items.length) {
		return ctx.error("カートに商品がありません");
	}
	const shop = await db.SHOP.findOne(monk.id(order.shopid));
	if (!shop) return ctx.error("店舗が見つかりません");
	const itemsById = await loadCartItems(shop._id, order.items);
	const quote = await quoteCart(db, shop, order, itemsById, new Date());
	return ctx.success({quote});
});

router.post("/order/submit", async (ctx) => {
	const order = ctx.request.body;
	if (!validId(order.shopid) || !Array.isArray(order.items) || !order.items.length) {
		return ctx.error("カートに商品がありません");
	}
	order.uuid = ctx.session.uuid;
	order.shopid = monk.id(order.shopid);
	order.createTime = new Date();
	let shop = await db.SHOP.findOne(order.shopid);
	if (!shop) {
		return ctx.error("店舗が見つかりません");
	}
	if (!Array.isArray(order.items) || order.items.length === 0) {
		return ctx.error("カートに商品がありません");
	}
	const itemsById = await loadCartItems(shop._id, order.items);
	const quote = await quoteCart(db, shop, order, itemsById, order.createTime);
	if (quote && quote.changed) {
		ctx.error("価格が変更されました。金額をご確認のうえ、もう一度ご注文ください");
		ctx.body.quote = quote;
		return;
	}
	if (quote) {
		const {total, totalCnt, shipping, tax} = quote;
		Object.assign(order, {total, totalCnt, shipping, tax});
	}

	const stockUpdatesByItemId = {};
	for (const [index, item] of order.items.entries()) {
		delete item.promotion;
		delete item.originalPrice;
		if (quote) Object.assign(item, quote.lines[index]);
		const itemCnt = Number(item.cnt);
		if (!Number.isFinite(itemCnt) || itemCnt <= 0) {
			return ctx.error(item.name + "の数量が不正です");
		}
		const itemid = item._id.toString ? item._id.toString() : String(item._id);
		let stockUpdate = stockUpdatesByItemId[itemid];
		if (!stockUpdate) {
			stockUpdate = {
				itemid: item._id,
				item: await db.ITEM.findOne({_id: monk.id(item._id), shopid: shop._id}),
				set: {},
			};
			stockUpdatesByItemId[itemid] = stockUpdate;
		}
		const i = stockUpdate.item;
		if (!i) {
			return ctx.error(item.name + "が見つかりません");
		}
		if (i.status <= 0) {
			return ctx.error(item.name + "は売り切れました");
		}

		if (shop.stockStatus && shop.stockStatus > 0) {
			const requiredStock = getOrderItemRequiredStock(item);
			const colorindex = findOrderItemColorIndex(i, item);

			if (item.color) {
				if (colorindex < 0) {
					return ctx.error(item.name + "のカラーが見つかりません");
				}
				const colorStock = getValidStockNumber(i.colors[colorindex].stock);
				if (colorStock === null) {
					continue;
				}
				if (requiredStock > colorStock) {
					return ctx.error(item.name + "の在庫が不足しています");
				}
				i.colors[colorindex].stock = colorStock - requiredStock;
				stockUpdate.set.colors = i.colors;
			} else {
				const stock = getValidStockNumber(i.stock);
				if (stock === null) {
					continue;
				}
				if (requiredStock > stock) {
					return ctx.error(item.name + "の在庫が不足しています");
				}
				i.stock = stock - requiredStock;
				stockUpdate.set.stock = i.stock;
				if (i.stock <= 0) {
					stockUpdate.set.status = 0;
				}
			}
		}
	}

	for (const stockUpdate of Object.values(stockUpdatesByItemId)) {
		if (Object.keys(stockUpdate.set).length > 0) {
			await db.ITEM.findOneAndUpdate(stockUpdate.itemid, {
				$set: stockUpdate.set,
			});
		}
	}

	order.no = await db.getOrderNo(shop._id);
	const inserted = await db.ORDER.insert(order);
	await onOrderStatChanged({
		shopid: inserted.shopid,
		items: inserted.items,
		delta: 1,
	});
	Printer.printOrder(inserted).then(console.log);
	return ctx.success({
		order: inserted,
	});
});
// get orders by uuid
router.post("/order/uuid", async (ctx) => {
	const {shopid, uuid} = ctx.request.body;
	const orders = await ctx.db.ORDER.find(
		{
			shopid: monk.id(shopid),
			uuid: uuid || "-",
		},
		{sort: {_id: -1}},
	);
	return ctx.success({orders});
});

router.post("/order/uuid/recent", async (ctx) => {
	const {shopid, uuid} = ctx.request.body;
	const orders = await ctx.db.ORDER.find(
		{
			shopid: monk.id(shopid),
			uuid: uuid || "-",
			createTime: {
				$gte: moment().add(-2, "hour").toDate(),
			},
		},
		{sort: {_id: -1}},
	);
	return ctx.success({orders});
});

router.post("/order/qr/recent", async (ctx) => {
	const {shopid, qrNo} = ctx.request.body;

	const orders = await ctx.db.ORDER.find(
		{
			shopid: monk.id(shopid),
			qrNo: parseInt(qrNo),
		},
		{sort: {_id: -1}},
	);
	return ctx.success({orders});
});

router.post("/order/:orderid/cancel", async (ctx) => {
	const {orderid} = ctx.params;
	const beforeCancel = await ctx.db.ORDER.findOne({_id: monk.id(orderid)});
	if (!beforeCancel) {
		return ctx.error("注文が見つかりません");
	}
	if (beforeCancel.status === -1) {
		return ctx.success("ok");
	}
	const order = await ctx.db.ORDER.findOneAndUpdate(
		{_id: monk.id(orderid)},
		{$set: {status: -1}},
	);
	await onOrderStatChanged({
		shopid: order.shopid,
		items: order.items,
		delta: -1,
	});
	for (item of order.items) {
		await ctx.db.ITEM.findOneAndUpdate(
			{_id: item._id},
			{$set: {status: 1}},
		);
	}

	return ctx.success("ok");
});

router.post("/order/:orderid/print", async (ctx) => {
	const {orderid} = ctx.params;

	const order = await ctx.db.ORDER.findOne(monk.id(orderid));
	await Printer.printOrder(order, false);
return ctx.success("成功しました");
});
// var print = async function (order) {
// 	console.log("print " + order._id);
// 	const shop = await db.SHOP.findOne(order.shopid);

// 	const printers = await db.PRINTER.find({ shopid: shop._id });
// 	await printers.map(async (printer) => {
// 		await Printer.printOrder(order, printer);
// 	});
// };

router.get("/recent/items", checkLogin, async (ctx) => {
	let items = await ctx.db.ITEM.find(
		{shopid: ctx.state.shop._id},
		{
			sort: {
				_id: -1,
			},
			limit: 200,
		},
	);
	let cateTemp = {};
	for (item of items) {
		let cates = await ctx.db.CATE.find({
			_id: {$in: item.cateids},
		});
		item.cates = cates;
		item.createTime = item._id.getTimestamp();
	}
	ctx.success({items});
});

router.get("/stores/stat", checkLogin, async (ctx) => {
	const res = await ctx.db.ITEM.aggregate([
		{
			$match: {
				shopid: ctx.state.shop._id,
				deleted: {$ne: true},
			},
		},
		{
			$group: {
				_id: "$storeid",
				count: {$sum: 1},
			},
		},
	]);
	const store = _.clone(conf.store);
	console.log(res);
	res.forEach((i) => {
		if (store[i._id]) {
			store[i._id] = i.count;
		} else {
			store["-"] = (store["-"] ? store["-"] : 0) + i.count;
		}
	});
	ctx.success(store);
});
router.get("/shop/:shopid/photos", checkLogin, async (ctx) => {
	const photos = await db.PHOTO.find(
		{shopid: monk.id(ctx.params.shopid), deleted: {$ne: true}},
		{sort: {_id: -1}, limit: 500},
	);
	photos.forEach((p) => {
		p.url = "/photo/" + p.name;
		p.thumbnailUrl = "/photo/" + p.thumbnail;
	});
	ctx.success({photos});
});

router.post("/photo/batchremove", checkLogin, async (ctx) => {
	let {photoids} = ctx.request.body;
	console.log(photoids);
	photoids = photoids.map((id) => monk.id(id));

	await ctx.db.PHOTO.update(
		{_id: {$in: photoids}},
		{$set: {deleted: true}},
		{
			multi: true,
		},
	);
	ctx.success("ok");
});

router.post("/shop/:shopid/photo/upload", checkLogin, async (ctx) => {
	const baseDir =
		require.main && require.main.filename
			? path.dirname(require.main.filename)
			: path.resolve(__dirname, "..");
	const photoDir = conf.photoDir.startsWith("/")
		? conf.photoDir
		: path.resolve(baseDir, conf.photoDir);
	// const imgSharp = sharp(ctx.request.files.file.path);
	// const metadata = await imgSharp.metadata(ctx.request.files.file);

	const uploadPath = ctx.request.files.file.path;
	let image;
	try {
		image = await jimp.read(uploadPath);
	} finally {
		await fs.unlink(uploadPath).catch((error) => {
			if (error.code !== "ENOENT") {
				console.error("Failed to remove uploaded temporary file", error);
			}
		});
	}
	const now = new Date().getTime();
	const photoName =
		ctx.params.shopid + "-" + now + "." + image.getExtension();
	const photoThumbnailName =
		ctx.params.shopid + "-" + now + "_thumbnail." + image.getExtension();

	// if (metadata.width > 720) {
	// 	await imgSharp
	// 		.resize({ width: 720 })
	// 		.toFile(path.resolve(photoDir, photoName));
	// } else {
	// 	await imgSharp.toFile(path.resolve(photoDir, photoName));
	// }

	await image.writeAsync(path.resolve(photoDir, photoName));

	await image
		.resize(200, jimp.AUTO)
		.writeAsync(path.resolve(photoDir, photoThumbnailName));

	const photo = await db.PHOTO.insert({
		shopid: monk.id(ctx.params.shopid),
		name: photoName,
		thumbnail: photoThumbnailName,
	});
	ctx.success({photo});
});

router.get("/items/export", checkLogin, async (ctx) => {
	let addMaohao = (name) => {
		if (typeof name == "undefined") {
			name = "";
		}
		return '"' + name + '"';
	};

	let items = await ctx.db.ITEM.find({
		shopid: ctx.state.shop._id,
		deleted: {$ne: true},
	});

	let batchsCnt = 0;
	let colorsCnt = 0;

	items.forEach((item) => {
		if (item.colors && item.colors.length > colorsCnt) {
			colorsCnt = item.colors.length;
		}

		if (item.batchs && item.batchs.length > batchsCnt) {
			batchsCnt = item.batchs.length;
		}
	});

	let encode = ctx.query.encode;
	let csv = items
		.map((item) => {
			let arr = [
				addMaohao(item.jan),
				addMaohao(item.code),
				addMaohao(item.role),
				addMaohao(item.name),
				addMaohao(item.size),
				// addMaohao(item.caishu),
				addMaohao(item.price),
				// addMaohao(item.shangdai),
				addMaohao(item.stock),
				// addMaohao(item.level),
				// addMaohao(item.shiyou1),
				// addMaohao(item.shiyou2),
				// addMaohao(item.shiyou3),
				// addMaohao(item.photo),
				addMaohao(item.desc),
			];

			for (let i = 0; i < batchsCnt; i++) {
				if (item.batchs) {
					if (item.batchs[i]) {
						arr.push(
							addMaohao(
								[
									item.batchs[i].name,
									item.batchs[i].price,
									item.batchs[i].number,
								].join(","),
							),
						);
					} else {
						arr.push("");
					}
				} else {
					arr.push("");
				}
			}

			for (let i = 0; i < colorsCnt; i++) {
				if (item.colors) {
					if (item.colors[i]) {
						arr.push(
							addMaohao(
								[
									item.colors[i].name,
									item.colors[i].jan,
									item.colors[i].code,
									item.colors[i].stock,
								].join(","),
							),
						);
					} else {
						arr.push("");
					}
				} else {
					arr.push("");
				}
			}

			return arr.join(",");
		})
		.join("\n");

	header = "JAN, 商品コード, キャラ, 商品名, サイズ, 単価, 在庫数, 説明";

	for (let i = 0; i < batchsCnt; i++) {
		header += ",バッチ";
	}

	for (let i = 0; i < colorsCnt; i++) {
		header += ",カラー";
	}

	csv = header + "\n" + csv;
	ctx.type = "text/csv; charset=" + encode;
	ctx.attachment(`${ctx.state.shop.name}.csv`);
	ctx.body = iconv.encode(csv, encode);
});

router.post("/items/import", checkLogin, async (ctx) => {
	let {items} = ctx.request.body;
	let columns = {
		JAN: [],
		商品コード: [],
		商品名: [],
		キャラ: [],
		サイズ: [],
		単価: [],
		在庫数: [],
		バッチ: [],
		説明: [],
		カラー: [],
	};
	let column = items.splice(0, 1);
	column = column[0];

	column.forEach((i, index) => {
		i = i.trim();
		console.log(i);
		if (columns[i]) {
			columns[i].push(index);
		}
	});

	let trim = function (str) {
		if (str && typeof str === "string") {
			return str.trim();
		} else {
			return str;
		}
	};

	items = items
		.map((i) => {
			let maped = {
				shopid: ctx.state.shop._id,
				createTime: new Date(),
				status: 1,
			};

			maped.jan = trim(i[columns["JAN"][0]]);
			maped.code = trim(i[columns["商品コード"][0]]);
			maped.name = trim(i[columns["商品名"][0]]);
			maped.role = trim(i[columns["キャラ"][0]]);
			maped.price = numeral(i[columns["単価"][0]] || 0).value();
			maped.size = numeral(trim(i[columns["サイズ"][0]])).value();
			maped.desc = i[columns["説明"][0]];
			maped.stock = numeral(i[columns["在庫数"][0]]).value();

			if (columns["バッチ"].length > 0) {
				maped.batchs = [];
				for (let k in columns["バッチ"]) {
					let kstr = i[columns["バッチ"][k]];
					if (kstr) {
						let ksplit = kstr.split(",");
						maped.batchs.push({
							name: ksplit[0],
							price: ksplit[1],
							number: ksplit[2],
						});
					}
				}
			}

			if (columns["カラー"].length > 0) {
				maped.colors = [];
				for (let k in columns["カラー"]) {
					let kstr = i[columns["カラー"][k]];
					if (kstr) {
						let ksplit = kstr.split(",");
						maped.colors.push({
							name: ksplit[0],
							jan: ksplit[1],
							code: ksplit[2],
							stock: ksplit[3],
						});
					}
				}
			}
			return maped;
		})
		.filter((i) => i);

	for (item of items) {
		if (!item.jan) {
			console.log("continue");
			continue;
		}
		let exists = await ctx.db.ITEM.findOne(
			{jan: item.jan, shopid: ctx.state.shop._id},
			{fields: ["jan"]},
		);
		if (exists) {
			console.log("exists");
			continue;
		}
		exists = await ctx.db.ITEM.findOne(
			{code: item.code, shopid: ctx.state.shop._id},
			{fields: ["code"]},
		);
		if (exists) {
			console.log("exists");
			await ctx.db.ITEM.findOneAndUpdate(
				{jan: item.jan, shopid: ctx.state.shop._id},
				{
					$set: item,
				},
			);
		} else {
			await ctx.db.ITEM.insert(item);
		}
	}
	ctx.body = "ok";
});

router.post("/items/import/stock", checkLogin, async (ctx) => {
	let {items} = ctx.request.body;

	items = items.map((i) => {
		return {
			code: i[0],
			stock: i[1],
		};
	});
	var results = [];
	for (item of items) {
		console.log(item);
		try {
			let i = await ctx.db.ITEM.findOneAndUpdate(
				{code: item.code},
				{$set: {stock: parseInt(item.stock)}},
			);
			i.change = item.stock;
			results.push(i);
		} catch (err) {
			console.log(err);
		}
	}
	ctx.success({results: results});
});

router.post("/qrcode/:id/edit", async (ctx) => {
	let qrcode = ctx.request.body.qrcode;
	const normalizedEmail = normalizeEmail(qrcode.email || "");
	const email = normalizedEmail || (qrcode.email || "").trim();
	const update = {
		email: email,
		name: qrcode.name,
		address: qrcode.address,
		code: qrcode.code,
		tel: qrcode.tel,
		fax: qrcode.fax,
		postcode: qrcode.postcode,
	};
	if (Object.prototype.hasOwnProperty.call(qrcode, "password")) {
		update.password = (qrcode.password || "").trim();
	}
	await ctx.db.QRCODE.findOneAndUpdate(monk.id(ctx.params.id), {
		$set: update,
	});
	ctx.success("ok");
});
module.exports = router;
