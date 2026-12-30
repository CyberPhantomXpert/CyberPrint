/**
 * CyberPrint Pay — Customer Smart Tools UI Controller
 * Renders & manages:
 *   1. Document Scanner (Auto-Crop, Perspective Editor, Scan Filters, Multi-Page PDF)
 *   2. ID Card Joiner (Aadhaar / Voter / PAN / DL, Dual & Single Side, A4 / PVC Fold)
 *   3. Govt Exam & Custom KB Document Resizer (SSC, UPSC, RRB, Police, NTA, PDF <100/200KB)
 */
(function (global) {
  'use strict';

  var E = global.CyberDocEngine;
  if (!E) return;

  var $ = function (id) { return document.getElementById(id); };
  var activeSubTool = 'hub'; // 'hub' | 'scanner' | 'id-joiner' | 'resizer'

  function esc(s) {
    return String(s || '').replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function formatKb(bytes) {
    if (!bytes) return '0 KB';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function dateStamp() {
    var d = new Date();
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes());
  }

  function triggerBlobDownload(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.style.display = 'none';
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 1000);
  }

  function releaseCanvas(c) {
    if (E && typeof E.releaseCanvas === 'function') {
      E.releaseCanvas(c);
    } else if (c && typeof c === 'object') {
      try { c.width = 0; c.height = 0; } catch (_) {}
    }
  }

  function destroyPdfDoc(doc) {
    if (doc && typeof doc.destroy === 'function') {
      try {
        var p = doc.destroy();
        if (p && typeof p.catch === 'function') p.catch(function () {});
      } catch (_) {}
    }
  }

  function toPdfBlob(bytesOrBlob) {
    if (!bytesOrBlob) return null;
    if (typeof Blob === 'function' && bytesOrBlob instanceof Blob) return bytesOrBlob;
    return new Blob([bytesOrBlob], { type: 'application/pdf' });
  }

  function setNoticeText(id, msg) {
    var el = $(id);
    if (!el) return;
    if (!msg) { el.style.display = 'none'; el.textContent = ''; }
    else { el.style.display = 'block'; el.textContent = msg; }
  }

  function iconSvg(name, cls) {
    if (global.CyberIcons && typeof global.CyberIcons.svg === 'function') {
      return global.CyberIcons.svg(name, cls || 'w-4 h-4');
    }
    return '';
  }

  function btnIconSpan(name, cls, fallback) {
    var svg = iconSvg(name, cls || 'w-4 h-4');
    if (svg) return '<span class="inline-flex items-center justify-center shrink-0">' + svg + '</span>';
    return fallback ? '<span class="inline-flex items-center justify-center shrink-0">' + esc(fallback) + '</span>' : '';
  }

  var SCAN_MODE_OPTIONS = [
    { key: 'magic_color', iconKey: 'sparkles', iconCls: 'bg-indigo-50 text-indigo-600 border-indigo-100', title: 'साफ़ कलर', desc: 'परछाई हटें, साफ़ रंग' },
    { key: 'bw_xerox', iconKey: 'bwXerox', iconCls: 'bg-slate-100 text-slate-700 border-slate-200', title: 'B&W कॉपी', desc: 'ज़ेरॉक्स जैसा साफ़' },
    { key: 'bw_text', iconKey: 'bwText', iconCls: 'bg-blue-50 text-blue-700 border-blue-100', title: 'डार्क टेक्स्ट', desc: 'सफ़ेद पेज, गहरे अक्षर' },
    { key: 'color', iconKey: 'colorPalette', iconCls: 'bg-amber-50 text-amber-600 border-amber-100', title: 'असली कलर', desc: 'बिना बदलाव असली Photo' }
  ];

  // ---------------------------------------------------------------------------
  // Shared Interactive 4-Corner Perspective Crop Modal
  // ---------------------------------------------------------------------------
  var CROP_PAD = 20;

  var cropModalState = {
    open: false,
    baseCanvas: null,
    rotatedCanvas: null,
    corners: E.cloneCorners(E.FULL_FRAME_CORNERS),
    rotation: 0,
    enhanceMode: 'magic_color',
    aspectHint: 'auto',
    autoDetected: false,
    confidence: 0,
    scanPreview: false,
    drag: null,
    rafId: 0,
    onSave: null,
    title: 'बॉर्डर ठीक करें'
  };
  var cropModalWired = false;
  var liveScannerWired = false;
  var uiInitialized = false;
  var mountedRoot = null;
  var mountedSubTools = {};

  function scheduleCropModalRender() {
    if (cropModalState.rafId) return;
    var raf = global.requestAnimationFrame || function (fn) { return setTimeout(fn, 16); };
    cropModalState.rafId = raf(function () {
      cropModalState.rafId = 0;
      renderCropModalCanvas();
    });
  }

  function rebuildCropRotatedCanvas() {
    if (!cropModalState.baseCanvas) { cropModalState.rotatedCanvas = null; return; }
    cropModalState.rotatedCanvas = E.rotateCanvasClockwise(cropModalState.baseCanvas, cropModalState.rotation);
  }

  function updateCropConfidenceBadge() {
    var badge = $('docCropConfBadge');
    if (!badge) return;
    if (!E.isFullFrame(cropModalState.corners) && cropModalState.autoDetected && cropModalState.confidence >= 0.55) {
      badge.className = 'inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shrink-0';
      badge.innerHTML = btnIconSpan('sparkles', 'w-3 h-3') + '<span>ऑटो सेट</span>';
    } else {
      badge.className = 'inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 border border-amber-500/40 shrink-0';
      badge.innerHTML = btnIconSpan('crop', 'w-3 h-3') + '<span>बॉर्डर ठीक करें</span>';
    }
  }

  function updateCropAspectButtons() {
    var grp = $('docCropAspectGroup');
    if (!grp) return;
    grp.querySelectorAll('[data-aspect]').forEach(function (btn) {
      var active = btn.dataset.aspect === (cropModalState.aspectHint || 'auto');
      btn.className = active
        ? 'px-2 py-1 rounded text-[11px] font-bold bg-indigo-600 text-white transition'
        : 'px-2 py-1 rounded text-[11px] font-bold text-slate-300 hover:text-white transition';
    });
  }

  function renderCropEnhancedPreview() {
    if (!cropModalState.baseCanvas) return;
    var cropped = E.applyCropAndRotate(cropModalState.baseCanvas, cropModalState.corners, cropModalState.rotation, {
      aspectHint: cropModalState.aspectHint || 'auto'
    });
    var previewCanvas = E.stepResizeCanvas(
      cropped,
      Math.min(cropped.width, 1100),
      Math.round(cropped.height * Math.min(1, 1100 / Math.max(1, cropped.width)))
    );
    var enhanced = E.enhanceDocument(previewCanvas, cropModalState.enhanceMode);
    $('docCropEnhancedImg').src = enhanced.toDataURL('image/jpeg', 0.92);
  }

  function renderCropModalCanvas() {
    var canvas = $('docCropCanvas');
    var imgEl = $('docCropEnhancedImg');
    var tagEl = $('docCropScanTag');
    if (!canvas) return;

    if (cropModalState.scanPreview) {
      canvas.style.display = 'none';
      if (imgEl) imgEl.style.display = 'block';
      if (tagEl) tagEl.style.display = 'inline-flex';
      return;
    }

    canvas.style.display = 'block';
    if (imgEl) imgEl.style.display = 'none';
    if (tagEl) tagEl.style.display = 'none';

    var src = cropModalState.rotatedCanvas || cropModalState.baseCanvas;
    if (!src) return;

    var PAD = CROP_PAD;
    var maxW = Math.min(540, Math.max(220, window.innerWidth - 52 - PAD * 2));
    var maxH = Math.min(430, Math.max(200, window.innerHeight - 270 - PAD * 2));
    var scale = Math.min(maxW / src.width, maxH / src.height, 1.5);
    var imgW = Math.max(100, Math.round(src.width * scale));
    var imgH = Math.max(100, Math.round(src.height * scale));
    var cw = imgW + PAD * 2;
    var ch = imgH + PAD * 2;
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }

    var ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, cw, ch);
    ctx.fillStyle = '#020617';
    ctx.fillRect(0, 0, cw, ch);
    ctx.drawImage(src, PAD, PAD, imgW, imgH);

    ctx.fillStyle = 'rgba(2, 6, 23, 0.58)';
    ctx.fillRect(PAD, PAD, imgW, imgH);

    var c = cropModalState.corners;
    var pts = [
      { k: 'tl', x: PAD + c.tl[0] * imgW, y: PAD + c.tl[1] * imgH },
      { k: 'tr', x: PAD + c.tr[0] * imgW, y: PAD + c.tr[1] * imgH },
      { k: 'br', x: PAD + c.br[0] * imgW, y: PAD + c.br[1] * imgH },
      { k: 'bl', x: PAD + c.bl[0] * imgW, y: PAD + c.bl[1] * imgH }
    ];

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    ctx.lineTo(pts[1].x, pts[1].y);
    ctx.lineTo(pts[2].x, pts[2].y);
    ctx.lineTo(pts[3].x, pts[3].y);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(src, PAD, PAD, imgW, imgH);

    ctx.strokeStyle = 'rgba(255,255,255,0.32)';
    ctx.lineWidth = 1;
    [1 / 3, 2 / 3].forEach(function (t) {
      ctx.beginPath();
      ctx.moveTo(pts[0].x + (pts[1].x - pts[0].x) * t, pts[0].y + (pts[1].y - pts[0].y) * t);
      ctx.lineTo(pts[3].x + (pts[2].x - pts[3].x) * t, pts[3].y + (pts[2].y - pts[3].y) * t);
      ctx.moveTo(pts[0].x + (pts[3].x - pts[0].x) * t, pts[0].y + (pts[3].y - pts[0].y) * t);
      ctx.lineTo(pts[1].x + (pts[2].x - pts[1].x) * t, pts[1].y + (pts[2].y - pts[1].y) * t);
      ctx.stroke();
    });
    ctx.restore();

    var accent = E.isFullFrame(c) ? '#6366f1' : '#10b981';
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    ctx.lineTo(pts[1].x, pts[1].y);
    ctx.lineTo(pts[2].x, pts[2].y);
    ctx.lineTo(pts[3].x, pts[3].y);
    ctx.closePath();
    ctx.stroke();

    // Edge midpoint handles
    [[pts[0], pts[1]], [pts[1], pts[2]], [pts[2], pts[3]], [pts[3], pts[0]]].forEach(function (pair) {
      var mx = (pair[0].x + pair[1].x) * 0.5;
      var my = (pair[0].y + pair[1].y) * 0.5;
      var ang = Math.atan2(pair[1].y - pair[0].y, pair[1].x - pair[0].x);
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(ang);
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(-11, -4, 22, 8, 4);
      else ctx.rect(-11, -4, 22, 8);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    });

    // Corner handles (fit comfortably inside padded border)
    pts.forEach(function (pt) {
      var active = cropModalState.drag && cropModalState.drag.type === 'corner' && cropModalState.drag.key === pt.k;
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = accent;
      ctx.lineWidth = active ? 3.5 : 2.5;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, active ? 12 : 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    });

    // Corner Magnifier Zoom Loupe while dragging corner
    if (cropModalState.drag && cropModalState.drag.type === 'corner') {
      var np = c[cropModalState.drag.key];
      var sx = np[0] * src.width, sy = np[1] * src.height;
      var r = 42;
      var lx = np[0] < 0.5 ? cw - r - 12 : r + 12;
      var ly = r + 12;

      ctx.save();
      ctx.beginPath();
      ctx.arc(lx, ly, r, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(lx - r, ly - r, r * 2, r * 2);
      var zr = Math.max(24, Math.min(src.width, src.height) * 0.09);
      ctx.drawImage(src, sx - zr, sy - zr, zr * 2, zr * 2, lx - r, ly - r, r * 2, r * 2);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(lx - 12, ly); ctx.lineTo(lx + 12, ly);
      ctx.moveTo(lx, ly - 12); ctx.lineTo(lx, ly + 12);
      ctx.stroke();
      ctx.restore();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(lx, ly, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  function openCropModal(opts) {
    cropModalState.open = true;
    cropModalState.baseCanvas = opts.baseCanvas;
    cropModalState.corners = E.cloneCorners(opts.corners || E.FULL_FRAME_CORNERS);
    cropModalState.rotation = opts.rotation || 0;
    cropModalState.enhanceMode = opts.enhanceMode || 'magic_color';
    cropModalState.aspectHint = opts.aspectHint || 'auto';
    cropModalState.autoDetected = !!opts.autoDetected;
    cropModalState.confidence = typeof opts.confidence === 'number' ? opts.confidence : 0;
    cropModalState.scanPreview = false;
    cropModalState.drag = null;
    cropModalState.onSave = opts.onSave;
    cropModalState.title = opts.title || 'बॉर्डर ठीक करें';

    var modal = $('docCropModal');
    if (!modal) return;
    initCropModalEvents();
    $('docCropTitle').textContent = cropModalState.title;
    hydrateCropModalControls();
    updateCropConfidenceBadge();
    updateCropAspectButtons();
    updateCropScanToggleBtn();
    rebuildCropRotatedCanvas();
    modal.style.display = 'flex';
    renderCropModalCanvas();
  }

  function closeCropModal() {
    if (cropModalState.rafId) {
      var caf = global.cancelAnimationFrame || clearTimeout;
      caf(cropModalState.rafId);
      cropModalState.rafId = 0;
    }
    var modal = $('docCropModal');
    if (modal) modal.style.display = 'none';
    cropModalState.open = false;
    cropModalState.drag = null;
  }

  function hydrateCropModalControls() {
    var autoBtn = $('docCropAutoBtn');
    if (autoBtn) {
      autoBtn.className = 'px-2.5 py-1.5 bg-emerald-600/90 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold transition inline-flex items-center gap-1';
      autoBtn.innerHTML = btnIconSpan('autoTarget', 'w-3.5 h-3.5') + '<span>ऑटो सेट</span>';
    }
    var rotLeftBtn = $('docCropRotLeftBtn');
    if (rotLeftBtn) {
      rotLeftBtn.className = 'px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-bold transition inline-flex items-center gap-1';
      rotLeftBtn.innerHTML = btnIconSpan('rotateLeft', 'w-3.5 h-3.5') + '<span>90°</span>';
    }
    var rotRightBtn = $('docCropRotRightBtn');
    if (rotRightBtn) {
      rotRightBtn.className = 'px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-bold transition inline-flex items-center gap-1';
      rotRightBtn.innerHTML = btnIconSpan('rotateRight', 'w-3.5 h-3.5') + '<span>90°</span>';
    }
    var fullBtn = $('docCropFullBtn');
    if (fullBtn) {
      fullBtn.className = 'px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-bold transition inline-flex items-center gap-1';
      fullBtn.innerHTML = btnIconSpan('frameFull', 'w-3.5 h-3.5') + '<span>पूरा फ़ोटो</span>';
    }
    var aspectGrp = $('docCropAspectGroup');
    if (aspectGrp) {
      var aspectLabels = { auto: 'ऑटो', a4: 'A4', id_card: 'ID Card', free: 'फ्री' };
      aspectGrp.querySelectorAll('[data-aspect]').forEach(function (btn) {
        var lbl = aspectLabels[btn.dataset.aspect];
        if (lbl) btn.textContent = lbl;
      });
    }
    var tagEl = $('docCropScanTag');
    if (tagEl) {
      tagEl.className = 'absolute top-3 left-3 bg-emerald-600/90 text-white text-[10px] font-bold px-2.5 py-1 rounded-full shadow inline-flex items-center gap-1';
      tagEl.innerHTML = btnIconSpan('sparkles', 'w-3 h-3') + '<span>साफ़ स्कैन व्यू</span>';
    }
    var applyBtn = $('docCropApplyBtn');
    if (applyBtn) {
      applyBtn.className = 'w-full py-3 px-4 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-sm rounded-xl shadow-lg transition tap-tactile flex items-center justify-center gap-1.5';
      applyBtn.innerHTML = btnIconSpan('checkCircle', 'w-4 h-4') + '<span>क्रॉप सेव करें</span>';
    }
  }

  function updateCropScanToggleBtn() {
    var btn = $('docCropScanPreviewBtn');
    if (!btn) return;
    if (cropModalState.scanPreview) {
      btn.className = 'px-2.5 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-lg text-xs font-bold transition inline-flex items-center gap-1';
      btn.innerHTML = btnIconSpan('crop', 'w-3.5 h-3.5') + '<span>बॉर्डर बदलें</span>';
    } else {
      btn.className = 'px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-bold transition inline-flex items-center gap-1';
      btn.innerHTML = btnIconSpan('sparkles', 'w-3.5 h-3.5') + '<span>स्कैन देखें</span>';
    }
  }

  function initCropModalEvents() {
    var canvas = $('docCropCanvas');
    if (!canvas || cropModalWired) return;
    cropModalWired = true;
    hydrateCropModalControls();
    updateCropScanToggleBtn();

    function canvasCoords(e) {
      var rect = canvas.getBoundingClientRect();
      return [
        (e.clientX - rect.left) * (canvas.width / Math.max(1, rect.width)),
        (e.clientY - rect.top) * (canvas.height / Math.max(1, rect.height))
      ];
    }

    function normPos(e) {
      var pt = canvasCoords(e);
      var imgW = Math.max(1, canvas.width - CROP_PAD * 2);
      var imgH = Math.max(1, canvas.height - CROP_PAD * 2);
      return [
        Math.max(0, Math.min(1, (pt[0] - CROP_PAD) / imgW)),
        Math.max(0, Math.min(1, (pt[1] - CROP_PAD) / imgH))
      ];
    }

    function inQuad(nx, ny, c) {
      var poly = [c.tl, c.tr, c.br, c.bl];
      var inside = false;
      for (var i = 0, j = 3; i < 4; j = i++) {
        var xi = poly[i][0], yi = poly[i][1];
        var xj = poly[j][0], yj = poly[j][1];
        if (((yi > ny) !== (yj > ny)) && (nx < (xj - xi) * (ny - yi) / ((yj - yi) || 1e-9) + xi)) {
          inside = !inside;
        }
      }
      return inside;
    }

    canvas.addEventListener('pointerdown', function (e) {
      if (!cropModalState.baseCanvas || cropModalState.scanPreview) return;
      var pt = canvasCoords(e);
      var px = pt[0], py = pt[1];
      var imgW = Math.max(1, canvas.width - CROP_PAD * 2);
      var imgH = Math.max(1, canvas.height - CROP_PAD * 2);
      var pos = normPos(e);
      var c = cropModalState.corners;

      var bestK = null, bestDist = 34;
      ['tl', 'tr', 'br', 'bl'].forEach(function (k) {
        var d = Math.hypot(CROP_PAD + c[k][0] * imgW - px, CROP_PAD + c[k][1] * imgH - py);
        if (d <= bestDist) { bestDist = d; bestK = k; }
      });
      if (bestK) {
        cropModalState.drag = { type: 'corner', key: bestK };
        try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
        renderCropModalCanvas();
        return;
      }

      var edges = [
        { edge: 'top', a: c.tl, b: c.tr },
        { edge: 'right', a: c.tr, b: c.br },
        { edge: 'bottom', a: c.br, b: c.bl },
        { edge: 'left', a: c.bl, b: c.tl }
      ];
      for (var i = 0; i < edges.length; i++) {
        var ed = edges[i];
        var mx = CROP_PAD + ((ed.a[0] + ed.b[0]) * 0.5) * imgW;
        var my = CROP_PAD + ((ed.a[1] + ed.b[1]) * 0.5) * imgH;
        if (Math.hypot(mx - px, my - py) <= 28) {
          cropModalState.drag = { type: 'edge', edge: ed.edge, startPos: pos, startCorners: E.cloneCorners(c) };
          try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
          return;
        }
      }

      if (inQuad(pos[0], pos[1], c)) {
        cropModalState.drag = { type: 'move', startPos: pos, startCorners: E.cloneCorners(c) };
        try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      }
    });

    canvas.addEventListener('pointermove', function (e) {
      if (!cropModalState.drag) return;
      var pos = normPos(e);
      var nx = pos[0], ny = pos[1];
      var c = cropModalState.corners;
      var clamp = function (v, lo, hi) { return Math.max(lo, Math.min(hi, v)); };

      if (cropModalState.drag.type === 'corner') {
        c[cropModalState.drag.key] = [nx, ny];
      } else if (cropModalState.drag.type === 'edge') {
        var sc = cropModalState.drag.startCorners;
        var dx = nx - cropModalState.drag.startPos[0];
        var dy = ny - cropModalState.drag.startPos[1];
        if (cropModalState.drag.edge === 'top') {
          c.tl[1] = clamp(sc.tl[1] + dy, 0, Math.min(sc.bl[1], sc.br[1]) - 0.04);
          c.tr[1] = clamp(sc.tr[1] + dy, 0, Math.min(sc.bl[1], sc.br[1]) - 0.04);
        } else if (cropModalState.drag.edge === 'bottom') {
          c.bl[1] = clamp(sc.bl[1] + dy, Math.max(sc.tl[1], sc.tr[1]) + 0.04, 1);
          c.br[1] = clamp(sc.br[1] + dy, Math.max(sc.tl[1], sc.tr[1]) + 0.04, 1);
        } else if (cropModalState.drag.edge === 'left') {
          c.tl[0] = clamp(sc.tl[0] + dx, 0, Math.min(sc.tr[0], sc.br[0]) - 0.04);
          c.bl[0] = clamp(sc.bl[0] + dx, 0, Math.min(sc.tr[0], sc.br[0]) - 0.04);
        } else if (cropModalState.drag.edge === 'right') {
          c.tr[0] = clamp(sc.tr[0] + dx, Math.max(sc.tl[0], sc.bl[0]) + 0.04, 1);
          c.br[0] = clamp(sc.br[0] + dx, Math.max(sc.tl[0], sc.bl[0]) + 0.04, 1);
        }
      } else if (cropModalState.drag.type === 'move') {
        var sc2 = cropModalState.drag.startCorners;
        var xs = [sc2.tl[0], sc2.tr[0], sc2.br[0], sc2.bl[0]];
        var ys = [sc2.tl[1], sc2.tr[1], sc2.br[1], sc2.bl[1]];
        var dx2 = clamp(nx - cropModalState.drag.startPos[0], -Math.min.apply(null, xs), 1 - Math.max.apply(null, xs));
        var dy2 = clamp(ny - cropModalState.drag.startPos[1], -Math.min.apply(null, ys), 1 - Math.max.apply(null, ys));
        ['tl', 'tr', 'br', 'bl'].forEach(function (k) {
          c[k] = [sc2[k][0] + dx2, sc2[k][1] + dy2];
        });
      }
      scheduleCropModalRender();
    });

    function endDrag() {
      if (!cropModalState.drag) return;
      cropModalState.drag = null;
      if (cropModalState.rafId) {
        var caf = global.cancelAnimationFrame || clearTimeout;
        caf(cropModalState.rafId);
        cropModalState.rafId = 0;
      }
      renderCropModalCanvas();
    }
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);

    $('docCropCloseBtn').onclick = closeCropModal;

    function rotateModal(delta) {
      if (!cropModalState.baseCanvas) return;
      cropModalState.scanPreview = false;
      updateCropScanToggleBtn();
      cropModalState.rotation = ((cropModalState.rotation + delta) % 360 + 360) % 360;
      var keys = ['tl', 'tr', 'br', 'bl'];
      var rotatedPts = keys.map(function (k) {
        var pt = cropModalState.corners[k];
        return delta > 0 ? [1 - pt[1], pt[0]] : [pt[1], 1 - pt[0]];
      });
      var ordered = E.orderCorners(rotatedPts);
      cropModalState.corners = { tl: ordered[0], tr: ordered[1], br: ordered[2], bl: ordered[3] };
      rebuildCropRotatedCanvas();
      renderCropModalCanvas();
    }

    $('docCropRotLeftBtn').onclick = function () { rotateModal(-90); };
    $('docCropRotRightBtn').onclick = function () { rotateModal(90); };
    $('docCropFullBtn').onclick = function () {
      cropModalState.scanPreview = false;
      updateCropScanToggleBtn();
      cropModalState.corners = E.cloneCorners(E.FULL_FRAME_CORNERS);
      updateCropConfidenceBadge();
      renderCropModalCanvas();
    };
    $('docCropAutoBtn').onclick = function () {
      if (!cropModalState.rotatedCanvas) return;
      cropModalState.scanPreview = false;
      updateCropScanToggleBtn();
      var det = E.detectDocumentCorners(cropModalState.rotatedCanvas);
      cropModalState.corners = E.cloneCorners(det.corners);
      cropModalState.autoDetected = !!det.detected;
      cropModalState.confidence = det.confidence || 0;
      updateCropConfidenceBadge();
      renderCropModalCanvas();
    };
    var aspectGrp = $('docCropAspectGroup');
    if (aspectGrp) {
      aspectGrp.querySelectorAll('[data-aspect]').forEach(function (btn) {
        btn.onclick = function () {
          cropModalState.aspectHint = btn.dataset.aspect || 'auto';
          updateCropAspectButtons();
          if (cropModalState.scanPreview) renderCropEnhancedPreview();
        };
      });
    }
    $('docCropScanPreviewBtn').onclick = function () {
      if (!cropModalState.baseCanvas) return;
      if (cropModalState.scanPreview) {
        cropModalState.scanPreview = false;
        updateCropScanToggleBtn();
        renderCropModalCanvas();
        return;
      }
      renderCropEnhancedPreview();
      cropModalState.scanPreview = true;
      updateCropScanToggleBtn();
      renderCropModalCanvas();
    };
    $('docCropApplyBtn').onclick = function () {
      var cb = cropModalState.onSave;
      var resCorners = E.cloneCorners(cropModalState.corners);
      var resRot = cropModalState.rotation;
      var resAspect = cropModalState.aspectHint || 'auto';
      closeCropModal();
      if (cb) cb(resCorners, resRot, resAspect);
    };
  }

  // ---------------------------------------------------------------------------
  // 1. DOCUMENT SCANNER STATE & LOGIC
  // ---------------------------------------------------------------------------
  var scanState = {
    pages: [],       // { id, name, baseCanvas, corners, rotation, autoDetected, enhancedCanvas, previewUrl }
    activeIdx: 0,
    mode: 'magic_color',
    outputBlob: null,
    outputMime: 'application/pdf',
    outputFilename: '',
    outputJpgBlob: null,
    outputJpgName: '',
    buildPromise: null,
    loadSeq: 0
  };

  function getScanColorModeForPrint() {
    return (scanState.mode === 'bw_xerox' || scanState.mode === 'bw_text') ? 'bw' : 'color';
  }

  function processScanPagePreview(page) {
    var cropped = E.applyCropAndRotate(page.baseCanvas, page.corners, page.rotation, {
      aspectHint: page.aspectHint || 'auto'
    });
    var enhanced = E.enhanceDocument(cropped, scanState.mode);
    if (cropped !== enhanced && cropped !== page.baseCanvas) releaseCanvas(cropped);
    if (page.enhancedCanvas && page.enhancedCanvas !== page.baseCanvas && page.enhancedCanvas !== enhanced) {
      releaseCanvas(page.enhancedCanvas);
    }
    page.enhancedCanvas = enhanced;
    page.previewUrl = enhanced.toDataURL('image/jpeg', 0.88);
  }

  async function addScannerFiles(fileList) {
    var files = Array.from(fileList || []);
    if (!files.length) return;
    var seq = ++scanState.loadSeq;
    var statusEl = $('scanLoadingBanner');
    if (statusEl) statusEl.style.display = 'flex';
    setNoticeText('scanTruncNote', '');
    try {
      var addedCount = 0;
      var lastAddedIsPdf = false;
      var truncMsgs = [];
      for (var i = 0; i < files.length; i++) {
        var f = files[i];
        var isPdfFile = (f.type === 'application/pdf') || /\.pdf$/i.test(f.name || '');
        var loaded = await E.loadSourcePages(f, { maxPages: 12, maxDim: 2000, maxImageDim: 2000, destroyDoc: true });
        destroyPdfDoc(loaded.pdfDoc);
        if (seq !== scanState.loadSeq) {
          loaded.canvases.forEach(releaseCanvas);
          return;
        }
        if (loaded.truncated) {
          truncMsgs.push(f.name + ': पहले 12 / ' + loaded.pageCount + ' पेज लोड हुए');
        }
        for (var p = 0; p < loaded.canvases.length; p++) {
          var c = loaded.canvases[p];
          var det = E.detectDocumentCorners(c);
          var pageObj = {
            id: Math.random().toString(36).slice(2, 9),
            name: loaded.canvases.length > 1 ? (f.name + ' (P' + (p + 1) + ')') : f.name,
            baseCanvas: c,
            corners: E.cloneCorners(det.corners),
            rotation: 0,
            autoDetected: det.detected,
            confidence: det.confidence || 0,
            aspectHint: 'auto',
            enhancedCanvas: null,
            previewUrl: ''
          };
          processScanPagePreview(pageObj);
          scanState.pages.push(pageObj);
          addedCount++;
          lastAddedIsPdf = isPdfFile;
        }
      }
      if (truncMsgs.length) setNoticeText('scanTruncNote', 'नोट: ' + truncMsgs.join(' • '));
      if (scanState.pages.length > 0) {
        scanState.activeIdx = scanState.pages.length - 1;
        await rebuildScannerOutput();
      }
      renderScannerUI();

      // Auto-open crop & corner confirmation modal on single camera/gallery image
      if (files.length === 1 && addedCount === 1 && !lastAddedIsPdf && scanState.pages.length > 0) {
        var curIdx = scanState.activeIdx;
        var pg = scanState.pages[curIdx];
        if (pg) {
          openCropModal({
            title: 'पेज ' + (curIdx + 1) + ' — बॉर्डर ठीक करें',
            baseCanvas: pg.baseCanvas,
            corners: pg.corners,
            rotation: pg.rotation,
            enhanceMode: scanState.mode,
            aspectHint: pg.aspectHint || 'auto',
            autoDetected: pg.autoDetected,
            confidence: pg.confidence || 0,
            onSave: async function (newCorners, newRot, newAspect) {
              pg.corners = newCorners;
              pg.rotation = newRot;
              pg.aspectHint = newAspect || 'auto';
              processScanPagePreview(pg);
              await rebuildScannerOutput();
              renderScannerUI();
            }
          });
        }
      }
    } catch (err) {
      alert('फ़ाइल खुल नहीं पाई: ' + (err.message || 'कृपया दूसरी Photo या PDF चुनें'));
    } finally {
      if (statusEl) statusEl.style.display = 'none';
    }
  }

  async function rebuildScannerOutput() {
    var task = (async function () {
      if (!scanState.pages.length) {
        scanState.outputBlob = null;
        scanState.outputJpgBlob = null;
        return;
      }
      var pdfPages = [];
      for (var i = 0; i < scanState.pages.length; i++) {
        var pg = scanState.pages[i];
        if (!pg.enhancedCanvas) processScanPagePreview(pg);
        var bytes = await E.canvasToJpegBytes(pg.enhancedCanvas, 0.91);
        pdfPages.push({ jpegBytes: bytes, imgW: pg.enhancedCanvas.width, imgH: pg.enhancedCanvas.height });
      }
      var pdfBytes = E.buildPdfFromJpegPages(pdfPages, { pageMode: 'a4', marginPt: 18 });
      var stamp = dateStamp();
      scanState.outputBlob = toPdfBlob(pdfBytes);
      scanState.outputMime = 'application/pdf';
      scanState.outputFilename = 'scanned_doc_' + stamp + '.pdf';

      if (scanState.pages.length === 1) {
        scanState.outputJpgBlob = await E.canvasToBlob(scanState.pages[0].enhancedCanvas, 'image/jpeg', 0.92);
        scanState.outputJpgName = 'scanned_doc_' + stamp + '.jpg';
      } else {
        scanState.outputJpgBlob = null;
        scanState.outputJpgName = '';
      }
    })();
    scanState.buildPromise = task;
    try { await task; } finally { if (scanState.buildPromise === task) scanState.buildPromise = null; }
  }

  function renderScannerUI() {
    var emptyEl = $('scanEmptyState');
    var workspaceEl = $('scanWorkspace');
    if (!emptyEl || !workspaceEl) return;

    if (!scanState.pages.length) {
      emptyEl.style.display = 'block';
      workspaceEl.style.display = 'none';
      return;
    }
    emptyEl.style.display = 'none';
    workspaceEl.style.display = 'block';

    var active = scanState.pages[scanState.activeIdx] || scanState.pages[0];
    $('scanActivePreviewImg').src = active.previewUrl;
    $('scanActivePageBadge').textContent = 'पेज ' + (scanState.activeIdx + 1) + ' / ' + scanState.pages.length;

    // Pages thumbnail strip
    var stripHtml = '';
    scanState.pages.forEach(function (pg, idx) {
      var isAct = idx === scanState.activeIdx;
      stripHtml +=
        '<div class="shrink-0 w-20 p-1.5 rounded-xl border-2 transition cursor-pointer bg-white ' +
          (isAct ? 'border-indigo-600 ring-2 ring-indigo-200' : 'border-slate-200') + '" data-scan-idx="' + idx + '">' +
          '<img src="' + esc(pg.previewUrl) + '" class="w-full h-20 object-contain rounded-lg bg-slate-100" alt="पेज ' + (idx + 1) + '" />' +
          '<div class="flex items-center justify-between mt-1 text-[10px] font-bold text-slate-700">' +
            '<span>पेज ' + (idx + 1) + '</span>' +
            '<div class="flex items-center gap-0.5">' +
              (idx > 0 ? '<button type="button" class="scan-move-left p-0.5 rounded hover:bg-indigo-50 hover:text-indigo-600 inline-flex items-center justify-center" data-idx="' + idx + '" aria-label="बाएं ले जाएं">' + btnIconSpan('arrowLeft', 'w-3 h-3', '‹') + '</button>' : '') +
              (idx < scanState.pages.length - 1 ? '<button type="button" class="scan-move-right p-0.5 rounded hover:bg-indigo-50 hover:text-indigo-600 inline-flex items-center justify-center" data-idx="' + idx + '" aria-label="दाएं ले जाएं">' + btnIconSpan('arrowRight', 'w-3 h-3', '›') + '</button>' : '') +
              '<button type="button" class="scan-del-btn p-0.5 rounded text-rose-500 hover:bg-rose-50 hover:text-rose-700 inline-flex items-center justify-center" data-idx="' + idx + '" aria-label="पेज हटाएं">' + btnIconSpan('trash', 'w-3 h-3', '×') + '</button>' +
            '</div>' +
          '</div>' +
        '</div>';
    });
    $('scanPagesStrip').innerHTML = stripHtml;

    $('scanPagesStrip').querySelectorAll('[data-scan-idx]').forEach(function (el) {
      el.onclick = function (e) {
        if (e.target.closest('button')) return;
        scanState.activeIdx = parseInt(el.dataset.scanIdx, 10);
        renderScannerUI();
      };
    });
    $('scanPagesStrip').querySelectorAll('.scan-move-left').forEach(function (b) {
      b.onclick = async function (e) {
        e.stopPropagation();
        var i = parseInt(b.dataset.idx, 10);
        if (i > 0) {
          var tmp = scanState.pages[i - 1];
          scanState.pages[i - 1] = scanState.pages[i];
          scanState.pages[i] = tmp;
          scanState.activeIdx = i - 1;
          await rebuildScannerOutput();
          renderScannerUI();
        }
      };
    });
    $('scanPagesStrip').querySelectorAll('.scan-move-right').forEach(function (b) {
      b.onclick = async function (e) {
        e.stopPropagation();
        var i = parseInt(b.dataset.idx, 10);
        if (i < scanState.pages.length - 1) {
          var tmp = scanState.pages[i + 1];
          scanState.pages[i + 1] = scanState.pages[i];
          scanState.pages[i] = tmp;
          scanState.activeIdx = i + 1;
          await rebuildScannerOutput();
          renderScannerUI();
        }
      };
    });
    $('scanPagesStrip').querySelectorAll('.scan-del-btn').forEach(function (b) {
      b.onclick = async function (e) {
        e.stopPropagation();
        var i = parseInt(b.dataset.idx, 10);
        var removed = scanState.pages.splice(i, 1)[0];
        if (removed) {
          releaseCanvas(removed.baseCanvas);
          if (removed.enhancedCanvas !== removed.baseCanvas) releaseCanvas(removed.enhancedCanvas);
        }
        if (scanState.activeIdx >= scanState.pages.length) scanState.activeIdx = Math.max(0, scanState.pages.length - 1);
        await rebuildScannerOutput();
        renderScannerUI();
      };
    });

    // Mode buttons
    $('scanFilterGroup').querySelectorAll('[data-scan-mode]').forEach(function (btn) {
      var m = btn.dataset.scanMode;
      btn.className = (m === scanState.mode)
        ? 'p-2.5 rounded-xl border-2 border-indigo-600 bg-indigo-50 text-left transition tap-tactile flex items-center gap-2'
        : 'p-2.5 rounded-xl border border-slate-200 bg-white hover:border-slate-300 text-left transition tap-tactile flex items-center gap-2';
    });

    // Output summary
    var szText = scanState.outputBlob ? formatKb(scanState.outputBlob.size) : '';
    $('scanOutputSummary').textContent = scanState.pages.length + ' पेज PDF • ' + szText;
    $('scanDownloadJpgBtn').style.display = scanState.outputJpgBlob ? 'flex' : 'none';
  }

  // ---------------------------------------------------------------------------
  // 2. ID CARD JOINER STATE & LOGIC
  // ---------------------------------------------------------------------------
  function emptyCardSide() {
    return {
      name: '',
      baseCanvas: null,
      corners: E.cloneCorners(E.FULL_FRAME_CORNERS),
      rotation: 0,
      autoDetected: false,
      confidence: 0,
      aspectHint: 'auto',
      cropStatus: 'full',
      fromFrontPdf: false
    };
  }

  var idState = {
    sideMode: 'dual', // 'dual' | 'single'
    autoCrop: true,
    layout: 'a4_stacked',
    mode: 'magic_color',
    front: emptyCardSide(),
    back: emptyCardSide(),
    resultPreviewUrl: '',
    resultJpgBlob: null,
    resultPdfBlob: null,
    resultPrintPdfBlob: null,
    resultStamp: '',
    loadSeq: { front: 0, back: 0 }
  };

  function revokeIdPreviewUrl() {
    if (idState.resultPreviewUrl && idState.resultPreviewUrl.indexOf('blob:') === 0) {
      try { URL.revokeObjectURL(idState.resultPreviewUrl); } catch (_) {}
    }
    idState.resultPreviewUrl = '';
  }

  function releaseCardSide(sideObj) {
    if (sideObj && sideObj.baseCanvas) {
      releaseCanvas(sideObj.baseCanvas);
      sideObj.baseCanvas = null;
    }
  }

  function drawCardThumb(side) {
    var s = idState[side];
    var bar = $(side === 'front' ? 'idFrontStatusBar' : 'idBackStatusBar');
    var nameEl = $(side === 'front' ? 'idFrontName' : 'idBackName');
    var badgeEl = $(side === 'front' ? 'idFrontBadge' : 'idBackBadge');
    var thumb = $(side === 'front' ? 'idFrontThumb' : 'idBackThumb');
    if (!bar) return;
    if (!s.baseCanvas) { bar.style.display = 'none'; return; }

    bar.style.display = 'flex';
    if (nameEl) nameEl.textContent = s.name || 'document';
    var rotTxt = s.rotation ? (' · ' + s.rotation + '°') : '';
    if (badgeEl) {
      if (s.cropStatus === 'auto' && !E.isFullFrame(s.corners)) {
        badgeEl.className = 'inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800';
        badgeEl.innerHTML = btnIconSpan('sparkles', 'w-3 h-3') + '<span>ऑटो क्रॉप' + esc(rotTxt) + '</span>';
      } else if (!E.isFullFrame(s.corners)) {
        badgeEl.className = 'inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800';
        badgeEl.innerHTML = btnIconSpan('crop', 'w-3 h-3') + '<span>बॉर्डर सेट' + esc(rotTxt) + '</span>';
      } else {
        badgeEl.className = 'inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-200 text-slate-700';
        badgeEl.innerHTML = btnIconSpan('frameFull', 'w-3 h-3') + '<span>पूरा फ़ोटो' + esc(rotTxt) + '</span>';
      }
    }
    if (thumb) {
      var cropped = E.applyCropAndRotate(s.baseCanvas, s.corners, s.rotation, { aspectHint: s.aspectHint || 'auto' });
      var ctx = thumb.getContext('2d');
      ctx.clearRect(0, 0, thumb.width, thumb.height);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, thumb.width, thumb.height);
      var sc = Math.min((thumb.width - 4) / cropped.width, (thumb.height - 4) / cropped.height);
      var dw = cropped.width * sc, dh = cropped.height * sc;
      ctx.drawImage(cropped, (thumb.width - dw) / 2, (thumb.height - dh) / 2, dw, dh);
    }
  }

  function renderIdJoinerUI() {
    var isSingle = idState.sideMode === 'single';
    $('idModeDualBtn').className = !isSingle
      ? 'p-2.5 rounded-xl border-2 border-indigo-600 bg-indigo-50 text-left transition tap-tactile flex items-center gap-2'
      : 'p-2.5 rounded-xl border border-slate-200 bg-white text-left transition tap-tactile flex items-center gap-2';
    $('idModeSingleBtn').className = isSingle
      ? 'p-2.5 rounded-xl border-2 border-indigo-600 bg-indigo-50 text-left transition tap-tactile flex items-center gap-2'
      : 'p-2.5 rounded-xl border border-slate-200 bg-white text-left transition tap-tactile flex items-center gap-2';

    $('idBackCardBox').style.display = isSingle ? 'none' : 'block';
    $('idFrontTitle').textContent = isSingle
      ? 'ID Card या डॉक्यूमेंट चुनें'
      : '1. सामने का हिस्सा';

    var sel = $('idLayoutSelect');
    if (sel && sel.options.length >= 3) {
      sel.options[0].text = isSingle ? 'A4 पेज — 1 कॉपी' : 'A4 पेज — ऊपर और नीचे';
      sel.options[1].text = isSingle ? 'A4 पेज — 2 कॉपी साथ' : 'A4 पेज — अगल-बगल';
      sel.options[2].text = isSingle ? 'PVC कार्ड साइज़' : 'PVC पॉकेट कार्ड साइज़';
    }

    $('idFilterGroup').querySelectorAll('[data-id-mode]').forEach(function (b) {
      var m = b.dataset.idMode;
      b.className = (m === idState.mode)
        ? 'p-2.5 rounded-xl border-2 border-indigo-600 bg-indigo-50 text-left transition tap-tactile flex items-center gap-2'
        : 'p-2.5 rounded-xl border border-slate-200 bg-white hover:border-slate-300 text-left transition tap-tactile flex items-center gap-2';
    });

    drawCardThumb('front');
    drawCardThumb('back');

    var resBox = $('idResultCard');
    if (resBox) {
      if (idState.resultPreviewUrl) {
        resBox.style.display = 'block';
        $('idPreviewImg').src = idState.resultPreviewUrl;
      } else {
        resBox.style.display = 'none';
      }
    }
  }

  async function loadIdCardSideFile(side, file) {
    if (!file) return;
    var seq = ++idState.loadSeq[side];
    var loader = $('idLoadingBanner');
    if (loader) loader.style.display = 'flex';
    try {
      var loaded = await E.loadSourcePages(file, { maxPages: 2, maxDim: 2000, maxImageDim: 2000, destroyDoc: true });
      destroyPdfDoc(loaded.pdfDoc);
      if (seq !== idState.loadSeq[side]) {
        loaded.canvases.forEach(releaseCanvas);
        return;
      }
      if (side === 'front' && idState.back.fromFrontPdf) {
        releaseCardSide(idState.back);
        idState.back = emptyCardSide();
        if ($('idBackAutoPdfHint')) $('idBackAutoPdfHint').style.display = 'none';
      }
      releaseCardSide(idState[side]);
      var c0 = loaded.canvases[0];
      var det0 = idState.autoCrop ? E.detectDocumentCorners(c0) : { detected: false, corners: E.cloneCorners(E.FULL_FRAME_CORNERS), confidence: 0 };
      idState[side] = {
        name: file.name,
        baseCanvas: c0,
        corners: E.cloneCorners(det0.corners),
        rotation: 0,
        autoDetected: det0.detected,
        confidence: det0.confidence || 0,
        aspectHint: 'auto',
        cropStatus: det0.detected ? 'auto' : 'full',
        fromFrontPdf: false
      };

      // Auto-populate Back side from 2-page PDF if Front was uploaded in dual mode
      if (side === 'front' && loaded.pageCount >= 2 && loaded.canvases.length >= 2 && idState.sideMode === 'dual' && !idState.back.baseCanvas) {
        var c1 = loaded.canvases[1];
        var det1 = idState.autoCrop ? E.detectDocumentCorners(c1) : { detected: false, corners: E.cloneCorners(E.FULL_FRAME_CORNERS), confidence: 0 };
        idState.back = {
          name: file.name + ' (पेज 2)',
          baseCanvas: c1,
          corners: E.cloneCorners(det1.corners),
          rotation: 0,
          autoDetected: det1.detected,
          confidence: det1.confidence || 0,
          aspectHint: 'auto',
          cropStatus: det1.detected ? 'auto' : 'full',
          fromFrontPdf: true
        };
        if ($('idBackAutoPdfHint')) $('idBackAutoPdfHint').style.display = 'inline-flex';
      } else {
        for (var extra = 1; extra < loaded.canvases.length; extra++) releaseCanvas(loaded.canvases[extra]);
        if (side === 'back' && $('idBackAutoPdfHint')) $('idBackAutoPdfHint').style.display = 'none';
      }

      revokeIdPreviewUrl();
      renderIdJoinerUI();
    } catch (err) {
      if (seq === idState.loadSeq[side]) alert('कार्ड खुल नहीं पाया: ' + (err.message || err));
    } finally {
      if (loader && seq === idState.loadSeq[side]) loader.style.display = 'none';
    }
  }

  async function generateIdCardOutput() {
    if (!idState.front.baseCanvas) {
      alert('कृपया पहले सामने की साइड की Photo या PDF चुनें।');
      return;
    }
    if (idState.sideMode === 'dual' && !idState.back.baseCanvas) {
      alert('कृपया पीछे की साइड की Photo चुनें, या एक साइड मोड चुनें।');
      return;
    }

    var btn = $('idJoinBtn');
    var origHtml = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span class="spin mr-2"></span> शीट तैयार हो रही है...';

    try {
      var frontCropped = E.applyCropAndRotate(idState.front.baseCanvas, idState.front.corners, idState.front.rotation, {
        aspectHint: idState.front.aspectHint || 'auto'
      });
      var backCropped = (idState.sideMode === 'dual' && idState.back.baseCanvas)
        ? E.applyCropAndRotate(idState.back.baseCanvas, idState.back.corners, idState.back.rotation, {
            aspectHint: idState.back.aspectHint || 'auto'
          })
        : null;

      var preserveAspect = !E.isFullFrame(idState.front.corners) || (backCropped && !E.isFullFrame(idState.back.corners)) || idState.autoCrop;

      var downloadSheet = E.composeIdCardSheet({
        frontCanvas: frontCropped,
        backCanvas: backCropped,
        layout: idState.layout,
        mode: idState.mode,
        sideMode: idState.sideMode,
        preserveAspect: preserveAspect,
        forPrint: false
      });

      var printSheet = (idState.layout === 'pvc_fold')
        ? E.composeIdCardSheet({
            frontCanvas: frontCropped,
            backCanvas: backCropped,
            layout: idState.layout,
            mode: idState.mode,
            sideMode: idState.sideMode,
            preserveAspect: preserveAspect,
            forPrint: true
          })
        : downloadSheet;

      idState.resultStamp = dateStamp();
      idState.resultJpgBlob = await E.canvasToBlob(downloadSheet, 'image/jpeg', 0.93);
      var dlJpgBytes = new Uint8Array(await idState.resultJpgBlob.arrayBuffer());
      var dlPdfBytes = E.buildPdfFromJpegPages([{
        jpegBytes: dlJpgBytes,
        imgW: downloadSheet.width,
        imgH: downloadSheet.height,
        dpi: E.DPI
      }], { pageMode: 'fit', dpi: E.DPI });
      idState.resultPdfBlob = toPdfBlob(dlPdfBytes);

      if (printSheet === downloadSheet) {
        idState.resultPrintPdfBlob = idState.resultPdfBlob;
      } else {
        var prJpgBytes = await E.canvasToJpegBytes(printSheet, 0.93);
        var prPdfBytes = E.buildPdfFromJpegPages([{
          jpegBytes: prJpgBytes,
          imgW: printSheet.width,
          imgH: printSheet.height,
          dpi: E.DPI
        }], { pageMode: 'fit', dpi: E.DPI });
        idState.resultPrintPdfBlob = toPdfBlob(prPdfBytes);
        releaseCanvas(printSheet);
      }
      releaseCanvas(downloadSheet);
      if (frontCropped !== idState.front.baseCanvas) releaseCanvas(frontCropped);
      if (backCropped && backCropped !== idState.back.baseCanvas) releaseCanvas(backCropped);

      revokeIdPreviewUrl();
      idState.resultPreviewUrl = URL.createObjectURL(idState.resultJpgBlob);
      renderIdJoinerUI();
      var resCard = $('idResultCard');
      if (resCard) resCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (err) {
      alert('ID Card शीट बनाने में दिक्कत आई: ' + (err.message || err));
    } finally {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  }

  // ---------------------------------------------------------------------------
  // 3. GOVT EXAM & CUSTOM KB RESIZER STATE & LOGIC
  // ---------------------------------------------------------------------------
  var resizerState = {
    sourceFileName: '',
    isInputPdf: false,
    pageCanvases: [],
    corners: E.cloneCorners(E.FULL_FRAME_CORNERS),
    rotation: 0,
    aspectHint: 'auto',
    preset: 'ssc_photo',
    resultBlob: null,
    resultFilename: '',
    resultPreviewUrl: '',
    origBytes: 0,
    finalBytes: 0,
    dimsText: '',
    rangeText: '',
    loadSeq: 0
  };

  function revokeResizerPreviewUrl() {
    if (resizerState.resultPreviewUrl) {
      try { URL.revokeObjectURL(resizerState.resultPreviewUrl); } catch (_) {}
      resizerState.resultPreviewUrl = '';
    }
  }

  function toggleResizerCustomInputs() {
    var sel = $('resizerPresetSelect');
    var box = $('resizerCustomBox');
    var btn = $('resizerCustomToggleBtn');
    if (!sel || !box) return;
    var isCustom = sel.value === 'custom';
    resizerState.preset = sel.value;
    box.style.display = isCustom ? 'block' : 'none';
    if (btn) {
      btn.className = isCustom
        ? 'text-[11px] font-bold text-white bg-indigo-600 border border-indigo-600 px-2.5 py-1 rounded-lg transition inline-flex items-center gap-1'
        : 'text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-lg transition inline-flex items-center gap-1';
      btn.innerHTML = isCustom
        ? (btnIconSpan('checkCircle', 'w-3.5 h-3.5') + '<span>कस्टम चालू है</span>')
        : (btnIconSpan('sliders', 'w-3.5 h-3.5') + '<span>कस्टम साइज़</span>');
    }
  }

  async function loadResizerFile(file) {
    if (!file) return;
    var seq = ++resizerState.loadSeq;
    var loader = $('resizerLoadingBanner');
    if (loader) loader.style.display = 'flex';
    setNoticeText('resizerTruncNote', '');
    try {
      var loaded = await E.loadSourcePages(file, { maxPages: 12, maxDim: 1800, maxImageDim: 2200, destroyDoc: true });
      destroyPdfDoc(loaded.pdfDoc);
      if (seq !== resizerState.loadSeq) {
        loaded.canvases.forEach(releaseCanvas);
        return;
      }
      resizerState.pageCanvases.forEach(releaseCanvas);
      revokeResizerPreviewUrl();
      resizerState.sourceFileName = file.name;
      resizerState.isInputPdf = loaded.isPdf;
      resizerState.pageCanvases = loaded.canvases;
      resizerState.corners = E.cloneCorners(E.FULL_FRAME_CORNERS);
      resizerState.rotation = 0;
      resizerState.aspectHint = 'auto';
      resizerState.origBytes = file.size;
      resizerState.resultBlob = null;

      if (loaded.truncated) {
        setNoticeText('resizerTruncNote', 'नोट: इस PDF के पहले 12 / ' + loaded.pageCount + ' पेज ही लोड हुए।');
      }
      $('resizerSelectedFileBar').style.display = 'flex';
      $('resizerFileNameTxt').textContent = file.name + ' (' + formatKb(file.size) + (loaded.isPdf ? ' • ' + loaded.pageCount + ' पेज' : '') + ')';
      $('resizerCropFirstBtn').style.display = loaded.canvases.length === 1 ? 'inline-flex' : 'none';
      $('resizerCropFirstBtn').innerHTML = btnIconSpan('crop', 'w-3.5 h-3.5') + '<span>क्रॉप करें</span>';
      $('resizerResultCard').style.display = 'none';
    } catch (err) {
      if (seq === resizerState.loadSeq) alert('फ़ाइल खुल नहीं पाई: ' + (err.message || err));
    } finally {
      if (loader && seq === resizerState.loadSeq) loader.style.display = 'none';
    }
  }

  async function runResizerCompress() {
    if (!resizerState.pageCanvases.length) {
      alert('कृपया पहले Photo या PDF चुनें।');
      return;
    }
    var presetKey = $('resizerPresetSelect').value;
    var minKb, maxKb, targetW, targetH, expectedFmt;

    if (presetKey === 'custom') {
      maxKb = Math.max(2, parseInt($('resizerCustomMaxKb').value || '100', 10));
      minKb = Math.max(1, parseInt($('resizerCustomMinKb').value || '10', 10));
      if (minKb > maxKb) {
        alert('कम से कम KB, अधिकतम KB से ज़्यादा नहीं हो सकता।');
        return;
      }
      var cw = $('resizerCustomW').value.trim();
      var ch = $('resizerCustomH').value.trim();
      targetW = cw ? Math.max(20, parseInt(cw, 10)) : null;
      targetH = ch ? Math.max(20, parseInt(ch, 10)) : null;
      var fmt = $('resizerCustomFormat').value || 'auto';
      expectedFmt = (fmt === 'JPEG' || fmt === 'PDF') ? fmt : (resizerState.isInputPdf ? 'PDF' : 'JPEG');
    } else {
      var cfg = E.PORTAL_PRESETS[presetKey];
      minKb = cfg.min_kb;
      maxKb = cfg.max_kb;
      targetW = cfg.target_w;
      targetH = cfg.target_h;
      expectedFmt = cfg.format;
    }

    var btn = $('resizerCompressBtn');
    var origHtml = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span class="spin mr-2"></span> सही KB सेट हो रहा है...';

    try {
      var workingPages = resizerState.pageCanvases.slice();
      if (workingPages.length === 1 && (!E.isFullFrame(resizerState.corners) || resizerState.rotation || (resizerState.aspectHint && resizerState.aspectHint !== 'auto' && resizerState.aspectHint !== 'free'))) {
        workingPages[0] = E.applyCropAndRotate(workingPages[0], resizerState.corners, resizerState.rotation, {
          aspectHint: resizerState.aspectHint || 'auto'
        });
      }

      var stamp = dateStamp();
      var croppedWorking = null;
      if (workingPages.length === 1 && (!E.isFullFrame(resizerState.corners) || resizerState.rotation || (resizerState.aspectHint && resizerState.aspectHint !== 'auto' && resizerState.aspectHint !== 'free'))) {
        croppedWorking = workingPages[0];
      }
      if (expectedFmt === 'PDF') {
        var pdfOut = await E.compressToPdfKb(workingPages, {
          minKb: minKb, maxKb: maxKb, targetW: targetW, targetH: targetH
        });
        revokeResizerPreviewUrl();
        resizerState.resultBlob = toPdfBlob(pdfOut.bytes);
        resizerState.resultFilename = 'resized_' + presetKey + '_' + stamp + '.pdf';
        resizerState.dimsText = pdfOut.pageCount > 1
          ? (pdfOut.pageCount + ' पेज PDF')
          : (pdfOut.width + ' × ' + pdfOut.height + ' px · PDF');
      } else {
        var imgOut = await E.compressImageToKb(workingPages[0], {
          minKb: minKb, maxKb: maxKb, targetW: targetW, targetH: targetH
        });
        resizerState.resultBlob = new Blob([imgOut.bytes], { type: 'image/jpeg' });
        resizerState.resultFilename = 'resized_' + presetKey + '_' + stamp + '.jpg';
        var prevUrl = URL.createObjectURL(resizerState.resultBlob);
        revokeResizerPreviewUrl();
        resizerState.resultPreviewUrl = prevUrl;
        resizerState.dimsText = imgOut.width + ' × ' + imgOut.height + ' px · JPEG';
      }
      if (croppedWorking && croppedWorking !== resizerState.pageCanvases[0]) releaseCanvas(croppedWorking);

      resizerState.finalBytes = resizerState.resultBlob.size;
      resizerState.rangeText = minKb + ' KB – ' + maxKb + ' KB';

      $('resizerOrigSizeBadge').textContent = formatKb(resizerState.origBytes);
      $('resizerFinalSizeBadge').textContent = formatKb(resizerState.finalBytes);
      $('resizerRangeTxt').textContent = 'रेंज: ' + resizerState.rangeText;
      $('resizerDimsBadge').textContent = resizerState.dimsText;

      var prevEl = $('resizerPreviewThumb');
      var okIcon = $('resizerPdfIcon');
      if (resizerState.resultPreviewUrl) {
        prevEl.src = resizerState.resultPreviewUrl;
        prevEl.style.display = 'block';
        okIcon.style.display = 'none';
      } else {
        prevEl.style.display = 'none';
        okIcon.style.display = 'flex';
      }
      $('resizerResultCard').style.display = 'block';
    } catch (err) {
      alert('फ़ाइल का साइज़ बदलने में दिक्कत आई: ' + (err.message || err));
    } finally {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  }

  // ---------------------------------------------------------------------------
  // 4. PASSPORT & STAMP PHOTO STUDIO STATE & LOGIC
  // ---------------------------------------------------------------------------
  var passportState = {
    slots: [], // { baseCanvas, corners, rotation, aspectHint, copies }
    activeSlotIdx: 0,
    paper: '4x6', // '4x6' | 'a4'
    sizeKey: '35x45',
    totalCount: 8,
    nameText: '',
    dateText: '',
    brightness: 0,
    contrast: 0,
    border: true,
    additionalOpen: false,
    resultJpgBlob: null,
    resultPdfBlob: null,
    resultPreviewUrl: '',
    resultMeta: '',
    resultStamp: '',
    loadSeq: 0,
    buildSeq: 0,
    rebuildTimer: 0
  };

  function schedulePassportRebuild(delay) {
    clearTimeout(passportState.rebuildTimer);
    passportState.rebuildTimer = setTimeout(function () {
      rebuildPassportSheet();
    }, delay || 150);
  }

  function releasePassportSlot(sl) {
    if (!sl) return;
    if (sl.thumbUrl) { try { URL.revokeObjectURL(sl.thumbUrl); } catch (_) {} sl.thumbUrl = ''; }
    if (sl.baseCanvas) { releaseCanvas(sl.baseCanvas); sl.baseCanvas = null; }
  }

  function ppFormatTodayDdMmYyyy() {
    var d = new Date();
    var p = function (n) { return String(n).padStart(2, '0'); };
    return p(d.getDate()) + '-' + p(d.getMonth() + 1) + '-' + d.getFullYear();
  }

  function renderPassportSlotsStrip() {
    var strip = $('ppSlotsList');
    if (!strip) return;
    if (passportState.slots.length <= 1) {
      strip.style.display = 'none';
      return;
    }
    strip.style.display = 'flex';
    strip.innerHTML = passportState.slots.map(function (sl, idx) {
      var active = idx === passportState.activeSlotIdx;
      return '<div class="relative shrink-0 p-1 rounded-xl border-2 ' + (active ? 'border-blue-600 bg-blue-50' : 'border-slate-200 bg-white') + '">' +
        '<button type="button" data-pp-slot="' + idx + '" class="block text-center">' +
          '<img src="' + esc(sl.thumbUrl || '') + '" class="w-12 h-14 object-cover rounded-lg" alt="Photo ' + (idx + 1) + '" />' +
          '<span class="block text-[10px] font-bold text-slate-700 mt-0.5">' + sl.copies + 'x</span>' +
        '</button>' +
        '<button type="button" data-pp-del-slot="' + idx + '" class="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center shadow" aria-label="हटाएं">×</button>' +
      '</div>';
    }).join('');

    strip.querySelectorAll('[data-pp-slot]').forEach(function (b) {
      b.onclick = function () {
        passportState.activeSlotIdx = parseInt(b.dataset.ppSlot, 10) || 0;
        renderPassportSlotsStrip();
      };
    });
    strip.querySelectorAll('[data-pp-del-slot]').forEach(function (b) {
      b.onclick = function (e) {
        e.stopPropagation();
        var idx = parseInt(b.dataset.ppDelSlot, 10);
        if (passportState.slots.length <= 1) return;
        var removed = passportState.slots.splice(idx, 1)[0];
        releasePassportSlot(removed);
        passportState.activeSlotIdx = Math.max(0, Math.min(passportState.activeSlotIdx, passportState.slots.length - 1));
        rebuildPassportSheet();
      };
    });
  }

  async function addPassportPhotoFile(file, asExtraSlot) {
    var seq = ++passportState.loadSeq;
    var loader = $('ppLoadingBanner');
    if (loader) loader.style.display = 'flex';
    try {
      var loaded = await E.loadSourcePages(file, { maxPages: 1, destroyDoc: true });
      destroyPdfDoc(loaded.pdfDoc);
      if (seq !== passportState.loadSeq) {
        loaded.canvases.forEach(releaseCanvas);
        return;
      }
      var canvas = loaded.canvases[0];
      var th = E.stepResizeCanvas(canvas, 80, Math.max(40, Math.round(80 * (canvas.height / Math.max(1, canvas.width)))));
      var thBlob = await E.canvasToBlob(th, 'image/jpeg', 0.72);
      releaseCanvas(th);
      var thumbUrl = URL.createObjectURL(thBlob);
      if (seq !== passportState.loadSeq) {
        URL.revokeObjectURL(thumbUrl);
        releaseCanvas(canvas);
        return;
      }
      var slot = {
        baseCanvas: canvas,
        thumbUrl: thumbUrl,
        corners: E.cloneCorners(E.FULL_FRAME_CORNERS),
        rotation: 0,
        aspectHint: passportState.sizeKey === '50x50' ? '1:1' : 'free',
        copies: asExtraSlot ? 4 : passportState.totalCount
      };
      if (asExtraSlot && passportState.slots.length) {
        passportState.slots.push(slot);
        passportState.activeSlotIdx = passportState.slots.length - 1;
      } else {
        passportState.slots.forEach(releasePassportSlot);
        passportState.slots = [slot];
        passportState.activeSlotIdx = 0;
      }
      if ($('ppEmptyState')) $('ppEmptyState').style.display = 'none';
      if ($('ppWorkspace')) $('ppWorkspace').style.display = 'block';
      await rebuildPassportSheet();
    } catch (err) {
      if (seq === passportState.loadSeq) alert('फ़ोटो लोड नहीं हो सकी: ' + (err.message || err));
    } finally {
      if (loader && seq === passportState.loadSeq) loader.style.display = 'none';
    }
  }

  async function rebuildPassportSheet() {
    if (!passportState.slots.length) return;
    var seq = ++passportState.buildSeq;
    var cap = E.getPassportCapacity(passportState.sizeKey, passportState.paper);
    var range = $('ppCountRange');
    if (passportState.slots.length > passportState.totalCount) {
      passportState.totalCount = Math.min(cap.max, passportState.slots.length);
    }
    if (range) {
      range.max = String(cap.max);
      if (passportState.totalCount > cap.max) passportState.totalCount = cap.max;
      range.value = String(passportState.totalCount);
    }
    if ($('ppCountValLabel')) $('ppCountValLabel').textContent = passportState.totalCount + ' फोटो (Max ' + cap.max + ')';
    if ($('ppPaper4x6Btn') && $('ppPaperA4Btn')) {
      var is46 = passportState.paper === '4x6';
      $('ppPaper4x6Btn').className = is46
        ? 'py-2.5 px-3 rounded-xl text-xs font-black bg-blue-600 text-white shadow-xs transition tap-tactile'
        : 'py-2.5 px-3 rounded-xl text-xs font-bold bg-slate-100 text-slate-700 hover:bg-slate-200 transition tap-tactile';
      $('ppPaperA4Btn').className = !is46
        ? 'py-2.5 px-3 rounded-xl text-xs font-black bg-blue-600 text-white shadow-xs transition tap-tactile'
        : 'py-2.5 px-3 rounded-xl text-xs font-bold bg-slate-100 text-slate-700 hover:bg-slate-200 transition tap-tactile';
    }

    var activeSlots = passportState.slots.slice(0, cap.max);
    if (activeSlots.length === 1) {
      activeSlots[0].copies = Math.min(cap.max, Math.max(1, passportState.totalCount));
    } else {
      var targetTotal = Math.min(cap.max, Math.max(activeSlots.length, passportState.totalCount));
      var baseEach = Math.floor(targetTotal / activeSlots.length);
      var rem = targetTotal - baseEach * activeSlots.length;
      activeSlots.forEach(function (sl, i) {
        sl.copies = baseEach + (i < rem ? 1 : 0);
      });
    }
    renderPassportSlotsStrip();

    var prepared = activeSlots.map(function (sl) {
      var cropped = E.applyCropAndRotate(sl.baseCanvas, sl.corners, sl.rotation, { aspectHint: sl.aspectHint || 'free' });
      var tile = E.renderPassportTile(cropped, {
        sizeKey: passportState.sizeKey,
        nameText: passportState.nameText,
        dateText: passportState.dateText,
        brightness: passportState.brightness,
        contrast: passportState.contrast,
        border: passportState.border
      });
      if (cropped !== sl.baseCanvas) releaseCanvas(cropped);
      return { tileCanvas: tile, copies: sl.copies };
    });

    var composed = E.composePassportSheet(prepared, {
      sizeKey: passportState.sizeKey,
      paper: passportState.paper
    });
    prepared.forEach(function (p) { releaseCanvas(p.tileCanvas); });

    var stamp = dateStamp();
    var jpgBlob = await E.canvasToBlob(composed.sheetCanvas, 'image/jpeg', 0.94);
    var pdfSource = passportState.paper === 'a4' ? composed.sheetCanvas : E.rotateCanvasClockwise(composed.sheetCanvas, 90);
    var pdfW = pdfSource.width, pdfH = pdfSource.height;
    var jpgBytes = await E.canvasToJpegBytes(pdfSource, 0.94);
    if (pdfSource !== composed.sheetCanvas) releaseCanvas(pdfSource);
    releaseCanvas(composed.sheetCanvas);
    if (seq !== passportState.buildSeq) return;

    var pageWpt = passportState.paper === 'a4' ? 595.28 : 288.0;
    var pageHpt = passportState.paper === 'a4' ? 841.89 : 432.0;
    var pdfBytes = E.buildPdfFromJpegPages([{
      jpegBytes: jpgBytes,
      imgW: pdfW,
      imgH: pdfH,
      pageWpt: pageWpt,
      pageHpt: pageHpt
    }], { pageMode: 'fit' });

    passportState.resultStamp = stamp;
    passportState.resultJpgBlob = jpgBlob;
    passportState.resultPdfBlob = toPdfBlob(pdfBytes);

    if (passportState.resultPreviewUrl) URL.revokeObjectURL(passportState.resultPreviewUrl);
    passportState.resultPreviewUrl = URL.createObjectURL(passportState.resultJpgBlob);
    passportState.resultMeta = composed.placedCount + ' फोटो · ' + (passportState.paper === 'a4' ? 'A4 शीट' : '4×6 पेपर');

    if ($('ppPreviewImg')) $('ppPreviewImg').src = passportState.resultPreviewUrl;
    if ($('ppOutputMeta')) $('ppOutputMeta').textContent = passportState.resultMeta;
    if ($('ppResultCard')) $('ppResultCard').style.display = 'block';
  }

  // ---------------------------------------------------------------------------
  // 5. SELF-ATTESTED PHOTO MAKER STATE & LOGIC
  // ---------------------------------------------------------------------------
  var selfAttestState = {
    baseCanvas: null,
    corners: E.cloneCorners(E.FULL_FRAME_CORNERS),
    rotation: 0,
    aspectHint: 'free',
    sigMode: 'draw', // 'draw' | 'upload'
    uploadedSigCanvas: null,
    hasDrawnStroke: false,
    inkColor: 'blue', // 'blue' | 'black'
    placement: 'overlay', // 'overlay' | 'white_band'
    sizeKey: '35x45', // '35x45' | 'original'
    labelText: 'Self Attested',
    dateText: ppFormatTodayDdMmYyyy(),
    resultJpgBlob: null,
    resultPdfBlob: null,
    resultPreviewUrl: '',
    resultStamp: '',
    sigVersion: 0,
    cleanedSigCache: { key: '', canvas: null },
    loadSeq: 0,
    sigLoadSeq: 0,
    buildSeq: 0,
    rebuildTimer: 0
  };

  function scheduleSaRebuild(delay) {
    clearTimeout(selfAttestState.rebuildTimer);
    selfAttestState.rebuildTimer = setTimeout(function () {
      renderSelfAttestedPreview();
    }, delay || 150);
  }

  function clearSaCleanedSigCache() {
    if (selfAttestState.cleanedSigCache.canvas) {
      releaseCanvas(selfAttestState.cleanedSigCache.canvas);
    }
    selfAttestState.cleanedSigCache = { key: '', canvas: null };
  }

  function hasDrawnInk(padCanvas) {
    if (!padCanvas || !selfAttestState.hasDrawnStroke) return false;
    return true;
  }

  function clearSaSignaturePad() {
    var c = $('saSigCanvas');
    if (!c) return;
    var ctx = c.getContext('2d');
    ctx.clearRect(0, 0, c.width, c.height);
    selfAttestState.hasDrawnStroke = false;
    selfAttestState.sigVersion++;
    clearSaCleanedSigCache();
    renderSelfAttestedPreview();
  }

  function initSaSignaturePad() {
    var c = $('saSigCanvas');
    if (!c) return;
    var ctx = c.getContext('2d');
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3.4;

    var drawing = false;
    var lastPt = null;
    function getPos(e) {
      var r = c.getBoundingClientRect();
      var sx = c.width / Math.max(1, r.width);
      var sy = c.height / Math.max(1, r.height);
      return { x: (e.clientX - r.left) * sx, y: (e.clientY - r.top) * sy };
    }
    c.addEventListener('pointerdown', function (e) {
      drawing = true;
      c.setPointerCapture && c.setPointerCapture(e.pointerId);
      lastPt = getPos(e);
      ctx.strokeStyle = selfAttestState.inkColor === 'black' ? '#0f172a' : '#1d4ed8';
      ctx.beginPath();
      ctx.moveTo(lastPt.x, lastPt.y);
      ctx.lineTo(lastPt.x + 0.1, lastPt.y + 0.1);
      ctx.stroke();
      selfAttestState.hasDrawnStroke = true;
    });
    c.addEventListener('pointermove', function (e) {
      if (!drawing) return;
      var pt = getPos(e);
      ctx.beginPath();
      ctx.moveTo(lastPt.x, lastPt.y);
      ctx.lineTo(pt.x, pt.y);
      ctx.stroke();
      lastPt = pt;
    });
    var endStroke = function () {
      if (!drawing) return;
      drawing = false;
      selfAttestState.sigVersion++;
      clearSaCleanedSigCache();
      renderSelfAttestedPreview();
    };
    c.addEventListener('pointerup', endStroke);
    c.addEventListener('pointercancel', endStroke);
  }

  async function loadSaPhotoFile(file) {
    var seq = ++selfAttestState.loadSeq;
    try {
      var loaded = await E.loadSourcePages(file, { maxPages: 1, destroyDoc: true });
      destroyPdfDoc(loaded.pdfDoc);
      if (seq !== selfAttestState.loadSeq) {
        loaded.canvases.forEach(releaseCanvas);
        return;
      }
      if (selfAttestState.baseCanvas) releaseCanvas(selfAttestState.baseCanvas);
      selfAttestState.baseCanvas = loaded.canvases[0];
      selfAttestState.corners = E.cloneCorners(E.FULL_FRAME_CORNERS);
      selfAttestState.rotation = 0;
      selfAttestState.aspectHint = 'free';
      if ($('saWorkspace')) $('saWorkspace').style.display = 'block';
      if ($('saEmptyState')) $('saEmptyState').style.display = 'none';
      await renderSelfAttestedPreview();
    } catch (err) {
      if (seq === selfAttestState.loadSeq) alert('फ़ोटो लोड नहीं हुई: ' + (err.message || err));
    }
  }

  async function loadSaSigImageFile(file) {
    var seq = ++selfAttestState.sigLoadSeq;
    try {
      var loaded = await E.loadSourcePages(file, { maxPages: 1, destroyDoc: true });
      destroyPdfDoc(loaded.pdfDoc);
      if (seq !== selfAttestState.sigLoadSeq) {
        loaded.canvases.forEach(releaseCanvas);
        return;
      }
      if (selfAttestState.uploadedSigCanvas) releaseCanvas(selfAttestState.uploadedSigCanvas);
      selfAttestState.uploadedSigCanvas = loaded.canvases[0];
      selfAttestState.sigMode = 'upload';
      selfAttestState.sigVersion++;
      clearSaCleanedSigCache();
      if ($('saSigStatusBadge')) {
        $('saSigStatusBadge').textContent = 'साइन फोटो सेट: ' + file.name;
        $('saSigStatusBadge').style.display = 'inline-flex';
      }
      await renderSelfAttestedPreview();
    } catch (err) {
      if (seq === selfAttestState.sigLoadSeq) alert('सिग्नेचर फोटो लोड नहीं हुई: ' + (err.message || err));
    }
  }

  async function renderSelfAttestedPreview() {
    if (!selfAttestState.baseCanvas) return;
    var seq = ++selfAttestState.buildSeq;
    var cropped = E.applyCropAndRotate(
      selfAttestState.baseCanvas,
      selfAttestState.corners,
      selfAttestState.rotation,
      { aspectHint: selfAttestState.aspectHint || 'free' }
    );

    var sigSrc = null;
    var cleanSigBg = false;
    if (selfAttestState.sigMode === 'upload' && selfAttestState.uploadedSigCanvas) {
      sigSrc = selfAttestState.uploadedSigCanvas;
      cleanSigBg = true;
    } else if (hasDrawnInk($('saSigCanvas'))) {
      sigSrc = $('saSigCanvas');
      cleanSigBg = false;
    }
    var cleanedSig = null;
    if (sigSrc && typeof E.cleanSignatureCanvas === 'function') {
      var ck = selfAttestState.sigMode + ':' + selfAttestState.sigVersion + ':' + selfAttestState.inkColor;
      if (selfAttestState.cleanedSigCache.key === ck && selfAttestState.cleanedSigCache.canvas) {
        cleanedSig = selfAttestState.cleanedSigCache.canvas;
      } else {
        cleanedSig = E.cleanSignatureCanvas(sigSrc, { removeBg: cleanSigBg, inkColor: selfAttestState.inkColor });
        clearSaCleanedSigCache();
        selfAttestState.cleanedSigCache = { key: ck, canvas: cleanedSig };
      }
      sigSrc = cleanedSig;
      cleanSigBg = false;
    }

    var outCanvas = E.composeSelfAttestedPhoto(cropped, {
      sizeKey: selfAttestState.sizeKey,
      placement: selfAttestState.placement,
      inkColor: selfAttestState.inkColor,
      labelText: selfAttestState.labelText,
      dateText: selfAttestState.dateText,
      sigCanvas: sigSrc,
      cleanSigBg: cleanSigBg,
      border: true
    });
    if (cropped !== selfAttestState.baseCanvas) releaseCanvas(cropped);

    var stamp = dateStamp();
    var jpgBlob = await E.canvasToBlob(outCanvas, 'image/jpeg', 0.94);
    var jpgBytes = await E.canvasToJpegBytes(outCanvas, 0.94);
    if (seq !== selfAttestState.buildSeq) {
      releaseCanvas(outCanvas);
      return;
    }
    var pdfBytes = E.buildPdfFromJpegPages([{
      jpegBytes: jpgBytes, imgW: outCanvas.width, imgH: outCanvas.height, dpi: 300
    }], { pageMode: 'a4', marginPt: 36 });

    if (selfAttestState.lastOutCanvas && selfAttestState.lastOutCanvas !== outCanvas) {
      releaseCanvas(selfAttestState.lastOutCanvas);
    }
    selfAttestState.resultStamp = stamp;
    selfAttestState.resultJpgBlob = jpgBlob;
    selfAttestState.resultPdfBlob = toPdfBlob(pdfBytes);
    selfAttestState.lastOutCanvas = outCanvas;

    if (selfAttestState.resultPreviewUrl) URL.revokeObjectURL(selfAttestState.resultPreviewUrl);
    selfAttestState.resultPreviewUrl = URL.createObjectURL(selfAttestState.resultJpgBlob);
    if ($('saPreviewImg')) $('saPreviewImg').src = selfAttestState.resultPreviewUrl;
    if ($('saDimsBadge')) $('saDimsBadge').textContent = outCanvas.width + ' × ' + outCanvas.height + ' px · ' + formatKb(selfAttestState.resultJpgBlob.size);
    if ($('saResultCard')) $('saResultCard').style.display = 'block';
  }

  // ---------------------------------------------------------------------------
  // 8. PDF TO JPG / PNG CONVERTER STATE & LOGIC
  // ---------------------------------------------------------------------------
  var p2iState = {
    file: null,
    name: '',
    pdfDoc: null,
    format: 'jpeg', // 'jpeg' | 'png'
    scale: 2.0833,  // 2.0833 = 150 DPI, 2.7778 = 200 DPI, 4.1667 = 300 DPI
    needsPassword: false,
    results: [],    // { pageNum, blob, url, filename, size }
    loadSeq: 0,
    runSeq: 0,
    downloadTimers: []
  };

  function clearP2iDownloadTimers() {
    if (p2iState.downloadTimers && p2iState.downloadTimers.length) {
      p2iState.downloadTimers.forEach(function (t) { clearTimeout(t); });
      p2iState.downloadTimers = [];
    }
  }

  function revokeP2iUrls() {
    clearP2iDownloadTimers();
    p2iState.results.forEach(function (r) {
      if (r.url) { try { URL.revokeObjectURL(r.url); } catch (_) {} }
    });
    p2iState.results = [];
  }

  function resetP2iTool() {
    p2iState.loadSeq++;
    p2iState.runSeq++;
    revokeP2iUrls();
    destroyPdfDoc(p2iState.pdfDoc);
    p2iState = { file: null, name: '', pdfDoc: null, format: 'jpeg', scale: 2.0833, needsPassword: false, results: [], loadSeq: p2iState.loadSeq, runSeq: p2iState.runSeq, downloadTimers: [] };
    if ($('p2iFileInput')) $('p2iFileInput').value = '';
    if ($('p2iEmptyState')) $('p2iEmptyState').style.display = 'block';
    if ($('p2iWorkspace')) $('p2iWorkspace').style.display = 'none';
    if ($('p2iPwdBox')) $('p2iPwdBox').style.display = 'none';
    if ($('p2iPwdInput')) { $('p2iPwdInput').value = ''; $('p2iPwdInput').type = 'password'; }
    if ($('p2iPwdToggleBtn')) $('p2iPwdToggleBtn').textContent = 'देखें';
    if ($('p2iErrorBox')) $('p2iErrorBox').style.display = 'none';
    if ($('p2iProgressBox')) $('p2iProgressBox').style.display = 'none';
    if ($('p2iResultsCard')) $('p2iResultsCard').style.display = 'none';
    if ($('p2iResultsGrid')) $('p2iResultsGrid').innerHTML = '';
    setNoticeText('p2iTruncNote', '');
    if ($('p2iConvertBtn')) $('p2iConvertBtn').disabled = false;
  }

  async function loadP2iPdfFile(file) {
    if (!file) return;
    var seq = ++p2iState.loadSeq;
    p2iState.runSeq++;
    revokeP2iUrls();
    destroyPdfDoc(p2iState.pdfDoc);
    p2iState.pdfDoc = null;
    if ($('p2iErrorBox')) $('p2iErrorBox').style.display = 'none';
    if ($('p2iResultsCard')) $('p2iResultsCard').style.display = 'none';
    if ($('p2iProgressBox')) $('p2iProgressBox').style.display = 'none';
    setNoticeText('p2iTruncNote', '');
    try {
      p2iState.file = file;
      p2iState.name = file.name || 'document.pdf';
      p2iState.needsPassword = false;
      if ($('p2iEmptyState')) $('p2iEmptyState').style.display = 'none';
      if ($('p2iWorkspace')) $('p2iWorkspace').style.display = 'block';
      if ($('p2iFileNameTxt')) $('p2iFileNameTxt').textContent = p2iState.name + ' (' + formatKb(file.size) + ')';

      if (global.pdfjsLib) {
        var buf = await file.arrayBuffer();
        if (seq !== p2iState.loadSeq) return;
        try {
          var doc = await global.pdfjsLib.getDocument({ data: buf }).promise;
          if (seq !== p2iState.loadSeq) { destroyPdfDoc(doc); return; }
          p2iState.pdfDoc = doc;
          if ($('p2iPwdBox')) $('p2iPwdBox').style.display = 'none';
          var nPages = doc.numPages || 1;
          if ($('p2iPageInfoTxt')) $('p2iPageInfoTxt').textContent = nPages + ' पेज मिले — Format चुनकर बदलें';
          if (nPages > 50) setNoticeText('p2iTruncNote', 'नोट: पहले 50 / ' + nPages + ' पेज ही JPG/PNG में बदले जाएंगे।');
        } catch (probeErr) {
          if (seq !== p2iState.loadSeq) return;
          if (probeErr && probeErr.name === 'PasswordException') {
            p2iState.needsPassword = true;
            if ($('p2iPwdBox')) $('p2iPwdBox').style.display = 'block';
            if ($('p2iPageInfoTxt')) $('p2iPageInfoTxt').textContent = 'यह PDF पासवर्ड से लॉक है — नीचे पासवर्ड लिखें';
          } else {
            throw probeErr;
          }
        }
      }
    } catch (err) {
      if (seq === p2iState.loadSeq && $('p2iErrorBox')) {
        $('p2iErrorBox').style.display = 'block';
        $('p2iErrorBox').textContent = 'PDF खुल नहीं पाई। कृपया सही PDF चुनें।';
      }
    }
  }

  function renderP2iResults() {
    var grid = $('p2iResultsGrid');
    if (!grid) return;
    var extLbl = (p2iState.format === 'png') ? 'PNG' : 'JPG';
    if ($('p2iResultsSummary')) {
      $('p2iResultsSummary').textContent = p2iState.results.length + ' पेज ' + extLbl + ' में तैयार ✓';
    }
    var html = p2iState.results.map(function (r, idx) {
      return '<div class="bg-white border border-slate-200 rounded-xl p-2 space-y-2 shadow-2xs">' +
        '<div class="bg-slate-100 rounded-lg overflow-hidden flex items-center justify-center h-36 p-1">' +
          '<img src="' + r.url + '" alt="Page ' + r.pageNum + '" class="max-h-full max-w-full object-contain rounded" />' +
        '</div>' +
        '<div class="flex items-center justify-between text-[11px]">' +
          '<span class="font-black text-slate-800">पेज ' + r.pageNum + '</span>' +
          '<span class="font-mono text-slate-500">' + formatKb(r.size) + '</span>' +
        '</div>' +
        '<div class="grid grid-cols-3 gap-1">' +
          '<button type="button" data-p2i-dl="' + idx + '" class="py-1.5 px-1 bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black rounded-lg transition">Save</button>' +
          '<button type="button" data-p2i-print="' + idx + '" class="py-1.5 px-1 bg-brand-600 hover:bg-brand-500 text-white text-[10px] font-black rounded-lg transition">Print</button>' +
          '<button type="button" data-p2i-drop="' + idx + '" class="py-1.5 px-1 bg-purple-600 hover:bg-purple-700 text-white text-[10px] font-black rounded-lg transition">PC</button>' +
        '</div>' +
      '</div>';
    }).join('');
    grid.innerHTML = html;

    grid.querySelectorAll('[data-p2i-dl]').forEach(function (b) {
      b.onclick = function () {
        var item = p2iState.results[parseInt(b.dataset.p2iDl, 10)];
        if (item) triggerBlobDownload(item.blob, item.filename);
      };
    });
    grid.querySelectorAll('[data-p2i-print]').forEach(function (b) {
      b.onclick = function () {
        var item = p2iState.results[parseInt(b.dataset.p2iPrint, 10)];
        if (!item || !global.cyberprintQueueFile) return;
        var mime = (p2iState.format === 'png') ? 'image/png' : 'image/jpeg';
        global.cyberprintQueueFile(new File([item.blob], item.filename, { type: mime }), { paper: 'A4' });
      };
    });
    grid.querySelectorAll('[data-p2i-drop]').forEach(function (b) {
      b.onclick = function () {
        var item = p2iState.results[parseInt(b.dataset.p2iDrop, 10)];
        if (!item || !global.cyberprintDropFile) return;
        var mime = (p2iState.format === 'png') ? 'image/png' : 'image/jpeg';
        global.cyberprintDropFile(new File([item.blob], item.filename, { type: mime }));
      };
    });
    if ($('p2iResultsCard')) $('p2iResultsCard').style.display = 'block';
  }

  async function runP2iConvert() {
    if (!p2iState.file) return;
    var seq = ++p2iState.runSeq;
    var errBox = $('p2iErrorBox');
    var progBox = $('p2iProgressBox');
    var progTxt = $('p2iProgressTxt');
    var runBtn = $('p2iConvertBtn');
    var fmt = $('p2iFormatSelect') ? $('p2iFormatSelect').value : 'jpeg';
    var scale = $('p2iDpiSelect') ? parseFloat($('p2iDpiSelect').value || '2.0833') : 2.0833;
    var pwd = $('p2iPwdInput') ? $('p2iPwdInput').value : '';
    p2iState.format = (fmt === 'png') ? 'png' : 'jpeg';
    p2iState.scale = scale;

    revokeP2iUrls();
    setNoticeText('p2iTruncNote', '');
    if (errBox) errBox.style.display = 'none';
    if ($('p2iResultsCard')) $('p2iResultsCard').style.display = 'none';
    if (progBox) progBox.style.display = 'flex';
    if (progTxt) progTxt.textContent = 'PDF लोड हो रही है...';
    if (runBtn) runBtn.disabled = true;

    try {
      if (!global.pdfjsLib) throw new Error('PDF engine not loaded');
      var doc = p2iState.pdfDoc;
      if (!doc || p2iState.needsPassword) {
        var buf = await p2iState.file.arrayBuffer();
        if (seq !== p2iState.runSeq) return;
        var opts = { data: buf };
        if (pwd) opts.password = pwd;
        var nextDoc = await global.pdfjsLib.getDocument(opts).promise;
        if (seq !== p2iState.runSeq) { destroyPdfDoc(nextDoc); return; }
        if (doc && doc !== nextDoc) destroyPdfDoc(doc);
        doc = nextDoc;
        p2iState.pdfDoc = doc;
      }
      p2iState.needsPassword = false;
      if ($('p2iPwdBox')) $('p2iPwdBox').style.display = 'none';

      var numPages = doc.numPages || 1;
      var total = Math.min(50, numPages);
      if (numPages > 50) setNoticeText('p2iTruncNote', 'नोट: पहले 50 / ' + numPages + ' पेज ही बदले जाएंगे।');
      var maxDim = 3200;
      var mime = (p2iState.format === 'png') ? 'image/png' : 'image/jpeg';
      var ext = (p2iState.format === 'png') ? '.png' : '.jpg';
      var stem = String(p2iState.name || 'document').replace(/\.pdf$/i, '');

      for (var p = 1; p <= total; p++) {
        if (seq !== p2iState.runSeq) return;
        if (progTxt) progTxt.textContent = 'पेज ' + p + '/' + total + ' बदला जा रहा है...';
        var page = await doc.getPage(p);
        var canvas = null;
        try {
          var baseVp = page.getViewport({ scale: 1 });
          var clampedScale = Math.max(0.5, Math.min(scale, maxDim / Math.max(1, baseVp.width, baseVp.height)));
          var vp = page.getViewport({ scale: clampedScale });
          canvas = E.createCanvas(Math.max(1, Math.round(vp.width)), Math.max(1, Math.round(vp.height)));
          var ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvasContext: ctx, viewport: vp }).promise;
          var blob = await E.canvasToBlob(canvas, mime, 0.92);
          if (seq !== p2iState.runSeq) return;
          p2iState.results.push({
            pageNum: p,
            blob: blob,
            url: URL.createObjectURL(blob),
            filename: stem + '_page' + p + ext,
            size: blob.size
          });
        } finally {
          if (canvas) releaseCanvas(canvas);
          if (page && typeof page.cleanup === 'function') { try { page.cleanup(); } catch (_) {} }
        }
      }
      if (progBox) progBox.style.display = 'none';
      if (runBtn) runBtn.disabled = false;
      renderP2iResults();
    } catch (err) {
      if (seq !== p2iState.runSeq) return;
      if (progBox) progBox.style.display = 'none';
      if (runBtn) runBtn.disabled = false;
      if (errBox) {
        errBox.style.display = 'block';
        if (err && err.name === 'PasswordException') {
          p2iState.needsPassword = true;
          if ($('p2iPwdBox')) $('p2iPwdBox').style.display = 'block';
          errBox.textContent = pwd ? 'गलत पासवर्ड! सही पासवर्ड डालें।' : 'यह PDF पासवर्ड से लॉक है। ऊपर पासवर्ड लिखें।';
        } else {
          errBox.textContent = 'Convert नहीं हो सका: ' + (err && err.message ? err.message : err);
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 7. PDF PASSWORD UNLOCK STATE & LOGIC
  // ---------------------------------------------------------------------------
  var unlockState = {
    file: null,
    name: '',
    resultBlob: null,
    resultFile: null,
    resultFilename: '',
    pageCount: 0,
    loadSeq: 0,
    runSeq: 0
  };

  function resetUnlockTool() {
    unlockState.loadSeq++;
    unlockState.runSeq++;
    unlockState = { file: null, name: '', resultBlob: null, resultFile: null, resultFilename: '', pageCount: 0, loadSeq: unlockState.loadSeq, runSeq: unlockState.runSeq };
    if ($('unlockFileInput')) $('unlockFileInput').value = '';
    if ($('unlockEmptyState')) $('unlockEmptyState').style.display = 'block';
    if ($('unlockWorkspace')) $('unlockWorkspace').style.display = 'none';
    if ($('unlockResultCard')) $('unlockResultCard').style.display = 'none';
    if ($('unlockErrorBox')) $('unlockErrorBox').style.display = 'none';
    if ($('unlockProgressBox')) $('unlockProgressBox').style.display = 'none';
    if ($('unlockPasswordInput')) {
      $('unlockPasswordInput').value = '';
      $('unlockPasswordInput').type = 'password';
    }
    if ($('unlockTogglePwdBtn')) $('unlockTogglePwdBtn').textContent = 'देखें';
    if ($('unlockRunBtn')) $('unlockRunBtn').disabled = false;
  }

  async function loadUnlockPdfFile(file) {
    if (!file) return;
    var seq = ++unlockState.loadSeq;
    unlockState.runSeq++;
    if ($('unlockErrorBox')) $('unlockErrorBox').style.display = 'none';
    if ($('unlockResultCard')) $('unlockResultCard').style.display = 'none';
    if ($('unlockProgressBox')) $('unlockProgressBox').style.display = 'none';
    try {
      unlockState.file = file;
      unlockState.name = file.name || 'document.pdf';
      unlockState.resultBlob = null;
      unlockState.resultFile = null;
      if ($('unlockEmptyState')) $('unlockEmptyState').style.display = 'none';
      if ($('unlockWorkspace')) $('unlockWorkspace').style.display = 'block';
      if ($('unlockFileNameTxt')) $('unlockFileNameTxt').textContent = unlockState.name + ' (' + formatKb(file.size) + ')';
      if ($('unlockStatusHint')) $('unlockStatusHint').textContent = 'PDF जांची जा रही है...';

      // Quick probe whether the PDF actually requires a password
      if (global.pdfjsLib) {
        var buf = await file.arrayBuffer();
        if (seq !== unlockState.loadSeq) return;
        var probeDoc = null;
        try {
          probeDoc = await global.pdfjsLib.getDocument({ data: buf }).promise;
          if (seq !== unlockState.loadSeq) return;
          if ($('unlockStatusHint')) $('unlockStatusHint').textContent = 'यह PDF पहले से अनलॉक है (' + (probeDoc.numPages || 1) + ' पेज) — आप चाहें तो फिर भी नई कॉपी बना सकते हैं';
        } catch (probeErr) {
          if (seq !== unlockState.loadSeq) return;
          if (probeErr && probeErr.name === 'PasswordException') {
            if ($('unlockStatusHint')) $('unlockStatusHint').textContent = 'यह PDF पासवर्ड से लॉक है — अनलॉक करने के लिए नीचे पासवर्ड लिखें';
          } else {
            if ($('unlockStatusHint')) $('unlockStatusHint').textContent = 'PDF पढ़ने में दिक्कत आई — फ़ाइल सही होने की जांच करें';
            if ($('unlockErrorBox')) {
              $('unlockErrorBox').style.display = 'block';
              $('unlockErrorBox').textContent = 'यह PDF खुल नहीं सकी: ' + (probeErr && probeErr.message ? probeErr.message : 'कृपया दूसरी PDF चुनें।');
            }
          }
        } finally {
          destroyPdfDoc(probeDoc);
        }
      }
      if ($('unlockPasswordInput')) {
        $('unlockPasswordInput').value = '';
        try { $('unlockPasswordInput').focus(); } catch (_) {}
      }
    } catch (err) {
      if (seq === unlockState.loadSeq && $('unlockErrorBox')) {
        $('unlockErrorBox').style.display = 'block';
        $('unlockErrorBox').textContent = 'PDF फ़ाइल खुल नहीं पाई। कृपया सही PDF चुनें।';
      }
    }
  }

  async function runUnlockPdfTool() {
    if (!unlockState.file) return;
    var seq = ++unlockState.runSeq;
    var pwd = $('unlockPasswordInput') ? $('unlockPasswordInput').value : '';
    var errBox = $('unlockErrorBox');
    var progBox = $('unlockProgressBox');
    var progTxt = $('unlockProgressTxt');
    var runBtn = $('unlockRunBtn');
    if (errBox) errBox.style.display = 'none';
    if ($('unlockResultCard')) $('unlockResultCard').style.display = 'none';
    if (progBox) progBox.style.display = 'flex';
    if (progTxt) progTxt.textContent = 'पासवर्ड जांचा जा रहा है...';
    if (runBtn) runBtn.disabled = true;

    var unlockedDoc = null;
    try {
      if (!global.pdfjsLib) throw new Error('PDF engine not loaded');
      var buf = await unlockState.file.arrayBuffer();
      if (seq !== unlockState.runSeq) return;
      var opts = { data: buf };
      if (pwd) opts.password = pwd;
      unlockedDoc = await global.pdfjsLib.getDocument(opts).promise;
      if (seq !== unlockState.runSeq) return;
      var rebuilt = await E.rebuildUnlockedPdfFromDoc(unlockedDoc, unlockState.name, {
        destroyDoc: true,
        onProgress: function (p, total) {
          if (progTxt) progTxt.textContent = 'पेज अनलॉक हो रहा है (' + p + '/' + total + ')...';
        }
      });
      unlockedDoc = null;
      if (seq !== unlockState.runSeq) return;
      unlockState.resultBlob = rebuilt.blob;
      unlockState.resultFile = rebuilt.file;
      unlockState.resultFilename = rebuilt.name;
      unlockState.pageCount = rebuilt.pageCount;

      if (progBox) progBox.style.display = 'none';
      if (runBtn) runBtn.disabled = false;
      if ($('unlockResultMeta')) {
        var meta = rebuilt.pageCount + ' पेज • ' + formatKb(rebuilt.size) + ' • इमेज PDF (टेक्स्ट कॉपी योग्य नहीं)';
        if (rebuilt.truncated) meta += ' • पहले ' + rebuilt.pageCount + '/' + rebuilt.totalPages + ' पेज';
        $('unlockResultMeta').textContent = meta;
      }
      if ($('unlockResultCard')) $('unlockResultCard').style.display = 'block';
    } catch (err) {
      if (seq !== unlockState.runSeq) return;
      if (progBox) progBox.style.display = 'none';
      if (runBtn) runBtn.disabled = false;
      if (errBox) {
        errBox.style.display = 'block';
        if (err && err.name === 'PasswordException') {
          errBox.textContent = pwd ? 'गलत पासवर्ड! कृपया सही पासवर्ड डालकर दोबारा कोशिश करें।' : 'यह PDF पासवर्ड से लॉक है। कृपया ऊपर पासवर्ड लिखें।';
        } else {
          errBox.textContent = 'PDF अनलॉक नहीं हो सकी: ' + (err && err.message ? err.message : err);
        }
      }
    } finally {
      destroyPdfDoc(unlockedDoc);
    }
  }

  // ---------------------------------------------------------------------------
  // 6. PDF MERGE, REORDER & PAGE EXTRACTOR STATE & LOGIC
  // ---------------------------------------------------------------------------
  var pdfToolsState = {
    pages: [], // { sourceName, pageNum, canvas, thumbUrl, rotationDeg, selected }
    targetMaxKb: 0, // 0 | 200 | 500
    pageMode: 'fit', // 'fit' | 'a4'
    resultBlob: null,
    resultFilename: '',
    resultMeta: '',
    loadSeq: 0
  };

  function renderPdfToolsList() {
    var listEl = $('pdfToolsList');
    if (!listEl) return;
    if (!pdfToolsState.pages.length) {
      if ($('pdfToolsWorkspace')) $('pdfToolsWorkspace').style.display = 'none';
      if ($('pdfToolsEmptyState')) $('pdfToolsEmptyState').style.display = 'block';
      return;
    }
    if ($('pdfToolsEmptyState')) $('pdfToolsEmptyState').style.display = 'none';
    if ($('pdfToolsWorkspace')) $('pdfToolsWorkspace').style.display = 'block';

    var selectedCount = pdfToolsState.pages.filter(function (p) { return p.selected; }).length;
    if ($('pdfToolsCountBadge')) {
      $('pdfToolsCountBadge').textContent = selectedCount + ' / ' + pdfToolsState.pages.length + ' पेज चुने गए';
    }

    listEl.innerHTML = pdfToolsState.pages.map(function (pg, idx) {
      var borderCls = pg.selected ? 'border-indigo-300 bg-white' : 'border-slate-200 bg-slate-50 opacity-65';
      return '<div class="flex items-center gap-2.5 p-2 rounded-xl border ' + borderCls + '">' +
        '<input type="checkbox" data-pdf-sel="' + idx + '" ' + (pg.selected ? 'checked' : '') + ' class="w-4 h-4 accent-indigo-600 shrink-0 cursor-pointer" aria-label="पेज चुनें" />' +
        '<img src="' + esc(pg.thumbUrl) + '" class="w-11 h-14 object-cover rounded-lg border border-slate-200 shrink-0 bg-slate-100" style="transform:rotate(' + pg.rotationDeg + 'deg)" alt="Page" />' +
        '<div class="min-w-0 flex-1">' +
          '<div class="text-xs font-bold text-slate-900 truncate">' + esc(pg.sourceName) + '</div>' +
          '<div class="text-[11px] text-slate-500">पेज #' + pg.pageNum + (pg.rotationDeg ? ' · ' + pg.rotationDeg + '°' : '') + '</div>' +
        '</div>' +
        '<div class="flex items-center gap-1 shrink-0">' +
          '<button type="button" data-pdf-up="' + idx + '" class="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold" ' + (idx === 0 ? 'disabled style="opacity:0.4"' : '') + ' title="ऊपर">↑</button>' +
          '<button type="button" data-pdf-dn="' + idx + '" class="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold" ' + (idx === pdfToolsState.pages.length - 1 ? 'disabled style="opacity:0.4"' : '') + ' title="नीचे">↓</button>' +
          '<button type="button" data-pdf-rot="' + idx + '" class="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 inline-flex items-center justify-center" title="90° घुमाएं">' + btnIconSpan('rotateRight', 'w-3.5 h-3.5') + '</button>' +
          '<button type="button" data-pdf-del="' + idx + '" class="w-7 h-7 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 inline-flex items-center justify-center" title="हटाएं">' + btnIconSpan('trash', 'w-3.5 h-3.5') + '</button>' +
        '</div>' +
      '</div>';
    }).join('');
  }

  async function addPdfToolsFiles(fileList) {
    var seq = ++pdfToolsState.loadSeq;
    var loader = $('pdfToolsLoadingBanner');
    if (loader) loader.style.display = 'flex';
    setNoticeText('pdfToolsTruncNote', '');
    try {
      var files = Array.prototype.slice.call(fileList || []);
      var truncMsgs = [];
      for (var i = 0; i < files.length; i++) {
        var f = files[i];
        var loaded = await E.loadSourcePages(f, { maxPages: 25, destroyDoc: true });
        destroyPdfDoc(loaded.pdfDoc);
        if (seq !== pdfToolsState.loadSeq) {
          loaded.canvases.forEach(releaseCanvas);
          return;
        }
        if (loaded.truncated) truncMsgs.push(f.name + ': पहले 25 / ' + loaded.pageCount + ' पेज');
        loaded.canvases.forEach(function (c, idx) {
          var th = E.stepResizeCanvas(c, 96, Math.max(48, Math.round(96 * (c.height / Math.max(1, c.width)))));
          var thumbUrl = th.toDataURL('image/jpeg', 0.72);
          releaseCanvas(th);
          pdfToolsState.pages.push({
            sourceName: f.name,
            pageNum: idx + 1,
            canvas: c,
            thumbUrl: thumbUrl,
            rotationDeg: 0,
            selected: true
          });
        });
      }
      if (truncMsgs.length) setNoticeText('pdfToolsTruncNote', 'नोट: ' + truncMsgs.join(' • '));
      if ($('pdfToolsResultCard')) $('pdfToolsResultCard').style.display = 'none';
      renderPdfToolsList();
    } catch (err) {
      if (seq === pdfToolsState.loadSeq) alert('फ़ाइल लोड नहीं हो सकी: ' + (err.message || err));
    } finally {
      if (loader && seq === pdfToolsState.loadSeq) loader.style.display = 'none';
    }
  }

  async function buildMergedPdfOutput() {
    var btn = $('pdfToolsBuildBtn');
    if (!btn) return;
    var origHtml = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span class="spin mr-1.5"></span><span>PDF बन रही है...</span>';
    try {
      var res = await E.mergeAndOrganizePdfPages(pdfToolsState.pages, {
        targetMaxKb: pdfToolsState.targetMaxKb,
        pageMode: pdfToolsState.pageMode
      });
      pdfToolsState.resultBlob = toPdfBlob(res.bytes);
      pdfToolsState.resultFilename = 'merged_' + dateStamp() + '.pdf';
      pdfToolsState.resultMeta = res.pageCount + ' पेज PDF · ' + formatKb(pdfToolsState.resultBlob.size);
      if ($('pdfToolsResultMeta')) $('pdfToolsResultMeta').textContent = pdfToolsState.resultMeta;
      if ($('pdfToolsResultCard')) $('pdfToolsResultCard').style.display = 'block';
    } catch (err) {
      alert('PDF नहीं बन सकी: ' + (err.message || err));
    } finally {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  }

  // ---------------------------------------------------------------------------
  // SUB-TOOL NAVIGATION & HTML TEMPLATE INJECTION
  // ---------------------------------------------------------------------------
  function syncEasyBridgeUi() {
    var active = !!(easyBridge && easyBridge.active);
    if ($('toolsEasyReturnBar')) $('toolsEasyReturnBar').style.display = active ? 'flex' : 'none';
    if ($('toolsSubNavStrip')) {
      $('toolsSubNavStrip').style.display = (!active && activeSubTool !== 'hub') ? 'flex' : 'none';
    }
    ['scanEasyDoneBtn', 'idEasyDoneBtn', 'resizerEasyDoneBtn', 'pdfToolsEasyDoneBtn', 'ppEasyDoneBtn', 'saEasyDoneBtn', 'unlockEasyDoneBtn'].forEach(function (btnId) {
      var b = $(btnId);
      if (b) b.style.display = active ? 'flex' : 'none';
    });
    ['scanEasyHideActions', 'idEasyHideActions', 'resizerEasyHideActions', 'pdfToolsEasyHideActions', 'ppEasyHideActions', 'saEasyHideActions', 'unlockEasyHideActions'].forEach(function (wrapId) {
      var w = $(wrapId);
      if (w) w.style.display = active ? 'none' : 'grid';
    });
  }

  function finishEasyBridge(file) {
    var cb = easyBridge.onDone;
    easyBridge.active = false;
    easyBridge.onDone = null;
    syncEasyBridgeUi();
    if (typeof cb === 'function') cb(file || null);
    else if (typeof global.cyberprintReturnEditedFile === 'function') global.cyberprintReturnEditedFile(file || null);
  }

  var _switchingForLive = false;
  function switchSubTool(sub) {
    if (sub === 'live-scanner' || sub === 'live-id' || sub === 'live-single') {
      var launchMode = sub === 'live-id' ? 'id_dual' : (sub === 'live-single' ? 'single_card' : 'doc_a4');
      var targetSub = sub === 'live-scanner' ? 'scanner' : 'id-joiner';
      if (sub === 'live-id') idState.sideMode = 'dual';
      if (sub === 'live-single') idState.sideMode = 'single';
      _switchingForLive = true;
      try {
        switchSubTool(targetSub);
      } finally {
        _switchingForLive = false;
      }
      if (sub === 'live-id' || sub === 'live-single') renderIdJoinerUI();
      openLiveScanner({ mode: launchMode, sourceTool: targetSub });
      return;
    }

    if (!_switchingForLive && liveState.open) {
      stopLiveScanner();
    }

    activeSubTool = sub || 'hub';
    if (activeSubTool !== 'hub') {
      ensureSubToolMounted(activeSubTool);
    }
    var views = ['Hub', 'Scanner', 'Id', 'Resizer', 'Passport', 'SelfAttest', 'Pdf', 'Unlock', 'PdfToImg'];
    var map = {
      'hub': 'Hub',
      'scanner': 'Scanner',
      'id-joiner': 'Id',
      'resizer': 'Resizer',
      'passport': 'Passport',
      'self-attested': 'SelfAttest',
      'pdf-tools': 'Pdf',
      'unlock': 'Unlock',
      'pdf-to-img': 'PdfToImg'
    };
    var targetKey = map[activeSubTool] || 'Hub';

    views.forEach(function (k) {
      var el = $('toolsSub' + k);
      if (el) el.style.display = (k === targetKey) ? 'block' : 'none';
    });

    syncEasyBridgeUi();

    document.querySelectorAll('[data-subtool]').forEach(function (b) {
      var isAct = b.dataset.subtool === activeSubTool;
      b.className = isAct
        ? 'shrink-0 py-1.5 px-2.5 rounded-lg text-[11px] font-black bg-indigo-600 text-white shadow-xs transition tap-tactile whitespace-nowrap inline-flex items-center justify-center gap-1'
        : 'shrink-0 py-1.5 px-2.5 rounded-lg text-[11px] font-bold text-slate-600 hover:bg-slate-100 transition tap-tactile whitespace-nowrap inline-flex items-center justify-center gap-1';
    });

    if (!easyBridge.active) {
      try {
        var url = new URL(window.location);
        if (activeSubTool === 'hub') url.searchParams.set('tool', 'tools');
        else url.searchParams.set('tool', activeSubTool);
        window.history.replaceState({}, '', url);
      } catch (e) {}
    }
  }

  var easyBridge = {
    active: false,
    onDone: null
  };

  // ---------------------------------------------------------------------------
  // WEB-BASED LIVE PREVIEW SCANNER (ID Card Dual, Single Card, Document A4)
  // ---------------------------------------------------------------------------
  var liveScanPrefs = {
    edgeOverlay: true,
    autoCapture: false,
    facingMode: 'environment',
    modes: { scan: 'doc_a4', id: 'id_dual' },
    open: { scan: false, id: false }
  };

  var liveState = {
    open: false,
    mode: 'id_dual',        // 'id_dual' | 'single_card' | 'doc_a4'
    sourceTool: 'scanner',  // 'scanner' | 'id-joiner'
    step: 'front',          // 'front' | 'back' (used in 'id_dual')
    front: null,            // { canvas, corners, autoDetected, confidence }
    docPages: [],           // [{ canvas, corners, autoDetected, confidence }]
    stream: null,
    track: null,
    streamSeq: 0,
    torchSupported: false,
    torchOn: false,
    detectTimer: null,
    rafId: null,
    probeCanvas: null,
    smoothedCorners: null,
    lastConf: 0,
    lastStableCorners: null,
    stableCount: 0,
    lastAutoCapAt: 0,
    capturing: false,
    fallbackActive: false,
    onCaptureToEasyFlow: null
  };

  function liveModeTitle(mode) {
    if (mode === 'id_dual') return 'ID Card (Front + Back)';
    if (mode === 'single_card') return 'Single Card';
    return 'Document (Multi-Page)';
  }

  var _snapAudioCtx = null;
  function playSnapBeep() {
    try {
      var Ctx = global.AudioContext || global.webkitAudioContext;
      if (Ctx) {
        if (!_snapAudioCtx || _snapAudioCtx.state === 'closed') _snapAudioCtx = new Ctx();
        if (_snapAudioCtx.state === 'suspended' && _snapAudioCtx.resume) _snapAudioCtx.resume().catch(function () {});
        var ac = _snapAudioCtx;
        var osc = ac.createOscillator();
        var g = ac.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(920, ac.currentTime);
        g.gain.setValueAtTime(0.14, ac.currentTime);
        g.gain.exponentialRampToValueAtTime(0.005, ac.currentTime + 0.11);
        osc.connect(g);
        g.connect(ac.destination);
        osc.start();
        osc.stop(ac.currentTime + 0.12);
      }
    } catch (_) {}
    if (global.navigator && global.navigator.vibrate) {
      try { global.navigator.vibrate(45); } catch (_) {}
    }
  }

  function triggerLiveShutterFlash() {
    var fl = $('liveScanFlash');
    if (!fl) return;
    fl.style.opacity = '0.75';
    setTimeout(function () {
      if ($('liveScanFlash')) $('liveScanFlash').style.opacity = '0';
    }, 110);
  }

  function syncLivePrefsUi() {
    ['scan', 'id'].forEach(function (prefix) {
      var edgeEl = $(prefix + 'LiveEdgeCheck');
      if (edgeEl) edgeEl.checked = !!liveScanPrefs.edgeOverlay;
      var autoEl = $(prefix + 'LiveAutoCapCheck');
      if (autoEl) autoEl.checked = !!liveScanPrefs.autoCapture;
      var camEl = $(prefix + 'CameraFacingSelect');
      if (camEl) camEl.value = liveScanPrefs.facingMode;
      var modeEl = $(prefix + 'LiveModeSelect');
      if (modeEl) modeEl.value = liveScanPrefs.modes[prefix];
    });
    var autoBtn = $('liveScanAutoBtn');
    var autoLbl = $('liveScanAutoLabel');
    if (autoBtn && autoLbl) {
      autoLbl.textContent = liveScanPrefs.autoCapture ? 'Auto: ON' : 'Auto: OFF';
      autoBtn.className = liveScanPrefs.autoCapture
        ? 'px-2.5 py-1 rounded-full bg-emerald-600 hover:bg-emerald-500 text-[11px] font-black text-white transition inline-flex items-center gap-1'
        : 'px-2.5 py-1 rounded-full bg-white/15 hover:bg-white/25 text-[11px] font-bold text-slate-200 transition inline-flex items-center gap-1';
    }
  }

  function updateLiveModalHud() {
    var subEl = $('liveScanSubtitle');
    if (subEl) subEl.textContent = liveModeTitle(liveState.mode);

    var modeGrp = $('liveScanModeGroup');
    if (modeGrp && typeof modeGrp.querySelectorAll === 'function') {
      modeGrp.querySelectorAll('[data-live-mode]').forEach(function (btn) {
        var active = btn.dataset.liveMode === liveState.mode;
        btn.className = active
          ? 'py-1.5 px-2 rounded-lg text-[11px] font-black bg-indigo-600 text-white transition flex items-center justify-center gap-1'
          : 'py-1.5 px-2 rounded-lg text-[11px] font-bold text-slate-300 hover:text-white transition flex items-center justify-center gap-1';
      });
    }

    var slotBox = $('liveScanSlotBox');
    var doneBtn = $('liveScanDoneBtn');
    var doneLbl = $('liveScanDoneLabel');
    var statusTxt = $('liveScanStatusText');
    var statusDot = $('liveScanStatusDot');

    var locked = !!(liveScanPrefs.edgeOverlay && liveState.smoothedCorners && !E.isFullFrame(liveState.smoothedCorners) && liveState.lastConf >= 0.55);
    if (statusDot) {
      statusDot.className = locked ? 'w-2 h-2 rounded-full bg-emerald-400' : 'w-2 h-2 rounded-full bg-amber-400';
    }

    var shutterCore = $('liveScanShutterCore');
    if (shutterCore) {
      if (liveScanPrefs.autoCapture && liveState.stableCount > 0) {
        shutterCore.className = 'w-full h-full rounded-full bg-emerald-400 shadow-lg border-2 border-slate-900 block transition-colors';
      } else if (locked) {
        shutterCore.className = 'w-full h-full rounded-full bg-emerald-50 shadow-lg border-2 border-emerald-500 block transition-colors';
      } else {
        shutterCore.className = 'w-full h-full rounded-full bg-white shadow-lg border-2 border-slate-900 block transition-colors';
      }
    }

    if (liveState.mode === 'id_dual') {
      if (statusTxt) {
        if (liveState.step === 'front') {
          statusTxt.textContent = locked ? 'Front locked — tap shutter' : 'Step 1/2: Align Front side';
        } else {
          statusTxt.textContent = locked ? 'Back locked — tap shutter' : 'Step 2/2: Flip card to Back side';
        }
      }
      if (slotBox) {
        if (liveState.front && liveState.front.thumbUrl) {
          slotBox.innerHTML =
            '<div class="flex items-center gap-1.5 min-w-0">' +
              '<img src="' + esc(liveState.front.thumbUrl) + '" class="w-10 h-7 object-cover rounded border border-emerald-400 shrink-0" alt="Front" />' +
              '<button type="button" id="liveScanRetakeFrontBtn" class="text-[10px] font-bold text-amber-300 hover:text-amber-200 underline truncate">Retake</button>' +
            '</div>';
          if ($('liveScanRetakeFrontBtn')) {
            $('liveScanRetakeFrontBtn').onclick = function () {
              liveState.front = null;
              liveState.step = 'front';
              liveState.stableCount = 0;
              updateLiveModalHud();
            };
          }
        } else {
          slotBox.innerHTML = '<span id="liveScanSlotHint" class="text-[11px] text-slate-300 font-bold truncate">Step 1/2: Front</span>';
        }
      }
      if (doneBtn) {
        doneBtn.style.display = liveState.front ? 'inline-flex' : 'none';
        if (doneLbl) doneLbl.textContent = 'Front Only';
      }
    } else if (liveState.mode === 'single_card') {
      if (statusTxt) {
        statusTxt.textContent = locked ? 'Card locked — tap shutter' : 'Align Single Card inside box';
      }
      if (slotBox) {
        slotBox.innerHTML = '<span id="liveScanSlotHint" class="text-[11px] text-slate-300 font-bold truncate">Single Card</span>';
      }
      if (doneBtn) doneBtn.style.display = 'none';
    } else {
      var pgCnt = liveState.docPages.length;
      if (statusTxt) {
        statusTxt.textContent = locked
          ? ('Page ' + (pgCnt + 1) + ' locked ✓')
          : ('Document · Page ' + (pgCnt + 1));
      }
      if (slotBox) {
        if (pgCnt > 0) {
          var lastPg = liveState.docPages[pgCnt - 1];
          slotBox.innerHTML =
            '<div class="flex items-center gap-1.5 min-w-0">' +
              (lastPg.thumbUrl ? '<img src="' + esc(lastPg.thumbUrl) + '" class="w-8 h-10 object-cover rounded border border-indigo-400 shrink-0" alt="Page ' + pgCnt + '" />' : '') +
              '<span class="text-[11px] font-black text-indigo-200 truncate">' + pgCnt + ' Page' + (pgCnt > 1 ? 's' : '') + '</span>' +
            '</div>';
        } else {
          slotBox.innerHTML = '<span id="liveScanSlotHint" class="text-[11px] text-slate-300 font-bold truncate">Multi-Page Doc</span>';
        }
      }
      if (doneBtn) {
        doneBtn.style.display = pgCnt > 0 ? 'inline-flex' : 'none';
        if (doneLbl) doneLbl.textContent = 'Done (' + pgCnt + ')';
      }
    }
  }

  function renderLiveOverlay() {
    var canvas = $('liveScanOverlay');
    var video = $('liveScanVideo');
    var vp = $('liveScanViewport');
    if (!canvas || !vp || !liveState.open || typeof canvas.getContext !== 'function') return;

    var dispW = vp.clientWidth || 360;
    var dispH = vp.clientHeight || 480;
    if (canvas.width !== dispW || canvas.height !== dispH) {
      canvas.width = dispW;
      canvas.height = dispH;
    }
    var ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, dispW, dispH);

    var vw = (video && video.videoWidth) ? video.videoWidth : dispW;
    var vh = (video && video.videoHeight) ? video.videoHeight : dispH;
    var scale = Math.min(dispW / Math.max(1, vw), dispH / Math.max(1, vh));
    var dw = vw * scale;
    var dh = vh * scale;
    var dx = (dispW - dw) * 0.5;
    var dy = (dispH - dh) * 0.5;

    var guide = E.getGuideFrameNorm(liveState.mode, dw, dh);
    var gx = dx + guide.left * dw;
    var gy = dy + guide.top * dh;
    var gw = guide.width * dw;
    var gh = guide.height * dh;

    // Dark vignette outside target guide area
    ctx.fillStyle = 'rgba(2, 6, 23, 0.52)';
    ctx.fillRect(0, 0, dispW, gy);
    ctx.fillRect(0, gy + gh, dispW, Math.max(0, dispH - (gy + gh)));
    ctx.fillRect(0, gy, gx, gh);
    ctx.fillRect(gx + gw, gy, Math.max(0, dispW - (gx + gw)), gh);

    // Target mode dashed reticle + bright corner brackets
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 1.5;
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([6, 6]);
    ctx.strokeRect(gx, gy, gw, gh);
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);

    var br = Math.min(22, Math.max(12, Math.min(gw, gh) * 0.14));
    ctx.strokeStyle = (liveState.smoothedCorners && liveState.lastConf >= 0.55) ? '#34d399' : '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(gx, gy + br); ctx.lineTo(gx, gy); ctx.lineTo(gx + br, gy);
    ctx.moveTo(gx + gw - br, gy); ctx.lineTo(gx + gw, gy); ctx.lineTo(gx + gw, gy + br);
    ctx.moveTo(gx + gw, gy + gh - br); ctx.lineTo(gx + gw, gy + gh); ctx.lineTo(gx + gw - br, gy + gh);
    ctx.moveTo(gx + br, gy + gh); ctx.lineTo(gx, gy + gh); ctx.lineTo(gx, gy + gh - br);
    ctx.stroke();

    // Real-time detected quad overlay
    if (liveScanPrefs.edgeOverlay && liveState.smoothedCorners && !E.isFullFrame(liveState.smoothedCorners)) {
      var c = liveState.smoothedCorners;
      var pts = [c.tl, c.tr, c.br, c.bl].map(function (p) {
        return [dx + p[0] * dw, dy + p[1] * dh];
      });
      var isGood = liveState.lastConf >= 0.55;
      ctx.strokeStyle = isGood ? '#10b981' : '#f59e0b';
      ctx.fillStyle = isGood ? 'rgba(16, 185, 129, 0.14)' : 'rgba(245, 158, 11, 0.08)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      ctx.lineTo(pts[1][0], pts[1][1]);
      ctx.lineTo(pts[2][0], pts[2][1]);
      ctx.lineTo(pts[3][0], pts[3][1]);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      pts.forEach(function (pt) {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = isGood ? '#10b981' : '#f59e0b';
        ctx.lineWidth = 2;
        ctx.stroke();
      });
    }
    ctx.restore();
  }

  function lerpCorners(prev, next, alpha) {
    if (!prev || E.isFullFrame(prev)) return E.cloneCorners(next);
    var out = {};
    ['tl', 'tr', 'br', 'bl'].forEach(function (k) {
      out[k] = [
        prev[k][0] + (next[k][0] - prev[k][0]) * alpha,
        prev[k][1] + (next[k][1] - prev[k][1]) * alpha
      ];
    });
    return out;
  }

  function stopLiveCameraStream() {
    liveState.streamSeq++;
    if (liveState.detectTimer) { clearTimeout(liveState.detectTimer); clearInterval(liveState.detectTimer); liveState.detectTimer = null; }
    if (liveState.rafId && typeof global.cancelAnimationFrame === 'function') {
      global.cancelAnimationFrame(liveState.rafId);
      liveState.rafId = null;
    }
    var video = $('liveScanVideo');
    if (video) {
      try { if (typeof video.pause === 'function') video.pause(); } catch (_) {}
      video.srcObject = null;
    }
    if (liveState.stream && typeof liveState.stream.getTracks === 'function') {
      liveState.stream.getTracks().forEach(function (t) {
        try { t.stop(); } catch (_) {}
      });
    }
    liveState.stream = null;
    liveState.track = null;
    liveState.torchSupported = false;
    liveState.torchOn = false;
    if ($('liveScanTorchBtn')) $('liveScanTorchBtn').style.display = 'none';
  }

  function stopLiveScanner() {
    liveState.open = false;
    liveState.capturing = false;
    liveState.onCaptureToEasyFlow = null;
    stopLiveCameraStream();
    var modal = $('liveScannerModal');
    if (modal) modal.style.display = 'none';
  }

  function scheduleNextLiveDetect(delayMs) {
    if (liveState.detectTimer) clearTimeout(liveState.detectTimer);
    if (!liveState.open || liveState.fallbackActive) { liveState.detectTimer = null; return; }
    liveState.detectTimer = setTimeout(detectLiveEdgesTick, delayMs);
  }

  function detectLiveEdgesTick() {
    liveState.detectTimer = null;
    if (!liveState.open || liveState.fallbackActive) return;
    if (liveState.capturing) { scheduleNextLiveDetect(220); return; }
    var video = $('liveScanVideo');
    if (!video || !video.videoWidth || !video.videoHeight || (video.readyState || 0) < 2) {
      scheduleNextLiveDetect(200);
      return;
    }

    if (!liveScanPrefs.edgeOverlay && !liveScanPrefs.autoCapture) {
      liveState.smoothedCorners = null;
      liveState.lastConf = 0;
      liveState.stableCount = 0;
      renderLiveOverlay();
      scheduleNextLiveDetect(450);
      return;
    }

    var t0 = (global.performance && performance.now) ? performance.now() : Date.now();
    var maxDim = 360;
    var sc = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
    var pw = Math.max(64, Math.round(video.videoWidth * sc));
    var ph = Math.max(64, Math.round(video.videoHeight * sc));
    if (!liveState.probeCanvas) liveState.probeCanvas = E.createCanvas(pw, ph);
    if (liveState.probeCanvas.width !== pw || liveState.probeCanvas.height !== ph) {
      liveState.probeCanvas.width = pw;
      liveState.probeCanvas.height = ph;
    }
    var pctx = liveState.probeCanvas.getContext('2d', { willReadFrequently: true });
    pctx.drawImage(video, 0, 0, pw, ph);

    var det = E.detectDocumentCorners(liveState.probeCanvas);
    if (det.detected && !E.isFullFrame(det.corners)) {
      liveState.smoothedCorners = lerpCorners(liveState.smoothedCorners, det.corners, 0.45);
      liveState.lastConf = det.confidence || 0;
      if (liveScanPrefs.autoCapture && Date.now() > liveState.lastAutoCapAt) {
        if (det.confidence >= 0.60 && E.isQuadStable(liveState.lastStableCorners, det.corners, 0.025)) {
          liveState.stableCount++;
        } else {
          liveState.stableCount = 1;
        }
        liveState.lastStableCorners = E.cloneCorners(det.corners);
      } else {
        liveState.stableCount = 0;
      }
    } else {
      liveState.smoothedCorners = null;
      liveState.lastConf = 0;
      liveState.stableCount = 0;
      liveState.lastStableCorners = null;
    }

    updateLiveModalHud();
    renderLiveOverlay();

    if (liveScanPrefs.autoCapture && liveState.stableCount >= 3 && Date.now() > liveState.lastAutoCapAt) {
      liveState.stableCount = 0;
      liveState.lastAutoCapAt = Date.now() + 1400;
      captureLiveFrame();
    }
    var elapsed = ((global.performance && performance.now) ? performance.now() : Date.now()) - t0;
    scheduleNextLiveDetect(Math.max(180, Math.min(900, Math.round(elapsed * 1.5))));
  }

  async function startLiveCameraStream() {
    stopLiveCameraStream();
    var mySeq = liveState.streamSeq;
    liveState.fallbackActive = false;
    var fbBox = $('liveScanFallbackBox');
    var fbReason = $('liveScanFallbackReason');
    if (fbBox) fbBox.style.display = 'none';

    var md = global.navigator && global.navigator.mediaDevices;
    if (global.isSecureContext === false || !md || typeof md.getUserMedia !== 'function') {
      liveState.fallbackActive = true;
      if (fbReason) {
        fbReason.textContent = global.isSecureContext === false
          ? 'Browser live camera needs HTTPS or localhost. Open phone camera app instead.'
          : 'Live camera API unavailable in this browser. Open phone camera app instead.';
      }
      if (fbBox) fbBox.style.display = 'flex';
      return;
    }

    try {
      var stream = await md.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: liveScanPrefs.facingMode },
          width: { ideal: 1920 },
          height: { ideal: 1080 }
        }
      });
      if (!liveState.open || mySeq !== liveState.streamSeq) {
        if (stream && typeof stream.getTracks === 'function') {
          stream.getTracks().forEach(function (t) { try { t.stop(); } catch (_) {} });
        }
        return;
      }
      liveState.stream = stream;
      var tracks = (stream && typeof stream.getVideoTracks === 'function') ? stream.getVideoTracks() : [];
      liveState.track = tracks[0] || null;
      if (liveState.track && typeof liveState.track.getCapabilities === 'function') {
        try {
          var caps = liveState.track.getCapabilities();
          liveState.torchSupported = !!(caps && caps.torch);
        } catch (_) {
          liveState.torchSupported = false;
        }
      }
      if ($('liveScanTorchBtn')) $('liveScanTorchBtn').style.display = liveState.torchSupported ? 'flex' : 'none';

      var video = $('liveScanVideo');
      if (video) {
        video.srcObject = stream;
        if (typeof video.play === 'function') await video.play().catch(function () {});
      }

      if (!liveState.open || mySeq !== liveState.streamSeq) return;
      renderLiveOverlay();
      scheduleNextLiveDetect(220);
    } catch (err) {
      if (mySeq !== liveState.streamSeq) return;
      liveState.fallbackActive = true;
      if (fbReason) {
        fbReason.textContent = 'Camera access denied or busy (' + (err && err.name ? err.name : 'Error') + '). Use your phone camera app instead.';
      }
      if (fbBox) fbBox.style.display = 'flex';
    }
  }

  function makeThumbDataUrl(baseCanvas, corners, aspectHint) {
    var cropped = E.applyCropAndRotate(baseCanvas, corners, 0, { aspectHint: aspectHint || 'auto' });
    var thW = Math.min(160, cropped.width);
    var thH = Math.max(40, Math.round(cropped.height * (thW / Math.max(1, cropped.width))));
    return E.stepResizeCanvas(cropped, thW, thH).toDataURL('image/jpeg', 0.78);
  }

  async function finalizeLiveIdDual(frontCap, backCap) {
    var easyCb = liveState.onCaptureToEasyFlow;
    stopLiveScanner();
    if (typeof easyCb === 'function') {
      var fCrop = E.applyCropAndRotate(frontCap.canvas, frontCap.corners, 0, { aspectHint: 'id_card' });
      var bCrop = backCap ? E.applyCropAndRotate(backCap.canvas, backCap.corners, 0, { aspectHint: 'id_card' }) : null;
      var sheet = E.composeIdCardSheet({
        frontCanvas: fCrop,
        backCanvas: bCrop,
        layout: 'a4_stacked',
        mode: 'magic_color',
        sideMode: bCrop ? 'dual' : 'single',
        preserveAspect: true,
        forPrint: true
      });
      var jb = await E.canvasToJpegBytes(sheet, 0.93);
      var pdfBytes = E.buildPdfFromJpegPages([{ jpegBytes: jb, imgW: sheet.width, imgH: sheet.height, dpi: E.DPI }], { pageMode: 'fit', dpi: E.DPI });
      easyCb([new File([pdfBytes], 'id_card_' + dateStamp() + '.pdf', { type: 'application/pdf' })]);
      return;
    }

    idState.sideMode = backCap ? 'dual' : 'single';
    idState.front = {
      name: 'live_id_front.jpg',
      baseCanvas: frontCap.canvas,
      corners: E.cloneCorners(frontCap.corners),
      rotation: 0,
      autoDetected: frontCap.autoDetected,
      confidence: frontCap.confidence || 0,
      aspectHint: 'id_card',
      cropStatus: (frontCap.autoDetected && !E.isFullFrame(frontCap.corners)) ? 'auto' : 'full',
      fromFrontPdf: false
    };
    if (backCap) {
      idState.back = {
        name: 'live_id_back.jpg',
        baseCanvas: backCap.canvas,
        corners: E.cloneCorners(backCap.corners),
        rotation: 0,
        autoDetected: backCap.autoDetected,
        confidence: backCap.confidence || 0,
        aspectHint: 'id_card',
        cropStatus: (backCap.autoDetected && !E.isFullFrame(backCap.corners)) ? 'auto' : 'full',
        fromFrontPdf: false
      };
    } else {
      idState.back = emptyCardSide();
    }
    if ($('idBackAutoPdfHint')) $('idBackAutoPdfHint').style.display = 'none';
    idState.resultPreviewUrl = '';
    switchSubTool('id-joiner');
    renderIdJoinerUI();
    await generateIdCardOutput();
  }

  function finalizeLiveSingleCard(cardCap) {
    var easyCb = liveState.onCaptureToEasyFlow;
    stopLiveScanner();
    if (typeof easyCb === 'function') {
      openCropModal({
        title: 'Single Card — बॉर्डर सेट करें',
        baseCanvas: cardCap.canvas,
        corners: cardCap.corners,
        rotation: 0,
        enhanceMode: 'magic_color',
        aspectHint: 'id_card',
        autoDetected: cardCap.autoDetected,
        confidence: cardCap.confidence || 0,
        onSave: async function (newCorners, newRot, newAspect) {
          var cropped = E.applyCropAndRotate(cardCap.canvas, newCorners, newRot, { aspectHint: newAspect || 'id_card' });
          var enhanced = E.enhanceDocument(cropped, 'magic_color');
          var blob = await E.canvasToBlob(enhanced, 'image/jpeg', 0.92);
          easyCb([new File([blob], 'card_scan_' + dateStamp() + '.jpg', { type: 'image/jpeg' })]);
        }
      });
      return;
    }

    idState.sideMode = 'single';
    idState.front = {
      name: 'live_single_card.jpg',
      baseCanvas: cardCap.canvas,
      corners: E.cloneCorners(cardCap.corners),
      rotation: 0,
      autoDetected: cardCap.autoDetected,
      confidence: cardCap.confidence || 0,
      aspectHint: 'id_card',
      cropStatus: (cardCap.autoDetected && !E.isFullFrame(cardCap.corners)) ? 'auto' : 'full',
      fromFrontPdf: false
    };
    idState.back = emptyCardSide();
    if ($('idBackAutoPdfHint')) $('idBackAutoPdfHint').style.display = 'none';
    idState.resultPreviewUrl = '';
    switchSubTool('id-joiner');
    renderIdJoinerUI();
    openCropModal({
      title: 'Single Card — Confirm Border',
      baseCanvas: idState.front.baseCanvas,
      corners: idState.front.corners,
      rotation: 0,
      enhanceMode: idState.mode,
      aspectHint: 'id_card',
      autoDetected: idState.front.autoDetected,
      confidence: idState.front.confidence,
      onSave: async function (newCorners, newRot, newAspect) {
        idState.front.corners = newCorners;
        idState.front.rotation = newRot;
        idState.front.aspectHint = newAspect || 'id_card';
        idState.front.cropStatus = E.isFullFrame(newCorners) ? 'full' : 'manual';
        renderIdJoinerUI();
        await generateIdCardOutput();
      }
    });
  }

  async function finalizeLiveDocPages() {
    var easyCb = liveState.onCaptureToEasyFlow;
    var captured = liveState.docPages.slice();
    stopLiveScanner();
    if (!captured.length) return;
    if (typeof easyCb === 'function') {
      if (captured.length === 1) {
        var firstCap = captured[0];
        openCropModal({
          title: 'बॉर्डर ठीक करें',
          baseCanvas: firstCap.canvas,
          corners: firstCap.corners,
          rotation: 0,
          enhanceMode: 'magic_color',
          aspectHint: 'auto',
          autoDetected: firstCap.autoDetected,
          confidence: firstCap.confidence || 0,
          onSave: async function (newCorners, newRot, newAspect) {
            var c = E.applyCropAndRotate(firstCap.canvas, newCorners, newRot, { aspectHint: newAspect || 'auto' });
            var enh = E.enhanceDocument(c, 'magic_color');
            var blob = await E.canvasToBlob(enh, 'image/jpeg', 0.92);
            easyCb([new File([blob], 'doc_scan_' + dateStamp() + '.jpg', { type: 'image/jpeg' })]);
          }
        });
        return;
      }
      var pdfPages = [];
      for (var k = 0; k < captured.length; k++) {
        var cr = E.applyCropAndRotate(captured[k].canvas, captured[k].corners, 0, { aspectHint: 'auto' });
        var en = E.enhanceDocument(cr, 'magic_color');
        var jb = await E.canvasToJpegBytes(en, 0.91);
        pdfPages.push({ jpegBytes: jb, imgW: en.width, imgH: en.height });
      }
      var pdfBytes = E.buildPdfFromJpegPages(pdfPages, { pageMode: 'a4', marginPt: 18 });
      easyCb([new File([pdfBytes], 'scanned_doc_' + dateStamp() + '.pdf', { type: 'application/pdf' })]);
      return;
    }

    captured.forEach(function (item) {
      var pg = {
        id: Math.random().toString(36).slice(2, 9),
        name: 'live_scan_' + (scanState.pages.length + 1) + '.jpg',
        baseCanvas: item.canvas,
        corners: E.cloneCorners(item.corners),
        rotation: 0,
        autoDetected: item.autoDetected,
        confidence: item.confidence || 0,
        aspectHint: 'auto',
        enhancedCanvas: null,
        previewUrl: ''
      };
      processScanPagePreview(pg);
      scanState.pages.push(pg);
    });
    scanState.activeIdx = scanState.pages.length - 1;
    await rebuildScannerOutput();
    switchSubTool('scanner');
    renderScannerUI();
    if (captured.length === 1 && scanState.pages[scanState.activeIdx]) {
      var pgLast = scanState.pages[scanState.activeIdx];
      var idxLast = scanState.activeIdx;
      openCropModal({
        title: 'पेज ' + (idxLast + 1) + ' — बॉर्डर ठीक करें',
        baseCanvas: pgLast.baseCanvas,
        corners: pgLast.corners,
        rotation: 0,
        enhanceMode: scanState.mode,
        aspectHint: 'auto',
        autoDetected: pgLast.autoDetected,
        confidence: pgLast.confidence,
        onSave: async function (newCorners, newRot, newAspect) {
          pgLast.corners = newCorners;
          pgLast.rotation = newRot;
          pgLast.aspectHint = newAspect || 'auto';
          processScanPagePreview(pgLast);
          await rebuildScannerOutput();
          renderScannerUI();
        }
      });
    }
  }

  async function captureLiveFrame() {
    if (!liveState.open || liveState.capturing || liveState.fallbackActive) return;
    var video = $('liveScanVideo');
    if (!video || !video.videoWidth || !video.videoHeight) return;

    liveState.capturing = true;
    try {
      var maxDim = 2000;
      var sc = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
      var cw = Math.max(32, Math.round(video.videoWidth * sc));
      var ch = Math.max(32, Math.round(video.videoHeight * sc));
      var capCanvas = E.createCanvas(cw, ch);
      capCanvas.getContext('2d').drawImage(video, 0, 0, cw, ch);

      playSnapBeep();
      triggerLiveShutterFlash();

      var det = E.detectDocumentCorners(capCanvas);
      var capItem = {
        canvas: capCanvas,
        corners: E.cloneCorners(det.corners),
        autoDetected: !!det.detected,
        confidence: det.confidence || 0
      };

      if (liveState.mode === 'id_dual') {
        capItem.thumbUrl = makeThumbDataUrl(capCanvas, capItem.corners, 'id_card');
        if (liveState.step === 'front') {
          liveState.front = capItem;
          liveState.step = 'back';
          liveState.stableCount = 0;
          liveState.lastAutoCapAt = Date.now() + 1400;
          updateLiveModalHud();
        } else {
          await finalizeLiveIdDual(liveState.front, capItem);
        }
      } else if (liveState.mode === 'single_card') {
        finalizeLiveSingleCard(capItem);
      } else {
        capItem.thumbUrl = makeThumbDataUrl(capCanvas, capItem.corners, 'auto');
        liveState.docPages.push(capItem);
        liveState.stableCount = 0;
        liveState.lastAutoCapAt = Date.now() + 1200;
        updateLiveModalHud();
      }
    } finally {
      liveState.capturing = false;
    }
  }

  function setLiveScannerMode(nextMode) {
    if (nextMode !== 'id_dual' && nextMode !== 'single_card' && nextMode !== 'doc_a4') nextMode = 'doc_a4';
    liveState.mode = nextMode;
    liveState.step = 'front';
    liveState.front = null;
    liveState.docPages = [];
    liveState.smoothedCorners = null;
    liveState.lastStableCorners = null;
    liveState.stableCount = 0;
    updateLiveModalHud();
    renderLiveOverlay();
  }

  function openLiveScanner(opts) {
    opts = opts || {};
    var modal = $('liveScannerModal');
    if (!modal) return;
    initLiveScannerEvents();
    liveState.open = true;
    liveState.onCaptureToEasyFlow = typeof opts.onCaptureToEasyFlow === 'function' ? opts.onCaptureToEasyFlow : null;
    liveState.sourceTool = opts.sourceTool || (activeSubTool === 'id-joiner' ? 'id-joiner' : 'scanner');
    setLiveScannerMode(opts.mode || liveScanPrefs.modes[liveState.sourceTool === 'id-joiner' ? 'id' : 'scan'] || 'doc_a4');
    syncLivePrefsUi();
    modal.style.display = 'flex';
    startLiveCameraStream();
  }

  function advancedSettingsHtml(prefix, defaultMode) {
    return '<div class="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">' +
      '<button type="button" id="' + prefix + 'AdvancedToggleBtn" aria-expanded="false" class="w-full px-3.5 py-3 flex items-center justify-between text-left bg-slate-50 hover:bg-slate-100 transition">' +
        '<span class="inline-flex items-center gap-2 text-xs font-extrabold text-slate-800">' +
          btnIconSpan('sliders', 'w-4 h-4 text-slate-600') +
          '<span>Advanced Settings</span>' +
          '<span class="text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-full">Live Scanner</span>' +
        '</span>' +
        '<span id="' + prefix + 'AdvancedChevron" class="inline-flex items-center text-slate-500 transition-transform duration-200">' + btnIconSpan('chevronDown', 'w-4 h-4', '⌄') + '</span>' +
      '</button>' +
      '<div id="' + prefix + 'AdvancedPanel" style="display:none" class="p-3.5 border-t border-slate-200 space-y-3">' +
        '<button type="button" id="' + prefix + 'OpenLiveScannerBtn" class="w-full py-3 px-3 bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 text-white text-xs font-black rounded-xl shadow-sm flex items-center justify-center gap-2 tap-tactile">' +
          btnIconSpan('camera', 'w-4 h-4') +
          '<span>Open Live Preview Scanner</span>' +
        '</button>' +
        '<div class="grid grid-cols-2 gap-2.5">' +
          '<div>' +
            '<label class="block text-[11px] font-bold text-slate-600 mb-1">Scanner Mode</label>' +
            '<select id="' + prefix + 'LiveModeSelect" class="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold text-slate-800">' +
              '<option value="id_dual"' + (defaultMode === 'id_dual' ? ' selected' : '') + '>ID Card (Front + Back)</option>' +
              '<option value="single_card"' + (defaultMode === 'single_card' ? ' selected' : '') + '>Single Card</option>' +
              '<option value="doc_a4"' + (defaultMode === 'doc_a4' ? ' selected' : '') + '>Document (Multi-Page)</option>' +
            '</select>' +
          '</div>' +
          '<div>' +
            '<label class="block text-[11px] font-bold text-slate-600 mb-1">Camera Lens</label>' +
            '<select id="' + prefix + 'CameraFacingSelect" class="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold text-slate-800">' +
              '<option value="environment" selected>Rear Camera</option>' +
              '<option value="user">Front Camera</option>' +
            '</select>' +
          '</div>' +
        '</div>' +
        '<label class="flex items-center justify-between text-xs font-bold text-slate-700 cursor-pointer">' +
          '<span>Live Edge Detection Overlay</span>' +
          '<input id="' + prefix + 'LiveEdgeCheck" type="checkbox" checked class="w-4 h-4 accent-indigo-600" />' +
        '</label>' +
        '<label class="flex items-center justify-between text-xs font-bold text-slate-700 cursor-pointer">' +
          '<span>Auto-Capture When Edge Steady</span>' +
          '<input id="' + prefix + 'LiveAutoCapCheck" type="checkbox" class="w-4 h-4 accent-indigo-600" />' +
        '</label>' +
      '</div>' +
    '</div>';
  }

  function easyDoneBtnHtml(id) {
    return '<button type="button" id="' + id + '" style="display:none" class="w-full py-3 px-4 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-black rounded-xl shadow-md flex items-center justify-center gap-2 tap-tactile">' +
      btnIconSpan('checkCircle', 'w-4 h-4') +
      '<span>हो गया · आगे बढ़ें ✓</span>' +
    '</button>';
  }

  var SUBTOOL_VIEW_ID = {
    'scanner': 'toolsSubScanner',
    'id-joiner': 'toolsSubId',
    'resizer': 'toolsSubResizer',
    'passport': 'toolsSubPassport',
    'self-attested': 'toolsSubSelfAttest',
    'pdf-tools': 'toolsSubPdf',
    'unlock': 'toolsSubUnlock',
    'pdf-to-img': 'toolsSubPdfToImg'
  };

  function buildToolsMarkup() {
    return '' +
      '<!-- Easy Mode Edit Return Header (visible only when launched from Step 2 Edit) -->' +
      '<div id="toolsEasyReturnBar" style="display:none" class="bg-indigo-50 border border-indigo-200 rounded-2xl p-2.5 items-center justify-between gap-2 shadow-2xs">' +
        '<button type="button" id="toolsEasyBackBtn" class="px-3 py-1.5 bg-white hover:bg-slate-50 border border-indigo-200 text-indigo-700 text-xs font-black rounded-xl inline-flex items-center gap-1.5 tap-tactile">' + btnIconSpan('arrowLeft', 'w-3.5 h-3.5', '←') + '<span>वापस जाएं</span></button>' +
        '<span class="text-xs font-bold text-indigo-950 truncate">एडिट पूरा करके आगे बढ़ें</span>' +
      '</div>' +

      '<!-- Sticky Sub-Tool Pill Switcher (shown inside active tool) -->' +
      '<div id="toolsSubNavStrip" style="display:none" class="bg-white border border-slate-200 rounded-2xl p-1.5 flex items-center gap-1 shadow-xs overflow-x-auto no-scrollbar">' +
        '<button type="button" id="toolsBackHubBtn" class="px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-slate-500 hover:bg-slate-100 shrink-0 inline-flex items-center justify-center" aria-label="पीछे जाएं">' + btnIconSpan('arrowLeft', 'w-4 h-4', '←') + '</button>' +
        '<button type="button" data-subtool="passport">' + btnIconSpan('passport', 'w-3.5 h-3.5') + '<span>पासपोर्ट</span></button>' +
        '<button type="button" data-subtool="self-attested">' + btnIconSpan('selfAttest', 'w-3.5 h-3.5') + '<span>Self Attest</span></button>' +
        '<button type="button" data-subtool="pdf-tools">' + btnIconSpan('mergePdf', 'w-3.5 h-3.5') + '<span>PDF टूल्स</span></button>' +
        '<button type="button" data-subtool="unlock">' + btnIconSpan('shieldLock', 'w-3.5 h-3.5') + '<span>अनलॉक</span></button>' +
        '<button type="button" data-subtool="pdf-to-img">' + btnIconSpan('fileImage', 'w-3.5 h-3.5') + '<span>PDF→JPG</span></button>' +
        '<button type="button" data-subtool="scanner">' + btnIconSpan('docScan', 'w-3.5 h-3.5') + '<span>स्कैनर</span></button>' +
        '<button type="button" data-subtool="id-joiner">' + btnIconSpan('idCardPair', 'w-3.5 h-3.5') + '<span>ID Card</span></button>' +
        '<button type="button" data-subtool="resizer">' + btnIconSpan('resizer', 'w-3.5 h-3.5') + '<span>KB साइज़</span></button>' +
      '</div>' +

      '<!-- HUB VIEW -->' +
      '<div id="toolsSubHub" class="space-y-3 step-enter">' +
        '<div class="bg-gradient-to-r from-indigo-600 to-blue-600 rounded-2xl p-4 text-white shadow-sm text-center">' +
          '<div class="inline-flex items-center gap-1.5 bg-white/20 px-2.5 py-0.5 rounded-full text-[11px] font-bold mb-1">' + btnIconSpan('toolsSpark', 'w-3.5 h-3.5') + '<span>स्मार्ट टूल्स</span></div>' +
          '<h2 class="text-base font-black">फोटो, Self-Attest, PDF व स्कैन टूल्स</h2>' +
          '<p class="text-xs text-indigo-100 mt-0.5">अपने फ़ोन पर तैयार करें — सेव करें या काउंटर पर प्रिंट भेजें</p>' +
        '</div>' +

        '<div class="space-y-2.5">' +
          '<button type="button" data-open-sub="passport" class="w-full bg-white hover:border-blue-400 border-2 border-slate-200 rounded-2xl p-4 text-left shadow-xs flex items-center justify-between gap-3 transition tap-tactile">' +
            '<div class="flex items-center gap-3">' +
              '<div class="w-12 h-12 rounded-2xl bg-sky-50 text-sky-600 border border-sky-100 flex items-center justify-center shrink-0">' + iconSvg('passport', 'w-6 h-6') + '</div>' +
              '<div>' +
                '<div class="text-sm font-black text-slate-900">पासपोर्ट व स्टैम्प Photo शीट</div>' +
                '<div class="text-xs text-slate-500 mt-0.5">4×6 या A4 शीट पर फोटो बनाएं • नाम/तारीख पट्टी भी जोड़ें</div>' +
              '</div>' +
            '</div>' +
            '<span class="text-sky-600 shrink-0 inline-flex items-center">' + btnIconSpan('arrowRight', 'w-4 h-4', '→') + '</span>' +
          '</button>' +

          '<button type="button" data-open-sub="self-attested" class="w-full bg-white hover:border-violet-400 border-2 border-slate-200 rounded-2xl p-4 text-left shadow-xs flex items-center justify-between gap-3 transition tap-tactile">' +
            '<div class="flex items-center gap-3">' +
              '<div class="w-12 h-12 rounded-2xl bg-violet-50 text-violet-600 border border-violet-100 flex items-center justify-center shrink-0">' + iconSvg('selfAttest', 'w-6 h-6') + '</div>' +
              '<div>' +
                '<div class="text-sm font-black text-slate-900">Self-Attested फोटो मेकर</div>' +
                '<div class="text-xs text-slate-500 mt-0.5">फोटो पर उँगली से साइन व तारीख जोड़कर फॉर्म के लिए सेव करें</div>' +
              '</div>' +
            '</div>' +
            '<span class="text-violet-600 shrink-0 inline-flex items-center">' + btnIconSpan('arrowRight', 'w-4 h-4', '→') + '</span>' +
          '</button>' +

          '<button type="button" data-open-sub="pdf-tools" class="w-full bg-white hover:border-rose-400 border-2 border-slate-200 rounded-2xl p-4 text-left shadow-xs flex items-center justify-between gap-3 transition tap-tactile">' +
            '<div class="flex items-center gap-3">' +
              '<div class="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 border border-rose-100 flex items-center justify-center shrink-0">' + iconSvg('mergePdf', 'w-6 h-6') + '</div>' +
              '<div>' +
                '<div class="text-sm font-black text-slate-900">PDF जोड़ें, घुमाएं व अलग करें</div>' +
                '<div class="text-xs text-slate-500 mt-0.5">कई PDF/फोटो को 1 PDF बनाएं या मनचाहे पेज निकालें</div>' +
              '</div>' +
            '</div>' +
            '<span class="text-rose-600 shrink-0 inline-flex items-center">' + btnIconSpan('arrowRight', 'w-4 h-4', '→') + '</span>' +
          '</button>' +

          '<button type="button" data-open-sub="unlock" class="w-full bg-white hover:border-amber-400 border-2 border-slate-200 rounded-2xl p-4 text-left shadow-xs flex items-center justify-between gap-3 transition tap-tactile">' +
            '<div class="flex items-center gap-3">' +
              '<div class="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 border border-amber-100 flex items-center justify-center shrink-0">' + iconSvg('shieldLock', 'w-6 h-6') + '</div>' +
              '<div>' +
                '<div class="text-sm font-black text-slate-900">PDF पासवर्ड हटाएं (Unlock PDF)</div>' +
                '<div class="text-xs text-slate-500 mt-0.5">आधार, बैंक स्टेटमेंट या लॉक PDF का पासवर्ड हमेशा के लिए हटाएं</div>' +
              '</div>' +
            '</div>' +
            '<span class="text-amber-600 shrink-0 inline-flex items-center">' + btnIconSpan('arrowRight', 'w-4 h-4', '→') + '</span>' +
          '</button>' +

          '<button type="button" data-open-sub="pdf-to-img" class="w-full bg-white hover:border-teal-400 border-2 border-slate-200 rounded-2xl p-4 text-left shadow-xs flex items-center justify-between gap-3 transition tap-tactile">' +
            '<div class="flex items-center gap-3">' +
              '<div class="w-12 h-12 rounded-2xl bg-teal-50 text-teal-600 border border-teal-100 flex items-center justify-center shrink-0">' + iconSvg('fileImage', 'w-6 h-6') + '</div>' +
              '<div>' +
                '<div class="text-sm font-black text-slate-900">PDF से JPG / PNG बनाएं</div>' +
                '<div class="text-xs text-slate-500 mt-0.5">PDF के हर पेज को हाई-क्वालिटी JPG या PNG इमेज में बदलें</div>' +
              '</div>' +
            '</div>' +
            '<span class="text-teal-600 shrink-0 inline-flex items-center">' + btnIconSpan('arrowRight', 'w-4 h-4', '→') + '</span>' +
          '</button>' +

          '<button type="button" data-open-sub="scanner" class="w-full bg-white hover:border-indigo-400 border-2 border-slate-200 rounded-2xl p-4 text-left shadow-xs flex items-center justify-between gap-3 transition tap-tactile">' +
            '<div class="flex items-center gap-3">' +
              '<div class="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 border border-indigo-100 flex items-center justify-center shrink-0">' + iconSvg('docScan', 'w-6 h-6') + '</div>' +
              '<div>' +
                '<div class="text-sm font-black text-slate-900">डॉक्यूमेंट स्कैन व PDF बनाएं</div>' +
                '<div class="text-xs text-slate-500 mt-0.5">फ़ोटो अपने आप सीधा व साफ़ होगा, कई पेज की PDF बनाएं</div>' +
              '</div>' +
            '</div>' +
            '<span class="text-indigo-600 shrink-0 inline-flex items-center">' + btnIconSpan('arrowRight', 'w-4 h-4', '→') + '</span>' +
          '</button>' +

          '<button type="button" data-open-sub="id-joiner" class="w-full bg-white hover:border-blue-400 border-2 border-slate-200 rounded-2xl p-4 text-left shadow-xs flex items-center justify-between gap-3 transition tap-tactile">' +
            '<div class="flex items-center gap-3">' +
              '<div class="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center shrink-0">' + iconSvg('idCardPair', 'w-6 h-6') + '</div>' +
              '<div>' +
                '<div class="text-sm font-black text-slate-900">आधार / ID Card जोड़ें</div>' +
                '<div class="text-xs text-slate-500 mt-0.5">A4 ज़ेरॉक्स या PVC साइज़ में सेट करें • 2-पेज PDF भी चलेगी</div>' +
              '</div>' +
            '</div>' +
            '<span class="text-blue-600 shrink-0 inline-flex items-center">' + btnIconSpan('arrowRight', 'w-4 h-4', '→') + '</span>' +
          '</button>' +

          '<button type="button" data-open-sub="resizer" class="w-full bg-white hover:border-emerald-400 border-2 border-slate-200 rounded-2xl p-4 text-left shadow-xs flex items-center justify-between gap-3 transition tap-tactile">' +
            '<div class="flex items-center gap-3">' +
              '<div class="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center shrink-0">' + iconSvg('resizer', 'w-6 h-6') + '</div>' +
              '<div>' +
                '<div class="text-sm font-black text-slate-900">सरकारी फ़ॉर्म Photo व KB साइज़</div>' +
                '<div class="text-xs text-slate-500 mt-0.5">SSC/UPSC Photo, साइन और PDF को सही KB में सेट करें</div>' +
              '</div>' +
            '</div>' +
            '<span class="text-emerald-600 shrink-0 inline-flex items-center">' + btnIconSpan('arrowRight', 'w-4 h-4', '→') + '</span>' +
          '</button>' +
        '</div>' +

        '<div class="flex items-center justify-center gap-1.5 text-[11px] text-slate-400 font-medium pt-1">' +
          btnIconSpan('shieldLock', 'w-3.5 h-3.5 text-slate-400') + '<span>सारा काम आपके फ़ोन पर होता है — फ़ाइल कहीं सेव नहीं होती</span>' +
        '</div>' +
      '</div>' +

      '<!-- Lazy Sub-Tool Containers (populated & wired on first open) -->' +
      '<div id="toolsSubScanner" style="display:none" class="space-y-3.5 step-enter"></div>' +
      '<div id="toolsSubId" style="display:none" class="space-y-3.5 step-enter"></div>' +
      '<div id="toolsSubResizer" style="display:none" class="space-y-3.5 step-enter"></div>' +
      '<div id="toolsSubPassport" style="display:none" class="space-y-3.5 step-enter"></div>' +
      '<div id="toolsSubSelfAttest" style="display:none" class="space-y-3.5 step-enter"></div>' +
      '<div id="toolsSubPdf" style="display:none" class="space-y-3.5 step-enter"></div>' +
      '<div id="toolsSubUnlock" style="display:none" class="space-y-3.5 step-enter"></div>' +
      '<div id="toolsSubPdfToImg" style="display:none" class="space-y-3.5 step-enter"></div>';
  }

  function _filterCardsHtml(attrName) {
    return SCAN_MODE_OPTIONS.map(function (m) {
      return '<button type="button" ' + attrName + '="' + m.key + '" class="p-2.5 rounded-xl border border-slate-200 bg-white text-left transition tap-tactile flex items-center gap-2">' +
        '<span class="w-7 h-7 rounded-lg border ' + m.iconCls + ' inline-flex items-center justify-center shrink-0">' + iconSvg(m.iconKey, 'w-4 h-4') + '</span>' +
        '<span class="min-w-0">' +
          '<span class="block text-xs font-extrabold text-slate-900 leading-tight">' + esc(m.title) + '</span>' +
          '<span class="block text-[10px] text-slate-500 mt-0.5 leading-tight">' + esc(m.desc) + '</span>' +
        '</span>' +
      '</button>';
    }).join('');
  }

  function _presetOptionsHtml() {
    return '<optgroup label="मनपसंद साइज़">' +
        '<option value="custom">कस्टम साइज़ — अपना KB व पिक्सेल चुनें</option>' +
      '</optgroup>' +
      '<optgroup label="SSC फ़ॉर्म">' +
        '<option value="ssc_photo" selected>SSC — पासपोर्ट Photo (20–50 KB)</option>' +
        '<option value="ssc_sign">SSC — सिग्नेचर (10–20 KB)</option>' +
      '</optgroup>' +
      '<optgroup label="UPSC फ़ॉर्म">' +
        '<option value="upsc_photo">UPSC — Photo (20–300 KB)</option>' +
        '<option value="upsc_sign">UPSC — सिग्नेचर (20–300 KB)</option>' +
      '</optgroup>' +
      '<optgroup label="रेलवे (RRB)">' +
        '<option value="rrb_photo">रेलवे — Photo (20–50 KB)</option>' +
        '<option value="rrb_sign">रेलवे — सिग्नेचर (10–20 KB)</option>' +
      '</optgroup>' +
      '<optgroup label="पुलिस भर्ती">' +
        '<option value="police_photo">पुलिस भर्ती — Photo (20–50 KB)</option>' +
        '<option value="police_sign">पुलिस भर्ती — सिग्नेचर (10–20 KB)</option>' +
      '</optgroup>' +
      '<optgroup label="NTA (NEET / JEE / CUET)">' +
        '<option value="nta_photo">NTA — Photo (10–200 KB)</option>' +
        '<option value="nta_sign">NTA — सिग्नेचर (4–30 KB)</option>' +
      '</optgroup>' +
      '<optgroup label="सर्टिफ़िकेट व PDF">' +
        '<option value="doc_pdf_100kb">जाति / निवास / आय प्रमाण पत्र (PDF &lt; 100 KB)</option>' +
        '<option value="doc_pdf_200kb">मार्कशीट / डॉक्यूमेंट (PDF &lt; 200 KB)</option>' +
      '</optgroup>';
  }

  var SUBTOOL_BUILDERS = {
    'scanner': function () {
      return '<div id="scanLoadingBanner" style="display:none" class="bg-indigo-50 border border-indigo-200 text-indigo-800 rounded-xl p-3 text-xs font-bold items-center gap-2">' +
          '<span class="spin border-indigo-400 border-t-indigo-700"></span><span>पेज साफ़ और सीधा हो रहा है...</span>' +
        '</div>' +
        '<div id="scanTruncNote" style="display:none" class="bg-amber-50 border border-amber-200 text-amber-800 rounded-xl px-3 py-2 text-[11px] font-bold"></div>' +

        '<div id="scanEmptyState" class="bg-white border-2 border-dashed border-indigo-300 rounded-2xl p-6 text-center space-y-3 shadow-xs">' +
          '<div class="w-14 h-14 rounded-2xl bg-indigo-50 text-indigo-600 border border-indigo-100 flex items-center justify-center mx-auto">' + iconSvg('docScan', 'w-7 h-7') + '</div>' +
          '<div>' +
            '<h3 class="text-base font-black text-slate-900">डॉक्यूमेंट स्कैन करें</h3>' +
            '<p class="text-xs text-slate-500 mt-0.5">कैमरे से Photo खींचें या गैलरी से PDF / Photo चुनें</p>' +
          '</div>' +
          '<div class="grid grid-cols-2 gap-2.5 pt-1">' +
            '<button type="button" id="scanCameraBtn" class="py-3 px-3 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black rounded-xl shadow-sm flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('camera', 'w-4 h-4') + '<span>कैमरा खोलें</span></button>' +
            '<button type="button" id="scanGalleryBtn" class="py-3 px-3 bg-slate-800 hover:bg-slate-700 text-white text-xs font-black rounded-xl shadow-sm flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('folderOpen', 'w-4 h-4') + '<span>गैलरी / PDF</span></button>' +
          '</div>' +
        '</div>' +
        '<input id="scanCameraInput" type="file" accept="image/*" capture="environment" class="hidden" />' +
        '<input id="scanFileInput" type="file" accept="image/*,application/pdf" multiple class="hidden" />' +

        '<div id="scanWorkspace" style="display:none" class="space-y-3">' +
          '<div class="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xs space-y-2.5">' +
            '<div class="flex items-center justify-between">' +
              '<span id="scanActivePageBadge" class="text-xs font-black text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 rounded-full">पेज 1 / 1</span>' +
              '<button type="button" id="scanCropActiveBtn" class="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl shadow-2xs transition tap-tactile inline-flex items-center gap-1.5">' + btnIconSpan('crop', 'w-3.5 h-3.5') + '<span>बॉर्डर / घुमाएं</span></button>' +
            '</div>' +
            '<div class="bg-slate-900 rounded-xl p-2.5 flex items-center justify-center min-h-[220px] max-h-80 overflow-hidden">' +
              '<img id="scanActivePreviewImg" class="max-h-72 max-w-full object-contain rounded shadow" alt="Scanned Page Preview" />' +
            '</div>' +
            '<div id="scanPagesStrip" class="flex items-center gap-2 overflow-x-auto pb-1"></div>' +
            '<div class="grid grid-cols-2 gap-2 pt-1 border-t border-slate-100">' +
              '<button type="button" id="scanAddCamBtn" class="py-2 px-3 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold rounded-xl transition flex items-center justify-center gap-1.5">' + btnIconSpan('camera', 'w-3.5 h-3.5') + '<span>और Photo खींचें</span></button>' +
              '<button type="button" id="scanAddFileBtn" class="py-2 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition flex items-center justify-center gap-1.5">' + btnIconSpan('plus', 'w-3.5 h-3.5') + '<span>और पेज जोड़ें</span></button>' +
            '</div>' +
          '</div>' +

          '<div class="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xs space-y-2">' +
            '<div class="text-xs font-bold text-slate-700 uppercase tracking-wider">स्कैन कैसा दिखे</div>' +
            '<div id="scanFilterGroup" class="grid grid-cols-2 gap-2">' + _filterCardsHtml('data-scan-mode') + '</div>' +
          '</div>' +

          '<div class="bg-emerald-50 border-2 border-emerald-300 rounded-2xl p-4 space-y-2.5 shadow-xs">' +
            '<div class="flex items-center justify-between">' +
              '<span class="inline-flex items-center gap-1.5 text-xs font-black text-emerald-900">' + btnIconSpan('checkCircle', 'w-4 h-4 text-emerald-600') + '<span>स्कैन तैयार है</span></span>' +
              '<span id="scanOutputSummary" class="text-[11px] font-bold bg-white text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-full">1 पेज PDF</span>' +
            '</div>' +
            '<div class="grid grid-cols-2 gap-2">' +
              '<button type="button" id="scanDownloadPdfBtn" class="py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-xl shadow-xs flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('download', 'w-4 h-4') + '<span>PDF डाउनलोड</span></button>' +
              '<button type="button" id="scanDownloadJpgBtn" class="py-2.5 px-3 bg-white hover:bg-slate-50 border border-emerald-300 text-emerald-800 text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('fileGeneric', 'w-4 h-4') + '<span>JPEG डाउनलोड</span></button>' +
            '</div>' +
            '<div id="scanEasyHideActions" class="grid grid-cols-2 gap-2">' +
              '<button type="button" id="scanSendPrintBtn" class="py-2.5 px-3 bg-brand-600 hover:bg-brand-500 text-white text-xs font-black rounded-xl shadow-xs flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('print', 'w-4 h-4') + '<span>प्रिंट भेजें</span></button>' +
              '<button type="button" id="scanSendDropBtn" class="py-2.5 px-3 bg-purple-600 hover:bg-purple-700 text-white text-xs font-black rounded-xl shadow-xs flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('sendPc', 'w-4 h-4') + '<span>PC में भेजें</span></button>' +
            '</div>' +
            easyDoneBtnHtml('scanEasyDoneBtn') +
          '</div>' +
        '</div>' +
        advancedSettingsHtml('scan', 'doc_a4');
    },

    'id-joiner': function () {
      return '<div id="idLoadingBanner" style="display:none" class="bg-indigo-50 border border-indigo-200 text-indigo-800 rounded-xl p-3 text-xs font-bold items-center gap-2">' +
          '<span class="spin border-indigo-400 border-t-indigo-700"></span><span>ID Card तैयार हो रहा है...</span>' +
        '</div>' +

        '<div class="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xs space-y-3">' +
          '<div class="grid grid-cols-2 gap-2">' +
            '<button type="button" id="idModeDualBtn" class="p-2.5 rounded-xl border-2 border-indigo-600 bg-indigo-50 text-left transition tap-tactile flex items-center gap-2">' +
              '<span class="w-7 h-7 rounded-lg bg-blue-100 text-blue-700 inline-flex items-center justify-center shrink-0">' + iconSvg('idCardPair', 'w-4 h-4') + '</span>' +
              '<span class="min-w-0">' +
                '<span class="block text-xs font-black text-slate-900">दोनों साइड</span>' +
                '<span class="block text-[10px] text-slate-500">Aadhaar, Voter, DL</span>' +
              '</span>' +
            '</button>' +
            '<button type="button" id="idModeSingleBtn" class="p-2.5 rounded-xl border border-slate-200 bg-white text-left transition tap-tactile flex items-center gap-2">' +
              '<span class="w-7 h-7 rounded-lg bg-slate-100 text-slate-700 inline-flex items-center justify-center shrink-0">' + iconSvg('idCard', 'w-4 h-4') + '</span>' +
              '<span class="min-w-0">' +
                '<span class="block text-xs font-black text-slate-900">एक साइड</span>' +
                '<span class="block text-[10px] text-slate-500">PAN, सर्टिफ़िकेट</span>' +
              '</span>' +
            '</button>' +
          '</div>' +

          '<label class="flex items-center justify-between bg-indigo-50/70 border border-indigo-200/80 px-3 py-2 rounded-xl text-xs cursor-pointer select-none gap-2">' +
            '<div class="flex items-center gap-2 min-w-0">' +
              '<span class="w-7 h-7 rounded-lg bg-white border border-indigo-200 text-indigo-600 inline-flex items-center justify-center shrink-0">' + iconSvg('sparkles', 'w-4 h-4') + '</span>' +
              '<div class="min-w-0"><span class="font-bold text-indigo-950 block">बॉर्डर अपने आप काटें</span><div class="text-[10px] text-indigo-700/80">फ़ोटो से फ़ालतू हिस्सा अपने आप हटेगा</div></div>' +
            '</div>' +
            '<input type="checkbox" id="idAutoCropCheck" checked class="w-4 h-4 rounded text-indigo-600 border-slate-300 shrink-0" />' +
          '</label>' +

          '<!-- Front Side -->' +
          '<div class="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">' +
            '<div id="idFrontTitle" class="text-xs font-bold text-slate-800">1. सामने का हिस्सा</div>' +
            '<div class="grid grid-cols-2 gap-2">' +
              '<button type="button" id="idFrontCamBtn" class="py-2 px-2 bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-700 text-xs font-bold rounded-lg transition inline-flex items-center justify-center gap-1.5">' + btnIconSpan('camera', 'w-3.5 h-3.5') + '<span>कैमरा</span></button>' +
              '<button type="button" id="idFrontFileBtn" class="py-2 px-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg transition inline-flex items-center justify-center gap-1.5">' + btnIconSpan('folderOpen', 'w-3.5 h-3.5') + '<span>गैलरी / PDF</span></button>' +
            '</div>' +
            '<input id="idFrontCamInput" type="file" accept="image/*" capture="environment" class="hidden" />' +
            '<input id="idFrontFileInput" type="file" accept="image/*,application/pdf" class="hidden" />' +
            '<div id="idFrontStatusBar" style="display:none" class="pt-2 border-t border-slate-200 flex items-center justify-between gap-2">' +
              '<div class="flex items-center gap-2 min-w-0">' +
                '<canvas id="idFrontThumb" width="72" height="46" class="rounded border border-slate-300 bg-white shrink-0"></canvas>' +
                '<div class="min-w-0">' +
                  '<div id="idFrontName" class="text-[11px] font-bold text-slate-800 truncate">front</div>' +
                  '<span id="idFrontBadge" class="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">ऑटो</span>' +
                '</div>' +
              '</div>' +
              '<div class="flex items-center gap-1 shrink-0">' +
                '<button type="button" id="idFrontCropBtn" class="px-2.5 py-1.5 bg-white border border-indigo-200 text-indigo-700 rounded-lg text-[11px] font-bold inline-flex items-center gap-1">' + btnIconSpan('crop', 'w-3.5 h-3.5') + '<span>क्रॉप</span></button>' +
                '<button type="button" id="idFrontClearBtn" class="w-7 h-7 bg-white border border-slate-200 text-rose-500 rounded-lg text-xs font-bold inline-flex items-center justify-center" aria-label="हटाएं">' + btnIconSpan('trash', 'w-3.5 h-3.5', '×') + '</button>' +
              '</div>' +
            '</div>' +
          '</div>' +

          '<!-- Back Side -->' +
          '<div id="idBackCardBox" class="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">' +
            '<div class="flex items-center justify-between gap-2">' +
              '<span class="text-xs font-bold text-slate-800">2. पीछे का हिस्सा</span>' +
              '<span id="idBackAutoPdfHint" style="display:none" class="text-[10px] font-bold bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full items-center gap-1">' + btnIconSpan('checkCircle', 'w-3 h-3') + '<span>PDF पेज 2 जुड़ गया</span></span>' +
            '</div>' +
            '<div class="grid grid-cols-2 gap-2">' +
              '<button type="button" id="idBackCamBtn" class="py-2 px-2 bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-700 text-xs font-bold rounded-lg transition inline-flex items-center justify-center gap-1.5">' + btnIconSpan('camera', 'w-3.5 h-3.5') + '<span>कैमरा</span></button>' +
              '<button type="button" id="idBackFileBtn" class="py-2 px-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg transition inline-flex items-center justify-center gap-1.5">' + btnIconSpan('folderOpen', 'w-3.5 h-3.5') + '<span>गैलरी / PDF</span></button>' +
            '</div>' +
            '<input id="idBackCamInput" type="file" accept="image/*" capture="environment" class="hidden" />' +
            '<input id="idBackFileInput" type="file" accept="image/*,application/pdf" class="hidden" />' +
            '<div id="idBackStatusBar" style="display:none" class="pt-2 border-t border-slate-200 flex items-center justify-between gap-2">' +
              '<div class="flex items-center gap-2 min-w-0">' +
                '<canvas id="idBackThumb" width="72" height="46" class="rounded border border-slate-300 bg-white shrink-0"></canvas>' +
                '<div class="min-w-0">' +
                  '<div id="idBackName" class="text-[11px] font-bold text-slate-800 truncate">back</div>' +
                  '<span id="idBackBadge" class="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">ऑटो</span>' +
                '</div>' +
              '</div>' +
              '<div class="flex items-center gap-1 shrink-0">' +
                '<button type="button" id="idBackCropBtn" class="px-2.5 py-1.5 bg-white border border-indigo-200 text-indigo-700 rounded-lg text-[11px] font-bold inline-flex items-center gap-1">' + btnIconSpan('crop', 'w-3.5 h-3.5') + '<span>क्रॉप</span></button>' +
                '<button type="button" id="idBackClearBtn" class="w-7 h-7 bg-white border border-slate-200 text-rose-500 rounded-lg text-xs font-bold inline-flex items-center justify-center" aria-label="हटाएं">' + btnIconSpan('trash', 'w-3.5 h-3.5', '×') + '</button>' +
              '</div>' +
            '</div>' +
          '</div>' +

          '<div>' +
            '<label class="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">A4 पेज पर कैसे लगाएं</label>' +
            '<select id="idLayoutSelect" class="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800">' +
              '<option value="a4_stacked">A4 पेज — ऊपर और नीचे</option>' +
              '<option value="a4_side_by_side">A4 पेज — अगल-बगल</option>' +
              '<option value="pvc_fold">PVC पॉकेट कार्ड साइज़</option>' +
            '</select>' +
          '</div>' +

          '<div>' +
            '<label class="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">कार्ड कैसा दिखे</label>' +
            '<div id="idFilterGroup" class="grid grid-cols-2 gap-2">' + _filterCardsHtml('data-id-mode') + '</div>' +
          '</div>' +

          '<button type="button" id="idJoinBtn" class="w-full py-3.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-black rounded-2xl shadow-md transition flex items-center justify-center gap-2 tap-tactile">' +
            btnIconSpan('idCardPair', 'w-4 h-4') + '<span>ID Card तैयार करें</span>' +
          '</button>' +
        '</div>' +

        advancedSettingsHtml('id', 'id_dual') +

        '<div id="idResultCard" style="display:none" class="bg-emerald-50 border-2 border-emerald-300 rounded-2xl p-4 space-y-3 shadow-xs">' +
          '<div class="inline-flex items-center gap-1.5 text-xs font-black text-emerald-900">' + btnIconSpan('checkCircle', 'w-4 h-4 text-emerald-600') + '<span>ID Card शीट तैयार है</span></div>' +
          '<div class="bg-slate-900 rounded-xl p-2.5 flex items-center justify-center">' +
            '<img id="idPreviewImg" class="max-h-72 max-w-full object-contain rounded shadow" alt="Joined ID Preview" />' +
          '</div>' +
          '<div class="grid grid-cols-2 gap-2">' +
            '<button type="button" id="idDownloadJpgBtn" class="py-2.5 px-3 bg-white hover:bg-slate-50 border border-emerald-300 text-emerald-800 text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('fileGeneric', 'w-4 h-4') + '<span>JPEG डाउनलोड</span></button>' +
            '<button type="button" id="idDownloadPdfBtn" class="py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-xl shadow-xs flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('download', 'w-4 h-4') + '<span>PDF डाउनलोड</span></button>' +
          '</div>' +
          '<div id="idEasyHideActions" class="grid grid-cols-2 gap-2">' +
            '<button type="button" id="idSendPrintBtn" class="py-2.5 px-3 bg-brand-600 hover:bg-brand-500 text-white text-xs font-black rounded-xl shadow-xs flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('print', 'w-4 h-4') + '<span>प्रिंट भेजें</span></button>' +
            '<button type="button" id="idSendDropBtn" class="py-2.5 px-3 bg-purple-600 hover:bg-purple-700 text-white text-xs font-black rounded-xl shadow-xs flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('sendPc', 'w-4 h-4') + '<span>PC में भेजें</span></button>' +
          '</div>' +
          easyDoneBtnHtml('idEasyDoneBtn') +
        '</div>';
    },

    'resizer': function () {
      return '<div id="resizerLoadingBanner" style="display:none" class="bg-indigo-50 border border-indigo-200 text-indigo-800 rounded-xl p-3 text-xs font-bold items-center gap-2">' +
          '<span class="spin border-indigo-400 border-t-indigo-700"></span><span>फ़ाइल खुल रही है...</span>' +
        '</div>' +
        '<div id="resizerTruncNote" style="display:none" class="bg-amber-50 border border-amber-200 text-amber-800 rounded-xl px-3 py-2 text-[11px] font-bold"></div>' +

        '<div class="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3">' +
          '<div class="flex items-center justify-between">' +
            '<span class="text-xs font-bold text-slate-700 uppercase tracking-wider">1. फ़ॉर्म या साइज़ चुनें</span>' +
            '<button type="button" id="resizerCustomToggleBtn" class="text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-lg transition inline-flex items-center gap-1">' + btnIconSpan('sliders', 'w-3.5 h-3.5') + '<span>कस्टम साइज़</span></button>' +
          '</div>' +
          '<select id="resizerPresetSelect" class="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-800">' + _presetOptionsHtml() + '</select>' +

          '<div id="resizerCustomBox" style="display:none" class="p-3 bg-indigo-50/70 border border-indigo-200 rounded-xl space-y-2.5 text-xs">' +
            '<div class="flex flex-wrap gap-1">' +
              '<button type="button" class="resizer-kb-chip px-2 py-1 bg-white border border-indigo-200 rounded text-[10px] font-bold text-indigo-700" data-min="10" data-max="20">10-20 KB</button>' +
              '<button type="button" class="resizer-kb-chip px-2 py-1 bg-white border border-indigo-200 rounded text-[10px] font-bold text-indigo-700" data-min="20" data-max="50">20-50 KB</button>' +
              '<button type="button" class="resizer-kb-chip px-2 py-1 bg-white border border-indigo-200 rounded text-[10px] font-bold text-indigo-700" data-min="10" data-max="100">&lt; 100 KB</button>' +
              '<button type="button" class="resizer-kb-chip px-2 py-1 bg-white border border-indigo-200 rounded text-[10px] font-bold text-indigo-700" data-min="20" data-max="200">&lt; 200 KB</button>' +
              '<button type="button" class="resizer-kb-chip px-2 py-1 bg-white border border-indigo-200 rounded text-[10px] font-bold text-indigo-700" data-min="50" data-max="300">&lt; 300 KB</button>' +
            '</div>' +
            '<div class="grid grid-cols-2 gap-2">' +
              '<div><label class="block text-[10px] font-bold text-indigo-950 mb-0.5">कम से कम (KB)</label><input id="resizerCustomMinKb" type="number" min="1" max="5000" value="10" class="w-full p-2 bg-white border border-indigo-200 rounded-lg text-xs font-bold" /></div>' +
              '<div><label class="block text-[10px] font-bold text-indigo-950 mb-0.5">अधिकतम (KB) *</label><input id="resizerCustomMaxKb" type="number" min="2" max="10000" value="100" class="w-full p-2 bg-white border border-indigo-200 rounded-lg text-xs font-bold" /></div>' +
              '<div><label class="block text-[10px] font-bold text-indigo-950 mb-0.5">चौड़ाई (px)</label><input id="resizerCustomW" type="number" min="20" max="5000" placeholder="ऑटो" class="w-full p-2 bg-white border border-indigo-200 rounded-lg text-xs" /></div>' +
              '<div><label class="block text-[10px] font-bold text-indigo-950 mb-0.5">ऊंचाई (px)</label><input id="resizerCustomH" type="number" min="20" max="5000" placeholder="ऑटो" class="w-full p-2 bg-white border border-indigo-200 rounded-lg text-xs" /></div>' +
            '</div>' +
            '<div><label class="block text-[10px] font-bold text-indigo-950 mb-0.5">फ़ाइल फ़ॉर्मेट</label>' +
              '<select id="resizerCustomFormat" class="w-full p-2 bg-white border border-indigo-200 rounded-lg text-xs font-bold">' +
                '<option value="auto">अपने आप (फ़ाइल जैसा)</option>' +
                '<option value="JPEG">JPEG (Photo / साइन)</option>' +
                '<option value="PDF">PDF (डॉक्यूमेंट)</option>' +
              '</select>' +
            '</div>' +
          '</div>' +

          '<div class="pt-1">' +
            '<div class="text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">2. Photo या PDF चुनें</div>' +
            '<div class="grid grid-cols-2 gap-2">' +
              '<button type="button" id="resizerCamBtn" class="py-2.5 px-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold rounded-xl transition flex items-center justify-center gap-1.5">' + btnIconSpan('camera', 'w-4 h-4') + '<span>कैमरा</span></button>' +
              '<button type="button" id="resizerFileBtn" class="py-2.5 px-2 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 text-xs font-bold rounded-xl transition flex items-center justify-center gap-1.5">' + btnIconSpan('folderOpen', 'w-4 h-4') + '<span>गैलरी / PDF</span></button>' +
            '</div>' +
            '<input id="resizerCamInput" type="file" accept="image/*" capture="environment" class="hidden" />' +
            '<input id="resizerFileInput" type="file" accept="image/*,application/pdf" class="hidden" />' +
            '<div id="resizerSelectedFileBar" style="display:none" class="mt-2 p-2.5 bg-slate-50 border border-slate-200 rounded-xl items-center justify-between gap-2">' +
              '<span id="resizerFileNameTxt" class="text-xs font-bold text-slate-700 truncate">doc.jpg</span>' +
              '<button type="button" id="resizerCropFirstBtn" class="px-2.5 py-1 bg-white border border-indigo-200 text-indigo-700 rounded-lg text-[11px] font-bold shrink-0 inline-flex items-center gap-1">' + btnIconSpan('crop', 'w-3.5 h-3.5') + '<span>क्रॉप करें</span></button>' +
            '</div>' +
          '</div>' +

          '<button type="button" id="resizerCompressBtn" class="w-full py-3.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-black rounded-2xl shadow-md transition flex items-center justify-center gap-2 tap-tactile">' +
            btnIconSpan('resizer', 'w-4 h-4') + '<span>सही KB में तैयार करें</span>' +
          '</button>' +
        '</div>' +

        '<div id="resizerResultCard" style="display:none" class="bg-emerald-50 border-2 border-emerald-300 rounded-2xl p-4 space-y-3 shadow-xs">' +
          '<div class="flex items-center justify-between gap-2">' +
            '<div class="flex items-center gap-2.5 min-w-0">' +
              '<img id="resizerPreviewThumb" style="display:none" class="w-12 h-12 object-contain rounded-lg border border-emerald-200 bg-white shrink-0" alt="Resized Preview" />' +
              '<div id="resizerPdfIcon" style="display:none" class="w-12 h-12 rounded-lg bg-rose-50 border border-rose-200 text-rose-600 items-center justify-center flex-col shrink-0">' + iconSvg('fileGeneric', 'w-5 h-5') + '<span class="text-[9px] font-black leading-none mt-0.5">PDF</span></div>' +
              '<div class="min-w-0">' +
                '<div class="inline-flex items-center gap-1 text-xs font-black text-emerald-900">' + btnIconSpan('checkCircle', 'w-4 h-4 text-emerald-600') + '<span>फ़ाइल तैयार है</span></div>' +
                '<div id="resizerRangeTxt" class="text-[11px] text-emerald-800 font-medium">रेंज: 20-50 KB</div>' +
                '<span id="resizerDimsBadge" class="inline-block mt-0.5 text-[10px] font-bold bg-white border border-emerald-200 text-indigo-700 px-1.5 py-0.5 rounded"></span>' +
              '</div>' +
            '</div>' +
            '<div class="text-right shrink-0">' +
              '<div id="resizerOrigSizeBadge" class="text-[10px] text-rose-600 line-through font-bold">2.1 MB</div>' +
              '<div id="resizerFinalSizeBadge" class="text-sm font-black text-emerald-800 bg-white border border-emerald-300 px-2 py-0.5 rounded-lg">38.4 KB</div>' +
            '</div>' +
          '</div>' +
          '<button type="button" id="resizerDownloadBtn" class="w-full py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-xl shadow-xs flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('download', 'w-4 h-4') + '<span>फ़ोन में सेव करें</span></button>' +
          '<div id="resizerEasyHideActions" class="grid grid-cols-2 gap-2">' +
            '<button type="button" id="resizerSendPrintBtn" class="py-2.5 px-3 bg-brand-600 hover:bg-brand-500 text-white text-xs font-black rounded-xl shadow-xs flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('print', 'w-4 h-4') + '<span>प्रिंट भेजें</span></button>' +
            '<button type="button" id="resizerSendDropBtn" class="py-2.5 px-3 bg-purple-600 hover:bg-purple-700 text-white text-xs font-black rounded-xl shadow-xs flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('sendPc', 'w-4 h-4') + '<span>PC में भेजें</span></button>' +
          '</div>' +
          easyDoneBtnHtml('resizerEasyDoneBtn') +
        '</div>';
    },

    'passport': function () {
      return '<div id="ppLoadingBanner" style="display:none" class="bg-sky-50 border border-sky-200 text-sky-800 rounded-xl p-3 text-xs font-bold items-center gap-2">' +
          '<span class="spin border-sky-400 border-t-sky-700"></span><span>पासपोर्ट फोटो शीट बन रही है...</span>' +
        '</div>' +

        '<div id="ppEmptyState" class="bg-white border-2 border-dashed border-sky-300 rounded-2xl p-6 text-center space-y-3 shadow-xs">' +
          '<div class="w-14 h-14 rounded-2xl bg-sky-50 text-sky-600 border border-sky-100 flex items-center justify-center mx-auto">' + iconSvg('passport', 'w-7 h-7') + '</div>' +
          '<div>' +
            '<h3 class="text-base font-black text-slate-900">पासपोर्ट फोटो शीट बनाएं</h3>' +
            '<p class="text-xs text-slate-500 mt-0.5">कैमरे से फोटो लें या गैलरी से चुनें — 4×6 व A4 शीट तुरंत तैयार होगी</p>' +
          '</div>' +
          '<div class="grid grid-cols-2 gap-2.5 pt-1">' +
            '<button type="button" id="ppCamBtn" class="py-3 px-3 bg-sky-600 hover:bg-sky-700 text-white text-xs font-black rounded-xl shadow-sm flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('camera', 'w-4 h-4') + '<span>कैमरा खोलें</span></button>' +
            '<button type="button" id="ppGalleryBtn" class="py-3 px-3 bg-slate-800 hover:bg-slate-700 text-white text-xs font-black rounded-xl shadow-sm flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('folderOpen', 'w-4 h-4') + '<span>गैलरी से चुनें</span></button>' +
          '</div>' +
        '</div>' +
        '<input id="ppCamInput" type="file" accept="image/*" capture="user" class="hidden" />' +
        '<input id="ppFileInput" type="file" accept="image/*" class="hidden" />' +
        '<input id="ppExtraFileInput" type="file" accept="image/*" class="hidden" />' +

        '<div id="ppWorkspace" style="display:none" class="space-y-3">' +
          '<div class="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xs space-y-3">' +
            '<div class="flex items-center justify-between gap-2">' +
              '<span class="text-xs font-bold text-slate-700">शीट और फोटो संख्या</span>' +
              '<button type="button" id="ppReplacePhotoBtn" class="text-xs font-bold text-sky-600 hover:text-sky-700">फोटो बदलें</button>' +
            '</div>' +
            '<div id="ppSlotsList" style="display:none" class="flex items-center gap-2 overflow-x-auto pb-1"></div>' +
            '<div class="grid grid-cols-2 gap-2">' +
              '<button type="button" id="ppPaper4x6Btn" class="py-2.5 px-3 rounded-xl text-xs font-black bg-blue-600 text-white shadow-xs transition tap-tactile">4×6 फोटो पेपर</button>' +
              '<button type="button" id="ppPaperA4Btn" class="py-2.5 px-3 rounded-xl text-xs font-bold bg-slate-100 text-slate-700 hover:bg-slate-200 transition tap-tactile">A4 शीट</button>' +
            '</div>' +
            '<div class="space-y-1.5">' +
              '<div class="flex items-center justify-between text-xs">' +
                '<span class="font-bold text-slate-600">फोटो की संख्या</span>' +
                '<span id="ppCountValLabel" class="font-black text-blue-600">8 फोटो</span>' +
              '</div>' +
              '<input id="ppCountRange" type="range" min="1" max="8" value="8" class="w-full accent-blue-600" />' +
              '<div class="flex flex-wrap gap-1.5">' +
                '<button type="button" data-pp-qty="4" class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-700">4 फोटो</button>' +
                '<button type="button" data-pp-qty="8" class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-700">8 फोटो</button>' +
                '<button type="button" data-pp-qty="12" class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-700">12 फोटो</button>' +
                '<button type="button" data-pp-qty="30" class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-700">30 फोटो</button>' +
              '</div>' +
            '</div>' +
          '</div>' +

          '<!-- COLLAPSIBLE ADDITIONAL SETTINGS (CHEVRON DOWN) -->' +
          '<div class="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">' +
            '<button type="button" id="ppAdditionalToggleBtn" aria-expanded="false" class="w-full px-3.5 py-3 flex items-center justify-between text-left bg-slate-50 hover:bg-slate-100 transition">' +
              '<span class="inline-flex items-center gap-2 text-xs font-extrabold text-slate-800">' +
                btnIconSpan('sliders', 'w-4 h-4 text-slate-600') +
                '<span>अतिरिक्त सेटिंग्स (Additional Settings)</span>' +
              '</span>' +
              '<span id="ppAdditionalChevron" class="inline-flex items-center text-slate-500 transition-transform duration-200">' + btnIconSpan('chevronDown', 'w-4 h-4', '⌄') + '</span>' +
            '</button>' +
            '<div id="ppAdditionalPanel" style="display:none" class="p-3.5 border-t border-slate-200 space-y-3">' +
              '<div>' +
                '<label class="block text-[11px] font-bold text-slate-600 mb-1">फोटो साइज़ Preset</label>' +
                '<select id="ppSizeSelect" class="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800">' +
                  '<option value="35x45" selected>35×45 mm — भारतीय पासपोर्ट / PAN / UPSC</option>' +
                  '<option value="32x41">32×41 mm — SSC / UPPSC (A4 6×6 तक 36 फोटो)</option>' +
                  '<option value="50x50">50×50 mm — US Visa / OCI (वर्गाकार)</option>' +
                  '<option value="25x35">25×35 mm — स्टैम्प साइज़ (Stamp)</option>' +
                  '<option value="30x40">30×40 mm — एडमिट कार्ड छोटा</option>' +
                '</select>' +
              '</div>' +
              '<div class="bg-slate-50 border border-slate-200 rounded-xl p-2.5 space-y-2">' +
                '<div class="text-[11px] font-bold text-slate-700">SSC नाम व तारीख पट्टी (फोटो के नीचे)</div>' +
                '<input id="ppNameInput" type="text" placeholder="नाम (जैसे: AMAN KUMAR)" class="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-semibold" />' +
                '<div class="flex items-center gap-2">' +
                  '<input id="ppDateInput" type="text" placeholder="तारीख (DD-MM-YYYY)" class="flex-1 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-semibold" />' +
                  '<button type="button" id="ppTodayBtn" class="px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-bold shrink-0">आज की तारीख</button>' +
                '</div>' +
              '</div>' +
              '<div class="grid grid-cols-2 gap-2.5">' +
                '<div>' +
                  '<div class="flex justify-between text-[11px] font-bold text-slate-600 mb-1"><span>रोशनी</span><span id="ppBrightVal">0</span></div>' +
                  '<input id="ppBrightRange" type="range" min="-35" max="35" value="0" class="w-full accent-blue-600" />' +
                '</div>' +
                '<div>' +
                  '<div class="flex justify-between text-[11px] font-bold text-slate-600 mb-1"><span>कंट्रास्ट</span><span id="ppContrastVal">0</span></div>' +
                  '<input id="ppContrastRange" type="range" min="-25" max="35" value="0" class="w-full accent-blue-600" />' +
                '</div>' +
              '</div>' +
              '<label class="flex items-center justify-between text-xs font-bold text-slate-700 cursor-pointer pt-0.5">' +
                '<span>कटिंग बॉर्डर लाइन (Cut Border)</span>' +
                '<input id="ppBorderCheck" type="checkbox" checked class="w-4 h-4 accent-blue-600" />' +
              '</label>' +
              '<div class="grid grid-cols-2 gap-2 pt-1">' +
                '<button type="button" id="ppCropBtn" class="py-2 px-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold rounded-xl inline-flex items-center justify-center gap-1.5">' + btnIconSpan('crop', 'w-3.5 h-3.5') + '<span>क्रॉप / घुमाएं</span></button>' +
                '<button type="button" id="ppAddSlotBtn" class="py-2 px-2.5 bg-sky-50 hover:bg-sky-100 text-sky-700 text-xs font-bold rounded-xl inline-flex items-center justify-center gap-1.5">' + btnIconSpan('plus', 'w-3.5 h-3.5') + '<span>दूसरी फोटो जोड़ें</span></button>' +
              '</div>' +
            '</div>' +
          '</div>' +

          '<div id="ppResultCard" style="display:none" class="bg-emerald-50 border-2 border-emerald-300 rounded-2xl p-4 space-y-2.5 shadow-xs">' +
            '<div class="flex items-center justify-between">' +
              '<span class="inline-flex items-center gap-1.5 text-xs font-black text-emerald-900">' + btnIconSpan('checkCircle', 'w-4 h-4 text-emerald-600') + '<span>पासपोर्ट शीट तैयार है</span></span>' +
              '<span id="ppOutputMeta" class="text-[11px] font-bold bg-white text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-full"></span>' +
            '</div>' +
            '<div class="bg-white border border-emerald-200 rounded-xl p-2 flex items-center justify-center">' +
              '<img id="ppPreviewImg" class="max-h-56 max-w-full object-contain rounded shadow-xs" alt="Passport Sheet Preview" />' +
            '</div>' +
            '<div class="grid grid-cols-2 gap-2">' +
              '<button type="button" id="ppDownloadJpgBtn" class="py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-xl shadow-xs flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('download', 'w-4 h-4') + '<span>JPG डाउनलोड</span></button>' +
              '<button type="button" id="ppDownloadPdfBtn" class="py-2.5 px-3 bg-white hover:bg-slate-50 border border-emerald-300 text-emerald-800 text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('filePdf', 'w-4 h-4') + '<span>PDF डाउनलोड</span></button>' +
            '</div>' +
            '<div class="grid grid-cols-2 gap-2">' +
              '<button type="button" id="ppSendPrintBtn" class="py-2.5 px-3 bg-brand-600 hover:bg-brand-500 text-white text-xs font-black rounded-xl shadow-xs flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('print', 'w-4 h-4') + '<span>प्रिंट भेजें</span></button>' +
              '<button type="button" id="ppSendDropBtn" class="py-2.5 px-3 bg-purple-600 hover:bg-purple-700 text-white text-xs font-black rounded-xl shadow-xs flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('sendPc', 'w-4 h-4') + '<span>PC में भेजें</span></button>' +
            '</div>' +
          '</div>' +
        '</div>';
    },

    'self-attested': function () {
      return '<div id="saEmptyState" class="bg-white border-2 border-dashed border-violet-300 rounded-2xl p-6 text-center space-y-3 shadow-xs">' +
          '<div class="w-14 h-14 rounded-2xl bg-violet-50 text-violet-600 border border-violet-100 flex items-center justify-center mx-auto">' + iconSvg('selfAttest', 'w-7 h-7') + '</div>' +
          '<div>' +
            '<h3 class="text-base font-black text-slate-900">Self-Attested फोटो मेकर</h3>' +
            '<p class="text-xs text-slate-500 mt-0.5">फोटो चुनें, उँगली से साइन करें और "Self Attested" स्टैम्प के साथ सेव/प्रिंट करें</p>' +
          '</div>' +
          '<div class="grid grid-cols-2 gap-2.5 pt-1">' +
            '<button type="button" id="saCamBtn" class="py-3 px-3 bg-violet-600 hover:bg-violet-700 text-white text-xs font-black rounded-xl shadow-sm flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('camera', 'w-4 h-4') + '<span>कैमरा खोलें</span></button>' +
            '<button type="button" id="saGalleryBtn" class="py-3 px-3 bg-slate-800 hover:bg-slate-700 text-white text-xs font-black rounded-xl shadow-sm flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('folderOpen', 'w-4 h-4') + '<span>गैलरी / PDF</span></button>' +
          '</div>' +
        '</div>' +
        '<input id="saCamInput" type="file" accept="image/*" capture="user" class="hidden" />' +
        '<input id="saPhotoInput" type="file" accept="image/*,application/pdf" class="hidden" />' +
        '<input id="saSigFileInput" type="file" accept="image/*" class="hidden" />' +

        '<div id="saWorkspace" style="display:none" class="space-y-3">' +
          '<div class="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xs space-y-2.5">' +
            '<div class="flex items-center justify-between">' +
              '<span class="text-xs font-extrabold text-slate-800">1. हस्ताक्षर (Signature) जोड़ें</span>' +
              '<div class="flex items-center gap-2">' +
                '<button type="button" id="saCropPhotoBtn" class="text-[11px] font-bold text-slate-600 hover:text-slate-900">क्रॉप करें</button>' +
                '<button type="button" id="saChangePhotoBtn" class="text-[11px] font-bold text-violet-600 hover:text-violet-700">फोटो बदलें</button>' +
              '</div>' +
            '</div>' +
            '<div class="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-xl">' +
              '<button type="button" id="saModeDrawBtn" class="py-1.5 rounded-lg text-xs font-black bg-white text-slate-900 shadow-xs">उँगली से साइन करें</button>' +
              '<button type="button" id="saModeUploadBtn" class="py-1.5 rounded-lg text-xs font-bold text-slate-600">साइन की फोटो चुनें</button>' +
            '</div>' +
            '<div id="saDrawBox" class="space-y-1.5">' +
              '<canvas id="saSigCanvas" width="460" height="150" class="w-full h-28 bg-slate-50 border-2 border-dashed border-slate-300 rounded-xl touch-none cursor-crosshair"></canvas>' +
              '<div class="flex items-center justify-between text-[11px]">' +
                '<span class="text-slate-500">बॉक्स में अपना हस्ताक्षर बनाएं</span>' +
                '<button type="button" id="saClearSigBtn" class="font-bold text-rose-600 hover:text-rose-700">साफ़ करें</button>' +
              '</div>' +
            '</div>' +
            '<div id="saUploadBox" style="display:none" class="space-y-2 text-center bg-slate-50 border border-slate-200 rounded-xl p-3">' +
              '<button type="button" id="saUploadSigBtn" class="py-2 px-4 bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5">' + btnIconSpan('signature', 'w-4 h-4') + '<span>हस्ताक्षर फोटो अपलोड करें</span></button>' +
              '<div class="text-[11px] text-slate-500">सफेद कागज़ वाला बैकग्राउंड अपने आप हटेगा</div>' +
              '<span id="saSigStatusBadge" style="display:none" class="text-[11px] font-bold text-emerald-700 bg-emerald-100 px-2.5 py-0.5 rounded-full"></span>' +
            '</div>' +
          '</div>' +

          '<div class="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xs space-y-2.5">' +
            '<div class="text-xs font-extrabold text-slate-800">2. अटेस्टेशन व स्टाइल</div>' +
            '<div class="grid grid-cols-2 gap-2">' +
              '<input id="saLabelInput" type="text" value="Self Attested" placeholder="Self Attested" class="bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold" />' +
              '<div class="flex items-center gap-1">' +
                '<input id="saDateInput" type="text" placeholder="तारीख (DD-MM-YYYY)" class="w-full min-w-0 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold" />' +
                '<button type="button" id="saTodayBtn" class="px-2 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-[11px] font-bold shrink-0">आज</button>' +
              '</div>' +
            '</div>' +
            '<div class="grid grid-cols-3 gap-1.5 text-[11px]">' +
              '<button type="button" id="saInkBlueBtn" class="py-2 rounded-xl font-black bg-blue-600 text-white">नीली स्याही</button>' +
              '<button type="button" id="saInkBlackBtn" class="py-2 rounded-xl font-bold bg-slate-100 text-slate-700">काली स्याही</button>' +
              '<button type="button" id="saSizeToggleBtn" class="py-2 rounded-xl font-bold bg-slate-100 text-slate-700">35×45 mm</button>' +
            '</div>' +
            '<div class="grid grid-cols-2 gap-1.5 text-[11px]">' +
              '<button type="button" id="saPlaceOverlayBtn" class="py-2 rounded-xl font-black bg-violet-600 text-white">फोटो के ऊपर (Overlay)</button>' +
              '<button type="button" id="saPlaceBandBtn" class="py-2 rounded-xl font-bold bg-slate-100 text-slate-700">नीचे सफेद पट्टी</button>' +
            '</div>' +
          '</div>' +

          '<div id="saResultCard" style="display:none" class="bg-emerald-50 border-2 border-emerald-300 rounded-2xl p-4 space-y-2.5 shadow-xs">' +
            '<div class="flex items-center justify-between">' +
              '<span class="inline-flex items-center gap-1.5 text-xs font-black text-emerald-900">' + btnIconSpan('checkCircle', 'w-4 h-4 text-emerald-600') + '<span>Self-Attested फोटो तैयार है</span></span>' +
              '<span id="saDimsBadge" class="text-[11px] font-bold bg-white text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-full"></span>' +
            '</div>' +
            '<div class="bg-white border border-emerald-200 rounded-xl p-2 flex items-center justify-center">' +
              '<img id="saPreviewImg" class="max-h-56 max-w-full object-contain rounded shadow-xs" alt="Self Attested Preview" />' +
            '</div>' +
            '<div class="grid grid-cols-3 gap-1.5">' +
              '<button type="button" id="saDownloadJpgBtn" class="py-2.5 px-2 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black rounded-xl shadow-xs flex items-center justify-center gap-1 tap-tactile">' + btnIconSpan('download', 'w-3.5 h-3.5') + '<span>JPG</span></button>' +
              '<button type="button" id="saDownload2050Btn" class="py-2.5 px-2 bg-white hover:bg-slate-50 border border-emerald-300 text-emerald-800 text-[11px] font-bold rounded-xl flex items-center justify-center gap-1 tap-tactile"><span>20-50KB</span></button>' +
              '<button type="button" id="saDownloadPdfBtn" class="py-2.5 px-2 bg-white hover:bg-slate-50 border border-emerald-300 text-emerald-800 text-[11px] font-bold rounded-xl flex items-center justify-center gap-1 tap-tactile">' + btnIconSpan('filePdf', 'w-3.5 h-3.5') + '<span>PDF</span></button>' +
            '</div>' +
            '<div class="grid grid-cols-2 gap-2">' +
              '<button type="button" id="saSendPrintBtn" class="py-2.5 px-3 bg-brand-600 hover:bg-brand-500 text-white text-xs font-black rounded-xl shadow-xs flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('print', 'w-4 h-4') + '<span>प्रिंट भेजें</span></button>' +
              '<button type="button" id="saSendDropBtn" class="py-2.5 px-3 bg-purple-600 hover:bg-purple-700 text-white text-xs font-black rounded-xl shadow-xs flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('sendPc', 'w-4 h-4') + '<span>PC में भेजें</span></button>' +
            '</div>' +
          '</div>' +
        '</div>';
    },

    'pdf-tools': function () {
      return '<div id="pdfToolsLoadingBanner" style="display:none" class="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-3 text-xs font-bold items-center gap-2">' +
          '<span class="spin border-rose-400 border-t-rose-700"></span><span>पेज लोड हो रहे हैं...</span>' +
        '</div>' +
        '<div id="pdfToolsTruncNote" style="display:none" class="bg-amber-50 border border-amber-200 text-amber-800 rounded-xl px-3 py-2 text-[11px] font-bold"></div>' +

        '<div id="pdfToolsEmptyState" class="bg-white border-2 border-dashed border-rose-300 rounded-2xl p-6 text-center space-y-3 shadow-xs">' +
          '<div class="w-14 h-14 rounded-2xl bg-rose-50 text-rose-600 border border-rose-100 flex items-center justify-center mx-auto">' + iconSvg('mergePdf', 'w-7 h-7') + '</div>' +
          '<div>' +
            '<h3 class="text-base font-black text-slate-900">PDF जोड़ें, घुमाएं व पेज निकालें</h3>' +
            '<p class="text-xs text-slate-500 mt-0.5">एक या कई PDF व फोटो चुनें — क्रम बदलें, मनचाहे पेज अलग करें या 200/500 KB में सेव करें</p>' +
          '</div>' +
          '<button type="button" id="pdfToolsPickBtn" class="w-full py-3 px-4 bg-rose-600 hover:bg-rose-700 text-white text-xs font-black rounded-xl shadow-sm flex items-center justify-center gap-2 tap-tactile">' + btnIconSpan('plus', 'w-4 h-4') + '<span>PDF या फोटो चुनें</span></button>' +
        '</div>' +
        '<input id="pdfToolsFileInput" type="file" accept="application/pdf,image/*" multiple class="hidden" />' +

        '<div id="pdfToolsWorkspace" style="display:none" class="space-y-3">' +
          '<div class="bg-white border border-slate-200 rounded-2xl p-3.5 shadow-xs space-y-2.5">' +
            '<div class="flex items-center justify-between gap-2">' +
              '<span id="pdfToolsCountBadge" class="text-xs font-black text-rose-700 bg-rose-50 border border-rose-200 px-2.5 py-0.5 rounded-full"></span>' +
              '<div class="flex items-center gap-2 text-[11px] font-bold">' +
                '<button type="button" id="pdfToolsSelAllBtn" class="text-indigo-600 hover:underline">सभी</button>' +
                '<button type="button" id="pdfToolsSelNoneBtn" class="text-slate-500 hover:underline">कोई नहीं</button>' +
                '<button type="button" id="pdfToolsAddMoreBtn" class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800">+ और जोड़ें</button>' +
              '</div>' +
            '</div>' +
            '<div id="pdfToolsList" class="space-y-2 max-h-80 overflow-y-auto pr-0.5"></div>' +
            '<div class="grid grid-cols-2 gap-2 pt-1 border-t border-slate-100">' +
              '<div>' +
                '<label class="block text-[11px] font-bold text-slate-600 mb-1">फ़ाइल साइज़ / क्वालिटी</label>' +
                '<select id="pdfToolsTargetKbSelect" class="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold">' +
                  '<option value="0" selected>असली क्लैरिटी</option>' +
                  '<option value="200">200 KB के अंदर</option>' +
                  '<option value="500">500 KB के अंदर</option>' +
                '</select>' +
              '</div>' +
              '<div>' +
                '<label class="block text-[11px] font-bold text-slate-600 mb-1">पेज साइज़</label>' +
                '<select id="pdfToolsPageModeSelect" class="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold">' +
                  '<option value="fit" selected>असली पेज साइज़</option>' +
                  '<option value="a4">A4 प्रिंट रेडी</option>' +
                '</select>' +
              '</div>' +
            '</div>' +
            '<button type="button" id="pdfToolsBuildBtn" class="w-full py-3 bg-rose-600 hover:bg-rose-700 text-white text-xs font-black rounded-xl shadow-sm flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('mergePdf', 'w-4 h-4') + '<span>PDF तैयार करें</span></button>' +
          '</div>' +

          '<div id="pdfToolsResultCard" style="display:none" class="bg-emerald-50 border-2 border-emerald-300 rounded-2xl p-4 space-y-2.5 shadow-xs">' +
            '<div class="flex items-center justify-between">' +
              '<span class="inline-flex items-center gap-1.5 text-xs font-black text-emerald-900">' + btnIconSpan('checkCircle', 'w-4 h-4 text-emerald-600') + '<span>PDF तैयार है</span></span>' +
              '<span id="pdfToolsResultMeta" class="text-[11px] font-bold bg-white text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-full"></span>' +
            '</div>' +
            '<button type="button" id="pdfToolsDownloadBtn" class="w-full py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-xl shadow-xs flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('download', 'w-4 h-4') + '<span>PDF डाउनलोड करें</span></button>' +
            '<div id="pdfToolsEasyHideActions" class="grid grid-cols-2 gap-2">' +
              '<button type="button" id="pdfToolsSendPrintBtn" class="py-2.5 px-3 bg-brand-600 hover:bg-brand-500 text-white text-xs font-black rounded-xl shadow-xs flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('print', 'w-4 h-4') + '<span>प्रिंट भेजें</span></button>' +
              '<button type="button" id="pdfToolsSendDropBtn" class="py-2.5 px-3 bg-purple-600 hover:bg-purple-700 text-white text-xs font-black rounded-xl shadow-xs flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('sendPc', 'w-4 h-4') + '<span>PC में भेजें</span></button>' +
            '</div>' +
            easyDoneBtnHtml('pdfToolsEasyDoneBtn') +
          '</div>' +
        '</div>';
    },

    'unlock': function () {
      return '<div id="unlockEmptyState" class="bg-white border-2 border-dashed border-amber-300 rounded-2xl p-6 text-center space-y-3 shadow-xs">' +
          '<div class="w-14 h-14 rounded-2xl bg-amber-50 text-amber-600 border border-amber-100 flex items-center justify-center mx-auto">' + iconSvg('shieldLock', 'w-7 h-7') + '</div>' +
          '<div>' +
            '<h3 class="text-base font-black text-slate-900">PDF का पासवर्ड हटाएं</h3>' +
            '<p class="text-xs text-slate-500 mt-0.5">आधार कार्ड, e-PAN, बैंक स्टेटमेंट या किसी भी लॉक PDF को अनलॉक कर सेव या प्रिंट करें</p>' +
          '</div>' +
          '<button type="button" id="unlockPickBtn" class="w-full min-h-[48px] py-3 px-4 bg-amber-600 hover:bg-amber-700 text-white text-xs font-black rounded-xl shadow-sm flex items-center justify-center gap-2 tap-tactile">' + btnIconSpan('folderOpen', 'w-4 h-4') + '<span>लॉक PDF चुनें</span></button>' +
        '</div>' +
        '<input id="unlockFileInput" type="file" accept="application/pdf" class="hidden" />' +

        '<div id="unlockWorkspace" style="display:none" class="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3">' +
          '<div class="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl p-2.5">' +
            '<div class="min-w-0">' +
              '<div id="unlockFileNameTxt" class="text-xs font-black text-slate-800 truncate"></div>' +
              '<div id="unlockStatusHint" class="text-[11px] text-slate-500 mt-0.5">पासवर्ड लिखकर अनलॉक करें</div>' +
            '</div>' +
            '<button type="button" id="unlockResetBtn" class="shrink-0 px-2.5 py-1.5 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-[11px] font-bold rounded-lg">बदलें</button>' +
          '</div>' +

          '<div class="relative">' +
            '<input id="unlockPasswordInput" type="password" autocomplete="off" placeholder="PDF का पासवर्ड यहाँ लिखें..." class="w-full min-h-[48px] bg-slate-50 border-2 border-slate-200 focus:border-amber-500 focus:bg-white rounded-xl pl-3.5 pr-16 text-sm font-bold text-slate-900 focus:outline-none transition" />' +
            '<button type="button" id="unlockTogglePwdBtn" class="absolute right-2 top-1/2 -translate-y-1/2 px-2.5 py-1 rounded-lg bg-slate-200/80 hover:bg-slate-200 text-[10px] font-extrabold text-slate-700">देखें</button>' +
          '</div>' +

          '<div id="unlockErrorBox" style="display:none" class="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-3 py-2 text-xs font-bold"></div>' +

          '<div id="unlockProgressBox" style="display:none" class="bg-blue-50 border border-blue-200 text-brand-900 rounded-xl px-3 py-2 text-xs font-bold items-center gap-2">' +
            '<span class="spin border-blue-300 border-t-brand-600 shrink-0"></span>' +
            '<span id="unlockProgressTxt">अनलॉक हो रहा है...</span>' +
          '</div>' +

          '<button type="button" id="unlockRunBtn" class="w-full min-h-[48px] py-3 px-4 bg-amber-600 hover:bg-amber-700 text-white text-xs font-black rounded-xl shadow-sm flex items-center justify-center gap-2 tap-tactile">' +
            btnIconSpan('shieldLock', 'w-4 h-4') + '<span>पासवर्ड हटाएं (Unlock PDF)</span>' +
          '</button>' +
        '</div>' +

        '<div id="unlockResultCard" style="display:none" class="bg-emerald-50 border-2 border-emerald-300 rounded-2xl p-4 space-y-2.5 shadow-xs">' +
          '<div class="flex items-center justify-between gap-2">' +
            '<div class="text-sm font-black text-emerald-900">PDF अनलॉक हो गई!</div>' +
            '<div id="unlockResultMeta" class="text-[11px] font-bold text-emerald-700"></div>' +
          '</div>' +
          '<button type="button" id="unlockDownloadBtn" class="w-full min-h-[46px] py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-xl shadow-xs flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('download', 'w-4 h-4') + '<span>अनलॉक PDF डाउनलोड करें</span></button>' +
          '<div class="grid grid-cols-2 gap-2">' +
            '<button type="button" id="unlockSendPrintBtn" class="min-h-[46px] py-2.5 px-3 bg-brand-600 hover:bg-brand-500 text-white text-xs font-black rounded-xl shadow-xs flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('print', 'w-4 h-4') + '<span>प्रिंट भेजें</span></button>' +
            '<button type="button" id="unlockSendDropBtn" class="min-h-[46px] py-2.5 px-3 bg-purple-600 hover:bg-purple-700 text-white text-xs font-black rounded-xl shadow-xs flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('sendPc', 'w-4 h-4') + '<span>PC में भेजें</span></button>' +
          '</div>' +
        '</div>';
    },

    'pdf-to-img': function () {
      return '<div id="p2iEmptyState" class="bg-white border-2 border-dashed border-teal-300 rounded-2xl p-6 text-center space-y-3 shadow-xs">' +
          '<div class="w-14 h-14 rounded-2xl bg-teal-50 text-teal-600 border border-teal-100 flex items-center justify-center mx-auto">' + iconSvg('fileImage', 'w-7 h-7') + '</div>' +
          '<div>' +
            '<h3 class="text-base font-black text-slate-900">PDF से JPG / PNG बनाएं</h3>' +
            '<p class="text-xs text-slate-500 mt-0.5">किसी भी PDF (लॉक PDF भी) के पेज साफ JPG या PNG फोटो में बदलें</p>' +
          '</div>' +
          '<button type="button" id="p2iPickBtn" class="w-full min-h-[48px] py-3 px-4 bg-teal-600 hover:bg-teal-700 text-white text-xs font-black rounded-xl shadow-sm flex items-center justify-center gap-2 tap-tactile">' + btnIconSpan('folderOpen', 'w-4 h-4') + '<span>PDF फाइल चुनें</span></button>' +
        '</div>' +
        '<input id="p2iFileInput" type="file" accept="application/pdf" class="hidden" />' +

        '<div id="p2iWorkspace" style="display:none" class="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3">' +
          '<div class="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl p-2.5">' +
            '<div class="min-w-0">' +
              '<div id="p2iFileNameTxt" class="text-xs font-black text-slate-800 truncate"></div>' +
              '<div id="p2iPageInfoTxt" class="text-[11px] text-slate-500 mt-0.5">Format चुनकर कन्वर्ट करें</div>' +
            '</div>' +
            '<button type="button" id="p2iResetBtn" class="shrink-0 px-2.5 py-1.5 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-[11px] font-bold rounded-lg">बदलें</button>' +
          '</div>' +

          '<div id="p2iPwdBox" style="display:none" class="relative">' +
            '<input id="p2iPwdInput" type="password" autocomplete="off" placeholder="PDF का पासवर्ड यहाँ लिखें..." class="w-full min-h-[46px] bg-amber-50 border-2 border-amber-300 focus:border-amber-500 rounded-xl pl-3.5 pr-16 text-sm font-bold text-slate-900 focus:outline-none transition" />' +
            '<button type="button" id="p2iPwdToggleBtn" class="absolute right-2 top-1/2 -translate-y-1/2 px-2.5 py-1 rounded-lg bg-amber-200/80 hover:bg-amber-200 text-[10px] font-extrabold text-amber-900">देखें</button>' +
          '</div>' +

          '<div class="grid grid-cols-2 gap-2.5">' +
            '<div>' +
              '<label class="block text-[11px] font-bold text-slate-600 mb-1">फोटो फॉर्मेट</label>' +
              '<select id="p2iFormatSelect" class="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-bold text-slate-800">' +
                '<option value="jpeg" selected>JPG (छोटा साइज़)</option>' +
                '<option value="png">PNG (साफ़ क्वालिटी)</option>' +
              '</select>' +
            '</div>' +
            '<div>' +
              '<label class="block text-[11px] font-bold text-slate-600 mb-1">क्वालिटी (DPI)</label>' +
              '<select id="p2iDpiSelect" class="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs font-bold text-slate-800">' +
                '<option value="2.0833" selected>सामान्य (150 DPI)</option>' +
                '<option value="2.7778">अच्छी (200 DPI)</option>' +
                '<option value="4.1667">HD (300 DPI)</option>' +
              '</select>' +
            '</div>' +
          '</div>' +

          '<div id="p2iTruncNote" style="display:none" class="bg-amber-50 border border-amber-200 text-amber-800 rounded-xl px-3 py-2 text-[11px] font-bold"></div>' +
          '<div id="p2iErrorBox" style="display:none" class="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-3 py-2 text-xs font-bold"></div>' +

          '<div id="p2iProgressBox" style="display:none" class="bg-teal-50 border border-teal-200 text-teal-900 rounded-xl px-3 py-2 text-xs font-bold items-center gap-2">' +
            '<span class="spin border-teal-300 border-t-teal-600 shrink-0"></span>' +
            '<span id="p2iProgressTxt">पेज बदले जा रहे हैं...</span>' +
          '</div>' +

          '<button type="button" id="p2iConvertBtn" class="w-full min-h-[48px] py-3 px-4 bg-teal-600 hover:bg-teal-700 text-white text-xs font-black rounded-xl shadow-sm flex items-center justify-center gap-2 tap-tactile">' +
            btnIconSpan('fileImage', 'w-4 h-4') + '<span>JPG / PNG में बदलें</span>' +
          '</button>' +
        '</div>' +

        '<div id="p2iResultsCard" style="display:none" class="bg-emerald-50 border-2 border-emerald-300 rounded-2xl p-3.5 space-y-3 shadow-xs">' +
          '<div class="flex items-center justify-between gap-2">' +
            '<div id="p2iResultsSummary" class="text-xs font-black text-emerald-900"></div>' +
            '<button type="button" id="p2iDownloadAllBtn" class="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black rounded-lg shadow-xs">सभी डाउनलोड करें</button>' +
          '</div>' +
          '<div id="p2iResultsGrid" class="grid grid-cols-2 gap-2.5"></div>' +
        '</div>';
    }
  };

  function initLiveScannerEvents() {
    if (liveScannerWired) return;
    liveScannerWired = true;
    if ($('liveScanCloseBtn')) $('liveScanCloseBtn').onclick = stopLiveScanner;
    if ($('liveScanShutterBtn')) $('liveScanShutterBtn').onclick = captureLiveFrame;
    if ($('liveScanFlipBtn')) {
      $('liveScanFlipBtn').onclick = function () {
        liveScanPrefs.facingMode = (liveScanPrefs.facingMode === 'environment') ? 'user' : 'environment';
        syncLivePrefsUi();
        if (liveState.open) startLiveCameraStream();
      };
    }
    if ($('liveScanAutoBtn')) {
      $('liveScanAutoBtn').onclick = function () {
        liveScanPrefs.autoCapture = !liveScanPrefs.autoCapture;
        liveState.stableCount = 0;
        syncLivePrefsUi();
        updateLiveModalHud();
      };
    }
    if ($('liveScanTorchBtn')) {
      $('liveScanTorchBtn').onclick = async function () {
        if (!liveState.track || !liveState.torchSupported) return;
        liveState.torchOn = !liveState.torchOn;
        try {
          await liveState.track.applyConstraints({ advanced: [{ torch: liveState.torchOn }] });
        } catch (_) {
          liveState.torchOn = false;
        }
        $('liveScanTorchBtn').className = liveState.torchOn
          ? 'w-8 h-8 rounded-full bg-amber-500 text-slate-950 flex items-center justify-center transition'
          : 'w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition';
      };
    }
    if ($('liveScanDoneBtn')) {
      $('liveScanDoneBtn').onclick = function () {
        if (liveState.mode === 'id_dual' && liveState.front) {
          finalizeLiveIdDual(liveState.front, null);
        } else if (liveState.mode === 'doc_a4' && liveState.docPages.length) {
          finalizeLiveDocPages();
        }
      };
    }
    if ($('liveScanNativeFallbackBtn')) {
      $('liveScanNativeFallbackBtn').onclick = function () {
        var mode = liveState.mode;
        var src = liveState.sourceTool;
        stopLiveScanner();
        if (mode === 'doc_a4' || src === 'scanner') {
          if ($('scanCameraInput')) $('scanCameraInput').click();
        } else {
          if (mode === 'single_card') idState.sideMode = 'single';
          if (mode === 'id_dual') idState.sideMode = 'dual';
          renderIdJoinerUI();
          if ($('idFrontCamInput')) $('idFrontCamInput').click();
        }
      };
    }
    var modeGrp = $('liveScanModeGroup');
    if (modeGrp && typeof modeGrp.querySelectorAll === 'function') {
      modeGrp.querySelectorAll('[data-live-mode]').forEach(function (btn) {
        btn.onclick = function () { setLiveScannerMode(btn.dataset.liveMode); };
      });
    }
    if (typeof global.addEventListener === 'function') {
      global.addEventListener('resize', renderLiveOverlay);
      global.addEventListener('pagehide', stopLiveScanner);
    }
  }

  function wireAdvancedSettingsPanel(prefix, sourceTool) {
    var toggleBtn = $(prefix + 'AdvancedToggleBtn');
    var panel = $(prefix + 'AdvancedPanel');
    var chevron = $(prefix + 'AdvancedChevron');
    if (toggleBtn && panel) {
      toggleBtn.onclick = function () {
        liveScanPrefs.open[prefix] = !liveScanPrefs.open[prefix];
        var isOpen = liveScanPrefs.open[prefix];
        panel.style.display = isOpen ? 'block' : 'none';
        toggleBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        if (chevron) chevron.style.transform = isOpen ? 'rotate(180deg)' : 'rotate(0deg)';
      };
    }
    var openBtn = $(prefix + 'OpenLiveScannerBtn');
    if (openBtn) {
      openBtn.onclick = function () {
        openLiveScanner({
          mode: liveScanPrefs.modes[prefix],
          sourceTool: sourceTool
        });
      };
    }
    var modeSel = $(prefix + 'LiveModeSelect');
    if (modeSel) {
      modeSel.onchange = function () {
        liveScanPrefs.modes[prefix] = modeSel.value || (sourceTool === 'id-joiner' ? 'id_dual' : 'doc_a4');
      };
    }
    var edgeChk = $(prefix + 'LiveEdgeCheck');
    if (edgeChk) {
      edgeChk.onchange = function () {
        liveScanPrefs.edgeOverlay = !!edgeChk.checked;
        syncLivePrefsUi();
        renderLiveOverlay();
      };
    }
    var autoChk = $(prefix + 'LiveAutoCapCheck');
    if (autoChk) {
      autoChk.onchange = function () {
        liveScanPrefs.autoCapture = !!autoChk.checked;
        syncLivePrefsUi();
        updateLiveModalHud();
      };
    }
    var camSel = $(prefix + 'CameraFacingSelect');
    if (camSel) {
      camSel.onchange = function () {
        liveScanPrefs.facingMode = camSel.value === 'user' ? 'user' : 'environment';
        syncLivePrefsUi();
      };
    }
  }

  function ensureSubToolMounted(sub) {
    if (!sub || sub === 'hub' || mountedSubTools[sub]) return;
    var viewId = SUBTOOL_VIEW_ID[sub];
    var builder = SUBTOOL_BUILDERS[sub];
    var wirer = SUBTOOL_WIRERS[sub];
    if (!viewId || typeof builder !== 'function') return;
    var container = $(viewId);
    if (!container) return;
    container.innerHTML = builder();
    mountedSubTools[sub] = true;
    if (typeof wirer === 'function') wirer();
    syncEasyBridgeUi();
  }

  var SUBTOOL_WIRERS = {
    'scanner': function () {
      wireAdvancedSettingsPanel('scan', 'scanner');
      $('scanCameraBtn').onclick = function () { $('scanCameraInput').click(); };
      $('scanGalleryBtn').onclick = function () { $('scanFileInput').click(); };
      $('scanAddCamBtn').onclick = function () { $('scanCameraInput').click(); };
      $('scanAddFileBtn').onclick = function () { $('scanFileInput').click(); };
      $('scanCameraInput').onchange = function (e) { if (e.target.files.length) addScannerFiles(e.target.files); e.target.value = ''; };
      $('scanFileInput').onchange = function (e) { if (e.target.files.length) addScannerFiles(e.target.files); e.target.value = ''; };

      $('scanCropActiveBtn').onclick = function () {
        var pg = scanState.pages[scanState.activeIdx];
        if (!pg) return;
        openCropModal({
          title: 'पेज ' + (scanState.activeIdx + 1) + ' — बॉर्डर ठीक करें',
          baseCanvas: pg.baseCanvas,
          corners: pg.corners,
          rotation: pg.rotation,
          enhanceMode: scanState.mode,
          aspectHint: pg.aspectHint || 'auto',
          autoDetected: pg.autoDetected,
          confidence: pg.confidence || 0,
          onSave: async function (newCorners, newRot, newAspect) {
            pg.corners = newCorners;
            pg.rotation = newRot;
            pg.aspectHint = newAspect || 'auto';
            processScanPagePreview(pg);
            await rebuildScannerOutput();
            renderScannerUI();
          }
        });
      };

      $('scanFilterGroup').querySelectorAll('[data-scan-mode]').forEach(function (b) {
        b.onclick = async function () {
          scanState.mode = b.dataset.scanMode;
          scanState.pages.forEach(processScanPagePreview);
          await rebuildScannerOutput();
          renderScannerUI();
        };
      });

      $('scanDownloadPdfBtn').onclick = async function () {
        if (scanState.buildPromise) await scanState.buildPromise;
        if (scanState.outputBlob) triggerBlobDownload(scanState.outputBlob, scanState.outputFilename);
      };
      $('scanDownloadJpgBtn').onclick = async function () {
        if (scanState.buildPromise) await scanState.buildPromise;
        if (scanState.outputJpgBlob) triggerBlobDownload(scanState.outputJpgBlob, scanState.outputJpgName);
      };
      $('scanSendPrintBtn').onclick = async function () {
        if (scanState.buildPromise) await scanState.buildPromise;
        if (!scanState.outputBlob || !global.cyberprintQueueFile) return;
        var file = new File([scanState.outputBlob], scanState.outputFilename, { type: 'application/pdf' });
        global.cyberprintQueueFile(file, { colorMode: getScanColorModeForPrint(), paper: 'A4' });
      };
      $('scanSendDropBtn').onclick = async function () {
        if (scanState.buildPromise) await scanState.buildPromise;
        if (!scanState.outputBlob || !global.cyberprintDropFile) return;
        var file = new File([scanState.outputBlob], scanState.outputFilename, { type: 'application/pdf' });
        global.cyberprintDropFile(file);
      };
      if ($('scanEasyDoneBtn')) $('scanEasyDoneBtn').onclick = async function () {
        if (scanState.buildPromise) await scanState.buildPromise;
        if (!scanState.outputBlob) return;
        finishEasyBridge(new File([scanState.outputBlob], scanState.outputFilename || ('scan_' + dateStamp() + '.pdf'), { type: 'application/pdf' }));
      };
      syncLivePrefsUi();
      renderScannerUI();
    },

    'id-joiner': function () {
      wireAdvancedSettingsPanel('id', 'id-joiner');
      $('idModeDualBtn').onclick = function () {
        idState.sideMode = 'dual';
        liveScanPrefs.modes.id = 'id_dual';
        syncLivePrefsUi();
        renderIdJoinerUI();
      };
      $('idModeSingleBtn').onclick = function () {
        idState.sideMode = 'single';
        liveScanPrefs.modes.id = 'single_card';
        syncLivePrefsUi();
        renderIdJoinerUI();
      };
      $('idAutoCropCheck').onchange = function () { idState.autoCrop = $('idAutoCropCheck').checked; };
      $('idLayoutSelect').onchange = function () { idState.layout = $('idLayoutSelect').value; };

      $('idFrontCamBtn').onclick = function () { $('idFrontCamInput').click(); };
      $('idFrontFileBtn').onclick = function () { $('idFrontFileInput').click(); };
      $('idBackCamBtn').onclick = function () { $('idBackCamInput').click(); };
      $('idBackFileBtn').onclick = function () { $('idBackFileInput').click(); };

      $('idFrontCamInput').onchange = function (e) { if (e.target.files.length) loadIdCardSideFile('front', e.target.files[0]); e.target.value = ''; };
      $('idFrontFileInput').onchange = function (e) { if (e.target.files.length) loadIdCardSideFile('front', e.target.files[0]); e.target.value = ''; };
      $('idBackCamInput').onchange = function (e) { if (e.target.files.length) loadIdCardSideFile('back', e.target.files[0]); e.target.value = ''; };
      $('idBackFileInput').onchange = function (e) { if (e.target.files.length) loadIdCardSideFile('back', e.target.files[0]); e.target.value = ''; };

      ['front', 'back'].forEach(function (side) {
        var cap = side === 'front' ? 'Front' : 'Back';
        $('id' + cap + 'ClearBtn').onclick = function () {
          releaseCardSide(idState[side]);
          idState[side] = emptyCardSide();
          if (side === 'back' && $('idBackAutoPdfHint')) $('idBackAutoPdfHint').style.display = 'none';
          revokeIdPreviewUrl();
          renderIdJoinerUI();
        };
        $('id' + cap + 'CropBtn').onclick = function () {
          var s = idState[side];
          if (!s.baseCanvas) return;
          openCropModal({
            title: (side === 'front' ? 'सामने का हिस्सा' : 'पीछे का हिस्सा') + ' — बॉर्डर ठीक करें',
            baseCanvas: s.baseCanvas,
            corners: s.corners,
            rotation: s.rotation,
            enhanceMode: idState.mode,
            aspectHint: s.aspectHint || 'auto',
            autoDetected: s.autoDetected,
            confidence: s.confidence || 0,
            onSave: function (newCorners, newRot, newAspect) {
              s.corners = newCorners;
              s.rotation = newRot;
              s.aspectHint = newAspect || 'auto';
              s.cropStatus = E.isFullFrame(newCorners) ? 'full' : 'manual';
              revokeIdPreviewUrl();
              renderIdJoinerUI();
            }
          });
        };
      });

      $('idFilterGroup').querySelectorAll('[data-id-mode]').forEach(function (b) {
        b.onclick = function () { idState.mode = b.dataset.idMode; renderIdJoinerUI(); };
      });
      $('idJoinBtn').onclick = generateIdCardOutput;

      $('idDownloadJpgBtn').onclick = function () {
        if (idState.resultJpgBlob) triggerBlobDownload(idState.resultJpgBlob, 'id_card_' + idState.layout + '_' + idState.resultStamp + '.jpg');
      };
      $('idDownloadPdfBtn').onclick = function () {
        if (idState.resultPdfBlob) triggerBlobDownload(idState.resultPdfBlob, 'id_card_' + idState.layout + '_' + idState.resultStamp + '.pdf');
      };
      $('idSendPrintBtn').onclick = function () {
        if (!idState.resultPrintPdfBlob || !global.cyberprintQueueFile) return;
        var fname = 'id_card_' + idState.layout + '_' + idState.resultStamp + '.pdf';
        var file = new File([idState.resultPrintPdfBlob], fname, { type: 'application/pdf' });
        var cMode = (idState.mode === 'bw_xerox' || idState.mode === 'bw_text') ? 'bw' : 'color';
        global.cyberprintQueueFile(file, { colorMode: cMode, paper: 'A4' });
      };
      $('idSendDropBtn').onclick = function () {
        if (!idState.resultPdfBlob || !global.cyberprintDropFile) return;
        var fname = 'id_card_' + idState.layout + '_' + idState.resultStamp + '.pdf';
        var file = new File([idState.resultPdfBlob], fname, { type: 'application/pdf' });
        global.cyberprintDropFile(file);
      };
      if ($('idEasyDoneBtn')) $('idEasyDoneBtn').onclick = function () {
        var blob = idState.resultPrintPdfBlob || idState.resultPdfBlob;
        if (!blob) return;
        finishEasyBridge(new File([blob], 'id_card_' + (idState.resultStamp || dateStamp()) + '.pdf', { type: 'application/pdf' }));
      };
      syncLivePrefsUi();
      renderIdJoinerUI();
    },

    'resizer': function () {
      $('resizerPresetSelect').onchange = toggleResizerCustomInputs;
      $('resizerCustomToggleBtn').onclick = function () {
        var sel = $('resizerPresetSelect');
        sel.value = (sel.value === 'custom') ? 'ssc_photo' : 'custom';
        toggleResizerCustomInputs();
      };
      document.querySelectorAll('.resizer-kb-chip').forEach(function (chip) {
        chip.onclick = function () {
          $('resizerCustomMinKb').value = chip.dataset.min;
          $('resizerCustomMaxKb').value = chip.dataset.max;
        };
      });
      $('resizerCamBtn').onclick = function () { $('resizerCamInput').click(); };
      $('resizerFileBtn').onclick = function () { $('resizerFileInput').click(); };
      $('resizerCamInput').onchange = function (e) { if (e.target.files.length) loadResizerFile(e.target.files[0]); e.target.value = ''; };
      $('resizerFileInput').onchange = function (e) { if (e.target.files.length) loadResizerFile(e.target.files[0]); e.target.value = ''; };

      $('resizerCropFirstBtn').onclick = function () {
        if (!resizerState.pageCanvases.length) return;
        openCropModal({
          title: 'बॉर्डर ठीक करें',
          baseCanvas: resizerState.pageCanvases[0],
          corners: resizerState.corners,
          rotation: resizerState.rotation,
          enhanceMode: 'color',
          aspectHint: resizerState.aspectHint || 'auto',
          autoDetected: false,
          confidence: 0,
          onSave: function (newCorners, newRot, newAspect) {
            resizerState.corners = newCorners;
            resizerState.rotation = newRot;
            resizerState.aspectHint = newAspect || 'auto';
            var btn = $('resizerCropFirstBtn');
            var isCropped = !E.isFullFrame(newCorners) || newRot || (resizerState.aspectHint !== 'auto' && resizerState.aspectHint !== 'free');
            if (btn) {
              btn.innerHTML = isCropped
                ? (btnIconSpan('checkCircle', 'w-3.5 h-3.5 text-emerald-600') + '<span>क्रॉप हो गया</span>')
                : (btnIconSpan('crop', 'w-3.5 h-3.5') + '<span>क्रॉप करें</span>');
            }
            $('resizerResultCard').style.display = 'none';
          }
        });
      };

      $('resizerCompressBtn').onclick = runResizerCompress;
      $('resizerDownloadBtn').onclick = function () {
        if (resizerState.resultBlob) triggerBlobDownload(resizerState.resultBlob, resizerState.resultFilename);
      };
      $('resizerSendPrintBtn').onclick = function () {
        if (!resizerState.resultBlob || !global.cyberprintQueueFile) return;
        var file = new File([resizerState.resultBlob], resizerState.resultFilename, { type: resizerState.resultBlob.type });
        global.cyberprintQueueFile(file, { colorMode: 'color', paper: 'A4' });
      };
      $('resizerSendDropBtn').onclick = function () {
        if (!resizerState.resultBlob || !global.cyberprintDropFile) return;
        var file = new File([resizerState.resultBlob], resizerState.resultFilename, { type: resizerState.resultBlob.type });
        global.cyberprintDropFile(file);
      };
      if ($('resizerEasyDoneBtn')) $('resizerEasyDoneBtn').onclick = function () {
        if (!resizerState.resultBlob) return;
        var mime = resizerState.resultBlob.type || 'image/jpeg';
        finishEasyBridge(new File([resizerState.resultBlob], resizerState.resultFilename || ('resized_' + dateStamp() + '.jpg'), { type: mime }));
      };
    },

    'passport': function () {
      $('ppCamBtn').onclick = function () { $('ppCamInput').click(); };
      $('ppGalleryBtn').onclick = function () { $('ppFileInput').click(); };
      $('ppReplacePhotoBtn').onclick = function () { $('ppFileInput').click(); };
      $('ppAddSlotBtn').onclick = function () { $('ppExtraFileInput').click(); };
      $('ppCamInput').onchange = function (e) { if (e.target.files.length) addPassportPhotoFile(e.target.files[0], false); e.target.value = ''; };
      $('ppFileInput').onchange = function (e) { if (e.target.files.length) addPassportPhotoFile(e.target.files[0], false); e.target.value = ''; };
      $('ppExtraFileInput').onchange = function (e) { if (e.target.files.length) addPassportPhotoFile(e.target.files[0], true); e.target.value = ''; };

      $('ppPaper4x6Btn').onclick = function () {
        passportState.paper = '4x6';
        var cap = E.getPassportCapacity(passportState.sizeKey, '4x6');
        if (passportState.totalCount > cap.max) passportState.totalCount = cap.max;
        rebuildPassportSheet();
      };
      $('ppPaperA4Btn').onclick = function () {
        passportState.paper = 'a4';
        var cap = E.getPassportCapacity(passportState.sizeKey, 'a4');
        if (passportState.totalCount < 12 && cap.max >= 12) passportState.totalCount = 12;
        rebuildPassportSheet();
      };
      $('ppCountRange').oninput = function () {
        passportState.totalCount = parseInt($('ppCountRange').value || '1', 10);
        if ($('ppCountValLabel')) {
          var cap = E.getPassportCapacity(passportState.sizeKey, passportState.paper);
          $('ppCountValLabel').textContent = passportState.totalCount + ' फोटो (Max ' + cap.max + ')';
        }
        schedulePassportRebuild(150);
      };
      document.querySelectorAll('[data-pp-qty]').forEach(function (b) {
        b.onclick = function () {
          var q = parseInt(b.dataset.ppQty, 10) || 4;
          if (q > 8 && passportState.paper === '4x6') {
            var capCheck = E.getPassportCapacity(passportState.sizeKey, '4x6');
            if (q > capCheck.max) passportState.paper = 'a4';
          }
          passportState.totalCount = q;
          rebuildPassportSheet();
        };
      });

      $('ppAdditionalToggleBtn').onclick = function () {
        passportState.additionalOpen = !passportState.additionalOpen;
        $('ppAdditionalPanel').style.display = passportState.additionalOpen ? 'block' : 'none';
        $('ppAdditionalToggleBtn').setAttribute('aria-expanded', passportState.additionalOpen ? 'true' : 'false');
        if ($('ppAdditionalChevron')) {
          $('ppAdditionalChevron').style.transform = passportState.additionalOpen ? 'rotate(180deg)' : 'rotate(0deg)';
        }
      };

      $('ppSizeSelect').onchange = function () {
        passportState.sizeKey = $('ppSizeSelect').value || '35x45';
        rebuildPassportSheet();
      };
      $('ppNameInput').oninput = function () {
        passportState.nameText = $('ppNameInput').value;
        schedulePassportRebuild(160);
      };
      $('ppDateInput').oninput = function () {
        passportState.dateText = $('ppDateInput').value;
        schedulePassportRebuild(160);
      };
      $('ppTodayBtn').onclick = function () {
        var dStr = ppFormatTodayDdMmYyyy();
        $('ppDateInput').value = dStr;
        passportState.dateText = dStr;
        rebuildPassportSheet();
      };
      $('ppBrightRange').oninput = function () {
        passportState.brightness = parseInt($('ppBrightRange').value || '0', 10);
        if ($('ppBrightVal')) $('ppBrightVal').textContent = String(passportState.brightness);
        schedulePassportRebuild(150);
      };
      $('ppContrastRange').oninput = function () {
        passportState.contrast = parseInt($('ppContrastRange').value || '0', 10);
        if ($('ppContrastVal')) $('ppContrastVal').textContent = String(passportState.contrast);
        schedulePassportRebuild(150);
      };
      $('ppBorderCheck').onchange = function () {
        passportState.border = $('ppBorderCheck').checked;
        rebuildPassportSheet();
      };
      $('ppCropBtn').onclick = function () {
        var sl = passportState.slots[passportState.activeSlotIdx];
        if (!sl) return;
        openCropModal({
          title: 'पासपोर्ट फोटो क्रॉप करें',
          baseCanvas: sl.baseCanvas,
          corners: sl.corners,
          rotation: sl.rotation,
          enhanceMode: 'color',
          aspectHint: sl.aspectHint || 'free',
          autoDetected: false,
          confidence: 0,
          onSave: function (newCorners, newRot, newAspect) {
            sl.corners = newCorners;
            sl.rotation = newRot;
            sl.aspectHint = newAspect || 'free';
            rebuildPassportSheet();
          }
        });
      };
      $('ppDownloadJpgBtn').onclick = function () {
        if (passportState.resultJpgBlob) triggerBlobDownload(passportState.resultJpgBlob, 'passport_' + passportState.paper + '_' + passportState.resultStamp + '.jpg');
      };
      $('ppDownloadPdfBtn').onclick = function () {
        if (passportState.resultPdfBlob) triggerBlobDownload(passportState.resultPdfBlob, 'passport_' + passportState.paper + '_' + passportState.resultStamp + '.pdf');
      };
      $('ppSendPrintBtn').onclick = function () {
        if (!passportState.resultPdfBlob || !global.cyberprintQueueFile) return;
        var fname = 'passport_' + passportState.paper + '_' + passportState.resultStamp + '.pdf';
        var file = new File([passportState.resultPdfBlob], fname, { type: 'application/pdf' });
        global.cyberprintQueueFile(file, { colorMode: 'color', paper: passportState.paper === 'a4' ? 'A4' : '4x6' });
      };
      $('ppSendDropBtn').onclick = function () {
        if (!passportState.resultPdfBlob || !global.cyberprintDropFile) return;
        var fname = 'passport_' + passportState.paper + '_' + passportState.resultStamp + '.pdf';
        var file = new File([passportState.resultPdfBlob], fname, { type: 'application/pdf' });
        global.cyberprintDropFile(file);
      };
    },

    'self-attested': function () {
      initSaSignaturePad();
      if ($('saDateInput')) $('saDateInput').value = selfAttestState.dateText;
      $('saCamBtn').onclick = function () { $('saCamInput').click(); };
      $('saGalleryBtn').onclick = function () { $('saPhotoInput').click(); };
      $('saChangePhotoBtn').onclick = function () { $('saPhotoInput').click(); };
      $('saCamInput').onchange = function (e) { if (e.target.files.length) loadSaPhotoFile(e.target.files[0]); e.target.value = ''; };
      $('saPhotoInput').onchange = function (e) { if (e.target.files.length) loadSaPhotoFile(e.target.files[0]); e.target.value = ''; };
      $('saUploadSigBtn').onclick = function () { $('saSigFileInput').click(); };
      $('saSigFileInput').onchange = function (e) { if (e.target.files.length) loadSaSigImageFile(e.target.files[0]); e.target.value = ''; };
      $('saClearSigBtn').onclick = clearSaSignaturePad;

      $('saModeDrawBtn').onclick = function () {
        selfAttestState.sigMode = 'draw';
        $('saDrawBox').style.display = 'block';
        $('saUploadBox').style.display = 'none';
        $('saModeDrawBtn').className = 'py-1.5 rounded-lg text-xs font-black bg-white text-slate-900 shadow-xs';
        $('saModeUploadBtn').className = 'py-1.5 rounded-lg text-xs font-bold text-slate-600';
        renderSelfAttestedPreview();
      };
      $('saModeUploadBtn').onclick = function () {
        selfAttestState.sigMode = 'upload';
        $('saDrawBox').style.display = 'none';
        $('saUploadBox').style.display = 'block';
        $('saModeUploadBtn').className = 'py-1.5 rounded-lg text-xs font-black bg-white text-slate-900 shadow-xs';
        $('saModeDrawBtn').className = 'py-1.5 rounded-lg text-xs font-bold text-slate-600';
        renderSelfAttestedPreview();
      };
      $('saCropPhotoBtn').onclick = function () {
        if (!selfAttestState.baseCanvas) return;
        openCropModal({
          title: 'फोटो क्रॉप करें',
          baseCanvas: selfAttestState.baseCanvas,
          corners: selfAttestState.corners,
          rotation: selfAttestState.rotation,
          enhanceMode: 'color',
          aspectHint: selfAttestState.aspectHint || 'free',
          autoDetected: false,
          confidence: 0,
          onSave: function (c, rot, asp) {
            selfAttestState.corners = c;
            selfAttestState.rotation = rot;
            selfAttestState.aspectHint = asp || 'free';
            renderSelfAttestedPreview();
          }
        });
      };
      $('saLabelInput').oninput = function () { selfAttestState.labelText = $('saLabelInput').value; scheduleSaRebuild(150); };
      $('saDateInput').oninput = function () { selfAttestState.dateText = $('saDateInput').value; scheduleSaRebuild(150); };
      $('saTodayBtn').onclick = function () {
        var dStr = ppFormatTodayDdMmYyyy();
        $('saDateInput').value = dStr;
        selfAttestState.dateText = dStr;
        renderSelfAttestedPreview();
      };
      $('saInkBlueBtn').onclick = function () {
        selfAttestState.inkColor = 'blue';
        $('saInkBlueBtn').className = 'py-2 rounded-xl font-black bg-blue-600 text-white';
        $('saInkBlackBtn').className = 'py-2 rounded-xl font-bold bg-slate-100 text-slate-700';
        var pad = $('saSigCanvas');
        if (pad) pad.getContext('2d').strokeStyle = '#1d4ed8';
        renderSelfAttestedPreview();
      };
      $('saInkBlackBtn').onclick = function () {
        selfAttestState.inkColor = 'black';
        $('saInkBlackBtn').className = 'py-2 rounded-xl font-black bg-slate-900 text-white';
        $('saInkBlueBtn').className = 'py-2 rounded-xl font-bold bg-slate-100 text-slate-700';
        var pad = $('saSigCanvas');
        if (pad) pad.getContext('2d').strokeStyle = '#0f172a';
        renderSelfAttestedPreview();
      };
      $('saSizeToggleBtn').onclick = function () {
        selfAttestState.sizeKey = (selfAttestState.sizeKey === '35x45') ? 'original' : '35x45';
        $('saSizeToggleBtn').textContent = (selfAttestState.sizeKey === '35x45') ? '35×45 mm' : 'Original साइज़';
        renderSelfAttestedPreview();
      };
      $('saPlaceOverlayBtn').onclick = function () {
        selfAttestState.placement = 'overlay';
        $('saPlaceOverlayBtn').className = 'py-2 rounded-xl font-black bg-violet-600 text-white';
        $('saPlaceBandBtn').className = 'py-2 rounded-xl font-bold bg-slate-100 text-slate-700';
        renderSelfAttestedPreview();
      };
      $('saPlaceBandBtn').onclick = function () {
        selfAttestState.placement = 'white_band';
        $('saPlaceBandBtn').className = 'py-2 rounded-xl font-black bg-violet-600 text-white';
        $('saPlaceOverlayBtn').className = 'py-2 rounded-xl font-bold bg-slate-100 text-slate-700';
        renderSelfAttestedPreview();
      };
      $('saDownloadJpgBtn').onclick = function () {
        if (selfAttestState.resultJpgBlob) triggerBlobDownload(selfAttestState.resultJpgBlob, 'self_attested_' + selfAttestState.resultStamp + '.jpg');
      };
      $('saDownload2050Btn').onclick = async function () {
        if (!selfAttestState.lastOutCanvas) return;
        var b20 = $('saDownload2050Btn');
        var orig = b20 ? b20.innerHTML : '';
        if (b20) { b20.disabled = true; b20.innerHTML = '<span>बन रहा...</span>'; }
        try {
          var out = await E.compressImageToKb(selfAttestState.lastOutCanvas, { minKb: 20, maxKb: 50, targetW: 350, targetH: 450 });
          var blob = new Blob([out.bytes], { type: 'image/jpeg' });
          triggerBlobDownload(blob, 'self_attested_20_50kb_' + (selfAttestState.resultStamp || dateStamp()) + '.jpg');
        } catch (err) {
          alert('20-50 KB फ़ोटो बन नहीं सकी: ' + (err && err.message ? err.message : err));
        } finally {
          if (b20) { b20.disabled = false; b20.innerHTML = orig; }
        }
      };
      $('saDownloadPdfBtn').onclick = function () {
        if (selfAttestState.resultPdfBlob) triggerBlobDownload(selfAttestState.resultPdfBlob, 'self_attested_' + selfAttestState.resultStamp + '.pdf');
      };
      $('saSendPrintBtn').onclick = function () {
        if (!selfAttestState.resultPdfBlob || !global.cyberprintQueueFile) return;
        var file = new File([selfAttestState.resultPdfBlob], 'self_attested_' + selfAttestState.resultStamp + '.pdf', { type: 'application/pdf' });
        global.cyberprintQueueFile(file, { colorMode: 'color', paper: 'A4' });
      };
      $('saSendDropBtn').onclick = function () {
        if (!selfAttestState.resultJpgBlob || !global.cyberprintDropFile) return;
        var file = new File([selfAttestState.resultJpgBlob], 'self_attested_' + selfAttestState.resultStamp + '.jpg', { type: 'image/jpeg' });
        global.cyberprintDropFile(file);
      };
    },

    'pdf-tools': function () {
      $('pdfToolsPickBtn').onclick = function () { $('pdfToolsFileInput').click(); };
      $('pdfToolsAddMoreBtn').onclick = function () { $('pdfToolsFileInput').click(); };
      $('pdfToolsFileInput').onchange = function (e) { if (e.target.files.length) addPdfToolsFiles(e.target.files); e.target.value = ''; };
      $('pdfToolsSelAllBtn').onclick = function () {
        pdfToolsState.pages.forEach(function (p) { p.selected = true; });
        renderPdfToolsList();
      };
      $('pdfToolsSelNoneBtn').onclick = function () {
        pdfToolsState.pages.forEach(function (p) { p.selected = false; });
        renderPdfToolsList();
      };
      $('pdfToolsTargetKbSelect').onchange = function () {
        pdfToolsState.targetMaxKb = parseInt($('pdfToolsTargetKbSelect').value || '0', 10) || 0;
      };
      $('pdfToolsPageModeSelect').onchange = function () {
        pdfToolsState.pageMode = $('pdfToolsPageModeSelect').value || 'fit';
      };
      $('pdfToolsBuildBtn').onclick = buildMergedPdfOutput;
      $('pdfToolsDownloadBtn').onclick = function () {
        if (pdfToolsState.resultBlob) triggerBlobDownload(pdfToolsState.resultBlob, pdfToolsState.resultFilename);
      };
      $('pdfToolsSendPrintBtn').onclick = function () {
        if (!pdfToolsState.resultBlob || !global.cyberprintQueueFile) return;
        var file = new File([pdfToolsState.resultBlob], pdfToolsState.resultFilename, { type: 'application/pdf' });
        global.cyberprintQueueFile(file, { colorMode: 'color', paper: 'A4' });
      };
      $('pdfToolsSendDropBtn').onclick = function () {
        if (!pdfToolsState.resultBlob || !global.cyberprintDropFile) return;
        var file = new File([pdfToolsState.resultBlob], pdfToolsState.resultFilename, { type: 'application/pdf' });
        global.cyberprintDropFile(file);
      };
      if ($('pdfToolsEasyDoneBtn')) $('pdfToolsEasyDoneBtn').onclick = function () {
        if (!pdfToolsState.resultBlob) return;
        finishEasyBridge(new File([pdfToolsState.resultBlob], pdfToolsState.resultFilename || ('merged_' + dateStamp() + '.pdf'), { type: 'application/pdf' }));
      };

      // Delegated list events (single listener avoids per-render re-binding)
      var listEl = $('pdfToolsList');
      if (listEl) {
        listEl.addEventListener('change', function (e) {
          var chk = e.target.closest ? e.target.closest('[data-pdf-sel]') : null;
          if (!chk) return;
          var i = parseInt(chk.dataset.pdfSel, 10);
          if (pdfToolsState.pages[i]) pdfToolsState.pages[i].selected = chk.checked;
          if ($('pdfToolsResultCard')) $('pdfToolsResultCard').style.display = 'none';
          renderPdfToolsList();
        });
        listEl.addEventListener('click', function (e) {
          var up = e.target.closest ? e.target.closest('[data-pdf-up]') : null;
          if (up) {
            var iu = parseInt(up.dataset.pdfUp, 10);
            if (iu > 0) {
              var tu = pdfToolsState.pages[iu - 1];
              pdfToolsState.pages[iu - 1] = pdfToolsState.pages[iu];
              pdfToolsState.pages[iu] = tu;
              renderPdfToolsList();
            }
            return;
          }
          var dn = e.target.closest ? e.target.closest('[data-pdf-dn]') : null;
          if (dn) {
            var idn = parseInt(dn.dataset.pdfDn, 10);
            if (idn < pdfToolsState.pages.length - 1) {
              var td = pdfToolsState.pages[idn + 1];
              pdfToolsState.pages[idn + 1] = pdfToolsState.pages[idn];
              pdfToolsState.pages[idn] = td;
              renderPdfToolsList();
            }
            return;
          }
          var rot = e.target.closest ? e.target.closest('[data-pdf-rot]') : null;
          if (rot) {
            var ir = parseInt(rot.dataset.pdfRot, 10);
            if (pdfToolsState.pages[ir]) pdfToolsState.pages[ir].rotationDeg = (pdfToolsState.pages[ir].rotationDeg + 90) % 360;
            renderPdfToolsList();
            return;
          }
          var del = e.target.closest ? e.target.closest('[data-pdf-del]') : null;
          if (del) {
            var idl = parseInt(del.dataset.pdfDel, 10);
            var rem = pdfToolsState.pages.splice(idl, 1)[0];
            if (rem) releaseCanvas(rem.canvas);
            renderPdfToolsList();
          }
        });
      }
    },

    'unlock': function () {
      if ($('unlockPickBtn')) $('unlockPickBtn').onclick = function () { $('unlockFileInput').click(); };
      if ($('unlockFileInput')) $('unlockFileInput').onchange = function (e) {
        if (e.target.files && e.target.files[0]) loadUnlockPdfFile(e.target.files[0]);
        e.target.value = '';
      };
      if ($('unlockResetBtn')) $('unlockResetBtn').onclick = resetUnlockTool;
      if ($('unlockTogglePwdBtn')) $('unlockTogglePwdBtn').onclick = function () {
        var inp = $('unlockPasswordInput');
        if (!inp) return;
        var showing = (inp.type === 'text');
        inp.type = showing ? 'password' : 'text';
        $('unlockTogglePwdBtn').textContent = showing ? 'देखें' : 'छुपाएं';
      };
      if ($('unlockPasswordInput')) $('unlockPasswordInput').onkeydown = function (e) {
        if (e.key === 'Enter') { e.preventDefault(); runUnlockPdfTool(); }
      };
      if ($('unlockRunBtn')) $('unlockRunBtn').onclick = runUnlockPdfTool;
      if ($('unlockDownloadBtn')) $('unlockDownloadBtn').onclick = function () {
        if (unlockState.resultBlob) triggerBlobDownload(unlockState.resultBlob, unlockState.resultFilename);
      };
      if ($('unlockSendPrintBtn')) $('unlockSendPrintBtn').onclick = function () {
        if (!unlockState.resultFile || !global.cyberprintQueueFile) return;
        global.cyberprintQueueFile(unlockState.resultFile, { paper: 'A4' });
      };
      if ($('unlockSendDropBtn')) $('unlockSendDropBtn').onclick = function () {
        if (!unlockState.resultFile || !global.cyberprintDropFile) return;
        global.cyberprintDropFile(unlockState.resultFile);
      };
    },

    'pdf-to-img': function () {
      if ($('p2iPickBtn')) $('p2iPickBtn').onclick = function () { $('p2iFileInput').click(); };
      if ($('p2iFileInput')) $('p2iFileInput').onchange = function (e) {
        if (e.target.files && e.target.files[0]) loadP2iPdfFile(e.target.files[0]);
        e.target.value = '';
      };
      if ($('p2iResetBtn')) $('p2iResetBtn').onclick = resetP2iTool;
      if ($('p2iPwdToggleBtn')) $('p2iPwdToggleBtn').onclick = function () {
        var inp = $('p2iPwdInput');
        if (!inp) return;
        var showing = (inp.type === 'text');
        inp.type = showing ? 'password' : 'text';
        $('p2iPwdToggleBtn').textContent = showing ? 'देखें' : 'छुपाएं';
      };
      if ($('p2iConvertBtn')) $('p2iConvertBtn').onclick = runP2iConvert;
      if ($('p2iDownloadAllBtn')) $('p2iDownloadAllBtn').onclick = function () {
        clearP2iDownloadTimers();
        var snap = p2iState.results.slice();
        snap.forEach(function (item, idx) {
          var t = setTimeout(function () {
            triggerBlobDownload(item.blob, item.filename);
          }, idx * 250);
          p2iState.downloadTimers.push(t);
        });
      };
    }
  };

  function wireEvents() {
    initCropModalEvents();
    initLiveScannerEvents();

    // Sub-tool navigation
    if ($('toolsBackHubBtn')) $('toolsBackHubBtn').onclick = function () { switchSubTool('hub'); };
    document.querySelectorAll('[data-subtool]').forEach(function (b) {
      b.onclick = function () { switchSubTool(b.dataset.subtool); };
    });
    document.querySelectorAll('[data-open-sub]').forEach(function (b) {
      b.onclick = function () { switchSubTool(b.dataset.openSub); };
    });
    if ($('toolsEasyBackBtn')) $('toolsEasyBackBtn').onclick = function () { finishEasyBridge(null); };

    syncEasyBridgeUi();
  }

  async function openEasyCropForFile(file, onDone) {
    if (!file) return;
    var loaded = await E.loadSourcePages(file, { maxPages: 1, maxDim: 2000, maxImageDim: 2000, destroyDoc: true });
    destroyPdfDoc(loaded.pdfDoc);
    var baseCanvas = loaded.canvases[0];
    if (!baseCanvas) return;
    var det = E.detectDocumentCorners(baseCanvas);
    openCropModal({
      title: 'बॉर्डर काटें और साफ़ करें',
      baseCanvas: baseCanvas,
      corners: det.corners,
      rotation: 0,
      enhanceMode: 'magic_color',
      aspectHint: 'auto',
      autoDetected: det.detected,
      confidence: det.confidence || 0,
      onSave: async function (newCorners, newRot, newAspect) {
        var cropped = E.applyCropAndRotate(baseCanvas, newCorners, newRot, { aspectHint: newAspect || 'auto' });
        var outCanvas = cropModalState.scanPreview ? E.enhanceDocument(cropped, 'magic_color') : cropped;
        var blob = await E.canvasToBlob(outCanvas, 'image/jpeg', 0.92);
        if (outCanvas !== cropped && outCanvas !== baseCanvas) releaseCanvas(outCanvas);
        if (cropped !== baseCanvas) releaseCanvas(cropped);
        releaseCanvas(baseCanvas);
        var stem = String(file.name || 'document').replace(/\.[^.]+$/, '');
        var outFile = new File([blob], stem + '_cropped.jpg', { type: 'image/jpeg' });
        if (typeof onDone === 'function') onDone(outFile);
      }
    });
  }

  async function openEasyEditSubTool(subTool, files, onDone) {
    easyBridge.active = true;
    easyBridge.onDone = typeof onDone === 'function' ? onDone : null;
    syncEasyBridgeUi();
    if (subTool === 'id-joiner') {
      releaseCardSide(idState.front);
      releaseCardSide(idState.back);
      revokeIdPreviewUrl();
      idState.sideMode = 'dual';
      idState.front = emptyCardSide();
      idState.back = emptyCardSide();
      switchSubTool('id-joiner');
      renderIdJoinerUI();
      if (files && files[0]) await loadIdCardSideFile('front', files[0]);
    } else if (subTool === 'resizer') {
      revokeResizerPreviewUrl();
      resizerState.resultBlob = null;
      switchSubTool('resizer');
      if (files && files[0]) await loadResizerFile(files[0]);
    } else if (subTool === 'pdf-tools') {
      pdfToolsState.pages.forEach(function (p) { releaseCanvas(p.canvas); });
      pdfToolsState.pages = [];
      pdfToolsState.resultBlob = null;
      switchSubTool('pdf-tools');
      if (files && files.length) await addPdfToolsFiles(files);
    } else {
      scanState.pages.forEach(function (p) { releaseCanvas(p.baseCanvas); if (p.enhancedCanvas !== p.baseCanvas) releaseCanvas(p.enhancedCanvas); });
      scanState.pages = [];
      scanState.activeIdx = 0;
      scanState.outputBlob = null;
      switchSubTool('scanner');
      renderScannerUI();
      if (files && files.length) await addScannerFiles(files);
    }
    syncEasyBridgeUi();
  }

  function init(opts) {
    var root = $('toolToolsView');
    if (!root) return;
    if (uiInitialized && mountedRoot === root) {
      if (opts && opts.initialTool) switchSubTool(opts.initialTool);
      return;
    }
    mountedRoot = root;
    mountedSubTools = {};
    uiInitialized = true;
    root.innerHTML = buildToolsMarkup();
    wireEvents();
    if (opts && opts.initialTool) {
      switchSubTool(opts.initialTool);
    }
  }

  global.CyberDocToolsUI = {
    init: init,
    openSubTool: switchSubTool,
    openLiveScanner: openLiveScanner,
    stopLiveScanner: stopLiveScanner,
    setLiveScannerMode: setLiveScannerMode,
    openEasyCropForFile: openEasyCropForFile,
    openEasyEditSubTool: openEasyEditSubTool,
    setEasyEditActive: function (flag, cb) {
      easyBridge.active = !!flag;
      easyBridge.onDone = cb || null;
      syncEasyBridgeUi();
    },
    getLiveScannerState: function () {
      return {
        open: liveState.open,
        mode: liveState.mode,
        step: liveState.step,
        hasStream: !!liveState.stream,
        fallbackActive: liveState.fallbackActive,
        docPageCount: liveState.docPages.length,
        hasFront: !!liveState.front
      };
    }
  };
})(window);
