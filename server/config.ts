import dotenv from "dotenv";
dotenv.config();
const {readAssistantConfig} = require("./merchant-assistant.cjs");

export default {
	assistantEnabled: Boolean(readAssistantConfig(process.env)),
	dbUrl: process.env.DB_URL,
	homeUrl: process.env.HOME_URL || "https://maneki.cc/",
	cdnUrl: process.env.CDN_URL,
	dev: process.env.NODE_ENV === "development",
	photoDir: process.env.PHOTO_DIR || "../../photo/",
};