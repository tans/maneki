const { default: monk } = require("monk");

const DB1 = monk(
	"maneki:maneki_miaodan@db.maneki.cc:27018/maneki?authSource=admin"
);

var doAsync = async function () {
	let items = await DB1.get("z03_item").find({
		shopid: monk.id("60b1e2615c64cd20dc682cae"),
		skus: { $exists: true },
	});

	for (let item of items) {
		console.log(item.name);
		let batchs = [];
		for (let sku of item.skus) {
			batchs.push({
				name: sku.sku,
				number: 1,
				price: sku.price,
			});
		}
		await DB1.get("z03_item").findOneAndUpdate(
			{ _id: item._id },
			{
				$set: { batchs },
			}
		);
	}
};

doAsync().then(console.log);
