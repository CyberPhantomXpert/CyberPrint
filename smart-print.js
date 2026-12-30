'use strict';
function smartPaperGeometry(w,h,x,y,dw,dh,ox,oy,m){
  const box={x:x+ox,y:y+oy,w:dw,h:dh};
  const valid=[w,h,x,y,dw,dh,ox,oy].every(Number.isFinite)&&w>0&&h>0&&dw>0&&dh>0;
  return {box,inside:valid&&!!m&&box.x>=m.left-0.001&&box.y>=m.top-0.001&&box.x+dw<=w-m.right+0.001&&box.y+dh<=h-m.bottom+0.001};
}
function smartPaperCropToMargins(box,clip,imgW,imgH){
  if(!box||!clip||!(box.w>0&&box.h>0))return null;
  const ix0=Math.max(box.x,clip.left),iy0=Math.max(box.y,clip.top);
  const ix1=Math.min(box.x+box.w,clip.right),iy1=Math.min(box.y+box.h,clip.bottom);
  const iw=ix1-ix0,ih=iy1-iy0;
  if(!(iw>0.01&&ih>0.01))return null;
  const cropped=ix0>box.x+0.001||iy0>box.y+0.001||ix1<box.x+box.w-0.001||iy1<box.y+box.h-0.001;
  const sx=imgW>0?Math.max(0,((ix0-box.x)/box.w)*imgW):0;
  const sy=imgH>0?Math.max(0,((iy0-box.y)/box.h)*imgH):0;
  const sw=imgW>0?Math.max(1,Math.min(imgW-sx,(iw/box.w)*imgW)):0;
  const sh=imgH>0?Math.max(1,Math.min(imgH-sy,(ih/box.h)*imgH)):0;
  return {box:{x:ix0,y:iy0,w:iw,h:ih},src:{sx,sy,sw,sh},cropped};
}
function smartPaperRectOverlap(a,b,gap=0){
  const g=Math.max(0,gap-0.1);
  return a.x<b.x+b.w+g && a.x+a.w+g>b.x && a.y<b.y+b.h+g && a.y+a.h+g>b.y;
}
function smartPaperFindFreeSlot(item,existing,sheetW,sheetH,margins,gapMm=3){
  const L=margins?margins.left:0,T=margins?margins.top:0;
  const R=sheetW-(margins?margins.right:0),B=sheetH-(margins?margins.bottom:0);
  const g=Math.max(0,Math.min(20,Number(gapMm)||0));
  const fitsAt=(x,y,iw,ih)=>{
    if(x<L-0.05||y<T-0.05||x+iw>R+0.05||y+ih>B+0.05)return false;
    const cand={x,y,w:iw,h:ih};
    for(const e of existing){if(smartPaperRectOverlap(cand,e,g))return false;}
    return true;
  };
  const scan=(iw,ih,rot)=>{
    if(iw>R-L+0.05||ih>B-T+0.05)return null;
    if(item){
      if(fitsAt(item.x+item.w+g,item.y,iw,ih))return {x:item.x+item.w+g,y:item.y,w:iw,h:ih,rot};
      if(fitsAt(L,item.y+item.h+g,iw,ih))return {x:L,y:item.y+item.h+g,w:iw,h:ih,rot};
    }
    const xs=[L],ys=[T];
    for(const e of existing){
      const rx=Math.round((e.x+e.w+g)*10)/10,by=Math.round((e.y+e.h+g)*10)/10;
      if(rx+iw<=R+0.05&&!xs.includes(rx))xs.push(rx);
      if(by+ih<=B+0.05&&!ys.includes(by))ys.push(by);
      if(e.x>=L-0.05&&!xs.includes(e.x))xs.push(e.x);
      if(e.y>=T-0.05&&!ys.includes(e.y))ys.push(e.y);
    }
    xs.sort((a,b)=>a-b);ys.sort((a,b)=>a-b);
    for(const cy of ys){for(const cx of xs){if(fitsAt(cx,cy,iw,ih))return {x:cx,y:cy,w:iw,h:ih,rot};}}
    return null;
  };
  const baseW=item?item.w:Math.min(R-L,100),baseH=item?item.h:Math.min(B-T,100),baseRot=item?(item.rot||0):0;
  const direct=scan(baseW,baseH,baseRot);
  if(direct)return {...direct,rotated:false,stacked:false};
  if(Math.abs(baseW-baseH)>0.5){
    const rotSlot=scan(baseH,baseW,(baseRot+1)%4);
    if(rotSlot)return {...rotSlot,rotated:true,stacked:false};
  }
  const fx=Math.max(0,Math.min(Math.max(0,sheetW-baseW),(item?item.x:L)+6));
  const fy=Math.max(0,Math.min(Math.max(0,sheetH-baseH),(item?item.y:T)+6));
  return {x:fx,y:fy,w:baseW,h:baseH,rot:baseRot,rotated:false,stacked:true};
}
function smartPaperSnapMove(x,y,w,h,others,sheetW,sheetH,margins,tolMm=2.5,gapMm=3){
  const L=margins?margins.left:0,T=margins?margins.top:0;
  const R=sheetW-(margins?margins.right:0),B=sheetH-(margins?margins.bottom:0);
  const g=Math.max(0,Number(gapMm)||0);
  const xTargets=[L,R,sheetW/2,(L+R)/2];
  const yTargets=[T,B,sheetH/2,(T+B)/2];
  for(const o of others){
    xTargets.push(o.x,o.x+o.w/2,o.x+o.w,o.x-g,o.x+o.w+g);
    yTargets.push(o.y,o.y+o.h/2,o.y+o.h,o.y-g,o.y+o.h+g);
  }
  let bestDx=tolMm+0.001,snapX=x,guideX=null;
  for(const off of [0,w/2,w]){
    const cur=x+off;
    for(const t of xTargets){
      const d=Math.abs(t-cur);
      if(d<bestDx){bestDx=d;snapX=t-off;guideX=t;}
    }
  }
  let bestDy=tolMm+0.001,snapY=y,guideY=null;
  for(const off of [0,h/2,h]){
    const cur=y+off;
    for(const t of yTargets){
      const d=Math.abs(t-cur);
      if(d<bestDy){bestDy=d;snapY=t-off;guideY=t;}
    }
  }
  const guides=[];
  if(guideX!==null)guides.push({axis:"x",pos:guideX});
  if(guideY!==null)guides.push({axis:"y",pos:guideY});
  return {x:Math.round(snapX*10)/10,y:Math.round(snapY*10)/10,guides};
}
function smartPaperAutoArrange(items,sheetW,sheetH,margins,gapMm=3){
  if(!items||!items.length)return [];
  const L=margins?margins.left:0,T=margins?margins.top:0;
  const R=sheetW-(margins?margins.right:0),B=sheetH-(margins?margins.bottom:0);
  const aw=Math.max(1,R-L),ah=Math.max(1,B-T),g=Math.max(0,Math.min(20,Number(gapMm)||0));
  const pack=(list)=>{
    let cx=0,cy=0,rowH=0,maxX=0;
    const out=[];
    for(const it of list){
      let iw=it.w,ih=it.h,rot=it.rot||0;
      if(cx>0&&cx+iw>aw+0.05){cx=0;cy+=rowH+g;rowH=0;}
      out.push({id:it.id,x:cx,y:cy,w:iw,h:ih,rot});
      cx+=iw+g;if(ih>rowH)rowH=ih;if(cx-g>maxX)maxX=cx-g;
    }
    const totalH=cy+rowH;
    return {out,totalW:maxX,totalH,fits:maxX<=aw+0.05&&totalH<=ah+0.05};
  };
  // Uniform-size items: try both unrotated and 90°-rotated to maximize fit (e.g. 2× 4×6 in on A4)
  const w0=items[0].w,h0=items[0].h;
  const uniform=items.every(it=>Math.abs(it.w-w0)<0.8&&Math.abs(it.h-h0)<0.8);
  let chosen=null;
  if(uniform&&Math.abs(w0-h0)>0.5){
    const pNorm=pack(items.map(it=>({id:it.id,w:it.w,h:it.h,rot:it.rot||0})));
    const pRot=pack(items.map(it=>({id:it.id,w:it.h,h:it.w,rot:((it.rot||0)+1)%4})));
    if(pNorm.fits&&!pRot.fits)chosen=pNorm;
    else if(pRot.fits&&!pNorm.fits)chosen=pRot;
    else{
      const areaN=pNorm.totalW*pNorm.totalH,areaR=pRot.totalW*pRot.totalH;
      chosen=areaR<areaN?pRot:pNorm;
    }
  }else{
    const sorted=[...items].sort((a,b)=>(b.h-a.h)||(b.w-a.w));
    const pSort=pack(sorted.map(it=>{
      if(it.w>aw+0.05&&it.h<=aw+0.05)return {id:it.id,w:it.h,h:it.w,rot:((it.rot||0)+1)%4};
      return {id:it.id,w:it.w,h:it.h,rot:it.rot||0};
    }));
    chosen=pSort;
  }
  const scale=(!chosen.fits&&chosen.totalW>0&&chosen.totalH>0)?Math.min(1,aw/chosen.totalW,ah/chosen.totalH):1;
  const finalW=chosen.totalW*scale,finalH=chosen.totalH*scale;
  const ox=L+(aw-finalW)*0.5,oy=T+(ah-finalH)*0.5;
  return chosen.out.map(o=>({
    id:o.id,
    x:Math.round((ox+o.x*scale)*10)/10,
    y:Math.round((oy+o.y*scale)*10)/10,
    w:Math.round((o.w*scale)*10)/10,
    h:Math.round((o.h*scale)*10)/10,
    rot:o.rot
  }));
}
function installSmartPaper(getSession){
  const $=id=>document.getElementById("spp-"+id);
  const modal=document.createElement("dialog");
  modal.className="spp-dialog";
  modal.setAttribute("aria-label","Smart Paper Print");
  modal.innerHTML=`<style>
  dialog.spp-dialog{
    position:fixed;inset:0;margin:auto;padding:0;overflow:hidden;
    width:min(97vw,1200px);height:min(93vh,800px);max-width:none;max-height:none;
    border:1px solid var(--desk-border,#d7dde6);border-radius:14px;
    background:var(--desk-bg,#f4f6f9);color:var(--desk-text,#141b26);
    font-family:system-ui,"Segoe UI",sans-serif;font-size:13px;
  }
  dialog.spp-dialog::backdrop{background:rgba(15,23,42,.5)}
  dialog.spp-dialog[open]{display:flex;flex-direction:column}
  .spp-dialog *{box-sizing:border-box}
  .spp-dialog [hidden]{display:none!important}
  .spp-num{font-variant-numeric:tabular-nums}
  .spp-head{
    display:flex;align-items:center;justify-content:space-between;gap:10px;
    padding:9px 14px;background:var(--desk-panel,#fff);border-bottom:1px solid var(--desk-border,#d7dde6);flex:none
  }
  .spp-title{margin:0;font-size:15px;font-weight:700}
  .spp-head-actions{display:flex;align-items:center;gap:8px}
  .spp-btn,.spp-upload{
    height:34px;padding:0 12px;border-radius:8px;border:1px solid var(--desk-border,#d7dde6);
    background:var(--desk-panel,#fff);color:var(--desk-text,#141b26);font-size:12.5px;font-weight:600;
    cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px;white-space:nowrap
  }
  .spp-btn:hover,.spp-upload:hover{background:var(--desk-sub,#eef1f5)}
  .spp-btn:disabled{opacity:.4;cursor:not-allowed}
  .spp-btn-sm{height:30px;padding:0 9px;font-size:12px}
  .spp-btn-danger{color:var(--desk-danger,#be123c)}
  .spp-btn-primary{
    width:100%;height:42px;padding:0 16px;border-radius:9px;border:0;
    background:var(--desk-action,#1d4ed8);color:var(--desk-action-text,#fff);
    font-size:14px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;justify-content:center
  }
  .spp-btn-primary:hover{opacity:.93}
  .spp-btn-primary:disabled{opacity:.4;cursor:not-allowed}
  .spp-upload{position:relative;overflow:hidden;background:var(--desk-sub,#eef1f5)}
  .spp-upload input{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}
  .spp-body{flex:1;min-height:0;display:flex;overflow:hidden}
  .spp-left{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;background:var(--desk-bg,#f4f6f9);position:relative}
  .spp-subbar{
    display:flex;align-items:center;justify-content:space-between;gap:8px;
    padding:6px 12px;background:var(--desk-panel,#fff);border-bottom:1px solid var(--desk-border,#d7dde6);flex:none;font-size:12px
  }
  .spp-stage{
    flex:1;min-height:0;position:relative;display:flex;align-items:center;justify-content:center;
    padding:14px;overflow:hidden
  }
  .spp-stage[data-drop="1"]{outline:2px dashed var(--desk-accent,#1d4ed8);outline-offset:-8px}
  .spp-canvas{
    display:block;max-width:100%;max-height:100%;width:auto;height:auto;border-radius:4px;
    background:#fff;touch-action:none;outline:none;border:1px solid var(--desk-border,#d7dde6)
  }
  .spp-float{
    position:absolute;z-index:15;display:flex;align-items:center;gap:4px;padding:4px 5px;
    border-radius:9px;border:1px solid var(--desk-border,#d7dde6);background:var(--desk-panel,#fff);
    box-shadow:0 4px 14px rgba(15,23,42,.18);white-space:nowrap;font-size:12px
  }
  .spp-fb{
    height:26px;padding:0 7px;border-radius:6px;border:1px solid var(--desk-border,#d7dde6);
    background:var(--desk-sub,#eef1f5);color:var(--desk-text,#141b26);font-size:11.5px;font-weight:700;cursor:pointer
  }
  .spp-fb:hover{border-color:var(--desk-accent,#1d4ed8);color:var(--desk-accent,#1d4ed8)}
  .spp-fb-dup{background:var(--desk-action,#1d4ed8);color:var(--desk-action-text,#fff);border-color:transparent}
  .spp-fb-dup:hover{opacity:.9;color:var(--desk-action-text,#fff)}
  .spp-fb-del{color:var(--desk-danger,#be123c)}
  .spp-fb-sz{padding:0 5px;color:var(--desk-muted,#546072);font-weight:600;font-size:11.5px}
  .spp-empty-hint{
    position:absolute;pointer-events:none;text-align:center;color:var(--desk-muted,#546072);
    display:flex;flex-direction:column;align-items:center;gap:4px;padding:16px
  }
  .spp-empty-hint strong{font-size:14px;color:var(--desk-text,#141b26)}
  .spp-drop-banner{
    position:absolute;inset:12px;z-index:25;pointer-events:none;border-radius:12px;
    border:2px dashed var(--desk-accent,#1d4ed8);background:var(--desk-panel,#fff);opacity:.95;
    display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:700;color:var(--desk-accent,#1d4ed8)
  }
  .spp-status-bar{
    display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;
    padding:7px 12px;background:var(--desk-panel,#fff);border-top:1px solid var(--desk-border,#d7dde6);font-size:12px;flex:none
  }
  .spp-status-left{display:flex;align-items:center;gap:8px;min-width:0;flex:1}
  .spp-dot{width:9px;height:9px;border-radius:999px;background:var(--desk-muted,#546072);flex:none}
  .spp-dot[data-tone="ok"]{background:var(--desk-success,#15803d)}
  .spp-dot[data-tone="warn"]{background:var(--desk-warn,#b45309)}
  .spp-dot[data-tone="err"]{background:var(--desk-danger,#be123c)}
  .spp-hint{font-size:11.5px;color:var(--desk-muted,#546072);white-space:nowrap}
  .spp-suggest{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:6px 12px;background:var(--desk-warn-bg,#fef3c7);border-top:1px solid var(--desk-border,#d7dde6);font-size:12px;flex:none}
  .spp-side{
    width:276px;flex:none;display:flex;flex-direction:column;min-height:0;
    background:var(--desk-panel,#fff);border-left:1px solid var(--desk-border,#d7dde6)
  }
  .spp-side-body{flex:1;min-height:0;overflow-y:auto;padding:12px 13px;display:flex;flex-direction:column;gap:12px}
  .spp-sec{display:flex;flex-direction:column;gap:7px}
  .spp-sec+.spp-sec{padding-top:11px;border-top:1px solid var(--desk-border,#d7dde6)}
  .spp-sec-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;font-weight:700}
  .spp-row-2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
  .spp-row-3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px}
  .spp-field{display:flex;flex-direction:column;gap:3px;font-size:12px;color:var(--desk-muted,#546072);font-weight:500;min-width:0}
  .spp-field input,.spp-field select,.spp-select{
    width:100%;height:33px;padding:0 8px;border-radius:8px;border:1px solid var(--desk-border,#d7dde6)!important;
    background:var(--desk-bg,#f4f6f9)!important;color:var(--desk-text,#141b26)!important;font-size:12.5px;font-weight:600
  }
  .spp-chip{
    height:31px;padding:0 6px;border-radius:7px;border:1px solid var(--desk-border,#d7dde6);
    background:var(--desk-bg,#f4f6f9);color:var(--desk-text,#141b26);font-size:12px;font-weight:600;cursor:pointer
  }
  .spp-chip:hover{background:var(--desk-sub,#eef1f5)}
  .spp-chip[aria-pressed="true"]{border-color:var(--desk-accent,#1d4ed8);color:var(--desk-accent,#1d4ed8);background:var(--desk-sub,#eef1f5)}
  .spp-check{
    height:32px;padding:0 9px;border-radius:8px;border:1px solid var(--desk-border,#d7dde6);
    background:var(--desk-bg,#f4f6f9);display:flex;align-items:center;gap:6px;
    font-size:12px;font-weight:600;cursor:pointer;user-select:none
  }
  .spp-side-foot{padding:11px 13px;border-top:1px solid var(--desk-border,#d7dde6);display:flex;flex-direction:column;gap:7px;flex:none}
  .spp-details{padding-top:10px;border-top:1px solid var(--desk-border,#d7dde6)}
  .spp-details summary{cursor:pointer;font-size:12px;font-weight:700;color:var(--desk-muted,#546072);user-select:none}
  .spp-details summary:hover{color:var(--desk-text,#141b26)}
  .spp-more-body{display:flex;flex-direction:column;gap:9px;padding-top:9px}
  .spp-note{margin:0;font-size:11.5px;color:var(--desk-muted,#546072);line-height:1.3}
  .spp-link{border:0;background:transparent;color:var(--desk-accent,#1d4ed8);font-size:11.5px;font-weight:600;cursor:pointer;padding:0}
  @media(max-width:860px){
    dialog.spp-dialog{width:98vw;height:96vh}
    .spp-body{flex-direction:column;overflow-y:auto}
    .spp-stage{min-height:330px}
    .spp-side{width:100%;border-left:0;border-top:1px solid var(--desk-border,#d7dde6)}
    .spp-side-body{overflow:visible}
    .spp-hint{display:none}
  }
  </style>

  <div class="spp-head">
    <h2 class="spp-title">Smart Paper Print</h2>
    <div class="spp-head-actions">
      <button id="spp-clear" type="button" class="spp-btn spp-btn-sm spp-btn-danger" hidden>Clear sheet</button>
      <label class="spp-upload">
        <span>+ Add File</span>
        <input id="spp-file" type="file" multiple accept="image/png,image/jpeg,image/bmp,application/pdf,.pdf" />
      </label>
      <button id="spp-close" type="button" class="spp-btn">Close</button>
    </div>
  </div>

  <div class="spp-body">
    <section class="spp-left">
      <div id="spp-subbar" class="spp-subbar" hidden>
        <span id="spp-subbar-label" style="font-weight:700"></span>
        <button id="spp-back-canvas" type="button" class="spp-btn spp-btn-sm">Back to canvas</button>
      </div>

      <div id="spp-stage" class="spp-stage">
        <canvas id="spp-preview" class="spp-canvas" tabindex="0" aria-label="Paper canvas" width="560" height="792"></canvas>
        <canvas id="spp-a4" class="spp-canvas" width="420" height="594" hidden></canvas>
        <canvas id="spp-output" class="spp-canvas" tabindex="0" aria-label="A4 position" width="420" height="594" hidden></canvas>

        <div id="spp-empty" class="spp-empty-hint">
          <strong>Drop image or PDF here</strong>
          <span class="spp-note">or click + Add File above · press Ctrl+D to duplicate</span>
        </div>

        <div id="spp-float" class="spp-float" hidden>
          <button id="spp-f-dup" type="button" class="spp-fb spp-fb-dup" title="Duplicate (Ctrl+D)">+1</button>
          <button id="spp-f-rot" type="button" class="spp-fb" title="Rotate 90° (R)">↻</button>
          <button id="spp-f-4x6" type="button" class="spp-fb" title="4×6 in">4×6</button>
          <button id="spp-f-id" type="button" class="spp-fb" title="ID Card 85.6×54 mm">ID</button>
          <button id="spp-f-pass" type="button" class="spp-fb" title="Passport 35×45 mm">Pass</button>
          <span id="spp-f-size" class="spp-fb-sz spp-num"></span>
          <button id="spp-f-del" type="button" class="spp-fb spp-fb-del" title="Delete (Del)">×</button>
        </div>

        <div id="spp-drop-banner" class="spp-drop-banner" hidden>Drop image or PDF onto the sheet</div>
      </div>

      <div class="spp-status-bar">
        <div class="spp-status-left">
          <span id="spp-status-dot" class="spp-dot"></span>
          <span id="spp-status" role="status">Add a photo or PDF to begin.</span>
        </div>
        <span class="spp-hint">Drag to arrange · Alt+Drag / Ctrl+D copy · Del remove</span>
      </div>
      <div id="spp-suggestions" class="spp-suggest" hidden></div>
    </section>

    <aside class="spp-side">
      <div class="spp-side-body">
        <div id="spp-pdf-bar" class="spp-sec" hidden>
          <div class="spp-sec-head"><span id="spp-pdf-name" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">PDF</span></div>
          <div class="spp-row-2">
            <label class="spp-field"><span>Page</span><input id="spp-page" type="number" min="1" value="1" class="spp-num" /></label>
            <button id="spp-add-page" type="button" class="spp-btn spp-btn-sm" style="align-self:end;height:33px">Add page</button>
          </div>
        </div>

        <div class="spp-sec">
          <div class="spp-sec-head">
            <span>Paper</span>
            <select id="spp-unit" aria-label="Unit" style="height:26px;padding:0 6px;border-radius:6px;border:1px solid var(--desk-border,#d7dde6);background:var(--desk-bg,#f4f6f9);color:var(--desk-text,#141b26);font-size:12px;font-weight:600">
              <option value="mm" selected>mm</option>
              <option value="in">in</option>
            </select>
          </div>
          <div class="spp-row-3">
            <button id="spp-preset-a4" type="button" class="spp-chip">A4</button>
            <button id="spp-preset-4x6" type="button" class="spp-chip">4×6 in</button>
            <button id="spp-preset-5x7" type="button" class="spp-chip">5×7 in</button>
          </div>
          <div class="spp-row-2">
            <label class="spp-field"><span id="spp-w-lbl">Paper width (mm)</span><input id="spp-w" type="number" min="1" max="210" step=".1" value="210" class="spp-num" /></label>
            <label class="spp-field"><span id="spp-h-lbl">Paper height (mm)</span><input id="spp-h" type="number" min="1" max="297" step=".1" value="297" class="spp-num" /></label>
          </div>
        </div>

        <div class="spp-sec">
          <div class="spp-sec-head"><span>Arrange</span><span id="spp-count-lbl" class="spp-note spp-num">0 items</span></div>
          <div class="spp-row-2">
            <button id="spp-auto-arrange" type="button" class="spp-btn spp-btn-sm" disabled>Auto-arrange</button>
            <button id="spp-dup-btn" type="button" class="spp-btn spp-btn-sm" disabled>+1 Duplicate</button>
          </div>
          <label class="spp-check"><input id="spp-cut" type="checkbox" checked /><span>Cut lines</span></label>
          <label class="spp-check"><input id="spp-crop-margins" type="checkbox" checked /><span>Crop overflowing edges</span></label>
        </div>

        <div class="spp-sec">
          <div class="spp-row-2">
            <label class="spp-field"><span>Sheets</span><input id="spp-copies" type="number" min="1" max="100" step="1" required value="1" class="spp-num" /></label>
            <label class="spp-field"><span>Colour</span><select id="spp-color">
              <option value="default">Default</option>
              <option value="color">Colour</option>
              <option value="bw">B&amp;W</option>
            </select></label>
          </div>
          <label class="spp-check"><input id="spp-photo-mode" type="checkbox" /><span>Glossy Photo (High)</span></label>
        </div>

        <details class="spp-details">
          <summary>More options</summary>
          <div class="spp-more-body">
            <div class="spp-row-2">
              <button id="spp-view-paper" type="button" class="spp-btn spp-btn-sm">Resize paper</button>
              <button id="spp-view-output" type="button" class="spp-btn spp-btn-sm">A4 map</button>
            </div>
            <label class="spp-field"><span id="spp-gap-lbl">Gap (mm)</span><input id="spp-gap" type="number" min="0" max="20" step="0.5" value="3" class="spp-num" /></label>
            <div class="spp-row-2">
              <label class="spp-field"><span id="spp-ox-lbl">X offset (mm)</span><input id="spp-ox" type="number" step=".1" min="-20" max="20" value="0" class="spp-num" /></label>
              <label class="spp-field"><span id="spp-oy-lbl">Y offset (mm)</span><input id="spp-oy" type="number" step=".1" min="-20" max="20" value="0" class="spp-num" /></label>
            </div>
            <div class="spp-row-2">
              <label class="spp-field"><span>Paper type</span><select id="spp-media"><option value="default">Printer default</option><option value="glossy">Glossy Photo Paper</option></select></label>
              <label class="spp-field"><span>Quality</span><select id="spp-quality"><option value="default">Printer default</option><option value="high">High</option></select></label>
            </div>
            <div class="spp-row-2">
              <button id="spp-driver" type="button" class="spp-btn spp-btn-sm">Windows Defaults</button>
              <button id="spp-check" type="button" class="spp-btn spp-btn-sm">Check printer</button>
            </div>
            <button id="spp-test" type="button" class="spp-btn spp-btn-sm">Test Print (A4 marks)</button>
            <span id="spp-test-note" role="status" class="spp-note" hidden></span>

            <div class="spp-sec">
              <span class="spp-sec-head">Saved templates</span>
              <select id="spp-template" aria-label="Saved templates" class="spp-select"><option value="">Select template</option></select>
              <div class="spp-row-3">
                <button id="spp-load" class="spp-btn spp-btn-sm" type="button">Load</button>
                <button id="spp-save" class="spp-btn spp-btn-sm" type="button">Save</button>
                <button id="spp-update" class="spp-btn spp-btn-sm" type="button">Update</button>
              </div>
              <div class="spp-row-2">
                <button id="spp-rename" class="spp-btn spp-btn-sm" type="button">Rename</button>
                <button id="spp-delete" class="spp-btn spp-btn-sm spp-btn-danger" type="button">Delete</button>
              </div>
            </div>
          </div>
        </details>
      </div>

      <div class="spp-side-foot">
        <button id="spp-print" type="button" disabled class="spp-btn-primary">Print</button>
        <div class="spp-row-2">
          <button type="button" class="spp-btn spp-btn-sm" disabled id="spp-download">Download PDF</button>
          <button id="spp-dialog" type="button" disabled class="spp-btn spp-btn-sm">Print Dialog</button>
        </div>
        <span id="spp-export-note" role="status" class="spp-note" hidden></span>
      </div>
    </aside>
  </div>`;
  document.body.appendChild(modal);

  const a=$("a4"),p=$("preview"),outCanvas=$("output");
  const ac=a.getContext("2d"),pc=p.getContext("2d");
  const MM_PER_IN=25.4;
  let w=210,h=297,oxMm=0,oyMm=0,gapMmVal=3,unit="mm";
  let m=null,capKey="",timer=0,revision=0,busy=false,drag=null,loadId=0,frame=0,renderTask=null;
  let stageView="canvas",nextSrcId=1,nextItemId=1,nextZ=1,selectedId=null,snapGuides=[];
  let sources=new Map(),items=[],activePdf=null,activePdfName="",printFrame=null,zoom=1;
  let anchor=4,shiftX=0,shiftY=0,lastTransform={ox:0,oy:0,s:1};

  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  const round=v=>Math.round(v*10)/10;
  const toUnit=mm=>unit==="in"?Math.round((mm/MM_PER_IN)*100)/100:Math.round(mm*10)/10;
  const fromUnit=v=>unit==="in"?v*MM_PER_IN:v;
  const fmtLen=mm=>unit==="in"?(mm/MM_PER_IN).toFixed(2)+" in":round(mm)+" mm";
  const fmtSize=(iw,ih)=>unit==="in"?`${(iw/MM_PER_IN).toFixed(2)}×${(ih/MM_PER_IN).toFixed(2)} in`:`${round(iw)}×${round(ih)} mm`;
  const gapMm=()=>clamp(gapMmVal,0,20);
  const cutLines=()=>!!$("cut")?.checked;
  const cropToMargins=()=>!!$("crop-margins")?.checked;
  const local=()=>location.protocol==="http:"&&["127.0.0.1","localhost"].includes(location.hostname);
  const base=()=>local()?location.origin:"http://127.0.0.1:8085";
  const setAttr=(el,k,v)=>{if(el&&typeof el.setAttribute==="function")el.setAttribute(k,String(v));};
  const releaseCanvas=c=>{if(c){try{c.width=0;c.height=0;}catch(_){}}};
  const activeMargins=()=>(m&&capKey===key())?m:{left:3,right:3,top:3,bottom:3};
  const offsets=()=>[oxMm,oyMm];
  const settings=()=>({media:$("media").value,quality:$("quality").value});
  const key=()=>JSON.stringify([w,h,$("color").value,settings()]);
  const selectedItem=()=>items.find(it=>it.id===selectedId)||null;
  const status=(t,tone="")=>{$("status").textContent=t;setAttr($("status-dot"),"data-tone",tone);};
  const showNote=(id,txt)=>{const el=$(id);if(!el)return;el.textContent=txt;el.hidden=!txt;};

  function sheetPosition(){
    return {x:clamp((210-w)*(anchor%3)/2+shiftX,0,Math.max(0,210-w)),
            y:clamp((297-h)*Math.floor(anchor/3)/2+shiftY,0,Math.max(0,297-h))};
  }
  function rotated(c,turns){
    turns=((turns%4)+4)%4;
    if(!turns)return c;
    const out=document.createElement("canvas");
    out.width=turns%2?c.height:c.width;out.height=turns%2?c.width:c.height;
    const cx=out.getContext("2d");cx.translate(out.width/2,out.height/2);cx.rotate(turns*Math.PI/2);cx.drawImage(c,-c.width/2,-c.height/2);return out;
  }
  function printableClip(forExport=false){
    if(m&&capKey===key())return {left:m.left,top:m.top,right:w-m.right,bottom:h-m.bottom};
    return forExport?{left:0,top:0,right:w,bottom:h}:null;
  }
  function syncView(){
    if(p)p.hidden=stageView!=="canvas";
    if(a)a.hidden=stageView!=="paper";
    if(outCanvas)outCanvas.hidden=stageView!=="output";
    if($("subbar"))$("subbar").hidden=stageView==="canvas";
    if($("subbar-label"))$("subbar-label").textContent=stageView==="paper"?"Drag inside or corner to resize custom paper":"A4 sheet output map (100% scale)";
    if($("empty"))$("empty").hidden=stageView!=="canvas"||items.length>0;
    if($("clear"))$("clear").hidden=items.length===0;
    if($("count-lbl"))$("count-lbl").textContent=`${items.length} ${items.length===1?"item":"items"}`;
    if($("auto-arrange"))$("auto-arrange").disabled=items.length<2||busy;
    if($("dup-btn"))$("dup-btn").disabled=!selectedItem()||busy;
    if($("photo-mode"))$("photo-mode").checked=$("media").value==="glossy"&&$("quality").value==="high";
    setAttr($("preset-a4"),"aria-pressed",Math.abs(w-210)<1&&Math.abs(h-297)<1);
    setAttr($("preset-4x6"),"aria-pressed",Math.abs(w-101.6)<1&&Math.abs(h-152.4)<1);
    setAttr($("preset-5x7"),"aria-pressed",Math.abs(w-127)<1&&Math.abs(h-177.8)<1);
    if(p&&p.style)p.style.transform=(stageView==="canvas"&&Math.abs(zoom-1)>=0.01)?`scale(${zoom})`:"";
  }
  function syncUnitUi(){
    const isIn=unit==="in",lbl=isIn?"in":"mm",step=isIn?"0.01":"0.1";
    $("w-lbl").textContent=`Paper width (${lbl})`;
    $("h-lbl").textContent=`Paper height (${lbl})`;
    $("gap-lbl").textContent=`Gap (${lbl})`;
    $("ox-lbl").textContent=`X offset (${lbl})`;
    $("oy-lbl").textContent=`Y offset (${lbl})`;
    $("w").min=isIn?"0.04":"1";$("w").max=isIn?"8.27":"210";$("w").step=step;$("w").value=toUnit(w);
    $("h").min=isIn?"0.04":"1";$("h").max=isIn?"11.69":"297";$("h").step=step;$("h").value=toUnit(h);
    $("gap").min="0";$("gap").max=isIn?"0.79":"20";$("gap").step=isIn?"0.05":"0.5";$("gap").value=toUnit(gapMmVal);
    $("ox").min=isIn?"-0.79":"-20";$("ox").max=isIn?"0.79":"20";$("ox").step=step;$("ox").value=toUnit(oxMm);
    $("oy").min=isIn?"-0.79":"-20";$("oy").max=isIn?"0.79":"20";$("oy").step=step;$("oy").value=toUnit(oyMm);
    updateFloatBar();
  }
  function drawItemOnCtx(ctx,it,offX,offY,showCut){
    const src=sources.get(it.srcId);if(!src||!src.canvas)return;
    const img=rotated(src.canvas,it.rot||0);
    const sc=Math.min(it.w/img.width,it.h/img.height);
    const dw=img.width*sc,dh=img.height*sc;
    const dx=it.x+offX+(it.w-dw)*0.5,dy=it.y+offY+(it.h-dh)*0.5;
    ctx.drawImage(img,dx,dy,dw,dh);
    if(img!==src.canvas)releaseCanvas(img);
    if(showCut){
      ctx.save();
      ctx.strokeStyle="#94a3b8";
      ctx.lineWidth=Math.max(0.25,0.35);
      ctx.setLineDash([2,1.5]);
      ctx.strokeRect(it.x+offX,it.y+offY,it.w,it.h);
      ctx.restore();
    }
  }
  function paintSheet(ctx,s,tx,ty,interactive){
    const hasMargins=!!(m&&capKey===key());
    const [ox,oy]=offsets();
    ctx.save();ctx.translate(tx,ty);ctx.scale(s,s);
    ctx.fillStyle="#fff";ctx.fillRect(0,0,w,h);
    if(interactive&&hasMargins){
      ctx.fillStyle="#fee2e2";ctx.fillRect(0,0,w,h);
      ctx.fillStyle="#fff";ctx.fillRect(m.left,m.top,Math.max(0,w-m.left-m.right),Math.max(0,h-m.top-m.bottom));
      ctx.strokeStyle="#16a34a";ctx.lineWidth=1/s;ctx.setLineDash([4/s,3/s]);
      ctx.strokeRect(m.left,m.top,Math.max(0,w-m.left-m.right),Math.max(0,h-m.top-m.bottom));ctx.setLineDash([]);
    }
    if(items.length){
      ctx.save();ctx.beginPath();
      if(cropToMargins()&&hasMargins)ctx.rect(m.left,m.top,Math.max(0,w-m.left-m.right),Math.max(0,h-m.top-m.bottom));
      else ctx.rect(0,0,w,h);
      ctx.clip();
      if($("color").value==="bw")ctx.filter="grayscale(100%)";
      const sorted=[...items].sort((a2,b2)=>(a2.z||0)-(b2.z||0));
      for(const it of sorted)drawItemOnCtx(ctx,it,ox,oy,cutLines());
      ctx.restore();
    }
    if(interactive){
      // Transient snap guides during drag
      if(snapGuides.length){
        ctx.save();ctx.strokeStyle="#2563eb";ctx.lineWidth=1/s;ctx.setLineDash([3/s,2/s]);
        for(const g of snapGuides){
          ctx.beginPath();
          if(g.axis==="x"){ctx.moveTo(g.pos,0);ctx.lineTo(g.pos,h);}
          else{ctx.moveTo(0,g.pos);ctx.lineTo(w,g.pos);}
          ctx.stroke();
        }
        ctx.restore();
      }
      // Selection box + 4 corner resize handles
      const sel=selectedItem();
      if(sel){
        const sx=sel.x+ox,sy=sel.y+oy;
        const marginObj=hasMargins?m:null;
        const inside=!marginObj||smartPaperGeometry(w,h,sel.x,sel.y,sel.w,sel.h,ox,oy,marginObj).inside;
        ctx.save();
        ctx.strokeStyle=inside?"#2563eb":(cropToMargins()?"#d97706":"#dc2626");
        ctx.lineWidth=1.8/s;
        ctx.strokeRect(sx,sy,sel.w,sel.h);
        const hs=9/s;
        for(const [cx,cy] of [[sx,sy],[sx+sel.w,sy],[sx,sy+sel.h],[sx+sel.w,sy+sel.h]]){
          ctx.fillStyle="#2563eb";ctx.fillRect(cx-hs/2,cy-hs/2,hs,hs);
          ctx.strokeStyle="#fff";ctx.lineWidth=1.2/s;ctx.strokeRect(cx-hs/2,cy-hs/2,hs,hs);
        }
        ctx.restore();
      }
    }
    ctx.restore();
  }
  function updateFloatBar(){
    const fb=$("float"),sel=selectedItem();
    if(!fb||!sel||stageView!=="canvas"){if(fb)fb.hidden=true;return;}
    fb.hidden=false;
    $("f-size").textContent=fmtSize(sel.w,sel.h);
    const stage=$("stage");
    if(!stage||typeof p.getBoundingClientRect!=="function"||typeof stage.getBoundingClientRect!=="function")return;
    const pr=p.getBoundingClientRect(),sr=stage.getBoundingClientRect();
    if(!(pr.width>0&&pr.height>0))return;
    const sx=(pr.width/p.width),sy=(pr.height/p.height);
    const [ox,oy]=offsets();
    const itemCenterPx=(pr.left-sr.left)+(lastTransform.ox+(sel.x+ox+sel.w/2)*lastTransform.s)*sx;
    const itemTopPx=(pr.top-sr.top)+(lastTransform.oy+(sel.y+oy)*lastTransform.s)*sy;
    const itemBotPx=(pr.top-sr.top)+(lastTransform.oy+(sel.y+oy+sel.h)*lastTransform.s)*sy;
    const fw=fb.offsetWidth||230,fh=fb.offsetHeight||36;
    const left=clamp(itemCenterPx-fw/2,8,Math.max(8,sr.width-fw-8));
    let top=itemTopPx-fh-10;
    if(top<8)top=Math.min(sr.height-fh-8,itemBotPx+10);
    if(fb.style){fb.style.left=Math.round(left)+"px";fb.style.top=Math.round(Math.max(8,top))+"px";}
  }
  function anyOverflow(){
    if(!(m&&capKey===key()))return false;
    const [ox,oy]=offsets();
    return items.some(it=>!smartPaperGeometry(w,h,it.x,it.y,it.w,it.h,ox,oy,m).inside);
  }
  function canPrint(){
    return !busy&&items.length>0&&$("copies").validity.valid&&offsets().every(v=>Math.abs(v)<=20)&&(!anyOverflow()||cropToMargins());
  }
  function render(){
    syncView();
    $("dialog").disabled=items.length===0;
    $("download").disabled=items.length===0;
    $("test").disabled=busy;
    // Main canvas sizing keeping crisp A4 ratio
    const pw=560,ph=Math.round(pw*(h/w));
    if(p.width!==pw||p.height!==Math.min(820,Math.max(320,ph))){p.width=pw;p.height=Math.min(820,Math.max(320,ph));}
    const pad=12,sc=Math.min((p.width-pad*2)/w,(p.height-pad*2)/h);
    const tx=(p.width-w*sc)/2,ty=(p.height-h*sc)/2;
    lastTransform={ox:tx,oy:ty,s:sc};
    pc.fillStyle="#cbd5e1";pc.fillRect(0,0,p.width,p.height);
    paintSheet(pc,sc,tx,ty,true);
    // Secondary views (paper resize + A4 output map)
    ac.fillStyle="#94a3b8";ac.fillRect(0,0,a.width,a.height);paintSheet(ac,2,0,0,false);
    ac.strokeStyle="#334155";ac.lineWidth=2;ac.strokeRect(0,0,w*2,h*2);ac.fillStyle="#1d4ed8";ac.fillRect(w*2-10,h*2-10,10,10);
    const oc=outCanvas.getContext("2d"),pos=sheetPosition();
    oc.fillStyle="#fff";oc.fillRect(0,0,420,594);paintSheet(oc,2,pos.x*2,pos.y*2,false);
    oc.strokeStyle="#64748b";oc.strokeRect(pos.x*2,pos.y*2,w*2,h*2);
    updateFloatBar();
    $("print").disabled=!canPrint();
    if(!busy){
      if(!items.length)status("Add a photo or PDF to begin.","");
      else if(m&&capKey===key()){
        if(!anyOverflow())status(`Ready · ${items.length} ${items.length===1?"item":"items"} on ${fmtSize(w,h)}`,"ok");
        else if(cropToMargins())status("Ready — edges outside margins will be cropped.","warn");
        else status("An item is outside margins — drag inside or turn on Crop edges.","err");
      }else status(`${items.length} ${items.length===1?"item":"items"} placed · ${fmtSize(w,h)}`,"");
    }
  }
  function scheduleRender(){if(!frame)frame=requestAnimationFrame(()=>{frame=0;render();});}

  // Unified high-res sheet rasterizer used for Print (agent.py GDI), Download PDF, and Print Dialog
  function renderComposedSheet({maxDim=2400,mono=false,clip=null}){
    const c=clip||{left:0,top:0,right:w,bottom:h};
    const cwMm=Math.max(1,c.right-c.left),chMm=Math.max(1,c.bottom-c.top);
    const pxPerMm=Math.min(10,Math.max(3,maxDim/Math.max(cwMm,chMm)));
    const cw=Math.max(1,Math.min(maxDim,Math.round(cwMm*pxPerMm)));
    const ch=Math.max(1,Math.min(maxDim,Math.round(chMm*pxPerMm)));
    const out=document.createElement("canvas");out.width=cw;out.height=ch;
    const ctx=out.getContext("2d");
    ctx.fillStyle="#ffffff";ctx.fillRect(0,0,cw,ch);
    ctx.save();
    ctx.scale(cw/cwMm,ch/chMm);
    ctx.translate(-c.left,-c.top);
    if(mono)ctx.filter="grayscale(100%)";
    const [ox,oy]=offsets();
    const sorted=[...items].sort((a2,b2)=>(a2.z||0)-(b2.z||0));
    for(const it of sorted)drawItemOnCtx(ctx,it,ox,oy,cutLines());
    ctx.restore();
    return {canvas:out,box:{x:c.left,y:c.top,w:cwMm,h:chMm}};
  }

  function addSourceAndItem(name,canvas){
    const srcId="s"+(nextSrcId++);
    sources.set(srcId,{id:srcId,name,canvas});
    const am=activeMargins();
    const aw=Math.max(10,w-am.left-am.right),ah=Math.max(10,h-am.top-am.bottom);
    let iw,ih,ix,iy;
    if(items.length===0){
      const sc=Math.min(aw/canvas.width,ah/canvas.height);
      iw=round(canvas.width*sc);ih=round(canvas.height*sc);
      ix=round(am.left+(aw-iw)/2);iy=round(am.top+(ah-ih)/2);
    }else{
      // Adding another file onto an existing sheet: comfortable size placed in a free slot
      const targetW=Math.min(aw*0.48,105);
      const sc=Math.min(targetW/canvas.width,(ah*0.48)/canvas.height);
      iw=Math.max(12,round(canvas.width*sc));ih=Math.max(12,round(canvas.height*sc));
      const slot=smartPaperFindFreeSlot({x:am.left,y:am.top,w:iw,h:ih,rot:0},items,w,h,am,gapMm());
      ix=slot.x;iy=slot.y;iw=slot.w;ih=slot.h;
    }
    const it={id:"i"+(nextItemId++),srcId,x:ix,y:iy,w:iw,h:ih,rot:0,z:nextZ++};
    items.push(it);selectedId=it.id;
    return it;
  }
  function duplicateSelected(offsetOnly=false){
    const sel=selectedItem();if(!sel||busy)return null;
    const slot=offsetOnly
      ?{x:clamp(sel.x+6,0,Math.max(0,w-sel.w)),y:clamp(sel.y+6,0,Math.max(0,h-sel.h)),w:sel.w,h:sel.h,rot:sel.rot}
      :smartPaperFindFreeSlot(sel,items,w,h,activeMargins(),gapMm());
    const copy={id:"i"+(nextItemId++),srcId:sel.srcId,x:round(slot.x),y:round(slot.y),w:round(slot.w),h:round(slot.h),rot:slot.rot,z:nextZ++};
    items.push(copy);selectedId=copy.id;
    render();
    if(slot.stacked)status("Sheet is full — duplicate offset slightly. Drag or Auto-arrange.","warn");
    return copy;
  }
  function deleteSelected(){
    if(!selectedId||busy)return;
    const idx=items.findIndex(it=>it.id===selectedId);
    if(idx<0)return;
    const [removed]=items.splice(idx,1);
    if(!items.some(it=>it.srcId===removed.srcId)){
      const s=sources.get(removed.srcId);if(s?.canvas)releaseCanvas(s.canvas);
      sources.delete(removed.srcId);
    }
    selectedId=items.length?items[items.length-1].id:null;
    render();
  }
  function rotateSelected(){
    const sel=selectedItem();if(!sel||busy)return;
    const cx=sel.x+sel.w/2,cy=sel.y+sel.h/2;
    sel.rot=(sel.rot+1)%4;
    const nw=sel.h,nh=sel.w;
    sel.w=nw;sel.h=nh;
    sel.x=round(cx-nw/2);sel.y=round(cy-nh/2);
    render();
  }
  function applyPresetSizeToSelected(pwMm,phMm){
    const sel=selectedItem();if(!sel||busy)return;
    const src=sources.get(sel.srcId);
    const imgRatio=src?(sel.rot%2?src.canvas.height/src.canvas.width:src.canvas.width/src.canvas.height):1;
    const land=imgRatio>1.02;
    const nw=land?Math.max(pwMm,phMm):Math.min(pwMm,phMm);
    const nh=land?Math.min(pwMm,phMm):Math.max(pwMm,phMm);
    const am=activeMargins();
    sel.w=round(nw);sel.h=round(nh);
    sel.x=round(clamp(sel.x,am.left,Math.max(am.left,w-am.right-sel.w)));
    sel.y=round(clamp(sel.y,am.top,Math.max(am.top,h-am.bottom-sel.h)));
    render();
  }
  function runAutoArrange(){
    if(items.length<2||busy)return;
    const arranged=smartPaperAutoArrange(items,w,h,activeMargins(),gapMm());
    for(const a2 of arranged){
      const it=items.find(x=>x.id===a2.id);
      if(it){it.x=a2.x;it.y=a2.y;it.w=a2.w;it.h=a2.h;it.rot=a2.rot;}
    }
    render();
    status(`Arranged ${items.length} items on ${fmtSize(w,h)}.`,"ok");
  }
  function clearSheet(){
    items=[];selectedId=null;snapGuides=[];
    for(const s of sources.values()){if(s?.canvas)releaseCanvas(s.canvas);}
    sources.clear();
    if(activePdf){const old=activePdf;activePdf=null;old.destroy().catch(()=>{});}
    activePdfName="";if($("pdf-bar"))$("pdf-bar").hidden=true;
    render();
  }

  // Hit-testing & pointer gestures (select, drag with snap, corner resize, Alt+Drag duplicate)
  function canvasPt(e,c){const r=c.getBoundingClientRect();return [(e.clientX-r.left)*c.width/r.width,(e.clientY-r.top)*c.height/r.height];}
  function sheetPt(e){const [px,py]=canvasPt(e,p);return [(px-lastTransform.ox)/lastTransform.s,(py-lastTransform.oy)/lastTransform.s,10/lastTransform.s];}
  function hitItem(mx,my,tol){
    const [ox,oy]=offsets();
    const sel=selectedItem();
    if(sel){
      const sx=sel.x+ox,sy=sel.y+oy;
      const corners=[["nw",sx,sy],["ne",sx+sel.w,sy],["sw",sx,sy+sel.h],["se",sx+sel.w,sy+sel.h]];
      for(const [cname,cx,cy] of corners){
        if(Math.abs(mx-cx)<=tol&&Math.abs(my-cy)<=tol)return {type:"resize",corner:cname,item:sel};
      }
    }
    const sorted=[...items].sort((a2,b2)=>(b2.z||0)-(a2.z||0));
    for(const it of sorted){
      const ix=it.x+ox,iy=it.y+oy;
      if(mx>=ix&&mx<=ix+it.w&&my>=iy&&my<=iy+it.h)return {type:"move",item:it};
    }
    return null;
  }
  p.addEventListener("pointerdown",e=>{
    if(busy||stageView!=="canvas")return;
    const [mx,my,tol]=sheetPt(e);
    const hit=hitItem(mx,my,tol);
    if(!hit){selectedId=null;snapGuides=[];render();return;}
    let target=hit.item;
    if(hit.type==="move"&&e.altKey){
      selectedId=target.id;
      const cloned=duplicateSelected(true);
      if(cloned){cloned.x=target.x;cloned.y=target.y;target=cloned;}
    }else{
      selectedId=target.id;target.z=nextZ++;
    }
    if(hit.type==="resize"){
      drag={type:"resize",id:e.pointerId,itemId:target.id,corner:hit.corner,anchorX:hit.corner.includes("w")?target.x+target.w:target.x,anchorY:hit.corner.includes("n")?target.y+target.h:target.y,ratio:target.w/Math.max(0.1,target.h)};
    }else{
      drag={type:"move",id:e.pointerId,itemId:target.id,dx:mx-target.x,dy:my-target.y};
    }
    if(typeof p.setPointerCapture==="function")p.setPointerCapture(e.pointerId);
    render();
  });
  p.addEventListener("pointermove",e=>{
    if(!drag||drag.id!==e.pointerId||stageView!=="canvas")return;
    const [mx,my]=sheetPt(e);
    const it=items.find(x=>x.id===drag.itemId);if(!it)return;
    if(drag.type==="move"){
      const others=items.filter(o=>o.id!==it.id);
      const rawX=mx-drag.dx,rawY=my-drag.dy;
      const snapped=smartPaperSnapMove(rawX,rawY,it.w,it.h,others,w,h,m&&capKey===key()?m:null,2.5,gapMm());
      it.x=snapped.x;it.y=snapped.y;snapGuides=snapped.guides;
    }else if(drag.type==="resize"){
      const [ox,oy]=offsets();
      const rawW=drag.corner.includes("w")?(drag.anchorX-(mx-ox)):((mx-ox)-drag.anchorX);
      const rawH=drag.corner.includes("n")?(drag.anchorY-(my-oy)):((my-oy)-drag.anchorY);
      const baseW=Math.max(10,Math.abs(rawW)),baseH=Math.max(10,Math.abs(rawH));
      const nw=Math.max(10,Math.min(420,Math.max(baseW,baseH*drag.ratio)));
      const nh=nw/drag.ratio;
      it.w=round(nw);it.h=round(nh);
      it.x=round(drag.corner.includes("w")?drag.anchorX-it.w:drag.anchorX);
      it.y=round(drag.corner.includes("n")?drag.anchorY-it.h:drag.anchorY);
    }
    scheduleRender();
  });
  a.addEventListener("pointerdown",e=>{if(busy)return;const [px,py]=canvasPt(e,a);if(typeof a.setPointerCapture==="function")a.setPointerCapture(e.pointerId);drag={type:"paper",id:e.pointerId};changePaper(px/2,py/2);});
  a.addEventListener("pointermove",e=>{if(drag?.type==="paper"&&drag.id===e.pointerId){const [px,py]=canvasPt(e,a);changePaper(px/2,py/2);}});
  for(const c of [a,p])for(const ev of ["pointerup","pointercancel","lostpointercapture"])c.addEventListener(ev,e=>{
    if(drag?.id!==e.pointerId)return;
    const wasPaper=drag.type==="paper";drag=null;snapGuides=[];
    if(wasPaper)check();else render();
  });

  // PDF & multi-image import (appends to current sheet cleanly!)
  async function pdfPageToCanvas(doc,n){
    const page=await doc.getPage(n);
    try{
      const v=page.getViewport({scale:1}),sc=Math.min(3,2000/Math.max(v.width,v.height)),vp=page.getViewport({scale:sc});
      const c=document.createElement("canvas");c.width=Math.ceil(vp.width);c.height=Math.ceil(vp.height);
      if(renderTask){try{renderTask.cancel();}catch(_){}}
      renderTask=page.render({canvasContext:c.getContext("2d"),viewport:vp});
      await renderTask.promise;
      return c;
    }finally{renderTask=null;if(page&&typeof page.cleanup==="function"){try{page.cleanup();}catch(_){}}}
  }
  async function importFiles(files){
    const id=++loadId;
    if(!files||!files.length)return;
    status("Loading file…","");
    try{
      for(const f of files.slice(0,24)){
        if(f.size>20*1024*1024){status(`Skipped ${f.name} (over 20 MB).`,"warn");continue;}
        if(f.type==="application/pdf"||/\.pdf$/i.test(f.name)){
          if(!window.pdfjsLib)throw Error("PDF.js unavailable");
          pdfjsLib.GlobalWorkerOptions.workerSrc ||= "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
          const doc=await pdfjsLib.getDocument({data:await f.arrayBuffer()}).promise;
          if(id!==loadId){doc.destroy().catch(()=>{});return;}
          if(activePdf){activePdf.destroy().catch(()=>{});}
          activePdf=doc;activePdfName=f.name;
          if(doc.numPages>1&&$("pdf-bar")){
            $("pdf-bar").hidden=false;$("pdf-name").textContent=f.name;
            $("page").max=doc.numPages;$("page").value=1;
          }else if($("pdf-bar"))$("pdf-bar").hidden=true;
          const c=await pdfPageToCanvas(doc,1);
          if(id!==loadId){releaseCanvas(c);return;}
          addSourceAndItem(doc.numPages>1?`${f.name} p.1`:f.name,c);
        }else{
          const bmp=await createImageBitmap(f);
          if(id!==loadId){bmp.close();return;}
          const c=document.createElement("canvas"),s=Math.min(1,2200/Math.max(bmp.width,bmp.height));
          c.width=Math.max(1,Math.round(bmp.width*s));c.height=Math.max(1,Math.round(bmp.height*s));
          const cx=c.getContext("2d");cx.fillStyle="#fff";cx.fillRect(0,0,c.width,c.height);cx.drawImage(bmp,0,0,c.width,c.height);bmp.close();
          addSourceAndItem(f.name,c);
        }
      }
      render();
    }catch(e){if(id===loadId)status("Import failed: "+e.message,"err");}
  }

  // API & printer checks
  async function api(path,data){
    const session=await getSession();if(!session?.access_token)throw Error("Sign in as operator.");
    const res=await fetch(base()+"/api/smart-paper/"+path,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+session.access_token},body:JSON.stringify(data),cache:"no-store"});
    const out=await res.json();if(!res.ok||!out.ok){const err=Error(out.error||"Printer request failed");err.suggestions=out.suggestions;throw err;}return out;
  }
  function showSuggestions(itemsArr){
    const el=$("suggestions");el.replaceChildren();el.hidden=true;
    if(!Array.isArray(itemsArr))return;
    for(const c of itemsArr){
      const nw=c.width_mm,nh=c.height_mm;
      if(!Number.isFinite(nw)||!Number.isFinite(nh)||nw<1||nw>210||nh<1||nh>297||(nw===w&&nh===h))continue;
      const b=document.createElement("button");b.type="button";b.className="spp-btn spp-btn-sm";b.textContent="Try "+nw+" × "+nh+" mm";
      b.onclick=()=>{if(busy)return;changePaper(nw,nh);check(true);};el.appendChild(b);el.hidden=false;
    }
  }
  const marginsCache=new Map();
  async function check(force=false){
    clearTimeout(timer);showSuggestions([]);const rev=++revision,k=key();m=null;capKey="";render();status("Checking printer…","");
    try{
      const cached=marginsCache.get(k);
      if(!force&&cached&&performance.now()<cached.until){m=cached.margins;}
      else{
        const out=await api("capabilities",{...settings(),color_mode:$("color").value,width_mm:w,height_mm:h});
        if(rev!==revision||k!==key())return;
        if(($("media").value!=="default"||$("quality").value!=="default")&&!out.photo_settings)
          throw Error("Update and restart the Windows print agent for photo settings.");
        m=out.margins;
        if(marginsCache.size>=32)marginsCache.delete(marginsCache.keys().next().value);
        marginsCache.set(k,{margins:m,until:performance.now()+30000});
      }
      capKey=k;render();
    }catch(e){
      if(rev===revision){status("Printer not verified: "+(/Glossy not confirmed|High quality not confirmed/i.test(e.message)?"Use Windows Defaults or Download PDF.":e.message),"err");render();showSuggestions(e.suggestions);}
    }
  }
  function changePaper(nw,nh){
    if(!Number.isFinite(nw)||!Number.isFinite(nh))return;
    shiftX=shiftY=0;w=round(clamp(nw,1,210));h=round(clamp(nh,1,297));
    $("w").value=toUnit(w);$("h").value=toUnit(h);
    ++revision;showSuggestions([]);m=null;capKey="";scheduleRender();clearTimeout(timer);
    if(drag?.type!=="paper")timer=setTimeout(check,180);
  }

  // Controls binding
  $("file").addEventListener("change",async()=>{const fs=Array.from($("file").files||[]);$("file").value="";await importFiles(fs);});
  $("add-page").onclick=async()=>{
    if(!activePdf||busy)return;
    const pno=clamp(Number($("page").value)||1,1,activePdf.numPages);
    try{
      const c=await pdfPageToCanvas(activePdf,pno);
      addSourceAndItem(`${activePdfName} p.${pno}`,c);
      render();
    }catch(e){status(e.message,"err");}
  };
  $("clear").onclick=()=>{if(items.length&&confirm("Remove all items from this sheet?"))clearSheet();};
  $("auto-arrange").onclick=runAutoArrange;
  $("dup-btn").onclick=()=>duplicateSelected(false);
  $("f-dup").onclick=()=>duplicateSelected(false);
  $("f-rot").onclick=rotateSelected;
  $("f-4x6").onclick=()=>applyPresetSizeToSelected(101.6,152.4);
  $("f-id").onclick=()=>applyPresetSizeToSelected(85.6,54);
  $("f-pass").onclick=()=>applyPresetSizeToSelected(35,45);
  $("f-del").onclick=deleteSelected;
  $("unit").onchange=()=>{unit=$("unit").value==="in"?"in":"mm";syncUnitUi();render();};
  $("preset-a4").onclick=()=>{if(!busy)changePaper(210,297);};
  $("preset-4x6").onclick=()=>{if(!busy)changePaper(101.6,152.4);};
  $("preset-5x7").onclick=()=>{if(!busy)changePaper(127,177.8);};
  $("view-paper").onclick=()=>{stageView="paper";syncView();render();};
  $("view-output").onclick=()=>{stageView="output";syncView();render();};
  $("back-canvas").onclick=()=>{stageView="canvas";syncView();render();};
  $("cut").addEventListener("change",scheduleRender);
  $("crop-margins").addEventListener("change",scheduleRender);
  $("copies").oninput=()=>{$("print").disabled=!canPrint();};
  for(const id of ["w","h"])$(id).addEventListener("change",()=>changePaper(fromUnit(Number($("w").value)),fromUnit(Number($("h").value))));
  $("gap").addEventListener("change",()=>{const g=fromUnit(Number($("gap").value));if(Number.isFinite(g))gapMmVal=clamp(g,0,20);$("gap").value=toUnit(gapMmVal);});
  for(const id of ["ox","oy"])$(id).addEventListener("input",()=>{const vx=fromUnit(Number($("ox").value)),vy=fromUnit(Number($("oy").value));if(Number.isFinite(vx))oxMm=vx;if(Number.isFinite(vy))oyMm=vy;scheduleRender();});
  for(const id of ["color","media","quality"])$(id).onchange=()=>check();
  $("photo-mode").addEventListener("change",()=>{const on=$("photo-mode").checked;$("media").value=on?"glossy":"default";$("quality").value=on?"high":"default";if(on)$("color").value="color";check(true);});
  $("driver").onclick=()=>{if(busy||!confirm("Use Windows Printing Preferences defaults?"))return;$("media").value="default";$("quality").value="default";$("color").value="color";check(true);};
  $("check").onclick=()=>check(true);

  // Drag & drop files directly onto canvas
  const stageEl=$("stage");
  const setDropActive=on=>{setAttr(stageEl,"data-drop",on?"1":"0");if($("drop-banner"))$("drop-banner").hidden=!on;};
  ["dragenter","dragover"].forEach(ev=>stageEl.addEventListener(ev,e=>{
    if(!e.dataTransfer||!Array.from(e.dataTransfer.types||[]).includes("Files"))return;
    e.preventDefault();setDropActive(true);
  }));
  ["dragleave","drop"].forEach(ev=>stageEl.addEventListener(ev,e=>{
    e.preventDefault();
    if(ev==="dragleave"&&stageEl.contains(e.relatedTarget))return;
    setDropActive(false);
    if(ev==="drop"&&e.dataTransfer?.files?.length)importFiles(Array.from(e.dataTransfer.files));
  }));
  stageEl.addEventListener("wheel",e=>{if(!modal.open||stageView!=="canvas")return;e.preventDefault();zoom=clamp(zoom+(e.deltaY<0?0.12:-0.12),0.5,2.5);syncView();},{passive:false});

  // Keyboard shortcuts (Ctrl+D duplicate, Delete remove, R rotate, Arrows nudge, Esc deselect)
  modal.addEventListener("keydown",e=>{
    const tag=(e.target&&e.target.tagName)||"";
    if(tag==="INPUT"||tag==="SELECT"||tag==="TEXTAREA")return;
    if((e.ctrlKey||e.metaKey)&&String(e.key||"").toLowerCase()==="d"){
      e.preventDefault();e.stopPropagation();duplicateSelected(false);return;
    }
    if(e.ctrlKey||e.metaKey)return;
    if(e.key==="Delete"||e.key==="Backspace"){if(selectedItem()){e.preventDefault();deleteSelected();}return;}
    if(String(e.key||"").toLowerCase()==="r"){if(selectedItem()){e.preventDefault();rotateSelected();}return;}
    if(e.key==="Escape"&&selectedId){e.preventDefault();e.stopPropagation();selectedId=null;render();return;}
    const dir={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
    if(dir&&selectedItem()){
      e.preventDefault();e.stopPropagation();
      const step=e.altKey?0.1:e.shiftKey?5:1;
      const sel=selectedItem();sel.x=round(sel.x+dir[0]*step);sel.y=round(sel.y+dir[1]*step);render();
    }
  });

  // Templates (settings only — compatible with legacy v1 records!)
  const storeKey="cyberprint_smart_templates_v1";
  function validTemplate(t){return t&&typeof t.name==="string"&&t.name.length>0&&t.name.length<=80&&[t.w,t.h,t.ox,t.oy].every(Number.isFinite)&&t.w>=1&&t.w<=210&&t.h>=1&&t.h<=297&&Math.abs(t.ox)<=20&&Math.abs(t.oy)<=20&&Number.isInteger(t.copies)&&t.copies>=1&&t.copies<=100&&["default","bw","color"].includes(t.color)&&[undefined,"default","glossy"].includes(t.media)&&[undefined,"default","high"].includes(t.quality)&&(t.gap===undefined||(Number.isFinite(t.gap)&&t.gap>=0&&t.gap<=20))&&(t.cut===undefined||typeof t.cut==="boolean")&&(t.unit===undefined||["mm","in"].includes(t.unit));}
  function readTemplates(){try{const arr=JSON.parse(localStorage.getItem(storeKey)||"[]");return Array.isArray(arr)?arr.filter(validTemplate).slice(0,100):[];}catch(e){return [];}}
  let templates=readTemplates();
  function refreshTemplates(selected=""){const sel=$("template");sel.replaceChildren(new Option("Select template",""));templates.forEach((t,i)=>sel.add(new Option(t.name,String(i))));sel.value=selected;}
  function persist(next,selected){try{localStorage.setItem(storeKey,JSON.stringify(next));templates=next;refreshTemplates(selected);status("Template saved.","ok");return true;}catch(e){status("Could not save: "+e.message,"err");return false;}}
  function selectedIndex(){return $("template").value===""?-1:Number($("template").value);}
  function snapshot(name){const [ox,oy]=offsets();return {...settings(),name,w,h,ox,oy,copies:$("copies").valueAsNumber,color:$("color").value,gap:gapMm(),cut:cutLines(),unit};}
  function namePrompt(initial=""){const name=prompt("Template name",initial);return name===null?null:name.trim().slice(0,80);}
  $("save").onclick=()=>{if(busy)return;const name=namePrompt();if(!name)return;if(templates.length>=100){status("Maximum 100 templates.","warn");return;}if(templates.some(t=>t.name.toLowerCase()===name.toLowerCase())){status("Name exists. Use Update.","warn");return;}const t=snapshot(name);if(!validTemplate(t)){status("Invalid template.","err");return;}persist([...templates,t],String(templates.length));};
  $("load").onclick=()=>{if(busy)return;const t=templates[selectedIndex()];if(!t)return;unit=t.unit||"mm";$("unit").value=unit;oxMm=t.ox;oyMm=t.oy;gapMmVal=t.gap!==undefined?t.gap:3;$("copies").value=t.copies;$("color").value=t.color;$("media").value=t.media||"default";$("quality").value=t.quality||"default";$("cut").checked=t.cut!==false;syncUnitUi();changePaper(t.w,t.h);render();check(true);};
  $("update").onclick=()=>{if(busy)return;const i=selectedIndex();if(i<0||!confirm("Replace template settings?"))return;const t=snapshot(templates[i].name);if(!validTemplate(t)){status("Invalid template.","err");return;}persist(templates.map((v,j)=>j===i?t:v),String(i));};
  $("rename").onclick=()=>{if(busy)return;const i=selectedIndex();if(i<0)return;const name=namePrompt(templates[i].name);if(!name||templates.some((t,j)=>j!==i&&t.name.toLowerCase()===name.toLowerCase()))return;persist(templates.map((v,j)=>j===i?{...v,name}:v),String(i));};
  $("delete").onclick=()=>{if(busy)return;const i=selectedIndex();if(i<0||!confirm("Delete "+templates[i].name+"?"))return;persist(templates.filter((v,j)=>j!==i),"");};
  refreshTemplates();

  // Fast JPEG/DCTDecode A4 PDF export (Flate fallback)
  async function printPDF(canvas,width,height,b,mono){
    let work=canvas,ownsWork=false;
    if(mono){
      work=document.createElement("canvas");work.width=canvas.width;work.height=canvas.height;
      const wctx=work.getContext("2d");wctx.fillStyle="#fff";wctx.fillRect(0,0,work.width,work.height);
      wctx.filter="grayscale(100%)";wctx.drawImage(canvas,0,0);ownsWork=true;
    }
    let data=null,filter="/DCTDecode",colorSpace="DeviceRGB";
    try{const jpgBlob=await new Promise(resolve=>work.toBlob(resolve,"image/jpeg",0.92));if(jpgBlob)data=new Uint8Array(await jpgBlob.arrayBuffer());}catch(_){}
    if(!data){
      filter="";colorSpace=mono?"DeviceGray":"DeviceRGB";
      const pixels=work.getContext("2d").getImageData(0,0,work.width,work.height).data;
      const bytes=new Uint8Array(mono?(pixels.length>>2):(pixels.length>>2)*3);
      for(let i=0,j=0;i<pixels.length;i+=4){
        const a2=pixels[i+3]/255,ia=1-a2;
        const r=Math.round(pixels[i]*a2+255*ia),g=Math.round(pixels[i+1]*a2+255*ia),bl=Math.round(pixels[i+2]*a2+255*ia);
        if(mono)bytes[j++]=Math.round(.299*r+.587*g+.114*bl);else{bytes[j++]=r;bytes[j++]=g;bytes[j++]=bl;}
      }
      const zip=typeof CompressionStream==="function";
      data=zip?new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer()):bytes;
      if(zip)filter="/FlateDecode";
    }
    const cw=work.width,ch=work.height;if(ownsWork)releaseCanvas(work);
    const pt=n=>(n*72/25.4).toFixed(5);
    const draw=`q ${pt(b.w)} 0 0 ${pt(b.h)} ${pt(b.x)} ${pt(height-b.y-b.h)} cm /Photo Do Q\n`;
    const parts=[],offsets2=[];let size=0;
    function add(part){parts.push(part);size+=part.length;}
    function obj(body){offsets2.push(size);add(offsets2.length+" 0 obj\n"+body);}
    add("%PDF-1.4\n");
    obj("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
    obj("<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");
    obj(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pt(width)} ${pt(height)}] /Resources << /XObject << /Photo 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`);
    obj(`<< /Type /XObject /Subtype /Image /Width ${cw} /Height ${ch} /ColorSpace /${colorSpace} /BitsPerComponent 8 ${filter?`/Filter ${filter}`:""} /Length ${data.length} >>\nstream\n`);
    add(data);add("\nendstream\nendobj\n");
    obj(`<< /Length ${draw.length} >>\nstream\n${draw}endstream\nendobj\n`);
    const start=size;add("xref\n0 6\n0000000000 65535 f \n");
    for(const offset of offsets2)add(String(offset).padStart(10,"0")+" 00000 n \n");
    add(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
    return new Blob(parts,{type:"application/pdf"});
  }
  function encodeImage(canvas){
    return new Promise((resolve,reject)=>canvas.toBlob(blob=>{
      if(!blob)return reject(Error("Image encoding failed"));
      const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(",")[1]);
      reader.onerror=()=>reject(reader.error);reader.readAsDataURL(blob);
    },"image/png"));
  }
  $("dialog").onclick=()=>{
    if(!items.length)return;
    printFrame?.remove();
    const frame2=printFrame=document.createElement("iframe");
    frame2.style.cssText="position:fixed;left:-10000px;top:0;width:210mm;height:297mm;border:0";
    frame2.title="A4 print layout";
    const cleanup=()=>{frame2.remove();if(printFrame===frame2)printFrame=null;};
    let composed=null;
    try{
      document.body.appendChild(frame2);
      const doc=frame2.contentDocument,win=frame2.contentWindow;
      const style=doc.createElement("style");
      style.textContent="@page{size:A4 portrait;margin:0}html,body{margin:0;padding:0}canvas{position:absolute;display:block;print-color-adjust:exact}";
      doc.head.appendChild(style);
      const pos=sheetPosition(),clip=cropToMargins()?printableClip(true):null;
      composed=renderComposedSheet({maxDim:2400,mono:$("color").value==="bw",clip});
      const b=composed.box;
      composed.canvas.style.cssText=`left:${pos.x+b.x}mm;top:${pos.y+b.y}mm;width:${b.w}mm;height:${b.h}mm`;
      doc.body.appendChild(composed.canvas);
      showNote("export-note","Print at 100% scale, Margins: None.");
      win.addEventListener("afterprint",()=>setTimeout(cleanup,0),{once:true});
      setTimeout(cleanup,120000);
      requestAnimationFrame(()=>requestAnimationFrame(()=>{try{win.print();}catch(_){cleanup();}}));
    }catch(e){if(composed?.canvas)releaseCanvas(composed.canvas);cleanup();showNote("export-note","Use Download PDF instead.");}
  };
  $("download").onclick=async()=>{
    if(!items.length)return;
    $("download").disabled=true;
    let composed=null;
    try{
      const pos=sheetPosition(),clip=cropToMargins()?printableClip(true):null;
      composed=renderComposedSheet({maxDim:2400,mono:$("color").value==="bw",clip});
      const b=composed.box;
      const blob=await printPDF(composed.canvas,210,297,{x:pos.x+b.x,y:pos.y+b.y,w:b.w,h:b.h},$("color").value==="bw");
      const link=document.createElement("a");
      link.href=URL.createObjectURL(blob);link.download=`CyberPrint-A4-${w}x${h}mm.pdf`;
      link.click();setTimeout(()=>URL.revokeObjectURL(link.href),60000);
      showNote("export-note","Saved A4 PDF. Print at 100%.");
    }catch(e){showNote("export-note","PDF failed: "+e.message);}
    finally{if(composed?.canvas)releaseCanvas(composed.canvas);$("download").disabled=items.length===0;}
  };
  function a4Guide(width,height,margins){
    const W=Math.round(width*10),H=Math.round(height*10);
    const left=Math.ceil(margins.left*10),top=Math.ceil(margins.top*10);
    const right=2100-Math.ceil(margins.right*10),bottom=2970-Math.ceil(margins.bottom*10);
    const X=Math.round((2100-W)/2),Y=Math.round((2970-H)/2);
    const x=clamp(X,left+1,right-W-1),y=clamp(Y,top+1,bottom-H-1);
    if(!(right-left>=W+2&&bottom-top>=H+2))throw Error("Outside marks do not fit within A4 margins.");
    const canvas=document.createElement("canvas");canvas.width=W+2;canvas.height=H+2;
    const ctx=canvas.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,W+2,H+2);ctx.fillStyle="#d9d9d9";
    const arm=Math.min(20,Math.floor(Math.min(W,H)/3));
    for(const i of [0,W+1])for(const j of [0,H+1]){ctx.fillRect(i?i-arm+1:0,j,arm,1);ctx.fillRect(i,j?j-arm+1:0,1,arm);}
    return {canvas,x_mm:(x-1)/10,y_mm:(y-1)/10,doc_width_mm:(W+2)/10,doc_height_mm:(H+2)/10};
  }
  $("test").onclick=async()=>{
    if(busy)return;
    const width=w,height=h,rev=revision,paper={width_mm:210,height_mm:297,color_mode:"default"};
    busy=true;render();showNote("test-note","Checking A4 margins…");
    let submitted=false;
    try{
      const {margins}=await api("capabilities",paper);
      if(!modal.open||rev!==revision){showNote("test-note","Cancelled.");return;}
      const {canvas,...box}=a4Guide(width,height,margins);
      if(!confirm(`Load one A4 sheet. Print 4 faint marks outside ${width} × ${height} mm?`)){showNote("test-note","Cancelled.");return;}
      const image=await encodeImage(canvas);
      if(!modal.open||rev!==revision){showNote("test-note","Cancelled.");return;}
      submitted=true;await api("print",{...paper,...box,image,copies:1});
      showNote("test-note",`A4 test sent · ${width} × ${height} mm`);
    }catch(e){showNote("test-note",(submitted?"Check spooler. ":"Stopped. ")+e.message);}
    finally{busy=false;$("test").disabled=false;$("print").disabled=!canPrint();}
  };
  $("print").onclick=async()=>{
    if(!canPrint())return;
    const copies=$("copies").valueAsNumber,color_mode=$("color").value;
    const mode=$("color").selectedOptions[0].text;
    const willCrop=anyOverflow()&&cropToMargins();
    if(!confirm(`Print ${copies} ${copies===1?"sheet":"sheets"} (${items.length} ${items.length===1?"item":"items"}${willCrop?" · cropped":""}) · ${mode} · on ${fmtSize(w,h)}?`))return;
    busy=true;render();status("Sending to printer…","");
    let composed=null;
    try{
      const clip=printableClip(false)||{left:0,top:0,right:w,bottom:h};
      composed=renderComposedSheet({maxDim:2400,mono:color_mode==="bw",clip});
      const b=composed.box;
      const out=await api("print",{...settings(),copies,color_mode,width_mm:w,height_mm:h,x_mm:b.x,y_mm:b.y,doc_width_mm:b.w,doc_height_mm:b.h,image:await encodeImage(composed.canvas)});
      status(out.message||"Sent to printer.","ok");
    }catch(e){status("Print failed: "+e.message,"err");if(e.suggestions?.length){m=null;capKey="";showSuggestions(e.suggestions);}}
    finally{if(composed?.canvas)releaseCanvas(composed.canvas);busy=false;$("test").disabled=false;$("print").disabled=!canPrint();}
  };
  $("close").onclick=()=>modal.close();
  modal.addEventListener("close",()=>{
    printFrame?.remove();printFrame=null;
    if(frame){cancelAnimationFrame(frame);frame=0;}
    if(renderTask){try{renderTask.cancel();}catch(_){}renderTask=null;}
    ++loadId;++revision;drag=null;snapGuides=[];stageView="canvas";zoom=1;
    clearSheet();oxMm=0;oyMm=0;gapMmVal=3;$("cut").checked=true;$("crop-margins").checked=true;$("copies").value="1";
    showNote("export-note","");showNote("test-note","");showSuggestions([]);marginsCache.clear();clearTimeout(timer);
    m=null;capKey="";syncUnitUi();render();
  });
  return {open(){if(!modal.open){modal.showModal();syncUnitUi();render();check();}},close(){if(modal.open)modal.close();}};
}
window.installSmartPaper = installSmartPaper;
