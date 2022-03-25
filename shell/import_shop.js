const { default: monk } = require("monk");

const DB1 = monk(
	"maneki:maneki_miaodan@db.maneki.cc:27018/maneki?authSource=admin"
);
// const DB2 = monk(
// 	"maneki:maneki_miaodan@db.maneki.cc:27018/jst03?authSource=admin"
// );

var doAsync = async function () {
	// let items = await DB1.get("item").find({
	// 	shopid: monk.id("5db246dee54b45349e6386ae"),
	// });
	// for (item of items) {
	// 	item.shopid = monk.id("60b1e2615c64cd20dc682cae");
	// 	try {
	// 		await DB1.get("z03_item").insert(item);
	// 	} catch (error) {}
	// 	// console.log(item);
	// 	console.log(item.name);
	// }
	// let cates = await DB1.get("cate").find({
	// 	shopid: monk.id("5db246dee54b45349e6386ae"),
	// });
	// for (cate of cates) {
	// 	cate.shopid = monk.id("60b1e2615c64cd20dc682cae");
	// 	try {
	// 		await DB1.get("z03_cate").insert(cate);
	// 	} catch (error) {}
	// 	console.log(cate);
	// }

	let qrcodes = await DB1.get("qrcode").find({
		shopid: monk.id("5db246dee54b45349e6386ae"),
	});

	for (qrcode of qrcodes) {
		await DB1.get("qrcode").findOneAndUpdate(
			{ _id: qrcode._id },
			{
				$set: {
					shopid: monk.id("60b1e2615c64cd20dc682cae"),
					url: `https://maneki.cc/v2/client/shop/60b1e2615c64cd20dc682cae?qrNo=${qrcode.qrNo}`,
				},
			}
		);

		console.log(qrcode);
	}
};

doAsync().then(console.log);
