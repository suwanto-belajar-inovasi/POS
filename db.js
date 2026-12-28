// db.js
const db = new Dexie("POSOfflineDB");

// Versi 1 skema database
db.version(1).stores({
  // ++id = auto increment primary key
  products: "++id, name, sku, category, buyPrice, sellPrice, stock",
  transactions: "++id, invoiceNo, date, total, cash, change, paymentMethod",
  // Menyimpan detail item per transaksi untuk laporan laba kotor
  transactionItems: "++id, transactionId, productId, productName, qty, price, buyPrice, subtotal"
});

// Isi data contoh otomatis saat aplikasi pertama kali dibuka (jika kosong)
db.on("populate", async () => {
  await db.products.bulkAdd([
    { name: "Kopi Susu Gula Aren", sku: "KOP01", category: "Minuman", buyPrice: 8000, sellPrice: 15000, stock: 50 },
    { name: "Indomie Goreng Telur", sku: "MKN01", category: "Makanan", buyPrice: 5000, sellPrice: 10000, stock: 40 },
    { name: "Es Teh Manis", sku: "MIN02", category: "Minuman", buyPrice: 1500, sellPrice: 5000, stock: 100 }
  ]);
});

db.open().catch((err) => {
  console.error("Gagal membuka database:", err);
});
