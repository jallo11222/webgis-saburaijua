/* Web GIS Kabupaten Sabu Raijua - Modul Praktikum 12 (GIS D231505)
 Pustaka: Leaflet 1.9.4. Data: GeoJSON (EPSG:4326) hasil ekspor QGIS. */
"use strict";

// ---------- Peta dasar ----------
// L.map('map') mengikat peta ke elemen <div id="map">.
// setView([lintang, bujur], zoom): lintang (lat) lebih dulu, lalu bujur (lng).
const map = L.map("map").setView([-10.55, 121.85], 10);

const osm = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  referrerPolicy: "strict-origin-when-cross-origin",
  attribution:
    '&copy; <a href="https://www.openstreetmap.org/copyright">' +
    "OpenStreetMap</a> contributors",
}).addTo(map);

L.control.scale({ imperial: false }).addTo(map);

// ---------- Konfigurasi ----------
// Nama berkas dan nama kolom dikumpulkan di satu tempat.
const KONFIG = {
  fileKecamatan: "data/kecamatan.geojson",
  fileKelurahan: "data/kelurahan.geojson",
  fileDesa: "data/desa.geojson",
  fileWisataPantai: "data/pantai.geojson",
  fileWisataAlam: "data/alam.geojson",
  fileWisataSejarah: "data/sejarah.geojson",
  fileWisataBudaya: "data/budaya.geojson",
  fileWisataReligi: "data/religi.geojson",
  kolomKecamatan: "nama_kecamatan",
  kolomKecamatanKelurahan: "name_3",
  kolomKecamatanDesa: "kecamatan",
  kolomKelurahan: "nama_kelurahan",
  kolomDesa: "nama_desa",
  kolomLuas: "luas_ha",
  kolomWisata: "nama",
  sumberData: "Batas wilayah: Shapefile NTT (GIS D231505), diolah di QGIS dan PostGIS",
};

// Layer GeoJSON diisi setelah data selesai dimuat.
let kelurahanLayer = null;
let kecamatanLayer = null;
let desaLayer = null;
let wisataPantaiLayer = null;
let wisataAlamLayer = null;
let wisataSejarahLayer = null;
let wisataBudayaLayer = null;
let wisataReligiLayer = null;
let fiturWilayahAktif = null;

// ---------- Memuat dan memeriksa data ----------
async function ambilGeoJSON(url) {
  const respons = await fetch(url);
  if (!respons.ok) {
    throw new Error(`${url} tidak dapat dimuat (HTTP ${respons.status}).`);
  }
  try {
    return await respons.json();
  } catch {
    throw new Error(`${url} bukan JSON yang valid.`);
  }
}

function periksaData(fc, nama, kolomWajib) {
  const sah = fc && fc.type === "FeatureCollection" && Array.isArray(fc.features);
  if (!sah || fc.features.length === 0) {
    throw new Error(`${nama}: berkas bukan FeatureCollection atau tidak berisi objek.`);
  }
  const atribut = fc.features[0].properties || {};
  const hilang = kolomWajib.filter((k) => !(k in atribut));
  if (hilang.length > 0) {
    throw new Error(
      `${nama}: kolom ${hilang.join(", ")} tidak ada. ` +
        `Kolom yang ada: ${Object.keys(atribut).join(", ")}.`
    );
  }
}

function periksaKoordinat(layer, nama) {
  const b = layer.getBounds();
  const wajar =
    b.isValid() &&
    Math.abs(b.getNorth()) <= 90 &&
    Math.abs(b.getSouth()) <= 90 &&
    Math.abs(b.getEast()) <= 180 &&
    Math.abs(b.getWest()) <= 180;
  if (!wajar) {
    throw new Error(
      `${nama}: koordinat di luar rentang derajat. ` +
        "Kemungkinan berkas diekspor bukan dalam EPSG:4326."
    );
  }
}

function tampilkanGalat(err) {
  console.error(err);
  const kotak = document.getElementById("pesan");
  let teks = `Data tidak dapat ditampilkan. Rincian: ${err.message} `;
  if (location.protocol === "file:") {
    teks +=
      "Halaman dibuka lewat file://. " +
      "Jalankan lewat server lokal, misalnya Live Server di VS Code.";
  }
  kotak.textContent = teks;
  kotak.hidden = false;
  const ringkasan = document.getElementById("ringkasan"); // ada mulai Bagian 9
  if (ringkasan) ringkasan.textContent = "Data belum dapat ditampilkan.";
}

function normalisasiNama(nilai) {
  return String(nilai ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function cocokKecamatan(nilaiAtribut, targetKecamatan) {
  if (!targetKecamatan) return true;
  return normalisasiNama(nilaiAtribut) === normalisasiNama(targetKecamatan);
}

// ---------- Bantuan fallback spasial bila atribut kecamatan kosong/null ----------
function titikDiDalamRing(lng, lat, ring) {
  let diDalam = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];

    const berpotongan =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi + 0.0) + xi;
    if (berpotongan) diDalam = !diDalam;
  }
  return diDalam;
}

function titikDiDalamPolygon(lng, lat, coordsPolygon) {
  if (!Array.isArray(coordsPolygon) || coordsPolygon.length === 0) return false;
  if (!titikDiDalamRing(lng, lat, coordsPolygon[0])) return false;
  for (let i = 1; i < coordsPolygon.length; i++) {
    if (titikDiDalamRing(lng, lat, coordsPolygon[i])) return false;
  }
  return true;
}

function titikDiDalamGeometri(lng, lat, geom) {
  if (!geom) return false;
  if (geom.type === "Polygon") {
    return titikDiDalamPolygon(lng, lat, geom.coordinates);
  }
  if (geom.type === "MultiPolygon") {
    return geom.coordinates.some((poly) => titikDiDalamPolygon(lng, lat, poly));
  }
  return false;
}

function ambilTitikSampelGeometri(geom) {
  if (!geom) return null;
  if (geom.type === "Point" && Array.isArray(geom.coordinates) && geom.coordinates.length >= 2) {
    return [geom.coordinates[0], geom.coordinates[1]];
  }
  let ring = null;
  if (geom.type === "Polygon") {
    ring = geom.coordinates?.[0];
  } else if (geom.type === "MultiPolygon") {
    ring = geom.coordinates?.[0]?.[0];
  }
  if (!Array.isArray(ring) || ring.length === 0) return null;

  let sumLng = 0;
  let sumLat = 0;
  for (const pt of ring) {
    sumLng += pt[0];
    sumLat += pt[1];
  }
  return [sumLng / ring.length, sumLat / ring.length];
}

function cariKecamatanDariTitik(lng, lat, dataKec) {
  for (const fiturKec of dataKec.features) {
    if (titikDiDalamGeometri(lng, lat, fiturKec.geometry)) {
      return String(fiturKec.properties?.[KONFIG.kolomKecamatan] ?? "").trim();
    }
  }
  return "";
}

function lengkapiKecamatanWilayah(fcWilayah, kolomKecAsal, dataKec) {
  if (!fcWilayah || !Array.isArray(fcWilayah.features)) return;
  for (const fitur of fcWilayah.features) {
    const prop = fitur.properties || {};
    const nilaiLangsung = String(prop[kolomKecAsal] ?? "").trim();
    if (nilaiLangsung !== "") {
      prop._kecamatanEfektif = nilaiLangsung;
      fitur.properties = prop;
      continue;
    }

    const titik = ambilTitikSampelGeometri(fitur.geometry);
    const kecCocok = titik ? cariKecamatanDariTitik(titik[0], titik[1], dataKec) : "";
    prop._kecamatanEfektif = kecCocok || null;
    fitur.properties = prop;
  }
}

function lengkapiKecamatanWisata(fcWisata, dataKec) {
  if (!fcWisata || !Array.isArray(fcWisata.features)) return;
  for (const fitur of fcWisata.features) {
    const prop = fitur.properties || {};
    const titik = ambilTitikSampelGeometri(fitur.geometry);
    const kecCocok = titik ? cariKecamatanDariTitik(titik[0], titik[1], dataKec) : "";
    prop._kecamatanEfektif = kecCocok || null;
    fitur.properties = prop;
  }
}

function ambilKecamatanWilayah(atribut, kolomKecAsal) {
  if (!atribut) return null;
  const langsung = String(atribut[kolomKecAsal] ?? "").trim();
  if (langsung !== "") return langsung;
  return atribut._kecamatanEfektif ?? null;
}

function ambilNamaWilayah(atribut, kolomNamaWilayah, labelWilayah) {
  if (!atribut) return labelWilayah;
  const kandidat = [
    atribut[kolomNamaWilayah],
    atribut.nama_desa,
    atribut.nama_kelurahan,
    atribut.nama,
    atribut.name,
  ];
  for (const val of kandidat) {
    if (val !== null && val !== undefined && String(val).trim() !== "") {
      return String(val).trim();
    }
  }
  return labelWilayah;
}

function ambilNamaWisata(atribut, fallbackLabel) {
  if (!atribut) return fallbackLabel;
  const kandidat = [
    atribut[KONFIG.kolomWisata],
    atribut.nama,
    atribut.Nama,
    atribut.NAMA,
    atribut.name,
    atribut.Name,
    atribut.nama_wisata,
  ];
  for (const val of kandidat) {
    if (val !== null && val !== undefined && String(val).trim() !== "") {
      return String(val).trim();
    }
  }
  return fallbackLabel;
}

// ---------- Kelas luas (sama dengan Modul 10, Bagian 6.6) ----------
// Satu daftar dipakai untuk pewarnaan DAN legenda, sehingga keduanya selalu sama.
// Batas atas termasuk kelasnya: luas tepat 100 ha masuk kelas Kecil.
const KELAS = [
  { nama: "Kecil", rentang: "< 100 ha", maks: 100, warna: "#FFFFB2" },
  { nama: "Sedang", rentang: "100 - 300 ha", maks: 300, warna: "#FECC5C" },
  { nama: "Luas", rentang: "300 - 1000 ha", maks: 1000, warna: "#FD8D3C" },
  { nama: "Sangat luas", rentang: "> 1000 ha", maks: Infinity, warna: "#E31A1C" },
];
const KELAS_KOSONG = {
  nama: "Tanpa data",
  rentang: "luas tidak terbaca",
  warna: "#CCCCCC",
};

// Kecamatan yang sedang dipilih ('' berarti semua).
let kecamatanAktif = "";

function ambilLuas(atribut) {
  const mentah = atribut[KONFIG.kolomLuas];
  if (mentah === null || mentah === undefined || mentah === "") return NaN;
  if (typeof mentah === "number") return mentah;
  const dibersihkan = String(mentah).trim().replace(",", ".");
  return parseFloat(dibersihkan); // NaN bila kosong atau bukan angka
}

function kelasLuas(luas) {
  return KELAS.find((k) => luas <= k.maks) || KELAS_KOSONG;
}

function buatGayaWilayah(feature, kolomKecAsal) {
  const a = feature.properties || {};
  const aktif = cocokKecamatan(ambilKecamatanWilayah(a, kolomKecAsal), kecamatanAktif);
  return {
    fillColor: kelasLuas(ambilLuas(a)).warna,
    fillOpacity: aktif ? 0.8 : 0.12,
    color: "#8A8A8A",
    weight: 0.8,
    opacity: aktif ? 1 : 0.35,
  };
}

function gayaKelurahan(feature) {
  return buatGayaWilayah(feature, KONFIG.kolomKecamatanKelurahan);
}

function gayaDesa(feature) {
  return buatGayaWilayah(feature, KONFIG.kolomKecamatanDesa);
}

const GAYA_KECAMATAN = { fill: false, color: "#5C3A21", weight: 2.5 };

function buatGayaWisata(warnaIsi) {
  return {
    radius: 6,
    fillColor: warnaIsi,
    color: "#FFFFFF",
    weight: 1.5,
    opacity: 1,
    fillOpacity: 0.92,
  };
}

function majukanLayerWisata() {
  [
    wisataPantaiLayer,
    wisataAlamLayer,
    wisataSejarahLayer,
    wisataBudayaLayer,
    wisataReligiLayer,
  ].forEach((lyr) => {
    if (lyr && map.hasLayer(lyr)) lyr.bringToFront();
  });
}

// ---------- Interaksi: tooltip, popup, dan sorotan ----------
const fmt = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });

// Isi berkas dimasukkan ke HTML, jadi karakter khusus diamankan lebih dulu.
function esc(teks) {
  const ganti = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(teks ?? "").replace(/[&<>"']/g, (c) => ganti[c]);
}

function isiPopup(a, kolomNamaWilayah, kolomKecAsal, labelWilayah) {
  const luas = ambilLuas(a);
  const teksLuas = Number.isNaN(luas) ? "tidak tersedia" : `${fmt.format(luas)} ha`;
  const kecTampil = ambilKecamatanWilayah(a, kolomKecAsal) || "-";
  const namaWilayah = ambilNamaWilayah(a, kolomNamaWilayah, labelWilayah);
  return (
    `<strong>${esc(labelWilayah)} ${esc(namaWilayah)}</strong><br>` +
    `Kecamatan ${esc(kecTampil)}<br>` +
    `Luas: ${teksLuas}<br>` +
    `Kelas: ${esc(kelasLuas(luas).nama)}`
  );
}

function isiPopupWisata(a, labelKategori) {
  const namaTempat = ambilNamaWisata(a, "Tempat Wisata");
  return (
    `<strong>${esc(namaTempat)}</strong><br>` +
    `Kategori: ${esc(labelKategori)}`
  );
}

function kembalikanGayaWilayah(layer) {
  if (!layer) return;
  if (typeof layer.closeTooltip === "function") {
    layer.closeTooltip();
  }
  if (desaLayer && desaLayer.hasLayer(layer)) {
    desaLayer.resetStyle(layer);
  } else if (kelurahanLayer && kelurahanLayer.hasLayer(layer)) {
    kelurahanLayer.resetStyle(layer);
  }
}

function saatMouseMasuk(e) {
  const target = e.target;
  if (fiturWilayahAktif && fiturWilayahAktif !== target) {
    kembalikanGayaWilayah(fiturWilayahAktif);
  }
  fiturWilayahAktif = target;

  if (typeof target.setStyle === "function") {
    target.setStyle({ weight: 3, color: "#1F3A5F" });
  }
  if (typeof target.bringToFront === "function") {
    target.bringToFront();
  }
  if (typeof target.openTooltip === "function") {
    target.openTooltip(e.latlng);
  }
  majukanLayerWisata();
  if (kecamatanLayer && map.hasLayer(kecamatanLayer)) {
    kecamatanLayer.bringToFront();
  }
}

function saatMouseKeluar(e) {
  const target = e.target;
  kembalikanGayaWilayah(target);
  if (fiturWilayahAktif === target) {
    fiturWilayahAktif = null;
  }
}

map.on("mouseout", () => {
  if (fiturWilayahAktif) {
    kembalikanGayaWilayah(fiturWilayahAktif);
    fiturWilayahAktif = null;
  }
});

function padaSetiapKelurahan(feature, layer) {
  const a = feature.properties || {};
  const label = ambilNamaWilayah(a, KONFIG.kolomKelurahan, "Kelurahan");
  layer.bindTooltip(esc(label), { sticky: true });
  layer.bindPopup(
    isiPopup(a, KONFIG.kolomKelurahan, KONFIG.kolomKecamatanKelurahan, "Kelurahan")
  );
  layer.on({ mouseover: saatMouseMasuk, mouseout: saatMouseKeluar });
}

function padaSetiapDesa(feature, layer) {
  const a = feature.properties || {};
  const label = ambilNamaWilayah(a, KONFIG.kolomDesa, "Desa");
  layer.bindTooltip(esc(label), { sticky: true });
  layer.bindPopup(
    isiPopup(a, KONFIG.kolomDesa, KONFIG.kolomKecamatanDesa, "Desa")
  );
  layer.on({ mouseover: saatMouseMasuk, mouseout: saatMouseKeluar });
}

function buatHandlerWisata(labelKategori, gayaTitik) {
  return function (feature, layer) {
    const a = feature.properties || {};
    const namaTempat = ambilNamaWisata(a, labelKategori);
    layer.bindTooltip(esc(namaTempat), {
      permanent: true,
      direction: "top",
      offset: [0, -6],
      className: "label-wisata",
    });
    layer.bindPopup(isiPopupWisata(a, labelKategori));
    layer.on({
      mouseover: (e) => {
        if (e.target.setStyle) {
          e.target.setStyle({ weight: 2.5, color: "#111827" });
        }
        if (e.target.bringToFront) e.target.bringToFront();
      },
      mouseout: (e) => {
        if (e.target.setStyle) {
          e.target.setStyle(gayaTitik);
        }
      },
    });
  };
}

function padaSetiapKecamatan(feature, layer) {
  layer.bindTooltip(esc(feature.properties[KONFIG.kolomKecamatan]), {
    permanent: true,
    direction: "center",
    className: "label-kecamatan",
  });
}

function buatLayerWisata(data, labelKategori, warnaIsi) {
  const gayaTitik = buatGayaWisata(warnaIsi);
  return L.geoJSON(data, {
    pointToLayer: (_, latlng) => L.circleMarker(latlng, gayaTitik),
    style: gayaTitik,
    onEachFeature: buatHandlerWisata(labelKategori, gayaTitik),
  });
}

// ---------- Kontrol peta: legenda, pilihan layer, dan filter kecamatan ----------
function buatLegenda() {
  const legenda = L.control({ position: "bottomright" });
  legenda.onAdd = function () {
    const kotak = L.DomUtil.create("div", "legenda");
    const baris = KELAS.map(
      (k) =>
        `<div><span class="kotak" style="background:${k.warna}"></span>` +
        `${esc(k.nama)} (${esc(k.rentang)})</div>`
    );
    kotak.innerHTML = `<strong>Luas kelurahan &amp; desa</strong>${baris.join("")}`;
    return kotak;
  };
  legenda.addTo(map);
}

function buatKontrolLayer() {
  L.control
    .layers(
      { OpenStreetMap: osm, "Tanpa peta dasar": L.layerGroup() },
      {
        "Kelurahan (kelas luas)": kelurahanLayer,
        "Desa (kelas luas)": desaLayer,
        "Batas kecamatan": kecamatanLayer,
        "Wisata Pantai": wisataPantaiLayer,
        "Wisata Alam": wisataAlamLayer,
        "Wisata Sejarah": wisataSejarahLayer,
        "Wisata Budaya": wisataBudayaLayer,
        "Wisata Religi": wisataReligiLayer,
      },
      { collapsed: false }
    )
    .addTo(map);
}

function hitungWisataTersaring(layerGroup) {
  if (!layerGroup) return 0;
  const dilihat = new Set();
  let totalFitur = 0;
  layerGroup.eachLayer((layer) => {
    const fitur = layer.feature;
    if (!fitur || dilihat.has(fitur)) return;
    dilihat.add(fitur);

    const a = fitur.properties || {};
    if (kecamatanAktif !== "" && !cocokKecamatan(a._kecamatanEfektif, kecamatanAktif)) {
      return;
    }
    totalFitur += 1;
  });
  return totalFitur;
}

function perbaruiRingkasan() {
  const hitung = KELAS.map(() => 0);
  let jumlahKel = 0;
  let jumlahDesa = 0;
  let total = 0;

  const prosesLayer = (layerGroup, kolomKecAsal, tipe) => {
    if (!layerGroup) return;
    const dilihat = new Set();
    layerGroup.eachLayer((layer) => {
      const fitur = layer.feature;
      if (!fitur || dilihat.has(fitur)) return;
      dilihat.add(fitur);

      const a = fitur.properties || {};
      if (!cocokKecamatan(ambilKecamatanWilayah(a, kolomKecAsal), kecamatanAktif)) return;

      const luas = ambilLuas(a);
      if (tipe === "kelurahan") jumlahKel += 1;
      if (tipe === "desa") jumlahDesa += 1;
      if (!Number.isNaN(luas)) total += luas;

      const urutan = KELAS.indexOf(kelasLuas(luas));
      if (urutan >= 0) hitung[urutan] += 1;
    });
  };

  prosesLayer(kelurahanLayer, KONFIG.kolomKecamatanKelurahan, "kelurahan");
  prosesLayer(desaLayer, KONFIG.kolomKecamatanDesa, "desa");

  const jumlahPantai = hitungWisataTersaring(wisataPantaiLayer);
  const jumlahAlam = hitungWisataTersaring(wisataAlamLayer);
  const jumlahSejarah = hitungWisataTersaring(wisataSejarahLayer);
  const jumlahBudaya = hitungWisataTersaring(wisataBudayaLayer);
  const jumlahReligi = hitungWisataTersaring(wisataReligiLayer);
  const totalWisata =
    jumlahPantai + jumlahAlam + jumlahSejarah + jumlahBudaya + jumlahReligi;

  const rincianWisata =
    `${totalWisata} wisata (pantai ${jumlahPantai}, alam ${jumlahAlam}, ` +
    `sejarah ${jumlahSejarah}, budaya ${jumlahBudaya}, religi ${jumlahReligi})`;

  const jumlah = jumlahKel + jumlahDesa;
  const judul =
    kecamatanAktif === "" ? "Seluruh kabupaten" : `Kecamatan ${kecamatanAktif}`;
  const perKelas = KELAS.map((k, i) => `${k.nama} ${hitung[i]}`).join(", ");
  document.getElementById("ringkasan").textContent =
    `${judul}: ${jumlah} wilayah (${jumlahKel} kelurahan, ${jumlahDesa} desa), ` +
    `total luas ${fmt.format(total)} ha, ${rincianWisata}. Per kelas: ${perKelas}.`;
}

function pilihKecamatan(nama) {
  kecamatanAktif = nama;
  if (kelurahanLayer) kelurahanLayer.setStyle(gayaKelurahan);
  if (desaLayer) desaLayer.setStyle(gayaDesa);

  if (!nama) {
    map.fitBounds(kecamatanLayer.getBounds(), { padding: [20, 20] });
  } else {
    kecamatanLayer.eachLayer((layer) => {
      const prop = layer.feature?.properties || {};
      if (cocokKecamatan(prop[KONFIG.kolomKecamatan], nama)) {
        map.fitBounds(layer.getBounds(), { padding: [20, 20] });
      }
    });
  }
  majukanLayerWisata();
  perbaruiRingkasan();
}

function isiPilihanKecamatan() {
  const pilih = document.getElementById("pilih-kecamatan");
  const daftar = [];
  const unikKec = new Set();

  kecamatanLayer.eachLayer((layer) => {
    const rawNama = String(layer.feature?.properties?.[KONFIG.kolomKecamatan] ?? "").trim();
    const kunci = normalisasiNama(rawNama);
    if (rawNama && !unikKec.has(kunci)) {
      unikKec.add(kunci);
      daftar.push(rawNama);
    }
  });

  daftar.sort((a, b) => a.localeCompare(b, "id"));
  daftar.forEach((nama) => {
    const opsi = document.createElement("option");
    opsi.value = nama;
    opsi.textContent = nama;
    pilih.appendChild(opsi);
  });
  pilih.addEventListener("change", () => pilihKecamatan(pilih.value));
}

// ---------- Pencarian / browsing tempat langsung di header ----------
let indeksTempat = [];

function kumpulkanIndeksTempat() {
  indeksTempat = [];

  const tambahDariLayerWilayah = (layerGroup, jenisLabel, kolomNama, kolomKec) => {
    if (!layerGroup) return;
    layerGroup.eachLayer((layer) => {
      const prop = layer.feature?.properties || {};
      const nama = ambilNamaWilayah(prop, kolomNama, "");
      if (!nama) return;
      const kec = ambilKecamatanWilayah(prop, kolomKec) || "Kabupaten Sabu Raijua";
      indeksTempat.push({
        nama,
        jenis: jenisLabel,
        kecamatan: kec,
        layer,
        tipe: "poligon",
      });
    });
  };

  const tambahDariLayerWisata = (layerGroup, kategoriLabel) => {
    if (!layerGroup) return;
    layerGroup.eachLayer((layer) => {
      const prop = layer.feature?.properties || {};
      const nama = ambilNamaWisata(prop, "");
      if (!nama) return;
      const kec = prop._kecamatanEfektif || "Kabupaten Sabu Raijua";
      indeksTempat.push({
        nama,
        jenis: kategoriLabel,
        kecamatan: kec,
        layer,
        tipe: "titik",
      });
    });
  };

  if (kecamatanLayer) {
    kecamatanLayer.eachLayer((layer) => {
      const prop = layer.feature?.properties || {};
      const nama = String(prop[KONFIG.kolomKecamatan] ?? "").trim();
      if (!nama) return;
      indeksTempat.push({
        nama,
        jenis: "Kecamatan",
        kecamatan: "Kabupaten Sabu Raijua",
        layer,
        tipe: "kecamatan",
      });
    });
  }

  tambahDariLayerWilayah(kelurahanLayer, "Kelurahan", KONFIG.kolomKelurahan, KONFIG.kolomKecamatanKelurahan);
  tambahDariLayerWilayah(desaLayer, "Desa", KONFIG.kolomDesa, KONFIG.kolomKecamatanDesa);
  tambahDariLayerWisata(wisataPantaiLayer, "Wisata Pantai");
  tambahDariLayerWisata(wisataAlamLayer, "Wisata Alam");
  tambahDariLayerWisata(wisataSejarahLayer, "Wisata Sejarah");
  tambahDariLayerWisata(wisataBudayaLayer, "Wisata Budaya");
  tambahDariLayerWisata(wisataReligiLayer, "Wisata Religi");
}

function fokusKeTempat(item) {
  if (!item || !item.layer) return;

  if (item.tipe === "kecamatan") {
    const pilih = document.getElementById("pilih-kecamatan");
    if (pilih) {
      const cocokOpsi = Array.from(pilih.options).find(
        (opt) => normalisasiNama(opt.value) === normalisasiNama(item.nama)
      );
      if (cocokOpsi) {
        pilih.value = cocokOpsi.value;
        pilihKecamatan(cocokOpsi.value);
        return;
      }
    }
    if (item.layer.getBounds && item.layer.getBounds().isValid()) {
      map.fitBounds(item.layer.getBounds(), { padding: [24, 24] });
    }
    return;
  }

  if (!map.hasLayer(item.layer)) {
    const parentGroup = [
      kelurahanLayer,
      desaLayer,
      wisataPantaiLayer,
      wisataAlamLayer,
      wisataSejarahLayer,
      wisataBudayaLayer,
      wisataReligiLayer,
    ].find((lg) => lg && lg.hasLayer(item.layer));
    if (parentGroup && !map.hasLayer(parentGroup)) {
      parentGroup.addTo(map);
    }
  }

  if (item.tipe === "poligon") {
    if (fiturWilayahAktif && fiturWilayahAktif !== item.layer) {
      kembalikanGayaWilayah(fiturWilayahAktif);
    }
    fiturWilayahAktif = item.layer;
    if (typeof item.layer.setStyle === "function") {
      item.layer.setStyle({ weight: 3, color: "#1F3A5F" });
    }
    if (typeof item.layer.bringToFront === "function") {
      item.layer.bringToFront();
    }
    majukanLayerWisata();
    if (kecamatanLayer && map.hasLayer(kecamatanLayer)) {
      kecamatanLayer.bringToFront();
    }
    if (item.layer.getBounds && item.layer.getBounds().isValid()) {
      map.fitBounds(item.layer.getBounds(), { padding: [30, 30], maxZoom: 14 });
    }
    if (typeof item.layer.openPopup === "function") {
      item.layer.openPopup(item.layer.getBounds().getCenter());
    }
  } else if (item.tipe === "titik" && typeof item.layer.getLatLng === "function") {
    const latlng = item.layer.getLatLng();
    if (typeof item.layer.bringToFront === "function") {
      item.layer.bringToFront();
    }
    map.setView(latlng, Math.max(map.getZoom(), 14), { animate: true });
    if (typeof item.layer.openPopup === "function") {
      item.layer.openPopup();
    }
  }
}

function siapkanPencarianTempat() {
  kumpulkanIndeksTempat();

  const input = document.getElementById("cari-tempat");
  const tombolReset = document.getElementById("reset-cari");
  const daftarHasil = document.getElementById("hasil-cari");
  if (!input || !daftarHasil) return;

  let kandidatAktif = [];
  let indeksSorot = -1;

  const sembunyikanDaftar = () => {
    daftarHasil.hidden = true;
    daftarHasil.innerHTML = "";
    kandidatAktif = [];
    indeksSorot = -1;
  };

  const renderHasil = (kataKunci) => {
    const q = normalisasiNama(kataKunci);
    if (tombolReset) {
      tombolReset.hidden = kataKunci.trim() === "";
    }

    if (!q) {
      sembunyikanDaftar();
      return;
    }

    const kecFilter = kecamatanAktif;
    const cocok = indeksTempat.filter((item) => {
      const cocokNama =
        normalisasiNama(item.nama).includes(q) ||
        normalisasiNama(item.jenis).includes(q) ||
        normalisasiNama(item.kecamatan).includes(q);
      if (!cocokNama) return false;
      if (kecFilter && item.tipe !== "kecamatan") {
        return normalisasiNama(item.kecamatan) === normalisasiNama(kecFilter);
      }
      return true;
    });

    kandidatAktif = cocok.slice(0, 10);
    indeksSorot = kandidatAktif.length > 0 ? 0 : -1;
    daftarHasil.innerHTML = "";

    if (kandidatAktif.length === 0) {
      const li = document.createElement("li");
      li.className = "item-cari-kosong";
      li.textContent = `Tidak ditemukan tempat dengan kata "${kataKunci.trim()}".`;
      daftarHasil.appendChild(li);
      daftarHasil.hidden = false;
      return;
    }

    kandidatAktif.forEach((item, idx) => {
      const li = document.createElement("li");
      li.className = `item-cari${idx === 0 ? " aktif" : ""}`;
      li.innerHTML =
        `<span class="item-cari-nama">${esc(item.nama)}</span>` +
        `<span class="item-cari-meta">${esc(item.jenis)} &bull; ${esc(item.kecamatan)}</span>`;
      li.addEventListener("mousedown", (e) => {
        e.preventDefault();
        input.value = item.nama;
        if (tombolReset) tombolReset.hidden = false;
        sembunyikanDaftar();
        fokusKeTempat(item);
      });
      daftarHasil.appendChild(li);
    });

    daftarHasil.hidden = false;
  };

  input.addEventListener("input", () => renderHasil(input.value));
  input.addEventListener("focus", () => {
    if (input.value.trim()) renderHasil(input.value);
  });

  input.addEventListener("keydown", (e) => {
    if (daftarHasil.hidden || kandidatAktif.length === 0) {
      if (e.key === "Enter" && input.value.trim()) {
        renderHasil(input.value);
      }
      return;
    }

    const items = daftarHasil.querySelectorAll(".item-cari");
    if (e.key === "ArrowDown") {
      e.preventDefault();
      indeksSorot = (indeksSorot + 1) % items.length;
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      indeksSorot = (indeksSorot - 1 + items.length) % items.length;
    } else if (e.key === "Enter") {
      e.preventDefault();
      const terpilih = kandidatAktif[indeksSorot] || kandidatAktif[0];
      if (terpilih) {
        input.value = terpilih.nama;
        sembunyikanDaftar();
        fokusKeTempat(terpilih);
      }
      return;
    } else if (e.key === "Escape") {
      sembunyikanDaftar();
      return;
    }

    items.forEach((el, i) => {
      el.classList.toggle("aktif", i === indeksSorot);
    });
  });

  if (tombolReset) {
    tombolReset.addEventListener("click", () => {
      input.value = "";
      tombolReset.hidden = true;
      sembunyikanDaftar();
      if (fiturWilayahAktif) {
        kembalikanGayaWilayah(fiturWilayahAktif);
        fiturWilayahAktif = null;
      }
      input.focus();
    });
  }

  document.addEventListener("click", (e) => {
    if (!e.target.closest(".kotak-cari")) {
      sembunyikanDaftar();
    }
  });
}

// ---------- Anti tumpang tindih label tempat wisata ----------
function aturLabelWisataAntiTumpangTindih() {
  const layerWisata = [
    wisataPantaiLayer,
    wisataAlamLayer,
    wisataSejarahLayer,
    wisataBudayaLayer,
    wisataReligiLayer,
  ].filter(Boolean);

  const arahKandidat = [
    { direction: "top", offset: [0, -8] },
    { direction: "bottom", offset: [0, 10] },
    { direction: "right", offset: [10, 0] },
    { direction: "left", offset: [-10, 0] },
  ];

  const tabrakanKotak = (a, b, jarakAman = 4) => {
    return !(
      a.kanan + jarakAman < b.kiri ||
      a.kiri - jarakAman > b.kanan ||
      a.bawah + jarakAman < b.atas ||
      a.atas - jarakAman > b.bawah
    );
  };

  const hitungKotakLabel = (px, teks, arah, tinggiZoom) => {
    const lebarPerHuruf = tinggiZoom >= 13 ? 6.4 : 5.8;
    const lebar = Math.max(44, teks.length * lebarPerHuruf + 12);
    const tinggi = 18;
    const [ox, oy] = arah.offset;

    let kiri = px.x + ox - lebar / 2;
    let kanan = kiri + lebar;
    let atas = px.y + oy - tinggi / 2;
    let bawah = atas + tinggi;

    if (arah.direction === "top") {
      bawah = px.y + oy;
      atas = bawah - tinggi;
    } else if (arah.direction === "bottom") {
      atas = px.y + oy;
      bawah = atas + tinggi;
    } else if (arah.direction === "right") {
      kiri = px.x + ox;
      kanan = kiri + lebar;
    } else if (arah.direction === "left") {
      kanan = px.x + ox;
      kiri = kanan - lebar;
    }

    return { kiri, kanan, atas, bawah };
  };

  const terapkanPosisiTooltip = (tooltip, arah) => {
    if (!tooltip) return;
    tooltip.options.direction = arah.direction;
    tooltip.options.offset = arah.offset;
    if (tooltip._map && typeof tooltip.update === "function") {
      tooltip.update();
    }
  };

  const perbaruiLabel = () => {
    const kotakTerpakai = [];
    const zoomSekarang = map.getZoom();

    layerWisata.forEach((group) => {
      const groupAktif = map.hasLayer(group);

      group.eachLayer((layer) => {
        const tooltip = layer.getTooltip && layer.getTooltip();
        if (!tooltip || !layer.getLatLng) return;

        const el = tooltip.getElement && tooltip.getElement();

        if (!groupAktif) {
          if (typeof layer.closeTooltip === "function") {
            layer.closeTooltip();
          }
          if (el) {
            el.style.display = "none";
          }
          return;
        }

        if (!map.hasLayer(tooltip)) {
          layer.openTooltip();
        }

        const latlng = layer.getLatLng();
        const px = map.latLngToContainerPoint(latlng);
        const teks = String(tooltip.getContent() || "").replace(/<[^>]+>/g, "");

        let dipilih = null;
        let kotakDipilih = null;

        for (const arah of arahKandidat) {
          const kotak = hitungKotakLabel(px, teks, arah, zoomSekarang);
          const bentrok = kotakTerpakai.some((sudahAda) =>
            tabrakanKotak(kotak, sudahAda, 4)
          );
          if (!bentrok) {
            dipilih = arah;
            kotakDipilih = kotak;
            break;
          }
        }

        const elTerbaru = tooltip.getElement && tooltip.getElement();
        if (dipilih && kotakDipilih) {
          terapkanPosisiTooltip(tooltip, dipilih);
          if (elTerbaru) {
            elTerbaru.style.display = "";
            elTerbaru.style.opacity = "1";
          }
          kotakTerpakai.push(kotakDipilih);
        } else if (elTerbaru) {
          elTerbaru.style.display = "none";
        }
      });
    });
  };

  map.on("moveend zoomend layeradd layerremove", perbaruiLabel);
  perbaruiLabel();
}

async function mulai() {
  try {
    const [
      dataKec,
      dataKel,
      dataDesa,
      dataPantai,
      dataAlam,
      dataSejarah,
      dataBudaya,
      dataReligi,
    ] = await Promise.all([
      ambilGeoJSON(KONFIG.fileKecamatan),
      ambilGeoJSON(KONFIG.fileKelurahan),
      ambilGeoJSON(KONFIG.fileDesa),
      ambilGeoJSON(KONFIG.fileWisataPantai),
      ambilGeoJSON(KONFIG.fileWisataAlam),
      ambilGeoJSON(KONFIG.fileWisataSejarah),
      ambilGeoJSON(KONFIG.fileWisataBudaya),
      ambilGeoJSON(KONFIG.fileWisataReligi),
    ]);

    periksaData(dataKec, "Kecamatan", [KONFIG.kolomKecamatan]);
    periksaData(dataKel, "Kelurahan", [
      KONFIG.kolomKelurahan,
      KONFIG.kolomKecamatanKelurahan,
      KONFIG.kolomLuas,
    ]);
    periksaData(dataDesa, "Desa", [
      KONFIG.kolomDesa,
      KONFIG.kolomKecamatanDesa,
      KONFIG.kolomLuas,
    ]);
    periksaData(dataPantai, "Wisata Pantai", [KONFIG.kolomWisata]);
    periksaData(dataAlam, "Wisata Alam", [KONFIG.kolomWisata]);
    periksaData(dataSejarah, "Wisata Sejarah", [KONFIG.kolomWisata]);
    periksaData(dataBudaya, "Wisata Budaya", [KONFIG.kolomWisata]);
    periksaData(dataReligi, "Wisata Religi", [KONFIG.kolomWisata]);

    lengkapiKecamatanWilayah(dataKel, KONFIG.kolomKecamatanKelurahan, dataKec);
    lengkapiKecamatanWilayah(dataDesa, KONFIG.kolomKecamatanDesa, dataKec);
    lengkapiKecamatanWisata(dataPantai, dataKec);
    lengkapiKecamatanWisata(dataAlam, dataKec);
    lengkapiKecamatanWisata(dataSejarah, dataKec);
    lengkapiKecamatanWisata(dataBudaya, dataKec);
    lengkapiKecamatanWisata(dataReligi, dataKec);

    const kelurahanUnik = [];
    const kunciTerlihat = new Set();

    for (const fitur of dataKel.features) {
      const prop = fitur.properties || {};
      const namaKel = String(prop[KONFIG.kolomKelurahan] ?? "").trim();
      const namaKec = String(ambilKecamatanWilayah(prop, KONFIG.kolomKecamatanKelurahan) ?? "").trim();
      const kunci = `${normalisasiNama(namaKel)}||${normalisasiNama(namaKec)}`;
      if (namaKel && !kunciTerlihat.has(kunci)) {
        kunciTerlihat.add(kunci);
        kelurahanUnik.push(fitur);
      }
    }

    const dataKelBersih = {
      ...dataKel,
      features: kelurahanUnik,
    };

    kelurahanLayer = L.geoJSON(dataKelBersih, {
      style: gayaKelurahan,
      onEachFeature: padaSetiapKelurahan,
    });
    desaLayer = L.geoJSON(dataDesa, {
      style: gayaDesa,
      onEachFeature: padaSetiapDesa,
    });
    kecamatanLayer = L.geoJSON(dataKec, {
      style: GAYA_KECAMATAN,
      onEachFeature: padaSetiapKecamatan,
      interactive: false, // batas kecamatan tidak menangkap klik
    });

    wisataPantaiLayer = buatLayerWisata(dataPantai, "Wisata Pantai", "#0284C7");
    wisataAlamLayer = buatLayerWisata(dataAlam, "Wisata Alam", "#15803D");
    wisataSejarahLayer = buatLayerWisata(dataSejarah, "Wisata Sejarah", "#7E22CE");
    wisataBudayaLayer = buatLayerWisata(dataBudaya, "Wisata Budaya", "#B45309");
    wisataReligiLayer = buatLayerWisata(dataReligi, "Wisata Religi", "#BE123C");

    periksaKoordinat(kelurahanLayer, "Kelurahan");
    periksaKoordinat(desaLayer, "Desa");
    periksaKoordinat(kecamatanLayer, "Kecamatan");
    periksaKoordinat(wisataPantaiLayer, "Wisata Pantai");
    periksaKoordinat(wisataAlamLayer, "Wisata Alam");
    periksaKoordinat(wisataSejarahLayer, "Wisata Sejarah");
    periksaKoordinat(wisataBudayaLayer, "Wisata Budaya");
    periksaKoordinat(wisataReligiLayer, "Wisata Religi");

    kelurahanLayer.addTo(map);
    desaLayer.addTo(map);
    kecamatanLayer.addTo(map);
    wisataPantaiLayer.addTo(map);
    wisataAlamLayer.addTo(map);
    wisataSejarahLayer.addTo(map);
    wisataBudayaLayer.addTo(map);
    wisataReligiLayer.addTo(map);

    map.fitBounds(kecamatanLayer.getBounds(), { padding: [20, 20] });
    map.attributionControl.addAttribution(KONFIG.sumberData);

    buatLegenda();
    buatKontrolLayer();
    isiPilihanKecamatan();
    perbaruiRingkasan();
    siapkanPencarianTempat();
    aturLabelWisataAntiTumpangTindih();

    console.log(
      `Kelurahan: ${dataKelBersih.features.length}, ` +
        `desa: ${dataDesa.features.length}, ` +
        `kecamatan: ${dataKec.features.length}`
    );
  } catch (err) {
    tampilkanGalat(err);
  }
}

mulai();
