process.env.TZ = "Asia/Tokyo";
const koa = require("koa");
const path = require("path");
const Router = require("koa-router");
const koaBody = require("koa-body");
const serve = require("koa-static");
const render = require("koa-ejs2");
const cache = require("./cache");
const db = require("./db");
const mount = require("koa-mount");
const app = new koa();
const session = require("koa-session");
const attrs = require("./attrs");

import config from "./config";
app.keys = ["maneki-miaodan"];

render(app, {
	root: path.join(__dirname, "views"),
	layout: "layout",
	viewExt: "html",
	map: {html: "ejs"},
	openDelimiter: "[",
	closeDelimiter: "]",
	cache: false,
	debug: false,
});

app.use(async (ctx, next) => {
	if (config.dev) {
		console.log(ctx.path);
	}
	ctx.db = db;
	ctx.cache = cache;
	ctx.state.attrs = attrs;
	ctx.state.config = config;
	ctx.error = (message) => {
		ctx.body = {
			status: false,
			content: message,
		};
	};
	ctx.success = (data) => {
		ctx.body = {
			status: true,
			content: data,
		};
	};
	try {
		await next();
	} catch (err) {
		console.log(err);
		if (ctx.path.indexOf("/api") == 0) {
			return (ctx.body = {
				status: false,
				content: err.message,
			});
		}
		await ctx.render("500", {message: err.message});
	}
});

let {SESSION} = db;
const store = {
	async get(key) {
		return await SESSION.findOne({key});
	},

	async set(key, value) {
		await SESSION.update({key}, {$set: value}, {upsert: true});
	},

	async destroy(key) {
		await SESSION.remove({key});
	},
};

app.use(
	session(
		{
			key: "sessid",
			maxAge: 1000 * 60 * 60 * 24 * 30,
			renew: true,
			store: store,
		},
		app,
	),
);
const parseBody = koaBody({
	multipart: true,
	formidable: {
		uploadDir: "/tmp",
		keepExtensions: true,
		maxFileSize: 20 * 1024 * 1024,
	},
});
app.use((ctx, next) => {
	if (ctx.method === "POST" && /^\/mine\/assistant\/(?:chat|tool|confirm)\/?$/i.test(ctx.path)) return next();
	return parseBody(ctx, next);
});
app.use(serve(path.join(__dirname, "public"), {maxage: 604800000}));
app.use(require("./routers/client").routes());
app.use(require("./routers/mine").routes());

app.use(require("./routers/api").routes());
app.use(require("./routers/review").routes());
app.use(require("./routers/admin").routes());
app.use(require("./routers/pos").routes());

const router = new Router();

router.get("/qr/:qrNo", (ctx) => {
	ctx.redirect("/client" + ctx.path);
});

router.get("/", async (ctx) => {
	await ctx.render("homepage", {layout: false});
});

const shopPageFields = {fields: ["_id", "name", "logo", "color", "desc", "tel", "short", "shortname"]};
const renderShopPage = async (ctx, shop) => {
	if (!shop) return;

	let qrNo = ctx.session["qrcode_" + shop._id.toString()];
	let qrcode = null;
	if (qrNo) {
		qrcode = await ctx.db.QRCODE.findOne({qrNo});
	}
	await ctx.render("client/short", {
		shop,
		qrcode,
	});
};

router.get("/shop/:shopid", async (ctx) => {
	const {shopid} = ctx.params;
	if (!/^[0-9a-f]{24}$/i.test(shopid)) return;

	const shop = await ctx.db.SHOP.findOne({_id: shopid}, shopPageFields);
	await renderShopPage(ctx, shop);
});

router.get("/:short", async (ctx) => {
	const {short} = ctx.params;
	const shop = await ctx.db.SHOP.findOne(
		{$or: [{short}, {shortname: short}]},
		shopPageFields,
	);
	await renderShopPage(ctx, shop);
});

app.use(mount("/photo", serve(path.join(__dirname, config.photoDir))));
app.use(router.routes());
app.on("error", function (err) {
	console.log(err);
});

const runStartupTasks = () => {
	setTimeout(async () => {
		try {
			console.log("[startup] begin rebuild item soldQty");
			await db.ITEM.rebuildSoldQtyStats();
			console.log("[startup] finish rebuild item soldQty");
		} catch (error) {
			console.log("[startup] rebuild item soldQty failed", error);
		}
	}, 0);
};

app.listen(20202, (err) => {
	if (err) {
		console.log(err);
	}
	console.log("maneki server listen 20202");
	runStartupTasks();
});
