const { default: monk } = require("monk");

const numeral = require("numeral");
const DB1 = monk(
	"maneki:maneki_miaodan@db.maneki.cc:27018/maneki?authSource=admin"
);

var doAsync = async function () {
	let items = await DB1.get("z03_item").find({
		price: {'$type': 'string'}
	}, {limit:1});

	for (let item of items) {
		item = await DB1.get("z03_item").findOneAndUpdate(
			{ _id: item._id },
			{
				$set: { price: numeral(item.price).value() },
			}
		);
		console.log(item.name);
		console.log(item.price);
	}
};

doAsync().then(console.log);
