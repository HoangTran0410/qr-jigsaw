const L=require(__dirname+'/../dist/qr-core.cjs');
let seed=2026; const rnd=()=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed/0x7fffffff;};
const ri=n=>Math.floor(rnd()*n);
function cutSizes(total,parts,ms){
  if(parts===1) return [total];
  const minSeg=Math.max(ms*3, Math.floor(total/(parts*3)));
  for(let a=0;a<400;a++){
    const cuts=new Set(); let guard=0;
    while(cuts.size<parts-1 && guard++<5000){ const p=minSeg+ri(total-2*minSeg); if(ms===1||p%ms!==0) cuts.add(p); }
    const pts=[0,...[...cuts].sort((x,y)=>x-y),total];
    const s=pts.slice(1).map((v,i)=>v-pts[i]);
    if(s.length===parts && s.every(v=>v>=minSeg)) return s;
  }
  const b=Math.floor(total/parts), s=new Array(parts).fill(b); s[parts-1]+=total-b*parts; return s;
}
let ok=0,tot=0,notFirst=0;
const pool='abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 -_.àáâãèéêìíòóôõùúýăđĩũơư';
for(let trial=0;trial<20;trial++){
  const ec=['L','M','Q','H'][ri(4)], ms=2+ri(3);
  let text=''; const len=8+ri(220);
  for(let i=0;i<len;i++) text+=pool[ri(pool.length)];
  const q=L.makeQR(text,{ec,quiet:4});
  const W=q.M*ms, px=new Uint8Array(W*W);
  for(let r=0;r<q.M;r++)for(let c=0;c<q.M;c++){ if(!q.mods[r*q.M+c])continue;
    for(let dy=0;dy<ms;dy++){const row=(r*ms+dy)*W+c*ms;for(let dx=0;dx<ms;dx++)px[row+dx]=1;}}
  const rows=2+ri(3), cols=2+ri(3);
  const colW=cutSizes(W,cols,ms), rowH=cutSizes(W,rows,ms);
  const xs=[0],ys=[0]; colW.forEach(v=>xs.push(xs[xs.length-1]+v)); rowH.forEach(v=>ys.push(ys[ys.length-1]+v));
  const tiles=[];
  for(let riX=0;riX<rows;riX++)for(let ci=0;ci<cols;ci++){
    const w=colW[ci],h=rowH[riX],b=new Uint8Array(w*h);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++)b[y*w+x]=px[(ys[riX]+y)*W+xs[ci]+x];
    const t=ri(8), v=L.applyTransform(b,w,h,t);
    tiles.push({name:'m'+tiles.length,w:v.w,h:v.h,bits:v.bits});
  }
  for(let i=tiles.length-1;i>0;i--){const j=ri(i+1);const s=tiles[i];tiles[i]=tiles[j];tiles[j]=s;}
  tot++;
  try{
    const res=L.solve(tiles,{});
    const b=res.results[0];
    let same=true; for(let k=0;k<W*W;k++) if(b.px[k]!==px[k]){same=false;break;}
    if(same && b.decoded===text && b.errors===0) ok++;
    else { notFirst++; console.log('  lệch:',ec,'v'+q.version,rows+'x'+cols,'ms'+ms,'sols='+res.results.length,'errors='+b.errors,'khớp='+same); }
  }catch(e){ notFirst++; console.log('  lỗi:',e.message); }
}
console.log(`E2E đầy đủ (tạo → cắt lệch → xoay/lật → ghép → giải mã): ${ok}/${tot}`);
process.exit(ok === tot ? 0 : 1);
