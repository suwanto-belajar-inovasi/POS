// app.js
let cart = [];
let paymentMethod = "Tunai";
let storeSettings = {
  storeName: "TOKO SAYA",
  storeAddress: "",
  storePhone: "",
  receiptFooter: "",
  taxPercent: 0,
  qrisPayload: "",
  qrisImage: ""
};
let chartInstance = null;

// Variabel Scanner & Bluetooth Printer
let html5QrCode = null;
let btDevice = null;
let btCharacteristic = null;

const formatRp = (n) => "Rp " + Math.round(Number(n || 0)).toLocaleString("id-ID");

async function initApp() {
  lucide.createIcons();
  await loadSettings();
  showTab("kasir");
}

async function loadSettings() {
  const rows = await db.settings.toArray();
  rows.forEach((r) => (storeSettings[r.key] = r.value));
  document.getElementById("sidebar-store-name").textContent = storeSettings.storeName;
  document.getElementById("mobile-store-name").textContent = storeSettings.storeName;
  document.getElementById("tax-label").textContent = storeSettings.taxPercent || 0;
}

function showTab(tab) {
  document.querySelectorAll(".tab-content").forEach((el) => el.classList.add("hidden"));
  document.getElementById("tab-" + tab).classList.remove("hidden");

  document.querySelectorAll(".nav-btn").forEach((btn) => {
    const active = btn.dataset.tab === tab;
    btn.className = `nav-btn w-full flex items-center gap-3 px-4 py-3 rounded-xl transition ${
      active ? "bg-blue-600 text-white" : "text-slate-300 hover:bg-slate-800"
    }`;
  });
  document.querySelectorAll(".mob-btn").forEach((btn) => {
    const active = btn.dataset.tab === tab;
    btn.className = `mob-btn flex flex-col items-center gap-1 ${
      active ? "text-blue-600" : "text-slate-500"
    }`;
  });

  if (tab === "kasir") renderCashierProducts();
  if (tab === "produk") renderProductTable();
  if (tab === "riwayat") renderHistory();
  if (tab === "laporan") renderReports();
  if (tab === "pengaturan") fillSettingsForm();
  lucide.createIcons();
}

// --- NOTIFIKASI SUARA (TEXT-TO-SPEECH INDONESIA) ---
function speakNotification(text) {
  if (!("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "id-ID";
  utterance.rate = 0.95;
  window.speechSynthesis.speak(utterance);
}

// --- SCAN BARCODE KAMERA (html5-qrcode) ---
function openScannerModal(onScanCallback = null) {
  document.getElementById("scanner-modal").classList.remove("hidden");
  html5QrCode = new Html5Qrcode("qr-reader");
  html5QrCode
    .start(
      { facingMode: "environment" },
      { fps: 10, qrbox: { width: 250, height: 150 } },
      async (decodedText) => {
        await closeScannerModal();
        // Jika dipanggil dari modal Tambah/Edit Produk
        if (typeof onScanCallback === "function") {
          onScanCallback(decodedText);
          speakNotification("Barcode terbaca");
          return;
        }
        // Default: dipanggil dari halaman Kasir
        const products = await db.products.toArray();
        const match = products.find(
          (p) => (p.sku || "").toLowerCase() === decodedText.toLowerCase()
        );
        if (match) {
          await addToCart(match.id);
          speakNotification(match.name + " ditambahkan");
        } else {
          Swal.fire(
            "Tidak Ditemukan",
            `Produk dengan barcode "${decodedText}" belum terdaftar.`,
            "warning"
          );
        }
      },
      () => {}
    )
    .catch(() => {
      closeScannerModal();
      Swal.fire(
        "Kamera Gagal",
        "Pastikan izin kamera diberikan dan akses menggunakan HTTPS.",
        "error"
      );
    });
}

async function closeScannerModal() {
  if (html5QrCode) {
    try {
      await html5QrCode.stop();
    } catch (e) {}
    html5QrCode = null;
  }
  document.getElementById("scanner-modal").classList.add("hidden");
}

// --- BLUETOOTH THERMAL PRINTER 58MM (WEB BLUETOOTH API) ---
async function connectBluetoothPrinter() {
  if (!navigator.bluetooth) {
    return Swal.fire(
      "Tidak Didukung",
      "Browser ini tidak mendukung Web Bluetooth. Gunakan Google Chrome di Android/PC.",
      "warning"
    );
  }
  try {
    btDevice = await navigator.bluetooth.requestDevice({
      filters: [{ services: ["000018f0-0000-1000-8000-00805f9b34fb"] }],
      optionalServices: ["000018f0-0000-1000-8000-00805f9b34fb"]
    });
    const server = await btDevice.gatt.connect();
    const service = await server.getPrimaryService("000018f0-0000-1000-8000-00805f9b34fb");
    btCharacteristic = await service.getCharacteristic("00002af1-0000-1000-8000-00805f9b34fb");

    const name = btDevice.name || "Printer BT";
    document.getElementById("bt-status-desktop").textContent = name;
    document.getElementById("bt-status-mobile").textContent = "Terhubung";
    Swal.fire("Printer Terhubung", `Berhasil terhubung ke ${name}`, "success");
  } catch (err) {
    Swal.fire("Batal / Gagal", "Tidak dapat terhubung ke printer Bluetooth.", "info");
  }
}

async function printViaBluetooth(tx, items) {
  const line = "--------------------------------\n";
  let text = "\x1B\x40"; // Reset ESC/POS
  text += "\x1B\x61\x01"; // Align Center
  text += `${storeSettings.storeName}\n`;
  if (storeSettings.storeAddress) text += `${storeSettings.storeAddress}\n`;
  if (storeSettings.storePhone) text += `${storeSettings.storePhone}\n`;
  text += "\x1B\x61\x00"; // Align Left
  text += line;
  text += `Plg: ${tx.customerName || "Umum"}\n`;
  text += `No: ${tx.invoiceNo}\n`;
  text += `Tgl: ${new Date(tx.date).toLocaleString("id-ID")}\n`;
  text += `Metode: ${tx.paymentMethod}\n`;
  text += line;
  items.forEach((i) => {
    const price = i.price || i.sellPrice;
    text += `${i.name}\n`;
    text += `${i.qty} x ${price.toLocaleString("id-ID")} = ${(i.qty * price).toLocaleString("id-ID")}\n`;
  });
  text += line;
  text += `Subtotal : ${formatRp(tx.subtotal)}\n`;
  if (tx.discount) text += `Diskon   : -${formatRp(tx.discount)}\n`;
  if (tx.tax) text += `Pajak    : ${formatRp(tx.tax)}\n`;
  text += `TOTAL    : ${formatRp(tx.total)}\n`;
  text += `Bayar    : ${formatRp(tx.cash)}\n`;
  text += `Kembali  : ${formatRp(tx.change)}\n`;
  text += line;
  text += "\x1B\x61\x01"; // Center
  text += `${storeSettings.receiptFooter || "Terima Kasih!"}\n\n\n`;

  const encoder = new TextEncoder();
  const data = encoder.encode(text);
  for (let i = 0; i < data.length; i += 100) {
    await btCharacteristic.writeValue(data.slice(i, i + 100));
  }
}

// --- QRIS DINAMIS & GAMBAR QRIS TOKO ---
function crc16ccitt(str) {
  let crc = 0xffff;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
    }
  }
  return (crc & 0xffff).toString(16).toUpperCase().padStart(4, "0");
}

function generateDynamicQris(staticPayload, amount) {
  if (!staticPayload || staticPayload.length < 20) return null;
  let payload = staticPayload.trim().slice(0, -4).replace("010211", "010212");
  const amtStr = String(Math.round(amount));
  const tag54 = "54" + String(amtStr.length).padStart(2, "0") + amtStr;
  const idx = payload.indexOf("5802ID");
  if (idx === -1) return staticPayload;
  const combined = payload.slice(0, idx) + tag54 + payload.slice(idx);
  return combined + crc16ccitt(combined);
}

function renderQrisBox() {
  const { total } = getTotals();
  document.getElementById("qris-amount-label").textContent = formatRp(total);
  const imgEl = document.getElementById("qris-static-img");
  const qrBox = document.getElementById("qris-dynamic-canvas");
  qrBox.innerHTML = "";

  if (storeSettings.qrisPayload && total > 0) {
    imgEl.classList.add("hidden");
    const dynamicStr = generateDynamicQris(storeSettings.qrisPayload, total);
    new QRCode(qrBox, { text: dynamicStr, width: 150, height: 150 });
  } else if (storeSettings.qrisImage) {
    imgEl.src = storeSettings.qrisImage;
    imgEl.classList.remove("hidden");
  } else {
    imgEl.classList.add("hidden");
    qrBox.innerHTML = `<div class="text-[11px] text-slate-400 py-4">Belum ada QRIS. Atur di menu <b>Pengaturan</b>.</div>`;
  }
}

function openQrisModal() {
  const { total } = getTotals();
  Swal.fire({
    title: `QRIS - ${formatRp(total)}`,
    html: `<div id="sw-qris-big" class="flex justify-center my-2"></div>`,
    confirmButtonText: "Tutup",
    didOpen: () => {
      const box = document.getElementById("sw-qris-big");
      if (storeSettings.qrisPayload && total > 0) {
        new QRCode(box, {
          text: generateDynamicQris(storeSettings.qrisPayload, total),
          width: 240,
          height: 240
        });
      } else if (storeSettings.qrisImage) {
        box.innerHTML = `<img src="${storeSettings.qrisImage}" class="max-h-72 rounded-xl border" />`;
      } else {
        box.innerHTML = `<p class="text-sm text-slate-500">QRIS belum diatur di menu Pengaturan.</p>`;
      }
    }
  });
}

async function saveQrisPayload() {
  const val = document.getElementById("set-qris-payload").value.trim();
  await db.settings.put({ key: "qrisPayload", value: val });
  storeSettings.qrisPayload = val;
  Swal.fire("Tersimpan", "String QRIS Dinamis berhasil disimpan.", "success");
}

function uploadQrisImage(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async (e) => {
    const base64 = e.target.result;
    await db.settings.put({ key: "qrisImage", value: base64 });
    storeSettings.qrisImage = base64;
    const prev = document.getElementById("set-qris-preview");
    prev.src = base64;
    prev.classList.remove("hidden");
    Swal.fire("Berhasil", "Gambar QRIS toko tersimpan.", "success");
  };
  reader.readAsDataURL(file);
}

async function removeQrisImage() {
  await db.settings.delete("qrisImage");
  storeSettings.qrisImage = "";
  document.getElementById("set-qris-preview").classList.add("hidden");
}

// --- KASIR ---
async function renderCashierProducts() {
  const q = document.getElementById("search-product").value.toLowerCase();
  const cat = document.getElementById("filter-category").value;
  const products = await db.products.toArray();

  const catSelect = document.getElementById("filter-category");
  const categories = [...new Set(products.map((p) => p.category).filter(Boolean))];
  if (catSelect.options.length - 1 !== categories.length) {
    catSelect.innerHTML =
      `<option value="">Semua Kategori</option>` +
      categories.map((c) => `<option value="${c}">${c}</option>`).join("");
    catSelect.value = cat;
  }

  const filtered = products.filter(
    (p) =>
      (p.name.toLowerCase().includes(q) || (p.sku || "").toLowerCase().includes(q)) &&
      (!cat || p.category === cat)
  );

  document.getElementById("product-grid").innerHTML = filtered
    .map(
      (p) => `
    <button onclick="addToCart(${p.id})" class="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-sm text-left hover:border-blue-500 hover:shadow-md transition flex flex-col justify-between">
      <div>
        <span class="text-[10px] font-semibold px-2 py-0.5 bg-slate-100 text-slate-600 rounded-full">${p.category || "Umum"}</span>
        <div class="font-bold text-sm mt-2 line-clamp-2 text-slate-800">${p.name}</div>
      </div>
      <div class="mt-3 pt-2 border-t border-slate-50 flex justify-between items-end">
        <span class="text-blue-600 font-bold text-sm">${formatRp(p.sellPrice)}</span>
        <span class="text-[11px] font-medium ${p.stock <= 5 ? "text-red-500" : "text-slate-400"}">Stok: ${p.stock}</span>
      </div>
    </button>
  `
    )
    .join("");
}

async function addToCart(id) {
  const p = await db.products.get(id);
  if (!p || p.stock <= 0)
    return Swal.fire("Stok Habis", "Produk ini sedang tidak tersedia.", "warning");
  const item = cart.find((i) => i.id === p.id);
  if (item) {
    if (item.qty >= p.stock)
      return Swal.fire("Batas Stok", "Jumlah melebihi stok tersedia.", "info");
    item.qty++;
  } else {
    cart.push({
      id: p.id,
      name: p.name,
      sellPrice: p.sellPrice,
      buyPrice: p.buyPrice,
      qty: 1
    });
  }
  renderCart();
}

function updateQty(idx, delta) {
  cart[idx].qty += delta;
  if (cart[idx].qty <= 0) cart.splice(idx, 1);
  renderCart();
}

function getTotals() {
  const subtotal = cart.reduce((s, i) => s + i.sellPrice * i.qty, 0);
  const discount = Number(document.getElementById("discount-input").value || 0);
  const taxable = Math.max(0, subtotal - discount);
  const tax = Math.round(taxable * (Number(storeSettings.taxPercent || 0) / 100));
  return { subtotal, discount, tax, total: taxable + tax };
}

function renderCart() {
  const container = document.getElementById("cart-items");
  if (cart.length === 0) {
    container.innerHTML = `<div class="text-center text-slate-400 py-8 text-xs">Keranjang masih kosong</div>`;
  } else {
    container.innerHTML = cart
      .map(
        (item, idx) => `
      <div class="flex justify-between items-center gap-2">
        <div class="flex-1 min-w-0">
          <div class="font-semibold text-xs truncate">${item.name}</div>
          <div class="text-[11px] text-slate-500">${formatRp(item.sellPrice)}</div>
        </div>
        <div class="flex items-center gap-1.5 bg-slate-100 rounded-lg p-1">
          <button onclick="updateQty(${idx}, -1)" class="w-6 h-6 bg-white rounded shadow-sm font-bold text-xs">-</button>
          <span class="w-5 text-center text-xs font-bold">${item.qty}</span>
          <button onclick="updateQty(${idx}, 1)" class="w-6 h-6 bg-white rounded shadow-sm font-bold text-xs">+</button>
        </div>
      </div>
    `
      )
      .join("");
  }

  const { subtotal, tax, total } = getTotals();
  document.getElementById("cart-subtotal").textContent = formatRp(subtotal);
  document.getElementById("cart-tax").textContent = formatRp(tax);
  document.getElementById("cart-total").textContent = formatRp(total);
  calculateChange();
  if (paymentMethod === "QRIS") renderQrisBox();
}

function setPaymentMethod(method) {
  paymentMethod = method;
  document.querySelectorAll(".pay-btn").forEach((b) => {
    const active = b.dataset.method === method;
    b.className = `pay-btn py-2 rounded-lg border text-xs font-semibold ${
      active
        ? "bg-blue-600 text-white border-blue-600"
        : "bg-white text-slate-600 border-slate-200"
    }`;
  });
  document.getElementById("cash-section").classList.toggle("hidden", method !== "Tunai");
  document.getElementById("qris-section").classList.toggle("hidden", method !== "QRIS");
  if (method === "QRIS") renderQrisBox();
}

function setExactCash() {
  document.getElementById("cash-input").value = getTotals().total;
  calculateChange();
}

function calculateChange() {
  const { total } = getTotals();
  const cash = Number(document.getElementById("cash-input").value || 0);
  document.getElementById("change-output").textContent = formatRp(Math.max(0, cash - total));
}

function clearCart() {
  cart = [];
  document.getElementById("customer-name").value = "";
  document.getElementById("discount-input").value = 0;
  document.getElementById("cash-input").value = "";
  renderCart();
}

async function checkout() {
  if (cart.length === 0)
    return Swal.fire("Keranjang Kosong", "Pilih produk terlebih dahulu.", "warning");
  const { subtotal, discount, tax, total } = getTotals();
  const cash =
    paymentMethod === "Tunai" ? Number(document.getElementById("cash-input").value || 0) : total;
  if (paymentMethod === "Tunai" && cash < total)
    return Swal.fire("Pembayaran Kurang", "Uang tunai lebih kecil dari total tagihan.", "error");

  const customerName = document.getElementById("customer-name").value.trim() || "Umum";
  const invoiceNo = "INV-" + Date.now().toString().slice(-6);
  const tx = {
    invoiceNo,
    customerName,
    date: new Date().toISOString(),
    subtotal,
    discount,
    tax,
    total,
    cash,
    change: cash - total,
    paymentMethod
  };
  const txId = await db.transactions.add(tx);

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
    if (prod) await db.products.update(item.id, { stock: Math.max(0, prod.stock - item.qty) });
  }

  speakNotification(
    `Pembayaran ${paymentMethod} atas nama ${customerName} sebesar ${total.toLocaleString("id-ID")} rupiah berhasil diterima`
  );

  if (btCharacteristic) {
    await printViaBluetooth(tx, cart);
  } else {
    printReceiptFallback(tx, cart);
  }

  clearCart();
  renderCashierProducts();
  Swal.fire({
    icon: "success",
    title: "Pembayaran Sukses",
    text: `${invoiceNo} - ${customerName} (${paymentMethod})`,
    timer: 1800,
    showConfirmButton: false
  });
}

function printReceiptFallback(tx, items) {
  const area = document.getElementById("receipt-area");
  area.innerHTML = `
    <div style="text-align:center;">
      <div style="font-weight:bold; font-size:13px;">${storeSettings.storeName}</div>
      <div>${storeSettings.storeAddress}</div>
      <div>${storeSettings.storePhone}</div>
    </div>
    <hr style="border:none; border-top:1px dashed #000; margin:6px 0;">
    <div>No: ${tx.invoiceNo}<br>Plg: ${tx.customerName || "Umum"}<br>Tgl: ${new Date(tx.date).toLocaleString("id-ID")}<br>Bayar: ${tx.paymentMethod}</div>
    <hr style="border:none; border-top:1px dashed #000; margin:6px 0;">
    ${items
      .map(
        (i) =>
          `<div>${i.name}<br>${i.qty} x ${(i.price || i.sellPrice).toLocaleString("id-ID")} = ${(
            i.qty * (i.price || i.sellPrice)
          ).toLocaleString("id-ID")}</div>`
      )
      .join("")}
    <hr style="border:none; border-top:1px dashed #000; margin:6px 0;">
    <div>Subtotal: ${formatRp(tx.subtotal)}</div>
    ${tx.discount ? `<div>Diskon: -${formatRp(tx.discount)}</div>` : ""}
    ${tx.tax ? `<div>Pajak: ${formatRp(tx.tax)}</div>` : ""}
    <div style="font-weight:bold;">Total: ${formatRp(tx.total)}</div>
    <div>Bayar: ${formatRp(tx.cash)}</div>
    <div>Kembali: ${formatRp(tx.change)}</div>
    <div style="text-align:center; margin-top:8px;">${storeSettings.receiptFooter}</div>
  `;
  window.print();
}

// --- PRODUK & IMPORT EXCEL/CSV ---
function downloadProductTemplate() {
  const sampleData = [
    {
      "Nama Produk": "Air Mineral 600ml",
      "SKU": "MIN01",
      "Kategori": "Minuman",
      "Harga Modal": 2500,
      "Harga Jual": 5000,
      "Stok": 100
    },
    {
      "Nama Produk": "Roti Tawar",
      "SKU": "SNK03",
      "Kategori": "Snack",
      "Harga Modal": 10000,
      "Harga Jual": 15000,
      "Stok": 20
    }
  ];
  const worksheet = XLSX.utils.json_to_sheet(sampleData);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Template Produk");
  XLSX.writeFile(workbook, "template-produk-pos.xlsx");
}

async function importProductsExcel(event) {
  const file = event.target.files[0];
  if (!file) return;

  try {
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: "array" });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(sheet);

    const newProducts = rows
      .filter((r) => r["Nama Produk"] || r.name || r.Nama)
      .map((r) => ({
        name: String(r["Nama Produk"] || r.name || r.Nama).trim(),
        sku: String(r.SKU || r.sku || r.Barcode || "").trim(),
        category: String(r.Kategori || r.category || "Umum").trim(),
        buyPrice: Number(r["Harga Modal"] || r.buyPrice || r.Modal || 0),
        sellPrice: Number(r["Harga Jual"] || r.sellPrice || r.Jual || 0),
        stock: Number(r.Stok || r.stock || 0)
      }));

    if (newProducts.length === 0) {
      return Swal.fire("Kosong", "Tidak ada data produk valid yang ditemukan di file Excel.", "warning");
    }

    await db.products.bulkAdd(newProducts);
    renderProductTable();
    renderCashierProducts();
    Swal.fire("Berhasil", `${newProducts.length} produk berhasil diimport dari Excel!`, "success");
  } catch (err) {
    Swal.fire("Gagal Import", "Pastikan file berformat Excel (.xlsx/.xls) sesuai template.", "error");
  }
  event.target.value = "";
}

async function openProductModal(id = null) {
  const p = id
    ? await db.products.get(id)
    : { name: "", sku: "", category: "Umum", buyPrice: "", sellPrice: "", stock: "" };

  const { value: formValues } = await Swal.fire({
    title: id ? "Edit Produk" : "Tambah Produk",
    html: `
      <div class="space-y-2.5 text-left mt-2">
        <input id="sw-name" class="w-full p-2.5 border rounded-xl text-sm" placeholder="Nama Produk" value="${p.name}">
        <div class="flex gap-2">
          <input id="sw-sku" class="flex-1 p-2.5 border rounded-xl text-sm" placeholder="SKU / Barcode" value="${p.sku || ""}">
          <button type="button" onclick="scanBarcodeForProduct()" class="bg-slate-900 hover:bg-slate-800 text-white px-3.5 rounded-xl text-xs font-semibold shrink-0">
            Scan
          </button>
        </div>
        <input id="sw-cat" class="w-full p-2.5 border rounded-xl text-sm" placeholder="Kategori (cth: Minuman)" value="${p.category || ""}">
        <div class="grid grid-cols-2 gap-2">
          <input id="sw-buy" type="number" class="w-full p-2.5 border rounded-xl text-sm" placeholder="Harga Modal" value="${p.buyPrice}">
          <input id="sw-sell" type="number" class="w-full p-2.5 border rounded-xl text-sm" placeholder="Harga Jual" value="${p.sellPrice}">
        </div>
        <input id="sw-stock" type="number" class="w-full p-2.5 border rounded-xl text-sm" placeholder="Stok" value="${p.stock}">
      </div>
    `,
    focusConfirm: false,
    showCancelButton: true,
    confirmButtonText: "Simpan",
    cancelButtonText: "Batal",
    preConfirm: () => ({
      name: document.getElementById("sw-name").value.trim(),
      sku: document.getElementById("sw-sku").value.trim(),
      category: document.getElementById("sw-cat").value.trim() || "Umum",
      buyPrice: Number(document.getElementById("sw-buy").value),
      sellPrice: Number(document.getElementById("sw-sell").value),
      stock: Number(document.getElementById("sw-stock").value)
    })
  });

  if (formValues && formValues.name) {
    if (id) await db.products.update(id, formValues);
    else await db.products.add(formValues);
    renderProductTable();
  }
}

function scanBarcodeForProduct() {
  openScannerModal((decodedText) => {
    const skuInput = document.getElementById("sw-sku");
    if (skuInput) skuInput.value = decodedText;
  });
}

async function renderProductTable() {
  const products = await db.products.toArray();
  document.getElementById("product-table-body").innerHTML = products
    .map(
      (p) => `
    <tr class="hover:bg-slate-50">
      <td class="p-3.5 font-semibold">${p.name} <div class="text-xs text-slate-400 font-normal">${p.sku || "-"}</div></td>
      <td class="p-3.5"><span class="text-xs bg-slate-100 px-2 py-1 rounded-full">${p.category}</span></td>
      <td class="p-3.5">${formatRp(p.buyPrice)}</td>
      <td class="p-3.5 font-semibold text-blue-600">${formatRp(p.sellPrice)}</td>
      <td class="p-3.5 font-bold ${p.stock <= 5 ? "text-red-500" : ""}">${p.stock}</td>
      <td class="p-3.5 text-right space-x-2">
        <button onclick="openProductModal(${p.id})" class="text-blue-600 hover:underline text-xs font-semibold">Edit</button>
        <button onclick="deleteProduct(${p.id})" class="text-red-500 hover:underline text-xs font-semibold">Hapus</button>
      </td>
    </tr>
  `
    )
    .join("");
}

async function deleteProduct(id) {
  const res = await Swal.fire({
    title: "Hapus produk?",
    icon: "warning",
    showCancelButton: true,
    confirmButtonColor: "#ef4444",
    confirmButtonText: "Hapus"
  });
  if (res.isConfirmed) {
    await db.products.delete(id);
    renderProductTable();
  }
}

// --- RIWAYAT & EXPORT CSV ---
let historyPeriod = "all"; // all | today | week | month | year
let historyPage = 1;
let historyLimit = 10;

function setHistoryPeriod(period) {
  historyPeriod = period;
  historyPage = 1;
  renderHistory();
}

function changeHistoryLimit() {
  historyLimit = Number(document.getElementById("history-limit").value);
  historyPage = 1;
  renderHistory();
}

function changeHistoryPage(delta) {
  historyPage += delta;
  renderHistory();
}

async function renderHistory() {
  document.querySelectorAll(".hist-period-btn").forEach((btn) => {
    const active = btn.dataset.period === historyPeriod;
    btn.className = `hist-period-btn shrink-0 px-3 py-1.5 rounded-lg transition ${
      active ? "bg-white text-blue-600 shadow-sm" : "text-slate-600 hover:text-slate-900"
    }`;
  });

  const q = (document.getElementById("history-search")?.value || "").toLowerCase().trim();
  let txs = (await db.transactions.toArray()).reverse();

  if (historyPeriod !== "all") {
    const { currStart, currEnd } = getDateRanges(historyPeriod);
    txs = txs.filter((t) => {
      const d = new Date(t.date);
      return d >= currStart && d <= endOfDayFix(currEnd);
    });
  }

  if (q) {
    txs = txs.filter(
      (t) =>
        (t.invoiceNo || "").toLowerCase().includes(q) ||
        (t.customerName || "umum").toLowerCase().includes(q)
    );
  }

  // Ringkasan sesuai filter aktif
  const filteredOmzet = txs.reduce((s, t) => s + t.total, 0);
  const subEl = document.getElementById("history-summary-subtitle");
  if (subEl) subEl.textContent = `Total ${txs.length} transaksi • Omzet ${formatRp(filteredOmzet)}`;

  const totalData = txs.length;
  const totalPages = Math.max(1, Math.ceil(totalData / historyLimit));
  if (historyPage > totalPages) historyPage = totalPages;
  if (historyPage < 1) historyPage = 1;

  const startIdx = (historyPage - 1) * historyLimit;
  const pagedTxs = txs.slice(startIdx, startIdx + historyLimit);

  const tbody = document.getElementById("history-table-body");
  const cardBody = document.getElementById("history-card-body");

  if (pagedTxs.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="p-8 text-center text-xs text-slate-400">Tidak ada transaksi ditemukan.</td></tr>`;
    if (cardBody) cardBody.innerHTML = `<div class="p-8 text-center text-xs text-slate-400">Tidak ada transaksi ditemukan.</div>`;
  } else {
    // Render Tabel (Desktop/Tablet)
    tbody.innerHTML = pagedTxs
      .map(
        (t) => `
      <tr class="hover:bg-slate-50 transition">
        <td class="p-3.5 font-bold">
          <button onclick="viewHistoryDetail(${t.id})" class="text-blue-600 hover:underline text-left">${t.invoiceNo}</button>
        </td>
        <td class="p-3.5 font-medium text-slate-700">${t.customerName || "Umum"}</td>
        <td class="p-3.5 text-xs text-slate-500">${new Date(t.date).toLocaleString("id-ID")}</td>
        <td class="p-3.5"><span class="text-xs bg-blue-50 text-blue-700 px-2.5 py-1 rounded-full font-semibold">${t.paymentMethod}</span></td>
        <td class="p-3.5 font-bold text-slate-900">${formatRp(t.total)}</td>
        <td class="p-3.5 text-right space-x-1.5 whitespace-nowrap">
          <button onclick="viewHistoryDetail(${t.id})" class="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold">Detail</button>
          <button onclick="reprint(${t.id})" class="px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-600 text-xs font-semibold">Cetak Ulang</button>
        </td>
      </tr>
    `
      )
      .join("");

    // Render Kartu (Mobile)
    if (cardBody) {
      cardBody.innerHTML = pagedTxs
        .map(
          (t) => `
        <div class="p-4 space-y-2.5">
          <div class="flex justify-between items-start gap-2">
            <div>
              <button onclick="viewHistoryDetail(${t.id})" class="font-bold text-sm text-blue-600 hover:underline">${t.invoiceNo}</button>
              <div class="text-xs font-medium text-slate-700">${t.customerName || "Umum"}</div>
              <div class="text-[11px] text-slate-400">${new Date(t.date).toLocaleString("id-ID")}</div>
            </div>
            <div class="text-right">
              <div class="font-bold text-sm text-slate-900">${formatRp(t.total)}</div>
              <span class="inline-block mt-1 text-[10px] bg-blue-50 text-blue-700 px-2 py-0.5 rounded-full font-semibold">${t.paymentMethod}</span>
            </div>
          </div>
          <div class="grid grid-cols-2 gap-2 pt-1">
            <button onclick="viewHistoryDetail(${t.id})" class="py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold">Lihat Detail</button>
            <button onclick="reprint(${t.id})" class="py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-600 text-xs font-semibold">Cetak Ulang</button>
          </div>
        </div>
      `
        )
        .join("");
    }
  }

  const endIdx = Math.min(startIdx + historyLimit, totalData);
  document.getElementById("history-pagination-info").textContent =
    totalData === 0
      ? "Menampilkan 0 dari 0 transaksi"
      : `Menampilkan ${startIdx + 1}–${endIdx} dari ${totalData} transaksi`;
  document.getElementById("history-page-label").textContent = `Hal ${historyPage} / ${totalPages}`;
  document.getElementById("btn-hist-prev").disabled = historyPage <= 1;
  document.getElementById("btn-hist-next").disabled = historyPage >= totalPages;
}

function endOfDayFix(d) {
  return d instanceof Date ? d : new Date(d);
}

async function viewHistoryDetail(txId) {
  const tx = await db.transactions.get(Number(txId));
  if (!tx) return;
  const items = await db.transactionItems.where("transactionId").equals(Number(txId)).toArray();

  const itemsHtml =
    items.length === 0
      ? `<div class="text-xs text-slate-400 text-center py-4">Detail barang tidak ditemukan.</div>`
      : `<table class="w-full text-xs text-left">
          <thead class="text-slate-400 border-b">
            <tr>
              <th class="py-1.5">Barang</th>
              <th class="py-1.5 text-center">Qty</th>
              <th class="py-1.5 text-right">Subtotal</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            ${items
              .map(
                (i) => `
              <tr>
                <td class="py-2">
                  <div class="font-semibold text-slate-800">${i.productName}</div>
                  <div class="text-[11px] text-slate-400">@ ${formatRp(i.price)}</div>
                </td>
                <td class="py-2 text-center font-semibold">${i.qty}</td>
                <td class="py-2 text-right font-semibold text-slate-800">${formatRp(i.subtotal)}</td>
              </tr>
            `
              )
              .join("")}
          </tbody>
        </table>`;

  Swal.fire({
    title: `Detail ${tx.invoiceNo}`,
    html: `
      <div class="text-left space-y-3 mt-2">
        <div class="bg-slate-50 p-3 rounded-xl text-xs space-y-1 text-slate-600">
          <div class="flex justify-between"><span>Atas Nama:</span><span class="font-semibold text-slate-800">${tx.customerName || "Umum"}</span></div>
          <div class="flex justify-between"><span>Waktu:</span><span class="font-semibold text-slate-800">${new Date(tx.date).toLocaleString("id-ID")}</span></div>
          <div class="flex justify-between"><span>Metode:</span><span class="font-semibold text-blue-600">${tx.paymentMethod}</span></div>
        </div>
        <div class="max-h-52 overflow-y-auto px-1">${itemsHtml}</div>
        <div class="border-t pt-2.5 space-y-1 text-xs">
          <div class="flex justify-between text-slate-500"><span>Subtotal</span><span>${formatRp(tx.subtotal)}</span></div>
          ${tx.discount ? `<div class="flex justify-between text-slate-500"><span>Diskon</span><span>-${formatRp(tx.discount)}</span></div>` : ""}
          ${tx.tax ? `<div class="flex justify-between text-slate-500"><span>Pajak</span><span>${formatRp(tx.tax)}</span></div>` : ""}
          <div class="flex justify-between text-sm font-bold text-slate-900 pt-1"><span>Total</span><span class="text-blue-600">${formatRp(tx.total)}</span></div>
          <div class="flex justify-between text-slate-500"><span>Bayar</span><span>${formatRp(tx.cash)}</span></div>
          <div class="flex justify-between text-emerald-600 font-semibold"><span>Kembalian</span><span>${formatRp(tx.change)}</span></div>
        </div>
      </div>
    `,
    confirmButtonText: "Tutup",
    showDenyButton: true,
    denyButtonText: "Cetak Ulang",
    denyButtonColor: "#2563eb"
  }).then((res) => {
    if (res.isDenied) reprint(Number(txId));
  });
}

async function exportTransactionsExcel() {
  const txs = await db.transactions.toArray();
  if (txs.length === 0) {
    return Swal.fire("Data Kosong", "Belum ada transaksi untuk diexport.", "info");
  }

  const rows = txs.map((t) => ({
    "No. Struk": t.invoiceNo,
    "Atas Nama": t.customerName || "Umum",
    "Tanggal": new Date(t.date).toLocaleString("id-ID"),
    "Metode": t.paymentMethod,
    "Subtotal": t.subtotal,
    "Diskon": t.discount || 0,
    "Pajak": t.tax || 0,
    "Total": t.total,
    "Bayar": t.cash,
    "Kembalian": t.change
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Laporan Transaksi");
  XLSX.writeFile(workbook, `laporan-transaksi-pos-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

async function reprint(txId) {
  const tx = await db.transactions.get(txId);
  const items = await db.transactionItems.where("transactionId").equals(txId).toArray();
  const formatted = items.map((i) => ({ name: i.productName, qty: i.qty, price: i.price }));
  if (btCharacteristic) await printViaBluetooth(tx, formatted);
  else printReceiptFallback(tx, formatted);
}

async function exportTransactionsCSV() {
  const txs = await db.transactions.toArray();
  let csv = "No Struk,Tanggal,Metode,Subtotal,Diskon,Pajak,Total\n";
  txs.forEach((t) => {
    csv += `${t.invoiceNo},${t.date},${t.paymentMethod},${t.subtotal},${t.discount},${t.tax},${t.total}\n`;
  });
  const blob = new Blob([csv], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `laporan-pos-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
}
// --- LAPORAN & GRAFIK ---
let reportPeriod = "today"; // today | week | month | year
let reportChartType = "bar"; // bar | line | doughnut

function setReportPeriod(period) {
  reportPeriod = period;
  renderReports();
}

function setChartType(type) {
  reportChartType = type;
  renderReports();
}

function getDateRanges(period) {
  const now = new Date();
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  const endOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);

  let currStart, currEnd, prevStart, prevEnd, label;

  if (period === "today") {
    currStart = startOfDay(now);
    currEnd = endOfDay(now);
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    prevStart = startOfDay(yesterday);
    prevEnd = endOfDay(yesterday);
    label = "Hari Ini vs Kemarin";
  } else if (period === "week") {
    const day = now.getDay();
    const diffToMonday = day === 0 ? 6 : day - 1;
    const monday = new Date(now);
    monday.setDate(now.getDate() - diffToMonday);
    currStart = startOfDay(monday);
    currEnd = endOfDay(now);

    const prevMonday = new Date(monday);
    prevMonday.setDate(monday.getDate() - 7);
    const prevSunday = new Date(monday);
    prevSunday.setDate(monday.getDate() - 1);
    prevStart = startOfDay(prevMonday);
    prevEnd = endOfDay(prevSunday);
    label = "Minggu Ini vs Minggu Lalu";
  } else if (period === "month") {
    currStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    currEnd = endOfDay(now);
    prevStart = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
    prevEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
    label = "Bulan Ini vs Bulan Lalu";
  } else {
    currStart = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
    currEnd = endOfDay(now);
    prevStart = new Date(now.getFullYear() - 1, 0, 1, 0, 0, 0, 0);
    prevEnd = new Date(now.getFullYear() - 1, 11, 31, 23, 59, 59, 999);
    label = "Tahun Ini vs Tahun Lalu";
  }
  return { currStart, currEnd, prevStart, prevEnd, label };
}

function renderDiffBadge(elId, curr, prev) {
  const el = document.getElementById(elId);
  let pct = 0;
  if (prev === 0) pct = curr > 0 ? 100 : 0;
  else pct = ((curr - prev) / prev) * 100;

  const rounded = Math.round(pct);
  if (rounded > 0) {
    el.textContent = `▲ +${rounded}%`;
    el.className = "text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-600";
  } else if (rounded < 0) {
    el.textContent = `▼ ${rounded}%`;
    el.className = "text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-50 text-red-600";
  } else {
    el.textContent = `• 0%`;
    el.className = "text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500";
  }
}

async function renderReports() {
  // Update style tombol filter periode & jenis bagan
  document.querySelectorAll(".period-btn").forEach((btn) => {
    const active = btn.dataset.period === reportPeriod;
    btn.className = `period-btn px-3 py-1.5 rounded-lg transition ${
      active ? "bg-blue-600 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"
    }`;
  });
  document.querySelectorAll(".chart-type-btn").forEach((btn) => {
    const active = btn.dataset.type === reportChartType;
    btn.className = `chart-type-btn px-3 py-1 rounded-lg flex items-center gap-1 transition ${
      active ? "bg-white text-blue-600 shadow-sm" : "text-slate-500 hover:text-slate-700"
    }`;
  });

  const [allTxs, allItems, allProducts] = await Promise.all([
    db.transactions.toArray(),
    db.transactionItems.toArray(),
    db.products.toArray()
  ]);

  const { currStart, currEnd, prevStart, prevEnd, label } = getDateRanges(reportPeriod);
  document.getElementById("report-period-subtitle").textContent = `Perbandingan ${label}`;

  const filterTx = (start, end) =>
    allTxs.filter((t) => {
      const d = new Date(t.date);
      return d >= start && d <= end;
    });

  const currTxs = filterTx(currStart, currEnd);
  const prevTxs = filterTx(prevStart, prevEnd);

  const currIds = new Set(currTxs.map((t) => t.id));
  const prevIds = new Set(prevTxs.map((t) => t.id));

  const currItems = allItems.filter((i) => currIds.has(i.transactionId));
  const prevItems = allItems.filter((i) => prevIds.has(i.transactionId));

  const calcStats = (txs, items) => {
    const omzet = txs.reduce((s, t) => s + t.total, 0);
    const modal = items.reduce((s, i) => s + (i.buyPrice || 0) * i.qty, 0);
    return { count: txs.length, omzet, profit: omzet - modal };
  };

  const curr = calcStats(currTxs, currItems);
  const prev = calcStats(prevTxs, prevItems);

  // Isi Kartu Statistik & Perbandingan
  document.getElementById("stat-tx").textContent = curr.count;
  document.getElementById("prev-tx").textContent = `Sebelumnya: ${prev.count}`;
  renderDiffBadge("diff-tx", curr.count, prev.count);

  document.getElementById("stat-omzet").textContent = formatRp(curr.omzet);
  document.getElementById("prev-omzet").textContent = `Sebelumnya: ${formatRp(prev.omzet)}`;
  renderDiffBadge("diff-omzet", curr.omzet, prev.omzet);

  document.getElementById("stat-profit").textContent = formatRp(curr.profit);
  document.getElementById("prev-profit").textContent = `Sebelumnya: ${formatRp(prev.profit)}`;
  renderDiffBadge("diff-profit", curr.profit, prev.profit);

  // --- DATA GRAFIK ---
  let labels = [];
  let values = [];
  const productMap = new Map(allProducts.map((p) => [p.id, p]));

  if (reportChartType === "doughnut") {
    document.getElementById("chart-title").textContent = `Proporsi Omzet per Kategori (${label.split(" vs ")[0]})`;
    const catTotals = {};
    currItems.forEach((i) => {
      const prod = productMap.get(i.productId);
      const cat = prod?.category || "Lainnya";
      catTotals[cat] = (catTotals[cat] || 0) + i.subtotal;
    });
    labels = Object.keys(catTotals);
    values = Object.values(catTotals);
    if (labels.length === 0) {
      labels = ["Belum ada data"];
      values = [1];
    }
  } else {
    document.getElementById("chart-title").textContent = `Grafik Omzet (${label.split(" vs ")[0]})`;
    if (reportPeriod === "today") {
      // Kelompok per 3 jam (00-03, 03-06, ..., 21-24)
      for (let h = 0; h < 24; h += 3) {
        labels.push(`${String(h).padStart(2, "0")}:00`);
        values.push(
          currTxs
            .filter((t) => {
              const hr = new Date(t.date).getHours();
              return hr >= h && hr < h + 3;
            })
            .reduce((s, t) => s + t.total, 0)
        );
      }
    } else if (reportPeriod === "week") {
      const days = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];
      for (let i = 0; i < 7; i++) {
        const d = new Date(currStart);
        d.setDate(currStart.getDate() + i);
        labels.push(`${days[i]}, ${d.getDate()}`);
        values.push(
          currTxs
            .filter((t) => new Date(t.date).toDateString() === d.toDateString())
            .reduce((s, t) => s + t.total, 0)
        );
      }
    } else if (reportPeriod === "month") {
      const daysInMonth = new Date(currStart.getFullYear(), currStart.getMonth() + 1, 0).getDate();
      for (let day = 1; day <= daysInMonth; day++) {
        labels.push(`${day}`);
        values.push(
          currTxs
            .filter((t) => new Date(t.date).getDate() === day)
            .reduce((s, t) => s + t.total, 0)
        );
      }
    } else {
      const months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
      for (let m = 0; m < 12; m++) {
        labels.push(months[m]);
        values.push(
          currTxs
            .filter((t) => new Date(t.date).getMonth() === m)
            .reduce((s, t) => s + t.total, 0)
        );
      }
    }
  }

  if (chartInstance) chartInstance.destroy();
  const colors = ["#2563eb", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#06b6d4", "#ec4899"];

  chartInstance = new Chart(document.getElementById("salesChart"), {
    type: reportChartType,
    data: {
      labels,
      datasets: [
        {
          label: "Omzet (Rp)",
          data: values,
          backgroundColor: reportChartType === "doughnut" ? colors : "#2563eb",
          borderColor: reportChartType === "line" ? "#2563eb" : "#ffffff",
          borderWidth: reportChartType === "line" ? 3 : 1,
          tension: 0.35,
          fill: reportChartType === "line",
          borderRadius: reportChartType === "bar" ? 8 : 0
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: reportChartType === "doughnut", position: "bottom" }
      },
      scales:
        reportChartType === "doughnut"
          ? {}
          : { y: { beginAtZero: true } }
    }
  });

  // --- 5 PRODUK TERLARIS ---
  const soldMap = {};
  currItems.forEach((i) => {
    if (!soldMap[i.productName]) soldMap[i.productName] = { name: i.productName, qty: 0, omzet: 0 };
    soldMap[i.productName].qty += i.qty;
    soldMap[i.productName].omzet += i.subtotal;
  });
  const top5 = Object.values(soldMap)
    .sort((a, b) => b.qty - a.qty)
    .slice(0, 5);

  const topContainer = document.getElementById("top-products-list");
  if (top5.length === 0) {
    topContainer.innerHTML = `<div class="text-xs text-slate-400 text-center py-6">Belum ada penjualan pada periode ini.</div>`;
  } else {
    topContainer.innerHTML = top5
      .map(
        (p, idx) => `
      <div class="flex items-center justify-between p-2.5 rounded-xl bg-slate-50">
        <div class="flex items-center gap-3 min-w-0">
          <span class="w-6 h-6 rounded-full bg-blue-100 text-blue-700 font-bold text-xs flex items-center justify-center shrink-0">${idx + 1}</span>
          <div class="min-w-0">
            <div class="font-semibold text-xs truncate">${p.name}</div>
            <div class="text-[11px] text-slate-500">${p.qty} terjual</div>
          </div>
        </div>
        <div class="font-bold text-xs text-blue-600 shrink-0">${formatRp(p.omzet)}</div>
      </div>
    `
      )
      .join("");
  }

  // --- STOK MENIPIS (<= 10) ---
  const lowStock = allProducts
    .filter((p) => p.stock <= 10)
    .sort((a, b) => a.stock - b.stock);

  const lowContainer = document.getElementById("low-stock-list");
  if (lowStock.length === 0) {
    lowContainer.innerHTML = `<div class="text-xs text-emerald-600 text-center py-6 font-medium">Semua stok produk dalam kondisi aman.</div>`;
  } else {
    lowContainer.innerHTML = lowStock
      .map(
        (p) => `
      <div class="flex items-center justify-between p-2.5 rounded-xl ${p.stock === 0 ? "bg-red-50" : "bg-amber-50/70"}">
        <div class="min-w-0">
          <div class="font-semibold text-xs truncate text-slate-800">${p.name}</div>
          <div class="text-[11px] text-slate-500">${p.category || "Umum"} • SKU: ${p.sku || "-"}</div>
        </div>
        <span class="text-xs font-bold px-2.5 py-1 rounded-full shrink-0 ${
          p.stock === 0 ? "bg-red-600 text-white" : "bg-amber-200 text-amber-800"
        }">
          ${p.stock === 0 ? "Habis" : `Sisa ${p.stock}`}
        </span>
      </div>
    `
      )
      .join("");
  }

  lucide.createIcons();
}

// --- PENGATURAN & BACKUP ---
function fillSettingsForm() {
  document.getElementById("set-name").value = storeSettings.storeName;
  document.getElementById("set-phone").value = storeSettings.storePhone;
  document.getElementById("set-address").value = storeSettings.storeAddress;
  document.getElementById("set-footer").value = storeSettings.receiptFooter;
  document.getElementById("set-tax").value = storeSettings.taxPercent;
  document.getElementById("set-qris-payload").value = storeSettings.qrisPayload || "";

  const prev = document.getElementById("set-qris-preview");
  if (storeSettings.qrisImage) {
    prev.src = storeSettings.qrisImage;
    prev.classList.remove("hidden");
  } else {
    prev.classList.add("hidden");
  }
}

async function saveSettings(e) {
  e.preventDefault();
  const data = [
    { key: "storeName", value: document.getElementById("set-name").value },
    { key: "storePhone", value: document.getElementById("set-phone").value },
    { key: "storeAddress", value: document.getElementById("set-address").value },
    { key: "receiptFooter", value: document.getElementById("set-footer").value },
    { key: "taxPercent", value: document.getElementById("set-tax").value }
  ];
  await db.settings.bulkPut(data);
  await loadSettings();
  Swal.fire("Tersimpan", "Pengaturan toko berhasil diperbarui.", "success");
}

async function exportBackup() {
  const data = {
    products: await db.products.toArray(),
    transactions: await db.transactions.toArray(),
    transactionItems: await db.transactionItems.toArray(),
    settings: await db.settings.toArray(),
    exportedAt: new Date().toISOString()
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `backup-pos-pro-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
}

async function importBackup(e) {
  const file = e.target.files[0];
  if (!file) return;
  const data = JSON.parse(await file.text());
  await db.transaction(
    "rw",
    db.products,
    db.transactions,
    db.transactionItems,
    db.settings,
    async () => {
      await db.products.clear();
      await db.transactions.clear();
      await db.transactionItems.clear();
      await db.settings.clear();
      if (data.products) await db.products.bulkAdd(data.products);
      if (data.transactions) await db.transactions.bulkAdd(data.transactions);
      if (data.transactionItems) await db.transactionItems.bulkAdd(data.transactionItems);
      if (data.settings) await db.settings.bulkAdd(data.settings);
    }
  );
  await loadSettings();
  Swal.fire("Berhasil", "Database berhasil dipulihkan!", "success");
}

initApp();
