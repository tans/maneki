const salt = 135791113; // 你可以改成任意数字作为“加密盐”

export function encrypt(num: number) {
  const mixed = num + salt; // 简单加盐混淆
  return mixed.toString(36); // 转成36进制字符串
}

export const decrypt = function (str: string) {
  const mixed = parseInt(str, 36); // 还原成10进制
  return mixed - salt; // 去掉加的盐
};
