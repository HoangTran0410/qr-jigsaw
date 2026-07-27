const fs=require('fs'), {PNG}=require('pngjs'); const S=require(__dirname+'/../dist/qr-core.cjs');
function loadBits(path){
  const p=PNG.sync.read(fs.readFileSync(path));
  const bits=new Uint8Array(p.width*p.height);
  for(let i=0;i<p.width*p.height;i++) bits[i]= p.data[i*4]<128?1:0;
  return {bits,w:p.width,h:p.height};
}
function splits(total,parts,shift){ // sizes summing to total, remainder placed at index `shift`
  const base=Math.floor(total/parts), rem=total-base*parts;
  const s=new Array(parts).fill(base);
  for(let k=0;k<rem;k++) s[(shift+k)%parts]++;
  return s;
}
function cut(img,cols,rows,rng){
  const xs=[0],ys=[0];
  for(const c of cols) xs.push(xs[xs.length-1]+c);
  for(const r of rows) ys.push(ys[ys.length-1]+r);
  const tiles=[];
  for(let ri=0;ri<rows.length;ri++)for(let ci=0;ci<cols.length;ci++){
    const w=cols[ci],h=rows[ri],b=new Uint8Array(w*h);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++) b[y*w+x]=img.bits[(ys[ri]+y)*img.w+xs[ci]+x];
    const t=rng()%8;
    const v=S.applyTransform(b,w,h,t);
    tiles.push({name:`r${ri}c${ci}`, w:v.w,h:v.h,bits:v.bits, truth:{x:xs[ci],y:ys[ri],t}});
  }
  return tiles;
}
function shuffle(a,rng){for(let i=a.length-1;i>0;i--){const j=rng()%(i+1);[a[i],a[j]]=[a[j],a[i]];}return a;}
function mkrng(seed){let s=seed>>>0;return()=>{s=(s*1664525+1013904223)>>>0;return s>>>8;};}

function run(label,img,parts,seed,opts){
  const rng=mkrng(seed);
  const cols=splits(img.w,parts,rng()%parts), rows=splits(img.h,parts,rng()%parts);
  const tiles=shuffle(cut(img,cols,rows,rng),rng);
  const t0=Date.now();
  let res;
  try{ res=S.solve(tiles,opts||{}); }catch(e){ console.log(`${label}: LỖI ${e.message}`); return false; }
  let at=-1;
  res.results.forEach((b,i)=>{let d=0;for(let k=0;k<img.bits.length;k++) if(b.px[k]!==img.bits[k]){d++;} if(d===0&&at<0)at=i;});
  const best=res.results[0]; const ok=at>=0;
  console.log(`${label}: ${parts}×${parts} cols=[${cols}] rows=[${rows}] → v${res.version} q${res.quiet}, ${res.results.length} lời giải, đáp án đúng ở vị trí ${at+1}, ${Date.now()-t0}ms ${ok?'PASS':'FAIL'} fmt=${JSON.stringify(best.format)}`);
  return ok;
}
const img=loadBits(__dirname+'/fixtures/qr-goc.png');
let pass=0,tot=0; const failed=[];
const one=(label,image,parts,seed)=>{ tot++; if(run(label,image,parts,seed)) pass++; else failed.push(label); };
for(const seed of [1,2,3,4,5,6,7,8,9,10,11,12,13,14,15]) one('v40 seed'+seed,img,4,seed);
for(const p of [2,3,5]) one('v40 grid'+p,img,p,42);
console.log(`\n${pass}/${tot} PASS`);

// Ngoại lệ có chủ ý. Ca "v40 grid5" hỏng từ trước cả nhánh chịu lỗi: cạnh ảnh 555 px
// chia đúng 5 phần 111 px, mà 111 chia hết cho cỡ module, nên MỌI đường cắt rơi đúng
// biên module. Ràng buộc mạnh nhất — "module đồng nhất" — biến mất và bài có hàng nghìn
// cách ghép hợp lệ như nhau; đúng giới hạn đã ghi trong README, không phải hồi quy.
// Vì vậy file này thoát 0 khi và chỉ khi tập ca hỏng đúng bằng {v40 grid5}: có ca khác
// hỏng là hồi quy thật, còn ca này bỗng đạt thì mốc chuẩn đã đổi và cũng cần xem lại.
const EXPECTED_FAIL=['v40 grid5'];
const unexpected=failed.filter(f=>!EXPECTED_FAIL.includes(f));
const noLongerFailing=EXPECTED_FAIL.filter(f=>!failed.includes(f));
if(unexpected.length) console.log('HỎNG NGOÀI DỰ KIẾN: '+unexpected.join(', '));
if(noLongerFailing.length) console.log('Ca vốn hỏng nay lại đạt, mốc chuẩn đã đổi — xem lại: '+noLongerFailing.join(', '));
process.exit(unexpected.length||noLongerFailing.length ? 1 : 0);
