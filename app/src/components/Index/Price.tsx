import GirdBg from "../GridBg";

export default function Price() {
  return (
    <div className="border-b  border-secondary">
      <div className="container  border-l border-r border-secondary mx-auto">
        <div className="py-12  ">
          <h2 className="text-2xl font-bold text-center mb-4">
            选择适合你的版本
          </h2>
          <p className="text-center text-gray-500 mb-10">
            从免费开始，按需升级，功能灵活扩展
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-4xl mx-auto">
            {/* 免费版 */}
            <div className="border rounded-xl relative p-6 bg-white border-secondary shadow-sm">
              <GirdBg />
              <h3 className="text-xl font-semibold mb-2">免费版</h3>
              <p className="text-gray-500 mb-4">适合初创商家、个人试用</p>
              <ul className="space-y-2 text-sm text-gray-700">
                <li>✅ 免费开店，商品100个上线</li>
                <li>✅ 微信扫码下单</li>
                <li>✅ 小票打印支持</li>
                <li>✅ 开通接入微信支付</li>
              </ul>
              <div className="mt-6 text-xl font-bold text-primary">
                ￥0 / 永久
              </div>
            </div>

            {/* 专业版 */}
            <div className="border rounded-xl relative p-6 bg-white border-primary shadow-sm">
              <GirdBg />
              <h3 className="text-xl font-semibold mb-2">专业版</h3>
              <p className="text-gray-500 mb-4">
                适合需要自动化与管理能力的商家
              </p>
              <ul className="space-y-2 text-sm text-gray-700">
                <li>✅ 包含所有免费功能</li>
                <li>✅ 自定义品牌域名</li>
                <li>✅ AI 自动成交系统</li>
                <li>✅ 不限商品数量</li>
              </ul>

              <div className="mt-6 text-xl font-bold text-primary">
                ￥599 / 年
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
