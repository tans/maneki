// New merchant welcome email. Pure builder so tests never send real mail.
const singleEmail = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$/;
function buildSignupWelcome(email, homeUrl) {
  if (typeof email !== "string" || !singleEmail.test(email)) return null;
  const base = new URL(homeUrl);
  const url = (path) => new URL(path, base).href;
  const guide = url("/features/short-id.html");
  const setup = url("/features/store-setup.html");
  const settings = url("/mine/settings");
  const items = url("/mine/items");
  return {
    to: email,
    subject: "【MANEKI】ご登録ありがとうございます｜開店までの3ステップ",
    text: [
      "MANEKIにご登録いただき、ありがとうございます。",
      "",
      "開店に向けて、まず以下の3つをご確認ください。",
      "",
      "1. 短縮IDを設定する",
      "店舗名に合わせた、覚えやすい店舗URLを作成できます。設定の「短縮ID」から作成してください。作成後は変更できません。",
      "設定方法: " + guide,
      "管理画面: " + settings,
      "",
      "2. 商品カタログを作る",
      "商品管理でカテゴリ・商品名・価格などを登録してください。",
      items,
      "",
      "3. テスト注文で確認する",
      "テスト用の取引先で注文の流れを確認し、商品や数量、金額、受注画面を確認してください。注文確定は実際の受注・印刷等につながる場合があります。",
      "開店ガイド: " + setup,
      "",
      "MANEKI.cc",
      base.href
    ].join("\n")
  };
}
async function sendSignupWelcome(email, homeUrl, sendMail) {
  const message = buildSignupWelcome(email, homeUrl);
  if (!message) return false;
  try { return Boolean(await sendMail(message)); }
  catch (_) { return false; }
}
module.exports = { buildSignupWelcome, sendSignupWelcome };
