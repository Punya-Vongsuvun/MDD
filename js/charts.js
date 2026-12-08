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

  // type: 'daily' | '9q' | '8q', points: [{date, total}], range: [fromKey, toKey]
  function line(canvas, Q, type, points, range, opts) {
    opts = opts || {};
    var ins = Q.instruments[type];
    var base = range[0];
    var data = points.map(function (p) { return { x: C.diffDays(base, p.date), y: p.total, date: p.date }; });
    if (type === 'daily') { // วันที่ไม่ได้ตอบ = ไม่มีค่า เส้นจึงขาดตรงนั้น ไม่ลากเชื่อมข้ามวัน
      var filled = [];
      data.forEach(function (d, i) {
        if (i && d.x - data[i - 1].x > 1) filled.push({ x: data[i - 1].x + 1, y: null, date: null });
        filled.push(d);
      });
      data = filled;
    }
    var yr = ins.totalScoreRange;
    var bands = ins.interpretation || null;
    var chart = new global.Chart(canvas, {
      type: 'line',
      data: { datasets: [{
        data: data, borderColor: LINE[type], backgroundColor: LINE[type],
        borderWidth: 2.5, pointRadius: data.length > 60 ? 2 : 4, pointHoverRadius: 6, cubicInterpolationMode: 'monotone',
        spanGaps: type === 'daily' ? false : true
      }] },
      options: {
        animation: opts.animation === false ? false : { duration: 400 },
        responsive: true, maintainAspectRatio: false,
        parsing: false,
        layout: { padding: { top: 6, right: 6 } },
        scales: {
          x: { type: 'linear', min: 0, max: Math.max(1, C.diffDays(range[0], range[1])),
               ticks: { maxTicksLimit: 6, callback: function (v) { return thaiShort(C.addDays(base, Math.round(v))); }, font: { size: 11 } },
               grid: { display: false } },
          y: { min: yr[0], max: yr[1], ticks: { stepSize: type === '8q' ? 10 : (type === '9q' ? 5 : 9), font: { size: 11 } },
               grid: { color: 'rgba(0,0,0,.05)' } }
        },
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: {
            title: function (it) { return it[0].raw.date ? thaiShort(it[0].raw.date) : ''; },
            label: function (it) { return 'คะแนน ' + it.raw.y; }
          } },
          bands: { bands: bands }
        }
      },
      plugins: [bandPlugin]
    });
    return chart;
  }

  // กราฟบันทึกเพิ่มเติม: หลายเส้นในกราฟเดียว (ไม่มีแถบเกณฑ์ เพราะต้นฉบับไม่มีเกณฑ์แปลผล)
  // series: [{label, points: [{date, v}]}], yr: [min, max], unit: ข้อความหน่วยใน tooltip
  var MULTI = ['#3fb8a0', '#8b6fe0', '#ff7f6e', '#e0a91f'];
  function multi(canvas, series, range, yr, unit, opts) {
    opts = opts || {};
    var base = range[0], top = yr[1];
    var datasets = series.map(function (s, k) {
      var data = [];
      s.points.forEach(function (p, i) {
        var x = C.diffDays(base, p.date);
        if (i && x - data[data.length - 1].x > 1) data.push({ x: data[data.length - 1].x + 1, y: null, date: null }); // วันที่ไม่มีข้อมูล เส้นขาด
        data.push({ x: x, y: p.v, date: p.date });
        if (p.v > top) top = Math.ceil(p.v);
      });
      return { label: s.label, data: data, borderColor: MULTI[k % MULTI.length], backgroundColor: MULTI[k % MULTI.length],
               borderWidth: 2.5, pointRadius: data.length > 60 ? 2 : 4, pointHoverRadius: 6, spanGaps: false };
    });
    return new global.Chart(canvas, {
      type: 'line',
      data: { datasets: datasets },
      options: {
        animation: opts.animation === false ? false : { duration: 400 },
        responsive: true, maintainAspectRatio: false, parsing: false,
        layout: { padding: { top: 6, right: 6 } },
        scales: {
          x: { type: 'linear', min: 0, max: Math.max(1, C.diffDays(range[0], range[1])),
               ticks: { maxTicksLimit: 6, callback: function (v) { return thaiShort(C.addDays(base, Math.round(v))); }, font: { size: 11 } },
               grid: { display: false } },
          y: { min: yr[0], max: top, ticks: { stepSize: top - yr[0] <= 4 ? 1 : 2, font: { size: 11 } }, grid: { color: 'rgba(0,0,0,.05)' } }
        },
        plugins: {
          legend: { display: series.length > 1, position: 'bottom', labels: { boxWidth: 12, font: { size: 12 } } },
          tooltip: { callbacks: {
            title: function (it) { return it[0].raw.date ? thaiShort(it[0].raw.date) : ''; },
            label: function (it) { return it.dataset.label + ' ' + it.raw.y + ' ' + unit; }
          } }
        }
      }
    });
  }

  // ก่อนพิมพ์: แปลง canvas เป็นรูป เพื่อให้ PDF ออกมาคมและครบ
  function freezeForPrint(root) {
    root.querySelectorAll('canvas').forEach(function (cv) {
      if (cv.nextSibling && cv.nextSibling.classList && cv.nextSibling.classList.contains('print-img')) return;
      var img = new Image();
      img.className = 'print-img';
      img.src = cv.toDataURL('image/png');
      img.alt = '';
      cv.parentNode.insertBefore(img, cv.nextSibling);
    });
  }

  global.Charts = { line: line, multi: multi, thaiShort: thaiShort, freezeForPrint: freezeForPrint, BAND_COLORS: BAND_COLORS };
})(window);
