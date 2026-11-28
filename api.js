/* =========================================================
   HS Perm Center - ตั้งค่า + ตัวเชื่อมฐานข้อมูล
   แก้ไขได้ที่ส่วน "ตั้งค่า" ด้านล่างเท่านั้น
   ========================================================= */
window.HS = (function () {

    /* ---------- ตั้งค่า ---------- */

    // วาง URL ของ Google Apps Script Web App ที่นี่ (ดูคู่มือ README.md)
    // ถ้าเว้นว่างไว้ ระบบจะทำงานใน "โหมดทดลอง" (เก็บข้อมูลในเครื่องนี้เท่านั้น)
    const API_URL = 'https://script.google.com/macros/s/AKfycbxD10d1ws92zawNALDJPvy_ISf0E5Cpbb61EZv7BxnxzXc7F689Y236UBHzW5HjuS1-1Q/exec';

    const LINE_OA_ID = '@438igyey';

    // รายการบริการ (ใช้ทั้งหน้าจองและหน้าหลังร้าน)
    const SERVICES = [
        'ตัดผม (Haircut)',
        'สระไดร์ (Wash & Blow-dry)',
        'ทำสีผม (Hair Color)',
        'ดัดผม (Perm)',
        'ยืดผม (Rebonding/Straightening)',
        'ทรีทเม้นท์บำรุงผม (Hair Treatment)'
    ];

    /* ---------- ส่วนด้านล่างไม่ต้องแก้ ---------- */

    const DEMO_PIN = '1234';
    const LS_KEY = 'hs_demo_db_v1';

    function uid(prefix) {
        return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    }

    function share(price, commission) {
        const p = Number(price) || 0;
        const stylistShare = Math.round(p * (Number(commission) || 0) / 100);
        return { stylistShare, shopShare: p - stylistShare };
    }

    // ----- โหมดทดลอง: เก็บข้อมูลใน localStorage -----
    function loadDb() {
        let db = null;
        try { db = JSON.parse(localStorage.getItem(LS_KEY)); } catch (e) { /* ignore */ }
        if (!db) {
            db = {
                Stylists: [
                    { id: 'S1', name: 'ช่าง A', title: 'Senior Stylist', commission: 50, active: true, order: 1 },
                    { id: 'S2', name: 'ช่าง B', title: 'Stylist', commission: 40, active: true, order: 2 },
                    { id: 'S3', name: 'ช่าง C', title: 'Stylist', commission: 40, active: true, order: 3 },
                    { id: 'S4', name: 'ช่าง D', title: 'Stylist', commission: 40, active: true, order: 4 }
                ],
                Bookings: [], Jobs: [], Expenses: []
            };
            saveDb(db);
        }
        return db;
    }
    function saveDb(db) {
        try { localStorage.setItem(LS_KEY, JSON.stringify(db)); } catch (e) { /* ignore */ }
    }

    function local(action, p) {
        const db = loadDb();
        const now = new Date().toISOString();
        const needPin = !['stylists', 'booking'].includes(action);
        if (needPin && p.pin !== DEMO_PIN) throw new Error('PIN ไม่ถูกต้อง');

        switch (action) {
            case 'stylists':
                return db.Stylists.filter(s => s.active).sort((a, b) => a.order - b.order)
                    .map(s => ({ id: s.id, name: s.name, title: s.title }));
            case 'booking': {
                const b = Object.assign({}, p.booking, { id: uid('B'), createdAt: now, status: 'รอยืนยัน' });
                db.Bookings.push(b); saveDb(db); return b;
            }
            case 'login': return true;
            case 'allStylists': return db.Stylists.slice().sort((a, b) => a.order - b.order);
            case 'saveStylist': {
                const s = p.stylist;
                const i = db.Stylists.findIndex(x => x.id === s.id);
                if (i >= 0) Object.assign(db.Stylists[i], s);
                else db.Stylists.push(Object.assign({ id: uid('S'), active: true,
                    order: db.Stylists.reduce((m, x) => Math.max(m, x.order), 0) + 1 }, s));
                saveDb(db); return true;
            }
            case 'bookings':
                return db.Bookings.filter(b => b.date >= p.from && b.date <= p.to);
            case 'setBookingStatus': {
                const b = db.Bookings.find(x => x.id === p.id);
                if (b) b.status = p.status;
                saveDb(db); return true;
            }
            case 'month':
                return {
                    jobs: db.Jobs.filter(j => String(j.date).startsWith(p.month)),
                    expenses: db.Expenses.filter(x => String(x.date).startsWith(p.month))
                };
            case 'addJob': {
                const st = db.Stylists.find(s => s.id === p.job.stylistId);
                if (!st) throw new Error('ไม่พบช่าง');
                const commission = p.job.commission !== undefined && p.job.commission !== ''
                    ? Number(p.job.commission) : Number(st.commission);
                const j = Object.assign({}, p.job, { id: uid('J'), stylistName: st.name, price: Number(p.job.price),
                    commission, createdAt: now }, share(p.job.price, commission));
                db.Jobs.push(j);
                const b = p.job.bookingId && db.Bookings.find(x => x.id === p.job.bookingId);
                if (b) b.status = 'เสร็จแล้ว';
                saveDb(db); return j;
            }
            case 'updateJob': {
                const j = db.Jobs.find(x => x.id === p.id);
                const st = db.Stylists.find(s => s.id === p.job.stylistId);
                if (!j || !st) throw new Error('ไม่พบรายการ');
                Object.assign(j, p.job, { stylistName: st.name, price: Number(p.job.price),
                    commission: Number(p.job.commission) }, share(p.job.price, p.job.commission));
                saveDb(db); return true;
            }
            case 'updateExpense': {
                const x = db.Expenses.find(e => e.id === p.id);
                if (!x) throw new Error('ไม่พบรายการ');
                Object.assign(x, p.expense, { amount: Number(p.expense.amount) });
                saveDb(db); return true;
            }
            case 'deleteJob':
                db.Jobs = db.Jobs.filter(j => j.id !== p.id); saveDb(db); return true;
            case 'addExpense': {
                const x = Object.assign({}, p.expense, { id: uid('E'), amount: Number(p.expense.amount), createdAt: now });
                db.Expenses.push(x); saveDb(db); return x;
            }
            case 'deleteExpense':
                db.Expenses = db.Expenses.filter(x => x.id !== p.id); saveDb(db); return true;
        }
        throw new Error('ไม่รู้จักคำสั่ง ' + action);
    }

    // ----- เรียกใช้งาน -----
    async function call(action, payload) {
        payload = payload || {};
        if (!API_URL) return local(action, payload);
        // ไม่ใส่ Content-Type เพื่อให้เป็น text/plain (Apps Script รับได้โดยไม่ติด CORS)
        const res = await fetch(API_URL, { method: 'POST', body: JSON.stringify(Object.assign({ action }, payload)) });
        const json = await res.json();
        if (json.error) throw new Error(json.error);
        return json.data;
    }

    async function publicStylists() {
        if (!API_URL) return local('stylists', {});
        const res = await fetch(API_URL + '?action=stylists');
        const json = await res.json();
        if (json.error) throw new Error(json.error);
        return json.data;
    }

    // ส่งการจองไปบันทึกในระบบหลังร้าน (รอผล เพื่อยืนยันกับลูกค้าว่าจองสำเร็จ)
    async function book(booking) {
        if (!API_URL) return local('booking', { booking });
        const res = await fetch(API_URL, { method: 'POST', body: JSON.stringify({ action: 'booking', booking }) });
        const json = await res.json();
        if (json.error) throw new Error(json.error);
        return json.data;
    }

    return { API_URL, LINE_OA_ID, SERVICES, isDemo: !API_URL, call, publicStylists, book, share };
})();
