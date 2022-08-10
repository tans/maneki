"use strict";
const nodemailer = require("nodemailer");

let mails = ['cupitrh@gmail.com']
let fs = require('fs');

async function main() {
  // Generate test SMTP service account from ethereal.email
  // Only needed if you don't have a real mail account for testing
  // let testAccount = await nodemailer.createTestAccount();

  // create reusable transporter object using the default SMTP transport


  let plain = fs.readFileSync('../../sales/mail1_plain.txt').toString();
  let html = fs.readFileSync('../../sales/mail1_inline.html').toString();
  let transporter = nodemailer.createTransport({
    host: "smtp.zoho.com",
    port: 465,
    secure: true, // true for 465, false for other ports
    auth: {
      user: 'support@maneki.cc', // generated ethereal user
      pass: 'Aa321321$', // generated ethereal password
    },
  });

  

  for(let mail of mails){
  	// send mail with defined transport object
	  let info = await transporter.sendMail({
	    from: '"maneki" <support@maneki.cc>', // sender address
	    to: mail, // list of receivers
	    subject: "MANEKIシステムアップデート", // Subject line
	    text: plain, // plain text body
	    html: html, // html body
	  });	
	  console.log("Message sent: %s", info.messageId);
	  // console.log("Preview URL: %s", nodemailer.getTestMessageUrl(info));
  }
}

main().catch(console.error);


