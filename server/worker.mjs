// Patrol 10 • One ephemeral match per Durable Object. No accounts or persistent player data.
const valid = (x,n)=>Number.isInteger(x)&&x>=0&&x<n;
const origins = new Set(['https://nisihan.github.io','https://patrol-autumn-flight.funalbum16.chatgpt.site']);
export default {
 fetch(req,env){
  const u=new URL(req.url), origin=req.headers.get('Origin');
  if(u.pathname==='/health')return Response.json({game:'patrol',protocol:10});
  const code=u.pathname.match(/^\/ws\/([A-HJ-NP-Z2-9]{6})$/)?.[1];
  if(!code||req.headers.get('Upgrade')?.toLowerCase()!=='websocket')return new Response('Not found',{status:404});
  if(origin!==u.origin&&!origins.has(origin))return new Response('Origin denied',{status:403});
  return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(req)
 }
};
const dir=(a,b=0)=>[Math.sin(a)*Math.cos(b),Math.sin(b),Math.cos(a)*Math.cos(b)];
const shift=(p,v,k)=>p.map((x,i)=>x+k*v[i]);
const gap=(a,b)=>Math.hypot(...shift(a,b,-1));
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const norm=v=>v.map(x=>x/(Math.hypot(...v)||1));
const rnd=x=>Math.round(1000*x)/1000;
const weapons=[ // range, cone, recharge, damage, speed
 [1430,.795,5800,100,857],[760,.55,3300,80,720],[2350,.94,8600,180,1320],[1150,.72,7200,90,810]
];
const send=(ws,o)=>{try{ws.send(JSON.stringify(o))}catch{}};
function reject(ws,reason){send(ws,{t:'error',reason});try{ws.close(1008,reason)}catch{}}
class Match {
 constructor(){
  this.seats=new Map();this.run=0;this.play=false;this.shots=[];this.serial=0;this.host=0;this.result='';
 }
 all(obj){for(const p of this.seats.values())if(p.ws)send(p.ws,obj)}
 roster(){
  this.all({t:'lobby',host:this.host,run:this.run,play:this.play,plan:this.plan,cap:this.cap,result:this.result,
   list:[...this.seats.values()].map(({id,name,jet,model,paint,bins,ready,score,ws})=>({id,name,jet,model,paint,bins,ready,score,online:!!ws}))})
 }
 drop(p,now){
  this.seats.delete(p.id);this.shots=this.shots.filter(s=>s.owner!==p.id&&s.target!==p.id);
  if(!this.seats.size){this.play=false;this.result='';this.host=0;return}
  if(this.host===p.id)this.host=[...this.seats.values()].find(x=>x.ws)?.id||this.seats.keys().next().value;
  if(this.play&&this.seats.size<2)this.end('LAST PILOT • ROUND ENDED');
  else this.roster()
 }
 prune(now){
  for(const p of this.seats.values()){
   if(p.ws&&now-p.seen>16000){const ws=p.ws;p.ws=null;p.seen=now;try{ws.close(4000,'Timeout')}catch{}this.roster()}
   if(!p.ws&&now-p.seen>30000)this.drop(p,now)
  }
 }
 disconnect(ws,now=Date.now()){
  for(const p of this.seats.values())if(p.ws===ws){p.ws=null;p.seen=now;this.roster();return}
 }
 join(ws,m,now){
  let p;
  if(m.resume){
   p=[...this.seats.values()].find(q=>q.token===m.resume);
   if(!p)return reject(ws,'Session expired');
   const old=p.ws;p.ws=ws;p.seen=now;
   if(old&&old!==ws)try{old.close(4001,'Reconnected')}catch{}
  }else{
   if(m.create){
    if(this.seats.size)return reject(ws,'Code in use. Try again');
    if(![2,4].includes(m.cap)||!valid(m.plan?.region,4)||!valid(m.plan.light,4)||!valid(m.plan.wx,5))return reject(ws,'Invalid flight plan');
    this.cap=m.cap;this.plan={region:m.plan.region,light:m.plan.light,wx:m.plan.wx};this.host=1;this.result=''
   }else if(!this.seats.size)return reject(ws,'Room not found');
   if(this.play)return reject(ws,'Round already started');
   if(this.seats.size>=this.cap)return reject(ws,'Room full');
   if(!valid(m.jet,7)||(m.model!==undefined&&!valid(m.model,14))||!valid(m.paint,6)||!Array.isArray(m.bins)||![0,2].includes(m.bins.length)||!m.bins.every(x=>valid(x,4)))return reject(ws,'Check equipment');
   let id=1;while(this.seats.has(id))id++;
   const name=String(m.name||'').toUpperCase().replace(/[^A-Z0-9-]/g,'').slice(0,10)||'PILOT'+id;
   if([...this.seats.values()].some(x=>x.name===name))return reject(ws,'Callsign taken');
   p={id,ws,name,token:crypto.randomUUID(),seen:now,jet:m.jet,model:m.model??m.jet,paint:m.paint,bins:m.bins,score:0,ready:false};
   this.seats.set(id,p)
  }
  send(ws,{t:'seat',id:p.id,token:p.token});this.roster();if(this.play)this.frame(now)
 }
 spawn(p,now,first){
  const seat=[...this.seats.keys()].indexOf(p.id),yaw=2*Math.PI*seat/this.seats.size+(first?0:p.deaths*.72);
  const heading=Math.atan2(Math.sin(yaw),Math.cos(yaw));
  let pos=shift([0,870,0],dir(yaw),-840);
  if(!first){
   const lead=[...this.seats.values()].find(q=>q!==p&&q.hp);
   if(lead){pos=shift(lead.p,dir(yaw),-970);pos[1]=Math.max(800,pos[1])}
  }
  Object.assign(p,{p:pos,yaw:heading,pitch:0,bank:0,speed:146,hp:100,life:p.life+1,shield:now+(first?0:1900),at:now,
   gun:0,flare:0,roll:0,safe:0,rails:[0,0,0,0]})
 }
 start(now){
  this.run++;this.play=true;this.result='';this.startAt=now+3000;this.last=this.startAt;this.snap=0;this.shots=[];
  for(const p of this.seats.values()){
   p.deaths=p.score=p.life=0;this.spawn(p,this.startAt,true)
  }
  this.roster();this.frame(now)
 }
 end(reason){
  this.play=false;this.result=reason;this.shots=[];
  for(const p of this.seats.values())p.ready=false;
  this.roster()
 }
 input(ws,m,now=Date.now()){
  this.prune(now);
  let p=[...this.seats.values()].find(q=>q.ws===ws);
  if(!p){if(m?.t==='hello')this.join(ws,m,now);else reject(ws,'No seat');return}
  if(!m||typeof m!=='object')return;
  p.seen=now;
  if(m.t==='bye'){this.drop(p,now);try{ws.close(1000,'Left')}catch{}return}
  if(m.t==='ping')send(ws,{t:'pong',at:Number(m.at)||0});
  if(!this.play){
   if(m.t==='ready'){p.ready=!p.ready;this.roster()}
   if(m.t==='start'&&p.id===this.host&&this.seats.size>=2&&[...this.seats.values()].every(q=>q.ws&&(q===p||q.ready)))this.start(now);
   return
  }
  this.advance(now);
  if(!this.play||now<this.startAt||p.life!==m.life||!p.hp||m.run!==this.run)return;
  if(m.t==='fly'){
   const a=m.a;if(!Array.isArray(a)||a.length!==7||!a.every(Number.isFinite))return;
   const dt=Math.max(0,now-p.at),pos=a.slice(0,3);
   if(pos[1]<0||pos[1]>3000||Math.abs(a[3])>7||Math.abs(a[4])>1.7||Math.abs(a[5])>9||a[6]<0||a[6]>350||gap(p.p,pos)>125+dt*.44){
    send(ws,{t:'fix',p:p.p,y:p.yaw});return
   }
   [p.yaw,p.pitch,p.bank,p.speed]=a.slice(3);p.p=pos;p.at=now
  }else if(m.t==='flare'&&now>=p.flare){
   p.flare=now+6500;this.shots=this.shots.filter(s=>s.target!==p.id||s.w<0);this.all({t:'flare',id:p.id})
  }else if(m.t==='roll'&&now>=p.roll){p.roll=now+735;p.safe=now+520}
  else if(m.t==='fire'){
   const w=m.w,g=w===-1;
   if(g){if(now<p.gun)return;p.gun=now+74}
   else{
    if(!valid(w,4)||!valid(m.slot,4)||now<p.rails[m.slot]||(p.bins.length&&p.bins[m.slot>>1]!==w))return;
    p.rails[m.slot]=now+weapons[w][2]-75
   }
   let v=dir(p.yaw,p.pitch),q=this.seats.get(m.target);
   const [range,cone,,damage,speed]=g?[1150,.975,0,14,1240]:weapons[w];
   if(!q||q===p||!q.hp||gap(q.p,p.p)>range+80||dot(v,norm(shift(q.p,p.p,-1)))<cone-.045)q=null;
   if(q)v=norm(shift(q.p,p.p,-1));
   this.shots.push({id:++this.serial,owner:p.id,target:q?.id||0,w,p:p.p.slice(),v,damage,speed,at:now,ttl:g?1080:Math.max(2750,2*range/speed*1000+500)})
  }
 }
 advance(now){
  if(!this.play)return;
  if(now<this.startAt){if(now-this.snap>200)this.frame(now);return}
  if(now-this.last<13)return;
  if(now-this.startAt>=300000){
   const [a,b]=[...this.seats.values()].sort((x,y)=>y.score-x.score);this.end(a.score===b.score?'DRAW':a.name+' WINS');return
  }
  const dt=Math.min(200,now-this.last);this.last=now;
  for(const p of this.seats.values())if(!p.hp&&now>=p.back)this.spawn(p,now,false);
  for(let i=this.shots.length-1;i>=0;i--){
   const s=this.shots[i],target=this.seats.get(s.target);
   if(now-s.at>s.ttl||s.p[1]<0||target&&!target.hp){this.shots.splice(i,1);continue}
   if(target)s.v=norm(shift(target.p,s.p,-1));
   let step=dt*.001*s.speed*(s.w<0?1:Math.min(1,.48+(now-s.at)/520));
   let hit=false;
   for(const p of this.seats.values()){
    if(!p.hp||p.id===s.owner)continue;
    const t=Math.min(step,Math.max(0,dot(shift(p.p,s.p,-1),s.v)));
    if(gap(shift(s.p,s.v,t),p.p)>24)continue;
    hit=true;
    if(now>=p.shield&&now>=p.safe){
     const attacker=this.seats.get(s.owner);p.hp=Math.max(0,p.hp-s.damage);
     if(!p.hp){attacker.score++;p.deaths++;p.back=now+2400}
     this.all({t:'hit',id:p.id,by:s.owner,hp:p.hp,score:attacker.score,p:p.p});
     if(attacker.score>=5){this.end(attacker.name+' WINS');return}
    }
    break
   }
   if(hit)this.shots.splice(i,1);else s.p=shift(s.p,s.v,step)
  }
  if(now-this.snap>=61)this.frame(now)
 }
 frame(now){
  this.snap=now;
  this.all({t:'frame',run:this.run,ms:now-this.startAt,
   players:[...this.seats.values()].map(p=>[p.id,p.life,p.hp,p.score,...p.p.map(rnd),rnd(p.yaw),rnd(p.pitch),rnd(p.bank),rnd(p.speed),Math.max(0,p.shield-now)]),
   shots:this.shots.map(s=>[s.id,s.owner,s.target,s.w,...s.p.map(rnd),...s.v.map(rnd)])})
 }
}

export class FlightRoom {
 constructor(){this.game=new Match();this.clients=new Set()}
 async fetch(){
  if(this.clients.size>=12)return new Response('Busy',{status:429});
  const [client,ws]=Object.values(new WebSocketPair());
  ws.accept();this.clients.add(ws);
  const start=Date.now();let at=start,count=0;
  const close=()=>{this.clients.delete(ws);this.game.disconnect(ws)};
  ws.addEventListener('close',close);ws.addEventListener('error',close);
  ws.addEventListener('message',e=>{
   const now=Date.now();
   if(now-at>=1000){at=now;count=0}
   if(++count>64||typeof e.data!=='string'||e.data.length>700){reject(ws,'Invalid input');return}
   let m;try{m=JSON.parse(e.data)}catch{reject(ws,'Invalid message');return}
   this.game.input(ws,m,now)
  });
  setTimeout(()=>{if(this.clients.has(ws)&&![...this.game.seats.values()].some(p=>p.ws===ws))reject(ws,'Join timeout')},6500);
  return new Response(null,{status:101,webSocket:client})
 }
}
