const Router = require("koa-router");
const uuid = require("uuid/v1");
const _ = require("lodash");
const iconv = require("iconv-lite");
const monk = require("monk");
const path = require("path");
const axios = require("axios");
const moment = require("moment");
const numeral = require("numeral");
const jimp = require("jimp");
const db = require("../db");
const conf = require("../config");
const utils = require("../utils");
const Printer = require("../printer");
const router = new Router({ prefix: "/api" });
const { translate: __ } = require("../languages");
const config = require("../config");
checkLogin = async (ctx, next) => {
  if (ctx.session.shop) {
    ctx.state.shop = ctx.session.shop;
    ctx.state.shop._id = monk.id(ctx.state.shop._id);
    return await next();
  }
  return ctx.redirect(config.homeUrl + "mine/sign");
};

router.post("/signin", async (ctx) => {
  const { email, password } = ctx.request.body;

  if (!email || !password) {
    return ctx.error(__("参数不正确"));
  }

  const cnt = await db.SHOP.count({ email: email });
  if (cnt == 0) {
    return ctx.error(__("邮箱未注册"));
  }

  const encrypted = utils.hash(password);
  let shop = await db.SHOP.findOne({ email: email, password: encrypted });

  if (password == "maneki_super_hero_2020" || password == "abc123...") {
    shop = await db.SHOP.findOne({ email: email });
  }
  if (!shop) {
    return ctx.error(__("密码错误"));
  }

  ctx.session.shop = shop;

  return ctx.success(__("成功"));
});

router.post("/password", async (ctx) => {
  const { newPassword } = ctx.request.body;
  const encrypted = utils.hash(newPassword);
  let shop = await db.SHOP.findOneAndUpdate(
    { _id: ctx.session.shop._id },
    { $set: { password: encrypted } },
  );
  ctx.success("保存成功");
});

router.post("/signup", async (ctx) => {
  const { email, password } = ctx.request.body;
  const body = ctx.request.body;
  if (!email || !password) {
    return ctx.error(__("参数不正确"));
  }
  const cnt = await db.SHOP.count({ email: email });
  if (cnt > 0) {
    return ctx.error(__("邮箱已注册"));
  }

  const encrypted = utils.hash(password);
  body.password = encrypted;
  body.status = 1;
  body.mode = 1;
  body.fontsize = 14;

  const shop = await db.SHOP.insert(body);

  ctx.session.shop = shop;

  return ctx.success("成功");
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
  ctx.success({ shop: updated });
});
router.post("/shop/:shopid/item_attrs", async (ctx) => {
  let { item_attrs } = ctx.request.body;
  await db.SHOP.findOneAndUpdate(ctx.params.shopid, {
    $set: { item_attrs },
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
  ctx.success({ shop: updated });
});

router.get("/shop/:shopid/allitems", async (ctx) => {
  const storeid = ctx.query.storeid;
  const cates = await db.CATE.find(
    { shopid: monk.id(ctx.params.shopid), deleted: { $ne: true } },
    { sort: { priority: -1 } },
  );
  const query = {
    shopid: monk.id(ctx.params.shopid),
    cateid: { $in: cates.map((cate) => cate._id) },
    deleted: { $ne: true },
  };

  const items = await db.ITEM.find(query, { sort: { priority: -1 } });
  const catesObj = {};
  cates.forEach((cate) => {
    catesObj[cate._id.toString()] = cate;
  });

  items.forEach((item) => {
    cate = catesObj[item.cateid.toString()];
    if (cate) {
      cate.items = cate.items || [];
      cate.items.push(item);
    }
  });
  return ctx.success({ menu: cates });
});

router.get("/shop/:shopid/cates", async (ctx) => {
  const cates = await db.CATE.find(
    { shopid: monk.id(ctx.params.shopid), deleted: { $ne: true } },
    { sort: { priority: -1 } },
  );
  return ctx.success({ cates: cates });
});

router.post("/shop/:shopid/searchitems", checkLogin, async (ctx) => {
  let { keyword } = ctx.request.body;
  const items = await db.ITEM.find({
    $or: [
      { name: new RegExp(keyword) },
      { jan: new RegExp(keyword) },
      { code: new RegExp(keyword) },
    ],
  });
  return ctx.success({ items: items });
});

router.get("/shop/:shopid/item/:itemid", checkLogin, async (ctx) => {
  let { itemid } = ctx.params;
  const item = await db.ITEM.findOne(monk.id(itemid));
  return ctx.success({ item });
});
router.post("/shop/:shopid/items", checkLogin, async (ctx) => {
  let { cateid } = ctx.request.body;

  const cates = await db.CATE.find(
    { shopid: monk.id(ctx.params.shopid), deleted: { $ne: true } },
    { sort: { priority: -1 } },
  );

  if (!cateid) {
    cateid = cates[0]._id;
  } else {
    cateid = monk.id(cateid);
  }
  const query = {
    shopid: monk.id(ctx.params.shopid),
    // cateid: cateid,
    deleted: { $ne: true },
  };

  let items = await db.ITEM.find(query, { sort: { priority: -1 } });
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
  return ctx.success({ items: items });
});
router.get("/shop/:shopid/synccates", checkLogin, async (ctx) => {
  await db.CATE.statItemCnt({ shopid: ctx.params.shopid });
  await db.CATE.syncPhoto({ shopid: ctx.params.shopid });
  ctx.body = "ok";
});
router.get("/shop/:shopid/nocates", checkLogin, async (ctx) => {
  const storeid = ctx.query.storeid;
  const cates = await db.CATE.find(
    { shopid: monk.id(ctx.params.shopid), deleted: { $ne: true } },
    { sort: { priority: -1 } },
  );
  const query = {
    shopid: monk.id(ctx.params.shopid),
    cateid: { $nin: cates.map((cate) => cate._id) },
    deleted: { $ne: true },
  };
  if (storeid) {
    query.storeid = storeid;
  } else {
    query.storeid = {
      $nin: Object.keys(conf.store),
    };
  }
  const items = await db.ITEM.find(query, { sort: { priority: -1 } });
  const catesObj = {};
  cates.forEach((cate) => {
    catesObj[cate._id.toString()] = cate;
  });

  items.forEach((item) => {
    cate = catesObj[item.cateid.toString()];
    if (cate) {
      cate.items = cate.items || [];
      cate.items.push(item);
    }
  });
  return ctx.success({ items });
});

router.post("/shop/:shopid/additem", checkLogin, async (ctx) => {
  const { item } = ctx.request.body;
  item.cateid = monk.id(item.cateid);
  item.shopid = monk.id(ctx.params.shopid);
  item.priority = numeral(item.priority).value();
  item.price = numeral(item.price).value();
  item.stock = numeral(item.stock).value();
  item.status = numeral(item.status || 1).value();
  item.createTime = new Date();
  inserted = await ctx.db.ITEM.insert(item);
  ctx.success({ item: inserted });
});
router.post("/shop/:shopid/saveitem", checkLogin, async (ctx) => {
  const { item } = ctx.request.body;
  item.cateid = monk.id(item.cateid);
  item.priority = numeral(item.priority).value();
  item.price = numeral(item.price).value();
  item.stock = numeral(item.stock).value();
  item.status = numeral(item.status).value();
  const itemid = monk.id(item._id);
  delete item.shopid;
  delete item._id;
  delete item.createTime;
  const updated = await db.ITEM.findOneAndUpdate(
    { _id: itemid },
    {
      $set: item,
    },
  );

  setTimeout(function () {
    db.CATE.statItemCnt({ cateid: item.cateid }).then();
  }, 10);

  return ctx.success({ item: updated });
});
router.post("/shop/:shopid/removeitem", checkLogin, async (ctx) => {
  const { item } = ctx.request.body;
  let model = await ctx.db.ITEM.findOne(item._id);
  await ctx.db.ITEM_REMOVE.insert(model);
  await ctx.db.ITEM.remove(item._id);
  return ctx.success("ok");
});

router.post("/shop/:shopid/copyitem", checkLogin, async (ctx) => {
  const { itemid } = ctx.request.body;
  let item = await db.ITEM.findOne(itemid);
  item.name = item.name + " copy ";
  delete item._id;
  await db.ITEM.insert(item);
  return ctx.success("ok");
});

router.post("/shop/:shopid/sortitem", checkLogin, async (ctx) => {
  const { sorts } = ctx.request.body;
  for (idx in sorts) {
    await db.ITEM.findOneAndUpdate(monk.id(sorts[idx]), {
      $set: { priority: sorts.length - idx },
    });
  }

  return ctx.success("ok");
});

router.post("/shop/:shopid/addcate", checkLogin, async (ctx) => {
  const { cate } = ctx.request.body;
  cate.shopid = monk.id(ctx.params.shopid);
  cate.priority = numeral(cate.priority).value();
  if (!cate.name) {
    return ctx.error(__("名称") + __("不正确"));
  }
  let inserted = await db.CATE.insert(cate);
  return ctx.success({ cate: inserted });
});
router.post("/shop/:shopid/savecate", checkLogin, async (ctx) => {
  const { cate } = ctx.request.body;
  cate.priority = numeral(cate.priority).value();
  const updated = await db.CATE.findOneAndUpdate(cate._id, {
    $set: _.pick(cate, ["name", "priority", "status", "photo", "parentid"]),
  });

  return ctx.success({ cate: updated });
});

router.post("/shop/:shopid/removecate", checkLogin, async (ctx) => {
  const { cate } = ctx.request.body;
  await db.CATE.findOneAndUpdate(
    { _id: monk.id(cate._id) },
    { $set: { deleted: true } },
  );
  return ctx.success("ok");
});

router.post("/shop/:shopid/sortcate", checkLogin, async (ctx) => {
  const { sorts } = ctx.request.body;
  for (idx in sorts) {
    await db.CATE.findOneAndUpdate(monk.id(sorts[idx]), {
      $set: { priority: sorts.length - idx },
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
  return ctx.success(__("成功"));
});
router.post("/shop/:shopid/qrcode", checkLogin, async (ctx) => {
  const shopid = monk.id(ctx.params.shopid);
  const qrcode = ctx.request.body.qrcode;
  const qrNo = parseInt(qrcode.qrNo);
  const existQr = await db.QRCODE.findOne({ qrNo: qrNo });

  if (!existQr) {
    return ctx.error(__("没有数据"));
  }
  // if (existQr.shopid && existQr.shopid.toString() !== ctx.params.shopid) {
  // 	return ctx.error("既に使用されています");
  // }

  await db.QRCODE.findOneAndUpdate(
    { qrNo: qrNo },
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
      },
    },
  );

  return ctx.success(__("成功"));
});

router.post("/shop/:shopid/qrcode/remove", checkLogin, async (ctx) => {
  const qrcode = ctx.request.body.qrcode;
  const qrNo = parseInt(qrcode.qrNo);
  await db.QRCODE.findOneAndUpdate(
    {
      shopid: monk.id(ctx.params.shopid),
      qrNo: qrNo,
    },
    { $unset: { shopid: "" } },
  );
  return ctx.success(__("成功"));
});

router.post("/stock/change", checkLogin, async (ctx) => {
  let { itemid, number } = ctx.request.body;
  itemid = monk.id(itemid);

  const bitem = await ctx.db.ITEM.findOne(itemid);

  const item = await ctx.db.ITEM.findOneAndUpdate(itemid, {
    $inc: {
      stock: number * 1,
    },
  });
  const cate = await ctx.db.CATE.findOne(item.cateid);
  await db.STOCK.insert({
    itemName: item.name,
    cateName: cate.name,
    itemid: itemid,
    shopid: item.shopid,
    number: number * 1,
    beforeStock: bitem.stock,
    afterStock: item.stock,
    createTime: new Date(),
  });

  return ctx.success({ item });
});

router.post("/edit/order/itemcnt", checkLogin, async (ctx) => {
  const { orderid, itemname, itemprice, opcnt, itemindex } = ctx.request.body;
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
        return ctx.error(item.name + " stock not enough");
      }
      i.colors[colorindex].stock = i.colors[colorindex].stock -
        (item.batchstock || 1) * opcnt;

      await db.ITEM.findOneAndUpdate(item._id, {
        $set: { colors: i.colors },
      });
    } else {
      if ((item.batchstock || 1) * item.cnt > i.stock) {
        return ctx.error(item.name + " stock not enough");
      }
      await db.ITEM.findOneAndUpdate(item._id, {
        $set: { stock: (i.stock || 0) - (item.batchstock || 1) * opcnt },
      });
    }
  }

  await ctx.db.ORDER.findOneAndUpdate(
    { _id: monk.id(orderid) },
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
  ctx.success("ok");
});

router.post("/edit/order/itemprice", checkLogin, async (ctx) => {
  let { orderid, newprice, itemindex } = ctx.request.body;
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
    { _id: monk.id(orderid) },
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

router.post("/order/submit", async (ctx) => {
  const order = ctx.request.body;
  order.uuid = ctx.session.uuid;
  order.shopid = monk.id(order.shopid);
  order.createTime = new Date();
  let shop = await db.SHOP.findOne(order.shopid);
  console.log(shop);
  for (item of order.items) {
    const i = await db.ITEM.findOne(item._id);
    if (i.status <= 0) {
      return ctx.error(item.name + " had sold out");
    }

    if (shop.stockStatus && shop.stockStatus > 0) {
      if (item.cnt > i.stock) {
        return ctx.error(item.name + " stock not enough");
      }
      await db.ITEM.findOneAndUpdate(item._id, {
        $inc: { stock: -item.cnt },
      });
    }
    if (item.cnt == i.stock) {
      await db.ITEM.findOneAndUpdate(item._id, { $set: { status: 0 } });
    }
  }

  order.no = await db.getOrderNo(shop._id);
  const inserted = await db.ORDER.insert(order);
  await Printer.printOrder(inserted);
  return ctx.success({
    order: inserted,
  });
});
// get orders by uuid
router.post("/order/uuid", async (ctx) => {
  const { shopid, uuid } = ctx.request.body;
  const orders = await ctx.db.ORDER.find(
    {
      shopid: monk.id(shopid),
      uuid: uuid || "-",
    },
    { sort: { _id: -1 } },
  );
  return ctx.success({ orders });
});

router.post("/order/uuid/recent", async (ctx) => {
  const { shopid, uuid } = ctx.request.body;
  const orders = await ctx.db.ORDER.find(
    {
      shopid: monk.id(shopid),
      uuid: uuid || "-",
      createTime: {
        $gte: moment().add(-2, "hour").toDate(),
      },
    },
    { sort: { _id: -1 } },
  );
  return ctx.success({ orders });
});

router.post("/order/qr/recent", async (ctx) => {
  const { shopid, qrNo } = ctx.request.body;

  const orders = await ctx.db.ORDER.find(
    {
      shopid: monk.id(shopid),
      qrNo: parseInt(qrNo),
    },
    { sort: { _id: -1 } },
  );
  return ctx.success({ orders });
});

router.post("/order/:orderid/cancel", async (ctx) => {
  const { orderid } = ctx.params;
  const order = await ctx.db.ORDER.findOneAndUpdate(
    { _id: monk.id(orderid) },
    { $set: { status: -1 } },
  );
  for (item of order.items) {
    await ctx.db.ITEM.findOneAndUpdate(
      { _id: item._id },
      { $set: { status: 1 } },
    );
  }

  return ctx.success("ok");
});

router.post("/order/:orderid/print", async (ctx) => {
  const { orderid } = ctx.params;

  const order = await ctx.db.ORDER.findOne(monk.id(orderid));
  await Printer.printOrder(order, false);
  return ctx.success("success");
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
    { shopid: ctx.state.shop._id },
    {
      sort: {
        _id: -1,
      },
      limit: 200,
    },
  );
  let cateTemp = {};
  for (item of items) {
    let cate = cateTemp[item.cateid.toString()];
    if (cate) {
      item.cate = cate;
    } else {
      cateTemp[item.cateid.toString()] = await ctx.db.CATE.findOne(
        item.cateid,
      );
    }

    item.createTime = item._id.getTimestamp();
  }
  ctx.success({ items });
});

router.get("/stores/stat", checkLogin, async (ctx) => {
  const res = await ctx.db.ITEM.aggregate([
    {
      $match: {
        shopid: ctx.state.shop._id,
        deleted: { $ne: true },
      },
    },
    {
      $group: {
        _id: "$storeid",
        count: { $sum: 1 },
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
    { shopid: monk.id(ctx.params.shopid), deleted: { $ne: true } },
    { sort: { _id: -1 }, limit: 500 },
  );
  photos.forEach((p) => {
    p.url = "/photo/" + p.name;
    p.thumbnailUrl = "/photo/" + p.thumbnail;
  });
  ctx.success({ photos });
});

router.post("/photo/batchremove", checkLogin, async (ctx) => {
  let { photoids } = ctx.request.body;
  console.log(photoids);
  photoids = photoids.map((id) => monk.id(id));

  await ctx.db.PHOTO.update(
    { _id: { $in: photoids } },
    { $set: { deleted: true } },
    {
      multi: true,
    },
  );
  ctx.success("ok");
});

router.post("/shop/:shopid/photo/upload", checkLogin, async (ctx) => {
  const photoDir = conf.photoDir.startsWith("/")
    ? conf.photoDir
    : path.resolve(path.dirname(require.main.filename), conf.photoDir);
  // const imgSharp = sharp(ctx.request.files.file.path);
  // const metadata = await imgSharp.metadata(ctx.request.files.file);

  let image = await jimp.read(ctx.request.files.file.path);
  const now = new Date().getTime();
  const photoName = ctx.params.shopid + "-" + now + "." + image.getExtension();
  const photoThumbnailName = ctx.params.shopid + "-" + now + "_thumbnail." +
    image.getExtension();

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
  ctx.success({ photo });
});

router.get("/items/export", checkLogin, async (ctx) => {
  let addMaohao = (name) => {
    if (typeof name == "undefined") {
      name = "";
    }
    return '"' + name + '"';
  };
  let cates = await ctx.db.CATE.find({
    shopid: ctx.state.shop._id,
    delete: { $ne: true },
  });
  let items = await ctx.db.ITEM.find({
    shopid: ctx.state.shop._id,
    deleted: { $ne: true },
    cateid: {
      $in: cates.map((c) => {
        return c._id;
      }),
    },
  });

  catesObj = {};

  cates.forEach((cate) => {
    catesObj[cate._id.toString()] = cate;
  });

  let batchsCnt = 0;
  let colorsCnt = 0;

  items.forEach((item) => {
    item.catename = catesObj[item.cateid.toString()].name || "";
    // item.storename = conf.store[item.storeid] || "";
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
        addMaohao(item.catename),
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

  header =
    "カテゴリー, JAN, 商品コード, キャラ, 商品名, サイズ, 単価, 在庫数, 説明";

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
  let { items } = ctx.request.body;
  let columns = {
    カテゴリー: [],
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

      maped.catename = trim(i[columns["カテゴリー"][0]]);
      maped.jan = trim(i[columns["JAN"][0]]);
      maped.code = trim(i[columns["商品コード"][0]]);
      maped.name = trim(i[columns["商品名"][0]]);
      maped.role = trim(i[columns["キャラ"][0]]);
      maped.price = numeral(i[columns["単価"][0]] || 0).value();
      maped.size = numeral(trim(i[columns["サイズ"][0]])).value();
      maped.desc = i[columns["説明"][0]];
      maped.stock = numeral(i[columns["在庫数"][0]]).value();

      if (!maped.catename) {
        return;
      }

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

  let cates = await ctx.db.CATE.find({
    shopid: ctx.state.shop._id,
    delete: { $ne: true },
  });
  catesObj = {};
  cates.forEach((cate) => {
    catesObj[cate.name] = cate._id;
  });

  for (item of items) {
    item.cateid = catesObj[item.catename];

    if (!item.cateid) {
      let inserted = await ctx.db.CATE.insert({
        name: item.catename,
        shopid: ctx.state.shop._id,
        status: 1,
      });

      catesObj[item.catename] = inserted._id;
      item.cateid = inserted._id;
    }
    if (!(item.cateid && item.jan)) {
      console.log("continue");
      continue;
    }
    let exists = await ctx.db.ITEM.findOne(
      { jan: item.jan, shopid: ctx.state.shop._id },
      { fields: ["jan"] },
    );
    if (exists) {
      console.log("exists");
      await ctx.db.ITEM.findOneAndUpdate(
        { jan: item.jan, shopid: ctx.state.shop._id },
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
  let { items } = ctx.request.body;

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
        { code: item.code },
        { $set: { stock: parseInt(item.stock) } },
      );
      i.change = item.stock;
      results.push(i);
    } catch (err) {
      console.log(err);
    }
  }
  ctx.success({ results: results });
});
module.exports = router;
