import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const HAN_TEXT_PATTERN = /[\u3400-\u9fff]/u;
const MANUAL_TRANSLATIONS = new Map([
  ["Sân băng Roy", "Băng nguyên Roya"],
  [
    "Uylon, Quần đảo Darkshore, Tháp Linasi, Sân băng Roy",
    "Hoàng Long, Quần đảo Bờ Đen, Rinascita và Băng nguyên Roya",
  ],
  ["Đáy Tatis", "Vực sâu Tethys"],
  ["hầm dưới", "Kho bạc ngầm"],
  ["Avinulin", "Avinoleum"],
  ["Bãi thử nghiệm biển ẩn", "Bãi thử Biển Ẩn"],
  ["đồng bằng tối", "Đồng bằng Dimmr"],
  ["thành phố lãng phí khe thời gian", "Đô thị Chronorift"],
  [
    "Tầng 1 · Trong cánh cửa bên cạnh Hắc Thạch có 蚀岩蝶, đi thẳng từ điểm truyền tống vào lỗ hổng nhỏ bên trái (góc dưới bên trái bản đồ nhỏ), sau khi vào lỗ hổng nhìn lên bên trái để vào cửa hang, kích hoạt Truy Lưu Dụ, mở cửa bên trái, dùng Hắc Thạch mở khóa 蚀岩蝶, sau đó đi thẳng về phía điểm truyền tống, đến vị trí hình hai, mở cửa mở rương, xong.",
    "Tầng 1 · Trong cánh cửa bên cạnh Hắc Thạch có Bướm Xói Đá. Đi thẳng từ điểm truyền tống vào lỗ hổng nhỏ bên trái (góc dưới bên trái bản đồ nhỏ), sau khi vào hang hãy nhìn lên bên trái, kích hoạt Truy Lưu Dụ, mở cửa trái, dùng Hắc Thạch mở khóa Bướm Xói Đá, rồi đi về phía điểm truyền tống. Đến vị trí hình hai, mở cửa và lấy rương.",
  ],
  [
    "Tầng 13 · Phương pháp trốn học nhanh: Ở vị trí hình 2, dùng Colette hoặc các cô gái khác chui qua khe hở bên trái của phòng giam (như khung màu xanh trong hình 2) là có thể nhận được (dấu chấm câu do người chơi silent và 星玖onlive cung cấp)",
    "Tầng 13 · Cách đi tắt: tại vị trí hình 2, dùng Colette hoặc nhân vật nhỏ người chui qua khe bên trái phòng giam (khung xanh trong hình 2) để lấy. Vị trí do người chơi silent và XingjiuOnLive cung cấp.",
  ],
  [
    "Tầng 13 · Trong hang tầng 2 ngầm (dấu chấm do người chơi 星玖onlive cung cấp)",
    "Tầng 13 · Trong hang ở tầng ngầm thứ hai. Vị trí do người chơi XingjiuOnLive cung cấp.",
  ],
  [
    "Tầng 15 · Tầng 3, trước tượng, có thể dùng角 bay tới",
    "Tầng 15 · Ở tầng 3, phía trước bức tượng; có thể dùng Jué bay tới.",
  ],
  [
    "Tầng 22 · Rương báu trên bản đồ ngầm Trung tâm Tích Năng, tôi khuyên mọi người nên lấy trực tiếp khi làm cốt truyện, khi trong cốt truyện điều khiển riêng Floro, sau khi đi qua ống thông gió giống như một lối đi, trong căn phòng ra khỏi ống thông gió. Điểm dịch chuyển xem hình 2. (Cảm ơn người chơi “三顾喵房” đã cung cấp hình ảnh.)",
    "Tầng 22 · Rương trên bản đồ ngầm Trung tâm Tích Năng. Nên lấy ngay khi làm cốt truyện: lúc điều khiển riêng Floro, đi qua đường ống thông gió và vào căn phòng ở đầu ra. Điểm dịch chuyển xem hình 2. Cảm ơn người chơi SanguMiaofang đã cung cấp ảnh.",
  ],
  [
    "Tầng 22 · Rương báu trên bản đồ ngầm Trung tâm tích năng, tôi khuyên mọi người nên lấy trực tiếp trong khi làm cốt truyện, điểm dịch chuyển xem hình 2. (Cảm ơn người chơi “三顾喵房” đã cung cấp hình ảnh.)",
    "Tầng 22 · Rương trên bản đồ ngầm Trung tâm Tích Năng. Nên lấy ngay khi làm cốt truyện; điểm dịch chuyển xem hình 2. Cảm ơn người chơi SanguMiaofang đã cung cấp ảnh.",
  ],
  [
    "Tầng 22 · Rương báu vật trên bản đồ ngầm Trung tâm tích năng, tôi khuyên mọi người nên lấy trực tiếp khi làm cốt truyện, khi điều khiển riêng nhân vật, có thể gặp khi hỗ trợ Floro đi qua hành lang. Điểm dịch chuyển xem hình 2. (Cảm ơn người chơi “三顾喵房” đã cung cấp hình ảnh.)",
    "Tầng 22 · Rương trên bản đồ ngầm Trung tâm Tích Năng. Nên lấy ngay khi làm cốt truyện; có thể gặp khi điều khiển nhân vật hỗ trợ Floro đi qua hành lang. Điểm dịch chuyển xem hình 2. Cảm ơn người chơi SanguMiaofang đã cung cấp ảnh.",
  ],
  [
    "Tầng 43 · Đồng Băng Roy - Rừng N悬 hài Ngày - Cây Ngày Thứ Tư · tầng một",
    "Tầng 43 · Băng nguyên Roya – Rừng Ngày Treo – Cây Ngày Thứ Tư · tầng một",
  ],
  [
    "Tầng 6 · Có thể nhận được sau khi tắt đúng máy tính trong nhiệm vụ Ranh giới suy diễn, có thể tham khảo hướng dẫn tương ứng (dấu câu do người chơi 星玖onlive cung cấp)",
    "Tầng 6 · Nhận được sau khi tắt đúng máy tính trong nhiệm vụ Ranh Giới Suy Diễn; có thể tham khảo hướng dẫn tương ứng. Vị trí do người chơi XingjiuOnLive cung cấp.",
  ],
  [
    "纪闻任务：天上掉馅饼二 任务相关宝箱，任务接取位置如图所示（完成天上掉馅饼一后将游戏时间往后调两天自动接取）",
    "Nhiệm vụ Ghi chép: Bánh từ trên trời rơi xuống II. Đây là rương liên quan đến nhiệm vụ; xem hình để biết nơi nhận. Sau khi hoàn thành phần I, tua thời gian trong game thêm hai ngày để nhiệm vụ tự kích hoạt.",
  ],
  [
    "摩托挑战宝箱，挑战地点在第三张图。温馨提示：这挑战有点小难（指pc端），移动端看人，没有动态难度，移动端会一遍过，不会的，可以摩托搞到20级直接飞过去（最新的已经几次失败后会有选项直接通过）",
    "Rương thử thách mô tô; địa điểm ở hình thứ ba. Thử thách khá khó trên PC, còn trên mobile tùy người chơi vì không có tự điều chỉnh độ khó. Nếu gặp khó, nâng mô tô lên cấp 20 để bay qua. Bản cập nhật gần đây còn có tùy chọn vượt qua sau vài lần thất bại.",
  ],
  [
    "完成纪闻任务：清刃奇侠 的第二次挑战获得",
    "Nhận được sau khi hoàn thành thử thách lần thứ hai trong nhiệm vụ Ghi chép: Hiệp khách Thanh Nhận.",
  ],
  [
    "完成纪闻任务：清刃奇侠 的第三次挑战获得",
    "Nhận được sau khi hoàn thành thử thách lần thứ ba trong nhiệm vụ Ghi chép: Hiệp khách Thanh Nhận.",
  ],
  [
    "完成盘龙崖山顶滑雪挑战开启，挑战地点见第三张图。",
    "Hoàn thành thử thách trượt tuyết trên đỉnh Panlongya để mở rương này. Vị trí thử thách xem ở hình thứ ba.",
  ],
  [
    "完成卧龙冈右侧跑酷挑战就会到这里获得，挑战地点见图片。（注：这里的图片是后补的，所以宝箱图片暂时没有，见谅。）",
    "Nhận rương này sau khi hoàn thành thử thách parkour ở phía bên phải Wolong Ridge. Xem hình để biết vị trí thử thách. (Hình được bổ sung sau nên hiện chưa có ảnh rương, mong bạn thông cảm.)",
  ],
  ["无需清怪，直接拿", "Không cần đánh quái, lấy trực tiếp."],
  [
    "需完成“危行任务”破碎黯原之心 宝箱位置不对",
    "Cần hoàn thành nhiệm vụ nguy hiểm Trái tim Dimmr tan vỡ. Vị trí rương đang được đánh dấu sai.",
  ],
  [
    "需完成“危行任务”破碎黯原之心，标点有误，需要再往上一点",
    "Cần hoàn thành nhiệm vụ nguy hiểm Trái tim Dimmr tan vỡ. Điểm đánh dấu sai; vị trí đúng ở cao hơn một chút.",
  ],
  [
    "需要清怪。（此处宝箱为危锁奇藏宝箱，应为朴素、基准、精密宝箱各一个，目前此处标了两个基准宝箱，其中一个基准宝箱应改为朴素宝箱）",
    "Cần đánh bại quái. Khu vực này có ba rương khóa: một rương thường, một rương tiêu chuẩn và một rương tinh xảo. Hiện có hai rương tiêu chuẩn được đánh dấu; một trong số đó nên đổi thành rương thường.",
  ],
  [
    "需要清怪。（需要完成《失踪事件∶今州来客》任务才会显示）",
    "Cần đánh bại quái. Rương chỉ xuất hiện sau khi hoàn thành nhiệm vụ Sự kiện mất tích: Khách đến Jinzhou.",
  ],
  [
    "用密钥方块照一下花就行（记闻任务《心花》会占用场景）。",
    "Chiếu Khối Khóa vào bông hoa là được. (Nhiệm vụ Ghi chép Hoa trong tim có thể chiếm khu vực này.)",
  ],
  [
    "在第二张图的红框位置，有一个紫色的任务指引，会看到一个类似玻璃箱子的东西（抱歉没拍照），进入之后就会扔到第一张图的位置，会有一个红名怪，挺简单的，被我秧秧一下就打没了，然后会有一个基准和成就（并非一般心傀）。",
    "Trong khung đỏ ở hình thứ hai có chỉ dẫn nhiệm vụ màu tím dẫn tới một vật trông như hộp kính (xin lỗi vì chưa chụp ảnh). Đi vào đó sẽ đưa bạn tới vị trí ở hình thứ nhất, nơi có một quái tinh anh tên đỏ. Quái khá dễ; Yangyang có thể hạ nhanh. Sau đó nhận được một rương tiêu chuẩn và một thành tựu (không phải Heart Puppet thông thường).",
  ],
  ["直接拿，无需清怪", "Lấy trực tiếp, không cần đánh quái."],
  [
    "Tầng 44 · 从右上角的观测廊道传送点往标点走别直接从封锁舱段传送点往标点走，不在一层",
    "Tầng 44 · Đi từ điểm dịch chuyển Hành lang Quan sát ở góc trên bên phải đến điểm đánh dấu. Đừng đi từ điểm dịch chuyển Khoang Bị Phong Tỏa vì nó ở tầng khác.",
  ],
  [
    "Tầng 50 · 需完成“危行任务”破碎黯原之心，在底下",
    "Tầng 50 · Cần hoàn thành nhiệm vụ nguy hiểm Trái tim Dimmr tan vỡ; rương ở phía dưới.",
  ],
  [
    "Tầng 56 · 这个宝箱需要把雾隐阁全部支线任务搞定，然后雾隐阁中间位置才会开启向下的电梯，出了电梯右拐，开一下扫描。",
    "Tầng 56 · Cần hoàn thành toàn bộ nhiệm vụ phụ ở Wuyin Pavilion. Sau đó thang máy đi xuống sẽ mở ở khu vực trung tâm. Ra khỏi thang máy, rẽ phải và dùng máy quét.",
  ],
]);

export function hasHanText(value) {
  return typeof value === "string" && HAN_TEXT_PATTERN.test(value);
}

export function loadKuroTranslations(path) {
  const translations = [];
  if (path && existsSync(path)) {
    const payload = JSON.parse(readFileSync(path, "utf8"));
    if (
      payload?.schemaVersion !== 1 ||
      payload?.sourceLanguage !== "zh-CN" ||
      payload?.targetLanguage !== "vi" ||
      typeof payload?.translations !== "object" ||
      payload.translations === null ||
      Array.isArray(payload.translations)
    ) {
      throw new Error(`File bản dịch KURO không hợp lệ: ${path}`);
    }
    translations.push(
      ...Object.entries(payload.translations).filter(
        ([source, translation]) =>
          source.trim().length > 0 &&
          typeof translation === "string" &&
          translation.trim().length > 0,
      ),
    );
  }

  const officialNamesPath = path
    ? join(dirname(path), "kuro-official-map-translations.vi.json")
    : undefined;
  if (officialNamesPath && existsSync(officialNamesPath)) {
    const payload = JSON.parse(readFileSync(officialNamesPath, "utf8"));
    if (
      payload?.schemaVersion !== 1 ||
      payload?.sourceLanguage !== "zh-CN" ||
      payload?.targetLanguage !== "vi" ||
      typeof payload?.translations !== "object" ||
      payload.translations === null ||
      Array.isArray(payload.translations)
    ) {
      throw new Error(`File tên map KURO không hợp lệ: ${officialNamesPath}`);
    }
    translations.push(
      ...Object.entries(payload.translations).filter(
        ([source, translation]) =>
          source.trim().length > 0 &&
          typeof translation === "string" &&
          translation.trim().length > 0,
      ),
    );
  }

  return new Map([
    ...translations,
    ...MANUAL_TRANSLATIONS,
  ]);
}

export function localizeKuroText(value, translations) {
  if (typeof value !== "string") {
    return value;
  }
  let localized = value;
  const seen = new Set([localized]);
  for (let depth = 0; depth < 4; depth += 1) {
    const next = translations.get(localized);
    if (!next || seen.has(next)) {
      break;
    }
    localized = next;
    seen.add(localized);
  }
  return localized;
}

export function collectKuroTexts(
  packs,
  { includeDescriptions = true } = {},
) {
  const values = new Set();
  const add = (value) => {
    if (hasHanText(value)) {
      values.add(value);
    }
  };

  for (const pack of packs) {
    add(pack.title);
    add(pack.subtitle);
    for (const area of pack.areas ?? []) {
      add(area.label);
    }
    for (const group of pack.categoryGroups ?? []) {
      add(group.label);
    }
    for (const category of pack.categories ?? []) {
      add(category.label);
    }
    for (const layer of pack.layers ?? []) {
      add(layer.label);
      add(layer.groupLabel);
    }
    for (const marker of pack.markers ?? []) {
      add(marker.title);
      if (includeDescriptions) {
        add(marker.description);
      }
    }
  }

  return [...values].sort((left, right) =>
    left.localeCompare(right, "zh-CN"),
  );
}

export function localizeKuroMapPack(pack, translations) {
  return {
    ...pack,
    title: localizeKuroText(pack.title, translations),
    subtitle: localizeKuroText(pack.subtitle, translations),
    areas: pack.areas?.map((area) => ({
      ...area,
      label: localizeKuroText(area.label, translations),
    })),
    categoryGroups: pack.categoryGroups?.map((group) => ({
      ...group,
      label: localizeKuroText(group.label, translations),
    })),
    categories: pack.categories.map((category) => ({
      ...category,
      label: localizeKuroText(category.label, translations),
    })),
    layers: pack.layers?.map((layer) => ({
      ...layer,
      label: localizeKuroText(layer.label, translations),
      groupLabel: localizeKuroText(layer.groupLabel, translations),
    })),
    markers: pack.markers.map((marker) => ({
      ...marker,
      title: localizeKuroText(marker.title, translations),
      description: localizeKuroText(marker.description, translations),
    })),
  };
}

export function localizeKuroCatalog(catalog, translations) {
  return {
    ...catalog,
    maps: catalog.maps.map((entry) => ({
      ...entry,
      title: localizeKuroText(entry.title, translations),
      areas: entry.areas?.map((area) => ({
        ...area,
        label: localizeKuroText(area.label, translations),
      })),
    })),
    groups: catalog.groups?.map((group) => ({
      ...group,
      title: localizeKuroText(group.title, translations),
    })),
  };
}
