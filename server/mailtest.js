"use strict";
const utils = require("./utils");

// async..await is not allowed in global scope, must use a wrapper
async function main() {
  const info = await utils.sendMail({
    from: '"maneki" <support@maneki.cc>', // sender address
    to: "369600584@qq.com", // list of receivers
    subject: "Hello ✔", // Subject line
    text: "Hello world?", // plain text body
    html: "<b>Hello world?</b>", // html body
  });
  if (!info) {
    throw new Error("Resend send failed");
  }

  console.log("Message sent by Resend:", info);
}

main().catch(console.error);
