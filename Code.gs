/* =========================================================
   HS Perm Center - Google Apps Script (ฐานข้อมูลใน Google Sheets)
   วิธีใช้: ดู README.md
   ครั้งแรก: เลือกฟังก์ชัน setup แล้วกด "เรียกใช้" 1 ครั้ง
   ========================================================= */

const SHEETS = {
  Stylists: ['id', 'name', 'title', 'commission', 'active', 'order'],
  Bookings: ['id', 'createdAt', 'name', 'phone', 'service', 'stylist', 'date', 'time', 'status', 'eventId'],
  Jobs:     ['id', 'date', 'stylistId', 'stylistName', 'customer', 'service', 'price', 'commission',
             'stylistShare', 'shopShare', 'payment', 'note', 'bookingId', 'createdAt'],
  Expenses: ['id', 'date', 'category', 'item', 'amount', 'note', 'createdAt']
};
// คอลัมน์ที่เป็นตัวเลข (ที่เหลือเก็บเป็นข้อความ กันเบอร์โทรหาย 0 นำหน้า / วันที่เพี้ยน)
const NUMERIC = ['commission', 'order', 'price', 'stylistShare', 'shopShare', 'amount'];

/** เรียกครั้งแรกครั้งเดียว: สร้างชีต + ช่างตั้งต้น 4 คน + PIN เริ่มต้น */
function setup() {
  Object.keys(SHEETS).forEach(sheet_);
  if (rows_('Stylists').length === 0) {
    [['ช่าง A', 'Senior Stylist', 50], ['ช่าง B', 'Stylist', 40],
     ['ช่าง C', 'Stylist', 40], ['ช่าง D', 'Stylist', 40]].forEach((s, i) =>
      append_('Stylists', { id: uid_('S'), name: s[0], title: s[1], commission: s[2], active: true, order: i + 1 }));
  }
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('ADMIN_PIN')) props.setProperty('ADMIN_PIN', '1234');
  Logger.log('ตั้งค่าเสร็จแล้ว PIN ปัจจุบัน: ' + props.getProperty('ADMIN_PIN') +
             '  (เปลี่ยนได้ที่ ตั้งค่าโปรเจกต์ > คุณสมบัติของสคริปต์ > ADMIN_PIN)');
}

/* ---------------- Web App ---------------- */

function doGet(e) {
  const action = e && e.parameter && e.parameter.action;
  if (action === 'stylists') return json_({ data: publicStylists_() });
  return json_({ data: 'HS Perm Center API พร้อมใช้งาน' });
}

function doPost(e) {
  try {
    const p = JSON.parse(e.postData.contents);
    return json_({ data: handle_(p.action, p) });
  } catch (err) {
    return json_({ error: String(err.message || err) });
  }
}

function handle_(action, p) {
  if (action === 'stylists') return publicStylists_();
  if (action === 'booking') return withLock_(() => addBooking_(p.booking || {}));

  const pin = PropertiesService.getScriptProperties().getProperty('ADMIN_PIN');
  if (!pin || String(p.pin) !== pin) throw new Error('PIN ไม่ถูกต้อง');

  switch (action) {
    case 'login': return true;
    case 'allStylists': return rows_('Stylists').map(cleanStylist_).sort((a, b) => a.order - b.order);
    case 'saveStylist': return withLock_(() => saveStylist_(p.stylist));
    case 'bookings':
      return rows_('Bookings').filter(b => b.date >= p.from && b.date <= p.to).map(strip_);
    case 'setBookingStatus':
      return withLock_(() => setBookingStatus_(p.id, p.status));
    case 'month':
      return {
        jobs: rows_('Jobs').filter(j => String(j.date).indexOf(p.month) === 0).map(strip_),
        expenses: rows_('Expenses').filter(x => String(x.date).indexOf(p.month) === 0).map(strip_)
      };
    case 'addJob': return withLock_(() => addJob_(p.job));
    case 'updateJob': return withLock_(() => updateJob_(p.id, p.job));
    case 'deleteJob': return withLock_(() => deleteById_('Jobs', p.id));
    case 'addExpense': return withLock_(() => {
      const x = p.expense || {};
      if (!x.date || !(Number(x.amount) > 0)) throw new Error('กรอกวันที่และจำนวนเงินให้ครบ');
      const row = { id: uid_('E'), date: x.date, category: x.category || '', item: x.item || '',
                    amount: Number(x.amount), note: x.note || '', createdAt: new Date().toISOString() };
      append_('Expenses', row);
      return row;
    });
    case 'updateExpense': return withLock_(() => {
      const x = p.expense || {};
      if (!x.date || !(Number(x.amount) > 0)) throw new Error('กรอกวันที่และจำนวนเงินให้ครบ');
      return updateById_('Expenses', p.id, { date: x.date, category: x.category || '', item: x.item || '',
                                             amount: Number(x.amount) });
    });
    case 'deleteExpense': return withLock_(() => deleteById_('Expenses', p.id));
  }
  throw new Error('ไม่รู้จักคำสั่ง ' + action);
}

/* ---------------- ธุรกิจหลัก ---------------- */

function publicStylists_() {
  return rows_('Stylists').map(cleanStylist_).filter(s => s.active)
    .sort((a, b) => a.order - b.order)
    .map(s => ({ id: s.id, name: s.name, title: s.title }));
}

function cleanStylist_(s) {
  return { id: s.id, name: s.name, title: s.title, commission: Number(s.commission) || 0,
           active: s.active === true || String(s.active).toUpperCase() === 'TRUE',
           order: Number(s.order) || 0 };
}

function saveStylist_(s) {
  if (!s || !String(s.name || '').trim()) throw new Error('กรุณาใส่ชื่อช่าง');
  const data = { name: String(s.name).trim(), title: s.title || '', commission: Number(s.commission) || 0 };
  if (s.active !== undefined) data.active = !!s.active;
  if (s.id && findRow_('Stylists', s.id)) return updateById_('Stylists', s.id, data);
  const order = rows_('Stylists').reduce((m, x) => Math.max(m, Number(x.order) || 0), 0) + 1;
  append_('Stylists', Object.assign({ id: uid_('S'), active: true, order: order }, data));
  return true;
}

function addBooking_(b) {
  const clip = (v, n) => String(v || '').slice(0, n);
  if (!b.name || !b.phone || !b.date) throw new Error('ข้อมูลการจองไม่ครบ');
  const row = { id: uid_('B'), createdAt: new Date().toISOString(), name: clip(b.name, 60),
                phone: clip(b.phone, 20), service: clip(b.service, 80), stylist: clip(b.stylist, 80),
                date: clip(b.date, 10), time: clip(b.time, 30), status: 'รอยืนยัน' };
  row.eventId = calendarSafe_(() => upsertEvent_(row)) || '';
  append_('Bookings', row);
  return row.id;
}

function setBookingStatus_(id, status) {
  updateById_('Bookings', id, { status: status });
  syncBookingEvent_(id);
  return true;
}

function addJob_(j) {
  if (!j || !j.date || !j.stylistId || !(Number(j.price) >= 0)) throw new Error('กรอกข้อมูลงานให้ครบ');
  const st = rows_('Stylists').find(s => s.id === j.stylistId);
  if (!st) throw new Error('ไม่พบช่าง');
  const price = Number(j.price);
  const commission = (j.commission !== undefined && j.commission !== '') ? Number(j.commission) : Number(st.commission) || 0;
  const stylistShare = Math.round(price * commission / 100);
  const row = { id: uid_('J'), date: j.date, stylistId: st.id, stylistName: st.name,
                customer: j.customer || '', service: j.service || '', price: price, commission: commission,
                stylistShare: stylistShare, shopShare: price - stylistShare, payment: j.payment || '',
                note: j.note || '', bookingId: j.bookingId || '', createdAt: new Date().toISOString() };
  append_('Jobs', row);
  if (j.bookingId) setBookingStatus_(j.bookingId, 'เสร็จแล้ว');
  return row;
}

function updateJob_(id, j) {
  if (!j || !j.date || !j.stylistId || !(Number(j.price) >= 0)) throw new Error('กรอกข้อมูลงานให้ครบ');
  const st = rows_('Stylists').find(s => s.id === j.stylistId);
  if (!st) throw new Error('ไม่พบช่าง');
  const price = Number(j.price);
  const commission = Number(j.commission) || 0;
  const stylistShare = Math.round(price * commission / 100);
  return updateById_('Jobs', id, { date: j.date, stylistId: st.id, stylistName: st.name, customer: j.customer || '',
                                   service: j.service || '', price: price, commission: commission,
                                   stylistShare: stylistShare, shopShare: price - stylistShare,
                                   payment: j.payment || '', note: j.note || '' });
}

/* ---------------- Google Calendar ----------------
   ทุกคิวจองจะขึ้นเป็นนัดในปฏิทิน "คิวร้าน HS Perm Center" (ปฏิทินแยกจากปฏิทินหลัก)
   สีของนัดแยกตามช่าง (ลำดับในแท็บจัดการช่าง) คิวที่ไม่ระบุช่างเป็นสีเทา
   รอยืนยัน = มี [รอยืนยัน] นำหน้า, ยืนยันแล้ว = ชื่อปกติ, เสร็จแล้ว = [เสร็จแล้ว], ยกเลิก = ลบนัดออก
   ถ้าปฏิทินมีปัญหา การจองยังบันทึกลงชีตได้ตามปกติ */

const CALENDAR_NAME = 'คิวร้าน HS Perm Center';
const SHOP_TZ = 'Asia/Bangkok';
// สีของ Google Calendar ตามลำดับช่าง: น้ำเงิน, เขียว, ส้ม, ม่วง, ฟ้า, เหลือง, เขียวอ่อน, ฟ้าอ่อน, ชมพู
const STYLIST_COLORS = ['9', '10', '6', '3', '7', '5', '2', '1', '4'];
const NO_STYLIST_COLOR = '8';   // เทา
const STATUS_PREFIX = { 'รอยืนยัน': '[รอยืนยัน] ', 'ยืนยันแล้ว': '', 'เสร็จแล้ว': '[เสร็จแล้ว] ' };

/** เรียกครั้งเดียวหลังอัปเดตโค้ด: สร้างปฏิทินร้าน ขอสิทธิ์ปฏิทิน และใส่คิวที่ยังไม่ถึงวันลงปฏิทิน */
function setupCalendar() {
  const cal = shopCalendar_();
  const today = Utilities.formatDate(new Date(), SHOP_TZ, 'yyyy-MM-dd');
  let added = 0;
  withLock_(() => rows_('Bookings').forEach(b => {
    if (b.date >= today && !b.eventId && b.status !== 'ยกเลิก') {
      const id = calendarSafe_(() => upsertEvent_(b));
      if (id) { updateById_('Bookings', b.id, { eventId: id }); added++; }
    }
  }));
  Logger.log('ปฏิทิน "' + cal.getName() + '" พร้อมใช้งาน ใส่คิวที่ยังไม่ถึงวันเพิ่ม ' + added + ' คิว');
}

function shopCalendar_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('CALENDAR_ID');
  let cal = id ? CalendarApp.getCalendarById(id) : null;
  if (!cal) {
    cal = CalendarApp.createCalendar(CALENDAR_NAME, { timeZone: SHOP_TZ, color: CalendarApp.Color.BROWN });
    props.setProperty('CALENDAR_ID', cal.getId());
  }
  return cal;
}

/** สร้างหรืออัปเดตนัดของคิวนี้ คืนค่า eventId (หรือ '' ถ้าคิวถูกยกเลิก) */
function upsertEvent_(b) {
  const cal = shopCalendar_();
  let ev = b.eventId ? cal.getEventById(b.eventId) : null;
  if (b.status === 'ยกเลิก') { if (ev) ev.deleteEvent(); return ''; }

  const slot = slotTimes_(b.date, b.time);
  const title = (STATUS_PREFIX[b.status] || '') + 'คุณ' + b.name + ' · ' + shortService_(b.service) + ' · ' + stylistName_(b.stylist);
  const desc = ['เบอร์โทร: ' + b.phone, 'บริการ: ' + b.service, 'ช่าง: ' + b.stylist,
                'รอบเวลา: ' + b.time, 'สถานะ: ' + b.status, '', 'จองผ่านเว็บ · รหัส ' + b.id].join('\n');
  if (ev) {
    ev.setTitle(title); ev.setTime(slot.start, slot.end); ev.setDescription(desc);
  } else {
    ev = cal.createEvent(title, slot.start, slot.end, { description: desc });
  }
  ev.setColor(stylistColor_(b.stylist));
  return ev.getId();
}

function syncBookingEvent_(id) {
  const b = findRow_('Bookings', id);
  if (!b) return;
  const eventId = calendarSafe_(() => upsertEvent_(b));
  if (eventId !== null && eventId !== b.eventId) updateById_('Bookings', id, { eventId: eventId });
}

/** "14:00 - 16:00 น." -> เวลาเริ่ม/จบตามเวลาไทย ถ้าอ่านไม่ออกใช้ 10:00-12:00 */
function slotTimes_(date, time) {
  const m = String(time || '').match(/(\d{1,2})[:.](\d{2})\D+(\d{1,2})[:.](\d{2})/);
  const s = m ? [m[1], m[2]] : ['10', '00'], e = m ? [m[3], m[4]] : ['12', '00'];
  const at = (hh, mm) => Utilities.parseDate(date + ' ' + ('0' + hh).slice(-2) + ':' + mm, SHOP_TZ, 'yyyy-MM-dd HH:mm');
  return { start: at(s[0], s[1]), end: at(e[0], e[1]) };
}

// "ดัดผม (Perm)" -> "ดัดผม" ให้ชื่อนัดสั้น อ่านง่ายในมือถือ
function shortService_(s) { return String(s || '').replace(/\s*\([^)]*\)\s*$/, '') || 'นัด'; }

// ค่าในชีตเป็น "รุ่ง (Senior Stylist)" หรือ "ไม่ระบุ (ช่างท่านใดก็ได้)"
function stylistName_(label) {
  const s = matchStylist_(label);
  return s ? s.name : 'ไม่ระบุช่าง';
}

function matchStylist_(label) {
  const l = String(label || '');
  const list = rows_('Stylists').map(cleanStylist_).sort((a, b) => a.order - b.order);
  const s = list.find(x => l === x.name || l.indexOf(x.name + ' (') === 0);
  if (s) s.index = list.indexOf(s);
  return s || null;
}

function stylistColor_(label) {
  const s = matchStylist_(label);
  return s ? STYLIST_COLORS[s.index % STYLIST_COLORS.length] : NO_STYLIST_COLOR;
}

/** ปฏิทินพังต้องไม่ทำให้การจองพัง: คืน null เมื่อผิดพลาด */
function calendarSafe_(fn) {
  try { return fn(); } catch (err) { console.error('Calendar: ' + (err && err.message || err)); return null; }
}

/* ---------------- ตัวช่วยจัดการชีต ---------------- */

function sheet_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    const head = SHEETS[name];
    sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold').setBackground('#F3E9D2');
    sh.setFrozenRows(1);
    head.forEach((h, i) => {
      if (NUMERIC.indexOf(h) < 0 && h !== 'active') sh.getRange(2, i + 1, sh.getMaxRows() - 1, 1).setNumberFormat('@');
    });
  } else if (!sheet_.checked[name]) {
    // ชีตเก่าที่สร้างก่อนมีคอลัมน์ใหม่ (เช่น eventId) ให้เติมหัวคอลัมน์ที่ขาดต่อท้าย
    const head = SHEETS[name];
    const have = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0].filter(String);
    if (have.length < head.length) {
      sh.getRange(1, have.length + 1, 1, head.length - have.length).setValues([head.slice(have.length)])
        .setFontWeight('bold').setBackground('#F3E9D2');
      head.slice(have.length).forEach((h, k) => {
        if (NUMERIC.indexOf(h) < 0) sh.getRange(2, have.length + k + 1, sh.getMaxRows() - 1, 1).setNumberFormat('@');
      });
    }
  }
  sheet_.checked[name] = true;
  return sh;
}
sheet_.checked = {};

function rows_(name) {
  const sh = sheet_(name);
  const values = sh.getDataRange().getValues();
  const head = values.shift() || [];
  const tz = Session.getScriptTimeZone();
  return values.map((r, i) => {
    const o = { _row: i + 2 };
    head.forEach((h, j) => {
      let v = r[j];
      if (v instanceof Date) v = Utilities.formatDate(v, tz, 'yyyy-MM-dd');
      if (NUMERIC.indexOf(h) >= 0) v = Number(v) || 0;
      o[h] = v;
    });
    return o;
  }).filter(o => o.id !== '');
}

function strip_(o) { const c = Object.assign({}, o); delete c._row; return c; }

function append_(name, obj) {
  sheet_(name).appendRow(SHEETS[name].map(h => (obj[h] === undefined ? '' : obj[h])));
}

function findRow_(name, id) { return rows_(name).find(r => r.id === id); }

function updateById_(name, id, patch) {
  const r = findRow_(name, id);
  if (!r) throw new Error('ไม่พบรายการ');
  const head = SHEETS[name];
  const merged = Object.assign({}, r, patch);
  sheet_(name).getRange(r._row, 1, 1, head.length).setValues([head.map(h => (merged[h] === undefined ? '' : merged[h]))]);
  return true;
}

function deleteById_(name, id) {
  const r = findRow_(name, id);
  if (r) sheet_(name).deleteRow(r._row);
  return true;
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function uid_(prefix) {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
