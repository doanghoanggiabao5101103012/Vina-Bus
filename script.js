//================= 1. CẤU HÌNH =================
const CFG = {
  fileNode:     "data/A..MapNode.txt",              // file đồ thị (id lat lon loại)
  fileDuongBus: "data/A..DườngĐiXeBus.txt",         // file đường xe bus chạy giữa hai trạm (để vẽ đường cong)
  fileTuyen:    "data/A..CácTuyếnXeBus.txt",        // file danh sách tuyến (id, số hiệu, tên)
  fileKetQua:   "data/A..ketqua.txt",               // file kết quả do C++ ghi
  tamBanDo: [10.7769, 106.7009],                       // tâm mở đầu: Quận 1
  zoom: 15,
  bien: { latMin: 10.7587, latMax: 10.7957, lonMin: 106.6839, lonMax: 106.7165 },  // vùng có dữ liệu
  nguongM: 300,                                        // cách node đi bộ gần nhất quá mức này thì từ chối
  mau: { dau: "gold", cuoi: "orange" },
};

//================= 2. TRẠNG THÁI =================
const state = {
  toaDoNode: [],          // toaDoNode[id] = [lat, lon]
  loaiNode: [],           // loaiNode[id]  = 0 (đường bộ) | 1 (trạm bus)
  duongBus: {},           // duongBus["tuyến_trạmĐầu_trạmCuối"] = [[lat, lon], ...]
  tuyen: {},              // tuyen[route_id] = { ref, name }
  dangGhim: null,         // "dau" | "cuoi" | null
  diem:   { dau: null, cuoi: null },   // mỗi điểm: { toaDo: [lat, lon], id, khoangCach }
  marker: { dau: null, cuoi: null },   // marker Leaflet tương ứng
};

//================= 3. THAM CHIẾU DOM =================
const $ = id => document.getElementById(id);
const el = {
  panel: $("panel"), btnToggle: $("btnToggle"),
  btnSwap: $("btnSwap"), btnTim: $("btnTim"), thongBao: $("thongBao"),
  input: { dau: $("input-dau"), cuoi: $("input-cuoi") },
  ghim:  { dau: $("ghim-dau"),  cuoi: $("ghim-cuoi") },
  hint:  { dau: $("hint-dau"),  cuoi: $("hint-cuoi") },
};

//================= 4. BẢN ĐỒ =================
const map = L.map("map", { zoomControl: false }).setView(CFG.tamBanDo, CFG.zoom);
L.control.zoom({ position: "topright" }).addTo(map);   // tránh bị bottom sheet che trên điện thoại
const laDienThoai = window.matchMedia("(max-width: 767px)");   // khớp breakpoint md của Tailwind
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19, attribution: "© OpenStreetMap contributors",
}).addTo(map);
const lopKetQua = L.layerGroup().addTo(map);   // nhóm chứa mọi nét vẽ của kết quả; clearLayers() là xóa sạch kết quả cũ

//================= 5. ĐỌC DỮ LIỆU =================
//cắt nội dung file thành mảng các dòng, bỏ dòng trống
const dongs = t => t.split(/\r?\n/).filter(l => l.trim() !== "");   //split(/\r?\n/) tách theo xuống dòng (chịu được cả file Windows lẫn Linux); filter bỏ dòng rỗng

//đọc A..MapNode.txt -> trả về { toaDoNode, loaiNode }  (toaDoNode[id] = [lat, lon], loaiNode[id] = 0 hoặc 1)
function docGraph(text) {
  const L_ = dongs(text);                       //L_ là mảng dòng của file (L_[0] là dòng đầu "n m")
  const n = Number(L_[0].split(" ")[0]);        //số node cần đọc (số đầu tiên của dòng đầu)
  const toaDoNode = new Array(n), loaiNode = new Array(n);   //hai mảng n ô: tọa độ và loại, dùng id làm chỉ số
  for (let i = 1; i <= n; i++) {                //n dòng node, bắt đầu từ dòng 1 (dòng 0 là dòng đầu)
    const [id, lat, lon, loai] = L_[i].split(" ").map(Number);   //tách dòng thành id / vĩ độ / kinh độ / loại   --- split chỉ tách thành các string  --- map(Number) biến nó thành số
    toaDoNode[id] = [lat, lon];                 //lưu tọa độ node theo id
    loaiNode[id] = loai;                        //lưu loại node theo id (0 = đường bộ, 1 = trạm bus)
  }
  return { toaDoNode, loaiNode };
}

//đọc A..DườngĐiXeBus.txt -> trả về duongBus["tuyến_trạmĐầu_trạmCuối"] = [[lat, lon], ...]  (1 block gồm tuyến, trạm đầu và cuối . trong block chứa danh sách các điểm đã đi qua )
function docBusRoute(text) {                    //function đọc đường đi của xe bus
  const L_ = dongs(text), duongBus = {};
  let i = 0;
  while (i < L_.length) {                       //mỗi vòng đọc trọn một khối (khối dài k + 1 dòng nên không dùng for được)
    const [r, StartId, EndId, k] = L_[i++].split(" ").map(Number);   //dòng tiêu đề: r = tuyến xe bus / StartId = trạm bắt đầu / EndId = trạm tiếp theo liền kề / k = số điểm đi qua
    const arr = [];
    for (let j = 0; j < k; j++) arr.push(L_[i++].split(" ").map(Number));   //đọc đúng k dòng tọa độ ngay sau dòng tiêu đề
    duongBus[r + "_" + StartId + "_" + EndId] = arr;      //cất vào theo khóa "tuyến_trạmĐầu_trạmCuối"
  }
  return duongBus;
}

//đọc A..CácTuyếnXeBus.txt -> trả về tuyen[route_id] = { ref, name }  (số hiệu , tuyến)
function docRoutes(text) {                      //function đọc danh sách tuyến
  const L_ = dongs(text);                       //L_ là mảng các dòng của file
  const tuyen = {};                             //đối tượng rỗng: khóa là route_id, giá trị là { ref, name }
  for (let i = 0; i < L_.length; i++) {         //mỗi dòng là một tuyến (file này không có dòng đầu nên bắt đầu từ 0)
    const [id, ref, name] = L_[i].split("\t");  //tách theo Tab thành route_id / số hiệu tuyến / tên tuyến (tên có dấu cách nên không tách bằng " ")
    tuyen[Number(id)] = { ref, name };          //lưu để hiện tên tuyến sau này (chỉ id mới đổi sang số, ref và name vẫn là chữ)
  }
  return tuyen;
}

//đọc A..ketqua.txt -> trả về [{ route, ids, points }]  (mỗi phần tử là một đoạn đường đi: đi bộ hoặc đi một tuyến bus)
//mỗi dòng của file có dạng "route_id id id id ...", route_id = -1 là đi bộ
function docKetQua(text, toaDoNode, duongBus) {
  const cacDong = dongs(text);                              // tách file thành mảng các dòng, mỗi dòng là một đoạn đường
  const ketQua = [];                                        // mảng rỗng chứa các đoạn; trước đây .map tự tạo mảng này, giờ phải tự tạo

  for (let i = 0; i < cacDong.length; i++) {                // duyệt từng dòng; i là số thứ tự dòng (dùng i để không trùng với k ở vòng trong)
    const MotDong = cacDong[i];                                   // lấy dòng thứ i ra biến l
    const [route, ...ids] = MotDong.split(" ").map(Number);       // số đầu tiên là route_id, ...ids gom tất cả số còn lại thành một mảng id
    let points;                                             // danh sách tọa độ [lat, lon] của đoạn này, dùng để vẽ
    if (route === -1) {                                     // đoạn đi bộ
      points = ids.map(id => toaDoNode[id]);                // đổi từng id node sang tọa độ
    } else {                                                // đoạn đi bus
      points = [toaDoNode[ids[0]]];                         // bắt đầu từ tọa độ trạm lên xe
      for (let k = 0; k + 1 < ids.length; k++) {            // đi qua từng cặp trạm liền kề (trạm k và trạm k+1)
        const mid = duongBus[route + "_" + ids[k] + "_" + ids[k + 1]];   // tra khóa "tuyến_trạmĐầu_trạmCuối" để lấy các điểm xe chạy giữa hai trạm
        if (mid) points.push(...mid);                       // nếu có thì thêm các điểm đó vào (... trải mảng ra từng phần tử); thiếu thì bỏ qua
        points.push(toaDoNode[ids[k + 1]]);                 // thêm tọa độ trạm kế tiếp
      }
    }
    ketQua.push({ route, ids, points });                    // thay cho return trong .map: thêm đoạn này vào cuối mảng, đúng thứ tự dòng
  }

  return ketQua;                                            // trả về mảng tất cả các đoạn sau khi duyệt xong
}

//tải 3 file dữ liệu cố định lúc mở trang (kết quả thì tải riêng mỗi lần bấm Tìm đường)
async function napDuLieu() {
  const get = async f => (await fetch(f)).text();           //get: gửi yêu cầu lấy file f rồi trả về nội dung của nó dưới dạng chữ
  const [chuNode, chuDuongBus, chuTuyen] = await Promise.all(   //tải cả 3 file cùng lúc, chờ đủ cả 3 rồi mới đi tiếp
    [CFG.fileNode, CFG.fileDuongBus, CFG.fileTuyen].map(get));
  const g = docGraph(chuNode);                              //chữ của file node -> tọa độ và loại các node
  state.toaDoNode = g.toaDoNode;
  state.loaiNode = g.loaiNode;
  state.duongBus = docBusRoute(chuDuongBus);                //chữ của file đường bus -> điểm đi qua giữa hai trạm
  state.tuyen = docRoutes(chuTuyen);                        //chữ của file tuyến -> số hiệu và tên tuyến
}

//================= 6. TIỆN ÍCH TỌA ĐỘ =================
// "10.77, 106.70" -> [10.77, 106.70] ; sai định dạng -> null
function docToaDo(chuoi) {
  const p = chuoi.trim().split(/[,\s]+/).map(Number);
  return p.length === 2 && p.every(Number.isFinite) ? p : null;
}

function trongVung([lat, lon]) {
  const b = CFG.bien;
  return lat >= b.latMin && lat <= b.latMax && lon >= b.lonMin && lon <= b.lonMax;
}

function khoangCachM(a, b) {      // xấp xỉ phẳng, đủ chính xác ở quy mô thành phố
  const dx = (a[1] - b[1]) * 111320 * Math.cos(a[0] * Math.PI / 180);
  const dy = (a[0] - b[0]) * 110540;
  return Math.hypot(dx, dy);
}

// tọa độ -> id node đi bộ (loại 0) gần nhất
function timNodeGanNhat(toaDo) {
  let id = -1, min = Infinity;
  for (let i = 0; i < state.toaDoNode.length; i++) {
    if (state.loaiNode[i] !== 0) continue;
    const d = khoangCachM(toaDo, state.toaDoNode[i]);
    if (d < min) { min = d; id = i; }
  }
  return { id, khoangCach: min };
}

//================= 7. ĐẶT / HIỂN THỊ ĐIỂM =================
// trả về true nếu đặt thành công
function datDiem(loai, toaDo) {
  if (!trongVung(toaDo)) return baoLoi(loai, "Ngoài vùng có dữ liệu");
  const { id, khoangCach } = timNodeGanNhat(toaDo);
  if (khoangCach > CFG.nguongM) return baoLoi(loai, "Không có đường đi bộ gần vị trí này");
  state.diem[loai] = { toaDo, id, khoangCach };
  veDiem(loai);
  return true;
}

function baoLoi(loai, msg) {
  el.hint[loai].textContent = msg;
  el.hint[loai].classList.add("text-red-500");
  return false;
}

// vẽ lại input + gợi ý + marker của một điểm theo state
function veDiem(loai) {
  const d = state.diem[loai];
  if (state.marker[loai]) { map.removeLayer(state.marker[loai]); state.marker[loai] = null; }
  el.hint[loai].classList.remove("text-red-500");
  if (!d) { el.input[loai].value = ""; el.hint[loai].textContent = ""; return; }

  el.input[loai].value = d.toaDo[0].toFixed(6) + ", " + d.toaDo[1].toFixed(6);
  el.hint[loai].textContent = "→ node " + d.id + " (cách " + Math.round(d.khoangCach) + " m)";
  state.marker[loai] = L.circleMarker(d.toaDo, {
    radius: 9, color: "black", fillColor: CFG.mau[loai], fillOpacity: 1,
  }).bindTooltip(loai === "dau" ? "Điểm đầu" : "Điểm cuối").addTo(map);
}

//================= 8. CHẾ ĐỘ GHIM =================
function batGhim(loai) {
  const tat = state.dangGhim === loai;            // bấm lại lần nữa = hủy
  state.dangGhim = tat ? null : loai;
  for (const k of ["dau", "cuoi"]) el.ghim[k].classList.toggle("active", state.dangGhim === k);
  $("map").classList.toggle("dang-ghim", state.dangGhim !== null);
}

map.on("click", e => {
  if (!state.dangGhim) return;
  const loai = state.dangGhim;
  if (datDiem(loai, [e.latlng.lat, e.latlng.lng])) batGhim(loai);   // ghim xong tự thoát chế độ
});

//================= 9. SỰ KIỆN PANEL =================
// đóng/mở panel
// hướng trượt + mũi tên do style.css xử lý theo kích thước màn hình
el.btnToggle.onclick = () => el.panel.classList.toggle("dong");

// ghim + nhập tay
for (const loai of ["dau", "cuoi"]) {
  el.ghim[loai].onclick = () => batGhim(loai);
  el.input[loai].onchange = () => {
    const toaDo = docToaDo(el.input[loai].value);
    if (!toaDo) return baoLoi(loai, "Nhập dạng: vĩ độ, kinh độ");
    datDiem(loai, toaDo);
  };
}

// đổi chỗ điểm đầu và điểm cuối
el.btnSwap.onclick = () => {
  [state.diem.dau, state.diem.cuoi] = [state.diem.cuoi, state.diem.dau];
  veDiem("dau"); veDiem("cuoi");
};

// tìm đường
el.btnTim.onclick = () => {
  const { dau, cuoi } = state.diem;
  if (!dau || !cuoi) { el.thongBao.textContent = "Hãy chọn đủ điểm đầu và điểm cuối."; return; }
  // điện thoại: chừa thêm đáy bằng chiều cao bottom sheet (35%) để 2 điểm không bị che
  const chuaDay = laDienThoai.matches && !el.panel.classList.contains("dong") ? window.innerHeight * 0.35 : 0;
  map.fitBounds(L.latLngBounds([dau.toaDo, cuoi.toaDo]), {
    maxZoom: 17, paddingTopLeft: [60, 60], paddingBottomRight: [60, 60 + chuaDay],
  });


  
  hienKetQua();                                   // đọc file kết quả của C++ rồi vẽ
};

//================= 10. VẼ KẾT QUẢ =================
//vẽ một chấm xanh lá đánh dấu trạm xe buýt, rê chuột vào sẽ hiện nhãn
function veTram(toaDo, nhan) {
  L.circleMarker(toaDo, { radius: 7, color: "green", fillColor: "green", fillOpacity: 1 })
    .bindTooltip(nhan).addTo(lopKetQua);
}

//vẽ đoạn đi bộ: nét đỏ cùng các chấm nhỏ trên từng node
function veDiBo(doan) {
  L.polyline(doan.points, { color: "red", weight: 4 }).addTo(lopKetQua);     //nét đỏ nối các điểm
  return "Đi bộ";                                                            //trả về chữ để ghi vào tóm tắt lộ trình
}

//vẽ đoạn đi xe buýt: nét xanh dương cùng trạm lên và trạm xuống
function veXeBuyt(doan, tuyen, toaDoNode) {
  const tuyenXe = tuyen[doan.route] || { ref: doan.route, name: "" };        //số hiệu và tên tuyến; không có trong file tuyến thì dùng tạm route_id
  const tramLen = doan.ids[0], tramXuong = doan.ids[doan.ids.length - 1];    //trạm đầu và trạm cuối của đoạn
  const soChang = doan.ids.length - 1;                                       //số chặng = số trạm trừ 1

  L.polyline(doan.points, { color: "blue", weight: 5 })                      //nét xanh dương nối các điểm xe chạy
    .bindTooltip("Tuyến " + tuyenXe.ref + ": " + tuyenXe.name).addTo(lopKetQua);   //rê chuột vào hiện số hiệu và tên tuyến
  veTram(toaDoNode[tramLen], "Lên xe tuyến " + tuyenXe.ref + " (trạm " + tramLen + ")");
  veTram(toaDoNode[tramXuong], "Xuống xe (trạm " + tramXuong + ")");
  return "Xe buýt " + tuyenXe.ref + " (" + soChang + " chặng)";   //trả về chữ để ghi vào tóm tắt lộ trình
}

//đọc A..ketqua.txt (C++ vừa ghi) rồi vẽ lên bản đồ; mỗi lần bấm Tìm đường là xóa kết quả cũ và vẽ lại
async function hienKetQua() {                                    //async để dùng được await (chờ tải file xong mới chạy tiếp)
  const chu = await (await fetch(CFG.fileKetQua, { cache: "no-store" })).text();   //cache: "no-store" = không dùng bản trình duyệt đã nhớ, luôn lấy bản mới nhất sau khi C++ ghi đè
  const doanDuong = docKetQua(chu, state.toaDoNode, state.duongBus);   //chữ của file kết quả -> các đoạn đường cần vẽ
  lopKetQua.clearLayers();                                       //xóa nét vẽ của lần trước
   const tomTat = [];                                   // mảng rỗng để chứa chữ tóm tắt của từng đoạn

  for (let i = 0; i < doanDuong.length; i++) {         // duyệt từ đoạn số 0 đến đoạn cuối; i là số thứ tự
    const doan = doanDuong[i];                         // lấy đoạn thứ i ra biến doan

    const chu = doan.route === -1 ? veDiBo(doan) : veXeBuyt(doan, state.tuyen, state.toaDoNode);   // route = -1 là đi bộ, còn lại là xe buýt; hàm vẽ trả về chữ tóm tắt
    tomTat.push(chu);                                  // push = thêm chữ vào cuối mảng, đúng thứ tự lộ trình
  }

  el.thongBao.textContent = tomTat.join(" → ");        // nối các chữ bằng mũi tên rồi hiện lên ô thông báo
}

//================= 11. KHỞI ĐỘNG =================
napDuLieu() 
  .then(() => { el.thongBao.textContent = ""; })
  .catch(() => {
    el.thongBao.textContent = "Không tải được dữ liệu. Hãy chạy qua server (vd: python -m http.server) thay vì mở file trực tiếp.";
  });