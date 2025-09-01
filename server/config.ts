import dotenv from "dotenv";
dotenv.config();

export default {
	dbUrl: process.env.DB_URL,
	language: "ja",
	homeUrl: process.env.HOME_URL || "https://maneki.cc/",
	cdnUrl: process.env.CDN_URL,
	dev: process.env.NODE_ENV === "development",
	photoDir: process.env.PHOTO_DIR || "../../photo/",
};
