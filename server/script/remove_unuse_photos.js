let monk=require('monk')
let db=monk('jtl:jtl2020620@db.maneki.cc:27018/jtl?authSource=admin')
let { unlink }=require('fs/promises')
let photo=db.get('photo')
console.log('start')

async function main() {
    let photos=await photo.find({ removed: { $ne: true } }, { limit: 10000, sort: {_id:-1} })
    for (let p of photos) {
	    console.log(photo.name);
	    console.log(photo.thumbnail);
	    try {
    	        /* code */
	    
        await unlink('/data/photo/'+photo.name)
        await unlink('/data/photo/'+photo.thumbnail)
       
        
	    } catch (e) {
	        console.log(e)
	    }
	    
	    await photo.update({ _id: photo._id }, {
            $set: {
                removed: true
            }
        })
        
	    
	    
    }
}
main().then(() => {
    console.log('end')
})
