const Router = require("koa-router");
const _ = require("lodash");
const moment = require("moment");
const monk = require("monk");
const utils = require("../utils");
const config = require("../config");
const iconv = require("iconv-lite");

const router = new Router({ prefix: "/mine" });
checkLogin = async (ctx, next) => {
  if (ctx.session.shop) {
    let shop = await ctx.db.SHOP.findOne(ctx.session.shop._id);
    if (shop) {
      ctx.state.shop = shop;
      delete shop.password;
      return await next();
    } else {
      return ctx.redirect(config.homeUrl + "mine/sign");
    }
  }
  return ctx.redirect(config.homeUrl + "mine/sign");
};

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
  await ctx.render("mine/password", { layout: "mine_layout" });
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
  await ctx.render("mine/items", { layout: "mine_layout" });
});

router.get("/items_adjust_order", checkLogin, async (ctx) => {
  await ctx.render("mine/items_adjust_order", { layout: "mine_layout" });
});

router.get("/item_define", checkLogin, async (ctx) => {
  await ctx.render("mine/item_define", { layout: "mine_layout" });
});

router.get("/item/:itemid", checkLogin, async (ctx) => {
  let itemid = ctx.params.itemid;
  console.log(itemid);
  if (itemid == "new") {
    itemid = "";
  }

  ctx.state.itemid = itemid;
  await ctx.render("mine/item_edit", { layout: "mine_layout" });
});
router.get("/cates", checkLogin, async (ctx) => {
  await ctx.render("mine/cates", { layout: "mine_layout" });
});

router.get("/items_recent", checkLogin, async (ctx) => {
  await ctx.render("mine/items_recent", { layout: "mine_layout" });
});

router.get("/photo/manage", checkLogin, async (ctx) => {
  await ctx.render("mine/photo_manage", { layout: "mine_layout" });
});
router.get("/orders", checkLogin, async (ctx) => {
  const { qrNo, startDate, endDate } = ctx.request.query;
  const filter = {
    shopid: ctx.state.shop._id,
  };

  let limit = 100;
  if (qrNo && qrNo > 1) {
    limit = 1000;
    filter.qrNo = parseInt(qrNo);
  }

  if (startDate && startDate > "0") {
    limit = 1000;
    filter.createTime = Object.assign(filter.createTime || {}, {
      $gt: moment(new Date(startDate)).startOf("day").toDate(),
    });
  }
  if (endDate && endDate > "0") {
    limit = 1000;
    filter.createTime = Object.assign(filter.createTime || {}, {
      $lt: moment(new Date(endDate)).endOf("day").toDate(),
    });
  }

  console.log(filter);
  const orders = await ctx.db.ORDER.find(filter, {
    sort: { _id: -1 },
    limit: limit,
  });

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
  let qrs = await ctx.db.QRCODE.find({ shopid: ctx.state.shop._id });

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
    "postcode",
    "facebook",
    "twitter",
    "site",
    "instagram",
  ];

  let printers = await ctx.db.PRINTER.find({ shopid: ctx.state.shop._id });
  let qrcodes = await ctx.db.QRCODE.find(
    { shopid: ctx.state.shop._id },
    { sort: { name: 1 } },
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

router.get("/items_stock", checkLogin, async (ctx) => {
  await ctx.render("mine/items_stock", {
    layout: "mine_layout",
  });
});

router.get("/stockchange", checkLogin, async (ctx) => {
  let stocks = await ctx.db.STOCK.find(
    { shopid: ctx.state.shop._id },
    { sort: { _id: -1 } },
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
        "MM-DD HH:mm",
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

router.get("/orders/export", checkLogin, async (ctx) => {
  let qrs = await ctx.db.QRCODE.find({ shopid: ctx.state.shop._id });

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
  let qrcodes = await ctx.db.QRCODE.find({ shopid: ctx.state.shop._id });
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
  let { rule } = ctx.query;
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
    createTime: { $gt: startDate, $lt: endDate },
    deleted: { $ne: true },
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
        let qr = await ctx.db.QRCODE.findOne({ qrNo: order.qrNo });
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

  csv = "日付,商品コード ,得意先名,商品価格,得意先コード,商品名前,数量\n" + csv;
  ctx.type = "text/csv; charset=Shift_JIS";
  ctx.attachment(`${ctx.state.shop.name}-${rule.time}-${rule.format}.csv`);
  ctx.body = iconv.encode(csv, "Shift_JIS");
});

module.exports = router;
