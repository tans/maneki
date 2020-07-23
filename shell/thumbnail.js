const db = require("../server/db");
const conf = require("../server/config");
const fs = require("fs");
const path = require("path");
const sharp = require("sharp");
(async function () {
	const photos = await db.PHOTO.find({}, { sort: { _id: -1 } });
	const photoDir = conf.photoDir;
	for (i in photos) {
		try {
			const photo = photos[i];
			const filepath = path.resolve(photoDir, photo.name);
			const filepath720 = path.resolve(photoDir, "720" + photo.name);
			const thumbnailpath = path.resolve(photoDir, photo.thumbnail);
			const imgSharp = sharp(filepath);

			console.log("resize thumbnail" + i);
			const metadata = await sharp(thumbnailpath).metadata();
			if (metadata.width != 720) {
				await imgSharp
					.resize({
						width: 120,
					})
					.toFile(thumbnailpath);
				await imgSharp
					.resize({
						width: 720,
					})
					.toFile(filepath720);
			}
		} catch (e) {}
	}
})();
