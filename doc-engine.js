/**
 * CyberPrint Pay — Client-Side Document Engine
 * Pure browser-side (HTML5 Canvas + TypedArrays + PDF.js + Pure-JS PDF writer)
 * Ports core document scanner, perspective crop, ID card joiner, and exact-KB resizer
 * from Cyber Cafe & CSC Smart Suite PRO so customers can process documents on 4G/5G HTTPS or LAN.
 */
(function (global) {
  'use strict';

  var DPI = 300;
  var MM_TO_INCH = 1.0 / 25.4;
  var CARD_WIDTH_PX = Math.round(85.6 * MM_TO_INCH * DPI);   // 1011 px
  var CARD_HEIGHT_PX = Math.round(54.0 * MM_TO_INCH * DPI);  // 638 px
  var A4_WIDTH_PX = Math.round(210 * MM_TO_INCH * DPI);      // 2480 px
  var A4_HEIGHT_PX = Math.round(297 * MM_TO_INCH * DPI);     // 3508 px

  var FULL_FRAME_CORNERS = {
    tl: [0.0, 0.0],
    tr: [1.0, 0.0],
    br: [1.0, 1.0],
    bl: [0.0, 1.0]
  };

  var ENHANCE_MODES = ['magic_color', 'bw_xerox', 'bw_text', 'color'];

  var PORTAL_PRESETS = {
    ssc_photo: {
      name: 'SSC - Passport Photo',
      min_kb: 20, max_kb: 50, target_w: 350, target_h: 450, format: 'JPEG',
      desc: '20 KB to 50 KB (3.5cm x 4.5cm)'
    },
    ssc_sign: {
      name: 'SSC - Signature',
      min_kb: 10, max_kb: 20, target_w: 400, target_h: 200, format: 'JPEG',
      desc: '10 KB to 20 KB (4.0cm x 2.0cm)'
    },
    upsc_photo: {
      name: 'UPSC - Photo',
      min_kb: 20, max_kb: 300, target_w: 400, target_h: 500, format: 'JPEG',
      desc: '20 KB to 300 KB (Min 350x350 px)'
    },
    upsc_sign: {
      name: 'UPSC - Signature',
      min_kb: 20, max_kb: 300, target_w: 400, target_h: 250, format: 'JPEG',
      desc: '20 KB to 300 KB (Min 350x350 px)'
    },
    rrb_photo: {
      name: 'Railway (RRB) - Photo',
      min_kb: 20, max_kb: 50, target_w: 320, target_h: 400, format: 'JPEG',
      desc: '20 KB to 50 KB'
    },
    rrb_sign: {
      name: 'Railway (RRB) - Signature',
      min_kb: 10, max_kb: 20, target_w: 350, target_h: 150, format: 'JPEG',
      desc: '10 KB to 20 KB'
    },
    police_photo: {
      name: 'State Police Bharti - Photo',
      min_kb: 20, max_kb: 50, target_w: 350, target_h: 450, format: 'JPEG',
      desc: '20 KB to 50 KB'
    },
    police_sign: {
      name: 'State Police Bharti - Signature',
      min_kb: 10, max_kb: 20, target_w: 350, target_h: 150, format: 'JPEG',
      desc: '10 KB to 20 KB'
    },
    nta_photo: {
      name: 'NTA (NEET/JEE) - Photo',
      min_kb: 10, max_kb: 200, target_w: 400, target_h: 500, format: 'JPEG',
      desc: '10 KB to 200 KB'
    },
    nta_sign: {
      name: 'NTA (NEET/JEE) - Signature',
      min_kb: 4, max_kb: 30, target_w: 350, target_h: 150, format: 'JPEG',
      desc: '4 KB to 30 KB'
    },
    doc_pdf_100kb: {
      name: 'Govt Certificate (PDF < 100 KB)',
      min_kb: 10, max_kb: 100, target_w: null, target_h: null, format: 'PDF',
      desc: 'Caste / Domicile / Income / Marksheet < 100 KB'
    },
    doc_pdf_200kb: {
      name: 'Govt Document (PDF < 200 KB)',
      min_kb: 20, max_kb: 200, target_w: null, target_h: null, format: 'PDF',
      desc: 'Standard Govt Portal Document < 200 KB'
    }
  };

  function createCanvas(w, h, readFrequently) {
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    if (readFrequently) c.getContext('2d', { willReadFrequently: true });
    return c;
  }

  function releaseCanvas(c) {
    if (c && typeof c === 'object') {
      try { c.width = 0; c.height = 0; } catch (_) {}
    }
  }

  function cloneCanvas(src) {
    var c = createCanvas(src.width, src.height);
    var ctx = c.getContext('2d');
    ctx.drawImage(src, 0, 0);
    return c;
  }

  function stepResizeCanvas(srcCanvas, targetW, targetH) {
    var tw = Math.max(1, Math.round(targetW));
    var th = Math.max(1, Math.round(targetH));
    if (srcCanvas.width === tw && srcCanvas.height === th) {
      return cloneCanvas(srcCanvas);
    }

    var cur = srcCanvas;
    // Progressive halving preserves sharp text and photo detail during large downscales
    while (cur.width * 0.5 > tw && cur.height * 0.5 > th) {
      var nw = Math.max(tw, Math.floor(cur.width * 0.5));
      var nh = Math.max(th, Math.floor(cur.height * 0.5));
      var step = createCanvas(nw, nh);
      var sctx = step.getContext('2d');
      sctx.imageSmoothingEnabled = true;
      sctx.imageSmoothingQuality = 'high';
      sctx.drawImage(cur, 0, 0, nw, nh);
      if (cur !== srcCanvas) releaseCanvas(cur);
      cur = step;
    }

    var out = createCanvas(tw, th);
    var octx = out.getContext('2d');
    octx.fillStyle = '#ffffff';
    octx.fillRect(0, 0, tw, th);
    octx.imageSmoothingEnabled = true;
    octx.imageSmoothingQuality = 'high';
    octx.drawImage(cur, 0, 0, tw, th);
    if (cur !== srcCanvas) releaseCanvas(cur);
    return out;
  }

  function rotateCanvasClockwise(srcCanvas, degrees) {
    var deg = ((parseInt(degrees || 0, 10) % 360) + 360) % 360;
    if (deg === 0) return cloneCanvas(srcCanvas);
    var swap = (deg === 90 || deg === 270);
    var cw = swap ? srcCanvas.height : srcCanvas.width;
    var ch = swap ? srcCanvas.width : srcCanvas.height;
    var out = createCanvas(cw, ch);
    var ctx = out.getContext('2d');
    ctx.translate(cw / 2, ch / 2);
    ctx.rotate((deg * Math.PI) / 180);
    ctx.drawImage(srcCanvas, -srcCanvas.width / 2, -srcCanvas.height / 2);
    return out;
  }

  function isPdfFile(file) {
    if (!file) return false;
    if (file.type === 'application/pdf') return true;
    return /\.pdf$/i.test(file.name || '');
  }

  function loadImageCanvasFromFile(file, maxDim) {
    var cap = maxDim || 2400;
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        try {
          var w = img.naturalWidth || img.width;
          var h = img.naturalHeight || img.height;
          if (!w || !h) throw new Error('Invalid image dimensions');
          var scale = Math.min(1, cap / Math.max(w, h));
          var dw = Math.max(1, Math.round(w * scale));
          var dh = Math.max(1, Math.round(h * scale));
          var c = createCanvas(dw, dh);
          var ctx = c.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, dw, dh);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, dw, dh);
          URL.revokeObjectURL(url);
          resolve(c);
        } catch (err) {
          URL.revokeObjectURL(url);
          reject(err);
        }
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('Image load failed: ' + (file.name || 'file')));
      };
      img.src = url;
    });
  }

  var _resolvedWorkerSrc = '';
  async function _ensurePdfWorkerSrc() {
    if (!global.pdfjsLib || !global.pdfjsLib.GlobalWorkerOptions) return;
    if (global.pdfjsLib.GlobalWorkerOptions.workerSrc) return;
    if (_resolvedWorkerSrc) {
      global.pdfjsLib.GlobalWorkerOptions.workerSrc = _resolvedWorkerSrc;
      return;
    }
    var localWorker = 'vendor/pdf.worker.min.js';
    var cdnWorker = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
    var chosen = cdnWorker;
    if (typeof global.fetch === 'function' && global.location && /^https?:$/i.test(global.location.protocol)) {
      try {
        var r = await global.fetch(localWorker, { method: 'HEAD' });
        if (r && r.ok) chosen = localWorker;
      } catch (_) {}
    }
    _resolvedWorkerSrc = chosen;
    global.pdfjsLib.GlobalWorkerOptions.workerSrc = chosen;
  }

  async function renderPdfPageCanvas(pdfDoc, pageNum1Based, targetDpi, maxDim) {
    var dpi = targetDpi || 240;
    var cap = maxDim || 2200;
    var safeNum = Math.max(1, Math.min(pdfDoc.numPages || 1, pageNum1Based || 1));
    var page = await pdfDoc.getPage(safeNum);
    try {
      var vp1 = page.getViewport({ scale: 1 });
      var desiredScale = dpi / 72.0;
      var maxScale = cap / Math.max(1, vp1.width, vp1.height);
      var scale = Math.max(0.5, Math.min(desiredScale, maxScale));
      var vp = page.getViewport({ scale: scale });
      var c = createCanvas(Math.round(vp.width), Math.round(vp.height));
      var ctx = c.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      return c;
    } finally {
      if (page && typeof page.cleanup === 'function') {
        try { page.cleanup(); } catch (_) {}
      }
    }
  }

  async function loadPdfDocument(file) {
    if (!global.pdfjsLib) throw new Error('PDF.js library not loaded');
    await _ensurePdfWorkerSrc();
    var buf = await file.arrayBuffer();
    return global.pdfjsLib.getDocument({ data: buf }).promise;
  }

  async function loadSourcePages(file, opts) {
    opts = opts || {};
    var maxPages = opts.maxPages || 25;
    var maxDim = opts.maxDim || 2200;
    if (isPdfFile(file)) {
      var pdfDoc = await loadPdfDocument(file);
      var total = pdfDoc.numPages || 1;
      var count = Math.min(total, maxPages);
      var dpi = count <= 2 ? 240 : (count <= 6 ? 180 : 140);
      var pages = [];
      try {
        for (var p = 1; p <= count; p++) {
          pages.push(await renderPdfPageCanvas(pdfDoc, p, dpi, maxDim));
        }
      } catch (err) {
        try { if (pdfDoc && typeof pdfDoc.destroy === 'function') pdfDoc.destroy().catch(function () {}); } catch (_) {}
        throw err;
      }
      if (opts.destroyDoc && pdfDoc && typeof pdfDoc.destroy === 'function') {
        try { pdfDoc.destroy().catch(function () {}); } catch (_) {}
        pdfDoc = null;
      }
      return {
        isPdf: true,
        pageCount: total,
        loadedCount: count,
        truncated: total > count,
        pdfDoc: pdfDoc,
        canvases: pages
      };
    }
    var canvas = await loadImageCanvasFromFile(file, opts.maxImageDim || 2400);
    return { isPdf: false, pageCount: 1, loadedCount: 1, truncated: false, pdfDoc: null, canvases: [canvas] };
  }

  function canvasToBlob(canvas, mime, quality) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (blob) {
        if (!blob) reject(new Error('Canvas export failed'));
        else resolve(blob);
      }, mime || 'image/jpeg', quality);
    });
  }

  async function canvasToJpegBytes(canvas, quality) {
    var blob = await canvasToBlob(canvas, 'image/jpeg', quality);
    var buf = await blob.arrayBuffer();
    return new Uint8Array(buf);
  }

  // ---------------------------------------------------------------------------
  // Pure-JS PDF-1.4 Builder (embeds DCTDecode JPEG streams with minimal overhead)
  // ---------------------------------------------------------------------------
  function _buildPdfChunksFromJpegPages(pages, opts) {
    opts = opts || {};
    var pageMode = opts.pageMode || 'fit'; // 'a4' | 'fit'
    var A4_W_PT = 595.28;
    var A4_H_PT = 841.89;
    var chunks = [];
    var byteLen = 0;

    function pushBytes(u8) {
      chunks.push(u8);
      byteLen += u8.length;
    }
    function pushAscii(str) {
      var u8 = new Uint8Array(str.length);
      for (var i = 0; i < str.length; i++) u8[i] = str.charCodeAt(i) & 0xff;
      pushBytes(u8);
    }

    pushAscii('%PDF-1.4\n');
    pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

    var n = pages.length;
    var totalObjs = 2 + n * 3;
    var offsets = new Array(totalObjs + 1);

    var kidsRefs = [];
    for (var i = 0; i < n; i++) kidsRefs.push((3 + i * 3) + ' 0 R');

    offsets[1] = byteLen;
    pushAscii('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

    offsets[2] = byteLen;
    pushAscii('2 0 obj\n<< /Type /Pages /Kids [' + kidsRefs.join(' ') + '] /Count ' + n + ' >>\nendobj\n');

    for (var p = 0; p < n; p++) {
      var pg = pages[p];
      var pageObj = 3 + p * 3;
      var contentObj = 4 + p * 3;
      var imgObj = 5 + p * 3;

      var pw, ph, drawW, drawH, drawX, drawY;
      if (pg.pageWpt && pg.pageHpt) {
        pw = pg.pageWpt;
        ph = pg.pageHpt;
        drawW = pw;
        drawH = ph;
        drawX = 0;
        drawY = 0;
      } else if (pageMode === 'a4') {
        pw = A4_W_PT;
        ph = A4_H_PT;
        var margin = opts.marginPt !== undefined ? opts.marginPt : 0;
        var availW = pw - 2 * margin;
        var availH = ph - 2 * margin;
        var sc = Math.min(availW / pg.imgW, availH / pg.imgH);
        drawW = pg.imgW * sc;
        drawH = pg.imgH * sc;
        drawX = (pw - drawW) * 0.5;
        drawY = (ph - drawH) * 0.5;
      } else {
        var dpiRef = pg.dpi || opts.dpi || 150.0;
        pw = Math.max(72.0, pg.imgW * 72.0 / dpiRef);
        ph = Math.max(72.0, pg.imgH * 72.0 / dpiRef);
        drawW = pw;
        drawH = ph;
        drawX = 0;
        drawY = 0;
      }

      var streamTxt = 'q\n' +
        drawW.toFixed(2) + ' 0 0 ' + drawH.toFixed(2) + ' ' +
        drawX.toFixed(2) + ' ' + drawY.toFixed(2) + ' cm\n/Im0 Do\nQ\n';

      offsets[pageObj] = byteLen;
      pushAscii(
        pageObj + ' 0 obj\n' +
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pw.toFixed(2) + ' ' + ph.toFixed(2) + '] ' +
        '/Resources << /XObject << /Im0 ' + imgObj + ' 0 R >> >> /Contents ' + contentObj + ' 0 R >>\nendobj\n'
      );

      offsets[contentObj] = byteLen;
      pushAscii(
        contentObj + ' 0 obj\n<< /Length ' + streamTxt.length + ' >>\nstream\n' +
        streamTxt + 'endstream\nendobj\n'
      );

      offsets[imgObj] = byteLen;
      pushAscii(
        imgObj + ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + pg.imgW + ' /Height ' + pg.imgH +
        ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + pg.jpegBytes.length + ' >>\nstream\n'
      );
      pushBytes(pg.jpegBytes);
      pushAscii('\nendstream\nendobj\n');
    }

    var xrefOffset = byteLen;
    pushAscii('xref\n0 ' + (totalObjs + 1) + '\n');
    pushAscii('0000000000 65535 f \r\n');
    for (var objIdx = 1; objIdx <= totalObjs; objIdx++) {
      var offStr = String(offsets[objIdx]).padStart(10, '0');
      pushAscii(offStr + ' 00000 n \r\n');
    }
    pushAscii('trailer\n<< /Size ' + (totalObjs + 1) + ' /Root 1 0 R >>\nstartxref\n' + xrefOffset + '\n%%EOF\n');

    return { chunks: chunks, byteLen: byteLen };
  }

  function buildPdfFromJpegPages(pages, opts) {
    var built = _buildPdfChunksFromJpegPages(pages, opts);
    if (typeof Blob === 'function') {
      return new Blob(built.chunks, { type: 'application/pdf' });
    }
    var out = new Uint8Array(built.byteLen);
    var pos = 0;
    for (var c = 0; c < built.chunks.length; c++) {
      out.set(built.chunks[c], pos);
      pos += built.chunks[c].length;
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // Document Corner Auto-Detection & Perspective Warp
  // ---------------------------------------------------------------------------
  function cloneCorners(c) {
    return {
      tl: [c.tl[0], c.tl[1]],
      tr: [c.tr[0], c.tr[1]],
      br: [c.br[0], c.br[1]],
      bl: [c.bl[0], c.bl[1]]
    };
  }

  function orderCorners(pts) {
    var arr = pts.map(function (p) { return [Number(p[0]), Number(p[1])]; });
    var minS = Infinity, maxS = -Infinity, maxD = -Infinity, minD = Infinity;
    var tl = arr[0], br = arr[0], tr = arr[0], bl = arr[0];
    for (var i = 0; i < arr.length; i++) {
      var p = arr[i];
      var s = p[0] + p[1];
      var d = p[0] - p[1];
      if (s < minS) { minS = s; tl = p; }
      if (s > maxS) { maxS = s; br = p; }
      if (d > maxD) { maxD = d; tr = p; }
      if (d < minD) { minD = d; bl = p; }
    }
    return [tl, tr, br, bl];
  }

  function normalizeCornersDict(corners) {
    if (!corners) return null;
    if (typeof corners === 'string') {
      try { corners = JSON.parse(corners); } catch (e) { return null; }
    }
    var raw;
    if (Array.isArray(corners) && corners.length === 4) {
      raw = corners.map(function (p) {
        return Array.isArray(p) ? [Number(p[0]), Number(p[1])] : [Number(p.x), Number(p.y)];
      });
    } else if (corners.tl && corners.tr && corners.br && corners.bl) {
      raw = ['tl', 'tr', 'br', 'bl'].map(function (k) {
        var p = corners[k];
        return Array.isArray(p) ? [Number(p[0]), Number(p[1])] : [Number(p.x), Number(p.y)];
      });
    } else {
      return null;
    }
    var ordered = orderCorners(raw);
    var keys = ['tl', 'tr', 'br', 'bl'];
    var out = {};
    for (var i = 0; i < 4; i++) {
      out[keys[i]] = [
        Math.round(Math.max(0, Math.min(1, ordered[i][0])) * 100000) / 100000,
        Math.round(Math.max(0, Math.min(1, ordered[i][1])) * 100000) / 100000
      ];
    }
    return out;
  }

  function isFullFrame(corners, tol) {
    tol = tol || 0.032;
    if (!corners) return true;
    var tl = corners.tl, tr = corners.tr, br = corners.br, bl = corners.bl;
    var area = 0.5 * Math.abs(
      tl[0] * tr[1] - tr[0] * tl[1] +
      tr[0] * br[1] - br[0] * tr[1] +
      br[0] * bl[1] - bl[0] * br[1] +
      bl[0] * tl[1] - tl[0] * bl[1]
    );
    var edgeHits =
      ((tl[0] + bl[0]) * 0.5 <= tol ? 1 : 0) +
      ((tl[1] + tr[1]) * 0.5 <= tol ? 1 : 0) +
      ((tr[0] + br[0]) * 0.5 >= 1.0 - tol ? 1 : 0) +
      ((bl[1] + br[1]) * 0.5 >= 1.0 - tol ? 1 : 0);
    return edgeHits === 4 || (area >= 0.87 && edgeHits >= 3);
  }

  // Reusable scratch buffers for zero-GC morphology & connected components (single-threaded synchronous calls)
  var _morphScratchLen = 0;
  var _morphHoriz = null;
  var _morphOutA = null;
  var _morphOutB = null;
  var _morphCompMask = null;
  var _morphHullSeen = null;
  var _ccRunMax = 0;
  var _ccRunR = null;
  var _ccRunC0 = null;
  var _ccRunC1 = null;
  var _ccParent = null;
  var _ccRoots = null;
  var _ccFlag = null;
  var _ccRowCount = null;
  var _ccRowHead = null;
  var _ccRunNext = null;

  var _imgPoolLen = 0;
  var _poolTmpH = null, _poolArrBlur = null, _poolGrayBlur = null, _poolGrayU8 = null;
  var _poolGrad = null, _poolDomGx = null, _poolDomGy = null, _poolNms = null;
  var _poolCanny = null, _poolStrong = null;
  var _poolCandMasks = [];
  var _poolGradSmp = null, _poolNmsSmp = null;
  var _houghAcc = null;
  var _ransacSmpCap = 0;
  var _rSmpT = null, _rSmpN = null, _rSmpW = null, _rSmpPol = null;
  var _rBinMaxN = 64;
  var _rBinW = new Float32Array(12 * 64);
  var _rBinWT = new Float32Array(12 * 64);
  var _rBinWN = new Float32Array(12 * 64);
  var _rBinCnt = new Int32Array(12 * 64);
  var _rUsedBins = new Int32Array(12 * 64);
  var _rFitT = null, _rFitN = null, _rFitW = null;

  function _ensureImagePool(len) {
    if (len > _imgPoolLen) {
      _imgPoolLen = len;
      _poolTmpH = new Float32Array(len * 3);
      _poolArrBlur = new Float32Array(len * 3);
      _poolGrayBlur = new Float32Array(len);
      _poolGrayU8 = new Uint8Array(len);
      _poolGrad = new Float32Array(len);
      _poolDomGx = new Float32Array(len);
      _poolDomGy = new Float32Array(len);
      _poolNms = new Float32Array(len);
      _poolCanny = new Uint8Array(len);
      _poolStrong = new Uint8Array(len);
      _poolCandMasks = [];
      for (var i = 0; i < 10; i++) _poolCandMasks.push(new Uint8Array(len));
      _poolGradSmp = new Float32Array(Math.ceil(len / 4) + 16);
      _poolNmsSmp = new Float32Array(Math.ceil(len / 4) + 16);
    }
  }

  function _ensureRansacSmpCap(cap) {
    if (cap > _ransacSmpCap) {
      _ransacSmpCap = cap;
      _rSmpT = new Float32Array(cap);
      _rSmpN = new Float32Array(cap);
      _rSmpW = new Float32Array(cap);
      _rSmpPol = new Int8Array(cap);
      _rFitT = new Float32Array(cap);
      _rFitN = new Float32Array(cap);
      _rFitW = new Float32Array(cap);
    }
  }

  function _ensureMorphScratch(len) {
    if (len > _morphScratchLen) {
      _morphScratchLen = len;
      _morphHoriz = new Uint8Array(len);
      _morphOutA = new Uint8Array(len);
      _morphOutB = new Uint8Array(len);
      _morphCompMask = new Uint8Array(len);
      _morphHullSeen = new Uint8Array(len);
    }
  }

  function _ensureCCScratch(maxRuns, h) {
    if (!_ccRowCount || _ccRowCount.length < h) {
      _ccRowCount = new Int32Array(h);
      _ccRowHead = new Int32Array(h);
    }
    if (maxRuns > _ccRunMax) {
      _ccRunMax = maxRuns;
      _ccRunR = new Int32Array(maxRuns);
      _ccRunC0 = new Int32Array(maxRuns);
      _ccRunC1 = new Int32Array(maxRuns);
      _ccParent = new Int32Array(maxRuns);
      _ccRoots = new Int32Array(maxRuns);
      _ccFlag = new Int32Array(maxRuns);
      _ccRunNext = new Int32Array(maxRuns);
    }
  }

  function _histMedianFromCounts(hist, total) {
    if (!total) return 0;
    var midLo = (total - 1) >> 1;
    var midHi = total >> 1;
    var cum = 0, vLo = -1, vHi = -1;
    for (var i = 0; i < 256; i++) {
      cum += hist[i];
      if (vLo < 0 && cum > midLo) vLo = i;
      if (cum > midHi) { vHi = i; break; }
    }
    return 0.5 * (vLo + vHi);
  }

  function _binaryDilateInto(mask, w, h, radius, padVal, out) {
    if (radius <= 0) {
      if (out !== mask) out.set(mask);
      return out;
    }
    var len = w * h;
    _ensureMorphScratch(len);
    var horiz = _morphHoriz;
    var pv = padVal ? 1 : 0;
    var hInitLim = Math.min(w - 1, radius);
    for (var y = 0; y < h; y++) {
      var rowOff = y * w;
      var cnt = 0;
      for (var kx = 0; kx <= hInitLim; kx++) {
        if (mask[rowOff + kx]) cnt++;
      }
      for (var x = 0; x < w; x++) {
        horiz[rowOff + x] = (cnt > 0 || (pv && (x < radius || x + radius >= w))) ? 1 : 0;
        var outIdx = x - radius;
        if (outIdx >= 0 && mask[rowOff + outIdx]) cnt--;
        var inIdx = x + radius + 1;
        if (inIdx < w && mask[rowOff + inIdx]) cnt++;
      }
    }
    var vInitLim = Math.min(h - 1, radius);
    for (var x2 = 0; x2 < w; x2++) {
      var cnt2 = 0;
      for (var ky = 0; ky <= vInitLim; ky++) {
        if (horiz[ky * w + x2]) cnt2++;
      }
      for (var y2 = 0; y2 < h; y2++) {
        out[y2 * w + x2] = (cnt2 > 0 || (pv && (y2 < radius || y2 + radius >= h))) ? 1 : 0;
        var outY = y2 - radius;
        if (outY >= 0 && horiz[outY * w + x2]) cnt2--;
        var inY = y2 + radius + 1;
        if (inY < h && horiz[inY * w + x2]) cnt2++;
      }
    }
    return out;
  }

  function _binaryDilate(mask, w, h, radius, padVal) {
    if (radius <= 0) return mask;
    return _binaryDilateInto(mask, w, h, radius, padVal, new Uint8Array(w * h));
  }

  function _binaryErodeInto(mask, w, h, radius, out) {
    if (radius <= 0) {
      if (out !== mask) out.set(mask);
      return out;
    }
    var len = w * h;
    _ensureMorphScratch(len);
    var horiz = _morphHoriz;
    var hInitLim = Math.min(w - 1, radius);
    for (var y = 0; y < h; y++) {
      var rowOff = y * w;
      var zCnt = 0;
      for (var kx = 0; kx <= hInitLim; kx++) {
        if (!mask[rowOff + kx]) zCnt++;
      }
      for (var x = 0; x < w; x++) {
        horiz[rowOff + x] = (zCnt === 0 && x >= radius && x + radius < w) ? 1 : 0;
        var outIdx = x - radius;
        if (outIdx >= 0 && !mask[rowOff + outIdx]) zCnt--;
        var inIdx = x + radius + 1;
        if (inIdx < w && !mask[rowOff + inIdx]) zCnt++;
      }
    }
    var vInitLim = Math.min(h - 1, radius);
    for (var x2 = 0; x2 < w; x2++) {
      var zCnt2 = 0;
      for (var ky = 0; ky <= vInitLim; ky++) {
        if (!horiz[ky * w + x2]) zCnt2++;
      }
      for (var y2 = 0; y2 < h; y2++) {
        out[y2 * w + x2] = (zCnt2 === 0 && y2 >= radius && y2 + radius < h) ? 1 : 0;
        var outY = y2 - radius;
        if (outY >= 0 && !horiz[outY * w + x2]) zCnt2--;
        var inY = y2 + radius + 1;
        if (inY < h && !horiz[inY * w + x2]) zCnt2++;
      }
    }
    return out;
  }

  function _binaryErode(mask, w, h, radius) {
    if (radius <= 0) return mask;
    return _binaryErodeInto(mask, w, h, radius, new Uint8Array(w * h));
  }

  function _connectedRunsFast(mask, w, h, targetVal) {
    _ensureCCScratch(Math.max(256, ((w + 1) >> 1) * h), h);
    var rowHead = _ccRowHead;
    var rowCount = _ccRowCount;
    var runR = _ccRunR, runC0 = _ccRunC0, runC1 = _ccRunC1, runNext = _ccRunNext;
    var nRuns = 0;
    for (var r = 0; r < h; r++) {
      var off = r * w;
      var c = 0;
      var head = -1, tail = -1, cnt = 0;
      while (c < w) {
        if ((mask[off + c] ? 1 : 0) === targetVal) {
          var c0 = c;
          while (c < w && (mask[off + c] ? 1 : 0) === targetVal) c++;
          var id = nRuns++;
          runR[id] = r;
          runC0[id] = c0;
          runC1[id] = c;
          runNext[id] = -1;
          if (head < 0) head = id; else runNext[tail] = id;
          tail = id;
          cnt++;
        } else {
          c++;
        }
      }
      rowHead[r] = head;
      rowCount[r] = cnt;
    }
    if (nRuns === 0) return 0;

    var parent = _ccParent;
    for (var i = 0; i < nRuns; i++) parent[i] = i;

    function find(x) {
      while (parent[x] !== x) {
        parent[x] = parent[parent[x]];
        x = parent[x];
      }
      return x;
    }

    for (var r2 = 0; r2 < h - 1; r2++) {
      if (!rowCount[r2] || !rowCount[r2 + 1]) continue;
      var uId = rowHead[r2];
      var lId = rowHead[r2 + 1];
      while (uId >= 0 && lId >= 0) {
        var u0 = runC0[uId], u1 = runC1[uId];
        var l0 = runC0[lId], l1 = runC1[lId];
        if (u0 < l1 && l0 < u1) {
          var ru = find(uId), rl = find(lId);
          if (ru !== rl) parent[rl] = ru;
        }
        if (u1 < l1) uId = runNext[uId]; else lId = runNext[lId];
      }
    }

    var roots = _ccRoots;
    for (var k = 0; k < nRuns; k++) roots[k] = find(k);
    return nRuns;
  }

  function _fillHolesInPlace(mask, w, h, out) {
    var nRuns = _connectedRunsFast(mask, w, h, 0);
    if (out !== mask) out.set(mask);
    if (!nRuns) return out;
    var flag = _ccFlag;
    for (var i0 = 0; i0 < nRuns; i0++) flag[i0] = 0;
    var runR = _ccRunR, runC0 = _ccRunC0, runC1 = _ccRunC1, roots = _ccRoots;
    for (var i = 0; i < nRuns; i++) {
      if (runR[i] === 0 || runR[i] === h - 1 || runC0[i] === 0 || runC1[i] === w) {
        flag[roots[i]] = 1;
      }
    }
    for (var j = 0; j < nRuns; j++) {
      if (!flag[roots[j]]) {
        var off = runR[j] * w;
        var c0 = runC0[j], c1 = runC1[j];
        for (var c = c0; c < c1; c++) out[off + c] = 1;
      }
    }
    return out;
  }

  function _fillHoles(mask, w, h) {
    return _fillHolesInPlace(mask, w, h, new Uint8Array(w * h));
  }

  function _largestComponentInto(mask, w, h, out) {
    var nRuns = _connectedRunsFast(mask, w, h, 1);
    if (!nRuns) return null;
    var areas = _ccFlag;
    for (var i0 = 0; i0 < nRuns; i0++) areas[i0] = 0;
    var runR = _ccRunR, runC0 = _ccRunC0, runC1 = _ccRunC1, roots = _ccRoots;
    for (var i = 0; i < nRuns; i++) {
      areas[roots[i]] += (runC1[i] - runC0[i]);
    }
    var bestRoot = -1, bestArea = -1;
    for (var k = 0; k < nRuns; k++) {
      if (areas[k] > bestArea) { bestArea = areas[k]; bestRoot = k; }
    }
    if (bestArea < 25) return null;
    out.fill(0);
    for (var j = 0; j < nRuns; j++) {
      if (roots[j] === bestRoot) {
        var off = runR[j] * w;
        var c0 = runC0[j], c1 = runC1[j];
        for (var c = c0; c < c1; c++) out[off + c] = 1;
      }
    }
    return out;
  }

  function _largestComponent(mask, w, h) {
    return _largestComponentInto(mask, w, h, new Uint8Array(w * h));
  }

  function _convexHull(points) {
    var seen = new Set();
    var pts = [];
    for (var i = 0; i < points.length; i++) {
      var key = (points[i][0] << 14) | points[i][1];
      if (!seen.has(key)) {
        seen.add(key);
        pts.push([points[i][0], points[i][1]]);
      }
    }
    pts.sort(function (a, b) { return a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]; });
    if (pts.length <= 3) return pts;

    function cross(o, a, b) {
      return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    }
    var lower = [];
    for (var j = 0; j < pts.length; j++) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], pts[j]) <= 0) {
        lower.pop();
      }
      lower.push(pts[j]);
    }
    var upper = [];
    for (var k = pts.length - 1; k >= 0; k--) {
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], pts[k]) <= 0) {
        upper.pop();
      }
      upper.push(pts[k]);
    }
    lower.pop();
    upper.pop();
    return lower.concat(upper);
  }

  function _minAreaRect(hull) {
    if (hull.length < 3) {
      var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (var i = 0; i < hull.length; i++) {
        if (hull[i][0] < minX) minX = hull[i][0];
        if (hull[i][1] < minY) minY = hull[i][1];
        if (hull[i][0] > maxX) maxX = hull[i][0];
        if (hull[i][1] > maxY) maxY = hull[i][1];
      }
      return [[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]];
    }

    var bestArea = Infinity;
    var bestBox = null;
    var angles = new Set();
    for (var e = 0; e < hull.length; e++) {
      var p0 = hull[e], p1 = hull[(e + 1) % hull.length];
      angles.add(Math.atan2(p1[1] - p0[1], p1[0] - p0[0]));
    }

    angles.forEach(function (ang) {
      var ca = Math.cos(ang), sa = Math.sin(ang);
      var u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
      for (var j = 0; j < hull.length; j++) {
        var hx = hull[j][0], hy = hull[j][1];
        var u = hx * ca + hy * sa;
        var v = -hx * sa + hy * ca;
        if (u < u0) u0 = u; if (u > u1) u1 = u;
        if (v < v0) v0 = v; if (v > v1) v1 = v;
      }
      var area = (u1 - u0) * (v1 - v0);
      if (area < bestArea) {
        bestArea = area;
        var uvs = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
        bestBox = uvs.map(function (uv) {
          return [uv[0] * ca - uv[1] * sa, uv[0] * sa + uv[1] * ca];
        });
      }
    });
    return orderCorners(bestBox);
  }

  function _median(arr) {
    if (!arr.length) return 0;
    var s = Float64Array.from(arr).sort();
    var m = s.length >> 1;
    return (s.length & 1) ? s[m] : 0.5 * (s[m - 1] + s[m]);
  }

  function _percentile(arr, pct) {
    if (!arr.length) return 0;
    var s = Float64Array.from(arr).sort();
    var idx = Math.max(0, Math.min(s.length - 1, (pct / 100.0) * (s.length - 1)));
    var lo = Math.floor(idx), hi = Math.ceil(idx);
    if (lo === hi) return s[lo];
    return s[lo] + (s[hi] - s[lo]) * (idx - lo);
  }

  function _lineIntersection(p1, d1, p2, d2) {
    var det = d1[0] * (-d2[1]) - d1[1] * (-d2[0]);
    if (Math.abs(det) < 1e-8) return null;
    var rhsX = p2[0] - p1[0], rhsY = p2[1] - p1[1];
    var t = (rhsX * (-d2[1]) - rhsY * (-d2[0])) / det;
    return [p1[0] + t * d1[0], p1[1] + t * d1[1]];
  }

  function _refinePerspectiveQuad(rect, boundaryPts, grad, w, h) {
    var lines = [];
    for (var i = 0; i < 4; i++) {
      var p0 = rect[i], p1 = rect[(i + 1) % 4];
      var vx = p1[0] - p0[0], vy = p1[1] - p0[1];
      var sideLen = Math.hypot(vx, vy);
      if (sideLen < 12) {
        lines.push([p0, [vx / Math.max(1e-6, sideLen), vy / Math.max(1e-6, sideLen)]]);
        continue;
      }
      var ux = vx / sideLen, uy = vy / sideLen;
      var nx = uy, ny = -ux;
      var tol = Math.max(4.0, sideLen * 0.12);
      var nearTs = [], nearNs = [];
      for (var k = 0; k < boundaryPts.length; k++) {
        var rx = boundaryPts[k][0] - p0[0], ry = boundaryPts[k][1] - p0[1];
        var tp = rx * ux + ry * uy;
        var np = rx * nx + ry * ny;
        if (tp >= 0.12 * sideLen && tp <= 0.88 * sideLen && Math.abs(np) <= tol) {
          nearTs.push(tp);
          nearNs.push(np);
        }
      }
      if (nearTs.length < 4) { lines.push([p0, [ux, uy]]); continue; }

      var snapped = [];
      var nBins = 12;
      for (var b = 0; b < nBins; b++) {
        var tLo = (0.12 + 0.76 * b / nBins) * sideLen;
        var tHi = (0.12 + 0.76 * (b + 1) / nBins) * sideLen;
        var maxN = -Infinity;
        var any = false;
        for (var j = 0; j < nearTs.length; j++) {
          if (nearTs[j] >= tLo && nearTs[j] < tHi) {
            if (nearNs[j] > maxN) maxN = nearNs[j];
            any = true;
          }
        }
        if (!any) continue;
        var tMid = 0.5 * (tLo + tHi);
        var bx = p0[0] + tMid * ux + maxN * nx;
        var by = p0[1] + tMid * uy + maxN * ny;
        var bestG = -1, bestPt = [bx, by];
        for (var off = -2; off <= 2; off++) {
          var candX = bx + off * nx, candY = by + off * ny;
          var cx = Math.round(candX), cy = Math.round(candY);
          if (cx >= 0 && cx < w && cy >= 0 && cy < h) {
            var gv = grad[cy * w + cx];
            if (gv > bestG) { bestG = gv; bestPt = [candX, candY]; }
          }
        }
        snapped.push(bestPt);
      }
      if (snapped.length < 4) { lines.push([p0, [ux, uy]]); continue; }

      var st = [], sn = [];
      for (var s = 0; s < snapped.length; s++) {
        var sx = snapped[s][0] - p0[0], sy = snapped[s][1] - p0[1];
        st.push(sx * ux + sy * uy);
        sn.push(sx * nx + sy * ny);
      }
      var medN = _median(sn);
      var madN = Math.max(1.5, _median(sn.map(function (v) { return Math.abs(v - medN); })));
      var stIn = [], snIn = [];
      for (var m = 0; m < sn.length; m++) {
        if (Math.abs(sn[m] - medN) <= 2.2 * madN) { stIn.push(st[m]); snIn.push(sn[m]); }
      }
      if (stIn.length < 3) { stIn = st; snIn = sn; }

      var tMean = 0, nMean = 0;
      for (var a = 0; a < stIn.length; a++) { tMean += stIn[a]; nMean += snIn[a]; }
      tMean /= stIn.length; nMean /= snIn.length;

      var num = 0, den = 0;
      for (var d = 0; d < stIn.length; d++) {
        num += (stIn[d] - tMean) * (snIn[d] - nMean);
        den += (stIn[d] - tMean) * (stIn[d] - tMean);
      }
      var slope = den > 1e-6 ? (num / den) : 0.0;
      if (Math.abs(slope) > 0.45) slope = 0.0;
      var intercept = nMean - slope * tMean;
      var origin = [p0[0] + intercept * nx, p0[1] + intercept * ny];
      var dx = ux + slope * nx, dy = uy + slope * ny;
      var dNorm = Math.hypot(dx, dy);
      lines.push([origin, [dx / dNorm, dy / dNorm]]);
    }

    var quad = [];
    for (var q = 0; q < 4; q++) {
      var prevL = lines[(q + 3) % 4], currL = lines[q];
      var pt = _lineIntersection(prevL[0], prevL[1], currL[0], currL[1]);
      if (!pt) return rect;
      quad.push([Math.max(0, Math.min(w - 1, pt[0])), Math.max(0, Math.min(h - 1, pt[1]))]);
    }
    quad = orderCorners(quad);
    for (var qi = 0; qi < 4; qi++) {
      var va = [quad[(qi + 3) % 4][0] - quad[qi][0], quad[(qi + 3) % 4][1] - quad[qi][1]];
      var vb = [quad[(qi + 1) % 4][0] - quad[qi][0], quad[(qi + 1) % 4][1] - quad[qi][1]];
      var n1 = Math.hypot(va[0], va[1]), n2 = Math.hypot(vb[0], vb[1]);
      if (n1 < 12 || n2 < 12) return rect;
      var cosA = (va[0] * vb[0] + va[1] * vb[1]) / (n1 * n2);
      if (Math.abs(cosA) > 0.55) return rect;
    }
    return quad;
  }

  function _fitWeightedLineTN(ptsT, ptsN, ptsW) {
    if (!ptsT.length) return null;
    var wSum = 0, tMean = 0, nMean = 0;
    for (var i = 0; i < ptsT.length; i++) {
      var wt = ptsW ? ptsW[i] : 1.0;
      wSum += wt;
      tMean += wt * ptsT[i];
      nMean += wt * ptsN[i];
    }
    if (wSum <= 1e-6) return null;
    tMean /= wSum;
    nMean /= wSum;
    var num = 0, den = 0;
    for (var j = 0; j < ptsT.length; j++) {
      var wj = ptsW ? ptsW[j] : 1.0;
      var dt = ptsT[j] - tMean;
      num += wj * dt * (ptsN[j] - nMean);
      den += wj * dt * dt;
    }
    var slope = den > 1e-6 ? (num / den) : 0.0;
    return { slope: slope, intercept: nMean - slope * tMean };
  }

  function _refineQuadEdgesRansac(quad, cannyEdges, grad, domGx, domGy, w, h) {
    if (!quad || quad.length !== 4) return quad;
    var ordered = orderCorners(quad);
    var cx = 0, cy = 0;
    for (var c0 = 0; c0 < 4; c0++) { cx += ordered[c0][0]; cy += ordered[c0][1]; }
    cx *= 0.25; cy *= 0.25;

    var lines = [];
    for (var s = 0; s < 4; s++) {
      var p0 = ordered[s], p1 = ordered[(s + 1) % 4];
      var vx = p1[0] - p0[0], vy = p1[1] - p0[1];
      var sideLen = Math.hypot(vx, vy);
      if (sideLen < 12) return ordered;
      var ux = vx / sideLen, uy = vy / sideLen;
      var nxOut = uy, nyOut = -ux;
      var midX = 0.5 * (p0[0] + p1[0]), midY = 0.5 * (p0[1] + p1[1]);
      if ((midX - cx) * nxOut + (midY - cy) * nyOut < 0) {
        nxOut = -nxOut; nyOut = -nyOut;
      }

      // Clip scanline x-interval [xLo, xHi] to rotated band around edge (|np| <= tol, tp in [0.04*L, 0.96*L])
      var tol = Math.max(8.0, Math.min(28.0, sideLen * 0.14));
      var cornerPtsX = [
        p0[0] + 0.04 * vx - tol * nxOut, p0[0] + 0.04 * vx + tol * nxOut,
        p0[0] + 0.96 * vx - tol * nxOut, p0[0] + 0.96 * vx + tol * nxOut
      ];
      var cornerPtsY = [
        p0[1] + 0.04 * vy - tol * nyOut, p0[1] + 0.04 * vy + tol * nyOut,
        p0[1] + 0.96 * vy - tol * nyOut, p0[1] + 0.96 * vy + tol * nyOut
      ];
      var minBy = Math.max(1, Math.floor(Math.min.apply(null, cornerPtsY)));
      var maxBy = Math.min(h - 2, Math.ceil(Math.max.apply(null, cornerPtsY)));
      var bandMinX = Math.max(1, Math.floor(Math.min.apply(null, cornerPtsX)));
      var bandMaxX = Math.min(w - 2, Math.ceil(Math.max.apply(null, cornerPtsX)));
      var bandEdgeA = [0, 1, 3, 2], bandEdgeB = [1, 3, 2, 0];

      var smpCap = Math.min(w * h, Math.max(512, Math.round(sideLen * (tol * 2 + 4))));
      _ensureRansacSmpCap(smpCap);

      var smpLen = 0;
      var posW = 0, negW = 0;
      for (var y = minBy; y <= maxBy; y++) {
        var xLoF = bandMaxX + 1, xHiF = bandMinX - 1;
        for (var be = 0; be < 4; be++) {
          var ia = bandEdgeA[be], ib = bandEdgeB[be];
          var ya = cornerPtsY[ia], yb = cornerPtsY[ib];
          if ((y >= ya && y <= yb) || (y >= yb && y <= ya)) {
            var dyb = yb - ya;
            if (Math.abs(dyb) > 1e-4) {
              var xInt = cornerPtsX[ia] + ((y - ya) * (cornerPtsX[ib] - cornerPtsX[ia])) / dyb;
              if (xInt < xLoF) xLoF = xInt;
              if (xInt > xHiF) xHiF = xInt;
            }
          }
        }
        var xLo = Math.max(bandMinX, Math.floor(xLoF));
        var xHi = Math.min(bandMaxX, Math.ceil(xHiF));
        if (xLo > xHi) continue;
        var rOff = y * w;
        var ry = y - p0[1];
        for (var x = xLo; x <= xHi; x++) {
          var idx = rOff + x;
          var gMag = grad[idx];
          if (!cannyEdges[idx] && gMag < 14.0) continue;
          var rx = x - p0[0];
          var tp = rx * ux + ry * uy;
          if (tp < 0.04 * sideLen || tp > 0.96 * sideLen) continue;
          var np = rx * nxOut + ry * nyOut;
          if (Math.abs(np) > tol) continue;

          var dGx = domGx[idx], dGy = domGy[idx];
          var domMag = Math.sqrt(dGx * dGx + dGy * dGy);
          if (domMag < 1e-6) continue;
          var gnProj = dGx * nxOut + dGy * nyOut;
          var alignCos = Math.abs(gnProj) / domMag;
          if (alignCos < 0.72) continue;

          var wt = (gMag < 80.0 ? gMag : 80.0) * (cannyEdges[idx] ? 1.35 : 0.75) * alignCos;
          var pol = gnProj >= 0 ? 1 : -1;
          if (pol > 0) posW += wt; else negW += wt;
          if (smpLen >= _ransacSmpCap) _ensureRansacSmpCap(_ransacSmpCap * 2);
          _rSmpT[smpLen] = tp;
          _rSmpN[smpLen] = np;
          _rSmpW[smpLen] = wt;
          _rSmpPol[smpLen] = pol;
          smpLen++;
        }
      }

      if (smpLen < 6) {
        lines.push([p0, [ux, uy]]);
        continue;
      }

      // Filter to dominant gradient polarity if clearly consistent along side
      var usePolFilter = false;
      var domPol = posW >= negW ? 1 : -1;
      if (Math.max(posW, negW) >= 1.85 * Math.max(1.0, Math.min(posW, negW))) {
        var polCnt = 0;
        for (var pk = 0; pk < smpLen; pk++) if (_rSmpPol[pk] === domPol) polCnt++;
        if (polCnt >= 6) usePolFilter = true;
      }

      // Partition [0.04 * sideLen, 0.96 * sideLen] into 12 buckets, merge into flat 1px n-clusters (zero object alloc)
      var nBuckets = 12;
      var tStart = 0.04 * sideLen, tSpan = Math.max(1.0, 0.92 * sideLen);
      var nOff = 31;
      var usedLen = 0;
      for (var si = 0; si < smpLen; si++) {
        if (usePolFilter && _rSmpPol[si] !== domPol) continue;
        var stp = _rSmpT[si], snp = _rSmpN[si], swt = _rSmpW[si];
        var bIdx = Math.floor(((stp - tStart) / tSpan) * nBuckets);
        if (bIdx < 0) bIdx = 0; else if (bIdx >= nBuckets) bIdx = nBuckets - 1;
        var nBin = Math.round(snp) + nOff;
        if (nBin < 0) nBin = 0; else if (nBin >= 64) nBin = 63;
        var cellIdx = (bIdx << 6) + nBin;
        if (_rBinCnt[cellIdx] === 0) _rUsedBins[usedLen++] = cellIdx;
        _rBinW[cellIdx] += swt;
        _rBinWT[cellIdx] += swt * stp;
        _rBinWN[cellIdx] += swt * snp;
        _rBinCnt[cellIdx] += 1;
      }

      var bPerBucket = [[], [], [], [], [], [], [], [], [], [], [], []];
      for (var ui = 0; ui < usedLen; ui++) {
        var ci3 = _rUsedBins[ui];
        var bBucket = ci3 >> 6;
        var cSw = _rBinW[ci3];
        bPerBucket[bBucket].push({ b: bBucket, t: _rBinWT[ci3] / cSw, n: _rBinWN[ci3] / cSw, w: cSw, cnt: _rBinCnt[ci3] });
        _rBinW[ci3] = 0; _rBinWT[ci3] = 0; _rBinWN[ci3] = 0; _rBinCnt[ci3] = 0;
      }

      var seeds = [];
      var clB = [], clT = [], clN = [], clW = [], clCnt = [];
      for (var b2 = 0; b2 < nBuckets; b2++) {
        var bList = bPerBucket[b2];
        if (!bList.length) continue;
        bList.sort(function (a, b) { return b.w - a.w; });
        var first = bList[0];
        seeds.push(first);
        var limit = Math.min(6, bList.length);
        for (var kc = 0; kc < limit; kc++) {
          var ck = bList[kc];
          clB.push(ck.b); clT.push(ck.t); clN.push(ck.n); clW.push(ck.w); clCnt.push(ck.cnt);
        }
        for (var k2 = 1; k2 < limit; k2++) {
          if (Math.abs(bList[k2].n - first.n) >= 3.5 && bList[k2].w >= first.w * 0.25) {
            seeds.push(bList[k2]);
            break;
          }
        }
      }

      if (seeds.length < 2) {
        lines.push([p0, [ux, uy]]);
        continue;
      }

      var bestScore = -1.0;
      var bestHyp = null;
      var inlierTol = 2.0;

      var hypSlope = [0.0], hypInt = [0.0];
      for (var s1 = 0; s1 < seeds.length; s1++) {
        for (var s2 = s1 + 1; s2 < seeds.length; s2++) {
          if (Math.abs(seeds[s2].b - seeds[s1].b) < 2) continue;
          var dtS = seeds[s2].t - seeds[s1].t;
          if (Math.abs(dtS) < sideLen * 0.12) continue;
          var slp = (seeds[s2].n - seeds[s1].n) / dtS;
          if (Math.abs(slp) > 0.45) continue;
          hypSlope.push(slp);
          hypInt.push(seeds[s1].n - slp * seeds[s1].t);
        }
      }

      var nCl = clT.length;
      for (var hi = 0; hi < hypSlope.length; hi++) {
        var hSlp = hypSlope[hi], hInt = hypInt[hi];
        var hitMask = 0;
        var wScore = 0.0;
        var nSum = 0.0, nCnt = 0;
        for (var ai = 0; ai < nCl; ai++) {
          var diff = clN[ai] - (hInt + hSlp * clT[ai]);
          if (diff <= inlierTol && diff >= -inlierTol) {
            wScore += clW[ai];
            hitMask |= (1 << clB[ai]);
            nSum += clN[ai] * clCnt[ai];
            nCnt += clCnt[ai];
          }
        }
        if (nCnt < 4) continue;
        var bucketCnt = 0;
        for (var mBit = 0; mBit < 12; mBit++) {
          if ((hitMask >> mBit) & 1) bucketCnt++;
        }
        var avgN = nSum / nCnt;
        var totalHypScore = wScore + bucketCnt * 28.0 + (avgN > -1.0 ? 0.5 * Math.min(6.0, avgN + 1.0) : 0.0);
        if (totalHypScore > bestScore) {
          bestScore = totalHypScore;
          bestHyp = { slope: hSlp, intercept: hInt };
        }
      }

      if (!bestHyp) {
        lines.push([p0, [ux, uy]]);
        continue;
      }

      var fitLen = 0;
      for (var fi = 0; fi < smpLen; fi++) {
        if (usePolFilter && _rSmpPol[fi] !== domPol) continue;
        var ft = _rSmpT[fi], fn = _rSmpN[fi];
        var df = fn - (bestHyp.intercept + bestHyp.slope * ft);
        if (df <= 2.2 && df >= -2.2) {
          _rFitT[fitLen] = ft; _rFitN[fitLen] = fn; _rFitW[fitLen] = _rSmpW[fi];
          fitLen++;
        }
      }
      var refit = fitLen ? _fitWeightedLineTN(_rFitT.subarray(0, fitLen), _rFitN.subarray(0, fitLen), _rFitW.subarray(0, fitLen)) : null;
      if (!refit) refit = bestHyp;
      var fSlope = Math.abs(refit.slope) <= 0.45 ? refit.slope : bestHyp.slope;
      var fInt = Math.abs(refit.slope) <= 0.45 ? refit.intercept : bestHyp.intercept;
      var origin = [p0[0] + fInt * nxOut, p0[1] + fInt * nyOut];
      var dx = ux + fSlope * nxOut, dy = uy + fSlope * nyOut;
      var dNorm = Math.hypot(dx, dy);
      lines.push([origin, [dx / dNorm, dy / dNorm]]);
    }

    var outQuad = [];
    for (var q = 0; q < 4; q++) {
      var prevL = lines[(q + 3) % 4], currL = lines[q];
      var pt = _lineIntersection(prevL[0], prevL[1], currL[0], currL[1]);
      if (!pt || pt[0] < -0.10 * w || pt[0] > 1.10 * w || pt[1] < -0.10 * h || pt[1] > 1.10 * h) {
        return ordered;
      }
      outQuad.push([Math.max(0, Math.min(w - 1, pt[0])), Math.max(0, Math.min(h - 1, pt[1]))]);
    }
    outQuad = orderCorners(outQuad);
    for (var qi = 0; qi < 4; qi++) {
      var va = [outQuad[(qi + 3) % 4][0] - outQuad[qi][0], outQuad[(qi + 3) % 4][1] - outQuad[qi][1]];
      var vb = [outQuad[(qi + 1) % 4][0] - outQuad[qi][0], outQuad[(qi + 1) % 4][1] - outQuad[qi][1]];
      var n1 = Math.hypot(va[0], va[1]), n2 = Math.hypot(vb[0], vb[1]);
      if (n1 < 12 || n2 < 12) return ordered;
      var cosA = (va[0] * vb[0] + va[1] * vb[1]) / (n1 * n2);
      if (Math.abs(cosA) > 0.65) return ordered;
    }
    return outQuad;
  }

  function _scoreQuadCandidate(quad, arrBlur, grayBlur, grad, domGx, domGy, strongEdges, totalStrong, w, h, consistentBg) {
    if (!quad || quad.length !== 4) return -1;
    var ordered = orderCorners(quad);
    var area = 0;
    for (var i = 0; i < 4; i++) {
      var a = ordered[i], b = ordered[(i + 1) % 4];
      area += a[0] * b[1] - b[0] * a[1];
    }
    area = 0.5 * Math.abs(area);
    var areaRatio = area / Math.max(1, w * h);
    if (areaRatio < 0.06 || areaRatio > 0.96) return -1;

    // Ensure non-degenerate convex quad with sensible corner angles
    var cx = 0, cy = 0;
    for (var c0 = 0; c0 < 4; c0++) { cx += ordered[c0][0]; cy += ordered[c0][1]; }
    cx *= 0.25; cy *= 0.25;
    for (var qi = 0; qi < 4; qi++) {
      var prev = ordered[(qi + 3) % 4], curr = ordered[qi], next = ordered[(qi + 1) % 4];
      var vaX = prev[0] - curr[0], vaY = prev[1] - curr[1];
      var vbX = next[0] - curr[0], vbY = next[1] - curr[1];
      var n1 = Math.hypot(vaX, vaY), n2 = Math.hypot(vbX, vbY);
      if (n1 < 12 || n2 < 12) return -1;
      var cosA = (vaX * vbX + vaY * vbY) / (n1 * n2);
      if (Math.abs(cosA) > 0.80) return -1;
    }

    var edgeHits =
      ((ordered[0][0] + ordered[3][0]) * 0.5 <= 0.024 * w ? 1 : 0) +
      ((ordered[0][1] + ordered[1][1]) * 0.5 <= 0.024 * h ? 1 : 0) +
      ((ordered[1][0] + ordered[2][0]) * 0.5 >= 0.976 * w ? 1 : 0) +
      ((ordered[2][1] + ordered[3][1]) * 0.5 >= 0.976 * h ? 1 : 0);
    if (edgeHits === 4 || (areaRatio >= 0.90 && edgeHits >= 3)) return -1;

    var wTop = Math.hypot(ordered[1][0] - ordered[0][0], ordered[1][1] - ordered[0][1]);
    var wBot = Math.hypot(ordered[2][0] - ordered[3][0], ordered[2][1] - ordered[3][1]);
    var hLeft = Math.hypot(ordered[3][0] - ordered[0][0], ordered[3][1] - ordered[0][1]);
    var hRight = Math.hypot(ordered[2][0] - ordered[1][0], ordered[2][1] - ordered[1][1]);
    var aw = Math.max(wTop, wBot), ah = Math.max(hLeft, hRight);
    var ratio = Math.max(aw, ah) / Math.max(1, Math.min(aw, ah));
    if (ratio > 3.2) return -1;

    var sideStats = [];
    var contrastSum = 0, contrastCnt = 0;
    var whiteOutsideSides = 0;
    var whiteOutsideTotalFrac = 0;

    for (var s = 0; s < 4; s++) {
      var p0 = ordered[s], p1 = ordered[(s + 1) % 4];
      var vx = p1[0] - p0[0], vy = p1[1] - p0[1];
      var slen = Math.hypot(vx, vy);
      var ux = vx / slen, uy = vy / slen;
      // Ensure (nxOut, nyOut) points outward away from quad centroid
      var nxOut = uy, nyOut = -ux;
      var midX = 0.5 * (p0[0] + p1[0]), midY = 0.5 * (p0[1] + p1[1]);
      if ((midX - cx) * nxOut + (midY - cy) * nyOut < 0) {
        nxOut = -nxOut; nyOut = -nyOut;
      }

      var sideSamples = [];
      var activeCnt = 0;
      var sideWhiteCnt = 0, sideWhiteTot = 0;
      for (var k = 1; k < 24; k++) {
        var t = k / 24.0;
        var bx = p0[0] + vx * t, by = p0[1] + vy * t;
        var localBest = 0;
        for (var off = -2; off <= 2; off++) {
          var px = Math.round(bx + off * nxOut), py = Math.round(by + off * nyOut);
          if (px >= 0 && px < w && py >= 0 && py < h) {
            var idxG = py * w + px;
            var gv = grad[idxG];
            var dm = Math.hypot(domGx[idxG], domGy[idxG]);
            var align = dm > 1e-6 ? Math.abs(domGx[idxG] * nxOut + domGy[idxG] * nyOut) / dm : 0.0;
            var ag = gv * (0.25 + 0.75 * align);
            if (ag > localBest) localBest = ag;
          }
        }
        // Saturate very strong internal contrast edges so clean outer borders aren't overpowered by bold headers
        var capped = Math.min(localBest, 55.0);
        sideSamples.push(capped);
        if (capped >= 7.0) activeCnt++;

        var ix = Math.round(bx - 4.0 * nxOut), iy = Math.round(by - 4.0 * nyOut);
        var ox = Math.round(bx + 4.0 * nxOut), oy = Math.round(by + 4.0 * nyOut);
        if (ix >= 0 && ix < w && iy >= 0 && iy < h && ox >= 0 && ox < w && oy >= 0 && oy < h) {
          var iIdx = (iy * w + ix) * 3, oIdx = (oy * w + ox) * 3;
          var dr = arrBlur[iIdx] - arrBlur[oIdx];
          var dg = arrBlur[iIdx + 1] - arrBlur[oIdx + 1];
          var db = arrBlur[iIdx + 2] - arrBlur[oIdx + 2];
          contrastSum += Math.min(75.0, Math.sqrt(dr * dr + dg * dg + db * db));
          contrastCnt++;

          var inGray = grayBlur[iy * w + ix];
          var outGray = grayBlur[oy * w + ox];

          // Detect quads that shrunk inside a white margin around an internal box/banner
          var oxFar = Math.round(bx + 9.0 * nxOut), oyFar = Math.round(by + 9.0 * nyOut);
          if (oxFar >= 0 && oxFar < w && oyFar >= 0 && oyFar < h) {
            var outFarGray = grayBlur[oyFar * w + oxFar];
            var satOut = Math.max(arrBlur[oIdx], arrBlur[oIdx + 1], arrBlur[oIdx + 2]) - Math.min(arrBlur[oIdx], arrBlur[oIdx + 1], arrBlur[oIdx + 2]);
            var bgDistOut = consistentBg
              ? Math.hypot(arrBlur[oIdx] - consistentBg[0], arrBlur[oIdx + 1] - consistentBg[1], arrBlur[oIdx + 2] - consistentBg[2])
              : 30.0;
            sideWhiteTot++;
            if (outGray > 185 && outFarGray > 180 && satOut < 25 && grad[oy * w + ox] < 15 &&
                (bgDistOut > 24.0 || outGray > inGray + 18.0)) {
              sideWhiteCnt++;
            }
          }
        }
      }

      if (sideWhiteTot > 0) {
        var swFrac = sideWhiteCnt / sideWhiteTot;
        whiteOutsideTotalFrac += swFrac * 0.25;
        if (swFrac > 0.35) whiteOutsideSides++;
      }

      // Measure unoccluded collinear support on top 60% & top 40% of samples
      sideSamples.sort(function (x, y) { return x - y; });
      var nSamp = sideSamples.length;
      var iTop60 = Math.max(0, nSamp - Math.ceil(nSamp * 0.60));
      var iTop40 = Math.max(0, nSamp - Math.ceil(nSamp * 0.40));
      var sum60 = 0, sum40 = 0;
      for (var si6 = iTop60; si6 < nSamp; si6++) sum60 += sideSamples[si6];
      for (var si4 = iTop40; si4 < nSamp; si4++) sum40 += sideSamples[si4];

      sideStats.push({
        activeFrac: activeCnt / nSamp,
        top60: sum60 / Math.max(1, nSamp - iTop60),
        top40: sum40 / Math.max(1, nSamp - iTop40)
      });
    }

    // Disqualify only if shrunk inside white margin across >=3 sides (an overlapping white sheet on 1-2 sides stays eligible)
    if (whiteOutsideSides >= 3 || (whiteOutsideSides >= 2 && whiteOutsideTotalFrac > 0.48)) return -1;

    var byCov = sideStats.map(function (st) { return st.activeFrac; }).sort(function (a, b) { return a - b; });
    var by60 = sideStats.map(function (st) { return st.top60; }).sort(function (a, b) { return a - b; });
    var by40 = sideStats.map(function (st) { return st.top40; }).sort(function (a, b) { return a - b; });

    // Require 3 sides clearly tracked (>=45% coverage) AND allow heavy (~55-65%) occlusion on at most 1 side (>=28% anchor)
    if (byCov[1] < 0.45 || by60[1] < 7.8) return -1;
    if (byCov[0] < 0.28 || by40[0] < 7.2) return -1;

    var edgeScore = 0.25 * (by60[0] + by60[1] + by60[2] + by60[3]);
    var covBonus = 6.0 * (0.25 * (byCov[0] + byCov[1] + byCov[2] + byCov[3]));
    var contrastScore = contrastCnt ? contrastSum / contrastCnt : 0;
    if (edgeScore < 8.0 && contrastScore < 13.0) return -1;

    // Fast scanline-bounded interior check to measure outside strong edges (clutter tolerance instead of hard cutoff)
    var minX = Math.max(0, Math.floor(Math.min(ordered[0][0], ordered[1][0], ordered[2][0], ordered[3][0])) - 3);
    var maxX = Math.min(w - 1, Math.ceil(Math.max(ordered[0][0], ordered[1][0], ordered[2][0], ordered[3][0])) + 3);
    var minY = Math.max(0, Math.floor(Math.min(ordered[0][1], ordered[1][1], ordered[2][1], ordered[3][1])) - 3);
    var maxY = Math.min(h - 1, Math.ceil(Math.max(ordered[0][1], ordered[1][1], ordered[2][1], ordered[3][1])) + 3);

    var insideStrong = 0;
    for (var y = minY; y <= maxY; y++) {
      var rowMinX = 1e9, rowMaxX = -1e9, hitsX = 0;
      for (var e = 0; e < 4; e++) {
        var q0 = ordered[e], q1 = ordered[(e + 1) % 4];
        var yMinE = q0[1] < q1[1] ? q0[1] - 0.01 : q1[1] - 0.01;
        var yMaxE = q0[1] > q1[1] ? q0[1] + 0.01 : q1[1] + 0.01;
        var dyE = q1[1] - q0[1];
        if (y >= yMinE && y <= yMaxE && (dyE > 1e-4 || dyE < -1e-4)) {
          var tx = q0[0] + (y - q0[1]) * (q1[0] - q0[0]) / dyE;
          if (tx < rowMinX) rowMinX = tx;
          if (tx > rowMaxX) rowMaxX = tx;
          hitsX++;
        }
      }
      if (hitsX < 2) continue;
      var xLo = Math.max(2, Math.floor(rowMinX) - 3);
      var xHi = Math.min(w - 3, Math.ceil(rowMaxX) + 3);
      var rowOff = y * w;
      for (var x = xLo; x <= xHi; x++) {
        if (strongEdges[rowOff + x]) insideStrong++;
      }
    }
    var outsideStrong = Math.max(0, totalStrong - insideStrong);
    var outsideFrac = outsideStrong / Math.max(1, totalStrong);

    var whiteOutsidePenalty = whiteOutsideSides >= 2 ? 24.0 * whiteOutsideTotalFrac : 0.0;
    var areaBonus = 12.0 * Math.sqrt(areaRatio);
    var weakSidePenalty = by60[0] < 9.5 ? (9.5 - by60[0]) * 1.1 : 0;

    return edgeScore + covBonus + 0.35 * contrastScore + areaBonus - 6.0 * Math.min(0.65, outsideFrac) - whiteOutsidePenalty - weakSidePenalty;
  }

  function _snapQuadOutward(quad, arrBlur, grayBlur, grad, w, h) {
    if (!quad || quad.length !== 4) return quad;
    var ordered = orderCorners(quad);
    var cx = 0, cy = 0;
    for (var c = 0; c < 4; c++) { cx += ordered[c][0]; cy += ordered[c][1]; }
    cx *= 0.25; cy *= 0.25;

    var edgeLines = [];
    for (var s = 0; s < 4; s++) {
      var p0 = ordered[s], p1 = ordered[(s + 1) % 4];
      var vx = p1[0] - p0[0], vy = p1[1] - p0[1];
      var slen = Math.hypot(vx, vy);
      if (slen < 12) return ordered;
      var ux = vx / slen, uy = vy / slen;
      var nxOut = uy, nyOut = -ux;
      var midX = 0.5 * (p0[0] + p1[0]), midY = 0.5 * (p0[1] + p1[1]);
      if ((midX - cx) * nxOut + (midY - cy) * nyOut < 0) {
        nxOut = -nxOut; nyOut = -nyOut;
      }

      var maxOut = Math.min(18, Math.max(6, Math.round(slen * 0.06)));
      // Sample median reference interior paper tone (immune to partial finger/object occlusion)
      var refRs = [], refGs = [], refBs = [], refGrays = [], baseGrad = 0;
      for (var k = 2; k <= 14; k++) {
        var t = k / 16.0;
        var bx = p0[0] + vx * t, by = p0[1] + vy * t;
        var rx = Math.round(bx - 6.0 * nxOut), ry = Math.round(by - 6.0 * nyOut);
        if (rx >= 0 && rx < w && ry >= 0 && ry < h) {
          var ri = (ry * w + rx) * 3;
          refRs.push(arrBlur[ri]); refGs.push(arrBlur[ri + 1]); refBs.push(arrBlur[ri + 2]);
          refGrays.push(grayBlur[ry * w + rx]);
        }
        var gx0 = Math.round(bx), gy0 = Math.round(by);
        if (gx0 >= 0 && gx0 < w && gy0 >= 0 && gy0 < h) baseGrad += grad[gy0 * w + gx0];
      }
      if (!refRs.length) { edgeLines.push([p0, [ux, uy]]); continue; }
      var refR = _median(refRs), refG = _median(refGs), refB = _median(refBs);
      var refGray = _median(refGrays);
      baseGrad /= 13.0;

      // Test shifting the edge outward along (nxOut, nyOut); look for outermost valid edge
      var bestOff = 0;
      var bestMetric = -1e9;
      for (var off = -2; off <= maxOut; off++) {
        var gVals = [], cSum = 0, paperMatch = 0, okCnt = 0;
        for (var k2 = 2; k2 <= 14; k2++) {
          var t2 = k2 / 16.0;
          var cxp = p0[0] + vx * t2 + off * nxOut;
          var cyp = p0[1] + vy * t2 + off * nyOut;
          var px = Math.round(cxp), py = Math.round(cyp);
          var ix = Math.round(cxp - 3.0 * nxOut), iy = Math.round(cyp - 3.0 * nyOut);
          var ox = Math.round(cxp + 3.0 * nxOut), oy = Math.round(cyp + 3.0 * nyOut);
          if (px < 1 || px >= w - 1 || py < 1 || py >= h - 1 || ix < 0 || ix >= w || iy < 0 || iy >= h || ox < 0 || ox >= w || oy < 0 || oy >= h) continue;
          gVals.push(grad[py * w + px]);
          var iIdx = (iy * w + ix) * 3, oIdx = (oy * w + ox) * 3;
          var cDiff = Math.hypot(arrBlur[iIdx] - arrBlur[oIdx], arrBlur[iIdx + 1] - arrBlur[oIdx + 1], arrBlur[iIdx + 2] - arrBlur[oIdx + 2]);
          cSum += cDiff;
          var inG = grayBlur[iy * w + ix];
          if (inG >= Math.max(150, refGray - 25) || Math.hypot(arrBlur[iIdx] - refR, arrBlur[iIdx + 1] - refG, arrBlur[iIdx + 2] - refB) < 28) {
            paperMatch++;
          }
          okCnt++;
        }
        if (okCnt < 6) continue;
        gVals.sort(function (a, b) { return b - a; });
        var topK = Math.max(4, Math.ceil(gVals.length * 0.65));
        var gTopSum = 0;
        for (var gi = 0; gi < topK; gi++) gTopSum += gVals[gi];
        var gTopAvg = gTopSum / topK;
        var cAvg = cSum / okCnt;
        var pFrac = paperMatch / okCnt;
        if (off > 1 && pFrac < 0.38) break;
        var metric = gTopAvg + 0.32 * cAvg + (off > 0 ? 0.55 * off * pFrac : 0);
        if (off === 0 && baseGrad > 25 && pFrac < 0.65) metric += 3.0;
        if (metric > bestMetric && (off <= 1 || (gTopAvg >= Math.max(7.5, baseGrad * 0.50) && pFrac >= 0.42))) {
          bestMetric = metric;
          bestOff = off;
        }
      }
      edgeLines.push([[p0[0] + bestOff * nxOut, p0[1] + bestOff * nyOut], [ux, uy]]);
    }

    var snapped = [];
    for (var q = 0; q < 4; q++) {
      var lPrev = edgeLines[(q + 3) % 4], lCurr = edgeLines[q];
      var pt = _lineIntersection(lPrev[0], lPrev[1], lCurr[0], lCurr[1]);
      if (!pt) return ordered;
      snapped.push([Math.max(0, Math.min(w - 1, pt[0])), Math.max(0, Math.min(h - 1, pt[1]))]);
    }
    return orderCorners(snapped);
  }

  function _detectHoughQuadCandidates(arrBlur, grayBlur, grad, domGx, domGy, cannyEdges, w, h) {
    var diag = Math.ceil(Math.hypot(w, h));
    var rhoBins = diag + 1;
    var accSize = 180 * rhoBins;
    if (!_houghAcc || _houghAcc.length < accSize) _houghAcc = new Float32Array(accSize);
    else _houghAcc.fill(0, 0, accSize);
    var acc = _houghAcc;
    var cosT = new Float32Array(180);
    var sinT = new Float32Array(180);
    var orientHist = new Float32Array(18); // 5-degree bins modulo 90 degrees

    for (var th = 0; th < 180; th++) {
      var rad = th * Math.PI / 180.0;
      cosT[th] = Math.cos(rad);
      sinT[th] = Math.sin(rad);
    }

    for (var y = 2; y < h - 2; y++) {
      var row = y * w;
      for (var x = 2; x < w - 2; x++) {
        var idx = row + x;
        if (!cannyEdges[idx]) continue;
        var gMag = grad[idx];
        var voteW = Math.min(gMag, 120.0);
        var angDeg = Math.atan2(domGy[idx], domGx[idx]) * (180.0 / Math.PI);
        var baseTh = Math.round(angDeg) % 180;
        if (baseTh < 0) baseTh += 180;

        var oBin = Math.floor((baseTh % 90) / 5);
        orientHist[oBin] += voteW;

        for (var dt = -2; dt <= 2; dt++) {
          var tIdx = (baseTh + dt + 180) % 180;
          var rho = x * cosT[tIdx] + y * sinT[tIdx];
          var rIdx = Math.round((rho + diag) * 0.5);
          if (rIdx >= 0 && rIdx < rhoBins) {
            var kw = dt === 0 ? 1.0 : (Math.abs(dt) === 1 ? 0.65 : 0.30);
            acc[tIdx * rhoBins + rIdx] += voteW * kw;
          }
        }
      }
    }

    // Score orthogonal orientation bins and keep top 2 distinct pairs (resists large tilted hand/paper clutter)
    var orientBinsScored = [];
    for (var b = 0; b < 18; b++) {
      var bPrev = (b + 17) % 18, bNext = (b + 1) % 18;
      var sc = orientHist[b] + 0.55 * (orientHist[bPrev] + orientHist[bNext]);
      orientBinsScored.push({ bin: b, deg: b * 5.0 + 2.5, score: sc });
    }
    orientBinsScored.sort(function (a, b) { return b.score - a.score; });

    var orientPairs = [];
    if (orientBinsScored.length) orientPairs.push(orientBinsScored[0].deg);
    for (var oi = 1; oi < orientBinsScored.length && orientPairs.length < 2; oi++) {
      var candDeg = orientBinsScored[oi].deg;
      var dPair = Math.abs(candDeg - orientPairs[0]);
      if (dPair > 45.0) dPair = 90.0 - dPair;
      if (dPair >= 15.0 && orientBinsScored[oi].score >= orientBinsScored[0].score * 0.35) {
        orientPairs.push(candDeg);
      }
    }

    // Lowered peak floor preserves edges with up to ~55% occlusion
    var minPeakScore = Math.max(52.0, Math.min(w, h) * 1.15);
    var rawPeaks = [];
    for (var th2 = 0; th2 < 180; th2++) {
      var rowA = th2 * rhoBins;
      for (var r2 = 1; r2 < rhoBins - 1; r2++) {
        var v = acc[rowA + r2];
        if (v < minPeakScore) continue;
        if (v >= acc[rowA + r2 - 1] && v >= acc[rowA + r2 + 1]) {
          rawPeaks.push({ theta: th2, rho: r2 * 2.0 - diag, score: v });
        }
      }
    }
    rawPeaks.sort(function (a, b) { return b.score - a.score; });

    var peaks = [];
    var minSep = Math.max(8.0, Math.min(w, h) * 0.035);
    for (var pi = 0; pi < rawPeaks.length && peaks.length < 90; pi++) {
      var cand = rawPeaks[pi];
      var dup = false;
      for (var pj = 0; pj < peaks.length; pj++) {
        var ex = peaks[pj];
        var dTh = Math.abs(cand.theta - ex.theta);
        var cRho = cand.rho, eRho = ex.rho;
        if (dTh > 90) {
          dTh = 180 - dTh;
          cRho = -cRho;
        }
        if (dTh <= 8 && Math.abs(cRho - eRho) <= minSep) {
          dup = true; break;
        }
      }
      if (!dup) peaks.push(cand);
    }

    function assignFamily(targetDeg) {
      var radT = targetDeg * Math.PI / 180.0;
      var ux = Math.cos(radT), uy = Math.sin(radT);
      var all = [];
      for (var k = 0; k < peaks.length; k++) {
        var pk = peaks[k];
        var dTh = Math.abs(pk.theta - targetDeg);
        if (dTh > 90) dTh = 180 - dTh;
        if (dTh <= 34.0) {
          var nx = cosT[pk.theta], ny = sinT[pk.theta], rr = pk.rho;
          if (nx * ux + ny * uy < 0) { nx = -nx; ny = -ny; rr = -rr; }
          var p0 = [rr * nx, rr * ny];
          all.push({ pt: p0, dir: [-ny, nx], nx: nx, ny: ny, proj: rr, score: pk.score });
        }
      }
      if (all.length <= 7) return all;

      var maxScore = all[0].score;
      var strong = all.filter(function (l) { return l.score >= maxScore * 0.18; });
      var out = all.slice(0, 4);
      var byProj = strong.slice().sort(function (a, b) { return a.proj - b.proj; });
      var extremes = byProj.slice(0, 2).concat(byProj.slice(-2));
      for (var ei = 0; ei < extremes.length; ei++) {
        if (out.indexOf(extremes[ei]) === -1) out.push(extremes[ei]);
      }
      return out.slice(0, 7);
    }

    var minSideGap = Math.min(w, h) * 0.16;
    var ranked = [];
    for (var opIdx = 0; opIdx < orientPairs.length; opIdx++) {
      var alpha = orientPairs[opIdx];
      var beta = (alpha + 90.0) % 180.0;
      var famA = assignFamily(alpha);
      var famB = assignFamily(beta);
      if (famA.length < 2 || famB.length < 2) continue;

      for (var a1 = 0; a1 < famA.length; a1++) {
        for (var a2 = a1 + 1; a2 < famA.length; a2++) {
          if (Math.abs(famA[a1].proj - famA[a2].proj) < minSideGap) continue;
          for (var b1 = 0; b1 < famB.length; b1++) {
            for (var b2 = b1 + 1; b2 < famB.length; b2++) {
              if (Math.abs(famB[b1].proj - famB[b2].proj) < minSideGap) continue;
              var c1 = _lineIntersection(famA[a1].pt, famA[a1].dir, famB[b1].pt, famB[b1].dir);
              var c2 = _lineIntersection(famA[a1].pt, famA[a1].dir, famB[b2].pt, famB[b2].dir);
              var c3 = _lineIntersection(famA[a2].pt, famA[a2].dir, famB[b2].pt, famB[b2].dir);
              var c4 = _lineIntersection(famA[a2].pt, famA[a2].dir, famB[b1].pt, famB[b1].dir);
              if (!c1 || !c2 || !c3 || !c4) continue;

              var q = [c1, c2, c3, c4];
              var outOfBounds = false;
              for (var vi = 0; vi < 4; vi++) {
                if (q[vi][0] < -0.06 * w || q[vi][0] > 1.06 * w || q[vi][1] < -0.06 * h || q[vi][1] > 1.06 * h) {
                  outOfBounds = true; break;
                }
                q[vi] = [Math.max(0, Math.min(w - 1, q[vi][0])), Math.max(0, Math.min(h - 1, q[vi][1]))];
              }
              if (outOfBounds) continue;

              var oq = orderCorners(q);
              var qArea = 0;
              for (var ai = 0; ai < 4; ai++) {
                var pa = oq[ai], pb = oq[(ai + 1) % 4];
                qArea += pa[0] * pb[1] - pb[0] * pa[1];
              }
              qArea = 0.5 * Math.abs(qArea);
              var qRatio = qArea / Math.max(1, w * h);
              if (qRatio < 0.08 || qRatio > 0.94) continue;

              // Fast occlusion-resilient perimeter pre-score (18 samples/side with +-1px Canny tolerance)
              var sideSupports = [];
              for (var s = 0; s < 4; s++) {
                var s0 = oq[s], s1 = oq[(s + 1) % 4];
                var hitS = 0, totS = 0;
                for (var k = 1; k < 19; k++) {
                  var t = k / 19.0;
                  var px = Math.round(s0[0] + (s1[0] - s0[0]) * t);
                  var py = Math.round(s0[1] + (s1[1] - s0[1]) * t);
                  if (px < 1 || px >= w - 1 || py < 1 || py >= h - 1) continue;
                  totS++;
                  var rRow = py * w;
                  if (cannyEdges[rRow + px] || cannyEdges[rRow + px - 1] || cannyEdges[rRow + px + 1] ||
                      cannyEdges[(py - 1) * w + px] || cannyEdges[(py + 1) * w + px] || grad[rRow + px] > 14.0) {
                    hitS++;
                  }
                }
                sideSupports.push(totS ? hitS / totS : 0);
              }
              sideSupports.sort(function (a, b) { return a - b; });
              if (sideSupports[0] < 0.25 || sideSupports[1] < 0.42) continue;
              var trimSup = (sideSupports[0] * 0.6 + sideSupports[1] + sideSupports[2] + sideSupports[3]) / 3.6;

              var quickScore = trimSup * 42.0 + Math.sqrt(qRatio) * 14.0 +
                0.004 * Math.min(4000, famA[a1].score + famA[a2].score + famB[b1].score + famB[b2].score);
              ranked.push({ quad: oq, quick: quickScore });
            }
          }
        }
      }
    }

    ranked.sort(function (a, b) { return b.quick - a.quick; });
    var out = [];
    for (var ri = 0; ri < Math.min(6, ranked.length); ri++) out.push(ranked[ri].quad);
    return out;
  }

  function detectDocumentCorners(srcCanvas) {
    var origW = srcCanvas.width, origH = srcCanvas.height;
    if (origW < 32 || origH < 32) {
      return { detected: false, corners: cloneCorners(FULL_FRAME_CORNERS), confidence: 0 };
    }

    var maxDim = 360;
    var scale = Math.min(1.0, maxDim / Math.max(origW, origH));
    var sw = Math.max(24, Math.round(origW * scale));
    var sh = Math.max(24, Math.round(origH * scale));
    var small = createCanvas(sw, sh, true);
    var sctx = small.getContext('2d', { willReadFrequently: true });
    sctx.imageSmoothingEnabled = true;
    sctx.drawImage(srcCanvas, 0, 0, sw, sh);
    var rgba = sctx.getImageData(0, 0, sw, sh).data;
    releaseCanvas(small);
    var len = sw * sh;
    _ensureImagePool(len);
    _ensureMorphScratch(len);

    // Separable 5x5 Gaussian blur ([1, 4, 6, 4, 1] / 16) reusing module typed-array pool
    var tmpH = _poolTmpH;
    for (var y = 0; y < sh; y++) {
      var yOff = y * sw;
      for (var x = 0; x < sw; x++) {
        var xM2 = Math.max(0, x - 2), xM1 = Math.max(0, x - 1);
        var xP1 = Math.min(sw - 1, x + 1), xP2 = Math.min(sw - 1, x + 2);
        var iM2 = (yOff + xM2) * 4, iM1 = (yOff + xM1) * 4, i0 = (yOff + x) * 4;
        var iP1 = (yOff + xP1) * 4, iP2 = (yOff + xP2) * 4;
        var o3 = (yOff + x) * 3;
        tmpH[o3]     = (rgba[iM2]     + 4 * rgba[iM1]     + 6 * rgba[i0]     + 4 * rgba[iP1]     + rgba[iP2])     / 16.0;
        tmpH[o3 + 1] = (rgba[iM2 + 1] + 4 * rgba[iM1 + 1] + 6 * rgba[i0 + 1] + 4 * rgba[iP1 + 1] + rgba[iP2 + 1]) / 16.0;
        tmpH[o3 + 2] = (rgba[iM2 + 2] + 4 * rgba[iM1 + 2] + 6 * rgba[i0 + 2] + 4 * rgba[iP1 + 2] + rgba[iP2 + 2]) / 16.0;
      }
    }
    var arrBlur = _poolArrBlur;
    var grayBlur = _poolGrayBlur;
    var grayU8 = _poolGrayU8;
    for (var yB = 0; yB < sh; yB++) {
      var yM2 = Math.max(0, yB - 2) * sw, yM1 = Math.max(0, yB - 1) * sw, y0 = yB * sw;
      var yP1 = Math.min(sh - 1, yB + 1) * sw, yP2 = Math.min(sh - 1, yB + 2) * sw;
      for (var xB = 0; xB < sw; xB++) {
        var pM2 = (yM2 + xB) * 3, pM1 = (yM1 + xB) * 3, p0 = (y0 + xB) * 3;
        var pP1 = (yP1 + xB) * 3, pP2 = (yP2 + xB) * 3;
        var rV = (tmpH[pM2]     + 4 * tmpH[pM1]     + 6 * tmpH[p0]     + 4 * tmpH[pP1]     + tmpH[pP2])     / 16.0;
        var gV = (tmpH[pM2 + 1] + 4 * tmpH[pM1 + 1] + 6 * tmpH[p0 + 1] + 4 * tmpH[pP1 + 1] + tmpH[pP2 + 1]) / 16.0;
        var bV = (tmpH[pM2 + 2] + 4 * tmpH[pM1 + 2] + 6 * tmpH[p0 + 2] + 4 * tmpH[pP1 + 2] + tmpH[pP2 + 2]) / 16.0;
        arrBlur[p0] = rV; arrBlur[p0 + 1] = gV; arrBlur[p0 + 2] = bV;
        var gv = 0.299 * rV + 0.587 * gV + 0.114 * bV;
        grayBlur[y0 + xB] = gv;
        grayU8[y0 + xB] = gv < 0 ? 0 : (gv > 255 ? 255 : (gv + 0.5) | 0);
      }
    }

    // Multi-channel Sobel gradient + dominant signed orientation (domGx, domGy)
    var grad = _poolGrad;
    var domGx = _poolDomGx;
    var domGy = _poolDomGy;
    var gradSamples = _poolGradSmp;
    var gradSmpLen = 0;
    for (var y2 = 0; y2 < sh; y2++) {
      var yUp = Math.max(0, y2 - 1) * sw, yMid = y2 * sw, yDn = Math.min(sh - 1, y2 + 1) * sw;
      for (var x2 = 0; x2 < sw; x2++) {
        var xLt = Math.max(0, x2 - 1), xRt = Math.min(sw - 1, x2 + 1);
        var pLU = (yUp + xLt) * 3, pCU = (yUp + x2) * 3, pRU = (yUp + xRt) * 3;
        var pLC = (yMid + xLt) * 3,                     pRC = (yMid + xRt) * 3;
        var pLD = (yDn + xLt) * 3, pCD = (yDn + x2) * 3, pRD = (yDn + xRt) * 3;

        var gx0 = ((arrBlur[pRU]     + 2 * arrBlur[pRC]     + arrBlur[pRD])     - (arrBlur[pLU]     + 2 * arrBlur[pLC]     + arrBlur[pLD]))     * 0.25;
        var gx1 = ((arrBlur[pRU + 1] + 2 * arrBlur[pRC + 1] + arrBlur[pRD + 1]) - (arrBlur[pLU + 1] + 2 * arrBlur[pLC + 1] + arrBlur[pLD + 1])) * 0.25;
        var gx2 = ((arrBlur[pRU + 2] + 2 * arrBlur[pRC + 2] + arrBlur[pRD + 2]) - (arrBlur[pLU + 2] + 2 * arrBlur[pLC + 2] + arrBlur[pLD + 2])) * 0.25;
        var gy0 = ((arrBlur[pLD]     + 2 * arrBlur[pCD]     + arrBlur[pRD])     - (arrBlur[pLU]     + 2 * arrBlur[pCU]     + arrBlur[pRU]))     * 0.25;
        var gy1 = ((arrBlur[pLD + 1] + 2 * arrBlur[pCD + 1] + arrBlur[pRD + 1]) - (arrBlur[pLU + 1] + 2 * arrBlur[pCU + 1] + arrBlur[pRU + 1])) * 0.25;
        var gy2 = ((arrBlur[pLD + 2] + 2 * arrBlur[pCD + 2] + arrBlur[pRD + 2]) - (arrBlur[pLU + 2] + 2 * arrBlur[pCU + 2] + arrBlur[pRU + 2])) * 0.25;

        var g0 = gx0 * gx0 + gy0 * gy0, g1 = gx1 * gx1 + gy1 * gy1, g2 = gx2 * gx2 + gy2 * gy2;
        var idx2 = yMid + x2;
        if (g0 >= g1 && g0 >= g2) { domGx[idx2] = gx0; domGy[idx2] = gy0; }
        else if (g1 >= g0 && g1 >= g2) { domGx[idx2] = gx1; domGy[idx2] = gy1; }
        else { domGx[idx2] = gx2; domGy[idx2] = gy2; }

        var gMag = Math.sqrt(0.65 * Math.max(g0, g1, g2) + 0.35 * ((g0 + g1 + g2) / 3.0));
        grad[idx2] = gMag;
        if ((x2 & 1) === 0 && (y2 & 1) === 0) gradSamples[gradSmpLen++] = gMag;
      }
    }

    // 4-Direction Canny Non-Maximum Suppression (NMS) + Hysteresis
    var nms = _poolNms;
    nms.fill(0, 0, len);
    var nmsSamples = _poolNmsSmp;
    var nmsSmpLen = 0;
    for (var yn = 1; yn < sh - 1; yn++) {
      var rn = yn * sw;
      for (var xn = 1; xn < sw - 1; xn++) {
        var idn = rn + xn;
        var gC = grad[idn];
        if (gC < 3.0) continue;
        var dxn = domGx[idn], dyn = domGy[idn];
        var ax = Math.abs(dxn), ay = Math.abs(dyn);
        var gA = 0, gB = 0;
        if (ay <= ax * 0.41421356) {
          gA = grad[idn - 1]; gB = grad[idn + 1];
        } else if (ay >= ax * 2.41421356) {
          gA = grad[idn - sw]; gB = grad[idn + sw];
        } else if (dxn * dyn > 0) {
          gA = grad[idn - sw - 1]; gB = grad[idn + sw + 1];
        } else {
          gA = grad[idn - sw + 1]; gB = grad[idn + sw - 1];
        }
        if (gC >= gA && gC >= gB) {
          nms[idn] = gC;
          if ((xn & 1) === 0 && (yn & 1) === 0) nmsSamples[nmsSmpLen++] = gC;
        }
      }
    }

    var cannyHi = Math.max(18.0, nmsSmpLen ? _percentile(nmsSamples.subarray(0, nmsSmpLen), 86) : 22.0);
    var cannyLo = Math.max(7.0, cannyHi * 0.40);
    var cannyEdges = _poolCanny;
    cannyEdges.fill(0, 0, len);
    var stack = [];
    for (var ci0 = 0; ci0 < len; ci0++) {
      if (nms[ci0] >= cannyHi) { cannyEdges[ci0] = 1; stack.push(ci0); }
    }
    while (stack.length > 0) {
      var cur = stack.pop();
      var cxp = cur % sw, cyp = (cur - cxp) / sw;
      for (var ddy = -1; ddy <= 1; ddy++) {
        var ny = cyp + ddy;
        if (ny < 1 || ny >= sh - 1) continue;
        for (var ddx = -1; ddx <= 1; ddx++) {
          if (ddx === 0 && ddy === 0) continue;
          var nx = cxp + ddx;
          if (nx < 1 || nx >= sw - 1) continue;
          var nbi = ny * sw + nx;
          if (!cannyEdges[nbi] && nms[nbi] >= cannyLo) {
            cannyEdges[nbi] = 1;
            stack.push(nbi);
          }
        }
      }
    }

    // Fast histogram-based border strip background estimation (zero per-pixel arrays)
    var m = Math.max(3, Math.floor(Math.min(sw, sh) / 30));
    var sHistR = [new Int32Array(256), new Int32Array(256), new Int32Array(256), new Int32Array(256)];
    var sHistG = [new Int32Array(256), new Int32Array(256), new Int32Array(256), new Int32Array(256)];
    var sHistB = [new Int32Array(256), new Int32Array(256), new Int32Array(256), new Int32Array(256)];
    var sHistGray = [new Int32Array(256), new Int32Array(256), new Int32Array(256), new Int32Array(256)];
    var sCnt = [0, 0, 0, 0];
    var allHistR = new Int32Array(256), allHistG = new Int32Array(256), allHistB = new Int32Array(256);
    var allCnt = 0;

    function addStripSample(si, pixIdx) {
      var j3 = pixIdx * 3;
      var rU = arrBlur[j3] < 0 ? 0 : (arrBlur[j3] > 255 ? 255 : (arrBlur[j3] + 0.5) | 0);
      var gU = arrBlur[j3 + 1] < 0 ? 0 : (arrBlur[j3 + 1] > 255 ? 255 : (arrBlur[j3 + 1] + 0.5) | 0);
      var bU = arrBlur[j3 + 2] < 0 ? 0 : (arrBlur[j3 + 2] > 255 ? 255 : (arrBlur[j3 + 2] + 0.5) | 0);
      sHistR[si][rU]++; sHistG[si][gU]++; sHistB[si][bU]++;
      sHistGray[si][grayU8[pixIdx]]++;
      sCnt[si]++;
      allHistR[rU]++; allHistG[gU]++; allHistB[bU]++;
      allCnt++;
    }

    for (var sy = 0; sy < sh; sy++) {
      var yOffS = sy * sw;
      for (var sx = 0; sx < sw; sx++) {
        var pixIdx = yOffS + sx;
        if (sy < m) addStripSample(0, pixIdx);
        if (sy >= sh - m) addStripSample(1, pixIdx);
        if (sx < m) addStripSample(2, pixIdx);
        if (sx >= sw - m) addStripSample(3, pixIdx);
      }
    }

    var edgeMeds = [0, 1, 2, 3].map(function (si) {
      return [
        _histMedianFromCounts(sHistR[si], sCnt[si]),
        _histMedianFromCounts(sHistG[si], sCnt[si]),
        _histMedianFromCounts(sHistB[si], sCnt[si])
      ];
    });
    var bgMed = [
      _histMedianFromCounts(allHistR, allCnt),
      _histMedianFromCounts(allHistG, allCnt),
      _histMedianFromCounts(allHistB, allCnt)
    ];
    var madHist = new Int32Array(256);
    var mR = Math.round(bgMed[0]), mG = Math.round(bgMed[1]), mB = Math.round(bgMed[2]);
    for (var hb = 0; hb < 256; hb++) {
      if (allHistR[hb]) madHist[Math.abs(hb - mR)] += allHistR[hb];
      if (allHistG[hb]) madHist[Math.abs(hb - mG)] += allHistG[hb];
      if (allHistB[hb]) madHist[Math.abs(hb - mB)] += allHistB[hb];
    }
    var bgMad = _histMedianFromCounts(madHist, allCnt * 3);

    var consistentIdx = [];
    for (var sIdx = 0; sIdx < 4; sIdx++) {
      var cnt = 0;
      for (var oIdx = 0; oIdx < 4; oIdx++) {
        var dist = Math.hypot(edgeMeds[sIdx][0] - edgeMeds[oIdx][0], edgeMeds[sIdx][1] - edgeMeds[oIdx][1], edgeMeds[sIdx][2] - edgeMeds[oIdx][2]);
        if (dist < 38.0) cnt++;
      }
      if (cnt >= 3) consistentIdx.push(sIdx);
    }
    var consistentBg = bgMed;
    if (consistentIdx.length >= 3) {
      var cHistR = new Int32Array(256), cHistG = new Int32Array(256), cHistB = new Int32Array(256);
      var cCnt = 0;
      for (var ci2 = 0; ci2 < consistentIdx.length; ci2++) {
        var cs = consistentIdx[ci2];
        cCnt += sCnt[cs];
        for (var hb2 = 0; hb2 < 256; hb2++) {
          cHistR[hb2] += sHistR[cs][hb2];
          cHistG[hb2] += sHistG[cs][hb2];
          cHistB[hb2] += sHistB[cs][hb2];
        }
      }
      consistentBg = [
        _histMedianFromCounts(cHistR, cCnt),
        _histMedianFromCounts(cHistG, cCnt),
        _histMedianFromCounts(cHistB, cCnt)
      ];
    }

    // Foreground Candidate 1..6 reusing preallocated mask pool (0..9)
    var candSlot = 0;
    var candidates = [];
    var tBg = Math.max(20.0, Math.min(56.0, bgMad * 3.3 + 14.0));
    var cand1 = _poolCandMasks[candSlot++];
    for (var i2 = 0; i2 < len; i2++) {
      var j3 = i2 * 3;
      var d0 = arrBlur[j3] - consistentBg[0], d1 = arrBlur[j3 + 1] - consistentBg[1], d2 = arrBlur[j3 + 2] - consistentBg[2];
      cand1[i2] = (d0 * d0 + d1 * d1 + d2 * d2) > (tBg * tBg) ? 1 : 0;
    }
    candidates.push({ mask: cand1, mode: 'raw' });

    // Candidate 2: White-paper desk fallback
    var bgMean = (consistentBg[0] + consistentBg[1] + consistentBg[2]) / 3.0;
    if (bgMean > 196.0 && bgMad < 22.0) {
      var cand2 = _poolCandMasks[candSlot++];
      for (var k2 = 0; k2 < len; k2++) {
        var k3 = k2 * 3;
        var r = arrBlur[k3], g = arrBlur[k3 + 1], b = arrBlur[k3 + 2];
        var sat = Math.max(r, g, b) - Math.min(r, g, b);
        var dark = bgMean - grayBlur[k2];
        cand2[k2] = (dark > 12.0 || sat > 13.0 || grad[k2] > 14.0) ? 1 : 0;
      }
      candidates.push({ mask: cand2, mode: 'raw' });
    }

    // Candidate 3: Bright-paper Otsu & slightly lifted Otsu masks (robust under cluttered borders)
    var otsuTh = _otsuThreshold(grayU8);
    var candOtsu = _poolCandMasks[candSlot++];
    var candOtsuTight = _poolCandMasks[candSlot++];
    var tightTh = Math.min(225, otsuTh + 14);
    for (var oi = 0; oi < len; oi++) {
      candOtsu[oi] = grayU8[oi] >= otsuTh ? 1 : 0;
      candOtsuTight[oi] = grayU8[oi] >= tightTh ? 1 : 0;
    }
    candidates.push({ mask: candOtsu, mode: 'raw' }, { mask: candOtsuTight, mode: 'raw' });

    // Candidate 4: Border-fitted linear plane illumination-normalized foreground mask (lamp gradient resistance)
    var topGray = _histMedianFromCounts(sHistGray[0], sCnt[0]);
    var botGray = _histMedianFromCounts(sHistGray[1], sCnt[1]);
    var leftGray = _histMedianFromCounts(sHistGray[2], sCnt[2]);
    var rightGray = _histMedianFromCounts(sHistGray[3], sCnt[3]);
    var candIllum = _poolCandMasks[candSlot++];
    for (var iy = 0; iy < sh; iy++) {
      var ty = iy / Math.max(1, sh - 1);
      var vertEst = topGray * (1 - ty) + botGray * ty;
      for (var ix = 0; ix < sw; ix++) {
        var tx = ix / Math.max(1, sw - 1);
        var horzEst = leftGray * (1 - tx) + rightGray * tx;
        var bgEst = Math.max(24.0, 0.5 * (vertEst + horzEst));
        var idxI = iy * sw + ix;
        candIllum[idxI] = (grayBlur[idxI] / bgEst > 1.16 || grayBlur[idxI] - bgEst > 18.0) ? 1 : 0;
      }
    }
    candidates.push({ mask: candIllum, mode: 'raw' });

    // Candidate 5: Closed Canny contour mask (handles glossy/colored cards & uneven wood desks)
    var rClose = Math.max(3, Math.floor(Math.min(sw, sh) / 26));
    _binaryDilateInto(cannyEdges, sw, sh, rClose, 0, _morphOutA);
    _fillHolesInPlace(_morphOutA, sw, sh, _morphOutA);
    candidates.push({ mask: _binaryErodeInto(_morphOutA, sw, sh, Math.max(1, rClose - 1), _poolCandMasks[candSlot++]), mode: 'closed' });

    if (consistentIdx.length >= 3) {
      var combSeed = _poolCandMasks[candSlot++];
      for (var cb = 0; cb < len; cb++) combSeed[cb] = (cand1[cb] || cannyEdges[cb]) ? 1 : 0;
      _binaryDilateInto(combSeed, sw, sh, rClose, 0, _morphOutA);
      _fillHolesInPlace(_morphOutA, sw, sh, _morphOutA);
      candidates.push({ mask: _binaryErodeInto(_morphOutA, sw, sh, Math.max(1, rClose - 1), combSeed), mode: 'closed' });
    }

    // Candidate 6: Morphologically opened finger-shaving masks (detaches protruding fingers/pens cleanly)
    var rOpen = Math.max(4, Math.floor(Math.min(sw, sh) / 24));
    _binaryErodeInto(cand1, sw, sh, rOpen, _morphOutA);
    candidates.push({ mask: _binaryDilateInto(_morphOutA, sw, sh, rOpen, 0, _poolCandMasks[candSlot++]), mode: 'opened' });
    _binaryErodeInto(candOtsu, sw, sh, rOpen, _morphOutA);
    candidates.push({ mask: _binaryDilateInto(_morphOutA, sw, sh, rOpen, 0, _poolCandMasks[candSlot++]), mode: 'opened' });
    _binaryErodeInto(candIllum, sw, sh, rOpen, _morphOutA);
    candidates.push({ mask: _binaryDilateInto(_morphOutA, sw, sh, rOpen, 0, _poolCandMasks[candSlot++]), mode: 'opened' });

    // Strong edge map for fast scanline outside-clutter scoring
    var strongTh = Math.max(20.0, _percentile(gradSamples.subarray(0, gradSmpLen), 86));
    var strongEdges = _poolStrong;
    strongEdges.fill(0, 0, len);
    var totalStrong = 0;
    for (var y3 = 2; y3 < sh - 2; y3++) {
      for (var x3 = 2; x3 < sw - 2; x3++) {
        var p3 = y3 * sw + x3;
        if (grad[p3] > strongTh) { strongEdges[p3] = 1; totalStrong++; }
      }
    }

    var bestScore = -1.0;
    var bestQuad = null;
    var seenQuadKeys = new Set();
    var seenRansacKeys = new Set();
    var seenSnapKeys = new Set();

    function quadKey(oq, step) {
      var key = '';
      for (var qi = 0; qi < 4; qi++) key += Math.round(oq[qi][0] / step) + ',' + Math.round(oq[qi][1] / step) + ';';
      return key;
    }

    function testCandidate(qRaw) {
      if (!qRaw || qRaw.length !== 4) return;
      var oq = orderCorners(qRaw);
      var key = quadKey(oq, 3);
      if (seenQuadKeys.has(key)) return;
      seenQuadKeys.add(key);

      var sc = _scoreQuadCandidate(oq, arrBlur, grayBlur, grad, domGx, domGy, strongEdges, totalStrong, sw, sh, consistentBg);
      if (sc > bestScore) { bestScore = sc; bestQuad = oq; }
    }

    function runSnapUnique(oq) {
      var sk = quadKey(oq, 3);
      if (seenSnapKeys.has(sk)) return;
      seenSnapKeys.add(sk);
      testCandidate(_snapQuadOutward(oq, arrBlur, grayBlur, grad, sw, sh));
    }

    function evalQuadAndSnapped(qCand) {
      if (!qCand || qCand.length !== 4) return;
      var oq = orderCorners(qCand);
      testCandidate(oq);
      var rk = quadKey(oq, 4);
      var qRansac = null;
      if (!seenRansacKeys.has(rk)) {
        seenRansacKeys.add(rk);
        qRansac = _refineQuadEdgesRansac(oq, cannyEdges, grad, domGx, domGy, sw, sh);
        testCandidate(qRansac);
      }
      runSnapUnique(oq);
      if (qRansac) runSnapUnique(qRansac);
    }

    // Strategy A: Morphological Region Candidates (reusing scratch buffers & deduplicating near-identical masks)
    var maskGridStep = Math.max(1, Math.floor(len / 320));
    var processedMasks = [];
    for (var ci = 0; ci < candidates.length; ci++) {
      var candEntry = candidates[ci];
      var curCand = candEntry.mask;
      var curMode = candEntry.mode;
      var isDupMask = false;
      for (var pi = 0; pi < processedMasks.length; pi++) {
        var prevCand = processedMasks[pi];
        var same = 0, tot = 0;
        for (var gi = 0; gi < len; gi += maskGridStep) {
          tot++;
          if (curCand[gi] === prevCand[gi]) same++;
        }
        if (same >= tot * 0.98) { isDupMask = true; break; }
      }
      if (isDupMask) continue;
      processedMasks.push(curCand);

      var compSrc = curCand;
      if (curMode === 'raw') {
        _binaryDilateInto(curCand, sw, sh, 2, 0, _morphOutA);
        _fillHolesInPlace(_morphOutA, sw, sh, _morphOutA);
        compSrc = _binaryErodeInto(_morphOutA, sw, sh, 2, _morphOutB);
      } else if (curMode === 'opened') {
        compSrc = _fillHolesInPlace(curCand, sw, sh, _morphOutA);
      }
      var comp = _largestComponentInto(compSrc, sw, sh, _morphCompMask);
      if (!comp) continue;

      var bPts = [];
      for (var by = 0; by < sh; by++) {
        var rOffB = by * sw;
        var edgeY = (by === 0 || by === sh - 1);
        for (var bx = 0; bx < sw; bx++) {
          var bi2 = rOffB + bx;
          if (comp[bi2] && (edgeY || bx === 0 || bx === sw - 1 || !comp[bi2 - 1] || !comp[bi2 + 1] || !comp[bi2 - sw] || !comp[bi2 + sw])) {
            bPts.push([bx, by]);
          }
        }
      }
      if (bPts.length < 18) continue;

      var hull = _convexHull(bPts);
      var rect = _minAreaRect(hull);
      var quad = _refinePerspectiveQuad(rect, bPts, grad, sw, sh);
      evalQuadAndSnapped(quad);
      var maxCornerShift = 0;
      for (var dq = 0; dq < 4; dq++) {
        var dCorner = Math.hypot(quad[dq][0] - rect[dq][0], quad[dq][1] - rect[dq][1]);
        if (dCorner > maxCornerShift) maxCornerShift = dCorner;
      }
      if (maxCornerShift > 8.0) evalQuadAndSnapped(rect);
      else testCandidate(rect);
    }

    // Strategy B: Dominant 4-Line Gradient-Oriented Hough Quad (handles fingers/shadows/cluttered desks)
    var houghQuads = _detectHoughQuadCandidates(arrBlur, grayBlur, grad, domGx, domGy, cannyEdges, sw, sh);
    for (var hi = 0; hi < houghQuads.length; hi++) {
      evalQuadAndSnapped(houghQuads[hi]);
    }

    if (!bestQuad || bestScore <= 0) {
      return { detected: false, corners: cloneCorners(FULL_FRAME_CORNERS), confidence: 0 };
    }

    var ordered = orderCorners(bestQuad);
    var keys = ['tl', 'tr', 'br', 'bl'];
    var norm = {};
    for (var k = 0; k < 4; k++) {
      norm[keys[k]] = [
        Math.round(Math.max(0, Math.min(1, ordered[k][0] / Math.max(1, sw - 1))) * 100000) / 100000,
        Math.round(Math.max(0, Math.min(1, ordered[k][1] / Math.max(1, sh - 1))) * 100000) / 100000
      ];
    }
    if (isFullFrame(norm)) {
      return { detected: false, corners: cloneCorners(FULL_FRAME_CORNERS), confidence: 0 };
    }

    return {
      detected: true,
      corners: norm,
      confidence: Math.round(Math.max(0, Math.min(1.0, bestScore / 55.0)) * 1000) / 1000
    };
  }

  function solveLinearSystem(A, b) {
    var n = b.length;
    var M = A.map(function (row, i) { return row.concat([b[i]]); });
    for (var col = 0; col < n; col++) {
      var pivot = col;
      var maxVal = Math.abs(M[col][col]);
      for (var r = col + 1; r < n; r++) {
        if (Math.abs(M[r][col]) > maxVal) { maxVal = Math.abs(M[r][col]); pivot = r; }
      }
      if (maxVal < 1e-12) return null;
      if (pivot !== col) {
        var tmp = M[col]; M[col] = M[pivot]; M[pivot] = tmp;
      }
      var div = M[col][col];
      for (var j = col; j <= n; j++) M[col][j] /= div;
      for (var r2 = 0; r2 < n; r2++) {
        if (r2 === col) continue;
        var factor = M[r2][col];
        if (factor === 0) continue;
        for (var j2 = col; j2 <= n; j2++) M[r2][j2] -= factor * M[col][j2];
      }
    }
    return M.map(function (row) { return row[n]; });
  }

  function _cross3(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0]
    ];
  }

  function _dot3(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  }

  // Recovers true planar rectangle width/height ratio from 4 perspective corners using
  // 3D parallelogram ray depths + corner orthogonality (Hartley/Zhang method) with safe fallback.
  function _estimatePerspectiveAspectRatio(tl, tr, br, bl, imgW, imgH) {
    var wTop = Math.hypot(tr[0] - tl[0], tr[1] - tl[1]);
    var wBot = Math.hypot(br[0] - bl[0], br[1] - bl[1]);
    var hLeft = Math.hypot(bl[0] - tl[0], bl[1] - tl[1]);
    var hRight = Math.hypot(br[0] - tr[0], br[1] - tr[1]);
    var fallbackAspect = Math.max(0.35, Math.min(2.85, Math.max(1e-3, 0.5 * (wTop + wBot)) / Math.max(1e-3, 0.5 * (hLeft + hRight))));

    var cx = imgW * 0.5, cy = imgH * 0.5;
    var m1 = [tl[0] - cx, tl[1] - cy, 1.0];
    var m2 = [tr[0] - cx, tr[1] - cy, 1.0];
    var m3 = [bl[0] - cx, bl[1] - cy, 1.0];
    var m4 = [br[0] - cx, br[1] - cy, 1.0];

    var c34 = _cross3(m3, m4);
    var denom2 = _dot3(m2, c34);
    var c24 = _cross3(m2, m4);
    var denom3 = _dot3(m3, c24);
    if (Math.abs(denom2) < 1e-6 || Math.abs(denom3) < 1e-6) return fallbackAspect;

    var d2 = _dot3(m1, c34) / denom2;
    var d3 = _dot3(m1, c24) / denom3;
    if (!isFinite(d2) || !isFinite(d3) || d2 <= 0.15 || d3 <= 0.15 || d2 > 6.0 || d3 > 6.0) {
      return fallbackAspect;
    }

    var wx = d2 * m2[0] - m1[0];
    var wy = d2 * m2[1] - m1[1];
    var hx = d3 * m3[0] - m1[0];
    var hy = d3 * m3[1] - m1[1];

    var fFallback = Math.hypot(imgW, imgH) * 0.85;
    var f = fFallback;
    var fDen = (d2 - 1.0) * (d3 - 1.0);
    if (Math.abs(fDen) > 1e-4) {
      var fSq = -(wx * hx + wy * hy) / fDen;
      if (fSq > 0 && isFinite(fSq)) {
        var fEst = Math.sqrt(fSq);
        if (fEst >= 0.35 * Math.max(imgW, imgH) && fEst <= 3.5 * Math.max(imgW, imgH)) {
          f = fEst;
        }
      }
    }

    var wEst = Math.hypot(wx, wy, (d2 - 1.0) * f);
    var hEst = Math.hypot(hx, hy, (d3 - 1.0) * f);
    if (!isFinite(wEst) || !isFinite(hEst) || hEst < 1e-3 || wEst < 1e-3) return fallbackAspect;

    var aspect = wEst / hEst;
    return Math.max(0.35, Math.min(2.85, aspect));
  }

  function _catmullSample(srcData, w, h, u, v) {
    var ix = Math.floor(u), iy = Math.floor(v);
    var fx = u - ix, fy = v - iy;
    if (fx < 0) fx = 0; else if (fx > 1) fx = 1;
    if (fy < 0) fy = 0; else if (fy > 1) fy = 1;

    var fx2 = fx * fx, fx3 = fx2 * fx;
    var wx0 = -0.5 * fx + fx2 - 0.5 * fx3;
    var wx1 = 1.0 - 2.5 * fx2 + 1.5 * fx3;
    var wx2 = 0.5 * fx + 2.0 * fx2 - 1.5 * fx3;
    var wx3 = -0.5 * fx2 + 0.5 * fx3;

    var fy2 = fy * fy, fy3 = fy2 * fy;
    var wy0 = -0.5 * fy + fy2 - 0.5 * fy3;
    var wy1 = 1.0 - 2.5 * fy2 + 1.5 * fy3;
    var wy2 = 0.5 * fy + 2.0 * fy2 - 1.5 * fy3;
    var wy3 = -0.5 * fy2 + 0.5 * fy3;

    var xm1 = ix - 1 < 0 ? 0 : (ix - 1 >= w ? w - 1 : ix - 1);
    var x0  = ix     < 0 ? 0 : (ix     >= w ? w - 1 : ix);
    var xp1 = ix + 1 < 0 ? 0 : (ix + 1 >= w ? w - 1 : ix + 1);
    var xp2 = ix + 2 < 0 ? 0 : (ix + 2 >= w ? w - 1 : ix + 2);

    var rOut = 0, gOut = 0, bOut = 0;
    var wys = [wy0, wy1, wy2, wy3];
    for (var j = 0; j < 4; j++) {
      var yy = iy + j - 1;
      if (yy < 0) yy = 0; else if (yy >= h) yy = h - 1;
      var rowOff = yy * w;
      var p0 = (rowOff + xm1) * 4, p1 = (rowOff + x0) * 4, p2 = (rowOff + xp1) * 4, p3 = (rowOff + xp2) * 4;
      var wy = wys[j];
      var rRow = srcData[p0]     * wx0 + srcData[p1]     * wx1 + srcData[p2]     * wx2 + srcData[p3]     * wx3;
      var gRow = srcData[p0 + 1] * wx0 + srcData[p1 + 1] * wx1 + srcData[p2 + 1] * wx2 + srcData[p3 + 1] * wx3;
      var bRow = srcData[p0 + 2] * wx0 + srcData[p1 + 2] * wx1 + srcData[p2 + 2] * wx2 + srcData[p3 + 2] * wx3;
      rOut += rRow * wy;
      gOut += gRow * wy;
      bOut += bRow * wy;
    }
    return [
      rOut < 0 ? 0 : (rOut > 255 ? 255 : (rOut + 0.5) | 0),
      gOut < 0 ? 0 : (gOut > 255 ? 255 : (gOut + 0.5) | 0),
      bOut < 0 ? 0 : (bOut > 255 ? 255 : (bOut + 0.5) | 0)
    ];
  }

  // Trace subtle curved/bowed paper edges along each side of the homography quad (Coons-patch offsets).
  // Returns null if edges are already flat or unsupported so clean scans keep the exact planar homography.
  function _traceQuadEdgeCurves(srcCanvas, tl, tr, br, bl) {
    var srcW = srcCanvas.width, srcH = srcCanvas.height;
    var proxyMax = 640;
    var sc = Math.min(1.0, proxyMax / Math.max(srcW, srcH));
    var pw = Math.max(32, Math.round(srcW * sc));
    var ph = Math.max(32, Math.round(srcH * sc));
    var small = createCanvas(pw, ph, true);
    var sctx = small.getContext('2d', { willReadFrequently: true });
    sctx.imageSmoothingEnabled = true;
    sctx.drawImage(srcCanvas, 0, 0, pw, ph);
    var rgba = sctx.getImageData(0, 0, pw, ph).data;
    releaseCanvas(small);
    var len = pw * ph;
    var gRaw = new Float32Array(len);
    for (var i = 0; i < len; i++) {
      var p = i * 4;
      gRaw[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
    }
    // Separable 3x3 Gaussian blur ([1, 2, 1] / 4) for stable gradient tracing
    var tmpG = new Float32Array(len);
    var gray = new Float32Array(len);
    for (var y = 0; y < ph; y++) {
      var rOff = y * pw;
      for (var x = 0; x < pw; x++) {
        var xm = x > 0 ? x - 1 : 0, xp = x + 1 < pw ? x + 1 : pw - 1;
        tmpG[rOff + x] = (gRaw[rOff + xm] + 2 * gRaw[rOff + x] + gRaw[rOff + xp]) * 0.25;
      }
    }
    for (var y2 = 0; y2 < ph; y2++) {
      var ym = (y2 > 0 ? y2 - 1 : 0) * pw, y0 = y2 * pw, yp = (y2 + 1 < ph ? y2 + 1 : ph - 1) * pw;
      for (var x2 = 0; x2 < pw; x2++) {
        gray[y0 + x2] = (tmpG[ym + x2] + 2 * tmpG[y0 + x2] + tmpG[yp + x2]) * 0.25;
      }
    }

    var quadP = [
      [tl[0] * sc, tl[1] * sc],
      [tr[0] * sc, tr[1] * sc],
      [br[0] * sc, br[1] * sc],
      [bl[0] * sc, bl[1] * sc]
    ];
    var cx = 0.25 * (quadP[0][0] + quadP[1][0] + quadP[2][0] + quadP[3][0]);
    var cy = 0.25 * (quadP[0][1] + quadP[1][1] + quadP[2][1] + quadP[3][1]);
    var N = 17; // stations at t = k / (N - 1), endpoints pinned to 0
    var curves = [];
    var normals = [];
    var anyCurved = false;

    for (var s = 0; s < 4; s++) {
      var p0 = quadP[s], p1 = quadP[(s + 1) % 4];
      var vx = p1[0] - p0[0], vy = p1[1] - p0[1];
      var sideLen = Math.hypot(vx, vy);
      var ux = vx / Math.max(1e-6, sideLen), uy = vy / Math.max(1e-6, sideLen);
      var nx = uy, ny = -ux;
      if ((0.5 * (p0[0] + p1[0]) - cx) * nx + (0.5 * (p0[1] + p1[1]) - cy) * ny < 0) {
        nx = -nx; ny = -ny;
      }
      normals.push([nx, ny]);

      var zeroCurve = new Float32Array(N);
      if (sideLen < 48) { curves.push(zeroCurve); continue; }

      var maxOff = Math.max(6, Math.min(28, Math.round(sideLen * 0.065)));
      var offsPos = new Float32Array(N), strPos = new Float32Array(N);
      var offsNeg = new Float32Array(N), strNeg = new Float32Array(N);
      var posTot = 0, negTot = 0;

      for (var k = 1; k < N - 1; k++) {
        var t = k / (N - 1);
        var bx = p0[0] + vx * t, by = p0[1] + vy * t;
        var bestPos = 0, bestDP = 0, bestNeg = 0, bestDN = 0;
        for (var d = -maxOff; d <= maxOff; d++) {
          var ix = Math.round(bx + (d - 2) * nx), iy = Math.round(by + (d - 2) * ny);
          var ox = Math.round(bx + (d + 2) * nx), oy = Math.round(by + (d + 2) * ny);
          if (ix < 0 || ix >= pw || iy < 0 || iy >= ph || ox < 0 || ox >= pw || oy < 0 || oy >= ph) continue;
          var diff = gray[iy * pw + ix] - gray[oy * pw + ox];
          // Prefer genuine edge closest to chord on ties
          var bias = 1.0 - 0.008 * Math.abs(d);
          if (diff > 0) {
            var sp = diff * bias;
            if (sp > bestPos) { bestPos = sp; bestDP = d; }
          } else if (diff < 0) {
            var sn = (-diff) * bias;
            if (sn > bestNeg) { bestNeg = sn; bestDN = d; }
          }
        }
        offsPos[k] = bestDP; strPos[k] = bestPos;
        offsNeg[k] = bestDN; strNeg[k] = bestNeg;
        if (bestPos >= 16) posTot += bestPos;
        if (bestNeg >= 16) negTot += bestNeg;
      }

      // Use dominant bright->dark polarity unless opposite polarity strongly dominates
      var usePos = posTot >= negTot * 0.7;
      var rawOff = usePos ? offsPos : offsNeg;
      var rawStr = usePos ? strPos : strNeg;
      var goodCnt = 0;
      for (var kg = 1; kg < N - 1; kg++) if (rawStr[kg] >= 18) goodCnt++;
      if (goodCnt < 10) { curves.push(zeroCurve); continue; }

      // Replace weak stations via linear interpolation from nearest strong neighbors (endpoints pinned to 0)
      var interp = new Float32Array(N);
      for (var k2 = 1; k2 < N - 1; k2++) {
        if (rawStr[k2] >= 18) { interp[k2] = rawOff[k2]; continue; }
        var li = k2 - 1, ri = k2 + 1;
        while (li > 0 && rawStr[li] < 18) li--;
        while (ri < N - 1 && rawStr[ri] < 18) ri++;
        var lv = li > 0 ? rawOff[li] : 0;
        var rv = ri < N - 1 ? rawOff[ri] : 0;
        interp[k2] = lv + ((k2 - li) / Math.max(1, ri - li)) * (rv - lv);
      }

      // Reject sharp finger/crease spikes using 5-tap local median & check smooth variance reduction vs flat line
      var med = new Float32Array(N);
      var win = [];
      for (var km = 1; km < N - 1; km++) {
        win.length = 0;
        for (var o = -2; o <= 2; o++) {
          var idx = km + o;
          win.push(idx <= 0 || idx >= N - 1 ? 0 : interp[idx]);
        }
        win.sort(function (a, b) { return a - b; });
        med[km] = win[2];
      }

      // 2-pass [1, 2, 1]/4 smooth (preserves broad fold/curl while eliminating stair-stepping)
      var smA = new Float32Array(med);
      var smB = new Float32Array(N);
      for (var pass = 0; pass < 2; pass++) {
        smB[0] = 0; smB[N - 1] = 0;
        for (var ks = 1; ks < N - 1; ks++) {
          smB[ks] = 0.25 * smA[ks - 1] + 0.5 * smA[ks] + 0.25 * smA[ks + 1];
        }
        smA.set(smB);
      }

      var maxBow = 0, flatErr = 0, curveErr = 0, validPts = 0;
      for (var kv = 1; kv < N - 1; kv++) {
        var ab = Math.abs(smA[kv]);
        if (ab > maxBow) maxBow = ab;
        if (rawStr[kv] >= 18) {
          flatErr += rawOff[kv] * rawOff[kv];
          var res = rawOff[kv] - smA[kv];
          curveErr += res * res;
          validPts++;
        }
      }
      var minBow = Math.max(1.8, sideLen * 0.0045);
      // Only activate dewarping when curve genuinely explains the edge bow (prevents bending flat sheets)
      if (validPts >= 10 && maxBow >= minBow && maxBow <= sideLen * 0.08 && curveErr < 0.45 * flatErr) {
        var scaled = new Float32Array(N);
        var invSc = 1.0 / sc;
        for (var kc = 1; kc < N - 1; kc++) scaled[kc] = smA[kc] * invSc;
        curves.push(scaled);
        anyCurved = true;
      } else {
        curves.push(zeroCurve);
      }
    }

    return anyCurved ? { n: N, curves: curves, normals: normals } : null;
  }

  function _evalCurveDisp(curve, n, t) {
    var pos = t * (n - 1);
    if (pos <= 0) return 0;
    if (pos >= n - 1) return 0;
    var i0 = pos | 0;
    var f = pos - i0;
    return curve[i0] + (curve[i0 + 1] - curve[i0]) * f;
  }

  function applyCropAndRotate(srcCanvas, corners, rotation, opts) {
    var deg = ((parseInt(rotation || 0, 10) % 360) + 360) % 360;
    var rotated = deg === 0 ? srcCanvas : rotateCanvasClockwise(srcCanvas, deg);
    var norm = normalizeCornersDict(corners);
    var aspectHint = opts && opts.aspectHint ? String(opts.aspectHint).toLowerCase() : 'auto';
    if (!norm || (isFullFrame(norm) && (aspectHint === 'auto' || aspectHint === 'free'))) {
      return rotated === srcCanvas ? cloneCanvas(srcCanvas) : rotated;
    }

    var w = rotated.width, h = rotated.height;
    var tl = [norm.tl[0] * w, norm.tl[1] * h];
    var tr = [norm.tr[0] * w, norm.tr[1] * h];
    var br = [norm.br[0] * w, norm.br[1] * h];
    var bl = [norm.bl[0] * w, norm.bl[1] * h];

    var isRect =
      Math.abs(tl[1] - tr[1]) <= 1.5 && Math.abs(bl[1] - br[1]) <= 1.5 &&
      Math.abs(tl[0] - bl[0]) <= 1.5 && Math.abs(tr[0] - br[0]) <= 1.5;

    if (isRect && aspectHint !== 'a4' && aspectHint !== 'id_card') {
      var x0 = Math.max(0, Math.min(w - 2, Math.round((tl[0] + bl[0]) * 0.5)));
      var y0 = Math.max(0, Math.min(h - 2, Math.round((tl[1] + tr[1]) * 0.5)));
      var x1 = Math.max(x0 + 2, Math.min(w, Math.round((tr[0] + br[0]) * 0.5)));
      var y1 = Math.max(y0 + 2, Math.min(h, Math.round((bl[1] + br[1]) * 0.5)));
      var cw = x1 - x0, ch = y1 - y0;
      var outRect = createCanvas(cw, ch);
      outRect.getContext('2d').drawImage(rotated, x0, y0, cw, ch, 0, 0, cw, ch);
      if (rotated !== srcCanvas) releaseCanvas(rotated);
      return outRect;
    }

    var wTop = Math.hypot(tr[0] - tl[0], tr[1] - tl[1]);
    var wBot = Math.hypot(br[0] - bl[0], br[1] - bl[1]);
    var hLeft = Math.hypot(bl[0] - tl[0], bl[1] - tl[1]);
    var hRight = Math.hypot(br[0] - tr[0], br[1] - tr[1]);
    var natW = Math.max(10, Math.max(wTop, wBot));
    var natH = Math.max(10, Math.max(hLeft, hRight));

    var aspectWH = (aspectHint === 'free')
      ? (natW / natH)
      : _estimatePerspectiveAspectRatio(tl, tr, br, bl, w, h);

    if (aspectHint === 'a4') {
      aspectWH = aspectWH >= 1.0 ? 1.41421356 : (1.0 / 1.41421356);
    } else if (aspectHint === 'id_card') {
      aspectWH = aspectWH >= 1.0 ? 1.58577 : (1.0 / 1.58577);
    }

    // Preserve native pixel resolution on the dominant un-foreshortened axis
    var dstWF, dstHF;
    if (natH * aspectWH >= natW) {
      dstHF = natH;
      dstWF = natH * aspectWH;
    } else {
      dstWF = natW;
      dstHF = natW / aspectWH;
    }
    var dstW = Math.max(50, Math.round(dstWF));
    var dstH = Math.max(50, Math.round(dstHF));

    // Cap extreme perspective stretches safely
    var maxCap = 2400;
    if (Math.max(dstW, dstH) > maxCap) {
      var sCap = maxCap / Math.max(dstW, dstH);
      dstW = Math.max(50, Math.round(dstW * sCap));
      dstH = Math.max(50, Math.round(dstH * sCap));
    }

    var dstPts = [[0, 0], [dstW, 0], [dstW, dstH], [0, dstH]];
    var srcPts = [tl, tr, br, bl];
    var mat = [], rhs = [];
    for (var i = 0; i < 4; i++) {
      var dx = dstPts[i][0], dy = dstPts[i][1];
      var sx = srcPts[i][0], sy = srcPts[i][1];
      mat.push([dx, dy, 1, 0, 0, 0, -sx * dx, -sx * dy]);
      rhs.push(sx);
      mat.push([0, 0, 0, dx, dy, 1, -sy * dx, -sy * dy]);
      rhs.push(sy);
    }
    var c = solveLinearSystem(mat, rhs);
    if (!c) return rotated;

    // Auto-detect bowed/folded document borders and compose Coons-patch dewarping onto the homography
    var edgeCurves = (opts && opts.dewarp === false) ? null : _traceQuadEdgeCurves(rotated, tl, tr, br, bl);
    var curveN = edgeCurves ? edgeCurves.n : 0;
    var c0 = edgeCurves ? edgeCurves.curves[0] : null;
    var c1 = edgeCurves ? edgeCurves.curves[1] : null;
    var c2 = edgeCurves ? edgeCurves.curves[2] : null;
    var c3 = edgeCurves ? edgeCurves.curves[3] : null;
    var n0x = edgeCurves ? edgeCurves.normals[0][0] : 0, n0y = edgeCurves ? edgeCurves.normals[0][1] : 0;
    var n1x = edgeCurves ? edgeCurves.normals[1][0] : 0, n1y = edgeCurves ? edgeCurves.normals[1][1] : 0;
    var n2x = edgeCurves ? edgeCurves.normals[2][0] : 0, n2y = edgeCurves ? edgeCurves.normals[2][1] : 0;
    var n3x = edgeCurves ? edgeCurves.normals[3][0] : 0, n3y = edgeCurves ? edgeCurves.normals[3][1] : 0;
    var invDstW = 1.0 / Math.max(1, dstW - 1);
    var invDstH = 1.0 / Math.max(1, dstH - 1);

    var srcData = rotated.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
    var outCanvas = createCanvas(dstW, dstH, true);
    var outCtx = outCanvas.getContext('2d', { willReadFrequently: true });
    var outImg = outCtx.createImageData(dstW, dstH);
    var dst = outImg.data;
    var wSub2 = w - 2, hSub2 = h - 2;

    for (var y = 0; y < dstH; y++) {
      var yC1 = c[1] * y + c[2], yC4 = c[4] * y + c[5], yC7 = c[7] * y + 1.0;
      var rowOff = y * dstW * 4;
      var vNorm = y * invDstH, ivNorm = 1.0 - vNorm;
      var dRightV = edgeCurves ? _evalCurveDisp(c1, curveN, vNorm) : 0;
      var dLeftV = edgeCurves ? _evalCurveDisp(c3, curveN, ivNorm) : 0;
      for (var x = 0; x < dstW; x++) {
        var den = c[6] * x + yC7;
        var u = (c[0] * x + yC1) / den;
        var v = (c[3] * x + yC4) / den;
        if (edgeCurves) {
          var uNorm = x * invDstW, iuNorm = 1.0 - uNorm;
          var d0 = _evalCurveDisp(c0, curveN, uNorm) * ivNorm;
          var d1 = dRightV * uNorm;
          var d2 = _evalCurveDisp(c2, curveN, iuNorm) * vNorm;
          var d3 = dLeftV * iuNorm;
          u += d0 * n0x + d1 * n1x + d2 * n2x + d3 * n3x;
          v += d0 * n0y + d1 * n1y + d2 * n2y + d3 * n3y;
        }
        var di = rowOff + x * 4;

        if (u >= 1 && u < wSub2 && v >= 1 && v < hSub2) {
          // Fast Catmull-Rom 4x4 interior path without boundary clamping overhead
          var ix = u | 0, iy = v | 0;
          var fx = u - ix, fy = v - iy;
          var fx2 = fx * fx, fx3 = fx2 * fx;
          var wx0 = -0.5 * fx + fx2 - 0.5 * fx3;
          var wx1 = 1.0 - 2.5 * fx2 + 1.5 * fx3;
          var wx2 = 0.5 * fx + 2.0 * fx2 - 1.5 * fx3;
          var wx3 = -0.5 * fx2 + 0.5 * fx3;

          var fy2 = fy * fy, fy3 = fy2 * fy;
          var wy0 = -0.5 * fy + fy2 - 0.5 * fy3;
          var wy1 = 1.0 - 2.5 * fy2 + 1.5 * fy3;
          var wy2 = 0.5 * fy + 2.0 * fy2 - 1.5 * fy3;
          var wy3 = -0.5 * fy2 + 0.5 * fy3;

          var base0 = ((iy - 1) * w + (ix - 1)) * 4;
          var strideRow = w * 4;
          var r0 = srcData[base0]     * wx0 + srcData[base0 + 4]     * wx1 + srcData[base0 + 8]     * wx2 + srcData[base0 + 12]     * wx3;
          var g0 = srcData[base0 + 1] * wx0 + srcData[base0 + 5]     * wx1 + srcData[base0 + 9]     * wx2 + srcData[base0 + 13]     * wx3;
          var b0 = srcData[base0 + 2] * wx0 + srcData[base0 + 6]     * wx1 + srcData[base0 + 10]    * wx2 + srcData[base0 + 14]     * wx3;
          base0 += strideRow;
          var r1 = srcData[base0]     * wx0 + srcData[base0 + 4]     * wx1 + srcData[base0 + 8]     * wx2 + srcData[base0 + 12]     * wx3;
          var g1 = srcData[base0 + 1] * wx0 + srcData[base0 + 5]     * wx1 + srcData[base0 + 9]     * wx2 + srcData[base0 + 13]     * wx3;
          var b1 = srcData[base0 + 2] * wx0 + srcData[base0 + 6]     * wx1 + srcData[base0 + 10]    * wx2 + srcData[base0 + 14]     * wx3;
          base0 += strideRow;
          var r2 = srcData[base0]     * wx0 + srcData[base0 + 4]     * wx1 + srcData[base0 + 8]     * wx2 + srcData[base0 + 12]     * wx3;
          var g2 = srcData[base0 + 1] * wx0 + srcData[base0 + 5]     * wx1 + srcData[base0 + 9]     * wx2 + srcData[base0 + 13]     * wx3;
          var b2 = srcData[base0 + 2] * wx0 + srcData[base0 + 6]     * wx1 + srcData[base0 + 10]    * wx2 + srcData[base0 + 14]     * wx3;
          base0 += strideRow;
          var r3 = srcData[base0]     * wx0 + srcData[base0 + 4]     * wx1 + srcData[base0 + 8]     * wx2 + srcData[base0 + 12]     * wx3;
          var g3 = srcData[base0 + 1] * wx0 + srcData[base0 + 5]     * wx1 + srcData[base0 + 9]     * wx2 + srcData[base0 + 13]     * wx3;
          var b3 = srcData[base0 + 2] * wx0 + srcData[base0 + 6]     * wx1 + srcData[base0 + 10]    * wx2 + srcData[base0 + 14]     * wx3;

          var rv = r0 * wy0 + r1 * wy1 + r2 * wy2 + r3 * wy3;
          var gv = g0 * wy0 + g1 * wy1 + g2 * wy2 + g3 * wy3;
          var bv = b0 * wy0 + b1 * wy1 + b2 * wy2 + b3 * wy3;
          dst[di]     = rv < 0 ? 0 : (rv > 255 ? 255 : (rv + 0.5) | 0);
          dst[di + 1] = gv < 0 ? 0 : (gv > 255 ? 255 : (gv + 0.5) | 0);
          dst[di + 2] = bv < 0 ? 0 : (bv > 255 ? 255 : (bv + 0.5) | 0);
        } else {
          var px = _catmullSample(srcData, w, h, u, v);
          dst[di] = px[0]; dst[di + 1] = px[1]; dst[di + 2] = px[2];
        }
        dst[di + 3] = 255;
      }
    }
    outCtx.putImageData(outImg, 0, 0);
    if (rotated !== srcCanvas) releaseCanvas(rotated);
    return outCanvas;
  }

  // ---------------------------------------------------------------------------
  // Document Scanner Enhancement (Hologram-Safe Shadow Removal, Rich Ink, Whiten, Sharpen)
  // ---------------------------------------------------------------------------
  function _histPercentile(hist, total, pct) {
    if (!total) return 0;
    var target = Math.max(0, Math.min(total - 1, Math.floor((pct / 100.0) * (total - 1))));
    var cum = 0;
    for (var i = 0; i < 256; i++) {
      cum += hist[i];
      if (cum > target) return i;
    }
    return 255;
  }

  function _blurSmallGrid(arr, gw, gh, passes) {
    var cur = arr;
    var tmp = new Float32Array(gw * gh);
    var out = new Float32Array(gw * gh);
    for (var ps = 0; ps < passes; ps++) {
      for (var y = 0; y < gh; y++) {
        var ro = y * gw;
        for (var x = 0; x < gw; x++) {
          var xm = x > 0 ? x - 1 : 0, xp = x + 1 < gw ? x + 1 : gw - 1;
          tmp[ro + x] = 0.25 * cur[ro + xm] + 0.5 * cur[ro + x] + 0.25 * cur[ro + xp];
        }
      }
      for (var y2 = 0; y2 < gh; y2++) {
        var ym = (y2 > 0 ? y2 - 1 : 0) * gw, y0 = y2 * gw, yp = (y2 + 1 < gh ? y2 + 1 : gh - 1) * gw;
        for (var x2 = 0; x2 < gw; x2++) {
          out[y0 + x2] = 0.25 * tmp[ym + x2] + 0.5 * tmp[y0 + x2] + 0.25 * tmp[yp + x2];
        }
      }
      cur = out;
    }
    return out;
  }

  function _inpaintSmallGrid(vals, validInit, gw, gh, fallbackVal, maxIter) {
    var gLen = gw * gh;
    var curV = new Float32Array(vals);
    var nxtV = new Float32Array(gLen);
    var curM = new Uint8Array(validInit);
    var nxtM = new Uint8Array(gLen);
    for (var iter = 0; iter < maxIter; iter++) {
      var anyFixed = false;
      nxtV.set(curV);
      nxtM.set(curM);
      for (var ry = 0; ry < gh; ry++) {
        var rOff = ry * gw;
        var yA = ry > 0 ? ry - 1 : 0, yB = ry + 1 < gh ? ry + 1 : gh - 1;
        for (var cx = 0; cx < gw; cx++) {
          var id = rOff + cx;
          if (curM[id]) continue;
          var xA = cx > 0 ? cx - 1 : 0, xB = cx + 1 < gw ? cx + 1 : gw - 1;
          var sumNb = 0, cntNb = 0;
          for (var rr = yA; rr <= yB; rr++) {
            var nRow = rr * gw;
            for (var cc = xA; cc <= xB; cc++) {
              var nbi = nRow + cc;
              if (curM[nbi]) { sumNb += curV[nbi]; cntNb++; }
            }
          }
          if (cntNb > 0) {
            nxtV[id] = sumNb / cntNb;
            nxtM[id] = 1;
            anyFixed = true;
          }
        }
      }
      var tV = curV; curV = nxtV; nxtV = tV;
      var tM = curM; curM = nxtM; nxtM = tM;
      if (!anyFixed) break;
    }
    for (var fi = 0; fi < gLen; fi++) {
      if (!curM[fi]) curV[fi] = fallbackVal;
    }
    return curV;
  }

  // Returns compact illumination model { gw, gh, bg, bgR, bgB } (tiny ~160x120 grids -> minimal RAM).
  // Masks out holograms, dark photos, stamps, and colored banners before estimating local paper lighting.
  function _estimateIlluminationModel(srcRgba, w, h, includeColorRatios) {
    var scale = Math.min(1.0, 160.0 / Math.max(w, h));
    var gw = Math.max(12, Math.round(w * scale));
    var gh = Math.max(12, Math.round(h * scale));
    var gLen = gw * gh;
    var smallL = new Float32Array(gLen);
    var smallR = includeColorRatios ? new Float32Array(gLen) : null;
    var smallB = includeColorRatios ? new Float32Array(gLen) : null;
    var smallC = new Float32Array(gLen);
    var lHist = new Int32Array(256);

    for (var gy = 0; gy < gh; gy++) {
      var y0 = Math.floor(gy * h / gh), y1 = Math.max(y0 + 1, Math.floor((gy + 1) * h / gh));
      for (var gx = 0; gx < gw; gx++) {
        var x0 = Math.floor(gx * w / gw), x1 = Math.max(x0 + 1, Math.floor((gx + 1) * w / gw));
        var sr = 0, sg = 0, sb = 0, cnt = 0;
        for (var sy = y0; sy < y1; sy++) {
          var ro = sy * w;
          for (var sx = x0; sx < x1; sx++) {
            var p = (ro + sx) * 4;
            sr += srcRgba[p]; sg += srcRgba[p + 1]; sb += srcRgba[p + 2];
            cnt++;
          }
        }
        var invC = 1.0 / Math.max(1, cnt);
        var mr = sr * invC, mg = sg * invC, mb = sb * invC;
        var lum = 0.299 * mr + 0.587 * mg + 0.114 * mb;
        var mxC = mr > mg ? (mr > mb ? mr : mb) : (mg > mb ? mg : mb);
        var mnC = mr < mg ? (mr < mb ? mr : mb) : (mg < mb ? mg : mb);
        var gi = gy * gw + gx;
        smallL[gi] = lum;
        smallC[gi] = mxC - mnC;
        if (includeColorRatios) { smallR[gi] = mr; smallB[gi] = mb; }
        lHist[lum < 0 ? 0 : (lum > 255 ? 255 : (lum + 0.5) | 0)]++;
      }
    }

    var p85L = _histPercentile(lHist, gLen, 85);
    var cHist = new Int32Array(256), cCnt = 0;
    for (var bi = 0; bi < gLen; bi++) {
      if (smallL[bi] >= p85L * 0.85) {
        var cv = smallC[bi];
        cHist[cv < 0 ? 0 : (cv > 255 ? 255 : (cv + 0.5) | 0)]++;
        cCnt++;
      }
    }
    var paperCMed = cCnt ? _histPercentile(cHist, cCnt, 50) : 10;

    // Wider separable morphological closing erases text strokes and spans medium stickers/banners
    var r = Math.max(4, Math.min(10, Math.round(Math.min(gw, gh) / 16.0)));
    var tmpD = new Float32Array(gLen);
    for (var y = 0; y < gh; y++) {
      var row = y * gw;
      for (var x = 0; x < gw; x++) {
        var mx = smallL[row + x];
        var xa = Math.max(0, x - r), xb = Math.min(gw - 1, x + r);
        for (var k = xa; k <= xb; k++) { var v = smallL[row + k]; if (v > mx) mx = v; }
        tmpD[row + x] = mx;
      }
    }
    var dilated = new Float32Array(gLen);
    for (var y2 = 0; y2 < gh; y2++) {
      var ya = Math.max(0, y2 - r), yb = Math.min(gh - 1, y2 + r);
      for (var x2 = 0; x2 < gw; x2++) {
        var mx2 = tmpD[y2 * gw + x2];
        for (var k2 = ya; k2 <= yb; k2++) { var v2 = tmpD[k2 * gw + x2]; if (v2 > mx2) mx2 = v2; }
        dilated[y2 * gw + x2] = mx2;
      }
    }
    var tmpE = new Float32Array(gLen);
    for (var y3 = 0; y3 < gh; y3++) {
      var row3 = y3 * gw;
      for (var x3 = 0; x3 < gw; x3++) {
        var mn = dilated[row3 + x3];
        var xa3 = Math.max(0, x3 - r), xb3 = Math.min(gw - 1, x3 + r);
        for (var k3 = xa3; k3 <= xb3; k3++) { var v3 = dilated[row3 + k3]; if (v3 < mn) mn = v3; }
        tmpE[row3 + x3] = mn;
      }
    }
    var closed = new Float32Array(gLen);
    var clHist = new Int32Array(256);
    for (var y4 = 0; y4 < gh; y4++) {
      var ya4 = Math.max(0, y4 - r), yb4 = Math.min(gh - 1, y4 + r);
      for (var x4 = 0; x4 < gw; x4++) {
        var mn2 = tmpE[y4 * gw + x4];
        for (var k4 = ya4; k4 <= yb4; k4++) { var v4 = tmpE[k4 * gw + x4]; if (v4 < mn2) mn2 = v4; }
        closed[y4 * gw + x4] = mn2;
        clHist[mn2 < 0 ? 0 : (mn2 > 255 ? 255 : (mn2 + 0.5) | 0)]++;
      }
    }

    // Separable 7x7 local mean catches dark stickers/holograms/photos whose interior sits well below surrounding paper
    var locTmp = new Float32Array(gLen);
    var locMean = new Float32Array(gLen);
    for (var ly = 0; ly < gh; ly++) {
      var lr = ly * gw;
      for (var lx = 0; lx < gw; lx++) {
        var la = Math.max(0, lx - 3), lb = Math.min(gw - 1, lx + 3), lsum = 0;
        for (var lk = la; lk <= lb; lk++) lsum += smallL[lr + lk];
        locTmp[lr + lx] = lsum / (lb - la + 1);
      }
    }
    for (var ly2 = 0; ly2 < gh; ly2++) {
      var lya = Math.max(0, ly2 - 3), lyb = Math.min(gh - 1, ly2 + 3), lcnt = lyb - lya + 1;
      for (var lx2 = 0; lx2 < gw; lx2++) {
        var lsum2 = 0;
        for (var lk2 = lya; lk2 <= lyb; lk2++) lsum2 += locTmp[lk2 * gw + lx2];
        locMean[ly2 * gw + lx2] = lsum2 / lcnt;
      }
    }

    var hiRef = _histPercentile(clHist, gLen, 85);
    var minValidBg = Math.max(50.0, hiRef * 0.38);

    var rawValid = new Uint8Array(gLen);
    for (var vi = 0; vi < gLen; vi++) {
      var relC = Math.abs(smallC[vi] - paperCMed);
      rawValid[vi] = (closed[vi] >= minValidBg && relC <= 14.0 && locMean[vi] >= closed[vi] * 0.72) ? 1 : 0;
    }
    // 1px erosion keeps colored banner/hologram fringes out of paper background estimates
    var valid = new Uint8Array(gLen);
    for (var ey = 0; ey < gh; ey++) {
      var ey0 = ey > 0 ? ey - 1 : 0, ey1 = ey + 1 < gh ? ey + 1 : gh - 1;
      for (var ex = 0; ex < gw; ex++) {
        var ex0 = ex > 0 ? ex - 1 : 0, ex1 = ex + 1 < gw ? ex + 1 : gw - 1;
        var ok = 1;
        for (var er = ey0; er <= ey1 && ok; er++) {
          var eRow = er * gw;
          for (var ec = ex0; ec <= ex1; ec++) {
            if (!rawValid[eRow + ec]) { ok = 0; break; }
          }
        }
        valid[ey * gw + ex] = ok;
      }
    }

    var fallbackBg = Math.max(96.0, hiRef * 0.85);
    var bgInp = _inpaintSmallGrid(closed, valid, gw, gh, fallbackBg, 32);
    var bgSm = _blurSmallGrid(bgInp, gw, gh, 1);
    for (var bi2 = 0; bi2 < gLen; bi2++) {
      var z = bgSm[bi2];
      bgSm[bi2] = z < 48.0 ? 48.0 : (z > 255.0 ? 255.0 : z);
    }

    var bgR = null, bgB = null;
    if (includeColorRatios) {
      var rRat = new Float32Array(gLen);
      var bRat = new Float32Array(gLen);
      for (var ri = 0; ri < gLen; ri++) {
        if (valid[ri]) {
          var denL = smallL[ri] > 30.0 ? smallL[ri] : 30.0;
          rRat[ri] = smallR[ri] / denL;
          bRat[ri] = smallB[ri] / denL;
        }
      }
      var rInp = _inpaintSmallGrid(rRat, valid, gw, gh, 1.0, 32);
      var bInp = _inpaintSmallGrid(bRat, valid, gw, gh, 1.0, 32);
      bgR = _blurSmallGrid(rInp, gw, gh, 2);
      bgB = _blurSmallGrid(bInp, gw, gh, 2);
      for (var ci = 0; ci < gLen; ci++) {
        // Cap local paper-tint neutralization tightly so saturated stamps/pens keep true color
        var rr = bgR[ci];
        var bb = bgB[ci];
        bgR[ci] = 0.65 * (rr < 0.90 ? 0.90 : (rr > 1.12 ? 1.12 : rr)) + 0.35;
        bgB[ci] = 0.65 * (bb < 0.90 ? 0.90 : (bb > 1.12 ? 1.12 : bb)) + 0.35;
      }
    }

    return { gw: gw, gh: gh, bg: bgSm, bgR: bgR, bgB: bgB };
  }

  function _makeUpsampleCoords(dstSize, srcSize) {
    var i0 = new Int32Array(dstSize);
    var i1 = new Int32Array(dstSize);
    var frac = new Float32Array(dstSize);
    for (var i = 0; i < dstSize; i++) {
      var f = ((i + 0.5) / dstSize) * srcSize - 0.5;
      if (f < 0) f = 0; else if (f > srcSize - 1) f = srcSize - 1;
      var k = f | 0;
      i0[i] = k;
      i1[i] = k + 1 < srcSize ? k + 1 : srcSize - 1;
      frac[i] = f - k;
    }
    return { i0: i0, i1: i1, frac: frac };
  }

  function _computeAdaptiveToneLut(hist, total) {
    var p05 = _histPercentile(hist, total, 0.5);
    var p15 = _histPercentile(hist, total, 1.5);
    var p85 = _histPercentile(hist, total, 85.0);
    var hasInk = (p85 - p15) >= 42.0 && p05 < (p85 - 50.0);
    var blackPt = 0.0, whitePt = 250.0, gamma = 1.0;
    if (hasInk) {
      // Track actual dark ink floor dynamically (prevents lifted grey text while protecting crisp photos)
      blackPt = Math.max(0.0, Math.min(82.0, 0.84 * p05 - 5.0));
      whitePt = Math.max(210.0, Math.min(240.0, Math.min(238.0, p85 - 6.0)));
      gamma = Math.max(1.08, Math.min(1.48, 1.06 + 0.50 * Math.max(0.0, (p05 - 30.0) / 68.0)));
    }
    var invSpan = 1.0 / Math.max(30.0, whitePt - blackPt);
    var lut = new Uint8Array(256);
    for (var i = 0; i < 256; i++) {
      var t = (i - blackPt) * invSpan;
      if (t <= 0.0) lut[i] = 0;
      else if (t >= 1.0) lut[i] = 255;
      else lut[i] = Math.round(Math.pow(t, gamma) * 255.0);
    }
    return lut;
  }

  // Fast 2-scale luminance-only DoG unsharp with coring & halo clamp (zero chroma fringing, low RAM).
  function _applyLuminanceDoGSharpen(rgba, w, h, amtFine, amtMed) {
    var len = w * h;
    var lum = new Uint8Array(len);
    for (var i = 0; i < len; i++) {
      var p = i * 4;
      lum[i] = (77 * rgba[p] + 150 * rgba[p + 1] + 29 * rgba[p + 2] + 128) >> 8;
    }

    // Separable 3x3 Gaussian ([1,2,1]/4) -> fine blur; second pass -> ~5x5 medium blur
    var tmp = new Float32Array(len);
    var b1 = new Uint8Array(len);
    for (var y = 0; y < h; y++) {
      var ro = y * w;
      for (var x = 0; x < w; x++) {
        var xm = x > 0 ? x - 1 : 0, xp = x + 1 < w ? x + 1 : w - 1;
        tmp[ro + x] = (lum[ro + xm] + 2 * lum[ro + x] + lum[ro + xp]) * 0.25;
      }
    }
    for (var y2 = 0; y2 < h; y2++) {
      var ym = (y2 > 0 ? y2 - 1 : 0) * w, y0 = y2 * w, yp = (y2 + 1 < h ? y2 + 1 : h - 1) * w;
      for (var x2 = 0; x2 < w; x2++) {
        var v = (tmp[ym + x2] + 2 * tmp[y0 + x2] + tmp[yp + x2]) * 0.25;
        b1[y0 + x2] = (v + 0.5) | 0;
      }
    }

    for (var y3 = 0; y3 < h; y3++) {
      var ro3 = y3 * w;
      for (var x3 = 0; x3 < w; x3++) {
        var xm3 = x3 > 0 ? x3 - 1 : 0, xp3 = x3 + 1 < w ? x3 + 1 : w - 1;
        tmp[ro3 + x3] = (b1[ro3 + xm3] + 2 * b1[ro3 + x3] + b1[ro3 + xp3]) * 0.25;
      }
    }
    for (var y4 = 0; y4 < h; y4++) {
      var ym4 = (y4 > 0 ? y4 - 1 : 0) * w, y04 = y4 * w, yp4 = (y4 + 1 < h ? y4 + 1 : h - 1) * w;
      for (var x4 = 0; x4 < w; x4++) {
        var idx = y04 + x4;
        var lOrig = lum[idx];
        var d1 = lOrig - b1[idx];
        var blur2 = (tmp[ym4 + x4] + 2 * tmp[y04 + x4] + tmp[yp4 + x4]) * 0.25;
        var d2 = lOrig - blur2;
        if (d1 > 2.2) d1 -= 2.2; else if (d1 < -2.2) d1 += 2.2; else d1 = 0;
        if (d2 > 3.2) d2 -= 3.2; else if (d2 < -3.2) d2 += 3.2; else d2 = 0;
        var delta = amtFine * d1 + amtMed * d2;
        if (delta === 0) continue;
        if (delta > 42) delta = 42; else if (delta < -42) delta = -42;
        var di = (delta >= 0 ? (delta + 0.5) : (delta - 0.5)) | 0;
        var p4 = idx * 4;
        var r = rgba[p4] + di, g = rgba[p4 + 1] + di, b = rgba[p4 + 2] + di;
        rgba[p4]     = r < 0 ? 0 : (r > 255 ? 255 : r);
        rgba[p4 + 1] = g < 0 ? 0 : (g > 255 ? 255 : g);
        rgba[p4 + 2] = b < 0 ? 0 : (b > 255 ? 255 : b);
      }
    }
  }

  function _otsuThreshold(gray) {
    var hist = new Int32Array(256);
    for (var i = 0; i < gray.length; i++) hist[gray[i]]++;
    var total = gray.length;
    var sum = 0;
    for (var t = 0; t < 256; t++) sum += t * hist[t];
    var sumB = 0, wB = 0, varMax = 0, threshold = 128;
    for (var t2 = 0; t2 < 256; t2++) {
      wB += hist[t2];
      if (wB === 0) continue;
      var wF = total - wB;
      if (wF === 0) break;
      sumB += t2 * hist[t2];
      var mB = sumB / wB;
      var mF = (sum - sumB) / wF;
      var between = wB * wF * (mB - mF) * (mB - mF);
      if (between > varMax) { varMax = between; threshold = t2; }
    }
    return threshold;
  }

  function enhanceDocument(srcCanvas, mode) {
    var normMode = String(mode || 'magic_color').trim().toLowerCase();
    if (normMode === 'color' || normMode === 'original' || normMode === 'none') {
      return cloneCanvas(srcCanvas);
    }

    var w = srcCanvas.width, h = srcCanvas.height, len = w * h;
    var outCanvas = createCanvas(w, h, true);
    var outCtx = outCanvas.getContext('2d', { willReadFrequently: true });
    var imgData = srcCanvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h);
    var src = imgData.data;

    var needColor = (normMode !== 'bw_text' && normMode !== 'bw_xerox');
    var illum = _estimateIlluminationModel(src, w, h, needColor);
    var gw = illum.gw, gh = illum.gh;
    var bgGrid = illum.bg, bgRGrid = illum.bgR, bgBGrid = illum.bgB;
    var rC = _makeUpsampleCoords(h, gh);
    var cC = _makeUpsampleCoords(w, gw);
    var rowIdx0 = rC.i0, rowIdx1 = rC.i1, rowFrac = rC.frac;
    var colIdx0 = cC.i0, colIdx1 = cC.i1, colFrac = cC.frac;

    if (normMode === 'bw_text') {
      var normU8 = new Uint8Array(len);
      for (var y0 = 0; y0 < h; y0++) {
        var rA0 = rowIdx0[y0] * gw, rB0 = rowIdx1[y0] * gw, wy0 = rowFrac[y0], iwy0 = 1.0 - wy0;
        var ro0 = y0 * w;
        for (var x0 = 0; x0 < w; x0++) {
          var cA0 = colIdx0[x0], cB0 = colIdx1[x0], wx0 = colFrac[x0], iwx0 = 1.0 - wx0;
          var bg0 = (bgGrid[rA0 + cA0] * iwx0 + bgGrid[rA0 + cB0] * wx0) * iwy0 +
                    (bgGrid[rB0 + cA0] * iwx0 + bgGrid[rB0 + cB0] * wx0) * wy0;
          var p0 = (ro0 + x0) * 4;
          var lum0 = 0.299 * src[p0] + 0.587 * src[p0 + 1] + 0.114 * src[p0 + 2];
          var v0 = lum0 * (250.0 / bg0);
          normU8[ro0 + x0] = v0 < 0 ? 0 : (v0 > 255 ? 255 : (v0 + 0.5) | 0);
        }
      }
      var safeOtsu = Math.min(_otsuThreshold(normU8), 168);

      // O(W*H) integral + squared integral images for variance-gated Sauvola binarization
      var stride = w + 1;
      var integral = new Uint32Array((w + 1) * (h + 1));
      var integralSq = new Float64Array((w + 1) * (h + 1));
      for (var y = 0; y < h; y++) {
        var rowSum = 0, rowSqSum = 0;
        var nOff = y * w, iOff = (y + 1) * stride, prevOff = y * stride;
        for (var x = 0; x < w; x++) {
          var gv0 = normU8[nOff + x];
          rowSum += gv0;
          rowSqSum += gv0 * gv0;
          integral[iOff + x + 1] = integral[prevOff + x + 1] + rowSum;
          integralSq[iOff + x + 1] = integralSq[prevOff + x + 1] + rowSqSum;
        }
      }
      var radius = Math.max(8, Math.min(26, Math.floor(Math.min(w, h) / 30)));
      var maxInkGray = Math.min(228, safeOtsu + 50);
      for (var y2 = 0; y2 < h; y2++) {
        var yA = Math.max(0, y2 - radius), yB = Math.min(h - 1, y2 + radius);
        for (var x2 = 0; x2 < w; x2++) {
          var xA = Math.max(0, x2 - radius), xB = Math.min(w - 1, x2 + radius);
          var area = (yB - yA + 1) * (xB - xA + 1);
          var c11 = (yB + 1) * stride + (xB + 1), c01 = yA * stride + (xB + 1);
          var c10 = (yB + 1) * stride + xA, c00 = yA * stride + xA;
          var sumBox = integral[c11] - integral[c01] - integral[c10] + integral[c00];
          var sumSqBox = integralSq[c11] - integralSq[c01] - integralSq[c10] + integralSq[c00];
          var meanVal = sumBox / area;
          var varVal = Math.max(0, (sumSqBox / area) - meanVal * meanVal);
          var stdVal = Math.sqrt(varVal);
          var sauvolaTh = meanVal * (1.0 + 0.22 * (stdVal / 128.0 - 1.0));
          var idx = y2 * w + x2;
          var gv = normU8[idx];
          var isInk = (stdVal > 5.0 && gv < sauvolaTh && gv < meanVal - 8.5 && gv < maxInkGray) || gv <= Math.max(40, safeOtsu - 36);
          var bin = isInk ? 0 : 255;
          var p4 = idx * 4;
          src[p4] = bin; src[p4 + 1] = bin; src[p4 + 2] = bin; src[p4 + 3] = 255;
        }
      }
      outCtx.putImageData(imgData, 0, 0);
      return outCanvas;
    }

    if (normMode === 'bw_xerox') {
      var histX = new Int32Array(256);
      var normX = new Uint8Array(len);
      for (var yx = 0; yx < h; yx++) {
        var rAx = rowIdx0[yx] * gw, rBx = rowIdx1[yx] * gw, wyx = rowFrac[yx], iwyx = 1.0 - wyx;
        var rox = yx * w;
        for (var xx = 0; xx < w; xx++) {
          var cAx = colIdx0[xx], cBx = colIdx1[xx], wxx = colFrac[xx], iwxx = 1.0 - wxx;
          var bgx = (bgGrid[rAx + cAx] * iwxx + bgGrid[rAx + cBx] * wxx) * iwyx +
                    (bgGrid[rBx + cAx] * iwxx + bgGrid[rBx + cBx] * wxx) * wyx;
          var px = (rox + xx) * 4;
          var lumx = 0.299 * src[px] + 0.587 * src[px + 1] + 0.114 * src[px + 2];
          var nvx = lumx * (248.0 / bgx);
          var nx = nvx < 0 ? 0 : (nvx > 255 ? 255 : (nvx + 0.5) | 0);
          normX[rox + xx] = nx;
          histX[nx]++;
        }
      }
      var lutX = _computeAdaptiveToneLut(histX, len);
      for (var ix = 0; ix < len; ix++) {
        var v = lutX[normX[ix]];
        if (v > 218) {
          var t = (v - 218) / 34.0;
          if (t > 1) t = 1;
          var sm = t * t * (3.0 - 2.0 * t) * 0.9;
          v = Math.round(v + (255 - v) * sm);
        }
        var px2 = ix * 4;
        src[px2] = v; src[px2 + 1] = v; src[px2 + 2] = v; src[px2 + 3] = 255;
      }
      _applyLuminanceDoGSharpen(src, w, h, 0.90, 0.45);
      outCtx.putImageData(imgData, 0, 0);
      return outCanvas;
    }

    // Default: "magic_color" — hologram-safe shadow removal, rich dark ink, vivid stamps/signatures, clean white paper
    // Pass 1: Illumination-normalize RGB directly in-place (low memory) and collect luminance histogram
    var histM = new Int32Array(256);
    for (var ym = 0; ym < h; ym++) {
      var rAm = rowIdx0[ym] * gw, rBm = rowIdx1[ym] * gw, wym = rowFrac[ym], iwym = 1.0 - wym;
      var rom = ym * w;
      for (var xm = 0; xm < w; xm++) {
        var cAm = colIdx0[xm], cBm = colIdx1[xm], wxm = colFrac[xm], iwxm = 1.0 - wxm;
        var i00 = rAm + cAm, i01 = rAm + cBm, i10 = rBm + cAm, i11 = rBm + cBm;
        var w00 = iwxm * iwym, w01 = wxm * iwym, w10 = iwxm * wym, w11 = wxm * wym;
        var bgm = bgGrid[i00] * w00 + bgGrid[i01] * w01 + bgGrid[i10] * w10 + bgGrid[i11] * w11;
        var bgr = bgRGrid[i00] * w00 + bgRGrid[i01] * w01 + bgRGrid[i10] * w10 + bgRGrid[i11] * w11;
        var bgb = bgBGrid[i00] * w00 + bgBGrid[i01] * w01 + bgBGrid[i10] * w10 + bgBGrid[i11] * w11;
        var invBg = 248.0 / bgm;
        var pm = (rom + xm) * 4;
        var nr = src[pm] * invBg / bgr;
        var ng = src[pm + 1] * invBg;
        var nb = src[pm + 2] * invBg / bgb;
        var ur = nr < 0 ? 0 : (nr > 255 ? 255 : (nr + 0.5) | 0);
        var ug = ng < 0 ? 0 : (ng > 255 ? 255 : (ng + 0.5) | 0);
        var ub = nb < 0 ? 0 : (nb > 255 ? 255 : (nb + 0.5) | 0);
        src[pm] = ur; src[pm + 1] = ug; src[pm + 2] = ub; src[pm + 3] = 255;
        histM[(77 * ur + 150 * ug + 29 * ub + 128) >> 8]++;
      }
    }

    // Pass 2: Adaptive black-point + gamma LUT + smooth C1 paper whitening + neutral-ink & vibrancy shaping
    var lutM = _computeAdaptiveToneLut(histM, len);
    for (var idx2 = 0; idx2 < len; idx2++) {
      var pf = idx2 * 4;
      var r = lutM[src[pf]];
      var g = lutM[src[pf + 1]];
      var b = lutM[src[pf + 2]];

      var oL = 0.299 * r + 0.587 * g + 0.114 * b;
      var mxV = r > g ? (r > b ? r : b) : (g > b ? g : b);
      var mnV = r < g ? (r < b ? r : b) : (g < b ? g : b);
      var oC = mxV - mnV;

      // Smooth C1 whitening for near-white low-chroma paper (preserves faint dot-matrix and tinted stamps)
      if (oL > 216.0 && oC < 38.0) {
        var tl = (oL - 216.0) / 36.0;
        if (tl > 1.0) tl = 1.0;
        var tc = 1.0 - oC / 38.0;
        var pw = (tl * tl * (3.0 - 2.0 * tl)) * (tc * tc * (3.0 - 2.0 * tc)) * 0.92;
        var ipw = 1.0 - pw;
        r = r * ipw + 255.0 * pw;
        g = g * ipw + 255.0 * pw;
        b = b * ipw + 255.0 * pw;
        oL = 0.299 * r + 0.587 * g + 0.114 * b;
        mxV = r > g ? (r > b ? r : b) : (g > b ? g : b);
        mnV = r < g ? (r < b ? r : b) : (g < b ? g : b);
        oC = mxV - mnV;
      }

      // Keep faint/black text crisp neutral while modestly boosting colored stamps, signatures & banners
      var cGain = 1.0;
      if (oC < 26.0) {
        cGain = (oC - 8.0) / 18.0;
        if (cGain < 0.35) cGain = 0.35;
      } else if (oL < 240.0) {
        var satEst = oC / (oL > 24.0 ? oL : 24.0);
        var cRamp = (oC - 22.0) / 20.0;
        if (cRamp > 1.0) cRamp = 1.0;
        var satFade = 1.0 - satEst * 0.48;
        if (satFade < 0.15) satFade = 0.15; else if (satFade > 1.0) satFade = 1.0;
        var hiFade = (240.0 - oL) / 30.0;
        if (hiFade > 1.0) hiFade = 1.0;
        cGain = 1.0 + 0.14 * cRamp * satFade * hiFade;
      }
      if (cGain !== 1.0) {
        r = oL + (r - oL) * cGain;
        g = oL + (g - oL) * cGain;
        b = oL + (b - oL) * cGain;
      }

      src[pf]     = r < 0 ? 0 : (r > 255 ? 255 : (r + 0.5) | 0);
      src[pf + 1] = g < 0 ? 0 : (g > 255 ? 255 : (g + 0.5) | 0);
      src[pf + 2] = b < 0 ? 0 : (b > 255 ? 255 : (b + 0.5) | 0);
    }

    // Pass 3: Fast luminance-only 2-scale DoG sharpening (crisp dot-matrix & bold headers, zero halos/fringing)
    _applyLuminanceDoGSharpen(src, w, h, 0.95, 0.50);
    outCtx.putImageData(imgData, 0, 0);
    return outCanvas;
  }

  // ---------------------------------------------------------------------------
  // ID Card Joiner Composer (A4 Stacked, A4 Side-by-Side, PVC Fold)
  // ---------------------------------------------------------------------------
  function _drawRoundedRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function prepareCardSide(srcCanvas, targetW, targetH, preserveAspect, addBorder) {
    targetW = targetW || CARD_WIDTH_PX;
    targetH = targetH || CARD_HEIGHT_PX;
    if (addBorder === undefined) addBorder = true;

    var card = createCanvas(targetW, targetH);
    var ctx = card.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);

    var targetAspect = targetW / targetH;
    var curAspect = srcCanvas.width / srcCanvas.height;

    if (preserveAspect && Math.abs(curAspect - targetAspect) / targetAspect > 0.12) {
      var availW = targetW - 8, availH = targetH - 8;
      var sc = Math.min(availW / srcCanvas.width, availH / srcCanvas.height);
      var dw = Math.round(srcCanvas.width * sc);
      var dh = Math.round(srcCanvas.height * sc);
      var fitted = stepResizeCanvas(srcCanvas, dw, dh);
      ctx.drawImage(fitted, Math.floor((targetW - dw) / 2), Math.floor((targetH - dh) / 2));
      releaseCanvas(fitted);
    } else {
      var sx = 0, sy = 0, sw = srcCanvas.width, sh = srcCanvas.height;
      if (curAspect > targetAspect) {
        sw = Math.round(srcCanvas.height * targetAspect);
        sx = Math.floor((srcCanvas.width - sw) / 2);
      } else if (curAspect < targetAspect) {
        sh = Math.round(srcCanvas.width / targetAspect);
        sy = Math.floor((srcCanvas.height - sh) / 2);
      }
      var cropped = createCanvas(sw, sh);
      cropped.getContext('2d').drawImage(srcCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
      var resized = stepResizeCanvas(cropped, targetW, targetH);
      ctx.drawImage(resized, 0, 0);
      releaseCanvas(cropped);
      releaseCanvas(resized);
    }

    if (addBorder) {
      ctx.strokeStyle = '#a0a0a0';
      ctx.lineWidth = 2;
      _drawRoundedRectPath(ctx, 1, 1, targetW - 2, targetH - 2, 15);
      ctx.stroke();
    }
    return card;
  }

  function _cardTargetSize(canvas, allowPortrait) {
    if (allowPortrait && canvas.height > canvas.width * 1.15) {
      return [CARD_HEIGHT_PX, CARD_WIDTH_PX];
    }
    return [CARD_WIDTH_PX, CARD_HEIGHT_PX];
  }

  function _wrapPvcBlockOnA4(pvcCanvas) {
    var a4 = createCanvas(A4_WIDTH_PX, A4_HEIGHT_PX);
    var ctx = a4.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, A4_WIDTH_PX, A4_HEIGHT_PX);
    var px = Math.floor((A4_WIDTH_PX - pvcCanvas.width) / 2);
    var py = 260;
    ctx.drawImage(pvcCanvas, px, py);
    ctx.save();
    ctx.strokeStyle = '#d4d4d8';
    ctx.lineWidth = 2;
    ctx.setLineDash([12, 10]);
    ctx.strokeRect(px, py, pvcCanvas.width, pvcCanvas.height);
    ctx.restore();
    return a4;
  }

  function composeIdCardSheet(opts) {
    var frontCanvas = opts.frontCanvas;
    var backCanvas = opts.backCanvas || null;
    var layout = opts.layout || 'a4_stacked';
    var mode = opts.mode || 'magic_color';
    var sideMode = opts.sideMode || 'dual';
    var preserveAspect = !!opts.preserveAspect;
    var forPrint = !!opts.forPrint;

    var isSingle = (sideMode === 'single') || !backCanvas;
    var allowPortrait = (layout !== 'pvc_fold');

    var frontEnh = enhanceDocument(frontCanvas, mode);
    var fSize = _cardTargetSize(frontEnh, allowPortrait);
    var fw = fSize[0], fh = fSize[1];
    var fPreserve = preserveAspect || (!allowPortrait && frontEnh.height > frontEnh.width * 1.15);
    var front = prepareCardSide(frontEnh, fw, fh, fPreserve, true);
    if (frontEnh !== frontCanvas) releaseCanvas(frontEnh);

    if (isSingle) {
      if (layout === 'pvc_fold') {
        var pvcSingle = createCanvas(CARD_WIDTH_PX + 80, CARD_HEIGHT_PX + 100);
        var psCtx = pvcSingle.getContext('2d');
        psCtx.fillStyle = '#ffffff';
        psCtx.fillRect(0, 0, pvcSingle.width, pvcSingle.height);
        psCtx.drawImage(front, 40, 50);
        return forPrint ? _wrapPvcBlockOnA4(pvcSingle) : pvcSingle;
      }

      var a4s = createCanvas(A4_WIDTH_PX, A4_HEIGHT_PX);
      var ctxS = a4s.getContext('2d');
      ctxS.fillStyle = '#ffffff';
      ctxS.fillRect(0, 0, A4_WIDTH_PX, A4_HEIGHT_PX);
      if (layout === 'a4_side_by_side') {
        var gapS = 80;
        if (fw * 2 + gapS + 120 <= A4_WIDTH_PX) {
          var sxS = Math.floor((A4_WIDTH_PX - (fw * 2 + gapS)) / 2);
          ctxS.drawImage(front, sxS, 350);
          ctxS.drawImage(front, sxS + fw + gapS, 350);
        } else {
          var sxP = Math.floor((A4_WIDTH_PX - fw) / 2);
          ctxS.drawImage(front, sxP, 300);
          ctxS.drawImage(front, sxP, 300 + fh + 120);
        }
        return a4s;
      }

      ctxS.drawImage(front, Math.floor((A4_WIDTH_PX - fw) / 2), 300);
      return a4s;
    }

    // Dual-side mode
    var backEnh = enhanceDocument(backCanvas, mode);
    var bSize = _cardTargetSize(backEnh, allowPortrait);
    var bw = bSize[0], bh = bSize[1];
    var bPreserve = preserveAspect || (!allowPortrait && backEnh.height > backEnh.width * 1.15);
    var back = prepareCardSide(backEnh, bw, bh, bPreserve, true);
    if (backEnh !== backCanvas) releaseCanvas(backEnh);

    if (layout === 'pvc_fold') {
      var pvcW = CARD_WIDTH_PX * 2 + 100;
      var pvcH = CARD_HEIGHT_PX + 100;
      var pvcDual = createCanvas(pvcW, pvcH);
      var pdCtx = pvcDual.getContext('2d');
      pdCtx.fillStyle = '#ffffff';
      pdCtx.fillRect(0, 0, pvcW, pvcH);
      pdCtx.drawImage(front, 40, 50);
      pdCtx.drawImage(back, 40 + CARD_WIDTH_PX + 20, 50);

      var midX = 40 + CARD_WIDTH_PX + 10;
      pdCtx.strokeStyle = '#b4b4b4';
      pdCtx.lineWidth = 2;
      pdCtx.setLineDash([8, 8]);
      pdCtx.beginPath();
      pdCtx.moveTo(midX, 20);
      pdCtx.lineTo(midX, pvcH - 20);
      pdCtx.stroke();
      return forPrint ? _wrapPvcBlockOnA4(pvcDual) : pvcDual;
    }

    var a4 = createCanvas(A4_WIDTH_PX, A4_HEIGHT_PX);
    var ctx = a4.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, A4_WIDTH_PX, A4_HEIGHT_PX);

    if (layout === 'a4_side_by_side') {
      var gap = 80;
      var startX = Math.floor((A4_WIDTH_PX - (fw + bw + gap)) / 2);
      ctx.drawImage(front, startX, 350);
      ctx.drawImage(back, startX + fw + gap, 350);
      return a4;
    }

    // Default: a4_stacked
    var startXf = Math.floor((A4_WIDTH_PX - fw) / 2);
    var startXb = Math.floor((A4_WIDTH_PX - bw) / 2);
    var stackGap = 140;
    var startY = 300;
    ctx.drawImage(front, startXf, startY);
    ctx.drawImage(back, startXb, startY + fh + stackGap);

    var cutY = startY + fh + Math.floor(stackGap / 2);
    var guideX = Math.min(startXf, startXb);
    var guideW = Math.max(fw, bw);
    ctx.strokeStyle = '#dcdcdc';
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 10]);
    ctx.beginPath();
    ctx.moveTo(guideX - 40, cutY);
    ctx.lineTo(guideX + guideW + 40, cutY);
    ctx.stroke();

    return a4;
  }

  // ---------------------------------------------------------------------------
  // Govt Exam & Custom KB Compressor (JPEG & Multi-page PDF)
  // ---------------------------------------------------------------------------
  function _applyTargetDims(canvas, targetW, targetH, maxAutoDim) {
    maxAutoDim = maxAutoDim || 2000;
    if (targetW && targetH) return stepResizeCanvas(canvas, targetW, targetH);
    if (targetW) {
      var h = Math.max(1, Math.round(targetW * (canvas.height / canvas.width)));
      return stepResizeCanvas(canvas, targetW, h);
    }
    if (targetH) {
      var w = Math.max(1, Math.round(targetH * (canvas.width / canvas.height)));
      return stepResizeCanvas(canvas, w, targetH);
    }
    var maxSide = Math.max(canvas.width, canvas.height);
    if (maxAutoDim && maxSide > maxAutoDim) {
      var sc = maxAutoDim / maxSide;
      return stepResizeCanvas(canvas, Math.max(1, Math.round(canvas.width * sc)), Math.max(1, Math.round(canvas.height * sc)));
    }
    return cloneCanvas(canvas);
  }

  async function compressImageToKb(srcCanvas, opts) {
    opts = opts || {};
    var maxKb = Math.max(2, parseInt(opts.maxKb || 50, 10));
    var minKb = Math.max(1, Math.min(maxKb, parseInt(opts.minKb || 20, 10)));
    var targetW = opts.targetW ? parseInt(opts.targetW, 10) : null;
    var targetH = opts.targetH ? parseInt(opts.targetH, 10) : null;
    var hasExplicitDims = !!(targetW || targetH);

    var cur = _applyTargetDims(srcCanvas, targetW, targetH, 2000);
    var maxBytes = maxKb * 1024;
    var minBytes = minKb * 1024;
    var lastBytes = null;
    var hiQCarry = 96;

    for (var attempt = 0; attempt < 12; attempt++) {
      var loQ = (hasExplicitDims && attempt === 0) ? 20 : (Math.max(cur.width, cur.height) > 480 ? 52 : 16);
      var hiQ = Math.max(loQ, hiQCarry);
      var bestUnder = null;
      var smallestOver = Infinity;

      // Probe lower bound first on subsequent downscales (or huge inputs) to bail fast and jump to the right scale
      var loBytes = await canvasToJpegBytes(cur, loQ / 100.0);
      lastBytes = loBytes;
      if (loBytes.length > maxBytes) {
        smallestOver = loBytes.length;
        hiQCarry = Math.max(loQ, Math.min(96, hiQCarry - 8));
      } else {
        bestUnder = loBytes;
        if (loBytes.length >= minBytes && loBytes.length <= maxBytes) {
          releaseCanvas(cur);
          return { bytes: loBytes, width: cur.width, height: cur.height };
        }
        loQ = loQ + 1;
        for (var iter = 0; iter < 7 && loQ <= hiQ; iter++) {
          var midQ = (loQ + hiQ) >> 1;
          var bytes = await canvasToJpegBytes(cur, midQ / 100.0);
          lastBytes = bytes;
          if (bytes.length >= minBytes && bytes.length <= maxBytes) {
            var ow = cur.width, oh = cur.height;
            releaseCanvas(cur);
            return { bytes: bytes, width: ow, height: oh };
          }
          if (bytes.length > maxBytes) {
            hiQ = midQ - 1;
          } else {
            loQ = midQ + 1;
            bestUnder = bytes;
          }
        }
      }

      if (bestUnder && bestUnder.length <= maxBytes) {
        if (bestUnder.length < minBytes) {
          var hiTrials = [0.98, 1.0];
          for (var h = 0; h < hiTrials.length; h++) {
            var hiBytes = await canvasToJpegBytes(cur, hiTrials[h]);
            if (hiBytes.length <= maxBytes && hiBytes.length > bestUnder.length) {
              bestUnder = hiBytes;
            }
            if (bestUnder.length >= minBytes && bestUnder.length <= maxBytes) {
              var fw = cur.width, fh = cur.height;
              releaseCanvas(cur);
              return { bytes: bestUnder, width: fw, height: fh };
            }
          }
        }
        var bw = cur.width, bh = cur.height;
        releaseCanvas(cur);
        return { bytes: bestUnder, width: bw, height: bh };
      }

      // Smart bytes-per-pixel scale jump converges in ~1-2 steps instead of 8-14 fixed 0.78 steps
      var estScale = isFinite(smallestOver) && smallestOver > maxBytes
        ? Math.max(0.38, Math.min(0.80, Math.sqrt(maxBytes / smallestOver) * 0.93))
        : 0.76;
      var nw = Math.round(cur.width * estScale);
      var nh = Math.round(cur.height * estScale);
      if (nw < 64 || nh < 64) {
        if (cur.width <= 64 || cur.height <= 64) break;
        var minSc = Math.max(64 / cur.width, 64 / cur.height);
        nw = Math.max(64, Math.round(cur.width * minSc));
        nh = Math.max(64, Math.round(cur.height * minSc));
      }
      var nextCur = stepResizeCanvas(cur, nw, nh);
      releaseCanvas(cur);
      cur = nextCur;
      hiQCarry = Math.max(58, Math.min(92, hiQCarry));
    }

    var safety = [40, 28, 18, 12];
    for (var s = 0; s < safety.length; s++) {
      var fb = await canvasToJpegBytes(cur, safety[s] / 100.0);
      lastBytes = fb;
      if (fb.length <= maxBytes) {
        var sw = cur.width, sh = cur.height;
        releaseCanvas(cur);
        return { bytes: fb, width: sw, height: sh };
      }
    }
    var rw = cur.width, rh = cur.height;
    releaseCanvas(cur);
    return { bytes: lastBytes, width: rw, height: rh };
  }

  async function compressToPdfKb(pageCanvases, opts) {
    opts = opts || {};
    var maxKb = Math.max(4, parseInt(opts.maxKb || 100, 10));
    var minKb = Math.max(1, Math.min(maxKb, parseInt(opts.minKb || 10, 10)));
    var targetW = opts.targetW ? parseInt(opts.targetW, 10) : null;
    var targetH = opts.targetH ? parseInt(opts.targetH, 10) : null;
    var hasExplicitDims = !!(targetW || targetH);

    var maxBytes = maxKb * 1024;
    var minBytes = minKb * 1024;
    var curPages = pageCanvases.map(function (p) {
      return _applyTargetDims(p, targetW, targetH, 1800);
    });

    function cleanupCurPages() {
      for (var i = 0; i < curPages.length; i++) releaseCanvas(curPages[i]);
    }

    async function renderPdfAtQ(pages, qFloat) {
      var encoded = [];
      for (var i = 0; i < pages.length; i++) {
        var jb = await canvasToJpegBytes(pages[i], qFloat);
        encoded.push({ jpegBytes: jb, imgW: pages[i].width, imgH: pages[i].height, dpi: 150.0 });
      }
      return _buildPdfChunksFromJpegPages(encoded, { pageMode: 'fit', dpi: 150.0 });
    }

    function finalizeChunks(built) {
      if (typeof Blob === 'function') return new Blob(built.chunks, { type: 'application/pdf' });
      var out = new Uint8Array(built.byteLen);
      var pos = 0;
      for (var c = 0; c < built.chunks.length; c++) { out.set(built.chunks[c], pos); pos += built.chunks[c].length; }
      return out;
    }

    // Bytes-per-pixel initial downscale heuristic for multi-page/tight KB targets (prevents 100s of hopeless high-res encodes)
    var totalPixels = 0;
    for (var pi = 0; pi < curPages.length; pi++) totalPixels += curPages[pi].width * curPages[pi].height;
    if (!hasExplicitDims && totalPixels > 0) {
      var usableBytes = Math.max(2048, maxBytes - 450 * curPages.length - 200);
      var estMaxPixels = usableBytes / 0.032; // conservative floor at q~52 (~0.032 B/px for text/scans)
      if (totalPixels > estMaxPixels * 1.4) {
        var preScale = Math.max(0.28, Math.min(0.85, Math.sqrt(estMaxPixels / totalPixels)));
        var preMin = curPages.length > 1 ? 160 : 96;
        curPages = curPages.map(function (pg) {
          var nextW = Math.max(preMin, Math.round(pg.width * preScale));
          var nextH = Math.max(preMin, Math.round(pg.height * preScale));
          var scaled = stepResizeCanvas(pg, nextW, nextH);
          releaseCanvas(pg);
          return scaled;
        });
      }
    }

    var lastBuilt = null;
    var hiCarry = 92;
    for (var attempt = 0; attempt < 10; attempt++) {
      var maxSide = 0;
      for (var p = 0; p < curPages.length; p++) {
        maxSide = Math.max(maxSide, curPages[p].width, curPages[p].height);
      }
      var lo = (hasExplicitDims && attempt === 0) ? 22 : (maxSide > 480 ? 52 : 16);
      var hi = Math.max(lo, hiCarry);
      var bestUnder = null;
      var smallestOver = Infinity;

      // Probe lo first: if even lo exceeds maxBytes, skip binary search and jump straight to estimated scale
      var loBuilt = await renderPdfAtQ(curPages, lo / 100.0);
      lastBuilt = loBuilt;
      if (loBuilt.byteLen > maxBytes) {
        smallestOver = loBuilt.byteLen;
        hiCarry = Math.max(lo, Math.min(92, hiCarry - 8));
      } else {
        bestUnder = loBuilt;
        if (loBuilt.byteLen >= minBytes && loBuilt.byteLen <= maxBytes) {
          var w0 = curPages[0].width, h0 = curPages[0].height, cnt0 = curPages.length;
          cleanupCurPages();
          return { bytes: finalizeChunks(loBuilt), pageCount: cnt0, width: w0, height: h0 };
        }
        lo = lo + 1;
        for (var iter = 0; iter < 6 && lo <= hi; iter++) {
          var mid = (lo + hi) >> 1;
          var built = await renderPdfAtQ(curPages, mid / 100.0);
          lastBuilt = built;
          if (built.byteLen >= minBytes && built.byteLen <= maxBytes) {
            var wm = curPages[0].width, hm = curPages[0].height, cntm = curPages.length;
            cleanupCurPages();
            return { bytes: finalizeChunks(built), pageCount: cntm, width: wm, height: hm };
          }
          if (built.byteLen > maxBytes) {
            hi = mid - 1;
          } else {
            lo = mid + 1;
            bestUnder = built;
          }
        }
      }

      if (bestUnder && bestUnder.byteLen <= maxBytes) {
        var wb = curPages[0].width, hb = curPages[0].height, cntb = curPages.length;
        cleanupCurPages();
        return { bytes: finalizeChunks(bestUnder), pageCount: cntb, width: wb, height: hb };
      }

      var minAllowed = curPages.length > 1 ? 120 : 64;
      var overhead = 450 * curPages.length + 200;
      var targetPayload = Math.max(1024, maxBytes - overhead);
      var actualPayload = Math.max(targetPayload + 1, smallestOver - overhead);
      var estSc = isFinite(smallestOver)
        ? Math.max(0.38, Math.min(0.78, Math.sqrt(targetPayload / actualPayload) * 0.92))
        : 0.74;
      var nw = Math.round(curPages[0].width * estSc);
      var nh = Math.round(curPages[0].height * estSc);
      if (nw < minAllowed || nh < minAllowed) {
        if (curPages[0].width <= minAllowed || curPages[0].height <= minAllowed) break;
        estSc = Math.max(minAllowed / curPages[0].width, minAllowed / curPages[0].height);
      }
      curPages = curPages.map(function (pg) {
        var scaled = stepResizeCanvas(pg, Math.max(80, Math.round(pg.width * estSc)), Math.max(80, Math.round(pg.height * estSc)));
        releaseCanvas(pg);
        return scaled;
      });
    }

    var safety = [40, 26, 16, 10];
    for (var s = 0; s < safety.length; s++) {
      var fb = await renderPdfAtQ(curPages, safety[s] / 100.0);
      lastBuilt = fb;
      if (fb.byteLen <= maxBytes) {
        var ws = curPages[0].width, hs = curPages[0].height, cnts = curPages.length;
        cleanupCurPages();
        return { bytes: finalizeChunks(fb), pageCount: cnts, width: ws, height: hs };
      }
    }
    var wf = curPages[0].width, hf = curPages[0].height, cntf = curPages.length;
    cleanupCurPages();
    return { bytes: finalizeChunks(lastBuilt), pageCount: cntf, width: wf, height: hf };
  }

  // ---------------------------------------------------------------------------
  // Passport & Stamp Photo Engine (300 DPI — 4x6 & A4 Sheets + DOP Strip)
  // ---------------------------------------------------------------------------
  var PASSPORT_SIZES = {
    '35x45': { key: '35x45', label: '35×45 mm (पासपोर्ट / PAN / UPSC)', w: 413, h: 531, wMm: 35, hMm: 45 },
    '32x41': { key: '32x41', label: '32×41 mm (SSC / UPPSC — A4 6×6)', w: 380, h: 485, wMm: 32, hMm: 41 },
    '50x50': { key: '50x50', label: '50×50 mm (US Visa / OCI)', w: 591, h: 591, wMm: 50, hMm: 50 },
    '25x35': { key: '25x35', label: '25×35 mm (स्टैम्प साइज़)', w: 295, h: 413, wMm: 25, hMm: 35 },
    '30x40': { key: '30x40', label: '30×40 mm (एडमिट कार्ड छोटा)', w: 354, h: 472, wMm: 30, hMm: 40 }
  };

  function getPassportSheetSpec(paper) {
    if (String(paper || '').toLowerCase() === 'a4') {
      return { paper: 'A4', width: A4_WIDTH_PX, height: A4_HEIGHT_PX, marginX: 48, marginY: 94, gapX: 20, gapY: 22 };
    }
    return { paper: '4x6', width: 1800, height: 1200, marginX: 36, marginY: 36, gapX: 20, gapY: 22 };
  }

  function getPassportCapacity(sizeKey, paper) {
    var spec = PASSPORT_SIZES[sizeKey] || PASSPORT_SIZES['35x45'];
    var sheet = getPassportSheetSpec(paper);
    var usableW = sheet.width - 2 * sheet.marginX;
    var usableH = sheet.height - 2 * sheet.marginY;
    var cols = Math.max(1, Math.floor((usableW + sheet.gapX) / (spec.w + sheet.gapX)));
    var rows = Math.max(1, Math.floor((usableH + sheet.gapY) / (spec.h + sheet.gapY)));
    return { cols: cols, rows: rows, max: cols * rows, spec: spec, sheet: sheet };
  }

  function _applyToneFilter(ctx, w, h, brightness, contrast) {
    var b = parseInt(brightness || 0, 10) || 0;
    var c = parseInt(contrast || 0, 10) || 0;
    if (!b && !c) return;
    var img = ctx.getImageData(0, 0, w, h);
    var d = img.data;
    var factor = (259 * (c + 255)) / Math.max(1, (255 * (259 - c)));
    var bOff = b * 2.1;
    for (var i = 0; i < d.length; i += 4) {
      d[i] = Math.max(0, Math.min(255, factor * (d[i] + bOff - 128) + 128));
      d[i + 1] = Math.max(0, Math.min(255, factor * (d[i + 1] + bOff - 128) + 128));
      d[i + 2] = Math.max(0, Math.min(255, factor * (d[i + 2] + bOff - 128) + 128));
    }
    ctx.putImageData(img, 0, 0);
  }

  function renderPassportTile(srcCanvas, opts) {
    opts = opts || {};
    var spec = PASSPORT_SIZES[opts.sizeKey] || PASSPORT_SIZES['35x45'];
    var tile = createCanvas(spec.w, spec.h);
    var ctx = tile.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, spec.w, spec.h);

    var nameText = String(opts.nameText || '').trim();
    var dateText = String(opts.dateText || '').trim();
    var hasStrip = !!(nameText || dateText);
    var stripH = hasStrip ? Math.round(spec.h * (nameText && dateText ? 0.165 : 0.115)) : 0;
    var photoH = spec.h - stripH;

    // Cover-fit source onto photo area without squishing faces
    var srcW = srcCanvas.width || 1;
    var srcH = srcCanvas.height || 1;
    var scale = Math.max(spec.w / srcW, photoH / srcH);
    var drawW = srcW * scale;
    var drawH = srcH * scale;
    var dx = (spec.w - drawW) * 0.5;
    var dy = (photoH - drawH) * 0.35; // slight upward bias preserves head spacing
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, spec.w, photoH);
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(srcCanvas, dx, dy, drawW, drawH);
    ctx.restore();

    _applyToneFilter(ctx, spec.w, photoH, opts.brightness, opts.contrast);

    if (hasStrip) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, photoH, spec.w, stripH);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, photoH);
      ctx.lineTo(spec.w, photoH);
      ctx.stroke();

      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      var baseFontPx = Math.max(18, Math.round(spec.w * 0.056));
      if (nameText && dateText) {
        ctx.font = '700 ' + baseFontPx + 'px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.fillText(nameText.toUpperCase().slice(0, 22), spec.w * 0.5, photoH + stripH * 0.34, spec.w - 16);
        ctx.font = '700 ' + Math.round(baseFontPx * 0.92) + 'px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.fillText('DOP: ' + dateText.slice(0, 18), spec.w * 0.5, photoH + stripH * 0.74, spec.w - 16);
      } else {
        var singleTxt = nameText ? nameText.toUpperCase().slice(0, 22) : ('DOP: ' + dateText.slice(0, 18));
        ctx.font = '700 ' + baseFontPx + 'px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.fillText(singleTxt, spec.w * 0.5, photoH + stripH * 0.52, spec.w - 16);
      }
    }

    if (opts.border !== false) {
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 2;
      ctx.strokeRect(1, 1, spec.w - 2, spec.h - 2);
    }

    return tile;
  }

  function composePassportSheet(slots, opts) {
    opts = opts || {};
    var sizeKey = opts.sizeKey || '35x45';
    var cap = getPassportCapacity(sizeKey, opts.paper || '4x6');
    var sheet = cap.sheet;
    var spec = cap.spec;

    var flatTiles = [];
    for (var i = 0; i < slots.length; i++) {
      var sl = slots[i];
      if (!sl || !sl.tileCanvas) continue;
      var n = Math.max(1, parseInt(sl.copies || 1, 10));
      for (var k = 0; k < n && flatTiles.length < cap.max; k++) {
        flatTiles.push(sl.tileCanvas);
      }
    }

    var out = createCanvas(sheet.width, sheet.height);
    var ctx = out.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, sheet.width, sheet.height);

    var gridW = cap.cols * spec.w + (cap.cols - 1) * sheet.gapX;
    var startX = Math.max(sheet.marginX, Math.round((sheet.width - gridW) * 0.5));
    var startY = sheet.marginY;

    for (var idx = 0; idx < flatTiles.length; idx++) {
      var col = idx % cap.cols;
      var row = Math.floor(idx / cap.cols);
      var px = startX + col * (spec.w + sheet.gapX);
      var py = startY + row * (spec.h + sheet.gapY);
      ctx.drawImage(flatTiles[idx], px, py, spec.w, spec.h);
    }

    return {
      sheetCanvas: out,
      placedCount: flatTiles.length,
      capacity: cap.max,
      cols: cap.cols,
      rows: cap.rows,
      tileW: spec.w,
      tileH: spec.h,
      paper: sheet.paper
    };
  }

  // ---------------------------------------------------------------------------
  // Self-Attested Photo & Signature Cleaner Engine
  // ---------------------------------------------------------------------------
  function cleanSignatureCanvas(sigCanvas, opts) {
    opts = opts || {};
    var w = sigCanvas.width || 1;
    var h = sigCanvas.height || 1;
    var out = createCanvas(w, h);
    var ctx = out.getContext('2d');
    ctx.drawImage(sigCanvas, 0, 0);

    var img = ctx.getImageData(0, 0, w, h);
    var d = img.data;
    var removeBg = opts.removeBg !== false;
    var inkColor = opts.inkColor || 'original'; // 'blue' | 'black' | 'original'
    var recolor = inkColor === 'blue' ? [29, 78, 216] : (inkColor === 'black' ? [15, 23, 42] : null);
    var whiteCutoff = 205;
    if (removeBg) {
      var lHist = new Int32Array(256), lCnt = 0;
      var step = Math.max(1, Math.floor((w * h) / 4096));
      for (var sIdx = 0; sIdx < d.length; sIdx += 4 * step) {
        if (d[sIdx + 3] < 10) continue;
        var sl = (77 * d[sIdx] + 150 * d[sIdx + 1] + 29 * d[sIdx + 2] + 128) >> 8;
        lHist[sl]++;
        lCnt++;
      }
      if (lCnt > 20) {
        var bgLum = _histPercentile(lHist, lCnt, 88);
        whiteCutoff = Math.max(172, Math.min(215, bgLum - 20));
      }
    }

    var minX = w, minY = h, maxX = -1, maxY = -1;
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var i = (y * w + x) * 4;
        var a = d[i + 3];
        if (a < 10) continue;

        if (removeBg) {
          var lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          if (lum >= whiteCutoff) {
            d[i + 3] = 0;
            continue;
          }
          var inkAlpha = Math.max(0, Math.min(255, Math.round((whiteCutoff - lum) * 3.1)));
          d[i + 3] = Math.min(a, inkAlpha);
          if (d[i + 3] < 14) {
            d[i + 3] = 0;
            continue;
          }
        }

        if (recolor) {
          d[i] = recolor[0];
          d[i + 1] = recolor[1];
          d[i + 2] = recolor[2];
        }

        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    ctx.putImageData(img, 0, 0);

    if (maxX < minX || maxY < minY) return null;
    var pad = 6;
    var cx = Math.max(0, minX - pad);
    var cy = Math.max(0, minY - pad);
    var cw = Math.min(w - cx, (maxX - minX + 1) + pad * 2);
    var ch = Math.min(h - cy, (maxY - minY + 1) + pad * 2);
    var cropped = createCanvas(cw, ch);
    cropped.getContext('2d').drawImage(out, cx, cy, cw, ch, 0, 0, cw, ch);
    return cropped;
  }

  function composeSelfAttestedPhoto(photoCanvas, opts) {
    opts = opts || {};
    var sizeKey = opts.sizeKey || '35x45'; // 'original' or any PASSPORT_SIZES key
    var placement = opts.placement || 'overlay'; // 'overlay' | 'white_band'
    var labelText = opts.labelText !== undefined ? String(opts.labelText).trim() : 'Self Attested';
    var dateText = opts.dateText !== undefined ? String(opts.dateText).trim() : '';
    var inkHex = opts.inkColor === 'black' ? '#0f172a' : '#1d4ed8';

    var targetW = photoCanvas.width || 413;
    var targetH = photoCanvas.height || 531;
    if (sizeKey !== 'original' && PASSPORT_SIZES[sizeKey]) {
      targetW = PASSPORT_SIZES[sizeKey].w;
      targetH = PASSPORT_SIZES[sizeKey].h;
    } else if (Math.max(targetW, targetH) < 420) {
      var up = 600 / Math.max(targetW, targetH);
      targetW = Math.round(targetW * up);
      targetH = Math.round(targetH * up);
    }

    var bandH = placement === 'white_band' ? Math.round(targetH * 0.24) : 0;
    var out = createCanvas(targetW, targetH + bandH);
    var ctx = out.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, out.width, out.height);

    // Cover-draw photo into upper box
    var pw = photoCanvas.width || 1;
    var ph = photoCanvas.height || 1;
    var sc = Math.max(targetW / pw, targetH / ph);
    var dw = pw * sc;
    var dh = ph * sc;
    var dx = (targetW - dw) * 0.5;
    var dy = (targetH - dh) * 0.35;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, targetW, targetH);
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(photoCanvas, dx, dy, dw, dh);
    ctx.restore();

    var sigClean = opts.sigCanvas ? cleanSignatureCanvas(opts.sigCanvas, {
      removeBg: opts.cleanSigBg !== false,
      inkColor: opts.inkColor || 'blue'
    }) : null;

    var fontSize = Math.max(16, Math.round(targetW * 0.056));
    var zoneTop = placement === 'white_band' ? targetH : Math.round(targetH * 0.67);
    var zoneH = placement === 'white_band' ? bandH : (targetH - zoneTop);

    if (placement === 'overlay') {
      // Soft translucent scrim ONLY when light ink visibility needs legibility at very bottom
      var grad = ctx.createLinearGradient(0, zoneTop - 8, 0, targetH);
      grad.addColorStop(0, 'rgba(255,255,255,0.0)');
      grad.addColorStop(0.35, 'rgba(255,255,255,0.52)');
      grad.addColorStop(1, 'rgba(255,255,255,0.78)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, zoneTop - 8, targetW, zoneH + 8);
    } else {
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, targetH);
      ctx.lineTo(targetW, targetH);
      ctx.stroke();
    }

    var textTopY = zoneTop + Math.round(zoneH * 0.22);
    if (labelText) {
      ctx.fillStyle = inkHex;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '800 ' + fontSize + 'px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(labelText.slice(0, 26), targetW * 0.5, textTopY, targetW - 20);
    }

    var sigStartY = labelText ? (textTopY + Math.round(fontSize * 0.65)) : (zoneTop + 4);
    var sigAvailH = Math.max(24, (zoneTop + zoneH) - sigStartY - (dateText ? Math.round(fontSize * 1.15) : 6));
    if (sigClean) {
      var sigScale = Math.min((targetW * 0.72) / sigClean.width, sigAvailH / sigClean.height);
      var sw = Math.max(12, Math.round(sigClean.width * sigScale));
      var sh = Math.max(10, Math.round(sigClean.height * sigScale));
      var sx = Math.round((targetW - sw) * 0.5);
      var sy = sigStartY + Math.round((sigAvailH - sh) * 0.5);
      ctx.drawImage(sigClean, sx, sy, sw, sh);
    }

    if (dateText) {
      ctx.fillStyle = inkHex;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '700 ' + Math.round(fontSize * 0.85) + 'px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillText(dateText.slice(0, 20), targetW * 0.5, zoneTop + zoneH - Math.round(fontSize * 0.65), targetW - 20);
    }

    if (opts.border !== false) {
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 2;
      ctx.strokeRect(1, 1, out.width - 2, out.height - 2);
    }

    return out;
  }

  // ---------------------------------------------------------------------------
  // PDF Merge, Reorder, Rotate & Page Extractor Engine
  // ---------------------------------------------------------------------------
  async function mergeAndOrganizePdfPages(pageEntries, opts) {
    opts = opts || {};
    var targetMaxKb = parseInt(opts.targetMaxKb || 0, 10) || 0;
    var pageMode = opts.pageMode === 'a4' ? 'a4' : 'fit';
    var prepared = [];

    for (var i = 0; i < pageEntries.length; i++) {
      var entry = pageEntries[i];
      if (!entry || !entry.canvas || entry.selected === false) continue;
      var deg = ((parseInt(entry.rotationDeg || 0, 10) % 360) + 360) % 360;
      var c = deg ? rotateCanvasClockwise(entry.canvas, deg) : entry.canvas;
      prepared.push(c);
    }

    if (!prepared.length) {
      throw new Error('कृपया कम से कम 1 पेज चुनें।');
    }

    if (targetMaxKb > 0) {
      return compressToPdfKb(prepared, { maxKb: targetMaxKb, minKb: 1 });
    }

    var jpegPages = [];
    for (var p = 0; p < prepared.length; p++) {
      var jb = await canvasToJpegBytes(prepared[p], 0.90);
      jpegPages.push({ jpegBytes: jb, imgW: prepared[p].width, imgH: prepared[p].height, dpi: 150.0 });
    }
    for (var r = 0; r < prepared.length; r++) {
      var origEntry = pageEntries.find(function (e) { return e && e.canvas === prepared[r]; });
      if (!origEntry) releaseCanvas(prepared[r]);
    }
    var pdfBytes = buildPdfFromJpegPages(jpegPages, { pageMode: pageMode, dpi: 150.0, marginPt: pageMode === 'a4' ? 18 : 0 });
    return { bytes: pdfBytes, pageCount: prepared.length, width: prepared[0].width, height: prepared[0].height };
  }

  /**
   * Compute normalized guide rectangle inside a preview viewport for live scanning modes.
   */
  function getGuideFrameNorm(mode, viewW, viewH) {
    var vw = Math.max(1, Number(viewW) || 1);
    var vh = Math.max(1, Number(viewH) || 1);
    var viewAspect = vw / vh;
    var targetAspect = (mode === 'id_dual' || mode === 'single_card')
      ? (CARD_WIDTH_PX / CARD_HEIGHT_PX)
      : (viewAspect > 1.15 ? (A4_HEIGHT_PX / A4_WIDTH_PX) : (A4_WIDTH_PX / A4_HEIGHT_PX));

    var maxW = vw * ((mode === 'id_dual' || mode === 'single_card') ? 0.88 : 0.84);
    var maxH = vh * ((mode === 'id_dual' || mode === 'single_card') ? 0.72 : 0.82);
    var boxW = maxW;
    var boxH = boxW / targetAspect;
    if (boxH > maxH) {
      boxH = maxH;
      boxW = boxH * targetAspect;
    }
    var nW = boxW / vw;
    var nH = boxH / vh;
    var left = (1 - nW) * 0.5;
    var top = (1 - nH) * 0.5;
    var right = left + nW;
    var bottom = top + nH;
    return {
      left: left,
      top: top,
      width: nW,
      height: nH,
      right: right,
      bottom: bottom,
      aspect: targetAspect,
      corners: {
        tl: [left, top],
        tr: [right, top],
        br: [right, bottom],
        bl: [left, bottom]
      }
    };
  }

  /**
   * Check whether two detected corner quads agree within maxDelta (normalized coords) for steady auto-capture.
   */
  function isQuadStable(prevCorners, nextCorners, maxDelta) {
    if (!prevCorners || !nextCorners || isFullFrame(prevCorners) || isFullFrame(nextCorners)) return false;
    var tol = maxDelta > 0 ? maxDelta : 0.025;
    var keys = ['tl', 'tr', 'br', 'bl'];
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var a = prevCorners[k], b = nextCorners[k];
      if (!a || !b) return false;
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) > tol) return false;
    }
    return true;
  }

  async function rebuildUnlockedPdfFromDoc(pdfDoc, fileName, opts) {
    opts = opts || {};
    var maxPages = opts.maxPages || 100;
    var reqScale = opts.scale || 1.85;
    var maxDim = opts.maxDim || 2600;
    var quality = opts.quality || 0.9;
    var totalPages = pdfDoc.numPages || 1;
    var total = Math.min(maxPages, totalPages);
    var jpegPages = [];

    try {
      for (var p = 1; p <= total; p++) {
        if (typeof opts.onProgress === 'function') opts.onProgress(p, total);
        var page = await pdfDoc.getPage(p);
        var canvas = null;
        try {
          var baseVp = page.getViewport({ scale: 1 });
          var maxSide1 = Math.max(1, baseVp.width, baseVp.height);
          var scale = Math.min(reqScale, maxDim / maxSide1);
          var vp = page.getViewport({ scale: Math.max(0.5, scale) });
          canvas = createCanvas(Math.max(1, Math.round(vp.width)), Math.max(1, Math.round(vp.height)));
          var ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvasContext: ctx, viewport: vp }).promise;
          var jpegBytes = await canvasToJpegBytes(canvas, quality);
          jpegPages.push({
            jpegBytes: jpegBytes,
            imgW: canvas.width,
            imgH: canvas.height,
            pageWpt: baseVp && baseVp.width ? baseVp.width : undefined,
            pageHpt: baseVp && baseVp.height ? baseVp.height : undefined,
            dpi: 72.0 * Math.max(0.5, scale)
          });
        } finally {
          if (canvas) releaseCanvas(canvas);
          if (page && typeof page.cleanup === 'function') {
            try { page.cleanup(); } catch (_) {}
          }
        }
      }
    } finally {
      if (opts.destroyDoc && pdfDoc && typeof pdfDoc.destroy === 'function') {
        try { pdfDoc.destroy().catch(function () {}); } catch (_) {}
      }
    }

    var pdfBytes = buildPdfFromJpegPages(jpegPages, { pageMode: 'fit', dpi: 150.0, marginPt: 0 });
    var base = String(fileName || 'document.pdf').replace(/\.pdf$/i, '') + '_unlocked.pdf';
    var blob = (typeof Blob === 'function' && pdfBytes instanceof Blob)
      ? pdfBytes
      : new Blob([pdfBytes], { type: 'application/pdf' });
    var unlockedFile = (typeof File === 'function')
      ? new File([blob], base, { type: 'application/pdf' })
      : blob;
    return {
      blob: blob,
      file: unlockedFile,
      pageCount: total,
      totalPages: totalPages,
      truncated: totalPages > total,
      size: blob.size,
      name: base
    };
  }

  global.CyberDocEngine = {
    DPI: DPI,
    CARD_WIDTH_PX: CARD_WIDTH_PX,
    CARD_HEIGHT_PX: CARD_HEIGHT_PX,
    A4_WIDTH_PX: A4_WIDTH_PX,
    A4_HEIGHT_PX: A4_HEIGHT_PX,
    FULL_FRAME_CORNERS: FULL_FRAME_CORNERS,
    ENHANCE_MODES: ENHANCE_MODES,
    PORTAL_PRESETS: PORTAL_PRESETS,
    PASSPORT_SIZES: PASSPORT_SIZES,
    createCanvas: createCanvas,
    releaseCanvas: releaseCanvas,
    cloneCanvas: cloneCanvas,
    cloneCorners: cloneCorners,
    isFullFrame: isFullFrame,
    orderCorners: orderCorners,
    stepResizeCanvas: stepResizeCanvas,
    rotateCanvasClockwise: rotateCanvasClockwise,
    isPdfFile: isPdfFile,
    loadPdfDocument: loadPdfDocument,
    renderPdfPageCanvas: renderPdfPageCanvas,
    loadSourcePages: loadSourcePages,
    canvasToBlob: canvasToBlob,
    canvasToJpegBytes: canvasToJpegBytes,
    buildPdfFromJpegPages: buildPdfFromJpegPages,
    rebuildUnlockedPdfFromDoc: rebuildUnlockedPdfFromDoc,
    detectDocumentCorners: detectDocumentCorners,
    getGuideFrameNorm: getGuideFrameNorm,
    isQuadStable: isQuadStable,
    applyCropAndRotate: applyCropAndRotate,
    enhanceDocument: enhanceDocument,
    composeIdCardSheet: composeIdCardSheet,
    compressImageToKb: compressImageToKb,
    compressToPdfKb: compressToPdfKb,
    getPassportSheetSpec: getPassportSheetSpec,
    getPassportCapacity: getPassportCapacity,
    renderPassportTile: renderPassportTile,
    composePassportSheet: composePassportSheet,
    cleanSignatureCanvas: cleanSignatureCanvas,
    composeSelfAttestedPhoto: composeSelfAttestedPhoto,
    mergeAndOrganizePdfPages: mergeAndOrganizePdfPages
  };
})(typeof window !== 'undefined' ? window : globalThis);
