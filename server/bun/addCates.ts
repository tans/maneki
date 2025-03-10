import { MongoClient } from 'mongodb';
import config from '../config';

console.log(config.dbUrl);

async function main() {
    const client = new MongoClient("mongodb://" + config.dbUrl);
    await client.connect();
    const db = client.db("nihon");


    let items = await db.collection("z03_item").find({}).toArray();
    console.log(items.length);
    let count = 0;
    for (let item of items) {
        console.log(count++);
        let cateids = item.cateids;
        if (!cateids) {
            cateids = [];
        }
        if (cateids.length == 0) {
            cateids.push(item.cateid);
        }
        await db.collection("z03_item").updateOne({ _id: item._id }, { $set: { cateids } });
    }

    await client.close();
}

main().then(() => {
    console.log('done');
}).catch((err) => {
    console.error(err);
});