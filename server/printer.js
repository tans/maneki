var axios = require("axios");
var qs = require("querystring");
var crypto = require("crypto");
var USER = "hi@tianshe.org"; //必填，飞鹅云 www.feieyun.cn后台注册的账号名
var UKEY = "ZJLbxzDJk93pa2kT"; //必填，飞鹅云后台注册账号后生成的UKEY
var moji = require('moji');
var apiUrl = "http://api.feieyun.cn/Api/Open/";


const utils = require("./utils");
const db = require("./db");
const monk = require('monk');
const moment = require('moment');
const _ = require('lodash');



const fixed = function(num) {
	return Math.round(num * 100) / 100;
};
const getLength = function(str) {
	var realLength = 0;
	str = str.toString();
	for (var i = 0; i < str.length; i++) {
		charCode = str.charCodeAt(i);
		if (charCode >= 0 && charCode <= 128) realLength += 1;
		else realLength += 2;
	}
	return realLength;
};

const fixLength = function(str, length, before) {
	var len = getLength(str);
	for (i = 0; i < length - len; i++) {
		str = before ? " " + str : str + " ";
	}
	return str;
};


module.exports = {

	printOrder: async function (order, printer) {
		console.log("print " + order._id);
		const shop = await db.SHOP.findOne(order.shopid);
		let qrcode = order.qrNo
			? await db.QRCODE.findOne({ qrNo: order.qrNo })
			: null;
		let tmpl = `<L>${shop.name}</L>\n`;
		tmpl += qrcode ? `<L>${qrcode.name}様</L>\n` : "";
		tmpl += qrcode && qrcode.memo ? `${qrcode.memo}\n` : "";
		// tmpl += qrcode && qrcode.name ? `${qrcode.name}\n` : "";
		tmpl += qrcode && qrcode.code ? `得意先コード ${qrcode.code}\n` : "";
		tmpl += qrcode && qrcode.address ? `得意先住所 ${qrcode.address}\n` : "";
		tmpl += qrcode && qrcode.tel ? `得意先TEL ${qrcode.tel}\n` : "";
		tmpl += qrcode && qrcode.fax ? `得意先FAX ${qrcode.fax}\n` : "";
		tmpl += `${moment(order.createTime).format("YYYY-MM-DD HH:mm:ss")}`;
		tmpl += "<BR>";

		tmpl += "--------------------------------<BR>";
		await Promise.all(
			order.items.map(async function (item) {
				let item2 = await db.ITEM.findOne(item._id);

				let end = `${item.price}円 x ${item.cnt}`;
				let start = `${item.color?item.color.code:item2.code} ${item.name}`;
				tmpl +=  fixLength(start,  62 - getLength(end)) + end + '<BR>';
				tmpl += "--------------------------------<BR>";
			})
		); 
		tmpl += `<RIGHT>合 計: ${order.total}円</RIGHT>`;
		tmpl += `${order.message} \n`;
		tmpl += "\n";
		tmpl += "\n";
		tmpl += "\n";
		tmpl += "\n";
		// console.log(tmpl);

		if(printer){
			await module.exports.print(printer, tmpl);
		}else{
			console.log('--- print and send')
			const printers = await db.PRINTER.find({ shopid: shop._id });
			await printers.map(async (printer) => {

				if(printer.roles ){
					if(printer.roles== qrcode.role){
						await module.exports.print(printer, tmpl);
					}
				}else{
					await module.exports.print(printer, tmpl);
				}
			});


			let maildesc = shop.maildesc || '';
			if (qrcode && qrcode.email) {
				await utils.sendMail({
					from: qrcode.name+'<noreply@caidan2.com>', // sender address
					to: qrcode.email, // list of receivers
					subject: "注文詳細 " + qrcode.name + "様", // Subject line
					text: maildesc + tmpl
						.replace(/<B>/g, "\n")
						.replace(/<\/B>/g, " ")
						.replace(/<RIGHT>/g, "\n")
						.replace(/<\/RIGHT>/g, ""), // plain text body
					html: maildesc + tmpl
						.replace(/\n/g, "<br>")
						.replace(/<B>/g, "<div>")
						.replace(/<\/B>/g, "</div>")
						.replace(/<RIGHT>/g, "<div>")
						.replace(/<\/RIGHT>/g, "</div>"), // html body
				});
			}
			if(shop.mail){
				await utils.sendMail({
					from: qrcode.name+'<noreply@caidan2.com>', // sender address
					to: shop.mail, // list of receivers
					subject: "注文詳細 " + qrcode.name + "様", // Subject line
					text: tmpl
						.replace(/<B>/g, "\n")
						.replace(/<\/B>/g, " ")
						.replace(/<RIGHT>/g, "\n")
						.replace(/<\/RIGHT>/g, ""), // plain text body
					html: tmpl
						.replace(/\n/g, "<br>")
						.replace(/<B>/g, "<div>")
						.replace(/<\/B>/g, "</div>")
						.replace(/<RIGHT>/g, "<div>")
						.replace(/<\/RIGHT>/g, "</div>"), // html body
				});
			}
		} 
	},
	add: async function(sn, key) {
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
				printerContent: `${sn}#${key}`
			})
		);
		return res.data;
	},

	print: async function(printer, content) {
		// try{
		// 	content = moji(content).convert('HKtoZK').toString()
		// }catch(err){console.log(err)}
		var STIME = new Date().getTime(); //请求时间,当前时间的秒数
		var SIG = crypto
			.createHash("sha1")
			.update(USER + UKEY + STIME)
			.digest("hex"); //获取签名

		for (var i = 0; i < Math.min((printer.times || 1), 10 ) ; i++) {
			await axios.post(
				apiUrl,
				qs.stringify({
					user: USER, //账号
					stime: STIME, //当前时间的秒数，请求时间
					sig: SIG, //签名
					apiname: "Open_printMsg", //不需要修改
					sn: printer.sn, //打印机编号
					content: content,
					times: "1"
				})
			);
		}
		return "ok";
	}
};
