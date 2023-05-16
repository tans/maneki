const fs = require("fs");

const file = fs.readFileSync("./qrcodes.csv").toString();

const lines = file.split("\n");

// コード,得意先名,営業担当,住所,TEL,締日,営業担当,子番,取引先名2,敬称,住所2,FAX,入金予定
const db = require("../db");

(async function () {
	for (let line of lines) {
		let splits = line.split(",");
		let item = {
			code: splits[0],
			name: splits[1],
			dandang: splits[2],
			address: splits[3],
			tel: splits[4],
			fax: splits[11],
		};

		let system = await db.SYSTEM.findOneAndUpdate(
			{name: "qr_no"},
			{$inc: {no: 1}}
		);
		item.qrNo = system.no;
		await db.QRCODE.insert(item);
	}
})().then();
