var db = require('../db');

var du = async function(order){

    const order = await db.ORDER.find({status: {$ne: -1}});
    for(order of orders){
        for(item of order.items){
            await db.ITEM.findOneAndUpdate(item._id, {$set:{status:0}})
        }
    }
    
}

du().then(console.log)