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


async function onPaid(msg) {
  const sp = msg.successful_payment;
  const r = await fetch(process.env.API_URL + "/internal/stars/paid", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-internal-secret": process.env.INTERNAL_SECRET },
    body: JSON.stringify({
      payload: sp.invoice_payload,
      charge_id: sp.telegram_payment_charge_id,
      total_amount: sp.total_amount
    })
  });
  const data = await r.json();
  console.log("payment", sp.invoice_payload, data);
  await call("sendMessage", {
    chat_id: msg.chat.id,
    text: data.ok ? "✅ Balance topped up! Open Seven Gifts 🎰" : "⚠️ Payment received, balance will update shortly. Contact support if it does not.",
    reply_markup: startKeyboard()
  });
}


const TON_ADDRESS = "UQDVmzwV5wdLhLsiaWJG0ouq01z5LzthQyXrTTEbcTUJ4yNZ";
const seenTx = new Set();
async function checkTon() {
  try {
    const r = await fetch("https://toncenter.com/api/v2/getTransactions?address=" + TON_ADDRESS + "&limit=20");
    const data = await r.json();
    if (!data.ok) return;
    for (const tx of data.result) {
      const msg = tx.in_msg;
      if (!msg || !msg.value || msg.value === "0") continue;
      const memo = (msg.message || "").trim();
      if (!memo) continue;
      const txId = tx.transaction_id.lt + ":" + tx.transaction_id.hash;
      if (seenTx.has(txId)) continue;
      seenTx.add(txId);
      const res = await fetch(process.env.API_URL + "/internal/ton/paid", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-internal-secret": process.env.INTERNAL_SECRET },
        body: JSON.stringify({ memo, amount_nano: msg.value, tx_id: txId })
      });
      const out = await res.json();
      console.log("ton tx", txId, memo, msg.value, out);
    }
  } catch (e) { console.log("ton check error", e.message); }
}
setInterval(checkTon, 30000);
checkTon();

console.log("Seven Gifts bot started");
while (true) {
  try {
    const r = await fetch(`${API}/getUpdates?timeout=30&offset=${offset}`);
    const data = await r.json();
    for (const u of data.result ?? []) {
      offset = u.update_id + 1;
      
      if (u.pre_checkout_query) {
        await call("answerPreCheckoutQuery", { pre_checkout_query_id: u.pre_checkout_query.id, ok: true });
      } else if (u.message?.successful_payment) {
        await onPaid(u.message);
      } else if (u.message) {
        await handle(u.message);
      }
    }
  } catch (e) {
    console.error(e);
    await new Promise(r => setTimeout(r, 3000));
  }
}
