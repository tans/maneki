const db = require("../server/db");
const conf = require("../server/config");
const fs = require("fs");
const path = require("path");
const sharp = require("sharp");
(async function () {
	const photos = await db.PHOTO.find();
	const photoDir = conf.photoDir;
	for (photo of photos) {
		const filepath = path.resolve(photoDir, photo.name);
		const thumbnailpath = path.resolve(photoDir, photo.photoThumbnailName);
		const imgSharp = sharp(filepath);

		console.log("resize thumbnail");

		await imgSharp
			.resize({
				width: 120,
			})
			.toFile(thumbnailpath);
		if (photo.meta.width > 720) {
			console.log("resize img");
			await imgSharp
				.resize({
					width: 720,
				})
				.toFile(filepath);
		}
	}
})();
