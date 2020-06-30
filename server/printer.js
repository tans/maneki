var axios = require("axios");
var qs = require("querystring");
var crypto = require("crypto");
var USER = "hi@tianshe.org"; //必填，飞鹅云 www.feieyun.cn后台注册的账号名
var UKEY = "ZJLbxzDJk93pa2kT"; //必填，飞鹅云后台注册账号后生成的UKEY

var apiUrl = "http://api.feieyun.cn/Api/Open/";

module.exports = {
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
