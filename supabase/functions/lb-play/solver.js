const LINES=[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
/* ---------- Solver ---------- */
/* Rules. "M" (the game): each player puts down three marks, then every turn
   picks one of their own marks up and moves it to any empty cell.
   "A" and "B" are the older fade rules: a fourth mark removes your oldest,
   after you place (A) or before (B).
   A move is a number: 0-8 puts a new mark on that cell, 9-89 moves the mark
   on cell f to cell t and is written 9+f*9+t. */
const RULES=["M","A","B"];
const mv=(f,t)=>9+f*9+t,mvFrom=m=>m<9?-1:Math.floor((m-9)/9),mvTo=m=>m<9?m:(m-9)%9;
function winLine(p){if(p.length<3)return null;for(const L of LINES)if(L.every(c=>p.includes(c)))return L;return null}
function legal(me,op,rule){
  const occ=new Set(op);me.forEach(c=>occ.add(c));
  const free=[];for(let c=0;c<9;c++)if(!occ.has(c))free.push(c);
  if(rule==="M"){if(me.length<3)return free;const r=[];for(const f of me)for(const t of free)r.push(mv(f,t));return r}
  if(rule==="B"&&me.length===3)free.push(me[0]);
  return free.sort((a,b)=>a-b);
}
/* your marks after a move; under the move rule they are kept sorted, since order means nothing there */
function place(me,c,rule){
  if(c>=9){const f=mvFrom(c);return me.filter(x=>x!==f).concat([mvTo(c)]).sort((a,b)=>a-b)}
  const n=me.concat([c]);if(rule==="M")return n.sort((a,b)=>a-b);return n.length>3?n.slice(1):n;
}
const key=(me,op)=>me.join("")+"|"+op.join("");
const solved={};
function solve(rule){
  if(solved[rule])return solved[rule];
  const states=new Map(); // key -> {me,op,succ:[], winNow}
  const q=[[[],[]]];states.set(key([],[]),null);
  const list=[];
  while(q.length){
    const [me,op]=q.pop();const k=key(me,op);
    const s={me,op,succ:[],winNow:false};states.set(k,s);list.push(k);
    for(const c of legal(me,op,rule)){
      const nm=place(me,c,rule);
      if(winLine(nm)){s.winNow=true;continue}
      const nk=key(op,nm);s.succ.push(nk);
      if(!states.has(nk)){states.set(nk,null);q.push([op,nm])}
    }
  }
  const pred=new Map(),cnt=new Map(),val=new Map(),dist=new Map();
  for(const k of list){pred.set(k,[]);}
  for(const k of list){const s=states.get(k);cnt.set(k,s.succ.length);for(const n of s.succ)pred.get(n).push(k)}
  const queue=[];
  for(const k of list){const s=states.get(k);
    if(s.winNow){val.set(k,"W");dist.set(k,1);queue.push(k)}
    else if(s.succ.length===0){val.set(k,"L");dist.set(k,0);queue.push(k)}}
  for(let i=0;i<queue.length;i++){const k=queue[i];const v=val.get(k);
    for(const p of pred.get(k)){if(val.has(p))continue;
      if(v==="L"){val.set(p,"W");dist.set(p,dist.get(k)+1);queue.push(p)}
      else{const c=cnt.get(p)-1;cnt.set(p,c);if(c===0){val.set(p,"L");dist.set(p,dist.get(k)+1);queue.push(p)}}}}
  return solved[rule]={val,dist,count:list.length};
}
/* evaluate each legal move for the mover: result from mover's view */
function evalMoves(me,op,rule){
  const {val,dist}=solve(rule);const out=[];
  for(const c of legal(me,op,rule)){
    const nm=place(me,c,rule);
    if(winLine(nm)){out.push({c,v:"W",d:1});continue}
    const nk=key(op,nm);const ov=val.get(nk)||"D";
    out.push({c,v:ov==="W"?"L":ov==="L"?"W":"D",d:(dist.get(nk)??99)+1});
  }
  return out;
}
/* the better of two evaluations, from the mover's view */
function betterEval(a,b){
  if(!a)return b;const r={W:2,D:1,L:0};
  if(r[a.v]!==r[b.v])return r[a.v]>r[b.v]?a:b;
  if(a.v==="W")return a.d<=b.d?a:b;if(a.v==="L")return a.d>=b.d?a:b;return a;
}
/* The computer's dice. In a ranked game they roll from the game's ticket:
   the same seed and move number always give the same rolls, so the server
   can replay every move the computer made. Otherwise they are just random. */
function seededRng(seed,i){let h=2166136261;const t=seed+":"+i;for(let j=0;j<t.length;j++){h^=t.charCodeAt(j);h=Math.imul(h,16777619)}let a=h>>>0;
  return()=>{a=a+0x6D2B79F5|0;let x=Math.imul(a^a>>>15,1|a);x=x+Math.imul(x^x>>>7,61|x)^x;return((x^x>>>14)>>>0)/4294967296}}
function pickMove(me,op,rule,level,R=Math.random){
  const ms=evalMoves(me,op,rule);
  const rnd=a=>a[Math.floor(R()*a.length)];
  const wins=ms.filter(m=>m.v==="W"),draws=ms.filter(m=>m.v==="D"),losses=ms.filter(m=>m.v==="L");
  const immediate=ms.filter(m=>m.d===1&&m.v==="W");
  const best=()=>{
    if(wins.length){const md=Math.min(...wins.map(m=>m.d));return rnd(wins.filter(m=>m.d===md)).c}
    if(draws.length)return rnd(draws).c;
    const mx=Math.max(...losses.map(m=>m.d));return rnd(losses.filter(m=>m.d===mx)).c;
  };
  if(level==="perfect")return best();
  if(immediate.length)return immediate[0].c;
  // block opponent's immediate win when possible
  const safe=ms.filter(m=>{const nm=place(me,m.c,rule);return !legal(op,nm,rule).some(c=>winLine(place(op,c,rule)))});
  if(level==="medium")return R()<.6?best():(safe.length?rnd(safe).c:rnd(ms).c);
  return R()<.5&&safe.length?rnd(safe).c:rnd(ms).c;
}

/* ---------- The stay limit, and a computer that looks ahead ---------- */
/* Under the move rule a mark may stay put for at most `lim` of its side's
   turns; after that it has to move (if two are overdue, one of the oldest).
   Placing marks doesn't age them. Each side's ages run alongside its cells.
   With the limit the game has millions of positions (2.5 M at 4, 6.3 M at 5,
   13.4 M at 6), too many to solve on a phone, so the computer searches a few
   moves ahead instead: negamax with alpha-beta and a transposition table,
   deepening to a fixed depth (so every device, and the server, gets the same answer). */
const STAY_POS={4:2514362,5:6292850,6:13355906};
function stayMoves(me,ma,op,lim){
  const all=legal(me,op,"M");
  if(me.length<3||!lim)return all;
  const mx=Math.max(...ma);if(mx<lim)return all;
  return all.filter(m=>m>=9&&ma[me.indexOf(mvFrom(m))]===mx);
}
/* the cells and ages after a move, sorted together; ages stop at the limit */
function stayPlace(me,ma,m,lim){
  let pairs;
  if(m<9)pairs=me.map((c,i)=>[c,ma[i]]).concat([[m,0]]);
  else{const f=mvFrom(m),t=mvTo(m);pairs=me.map((c,i)=>c===f?[t,0]:[c,Math.min(lim||99,ma[i]+1)])}
  pairs.sort((a,b)=>a[0]-b[0]);return[pairs.map(p=>p[0]),pairs.map(p=>p[1])];
}
const S_WIN=10000,STAY_DEEP=8;
/* a quiet position's worth: open two-in-a-rows, the centre */
function stayEvalPos(me,op){
  let s=0;
  for(const L of LINES){let a=0,b=0;for(const c of L){if(me.includes(c))a++;else if(op.includes(c))b++}
    if(a===2&&!b)s+=6;else if(b===2&&!a)s-=6;else if(a===1&&!b)s+=1;else if(b===1&&!a)s-=1}
  if(me.includes(4))s+=2;if(op.includes(4))s-=2;
  return s;
}
function stayNegamax(me,ma,op,oa,lim,depth,alpha,beta,ply,S){
  if(++S.n%2048===0&&performance.now()>S.end)throw S;
  const ms=stayMoves(me,ma,op,lim);if(!ms.length)return -(S_WIN-ply);
  for(const m of ms){const [nm]=stayPlace(me,ma,m,lim);if(winLine(nm))return S_WIN-ply-1}
  if(depth<=0)return stayEvalPos(me,op);
  const key=me.join("")+ma.join("")+"|"+op.join("")+oa.join("")+"|"+depth,hit=S.tt.get(key);
  if(hit!==undefined&&hit.lo<=alpha)return alpha;
  if(hit!==undefined&&hit.v!==undefined)return hit.v;
  let best=-Infinity,a=alpha;
  for(const m of ms){const [nm,na]=stayPlace(me,ma,m,lim);
    const v=-stayNegamax(op,oa,nm,na,lim,depth-1,-beta,-a,ply+1,S);
    if(v>best)best=v;if(v>a)a=v;if(a>=beta)break}
  if(best>alpha&&best<beta)S.tt.set(key,{v:best});
  return best;
}
/* every move scored by looking ahead, as {c, v:"W"|"D"|"L", d, s} like the solver's own */
function stayEval(me,ma,op,oa,lim,maxDepth,ms){
  const moves=stayMoves(me,ma,op,lim),S={n:0,end:ms?performance.now()+ms:Infinity,tt:new Map()};
  let done=moves.map(c=>({c,s:0}));
  for(let d=1;d<=maxDepth;d++){
    try{const res=[];
      for(const c of moves){const [nm,na]=stayPlace(me,ma,c,lim);
        const s=winLine(nm)?S_WIN-1:-stayNegamax(op,oa,nm,na,lim,d-1,-Infinity,Infinity,1,S);res.push({c,s})}
      done=res;if(res.every(r=>Math.abs(r.s)>S_WIN-200))break}
    catch(e){if(e!==S)throw e;break}
  }
  return done.map(r=>r.s>S_WIN-200?{c:r.c,v:"W",d:S_WIN-r.s,s:r.s}:r.s<-(S_WIN-200)?{c:r.c,v:"L",d:S_WIN+r.s,s:r.s}:{c:r.c,v:"D",d:99,s:r.s});
}
/* a fixed depth rather than "until time runs out", so it plays the same on every device and the server can replay it */
function stayPick(me,ma,op,oa,lim,level,R=Math.random){
  const rnd=a=>a[Math.floor(R()*a.length)];
  const deep=level==="perfect"?STAY_DEEP:level==="medium"?3:1;
  const ms=stayEval(me,ma,op,oa,lim,deep);
  const wins=ms.filter(m=>m.v==="W"),draws=ms.filter(m=>m.v==="D"),losses=ms.filter(m=>m.v==="L");
  const best=()=>{
    if(wins.length){const md=Math.min(...wins.map(m=>m.d));return rnd(wins.filter(m=>m.d===md)).c}
    if(draws.length){const top=Math.max(...draws.map(m=>m.s));return rnd(draws.filter(m=>m.s>=top-1)).c}
    const mx=Math.max(...losses.map(m=>m.d));return rnd(losses.filter(m=>m.d===mx)).c;
  };
  if(level==="perfect")return best();
  const now=wins.filter(m=>m.d===1);if(now.length)return now[0].c;
  const safe=ms.filter(m=>m.v!=="L"||m.d>2);
  if(level==="medium")return R()<.6?best():(safe.length?rnd(safe).c:rnd(ms).c);
  return R()<.5&&safe.length?rnd(safe).c:rnd(ms).c;
}

export { RULES, LINES, evalMoves, legal, place, winLine, stayMoves, stayPlace, stayEval, stayPick, pickMove, seededRng, STAY_DEEP };
