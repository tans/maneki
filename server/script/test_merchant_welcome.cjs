const test = require("node:test");
const assert = require("node:assert/strict");
const {buildSignupWelcome,sendSignupWelcome}=require("../merchant-welcome.cjs");

test("new merchant welcome has three steps and official guide links",()=>{
  const mail=buildSignupWelcome("shop@example.com","https://maneki.cc/");
  assert.equal(mail.to,"shop@example.com");
  for(const fragment of ["1. 短縮ID","2. 商品カタログ","3. テスト注文","https://maneki.cc/features/short-id.html","https://maneki.cc/features/store-setup.html","作成後は変更できません"]) assert.ok(mail.text.includes(fragment));
  assert.equal(mail.bcc,undefined);
  assert.equal(mail.cc,undefined);
});
test("welcome never interprets multiple recipient addresses",async()=>{
  let calls=0;
  for(const address of ["x@example.com,y@example.com","x@example.com;y@example.com","x@example.com\r\nBcc:y@example.com","name <x@example.com>",""]){
    assert.equal(await sendSignupWelcome(address,"https://maneki.cc/",async()=>{calls++;return {id:"mock"};}),false);
  }
  assert.equal(calls,0);
});
test("one approved signup address, fake mail transport, and mail failure",async()=>{
  const sent=[];
  assert.equal(await sendSignupWelcome("shop@example.com","https://maneki.cc/",async m=>{sent.push(m);return {id:"mock"};}),true);
  assert.equal(sent.length,1);
  assert.equal(await sendSignupWelcome("shop@example.com","https://maneki.cc/",async()=>null),false);
  assert.equal(await sendSignupWelcome("shop@example.com","https://maneki.cc/",async()=>{throw Error("fake failure")}),false);
});