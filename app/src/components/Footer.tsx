import { ArrowRight, ChevronRight } from "lucide-react";
import Logo from "./Logo";

export default function Features() {
  return (
    <div className="border-b bg-primary relative  border-blue-800">
      <div
        style={{
          backgroundImage: "url(" + import.meta.env.BASE_URL + "/noise.png)",
        }}
        className="pointer-events-none  absolute inset-0 bg-[size:180px] bg-repeat opacity-[0.035] dark:opacity-[0.015] [z-index:0]"
      ></div>
      <div className="container pt-8 pb-2  border-l border-r border-blue-500 mx-auto">
        <div className="px-4 mb-4 gap-4 justify-end flex items-center text-secondary text-xs"></div>
        <div className="px-4 gap-4 justify-end flex items-start text-white ">
          <div className="leading-7">
            <Logo variant="secondary" />
            <div className="flex items-center">
              <a href="." className="text-white cursor-pointer">
                菜单小店
              </a>
              <ChevronRight className="w-4" />
            </div>
            <div className="flex items-center">
              <a
                href={import.meta.env.BASE_URL + "/bot"}
                className="text-white cursor-pointer "
              >
                微信助手
              </a>
              <ChevronRight className="w-4" />
            </div>
          </div>
          <div className="flex-1"></div>
          <div className="text-right text-xs text-secondary ">
            <img
              src={
                import.meta.env.PUBLIC_QRCODE
                  ? import.meta.env.PUBLIC_QRCODE
                  : import.meta.env.BASE_URL + "/qrcode.jpeg"
              }
              alt="微信二维码"
              className="w-20 h-20 inline-block"
            />
            <div className="mb-4 mt-1">
              联系微信 {import.meta.env.PUBLIC_WECHAT}
            </div>
            <div>
              {import.meta.env.PUBLIC_BEIAN && (
                <div>
                  <a href="http://beian.miit.gov.cn/" target="_blank">
                    {import.meta.env.PUBLIC_BEIAN}
                  </a>
                </div>
              )}
            </div>
            <div>@2016-2025</div>
          </div>
        </div>
      </div>
    </div>
  );
}
