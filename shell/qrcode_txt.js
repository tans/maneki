const db = require("../server/db");
const fs = require("fs");

prefix = "https://worldtime26.jp/qr/";
(async function() {
	let codes = await db.QRCODE.find({});
	codes = codes
		.map(code => {
			return code.qrNo;
		})
		.join("\n");
	fs.writeFileSync("./qrcodes.txt", codes);
})();
