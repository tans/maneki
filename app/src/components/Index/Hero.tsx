import { cn } from "@/lib/utils";
import { InteractiveGridPattern } from "@/components/magicui/interactive-grid-pattern";

import { Button } from "../ui/button";
import {
  Bot,
  Bubbles,
  Clock,
  Contact,
  Contact2,
  MessageCircle,
  Store,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";

export default function Hero() {
  return (
    <div className="border-b  border-secondary">
      <div className="container  border-l border-r border-secondary mx-auto">
        <div className="relative flex h-[500px] w-full flex-col items-center justify-center overflow-hidden rounded-lg  ">
          <InteractiveGridPattern
            className={cn(
              "[mask-image:radial-gradient(600px_circle_at_bottom,white,transparent)]",
            )}
            width={20}
            height={20}
            squares={[80, 80]}
            squaresClassName="hover:fill-blue-500 text-blue-500 fill-blue-500/50 stroke-blue-500/50 opacity-[.15]"
          />
          <div className="z-10">
            <div className="text-center text-primary m-8 text-6xl font-black">
              {import.meta.env.PUBLIC_HERO_H1 || import.meta.env.PUBLIC_TITLE}
            </div>
            <div className="text-center m-4 text-lg font-black">
              产品目录菜单 + 智能销售助手
            </div>
            <div className="flex justify-center gap-4">
              <a href="/mine/sign">
                <Button size={"lg"} className="cursor-pointer">
                  <Store></Store>
                  免费创建
                </Button>
              </a>
              <Popover>
                <PopoverTrigger asChild>
                  <Button size={"lg"} variant="outline">
                    <MessageCircle className="inline w-5 mx-1 text-primary" />
                    联系了解
                  </Button>
                </PopoverTrigger>
                <PopoverContent>
                  您好，欢迎添加微信联系。客服微信：
                  {import.meta.env.PUBLIC_WECHAT}
                </PopoverContent>
              </Popover>
            </div>
            <div className="text-md mt-8 text-gray-600 text-center">
              <br />
              <br />
              适用于各行各业，无需审核。独立经营，免费使用。
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
