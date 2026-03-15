var axios = require("axios");
var qs = require("querystring");
var crypto = require("crypto");
var USER = "hi@tianshe.org"; //必填，飞鹅云 www.feieyun.cn后台サインアップ的账号名
var UKEY = "ZJLbxzDJk93pa2kT"; //必填，飞鹅云后台サインアップ账号后生成的UKEY
var moji = require("moji");
var apiUrl = "https://api.feieyun.cn/Api/Open/printMsg";

const utils = require("./utils");
const db = require("./db");
const monk = require("monk");
const moment = require("moment");
const _ = require("lodash");

const fixed = function (num) {
	return Math.round(num * 100) / 100;
};
const getLength = function (str) {
	var realLength = 0;
	str = str.toString();
	for (var i = 0; i < str.length; i++) {
		charCode = str.charCodeAt(i);
		if (charCode >= 0 && charCode <= 128) realLength += 1;
		else realLength += 2;
	}
	return realLength;
};

const fixLength = function (str, length, before) {
	var len = getLength(str);
	for (i = 0; i < length - len; i++) {
		str = before ? " " + str : str + " ";
	}
	return str;
};

const toStr = function (str) {
	return str ? str : "";
};

module.exports = {
	printOrder: async function (order, sendMail = true) {
		console.log("print " + order._id);
		const shop = await db.SHOP.findOne(order.shopid);
		let qrcode = order.qrNo
			? await db.QRCODE.findOne({qrNo: order.qrNo})
			: null;
		let tmpl = `<L>${shop.name}</L>\n`;

		tmpl += "お届け先\n";
		tmpl += `${toStr(order.to.postcode)} ${toStr(order.to.address)} ${toStr(
			order.to.name,
		)} ${toStr(order.to.dandang)} ${toStr(order.to.tel)} \n`;

		tmpl += "送り主\n";
		tmpl += `${toStr(order.from.postcode)} ${toStr(
			order.from.address,
		)} ${toStr(order.from.name)} ${toStr(order.from.dandang)} ${toStr(
			order.from.tel,
		)} \n`;

		tmpl += `${moment(order.createTime).format("YYYY-MM-DD")}`;
		tmpl += "<BR>";

		tmpl += "--------------------------------<BR>";
		await Promise.all(
			order.items.map(async function (item) {
				let item2 = await db.ITEM.findOne(item._id);

				let end = `${item.price}円 x ${item.cnt}`;
				let start = `${
					item.color && item.color.code
						? item.color.code
						: toStr(item2.code)
				} ${item.name}`;
				tmpl += fixLength(start, 62 - getLength(end)) + end + "<BR>";
				tmpl += "--------------------------------<BR>";
			}),
		);

		if (order.tax) {
			tmpl += `<RIGHT>消費税: ${
				Math.round(order.total * order.tax) / 100
			}円</RIGHT>`;
			tmpl += `<RIGHT>合 計: ${
				Math.round(order.total * 100 + order.total * order.tax) / 100
			}円</RIGHT>`;
		} else {
			tmpl += `<RIGHT>合 計: ${order.total}円</RIGHT>`;
		}

		tmpl += `${order.message} \n`;
		tmpl += "\n";
		tmpl += "\n";
		tmpl += "\n";
		tmpl += "\n";
		// console.log(tmpl);

		let tmpl2 = `\n\n`;

		tmpl2 += "お届け先:\n";

		tmpl2 += `${toStr(order.to.postcode)} ${toStr(
			order.to.address,
		)} ${toStr(order.to.name)} ${toStr(order.to.dandang)} ${toStr(
			order.to.tel,
		)} \n`;

		tmpl2 += "\n送り主:\n";

		tmpl2 += `${toStr(order.from.postcode)} ${toStr(
			order.from.address,
		)} ${toStr(order.from.name)} ${toStr(order.from.dandang)} ${toStr(
			order.from.tel,
		)} \n`;

		// tmpl2 += `\n${moment(order.createTime).format("YYYY-MM-DD HH:mm:ss")}\n`;

		tmpl2 += "<BR>";

		tmpl2 += "<table >";
		tmpl2 +=
			"<thead><tr><th>アイテム</th><td>|</td><th>数量</th><td>|</td><th>単価</th><td>|</td><th>小計</th></tr>";
		await Promise.all(
			order.items.map(async function (item) {
				let item2 = await db.ITEM.findOne(item._id);

				// let end = `${item.price}円`;
				let start = `${
					item.color && item.color.code
						? item.color.code
						: toStr(item2.code)
				} ${item.name}`;
				let xiaoji = (
					Math.round(item.price * item.cnt * 100) / 100
				).toFixed(2);
				tmpl2 += `<tr><td>${start} </td><td>|</td><td>${item.cnt} </td><td>|</td><td>${item.price}円 </td><td>|</td><td>${xiaoji}</td></tr>`;
			}),
		);
		tmpl2 += "</table>";
		tmpl2 += '<div style="text-align: right">';
		if (order.tax) {
			tmpl2 += `<bold>小 計: ${order.total}円</bold><BR>`;
			tmpl2 += `<bold>消費税: ${Math.round(
				(order.total * order.tax) / 100,
			)}円</bold><BR>`;
			tmpl2 += `<bold>合 計: ${
				order.total + Math.round((order.total * order.tax) / 100)
			}円</bold><BR>`;
		} else {
			tmpl2 += `<bold>合 計: ${order.total}円</bold><BR>`;
		}
		tmpl2 += "</div>";
		tmpl2 += "<BR>";

		tmpl2 += `${order.message} \n`;

		const printers = await db.PRINTER.find({shopid: shop._id});
		const qrRole = qrcode ? qrcode.role : null;
		await printers.map(async (printer) => {
			if (printer.roles) {
				if (printer.roles == qrRole) {
					await module.exports.print(printer, tmpl);
				}
			} else {
				await module.exports.print(printer, tmpl);
			}
		});

		if (!sendMail) {
			return;
		}

		let maildesc = shop.maildesc || "";
		const customerName =
			(qrcode && qrcode.name) ||
			(order.to && order.to.name) ||
			(order.from && order.from.name) ||
			"お客様";
		const customerEmail = (qrcode && qrcode.email) || "";
		if (qrcode && qrcode.email) {
			await utils.sendMail({
				from: shop.name + "<maneki@minapp.xin>", // sender address
				to: customerName + "<" + customerEmail + ">", // list of receivers
				subject: "注文詳細 " + customerName + "様", // Subject line
				text:
					maildesc +
					tmpl2
						.replace(/<B>/g, "\n")
						.replace(/<\/B>/g, " ")
						.replace(/<RIGHT>/g, "\n")
						.replace(/<\/RIGHT>/g, ""), // plain text body
				html:
					'<div style="font-size:16px">' +
					maildesc +
					tmpl2
						.replace(/\n/g, "<br>")
						.replace(/<B>/g, "<div>")
						.replace(/<\/B>/g, "</div>")
						.replace(/<RIGHT>/g, "<div>")
						.replace(/<\/RIGHT>/g, "</div>") +
					"</div>", // html body
			});
		}
		if (shop.mail) {
			await utils.sendMail({
				from: shop.name + "<maneki@minapp.xin>", // sender address
				to: shop.mail, // list of receivers
				subject: "注文詳細 " + customerName + "様", // Subject line
				text:
					maildesc +
					tmpl2
						.replace(/<B>/g, "\n")
						.replace(/<\/B>/g, " ")
						.replace(/<RIGHT>/g, "\n")
						.replace(/<\/RIGHT>/g, ""), // plain text body
				html:
					maildesc +
					tmpl2
						.replace(/\n/g, "<br>")
						.replace(/<B>/g, "<div>")
						.replace(/<\/B>/g, "</div>")
						.replace(/<RIGHT>/g, "<div>")
						.replace(/<\/RIGHT>/g, "</div>"), // html body
			});
		}
	},
	add: async function (sn, key) {
		var STIME = new Date().getTime(); //请求时间,当前时间的秒数
		var SIG = crypto
			.createHash("sha1")
			.update(USER + UKEY + STIME)
			.digest("hex"); //获取签名

		var res = await axios.post(
			apiUrl,
			qs.stringify({
				user: USER, //账号
				stime: STIME, //当前时间的秒数，请求时间
				sig: SIG, //签名
				apiname: "Open_printerAddlist", //不需要修改
				printerContent: `${sn}#${key}`,
			}),
		);
		return res.data;
	},

	print: async function (printer, content) {
		try {
			content = moji(String(content || ""))
				.convert("HK", "ZK")
				.toString()
				.replace(/・/g, ".");
		} catch (err) {
			console.log(err);
		}
		var STIME = new Date().getTime(); //请求时间,当前时间的秒数
		var SIG = crypto
			.createHash("sha1")
			.update(USER + UKEY + STIME)
			.digest("hex"); //获取签名

		for (var i = 0; i < Math.min(printer.times || 1, 10); i++) {
			let res = await axios({
				url: apiUrl,
				method: "POST",
				data: qs.stringify({
					user: USER, //账号
					stime: STIME, //当前时间的秒数，请求时间
					sig: SIG, //签名
					apiname: "Open_printMsg", //不需要修改
					sn: printer.sn, //プリンタ编号
					content: content,
					times: "1",
				}),
			});
			console.log(res.data);
		}
		return "ok";
	},
};
