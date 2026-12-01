// GOLDEN CARS RENT — JSON API. Qo'shimcha paket kerak emas (Node 18+).
// Ishga tushirish: node server/server.js
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

// ---------- .env ----------
const envFile = path.join(__dirname, ".env");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}
const { ADMIN_PHONE, ADMIN_PASSWORD, TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_ADMIN_CODE } = process.env;
const PORT = process.env.PORT || 4000;
if (!ADMIN_PHONE || !ADMIN_PASSWORD) throw new Error("server/.env da ADMIN_PHONE va ADMIN_PASSWORD kerak");

// ---------- ma'lumotlar bazasi ----------
const DB_FILE = path.join(__dirname, "db.json");
const db = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
function save() {
  fs.writeFileSync(DB_FILE + ".tmp", JSON.stringify(db, null, 2));
  fs.renameSync(DB_FILE + ".tmp", DB_FILE);
}
const newId = () => crypto.randomBytes(8).toString("hex");
const now = () => new Date().toISOString();
const today = () => new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10); // Toshkent vaqti

// ---------- parol (hech qachon ochiq saqlanmaydi) ----------
function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  return salt + ":" + crypto.scryptSync(password, salt, 32).toString("hex");
}
function same(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
const checkPassword = (password, stored) => same(hashPassword(password, stored.split(":")[0]), stored);
const publicUser = ({ passwordHash, ...u }) => u;

// ---------- sessiya va urinishlar cheklovi ----------
const sessions = new Map();
const attempts = new Map();
const WEEK = 7 * 864e5;
function createSession(userId) {
  const token = crypto.randomBytes(32).toString("hex");
  sessions.set(token, { userId, expires: Date.now() + WEEK });
  return token;
}
function dropSessions(userId) {
  for (const [t, s] of sessions) if (s.userId === userId) sessions.delete(t);
}
// bosh admin (.env dagi raqam). Paroli saytdan o'zgartirilsa, hash db.ownerPasswordHash da saqlanadi
const adminUser = { id: "admin", name: "Bosh admin", phone: ADMIN_PHONE, role: "admin", owner: true, status: "approved" };
const ADMIN_MIN = 6; // admin paroli uchun eng kam uzunlik

class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new ApiError(status, message); };
const cleanPhone = (v) => "+" + String(v || "").replace(/\D/g, "");
const text = (v, max = 100) => String(v ?? "").trim().slice(0, max);

// ---------- Telegram ----------
let botUsername = "";
async function tg(method, body) {
  if (!TOKEN) return null;
  try {
    const r = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {}),
      signal: AbortSignal.timeout(40000),
    });
    return await r.json();
  } catch (e) {
    // haqiqiy sababni ko'rsatamiz (token chiqmasligi uchun faqat xato kodi)
    return { ok: false, description: "Telegramga ulanib bo'lmadi (" + (e.cause?.code || e.name) + ")" };
  }
}
function notify(type, message) {
  db.notifications.unshift({ id: newId(), type, message, read: false, createdAt: now() });
  db.notifications = db.notifications.slice(0, 200);
  if (db.settings.adminChatId) tg("sendMessage", { chat_id: db.settings.adminChatId, text: message });
}
function bookingText(b) {
  const user = db.users.find((u) => u.id === b.userId);
  return [
    `🚘 ${b.carName}`,
    `👤 ${user ? user.name + " " + user.phone : ""}`,
    `📅 ${b.startDate} → ${b.endDate} (${b.days} kun)`,
    b.delivery ? `🚚 Yetkazib berish: ${b.address}` : "🏁 O'zi olib ketadi",
    `💰 $${b.totalUsd} = ${b.totalUzs.toLocaleString("ru-RU")} so'm`,
  ].join("\n");
}
// ---------- bot tugmalari (har bir ichki ro'yxat = bitta qator) ----------
const BTN = { admin: "Admin 📬💬", cars: "Mashinalar 🚘", address: "Manzil 📍", help: "Bron qilish tartibi 📚" };
const keyboard = {
  keyboard: [
    [{ text: BTN.admin }],
    [{ text: BTN.cars }, { text: BTN.address }],
    [{ text: BTN.help }],
  ],
  resize_keyboard: true, // tugmalar ixcham ko'rinadi
  is_persistent: true,
};
const waitingForAdmin = new Set(); // adminga xabar yozayotganlar
const supportChats = new Map(); // admindagi xabar id -> mijoz chat id

// olib ketish joyi xaritasi (admin botga joylashuv yuborib o'rnatadi)
const sendPickupMap = (chat) => db.settings.pickupLocation && tg("sendLocation", { chat_id: chat, ...db.settings.pickupLocation });

async function handleLocation(msg) {
  if (msg.chat.id !== db.settings.adminChatId) return; // faqat admin chati o'rnata oladi
  const { latitude, longitude } = msg.location;
  const say = (t) => tg("sendMessage", { chat_id: msg.chat.id, text: t, reply_markup: keyboard });
  // admin mijoz xabariga Reply qilib joylashuv yuborsa, u faqat o'sha mijozga boradi
  const customer = supportChats.get(msg.reply_to_message?.message_id);
  if (customer) {
    const sent = await tg("sendLocation", { chat_id: customer, latitude, longitude });
    return say(sent?.ok ? "✅ Joylashuv mijozga yuborildi" : "⚠️ Joylashuv yuborilmadi");
  }
  db.settings.pickupLocation = { latitude, longitude };
  save();
  return say("✅ Olib ketish joylashuvi saqlandi. Endi \"Manzil 📍\" tugmasida shu xarita chiqadi.");
}

async function handleMessage(msg) {
  if (msg?.chat.type !== "private") return;
  if (msg.location) return handleLocation(msg);
  if (!msg.text) return;
  const [cmd, arg] = msg.text.trim().split(/\s+/);
  const chat = msg.chat.id;
  const reply = (t) => tg("sendMessage", { chat_id: chat, text: t, reply_markup: keyboard });
  const button = Object.values(BTN).includes(msg.text);
  if (button || msg.text.startsWith("/")) waitingForAdmin.delete(chat);

  // admin mijoz xabariga "Reply" qilsa, javob mijozga boradi
  const customer = chat === db.settings.adminChatId && supportChats.get(msg.reply_to_message?.message_id);
  if (customer && !button && !msg.text.startsWith("/")) {
    const sent = await tg("sendMessage", { chat_id: customer, text: "👑 Admin javobi:\n" + msg.text });
    return reply(sent?.ok ? "✅ Javob yuborildi" : "⚠️ Javob yuborilmadi");
  }

  if (msg.text === BTN.admin) {
    if (!db.settings.adminChatId) return reply("Admin hozircha ulanmagan.");
    waitingForAdmin.add(chat);
    return reply("✍️ Adminga xabaringizni yozing:");
  }
  if (msg.text === BTN.cars) {
    const list = db.cars.filter((c) => c.available).sort((a, b) => a.priceUsd - b.priceUsd)
      .map((c) => `🚘 ${c.name}: $${c.priceUsd} (${Math.round(c.priceUsd * db.settings.usdRate).toLocaleString("ru-RU")} so'm) / kun`);
    return reply(list.join("\n") || "Hozircha bo'sh mashina yo'q.");
  }
  if (msg.text === BTN.address) {
    await reply("📍 " + db.settings.pickupAddress);
    return sendPickupMap(chat);
  }
  if (msg.text === BTN.help) return reply(`1. Saytda ro'yxatdan o'ting.\n2. Mashina va sanani tanlang.\n3. O'zingiz olib keting yoki yetkazib berishni tanlang (+$${db.settings.deliveryFeeUsd}).\n4. Admin tasdig'ini kuting.`);

  if (waitingForAdmin.has(chat) && !msg.text.startsWith("/")) {
    const from = [msg.from?.first_name, msg.from?.username && "@" + msg.from.username].filter(Boolean).join(" ");
    const sent = await tg("sendMessage", { chat_id: db.settings.adminChatId, text: `💬 ${from || "Mijoz"} yozdi:\n${msg.text.slice(0, 3500)}\n\n(Javob berish uchun shu xabarga Reply qiling)` });
    if (!sent?.ok) return reply("⚠️ Xabar yuborilmadi, keyinroq urinib ko'ring.");
    supportChats.set(sent.result.message_id, chat);
    waitingForAdmin.delete(chat);
    return reply("✅ Xabaringiz adminga yuborildi.");
  }

  if (cmd === "/admin") {
    if (!TELEGRAM_ADMIN_CODE || !same(arg || "", TELEGRAM_ADMIN_CODE)) return reply("Kod noto'g'ri.");
    db.settings.adminChatId = msg.chat.id;
    save();
    return reply("✅ Admin xabarnomalari shu chatga keladi.");
  }
  const booking = cmd === "/start" && arg && db.bookings.find((b) => b.tgCode === arg);
  if (!booking) return reply("Assalomu alaykum! Golden Cars Rent botiga xush kelibsiz. Saytda bron qiling va \"Telegramda ochish\" tugmasini bosing.");
  if (booking.status === "cancelled") return reply("Bu bron bekor qilingan.");
  const state = booking.status === "confirmed" ? "✅ Tasdiqlangan" : booking.status === "done" ? "🏆 Yakunlangan" : "⏳ Admin tasdig'i kutilmoqda";
  await reply(`${bookingText(booking)}\n\n${state}\n📍 Olib ketish manzili: ${db.settings.pickupAddress}\n🪪 Pasport va haydovchilik guvohnomasini olib keling.`);
  if (!booking.delivery) return sendPickupMap(chat);
}
async function startBot() {
  const me = await tg("getMe");
  if (!me?.ok) return console.log("⚠️  Telegram bot ulanmadi: " + (me?.description || "internet yoki tokenni tekshiring") + ". 30 soniyadan keyin qayta urinaman."), setTimeout(startBot, 30000);
  botUsername = me.result.username;
  console.log("🤖 Bot ulandi: @" + botUsername);
  let offset = 0, broken = false;
  for (;;) {
    const res = await tg("getUpdates", { offset, timeout: 30 });
    if (!res?.ok) {
      // 409: bot boshqa dasturda ham ishlayapti yoki unga webhook o'rnatilgan
      console.log("⚠️  Bot xabarlarni ololmayapti: " + (res?.description || "noma'lum xato"));
      broken = true;
      await new Promise((r) => setTimeout(r, 5000));
      continue;
    }
    if (broken) console.log("✅ Aloqa tiklandi, bot yana ishlayapti");
    broken = false;
    for (const u of res.result) {
      offset = u.update_id + 1;
      try { await handleMessage(u.message); } catch (e) { console.error(e.message); }
    }
  }
}

// ---------- dollar kursi (Markaziy bank) ----------
async function updateRate() {
  try {
    const r = await fetch("https://cbu.uz/uz/arkhiv-kursov-valyut/json/USD/", { signal: AbortSignal.timeout(10000) });
    const rate = Number((await r.json())[0].Rate);
    if (rate > 0) { db.settings.usdRate = rate; save(); }
  } catch { /* oxirgi saqlangan kurs ishlatiladi */ }
}

// ---------- API yo'llari ----------
const routes = [];
const route = (method, pattern, access, handler) =>
  routes.push({ method, re: new RegExp("^" + pattern.replace(/:id/g, "([\\w-]+)") + "$"), access, handler });

route("GET", "/api/cars", "public", () => ({
  cars: db.cars,
  usdRate: db.settings.usdRate,
  deliveryFeeUsd: db.settings.deliveryFeeUsd,
}));

route("POST", "/api/register", "public", ({ body }) => {
  const name = text(body.name, 60), email = text(body.email).toLowerCase();
  const phone = cleanPhone(body.phone), password = String(body.password || "");
  if (name.length < 2) fail(400, "Ismingizni kiriting");
  if (!/^\+998\d{9}$/.test(phone)) fail(400, "Telefon raqam to'liq emas");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, "Email noto'g'ri");
  if (password.length < 4 || password.length > 64) fail(400, "Parol kamida 4 ta belgi bo'lsin");
  if (phone === cleanPhone(ADMIN_PHONE) || db.users.some((u) => u.phone === phone))
    fail(409, "Bunday akkaunt mavjud");
  if (email && db.users.some((u) => u.email === email)) fail(409, "Bunday akkaunt mavjud (email band)");
  // faqat telefon -> admin ruxsati kerak; email + telefon -> darhol ruxsat, adminga xabar
  const user = { id: newId(), name, phone, email, role: "user", status: email ? "approved" : "pending", passwordHash: hashPassword(password), createdAt: now(), lastLogin: now() };
  db.users.push(user);
  notify(email ? "info" : "request", email
    ? `🔔 Yangi foydalanuvchi: ${name}, ${phone}, ${email}`
    : `🙋 Ruxsat so'rovi: ${name}, ${phone}`);
  save();
  return { token: createSession(user.id), user: publicUser(user) };
});

route("POST", "/api/login", "public", ({ body, ip }) => {
  const phone = cleanPhone(body.phone), password = String(body.password || "").slice(0, 64);
  const key = ip + phone;
  const a = attempts.get(key);
  if (a && a.count >= 5 && Date.now() < a.until) fail(429, "Juda ko'p urinish. 5 daqiqadan keyin qayta urining");
  let user = null;
  if (phone === cleanPhone(ADMIN_PHONE)) {
    const ok = db.ownerPasswordHash ? checkPassword(password, db.ownerPasswordHash) : same(password, ADMIN_PASSWORD);
    if (ok) user = adminUser;
  } else {
    const found = db.users.find((u) => u.phone === phone);
    if (found && checkPassword(password, found.passwordHash)) user = found;
  }
  if (!user) {
    const count = a && Date.now() < a.until ? a.count + 1 : 1;
    attempts.set(key, { count, until: Date.now() + 5 * 60e3 });
    fail(401, "Telefon raqam yoki parol noto'g'ri");
  }
  attempts.delete(key);
  if (user.mustChange && Date.now() > user.tempExpires) fail(403, "Vaqtinchalik parol muddati tugagan. Admindan yangisini so'rang");
  if (user.status === "blocked") fail(403, "Akkauntingiz bloklangan");
  if (user !== adminUser) { user.lastLogin = now(); save(); }
  return { token: createSession(user.id), user: publicUser(user) };
});

route("POST", "/api/logout", "any", ({ token }) => { sessions.delete(token); return { ok: true }; });
route("GET", "/api/me", "any", ({ user }) => ({ user: publicUser(user) }));

route("POST", "/api/change-password", "any", ({ user, body, token }) => {
  const forced = Boolean(user.mustChange);
  // oddiy foydalanuvchi faqat vaqtinchalik paroldan keyin; admin istalgan payt (eski parol bilan)
  if (!forced && user.role !== "admin") fail(403, "Parolni almashtirish talab qilinmagan");
  if (user.status === "blocked") fail(403, "Akkauntingiz bloklangan");
  if (forced && Date.now() > user.tempExpires) fail(403, "Vaqtinchalik parol muddati tugagan. Admindan yangisini so'rang");
  const password = String(body.password || "");
  const min = user.role === "admin" ? ADMIN_MIN : 4;
  if (password.length < min || password.length > 64) fail(400, `Parol kamida ${min} ta belgi bo'lsin`);
  const stored = user.owner ? db.ownerPasswordHash : user.passwordHash;
  const matches = (p) => (stored ? checkPassword(p, stored) : same(p, ADMIN_PASSWORD));
  if (!forced) {
    const key = "change:" + user.id;
    const a = attempts.get(key);
    if (a && a.count >= 5 && Date.now() < a.until) fail(429, "Juda ko'p urinish. 5 daqiqadan keyin qayta urining");
    if (!matches(String(body.oldPassword || "").slice(0, 64))) {
      attempts.set(key, { count: a && Date.now() < a.until ? a.count + 1 : 1, until: Date.now() + 5 * 60e3 });
      fail(400, "Eski parol noto'g'ri");
    }
    attempts.delete(key);
  }
  if (matches(password)) fail(400, "Yangi parol eskisidan farq qilsin");
  if (user.owner) db.ownerPasswordHash = hashPassword(password);
  else {
    user.passwordHash = hashPassword(password);
    delete user.mustChange;
    delete user.tempExpires;
  }
  dropSessions(user.id); // boshqa qurilmalardagi kirishlar yopiladi
  sessions.set(token, { userId: user.id, expires: Date.now() + WEEK });
  save();
  return { user: publicUser(user) };
});

const withLink = (b) => ({ ...b, botLink: !b.delivery && botUsername ? `https://t.me/${botUsername}?start=${b.tgCode}` : "" });

route("GET", "/api/bookings/my", "user", ({ user }) => ({
  bookings: db.bookings.filter((b) => b.userId === user.id).map(withLink),
}));

route("POST", "/api/bookings", "user", ({ user, body }) => {
  const car = db.cars.find((c) => c.id === Number(body.carId));
  if (!car || !car.available) fail(400, "Bu mashina hozir mavjud emas");
  const { startDate, endDate } = body;
  const valid = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d);
  if (!valid(startDate) || !valid(endDate)) fail(400, "Sanalarni tanlang");
  if (startDate < today()) fail(400, "O'tgan sanaga bron qilib bo'lmaydi");
  const days = Math.round((Date.parse(endDate) - Date.parse(startDate)) / 864e5);
  if (days < 1 || days > 60) fail(400, "Muddat 1 kundan 60 kungacha bo'lsin");
  const busy = db.bookings.some((b) => b.carId === car.id && ["new", "confirmed"].includes(b.status) && startDate < b.endDate && endDate > b.startDate);
  if (busy) fail(409, "Bu sanalarda mashina band");
  const delivery = body.delivery === true;
  const address = delivery ? text(body.address, 200) : "";
  if (delivery && address.length < 5) fail(400, "Yetkazib berish manzilini yozing");
  // narx faqat serverda hisoblanadi
  const deliveryUsd = delivery ? db.settings.deliveryFeeUsd : 0;
  const totalUsd = car.priceUsd * days + deliveryUsd;
  const booking = { id: newId(), tgCode: newId(), userId: user.id, carId: car.id, carName: car.name, startDate, endDate, days, delivery, address, deliveryUsd, totalUsd, totalUzs: Math.round(totalUsd * db.settings.usdRate), status: "new", createdAt: now() };
  db.bookings.unshift(booking);
  notify("booking", "📥 Yangi bron\n" + bookingText(booking));
  save();
  return { booking: withLink(booking) };
});

route("PATCH", "/api/bookings/:id/cancel", "user", ({ user, params }) => {
  const b = db.bookings.find((x) => x.id === params[0] && x.userId === user.id);
  if (!b || !["new", "confirmed"].includes(b.status)) fail(404, "Bron topilmadi");
  b.status = "cancelled";
  notify("booking", "❌ Bron bekor qilindi\n" + bookingText(b));
  save();
  return { ok: true };
});

// ---------- admin ----------
route("GET", "/api/admin/data", "admin", () => ({
  users: db.users.filter((u) => u.role !== "admin").map(publicUser),
  admins: [adminUser, ...db.users.filter((u) => u.role === "admin")].map(publicUser),
  bookings: db.bookings,
  notifications: db.notifications,
  cars: db.cars,
  settings: { ...db.settings, adminChatId: undefined, telegramLinked: Boolean(db.settings.adminChatId), botUsername },
}));

// bu yo'llar faqat oddiy foydalanuvchilar uchun: adminga ular orqali tegib bo'lmaydi
const findClient = (id) => db.users.find((x) => x.id === id && x.role !== "admin") || fail(404, "Foydalanuvchi topilmadi");

route("PATCH", "/api/admin/users/:id", "admin", ({ params, body }) => {
  const u = findClient(params[0]);
  if (body.status !== undefined) {
    if (!["approved", "pending", "blocked"].includes(body.status)) fail(400, "Holat noto'g'ri");
    u.status = body.status;
  }
  save();
  return { ok: true };
});

// vaqtinchalik parol: faqat shu javobda bir marta ko'rinadi, bazada faqat hash saqlanadi
route("POST", "/api/admin/users/:id/temp-password", "admin", ({ params }) => {
  const u = findClient(params[0]);
  const chars = "abcdefghjkmnpqrstuvwxyz23456789";
  const password = Array.from({ length: 8 }, () => chars[crypto.randomInt(chars.length)]).join("");
  u.passwordHash = hashPassword(password);
  u.mustChange = true;
  u.tempExpires = Date.now() + 24 * 3600e3;
  dropSessions(u.id);
  save();
  return { password };
});

route("DELETE", "/api/admin/users/:id", "admin", ({ params }) => {
  findClient(params[0]);
  db.users = db.users.filter((u) => u.id !== params[0]);
  db.bookings.forEach((b) => { if (b.userId === params[0] && ["new", "confirmed"].includes(b.status)) b.status = "cancelled"; });
  dropSessions(params[0]);
  save();
  return { ok: true };
});

route("PATCH", "/api/admin/bookings/:id", "admin", ({ params, body }) => {
  const b = db.bookings.find((x) => x.id === params[0]) || fail(404, "Bron topilmadi");
  const allowed = { new: ["confirmed", "cancelled"], confirmed: ["done", "cancelled"] };
  if (!allowed[b.status]?.includes(body.status)) fail(400, "Holatni o'zgartirib bo'lmaydi");
  b.status = body.status;
  save();
  return { ok: true };
});

// ---------- adminlarni boshqarish (faqat bosh admin) ----------
route("POST", "/api/admin/admins", "owner", ({ body }) => {
  const phone = cleanPhone(body.phone);
  if (!/^\+998\d{9}$/.test(phone)) fail(400, "Telefon raqam to'liq emas");
  if (phone === cleanPhone(ADMIN_PHONE)) fail(409, "Bu bosh adminning raqami");
  const found = db.users.find((u) => u.phone === phone);
  if (found) {
    if (found.role === "admin") fail(409, "Bu raqam allaqachon admin");
    // raqam egasi tekshirilmaydi, shuning uchun bosh admin ismni ko'rib tasdiqlashi shart
    if (body.promote !== true) return { exists: { name: found.name, phone } };
    found.role = "admin";
    found.status = "approved";
    dropSessions(found.id);
  } else {
    const name = text(body.name, 60), password = String(body.password || "");
    if (name.length < 2) fail(400, "Admin ismini kiriting");
    if (password.length < ADMIN_MIN || password.length > 64) fail(400, `Parol kamida ${ADMIN_MIN} ta belgi bo'lsin`);
    // yangi admin birinchi kirishda parolni o'ziniki bilan almashtiradi
    db.users.push({ id: newId(), name, phone, email: "", role: "admin", status: "approved", passwordHash: hashPassword(password), mustChange: true, tempExpires: Date.now() + 24 * 3600e3, createdAt: now(), lastLogin: null });
  }
  save();
  return { ok: true };
});
route("DELETE", "/api/admin/admins/:id", "owner", ({ params }) => {
  const u = db.users.find((x) => x.id === params[0] && x.role === "admin") || fail(404, "Admin topilmadi");
  u.role = "user"; // akkaunt o'chmaydi, oddiy foydalanuvchiga aylanadi
  // hech qachon o'z parolini o'rnatmagan admin akkaunti butunlay o'chiriladi
  if (u.mustChange && !u.lastLogin) db.users = db.users.filter((x) => x !== u);
  dropSessions(u.id);
  save();
  return { ok: true };
});

function carFields(body) {
  const out = {};
  if (body.priceUsd !== undefined) {
    out.priceUsd = Number(body.priceUsd);
    if (!(out.priceUsd > 0)) fail(400, "Narx noto'g'ri");
  }
  if (body.available !== undefined) out.available = Boolean(body.available);
  if (body.image !== undefined) out.image = text(body.image, 500);
  return out;
}
route("PATCH", "/api/admin/cars/:id", "admin", ({ params, body }) => {
  const car = db.cars.find((c) => c.id === Number(params[0])) || fail(404, "Mashina topilmadi");
  Object.assign(car, carFields(body));
  save();
  return { ok: true };
});
route("POST", "/api/admin/cars", "admin", ({ body }) => {
  const name = text(body.name, 60);
  if (!name || !(Number(body.priceUsd) > 0)) fail(400, "Nom va narxni kiriting");
  db.cars.push({ id: Math.max(0, ...db.cars.map((c) => c.id)) + 1, name, category: text(body.category, 30) || "Sedan", tier: body.tier === "ekonom" ? "ekonom" : "premium", seats: 5, gear: "Avtomat", fuel: "Benzin", image: "", available: true, priceUsd: Number(body.priceUsd) });
  save();
  return { ok: true };
});
route("PATCH", "/api/admin/settings", "admin", ({ body }) => {
  const fee = Number(body.deliveryFeeUsd);
  if (!(fee >= 0)) fail(400, "Yetkazish narxi noto'g'ri");
  db.settings.deliveryFeeUsd = fee;
  db.settings.pickupAddress = text(body.pickupAddress, 300);
  save();
  return { ok: true };
});
route("POST", "/api/admin/notifications/read", "admin", () => {
  db.notifications.forEach((n) => (n.read = true));
  save();
  return { ok: true };
});

// ---------- server ----------
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => {
      data += c;
      if (data.length > 20000) { reject(new ApiError(413, "So'rov juda katta")); req.destroy(); }
    });
    req.on("end", () => {
      try {
        const v = data ? JSON.parse(data) : {};
        resolve(v && typeof v === "object" ? v : {});
      } catch { reject(new ApiError(400, "JSON xato")); }
    });
  });
}

http.createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
  const send = (status, data) => {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(data));
  };
  if (req.method === "OPTIONS") return send(200, {});
  try {
    const url = req.url.split("?")[0];
    let match, found;
    for (const r of routes) if (r.method === req.method && (match = url.match(r.re))) { found = r; break; }
    if (!found) fail(404, "Topilmadi");
    const token = (req.headers.authorization || "").replace("Bearer ", "");
    let user = null;
    const s = sessions.get(token);
    if (s && s.expires > Date.now()) user = s.userId === "admin" ? adminUser : db.users.find((u) => u.id === s.userId);
    if (found.access !== "public") {
      if (!user) fail(401, "Avval tizimga kiring");
      if (["admin", "owner"].includes(found.access) && (user.role !== "admin" || user.mustChange)) fail(403, "Faqat admin uchun");
      if (found.access === "owner" && !user.owner) fail(403, "Faqat bosh admin uchun");
      if (found.access === "user" && (user.role !== "user" || user.status !== "approved" || user.mustChange)) fail(403, "Admin ruxsati kerak");
    }
    const body = ["POST", "PATCH"].includes(req.method) ? await readBody(req) : {};
    send(200, found.handler({ body, user, token, params: match.slice(1), ip: req.socket.remoteAddress }));
  } catch (e) {
    if (!(e instanceof ApiError)) console.error(e);
    send(e.status || 500, { error: e instanceof ApiError ? e.message : "Server xatosi" });
  }
}).listen(PORT, () => {
  console.log(`✅ API: http://localhost:${PORT}/api/cars`);
  updateRate();
  setInterval(updateRate, 6 * 3600e3);
  startBot();
});