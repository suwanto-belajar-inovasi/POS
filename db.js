// db.js
const db = new Dexie("POSOfflineProDB");

db.version(1).stores({
  products: "++id, name, sku, category, buyPrice, sellPrice, stock",
  transactions: "++id, invoiceNo, date, subtotal, discount, tax, total, cash, change, paymentMethod",
  transactionItems: "++id, transactionId, productId, productName, qty, price, buyPrice, subtotal",
  settings: "key"
});
// Tambahkan di bawah db.version(1).stores({...});
db.version(2).stores({
  products: "++id, name, sku, category, buyPrice, sellPrice, stock",
  transactions: "++id, invoiceNo, customerName, date, subtotal, discount, tax, total, cash, change, paymentMethod",
  transactionItems: "++id, transactionId, productId, productName, qty, price, buyPrice, subtotal",
  settings: "key"
});
// Seed data awal jika database baru pertama kali dibuat
db.on("populate", async () => {
  await db.settings.bulkAdd([
    { key: "storeName", value: "TOKO BERKAH JAYA" },
    { key: "storeAddress", value: "Jl. Raya Contoh No. 123, Surabaya" },
    { key: "storePhone", value: "0858-9528-3075" },
    { key: "receiptFooter", value: "Barang yang sudah dibeli tidak dapat ditukar/dikembalikan." },
    { key: "taxPercent", value: "0" }
  ]);

  await db.products.bulkAdd([
    { name: "Kopi Susu Gula Aren", sku: "KOP01", category: "Minuman", buyPrice: 8000, sellPrice: 15000, stock: 50 },
    { name: "Es Teh Manis Jumbo", sku: "MIN02", category: "Minuman", buyPrice: 2000, sellPrice: 6000, stock: 80 },
    { name: "Indomie Goreng Spesial", sku: "MKN01", category: "Makanan", buyPrice: 5500, sellPrice: 12000, stock: 40 },
    { name: "Nasi Goreng Kampung", sku: "MKN02", category: "Makanan", buyPrice: 9000, sellPrice: 18000, stock: 25 },
    { name: "Roti Bakar Cokelat", sku: "SNK01", category: "Snack", buyPrice: 6000, sellPrice: 13000, stock: 30 },
    { name: "Keripik Kentang 100g", sku: "SNK02", category: "Snack", buyPrice: 7000, sellPrice: 12000, stock: 60 }
  ]);
});

db.open().catch(err => console.error("Gagal membuka DB:", err));
