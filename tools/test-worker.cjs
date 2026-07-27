const fs=require('fs'), vm=require('vm');
const page=fs.readFileSync(__dirname+'/../dist/ban-ghep-qr.html','utf8');
const parts=page.split(/<script[^>]*>/).slice(1).map(x=>x.split('</script>')[0]);
const CORE=parts[0];
const glue=parts[1].match(/const WORKER_GLUE = `([\s\S]*?)`;/)[1];

// dựng lại đề bằng chính lõi trong trang
const sandbox={console,TextEncoder,TextDecoder,performance};
vm.createContext(sandbox);
vm.runInContext(CORE,sandbox);
const L=sandbox;
function makeTiles(text,ec,ms,rows,cols){
  const q=L.makeQR(text,{ec,quiet:4});
  const W=q.M*ms, px=new Uint8Array(W*W);
  for(let r=0;r<q.M;r++)for(let c=0;c<q.M;c++){if(!q.mods[r*q.M+c])continue;
    for(let dy=0;dy<ms;dy++){const row=(r*ms+dy)*W+c*ms;for(let dx=0;dx<ms;dx++)px[row+dx]=1;}}
  const cut=(tot,n)=>{const s=[];let rem=tot;for(let i=0;i<n-1;i++){const v=Math.floor(tot/n)+(i%2?1:-1);s.push(v);rem-=v;}s.push(rem);return s;};
  const colW=cut(W,cols), rowH=cut(W,rows);
  const xs=[0],ys=[0];colW.forEach(v=>xs.push(xs[xs.length-1]+v));rowH.forEach(v=>ys.push(ys[ys.length-1]+v));
  const tiles=[];
  for(let ri=0;ri<rows;ri++)for(let ci=0;ci<cols;ci++){
    const w=colW[ci],h=rowH[ri],b=new Uint8Array(w*h);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++)b[y*w+x]=px[(ys[ri]+y)*W+xs[ci]+x];
    const t=(ri*cols+ci*3)%8, v=L.applyTransform(b,w,h,t);
    tiles.push({name:'m'+tiles.length,w:v.w,h:v.h,bits:v.bits});
  }
  return {tiles,text,W};
}

// môi trường worker giả lập
function runWorker(tiles,opts){
  const msgs=[];
  const ws={console,TextEncoder,TextDecoder,
    self:{postMessage:m=>msgs.push(m),onmessage:null}};
  ws.self.self=ws.self;
  vm.createContext(ws);
  vm.runInContext(CORE+"\n"+glue,ws);
  const t0=Date.now();
  ws.self.onmessage({data:{tiles,opts}});
  return {msgs,ms:Date.now()-t0};
}

let pass=0,fail=0;
const check=(cond,msg)=>{ if(cond) pass++; else { fail++; console.log('  HỎNG:',msg); } };

const big=makeTiles('TTHL-A05{'+'x'.repeat(520)+'}','H',3,4,4);
for(const viz of [false,true]){
  const {msgs,ms}=runWorker(big.tiles,{trace:viz,maxSolutions:300});
  const done=msgs.find(m=>m.type==='done');
  const err=msgs.find(m=>m.type==='error');
  if(err){console.log('LỖI',err.msg);fail++;continue;}
  check(!!done,`viz=${viz}: worker phải gửi về thông điệp done`);
  if(!done) continue;
  const r=done.res;
  console.log(`viz=${viz?'bật ':'tắt '} · ${ms}ms · v${r.version} · ${r.results.length} lời giải · nội dung khớp: ${r.results[0].decoded===big.text} · sửa ${r.results[0].errors} ô · trace ${r.trace?r.trace.length:0} bước · px đã gỡ: ${r.results.every(x=>!('px' in x))}`);
  console.log('   stage/log gửi về:', msgs.filter(m=>m.type==='stage').length+' stage, '+msgs.filter(m=>m.type==='log').length+' log');
  check(r.results[0].decoded===big.text,`viz=${viz}: nội dung giải mã phải khớp`);
  check(r.results[0].errors===0,`viz=${viz}: phải không cần sửa ô nào`);
  check(r.results.every(x=>!('px' in x)),`viz=${viz}: worker phải gỡ px trước khi gửi`);
  check(viz ? r.trace && r.trace.length>0 : true,`viz=${viz}: bật trace thì phải có bản ghi`);
  check(msgs.some(m=>m.type==='log'),`viz=${viz}: worker phải gửi log về`);
  const vt = msgs.filter(m => m.type === 'viztrace');
  check(viz ? vt.length > 0 : vt.length === 0,
    `viz=${viz}: ${viz ? 'phải có' : 'không được có'} thông điệp viztrace (thực tế ${vt.length})`);
  if (viz) {
    const evs = vt.flatMap(m => m.evs);
    check(evs.length > 0 && evs[0].k === 'geo', 'viztrace: mở đầu bằng sự kiện geo');
    check(evs.some(ev => ev.k === 'put'), 'viztrace: phải có sự kiện put');
    check(evs.some(ev => ev.k === 'sol'), 'viztrace: phải có sự kiện sol');
    check(evs.length <= 100000, `viztrace: không vượt trần 100k (thực tế ${evs.length})`);
    check(vt.every(m => m.evs.length <= 2000), 'viztrace: mỗi lô tối đa 2000 sự kiện');
  }
}
console.log(`Worker (CORE + WORKER_GLUE của bản gộp): ${pass} đạt, ${fail} hỏng`);
process.exit(fail?1:0);
