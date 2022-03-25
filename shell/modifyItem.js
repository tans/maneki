const { default: monk } = require("monk");

const DB1 = monk(
	"maneki:maneki_miaodan@db.maneki.cc:27018/maneki?authSource=admin"
);

var doAsync = async function () {
	let items = await DB1.get("z03_item").find({
		shopid: monk.id("60b1e2615c64cd20dc682cae"),
		skus: { $exists: true },
		price: 0,
	});

	for (let item of items) {
		await DB1.get("z03_item").findOneAndUpdate(
			{ _id: item._id },
			{
				$set: { price: parseFloat(item.skus[0].price) },
			}
		);
		console.log(item.name);
	}
};

doAsync().then(console.log);
