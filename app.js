// app.js
let cart = [];

const formatRp = (n) => "Rp " + Number(n || 0).toLocaleString("id-ID");

function showTab(tab) {
  ["kasir", "produk", "laporan"].forEach((id) => {
    document.getElementById("tab-" + id).classList.toggle("hidden", id !== tab);
  });
  if (tab === "kasir") renderCashierProducts();
  if (tab === "produk") renderProductTable();
  if (tab === "laporan") renderReports();
}

// --- KASIR ---
async function renderCashierProducts() {
  const q = document.getElementById("search-product").value.toLowerCase();
  const products = await db.products.toArray();
  const filtered = products.filter(p => p.name.toLowerCase().includes(q) || (p.sku || "").toLowerCase().includes(q));

  const grid = document.getElementById("product-grid");
  grid.innerHTML = filtered.map(p => `
    <button onclick="addToCart(${p.id})" class="bg-white p-3 rounded-xl shadow text-left hover:ring-2 hover:ring-blue-500 transition">
      <div class="font-bold text-sm line-clamp-2">${p.name}</div>
      <div class="text-blue-600 font-bold mt-1">${formatRp(p.sellPrice)}</div>
      <div class="text-xs text-slate-500 mt-1">Stok: ${p.stock}</div>
    </button>
  `).join("");
}

async function addToCart(productId) {
  const product = await db.products.get(productId);
  if (!product || product.stock <= 0) return alert("Stok habis!");

  const existing = cart.find(item => item.id === product.id);
  if (existing) {
    if (existing.qty >= product.stock) return alert("Melebihi stok tersedia!");
    existing.qty++;
  } else {
    cart.push({ id: product.id, name: product.name, sellPrice: product.sellPrice, buyPrice: product.buyPrice, qty: 1 });
  }
  renderCart();
}

function renderCart() {
  const container = document.getElementById("cart-items");
  let total = 0;
  container.innerHTML = cart.map((item, idx) => {
    const subtotal = item.sellPrice * item.qty;
    total += subtotal;
    return `
      <div class="flex justify-between items-center border-b pb-2">
        <div>
          <div class="font-semibold">${item.name}</div>
          <div class="text-xs text-slate-500">${item.qty} x ${formatRp(item.sellPrice)}</div>
        </div>
        <div class="flex items-center gap-2">
          <span class="font-semibold">${formatRp(subtotal)}</span>
          <button onclick="removeFromCart(${idx})" class="text-red-500 font-bold px-1">×</button>
        </div>
      </div>
    `;
  }).join("");
  document.getElementById("cart-total").textContent = formatRp(total);
  calculateChange();
}

function removeFromCart(idx) {
  cart.splice(idx, 1);
  renderCart();
}

function calculateChange() {
  const total = cart.reduce((sum, i) => sum + i.sellPrice * i.qty, 0);
  const cash = Number(document.getElementById("cash-input").value || 0);
  document.getElementById("change-output").textContent = formatRp(Math.max(0, cash - total));
}

async function checkout() {
  if (cart.length === 0) return alert("Keranjang masih kosong!");
  const total = cart.reduce((sum, i) => sum + i.sellPrice * i.qty, 0);
  const cash = Number(document.getElementById("cash-input").value || 0);
  if (cash < total) return alert("Uang tunai kurang!");

  const invoiceNo = "INV-" + Date.now().toString().slice(-6);
  const txId = await db.transactions.add({
    invoiceNo,
    date: new Date().toISOString(),
    total,
    cash,
    change: cash - total,
    paymentMethod: "Tunai"
  });

  // Simpan detail & kurangi stok
  for (const item of cart) {
    await db.transactionItems.add({
      transactionId: txId,
      productId: item.id,
      productName: item.name,
      qty: item.qty,
      price: item.sellPrice,
      buyPrice: item.buyPrice,
      subtotal: item.sellPrice * item.qty
    });
    const prod = await db.products.get(item.id);
    await db.products.update(item.id, { stock: prod.stock - item.qty });
  }

  printReceipt(invoiceNo, cart, total, cash, cash - total);
  cart = [];
  document.getElementById("cash-input").value = "";
  renderCart();
  renderCashierProducts();
}

function printReceipt(invoiceNo, items, total, cash, change) {
  const receipt = document.getElementById("receipt-area");
  receipt.innerHTML = `
    <div style="text-align:center; font-weight:bold;">TOKO SAYA</div>
    <div style="text-align:center; margin-bottom:8px;">No: ${invoiceNo}<br>${new Date().toLocaleString("id-ID")}</div>
    <hr>
    ${items.map(i => `<div>${i.name}<br>${i.qty} x ${i.sellPrice} = ${i.qty * i.sellPrice}</div>`).join("")}
    <hr>
    <div>Total: ${formatRp(total)}</div>
    <div>Tunai: ${formatRp(cash)}</div>
    <div>Kembali: ${formatRp(change)}</div>
    <div style="text-align:center; margin-top:8px;">Terima Kasih!</div>
  `;
  receipt.classList.remove("hidden");
  window.print();
  receipt.classList.add("hidden");
}

// --- PRODUK ---
async function saveProduct(e) {
  e.preventDefault();
  await db.products.add({
    name: document.getElementById("p-name").value,
    sku: document.getElementById("p-sku").value,
    buyPrice: Number(document.getElementById("p-buy").value),
    sellPrice: Number(document.getElementById("p-sell").value),
    stock: Number(document.getElementById("p-stock").value)
  });
  e.target.reset();
  renderProductTable();
}

async function renderProductTable() {
  const products = await db.products.toArray();
  document.getElementById("product-table-body").innerHTML = products.map(p => `
    <tr class="border-b">
      <td class="p-2 font-medium">${p.name}</td>
      <td class="p-2">${formatRp(p.buyPrice)}</td>
      <td class="p-2">${formatRp(p.sellPrice)}</td>
      <td class="p-2">${p.stock}</td>
      <td class="p-2">
        <button onclick="deleteProduct(${p.id})" class="text-red-600 text-xs hover:underline">Hapus</button>
      </td>
    </tr>
  `).join("");
}

async function deleteProduct(id) {
  if (confirm("Hapus produk ini?")) {
    await db.products.delete(id);
    renderProductTable();
  }
}

// --- LAPORAN & BACKUP ---
async function renderReports() {
  const txs = await db.transactions.toArray();
  const omzet = txs.reduce((s, t) => s + t.total, 0);
  document.getElementById("stat-tx").textContent = txs.length;
  document.getElementById("stat-omzet").textContent = formatRp(omzet);
}

async function exportBackup() {
  const data = {
    products: await db.products.toArray(),
    transactions: await db.transactions.toArray(),
    transactionItems: await db.transactionItems.toArray(),
    exportedAt: new Date().toISOString()
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `backup-pos-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
}

async function importBackup(e) {
  const file = e.target.files[0];
  if (!file) return;
  const text = await file.text();
  const data = JSON.parse(text);

  await db.transaction("rw", db.products, db.transactions, db.transactionItems, async () => {
    await db.products.clear();
    await db.transactions.clear();
    await db.transactionItems.clear();
    if (data.products) await db.products.bulkAdd(data.products);
    if (data.transactions) await db.transactions.bulkAdd(data.transactions);
    if (data.transactionItems) await db.transactionItems.bulkAdd(data.transactionItems);
  });
  alert("Data berhasil direstore!");
  renderReports();
}

// Jalankan awal
renderCashierProducts();
