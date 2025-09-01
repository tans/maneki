import nodemailer from "nodemailer";
import type {SendMailOptions} from "nodemailer";

// 发送邮件的函数
export async function sendMail(
	options: SendMailOptions,
): Promise<string | undefined> {
	if (!options.to) {
		console.warn("Missing 'to' address in email options.");
		return;
	}

	try {
		const transporter = nodemailer.createTransport({
			host: "smtp.zoho.com",
			port: 465,
			secure: true,
			auth: {
				user: "support@maneki.cc",
				pass: "m59P9MB92fZW",
			},
		});

		const info = await transporter.sendMail(options);
		// 返回用于测试链接的 URL（可选）
		return nodemailer.getTestMessageUrl(info) || undefined;
	} catch (error) {
		console.error("Error sending email:", error);
	}
}
