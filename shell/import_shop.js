const { default: monk } = require("monk");

const DB1 = monk(
	"maneki:maneki_miaodan@db.maneki.cc:27018/maneki?authSource=admin"
);
// const DB2 = monk(
// 	"jst02:jst0220200822@db.maneki.cc:27018/jst02?authSource=jst02"
// );

var doAsync = async function () {
	let items = await DB1.get("item").find({
		shopid: monk.id("5ee48a24d78780306e81692d"),
	});
	for (item of items) {
		item.shopid = monk.id("60a7aadea715f311f0103338");
		await DB1.get("z03_item").insert(item);
		console.log(item);
	}
	// await DB1.get("cate")
};

doAsync().then(console.log);
