"use strict";
const utils = require("../utils");

// let mails = ['cupitrh@gmail.com']
let fs = require("fs");

async function main() {
	let plain = fs.readFileSync("../../sales/mail1_plain.txt").toString();
	let html = fs.readFileSync("../../sales/mail1_inline.html").toString();
	let emails = fs.readFileSync("../../sales/maillist").toString();

	try {
		let info = await utils.sendMail({
			from: '"maneki" <maneki@minapp.xin>', // sender address
			to: "369600584@qq.com", // list of receivers
			subject: "MANEKIシステムアップデート", // Subject line
			text: plain, // plain text body
			html: html, // html body
		});
		if (!info) {
			throw new Error("Resend send failed");
		}
		console.log("Message sent by Resend:", info);
	} catch (err) {
		console.log(err);
	}

	return;
	for (let mail of emails.split("\n")) {
		// send mail with defined transport object
		console.log(mail);
		try {
			let info = await utils.sendMail({
				from: '"maneki" <maneki@minapp.xin>', // sender address
				to: mail, // list of receivers
				subject: "MANEKIシステムアップデート", // Subject line
				text: plain, // plain text body
				html: html, // html body
			});
			if (!info) {
				throw new Error("Resend send failed");
			}
			console.log("Message sent by Resend:", info);
		} catch (err) {
			console.log("wrong " + mail);
		}
	}
}

main().catch(console.error);
