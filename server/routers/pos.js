const Router = require("koa-router");
const _ = require("lodash");
const moment = require("moment");
const monk = require("monk");
const utils = require("../utils");


const router = new Router({prefix: '/pos'})

checkLogin = async (ctx, next) =>{
    if (ctx.session.shop) {
		ctx.state.shop = await ctx.db.SHOP.findOne(ctx.session.shop._id);
		// console.log(ctx.state.shop);
		if (ctx.state.shop) {
			return await next();
		}
	}
	return ctx.redirect("/mine/sign");
}

router.get('/', checkLogin, async ctx=>{
	
	let qrcodes = await ctx.db.QRCODE.find({shopid: ctx.state.shop._id}, {sort:{name:1}}) 
	await ctx.render('pos/pos', {qrcodes});
})

router.get('/uncharged', checkLogin, async (ctx)=>{
	let orders = await ctx.db.ORDER.find({shopid: ctx.state.shop._id, charged: {$ne:true}});
	ctx.success({orders})
})

router.post('/submit', checkLogin, async ctx=>{
	const form = ctx.request.body;
	console.log(form);
	for(id in form.selectedIds){ 
		if(form.selectedIds[id]){
			await ctx.db.ORDER.findOneAndUpdate({_id:monk.id(id) }, {$set:{charged: true}});
		}
	}
	await ctx.db.POS.insert(form);
	ctx.success("完了しました")
})
module.exports = router;
