const fs=require('fs'), vm=require('vm'), L=require(__dirname+'/../dist/qr-core.cjs');
// Nạp thẳng module giao diện, chỉ gỡ các dòng import/export.
const strip = src => src.replace(/^import\s[^\n]*?;\s*$/gm,'')
                       .replace(/^export\s+(function|const|let|class|async)\b/gm,'$1');
const viz = strip(fs.readFileSync(__dirname+'/../src/ui/viz.js','utf8'));

/* ---- canvas giả lập ---- */
function mkCanvas(){
  const c={width:0,height:0,buf:null};
  c.getContext=()=>({
    fillStyle:'', strokeStyle:'', lineWidth:1,
    createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4),width:w,height:h}),
    putImageData:(im,dx,dy)=>{ c.buf=c.buf||new Uint8ClampedArray(c.width*c.height*4);
      for(let y=0;y<im.height;y++)for(let x=0;x<im.width;x++){
        const si=(y*im.width+x)*4, di=((y+dy)*c.width+(x+dx))*4;
        for(let k=0;k<4;k++) c.buf[di+k]=im.data[si+k]; } },
    drawImage:(src,x,y,w,h)=>{ c.buf=c.buf||new Uint8ClampedArray(c.width*c.height*4);
      for(let yy=0;yy<h;yy++)for(let xx=0;xx<w;xx++){
        const si=((yy*src.height/h|0)*src.width+(xx*src.width/w|0))*4, di=((y+yy)*c.width+(x+xx))*4;
        if(x+xx<0||x+xx>=c.width||y+yy<0||y+yy>=c.height) continue;
        for(let k=0;k<4;k++) c.buf[di+k]=src.buf[si+k]; } },
    fillRect:(x,y,w,h)=>{ c.buf=c.buf||new Uint8ClampedArray(c.width*c.height*4);
      for(let yy=0;yy<h;yy++)for(let xx=0;xx<w;xx++){
        if(x+xx<0||x+xx>=c.width||y+yy<0||y+yy>=c.height) continue;
        const di=((y+yy)*c.width+(x+xx))*4; c.buf[di]=232;c.buf[di+1]=235;c.buf[di+2]=230;c.buf[di+3]=255; } },
    strokeRect:()=>{}
  });
  return c;
}
const els={};
const stub=id=>els[id]||(els[id]={textContent:'',innerHTML:'',value:0,max:0,hidden:false,
  classList:{toggle(){}}, appendChild(x){this.child=x;}, addEventListener(){}, });
// viz.js giờ import vgLive/vizgraph* từ vizgraph.js; test này chỉ nạp riêng viz.js
// nên phải tự cấp giả các tên đó — góc nhìn "board" là mặc định, không đụng tới replay.
const sandbox={ console, state:{tiles:null}, applyTransform:L.applyTransform, TRANSFORM_NAMES:L.TRANSFORM_NAMES,
  $:stub, document:{createElement:t=>t==='canvas'?mkCanvas():{}},
  matchMedia:()=>({matches:true}), requestAnimationFrame:()=>0, cancelAnimationFrame:()=>{},
  vgLive:{view:'board'}, vizgraphShow:()=>{}, vizgraphOnRange:()=>{}, vizgraphPlay:()=>{} };
vm.createContext(sandbox);
vm.runInContext(viz+'\nglobalThis.__vz = vz;',sandbox);

/* ---- dựng đề, giải, phát lại ---- */
let seed=+process.argv[2]||91; const rnd=()=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed/0x7fffffff;};
const ri=n=>Math.floor(rnd()*n);
function cut(tot,parts,ms){ const min=Math.max(ms*3,Math.floor(tot/(parts*3)));
  for(;;){ const cs=new Set(); let g=0;
    while(cs.size<parts-1&&g++<9000){const p=min+ri(tot-2*min); if(p%ms!==0)cs.add(p);}
    const pts=[0,...[...cs].sort((a,b)=>a-b),tot], s=pts.slice(1).map((v,i)=>v-pts[i]);
    if(s.length===parts&&s.every(v=>v>=min)) return s; } }
const G=+process.argv[3]||4, REP=+process.argv[4]||300;
const text='TTHL-A05{'+'k'.repeat(REP)+'}', ms=3;
const q=L.makeQR(text,{ec:'H',quiet:4}), W=q.M*ms, px=new Uint8Array(W*W);
for(let r=0;r<q.M;r++)for(let c=0;c<q.M;c++){if(!q.mods[r*q.M+c])continue;
  for(let dy=0;dy<ms;dy++){const row=(r*ms+dy)*W+c*ms;for(let dx=0;dx<ms;dx++)px[row+dx]=1;}}
const colW=cut(W,G,ms), rowH=cut(W,G,ms);
const xs=[0],ys=[0];colW.forEach(v=>xs.push(xs.at(-1)+v));rowH.forEach(v=>ys.push(ys.at(-1)+v));
const tiles=[];
for(let r=0;r<G;r++)for(let c=0;c<G;c++){ const w=colW[c],h=rowH[r],b=new Uint8Array(w*h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)b[y*w+x]=px[(ys[r]+y)*W+xs[c]+x];
  const t=ri(8),v=L.applyTransform(b,w,h,t);
  tiles.push({name:'m'+tiles.length,w:v.w,h:v.h,bits:v.bits}); }
for(let i=tiles.length-1;i>0;i--){const j=ri(i+1);const s=tiles[i];tiles[i]=tiles[j];tiles[j]=s;}
sandbox.state.tiles=tiles;
const res=L.solve(tiles,{trace:true});
sandbox.vizSetup(res);
const vz=sandbox.__vz;
console.log('W='+W+' · scale='+vz.scale+' · trace tìm kiếm='+(res.trace.length)+' · tổng khung='+vz.trace.length);
vz.i=vz.trace.length; sandbox.vizRedraw();
const cv=els['vizstage'].child;
let fail=0;
if(vz.scale===1){
  let diff=0;
  for(let y=0;y<W;y++)for(let x=0;x<W;x++) if((cv.buf[(y*W+x)*4]<128?1:0)!==px[y*W+x]) diff++;
  console.log('khung cuối so với ảnh gốc: lệch '+diff+' px'+(diff===0?'  ✔':'  ✘'));
  if(diff!==0) fail++;
} else console.log('khung cuối bị thu nhỏ ('+cv.width+'px) nên không so từng điểm');
console.log('dòng chú thích:', els['vizinfo'].textContent);
let gaps=0;
for(let i=0;i<cv.width*cv.height;i++) if(cv.buf[i*4]===232&&cv.buf[i*4+1]===235&&cv.buf[i*4+2]===230) gaps++;
console.log('điểm nền còn sót (khe hở giữa các mảnh):', gaps);
if(gaps!==0) fail++;
console.log('bản ghi bị cắt:', vz.truncated);

/* ---- bảo vệ đối xứng: đổi góc nhìn sang "graph" rồi gọi lại vizSetup —
   vòng phát bàn ghép (auto-play) không được tự bật, kẻo giành slider/nút
   Phát với góc nhìn graph đang mở. Ép matchMedia trả "không giảm chuyển
   động" chỉ ở đây để nhánh tự phát thực sự có cơ hội chạy. ---- */
sandbox.matchMedia = () => ({ matches: false });
sandbox.vgLive.view = 'graph';
sandbox.vizSetup(res);
if (vz.playing) { console.log('bảo vệ auto-play khi góc nhìn graph: playing=true  ✘'); fail++; }
else console.log('bảo vệ auto-play khi góc nhìn graph: không tự phát  ✔');
// bảo đảm cốt lõi của test (khung cuối đúng, không khe hở) vẫn còn nguyên sau khi gọi lại vizSetup
vz.i = vz.trace.length; sandbox.vizRedraw();
const cv2 = els['vizstage'].child;
if (vz.scale === 1) {
  let diff2 = 0;
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) if ((cv2.buf[(y*W+x)*4] < 128 ? 1 : 0) !== px[y*W+x]) diff2++;
  console.log('khung cuối (sau khi đổi góc nhìn) so với ảnh gốc: lệch '+diff2+' px'+(diff2===0?'  ✔':'  ✘'));
  if (diff2 !== 0) fail++;
}
let gaps2 = 0;
for (let i = 0; i < cv2.width*cv2.height; i++) if (cv2.buf[i*4]===232&&cv2.buf[i*4+1]===235&&cv2.buf[i*4+2]===230) gaps2++;
console.log('điểm nền còn sót (sau khi đổi góc nhìn):', gaps2);
if (gaps2 !== 0) fail++;

process.exit(fail?1:0);
