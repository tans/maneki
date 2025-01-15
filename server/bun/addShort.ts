import { MongoClient } from 'mongodb';

const client = new MongoClient("mongodb://maneki:maneki_miaodan@db.maneki.cc:27018/maneki?authSource=admin");
await client.connect();
const db = client.db("maneki");

let shops = await db.collection("z03_shop").find({ short: { $exists: false } }).toArray();
let count = 0;

let nextShort = async () => {
    count++;
    let exists = await db.collection("z03_shop").findOne({ short: count.toString() });
    if (exists) {
        return nextShort();
    }
    return count.toString();
}
console.log(shops.length);
for (let shop of shops) {

    let short = await nextShort()
    await db.collection("z03_shop").updateOne(
        { _id: shop._id },
        { $set: { short } }
    );
}

