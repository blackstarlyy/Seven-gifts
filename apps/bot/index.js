const TOKEN = process.env.BOT_TOKEN;
const API = `https://api.telegram.org/bot${TOKEN}`;
let offset = 0;

async function call(method, body) {
  const r = await fetch(`${API}/${method}`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  return r.json();
}

function startKeyboard(ref) {
  const url = "https://app.itez.uz" + (ref ? `?startapp=${ref}` : "");
  return { inline_keyboard: [
    [{ text: "🎰 Play Seven Gifts", web_app: { url } }],
    [{ text: "📢 Channel", url: "https://t.me/SevenGiftz" },
     { text: "🆘 Support", url: "https://t.me/SevenGifts_Support" }]
  ]};
}

async function handle(msg) {
  const text = msg.text ?? "";
  const chatId = msg.chat.id;
  const name = msg.from?.first_name ?? "friend";
  if (text.startsWith("/start")) {
    const ref = text.split(" ")[1];
    await call("sendMessage", {
      chat_id: chatId,
      text: `🌋 Welcome to Seven Gifts, ${name}!\n\nOpen boxes, spin, upgrade and withdraw real Telegram gifts.\n\nTap Play to start 👇`,
      reply_markup: startKeyboard(ref)
    });
  } else {
    await call("sendMessage", {
      chat_id: chatId,
      text: "Tap Play to open Seven Gifts 🎰",
      reply_markup: startKeyboard()
    });
  }
}

console.log("Seven Gifts bot started");
while (true) {
  try {
    const r = await fetch(`${API}/getUpdates?timeout=30&offset=${offset}`);
    const data = await r.json();
    for (const u of data.result ?? []) {
      offset = u.update_id + 1;
      if (u.message) await handle(u.message);
    }
  } catch (e) {
    console.error(e);
    await new Promise(r => setTimeout(r, 3000));
  }
}
