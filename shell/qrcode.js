const db = require("../server/db");

BASE_NUM = 3000;

const getQrNum = num => {
	const ran = Math.floor(Math.random() * 10);
	return (BASE_NUM + num * 1 + "" + ran) * 1;
};
const updateTime = new Date();
(async function() {
	for (var i = 0; i < 1000; i++) {
		console.log(i)
		const qr_no_seq = await db.SYSTEM.findOneAndUpdate(
			{ name: "qr_no" },
			{ $inc: { no: 1 } },
			{ upsert: true }
		);

		qrNo = getQrNum(qr_no_seq.no);
		console.log(qrNo);
		const qrcode = await db.QRCODE.findOneAndUpdate(
			{
				qrNo: qrNo
			},
			{ $set: { updateTime: updateTime } },
			{ upsert: true }
		);
	}
})();
