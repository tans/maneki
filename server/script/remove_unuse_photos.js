let monk=require('monk')
let db=monk('jtl:jtl2020620@db.maneki.cc:27018/jtl?authSource=admin')
let { unlink }=require('fs/promises')
let Photo=db.get('photo')
console.log('start')

async function main() {
    let photos=await Photo.find({ removed: { $ne: true } }, { sort: { _id: -1 } })
    for (let p of photos) {
        console.log(p.name);
        console.log(p.thumbnail);
        try {
            await unlink('/data/photo/'+p.name)
            await unlink('/data/photo/'+p.thumbnail)
            console.log('ok')
        } catch (e) {
            console.log(e.message)
        }
        await Photo.update({ _id: p._id }, {
            $set: {
                removed: true
            }
        })
    }
}
main().then(() => {
    console.log('end')
}).catch(console.error)
