'use strict';

const fs = require('node:fs');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { readArray, readSmallArray } = require('./read-array');

const { defaultSource: file } = require('./source-path');
const total = 1000000;

const sectors = [
  ['Thực phẩm chế biến', 'trái cây sấy, gia vị và sản phẩm đóng gói'],
  ['Nông sản', 'gạo thơm, hạt điều và trái cây nhiệt đới'],
  ['Thủy sản', 'cá phi lê, tôm đông lạnh và rong biển'],
  ['Cà phê và đồ uống', 'cà phê, trà và nước trái cây'],
  ['Bao bì bền vững', 'khay giấy, hộp bã mía và nhãn tái chế'],
  ['Logistics lạnh', 'kho lạnh, cảm biến nhiệt và vận tải đông lạnh'],
  ['Thiết bị chế biến', 'máy phân loại, dây chuyền chiết rót và phụ tùng'],
  ['Dệt may', 'vải kỹ thuật, đồ thể thao và phụ liệu'],
  ['Nội thất', 'đồ gỗ lắp ráp, đèn và phụ kiện không gian'],
  ['Gia dụng', 'gốm bàn ăn, dụng cụ bếp và bộ quà tặng'],
  ['Năng lượng tái tạo', 'thiết bị điện mặt trời và lưu trữ năng lượng'],
  ['Thương mại số', 'quản lý đơn hàng, danh mục và vận hành bán lẻ'],
  ['Thiết bị y tế', 'thiết bị xét nghiệm, vật tư và dụng cụ theo dõi'],
  ['Vật liệu xây dựng', 'sơn, tấm ốp và vật liệu cách nhiệt'],
  ['Điện tử', 'linh kiện đo lường, cảm biến và bộ điều khiển'],
  ['Mỹ phẩm', 'chăm sóc da, nguyên liệu và bao bì mỹ phẩm'],
  ['Du lịch và khách sạn', 'thiết bị lưu trú và giải pháp vận hành'],
  ['In ấn công nghiệp', 'thiết bị in nhãn, mực và vật tư']
];
const formats = [
  ['triển lãm', 'Triển lãm', 'Đơn vị trưng bày', 'Khách mua hàng', 3],
  ['kết nối', 'Phiên kết nối', 'Nhà cung cấp', 'Nhà mua hàng', 2],
  ['hội thảo', 'Hội thảo', 'Diễn giả', 'Đơn vị tham luận', 1],
  ['hội nghị', 'Hội nghị', 'Diễn giả', 'Đại biểu', 2],
  ['hội chợ', 'Hội chợ', 'Đơn vị trưng bày', 'Nhà phân phối', 3],
  ['đào tạo', 'Lớp đào tạo', 'Đơn vị hướng dẫn', 'Đơn vị tham dự', 1],
  ['trình diễn', 'Phiên trình diễn', 'Đơn vị trình diễn', 'Đối tác đánh giá', 1],
  ['xúc tiến thương mại', 'Chương trình xúc tiến', 'Doanh nghiệp xuất khẩu', 'Đối tác nhập khẩu', 2]
];
const themes = ['Nguồn cung khu vực', 'Kênh phân phối mới', 'Tiêu chuẩn xuất khẩu', 'Đổi mới sản phẩm', 'Chuỗi cung ứng', 'Thị trường bán lẻ', 'Chuyển đổi xanh'];
const date = time => new Date(time).toISOString().slice(0, 10);
const dayMs = 86400000;

function createEvent(sequence, places, pools) {
  const placeIndex = sequence % places.length;
  const place = places[placeIndex];
  const edition = Math.floor(sequence / places.length);
  const formatIndex = (edition + placeIndex * 3 + Math.floor(edition / 17)) % formats.length;
  const [type, prefix, hostRole, visitorRole, duration] = formats[formatIndex];
  const sectorIndex = (edition * 7 + placeIndex * 11 + Math.floor(edition / 8)) % sectors.length;
  const [sector] = sectors[sectorIndex];
  const theme = themes[(edition + placeIndex + Math.floor(edition / 9)) % themes.length];
  const slot = edition % 4;
  const startMs = Date.UTC(2014, 0, 6) + (Math.floor(edition / 4) + placeIndex % 7) * dayMs;
  const start = date(startMs);
  const end = date(startMs + (duration - 1) * dayMs);
  const pool = pools[sectorIndex];
  const host = (edition + placeIndex * 2) % pool.length;
  const visitor = (host + 1 + Math.floor(edition / 11) % (pool.length - 1)) % pool.length;
  // Ba cụm phòng luân phiên để kỳ kéo dài nhiều ngày không trùng phòng.
  const room = 1 + slot + 4 * (Math.floor(edition / 4) % 3);
  const location = type === 'triển lãm' || type === 'hội chợ' ? `Khu trưng bày B${room}` : `Phòng giao thương B${room}`;
  const participants = [
    { companyId: pool[host], role: hostRole, location, from: start, to: end },
    { companyId: pool[visitor], role: visitorRole, location, from: end, to: end }
  ];
  if (edition % 7 === 0) {
    const next = pool[(visitor + 1) % pool.length] === pool[host] ? 2 : 1;
    participants.push({ companyId: pool[(visitor + next) % pool.length], role: 'Đối tác thương mại', location, from: start, to: start });
  }
  return {
    id: `scale-${String(sequence + 1).padStart(7, '0')}`,
    placeId: place.id, type,
    name: `${prefix} ${sector} · ${theme} · ${place.city} (${start}, phiên ${slot + 1})`,
    start, end, participants
  };
}

async function run() {
  const [places, companies] = await Promise.all([
    readSmallArray(file, 'places'), readSmallArray(file, 'companies')
  ]);
  if (!places.length) throw new Error('Thiếu địa điểm.');
  const pools = sectors.map(([sector]) => companies.filter(company => company.sector === sector).map(company => company.id));
  if (pools.some(pool => pool.length < 3)) throw new Error('Mỗi nhóm ngành cần ít nhất ba doanh nghiệp.');

  let count = 0;
  async function* document() {
    yield '{\n  "places": ' + JSON.stringify(places, null, 2) + ',\n  "companies": ' +
      JSON.stringify(companies, null, 2) + ',\n  "events": [\n';
    const line = event => (count++ ? ',\n' : '') + '    ' + JSON.stringify(event);
    let chunk = '';
    for await (const event of readArray(file, 'events')) {
      if (event.id.startsWith('scale-')) continue;
      if (count >= total) throw new Error('Số sự kiện gốc vượt một triệu.');
      chunk += line(event);
      if (chunk.length >= 256 * 1024) { yield chunk; chunk = ''; }
    }
    for (let sequence = 0; count < total; sequence++) {
      chunk += line(createEvent(sequence, places, pools));
      if (chunk.length >= 256 * 1024) { yield chunk; chunk = ''; }
    }
    yield chunk + '\n  ]\n}\n';
  }

  const temp = file + '.tmp';
  try {
    await pipeline(Readable.from(document(), { objectMode: false }), fs.createWriteStream(temp, { flags: 'wx' }));
    await fs.promises.rename(temp, file);
  } catch (error) {
    if (error.code !== 'EEXIST') await fs.promises.rm(temp, { force: true });
    throw error;
  }
  console.log(`${count} sự kiện, ${places.length} địa điểm, ${companies.length} doanh nghiệp.`);
}

run().catch(error => {
  console.error('Tạo dữ liệu thất bại:', error.message);
  process.exitCode = 1;
});
