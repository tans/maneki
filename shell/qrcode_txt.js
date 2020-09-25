const db = require("../server/db");
const fs = require("fs");

prefix = "https://sankoujapan.maneki.cc/qr/";
(async function () {
	let codes = await db.QRCODE.find({});
	codes = codes
		.map((code) => {
			return prefix + code.qrNo;
		})
		.join("\n");
	fs.writeFileSync("./qrcodes.txt", codes);
})();
