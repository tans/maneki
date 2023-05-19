let monk = require("monk");

const fs = require("fs");

// コード,得意先名,営業担当,住所,TEL,締日,営業担当,子番,取引先名2,敬称,住所2,FAX,入金予定
const db = require("../db");

(async function () {
	let qrcodes = await db.QRCODE.find({
		_id: {$gt: monk.id("621608da456a54e7b4bfea36")},
	});
	for (let i in qrcodes) {
		let qrcode = qrcodes[i];

		// fs.renameSync(
		// 	"./images/image_" + i + ".png",
		// 	"./images/" + qrcode.name + ".png"
		// );
		await db.QRCODE.findOneAndUpdate(qrcode._id, {
			$set: {
				url: "https://maneki.cc/v2/client/qr/" + qrcode.qrNo,
			},
		});
	}
})().then();
