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
      cur = step;
    }

    var out = createCanvas(tw, th);
    var octx = out.getContext('2d');
    octx.fillStyle = '#ffffff';
    octx.fillRect(0, 0, tw, th);
    octx.imageSmoothingEnabled = true;
    octx.imageSmoothingQuality = 'high';
    octx.drawImage(cur, 0, 0, tw, th);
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

  async function renderPdfPageCanvas(pdfDoc, pageNum1Based, targetDpi, maxDim) {
    var dpi = targetDpi || 240;
    var cap = maxDim || 2200;
    var safeNum = Math.max(1, Math.min(pdfDoc.numPages || 1, pageNum1Based || 1));
    var page = await pdfDoc.getPage(safeNum);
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
  }

  async function loadPdfDocument(file) {
    if (!global.pdfjsLib) throw new Error('PDF.js library not loaded');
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
      for (var p = 1; p <= count; p++) {
        pages.push(await renderPdfPageCanvas(pdfDoc, p, dpi, maxDim));
      }
      return { isPdf: true, pageCount: total, pdfDoc: pdfDoc, canvases: pages };
    }
    var canvas = await loadImageCanvasFromFile(file, opts.maxImageDim || 2400);
    return { isPdf: false, pageCount: 1, pdfDoc: null, canvases: [canvas] };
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
  function buildPdfFromJpegPages(pages, opts) {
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

    var out = new Uint8Array(byteLen);
    var pos = 0;
    for (var c = 0; c < chunks.length; c++) {
      out.set(chunks[c], pos);
      pos += chunks[c].length;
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

  function _binaryDilate(mask, w, h, radius, padVal) {
    if (radius <= 0) return mask;
    var len = w * h;
    var horiz = new Uint8Array(len);
    var out = new Uint8Array(len);
    for (var y = 0; y < h; y++) {
      var rowOff = y * w;
      for (var x = 0; x < w; x++) {
        var hit = 0;
        for (var dx = -radius; dx <= radius; dx++) {
          var sx = x + dx;
          if (sx < 0 || sx >= w) {
            if (padVal) { hit = 1; break; }
          } else if (mask[rowOff + sx]) {
            hit = 1; break;
          }
        }
        horiz[rowOff + x] = hit;
      }
    }
    for (var y2 = 0; y2 < h; y2++) {
      var outOff = y2 * w;
      for (var x2 = 0; x2 < w; x2++) {
        var hit2 = 0;
        for (var dy = -radius; dy <= radius; dy++) {
          var sy = y2 + dy;
          if (sy < 0 || sy >= h) {
            if (padVal) { hit2 = 1; break; }
          } else if (horiz[sy * w + x2]) {
            hit2 = 1; break;
          }
        }
        out[outOff + x2] = hit2;
      }
    }
    return out;
  }

  function _binaryErode(mask, w, h, radius) {
    if (radius <= 0) return mask;
    var inv = new Uint8Array(w * h);
    for (var i = 0; i < inv.length; i++) inv[i] = mask[i] ? 0 : 1;
    var dil = _binaryDilate(inv, w, h, radius, 1);
    var out = new Uint8Array(w * h);
    for (var j = 0; j < out.length; j++) out[j] = dil[j] ? 0 : 1;
    return out;
  }

  function _connectedRuns(mask, w, h, targetVal) {
    var runs = [];
    var rowRanges = new Array(h);
    for (var r = 0; r < h; r++) {
      var row = [];
      var off = r * w;
      var c = 0;
      while (c < w) {
        if ((mask[off + c] ? 1 : 0) === targetVal) {
          var c0 = c;
          while (c < w && (mask[off + c] ? 1 : 0) === targetVal) c++;
          var id = runs.length;
          runs.push([r, c0, c]);
          row.push(id);
        } else {
          c++;
        }
      }
      rowRanges[r] = row;
    }
    var nRuns = runs.length;
    if (nRuns === 0) return { runs: runs, roots: [] };

    var parent = new Int32Array(nRuns);
    for (var i = 0; i < nRuns; i++) parent[i] = i;

    function find(x) {
      while (parent[x] !== x) {
        parent[x] = parent[parent[x]];
        x = parent[x];
      }
      return x;
    }

    for (var r2 = 0; r2 < h - 1; r2++) {
      var upper = rowRanges[r2];
      var lower = rowRanges[r2 + 1];
      if (!upper.length || !lower.length) continue;
      var ui = 0, li = 0;
      while (ui < upper.length && li < lower.length) {
        var uId = upper[ui], lId = lower[li];
        var u0 = runs[uId][1], u1 = runs[uId][2];
        var l0 = runs[lId][1], l1 = runs[lId][2];
        if (u0 < l1 && l0 < u1) {
          var ru = find(uId), rl = find(lId);
          if (ru !== rl) parent[rl] = ru;
        }
        if (u1 < l1) ui++; else li++;
      }
    }

    var roots = new Int32Array(nRuns);
    for (var k = 0; k < nRuns; k++) roots[k] = find(k);
    return { runs: runs, roots: roots };
  }

  function _fillHoles(mask, w, h) {
    var conn = _connectedRuns(mask, w, h, 0);
    if (!conn.runs.length) return mask;
    var touchesBorder = new Set();
    for (var i = 0; i < conn.runs.length; i++) {
      var run = conn.runs[i];
      if (run[0] === 0 || run[0] === h - 1 || run[1] === 0 || run[2] === w) {
        touchesBorder.add(conn.roots[i]);
      }
    }
    var out = new Uint8Array(mask);
    for (var j = 0; j < conn.runs.length; j++) {
      if (!touchesBorder.has(conn.roots[j])) {
        var r = conn.runs[j];
        var off = r[0] * w;
        for (var c = r[1]; c < r[2]; c++) out[off + c] = 1;
      }
    }
    return out;
  }

  function _largestComponent(mask, w, h) {
    var conn = _connectedRuns(mask, w, h, 1);
    if (!conn.runs.length) return null;
    var areas = new Map();
    for (var i = 0; i < conn.runs.length; i++) {
      var rt = conn.roots[i];
      var len = conn.runs[i][2] - conn.runs[i][1];
      areas.set(rt, (areas.get(rt) || 0) + len);
    }
    var bestRoot = -1, bestArea = -1;
    areas.forEach(function (area, rt) {
      if (area > bestArea) { bestArea = area; bestRoot = rt; }
    });
    if (bestArea < 25) return null;
    var out = new Uint8Array(w * h);
    for (var j = 0; j < conn.runs.length; j++) {
      if (conn.roots[j] === bestRoot) {
        var r = conn.runs[j];
        var off = r[0] * w;
        for (var c = r[1]; c < r[2]; c++) out[off + c] = 1;
      }
    }
    return out;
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
    var s = Array.from(arr).sort(function (a, b) { return a - b; });
    var m = s.length >> 1;
    return (s.length & 1) ? s[m] : 0.5 * (s[m - 1] + s[m]);
  }

  function _percentile(arr, pct) {
    if (!arr.length) return 0;
    var s = Array.from(arr).sort(function (a, b) { return a - b; });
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

  function _scoreQuadCandidate(quad, arrBlur, grad, strongEdges, totalStrong, w, h, bgDiffGuard) {
    var area = 0;
    for (var i = 0; i < 4; i++) {
      var a = quad[i], b = quad[(i + 1) % 4];
      area += a[0] * b[1] - b[0] * a[1];
    }
    area = 0.5 * Math.abs(area);
    var areaRatio = area / Math.max(1, w * h);
    if (areaRatio < 0.07 || areaRatio > 0.94) return -1;

    var edgeHits =
      ((quad[0][0] + quad[3][0]) * 0.5 <= 0.032 * w ? 1 : 0) +
      ((quad[0][1] + quad[1][1]) * 0.5 <= 0.032 * h ? 1 : 0) +
      ((quad[1][0] + quad[2][0]) * 0.5 >= 0.968 * w ? 1 : 0) +
      ((quad[2][1] + quad[3][1]) * 0.5 >= 0.968 * h ? 1 : 0);
    if (edgeHits === 4 || (areaRatio >= 0.87 && edgeHits >= 3)) return -1;

    var edgeSum = 0, edgeCnt = 0, contrastSum = 0, contrastCnt = 0;
    for (var s = 0; s < 4; s++) {
      var p0 = quad[s], p1 = quad[(s + 1) % 4];
      var vx = p1[0] - p0[0], vy = p1[1] - p0[1];
      var slen = Math.hypot(vx, vy);
      if (slen < 10) return -1;
      var ux = vx / slen, uy = vy / slen;
      var nx = uy, ny = -ux;

      for (var k = 1; k < 24; k++) {
        var t = k / 24.0;
        var bx = p0[0] + vx * t, by = p0[1] + vy * t;
        var localBest = 0;
        for (var off = -1.5; off <= 1.5; off += 1.5) {
          var px = Math.round(bx + off * nx), py = Math.round(by + off * ny);
          if (px >= 0 && px < w && py >= 0 && py < h) {
            var gv = grad[py * w + px];
            if (gv > localBest) localBest = gv;
          }
        }
        edgeSum += localBest; edgeCnt++;

        var ix = Math.round(bx - 3.5 * nx), iy = Math.round(by - 3.5 * ny);
        var ox = Math.round(bx + 3.5 * nx), oy = Math.round(by + 3.5 * ny);
        if (ix >= 0 && ix < w && iy >= 0 && iy < h && ox >= 0 && ox < w && oy >= 0 && oy < h) {
          var iIdx = (iy * w + ix) * 3, oIdx = (oy * w + ox) * 3;
          var dr = arrBlur[iIdx] - arrBlur[oIdx];
          var dg = arrBlur[iIdx + 1] - arrBlur[oIdx + 1];
          var db = arrBlur[iIdx + 2] - arrBlur[oIdx + 2];
          contrastSum += Math.sqrt(dr * dr + dg * dg + db * db);
          contrastCnt++;
        }
      }
    }

    var edgeScore = edgeCnt ? edgeSum / edgeCnt : 0;
    var contrastScore = contrastCnt ? contrastSum / contrastCnt : 0;
    if (edgeScore < 6.5 && contrastScore < 14.0) return -1;

    var inside = new Uint8Array(w * h);
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var ok = 1;
        for (var e = 0; e < 4; e++) {
          var q0 = quad[e], q1 = quad[(e + 1) % 4];
          if (((q1[0] - q0[0]) * (y - q0[1]) - (q1[1] - q0[1]) * (x - q0[0])) < -1.5) {
            ok = 0; break;
          }
        }
        inside[y * w + x] = ok;
      }
    }
    var dilInside = _binaryDilate(inside, w, h, 3, 0);

    var outsideStrong = 0, outsideBgDiff = 0;
    for (var py2 = 2; py2 < h - 2; py2++) {
      for (var px2 = 2; px2 < w - 2; px2++) {
        var idx = py2 * w + px2;
        if (!dilInside[idx]) {
          if (strongEdges[idx]) outsideStrong++;
          if (bgDiffGuard && bgDiffGuard[idx]) outsideBgDiff++;
        }
      }
    }
    var outsideFrac = outsideStrong / Math.max(1, totalStrong);
    if (outsideFrac > 0.35) return -1;
    if (bgDiffGuard && (outsideBgDiff / (w * h)) > 0.04) return -1;

    var aw = Math.hypot(quad[1][0] - quad[0][0], quad[1][1] - quad[0][1]);
    var ah = Math.hypot(quad[3][0] - quad[0][0], quad[3][1] - quad[0][1]);
    var ratio = Math.max(aw, ah) / Math.max(1, Math.min(aw, ah));
    if (ratio > 3.2) return -1;

    return edgeScore + 0.35 * contrastScore - 18.0 * outsideFrac;
  }

  function detectDocumentCorners(srcCanvas) {
    var origW = srcCanvas.width, origH = srcCanvas.height;
    if (origW < 32 || origH < 32) {
      return { detected: false, corners: cloneCorners(FULL_FRAME_CORNERS), confidence: 0 };
    }

    var maxDim = 220;
    var scale = Math.min(1.0, maxDim / Math.max(origW, origH));
    var sw = Math.max(24, Math.round(origW * scale));
    var sh = Math.max(24, Math.round(origH * scale));
    var small = createCanvas(sw, sh, true);
    var sctx = small.getContext('2d', { willReadFrequently: true });
    sctx.imageSmoothingEnabled = true;
    sctx.drawImage(srcCanvas, 0, 0, sw, sh);
    var rgba = sctx.getImageData(0, 0, sw, sh).data;

    // 3x3 box blur
    var arrBlur = new Float32Array(sw * sh * 3);
    for (var y = 0; y < sh; y++) {
      for (var x = 0; x < sw; x++) {
        var sr = 0, sg = 0, sb = 0;
        for (var dy = -1; dy <= 1; dy++) {
          var yy = Math.max(0, Math.min(sh - 1, y + dy));
          for (var dx = -1; dx <= 1; dx++) {
            var xx = Math.max(0, Math.min(sw - 1, x + dx));
            var p = (yy * sw + xx) * 4;
            sr += rgba[p]; sg += rgba[p + 1]; sb += rgba[p + 2];
          }
        }
        var o = (y * sw + x) * 3;
        arrBlur[o] = sr / 9.0; arrBlur[o + 1] = sg / 9.0; arrBlur[o + 2] = sb / 9.0;
      }
    }

    // Multi-channel Sobel-like gradient magnitude
    var grad = new Float32Array(sw * sh);
    var gradVals = [];
    for (var y2 = 0; y2 < sh; y2++) {
      var yUp = Math.max(0, y2 - 1), yDn = Math.min(sh - 1, y2 + 1);
      for (var x2 = 0; x2 < sw; x2++) {
        var xLt = Math.max(0, x2 - 1), xRt = Math.min(sw - 1, x2 + 1);
        var pL = (y2 * sw + xLt) * 3, pR = (y2 * sw + xRt) * 3;
        var pU = (yUp * sw + x2) * 3, pD = (yDn * sw + x2) * 3;
        var gx0 = arrBlur[pR] - arrBlur[pL], gx1 = arrBlur[pR + 1] - arrBlur[pL + 1], gx2 = arrBlur[pR + 2] - arrBlur[pL + 2];
        var gy0 = arrBlur[pD] - arrBlur[pU], gy1 = arrBlur[pD + 1] - arrBlur[pU + 1], gy2 = arrBlur[pD + 2] - arrBlur[pU + 2];
        var g0 = gx0 * gx0 + gy0 * gy0, g1 = gx1 * gx1 + gy1 * gy1, g2 = gx2 * gx2 + gy2 * gy2;
        var g = Math.sqrt(0.65 * Math.max(g0, g1, g2) + 0.35 * ((g0 + g1 + g2) / 3.0));
        grad[y2 * sw + x2] = g;
        gradVals.push(g);
      }
    }

    // Border strip background color estimation
    var m = Math.max(2, Math.floor(Math.min(sw, sh) / 32));
    var strips = [[], [], [], []];
    for (var sy = 0; sy < sh; sy++) {
      for (var sx = 0; sx < sw; sx++) {
        var idx3 = (sy * sw + sx) * 3;
        var rgb = [arrBlur[idx3], arrBlur[idx3 + 1], arrBlur[idx3 + 2]];
        if (sy < m) strips[0].push(rgb);
        if (sy >= sh - m) strips[1].push(rgb);
        if (sx < m) strips[2].push(rgb);
        if (sx >= sw - m) strips[3].push(rgb);
      }
    }
    var edgeMeds = strips.map(function (st) {
      return [
        _median(st.map(function (v) { return v[0]; })),
        _median(st.map(function (v) { return v[1]; })),
        _median(st.map(function (v) { return v[2]; }))
      ];
    });
    var allBorder = strips[0].concat(strips[1], strips[2], strips[3]);
    var bgMed = [
      _median(allBorder.map(function (v) { return v[0]; })),
      _median(allBorder.map(function (v) { return v[1]; })),
      _median(allBorder.map(function (v) { return v[2]; }))
    ];
    var absDevs = [];
    for (var bi = 0; bi < allBorder.length; bi++) {
      absDevs.push(Math.abs(allBorder[bi][0] - bgMed[0]));
      absDevs.push(Math.abs(allBorder[bi][1] - bgMed[1]));
      absDevs.push(Math.abs(allBorder[bi][2] - bgMed[2]));
    }
    var bgMad = _median(absDevs);

    var consistentStrips = [];
    for (var sIdx = 0; sIdx < 4; sIdx++) {
      var cnt = 0;
      for (var oIdx = 0; oIdx < 4; oIdx++) {
        var dist = Math.hypot(edgeMeds[sIdx][0] - edgeMeds[oIdx][0], edgeMeds[sIdx][1] - edgeMeds[oIdx][1], edgeMeds[sIdx][2] - edgeMeds[oIdx][2]);
        if (dist < 35.0) cnt++;
      }
      if (cnt >= 3) consistentStrips.push(strips[sIdx]);
    }
    var consistentBg = bgMed;
    if (consistentStrips.length >= 3) {
      var joined = [];
      consistentStrips.forEach(function (st) { joined = joined.concat(st); });
      consistentBg = [
        _median(joined.map(function (v) { return v[0]; })),
        _median(joined.map(function (v) { return v[1]; })),
        _median(joined.map(function (v) { return v[2]; }))
      ];
    }

    var len = sw * sh;
    var diffBg = new Float32Array(len);
    var tBg = Math.max(22.0, Math.min(58.0, bgMad * 3.5 + 15.0));
    var cand1 = new Uint8Array(len);
    for (var i2 = 0; i2 < len; i2++) {
      var j3 = i2 * 3;
      var d = Math.hypot(arrBlur[j3] - consistentBg[0], arrBlur[j3 + 1] - consistentBg[1], arrBlur[j3 + 2] - consistentBg[2]);
      diffBg[i2] = d;
      cand1[i2] = d > tBg ? 1 : 0;
    }

    var candidates = [cand1];
    var bgMean = (consistentBg[0] + consistentBg[1] + consistentBg[2]) / 3.0;
    if (bgMean > 200.0 && bgMad < 20.0) {
      var cand2 = new Uint8Array(len);
      for (var k2 = 0; k2 < len; k2++) {
        var k3 = k2 * 3;
        var r = arrBlur[k3], g = arrBlur[k3 + 1], b = arrBlur[k3 + 2];
        var sat = Math.max(r, g, b) - Math.min(r, g, b);
        var dark = bgMean - ((r + g + b) / 3.0);
        cand2[k2] = (dark > 13.0 || sat > 14.0 || grad[k2] > 15.0) ? 1 : 0;
      }
      candidates.push(cand2);
    }

    var eTh = Math.max(16.0, _percentile(gradVals, 82) * 0.65);
    var rClose = Math.max(3, Math.floor(Math.min(sw, sh) / 24));
    var edgeHi = new Uint8Array(len);
    var edgeHi2 = new Uint8Array(len);
    var highTh = Math.max(24.0, eTh * 1.35);
    for (var e2 = 0; e2 < len; e2++) {
      edgeHi[e2] = grad[e2] > eTh ? 1 : 0;
      edgeHi2[e2] = grad[e2] > highTh ? 1 : 0;
    }
    var edgeOpen = _binaryErode(_binaryDilate(edgeHi, sw, sh, 1, 0), sw, sh, 1);
    var edgeClean = new Uint8Array(len);
    for (var ec = 0; ec < len; ec++) edgeClean[ec] = (edgeOpen[ec] || edgeHi2[ec]) ? 1 : 0;
    candidates.push(_binaryErode(_fillHoles(_binaryDilate(edgeClean, sw, sh, rClose, 0), sw, sh), sw, sh, Math.max(1, rClose - 1)));

    if (consistentStrips.length >= 3) {
      var combSeed = new Uint8Array(len);
      for (var cb = 0; cb < len; cb++) combSeed[cb] = (cand1[cb] || edgeClean[cb]) ? 1 : 0;
      candidates.push(_binaryErode(_fillHoles(_binaryDilate(combSeed, sw, sh, rClose, 0), sw, sh), sw, sh, Math.max(1, rClose - 1)));
    }

    var strongTh = Math.max(22.0, _percentile(gradVals, 86));
    var strongEdges = new Uint8Array(len);
    var totalStrong = 0;
    for (var y3 = 2; y3 < sh - 2; y3++) {
      for (var x3 = 2; x3 < sw - 2; x3++) {
        var p3 = y3 * sw + x3;
        if (grad[p3] > strongTh) { strongEdges[p3] = 1; totalStrong++; }
      }
    }
    var bgDiffGuard = null;
    if (consistentStrips.length >= 3) {
      bgDiffGuard = new Uint8Array(len);
      var guardTh = Math.max(tBg, 38.0);
      for (var gi = 0; gi < len; gi++) bgDiffGuard[gi] = diffBg[gi] > guardTh ? 1 : 0;
    }

    var bestScore = -1.0;
    var bestQuad = null;

    for (var ci = 0; ci < candidates.length; ci++) {
      var cleaned = _binaryErode(_fillHoles(_binaryDilate(candidates[ci], sw, sh, 2, 0), sw, sh), sw, sh, 2);
      var comp = _largestComponent(cleaned, sw, sh);
      if (!comp) continue;

      var erodedComp = _binaryErode(comp, sw, sh, 1);
      var bPts = [];
      for (var by = 0; by < sh; by++) {
        for (var bx = 0; bx < sw; bx++) {
          var bi2 = by * sw + bx;
          if (comp[bi2] && !erodedComp[bi2]) bPts.push([bx, by]);
        }
      }
      if (bPts.length < 16) continue;

      var hull = _convexHull(bPts);
      var rect = _minAreaRect(hull);
      var quad = _refinePerspectiveQuad(rect, bPts, grad, sw, sh);
      var pair = [quad, rect];
      for (var qi = 0; qi < pair.length; qi++) {
        var sc = _scoreQuadCandidate(pair[qi], arrBlur, grad, strongEdges, totalStrong, sw, sh, bgDiffGuard);
        if (sc > bestScore) { bestScore = sc; bestQuad = pair[qi]; }
      }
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
      confidence: Math.round(Math.min(1.0, bestScore / 45.0) * 1000) / 1000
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

  function applyCropAndRotate(srcCanvas, corners, rotation) {
    var rotated = rotateCanvasClockwise(srcCanvas, rotation || 0);
    var norm = normalizeCornersDict(corners);
    if (!norm || isFullFrame(norm)) return rotated;

    var w = rotated.width, h = rotated.height;
    var tl = [norm.tl[0] * w, norm.tl[1] * h];
    var tr = [norm.tr[0] * w, norm.tr[1] * h];
    var br = [norm.br[0] * w, norm.br[1] * h];
    var bl = [norm.bl[0] * w, norm.bl[1] * h];

    var isRect =
      Math.abs(tl[1] - tr[1]) <= 1.5 && Math.abs(bl[1] - br[1]) <= 1.5 &&
      Math.abs(tl[0] - bl[0]) <= 1.5 && Math.abs(tr[0] - br[0]) <= 1.5;

    if (isRect) {
      var x0 = Math.max(0, Math.min(w - 2, Math.round((tl[0] + bl[0]) * 0.5)));
      var y0 = Math.max(0, Math.min(h - 2, Math.round((tl[1] + tr[1]) * 0.5)));
      var x1 = Math.max(x0 + 2, Math.min(w, Math.round((tr[0] + br[0]) * 0.5)));
      var y1 = Math.max(y0 + 2, Math.min(h, Math.round((bl[1] + br[1]) * 0.5)));
      var cw = x1 - x0, ch = y1 - y0;
      var outRect = createCanvas(cw, ch);
      outRect.getContext('2d').drawImage(rotated, x0, y0, cw, ch, 0, 0, cw, ch);
      return outRect;
    }

    var wTop = Math.hypot(tr[0] - tl[0], tr[1] - tl[1]);
    var wBot = Math.hypot(br[0] - bl[0], br[1] - bl[1]);
    var hLeft = Math.hypot(bl[0] - tl[0], bl[1] - tl[1]);
    var hRight = Math.hypot(br[0] - tr[0], br[1] - tr[1]);
    var dstW = Math.max(50, Math.round(Math.max(wTop, wBot)));
    var dstH = Math.max(50, Math.round(Math.max(hLeft, hRight)));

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

    var srcData = rotated.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
    var outCanvas = createCanvas(dstW, dstH, true);
    var outCtx = outCanvas.getContext('2d', { willReadFrequently: true });
    var outImg = outCtx.createImageData(dstW, dstH);
    var dst = outImg.data;

    for (var y = 0; y < dstH; y++) {
      var yC1 = c[1] * y + c[2], yC4 = c[4] * y + c[5], yC7 = c[7] * y + 1.0;
      var rowOff = y * dstW * 4;
      for (var x = 0; x < dstW; x++) {
        var den = c[6] * x + yC7;
        var u = (c[0] * x + yC1) / den;
        var v = (c[3] * x + yC4) / den;
        var x0i = u < 0 ? 0 : (u >= w - 1 ? w - 2 : Math.floor(u));
        var y0i = v < 0 ? 0 : (v >= h - 1 ? h - 2 : Math.floor(v));
        var fx = Math.max(0, Math.min(1, u - x0i));
        var fy = Math.max(0, Math.min(1, v - y0i));
        var w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy);
        var w01 = (1 - fx) * fy, w11 = fx * fy;

        var p00 = (y0i * w + x0i) * 4;
        var p10 = p00 + 4;
        var p01 = p00 + w * 4;
        var p11 = p01 + 4;
        var di = rowOff + x * 4;
        dst[di]     = srcData[p00]     * w00 + srcData[p10]     * w10 + srcData[p01]     * w01 + srcData[p11]     * w11;
        dst[di + 1] = srcData[p00 + 1] * w00 + srcData[p10 + 1] * w10 + srcData[p01 + 1] * w01 + srcData[p11 + 1] * w11;
        dst[di + 2] = srcData[p00 + 2] * w00 + srcData[p10 + 2] * w10 + srcData[p01 + 2] * w01 + srcData[p11 + 2] * w11;
        dst[di + 3] = 255;
      }
    }
    outCtx.putImageData(outImg, 0, 0);
    return outCanvas;
  }

  // ---------------------------------------------------------------------------
  // Document Scanner Enhancement (Shadow Removal, White Balance, B&W Xerox, B&W Text)
  // ---------------------------------------------------------------------------
  function _estimateIlluminationBgGray(gray, w, h) {
    var rows = 6, cols = 8;
    var xs = [], ys = [], vals = [];
    for (var r = 0; r < rows; r++) {
      var y0 = Math.floor(r * h / rows), y1 = Math.floor((r + 1) * h / rows);
      for (var c = 0; c < cols; c++) {
        var x0 = Math.floor(c * w / cols), x1 = Math.floor((c + 1) * w / cols);
        var stride = ((y1 - y0) * (x1 - x0) > 6000) ? 3 : 1;
        var patch = [];
        for (var py = y0; py < y1; py += stride) {
          var rowOff = py * w;
          for (var px = x0; px < x1; px += stride) {
            patch.push(gray[rowOff + px]);
          }
        }
        if (!patch.length) continue;
        vals.push(_percentile(patch, 92));
        xs.push((x0 + x1) * 0.5 / Math.max(1, w));
        ys.push((y0 + y1) * 0.5 / Math.max(1, h));
      }
    }

    var surface = new Float32Array(w * h);
    if (vals.length < 6) {
      var fallback = Math.max(128, _median(gray));
      surface.fill(fallback);
      return surface;
    }

    var hiRef = _percentile(vals, 85);
    var kx = [], ky = [], kv = [];
    for (var i = 0; i < vals.length; i++) {
      if (vals[i] >= hiRef * 0.62) {
        kx.push(xs[i]); ky.push(ys[i]); kv.push(vals[i]);
      }
    }
    if (kx.length < 6) { kx = xs; ky = ys; kv = vals; }

    // Normal equations for 6-term quadratic surface: (D^T D + eps*I) c = D^T v
    var DTD = [[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0]];
    var DTv = [0, 0, 0, 0, 0, 0];
    for (var s = 0; s < kx.length; s++) {
      var vx = kx[s], vy = ky[s], vVal = kv[s];
      var row = [1, vx, vy, vx * vx, vx * vy, vy * vy];
      for (var a = 0; a < 6; a++) {
        DTv[a] += row[a] * vVal;
        for (var b = 0; b < 6; b++) DTD[a][b] += row[a] * row[b];
      }
    }
    for (var d = 0; d < 6; d++) DTD[d][d] += 1e-6;
    var coeffs = solveLinearSystem(DTD, DTv);
    if (!coeffs) {
      surface.fill(Math.max(128, _median(vals)));
      return surface;
    }

    var invW = 1.0 / Math.max(1, w - 1), invH = 1.0 / Math.max(1, h - 1);
    for (var py2 = 0; py2 < h; py2++) {
      var gy = py2 * invH;
      var yPart = coeffs[0] + coeffs[2] * gy + coeffs[5] * gy * gy;
      var xLin = coeffs[1] + coeffs[4] * gy;
      var rowOut = py2 * w;
      for (var px2 = 0; px2 < w; px2++) {
        var gx = px2 * invW;
        var z = yPart + xLin * gx + coeffs[3] * gx * gx;
        surface[rowOut + px2] = z < 50 ? 50 : (z > 255 ? 255 : z);
      }
    }
    return surface;
  }

  function _unsharpChannel(ch, w, h, amount) {
    var out = new Uint8ClampedArray(w * h);
    for (var y = 0; y < h; y++) {
      var y0 = Math.max(0, y - 1), y2 = Math.min(h - 1, y + 1);
      var off = y * w, off0 = y0 * w, off2 = y2 * w;
      for (var x = 0; x < w; x++) {
        var x0 = Math.max(0, x - 1), x2 = Math.min(w - 1, x + 1);
        var blur = (
          ch[off0 + x0] + 2 * ch[off0 + x] + ch[off0 + x2] +
          2 * ch[off + x0] + 4 * ch[off + x] + 2 * ch[off + x2] +
          ch[off2 + x0] + 2 * ch[off2 + x] + ch[off2 + x2]
        ) / 16.0;
        var val = ch[off + x] + amount * (ch[off + x] - blur);
        out[off + x] = val < 0 ? 0 : (val > 255 ? 255 : val);
      }
    }
    return out;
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

    // Compute luminance channel
    var gray = new Float32Array(len);
    for (var i = 0; i < len; i++) {
      var p = i * 4;
      gray[i] = 0.299 * src[p] + 0.587 * src[p + 1] + 0.114 * src[p + 2];
    }
    var bg = _estimateIlluminationBgGray(gray, w, h);

    if (normMode === 'bw_text') {
      var normU8 = new Uint8Array(len);
      for (var i2 = 0; i2 < len; i2++) {
        var v = gray[i2] * (250.0 / bg[i2]);
        normU8[i2] = v < 0 ? 0 : (v > 255 ? 255 : Math.round(v));
      }
      var safeOtsu = Math.min(_otsuThreshold(normU8), 165);

      // O(W*H) integral image for fast local adaptive threshold
      var stride = w + 1;
      var integral = new Float64Array((w + 1) * (h + 1));
      for (var y = 0; y < h; y++) {
        var rowSum = 0;
        var nOff = y * w, iOff = (y + 1) * stride, prevOff = y * stride;
        for (var x = 0; x < w; x++) {
          rowSum += normU8[nOff + x];
          integral[iOff + x + 1] = integral[prevOff + x + 1] + rowSum;
        }
      }
      var radius = Math.max(7, Math.min(25, Math.floor(Math.min(w, h) / 32)));
      for (var y2 = 0; y2 < h; y2++) {
        var yA = Math.max(0, y2 - radius), yB = Math.min(h - 1, y2 + radius);
        for (var x2 = 0; x2 < w; x2++) {
          var xA = Math.max(0, x2 - radius), xB = Math.min(w - 1, x2 + radius);
          var area = (yB - yA + 1) * (xB - xA + 1);
          var sumBox = integral[(yB + 1) * stride + (xB + 1)] - integral[yA * stride + (xB + 1)] -
                       integral[(yB + 1) * stride + xA] + integral[yA * stride + xA];
          var meanVal = sumBox / area;
          var idx = y2 * w + x2;
          var gv = normU8[idx];
          var bin = (gv > meanVal - 11 && gv > safeOtsu) ? 255 : 0;
          var p4 = idx * 4;
          src[p4] = bin; src[p4 + 1] = bin; src[p4 + 2] = bin; src[p4 + 3] = 255;
        }
      }
      outCtx.putImageData(imgData, 0, 0);
      return outCanvas;
    }

    if (normMode === 'bw_xerox') {
      var normF = new Float32Array(len);
      var samples = [];
      for (var i3 = 0; i3 < len; i3++) {
        var nv = Math.max(0, Math.min(255, gray[i3] * (250.0 / bg[i3])));
        normF[i3] = nv;
        if ((i3 & 3) === 0) samples.push(nv);
      }
      var pLo = Math.min(50.0, _percentile(samples, 2.0));
      var pHi = Math.max(210.0, _percentile(samples, 82.0));
      var span = Math.max(25.0, pHi - pLo * 0.75);
      var stretched = new Uint8ClampedArray(len);
      for (var i4 = 0; i4 < len; i4++) {
        var sv = (normF[i4] - pLo * 0.75) * (255.0 / span);
        stretched[i4] = sv < 0 ? 0 : (sv > 255 ? 255 : sv);
      }
      var sharpG = _unsharpChannel(stretched, w, h, 0.55);
      for (var i5 = 0; i5 < len; i5++) {
        var p5 = i5 * 4, sg = sharpG[i5];
        src[p5] = sg; src[p5 + 1] = sg; src[p5 + 2] = sg; src[p5 + 3] = 255;
      }
      outCtx.putImageData(imgData, 0, 0);
      return outCanvas;
    }

    // Default: "magic_color" (CamScanner-style shadow-free, neutral paper, crisp color)
    var lFlat = new Float32Array(len);
    var lSample = [];
    var oppRG = new Float32Array(len);
    var oppYB = new Float32Array(len);
    for (var m = 0; m < len; m++) {
      var pm = m * 4;
      var lOrig = gray[m];
      var lDiv = Math.max(0, Math.min(255, lOrig * (244.0 / bg[m])));
      var lf = 0.80 * lDiv + 0.20 * lOrig;
      lFlat[m] = lf;
      if ((m & 3) === 0) lSample.push(lf);
      oppRG[m] = src[pm] - src[pm + 1];
      oppYB[m] = 0.5 * (src[pm] + src[pm + 1]) - src[pm + 2];
    }

    // Paper white-balance estimate from bright low-chroma pixels
    var p65 = _percentile(lSample, 65.0);
    var paperRG = [], paperYB = [];
    for (var pw = 0; pw < len; pw += 4) {
      var chroma = Math.hypot(oppRG[pw], oppYB[pw]);
      if (lFlat[pw] > p65 && chroma < 38.0) {
        paperRG.push(oppRG[pw]);
        paperYB.push(oppYB[pw]);
      }
    }
    var rgShift = 0, ybShift = 0;
    if (paperRG.length >= Math.max(16, (len / 4) * 0.05)) {
      rgShift = Math.max(-28, Math.min(28, _median(paperRG) * 0.75));
      ybShift = Math.max(-28, Math.min(28, _median(paperYB) * 0.75));
    }

    var mcLo = Math.min(40.0, _percentile(lSample, 1.5));
    var mcHi = Math.max(222.0, _percentile(lSample, 94.5));
    var mcSpan = Math.max(30.0, mcHi - mcLo * 0.70);

    var rCh = new Uint8ClampedArray(len);
    var gCh = new Uint8ClampedArray(len);
    var bCh = new Uint8ClampedArray(len);
    for (var idx2 = 0; idx2 < len; idx2++) {
      var lTarget = Math.max(0, Math.min(255, (lFlat[idx2] - mcLo * 0.70) * (255.0 / mcSpan)));
      var rg = (oppRG[idx2] - rgShift) * 1.12;
      var yb = (oppYB[idx2] - ybShift) * 1.12;
      // Reconstruct RGB matching luminance 0.299R + 0.587G + 0.114B = lTarget with opponent offsets
      var gVal = lTarget - 0.356 * rg + 0.114 * yb;
      var rVal = gVal + rg;
      var bVal = 0.5 * (rVal + gVal) - yb;
      rCh[idx2] = rVal < 0 ? 0 : (rVal > 255 ? 255 : rVal);
      gCh[idx2] = gVal < 0 ? 0 : (gVal > 255 ? 255 : gVal);
      bCh[idx2] = bVal < 0 ? 0 : (bVal > 255 ? 255 : bVal);
    }

    var rSharp = _unsharpChannel(rCh, w, h, 0.45);
    var gSharp = _unsharpChannel(gCh, w, h, 0.45);
    var bSharp = _unsharpChannel(bCh, w, h, 0.45);
    for (var f = 0; f < len; f++) {
      var pf = f * 4;
      src[pf] = rSharp[f]; src[pf + 1] = gSharp[f]; src[pf + 2] = bSharp[f]; src[pf + 3] = 255;
    }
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
    var front = prepareCardSide(frontEnh, fw, fh, preserveAspect, true);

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
    var back = prepareCardSide(backEnh, bw, bh, preserveAspect, true);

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

    for (var attempt = 0; attempt < 16; attempt++) {
      var loQ = (hasExplicitDims && attempt === 0) ? 20 : (Math.max(cur.width, cur.height) > 480 ? 52 : 16);
      var hiQ = 96;
      var bestUnder = null;

      for (var iter = 0; iter < 8; iter++) {
        var midQ = (loQ + hiQ) >> 1;
        var bytes = await canvasToJpegBytes(cur, midQ / 100.0);
        lastBytes = bytes;
        if (bytes.length >= minBytes && bytes.length <= maxBytes) {
          return { bytes: bytes, width: cur.width, height: cur.height };
        }
        if (bytes.length > maxBytes) {
          hiQ = midQ - 1;
        } else {
          loQ = midQ + 1;
          bestUnder = bytes;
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
              return { bytes: bestUnder, width: cur.width, height: cur.height };
            }
          }
        }
        return { bytes: bestUnder, width: cur.width, height: cur.height };
      }

      var nw = Math.round(cur.width * 0.78);
      var nh = Math.round(cur.height * 0.78);
      if (nw < 64 || nh < 64) break;
      cur = stepResizeCanvas(cur, nw, nh);
    }

    var safety = [40, 28, 18, 12];
    for (var s = 0; s < safety.length; s++) {
      var fb = await canvasToJpegBytes(cur, safety[s] / 100.0);
      lastBytes = fb;
      if (fb.length <= maxBytes) return { bytes: fb, width: cur.width, height: cur.height };
    }
    return { bytes: lastBytes, width: cur.width, height: cur.height };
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

    async function renderPdfAtQ(pages, qFloat) {
      var encoded = [];
      for (var i = 0; i < pages.length; i++) {
        var jb = await canvasToJpegBytes(pages[i], qFloat);
        encoded.push({ jpegBytes: jb, imgW: pages[i].width, imgH: pages[i].height, dpi: 150.0 });
      }
      return buildPdfFromJpegPages(encoded, { pageMode: 'fit', dpi: 150.0 });
    }

    var lastPdf = null;
    for (var attempt = 0; attempt < 14; attempt++) {
      var maxSide = 0;
      for (var p = 0; p < curPages.length; p++) {
        maxSide = Math.max(maxSide, curPages[p].width, curPages[p].height);
      }
      var lo = (hasExplicitDims && attempt === 0) ? 22 : (maxSide > 480 ? 52 : 16);
      var hi = 92;
      var bestUnder = null;

      for (var iter = 0; iter < 7; iter++) {
        var mid = (lo + hi) >> 1;
        var pdfBytes = await renderPdfAtQ(curPages, mid / 100.0);
        lastPdf = pdfBytes;
        if (pdfBytes.length >= minBytes && pdfBytes.length <= maxBytes) {
          return { bytes: pdfBytes, pageCount: curPages.length, width: curPages[0].width, height: curPages[0].height };
        }
        if (pdfBytes.length > maxBytes) {
          hi = mid - 1;
        } else {
          lo = mid + 1;
          bestUnder = pdfBytes;
        }
      }

      if (bestUnder && bestUnder.length <= maxBytes) {
        return { bytes: bestUnder, pageCount: curPages.length, width: curPages[0].width, height: curPages[0].height };
      }

      var minAllowed = curPages.length > 1 ? 120 : 64;
      var nw = Math.round(curPages[0].width * 0.78);
      var nh = Math.round(curPages[0].height * 0.78);
      if (nw < minAllowed || nh < minAllowed) break;
      curPages = curPages.map(function (pg) {
        return stepResizeCanvas(pg, Math.max(80, Math.round(pg.width * 0.78)), Math.max(80, Math.round(pg.height * 0.78)));
      });
    }

    var safety = [40, 26, 16, 10];
    for (var s = 0; s < safety.length; s++) {
      var fb = await renderPdfAtQ(curPages, safety[s] / 100.0);
      lastPdf = fb;
      if (fb.length <= maxBytes) {
        return { bytes: fb, pageCount: curPages.length, width: curPages[0].width, height: curPages[0].height };
      }
    }
    return { bytes: lastPdf, pageCount: curPages.length, width: curPages[0].width, height: curPages[0].height };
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
    createCanvas: createCanvas,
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
    detectDocumentCorners: detectDocumentCorners,
    applyCropAndRotate: applyCropAndRotate,
    enhanceDocument: enhanceDocument,
    composeIdCardSheet: composeIdCardSheet,
    compressImageToKb: compressImageToKb,
    compressToPdfKb: compressToPdfKb
  };
})(window);
