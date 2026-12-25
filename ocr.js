/* This isolated OCR frame receives only user-selected document bytes, never account/session data.
 * The parent must be an Apps Script sandbox origin and must be the actual parent frame.
 * Thai and English language weights are obtained by Tesseract from version-pinned jsDelivr packages.
 */
const ref = new URL('.',location.href);
let running=false;
const allowedOrigin=o=>{try{const u=new URL(o);return o===location.origin||u.protocol==='https:'&&(u.hostname==='script.google.com'||u.hostname.endsWith('.googleusercontent.com'))}catch{return false}};
const send=(origin,obj)=>window.parent.postMessage(obj,origin);
if(window.parent!==window)window.parent.postMessage({type:'ECT_OCR_READY'},'*'); // readiness only; no document or private data
// Remove dotted leader lines and clipped label fragments: keep only digit-height ink that does not touch the side edges.
function inkOnly(d,W,H){
 const dark=new Uint8Array(W*H),out=new Uint8ClampedArray(d.length).fill(255),seen=new Uint8Array(W*H),found=[];
 for(let i=0;i<W*H;i++)dark[i]=(d[i*4]*299+d[i*4+1]*587+d[i*4+2]*114)/1000<160?1:0;
 for(let s=0;s<W*H;s++){if(!dark[s]||seen[s])continue;const st=[s],comp=[];seen[s]=1;let top=H,bot=0,left=W,right=0;
  while(st.length){const p=st.pop(),x=p%W,y=(p-x)/W;comp.push(p);top=Math.min(top,y);bot=Math.max(bot,y);left=Math.min(left,x);right=Math.max(right,x);
   for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++){const X=x+a,Y=y+b,n=Y*W+X;if(X>=0&&X<W&&Y>=0&&Y<H&&dark[n]&&!seen[n]){seen[n]=1;st.push(n)}}}
  if(bot-top+1>=H*0.28&&left>0&&right<W-1)found.push({left,right,comp});
 }
 // Stop at a wide gap on the right side: what follows is the printed unit word, not a digit.
 let end=0;for(const g of found.sort((a,b)=>a.left-b.left)){if(end&&g.left-end>H*0.3&&g.left>W*0.6)break;end=Math.max(end,g.right);for(const p of g.comp)for(let k=0;k<3;k++)out[p*4+k]=d[p*4+k]}
 return out;
}
function crop(canvas,x,y,w,h){const c=document.createElement('canvas');c.width=Math.ceil(canvas.width*w*2);c.height=Math.ceil(canvas.height*h*2);const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(canvas,canvas.width*x,canvas.height*y,canvas.width*w,canvas.height*h,0,0,c.width,c.height);const img=ctx.getImageData(0,0,c.width,c.height);img.data.set(inkOnly(img.data,c.width,c.height));ctx.putImageData(img,0,0);return c}
const digits='๐๑๒๓๔๕๖๗๘๙';
const normalize=s=>String(s).replace(/[๐-๙]/g,c=>String(digits.indexOf(c))).trim().replace(/[,\s]/g,'');
async function readNum(w,c,x,y,width,height){const {data}=await w.recognize(crop(c,x,y,width,height));const t=normalize(data.text||'');return /^\d{1,7}$/.test(t)?Number(t):null}
async function pages(files,log){
 const output=[];
 for(const f of files.slice(0,2)){
  if(!(f.buffer instanceof ArrayBuffer)||f.buffer.byteLength>4*1024*1024)throw new Error('ไฟล์ไม่ถูกต้องหรือเกินขนาด');
  if(f.type==='application/pdf'){
   const pdfjs=await import('./vendor/pdf.min.mjs');pdfjs.GlobalWorkerOptions.workerSrc=new URL('vendor/pdf.worker.min.mjs',ref).href;
   const pdf=await pdfjs.getDocument({data:new Uint8Array(f.buffer),isEvalSupported:false,disableFontFace:true,useWasm:false}).promise;
   try{for(let i=1;i<=Math.min(2,pdf.numPages)&&output.length<2;i++){log('เตรียม PDF หน้า '+i);const page=await pdf.getPage(i),v=page.getViewport({scale:1800/page.getViewport({scale:1}).width}),c=document.createElement('canvas');c.width=Math.ceil(v.width);c.height=Math.ceil(v.height);await page.render({canvasContext:c.getContext('2d'),viewport:v}).promise;output.push(c)}}finally{await pdf.destroy()}
  }else if(['image/jpeg','image/png','image/webp'].includes(f.type)){
   const blob=new Blob([f.buffer],{type:f.type}),bmp=await createImageBitmap(blob),c=document.createElement('canvas');c.width=1800;c.height=Math.round(bmp.height*1800/bmp.width);c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);bmp.close();output.push(c);
  }else throw new Error('ชนิดเอกสารไม่รองรับ');
  if(output.length>=2)break;
 }return output
}
async function recognize(files,candidateCount,log){
 const pg=await pages(files,log);if(!pg.length)throw new Error('ไม่พบหน้าเอกสาร');
 log('โหลดโมเดลภาษาไทยและอังกฤษ…');const worker=await Tesseract.createWorker('tha+eng',1,{workerPath:new URL('vendor/worker.min.js',ref).href,corePath:new URL('vendor/tesseract-core-lstm.js',ref).href,workerBlobURL:false,logger:m=>{if(String(m.status).includes('loading'))log('กำลังโหลด OCR '+Math.round((m.progress||0)*100)+'%')}});
 const fields={},scores=[];
 try{
  await worker.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:'0123456789๐๑๒๓๔๕๖๗๘๙,'});
  const pairs=[['eligible',.413],['turnout',.435],['allocated',.488],['used',.511],['good',.542],['invalid',.574],['blank',.606],['remaining',.638]];
  for(let i=0;i<pairs.length;i++){const [k,y]=pairs[i];log('อ่านจำนวนผู้มีสิทธิและบัตร '+(i+1)+' / '+pairs.length);const v=await readNum(worker,pg[0],.635,y,.075,.027);if(v!==null)fields[k]=v}
  // Normalized crops match the uploaded A4 two-page constituency form. Up to ten candidate rows.
  for(let i=0;i<Math.min(candidateCount,10);i++){const c=i<4?pg[0]:pg[1];if(!c)break;log('อ่านคะแนนผู้สมัคร '+(i+1)+' / '+Math.min(candidateCount,10));const y=i<4?.764+i*.0366:.211+(i-4)*.0365;scores[i]=await readNum(worker,c,i<4?.603:.589,y,.046,.027)}
 }finally{await worker.terminate()}
 return {fields,scores};
}
window.addEventListener('message',async e=>{
 if(running||e.source!==window.parent||!allowedOrigin(e.origin)||e.data?.type!=='ECT_OCR_START'||typeof e.data.id!=='string'||!Array.isArray(e.data.files))return;
 const id=e.data.id,origin=e.origin,log=message=>send(origin,{type:'ECT_OCR_PROGRESS',id,message});running=true;
 try{const r=await recognize(e.data.files,Math.min(10,Math.max(0,Number(e.data.candidateCount)||0)),log);send(origin,{type:'ECT_OCR_RESULT',id,...r})}
 catch(err){send(origin,{type:'ECT_OCR_ERROR',id,message:String(err.message||'อ่านเอกสารไม่ได้').slice(0,200)})}finally{running=false}
});
