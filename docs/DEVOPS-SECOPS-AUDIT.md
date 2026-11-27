# DevOps, CI/CD, Docker/Kubernetes và SecOps audit

**Ngày:** 2026-11-27

**Commit được rà:** `1f77757` (`main`, 2026-11-27).

**Phạm vi:** file tracked trong repository; workflow CI/CD, script DirectAdmin, static production, Node/SQLite, lịch sử Git theo một số mẫu secret phổ biến, GitHub repo security metadata, cùng readiness cho Docker/Compose/Kubernetes/n8n.

**Giới hạn:** không đọc giá trị GitHub secrets hoặc nội dung `.tmp/`, `env/`, `output/`; secret scan local chỉ dùng một số pattern chọn lọc, không thay thế Gitleaks/TruffleHog. GitHub Secret Scanning alerts được đọc ở dạng số lượng, không lấy giá trị secret. Không có Docker/kubectl/Helm/n8n/Gitleaks/Trivy/actionlint cài trong môi trường này; không có cluster hay n8n instance để kiểm thử. Chỉ thêm/cập nhật file báo cáo này; không sửa code/config, commit, push hay deploy.

## Tóm tắt

- Production path đang được cấu hình là **static bundle**: GitHub Actions kiểm tra/build, rồi deploy `dist/` lên DirectAdmin. Workflow gần nhất [run 45982676465](https://github.com/Acceleratorer/wuwa-map/actions/runs/45982676465) thành công; script có post-deploy fingerprint verification. CI không triển khai Node API. Xem [workflow](../.github/workflows/ci-cd.yml#L21) và [hướng dẫn GitHub Actions](../deploy/GITHUB_ACTIONS.md#L3).
- Có hướng dẫn **Node + SQLite** riêng, chạy bằng systemd sau Nginx; quy trình cập nhật trong tài liệu là thủ công, chưa nối vào pipeline production. Xem [deploy README](../deploy/README.md#L1).
- Python chỉ xuất hiện ở `tools/pip-smoke.py` để smoke-test PiP/Chromium; repo không có Python gateway/service để deploy.
- Không có file tracked cho Dockerfile, `.dockerignore`, Compose, Kubernetes/Helm, workflow n8n, Dependabot hay CODEOWNERS. Vì vậy chưa có cơ sở để nói các đường triển khai đó đã được build, validate hoặc bảo mật.
- Có rủi ro ưu tiên **P1**: workflow dispatch có thể deploy ref khác `main` trong khi DirectAdmin secrets được cấp cho job; GitHub xác nhận `main` chưa được bảo vệ, không có ruleset và không có production environment gate.
- `pnpm audit` toàn bộ dependency tìm thấy 7 advisories (3 high, 3 moderate, 1 low), đều ở dev/build dependency; `pnpm audit --prod` không có phát hiện.
- GitHub Secret Scanning và push protection đang bật, hiện 0 alerts. Một hosting credential từng được gửi trong hội thoại: nếu credential đó còn hiệu lực, cần rotate/revoke ngay; giá trị không được ghi vào báo cáo.

## Kết quả kiểm chứng

| Hạng mục | Kết quả |
|---|---|
| `pnpm test` | Pass: 4 server tests + 36 tool tests; TypeScript check và production build pass. |
| `pnpm audit` | 7 advisory: `vite@7.3.6`, `nanoid@3.3.16`, `source-map-js@1.2.1`; không có runtime production finding theo `pnpm audit --prod`. |
| GitHub Actions | Latest `main` run trên commit được rà thành công; workflow test/build, smoke, deploy và post-deploy verification. |
| GitHub repository controls | Repo public; secret scanning/push protection enabled, alerts = 0; non-provider secret patterns và validity checks disabled; Dependabot security updates disabled; code scanning chưa có trạng thái enabled. `main` không có branch protection, rulesets trả về rỗng, environments không có. |
| Production | `/wuwa-map/` trả HTTP 200. `/wuwa-map/api/health` trả 404 — phù hợp vì production đang static-only, không phải lỗi frontend. |
| Production headers/path | HEAD response không có HSTS, CSP, `X-Content-Type-Options`, `X-Frame-Options` hay `Referrer-Policy`. URL `/.wuwa-map-rollback/index.html` trả HTTP 200: rollback release cũ đang được phục vụ công khai. |
| Local secret scan | Không tìm thấy các pattern chọn lọc (private key/token phổ biến) trong tracked working tree hoặc lịch sử Git đã rà; đây không chứng minh không có mọi loại secret. |
| Tooling/infra | Docker, kubectl, Helm, n8n, Gitleaks, Trivy và actionlint không sẵn có; không thể xác nhận build image, validate manifest hay kiểm thử instance thật. |

## Findings

### P1 — Manual dispatch có thể deploy code ngoài `main` bằng quyền DirectAdmin

Workflow bật `workflow_dispatch` ở [ci-cd.yml:3–7](../.github/workflows/ci-cd.yml#L3). Deploy job chạy với mọi `workflow_dispatch` ở [ci-cd.yml:83–87](../.github/workflows/ci-cd.yml#L83), không kiểm tra `github.ref`, rồi nhận DirectAdmin credentials tại [ci-cd.yml:103–114](../.github/workflows/ci-cd.yml#L103). GitHub cho phép người có quyền write chọn branch/tag khi dispatch ([manual run docs](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)); do đó ref không tin cậy có thể thay đổi cả workflow/deploy script và dùng secrets để deploy hoặc exfiltrate credential. Rủi ro tăng vì GitHub API xác nhận repo public, `main` không protected, rulesets rỗng và chưa có Environment gate.

**Khuyến nghị trước lần dispatch kế tiếp:** chỉ cho deploy khi `github.ref == 'refs/heads/main'`; giữ push-main auto-deploy. Tạo `production` Environment, giới hạn deployment branch về `main`, chuyển DirectAdmin secrets sang Environment secrets và bật required reviewer nếu quy trình phù hợp ([environment protection docs](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)). Bật ruleset/branch protection để yêu cầu CI xanh trước merge vào `main`.

### P1 — Rotate hosting credential từng được chia sẻ ngoài secret manager

Trong lịch sử hội thoại có một DirectAdmin password. Không đưa giá trị đó vào báo cáo hay repo. Nếu chưa rotate, hãy coi credential là đã lộ: revoke/đổi password, kiểm tra activity đăng nhập DirectAdmin và cập nhật `DIRECTADMIN_PASSWORD` trong GitHub Secrets bằng giá trị mới. Việc GitHub Secret Scanning có 0 alert chỉ áp dụng cho nội dung GitHub được quét, không bao phủ nội dung chat; agent không đọc giá trị secret đang lưu trong GitHub.

### P2 — Actions dùng tag mutable và một số action vẫn khai báo Node 20

Các action hiện tham chiếu `@v4` thay vì commit SHA, ví dụ [ci-cd.yml:26–41](../.github/workflows/ci-cd.yml#L26). Kiểm tra upstream `action.yml` cho thấy `actions/checkout@v4` và `pnpm/action-setup@v4` khai báo `node20`; `NODE_VERSION: 24` chỉ chọn Node cho project commands, không đặt runtime của JavaScript Actions. GitHub đã loại Node 20 khỏi runner từ 2026-09-23 ([changelog](https://github.blog/changelog/2026-09-23-node-20-is-no-longer-available-in-github-actions/)); run mới nhất vẫn pass nhưng nên loại phụ thuộc runtime cũ. Tag `@v4` cũng không phải ref bất biến.

**Khuyến nghị:** nâng lên upstream action release khai báo `node24`; pin full-length SHA đã xác minh (hoặc workflow dependency lockfile) và giữ phiên bản dễ đọc trong comment. Tự động đề xuất cập nhật qua Dependabot/renovate có review.

### P2 — `pnpm audit` chưa nằm trong CI và lockfile hiện có advisories

`pnpm audit` báo 7 advisory: 3 high, 3 moderate, 1 low. Các package là build/dev-only: `vite@7.3.6` (patched `>=7.3.7` theo report), `nanoid@3.3.16` (patched `>=3.3.18`) và `source-map-js@1.2.1` (patched `>=1.2.2`). `pnpm audit --prod` sạch nên chưa có finding runtime trong bundle production; rủi ro tập trung vào dev server/build và môi trường CI. CI hiện chạy test/build/smoke nhưng không audit dependency.

**Khuyến nghị:** nâng Vite và các transitive dependency lên bản đã vá, re-run `pnpm audit`, rồi thêm audit gate vào CI. Chặn high/critical; với mức thấp hơn chỉ cho exception có owner/ngày hết hạn. Advisories: [GHSA-587h-7wmj-h5pm](https://github.com/advisories/GHSA-587h-7wmj-h5pm), [GHSA-2v37-7h3g-55p8](https://github.com/advisories/GHSA-2v37-7h3g-55p8), [GHSA-68fv-2mgg-jv7q](https://github.com/advisories/GHSA-68fv-2mgg-jv7q), [GHSA-698v-4r3x-3vcv](https://github.com/advisories/GHSA-698v-4r3x-3vcv), [GHSA-r825-w8mm-5pxw](https://github.com/advisories/GHSA-r825-w8mm-5pxw), [GHSA-rq7h-c2jc-7f22](https://github.com/advisories/GHSA-rq7h-c2jc-7f22), [GHSA-9jrq-w75r-8gcw](https://github.com/advisories/GHSA-9jrq-w75r-8gcw).

### P2 — CI và production deploy dùng chung concurrency group

Workflow-level group `wuwa-map-production` áp dụng cho cả pull request, push và manual dispatch ([ci-cd.yml:3–14](../.github/workflows/ci-cd.yml#L3)). `cancel-in-progress: false` giữ run đang chạy, nhưng GitHub mặc định chỉ giữ một run pending; run mới có thể thay run pending trước đó ([concurrency docs](https://docs.github.com/en/actions/concepts/workflows-and-actions/concurrency)). CI PR có thể vì thế đẩy lượt deploy main khỏi hàng đợi.

**Khuyến nghị:** dùng concurrency riêng theo PR/ref cho quality checks; chỉ serialize deploy production ở job deploy. Nếu cần giữ mọi lượt deploy theo thứ tự, cấu hình queue phù hợp thay vì khóa cả workflow.

### P2 — Rollback release cũ đang truy cập được công khai

Deploy script đặt rollback sibling của thư mục app bên trong `public_html` ([ci-cd.yml:19](../.github/workflows/ci-cd.yml#L19), [deploy-directadmin.sh:14–18](../tools/deploy-directadmin.sh#L14)). Kiểm tra GET công khai thấy `https://accel.io.vn/.wuwa-map-rollback/index.html` trả HTTP 200. Chưa thấy dữ liệu bí mật trong đó; tuy vậy đây là app/assets cũ có thể bị truy cập trực tiếp, bỏ qua production release hiện hành. Archive release hiện tại trả 404.

**Khuyến nghị:** để rollback ngoài document root nếu hosting cho phép; nếu không, thêm deny rule rõ ràng cho các thư mục `.wuwa-map-*` và archive, rồi xác minh bằng request công khai sau deploy. Không dựa vào dấu chấm đầu tên thư mục như biện pháp bảo vệ.

### P2 — Production static response thiếu security headers

HEAD `https://accel.io.vn/wuwa-map/` trả 200 nhưng không có HSTS, CSP, `X-Content-Type-Options`, `X-Frame-Options` hay `Referrer-Policy`. Node app tự đặt các header ở [app.mjs:48–69](../server/app.mjs#L48), nhưng production hiện phục vụ file tĩnh nên các header đó không tự áp dụng.

**Khuyến nghị:** cấu hình tại hosting/CDN/web server; thêm HSTS sau khi xác nhận toàn bộ domain dùng HTTPS, `nosniff`, frame restriction và referrer policy. Dựng CSP theo các origin thực sự cần cho tile/icon/font; thử `Content-Security-Policy-Report-Only` trước khi enforce để tránh làm hỏng map.

### P2 — Trust proxy có thể làm giả IP rate-limit và làm phình bộ nhớ (Node API, chưa chạy production)

Khi `TRUST_PROXY=true`, [app.mjs:115–123](../server/app.mjs#L115) lấy phần tử đầu tiên từ `X-Forwarded-For`. Mẫu Nginx hiện dùng `$proxy_add_x_forwarded_for` ([nginx-location.conf](../deploy/nginx-location.conf)), tức giữ lại giá trị client gửi rồi nối IP thật ở cuối. Client có thể thay header để đổi key limiter; `RateLimiter` giữ key trong `Map` mà không dọn entry hết hạn ([app.mjs:28–46](../server/app.mjs#L28)). Điều này có thể bypass giới hạn theo IP và tăng memory usage. Đây là finding latent vì live production đang static-only.

**Khuyến nghị:** proxy ghi đè header bằng IP peer đã xác minh hoặc app tin đúng số hop; không cho gọi app trực tiếp ngoài ingress; dọn/cap limiter entries và thêm test với header giả mạo.

### P2 — One-time invite code đi qua query string và có thể lọt log

Invite được tạo thành URL `?invite=...` tại [create-invite.mjs:25–33](../server/create-invite.mjs#L25); client đổi lấy session rồi mới xóa query khỏi history ở [main.ts:561–567](../src/main.ts#L561). App error logger có thể log toàn bộ `request.url` tại [app.mjs:395–399](../server/app.mjs#L395), còn access-log behavior của hosting chưa xác minh. Vì code này là bearer token một lần, log/referrer/history là nơi cần giảm phơi lộ. Chưa phải luồng live ở static production.

**Khuyến nghị:** redact query trong access/error logs, giữ `Referrer-Policy: no-referrer` trên static response và xóa invite khỏi URL càng sớm càng tốt; invite đang có expiry/use-once và hash trong DB, hãy giữ các kiểm soát đó.

### P3 — Session mặc định sống 10 năm nếu backend được bật

`SESSION_DAYS` mặc định 3650 ở [server/index.mjs:23–27](../server/index.mjs#L23); session có thể bị thu hồi theo device/profile. Thời hạn dài tiện cho hai người dùng nhưng làm tăng cửa sổ sử dụng nếu cookie bị lấy cắp.

**Khuyến nghị:** chọn thời hạn dựa trên nhu cầu, cân nhắc 30–90 ngày và giữ quy trình revoke; nếu chủ động giữ 10 năm thì ghi nhận đây là trade-off.

### P2 — SQLite cần một writer và persistent storage khi container hóa

Backend mở SQLite tại `./data/wayfinder.sqlite` theo mặc định ở [server/index.mjs:33–45](../server/index.mjs#L33) và bật WAL cùng busy timeout ở [server/database.mjs:46–53](../server/database.mjs#L46). Không được coi filesystem container là nơi lưu tiến trình lâu dài; `-wal`/`-shm` là sidecar của DB.

**Khuyến nghị:** container phải trỏ `DATABASE_PATH` vào một thư mục volume bền vững, ví dụ `/data/wayfinder.sqlite`, và mount cả thư mục đó. Với Kubernetes giữ `replicas: 1`, không HPA/scale ngang; dùng `ReadWriteOncePod` nếu CSI hỗ trợ, hoặc `ReadWriteOnce` cùng rollout không chồng lấn. RWO không tự bảo đảm chỉ một Pod có thể mount volume trên cùng node. Nếu cần HA/nhiều writer, chuyển DB sang dịch vụ client/server thay vì nhân bản SQLite.

### P2 — Có công cụ backup, nhưng chưa thấy lịch backup/restore vận hành được mã hóa trong repo

Tài liệu mô tả lệnh backup thủ công và nhắc backup trước khi update ở [deploy/README.md:79–85](../deploy/README.md#L79) và [deploy/README.md:112–123](../deploy/README.md#L112). Backup helper tạo bản nhất quán, kiểm tra `quick_check` và chuẩn hóa sidecar ở [database-maintenance.mjs:24–65](../server/database-maintenance.mjs#L24). Không thấy lịch chạy, lưu bản off-host hay bài diễn tập restore được cấu hình trong repo.

**Khuyến nghị:** nếu bật Node sync, tự động backup theo lịch bằng SQLite backup API hiện có; mã hóa và chuyển bản sao ra ngoài host/cluster, đặt retention, cảnh báo khi backup lỗi hoặc đĩa gần đầy, và định kỳ restore thử vào môi trường cô lập. Backup volume snapshot đơn thuần không thay thế restore test.

### P3 — `/api/health` phù hợp làm liveness đơn giản, chưa chứng minh DB sẵn sàng

Endpoint trả `{ ok: true }` mà không truy vấn repository ở [server/app.mjs:207–218](../server/app.mjs#L207). Có thể dùng để xác nhận process/HTTP sống, nhưng không xác nhận thao tác SQLite thành công.

**Khuyến nghị:** trước khi dùng làm Kubernetes readiness probe, bổ sung endpoint readiness riêng thực hiện truy vấn DB nhẹ; giữ liveness độc lập để lỗi lưu trữ không tạo vòng restart liên tục. Nếu chỉ dùng static hosting, endpoint này không hiện diện và không cần probe Node.

### P3 — Staging check chỉ xác nhận shell trước khi promote

Trước cutover, deploy script chỉ kiểm tra `index.html` tại staging ([deploy-directadmin.sh:414–418](../tools/deploy-directadmin.sh#L414)); xác minh hash bundle, service worker, catalog, map packs và tile được chạy sau khi promote, có rollback nếu fail. Đây là rollback tốt nhưng vẫn tạo một khoảng production có thể vừa chuyển release lỗi.

**Khuyến nghị:** kiểm tra đủ file/manifest trên staging trước move; sau promote tiếp tục giữ public fingerprint verification và rollback. Có thể thêm browser smoke production nhẹ nếu chạy an toàn với dữ liệu thật.

### P3 — Chưa có image/manifest security gate hoặc lịch cập nhật dependency được track

CI hiện chạy `pnpm test`, build và PiP smoke ([ci-cd.yml:43–72](../.github/workflows/ci-cd.yml#L43)); không thấy SBOM/image scan hay manifest schema/linter. GitHub Dependabot security updates đang disabled; không thấy lịch quét dependency hoặc auto-PR cập nhật được track. Các dependency chính được lock/pin trong `package.json` và lockfile, nhưng lockfile không thay cho cảnh báo CVE.

**Khuyến nghị:** bật Dependabot hoặc quy trình tương đương; nếu thêm Docker thì build image trong CI, tạo SBOM và scan image trước khi publish; nếu thêm Kubernetes thì render/validate YAML/Helm và chạy policy/linter như một gate. Không cần image scan trước khi có image.

## Trạng thái hiện tại và hướng triển khai

### Static production — tiếp tục giữ như hiện tại

Pipeline có quyền `contents: read`; `cancel-in-progress: false` giữ deploy đang chạy nhưng không ngăn run mới thay run pending trong concurrency group. Pipeline chạy test/build và browser smoke trước deploy ([ci-cd.yml:9–14](../.github/workflows/ci-cd.yml#L9)). Script sử dụng TLS CA verification, staging directory, kiểm tra nội dung bundle/catalog/map pack/tile sau khi promote, giữ rollback slot và phục hồi khi verify thất bại ([deploy-directadmin.sh:23–34](../tools/deploy-directadmin.sh#L23), [deploy-directadmin.sh:201–260](../tools/deploy-directadmin.sh#L201), [rollback handler](../tools/deploy-directadmin.sh#L334), [promotion](../tools/deploy-directadmin.sh#L399)). Đây là nền tảng tốt cho app static; không cần Docker/Kubernetes để phục vụ static bundle.

### Docker/Compose — chỉ cần nếu muốn chạy Node API

Chưa có Dockerfile/Compose tracked. Nếu cần sync tiến trình qua thiết bị, hướng dẫn Node hiện có là lựa chọn phù hợp hơn static-only ([STATIC_HOSTING.md:45–57](../deploy/STATIC_HOSTING.md#L45)). Khi xây container:

- Dùng multi-stage Node 24 build với pnpm lockfile; runtime chỉ chứa server và `dist`, chạy non-root, filesystem read-only trừ volume dữ liệu.
- Thêm `.dockerignore` chặn `.git`, dependencies/build output không cần thiết, file môi trường, backup và local artifacts khỏi build context; không đưa secret vào image layer/ARG.
- Đặt `HOST=0.0.0.0`, `DATABASE_PATH=/data/wayfinder.sqlite`, `NODE_ENV=production`; chỉ expose qua reverse proxy HTTPS. Chỉ bật `TRUST_PROXY` khi app không thể bị gọi trực tiếp ngoài proxy tin cậy ([server/index.mjs:21–45](../server/index.mjs#L21), [app.mjs:115–123](../server/app.mjs#L115)).
- Compose nên có một service Node, named volume cho `/data`, healthcheck phù hợp và bind port ra loopback nếu Nginx chạy cùng host. Không mount secret hoặc SQLite vào source tree.

### Kubernetes — chưa nên dùng cho nhu cầu hiện tại

Không có manifests, Helm chart hoặc cluster context được kiểm tra. Với một app cá nhân dùng SQLite, Kubernetes thêm storage/backup/upgrade phức tạp nhưng không tạo HA cho database file. Nếu sau này thực sự cần cluster: một replica, PVC bền vững, rollout không overlap, Service nội bộ và Ingress TLS; đặt `runAsNonRoot`, `readOnlyRootFilesystem`, `allowPrivilegeEscalation: false`, drop capabilities và seccomp `RuntimeDefault`. Kubernetes cũng khuyến nghị các kiểm soát này trong [Application Security Checklist](https://kubernetes.io/docs/concepts/security/application-security-checklist/) và mô tả khác biệt RWO/RWOP trong [Persistent Volumes](https://kubernetes.io/docs/concepts/storage/persistent-volumes/).

### n8n SecOps — dùng để quan sát/cảnh báo, không làm deploy controller

Không có workflow n8n tracked và không có n8n instance được kiểm tra. Một workflow hữu ích, ít quyền: schedule hoặc webhook xác thực → đọc trạng thái GitHub Actions gần nhất bằng token chỉ-đọc → kiểm tra HTTP shell/catalog của static site → gửi cảnh báo khi run thất bại hoặc production probe lỗi. Chỉ kiểm tra `/wuwa-map/api/health` nếu Node API thực sự được triển khai. Không đưa DirectAdmin password/deploy quyền ghi vào n8n; để GitHub Actions tiếp tục là chủ thể deploy/rollback.

Nếu self-host n8n: bật HTTPS và kiểm soát đăng nhập/MFA; giữ `N8N_ENCRYPTION_KEY` ổn định, lưu ngoài workflow export và backup; hạn chế truy cập env/file, block Execute Command và Read/Write Files node nếu không cần, giảm retention/redact execution payload, cập nhật thường xuyên và chạy `n8n audit` định kỳ. Đây là các khả năng được mô tả trong [n8n Security](https://docs.n8n.io/hosting/securing/overview/), [Security audit](https://docs.n8n.io/hosting/securing/security-audit/), [custom encryption key](https://docs.n8n.io/hosting/configuration/configuration-examples/encryption-key/) và [node restrictions](https://docs.n8n.io/hosting/securing/blocking-nodes/).

## Điểm đang làm tốt

- Server systemd dùng user riêng, `NoNewPrivileges`, `ProtectSystem=strict`, `ProtectHome` và `UMask=0077` ([wuwa-map.service:5–19](../deploy/wuwa-map.service#L5)).
- App giới hạn JSON body, kiểm tra Origin, rate limit API, đặt security headers/CSP, và cookie có `HttpOnly` + `SameSite=Strict`; `Secure` được bật khi cấu hình production yêu cầu ([app.mjs:48–69](../server/app.mjs#L48), [app.mjs:91–129](../server/app.mjs#L91), [security.mjs:31–42](../server/security.mjs#L31)).
- Workflow chỉ cấp `contents: read`; artifact được chuyển qua SHA, deploy script yêu cầu CA bundle và dùng `curl --cacert` thay vì bỏ kiểm tra TLS ([ci-cd.yml:9–10](../.github/workflows/ci-cd.yml#L9), [deploy-directadmin.sh:13–34](../tools/deploy-directadmin.sh#L13)).
- GitHub Secret Scanning và push protection bật, hiện không có alert; custom non-provider pattern scan hiện chưa bật.

## Thứ tự ưu tiên đề xuất

1. Rotate/revoke hosting credential còn hiệu lực đã chia sẻ trong chat; sau đó khóa `workflow_dispatch` deploy về `main` và chuyển secrets sang `production` Environment.
2. Vá dev dependencies theo advisory, thêm `pnpm audit` CI gate; nâng Action lên runtime Node 24 và pin SHA.
3. Chặn truy cập rollback folder, cấu hình security headers ở static host, tách concurrency CI/deploy.
4. Nếu bật Node sync, harden trusted-proxy/rate-limit/invite logging và tự động hóa backup off-host + restore drill.
5. Chỉ thêm Docker/Compose khi có mục tiêu chạy Node API; chỉ chọn Kubernetes khi có nhu cầu cluster thực sự. Sau đó mới thêm n8n read-only monitoring.

## Tham khảo chính thức

- GitHub: [manual workflow runs](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow), [secure use of Actions](https://docs.github.com/en/actions/reference/security/secure-use), [deployment environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments), [concurrency](https://docs.github.com/en/actions/concepts/workflows-and-actions/concurrency), [Node 20 retirement](https://github.blog/changelog/2026-09-23-node-20-is-no-longer-available-in-github-actions/).
- Docker: [build context / `.dockerignore`](https://docs.docker.com/build/concepts/context/), [multi-stage builds](https://docs.docker.com/build/building/multi-stage).
- Kubernetes: [persistent volumes](https://kubernetes.io/docs/concepts/storage/persistent-volumes/), [security contexts](https://kubernetes.io/docs/tasks/configure-pod-container/security-context/), [probes](https://kubernetes.io/docs/concepts/workloads/pods/probes/), [application security checklist](https://kubernetes.io/docs/concepts/security/application-security-checklist/).
- n8n: [security](https://docs.n8n.io/hosting/securing/overview/), [security audit](https://docs.n8n.io/hosting/securing/security-audit/), [encryption key](https://docs.n8n.io/hosting/configuration/configuration-examples/encryption-key/).
