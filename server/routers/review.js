const Router = require("koa-router");
const uuid = require("uuid/v1");
const monk = require("monk");
const path = require("path");
const fs = require("fs");
const jimp = require("jimp");
const db = require("../db");
const conf = require("../config").default;
const config = require("../config").default;

const router = new Router({prefix: "/api"});

const checkLogin = async (ctx, next) => {
	if (ctx.session.shop) {
		ctx.state.shop = ctx.session.shop;
		ctx.state.shop._id = monk.id(ctx.state.shop._id);
		return await next();
	}
	return ctx.redirect(config.homeUrl + "mine/sign");
};

const normalizeReviewFiles = (files) => {
	if (!files) {
		return [];
	}
	let items = files.images || files.image || [];
	if (!Array.isArray(items)) {
		items = [items];
	}
	return items.filter(Boolean);
};

const getPhotoDir = () => {
	const baseDir =
		require.main && require.main.filename
			? path.dirname(require.main.filename)
			: path.resolve(__dirname, "..");
	return conf.photoDir.startsWith("/")
		? conf.photoDir
		: path.resolve(baseDir, conf.photoDir);
};

const saveReviewImages = async (files, shopid, reviewId) => {
	if (!files.length) {
		return [];
	}
	const photoDir = getPhotoDir();
	const reviewIdText = reviewId.toString();
	const now = Date.now();
	const inserted = [];
	let index = 0;

	for (const file of files) {
		index += 1;
		const image = await jimp.read(file.path);
		const ext = image.getExtension();
		const baseName = `review-${shopid}-${reviewIdText}-${now}-${index}`;
		const photoName = `${baseName}.${ext}`;
		const thumbnailName = `${baseName}_thumbnail.${ext}`;

		await image.writeAsync(path.resolve(photoDir, photoName));
		await image
			.resize(200, jimp.AUTO)
			.writeAsync(path.resolve(photoDir, thumbnailName));

		const record = await db.REVIEW_IMAGE.insert({
			shopid: monk.id(shopid),
			reviewid: monk.id(reviewId),
			url: "/photo/" + photoName,
			thumbnailUrl: "/photo/" + thumbnailName,
			aiGenerated: false,
			createdAt: new Date(),
		});
		inserted.push(record);
	}
	return inserted;
};

const removeFile = async (filePath) => {
	if (!filePath) {
		return;
	}
	try {
		await fs.promises.unlink(filePath);
	} catch (err) {
		// ignore missing files
	}
};

router.post("/review/submit", async (ctx) => {
	const {shopid, orderid, content} = ctx.request.body;
	if (!shopid) {
		return ctx.error("店舗が必要です");
	}

	const shop = await db.SHOP.findOne(shopid);
	if (!shop) {
		return ctx.error("店舗が見つかりません");
	}

	if (!ctx.session.uuid) {
		ctx.session.uuid = uuid();
	}

	let order = null;
	if (orderid) {
		order = await db.ORDER.findOne(orderid);
		if (!order || order.shopid.toString() !== shopid) {
			return ctx.error("注文が見つかりません");
		}
		if (order.uuid && order.uuid !== ctx.session.uuid) {
			return ctx.error("注文が一致しません");
		}
	}

	const files = normalizeReviewFiles(ctx.request.files);
	if (files.length > 9) {
		return ctx.error("写真は9枚までです");
	}

	const trimmedContent = (content || "").trim();
	if (!trimmedContent && !files.length) {
		return ctx.error("内容または写真が必要です");
	}

	const review = await db.REVIEW.insert({
		shopid: monk.id(shopid),
		orderid: order ? order._id : null,
		uuid: ctx.session.uuid,
		content: trimmedContent,
		status: "published",
		createdAt: new Date(),
		publishedAt: new Date(),
	});

	const images = await saveReviewImages(files, shopid, review._id);
	if (images.length) {
		await db.REVIEW.findOneAndUpdate(
			{_id: review._id},
			{$set: {imageCount: images.length}},
		);
	}

	return ctx.success({review});
});

router.get("/review/shop/:shopid", async (ctx) => {
	const limit = Math.min(parseInt(ctx.query.limit || "20", 10) || 20, 50);
	const reviews = await db.REVIEW.find(
		{shopid: monk.id(ctx.params.shopid), status: "published"},
		{sort: {_id: -1}, limit},
	);

	if (!reviews.length) {
		return ctx.success({reviews: []});
	}

	const reviewIds = reviews.map((review) => review._id);
	const images = await db.REVIEW_IMAGE.find({
		reviewid: {$in: reviewIds},
	});
	const imageMap = {};
	images.forEach((image) => {
		const key = image.reviewid.toString();
		if (!imageMap[key]) {
			imageMap[key] = [];
		}
		imageMap[key].push({
			url: image.url,
			thumbnailUrl: image.thumbnailUrl,
		});
	});

	const payload = reviews.map((review) => ({
		id: review._id.toString(),
		content: review.content,
		createdAt: review.createdAt,
		images: imageMap[review._id.toString()] || [],
		mine: Boolean(
			review.uuid && ctx.session.uuid && review.uuid === ctx.session.uuid,
		),
	}));

	return ctx.success({reviews: payload});
});

router.get("/review/list", checkLogin, async (ctx) => {
	const status = ctx.query.status || "all";
	const query = {shopid: ctx.state.shop._id};
	if (status && status !== "all") {
		query.status = status;
	}
	const limit = Math.min(parseInt(ctx.query.limit || "200", 10) || 200, 500);
	const reviews = await db.REVIEW.find(query, {sort: {_id: -1}, limit});

	if (!reviews.length) {
		return ctx.success({reviews: []});
	}

	const reviewIds = reviews.map((review) => review._id);
	const images = await db.REVIEW_IMAGE.find({
		reviewid: {$in: reviewIds},
	});
	const imageMap = {};
	images.forEach((image) => {
		const key = image.reviewid.toString();
		if (!imageMap[key]) {
			imageMap[key] = [];
		}
		imageMap[key].push({
			url: image.url,
			thumbnailUrl: image.thumbnailUrl,
		});
	});

	const payload = reviews.map((review) => ({
		id: review._id.toString(),
		content: review.content,
		status: review.status,
		rejectReason: review.rejectReason,
		createdAt: review.createdAt,
		orderid: review.orderid ? review.orderid.toString() : null,
		images: imageMap[review._id.toString()] || [],
	}));

	return ctx.success({reviews: payload});
});

router.post("/review/:id/publish", checkLogin, async (ctx) => {
	const review = await db.REVIEW.findOne(ctx.params.id);
	if (
		!review ||
		review.shopid.toString() !== ctx.state.shop._id.toString()
	) {
		return ctx.error("データが見つかりません");
	}
	await db.REVIEW.findOneAndUpdate(
		{_id: review._id},
		{$set: {status: "published", publishedAt: new Date()}},
	);
	return ctx.success("ok");
});

router.post("/review/:id/reject", checkLogin, async (ctx) => {
	const review = await db.REVIEW.findOne(ctx.params.id);
	if (
		!review ||
		review.shopid.toString() !== ctx.state.shop._id.toString()
	) {
		return ctx.error("データが見つかりません");
	}
	const reason = (ctx.request.body.reason || "").trim();
	await db.REVIEW.findOneAndUpdate(
		{_id: review._id},
		{
			$set: {
				status: "rejected",
				rejectReason: reason,
				rejectedAt: new Date(),
			},
		},
	);
	return ctx.success("ok");
});

router.post("/review/:id/delete", async (ctx) => {
	if (!ctx.session.uuid) {
		return ctx.error("削除できません");
	}

	const review = await db.REVIEW.findOne(ctx.params.id);
	if (!review) {
		return ctx.error("データが見つかりません");
	}
	if (!review.uuid || review.uuid !== ctx.session.uuid) {
		return ctx.error("削除できません");
	}

	const images = await db.REVIEW_IMAGE.find({reviewid: review._id});
	const photoDir = getPhotoDir();
	for (const image of images) {
		const targets = [image.url, image.thumbnailUrl].filter(Boolean);
		for (const target of targets) {
			const filename = path.basename(target);
			await removeFile(path.resolve(photoDir, filename));
		}
	}

	await db.REVIEW_IMAGE.remove({reviewid: review._id});
	await db.REVIEW.remove(review._id);

	return ctx.success({deleted: true});
});

module.exports = router;
