//1. CẤU HÌNH
const CFG = {
  fileNode:        null    ,                             // file đồ thị (id lat lon loại)
  fileDuongBus:    null    ,                             // file đường xe bus chạy giữa hai trạm (để vẽ đường cong)
  fileTuyen:       null    ,                             // file danh sách tuyến (id, số hiệu, tên)
  fileKetQua:      null    ,                             // file kết quả do C++ ghi
  tamBanDo: [10.7769, 106.7009],                         // tâm mở đầu: Quận 1
  zoom: 15,
  bien: { latMin: 10.7587, latMax: 10.7957, lonMin: 106.6839, lonMax: 106.7165 },  // vùng có dữ liệu
  nguongM: 300,                                        // cách node đi bộ gần nhất quá mức này thì từ chối
  mau: { dau: "gold", cuoi: "orange" },
};
//Nạp dữ liệu trước để sử dụng
async function taiSanDuLieu() {
    const [resMap, resDuongBus, resTuyen] = await Promise.all([
        fetch('data/A..MapNode.txt'),
        fetch('data/A..DườngĐiXeBus.txt'),
        fetch('data/A..CácTuyếnXeBus.txt')
    ]);

    CFG.fileNode = await resMap.text();
    CFG.fileDuongBus = await resDuongBus.text();
    CFG.fileTuyen = await resTuyen.text();
}
// Promise báo trạng thái WASM: resolve = đã sẵn sàng, reject = bị lỗi.
// Khi sẵn sàng, gán các hàm c++  vào wasmReady
const wasmReady = new Promise((resolve, reject) => {
    window.Module = {
        onRuntimeInitialized: () => resolve(window.Module),
        onAbort: reason => reject(new Error(`WASM dừng bất thường: ${reason}`))
    };
});
//2. LƯU TRỮ
const state = {
  toaDoNode: [],          // toaDoNode[id] = [lat, lon]
  loaiNode: [],           // loaiNode[id]  = 0 (đường bộ) | 1 (trạm bus)
  duongBus: {},           // duongBus["tuyến_trạmĐầu_trạmCuối"] = [[lat, lon], ...]
  tuyen: {},              // tuyen[route_id] = { ref, name }
  ketQua: [],             // các đoạn kết quả: { route, ids, points }
  dangGhim: null,         // "dau" | "cuoi" | null
  diem:   { dau: null, cuoi: null },   // mỗi điểm: { toaDo: [lat, lon], id, khoangCach }
  marker: { dau: null, cuoi: null },   // marker Leaflet tương ứng
};
//3. THAM CHIẾU DOM
const $ = function (id) { return document.getElementById(id); };
const el = {
  panel: $("panel"), btnToggle: $("btnToggle"),btnSwap: $("btnSwap"),btnTim: $("btnTim"),thongBao: $("thongBao"), // panel,nut dong/mo tab,nut swap,nut submit,ô thông báo / tóm tắt lộ trình
  input: { dau: $("input-dau"), cuoi: $("input-cuoi") },  // ô nhập tọa độ
  ghim:  { dau: $("ghim-dau"),  cuoi: $("ghim-cuoi")  },  // nút ghim bản đồ
  hint:  { dau: $("hint-dau"),  cuoi: $("hint-cuoi")  },  // dòng gợi ý dưới ô nhập
};
//4. BẢN ĐỒ
const map = L.map("map", { zoomControl: false }).setView(CFG.tamBanDo, CFG.zoom);
L.control.zoom({ position: "topright" }).addTo(map);   // tránh bị bottom sheet che trên điện thoại
const laDienThoai = window.matchMedia("(max-width: 767px)");   // khớp breakpoint md của Tailwind
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19, attribution: "© OpenStreetMap contributors",
}).addTo(map);
const lopKetQua = L.layerGroup().addTo(map);   // nhóm chứa mọi nét vẽ của kết quả; clearLayers() là xóa sạch kết quả cũ
//5. ĐỌC DỮ LIỆU
//cắt nội dung file thành mảng các dòng, bỏ dòng trống
const dongs = t => t.split(/\r?\n/).filter(l => l.trim() !== "");   //split(/\r?\n/) tách theo xuống dòng (chịu được cả file Windows lẫn Linux); filter bỏ dòng rỗng
//đọc A..MapNode.txt -> lưu tọa độ và loại node trực tiếp vào state
function docGraph(){
    let L_=dongs(CFG.fileNode);                                     // L_ là mảng các dòng của file; dòng đầu chứa n và m
    const n = L_[0].split(" ")[0];                                  // số lượng node cần đọc
    for (let i = 1; i <= n; i++) {  
        const [id, lat, lon, loai] = L_[i].split(" ").map(Number);   // tách thành ID, vĩ độ, kinh độ, loại rồi đổi sang số
        state.toaDoNode[id] = [lat, lon];                            // lưu tọa độ theo ID node
        state.loaiNode[id] = loai;                                   // lưu loại node theo cùng ID
    }
}
//đọc A..DườngĐiXeBus.txt -> lưu các điểm xe chạy giữa hai trạm vào state.duongBus
function docbusRoute(){
    let L_=dongs(CFG.fileDuongBus);                                                   // L_ là mảng dòng của file đường xe buýt
    for(let i=0;i<L_.length;i++){                                                     // mỗi khối gồm một dòng tiêu đề và SoNode dòng tọa độ
        let [r,idDau,idCuoi,SoNode] = L_[i].split(" ").map(Number);                  // header: tuyến, trạm đầu, trạm cuối, số điểm trung gian
        state.duongBus[r + "_" + idDau + "_" + idCuoi] = [];                         // tạo mảng cho khóa "tuyến_trạmĐầu_trạmCuối"
        while(SoNode>0){
            ++i;
            let [lat, lon] = L_[i].split(" ").map(Number);
            state.duongBus[r + "_" + idDau + "_" + idCuoi].push([lat, lon]);   // thêm một tọa độ vào danh sách của chặng
            SoNode--;
        }
    }
}
//đọc A..CácTuyếnXeBus.txt -> lưu tuyen[route_id] = { ref, name }
function docRoutes(){
    let L_=dongs(CFG.fileTuyen);                                                     // L_ là mảng dòng của file danh sách tuyến
    for(let i=0;i<L_.length;i++){                                                    // mỗi dòng là một tuyến; tên tuyến có thể chứa dấu cách
        let [route_id, ref, name] = L_[i].split("\t");                               // tách theo tab thành mã tuyến, số hiệu, tên
        state.tuyen[route_id] = { ref, name };                                       // lưu thông tin tuyến theo route_id
    }
}
//đọc kết quả WASM -> lưu [{ route, ids, points }] vào state.ketQua
//mỗi dòng có dạng "route_id id id ..."; route_id = -1 nghĩa là đi bộ
function docKetQua() {
    const L_ = dongs(CFG.fileKetQua);                                              // tách kết quả WASM thành từng dòng; mỗi dòng là một đoạn đường

    for (let i = 0; i < L_.length; i++) {                                         // mỗi dòng là một loại đường (bus/ walk) và các ID node liên quan
        const [route, ...ids] = L_[i].split(" ").map(Number);                     // route_id đứng đầu; ...ids gom các ID node còn lại
        let points;                                                               // danh sách tọa độ [lat, lon] để vẽ đoạn này

        // đoạn đi bộ
        if (route === -1) {
            points = [];                          // tạo mảng rỗng trước để push được
            for (const id of ids) {               // lấy lần lượt từng id
                points.push(state.toaDoNode[id]); // đổi id thành tọa độ vì bản đồ vẽ theo tọa độ
            }
        } else {                                                                  // đoạn xe buýt: ghép tọa độ trạm với các điểm xe chạy ở giữa
            points = [state.toaDoNode[ids[0]]];                                   // tọa độ trạm lên xe
            for (let k = 0; k + 1 < ids.length; k++) {                            // xử lý từng cặp trạm liền kề
                const mid = state.duongBus[route + "_" + ids[k] + "_" + ids[k + 1]];
                if (mid) points.push(...mid);   // thêm các điểm trung gian của tuyến
                points.push(state.toaDoNode[ids[k + 1]]);   // thêm tọa độ trạm kế tiếp
            }
        }
        
        state.ketQua.push({ route, ids, points });   // thêm đoạn đã xử lý vào kết quả
    }
}
// gọi C++ output(), đọc file kết quả ảo rồi phân tích các đoạn đường
async function timDuongWasm(idDau, idCuoi) {
    await appReady;
    const wasm = await wasmReady;
    
    wasm._output(idDau, idCuoi);
    CFG.fileKetQua = wasm.FS.readFile("A..ketqua.txt", { encoding: "utf8" });
}

//6. TIỆN ÍCH TỌA ĐỘ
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
//7. ĐẶT / HIỂN THỊ ĐIỂM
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

//8. CHẾ ĐỘ GHIM
function batGhim(loai) {
  const tat = state.dangGhim === loai;            // bấm lại lần nữa = hủy
  state.dangGhim = tat ? null : loai;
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
  $("map").classList.toggle("dang-ghim", state.dangGhim !== null);
}

map.on("click", e => {
  if (!state.dangGhim) return;
  const loai = state.dangGhim;
  const toaDo = [e.latlng.lat, e.latlng.lng];
  if (datDiem(loai, toaDo)) { batGhim(loai);}    // gọi lại để tắt ghim (vì dangGhim đang bằng loai)
});

//================= 9. SỰ KIỆN PANEL =================
// đóng/mở panel
// hướng trượt + mũi tên do style.css xử lý theo kích thước màn hình
el.btnToggle.onclick = function () { el.panel.classList.toggle("dong"); };

// ghim + nhập tay
for (const loai of ["dau", "cuoi"]) {
  el.ghim[loai].onclick = () => batGhim(loai);
  el.input[loai].onchange = () => {
    const toaDo = docToaDo(el.input[loai].value);
    if (!toaDo){
      baoLoi(loai, "Nhập dạng: vĩ độ, kinh độ");
      return;
    }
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
  hienKetQua();                                   // chạy WASM rồi vẽ các đoạn đường
};

//================= 10. VẼ KẾT QUẢ =================
//vẽ một chấm xanh lá đánh dấu trạm xe buýt, rê chuột vào sẽ hiện nhãn
function veTram(toaDo, nhan) {
  L.circleMarker(toaDo, { radius: 7, color: "green", fillColor: "green", fillOpacity: 1 })
    .bindTooltip(nhan).addTo(lopKetQua);
}

//vẽ đoạn đi bộ: nét đỏ nối các tọa độ node
function veDiBo(doan) {
  L.polyline(doan.points, { color: "red", weight: 4 }).addTo(lopKetQua);   // nét đỏ nối các điểm
  return "Đi bộ";   // chữ tóm tắt để hiện trên panel
}


//vẽ đoạn đi xe buýt: nét xanh dương cùng trạm lên và trạm xuống
function veXeBuyt(doan) {
  const tuyenXe = state.tuyen[doan.route] || { ref: doan.route, name: "" };   // thiếu thông tin tuyến thì dùng route_id
  const tramLen = doan.ids[0], tramXuong = doan.ids[doan.ids.length - 1];   // trạm đầu và trạm cuối của đoạn
  const soChang = doan.ids.length - 1;   // số chặng bằng số trạm trừ một

  L.polyline(doan.points, { color: "blue", weight: 5 })   // nét xanh dương nối các điểm xe chạy
    .bindTooltip("Tuyến " + tuyenXe.ref + ": " + tuyenXe.name).addTo(lopKetQua);   // rê chuột vào để hiện số hiệu và tên tuyến

  veTram(state.toaDoNode[tramLen], "Lên xe tuyến " + tuyenXe.ref + " (trạm " + tramLen + ")");
  veTram(state.toaDoNode[tramXuong], "Xuống xe (trạm " + tramXuong + ")");
  
  return "Xe buýt " + tuyenXe.ref + " (" + soChang + " chặng)";   // chữ tóm tắt để hiện trên panel
}

//chạy WASM, đọc kết quả từ filesystem ảo rồi vẽ lại lộ trình trên bản đồ
async function hienKetQua() {
  el.btnTim.disabled = true;
  el.thongBao.textContent = "Đang tìm đường...";

    lopKetQua.clearLayers();   // xóa nét vẽ của lần tìm trước
    state.ketQua = [];         // xóa kết quả lần trước

    await timDuongWasm(state.diem.dau.id, state.diem.cuoi.id);   // chạy WASM và lấy nội dung file kết quả ảo
    docKetQua(); 

    const tomTat = [];   // chứa mô tả từng đoạn theo thứ tự lộ trình

    for (const doan of state.ketQua) {   // duyệt từng đoạn đường theo thứ tự
      const chu = doan.route === -1 ? veDiBo(doan) : veXeBuyt(doan);   // route -1 là đi bộ, route khác là đi xe buýt
      tomTat.push(chu);   // thêm mô tả đoạn vào tóm tắt
    } 

    el.thongBao.textContent = tomTat.join(" → ");   // nối các đoạn bằng mũi tên
    el.btnTim.disabled = false;
} 


//================= 11. KHỞI ĐỘNG =================
// tải các file đầu vào lúc mở trang; kết quả tuyến được tính lại mỗi lần bấm Tìm đường
async function main() {
  await taiSanDuLieu();   // tải dữ liệu trước khi các hàm đọc file sử dụng

  docGraph();       // nạp node vào state
  docbusRoute();    // nạp các điểm xe chạy giữa hai trạm
  docRoutes();      // nạp số hiệu và tên tuyến

  const wasm = await wasmReady;   // await: chờ WASM sẵn sàng
  // chép đồ thị vào filesystem ảo vì C++ đọc dữ liệu từ file
  wasm.FS.writeFile("A..MapNode.txt", CFG.fileNode);
  wasm._input();        
}

const appReady = main();
appReady.catch(error => {
  console.error("Lỗi khởi tạo dữ liệu/WASM:", error);
  el.thongBao.textContent = "Không tải được dữ liệu hoặc khởi tạo WASM.";
});


//Luồng hoạt động
//ghim hoặc nhập tay -> lưu tọa độ vào state.diem
//bấm tìm đường sẽ gọi hàm hiển thị kết quả (hienKetQua)
// -> chạy hàm tìm đường wasm   (timduongWasm) 
// -> trở lại hàm hiển thị kết quả 
// -> đọc kết quả (docketQua) từ file ảo -> lưu vào state.ketQua
// -> vẽ các đoạn đường đi bộ và xe buýt lên bản đồ dựa trên state.KetQua nhận về (veDiBo, veXeBuyt) 


//================= Các bước chạy của javascript  =================
//1. Chạy các hàm nạp dữ liệu vào state (docGraph, docbusRoute, docRoutes) 
//2 tải file WASM và chép dữ liệu vào filesystem ảo
//3. Nhận điểm đầu và cuối từ ghim hoặc nhập tay, lưu vào state.diem (tọa độ ban đầu, id node gần nhất, khoảng cách đến node đó)
//4. Thực hiện luồng hoạt động khi bấm Tìm đường (hienKetQua)