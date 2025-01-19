let monk=require('monk')
let db=monk('jtl:jtl2020620@db.maneki.cc:27018/jtl?authSource=admin')
let { unlink }=require('fs/promises')
let photo=db.get('photo')
console.log('start')

async function main() {
    let photos=await photo.find({ removed: { $ne: true } }, { limit: 1000 })
    for (let photo of photos) {
        await unlink('/data/photo/'+photo.name)
        await unlink('/data/photo/'+photo.thumbnail)
        await photo.findOneAndUpdate({ _id: photo._id }, {
            $set: {
                removed: true
            }
        })
    }
}
main().then(() => {
    console.log('end')
})
