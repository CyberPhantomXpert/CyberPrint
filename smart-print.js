'use strict';
function smartPaperGeometry(w,h,x,y,dw,dh,ox,oy,m){
  const box={x:x+ox,y:y+oy,w:dw,h:dh};
  const valid=[w,h,x,y,dw,dh,ox,oy].every(Number.isFinite)&&w>0&&h>0&&dw>0&&dh>0;
  return {box,inside:valid&&!!m&&box.x>=m.left-0.001&&box.y>=m.top-0.001&&box.x+dw<=w-m.right+0.001&&box.y+dh<=h-m.bottom+0.001};
}
function installSmartPaper(getSession){
  const $=id=>document.getElementById("spp-"+id);
  const modal=document.createElement("dialog");
  modal.className="rounded-2xl bg-slate-900 text-slate-100 border border-slate-700 p-4 w-[min(95vw,850px)] max-h-[90vh] overflow-auto";
  modal.innerHTML=`<div class="flex justify-between items-center mb-3"><h2 class="font-bold text-lg">Smart Paper Print</h2><button id="spp-close" type="button" class="px-3 py-1 bg-slate-700 rounded">Close</button></div>
  <div class="flex flex-wrap gap-3 items-end text-sm">
  <label>Paper width (mm)<input id="spp-w" type="number" min="1" max="210" step=".1" value="100" class="block w-28 bg-slate-800 rounded p-2"></label>
  <label>Paper height (mm)<input id="spp-h" type="number" min="1" max="297" step=".1" value="150" class="block w-28 bg-slate-800 rounded p-2"></label>
  <label>Image / PDF<input id="spp-file" type="file" accept="image/png,image/jpeg,image/bmp,application/pdf,.pdf" class="block max-w-full text-xs"></label>
  <label id="spp-page-label" hidden>PDF page<input id="spp-page" type="number" min="1" value="1" class="block w-20 bg-slate-800 rounded p-2"></label>
  </div>
  <p class="text-xs text-slate-400 my-2">Drag the dark corner to resize paper, or drag outside the white paper to draw a new size. Use a ruler for exact measurements. Flat rectangular paper only.</p>
  <div class="grid grid-cols-2 md:grid-cols-3 gap-3 text-center text-xs">
  <div>A4 comparison<canvas id="spp-a4" width="420" height="594" style="width:100%;max-width:210px;touch-action:none;margin:auto;display:block"></canvas></div>
  <div>Final print preview<canvas id="spp-preview" tabindex="0" aria-label="Document position" width="420" height="594" style="width:100%;max-width:300px;touch-action:none;margin:auto;display:block"></canvas><span id="spp-size"></span></div>
  <div>A4 · PDF &amp; Print Dialog<canvas id="spp-output" tabindex="0" aria-label="A4 position" width="420" height="594" style="width:100%;max-width:210px;display:block;margin:auto"></canvas><span id="spp-coords"></span></div></div>
  <div class="flex flex-wrap items-center gap-2 text-sm my-2">
  <label>Move <select id="spp-target" class="bg-slate-800 rounded p-2"><option value="sheet">A4 layout (PDF / Dialog)</option><option value="doc">Document (all outputs)</option></select></label>
  <div id="spp-grid" role="group" aria-label="Position" style="display:grid;grid-template-columns:repeat(3,34px);gap:3px"></div>
  <span class="text-xs">Choose a position or click a preview.<br>Arrows 1 mm · Shift 5 mm · Alt 0.1 mm</span></div>
  <p class="text-xs text-slate-400 my-2">Drag the document in preview to move it. Drag its dark bottom-right handle to resize proportionally.</p>
  <div class="flex flex-wrap gap-2 text-sm items-end">
  <button id="spp-rotate" type="button" class="bg-slate-700 rounded p-2">Rotate 90°</button><button id="spp-fit" type="button" class="bg-slate-700 rounded p-2">Fit</button>
  <label>X offset (mm)<input id="spp-ox" type="number" step=".1" min="-20" max="20" value="0" class="block w-24 bg-slate-800 rounded p-2"></label>
  <label>Y offset (mm)<input id="spp-oy" type="number" step=".1" min="-20" max="20" value="0" class="block w-24 bg-slate-800 rounded p-2"></label>
  <label>Document width (mm)<input id="spp-dw" type="number" min=".1" step=".1" class="block w-28 bg-slate-800 rounded p-2"></label>
  </div><div class="flex flex-wrap gap-2 text-sm items-end mt-3">
  <label>Copies<input id="spp-copies" type="number" min="1" max="100" step="1" required value="1" class="block w-20 bg-slate-800 rounded p-2"></label>
  <button id="spp-photo" type="button" class="bg-slate-700 rounded p-2">Photo Print · Glossy + High + Colour</button>
  <button id="spp-driver" type="button" class="bg-slate-700 rounded p-2">Use Windows Photo Settings</button>
  <label>Paper type<select id="spp-media" class="block bg-slate-800 rounded p-2"><option value="default">Printer default</option><option value="glossy">Glossy Photo Paper</option></select></label>
  <label>Quality<select id="spp-quality" class="block bg-slate-800 rounded p-2"><option value="default">Printer default</option><option value="high">High</option></select></label>
  <label>Colour<select id="spp-color" class="block bg-slate-800 rounded p-2">
    <option value="default">Printer default</option><option value="bw">Black &amp; White</option><option value="color">Colour</option>
  </select></label>
  <button id="spp-check" type="button" class="bg-slate-700 rounded p-2">Check printer</button>
  <button id="spp-test" type="button" class="bg-slate-700 rounded p-2 disabled:opacity-40">Test Print (A4)</button>
  <button id="spp-print" type="button" disabled class="bg-blue-600 disabled:opacity-40 rounded p-2 font-bold">Print</button>
  <button id="spp-dialog" type="button" disabled class="bg-slate-700 rounded p-2 disabled:opacity-40">Print Dialog</button></div>
  <button type="button" class="mt-2 bg-slate-700 rounded p-2 disabled:opacity-40" disabled id="spp-download">Download A4 PDF</button>
  <div id="spp-export-note" role="status" class="text-sm">A4 · Uses A4 preview position · Print at 100%</div>
  <div id="spp-test-note" role="status" class="text-sm mt-2">A4 test · Four faint outside marks only · Centred where possible</div>
  <div class="mt-3 border border-slate-700 rounded p-3 space-y-2"><b class="text-sm">Saved templates</b><div class="flex flex-wrap gap-2 items-center text-sm"><select id="spp-template" aria-label="Saved templates" class="bg-slate-800 rounded p-2"><option value="">Select template</option></select><button id="spp-load" class="bg-slate-700 rounded p-2" type="button">Load</button><button id="spp-save" class="bg-slate-700 rounded p-2" type="button">Save as template</button><button id="spp-update" class="bg-slate-700 rounded p-2" type="button">Update</button><button id="spp-rename" class="bg-slate-700 rounded p-2" type="button">Rename</button><button id="spp-delete" class="bg-slate-700 rounded p-2" type="button">Delete</button></div><p class="text-xs text-slate-400">Settings only, stored in this browser. No customer document is saved.</p></div>
  <p id="spp-status" role="status" class="text-sm mt-3"></p><div id="spp-suggestions" class="flex flex-wrap gap-2 mt-2" hidden></div>`;
  document.body.appendChild(modal);
  const a=$("a4"),p=$("preview"),ac=a.getContext("2d"),pc=p.getContext("2d");
  let w=100,h=150,x=5,y=5,dw=0,dh=0,source=null,asset=null,pdf=null,m=null,capKey="",timer=0,revision=0,busy=false,drag=null,loadId=0;
  let rotation=0,pendingTemplate=null;
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  const round=v=>Math.round(v*10)/10;
  const local=()=>location.protocol==="http:"&&["127.0.0.1","localhost"].includes(location.hostname);
  const base=()=>local()?location.origin:"http://127.0.0.1:8085";
  const status=t=>{$("status").textContent=t;};
  const offsets=()=>[Number($("ox").value),Number($("oy").value)];
  const settings=()=>({media:$("media").value,quality:$("quality").value});
  const key=()=>JSON.stringify([w,h,$("color").value,settings()]);
  function layout(){return smartPaperGeometry(w,h,x,y,dw,dh,...offsets(),capKey===key()?m:null);}
  const output=$("output"),target=$("target"),grid=$("grid");
  let anchor=1,shiftX=0,shiftY=0;
  function sheetPosition(){
    return {x:clamp((210-w)*(anchor%3)/2+shiftX,0,210-w),
            y:clamp((297-h)*Math.floor(anchor/3)/2+shiftY,0,297-h)};
  }
  function drawOutput(){
    const pos=sheetPosition(),b=layout().box,c=output.getContext("2d");
    c.fillStyle="#fff";c.fillRect(0,0,420,594);
    paint(c,2,pos.x*2,pos.y*2,false);
    c.strokeStyle="#737373";c.strokeRect(pos.x*2,pos.y*2,w*2,h*2);
    $("coords").textContent=asset?"Left "+round(pos.x+b.x)+" · Top "+round(pos.y+b.y)+" mm":"";
  }
  function movePosition(index,dx=0,dy=0){
    if(busy)return;
    const preset=index!==null;
    if(target.value==="sheet"){
      if(preset){anchor=index;shiftX=shiftY=0;}
      else{
        const pos=sheetPosition(),ax=(210-w)*(anchor%3)/2,ay=(297-h)*Math.floor(anchor/3)/2;
        shiftX=clamp(pos.x+dx,0,210-w)-ax;
        shiftY=clamp(pos.y+dy,0,297-h)-ay;
      }
    }else{
      if(!asset)return;
      const margin=m&&capKey===key()?m:{left:0,right:0,top:0,bottom:0};
      const freeX=w-margin.left-margin.right-dw,freeY=h-margin.top-margin.bottom-dh;
      if(freeX<-.001||freeY<-.001){status("Use Fit before positioning the document.");return;}
      const [ox,oy]=offsets(),b=layout().box;
      x=(preset?margin.left+freeX*(index%3)/2:clamp(b.x+dx,margin.left,margin.left+freeX))-ox;
      y=(preset?margin.top+freeY*Math.floor(index/3)/2:clamp(b.y+dy,margin.top,margin.top+freeY))-oy;
    }
    render();
  }
  const names=["Top left","Top centre","Top right","Middle left","Centre","Middle right","Bottom left","Bottom centre","Bottom right"];
  names.forEach((name,i)=>{
    const button=document.createElement("button");
    button.type="button";button.title=name;button.setAttribute("aria-label",name);
    button.textContent="↖↑↗←●→↙↓↘"[i];button.className="bg-slate-700 rounded";
    button.style.height="30px";button.onclick=()=>{button.focus({preventScroll:true});movePosition(i);};
    grid.appendChild(button);
  });
  for(const el of [output,p,grid]){
    if(el!==grid)el.addEventListener("focus",()=>{target.value=el===p?"doc":"sheet";});
    el.addEventListener("keydown",e=>{
      const dir={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
      if(!dir||e.ctrlKey||e.metaKey)return;
      e.preventDefault();e.stopPropagation();
      const step=e.altKey ? 0.1 : e.shiftKey?5:1;
      movePosition(null,dir[0]*step,dir[1]*step);
    });
  }
  target.onchange=()=>{(target.value==="doc"?p:output).focus({preventScroll:true});};
  modal.addEventListener("close",()=>{anchor=1;shiftX=shiftY=0;target.value="sheet";});
  function paint(ctx,s,ox,oy,showHandle){
    ctx.save();ctx.translate(ox,oy);ctx.scale(s,s);
    ctx.fillStyle="#fff";ctx.fillRect(0,0,w,h);
    if(ctx.canvas!==output&&m&&capKey===key()){
      ctx.fillStyle="#fee2e2";ctx.fillRect(0,0,w,h);
      ctx.fillStyle="#fff";ctx.fillRect(m.left,m.top,w-m.left-m.right,h-m.top-m.bottom);
      ctx.strokeStyle="#16a34a";ctx.lineWidth=1/s;ctx.setLineDash([4/s,3/s]);
      ctx.strokeRect(m.left,m.top,w-m.left-m.right,h-m.top-m.bottom);ctx.setLineDash([]);
    }
    if(asset){
      const b=layout().box;ctx.save();ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip();
      if($("color").value==="bw")ctx.filter="grayscale(100%)";
      ctx.drawImage(asset,b.x,b.y,dw,dh);ctx.restore();
      if(showHandle){ctx.strokeStyle=layout().inside?"#444444":"#dc2626";ctx.lineWidth=1.5/s;ctx.strokeRect(b.x,b.y,dw,dh);ctx.fillStyle="#444444";ctx.fillRect(b.x+dw-4/s,b.y+dh-4/s,8/s,8/s);}
    }
    ctx.restore();
  }
  let frame=0;
  function scheduleRender(){
    if(!frame)frame=requestAnimationFrame(()=>{frame=0;render();});
  }
  function canPrint(){
    return !busy && asset && layout().inside && $("copies").validity.valid && offsets().every(v=>Math.abs(v)<=20);
  }
  $("copies").oninput=()=>{$("print").disabled=!canPrint();};
  for(const id of ["color","media","quality"])$(id).onchange=()=>check();
  $("driver").onclick=()=>{
    if(busy||!confirm("In Windows Printing Preferences for this printer, select Glossy Photo Paper and High quality, then Apply. Use those defaults for paper type and quality? The app cannot verify those choices."))return;
    $("media").value="default";$("quality").value="default";$("color").value="color";
    check(true);
  };
  $("photo").onclick=()=>{
    $("media").value="glossy";$("quality").value="high";$("color").value="color";check(true);
  };
  function render(){
    $("dialog").disabled=!asset;
    $("download").disabled=!asset;
    $("test").disabled=busy;
    drawOutput();
    ac.fillStyle="#a3a3a3";ac.fillRect(0,0,a.width,a.height);paint(ac,2,0,0,false);
    ac.strokeStyle="#444444";ac.lineWidth=2;ac.strokeRect(0,0,w*2,h*2);ac.fillStyle="#444444";ac.fillRect(w*2-10,h*2-10,10,10);
    pc.fillStyle="#737373";pc.fillRect(0,0,p.width,p.height);
    const s=Math.min((p.width-20)/w,(p.height-20)/h);paint(pc,s,10,10,true);
    $("size").textContent=`${w} × ${h} mm · ${(w*h/62370*100).toFixed(1)}% of A4`;
    $("dw").value=asset?round(dw):"";
    $("print").disabled=!canPrint();
    if(m&&capKey===key()&&!busy)status(asset?(layout().inside?"Ready — driver-verified margins.":"Warning: document exceeds printable margins."):"Printer verified. Import a document.");
  }
  function fit(){
    if(!asset)return;
    const c=m&&capKey===key()?m:{left:3,right:3,top:3,bottom:3};
    const aw=w-c.left-c.right,ah=h-c.top-c.bottom;if(aw<=0||ah<=0)return;
    const s=Math.min(aw/asset.width,ah/asset.height);dw=asset.width*s;dh=asset.height*s;
    const [ox,oy]=offsets();x=c.left-ox+(aw-dw)/2;y=c.top-oy+(ah-dh)/2;render();
  }
  async function api(path,data){
    const session=await getSession();if(!session?.access_token)throw Error("Sign in as operator.");
    const res=await fetch(base()+"/api/smart-paper/"+path,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+session.access_token},body:JSON.stringify(data),cache:"no-store"});
    const out=await res.json();if(!res.ok||!out.ok){const err=Error(out.error||"Printer request failed");err.suggestions=out.suggestions;throw err;}return out;
  }
  function showSuggestions(items){
    const el=$("suggestions");el.replaceChildren();el.hidden=true;
    if(!Array.isArray(items))return;
    for(const c of items){
      const nw=c.width_mm,nh=c.height_mm;
      if(!Number.isFinite(nw)||!Number.isFinite(nh)||nw<1||nw>210||nh<1||nh>297||(nw===w&&nh===h))continue;
      const b=document.createElement("button");b.type="button";b.className="bg-slate-700 rounded p-2 text-sm";b.textContent="Try "+nw+" × "+nh+" mm";
      b.onclick=()=>{if(busy)return;changePaper(nw,nh);check(true);};el.appendChild(b);el.hidden=false;
    }
    if(!el.hidden){const note=document.createElement("p");note.className="text-xs text-slate-400 w-full";note.textContent="Driver-reported alternatives. Load matching physical paper and verify again before printing.";el.prepend(note);}
  }
  const marginsCache=new Map();
  async function check(force=false){
    clearTimeout(timer);showSuggestions([]);const rev=++revision, k=key();m=null;capKey="";render();status("Checking printer dimensions and margins…");
    try{
      const cached=marginsCache.get(k);
      if(!force && cached && performance.now()<cached.until){
        m=cached.margins;
      }else{
        const out=await api("capabilities",{...settings(),color_mode:$("color").value,width_mm:w,height_mm:h});
        if(rev!==revision||k!==key())return;
        if(($("media").value!=="default"||$("quality").value!=="default")&&!out.photo_settings)
          throw Error("Update and restart the Windows print agent for photo settings.");
        m=out.margins;
        if(marginsCache.size>=32)marginsCache.delete(marginsCache.keys().next().value);
        marginsCache.set(k,{margins:m,until:performance.now()+30000});
      }
      capKey=k;render();
    }
    catch(e){if(rev===revision){status("Printer not verified: "+(/Glossy not confirmed|High quality not confirmed/i.test(e.message)?"Driver could not confirm photo settings. Choose Use Windows Photo Settings or download the A4 PDF.":e.message));render();showSuggestions(e.suggestions);}}
  }
  function changePaper(nw,nh){
    if(!Number.isFinite(nw)||!Number.isFinite(nh))return;
    shiftX=shiftY=0;
    w=round(clamp(nw,1,210));h=round(clamp(nh,1,297));$("w").value=w;$("h").value=h;
    ++revision;showSuggestions([]);m=null;capKey="";status("Paper changed — checking printer…");scheduleRender();clearTimeout(timer);
    if(drag?.type!=="paper")timer=setTimeout(check,180);
  }
  for(const id of ["w","h"]){$(id).addEventListener("change",()=>changePaper(Number($("w").value),Number($("h").value)));}
  for(const id of ["ox","oy"])$(id).addEventListener("input",render);
  $("dw").addEventListener("change",()=>{const v=Number($("dw").value);if(asset&&v>0&&v<=420){dw=v;dh=v*asset.height/asset.width;}render();});
  function pt(e,c){const b=c.getBoundingClientRect();return [(e.clientX-b.left)*c.width/b.width,(e.clientY-b.top)*c.height/b.height];}
  a.addEventListener("pointerdown",e=>{if(busy)return;const [px,py]=pt(e,a);a.setPointerCapture(e.pointerId);drag={type:"paper",id:e.pointerId};changePaper(px/2,py/2);});
  a.addEventListener("pointermove",e=>{if(drag?.type==="paper"&&drag.id===e.pointerId){const [px,py]=pt(e,a);changePaper(px/2,py/2);}});
  function previewPoint(e){const [px,py]=pt(e,p),s=Math.min((p.width-20)/w,(p.height-20)/h);return [(px-10)/s,(py-10)/s,8/s];}
  p.addEventListener("pointerdown",e=>{if(!asset||busy)return;const [px,py,t]=previewPoint(e),b=layout().box;
    if(Math.abs(px-b.x-dw)<=t&&Math.abs(py-b.y-dh)<=t){drag={type:"resize",id:e.pointerId};}
    else if(px>=b.x&&px<=b.x+dw&&py>=b.y&&py<=b.y+dh){drag={type:"move",id:e.pointerId,dx:px-x,dy:py-y};}else return;p.setPointerCapture(e.pointerId);
  });
  p.addEventListener("pointermove",e=>{if(!drag||drag.id!==e.pointerId||!asset)return;const [px,py]=previewPoint(e);if(drag.type==="move"){x=round(px-drag.dx);y=round(py-drag.dy);}else if(drag.type==="resize"){dw=clamp(px-layout().box.x,.1,420);dh=dw*asset.height/asset.width;}else return;scheduleRender();});
  for(const c of [a,p])for(const ev of ["pointerup","pointercancel","lostpointercapture"])c.addEventListener(ev,e=>{
    if(drag?.id!==e.pointerId)return;
    const paper=drag.type==="paper";drag=null;
    if(paper)check();
  });
  function rotated(c,turns){
    if(!turns)return c;
    const out=document.createElement("canvas");out.width=turns%2?c.height:c.width;out.height=turns%2?c.width:c.height;
    const ctx=out.getContext("2d");ctx.translate(out.width/2,out.height/2);ctx.rotate(turns*Math.PI/2);ctx.drawImage(c,-c.width/2,-c.height/2);return out;
  }
  function applyLayout(t){
    rotation=t.rotation||0;if(!source)return;
    asset=rotated(source,rotation);
    if(t.dw>0){dw=t.dw;dh=dw*asset.height/asset.width;x=t.x;y=t.y;}else fit();
  }
  function setAsset(c){source=c;asset=c;rotation=0;if(pendingTemplate){applyLayout(pendingTemplate);}else fit();render();}
  async function pdfPage(n,expected){
    const page=await pdf.getPage(n),v=page.getViewport({scale:1}),scale=Math.min(3,2400/Math.max(v.width,v.height)),vp=page.getViewport({scale});
    const c=document.createElement("canvas");c.width=Math.ceil(vp.width);c.height=Math.ceil(vp.height);await page.render({canvasContext:c.getContext("2d"),viewport:vp}).promise;
    if(expected!==loadId)return;setAsset(c);
  }
  $("file").addEventListener("change",async()=>{
    const id=++loadId,f=$("file").files[0];asset=null;source=null;pdf=null;$("page-label").hidden=true;render();if(!f)return;
    try{if(f.size>20*1024*1024)throw Error("Choose a file below 20 MB.");
      if(f.type==="application/pdf"||/\.pdf$/i.test(f.name)){
        if(!window.pdfjsLib)throw Error("PDF.js unavailable");pdfjsLib.GlobalWorkerOptions.workerSrc ||= "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
        const doc=await pdfjsLib.getDocument({data:await f.arrayBuffer()}).promise;if(id!==loadId){doc.destroy();return;}pdf=doc;$("page").max=pdf.numPages;$("page").value=1;$("page-label").hidden=false;await pdfPage(1,id);
      }else{const bmp=await createImageBitmap(f);if(id!==loadId){bmp.close();return;}const c=document.createElement("canvas"),s=Math.min(1,2400/Math.max(bmp.width,bmp.height));c.width=Math.max(1,Math.round(bmp.width*s));c.height=Math.max(1,Math.round(bmp.height*s));const cx=c.getContext("2d");cx.fillStyle="#fff";cx.fillRect(0,0,c.width,c.height);cx.drawImage(bmp,0,0,c.width,c.height);bmp.close();setAsset(c);}
    }catch(e){if(id===loadId)status("Import failed: "+e.message);}
  });
  $("page").addEventListener("change",async()=>{if(!pdf)return;const id=++loadId;asset=null;render();try{await pdfPage(clamp(Number($("page").value)||1,1,pdf.numPages),id);}catch(e){status(e.message);}});
  $("rotate").onclick=()=>{if(!asset||busy)return;rotation=(rotation+1)%4;asset=rotated(source,rotation);[dw,dh]=[dh,dw];render();};
  $("fit").onclick=fit;$("check").onclick=()=>check(true);
  const storeKey="cyberprint_smart_templates_v1";
  function validTemplate(t){return t&&typeof t.name==="string"&&t.name.length>0&&t.name.length<=80&&[t.w,t.h,t.x,t.y,t.dw,t.ox,t.oy].every(Number.isFinite)&&t.w>=1&&t.w<=210&&t.h>=1&&t.h<=297&&t.dw>=0&&t.dw<=420&&Math.abs(t.ox)<=20&&Math.abs(t.oy)<=20&&Number.isInteger(t.rotation)&&t.rotation>=0&&t.rotation<=3&&Number.isInteger(t.copies)&&t.copies>=1&&t.copies<=100&&["default","bw","color"].includes(t.color)&&[undefined,"default","glossy"].includes(t.media)&&[undefined,"default","high"].includes(t.quality);}
  function readTemplates(){try{const arr=JSON.parse(localStorage.getItem(storeKey)||"[]");return Array.isArray(arr)?arr.filter(validTemplate).slice(0,100):[];}catch(e){return [];}}
  let templates=readTemplates();
  function refreshTemplates(selected=""){
    const sel=$("template");sel.replaceChildren(new Option("Select template",""));
    templates.forEach((t,i)=>sel.add(new Option(t.name,String(i))));
    sel.value=selected;
  }
  function persist(next,selected){try{localStorage.setItem(storeKey,JSON.stringify(next));templates=next;refreshTemplates(selected);status("Templates saved.");return true;}catch(e){status("Could not save templates: "+e.message);return false;}}
  function selectedIndex(){return $("template").value===""?-1:Number($("template").value);}
  function snapshot(name){const [ox,oy]=offsets();return {...settings(),name,w,h,x,y,dw:asset?dw:(pendingTemplate?.dw||0),ox,oy,rotation:asset?rotation:(pendingTemplate?.rotation||0),copies:$("copies").valueAsNumber,color:$("color").value};}
  function namePrompt(initial=""){const name=prompt("Template name",initial);return name===null?null:name.trim().slice(0,80);}
  $("save").onclick=()=>{if(busy)return;const name=namePrompt();if(!name)return;if(templates.length>=100){status("Maximum 100 templates.");return;}if(templates.some(t=>t.name.toLowerCase()===name.toLowerCase())){status("Template name already exists. Use Update or another name.");return;}const t=snapshot(name);if(!validTemplate(t)){status("Invalid template settings.");return;}persist([...templates,t],String(templates.length));};
  $("load").onclick=()=>{if(busy)return;const t=templates[selectedIndex()];if(!t)return;pendingTemplate={...t};$("ox").value=t.ox;$("oy").value=t.oy;$("copies").value=t.copies;$("color").value=t.color;$("media").value=t.media||"default";$("quality").value=t.quality||"default";changePaper(t.w,t.h);x=t.x;y=t.y;applyLayout(t);render();check(true);};
  $("update").onclick=()=>{if(busy)return;const i=selectedIndex();if(i<0||!confirm("Replace the selected template settings?"))return;const t=snapshot(templates[i].name);if(!validTemplate(t)){status("Invalid template settings.");return;}persist(templates.map((v,j)=>j===i?t:v),String(i));};
  $("rename").onclick=()=>{if(busy)return;const i=selectedIndex();if(i<0)return;const name=namePrompt(templates[i].name);if(!name||templates.some((t,j)=>j!==i&&t.name.toLowerCase()===name.toLowerCase()))return;persist(templates.map((v,j)=>j===i?{...v,name}:v),String(i));};
  $("delete").onclick=()=>{if(busy)return;const i=selectedIndex();if(i<0||!confirm("Delete "+templates[i].name+"?"))return;persist(templates.filter((v,j)=>j!==i),"");};
  refreshTemplates();
  // One raster page, preserving the preview's physical placement without guides.
  async function printPDF(canvas,width,height,b,mono){
    const pixels=canvas.getContext("2d").getImageData(0,0,canvas.width,canvas.height).data;
    const bytes=new Uint8Array(pixels.length/4*(mono?1:3));
    for(let i=0,j=0;i<pixels.length;i+=4){
      const alpha=pixels[i+3]/255;
      const channel=k=>Math.round(255+(pixels[i+k]-255)*alpha);
      if(mono)bytes[j++]=Math.round(.299*channel(0)+.587*channel(1)+.114*channel(2));
      else for(let k=0;k<3;k++)bytes[j++]=channel(k);
    }
    const zip=typeof CompressionStream==="function";
    const data=zip?new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer()):bytes;
    const pt=n=>(n*72/25.4).toFixed(5);
    const draw=`q ${pt(b.w)} 0 0 ${pt(b.h)} ${pt(b.x)} ${pt(height-b.y-b.h)} cm /Photo Do Q\n`;
    const parts=[],offsets=[];
    let size=0;
    function add(part){parts.push(part);size+=part.length;}
    function obj(body){offsets.push(size);add(offsets.length+" 0 obj\n"+body);}
    add("%PDF-1.4\n");
    obj("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
    obj("<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");
    obj(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pt(width)} ${pt(height)}] /Resources << /XObject << /Photo 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`);
    obj(`<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /${mono?"DeviceGray":"DeviceRGB"} /BitsPerComponent 8 ${zip?"/Filter /FlateDecode":""} /Length ${data.length} >>\nstream\n`);
    add(data);add("\nendstream\nendobj\n");
    obj(`<< /Length ${draw.length} >>\nstream\n${draw}endstream\nendobj\n`);
    const start=size;
    add("xref\n0 6\n0000000000 65535 f \n");
    for(const offset of offsets)add(String(offset).padStart(10,"0")+" 00000 n \n");
    add(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
    return new Blob(parts,{type:"application/pdf"});
  }
  function a4Layout(){
    if(!asset)return null;
    const g=smartPaperGeometry(w,h,x,y,dw,dh,...offsets(),{left:0,right:0,top:0,bottom:0});
    if(!g.inside){
      $("export-note").textContent="Document extends beyond the paper. Use Fit first.";
      return null;
    }
    const pos=sheetPosition();
    return {...g.box,x:pos.x+g.box.x,y:pos.y+g.box.y};
  }
  let printFrame=null;
  $("dialog").onclick=()=>{
    const b=a4Layout();
    if(!b)return;
    const note=$("export-note");
    printFrame?.remove();
    const frame=printFrame=document.createElement("iframe");
    frame.style.cssText="position:fixed;left:-10000px;top:0;width:210mm;height:297mm;border:0";
    frame.title="A4 print layout";
    const cleanup=()=>{frame.remove();if(printFrame===frame)printFrame=null;};
    try{
      document.body.appendChild(frame);
      const doc=frame.contentDocument,win=frame.contentWindow;
      const style=doc.createElement("style");
      style.textContent="@page{size:A4 portrait;margin:0}html,body{margin:0;padding:0}canvas{position:absolute;display:block;print-color-adjust:exact}";
      doc.head.appendChild(style);
      const canvas=doc.createElement("canvas");
      canvas.width=asset.width;canvas.height=asset.height;
      canvas.style.cssText=`left:${b.x}mm;top:${b.y}mm;width:${b.w}mm;height:${b.h}mm`;
      const ctx=canvas.getContext("2d");
      if($("color").value==="bw")ctx.filter="grayscale(100%)";
      ctx.drawImage(asset,0,0);
      doc.body.appendChild(canvas);
      note.textContent="A4 · Scale 100% · Margins None. Choose copies and photo settings in the print dialog.";
      win.addEventListener("afterprint",()=>setTimeout(cleanup,0),{once:true});
      win.print();
    }catch(e){cleanup();note.textContent="Could not open print dialog. Download the A4 PDF instead.";}
  };
  modal.addEventListener("close",()=>{printFrame?.remove();printFrame=null;});
  $("download").onclick=async()=>{
    const placement=a4Layout();
    if(!placement)return;
    const note=$("export-note"),width=w,height=h;
    $("download").disabled=true;
    try{
      const blob=await printPDF(asset,210,297,placement,$("color").value==="bw");
      const link=document.createElement("a");
      link.href=URL.createObjectURL(blob);link.download=`CyberPrint-A4-${width}x${height}mm.pdf`;
      link.click();setTimeout(()=>URL.revokeObjectURL(link.href),60000);
      note.textContent="A4 layout exported. Print at Actual Size (100%). Set media and quality in the print dialog.";
    }catch(e){note.textContent="PDF export failed: "+e.message;}
    finally{$("download").disabled=!asset;}
  };
  function encodeImage(canvas){
    return new Promise((resolve,reject)=>canvas.toBlob(blob=>{
      if(!blob)return reject(Error("Image encoding failed"));
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result.split(",")[1]);
      reader.onerror=()=>reject(reader.error);
      reader.readAsDataURL(blob);
    },"image/png"));
  }
  function a4Guide(width,height,margins){
    // Tenths of a millimetre per pixel. Keep the full stroke outside.
    const W=Math.round(width*10), H=Math.round(height*10);
    const left=Math.ceil(margins.left*10), top=Math.ceil(margins.top*10);
    const right=2100-Math.ceil(margins.right*10), bottom=2970-Math.ceil(margins.bottom*10);
    const X=Math.round((2100-W)/2), Y=Math.round((2970-H)/2);
    const x=clamp(X,left+1,right-W-1), y=clamp(Y,top+1,bottom-H-1);
    if(!(right-left>=W+2 && bottom-top>=H+2))
      throw Error("Outside marks do not fit within A4 printer margins. Choose a smaller size.");
    const canvas=document.createElement("canvas");
    canvas.width=W+2;canvas.height=H+2;
    const ctx=canvas.getContext("2d");
    ctx.fillStyle="#fff";ctx.fillRect(0,0,W+2,H+2);
    ctx.fillStyle="#d9d9d9";
    const arm=Math.min(20,Math.floor(Math.min(W,H)/3));
    for(const i of [0,W+1])for(const j of [0,H+1]){
      ctx.fillRect(i?i-arm+1:0,j,arm,1);
      ctx.fillRect(i,j?j-arm+1:0,1,arm);
    }
    return {canvas,x_mm:(x-1)/10,y_mm:(y-1)/10,doc_width_mm:(W+2)/10,doc_height_mm:(H+2)/10};
  }
  $("test").onclick=async()=>{
    if(busy)return;
    const width=w,height=h,rev=revision;
    const paper={width_mm:210,height_mm:297,color_mode:"default"};
    const note=$("test-note");
    busy=true;render();note.textContent="Checking A4 margins…";
    let submitted=false;
    try{
      const {margins}=await api("capabilities",paper);
      if(!modal.open||rev!==revision){note.textContent="Test cancelled. Please retry.";return;}
      const {canvas,...box}=a4Guide(width,height,margins);
      const position=`Left ${(box.x_mm+.1).toFixed(1)} mm · Top ${(box.y_mm+.1).toFixed(1)} mm`;
      if(!confirm(`Load one A4 sheet. Print only four faint marks outside ${width} × ${height} mm?\n${position}\nDocument and its offsets are excluded.`)){
        note.textContent="Test cancelled.";return;
      }
      const image=await encodeImage(canvas);
      if(!modal.open||rev!==revision){note.textContent="Test cancelled.";return;}
      submitted=true;
      await api("print",{...paper,...box,image,copies:1});
      note.textContent=`A4 test submitted · ${width} × ${height} mm · ${position}`;
    }catch(e){note.textContent=(submitted?"Check spooler before retrying. ":"Test stopped. ")+e.message;}
    finally{busy=false;$("test").disabled=false;$("print").disabled=!canPrint();}
  };
  $("print").onclick=async()=>{
    if(!canPrint())return;
    const copies=$("copies").valueAsNumber,color_mode=$("color").value;
    const mode=$("color").selectedOptions[0].text;
    if(!confirm(`Print ${copies} ${copies===1?"copy":"copies"} · ${mode} · ${$("media").selectedOptions[0].text} · ${$("quality").selectedOptions[0].text} on ${w} × ${h} mm paper?`))return;
    busy=true;render();status("Submitting to Windows spooler…");
    try{const b=layout().box;const out=await api("print",{...settings(),copies,color_mode,width_mm:w,height_mm:h,x_mm:b.x,y_mm:b.y,doc_width_mm:dw,doc_height_mm:dh,image:await encodeImage(asset)});status(out.message||"Submitted to spooler. Check the printer.");}
    catch(e){status("Print not confirmed: "+e.message+" — check the spooler before retrying.");if(e.suggestions?.length){m=null;capKey="";showSuggestions(e.suggestions);}}finally{busy=false;$("test").disabled=false;$("print").disabled=!canPrint();}
  };
  $("close").onclick=()=>modal.close();modal.addEventListener("close",()=>{++loadId;++revision;drag=null;pendingTemplate=null;rotation=0;showSuggestions([]);$("copies").value="1";marginsCache.clear();clearTimeout(timer);if(pdf)pdf.destroy().catch(()=>{});pdf=null;asset=null;source=null;m=null;capKey="";$("file").value="";$("page-label").hidden=true;render();});
  return {open(){if(!modal.open){modal.showModal();render();check();}},close(){if(modal.open)modal.close();}};
}
window.installSmartPaper = installSmartPaper;
