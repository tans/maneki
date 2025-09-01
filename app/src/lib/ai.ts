import OpenAI from "openai";

const openai = new OpenAI({
  baseURL: "https://api.deepseek.com",
  apiKey: process.env.DEEPSEEK_API_KEY,
});

export async function chat(messages: any[]): Promise<string> {
  const completion = await openai.chat.completions.create({
    messages: messages,
    temperature: 1.3,
    model: "deepseek-chat",
    stream: false,
  });

  return completion.choices[0].message.content as string;
}
