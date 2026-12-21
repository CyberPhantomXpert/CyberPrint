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
  <p class="text-xs text-slate-400 my-2">Drag the blue corner to resize paper, or drag outside the white paper to draw a new size. Use a ruler for exact measurements. Flat rectangular paper only.</p>
  <div class="grid grid-cols-2 gap-3 text-center text-xs">
  <div>A4 comparison<canvas id="spp-a4" width="420" height="594" style="width:100%;max-width:210px;touch-action:none;margin:auto;display:block"></canvas></div>
  <div>Final print preview<canvas id="spp-preview" width="420" height="594" style="width:100%;max-width:300px;touch-action:none;margin:auto;display:block"></canvas><span id="spp-size"></span></div></div>
  <p class="text-xs text-slate-400 my-2">Drag the document in preview to move it. Drag its blue bottom-right handle to resize proportionally.</p>
  <div class="flex flex-wrap gap-2 text-sm items-end">
  <button id="spp-rotate" type="button" class="bg-slate-700 rounded p-2">Rotate 90°</button><button id="spp-fit" type="button" class="bg-slate-700 rounded p-2">Fit</button>
  <label>X offset (mm)<input id="spp-ox" type="number" step=".1" min="-20" max="20" value="0" class="block w-24 bg-slate-800 rounded p-2"></label>
  <label>Y offset (mm)<input id="spp-oy" type="number" step=".1" min="-20" max="20" value="0" class="block w-24 bg-slate-800 rounded p-2"></label>
  <label>Document width (mm)<input id="spp-dw" type="number" min=".1" step=".1" class="block w-28 bg-slate-800 rounded p-2"></label>
  </div><div class="flex flex-wrap gap-2 text-sm items-end mt-3">
  <label>Copies<input id="spp-copies" type="number" min="1" max="100" step="1" required value="1" class="block w-20 bg-slate-800 rounded p-2"></label>
  <label>Colour<select id="spp-color" class="block bg-slate-800 rounded p-2">
    <option value="default">Printer default</option><option value="bw">Black &amp; White</option><option value="color">Colour</option>
  </select></label>
  <button id="spp-check" type="button" class="bg-slate-700 rounded p-2">Check printer</button>
  <button id="spp-print" type="button" disabled class="bg-blue-600 disabled:opacity-40 rounded p-2 font-bold">Print</button></div>
  <p id="spp-status" role="status" class="text-sm mt-3"></p>`;
  document.body.appendChild(modal);
  const a=$("a4"),p=$("preview"),ac=a.getContext("2d"),pc=p.getContext("2d");
  let w=100,h=150,x=5,y=5,dw=0,dh=0,source=null,asset=null,pdf=null,m=null,capKey="",timer=0,revision=0,busy=false,drag=null,loadId=0;
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  const round=v=>Math.round(v*10)/10;
  const local=()=>location.protocol==="http:"&&["127.0.0.1","localhost"].includes(location.hostname);
  const base=()=>local()?location.origin:"http://127.0.0.1:8085";
  const status=t=>{$("status").textContent=t;};
  const offsets=()=>[Number($("ox").value),Number($("oy").value)];
  const key=()=>`${w}:${h}:${$("color").value}`;
  function layout(){return smartPaperGeometry(w,h,x,y,dw,dh,...offsets(),capKey===key()?m:null);}
  function paint(ctx,s,ox,oy,showHandle){
    ctx.save();ctx.translate(ox,oy);ctx.scale(s,s);
    ctx.fillStyle="#fff";ctx.fillRect(0,0,w,h);
    if(m&&capKey===key()){
      ctx.fillStyle="#fee2e2";ctx.fillRect(0,0,w,h);
      ctx.fillStyle="#fff";ctx.fillRect(m.left,m.top,w-m.left-m.right,h-m.top-m.bottom);
      ctx.strokeStyle="#16a34a";ctx.lineWidth=1/s;ctx.setLineDash([4/s,3/s]);
      ctx.strokeRect(m.left,m.top,w-m.left-m.right,h-m.top-m.bottom);ctx.setLineDash([]);
    }
    if(asset){
      const b=layout().box;ctx.save();ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip();
      if($("color").value==="bw")ctx.filter="grayscale(100%)";
      ctx.drawImage(asset,b.x,b.y,dw,dh);ctx.restore();
      if(showHandle){ctx.strokeStyle=layout().inside?"#2563eb":"#dc2626";ctx.lineWidth=1.5/s;ctx.strokeRect(b.x,b.y,dw,dh);ctx.fillStyle="#2563eb";ctx.fillRect(b.x+dw-4/s,b.y+dh-4/s,8/s,8/s);}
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
  $("color").onchange=()=>check();
  function render(){
    ac.fillStyle="#64748b";ac.fillRect(0,0,a.width,a.height);paint(ac,2,0,0,false);
    ac.strokeStyle="#2563eb";ac.lineWidth=2;ac.strokeRect(0,0,w*2,h*2);ac.fillStyle="#2563eb";ac.fillRect(w*2-10,h*2-10,10,10);
    pc.fillStyle="#334155";pc.fillRect(0,0,p.width,p.height);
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
    const out=await res.json();if(!res.ok||!out.ok)throw Error(out.error||"Printer request failed");return out;
  }
  const marginsCache=new Map();
  async function check(force=false){
    clearTimeout(timer);const rev=++revision, k=key();m=null;capKey="";render();status("Checking printer dimensions and margins…");
    try{
      const cached=marginsCache.get(k);
      if(!force && cached && performance.now()<cached.until){
        m=cached.margins;
      }else{
        const out=await api("capabilities",{color_mode:$("color").value,width_mm:w,height_mm:h});
        if(rev!==revision||k!==key())return;
        m=out.margins;
        if(marginsCache.size>=32)marginsCache.delete(marginsCache.keys().next().value);
        marginsCache.set(k,{margins:m,until:performance.now()+30000});
      }
      capKey=k;render();
    }
    catch(e){if(rev===revision){status("Printer not verified: "+e.message);render();}}
  }
  function changePaper(nw,nh){
    if(!Number.isFinite(nw)||!Number.isFinite(nh))return;
    w=round(clamp(nw,1,210));h=round(clamp(nh,1,297));$("w").value=w;$("h").value=h;
    ++revision;m=null;capKey="";status("Paper changed — checking printer…");scheduleRender();clearTimeout(timer);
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
  function setAsset(c){source=c;asset=c;fit();render();}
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
  $("rotate").onclick=()=>{if(!asset)return;const c=document.createElement("canvas");c.width=asset.height;c.height=asset.width;const ctx=c.getContext("2d");ctx.translate(c.width,0);ctx.rotate(Math.PI/2);ctx.drawImage(asset,0,0);asset=c;[dw,dh]=[dh,dw];render();};
  $("fit").onclick=fit;$("check").onclick=()=>check(true);
  function encodeImage(canvas){
    return new Promise((resolve,reject)=>canvas.toBlob(blob=>{
      if(!blob)return reject(Error("Image encoding failed"));
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result.split(",")[1]);
      reader.onerror=()=>reject(reader.error);
      reader.readAsDataURL(blob);
    },"image/png"));
  }
  $("print").onclick=async()=>{
    if(!canPrint())return;
    const copies=$("copies").valueAsNumber,color_mode=$("color").value;
    const mode=$("color").selectedOptions[0].text;
    if(!confirm(`Print ${copies} ${copies===1?"copy":"copies"} · ${mode} on ${w} × ${h} mm paper?`))return;
    busy=true;render();status("Submitting to Windows spooler…");
    try{const b=layout().box;const out=await api("print",{copies,color_mode,width_mm:w,height_mm:h,x_mm:b.x,y_mm:b.y,doc_width_mm:dw,doc_height_mm:dh,image:await encodeImage(asset)});status(out.message||"Submitted to spooler. Check the printer.");}
    catch(e){status("Print not confirmed: "+e.message+" — check the spooler before retrying.");}finally{busy=false;$("print").disabled=!canPrint();}
  };
  $("close").onclick=()=>modal.close();modal.addEventListener("close",()=>{++loadId;++revision;drag=null;$("copies").value="1";marginsCache.clear();clearTimeout(timer);if(pdf)pdf.destroy().catch(()=>{});pdf=null;asset=null;source=null;m=null;capKey="";$("file").value="";$("page-label").hidden=true;render();});
  return {open(){if(!modal.open){modal.showModal();render();check();}},close(){if(modal.open)modal.close();}};
}
window.installSmartPaper = installSmartPaper;
