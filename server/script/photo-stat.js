let fs=require('fs')

let stat={}

fs.readdir('/data/photo', (err, files) => {
    for (let file of files) {
        let [shopid, _]=file.split('-')
        if (!stat[shopid]) {
            stat[shopid]=0
        }
        stat[shopid]++
    }

    fs.writeFileSync('stat.json', JSON.stringify(stat))
})

