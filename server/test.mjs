import WebSocket from 'ws';
import {strict as assert} from 'node:assert';
import {setTimeout as wait} from 'node:timers/promises';
const url=process.argv[2]||'http://127.0.0.1:8797';
let checks=0;
const ok=(b,m)=>{assert(b,m);checks++};
const peers=[];
function connect(data){
 const ws=new WebSocket(url.replace(/^http/,'ws')+'/ws/'+room,{origin:url});
 const info={ws,send:m=>ws.send(JSON.stringify(m)),events:[]};
 peers.push(info);
 const keepAlive=setInterval(()=>{
  if(ws.readyState===1)info.send({t:'ping',at:Date.now()});
  else if(ws.readyState>=2)clearInterval(keepAlive)
 },2000);
 ws.onopen=()=>info.send({t:'hello',jet:0,paint:0,bins:[],...data});
 ws.onmessage=e=>{const m=JSON.parse(e.data);info[m.t]=m;info.events.push(m.t)};
 ws.onerror=()=>console.log('WebSocket unavailable');
 return info
}
let room;
async function until(pred,desc,limit=26000){
 for(let i=0;i<limit/40;i++){if(pred()){ok(true,desc);return}await wait(40)}
 throw Error(desc+' '+peers.map(x=>[x.error?.reason,x.events.slice(-2)]))
}
const plan={region:2,light:1,wx:4};
try{
for(const cap of [2,4]){
 room='T'+crypto.randomUUID().replace(/[^a-f]/g,'').toUpperCase().slice(0,5).padEnd(5,'Z');
 const a=connect({create:true,name:'HAWK',plan,cap});await until(()=>a.seat,'create');
 const b=connect({name:'VIPER'});await until(()=>b.seat,'join');
 const party=[a,b];
 if(cap>2)for(const name of ['GHOST','SUN']){const c=connect({name});await until(()=>c.seat,'join');party.push(c)}
 const extra=connect({name:'EXTRA'});await until(()=>extra.error?.reason==='Room full','limit');
 b.send({t:'start'});await wait(160);ok(!a.lobby.play,'host authority');
 for(const x of party.slice(1))x.send({t:'ready'});
 await until(()=>a.lobby.list.slice(1).every(p=>p.ready),'ready');
 a.send({t:'start'});await until(()=>party.every(x=>x.frame),'spawn');ok(a.lobby.plan.wx===4&&b.frame.players.length===cap,'weather and players');
 const timer=setInterval(()=>{for(const x of party)if(x.ws.readyState===1)x.send({t:'ping',at:Date.now()})},66);
 await until(()=>a.frame.ms>=0,'launch');
 if(cap===4)a.send({t:'fly',a:[0,870,-840,-Math.PI/4,0,0,146],run:1,life:1});
 const fire=slot=>a.send({t:'fire',w:2,slot,target:b.seat.id,run:1,life:1});
 fire(0);await until(()=>b.frame.shots.some(s=>s[2]===b.seat.id),'launch visible');b.send({t:'flare',run:1,life:1});
 await until(()=>party.every(x=>x.flare)&&!b.frame.shots.length,'flares');
 fire(1);await until(()=>party.every(x=>x.hit?.hp===0&&x.hit.id===b.seat.id),'kill for all');
 await until(()=>party.every(x=>x.frame.players[0][3]===1),'score synced');
 b.ws.close();await until(()=>!a.lobby.list[1].online,'disconnected');
 const resumed=connect({resume:b.seat.token});party[1]=resumed;
 await until(()=>resumed.seat&&resumed.frame,'resume');ok(resumed.seat.id===b.seat.id,'same seat');
 await until(()=>resumed.frame.players[1][1]===2,'respawn');
 a.send({t:'bye'});await until(()=>resumed.lobby.host===b.seat.id,'new host');
 if(cap===2)ok(!resumed.lobby.play,'end');
 clearInterval(timer);for(const p of party.slice(1))p.send({t:'bye'});
 console.log('PASS',cap,checks)
}
}catch(e){console.log(e.message);process.exitCode=1}finally{for(const x of peers)x.ws.close();setTimeout(()=>process.exit(process.exitCode||0),350)}
