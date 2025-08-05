import GridBg from "../GridBg";
import "@/styles/ruled-grid.css";
import {
  Rocket,
  Store,
  Bell,
  Printer,
  Wallet,
  HandCoins,
  Bot,
  Briefcase,
} from "lucide-react";

export default function Features() {
  return (
    <div className="border-b  border-secondary">
      <div className="container  border-l border-r border-secondary mx-auto relative">
        <GridBg />
        <div className="p-8 lg:p-12">
          <div className="ruled-grid text-sm">
            <div>
              <Rocket className="inline w-4 h-4 mr-2 text-primary" />
              无需审批，10 分钟快速上线
            </div>
            <div>
              <Store className="inline w-4 h-4 mr-2 text-primary" />
              永久免费，操作简单易上手
            </div>
            <div>
              <Bell className="inline w-4 h-4 mr-2 text-primary" />
              微信通知，实时接单不漏单
            </div>
            <div>
              <Printer className="inline w-4 h-4 mr-2 text-primary" />
              支持小票打印，适配各种场景
            </div>
            <div>
              <Wallet className="inline w-4 h-4 mr-2 text-primary" />
              支持微信、支付宝及加密货币收款
            </div>
            <div>
              <HandCoins className="inline w-4 h-4 mr-2 text-primary" />
              支持免支付下单，现金结账也方便
            </div>
            <div>
              <Bot className="inline w-4 h-4 mr-2 text-primary" />
              机器人客服接待，自动成交更高效
            </div>
            <div>
              <Briefcase className="inline w-4 h-4 mr-2 text-primary" />
              不限行业，个人也能轻松开店
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
