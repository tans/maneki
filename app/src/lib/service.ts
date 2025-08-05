import { cache } from "react";
import prisma from "./prisma";
import type { BotAccount } from "@/generated/prisma/client";
import type { TextMessage } from "@/handler/type";
import type { BotAccountCreateInput } from "@/generated/prisma/models";

let cached = {} as any;

export async function getAccount(token: string) {
  if (cached[token]) {
    return cached[token];
  }
  let account = await prisma.botAccount.findUnique({
    where: {
      token,
    },
  });
  cached[token] = account;
  return account;
}

export async function initAccount(
  token: string,
  data: { name: string; uid: string },
) {
  let body = {} as BotAccount;
  body.uid = data.uid;
  body.name = data.name;
  body.activedAt = new Date();
  body.token = token;
  body.send = {
    switch: false,
    startTime: "08:00",
    endTime: "22:00",
    scoreLimit: 0,
    content: "",
  };
  body.reply = {
    switch: false,
    sleepWait: 60,
    replyWait: 30,
    prompt: "",
    tail: "",
  };
  body.record = {
    reply: 1,
    daily: 10,
    ai: 100,
    deal: 200,
  };
  let account = await prisma.botAccount.create({
    data: body as BotAccountCreateInput,
  });

  await prisma.botSend.create({
    data: {
      sender: account.uid,
      receiver: account.uid,
      sentAt: new Date(),
      sent: false,
      tag: "测试",
      type: "11030",
    },
  });
  return account;
}
export async function updateAccount(token: string, account: any) {
  let origin = await getAccount(token);

  let updated = Object.assign(origin, account);
  await prisma.botAccount.update({
    where: {
      token: token,
    },
    data: account,
  });

  cached[token] = updated;
  return updated;
}

export async function clearCache() {
  cached = {};
}

export async function sendMe(token: string, content: string) {
  let account = await getAccount(token);
  await prisma.botSend.create({
    data: {
      sender: account.uid,
      receiver: account.uid,
      sentAt: new Date(),
      content,
      sent: false,
      tag: "测试",
      type: "11036",
    },
  });

  await prisma.botSend.create({
    data: {
      sender: account.uid,
      receiver: "filehelper",
      sentAt: new Date(),
      content,
      sent: false,
      tag: "测试",
      type: "11036",
    },
  });
}

export async function send(
  buid: string,
  uid: string,
  content: string,
  tag: string,
) {
  await prisma.botSend.create({
    data: {
      sender: buid,
      receiver: uid,
      sentAt: new Date(),
      content,
      sent: false,
      tag: tag,
      type: "11036",
    },
  });
}

export async function chat(token: string, content: string) {}

export async function resetSend(token: string) {
  let account = await getAccount(token);
  if (!account) {
    return null;
  }
  let result = await prisma.botFriend.updateMany({
    where: {
      buid: account.uid,
    },
    data: {
      sent: false,
    },
  });
  console.log("reset");
  console.log(result);
}
export async function getFriend(token: string, uid: string) {
  let account = await getAccount(token);
  if (!account) {
    return null;
  }
  let friend = await prisma.botFriend.findUnique({
    where: {
      buid_uid: {
        buid: account.uid,
        uid,
      },
    },
  });

  if (!friend) {
    friend = await prisma.botFriend.create({
      data: {
        buid: account.uid,
        uid,
      },
    });
  }
  return friend;
}

export async function saveMessage(
  token: string,
  from: string,
  to: string,
  content: string,
) {
  let account = await getAccount(token);
  let message = await prisma.botMessage.create({
    data: {
      buid: account.uid,
      sender: from,
      receiver: to,
      content,
    },
  });
}

export async function updateReplyWait(token: string, message: TextMessage) {
  let account = await getAccount(token);
  if (!account) {
    return;
  }

  if (message.data.from_wxid == account.uid) {
    let lastSend = await prisma.botSend.findFirst({
      where: {
        sender: account.uid,
        sent: true,
        receiver: message.data.to_wxid,
      },
    });
    // 忽略系统发送消息
    if (lastSend?.content == message.data.msg) {
      return;
    }

    if (account.send.content == message.data.msg) {
      return;
    }
    await updateAccount(token, {
      replyedAt: new Date(),
      waitUntil: new Date(Date.now() + account.reply.sleepWait * 1000),
    });

    await prisma.botFriend.upsert({
      where: {
        buid_uid: {
          buid: account.uid,
          uid: message.data.to_wxid,
        },
      },
      update: {
        waiting: false,
        waitingUtil: new Date(Date.now() + account.reply.replyWait * 1000),
      },
      create: {
        buid: account.uid,
        waiting: false,
        waitingUtil: new Date(Date.now() + account.reply.replyWait * 1000),
        uid: message.data.to_wxid,
      },
    });
  } else {
    await prisma.botFriend.upsert({
      where: {
        buid_uid: {
          buid: account.uid,
          uid: message.data.from_wxid,
        },
      },
      update: {
        waiting: true,
        waitingUtil: new Date(Date.now() + account.reply.replyWait * 1000),
      },
      create: {
        buid: account.uid,
        uid: message.data.from_wxid,
        waiting: true,
        waitingUtil: new Date(Date.now() + account.reply.replyWait * 1000),
      },
    });
  }
}

export async function recordScore(
  token: string,
  uid: string,
  score: number,
  desc: string,
) {
  let account = await getAccount(token);
  if (!account) {
    return null;
  }
  let friend = await getFriend(account.token, uid);
  if (!friend) {
    return null;
  }
  await prisma.botFriend.update({
    where: {
      id: friend.id,
    },
    data: {
      score: {
        increment: score,
      },
    },
  });
  await prisma.botFriendRecord.create({
    data: {
      buid: friend.buid,
      uid: friend.uid,
      score,
      desc,
    },
  });
}
