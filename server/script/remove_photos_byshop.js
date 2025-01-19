let fs=require('fs')
let _shopid=process.argv[2];

let totol=0
fs.readdir('/data/photo', (err, files) => {
    for (let file of files) {
        let [shopid, _]=file.split('-')
        if (shopid==_shopid) {
            console.log(file)
            // fs.unlinkSync('/data/photo/'+file)
            totol++
        }
    }
    console.log(totol)
})
