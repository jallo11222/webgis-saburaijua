/* Web GIS Kabupaten Sabu Raijua - Modul Praktikum 12, 13 & 14 (GIS D231505)
 Pustaka: Leaflet 1.9.4. Data: GeoJSON (EPSG:4326) hasil ekspor QGIS + Layanan Eksternal. */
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

const API_P13 = {
  nominatimSearch: "https://nominatim.openstreetmap.org/search",
  nominatimReverse: "https://nominatim.openstreetmap.org/reverse",
  cuacaOpenMeteo: "https://api.open-meteo.com/v1/forecast",
  osrmRoute: "https://router.project-osrm.org/route/v1/driving",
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

// State Pertemuan 13
let markerLokasiPengguna = null;
let lingkaranAkurasi = null;
let markerHasilGeocode = null;
let dataKecamatanGlobal = null;
let koordinatGPSKini = null; // { lat, lng, label }

// State Pertemuan 14
let modeKlikLokasi1 = false;
let markerLokasi1 = null;
let markerLokasi2 = null;
let garisRelasiLokasi = null;
let titikKlikLokasi1 = null; // { nama, jenis, kecamatan, lat, lng }
let katalogLokasiP14 = [];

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
  const ringkasan = document.getElementById("ringkasan");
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

let kecamatanAktif = "";

function ambilLuas(atribut) {
  const mentah = atribut[KONFIG.kolomLuas];
  if (mentah === null || mentah === undefined || mentah === "") return NaN;
  if (typeof mentah === "number") return mentah;
  const dibersihkan = String(mentah).trim().replace(",", ".");
  return parseFloat(dibersihkan);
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

// Helper terpusat agar klik di dalam poligon, di atas titik wisata, maupun di luar poligon tetap mengisi Lokasi 1
function tetapkanLokasi1DariPeta(lat, lng) {
  map.closePopup();

  const wil = cariNamaWilayahPoligon(lng, lat);
  const labelWilayah =
    wil.kelDesa !== "-" ? `${wil.kelDesa}, Kec. ${wil.kecamatan}` : wil.kecamatan;

  titikKlikLokasi1 = {
    nama: `Titik (${lat.toFixed(5)}, ${lng.toFixed(5)}) - ${labelWilayah}`,
    jenis: "Titik Peta",
    kecamatan: wil.kecamatan,
    lat,
    lng,
  };

  if (markerLokasi1) map.removeLayer(markerLokasi1);
  markerLokasi1 = L.circleMarker([lat, lng], {
    radius: 7,
    fillColor: "#16A34A",
    color: "#FFFFFF",
    weight: 2,
    fillOpacity: 0.95,
  })
    .addTo(map)
    .bindPopup(`<strong>Lokasi 1 (Asal)</strong><br>${esc(titikKlikLokasi1.nama)}`)
    .openPopup();

  bangunKatalogLokasiP14();

  const infoRelasi = document.getElementById("info-relasi-lokasi");
  if (infoRelasi) {
    infoRelasi.textContent = `Lokasi 1 terpilih: ${titikKlikLokasi1.nama}.`;
  }
}

function padaSetiapKelurahan(feature, layer) {
  const a = feature.properties || {};
  const label = ambilNamaWilayah(a, KONFIG.kolomKelurahan, "Kelurahan");
  layer.bindTooltip(esc(label), { sticky: true });
  layer.bindPopup(
    isiPopup(a, KONFIG.kolomKelurahan, KONFIG.kolomKecamatanKelurahan, "Kelurahan")
  );
  layer.on({
    mouseover: saatMouseMasuk,
    mouseout: saatMouseKeluar,
    click: (e) => {
      if (!modeKlikLokasi1) return;
      L.DomEvent.stopPropagation(e);
      if (typeof layer.closePopup === "function") layer.closePopup();
      tetapkanLokasi1DariPeta(e.latlng.lat, e.latlng.lng);
    },
  });
}

function padaSetiapDesa(feature, layer) {
  const a = feature.properties || {};
  const label = ambilNamaWilayah(a, KONFIG.kolomDesa, "Desa");
  layer.bindTooltip(esc(label), { sticky: true });
  layer.bindPopup(
    isiPopup(a, KONFIG.kolomDesa, KONFIG.kolomKecamatanDesa, "Desa")
  );
  layer.on({
    mouseover: saatMouseMasuk,
    mouseout: saatMouseKeluar,
    click: (e) => {
      if (!modeKlikLokasi1) return;
      L.DomEvent.stopPropagation(e);
      if (typeof layer.closePopup === "function") layer.closePopup();
      tetapkanLokasi1DariPeta(e.latlng.lat, e.latlng.lng);
    },
  });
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
      click: (e) => {
        if (!modeKlikLokasi1) return;
        L.DomEvent.stopPropagation(e);
        if (typeof layer.closePopup === "function") layer.closePopup();
        tetapkanLokasi1DariPeta(e.latlng.lat, e.latlng.lng);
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

  perbaruiInfoDistribusi({
    judul,
    jumlahKel,
    jumlahDesa,
    totalLuas: total,
    jumlahPantai,
    jumlahAlam,
    jumlahSejarah,
    jumlahBudaya,
    jumlahReligi,
    totalWisata,
  });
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

// ---------- Pertemuan 13: Geolocation, Geocoding (Nominatim), & REST API ----------
function perbaruiStatusEksternal(teks) {
  const el = document.getElementById("status-eksternal");
  if (el) el.textContent = teks;
}

function cariNamaWilayahPoligon(lng, lat) {
  let kelDesa = "-";
  const cekLayer = (layerGroup, kolomNama, label) => {
    if (!layerGroup || kelDesa !== "-") return;
    layerGroup.eachLayer((lyr) => {
      if (kelDesa !== "-") return;
      const geom = lyr.feature?.geometry;
      if (titikDiDalamGeometri(lng, lat, geom)) {
        const nama = ambilNamaWilayah(lyr.feature?.properties || {}, kolomNama, label);
        kelDesa = `${label} ${nama}`;
      }
    });
  };

  cekLayer(kelurahanLayer, KONFIG.kolomKelurahan, "Kelurahan");
  cekLayer(desaLayer, KONFIG.kolomDesa, "Desa");

  const kec = dataKecamatanGlobal
    ? cariKecamatanDariTitik(lng, lat, dataKecamatanGlobal)
    : "";

  return {
    kecamatan: kec || "Di luar poligon kecamatan tersimpan",
    kelDesa,
  };
}

async function ambilCuacaTerkini(lat, lng) {
  const url =
    `${API_P13.cuacaOpenMeteo}?latitude=${encodeURIComponent(lat)}` +
    `&longitude=${encodeURIComponent(lng)}` +
    `&current=temperature_2m,relative_humidity_2m,wind_speed_10m` +
    `&timezone=auto`;

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`REST API cuaca gagal (HTTP ${res.status})`);
  }
  const json = await res.json();
  const curr = json.current || {};
  return {
    suhu: curr.temperature_2m,
    kelembapan: curr.relative_humidity_2m,
    angin: curr.wind_speed_10m,
  };
}

async function reverseGeocodeNominatim(lat, lng) {
  const url =
    `${API_P13.nominatimReverse}?format=jsonv2` +
    `&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}`;
  const res = await fetch(url, {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) {
    throw new Error(`Reverse geocoding gagal (HTTP ${res.status})`);
  }
  const data = await res.json();
  return data.display_name || "Alamat tidak ditemukan dari layanan geocoding";
}

async function forwardGeocodeNominatim(kueri) {
  const url =
    `${API_P13.nominatimSearch}?format=jsonv2&limit=5&countrycodes=id` +
    `&q=${encodeURIComponent(kueri)}`;
  const res = await fetch(url, {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) {
    throw new Error(`Pencarian geocoding gagal (HTTP ${res.status})`);
  }
  return await res.json();
}

function bersihkanLokasiPengguna() {
  if (markerLokasiPengguna) {
    map.removeLayer(markerLokasiPengguna);
    markerLokasiPengguna = null;
  }
  if (lingkaranAkurasi) {
    map.removeLayer(lingkaranAkurasi);
    lingkaranAkurasi = null;
  }
  if (markerHasilGeocode) {
    map.removeLayer(markerHasilGeocode);
    markerHasilGeocode = null;
  }
  koordinatGPSKini = null;
  perbaruiStatusEksternal("Marker lokasi dan hasil geocoding dibersihkan.");
}

async function tampilkanPosisiPengguna(pos) {
  const lat = pos.coords.latitude;
  const lng = pos.coords.longitude;
  const akurasi = pos.coords.accuracy || 0;

  koordinatGPSKini = {
    lat,
    lng,
    label: `Lokasi Saya (${lat.toFixed(5)}, ${lng.toFixed(5)})`,
  };

  if (markerLokasiPengguna) map.removeLayer(markerLokasiPengguna);
  if (lingkaranAkurasi) map.removeLayer(lingkaranAkurasi);

  markerLokasiPengguna = L.circleMarker([lat, lng], {
    radius: 8,
    fillColor: "#2563EB",
    color: "#FFFFFF",
    weight: 2,
    opacity: 1,
    fillOpacity: 0.95,
  }).addTo(map);

  lingkaranAkurasi = L.circle([lat, lng], {
    radius: akurasi,
    color: "#2563EB",
    fillColor: "#3B82F6",
    fillOpacity: 0.14,
    weight: 1,
  }).addTo(map);

  map.setView([lat, lng], Math.max(map.getZoom(), 14), { animate: true });

  const wilayah = cariNamaWilayahPoligon(lng, lat);
  const ringkasLokasi =
    `Koordinat: ${lat.toFixed(6)}, ${lng.toFixed(6)} (±${Math.round(akurasi)} m) | ` +
    `${wilayah.kelDesa}, Kec. ${wilayah.kecamatan}`;

  markerLokasiPengguna
    .bindPopup(
      `<strong>Lokasi Saya</strong><br>` +
        `${esc(wilayah.kelDesa)}<br>` +
        `Kecamatan: ${esc(wilayah.kecamatan)}<br>` +
        `Koordinat: ${lat.toFixed(6)}, ${lng.toFixed(6)}<br>` +
        `Akurasi: &plusmn;${Math.round(akurasi)} m`
    )
    .openPopup();

  perbaruiStatusEksternal(`Memuat reverse geocoding & cuaca... (${ringkasLokasi})`);

  const [alamat, cuaca] = await Promise.all([
    reverseGeocodeNominatim(lat, lng).catch(() => "Alamat tidak tersedia"),
    ambilCuacaTerkini(lat, lng).catch(() => null),
  ]);

  const teksCuaca = cuaca
    ? `Suhu ${cuaca.suhu}°C, lembap ${cuaca.kelembapan}%, angin ${cuaca.angin} km/j`
    : "Data cuaca tidak tersedia";

  markerLokasiPengguna.setPopupContent(
    `<strong>Lokasi Saya</strong><br>` +
      `${esc(wilayah.kelDesa)}<br>` +
      `Kecamatan: ${esc(wilayah.kecamatan)}<br>` +
      `Alamat: ${esc(alamat)}<br>` +
      `Cuaca: ${esc(teksCuaca)}<br>` +
      `Koordinat: ${lat.toFixed(6)}, ${lng.toFixed(6)} (&plusmn;${Math.round(akurasi)} m)`
  );

  perbaruiStatusEksternal(`${ringkasLokasi} | Alamat: ${alamat} | Cuaca: ${teksCuaca}`);
}

function tanganiErrorGeolocation(err) {
  const pesanMap = {
    1: "Izin lokasi ditolak oleh browser/pengguna.",
    2: "Informasi lokasi tidak tersedia / sinyal GPS lemah.",
    3: "Permintaan lokasi melebihi batas waktu (timeout).",
  };
  const detail = pesanMap[err.code] || err.message || "Gagal mengambil lokasi.";
  perbaruiStatusEksternal(`Geolocation gagal: ${detail}`);
}

function mintaLokasiPengguna() {
  if (!("geolocation" in navigator)) {
    perbaruiStatusEksternal("Browser ini tidak mendukung Geolocation.");
    return;
  }
  if (
    !window.isSecureContext &&
    location.hostname !== "localhost" &&
    location.hostname !== "127.0.0.1"
  ) {
    perbaruiStatusEksternal(
      "Geolocation umumnya memerlukan koneksi HTTPS atau localhost."
    );
  }
  perbaruiStatusEksternal("Mengambil lokasi perangkat...");
  navigator.geolocation.getCurrentPosition(
    tampilkanPosisiPengguna,
    tanganiErrorGeolocation,
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
  );
}

function buatKontrolPertemuan13() {
  const kontrol = L.control({ position: "topleft" });

  kontrol.onAdd = function () {
    const wadah = L.DomUtil.create("div", "kontrol-pertemuan13");
    L.DomEvent.disableClickPropagation(wadah);
    L.DomEvent.disableScrollPropagation(wadah);

    wadah.innerHTML =
      `<div class="judul-p13">Geolocation &amp; Geocoding</div>` +
      `<div class="baris-aksi-geo">` +
      `<button type="button" id="btn-lokasi-saya" class="btn-geo">Lokasi Saya</button>` +
      `<button type="button" id="btn-hapus-lokasi" class="btn-geo-sekunder">Bersihkan</button>` +
      `</div>` +
      `<form id="form-geocode" class="form-geocode">` +
      `<input type="text" id="input-geocode" placeholder="Cari alamat / lokasi..." autocomplete="off">` +
      `<button type="submit">Cari</button>` +
      `</form>` +
      `<ul id="hasil-geocode" class="hasil-geocode" hidden></ul>`;

    const btnLokasi = wadah.querySelector("#btn-lokasi-saya");
    const btnHapus = wadah.querySelector("#btn-hapus-lokasi");
    const formGeo = wadah.querySelector("#form-geocode");
    const inputGeo = wadah.querySelector("#input-geocode");
    const listGeo = wadah.querySelector("#hasil-geocode");

    btnLokasi.addEventListener("click", mintaLokasiPengguna);
    btnHapus.addEventListener("click", bersihkanLokasiPengguna);

    formGeo.addEventListener("submit", async (e) => {
      e.preventDefault();
      const kueri = inputGeo.value.trim();
      if (!kueri) return;

      listGeo.hidden = false;
      listGeo.innerHTML = `<li>Mencari "${esc(kueri)}"...</li>`;
      perbaruiStatusEksternal(`Mencari "${kueri}" via Nominatim...`);

      try {
        const hasil = await forwardGeocodeNominatim(kueri);
        listGeo.innerHTML = "";
        if (!Array.isArray(hasil) || hasil.length === 0) {
          listGeo.innerHTML = `<li>Tidak ada hasil ditemukan.</li>`;
          perbaruiStatusEksternal(`Hasil geocoding untuk "${kueri}" tidak ditemukan.`);
          return;
        }

        hasil.forEach((item) => {
          const lat = parseFloat(item.lat);
          const lon = parseFloat(item.lon);
          const li = document.createElement("li");
          li.textContent = item.display_name;
          li.addEventListener("click", async () => {
            if (Number.isNaN(lat) || Number.isNaN(lon)) return;
            if (markerHasilGeocode) map.removeLayer(markerHasilGeocode);

            markerHasilGeocode = L.marker([lat, lon])
              .addTo(map)
              .bindPopup(
                `<strong>Hasil Geocoding</strong><br>${esc(item.display_name)}<br>` +
                  `Koordinat: ${lat.toFixed(6)}, ${lon.toFixed(6)}`
              )
              .openPopup();

            map.setView([lat, lon], 14, { animate: true });
            const wilayah = cariNamaWilayahPoligon(lon, lat);
            listGeo.hidden = true;

            try {
              const cuaca = await ambilCuacaTerkini(lat, lon);
              perbaruiStatusEksternal(
                `Geocoding: ${item.display_name} (${wilayah.kelDesa}, Kec. ${wilayah.kecamatan}) | ` +
                  `Cuaca: ${cuaca.suhu}°C, lembap ${cuaca.kelembapan}%, angin ${cuaca.angin} km/j`
              );
            } catch {
              perbaruiStatusEksternal(
                `Geocoding: ${item.display_name} (${wilayah.kelDesa}, Kec. ${wilayah.kecamatan})`
              );
            }
          });
          listGeo.appendChild(li);
        });
      } catch (err) {
        listGeo.innerHTML = `<li>${esc(err.message)}</li>`;
        perbaruiStatusEksternal(err.message);
      }
    });

    return wadah;
  };

  kontrol.addTo(map);
}

// ---------- Pertemuan 14: Distribusi Data GIS & Relasi Lokasi 1 -> Lokasi 2 ----------
function perbaruiInfoDistribusi(stats) {
  const el = document.getElementById("info-distribusi");
  if (!el) return;
  el.textContent =
    `Distribusi [${stats.judul}]: ${stats.jumlahKel} kelurahan, ${stats.jumlahDesa} desa ` +
    `(${fmt.format(stats.totalLuas)} ha) | ${stats.totalWisata} wisata ` +
    `(Pantai ${stats.jumlahPantai}, Alam ${stats.jumlahAlam}, Sejarah ${stats.jumlahSejarah}, ` +
    `Budaya ${stats.jumlahBudaya}, Religi ${stats.jumlahReligi})`;
}

function picuUnduhBerkas(konten, namaFile, tipeMime) {
  const blob = new Blob([konten], { type: tipeMime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = namaFile;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function unduhRekapCSV() {
  const baris = [
    ["Kategori_Layer", "Nama", "Kecamatan", "Jenis", "Luas_Ha", "Lintang", "Bujur"],
  ];

  katalogLokasiP14.forEach((item) => {
    if (kecamatanAktif && item.jenis !== "Kecamatan") {
      if (!cocokKecamatan(item.kecamatan, kecamatanAktif)) return;
    }
    baris.push([
      item.jenis,
      item.nama,
      item.kecamatan,
      item.tipe,
      Number.isNaN(item.luas) ? "" : item.luas,
      item.lat.toFixed(6),
      item.lng.toFixed(6),
    ]);
  });

  const csv = baris
    .map((kol) =>
      kol
        .map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`)
        .join(",")
    )
    .join("\n");

  const labelFilter = kecamatanAktif
    ? kecamatanAktif.toLowerCase().replace(/[^a-z0-9]+/g, "_")
    : "semua_kecamatan";
  picuUnduhBerkas(csv, `distribusi_gis_${labelFilter}.csv`, "text/csv;charset=utf-8;");
}

function unduhGeoJSONTersaring() {
  const features = [];

  katalogLokasiP14.forEach((item) => {
    if (!item.feature) return;
    if (kecamatanAktif && item.jenis !== "Kecamatan") {
      if (!cocokKecamatan(item.kecamatan, kecamatanAktif)) return;
    }
    features.push({
      type: "Feature",
      properties: {
        ...(item.feature.properties || {}),
        _kategori_webgis: item.jenis,
        _kecamatan_efektif: item.kecamatan,
      },
      geometry: item.feature.geometry,
    });
  });

  const fc = {
    type: "FeatureCollection",
    name: "Distribusi_WebGIS_Sabu_Raijua",
    features,
  };

  const labelFilter = kecamatanAktif
    ? kecamatanAktif.toLowerCase().replace(/[^a-z0-9]+/g, "_")
    : "semua_kecamatan";
  picuUnduhBerkas(
    JSON.stringify(fc, null, 2),
    `distribusi_gis_${labelFilter}.geojson`,
    "application/geo+json;charset=utf-8;"
  );
}

function ambilPusatLayer(layer) {
  if (!layer) return null;
  if (typeof layer.getLatLng === "function") {
    const ll = layer.getLatLng();
    return { lat: ll.lat, lng: ll.lng };
  }
  if (typeof layer.getBounds === "function" && layer.getBounds().isValid()) {
    const c = layer.getBounds().getCenter();
    return { lat: c.lat, lng: c.lng };
  }
  return null;
}

function bangunKatalogLokasiP14() {
  const selAsal = document.getElementById("lokasi-asal");
  const selTujuan = document.getElementById("lokasi-tujuan");
  const pilihanAsalSebelumnya = selAsal ? selAsal.value : "";
  const pilihanTujuanSebelumnya = selTujuan ? selTujuan.value : "";

  katalogLokasiP14 = [];

  const tambahWilayah = (layerGroup, jenis, kolomNama, kolomKec) => {
    if (!layerGroup) return;
    layerGroup.eachLayer((lyr) => {
      const prop = lyr.feature?.properties || {};
      const nama = ambilNamaWilayah(prop, kolomNama, "");
      const pusat = ambilPusatLayer(lyr);
      if (!nama || !pusat) return;
      katalogLokasiP14.push({
        id: `${jenis}::${nama}::${pusat.lat.toFixed(5)},${pusat.lng.toFixed(5)}`,
        nama,
        jenis,
        kecamatan: ambilKecamatanWilayah(prop, kolomKec) || "Kabupaten Sabu Raijua",
        luas: ambilLuas(prop),
        lat: pusat.lat,
        lng: pusat.lng,
        tipe: jenis,
        feature: lyr.feature,
      });
    });
  };

  const tambahWisata = (layerGroup, jenis) => {
    if (!layerGroup) return;
    layerGroup.eachLayer((lyr) => {
      const prop = lyr.feature?.properties || {};
      const nama = ambilNamaWisata(prop, "");
      const pusat = ambilPusatLayer(lyr);
      if (!nama || !pusat) return;
      katalogLokasiP14.push({
        id: `${jenis}::${nama}::${pusat.lat.toFixed(5)},${pusat.lng.toFixed(5)}`,
        nama,
        jenis,
        kecamatan: prop._kecamatanEfektif || "Kabupaten Sabu Raijua",
        luas: NaN,
        lat: pusat.lat,
        lng: pusat.lng,
        tipe: jenis,
        feature: lyr.feature,
      });
    });
  };

  if (kecamatanLayer) {
    kecamatanLayer.eachLayer((lyr) => {
      const prop = lyr.feature?.properties || {};
      const nama = String(prop[KONFIG.kolomKecamatan] ?? "").trim();
      const pusat = ambilPusatLayer(lyr);
      if (!nama || !pusat) return;
      katalogLokasiP14.push({
        id: `Kecamatan::${nama}::${pusat.lat.toFixed(5)},${pusat.lng.toFixed(5)}`,
        nama,
        jenis: "Kecamatan",
        kecamatan: "Kabupaten Sabu Raijua",
        luas: NaN,
        lat: pusat.lat,
        lng: pusat.lng,
        tipe: "Kecamatan",
        feature: lyr.feature,
      });
    });
  }

  tambahWilayah(kelurahanLayer, "Kelurahan", KONFIG.kolomKelurahan, KONFIG.kolomKecamatanKelurahan);
  tambahWilayah(desaLayer, "Desa", KONFIG.kolomDesa, KONFIG.kolomKecamatanDesa);
  tambahWisata(wisataPantaiLayer, "Wisata Pantai");
  tambahWisata(wisataAlamLayer, "Wisata Alam");
  tambahWisata(wisataSejarahLayer, "Wisata Sejarah");
  tambahWisata(wisataBudayaLayer, "Wisata Budaya");
  tambahWisata(wisataReligiLayer, "Wisata Religi");

  if (!selAsal || !selTujuan) return;

  selAsal.innerHTML = `<option value="">-- Pilih Lokasi 1 --</option>`;
  selTujuan.innerHTML = `<option value="">-- Pilih Lokasi 2 --</option>`;

  if (titikKlikLokasi1) {
    const optKlik = document.createElement("option");
    optKlik.value = "__KLIK_PETA__";
    optKlik.textContent = `[Titik Peta] ${titikKlikLokasi1.nama}`;
    selAsal.appendChild(optKlik);
  }

  katalogLokasiP14.forEach((item) => {
    const label = `${item.nama} (${item.jenis} - ${item.kecamatan})`;
    const o1 = document.createElement("option");
    o1.value = item.id;
    o1.textContent = label;
    selAsal.appendChild(o1);

    const o2 = document.createElement("option");
    o2.value = item.id;
    o2.textContent = label;
    selTujuan.appendChild(o2);
  });

  if (titikKlikLokasi1) {
    selAsal.value = "__KLIK_PETA__";
  } else if (pilihanAsalSebelumnya) {
    selAsal.value = pilihanAsalSebelumnya;
  }
  if (pilihanTujuanSebelumnya) {
    selTujuan.value = pilihanTujuanSebelumnya;
  }
}

function jarakHaversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

async function ambilRuteOSRM(lat1, lng1, lat2, lng2) {
  const url =
    `${API_P13.osrmRoute}/${encodeURIComponent(lng1)},${encodeURIComponent(lat1)};` +
    `${encodeURIComponent(lng2)},${encodeURIComponent(lat2)}` +
    `?overview=full&geometries=geojson`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`OSRM HTTP ${res.status}`);
  const data = await res.json();
  const route = data.routes && data.routes[0];
  if (!route || !route.geometry || !Array.isArray(route.geometry.coordinates)) {
    throw new Error("Rute tidak ditemukan");
  }
  const coordsLatLng = route.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
  return {
    coordsLatLng,
    jarakKm: route.distance / 1000,
    durasiMenit: route.duration / 60,
  };
}

function hapusGarisRelasi() {
  if (garisRelasiLokasi) {
    map.removeLayer(garisRelasiLokasi);
    garisRelasiLokasi = null;
  }
  if (markerLokasi1) {
    map.removeLayer(markerLokasi1);
    markerLokasi1 = null;
  }
  if (markerLokasi2) {
    map.removeLayer(markerLokasi2);
    markerLokasi2 = null;
  }
  const info = document.getElementById("info-relasi-lokasi");
  if (info) {
    info.textContent = "Garis penghubung lokasi dibersihkan.";
  }
}

async function hubungkanLokasi1KeLokasi2() {
  const selAsal = document.getElementById("lokasi-asal");
  const selTujuan = document.getElementById("lokasi-tujuan");
  const info = document.getElementById("info-relasi-lokasi");
  if (!selAsal || !selTujuan || !info) return;

  const asal =
    selAsal.value === "__KLIK_PETA__"
      ? titikKlikLokasi1
      : katalogLokasiP14.find((x) => x.id === selAsal.value);
  const tujuan = katalogLokasiP14.find((x) => x.id === selTujuan.value);

  if (!asal || !tujuan) {
    info.textContent = "Pilih Lokasi 1 dan Lokasi 2 terlebih dahulu.";
    return;
  }

  if (markerLokasi1) map.removeLayer(markerLokasi1);
  if (markerLokasi2) map.removeLayer(markerLokasi2);
  if (garisRelasiLokasi) map.removeLayer(garisRelasiLokasi);

  markerLokasi1 = L.circleMarker([asal.lat, asal.lng], {
    radius: 7,
    fillColor: "#16A34A",
    color: "#FFFFFF",
    weight: 2,
    fillOpacity: 0.95,
  })
    .addTo(map)
    .bindPopup(`<strong>Lokasi 1 (Asal)</strong><br>${esc(asal.nama)}`);

  markerLokasi2 = L.circleMarker([tujuan.lat, tujuan.lng], {
    radius: 7,
    fillColor: "#DC2626",
    color: "#FFFFFF",
    weight: 2,
    fillOpacity: 0.95,
  })
    .addTo(map)
    .bindPopup(`<strong>Lokasi 2 (Tujuan)</strong><br>${esc(tujuan.nama)}`);

  const jarakLurus = jarakHaversineKm(asal.lat, asal.lng, tujuan.lat, tujuan.lng);

  try {
    const rute = await ambilRuteOSRM(asal.lat, asal.lng, tujuan.lat, tujuan.lng);
    garisRelasiLokasi = L.polyline(rute.coordsLatLng, {
      color: "#0284C7",
      weight: 4,
      opacity: 0.9,
    }).addTo(map);

    map.fitBounds(garisRelasiLokasi.getBounds(), { padding: [30, 30] });
    info.textContent =
      `Lokasi 1 (${asal.nama}) → Lokasi 2 (${tujuan.nama}): ` +
      `jarak rute ${fmt.format(rute.jarakKm)} km (~${Math.round(rute.durasiMenit)} menit), ` +
      `jarak lurus ${fmt.format(jarakLurus)} km.`;
  } catch {
    garisRelasiLokasi = L.polyline(
      [
        [asal.lat, asal.lng],
        [tujuan.lat, tujuan.lng],
      ],
      {
        color: "#0284C7",
        weight: 3.5,
        dashArray: "6, 6",
        opacity: 0.9,
      }
    ).addTo(map);

    map.fitBounds(garisRelasiLokasi.getBounds(), { padding: [30, 30] });
    info.textContent =
      `Lokasi 1 (${asal.nama}) → Lokasi 2 (${tujuan.nama}): ` +
      `jarak garis lurus ${fmt.format(jarakLurus)} km (garis penghubung langsung).`;
  }
}

function siapkanPertemuan14() {
  bangunKatalogLokasiP14();

  const btnCsv = document.getElementById("unduh-csv");
  const btnGeojson = document.getElementById("unduh-geojson");
  const btnGpsL1 = document.getElementById("set-lokasi1-gps");
  const btnKlikPeta = document.getElementById("toggle-klik-peta");
  const btnRute = document.getElementById("tampilkan-rute");
  const btnHapusRute = document.getElementById("bersihkan-rute");
  const infoRelasi = document.getElementById("info-relasi-lokasi");

  if (btnCsv) btnCsv.addEventListener("click", unduhRekapCSV);
  if (btnGeojson) btnGeojson.addEventListener("click", unduhGeoJSONTersaring);
  if (btnRute) btnRute.addEventListener("click", hubungkanLokasi1KeLokasi2);
  if (btnHapusRute) btnHapusRute.addEventListener("click", hapusGarisRelasi);

  if (btnGpsL1) {
    btnGpsL1.addEventListener("click", () => {
      if (!koordinatGPSKini) {
        if (infoRelasi) {
          infoRelasi.textContent =
            "Koordinat GPS belum aktif. Klik tombol 'Lokasi Saya' terlebih dahulu.";
        }
        return;
      }
      titikKlikLokasi1 = {
        nama: koordinatGPSKini.label,
        jenis: "GPS Pengguna",
        kecamatan: "-",
        lat: koordinatGPSKini.lat,
        lng: koordinatGPSKini.lng,
      };
      bangunKatalogLokasiP14();
      if (infoRelasi) {
        infoRelasi.textContent = `Lokasi 1 diatur ke ${titikKlikLokasi1.nama}.`;
      }
    });
  }

  if (btnKlikPeta) {
    btnKlikPeta.addEventListener("click", () => {
      modeKlikLokasi1 = !modeKlikLokasi1;
      btnKlikPeta.textContent = modeKlikLokasi1 ? "Klik Peta: On" : "Klik Peta: Off";
      btnKlikPeta.classList.toggle("aktif-mode", modeKlikLokasi1);
      if (infoRelasi) {
        infoRelasi.textContent = modeKlikLokasi1
          ? "Mode Klik Peta aktif: klik di dalam atau luar poligon untuk menentukan Lokasi 1."
          : "Mode Klik Peta dimatikan.";
      }
    });
  }

  const paneOverlay = map.getPane("overlayPane");
  if (paneOverlay) {
    paneOverlay.addEventListener(
      "click",
      (ev) => {
        if (!modeKlikLokasi1) return;
        ev.stopPropagation();
        const latlng = map.mouseEventToLatLng(ev);
        tetapkanLokasi1DariPeta(latlng.lat, latlng.lng);
      },
      true
    );
  }

  map.on("click", (e) => {
    if (!modeKlikLokasi1) return;
    tetapkanLokasi1DariPeta(e.latlng.lat, e.latlng.lng);
  });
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

    dataKecamatanGlobal = dataKec;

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
      interactive: false,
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
    buatKontrolPertemuan13();
    siapkanPertemuan14();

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
