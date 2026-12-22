import dotenv from "dotenv";
dotenv.config();

const readRoamPilot = (env: Record<string, string | undefined>) => {
	const shopId = (env.MANEKI_ROAM_PILOT_SHOP_ID || "").trim().toLowerCase();
	const rawUrl = (env.MANEKI_ROAM_PILOT_URL || "").trim();
	if (!/^[0-9a-f]{24}$/.test(shopId) || !rawUrl) return null;

	try {
		const url = new URL(rawUrl);
		// Use a plain instance URL, never a credential or invitation URL.
		if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) return null;
		return {shopId, url: url.href};
	} catch {
		return null;
	}
};

export default {
	roamPilot: readRoamPilot(process.env),
	dbUrl: process.env.DB_URL,
	homeUrl: process.env.HOME_URL || "https://maneki.cc/",
	cdnUrl: process.env.CDN_URL,
	dev: process.env.NODE_ENV === "development",
	photoDir: process.env.PHOTO_DIR || "../../photo/",
};