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
    onSave: null,
    title: 'बॉर्डर ठीक करें'
  };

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
    hydrateCropModalControls();
    updateCropScanToggleBtn();
    var canvas = $('docCropCanvas');
    if (!canvas) return;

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
      renderCropModalCanvas();
    });

    function endDrag() {
      if (!cropModalState.drag) return;
      cropModalState.drag = null;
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
    buildPromise: null
  };

  function getScanColorModeForPrint() {
    return (scanState.mode === 'bw_xerox' || scanState.mode === 'bw_text') ? 'bw' : 'color';
  }

  function processScanPagePreview(page) {
    var cropped = E.applyCropAndRotate(page.baseCanvas, page.corners, page.rotation, {
      aspectHint: page.aspectHint || 'auto'
    });
    var enhanced = E.enhanceDocument(cropped, scanState.mode);
    page.enhancedCanvas = enhanced;
    page.previewUrl = enhanced.toDataURL('image/jpeg', 0.88);
  }

  async function addScannerFiles(fileList) {
    var files = Array.from(fileList || []);
    if (!files.length) return;
    var statusEl = $('scanLoadingBanner');
    if (statusEl) statusEl.style.display = 'flex';
    try {
      var addedCount = 0;
      var lastAddedIsPdf = false;
      for (var i = 0; i < files.length; i++) {
        var f = files[i];
        var isPdfFile = (f.type === 'application/pdf') || /\.pdf$/i.test(f.name || '');
        var loaded = await E.loadSourcePages(f, { maxPages: 12, maxDim: 2000, maxImageDim: 2000 });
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
        var bytes = await E.canvasToJpegBytes(pg.enhancedCanvas, 0.88);
        pdfPages.push({ jpegBytes: bytes, imgW: pg.enhancedCanvas.width, imgH: pg.enhancedCanvas.height });
      }
      var pdfBytes = E.buildPdfFromJpegPages(pdfPages, { pageMode: 'a4', marginPt: 18 });
      var stamp = dateStamp();
      scanState.outputBlob = new Blob([pdfBytes], { type: 'application/pdf' });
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
        scanState.pages.splice(i, 1);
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
    resultStamp: ''
  };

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
    var loader = $('idLoadingBanner');
    if (loader) loader.style.display = 'flex';
    try {
      if (side === 'front' && idState.back.fromFrontPdf) {
        idState.back = emptyCardSide();
        if ($('idBackAutoPdfHint')) $('idBackAutoPdfHint').style.display = 'none';
      }
      var loaded = await E.loadSourcePages(file, { maxPages: 2, maxDim: 2000, maxImageDim: 2000 });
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
      } else if (side === 'back' && $('idBackAutoPdfHint')) {
        $('idBackAutoPdfHint').style.display = 'none';
      }

      idState.resultPreviewUrl = '';
      renderIdJoinerUI();
    } catch (err) {
      alert('कार्ड खुल नहीं पाया: ' + (err.message || err));
    } finally {
      if (loader) loader.style.display = 'none';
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
      idState.resultPdfBlob = new Blob([dlPdfBytes], { type: 'application/pdf' });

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
        idState.resultPrintPdfBlob = new Blob([prPdfBytes], { type: 'application/pdf' });
      }

      idState.resultPreviewUrl = downloadSheet.toDataURL('image/jpeg', 0.85);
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
    rangeText: ''
  };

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
    var loader = $('resizerLoadingBanner');
    if (loader) loader.style.display = 'flex';
    try {
      var loaded = await E.loadSourcePages(file, { maxPages: 12, maxDim: 1800, maxImageDim: 2200 });
      resizerState.sourceFileName = file.name;
      resizerState.isInputPdf = loaded.isPdf;
      resizerState.pageCanvases = loaded.canvases;
      resizerState.corners = E.cloneCorners(E.FULL_FRAME_CORNERS);
      resizerState.rotation = 0;
      resizerState.aspectHint = 'auto';
      resizerState.origBytes = file.size;
      resizerState.resultBlob = null;

      $('resizerSelectedFileBar').style.display = 'flex';
      $('resizerFileNameTxt').textContent = file.name + ' (' + formatKb(file.size) + (loaded.isPdf ? ' • ' + loaded.pageCount + ' पेज' : '') + ')';
      $('resizerCropFirstBtn').style.display = loaded.canvases.length === 1 ? 'inline-flex' : 'none';
      $('resizerCropFirstBtn').innerHTML = btnIconSpan('crop', 'w-3.5 h-3.5') + '<span>क्रॉप करें</span>';
      $('resizerResultCard').style.display = 'none';
    } catch (err) {
      alert('फ़ाइल खुल नहीं पाई: ' + (err.message || err));
    } finally {
      if (loader) loader.style.display = 'none';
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
      if (expectedFmt === 'PDF') {
        var pdfOut = await E.compressToPdfKb(workingPages, {
          minKb: minKb, maxKb: maxKb, targetW: targetW, targetH: targetH
        });
        resizerState.resultBlob = new Blob([pdfOut.bytes], { type: 'application/pdf' });
        resizerState.resultFilename = 'resized_' + presetKey + '_' + stamp + '.pdf';
        resizerState.resultPreviewUrl = '';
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
        if (resizerState.resultPreviewUrl) URL.revokeObjectURL(resizerState.resultPreviewUrl);
        resizerState.resultPreviewUrl = prevUrl;
        resizerState.dimsText = imgOut.width + ' × ' + imgOut.height + ' px · JPEG';
      }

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
  // SUB-TOOL NAVIGATION & HTML TEMPLATE INJECTION
  // ---------------------------------------------------------------------------
  function switchSubTool(sub) {
    activeSubTool = sub || 'hub';
    var views = ['Hub', 'Scanner', 'Id', 'Resizer'];
    var map = { 'hub': 'Hub', 'scanner': 'Scanner', 'id-joiner': 'Id', 'resizer': 'Resizer' };
    var targetKey = map[activeSubTool] || 'Hub';

    views.forEach(function (k) {
      var el = $('toolsSub' + k);
      if (el) el.style.display = (k === targetKey) ? 'block' : 'none';
    });

    var navStrip = $('toolsSubNavStrip');
    if (navStrip) navStrip.style.display = (targetKey === 'Hub') ? 'none' : 'flex';

    document.querySelectorAll('[data-subtool]').forEach(function (b) {
      var isAct = b.dataset.subtool === activeSubTool;
      b.className = isAct
        ? 'flex-1 py-1.5 px-2 rounded-lg text-[11px] font-black bg-indigo-600 text-white shadow-xs transition tap-tactile whitespace-nowrap inline-flex items-center justify-center gap-1'
        : 'flex-1 py-1.5 px-2 rounded-lg text-[11px] font-bold text-slate-600 hover:bg-slate-100 transition tap-tactile whitespace-nowrap inline-flex items-center justify-center gap-1';
    });

    try {
      var url = new URL(window.location);
      if (activeSubTool === 'hub') url.searchParams.set('tool', 'tools');
      else url.searchParams.set('tool', activeSubTool);
      window.history.replaceState({}, '', url);
    } catch (e) {}
  }

  function buildToolsMarkup() {
    var presetOptionsHtml =
      '<optgroup label="मनपसंद साइज़">' +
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

    var filterCardsHtml = function (attrName) {
      return SCAN_MODE_OPTIONS.map(function (m) {
        return '<button type="button" ' + attrName + '="' + m.key + '" class="p-2.5 rounded-xl border border-slate-200 bg-white text-left transition tap-tactile flex items-center gap-2">' +
          '<span class="w-7 h-7 rounded-lg border ' + m.iconCls + ' inline-flex items-center justify-center shrink-0">' + iconSvg(m.iconKey, 'w-4 h-4') + '</span>' +
          '<span class="min-w-0">' +
            '<span class="block text-xs font-extrabold text-slate-900 leading-tight">' + esc(m.title) + '</span>' +
            '<span class="block text-[10px] text-slate-500 mt-0.5 leading-tight">' + esc(m.desc) + '</span>' +
          '</span>' +
        '</button>';
      }).join('');
    };

    return '' +
      '<!-- Sticky Sub-Tool Pill Switcher (shown inside active tool) -->' +
      '<div id="toolsSubNavStrip" style="display:none" class="bg-white border border-slate-200 rounded-2xl p-1.5 flex items-center gap-1 shadow-xs">' +
        '<button type="button" id="toolsBackHubBtn" class="px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-slate-500 hover:bg-slate-100 shrink-0 inline-flex items-center justify-center" aria-label="पीछे जाएं">' + btnIconSpan('arrowLeft', 'w-4 h-4', '←') + '</button>' +
        '<button type="button" data-subtool="scanner">' + btnIconSpan('docScan', 'w-3.5 h-3.5') + '<span>स्कैनर</span></button>' +
        '<button type="button" data-subtool="id-joiner">' + btnIconSpan('idCardPair', 'w-3.5 h-3.5') + '<span>ID Card</span></button>' +
        '<button type="button" data-subtool="resizer">' + btnIconSpan('resizer', 'w-3.5 h-3.5') + '<span>KB साइज़</span></button>' +
      '</div>' +

      '<!-- HUB VIEW -->' +
      '<div id="toolsSubHub" class="space-y-3 step-enter">' +
        '<div class="bg-gradient-to-r from-indigo-600 to-blue-600 rounded-2xl p-4 text-white shadow-sm text-center">' +
          '<div class="inline-flex items-center gap-1.5 bg-white/20 px-2.5 py-0.5 rounded-full text-[11px] font-bold mb-1">' + btnIconSpan('toolsSpark', 'w-3.5 h-3.5') + '<span>स्मार्ट टूल्स</span></div>' +
          '<h2 class="text-base font-black">डॉक्यूमेंट स्कैन, ID Card और KB साइज़</h2>' +
          '<p class="text-xs text-indigo-100 mt-0.5">अपने फ़ोन पर तैयार करें — सेव करें या काउंटर पर प्रिंट भेजें</p>' +
        '</div>' +

        '<div class="space-y-2.5">' +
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

      '<!-- SUB-TOOL 1: DOCUMENT SCANNER -->' +
      '<div id="toolsSubScanner" style="display:none" class="space-y-3.5 step-enter">' +
        '<div id="scanLoadingBanner" style="display:none" class="bg-indigo-50 border border-indigo-200 text-indigo-800 rounded-xl p-3 text-xs font-bold items-center gap-2">' +
          '<span class="spin border-indigo-400 border-t-indigo-700"></span><span>पेज साफ़ और सीधा हो रहा है...</span>' +
        '</div>' +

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
            '<div id="scanFilterGroup" class="grid grid-cols-2 gap-2">' + filterCardsHtml('data-scan-mode') + '</div>' +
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
            '<div class="grid grid-cols-2 gap-2">' +
              '<button type="button" id="scanSendPrintBtn" class="py-2.5 px-3 bg-brand-600 hover:bg-brand-500 text-white text-xs font-black rounded-xl shadow-xs flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('print', 'w-4 h-4') + '<span>प्रिंट भेजें</span></button>' +
              '<button type="button" id="scanSendDropBtn" class="py-2.5 px-3 bg-purple-600 hover:bg-purple-700 text-white text-xs font-black rounded-xl shadow-xs flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('sendPc', 'w-4 h-4') + '<span>PC में भेजें</span></button>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<!-- SUB-TOOL 2: ID CARD JOINER -->' +
      '<div id="toolsSubId" style="display:none" class="space-y-3.5 step-enter">' +
        '<div id="idLoadingBanner" style="display:none" class="bg-indigo-50 border border-indigo-200 text-indigo-800 rounded-xl p-3 text-xs font-bold items-center gap-2">' +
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
            '<div id="idFilterGroup" class="grid grid-cols-2 gap-2">' + filterCardsHtml('data-id-mode') + '</div>' +
          '</div>' +

          '<button type="button" id="idJoinBtn" class="w-full py-3.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-black rounded-2xl shadow-md transition flex items-center justify-center gap-2 tap-tactile">' +
            btnIconSpan('idCardPair', 'w-4 h-4') + '<span>ID Card तैयार करें</span>' +
          '</button>' +
        '</div>' +

        '<div id="idResultCard" style="display:none" class="bg-emerald-50 border-2 border-emerald-300 rounded-2xl p-4 space-y-3 shadow-xs">' +
          '<div class="inline-flex items-center gap-1.5 text-xs font-black text-emerald-900">' + btnIconSpan('checkCircle', 'w-4 h-4 text-emerald-600') + '<span>ID Card शीट तैयार है</span></div>' +
          '<div class="bg-slate-900 rounded-xl p-2.5 flex items-center justify-center">' +
            '<img id="idPreviewImg" class="max-h-72 max-w-full object-contain rounded shadow" alt="Joined ID Preview" />' +
          '</div>' +
          '<div class="grid grid-cols-2 gap-2">' +
            '<button type="button" id="idDownloadJpgBtn" class="py-2.5 px-3 bg-white hover:bg-slate-50 border border-emerald-300 text-emerald-800 text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('fileGeneric', 'w-4 h-4') + '<span>JPEG डाउनलोड</span></button>' +
            '<button type="button" id="idDownloadPdfBtn" class="py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-xl shadow-xs flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('download', 'w-4 h-4') + '<span>PDF डाउनलोड</span></button>' +
          '</div>' +
          '<div class="grid grid-cols-2 gap-2">' +
            '<button type="button" id="idSendPrintBtn" class="py-2.5 px-3 bg-brand-600 hover:bg-brand-500 text-white text-xs font-black rounded-xl shadow-xs flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('print', 'w-4 h-4') + '<span>प्रिंट भेजें</span></button>' +
            '<button type="button" id="idSendDropBtn" class="py-2.5 px-3 bg-purple-600 hover:bg-purple-700 text-white text-xs font-black rounded-xl shadow-xs flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('sendPc', 'w-4 h-4') + '<span>PC में भेजें</span></button>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<!-- SUB-TOOL 3: GOVT EXAM & CUSTOM KB RESIZER -->' +
      '<div id="toolsSubResizer" style="display:none" class="space-y-3.5 step-enter">' +
        '<div id="resizerLoadingBanner" style="display:none" class="bg-indigo-50 border border-indigo-200 text-indigo-800 rounded-xl p-3 text-xs font-bold items-center gap-2">' +
          '<span class="spin border-indigo-400 border-t-indigo-700"></span><span>फ़ाइल खुल रही है...</span>' +
        '</div>' +

        '<div class="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3">' +
          '<div class="flex items-center justify-between">' +
            '<span class="text-xs font-bold text-slate-700 uppercase tracking-wider">1. फ़ॉर्म या साइज़ चुनें</span>' +
            '<button type="button" id="resizerCustomToggleBtn" class="text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-lg transition inline-flex items-center gap-1">' + btnIconSpan('sliders', 'w-3.5 h-3.5') + '<span>कस्टम साइज़</span></button>' +
          '</div>' +
          '<select id="resizerPresetSelect" class="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-800">' + presetOptionsHtml + '</select>' +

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
          '<div class="grid grid-cols-2 gap-2">' +
            '<button type="button" id="resizerSendPrintBtn" class="py-2.5 px-3 bg-brand-600 hover:bg-brand-500 text-white text-xs font-black rounded-xl shadow-xs flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('print', 'w-4 h-4') + '<span>प्रिंट भेजें</span></button>' +
            '<button type="button" id="resizerSendDropBtn" class="py-2.5 px-3 bg-purple-600 hover:bg-purple-700 text-white text-xs font-black rounded-xl shadow-xs flex items-center justify-center gap-1.5 tap-tactile">' + btnIconSpan('sendPc', 'w-4 h-4') + '<span>PC में भेजें</span></button>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function wireEvents() {
    initCropModalEvents();

    // Sub-tool navigation
    if ($('toolsBackHubBtn')) $('toolsBackHubBtn').onclick = function () { switchSubTool('hub'); };
    document.querySelectorAll('[data-subtool]').forEach(function (b) {
      b.onclick = function () { switchSubTool(b.dataset.subtool); };
    });
    document.querySelectorAll('[data-open-sub]').forEach(function (b) {
      b.onclick = function () { switchSubTool(b.dataset.openSub); };
    });

    // Scanner events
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

    // ID Card Joiner events
    $('idModeDualBtn').onclick = function () { idState.sideMode = 'dual'; renderIdJoinerUI(); };
    $('idModeSingleBtn').onclick = function () { idState.sideMode = 'single'; renderIdJoinerUI(); };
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
        idState[side] = emptyCardSide();
        if (side === 'back' && $('idBackAutoPdfHint')) $('idBackAutoPdfHint').style.display = 'none';
        idState.resultPreviewUrl = '';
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
            idState.resultPreviewUrl = '';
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

    // Resizer events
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

    renderIdJoinerUI();
    renderScannerUI();
  }

  function init() {
    var root = $('toolToolsView');
    if (!root) return;
    root.innerHTML = buildToolsMarkup();
    wireEvents();
  }

  global.CyberDocToolsUI = {
    init: init,
    openSubTool: switchSubTool
  };
})(window);
