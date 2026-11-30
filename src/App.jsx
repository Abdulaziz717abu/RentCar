import { useCallback, useEffect, useMemo, useRef, useState } from "react";

// Telefondan ham ishlashi uchun API manzili sayt ochilgan hostdan olinadi
const API = `http://${window.location.hostname}:4000/api`;

const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch { /* bloklangan */ } },
};

async function api(path, method = "GET", body) {
  const token = store.get("token");
  let res;
  try {
    res = await fetch(API + path, {
      method,
      headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Serverga ulanib bo'lmadi. API ishga tushganini tekshiring");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || "Xatolik"), { status: res.status });
  return data;
}

const nf = (n) => Math.round(n).toLocaleString("ru-RU");
const money = (usd, rate) => ({ usd: `$${nf(usd)}`, uzs: `${nf(usd * rate)} so'm` });
const isoDate = (offset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const STATUS = { new: "Kutilmoqda", confirmed: "Tasdiqlandi", done: "Yakunlandi", cancelled: "Bekor qilindi", approved: "Ruxsat berilgan", pending: "So'rov", blocked: "Bloklangan" };

/* ---------- telefon: +998 doim turadi ---------- */
function formatPhone(raw) {
  let d = raw.replace(/\D/g, "");
  if (raw.startsWith("+998")) d = d.slice(3);
  else if (raw.startsWith("+") && "+998".startsWith(raw)) d = "";
  else if (d.length > 9 && d.startsWith("998")) d = d.slice(3);
  d = d.slice(0, 9);
  const parts = [d.slice(0, 2), d.slice(2, 5), d.slice(5, 7), d.slice(7, 9)].filter(Boolean);
  return "+998 " + parts.join(" ");
}

/* ---------- sichqoncha ortidan 0.3s shina izi ---------- */
const TRAIL_MS = 300;
function TireTrail() {
  const ref = useRef(null);
  useEffect(() => {
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const canvas = ref.current;
    const ctx = canvas.getContext("2d");
    const STEP = 7; // protektor bo'laklari orasi (px)
    let marks = [], last = null, frame = 0;

    const resize = () => {
      const ratio = window.devicePixelRatio || 1;
      canvas.width = window.innerWidth * ratio;
      canvas.height = window.innerHeight * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    };

    // bitta g'ildirakning protektor bo'lagi
    const tread = (offset) => {
      ctx.save();
      ctx.translate(0, offset);
      ctx.beginPath();
      // o'rtadagi "V" shaklidagi naqsh
      ctx.moveTo(-3, -3.5); ctx.lineTo(1, 0); ctx.lineTo(-3, 3.5);
      ctx.lineTo(-0.5, 3.5); ctx.lineTo(3.5, 0); ctx.lineTo(-0.5, -3.5);
      ctx.fill();
      // ikki chetdagi bloklar
      ctx.fillRect(-2.5, -6.5, 4.5, 2);
      ctx.fillRect(-2.5, 4.5, 4.5, 2);
      ctx.restore();
    };

    const draw = () => {
      const time = performance.now();
      marks = marks.filter((m) => time - m.t < TRAIL_MS);
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--trail").trim() || "#c9a24b";
      for (const m of marks) {
        ctx.save();
        ctx.globalAlpha = 1 - (time - m.t) / TRAIL_MS;
        ctx.translate(m.x, m.y);
        ctx.rotate(m.angle);
        tread(-12);
        tread(12);
        ctx.restore();
      }
      frame = marks.length ? requestAnimationFrame(draw) : 0;
    };

    const move = (e) => {
      const time = performance.now();
      const point = { x: e.clientX, y: e.clientY };
      if (!last || time - last.t > TRAIL_MS) { last = { ...point, t: time }; return; }
      const dx = point.x - last.x, dy = point.y - last.y;
      const distance = Math.hypot(dx, dy);
      if (distance < STEP) return;
      const angle = Math.atan2(dy, dx);
      const count = Math.floor(distance / STEP);
      for (let i = 1; i <= count; i++) {
        const k = (i * STEP) / distance;
        marks.push({ x: last.x + dx * k, y: last.y + dy * k, angle, t: time });
      }
      if (marks.length > 300) marks = marks.slice(-300);
      const k = (count * STEP) / distance;
      last = { x: last.x + dx * k, y: last.y + dy * k, t: time };
      if (!frame) frame = requestAnimationFrame(draw);
    };

    resize();
    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", move);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", move);
    };
  }, []);
  return <canvas ref={ref} className="trail" aria-hidden="true" />;
}

/* ---------- umumiy qismlar ---------- */
const Logo = ({ size = 48 }) => <img className="logo" src="/logo.jpg" alt="Golden Cars Rent" style={{ width: size, height: size }} />;

function CarArt({ car }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [car.image]);
  if (car.image && !broken) return <img className="car-photo" src={car.image} alt={car.name} loading="lazy" onError={() => setBroken(true)} />;
  const tall = ["SUV", "Krossover", "Miniven"].includes(car.category);
  return (
    <svg className="car-art" viewBox="0 0 240 110" role="img" aria-label={car.name}>
      <path className="body" d={tall
        ? "M14 82V58l22-6 26-28h104l30 28 28 8q6 2 6 10v12z"
        : "M12 82V64q2-8 14-10l32-5 32-23h60l36 25 34 7q10 3 10 12v12z"} />
      <path className="glass" d={tall ? "M48 52l19-22h42v22zM117 30h45l23 22h-68z" : "M68 50l25-18h25v18zM126 32h22l27 18h-49z"} />
      {[62, 180].map((x) => (
        <g key={x} className="wheel"><circle cx={x} cy="83" r="18" /><circle className="rim" cx={x} cy="83" r="8" /></g>
      ))}
    </svg>
  );
}

// Wikimedia Commons suratlari uchun muallif va litsenziya sahifasiga havola
function PhotoCredit({ car }) {
  const base = "https://commons.wikimedia.org/wiki/Special:FilePath/";
  if (!car.image?.startsWith(base)) return null;
  const page = "https://commons.wikimedia.org/wiki/File:" + car.image.slice(base.length).split("?")[0];
  return <a className="credit" href={page} target="_blank" rel="noreferrer">Surat: Wikimedia Commons (muallif va litsenziya)</a>;
}

function Modal({ onClose, children }) {
  useEffect(() => {
    const esc = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true">
        <button className="close" onClick={onClose} aria-label="Yopish">✕</button>
        {children}
      </div>
    </div>
  );
}

function Header({ dark, setDark, user, tabs, tab, setTab, onLogout, onLogin }) {
  return (
    <header className="header">
      <div className="brand"><Logo /><div><b className="gold-text">GOLDEN CARS</b><small>RENT</small></div></div>
      <nav>
        {tabs.map(([key, label, badge]) => (
          <button key={key} className={tab === key ? "tab active" : "tab"} onClick={() => setTab(key)}>
            {label}{badge > 0 && <i className="badge">{badge}</i>}
          </button>
        ))}
      </nav>
      <div className="actions">
        <button className="icon-btn" onClick={() => setDark(!dark)} aria-label="Rejimni almashtirish">{dark ? "☀️" : "🌙"}</button>
        {user ? <button className="btn ghost" onClick={onLogout}>Chiqish</button> : <button className="btn" onClick={onLogin}>Kirish</button>}
      </div>
    </header>
  );
}

/* ---------- kirish / ro'yxatdan o'tish ---------- */
function Auth({ initialMode = "login", notice, onDone, onGuest, dark, setDark }) {
  const [mode, setMode] = useState(initialMode);
  const [form, setForm] = useState({ name: "", phone: "+998 ", email: "", password: "" });
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const reg = mode === "register";
  const set = (k) => (e) => setForm({ ...form, [k]: k === "phone" ? formatPhone(e.target.value) : e.target.value });

  async function submit(e) {
    e.preventDefault();
    setError("");
    if (form.phone.replace(/\D/g, "").length !== 12) return setError("Telefon raqamni to'liq kiriting");
    if (form.password.length < 4) return setError("Parol kamida 4 ta belgi bo'lsin");
    setBusy(true);
    try {
      const data = await api(reg ? "/register" : "/login", "POST", form);
      store.set("token", data.token);
      onDone(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      <button className="icon-btn theme-float" onClick={() => setDark(!dark)} aria-label="Rejimni almashtirish">{dark ? "☀️" : "🌙"}</button>
      <section className="auth-hero">
        <Logo size={300} />
        <h1 className="gold-text">Qirollarga munosib safar</h1>
        <p>Kunlik ijara · Yetkazib berish · Qulay bron</p>
      </section>
      <form className="auth-card" onSubmit={submit} noValidate>
        <div className="mobile-logo"><Logo size={110} /></div>
        <div className="switch">
          <button type="button" className={!reg ? "active" : ""} onClick={() => { setMode("login"); setError(""); }}>Kirish</button>
          <button type="button" className={reg ? "active" : ""} onClick={() => { setMode("register"); setError(""); }}>Ro'yxatdan o'tish</button>
        </div>
        {notice && <p className="hint">{notice}</p>}
        {reg && <label className="field">Ismingiz<input value={form.name} onChange={set("name")} autoComplete="name" /></label>}
        <label className="field">Telefon raqam *<input type="tel" inputMode="numeric" value={form.phone} onChange={set("phone")} autoComplete="tel" /></label>
        {reg && <label className="field">Email (ixtiyoriy)<input type="email" value={form.email} onChange={set("email")} autoComplete="email" /></label>}
        <label className="field">Parol *
          <span className="password">
            <input type={show ? "text" : "password"} value={form.password} onChange={set("password")} autoComplete={reg ? "new-password" : "current-password"} />
            <button type="button" onClick={() => setShow(!show)} aria-label="Parolni ko'rsatish">{show ? "🙈" : "👁️"}</button>
          </span>
        </label>
        {reg && <p className="hint">{form.email ? "Email kiritildi — akkaunt darhol ochiladi." : "Email kiritmasangiz, admin ruxsatini kutasiz."}</p>}
        {error && <p className="error" role="alert">⚠️ {error}</p>}
        <button className="btn wide" disabled={busy}>{busy ? "Kuting..." : reg ? "Ro'yxatdan o'tish" : "Kirish"}</button>
        <button type="button" className="link" onClick={onGuest}>Avval mashinalarni ko'rib chiqish →</button>
      </form>
    </main>
  );
}

/* ---------- vaqtinchalik paroldan keyin yangi parol ---------- */
function ChangePassword({ onDone, onLogout }) {
  const [form, setForm] = useState({ password: "", repeat: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError("");
    if (form.password.length < 4) return setError("Parol kamida 4 ta belgi bo'lsin");
    if (form.password !== form.repeat) return setError("Parollar bir xil emas");
    setBusy(true);
    try { onDone((await api("/change-password", "POST", { password: form.password })).user); }
    catch (err) { setError(err.message); setBusy(false); }
  }

  return (
    <main className="change">
      <form className="auth-card" onSubmit={submit} noValidate>
        <h2>🔐 Yangi parol o'rnating</h2>
        <p className="hint">Siz vaqtinchalik parol bilan kirdingiz. Davom etish uchun faqat o'zingiz biladigan yangi parol yozing.</p>
        <label className="field">Yangi parol<input type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></label>
        <label className="field">Yangi parolni takrorlang<input type="password" autoComplete="new-password" value={form.repeat} onChange={(e) => setForm({ ...form, repeat: e.target.value })} /></label>
        {error && <p className="error" role="alert">⚠️ {error}</p>}
        <button className="btn wide" disabled={busy}>{busy ? "Kuting..." : "Saqlash"}</button>
        <button type="button" className="link" onClick={onLogout}>Chiqish</button>
      </form>
    </main>
  );
}

/* ---------- katalog ---------- */
function Catalog({ data, onSelect }) {
  const [q, setQ] = useState("");
  const [tier, setTier] = useState("all");
  const [sort, setSort] = useState("asc");
  const list = useMemo(() => data.cars
    .filter((c) => c.name.toLowerCase().includes(q.trim().toLowerCase()) && (tier === "all" || c.tier === tier))
    .sort((a, b) => (sort === "asc" ? a.priceUsd - b.priceUsd : b.priceUsd - a.priceUsd)), [data.cars, q, tier, sort]);

  return (
    <>
      <section className="hero">
        <div>
          <h1>O'zingizga mos <span className="gold-text">mashina</span> tanlang</h1>
          <p>1 USD = {nf(data.usdRate)} so'm · Yetkazib berish +${data.deliveryFeeUsd}</p>
        </div>
        <Logo size={150} />
      </section>
      <div className="filters">
        <input type="search" placeholder="🔍 Mashina nomi bo'yicha qidiruv..." value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="chips">
          {[["all", "Barchasi"], ["ekonom", "Ekonom"], ["premium", "Premium"]].map(([k, l]) => (
            <button key={k} className={tier === k ? "chip active" : "chip"} onClick={() => setTier(k)}>{l}</button>
          ))}
        </div>
        <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Saralash">
          <option value="asc">Avval arzoni</option>
          <option value="desc">Avval qimmati</option>
        </select>
      </div>
      {!list.length && <p className="empty">Bunday mashina topilmadi 🚫</p>}
      <div className="grid">
        {list.map((car, i) => {
          const p = money(car.priceUsd, data.usdRate);
          return (
            <article key={car.id} className={`card ${car.tier}`} style={{ animationDelay: `${i * 50}ms` }}>
              <span className="tier">{car.tier === "premium" ? "👑 Premium" : "Ekonom"}</span>
              <CarArt car={car} />
              <PhotoCredit car={car} />
              <h3>{car.name}</h3>
              <p className="muted">{car.category} · {car.seats} o'rin · {car.gear}</p>
              <div className="price"><b>{p.usd}</b><span>/ kun</span><small>{p.uzs}</small></div>
              <button className="btn wide" disabled={!car.available} onClick={() => onSelect(car)}>{car.available ? "Ko'rish va bron" : "Mavjud emas"}</button>
            </article>
          );
        })}
      </div>
    </>
  );
}

function Booking({ car, data, onClose, onBooked }) {
  const [form, setForm] = useState({ startDate: isoDate(0), endDate: isoDate(1), delivery: false, address: "" });
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const days = Math.max(0, Math.round((Date.parse(form.endDate) - Date.parse(form.startDate)) / 864e5) || 0);
  const fee = form.delivery ? data.deliveryFeeUsd : 0;
  const total = money(days * car.priceUsd + fee, data.usdRate);

  async function book(e) {
    e.preventDefault();
    setError(""); setBusy(true);
    try {
      const r = await api("/bookings", "POST", { carId: car.id, ...form });
      setResult(r.booking);
      onBooked();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  if (result) return (
    <Modal onClose={onClose}>
      <div className="success">
        <div className="check">✓</div>
        <h2>Bron qabul qilindi!</h2>
        <p>{result.carName} · ${nf(result.totalUsd)} · {nf(result.totalUzs)} so'm</p>
        {result.delivery ? <p>🚚 Mashina manzilingizga yetkaziladi. Admin siz bilan bog'lanadi.</p>
          : result.botLink ? <><p>Mashinani olib ketish ma'lumotlari Telegram botda:</p><a className="btn wide" href={result.botLink} target="_blank" rel="noreferrer">✈️ Telegramda ochish</a></>
          : <p>Telegram bot hozircha ulanmagan. Havola "Bronlarim" bo'limida chiqadi.</p>}
      </div>
    </Modal>
  );

  return (
    <Modal onClose={onClose}>
      <CarArt car={car} />
      <PhotoCredit car={car} />
      <h2>{car.name}</h2>
      <p className="muted">{car.category} · {car.seats} o'rin · {car.gear} · {car.fuel}</p>
      <form onSubmit={book}>
        <div className="row">
          <label className="field">Olish sanasi<input type="date" min={isoDate(0)} value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></label>
          <label className="field">Qaytarish sanasi<input type="date" min={form.startDate} value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} /></label>
        </div>
        <div className="options">
          <button type="button" className={!form.delivery ? "option active" : "option"} onClick={() => setForm({ ...form, delivery: false })}>🏁 O'zim olib ketaman<small>Bepul</small></button>
          <button type="button" className={form.delivery ? "option active" : "option"} onClick={() => setForm({ ...form, delivery: true })}>🚚 Yetkazib berish<small>+${data.deliveryFeeUsd} · {money(data.deliveryFeeUsd, data.usdRate).uzs}</small></button>
        </div>
        {form.delivery && <label className="field">Manzil<input value={form.address} placeholder="Tuman, ko'cha, uy" onChange={(e) => setForm({ ...form, address: e.target.value })} /></label>}
        <div className="summary">
          <span>{days} kun × ${car.priceUsd}</span><span>${nf(days * car.priceUsd)}</span>
          <span>Yetkazib berish</span><span>${fee}</span>
          <b>Jami</b><b>{total.usd}<small>{total.uzs}</small></b>
        </div>
        {error && <p className="error" role="alert">⚠️ {error}</p>}
        <button className="btn wide" disabled={busy || days < 1}>{busy ? "Kuting..." : "Bron qilish"}</button>
      </form>
    </Modal>
  );
}

function MyBookings({ version, toast }) {
  const [list, setList] = useState(null);
  const load = useCallback(() => api("/bookings/my").then((d) => setList(d.bookings)).catch((e) => toast(e.message)), [toast]);
  useEffect(() => { load(); const t = setInterval(load, 8000); return () => clearInterval(t); }, [load, version]);
  if (!list) return <div className="loader" />;
  if (!list.length) return <p className="empty">Hozircha bronlaringiz yo'q</p>;
  return (
    <div className="list">
      {list.map((b) => (
        <article key={b.id} className="item">
          <div>
            <h3>{b.carName}</h3>
            <p className="muted">{b.startDate} → {b.endDate} · {b.delivery ? "🚚 " + b.address : "🏁 O'zim olaman"}</p>
            <b>${nf(b.totalUsd)}</b> · {nf(b.totalUzs)} so'm
          </div>
          <div className="item-actions">
            <span className={`status ${b.status}`}>{STATUS[b.status]}</span>
            {b.botLink && ["new", "confirmed"].includes(b.status) && <a className="btn" href={b.botLink} target="_blank" rel="noreferrer">✈️ Telegram</a>}
            {["new", "confirmed"].includes(b.status) && (
              <button className="btn ghost" onClick={() => window.confirm("Bronni bekor qilasizmi?") && api(`/bookings/${b.id}/cancel`, "PATCH").then(load).catch((e) => toast(e.message))}>Bekor qilish</button>
            )}
          </div>
        </article>
      ))}
    </div>
  );
}

/* ---------- ADMIN PANEL ---------- */
function Admin({ dark, setDark, onLogout, toast }) {
  const [data, setData] = useState(null);
  const [tab, setTab] = useState("dash");
  const [q, setQ] = useState("");
  const seen = useRef(null);
  const [temp, setTemp] = useState(null);
  const closeTemp = useCallback(() => setTemp(null), []);

  const load = useCallback(async () => {
    try {
      const d = await api("/admin/data");
      const latest = d.notifications[0];
      if (seen.current !== null && latest && latest.id !== seen.current) toast(latest.message);
      seen.current = latest?.id || "";
      setData(d);
    } catch (e) {
      if (e.status === 401) onLogout();
      else toast(e.message);
    }
  }, [toast, onLogout]);
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]);

  const act = async (path, method, body, ok = "Saqlandi ✅") => {
    try { await api(path, method, body); toast(ok); await load(); return true; }
    catch (e) { toast(e.message); return false; }
  };

  if (!data) return <div className="loader" />;
  const requests = data.users.filter((u) => u.status === "pending");
  const unread = data.notifications.filter((n) => !n.read).length;
  const revenue = data.bookings.filter((b) => ["confirmed", "done"].includes(b.status)).reduce((s, b) => s + b.totalUsd, 0);
  const users = data.users.filter((u) => `${u.name} ${u.phone} ${u.email}`.toLowerCase().includes(q.toLowerCase()));
  const userName = (id) => { const u = data.users.find((x) => x.id === id); return u ? `${u.name} · ${u.phone}` : "O'chirilgan"; };
  const tabs = [["dash", "📊 Boshqaruv", requests.length], ["users", "👥 Baza"], ["bookings", "📋 Bronlar", data.bookings.filter((b) => b.status === "new").length], ["cars", "🚘 Mashinalar"], ["notes", "🔔 Xabarlar", unread], ["settings", "⚙️ Sozlamalar"]];

  return (
    <div className="admin">
      <Header dark={dark} setDark={setDark} user tabs={tabs} tab={tab} setTab={setTab} onLogout={onLogout} />
      <main className="container" key={tab}>
        {tab === "dash" && <>
          <h2 className="gold-text">👑 Admin boshqaruv paneli</h2>
          <div className="stats">
            {[["Foydalanuvchilar", data.users.length], ["So'rovlar", requests.length], ["Bronlar", data.bookings.length], ["Tushum", `$${nf(revenue)}`], ["Tushum (so'mda, joriy kurs)", nf(revenue * data.settings.usdRate)]].map(([l, v]) => (
              <div key={l} className="stat"><small>{l}</small><b>{v}</b></div>
            ))}
          </div>
          <h3>Ruxsat so'rovlari</h3>
          {!requests.length && <p className="empty">Yangi so'rov yo'q</p>}
          <div className="list">{requests.map((u) => (
            <article key={u.id} className="item">
              <div><h3>{u.name}</h3><p className="muted">{u.phone}</p></div>
              <div className="item-actions">
                <button className="btn" onClick={() => act(`/admin/users/${u.id}`, "PATCH", { status: "approved" }, "Ruxsat berildi ✅")}>Ruxsat berish</button>
                <button className="btn danger" onClick={() => act(`/admin/users/${u.id}`, "PATCH", { status: "blocked" }, "Rad etildi")}>Rad etish</button>
              </div>
            </article>
          ))}</div>
        </>}

        {tab === "users" && <>
          <h2>Foydalanuvchilar bazasi</h2>
          <p className="hint">🔒 Parollar hash ko'rinishida saqlanadi, ularni o'qib bo'lmaydi. Mijoz unutgan bo'lsa, vaqtinchalik parol yarating.</p>
          <input className="search" type="search" placeholder="Ism, telefon yoki email..." value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="table-wrap"><table>
            <thead><tr><th>Ism</th><th>Telefon</th><th>Email</th><th>Parol</th><th>Holat</th><th>Ro'yxatdan o'tgan</th><th>Oxirgi kirish</th><th>Amallar</th></tr></thead>
            <tbody>{users.map((u) => (
              <tr key={u.id}>
                <td>{u.name}</td><td>{u.phone}</td><td>{u.email || "—"}</td>
                <td><button className="chip" onClick={async () => {
                  if (!window.confirm(`${u.name} uchun vaqtinchalik parol yaratilsinmi? Eski paroli ishlamay qoladi.`)) return;
                  try {
                    const { password } = await api(`/admin/users/${u.id}/temp-password`, "POST", {});
                    setTemp({ name: u.name, phone: u.phone, password });
                    load();
                  } catch (e) { toast(e.message); }
                }}>🔑 Vaqtinchalik parol</button>{u.mustChange && <small className="muted"> almashtirilmagan</small>}</td>
                <td><span className={`status ${u.status}`}>{STATUS[u.status]}</span></td>
                <td>{new Date(u.createdAt).toLocaleString("ru-RU")}</td>
                <td>{new Date(u.lastLogin).toLocaleString("ru-RU")}</td>
                <td className="cell-actions">
                  {u.status !== "approved" && <button className="chip" onClick={() => act(`/admin/users/${u.id}`, "PATCH", { status: "approved" })}>Ruxsat</button>}
                  {u.status !== "blocked" && <button className="chip" onClick={() => act(`/admin/users/${u.id}`, "PATCH", { status: "blocked" })}>Bloklash</button>}
                  <button className="chip" onClick={() => window.confirm(`${u.name} o'chirilsinmi?`) && act(`/admin/users/${u.id}`, "DELETE", null, "O'chirildi")}>🗑</button>
                </td>
              </tr>
            ))}</tbody>
          </table></div>
        </>}

        {tab === "bookings" && <>
          <h2>Barcha bronlar</h2>
          {!data.bookings.length && <p className="empty">Bron yo'q</p>}
          <div className="list">{data.bookings.map((b) => (
            <article key={b.id} className="item">
              <div>
                <h3>{b.carName}</h3>
                <p className="muted">{userName(b.userId)}</p>
                <p className="muted">{b.startDate} → {b.endDate} · {b.delivery ? "🚚 " + b.address : "🏁 O'zi oladi"}</p>
                <b>${nf(b.totalUsd)}</b> · {nf(b.totalUzs)} so'm
              </div>
              <div className="item-actions">
                <span className={`status ${b.status}`}>{STATUS[b.status]}</span>
                {b.status === "new" && <button className="btn" onClick={() => act(`/admin/bookings/${b.id}`, "PATCH", { status: "confirmed" })}>Tasdiqlash</button>}
                {b.status === "confirmed" && <button className="btn" onClick={() => act(`/admin/bookings/${b.id}`, "PATCH", { status: "done" })}>Yakunlash</button>}
                {["new", "confirmed"].includes(b.status) && <button className="btn danger" onClick={() => act(`/admin/bookings/${b.id}`, "PATCH", { status: "cancelled" })}>Bekor qilish</button>}
              </div>
            </article>
          ))}</div>
        </>}

        {tab === "cars" && <>
          <h2>Mashinalar</h2>
          <form className="item form-row" onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            if (await act("/admin/cars", "POST", Object.fromEntries(new FormData(form)), "Mashina qo'shildi")) form.reset();
          }}>
            <input name="name" placeholder="Yangi mashina nomi" />
            <input name="priceUsd" type="number" min="1" placeholder="$ / kun" />
            <select name="category"><option>Sedan</option><option>Hatchback</option><option>Krossover</option><option>SUV</option><option>Miniven</option></select>
            <select name="tier"><option value="premium">Premium</option><option value="ekonom">Ekonom</option></select>
            <button className="btn">+ Qo'shish</button>
          </form>
          <div className="grid">{data.cars.map((c) => (
            <form key={c.id} className="card" onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              act(`/admin/cars/${c.id}`, "PATCH", { priceUsd: f.get("priceUsd"), image: f.get("image") });
            }}>
              <CarArt car={c} />
              <h3>{c.name}</h3>
              <label className="field">Narx ($ / kun)<input name="priceUsd" type="number" min="1" defaultValue={c.priceUsd} /></label>
              <label className="field">Rasm manzili<input name="image" placeholder="/cars/malibu.jpg" defaultValue={c.image} /></label>
              <button className="btn wide">Saqlash</button>
              <button type="button" className="btn ghost wide" onClick={() => act(`/admin/cars/${c.id}`, "PATCH", { available: !c.available })}>{c.available ? "✅ Mavjud (o'chirish)" : "⛔ Yopiq (yoqish)"}</button>
            </form>
          ))}</div>
        </>}

        {tab === "notes" && <>
          <h2>Xabarnomalar</h2>
          {unread > 0 && <button className="btn" onClick={() => act("/admin/notifications/read", "POST", {})}>Hammasini o'qildi qilish</button>}
          {!data.notifications.length && <p className="empty">Xabar yo'q</p>}
          <div className="list">{data.notifications.map((n) => (
            <article key={n.id} className={n.read ? "item" : "item unread"}>
              <p className="pre">{n.message}</p><small className="muted">{new Date(n.createdAt).toLocaleString("ru-RU")}</small>
            </article>
          ))}</div>
        </>}

        {tab === "settings" && <>
          <h2>Sozlamalar</h2>
          <form className="card narrow" onSubmit={(e) => {
            e.preventDefault();
            act("/admin/settings", "PATCH", Object.fromEntries(new FormData(e.currentTarget)));
          }}>
            <label className="field">Yetkazib berish narxi ($)<input name="deliveryFeeUsd" type="number" min="0" defaultValue={data.settings.deliveryFeeUsd} /></label>
            <label className="field">Olib ketish manzili<input name="pickupAddress" defaultValue={data.settings.pickupAddress} /></label>
            <button className="btn wide">Saqlash</button>
            <p className="muted">Bot: {data.settings.botUsername ? "@" + data.settings.botUsername : "ulanmagan"} · Admin chati: {data.settings.telegramLinked ? "ulangan ✅" : "ulanmagan"}</p>
          </form>
        </>}
      </main>
      {temp && (
        <Modal onClose={closeTemp}>
          <div className="success">
            <h2>🔑 Vaqtinchalik parol</h2>
            <p>{temp.name} · {temp.phone}</p>
            <p className="temp-code">{temp.password}</p>
            <button className="btn wide" onClick={() => navigator.clipboard?.writeText(temp.password).then(() => toast("Nusxalandi ✅"), () => toast("Nusxalab bo'lmadi, qo'lda yozib oling"))}>📋 Nusxalash</button>
            <p className="hint">Bu parol faqat hozir ko'rsatiladi va 24 soat amal qiladi. Uni faqat akkaunt egasiga ayting. Mijoz kirgach, yangi parol o'rnatadi.</p>
          </div>
        </Modal>
      )}
    </div>
  );
}

/* ---------- asosiy ilova ---------- */
export default function App() {
  const [dark, setDark] = useState(() => store.get("theme") !== "light");
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [screen, setScreen] = useState("auth"); // birinchi kirishda login oynasi
  const [auth, setAuth] = useState({ mode: "login", notice: "" });
  const [tab, setTab] = useState("cars");
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [selected, setSelected] = useState(null);
  const [wanted, setWanted] = useState(null);
  const [version, setVersion] = useState(0);
  const [message, setMessage] = useState("");
  const timer = useRef();

  const toast = useCallback((m) => {
    setMessage(m);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(""), 4000);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    store.set("theme", dark ? "dark" : "light");
  }, [dark]);

  useEffect(() => {
    if (!store.get("token")) return setReady(true);
    api("/me").then((d) => { setUser(d.user); setScreen("app"); })
      .catch((e) => e.status === 401 && store.set("token", ""))
      .finally(() => setReady(true));
  }, []);

  const loadCars = useCallback(() => api("/cars").then((d) => { setData(d); setLoadError(""); }).catch((e) => setLoadError(e.message)), []);
  useEffect(() => { loadCars(); const t = setInterval(loadCars, 15000); return () => clearInterval(t); }, [loadCars]);

  const logout = useCallback(() => {
    api("/logout", "POST", {}).catch(() => {});
    store.set("token", "");
    setUser(null); setTab("cars"); setSelected(null); setWanted(null);
    setAuth({ mode: "login", notice: "" }); setScreen("auth");
  }, []);

  // foydalanuvchi holatini kuzatish (ruxsat berildi / bloklandi)
  useEffect(() => {
    if (!user || user.role === "admin") return;
    const t = setInterval(() => api("/me").then(({ user: u }) => {
      if (u.status === "blocked") { toast("Akkauntingiz bloklandi"); logout(); }
      else if (u.status !== user.status) { setUser(u); if (u.status === "approved") toast("🎉 Admin ruxsat berdi!"); }
    }).catch((e) => e.status === 401 && logout()), 4000);
    return () => clearInterval(t);
  }, [user, logout, toast]);

  // ro'yxatdan o'tgach, tanlangan mashina ochiladi
  useEffect(() => {
    if (wanted && user?.status === "approved" && !user.mustChange) { setSelected(wanted); setWanted(null); }
  }, [wanted, user]);

  function selectCar(car) {
    if (!user) {
      setWanted(car);
      setAuth({ mode: "register", notice: `"${car.name}" mashinasini ko'rish uchun avval ro'yxatdan o'ting` });
      setScreen("auth");
    } else if (user.status !== "approved") toast("⏳ Admin ruxsatini kuting");
    else setSelected(car);
  }

  let page;
  if (!ready) page = <div className="loader" />;
  else if (screen === "auth") page = (
    <Auth key={auth.mode} initialMode={auth.mode} notice={auth.notice} dark={dark} setDark={setDark}
      onDone={(u) => { setUser(u); setScreen("app"); }}
      onGuest={() => { setWanted(null); setScreen("app"); }} />
  );
  else if (user?.mustChange) page = <ChangePassword onDone={(u) => { setUser(u); toast("Parol yangilandi ✅"); }} onLogout={logout} />;
  else if (user?.role === "admin") page = <Admin dark={dark} setDark={setDark} onLogout={logout} toast={toast} />;
  else page = (
    <>
      <Header dark={dark} setDark={setDark} user={user} onLogout={logout}
        onLogin={() => { setAuth({ mode: "login", notice: "" }); setScreen("auth"); }}
        tabs={user?.status === "approved" ? [["cars", "Mashinalar"], ["my", "Bronlarim"]] : [["cars", "Mashinalar"]]}
        tab={tab} setTab={setTab} />
      <main className="container">
        {user?.status === "pending" && <div className="banner">⏳ So'rovingiz adminga yuborildi. Ruxsat berilgach, bron qilishingiz mumkin.</div>}
        {tab === "my" && user ? <MyBookings version={version} toast={toast} />
          : data ? <Catalog data={data} onSelect={selectCar} />
          : loadError ? <p className="error">{loadError}</p> : <div className="loader" />}
      </main>
      {selected && data && <Booking car={selected} data={data} onClose={() => setSelected(null)} onBooked={() => setVersion((v) => v + 1)} />}
      <footer>© {new Date().getFullYear()} <span className="gold-text">Golden Cars Rent</span> · by Abdulaziz</footer>
    </>
  );

  return <>{page}{message && <div className="toast" role="status">{message}</div>}<TireTrail /></>;
}
