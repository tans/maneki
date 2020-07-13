const monk = require("monk");
const config = require("./config");

const DB = monk(config.dbUrl);

const SHOP = DB.get("shop");
const ITEM = DB.get("item");
const CATE = DB.get("cate");
const ORDER = DB.get("order");
const QRCODE = DB.get("qrcode");
const PRINTER = DB.get("printer");
const SYSTEM = DB.get("system");
const PHOTO = DB.get("photo");
const LOG = DB.get("log");
const POS = DB.get('pos');


ITEM.changeStore = function(storename){

}
LOG.insert2 = async msg => {
    return await LOG.insert({ msg: msg });
};

module.exports = { SHOP, ITEM, CATE, ORDER, QRCODE, SYSTEM, PRINTER, PHOTO, LOG, POS };