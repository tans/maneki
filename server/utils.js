const crypto = require("crypto");
// const monk=require("monk");
const SALT = "daapsin";
const nodemailer = require("nodemailer");
module.exports = {
	toHalfWidth: (str) => {
		if (!str) return str;
		return str.replace(/[\uFF01-\uFF5E]/g, (s) => {
			return String.fromCharCode(s.charCodeAt(0) - 0xfee0);
		});
	},
	toFullWidth: (str) => {
		if (!str) return str;
		return str.replace(/[\u0021-\u007E]/g, (s) => {
			return String.fromCharCode(s.charCodeAt(0) + 0xfee0);
		});
	},
	hash: (pwd) => {
		const hmac = crypto.createHmac("sha256", SALT);
		hmac.update(pwd);
		return hmac.digest("hex");
	},
	objectIdWithTimestamp: function (timestamp) {
		// Convert string date to Date object (otherwise assume timestamp is a date)
		if (typeof timestamp == "string") {
			timestamp = new Date(timestamp);
		}

		// Convert date object to hex seconds since Unix epoch
		var hexSeconds = Math.floor(timestamp / 1000).toString(16);

		// Create an ObjectId with that hex timestamp
		var constructedObjectId = monk.id(hexSeconds + "0000000000000000");

		return constructedObjectId;
	},
	sendOrderEmail: async function () {},
	sendMail: async function (options) {
		if (!options.to) {
			return;
		}
		// {
		//     from: '"noreply" <noreply@caidan2.com>', // sender address
		//     to: "369600584@qq.com", // list of receivers
		//     subject: "Hello ✔", // Subject line
		//     text: "Hello world?", // plain text body
		//     html: "<b>Hello world?</b>", // html body
		//   }

		// Generate test SMTP service account from ethereal.email
		// Only needed if you don't have a real mail account for testing
		// let testAccount = await nodemailer.createTestAccount();

		// create reusable transporter object using the default SMTP transport

		try {
			let transporter = nodemailer.createTransport({
				host: "smtp.zoho.com",
				port: 465,
				secure: true, // true for 465, false for other ports
				auth: {
					user: "support@maneki.cc", // generated ethereal user
					pass: "m59P9MB92fZW", // generated ethereal password
				},
			});

			// send mail with defined transport object
			let info = await transporter.sendMail(options);

			return nodemailer.getTestMessageUrl(info);
		} catch (error) {
			console.error(error);
		}
	},
};
