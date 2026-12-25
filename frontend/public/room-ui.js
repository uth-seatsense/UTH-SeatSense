(() => {
  const room = location.pathname.split("/").filter(Boolean).pop();
  const rooms = {
    "B301A-L1": "Cơ sở 1 · Khu tự học tầng dưới",
    "B301A-L2": "Cơ sở 1 · Khu tự học tầng trên",
    "CS3-TK1": "Cơ sở 3 · Tòa K, lầu 1",
  };
  if (!Object.hasOwn(rooms, room)) return;
  document.title = "Camera " + room + " | UTH-SeatSense";
  const main = document.querySelector("main"),
    header = document.querySelector("header");
  const [controls, stats, workspace] = main.children;
  controls.id = "workbench";
  stats.id = "telemetry";
  workspace.id = "monitor";
  header.querySelector("nav").innerHTML =
    '<a href="/dashboard">Tổng quan</a><a href="#workbench">Thiết lập</a><a href="#monitor">Theo dõi</a><a href="#logs">Nhật ký</a>';
  header.querySelector(".font-label-code").textContent = "Camera";
  const intro = document.createElement("div");
  intro.className = "room-intro";
  intro.innerHTML =
    '<div><a href="/dashboard">UTH-SeatSense / Camera</a><h1>' +
    rooms[room] +
    '</h1></div><nav aria-label="Chọn phòng">' +
    Object.keys(rooms)
      .map(
        (id) =>
          '<a href="/cv/' +
          id +
          '" ' +
          (id === room ? 'aria-current="page"' : "") +
          ">" +
          id +
          "</a>",
      )
      .join("") +
    "</nav>";
  main.prepend(intro);
  intro.querySelectorAll("a").forEach((a) =>
    a.addEventListener("click", (e) => {
      if (!stopButton.disabled) {
        e.preventDefault();
        info("Dừng phiên hiện tại trước khi chuyển trang.");
      }
    }),
  );
  const labels = {
    "Reset Count": "Đặt lại",
    "Stop Test": "Dừng",
    "Start Test": "Bắt đầu",
    "Visible People": "Trong khung hình",
    "People Entering (IN)": "Lượt vào",
    "People Exiting (OUT)": "Lượt ra",
    "Processing FPS": "Tốc độ AI",
    "Pipeline Latency": "Độ trễ",
    "IN / OUT per session": "Theo phiên",
    "persons visible": "người",
    "Ingress Cumulative": "Tổng lượt vào",
    "Egress Cumulative": "Tổng lượt ra",
    "Measured per frame": "Khung hình/giây",
    "Measured latency": "Thời gian xử lý",
    "Detector + tracker": "Phát hiện và theo dõi",
    "Uploaded File": "Tệp video",
    "Live RTSP Stream": "Luồng RTSP",
    "Accuracy & Ground Truth Verification": "Kiểm tra độ chính xác",
    "Live Crossing Events": "Nhật ký qua vạch",
    "Manual Reference Count": "Số người đếm tay",
    "Compare Accuracy": "So sánh",
    "Export CSV": "Xuất CSV",
    "AI Detected": "AI phát hiện",
    "Tracking IDs": "Mã theo dõi",
    Boxes: "Khung",
    "Virtual Line": "Vạch đếm",
    Snapshot: "Chụp ảnh",
    "Session events": "Sự kiện trong phiên",
    Confidence: "Độ tin cậy",
    "Live model benchmarking against ground truth counts":
      "Đối chiếu kết quả AI với số đếm tay",
    "Absolute Error": "Sai số tuyệt đối",
    "Counting Error": "Sai số đếm",
    TIMESTAMP: "THỜI GIAN",
    DIRECTION: "HƯỚNG",
    STATUS: "TRẠNG THÁI",
    CONFIDENCE: "ĐỘ TIN CẬY",
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const n = walker.currentNode;
    const v = n.data.trim();
    if (Object.hasOwn(labels, v)) n.data = n.data.replace(v, labels[v]);
    else if (n.parentElement.tagName !== "SCRIPT" && v.includes("Start Test"))
      n.data = n.data.replaceAll("Start Test", "Bắt đầu");
  }
  document.querySelectorAll("h2").forEach((h) => {
    if (h.textContent.includes("Nhật ký")) h.id = "logs";
  });
  startButton.classList.add("go");
  stopButton.classList.add("halt");
  const opts = controls.querySelector("#lab-file").closest("div");
  opts.classList.add("camera-fields");
  const sourceBar = sourceButtons[1].parentElement;
  if (sourceBar.contains(sourceButtons[2]) && !sourceBar.contains(canvas))
    controls.insertBefore(sourceBar, opts);
  sourceBar.classList.add("source-tabs");
  byId("lab-initial").placeholder = "Tự nhận diện";
  function syncCameraSource() {
    opts.dataset.source = source;
    sourceButtons[1].setAttribute("aria-pressed", String(source === "webcam"));
    sourceButtons[2].setAttribute("aria-pressed", String(source === "video"));
  }
  syncCameraSource();
  new MutationObserver(syncCameraSource).observe(sourceButtons[1], {
    attributes: true,
    attributeFilter: ["style"],
  });
})();
