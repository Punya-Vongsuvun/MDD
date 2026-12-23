/* กราฟเส้นด้วย Chart.js + แถบสีพื้นหลังตามเกณฑ์จาก questions.json */
(function (global) {
  'use strict';
  var C = global.Core;
  var BAND_COLORS = {
    none_or_minimal: 'rgba(63, 207, 142, .13)', none: 'rgba(63, 207, 142, .13)',
    mild: 'rgba(255, 214, 90, .20)', moderate: 'rgba(255, 159, 58, .18)', severe: 'rgba(255, 99, 99, .16)'
  };
  var LINE = { daily: '#3fb8a0', '9q': '#8b6fe0', '8q': '#ff7f6e' };

  var bandPlugin = {
    id: 'bands',
    beforeDatasetsDraw: function (chart, args, opts) {
      if (!opts || !opts.bands) return;
      var a = chart.chartArea, y = chart.scales.y, ctx = chart.ctx;
      ctx.save();
      opts.bands.forEach(function (b) {
        // ครอบช่วงคะแนนเต็มหน่วย: min-0.5 ถึง max+0.5 (ตัดตามแกน)
        var top = y.getPixelForValue(Math.min(b.max + 0.5, y.max));
        var bot = y.getPixelForValue(Math.max(b.min - 0.5, y.min));
        ctx.fillStyle = BAND_COLORS[b.level] || 'transparent';
        ctx.fillRect(a.left, Math.max(a.top, top), a.right - a.left, Math.min(a.bottom, bot) - Math.max(a.top, top));
      });
      ctx.restore();
    }
  };

  function thaiShort(k) {
    return C.parseKey(k).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
  }

  // ช่วงยาวกว่านี้: เส้น = ค่าเฉลี่ย 7 วัน, จุดจาง = ค่าจริงรายวัน
  var LONG_DAYS = 14;
  function isLong(range) { return C.diffDays(range[0], range[1]) + 1 > LONG_DAYS; }
  function rgba(hex, a) { return 'rgba(' + [1, 3, 5].map(function (i) { return parseInt(hex.substr(i, 2), 16); }).join(',') + ',' + a + ')'; }

  // ตัวเลขกำกับจุด (ใช้กับ 9Q/8Q ที่มีไม่กี่จุด)
  var valuePlugin = {
    id: 'values',
    afterDatasetsDraw: function (chart, args, opts) {
      if (!opts || !opts.on) return;
      var ctx = chart.ctx, ds = chart.data.datasets[0].data;
      ctx.save(); ctx.font = 'bold 12px ' + global.Chart.defaults.font.family; ctx.fillStyle = '#111114'; ctx.textAlign = 'center';
      chart.getDatasetMeta(0).data.forEach(function (p, i) {
        var below = p.y - chart.chartArea.top < 18;
        ctx.fillText(ds[i].y, Math.min(Math.max(p.x, chart.chartArea.left + 8), chart.chartArea.right - 4), below ? p.y + 18 : p.y - 9);
      });
      ctx.restore();
    }
  };

  // กราฟเส้นเดียว: points [{date, v}], o: {color, y: [min,max], step, unit, bands, sparse, animation, fixed}
  function draw(canvas, points, range, o) {
    var base = range[0], top = o.y[1], avg = !o.sparse && isLong(range);
    points.forEach(function (p) { if (p.v > top) top = Math.ceil(p.v); });
    var conv = function (pts, maxGap) { // ห่างกันเกิน maxGap วัน เส้นขาด ไม่ลากเชื่อม
      var out = [];
      pts.forEach(function (p) {
        var x = C.diffDays(base, p.date), last = out[out.length - 1];
        if (last && maxGap && x - last.x > maxGap) out.push({ x: last.x + 1, y: null, date: null });
        out.push({ x: x, y: p.v, date: p.date });
      });
      return out;
    };
    var ds = [];
    if (avg) {
      ds.push({ label: 'เฉลี่ย 7 วัน', data: conv(C.avg7(points), 7), borderColor: o.color, backgroundColor: o.color, borderWidth: points.length > 120 ? 2 : 3, pointRadius: points.length === 1 ? 4 : 0, pointHoverRadius: 5, cubicInterpolationMode: 'monotone' });
      ds.push({ label: o.unit === 'คะแนน' ? 'คะแนนวันนั้น' : 'วันนั้น', data: conv(points, 0), showLine: false, borderWidth: 0, backgroundColor: rgba(o.color, 0.32), pointRadius: points.length > 100 ? 2 : 3, pointHoverRadius: 5 });
    } else {
      ds.push({ label: '', data: conv(points, o.sparse ? 0 : 1), borderColor: o.color, backgroundColor: o.color, borderWidth: 2.5, pointRadius: 4, pointHoverRadius: 6 });
    }
    ds.forEach(function (d) { d.clip = 8; d.spanGaps = false; }); // จุดที่ขอบไม่ถูกตัดครึ่ง
    return new global.Chart(canvas, {
      type: 'line',
      data: { datasets: ds },
      options: {
        animation: o.animation === false ? false : { duration: 400 },
        responsive: !o.fixed, maintainAspectRatio: false, parsing: false,
        devicePixelRatio: o.fixed || undefined,
        layout: { padding: { top: 8, right: 10 } },
        scales: {
          x: { type: 'linear', min: 0, max: Math.max(1, C.diffDays(range[0], range[1])),
               afterBuildTicks: function (ax) { // 5 จุดห่างเท่ากัน ป้ายวันที่ไม่ชนกัน
                 var v = [0, 1, 2, 3, 4].map(function (i) { return Math.round(ax.max * i / 4); });
                 ax.ticks = v.filter(function (x, i) { return v.indexOf(x) === i; }).map(function (x) { return { value: x }; });
               },
               ticks: { autoSkip: false, maxRotation: 0, callback: function (v) { return thaiShort(C.addDays(base, Math.round(v))); }, font: { size: 11 } },
               grid: { display: false } },
          y: { min: o.y[0], max: top, ticks: { stepSize: o.step || (top - o.y[0] <= 4 ? 1 : 2), font: { size: 11 } }, grid: { color: 'rgba(0,0,0,.05)' } }
        },
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: {
            title: function (it) { return it.length && it[0].raw.date ? thaiShort(it[0].raw.date) : ''; },
            label: function (it) { return (it.dataset.label ? it.dataset.label + ' ' : '') + Math.round(it.raw.y * 10) / 10 + ' ' + o.unit; }
          } },
          bands: { bands: o.bands || null },
          values: { on: !!o.sparse && points.length <= 12 }
        }
      },
      plugins: [bandPlugin, valuePlugin]
    });
  }

  // type: 'daily' | '9q' | '8q', points: [{date, total}], range: [fromKey, toKey]
  function line(canvas, Q, type, points, range, opts) {
    opts = opts || {};
    var ins = Q.instruments[type];
    return draw(canvas, points.map(function (p) { return { date: p.date, v: p.total }; }), range, {
      color: LINE[type], y: ins.totalScoreRange, step: type === '8q' ? 10 : (type === '9q' ? 5 : 9), unit: 'คะแนน',
      bands: ins.interpretation || null, sparse: type !== 'daily', animation: opts.animation, fixed: opts.fixed
    });
  }
  // บันทึกเพิ่มเติม 1 ข้อต่อ 1 กราฟ (ไม่มีแถบเกณฑ์ เพราะต้นฉบับไม่มีเกณฑ์แปลผล)
  var ITEM = { S07: '#4a8fe0', M03: '#3fb8a0', M05: '#8b6fe0', M06: '#ff7f6e', F03: '#d99a1c' };
  function item(canvas, id, points, range, yr, unit, opts) {
    opts = opts || {};
    return draw(canvas, points, range, { color: ITEM[id] || '#3fb8a0', y: yr, unit: unit, animation: opts.animation, fixed: opts.fixed });
  }

  global.Charts = { line: line, item: item, isLong: isLong, thaiShort: thaiShort, BAND_COLORS: BAND_COLORS };
})(window);
