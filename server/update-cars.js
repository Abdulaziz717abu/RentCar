// Damas va Labo'ni o'chiradi, Matiz'ni saqlaydi va suratlarni ulaydi. Foydalanuvchi va bronlarga tegmaydi.
// Avval serverni to'xtating, keyin: node server/update-cars.js
const fs = require("fs");
const path = require("path");
const file = path.join(__dirname, "db.json");
const db = JSON.parse(fs.readFileSync(file, "utf8"));

const remove = ["Chevrolet Damas", "Chevrolet Labo"];
// public/cars/ papkasidagi o'zingizning rasmlaringiz
const local = {
  "Chevrolet Matiz": "matiz", "Daewoo Nexia 2": "nexia", "Chevrolet Cobalt": "cobalt", "Chevrolet Lacetti": "lacetti",
  "Chevrolet Spark": "spark", "Chevrolet Malibu": "malibu", "Chevrolet Tracker": "tracker", "Chevrolet Captiva": "captiva", "Chevrolet Tahoe": "tahoe",
  "Chevrolet Onix": "onix", "Chevrolet Monza": "monza", "Chevrolet Equinox": "equinox", "Chevrolet Trailblazer": "trailblazer", "Chevrolet Traverse": "traverse",
};
const photos = {
  "Chevrolet Cobalt": "Chevrolet Cobalt, Toshkent.jpg",
  "Chevrolet Lacetti": "2020-2024 Chevrolet Lacetti sedan silver front.jpg",
  "Chevrolet Spark": "Chevrolet Spark front 20100601.jpg",
  "Chevrolet Onix": "Chevrolet Onix (second generation, front view).jpg",
  "Chevrolet Monza": "2023 SAIC-GM-Chevrolet Monza (facelift, front).jpg",
  "Chevrolet Tracker": "Chevrolet Tracker 2021 (front) (cropped).png",
  "Chevrolet Captiva": "2022 Chevrolet Captiva (Mexico) front view.png",
  "Chevrolet Equinox": "2022 Chevrolet Equinox LT (facelift), front 7.2.22.jpg",
  "Chevrolet Malibu": "2019 Chevrolet Malibu (facelift) LT, front 10.19.19.jpg",
  "Chevrolet Trailblazer": "2021 Chevrolet TrailBlazer RS AWD, front 7.11.20.jpg",
  "Chevrolet Traverse": "2022 Chevrolet Traverse LT True North Edition in Silver Sage Metallic, Front Left, 07-31-2022.jpg",
  "Chevrolet Tahoe": "2021 Chevrolet Tahoe High Country, front 12.24.20.jpg",
};

db.cars = db.cars.filter((c) => !remove.includes(c.name));
// Lacetti Gentra o'rnini oladi (narxi va guruhi bilan)
const gentra = db.cars.find((c) => c.name === "Chevrolet Gentra");
if (gentra) {
  const lacetti = db.cars.find((c) => c.name === "Chevrolet Lacetti");
  if (lacetti) {
    Object.assign(lacetti, { priceUsd: gentra.priceUsd, tier: gentra.tier });
    db.cars = db.cars.filter((c) => c !== gentra);
  } else {
    Object.assign(gentra, { name: "Chevrolet Lacetti", image: "" });
  }
}
const nexia = db.cars.find((c) => c.name === "Chevrolet Nexia 3");
if (nexia && !db.cars.some((c) => c.name === "Daewoo Nexia 2")) nexia.name = "Daewoo Nexia 2";
// yangi mashinalar (narxini admin panelda o'zgartirasiz)
function addCar(name, tier, priceUsd, gear, image, extra = {}) {
  if (db.cars.some((c) => c.name === name)) return;
  db.cars.push({ id: Math.max(0, ...db.cars.map((c) => c.id)) + 1, name, category: "Sedan", tier, priceUsd, seats: 5, gear, fuel: "Benzin", image, available: true, ...extra });
}
addCar("Chevrolet Nexia 3", "ekonom", 27, "Mexanika", "/cars/nexia3.jpg");
addCar("Chevrolet Epica", "premium", 40, "Avtomat", "/cars/epica.jpg");
addCar("BYD Seagull", "ekonom", 35, "Avtomat", "/cars/byd-seagull.jpg", { category: "Hatchback", seats: 4, fuel: "Elektr" });
addCar("BYD Chazor", "premium", 50, "Avtomat", "/cars/byd-chazor.jpg", { fuel: "Gibrid" });
addCar("Kia Sonet", "premium", 50, "Avtomat", "/cars/kia-sonet.jpg", { category: "Krossover" });
addCar("Kia K5", "premium", 80, "Avtomat", "/cars/kia-k5.jpg");
addCar("BYD Han L", "premium", 120, "Avtomat", "/cars/byd-han.jpg", { fuel: "Elektr" });
addCar("BYD Tang", "premium", 130, "Avtomat", "/cars/byd-tang.jpg", { category: "SUV", seats: 7, fuel: "Elektr" });
if (!db.cars.some((c) => c.name === "Chevrolet Matiz")) {
  const id = db.cars.some((c) => c.id === 1) ? Math.max(...db.cars.map((c) => c.id)) + 1 : 1;
  db.cars.push({ id, name: "Chevrolet Matiz", category: "Hatchback", tier: "ekonom", priceUsd: 18, seats: 4, gear: "Mexanika", fuel: "Benzin", image: "", available: true });
}
for (const car of db.cars) {
  // Commons havolasi o'zingizning rasmingizga almashtiriladi
  if (local[car.name] && (!car.image || car.image.startsWith("https://commons.wikimedia.org/"))) car.image = "/cars/" + local[car.name] + ".jpg";
  // admin o'zi qo'ygan rasm saqlanib qoladi
  if (!car.image && photos[car.name]) {
    car.image = "https://commons.wikimedia.org/wiki/Special:FilePath/" + encodeURIComponent(photos[car.name].replace(/ /g, "_")) + "?width=960";
  }
}
fs.writeFileSync(file, JSON.stringify(db, null, 2));
console.log("Tayyor. Mashinalar soni:", db.cars.length);
