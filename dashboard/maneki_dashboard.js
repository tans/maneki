const koa = require("koa");
const path = require("path");
const moment = require("moment");
const auth = require('koa-basic-auth');
const Router = require("koa-router");
const koaBody = require("koa-body");
const render = require("koa-ejs");
const serve = require("koa-static");
const app = new koa();
const db = require("../server/db");

app.keys = ["maneki-miaodan"];

render(app, {
    root: path.join(__dirname, "views"),
    layout: "layout",
    viewExt: "html",
    map: { html: "ejs" },
    cache: false,
    debug: false,
});

app.use(auth({ name: 'maneki', pass: 'maneki_super_hero_2020' }));

app.use(async (ctx, next) => {
    console.log(ctx.path);
    ctx.db = db;
    await next();
});
app.use(koaBody({ multipart: true }));

const router = new Router();

router.get("/", async (ctx, next) => {
    return ctx.redirect('/shops');

    const logs = await db.LOG.find({}, { sort: { _id: -1 }, limit: 1000 });
    const shops = {};
    for (log of logs) {
        if (log.shopid) {
            if (shops[log.shopid]) {
                log.shopName = shops[log.shopid.toString()];
            } else {
                shops[log.shopid.toString()] = (
                    await db.SHOP.findOne(log.shopid, { fields: { name: 1 } })
                ).name;
            }
        }

        log.createTime = moment(log._id.getTimestamp()).format("MM-DD HH:mm");
    }
    await ctx.render("index", { logs });
});

router.get("/orders", async (ctx, next) => {
    const orders = await db.ORDER.find({}, { sort: { _id: -1 }, limit: 100 });
    for (order of orders) {
        order.createTime = moment(order._id.getTimestamp()).format(
            "MM-DD HH:mm:ss"
        );
        order.shopName = (
            await db.SHOP.findOne(order.shopid, { fields: { name: 1 } })
        ).name;
    }
    await ctx.render("orders", { orders });
});

router.get("/shops", async (ctx, next) => {
    const shops = await db.SHOP.find({}, { sort: { _id: -1 }, limit: 100 });
    for (shop of shops) {
        shop.createTime = moment(shop._id.getTimestamp()).format("MM-DD HH:mm");
    }
    await ctx.render("shops", { shops });
});

app.use(
    serve(path.join(__dirname, "public"), { maxAge: 1000 * 60 * 60 * 24 * 30 })
);

app.use(router.routes());

app.on("error", function (err) {
    console.log(err);
});

const port = 21010;
app.listen(port, (err) => {
    if (err) {
        console.log(err);
    }
    console.log(`caidan2 dashboard listen ${port}`);
});
