export interface Account {
  uid: string;
  token: string;
  name: string;
  send: SendSetting;
  reply: ReplySetting;
  record: RecordSetting;
  activedAt: Date;
  replyedAt: Date;
  waitUntil: Date;
}

export interface SendSetting {
  switch: boolean;
  startTime: string;
  endTime: string;
  scoreLimit: number;
  content: string;
}

export interface ReplySetting {
  switch: boolean;
  sleepWait: number;
  replyWait: number;
  tail: string;
  prompt: string;
}

export interface RecordSetting {
  reply: number;
  daily: number;
  ai: number;
  deal: number;
}
