const { default: monk } = require("monk");

const DB1 = monk(
	"maneki:maneki_miaodan@db.maneki.cc:27018/maneki?authSource=admin"
);
// const DB2 = monk(
// 	"maneki:maneki_miaodan@db.maneki.cc:27018/jst03?authSource=admin"
// );

var doAsync = async function () {
	let items = await DB1.get("item").find({
		shopid: monk.id("5db246dee54b45349e6386ae"),
	});

	// for (item of items) {
	// 	// item.shopid = monk.id("60a7aadea715f311f0103338");
	// 	await DB1.get("z03_item").remove({ _id: item._id });
	// 	console.log(item);
	// }

	for (item of items) {
		item.shopid = monk.id("60b1e2615c64cd20dc682cae");
		try {
			await DB1.get("z03_item").insert(item);
		} catch (error) {}
		// console.log(item);
		console.log(item.name);
	}
	let cates = await DB1.get("cate").find({
		shopid: monk.id("5db246dee54b45349e6386ae"),
	});
	for (cate of cates) {
		cate.shopid = monk.id("60b1e2615c64cd20dc682cae");
		try {
			await DB1.get("z03_cate").insert(cate);
		} catch (error) {}
		console.log(cate);
	}
};

doAsync().then(console.log);
