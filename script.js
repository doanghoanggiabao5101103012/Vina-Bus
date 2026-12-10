// ============================================================
//  VINA-BUS : TÌM ĐƯỜNG XE BUÝT (bản script đơn giản, dễ đọc)
//  Cấu trúc file gồm các phần, đánh số từ 1 đến 11:
//  1. Cấu hình  ->  2. Trạng thái  ->  3. DOM  ->  4. Bản đồ
//  5. Đọc dữ liệu  ->  6. Tiện ích tọa độ  ->  7. Đặt điểm
//  8. Chế độ ghim  ->  9. Sự kiện panel  ->  10. Vẽ kết quả
//  11. Khởi động
// ============================================================


// ================= 1. CẤU HÌNH =================
// Mọi hằng số chỉnh sửa được đều để ở đây, không rải rác trong code.
const CFG = {
  fileNode:     "data/A..MapNode.txt",         // file đồ thị (id lat lon loại)
  fileDuongBus: "data/A..DườngĐiXeBus.txt",    // file đường xe bus chạy giữa 2 trạm (để vẽ đường cong)
  fileTuyen:    "data/A..CácTuyếnXeBus.txt",   // file danh sách tuyến (id, số hiệu, tên)
  fileKetQua:   "data/A..ketqua.txt",          // file kết quả do C++ ghi

  tamBanDo: [10.7769, 106.7009],               // tâm bản đồ khi mở trang: Quận 1
  zoom: 15,                                    // mức zoom ban đầu

  // vùng có dữ liệu (điểm nằm ngoài vùng này thì báo lỗi)
  bien: { latMin: 10.7587, latMax: 10.7957, lonMin: 106.6839, lonMax: 106.7165 },

  nguongM: 300,                                // điểm cách node đi bộ quá 300m thì từ chối
  mau: { dau: "gold", cuoi: "orange" },        // màu marker điểm đầu / điểm cuối
};


// ================= 2. TRẠNG THÁI =================
// state là "bộ nhớ" của trang: mọi dữ liệu đang dùng đều nằm ở đây.
const state = {
  toaDoNode: [],        // toaDoNode[id] = [lat, lon] : tọa độ của node có số thứ tự id
  loaiNode: [],         // loaiNode[id]  = 0 (đi bộ) hoặc 1 (trạm bus)

  duongBus: {},         // duongBus["tuyến_trạmĐầu_trạmCuối"] = danh sách điểm xe chạy qua
  tuyen: {},            // tuyen[route_id] = { ref: số hiệu, name: tên tuyến }

  dangGhim: null,       // "dau" | "cuoi" | null : đang bật chế độ ghim bản đồ cho điểm nào
  diem:   { dau: null, cuoi: null },  // diem.dau / diem.cuoi = { toaDo, id, khoangCach }
  marker: { dau: null, cuoi: null },  // marker (chấm tròn) trên bản đồ của 2 điểm
};


// ================= 3. THAM CHIẾU DOM =================
// Lấy sẵn các phần tử HTML cần dùng, tránh gọi getElementById nhiều lần.
const $ = function (id) {
  return document.getElementById(id);
};

const el = {
  panel:    $("panel"),
  btnToggle: $("btnToggle"),   // nút đóng/mở panel
  btnSwap:  $("btnSwap"),      // nút đổi chỗ 2 điểm
  btnTim:   $("btnTim"),       // nút Tìm đường
  thongBao: $("thongBao"),     // ô thông báo / tóm tắt lộ trình

  input: { dau: $("input-dau"), cuoi: $("input-cuoi") },  // ô nhập tọa độ
  ghim:  { dau: $("ghim-dau"),  cuoi: $("ghim-cuoi")  },  // nút ghim bản đồ
  hint:  { dau: $("hint-dau"),  cuoi: $("hint-cuoi")  },  // dòng gợi ý dưới ô nhập
};


// ================= 4. BẢN ĐỒ =================
const map = L.map("map", { zoomControl: false }).setView(CFG.tamBanDo, CFG.zoom);

// Nút zoom đặt bên phải trên, tránh bị bottom sheet che trên điện thoại
L.control.zoom({ position: "topright" }).addTo(map);

// Ảnh nền bản đồ lấy từ OpenStreetMap
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: "© OpenStreetMap contributors",
}).addTo(map);

// Kiểm tra màn hình nhỏ (điện thoại), khớp với breakpoint md của Tailwind
const laDienThoai = window.matchMedia("(max-width: 767px)");

// Nhóm chứa mọi nét vẽ của kết quả. Muốn xóa kết quả cũ chỉ cần lopKetQua.clearLayers()
const lopKetQua = L.layerGroup().addTo(map);


// ================= 5. ĐỌC DỮ LIỆU =================

// Hàm phụ: cắt nội dung file thành mảng các dòng, bỏ qua dòng trống
function catDong(chuoi) {
  const tatCaDong = chuoi.split(/\r?\n/);   // tách theo xuống dòng (chịu được file Windows lẫn Linux)
  const ketQua = [];
  for (let i = 0; i < tatCaDong.length; i++) {
    const dong = tatCaDong[i].trim();
    if (dong !== "") {
      ketQua.push(dong);
    }
  }
  return ketQua;
}

// Đọc A..MapNode.txt
// File có dạng: dòng đầu "n m" (n = số node), rồi n dòng "id lat lon loai"
// Trả về { toaDoNode, loaiNode }
function docGraph(text) {
  const cacDong = catDong(text);

  const soNode = Number(cacDong[0].split(" ")[0]);   // số node là số đầu tiên của dòng đầu

  const toaDoNode = [];
  const loaiNode = [];

  // đọc từng dòng node, bắt đầu từ dòng 1 (dòng 0 là dòng đầu "n m")
  for (let i = 1; i <= soNode; i++) {
    const phan = cacDong[i].split(" ");   // ["id", "lat", "lon", "loai"] dạng chữ
    const id   = Number(phan[0]);
    const lat  = Number(phan[1]);
    const lon  = Number(phan[2]);
    const loai = Number(phan[3]);

    toaDoNode[id] = [lat, lon];
    loaiNode[id]  = loai;
  }

  return { toaDoNode: toaDoNode, loaiNode: loaiNode };
}

// Đọc A..DườngĐiXeBus.txt
// File gồm nhiều khối, mỗi khối:
//   dòng đầu: "tuyến trạmĐầu trạmSau sốĐiểm"
//   tiếp theo: sốĐiểm dòng tọa độ "lat lon"
// Trả về duongBus["tuyến_trạmĐầu_trạmSau"] = [[lat, lon], ...]
function docBusRoute(text) {
  const cacDong = catDong(text);
  const duongBus = {};

  let i = 0;
  while (i < cacDong.length) {
    // đọc dòng tiêu đề của một khối
    const phan = cacDong[i].split(" ");
    const tuyen   = Number(phan[0]);
    const tramDau = Number(phan[1]);
    const tramSau = Number(phan[2]);
    const soDiem  = Number(phan[3]);
    i = i + 1;

    // đọc đúng soDiem dòng tọa độ ngay sau dòng tiêu đề
    const cacDiem = [];
    for (let j = 0; j < soDiem; j++) {
      const toaDo = cacDong[i].split(" ");
      const lat = Number(toaDo[0]);
      const lon = Number(toaDo[1]);
      cacDiem.push([lat, lon]);
      i = i + 1;
    }

    // khóa của đoạn này: "tuyến_trạmĐầu_trạmSau"
    const khoa = tuyen + "_" + tramDau + "_" + tramSau;
    duongBus[khoa] = cacDiem;
  }

  return duongBus;
}

// Đọc A..CácTuyếnXeBus.txt
// Mỗi dòng: "id<TAB>số hiệu<TAB>tên" (tên có dấu cách nên tách bằng Tab, không tách bằng " ")
// Trả về tuyen[route_id] = { ref, name }
function docRoutes(text) {
  const cacDong = catDong(text);
  const tuyen = {};

  for (let i = 0; i < cacDong.length; i++) {
    const phan = cacDong[i].split("\t");
    const id   = Number(phan[0]);
    const ref  = phan[1];    // số hiệu tuyến, vd "03"
    const name = phan[2];    // tên tuyến

    tuyen[id] = { ref: ref, name: name };
  }

  return tuyen;
}

// Đọc A..ketqua.txt (file C++ ghi sau khi tìm đường)
// Mỗi dòng là một đoạn đường: "route_id id id id ..."
//   route_id = -1  : đoạn đi bộ, các id là node đi bộ
//   route_id >= 0  : đoạn đi xe buýt, các id là trạm bus
// Trả về mảng [{ route, ids, points }]
function docKetQua(text, toaDoNode, duongBus) {
  const cacDong = catDong(text);
  const ketQua = [];

  for (let i = 0; i < cacDong.length; i++) {
    const phan = cacDong[i].split(" ");
    const route = Number(phan[0]);

    // gom các id còn lại (từ vị trí 1 trở đi) vào mảng ids
    const ids = [];
    for (let j = 1; j < phan.length; j++) {
      ids.push(Number(phan[j]));
    }

    let points;   // danh sách tọa độ [lat, lon] của đoạn này, dùng để vẽ

    if (route === -1) {
      // đoạn đi bộ: đổi từng id node sang tọa độ
      points = [];
      for (let j = 0; j < ids.length; j++) {
        points.push(toaDoNode[ids[j]]);
      }
    } else {
      // đoạn đi buýt: nối các đường cong giữa từng cặp trạm liền kề
      points = [toaDoNode[ids[0]]];   // bắt đầu từ trạm lên xe

      for (let j = 0; j + 1 < ids.length; j++) {
        const tramDangXet = ids[j];
        const tramKeTiep  = ids[j + 1];

        // tra các điểm xe chạy giữa 2 trạm (khóa "tuyến_trạmĐầu_trạmSau")
        const khoa = route + "_" + tramDangXet + "_" + tramKeTiep;
        const duongGiua = duongBus[khoa];

        // có đường cong thì thêm từng điểm vào, thiếu thì bỏ qua
        if (duongGiua !== undefined) {
          for (let k = 0; k < duongGiua.length; k++) {
            points.push(duongGiua[k]);
          }
        }

        // luôn thêm tọa độ trạm kế tiếp để nét vẽ liền mạch
        points.push(toaDoNode[tramKeTiep]);
      }
    }

    ketQua.push({ route: route, ids: ids, points: points });
  }

  return ketQua;
}

// Tải 3 file dữ liệu cố định lúc mở trang (file kết quả tải riêng mỗi lần bấm Tìm đường)
async function napDuLieu() {
  // tải cả 3 file cùng lúc cho nhanh, chờ đủ cả 3 rồi mới làm tiếp
  const [chuNode, chuDuongBus, chuTuyen] = await Promise.all([
    fetch(CFG.fileNode).then(x => x.text()),
    fetch(CFG.fileDuongBus).then(x => x.text()),
    fetch(CFG.fileTuyen).then(x => x.text()),
  ]);

  const g = docGraph(chuNode);
  state.toaDoNode = g.toaDoNode;
  state.loaiNode  = g.loaiNode;
  state.duongBus  = docBusRoute(chuDuongBus);
  state.tuyen     = docRoutes(chuTuyen);
}


// ================= 6. TIỆN ÍCH TỌA ĐỘ =================

// Đọc ô nhập "10.77, 106.70" -> trả về [10.77, 106.70]
// Nếu nhập sai định dạng thì trả về null
function docToaDo(chuoi) {
  const phan = chuoi.trim().split(/[,\s]+/);   // tách theo dấu phẩy hoặc dấu cách

  if (phan.length !== 2) {
    return null;   // phải có đúng 2 số
  }

  const lat = Number(phan[0]);
  const lon = Number(phan[1]);

  // isNaN = không phải số hợp lệ
  if (isNaN(lat) || isNaN(lon)) {
    return null;
  }

  return [lat, lon];
}

// Kiểm tra một điểm có nằm trong vùng có dữ liệu không
function trongVung(toaDo) {
  const lat = toaDo[0];
  const lon = toaDo[1];
  const b = CFG.bien;

  if (lat < b.latMin || lat > b.latMax) return false;
  if (lon < b.lonMin || lon > b.lonMax) return false;
  return true;
}

// Khoảng cách giữa 2 điểm (đơn vị: mét)
// Công thức xấp xỉ phẳng, đủ chính xác ở quy mô thành phố
function khoangCachM(a, b) {
  const dx = (a[1] - b[1]) * 111320 * Math.cos(a[0] * Math.PI / 180);   // chênh kinh độ
  const dy = (a[0] - b[0]) * 110540;                                    // chênh vĩ độ
  return Math.sqrt(dx * dx + dy * dy);
}

// Tìm node đi bộ (loại 0) gần một tọa độ nhất
// Trả về { id, khoangCach }. Nếu không tìm thấy node nào thì id = -1
function timNodeGanNhat(toaDo) {
  let idGanNhat = -1;
  let kcGanNhat = Infinity;

  for (let i = 0; i < state.toaDoNode.length; i++) {
    if (state.loaiNode[i] !== 0) continue;   // chỉ xét node đi bộ, bỏ qua trạm bus

    const kc = khoangCachM(toaDo, state.toaDoNode[i]);
    if (kc < kcGanNhat) {
      kcGanNhat = kc;
      idGanNhat = i;
    }
  }

  return { id: idGanNhat, khoangCach: kcGanNhat };
}


// ================= 7. ĐẶT / HIỂN THỊ ĐIỂM =================

// Báo lỗi cho điểm "dau" hoặc "cuoi", trả về false để hàm gọi lại dùng tiếp
function baoLoi(loai, msg) {
  el.hint[loai].textContent = msg;
  el.hint[loai].classList.add("text-red-500");
  return false;
}

// Đặt điểm đầu/cuối tại tọa độ cho trước
// Các bước: kiểm tra vùng -> tìm node gần nhất -> kiểm tra ngưỡng -> lưu + vẽ
// Trả về true nếu đặt thành công
function datDiem(loai, toaDo) {
  if (trongVung(toaDo) === false) {
    return baoLoi(loai, "Ngoài vùng có dữ liệu");
  }

  const nodeGanNhat = timNodeGanNhat(toaDo);
  if (nodeGanNhat.khoangCach > CFG.nguongM) {
    return baoLoi(loai, "Không có đường đi bộ gần vị trí này");
  }

  state.diem[loai] = {
    toaDo: toaDo,
    id: nodeGanNhat.id,
    khoangCach: nodeGanNhat.khoangCach,
  };

  veDiem(loai);
  return true;
}

// Vẽ lại ô nhập + dòng gợi ý + marker của một điểm, dựa trên state hiện tại
function veDiem(loai) {
  const d = state.diem[loai];

  // luôn xóa marker cũ trước (nếu có)
  if (state.marker[loai] !== null) {
    map.removeLayer(state.marker[loai]);
    state.marker[loai] = null;
  }

  el.hint[loai].classList.remove("text-red-500");

  if (d === null) {
    // điểm bị xóa / chưa đặt: làm tròn ô nhập và gợi ý
    el.input[loai].value = "";
    el.hint[loai].textContent = "";
    return;
  }

  // điền tọa độ vào ô nhập
  el.input[loai].value = d.toaDo[0].toFixed(6) + ", " + d.toaDo[1].toFixed(6);

  // hiện gợi ý: node được gắn và khoảng cách
  el.hint[loai].textContent = "→ node " + d.id + " (cách " + Math.round(d.khoangCach) + " m)";

  // vẽ chấm tròn trên bản đồ
  const tenNhan = (loai === "dau") ? "Điểm đầu" : "Điểm cuối";
  const marker = L.circleMarker(d.toaDo, {
    radius: 9,
    color: "black",
    fillColor: CFG.mau[loai],
    fillOpacity: 1,
  });
  marker.bindTooltip(tenNhan);
  marker.addTo(map);

  state.marker[loai] = marker;
}


// ================= 8. CHẾ ĐỘ GHIM =================
// Bật chế độ ghim: bấm lên bản đồ là đặt điểm đó. Bấm nút lần nữa = tắt.

function batGhim(loai) {
  // nếu đang ghim đúng loại này thì bấm lại nghĩa là tắt
  if (state.dangGhim === loai) {
    state.dangGhim = null;
  } else {
    state.dangGhim = loai;
  }

  // cập nhật màu nền 2 nút ghim: nút đang bật có class "active"
  if (state.dangGhim === "dau") {
    el.ghim.dau.classList.add("active");
    el.ghim.cuoi.classList.remove("active");
  } else if (state.dangGhim === "cuoi") {
    el.ghim.cuoi.classList.add("active");
    el.ghim.dau.classList.remove("active");
  } else {
    el.ghim.dau.classList.remove("active");
    el.ghim.cuoi.classList.remove("active");
  }

  // đổi con trỏ chuột trên bản đồ (style.css xử lý class "dang-ghim")
  $("map").classList.toggle("dang-ghim", state.dangGhim !== null);
}

// Bấm lên bản đồ: nếu đang bật ghim thì đặt điểm tại chỗ bấm
map.on("click", function (e) {
  if (state.dangGhim === null) return;   // không bật ghim thì không làm gì

  const loai = state.dangGhim;
  const toaDo = [e.latlng.lat, e.latlng.lng];

  // đặt thành công thì tự tắt chế độ ghim cho tiện
  if (datDiem(loai, toaDo) === true) {
    batGhim(loai);   // gọi lại để tắt ghim (vì dangGhim đang bằng loai)
  }
});


// ================= 9. SỰ KIỆN PANEL =================

// Nút đóng/mở panel (hướng trượt + mũi tên do style.css xử lý)
el.btnToggle.onclick = function () {
  el.panel.classList.toggle("dong");
};

// Nút ghim + ô nhập tay, xử lý giống nhau cho cả điểm đầu và điểm cuối
const haiLoaiDiem = ["dau", "cuoi"];

for (let i = 0; i < haiLoaiDiem.length; i++) {
  const loai = haiLoaiDiem[i];

  // bấm nút ghim -> bật/tắt chế độ ghim cho điểm này
  el.ghim[loai].onclick = function () {
    batGhim(loai);
  };

  // gõ tọa độ vào ô nhập -> đặt điểm
  el.input[loai].onchange = function () {
    const toaDo = docToaDo(el.input[loai].value);
    if (toaDo === null) {
      baoLoi(loai, "Nhập dạng: vĩ độ, kinh độ");
      return;
    }
    datDiem(loai, toaDo);
  };
}

// Nút đổi chỗ điểm đầu và điểm cuối
el.btnSwap.onclick = function () {
  const diemDau = state.diem.dau;
  const diemCuoi = state.diem.cuoi;

  state.diem.dau  = diemCuoi;
  state.diem.cuoi = diemDau;

  veDiem("dau");
  veDiem("cuoi");
};

// Nút Tìm đường
el.btnTim.onclick = function () {
  const diemDau  = state.diem.dau;
  const diemCuoi = state.diem.cuoi;

  // chưa đủ 2 điểm thì nhắc người dùng
  if (diemDau === null || diemCuoi === null) {
    el.thongBao.textContent = "Hãy chọn đủ điểm đầu và điểm cuối.";
    return;
  }

  // co khung bản đồ cho thấy cả 2 điểm.
  // nếu đang dùng điện thoại và panel còn mở, chừa thêm phần đáy (35% chiều cao)
  // để 2 điểm không bị bottom sheet che mất
  let chuaDay = 0;
  if (laDienThoai.matches === true && el.panel.classList.contains("dong") === false) {
    chuaDay = window.innerHeight * 0.35;
  }

  map.fitBounds(L.latLngBounds([diemDau.toaDo, diemCuoi.toaDo]), {
    maxZoom: 17,
    paddingTopLeft: [60, 60],
    paddingBottomRight: [60, 60 + chuaDay],
  });

  // đọc file kết quả của C++ rồi vẽ
  hienKetQua();
};


// ================= 10. VẼ KẾT QUẢ =================

// Vẽ một chấm xanh lá đánh dấu trạm xe buýt, rê chuột vào hiện nhãn
function veTram(toaDo, nhan) {
  const marker = L.circleMarker(toaDo, {
    radius: 7,
    color: "green",
    fillColor: "green",
    fillOpacity: 1,
  });
  marker.bindTooltip(nhan);
  marker.addTo(lopKetQua);
}

// Vẽ một đoạn đi bộ: nét đỏ nối các điểm
// Trả về chữ mô tả để ghi vào tóm tắt lộ trình
function veDiBo(doan) {
  L.polyline(doan.points, { color: "red", weight: 4 }).addTo(lopKetQua);
  return "Đi bộ";
}

// Vẽ một đoạn đi xe buýt: nét xanh dương + trạm lên/down + nhãn tuyến
// Trả về chữ mô tả để ghi vào tóm tắt lộ trình
function veXeBuyt(doan, tuyen, toaDoNode) {
  // nếu id tuyến không có trong file tuyến thì dùng tạm chính id đó làm số hiệu
  const tt = tuyen[doan.route];
  let ref;
  let name;
  if (tt === undefined) {
    ref = String(doan.route);
    name = "";
  } else {
    ref = tt.ref;
    name = tt.name;
  }

  const tramLen   = doan.ids[0];                      // trạm đầu của đoạn
  const tramXuong = doan.ids[doan.ids.length - 1];    // trạm cuối của đoạn
  const soChang   = doan.ids.length - 1;              // số chặng = số trạm trừ 1

  // nét xanh dương theo đường xe chạy, rê chuột hiện tên tuyến
  const duong = L.polyline(doan.points, { color: "blue", weight: 5 });
  duong.bindTooltip("Tuyến " + ref + ": " + name);
  duong.addTo(lopKetQua);

  // chấm xanh tại trạm lên và trạm xuống
  veTram(toaDoNode[tramLen],   "Lên xe tuyến " + ref + " (trạm " + tramLen + ")");
  veTram(toaDoNode[tramXuong], "Xuống xe (trạm " + tramXuong + ")");

  return "Xe buýt " + ref + " (" + soChang + " chặng)";
}

// Đọc A..ketqua.txt (C++ vừa ghi) rồi vẽ lên bản đồ.
// Mỗi lần bấm Tìm đường là xóa kết quả cũ và vẽ lại.
async function hienKetQua() {
  // cache: "no-store" = không dùng bản trình duyệt đã nhớ,
  // luôn lấy bản mới nhất sau khi C++ ghi đè
  const truyVan = await fetch(CFG.fileKetQua, { cache: "no-store" });
  const chu = await truyVan.text();

  const cacDoan = docKetQua(chu, state.toaDoNode, state.duongBus);

  // xóa nét vẽ của lần tìm đường trước
  lopKetQua.clearLayers();

  // duyệt từng đoạn: đi bộ thì vẽ đỏ, đi buýt thì vẽ xanh;
  // mỗi hàm vẽ trả về một chữ mô tả, gom lại thành tóm tắt lộ trình
  const tomTat = [];
  for (let i = 0; i < cacDoan.length; i++) {
    const doan = cacDoan[i];

    let chuDoan;
    if (doan.route === -1) {
      chuDoan = veDiBo(doan);
    } else {
      chuDoan = veXeBuyt(doan, state.tuyen, state.toaDoNode);
    }

    tomTat.push(chuDoan);
  }

  // nối các chữ bằng mũi tên rồi hiện lên ô thông báo
  el.thongBao.textContent = tomTat.join(" → ");
}


// ================= 11. KHỞI ĐỘNG =================
// Tải dữ liệu 3 file, xong thì trang sẵn sàng.
// Nếu lỗi (thường do mở file trực tiếp mà không qua server) thì hướng dẫn cách sửa.
napDuLieu()
  .then(function () {
    el.thongBao.textContent = "";
  })
  .catch(function () {
    el.thongBao.textContent =
      "Không tải được dữ liệu. Hãy chạy qua server (vd: python -m http.server) thay vì mở file trực tiếp.";
  });
