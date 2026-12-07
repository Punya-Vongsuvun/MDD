/* เก็บข้อมูลในเครื่องเท่านั้น (IndexedDB) — ไม่มีการส่งข้อมูลออกนอกเครื่อง */
(function (global) {
  'use strict';
  var NAME = 'mdd', VERSION = 1;
  var STORES = {
    daily: { keyPath: 'date' },                              // แบบรายวัน: 1 รายการต่อวันที่บันทึก
    assessments: { keyPath: 'id', autoIncrement: true },     // 9Q / 8Q
    reports: { keyPath: 'month' },                           // รายงานรายเดือน
    meta: { keyPath: 'key' }                                 // ค่าทั่วไป (onboarded, startDate ...)
  };
  var dbp = null;

  function open() {
    if (dbp) return dbp;
    dbp = new Promise(function (res, rej) {
      var r = indexedDB.open(NAME, VERSION);
      r.onupgradeneeded = function () {
        var db = r.result;
        Object.keys(STORES).forEach(function (s) {
          if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, STORES[s]);
        });
      };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
    return dbp;
  }
  function req(r) { return new Promise(function (res, rej) { r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; }); }
  function tx(stores, mode, fn) {
    return open().then(function (db) {
      return new Promise(function (res, rej) {
        var t = db.transaction(stores, mode), out;
        t.oncomplete = function () { res(out); };
        t.onerror = function () { rej(t.error); };
        t.onabort = function () { rej(t.error); };
        out = fn(t);
        if (out && out.then) out.then(function (v) { out = v; });
      });
    });
  }

  var DB = {
    all: function (store) { return tx([store], 'readonly', function (t) { return req(t.objectStore(store).getAll()); }); },
    get: function (store, key) { return tx([store], 'readonly', function (t) { return req(t.objectStore(store).get(key)); }); },
    put: function (store, val) { return tx([store], 'readwrite', function (t) { return req(t.objectStore(store).put(val)); }); },
    getMeta: function (key, dflt) { return DB.get('meta', key).then(function (r) { return r ? r.value : dflt; }); },
    setMeta: function (key, value) { return DB.put('meta', { key: key, value: value }); },
    del: function (store, key) { return tx([store], 'readwrite', function (t) { return req(t.objectStore(store).delete(key)); }); },
    clear: function (store) { return tx([store], 'readwrite', function (t) { return req(t.objectStore(store).clear()); }); },

    exportAll: function () {
      var names = Object.keys(STORES), out = { format: 'mdd-backup', version: 2, exportedAt: new Date().toISOString() };
      return Promise.all(names.map(DB.all)).then(function (vals) {
        names.forEach(function (n, i) { out[n] = vals[i]; });
        return out;
      });
    },
    // นำเข้า: แทนที่ข้อมูลทั้งหมดด้วยไฟล์สำรอง (ตรวจรูปแบบก่อนเรียก)
    replaceAll: function (data) {
      var names = Object.keys(STORES);
      return tx(names, 'readwrite', function (t) {
        names.forEach(function (n) {
          var s = t.objectStore(n);
          s.clear();
          (data[n] || []).forEach(function (v) { s.put(v); });
        });
      });
    },
    clearAll: function () {
      var names = Object.keys(STORES);
      return tx(names, 'readwrite', function (t) { names.forEach(function (n) { t.objectStore(n).clear(); }); });
    }
  };
  global.DB = DB;
})(window);
