# Wayfinder Live Sync

Live Sync hiển thị vị trí player trên map chính và cửa sổ PiP bằng một companion app chạy bên ngoài browser.

```text
companion app → POST /wuwa-map/api/live/position → Node API → SSE → browser map/PiP
```

## Cách chạy thử

1. Mở Wayfinder bằng profile đã liên kết server.
2. Vào `Cài đặt → Live Sync → Bật Live Sync`.
3. Copy token cho companion. Token chỉ được giữ trong memory của tab và không được ghi vào database.
4. Chạy simulator với map ID và tọa độ hợp lệ:

```powershell
pnpm live:simulate -- `
  --api http://127.0.0.1:8787/wuwa-map/api `
  --token <LIVE_TOKEN> `
  --map-id <ACTIVE_MAP_ID> `
  --x 1200 `
  --y 800 `
  --interval 1000
```

5. Bật `Theo dõi` trên HUD map. Marker xanh sẽ di chuyển; PiP dùng cùng Leaflet map nên tự hiển thị marker.

Production dùng URL API tương ứng, ví dụ:

```text
https://accel.io.vn/wuwa-map/api
```

## Giao thức companion

Companion gửi:

```http
POST /wuwa-map/api/live/position
X-Wayfinder-Live-Token: <LIVE_TOKEN>
Content-Type: application/json
```

```json
{
  "mapId": "<ACTIVE_MAP_ID>",
  "x": 1200.5,
  "y": 800.25,
  "floorId": "optional-floor-id",
  "timestamp": 1760000000000
}
```

Server kiểm tra token, map đã đăng ký, tọa độ trong bounds, timestamp và tốc độ gửi. Session live là in-memory; restart Node sẽ vô hiệu token cũ.

Live Sync cần Node API/Passenger chạy cùng origin. Chỉ upload thư mục `dist/` lên static hosting sẽ không có `/wuwa-map/api/live/*`; hãy giữ deployment Node riêng và kiểm tra `/wuwa-map/api/health` trước khi dùng production.

## Ranh giới an toàn

Simulator là test harness, không phải game tracker. Companion production chỉ nên nhận dữ liệu từ nguồn được phép như telemetry/API chính thức, manual input hoặc bộ chuyển đổi do người dùng tự kiểm soát. Repo không đọc memory, không inject DLL, không hook process, không intercept packet và không bypass anti-cheat.
