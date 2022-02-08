const monk = require("monk");
const config = require("./config");

const DB = monk(config.dbUrl);

const SHOP = DB.get("z03_shop");
const ITEM = DB.get("z03_item");
const ITEM_REMOVE = DB.get("z03_item_remove");
const CATE = DB.get("z03_cate");
const ORDER = DB.get("z03_order");
const QRCODE = DB.get("qrcode"); //复用maneki的二维码
const PRINTER = DB.get("z03_printer");
const SYSTEM = DB.get("z03_system");
const PHOTO = DB.get("z03_photo");
const LOG = DB.get("z03_log");
const POS = DB.get("z03_pos");
const STOCK = DB.get("z03_stock");

ITEM.getStoreid = function (storename) {
	let storeid = "";
	for (let s in config.store) {
		if (config.store[s] == storename) {
			storeid = s;
		}
	}
	return storeid;
};

const getOrderNo = async (shopid) => {
    const shop = await SHOP.findOneAndUpdate(
        {_id: shopid},
        {
            $inc: { orderNo: 1 },
        },
        { fields: { orderNo: 1 } }
    );

    return _.padStart(shop.orderNo.toString(), 10, '0');
};


LOG.insert2 = async (msg) => {
	return await LOG.insert({ msg: msg });
};

module.exports = {
	getOrderNo,
	SHOP,
	ITEM,
	ITEM_REMOVE,
	CATE,
	ORDER,
	QRCODE,
	SYSTEM,
	PRINTER,
	PHOTO,
	LOG,
	POS,
	STOCK,
};
