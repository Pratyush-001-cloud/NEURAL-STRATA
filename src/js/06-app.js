const NODES=['node_1','node_2'];
const COLOR={node_1:'#7cc6f0',node_2:'#c4a6ff'};
const MAXPTS=240, MAXINV=80;
const RANGES={acceleration:[-1,5],displacement_mm:[0,100],tilt_x:[-45,45],inv_v:[0,3]};
const series={},invSeries={};
NODES.forEach(n=>{series[n]={acceleration:[],displacement_mm:[],tilt_x:[]};invSeries[n]={inv_v:[]};});

const NODE_META={
  node_1:{name:'Node 1 — Mesh E5',sub:'STM32 MONUMENT · NORTH GRID · OVER DRIFT A (LEVEL 1)',cell:'E5'},
  node_2:{name:'Node 2 — Mesh E8',sub:'STM32 MONUMENT · WEST GRID · OVER DRIFT B (LEVEL 2)',cell:'E8'}
};

const CELL_COUNT=NS_MESH.count;
const MESH_CELLS=NS_MESH.nums.map((n,i)=>{
  const id='E'+n, slot=n-1, col=slot%4, row=Math.floor(slot/4);
  const ns=['NORTH','CENTRE','SOUTH'][row];
  const ew=['WEST','WEST-CENTRE','EAST-CENTRE','EAST'][col];
  return {
    id, num:n, idx:i, slot, row, col,
    lvl:NS_MESH.levelOf(n),
    jb:NS_MESH.jbOf(n),
    grid:'R'+(row+1)+' / C'+(col+1),
    zone:ns+' GRID · '+ew,
    batt:(3.71+((slot*37)%23)/100).toFixed(2),
    solar:(11+((slot*53)%40)/10).toFixed(1),
    rssi:-(62+((slot*29)%34))
  };
});
const CELL_BY_ID={}; MESH_CELLS.forEach(c=>CELL_BY_ID[c.id]=c);
const CELL_ADJ=MESH_CELLS.map(()=>[]);
MESH_CELLS.forEach(a=>{MESH_CELLS.forEach(b=>{
  if(a===b)return;
  if(Math.abs(a.row-b.row)+Math.abs(a.col-b.col)===1)CELL_ADJ[a.idx].push(b.id);
});});
const MSG={
  NOMINAL:'Slope stable. Deformation acceleration near zero across all instrumented cells.',
  WARNING:'Sustained acceleration detected. Time-to-failure countdown initiated, pre-evacuation protocols logged.',
  CRITICAL:'Terminal threshold breached (a ≥ 3.0 mm/s²). Structural failure predicted — drifts blocked, muster called.'
};

const STATUSES=['NOMINAL','WARNING','CRITICAL'];
function num(v,fb,lo,hi){
  if(typeof v==='string')v=v.trim()===''?NaN:Number(v);
  if(typeof v!=='number'||!isFinite(v))return fb;
  if(lo!==undefined&&v<lo)v=lo;
  if(hi!==undefined&&v>hi)v=hi;
  return v;
}
function status(v,fb){
  const s=String(v==null?'':v).trim().toUpperCase();
  return STATUSES.indexOf(s)>=0?s:(fb||'NOMINAL');
}
const routeState=v=>String(v==null?'':v).trim().toUpperCase()==='BLOCKED'?'BLOCKED':'OPEN';
function text(v,fb,maxLen){
  fb=(fb===undefined)?'—':fb;
  if(v==null||v===''||typeof v==='boolean')return fb;
  if(typeof v==='number')return isFinite(v)?String(v):fb;
  if(typeof v!=='string'){
    if(typeof v!=='object')return fb;
    return fb;
  }
  const s=v.replace(/[\u0000-\u001f\u007f]/g,'').trim();
  if(!s)return fb;
  return s.length>(maxLen||64)?s.slice(0,maxLen||64)+'…':s;
}
function cleanNode(n,fb){
  n=(n&&typeof n==='object')?n:{};
  fb=fb||{};
  return {
    status:status(n.status,fb.status),
    displacement_mm:num(n.displacement_mm,num(fb.displacement_mm,0),0,100),
    tilt_x:num(n.tilt_x,num(fb.tilt_x,0),-45,45),
    acceleration:num(n.acceleration,num(fb.acceleration,0),-1,50)
  };
}
const ZONES=['Tunnel A','Tunnel B','Evacuating A','Evacuating B','Safe Exit','Headframe'];
function cleanTelemetry(d){
  d=(d&&typeof d==='object')?d:{};
  const nodes={};
  NODES.forEach(n=>{nodes[n]=cleanNode(d.nodes&&d.nodes[n],
    lastTelemetry&&lastTelemetry.nodes?lastTelemetry.nodes[n]:null);});
  const ug=(d.underground&&typeof d.underground==='object')?d.underground:{};
  const log=Array.isArray(d.rfid_log)?d.rfid_log.slice(0,64):[];
  const derived=NODES.reduce((w,n)=>
    STATUSES.indexOf(nodes[n].status)>STATUSES.indexOf(w)?nodes[n].status:w,'NOMINAL');
  const st=STATUSES.indexOf(String(d.system_status||'').trim().toUpperCase())>=0
    ? String(d.system_status).trim().toUpperCase() : derived;
  let ttf=d.ttf_seconds;
  ttf=(ttf==null||ttf==='N/A')?'N/A':num(ttf,'N/A',0,86400);
  return {
    system_status:st,
    ttf_seconds:ttf,
    nodes,
    underground:{route_A_status:routeState(ug.route_A_status),
                 route_B_status:routeState(ug.route_B_status)},
    rfid_log:log.filter(r=>r&&typeof r==='object').map(r=>({
      id:text(r.id,'—'), name:text(r.name,'—'),
      zone:ZONES.indexOf(String(r.zone))>=0?String(r.zone):'Headframe',
      time:text(r.time,'--:--:--')
    })),
    timestamp:d.timestamp
  };
}
function cleanExtended(e){
  e=(e&&typeof e==='object')?e:{};
  const nodes={};
  NODES.forEach(n=>{const v=(e.nodes&&e.nodes[n])||{};
    nodes[n]={velocity:num(v.velocity,0,-100,100),
              peak_acceleration:num(v.peak_acceleration,0,-1,999)};});
  const mu=(e.muster&&typeof e.muster==='object')?e.muster:{};
  const total=num(mu.total,0,0,9999);
  const events=Array.isArray(e.events)?e.events:[];
  return {
    mode:(String(e.mode||'').toUpperCase()==='LIVE')?'LIVE':'SIM',
    nodes,
    muster:{total,underground:num(mu.underground,0,0,total||9999),
            safe:num(mu.safe,0,0,total||9999)},
    events:events.filter(v=>v&&typeof v==='object').slice(0,64).map(v=>({
      time:text(v.time,'--:--:--'), level:status(v.level), text:text(v.text,'')
    }))
  };
}
function esc(s){return String(s==null?'':s)
  .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
  .replace(/"/g,'&quot;').replace(/'/g,'&#39;');}

const SIM=(function(){
  const nowS=()=>new Date().toTimeString().slice(0,8);
  const offT=s=>new Date(Date.now()-s*1000).toTimeString().slice(0,8);
  const nodes={
    node_1:{base:5.2,tiltBase:1.1,d:5.2,tilt:1.1,v:0,a:0,status:'NOMINAL',scen:null,t:0,ph:1.3},
    node_2:{base:4.1,tiltBase:0.8,d:4.1,tilt:0.8,v:0,a:0,status:'NOMINAL',scen:null,t:0,ph:4.1}
  };
  const CREW=[['001','Deepak','Tunnel A'],['002','Anil','Tunnel A'],['003','Meera','Tunnel B'],
              ['004','Ravi','Tunnel A'],['005','Sunita','Tunnel B'],['006','Vikram','Safe Exit'],
              ['007','Pooja','Headframe'],['008','Arjun','Tunnel B'],['009','Isha','Safe Exit'],
              ['010','Kunal','Surface Camp']];
  const rfid=CREW.map((c,i)=>({id:c[0],name:c[1],zone:c[2],time:offT(4+i*11),_t:Date.now()-(4+i*11)*1000}));
  const events=[{time:nowS(),level:'NOMINAL',text:'System initialised — all cells stable, routes open.'}];
  const peak={node_1:0.05,node_2:0.02};
  let evacStage=0, evacT=0, lastT=performance.now(), T=0, warnLatch={};
  function pushEvt(level,text){events.unshift({time:nowS(),level,text}); if(events.length>40)events.pop();}
  function swipe(id,zone){
    const r=rfid.find(x=>x.id===id); if(!r)return;
    if(r.zone===zone)return;
    r.zone=zone; r.time=nowS(); r._t=Date.now();
    rfid.sort((a,b)=>b._t-a._t);
    if(rfid.length>10)rfid.length=10;
  }
  function accOf(s){
    if(!s.scen)return 0;
    const t=s.t;
    if(s.scen==='warning')return 0.95*(1-Math.exp(-t/1.6))*Math.exp(-t/10)*(t<34?1:Math.max(0,1-(t-34)/8));
    if(s.scen==='critical')return 3.6*(1-Math.exp(-t/1.4))*(1+0.12*Math.sin(t*2.1));
    return 0;
  }
  function step(h){
    T+=h;
    for(const n in nodes){
      const s=nodes[n];
      if(s.scen)s.t+=h;
      let a=s.scen?accOf(s):0.012*Math.sin(T*1.7+s.ph)+(Math.random()-0.5)*0.02;
      s.v+=a*h;
      if(!s.scen)s.v*=0.995;
      s.v=Math.max(-0.4,Math.min(12,s.v));
      s.d+=s.v*h;
      s.d=Math.max(0,Math.min(100,s.d));
      s.a+=(a-s.a)*0.55;
      s.tilt=s.tiltBase+0.5*Math.sin(T*0.07+s.ph)+s.a*0.9+0.1*Math.sin(T*0.21+s.ph*2);
      let st='NOMINAL';
      if(s.a>=3.0)st='CRITICAL';
      else if(s.scen&&s.a>0.25)st='WARNING';
      else if(!s.scen&&s.a>0.25)st='WARNING';
      if(s.scen==='warning'&&s.t>46){
        s.scen=null;s.v*=0.3;s.d=Math.min(s.d,s.base+2.5);st='NOMINAL';
        pushEvt('NOMINAL',n.toUpperCase()+' creep settled — node back to NOMINAL.');
      }
      if(s.status!=='CRITICAL'&&s.a<2.2)st=s.a<0.25?'NOMINAL':st;
      s.status=st;
      peak[n]=Math.max(peak[n]*0.999,Math.abs(s.a));
    }
    const sA=nodes.node_1.status, sB=nodes.node_2.status;
    const rA=(sA==='WARNING'||sA==='CRITICAL')?'BLOCKED':'OPEN';
    const rB=(sB==='WARNING'||sB==='CRITICAL')?'BLOCKED':'OPEN';
    if(rA==='BLOCKED'&&!warnLatch.A){warnLatch.A=true;pushEvt(sA,'ROUTE A BLOCKED — Level 1 drift LEDs red.');}
    if(rB==='BLOCKED'&&!warnLatch.B){warnLatch.B=true;pushEvt(sB,'ROUTE B BLOCKED — Level 2 drift LEDs red.');}
    if(rA==='OPEN')warnLatch.A=false; if(rB==='OPEN')warnLatch.B=false;
    const crit=sA==='CRITICAL'||sB==='CRITICAL';
    if(crit){
      if(evacStage===0){evacStage=1;evacT=T;pushEvt('CRITICAL','MUSTER CALL — crews in tunnels must evacuate.');}
      else{
        if(evacStage===1&&T-evacT>1.5){
          rfid.forEach(r=>{ if(r.zone==='Tunnel A')swipe(r.id,'Evacuating A');
                            if(r.zone==='Tunnel B')swipe(r.id,'Evacuating B'); });
          evacStage=2;evacT=T;pushEvt('CRITICAL','Crews evacuating — RFID gates live.');
        }
        if(evacStage===2&&T-evacT>6.5){
          rfid.forEach(r=>{ if(r.zone.startsWith('Evacuating'))swipe(r.id,'Safe Exit'); });
          evacStage=3;pushEvt('WARNING','All underground crews at Safe Exit.');
        }
      }
    }
    return{rA,rB};
  }
  function tick(){
    const now=performance.now();
    let dt=Math.min(1.2,(now-lastT)/1000); lastT=now;
    let routes={rA:'OPEN',rB:'OPEN'};
    let guard=0;
    while(dt>0.019&&guard++<40){ routes=step(0.02); dt-=0.02; }
    let ttf='N/A';
    for(const n in nodes){ const s=nodes[n];
      if(s.scen&&s.v>0.05&&s.a>0.5){
        const t=Math.max(3,Math.min(999,s.v/s.a));
        if(ttf==='N/A'||t<ttf)ttf=Math.round(t);
      }
    }
    const stWorst=(nodes.node_1.status==='CRITICAL'||nodes.node_2.status==='CRITICAL')?'CRITICAL':
                  (nodes.node_1.status==='WARNING'||nodes.node_2.status==='WARNING')?'WARNING':'NOMINAL';
    return{
      system_status:stWorst,
      ttf_seconds:ttf,
      nodes:{
        node_1:{status:nodes.node_1.status,tilt_x:+nodes.node_1.tilt.toFixed(2),
                displacement_mm:+nodes.node_1.d.toFixed(1),acceleration:+nodes.node_1.a.toFixed(3)},
        node_2:{status:nodes.node_2.status,tilt_x:+nodes.node_2.tilt.toFixed(2),
                displacement_mm:+nodes.node_2.d.toFixed(1),acceleration:+nodes.node_2.a.toFixed(3)}
      },
      underground:{route_A_status:routes.rA,route_B_status:routes.rB},
      rfid_log:rfid.slice(0,10)
    };
  }
  function extended(){
    const under=rfid.filter(r=>r.zone==='Tunnel A'||r.zone==='Tunnel B'||r.zone.startsWith('Evacuating')).length;
    const safe=rfid.filter(r=>r.zone==='Safe Exit').length;
    return{mode:'SIM',
      nodes:{node_1:{velocity:+nodes.node_1.v.toFixed(2),peak_acceleration:+peak.node_1.toFixed(2)},
             node_2:{velocity:+nodes.node_2.v.toFixed(2),peak_acceleration:+peak.node_2.toFixed(2)}},
      muster:{total:rfid.length,underground:under,safe},
      events:events.slice(0,24)};
  }
  function trigger(n,sev){
    const s=nodes[n];
    s.scen=sev;s.t=0;s.v=Math.max(s.v,0);
    pushEvt(sev==='critical'?'CRITICAL':'WARNING',
      n.toUpperCase()+' scenario injected — '+(sev==='critical'?'terminal creep':'sustained creep')+'.');
  }
  function rearm(){
    for(const n in nodes){const s=nodes[n];
      s.scen=null;s.v=0;s.a=0;s.d=s.base;s.tilt=s.tiltBase;s.status='NOMINAL';s.t=0;}
    evacStage=0; warnLatch={};
    const now=Date.now();
    rfid.forEach(r=>{
      const z=CREW.find(c=>c[0]===r.id);
      if(z&&r.zone!==z[2]){ r.zone=z[2]; r.time=nowS(); r._t=now; }
    });
    rfid.sort((a,b)=>b._t-a._t);
    pushEvt('NOMINAL','Drill complete — crew returning to posts, system re-armed.');
  }
  return{tick,extended,trigger,rearm};
})();

const Siren=(function(){
  let ctx=null,osc=null,lfo=null,lfoGain=null,gain=null,cur=null;
  function ensure(){
    try{
      if(!ctx)ctx=new (window.AudioContext||window.webkitAudioContext)();
      if(ctx&&ctx.state==='suspended')ctx.resume();
    }catch(e){}
  }
  function stop(){
    if(!ctx)return;
    if(gain){try{gain.gain.setTargetAtTime(0.0001,ctx.currentTime,0.05);}catch(e){}}
    const o=osc,l=lfo;
    setTimeout(()=>{try{o&&o.stop();}catch(e){} try{l&&l.stop();}catch(e){}},220);
    osc=lfo=lfoGain=gain=null; cur=null;
  }
  function play(level){
    ensure();
    if(!ctx||cur===level)return;
    stop();
    if(!ctx)return;
    cur=level;
    gain=ctx.createGain(); gain.gain.value=0.0001; gain.connect(ctx.destination);
    osc=ctx.createOscillator(); osc.type='sawtooth'; osc.frequency.value=520;
    lfo=ctx.createOscillator(); lfo.type='sine'; lfo.frequency.value=0.9;
    lfoGain=ctx.createGain(); lfoGain.gain.value=250;
    lfo.connect(lfoGain); lfoGain.connect(osc.frequency);
    osc.connect(gain); osc.start(); lfo.start();
    gain.gain.setTargetAtTime(0.07,ctx.currentTime,0.08);
  }
  ['pointerdown','keydown'].forEach(ev=>document.addEventListener(ev,ensure,{capture:true}));
  return{play,stop,get level(){return cur;}};
})();

const Horn=(function(){
  let ctx=null,osc=null,gain=null,timer=null,hi=true,on=false;
  function ensure(){
    try{
      if(!ctx)ctx=new (window.AudioContext||window.webkitAudioContext)();
      if(ctx&&ctx.state==='suspended')ctx.resume();
    }catch(e){}
  }
  function stop(){
    on=false;
    if(timer){clearInterval(timer);timer=null;}
    if(!ctx)return;
    if(gain){try{gain.gain.setTargetAtTime(0.0001,ctx.currentTime,0.05);}catch(e){}}
    const o=osc; setTimeout(()=>{try{o&&o.stop();}catch(e){}},220);
    osc=gain=null;
  }
  function play(){
    ensure();
    if(!ctx||on)return;
    on=true;
    gain=ctx.createGain(); gain.gain.value=0.0001; gain.connect(ctx.destination);
    osc=ctx.createOscillator(); osc.type='square'; osc.frequency.value=600;
    osc.connect(gain); osc.start();
    gain.gain.setTargetAtTime(0.045,ctx.currentTime,0.06);
    hi=true;
    timer=setInterval(()=>{ if(!osc||!ctx)return; hi=!hi;
      try{osc.frequency.setValueAtTime(hi?600:450,ctx.currentTime);}catch(e){} },420);
  }
  ['pointerdown','keydown'].forEach(ev=>document.addEventListener(ev,ensure,{capture:true}));
  return{play,stop,get on(){return on;}};
})();

const SURF_ALARM=(function(){
  const HOLD_MS=6000;
  const LV=[
    {lvl:1,node:'node_1',s:[0,1],tunnel:'TUNNEL A',exitEl:'tcAexit'},
    {lvl:2,node:'node_2',s:[2,3],tunnel:'TUNNEL B',exitEl:'tcBexit'}
  ];
  const STAGE_TXT=['WATCH','ALERT','EVACUATE'];
  const st={stage:[0,0],since:[0,0],lowerSince:[null,null],reason:['',''],ttf:[null,null],
            central:0,silenced:false,muteAt:0,last:null,dismissed:false};

  function evaluate(nd,cells,ttfSec){
    const status=nd?nd.status:'NOMINAL', acc=nd?+nd.acceleration||0:0;
    cells=cells||[];
    const critCell=cells.filter(c=>c.status==='CRITICAL')[0], warnCell=cells.filter(c=>c.status==='WARNING')[0];
    if(status==='CRITICAL')       return {stage:2,reason:'TERMINAL CREEP · a = '+acc.toFixed(2)+' mm/s² · CRITICAL'};
    if(critCell)                  return {stage:2,reason:'MESH CELL '+critCell.id+' CRITICAL · GROUND FAILING'};
    if(acc>=2.0)                  return {stage:2,reason:'ACCELERATION '+acc.toFixed(2)+' mm/s² ≥ 2.0 PRE-EMPT LIMIT'};
    if(status==='WARNING'&&ttfSec!==null)
                                  return {stage:2,reason:'TIME-TO-FAILURE CONVERGING · '+(fmtTTF(ttfSec)||'')};
    if(status==='WARNING')        return {stage:1,reason:'SUSTAINED CREEP · a = '+acc.toFixed(2)+' mm/s² · RESTRICT ACCESS'};
    if(warnCell)                  return {stage:1,reason:'MESH CELL '+warnCell.id+' WARNING · GROUND DISTURBANCE · RESTRICT ACCESS'};
    return {stage:0,reason:''};
  }

  function log(i,from,to,reason){
    const L=LV[i];
    const live=hornsOf(i);
    const who=live.length?live.map(k=>'S'+(k+1)).join(' + '):'';
    const act2=who?who+' HORN + STROBE':'NO LOCAL HORN (S'+(L.s[0]+1)+'/S'+(L.s[1]+1)+' OFF AIR) — M-01 SITE ALARM';
    const act1=who?who+' STROBE':'NO LOCAL STROBE — M-01 RELAY';
    const msg=to===2?'EVACUATION ALARM · LEVEL '+L.lvl+' · '+act2+' · '+reason+' · M-01 SITE RELAY':
              to===1?'SURFACE-NODE ALERT · LEVEL '+L.lvl+' · '+act1+' · '+reason:
                     'SURFACE-NODE ALARM CLEARED · LEVEL '+L.lvl+' · GROUND NOMINAL FOR '+(HOLD_MS/1000|0)+' s';
    if(window.NSD&&NSD.ledger)try{NSD.ledger.add(msg,{actor:'SURFACE NODE',sev:to===2?'CRITICAL':to===1?'WARNING':'INFO'});}catch(e){}
    if(window.NSD&&NSD.toast)try{NSD.toast(to===2
      ? '<b style="color:#ff9d9d">EVACUATE · LEVEL '+L.lvl+'</b> — '+(who?'surface node'+(live.length>1?'s ':' ')+who+' sounding horn + strobe.':'both surface nodes of this level are off air — M-01 is sounding the site alarm.')+' '+NSD.esc(reason)+'. Clear '+L.tunnel+' now.'
      : to===1 ? '<b style="color:#ffc061">ALERT · LEVEL '+L.lvl+'</b> — '+(who?who+' strobe on':'no local strobe, M-01 relaying')+' · '+NSD.esc(reason)+'.'
      : '<b style="color:#8ff0b0">LEVEL '+L.lvl+' alarm cleared</b> — surface nodes back on watch.');}catch(e){}
    try{document.dispatchEvent(new CustomEvent('ns:surface-alarm',{detail:{level:L.lvl,from,to,stage:STAGE_TXT[to],reason,horns:live.map(k=>'S'+(k+1))}}));}catch(e){}
    if(to===2&&window.NSD&&NSD.escalate)try{NSD.escalate('critical');}catch(e){}
  }
  function faults(){return (window.SURF&&SURF.api&&SURF.api.fault)||{s:[false,false,false,false],central:false};}
  function hornsOf(i){return LV[i].s.filter(k=>!faults().s[k]);}

  function update(d){
    const now=Date.now();
    const ttf=(d.ttf_seconds==='N/A'||d.ttf_seconds==null)?null:+d.ttf_seconds;
    const mesh=(window.SURF&&SURF.api&&SURF.api.mesh&&SURF.api.mesh.stat)||[];
    let changed=false;
    LV.forEach((L,i)=>{
      const nd=d.nodes[L.node];
      const cells=MESH_CELLS.filter(c=>c.lvl===L.lvl&&!CELL_OF[c.id]).map(c=>({id:c.id,status:mesh[c.idx]||'NOMINAL'}));
      const active=nd&&nd.status!=='NOMINAL';
      const ev=evaluate(nd,cells,active?ttf:null);
      const cur=st.stage[i];
      if(ev.stage>=cur){
        st.lowerSince[i]=null;
        if(ev.stage>cur){log(i,cur,ev.stage,ev.reason);st.since[i]=now;st.silenced=false;st.dismissed=false;changed=true;}
        st.stage[i]=ev.stage; if(ev.stage>0)st.reason[i]=ev.reason;
      }else{
        if(st.lowerSince[i]===null)st.lowerSince[i]=now;
        if(now-st.lowerSince[i]>=HOLD_MS){
          log(i,cur,ev.stage,ev.reason);st.stage[i]=ev.stage;st.since[i]=now;st.lowerSince[i]=null;
          st.reason[i]=ev.reason;changed=true;
        }
      }
      st.ttf[i]=(st.stage[i]===2&&active)?ttf:null;
    });
    st.central=Math.max(st.stage[0],st.stage[1]);
    publish(d,changed);
  }

  function publish(d,changed){
    const f=faults();
    const s=[0,0,0,0];
    LV.forEach((L,i)=>L.s.forEach(k=>{s[k]=f.s[k]?0:st.stage[i];}));
    const worstI=st.stage[0]>=st.stage[1]?0:1;
    const levelsOn=LV.filter((L,i)=>st.stage[i]===st.central&&st.central>0).map(L=>L.lvl);
    const ttfLbl=st.ttf[worstI]!==null?fmtTTF(st.ttf[worstI]):null;
    const txt=st.central===2?('EVACUATE · LEVEL '+levelsOn.join(' + ')):st.central===1?('ALERT · LEVEL '+levelsOn.join(' + ')):'';
    if(window.SURF&&SURF.api){
      SURF.api.alarm={s,central:st.central,lvl:st.stage.slice(),txt,ttf:ttfLbl,since:st.since[worstI],
        exit:(document.getElementById(LV[worstI].exitEl)||{}).textContent||'EAST AIR SHAFT'};
      if(SURF.scene)SURF.scene.wantRender=true;
    }
    const ban=document.getElementById('evacBanner'), pill=document.getElementById('evacPill');
    if(ban){
      const on=st.central>0, shown=on&&!st.dismissed;
      const viewOpen=!!document.querySelector('.view.on');
      const lvTxt=on?((levelsOn.length>1?'LEVELS ':'LEVEL ')+levelsOn.join(' + ')):'';
      ban.classList.toggle('on',shown);ban.classList.toggle('evac',st.central===2);ban.classList.toggle('alert',st.central===1);
      ban.setAttribute('aria-hidden',shown?'false':'true');
      if(pill){
        pill.classList.toggle('on',on&&st.dismissed);pill.classList.toggle('evac',st.central===2);
        pill.classList.toggle('alert',st.central===1);pill.classList.toggle('mini',viewOpen);
        const pt=document.getElementById('evacPillTxt');
        if(pt&&on)pt.textContent='⚠ '+STAGE_TXT[st.central]+' · '+lvTxt+(ttfLbl?' · '+ttfLbl:'')+' · SHOW';
      }
      if(shown){
        ban.classList.toggle('mini',viewOpen);
        ban.classList.toggle('ug',!viewOpen&&typeof MODE!=='undefined'&&MODE==='underground');
        const parts=[], shortParts=[];
        LV.forEach((L,i)=>{ if(!st.stage[i])return;
          const live=hornsOf(i), exit=(document.getElementById(L.exitEl)||{}).textContent||'MAIN SHAFT';
          const who=live.length?live.map(k=>'S'+(k+1)).join('+'):'';
          const act=who?who+(st.stage[i]===2?' HORN+STROBE':' STROBE'):(st.stage[i]===2?'NO LOCAL HORN · M-01 SITE ALARM':'NO LOCAL STROBE · M-01 RELAY');
          parts.push('L'+L.lvl+': '+act+(st.stage[i]===2?' → EXIT '+exit:' · RESTRICT ACCESS'));
          if(st.stage[i]===st.central)shortParts.push(act);
        });
        const mini=document.getElementById('ebMini');
        if(mini)mini.textContent=lvTxt+(ttfLbl?' · '+ttfLbl:'')+' · '+shortParts.join(' · ');
        document.getElementById('ebStage').textContent=STAGE_TXT[st.central];
        document.getElementById('ebHead').textContent=lvTxt+
          (st.central===2?' · GROUND COLLAPSE PREDICTED':' · GROUND MOVEMENT')+(ttfLbl?' · '+ttfLbl:'');
        document.getElementById('ebSub').textContent=(st.reason[worstI]?st.reason[worstI]+' · ':'')+parts.join(' · ')+
          (f.central?' · M-01 OFF AIR — NODES SOUNDING LOCALLY':(st.central===2?' · M-01 SITE RELAY':''));
        ban.title=document.getElementById('ebHead').textContent+' — '+document.getElementById('ebSub').textContent;
        const sb=document.getElementById('ebSilence');
        if(sb){const mutable=st.central===2;sb.style.display=mutable?'':'none';
          sb.classList.toggle('done',st.silenced);
          sb.textContent=viewOpen?(st.silenced?'ROOM MUTED':'MUTE ROOM'):(st.silenced?'ROOM AUDIO SILENCED · MASTS STILL SOUNDING':'SILENCE ROOM AUDIO');}
      }
    }
    if(typeof surfChipPaint==='function')surfChipPaint();
    const ht=document.getElementById('hornTxt');
    if(ht){
      const on=[0,1,2,3].filter(k=>s[k]===2).map(k=>'S'+(k+1));
      const al=[0,1,2,3].filter(k=>s[k]===1).map(k=>'S'+(k+1));
      ht.textContent=on.length?('SOUNDING · '+on.join(' ')+(al.length?' · STROBE '+al.join(' '):'')):
                     al.length?('STROBE · '+al.join(' ')):'STANDBY · S1–S4';
      ht.style.color=on.length?'var(--crit)':al.length?'var(--amber-2)':'var(--faint)';
    }
    const tl=document.getElementById('tarpLive');
    if(tl)tl.textContent=st.central===0?'all four nodes on WATCH':
      LV.map((L,i)=>'Level '+L.lvl+' '+STAGE_TXT[st.stage[i]]+' ('+(hornsOf(i).map(k=>'S'+(k+1)).join('/')||'no horn')+')').join(' · ');
    const tg=document.getElementById('tgSiren');
    const audioOn=!tg||tg.classList.contains('on');
    if(st.central===2&&audioOn&&!st.silenced){Siren.stop();Horn.play();}
    else Horn.stop();
  }

  function rearm(){
    LV.forEach((L,i)=>{ if(st.stage[i]>0)log(i,st.stage[i],0,'RE-ARMED'); st.stage[i]=0;st.lowerSince[i]=null;st.reason[i]='';st.ttf[i]=null; });
    st.central=0;st.silenced=false;st.dismissed=false;
    Horn.stop();
    const pill=document.getElementById('evacPill'); if(pill)pill.classList.remove('on','evac','alert');
    if(window.SURF&&SURF.api)SURF.api.alarm={s:[0,0,0,0],central:0,lvl:[0,0],txt:'',ttf:null,since:0};
    const ban=document.getElementById('evacBanner');
    if(ban){ban.classList.remove('on','evac','alert');ban.setAttribute('aria-hidden','true');}
    if(typeof surfChipPaint==='function')surfChipPaint();
  }
  function silence(){
    if(st.central!==2)return;
    st.silenced=true;st.muteAt=Date.now();Horn.stop();
    if(window.NSD&&NSD.ledger)try{NSD.ledger.add('EVACUATION HORN · CONTROL-ROOM AUDIO SILENCED · MAST HORNS REMAIN ON',{actor:'OPERATOR',sev:'INFO'});}catch(e){}
    const sb=document.getElementById('ebSilence');
    if(sb){sb.classList.add('done');sb.textContent=document.querySelector('.view.on')?'ROOM MUTED':'ROOM AUDIO SILENCED · MASTS STILL SOUNDING';}
  }
  function dismiss(){
    if(st.central===0)return;
    st.dismissed=true;
    const ban=document.getElementById('evacBanner'); if(ban){ban.classList.remove('on');ban.setAttribute('aria-hidden','true');}
    const pill=document.getElementById('evacPill'); if(pill)pill.classList.add('on');
    if(window.NSD&&NSD.ledger)try{NSD.ledger.add('EVACUATION POP-UP DISMISSED ON CONSOLE · ALARM REMAINS ACTIVE · HORNS + STROBES ON',{actor:'OPERATOR',sev:'INFO'});}catch(e){}
  }
  function restore(){
    st.dismissed=false;
    const pill=document.getElementById('evacPill'); if(pill)pill.classList.remove('on');
    if(st.central>0){const ban=document.getElementById('evacBanner'); if(ban){ban.classList.add('on');ban.setAttribute('aria-hidden','false');}}
  }
  (function bind(){
    const sb=document.getElementById('ebSilence'), mb=document.getElementById('ebMap'),
          xb=document.getElementById('ebClose'), pl=document.getElementById('evacPill');
    if(!sb||!mb||!xb||!pl){document.addEventListener('DOMContentLoaded',bind,{once:true});return;}
    sb.addEventListener('click',silence);
    mb.addEventListener('click',()=>{ if(MODE!=='underground')setMode('underground'); show('evacmap'); });
    xb.addEventListener('click',dismiss);
    pl.addEventListener('click',restore);
  })();
  document.addEventListener('visibilitychange',()=>{ if(document.hidden)Horn.stop(); });
  return {update,rearm,silence,dismiss,restore,evaluate,HOLD_MS,
          get state(){return {stage:st.stage.slice(),central:st.central,reason:st.reason.slice(),silenced:st.silenced,dismissed:st.dismissed};},
          hornOn(){return Horn.on;}};
})();
let LAST_DATA=null;

const cellsEl=document.getElementById('cells');
const CELL_OF={}; NODES.forEach(n=>CELL_OF[NODE_META[n].cell]=n);

const SURF_CHIPS=['S1','S2','S3','S4','M-01'];
function surfChipPaint(){
  SURF_CHIPS.forEach(id=>{
    const el=document.getElementById('sf_'+id); if(!el)return;
    const bad=!!(window.SURF&&SURF.surfaceState&&SURF.surfaceState(id));
    const A=(window.SURF&&SURF.api&&SURF.api.alarm)||{s:[0,0,0,0],central:0};
    const al=bad?0:(id==='M-01'?A.central:A.s[parseInt(id.slice(1),10)-1])||0;
    el.classList.toggle('live',!bad);
    el.classList.toggle('crit',bad);
    el.classList.toggle('evac',al===2);
    el.classList.toggle('alert',al===1);
    el.title=(id==='M-01'?'Main hub M-01 (surface gateway)':'Surface node '+id)+
      (bad?' — FAILED · click to restore':
       al===2?(id==='M-01'?' — RELAYING SITE EVACUATION ALARM':' — EVACUATION ALARM · HORN + STROBE ON')+' · click to run a failure':
       al===1?' — ALERT · STROBE ON · click to run a failure':' — healthy · click to run a failure');
  });
}
cellsEl.innerHTML=SURF_CHIPS.map(id=>{
  const nm=id==='M-01'?'Main hub M-01 (surface gateway)':'Surface node '+id;
  return `<button type="button" class="cell live${id==='M-01'?' wide':''}" id="sf_${id}" data-surf="${id}"
    title="${nm} — click to run a failure" aria-label="${nm}, run a failure or restore">${id}</button>`;
}).join('');
cellsEl.querySelectorAll('[data-surf]').forEach(b=>b.addEventListener('click',()=>surfaceFail(b.dataset.surf)));

function surfaceFail(id){
  if(!window.SURF||!SURF.toggleSurface)return;
  const state=SURF.toggleSurface(id);
  if(state===null)return;
  const bad=state==='failed';
  const nm=id==='M-01'?'Main hub M-01':'Surface node '+id;
  const lvl=(id==='S1'||id==='S2')?'Level 1':(id==='S3'||id==='S4')?'Level 2':'both levels';
  NSD.ledger.add(bad
    ? 'SURFACE NODE '+id+' SILENT · 433 MHz DROP LOST · '+(id==='M-01'?'GATEWAY STORE-AND-FORWARD ONLY':lvl.toUpperCase()+' COVERAGE DEGRADED')
    : 'SURFACE NODE '+id+' RESTORED · RADIO DROP RE-ESTABLISHED',
    {actor:'OPERATOR',sev:bad?'WARNING':'INFO'});
  NSD.toast(bad
    ? ('<b>'+nm+'</b> failed — '+(id==='M-01'?'the surface gateway is down; nodes buffer locally.':
       'its radio drop to the main hub is dead, so '+lvl+' loses that instrument.'))
    : ('<b>'+nm+'</b> restored — radio drop and telemetry back.'));
  surfChipPaint();
  if(window.SURF.scene) SURF.scene.wantRender=true;
}
surfChipPaint();

document.getElementById('nodeCards').innerHTML=NODES.map(n=>{
  const m=NODE_META[n];
  return `<div class="panel" id="card_${n}">
    <h4><span>${m.name}</span><span id="pill_${n}" style="color:var(--ok)">NOMINAL</span></h4>
    <div class="pb">
      <div style="font-size:9.5px;letter-spacing:.13em;color:var(--faint);margin-bottom:13px">${m.sub}</div>
      <div class="metrics">
        <div class="m"><div class="k">DISPLACEMENT</div>
          <div class="v"><span id="d_${n}">0.0</span><span class="u">mm</span></div>
          <div class="bar"><i id="db_${n}" style="left:0;width:1.5%;background:linear-gradient(90deg,#2a6f8f,#7cc6f0)"></i></div>
          <div class="sc"><span>0</span><span>50</span><span>100</span></div></div>
        <div class="m"><div class="k">TILT X</div>
          <div class="v"><span id="t_${n}">0.0</span><span class="u">°</span></div>
          <div class="bar"><span class="mid"></span><i id="tb_${n}" style="left:50%;width:.6%;background:linear-gradient(90deg,#6b5c8f,#c4a6ff)"></i></div>
          <div class="sc"><span>−45</span><span>0</span><span>+45</span></div></div>
        <div class="m"><div class="k">ACCELERATION</div>
          <div class="v"><span id="a_${n}">0.00</span><span class="u">mm/s²</span></div>
          <div class="bar"><i id="ab_${n}" style="left:0;width:1%;background:linear-gradient(90deg,#1c7a45,#4ade80)"></i><span class="tick" style="left:66.7%"></span></div>
          <div class="sc"><span>−1</span><span id="pk_${n}">PEAK 0.00</span><span>5</span></div></div>
      </div>
    </div></div>`;
}).join('');

function fit(cv){const r=Math.min(window.devicePixelRatio||1,2),b=cv.getBoundingClientRect();
  cv.width=Math.max(1,b.width*r);cv.height=Math.max(1,b.height*r);
  const c=cv.getContext('2d');c.setTransform(r,0,0,r,0,0);return{c,w:b.width,h:b.height};}

function drawChart(cvId,key,opts={}){
  const cv=document.getElementById(cvId); if(!cv||!cv.getBoundingClientRect().width) return;
  const{c,w,h}=fit(cv);
  const pad={l:40,r:12,t:12,b:26},[lo,hi]=RANGES[key]||[0,1];
  const store=opts.store||series, N=Math.max(2,opts.max||MAXPTS);
  const X=i=>pad.l+(i/(N-1))*(w-pad.l-pad.r);
  const Y=v=>pad.t+(1-((Math.min(hi,Math.max(lo,num(v,lo)))-lo)/(hi-lo)))*(h-pad.t-pad.b);
  c.clearRect(0,0,w,h);
  c.font='9px ui-monospace,monospace'; c.textAlign='right'; c.textBaseline='middle';
  for(let i=0;i<=4;i++){const v=lo+(hi-lo)*i/4,y=Y(v);
    c.strokeStyle='rgba(255,255,255,.045)';c.lineWidth=1;
    c.beginPath();c.moveTo(pad.l,y);c.lineTo(w-pad.r,y);c.stroke();
    c.fillStyle='#6c645e';c.fillText(v.toFixed(opts.dp!==undefined?opts.dp:(key==='acceleration'?1:0)),pad.l-7,y);}
  c.textAlign='center';c.textBaseline='top';
  for(let i=0;i<=4;i++){const x=pad.l+(i/4)*(w-pad.l-pad.r);
    if(i>0&&i<4){c.strokeStyle='rgba(255,255,255,.035)';c.beginPath();c.moveTo(x,pad.t);c.lineTo(x,h-pad.b);c.stroke();}
    c.fillStyle='#5f574f';c.fillText(i===4?'NOW':'−'+Math.round((opts.window||120)*(1-i/4))+'s',x,h-pad.b+5);}
  if(lo<0){const y=Y(0);c.strokeStyle='rgba(255,255,255,.10)';c.setLineDash([3,3]);
    c.beginPath();c.moveTo(pad.l,y);c.lineTo(w-pad.r,y);c.stroke();c.setLineDash([]);}
  if(opts.band){const yT=Y(3),yB=Y(2.55);
    c.fillStyle='rgba(74,222,128,.06)';c.fillRect(pad.l,yT,w-pad.l-pad.r,yB-yT);
    c.strokeStyle='rgba(74,222,128,.25)';c.setLineDash([4,4]);
    c.beginPath();c.moveTo(pad.l,yB);c.lineTo(w-pad.r,yB);c.stroke();c.setLineDash([]);
    c.textAlign='left';c.fillStyle='rgba(74,222,128,.7)';
    c.fillText('STABLE · v ≈ 0 · no convergence',pad.l+8,yT+7);
    c.fillStyle='rgba(255,77,77,.75)';c.fillText('FAILURE',pad.l+8,Y(0)-14);}
  if(opts.threshold!==undefined){const y=Y(opts.threshold);
    c.strokeStyle='rgba(255,77,77,.75)';c.lineWidth=1.3;c.setLineDash([6,4]);
    c.beginPath();c.moveTo(pad.l,y);c.lineTo(w-pad.r,y);c.stroke();c.setLineDash([]);
    c.textAlign='left';c.fillStyle='rgba(255,77,77,.9)';c.fillText('CRITICAL 3.0',pad.l+6,y-14);}
  NODES.forEach(n=>{
    const d=(store[n]||{})[key]; if(!Array.isArray(d)||d.length<2)return;
    const off=N-d.length;
    c.lineWidth=1.9;c.strokeStyle=COLOR[n];c.lineJoin='round';
    c.beginPath();d.forEach((v,i)=>{const x=X(off+i),y=Y(v);i?c.lineTo(x,y):c.moveTo(x,y);});c.stroke();
    const g=c.createLinearGradient(0,pad.t,0,h-pad.b);
    g.addColorStop(0,COLOR[n]+'33');g.addColorStop(1,COLOR[n]+'00');
    c.lineTo(X(off+d.length-1),h-pad.b);c.lineTo(X(off),h-pad.b);c.closePath();c.fillStyle=g;c.fill();
    const lx=X(off+d.length-1),ly=Y(d[d.length-1]);
    c.fillStyle=COLOR[n];c.beginPath();c.arc(lx,ly,2.8,0,7);c.fill();});
}
function push(n,s){const S=series[n]; if(!S||!s)return;
  ['acceleration','displacement_mm','tilt_x'].forEach(k=>{
    const [lo,hi]=RANGES[k], v=num(s[k],S[k].length?S[k][S[k].length-1]:0,lo,hi);
    if(S[k].length===0){for(let i=0;i<MAXPTS;i++)S[k].push(v);return;}
    S[k].push(v);if(S[k].length>MAXPTS)S[k].shift();});}
function pushInv(n,v){const S=invSeries[n]; if(!S)return; const a=S.inv_v;
  v=num(v,0,-1e6,1e6);
  const iv=v>0.03?Math.min(2.55,1/v):2.55;
  if(a.length===0){for(let i=0;i<MAXINV;i++)a.push(iv);return;}
  a.push(iv);if(a.length>MAXINV)a.shift();}

const ARC=Math.PI*1.5*58;
const gArc=document.getElementById('gArc'), gKnob=document.getElementById('gKnob');
function setGauge(frac,val,label,col){
  frac=Math.max(0,Math.min(1,frac));
  gArc.setAttribute('stroke-dasharray',`${ARC*frac} 999`);
  const a=(225-frac*270)*Math.PI/180;
  gKnob.setAttribute('cx',(91+58*Math.cos(a)).toFixed(1));
  gKnob.setAttribute('cy',(66-58*Math.sin(a)).toFixed(1));
  document.getElementById('defVal').textContent=val;
  document.getElementById('defLbl').textContent=label;
  document.getElementById('defDot').style.background=col;
  document.getElementById('defDot').style.boxShadow='0 0 10px '+col;
}
const liq=document.getElementById('liq');
let wavePhase=0;
function setLiquid(frac){
  frac=Math.max(0.04,Math.min(1,frac));
  const y=112-frac*112;
  wavePhase+=0.05;
  const a=2.4*Math.sin(wavePhase), b=2.4*Math.cos(wavePhase*0.8);
  liq.setAttribute('d',`M0 ${y+a} Q28 ${y-4+b} 56 ${y+a} T112 ${y-a} L112 112 L0 112 Z`);
}

const zoneClass=z=>z==='Safe Exit'?'z-safe':z.startsWith('Evacuating')?'z-evac':'z-tun';
function fmtTTF(v){ if(v==='N/A'||v==null) return null;
  const n0=num(v,null,0,86400); if(n0===null) return null;
  const s=Math.round(n0);
  return 'T−'+String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0'); }

let lastLog='';
let lastTelemetry=null;
function render(d){
  d=cleanTelemetry(d);
  lastTelemetry=d;
  const st=d.system_status;
  const col=st==='CRITICAL'?'#ff4d4d':st==='WARNING'?'#ff9538':'#4ade80';

  const panic=st==='CRITICAL';
  document.body.classList.toggle('panic',panic);
  if(window.SURF)SURF.api.panic=panic;
  if(window.UG)UG.api.panic=panic;

  document.getElementById('attnDot').style.background=col;
  document.getElementById('attnDot').style.boxShadow='0 0 10px '+col;
  document.getElementById('attnTitle').textContent =
    st==='NOMINAL' ? 'All clear' : st==='WARNING' ? 'Attention!' : 'Emergency!';
  const m=document.getElementById('attnMsg');
  m.className='msg'+(st==='NOMINAL'?' ok':st==='CRITICAL'?' crit':'');
  document.getElementById('attnText').textContent=MSG[st];

  const btn=document.getElementById('mainBtn');
  if(st==='NOMINAL'){ btn.textContent='Run failure drill'; btn.className='btn'; btn.dataset.act='drill'; }
  else { btn.textContent='Re-arm system'; btn.className='btn danger'; btn.dataset.act='rearm'; }

  let worstD=0, worstA=-1, worstT=0;
  NODES.forEach(n=>{
    const nd=d.nodes[n]; if(!nd) return;
    push(n,nd);
    worstD=Math.max(worstD,nd.displacement_mm);
    worstA=Math.max(worstA,nd.acceleration);
    if(Math.abs(nd.tilt_x)>Math.abs(worstT)) worstT=nd.tilt_x;

    const cell=document.getElementById('cl_'+NODE_META[n].cell);
    if(cell){
      cell.classList.add('live');
      cell.classList.toggle('crit',nd.status==='CRITICAL');
      cell.classList.toggle('sel',nd.status==='WARNING');
    }

    document.getElementById('d_'+n).textContent=nd.displacement_mm.toFixed(1);
    document.getElementById('t_'+n).textContent=nd.tilt_x.toFixed(1);
    document.getElementById('a_'+n).textContent=nd.acceleration.toFixed(2);
    const pill=document.getElementById('pill_'+n);
    pill.textContent=nd.status;
    pill.style.color=nd.status==='CRITICAL'?'var(--crit)':nd.status==='WARNING'?'var(--amber)':'var(--ok)';
    document.getElementById('db_'+n).style.width=Math.max(1.5,Math.min(100,nd.displacement_mm))+'%';
    const tb=document.getElementById('tb_'+n),tv=Math.max(-45,Math.min(45,nd.tilt_x)),tw=Math.abs(tv)/45*50;
    tb.style.left=(tv>=0?50:50-tw)+'%'; tb.style.width=Math.max(0.6,tw)+'%';
    tb.style.background=Math.abs(tv)>20?'linear-gradient(90deg,#8f5a1e,#ff9538)':'linear-gradient(90deg,#6b5c8f,#c4a6ff)';
    const ab=document.getElementById('ab_'+n);
    ab.style.width=Math.max(1,Math.min(100,(nd.acceleration+1)/6*100))+'%';
    ab.style.background=nd.acceleration>=3?'linear-gradient(90deg,#7a1c1c,#ff4d4d)':
      nd.acceleration>0.25?'linear-gradient(90deg,#8f5a1e,#ff9538)':'linear-gradient(90deg,#1c7a45,#4ade80)';
    if(window.SURF) SURF.api.nodes[n]={d:nd.displacement_mm,t:nd.tilt_x,s:nd.status};
  });

  setGauge(worstD/100, worstD.toFixed(1),
           st==='NOMINAL'?'Nominal':st==='WARNING'?'Elevated':'Critical', col);
  setLiquid((worstA+1)/6);
  document.getElementById('sphTilt').textContent=worstT.toFixed(1);
  document.getElementById('sphAcc').textContent=worstA.toFixed(2);
  const ttf=fmtTTF(d.ttf_seconds);
  document.getElementById('ttfPill').textContent =
    ttf ? 'Predicted failure in '+ttf : 'No failure convergence detected';

  const rA=d.underground.route_A_status, rB=d.underground.route_B_status;
  [['rA',rA],['rB',rB]].forEach(([el,v])=>{
    const e=document.getElementById(el);
    e.textContent=v; e.style.color=v==='BLOCKED'?'var(--crit)':'var(--ok)';
  });
  if(window.SURF) SURF.api.routes.route_A_status=rA, SURF.api.routes.route_B_status=rB;
  if(window.UG)   UG.api.routes.route_A_status=rA,    UG.api.routes.route_B_status=rB;

  if(window.SURF){
    SURF.api.mesh.stat=MESH_CELLS.map(cm=>CELL_OF[cm.id]
      ? d.nodes[CELL_OF[cm.id]].status : cellReading(cm.id,d).status);
    if(window.UG)UG.api.meshStat=SURF.api.mesh.stat.slice();
  }
  {
    const lost=(d.nodes.node_1.status==='CRITICAL')+(d.nodes.node_2.status==='CRITICAL');
    const online=CELL_COUNT-lost;
    const sFault=(window.SURF&&SURF.api&&SURF.api.fault)?SURF.api.fault.s.filter(Boolean).length:0;
    const cFault=(window.SURF&&SURF.api&&SURF.api.fault)?!!SURF.api.fault.central:false;

    if(window.SURF)SURF.api.hub={s:st,online,total:CELL_COUNT,reroute:lost>0};
    let ugStat=Array(CELL_COUNT).fill('NOMINAL');
    if(window.SURF&&SURF.api&&SURF.api.mesh)ugStat=SURF.api.mesh.stat.slice();
    const stOf=arr=>arr.indexOf('CRITICAL')>=0?'CRITICAL':arr.indexOf('WARNING')>=0?'WARNING':'NOMINAL';
    const jbStat=[1,2,3,4].map(j=>stOf(MESH_CELLS.filter(c=>c.jb===j).map(c=>ugStat[c.idx])));
    const hubStat=[1,2].map(h=>stOf(MESH_CELLS.filter(c=>c.lvl===h).map(c=>ugStat[c.idx])));
    const surfLive=hubStat.filter(x=>x==='NOMINAL').length;
    const jbLive=jbStat.filter(x=>x==='NOMINAL').length;
    const hubLive=surfLive;
    const ugLive=ugStat.filter(x=>x!=='CRITICAL').length;
    const stEff=cFault?'CRITICAL':((sFault&&st==='NOMINAL')?'WARNING':st);
    const colEff=cFault?'var(--crit)':((sFault&&st==='NOMINAL')?'var(--warn)':col);
    const cc=document.getElementById('ccNode');
    if(cc){
      cc.className='ccn'+(stEff==='CRITICAL'?' crit':stEff==='WARNING'?' warn':'');
      document.getElementById('ccState').textContent=stEff;
      document.getElementById('ccSub').textContent =
        cFault ? 'M-01 OFFLINE' :
        sFault ? (4-sFault)+'/4 NODES · OFF AIR' :
        lost ? surfLive+'/4 NODES · TAP LOST' :
        st==='WARNING' ? 'NODES · ALERT HELD' :
                         '4 SURFACE NODES · BUS';
      const ccd=document.getElementById('ccDot');
      ccd.style.background=colEff; ccd.style.boxShadow='0 0 10px '+colEff;
      const sdl=document.getElementById('stabDotL');
      if(sdl){sdl.style.background=colEff;sdl.style.boxShadow='0 0 7px '+colEff;}
      cc.title='Main hub M-01 — parent node of the sensor mesh · '+stEff+
               (cFault?' · MAIN HUB FAULT INJECTED':(sFault?' · '+sFault+' SURFACE NODE(S) OFF AIR':''))+
               ' · '+online+'/'+CELL_COUNT+' children reporting';
    }
    const mp=document.getElementById('meshParent');
    if(mp){
      mp.textContent=cFault?'OFFLINE · UPLINK LOST':lost?'POLL GAP':st==='WARNING'?'ALERT':'ONLINE';
      mp.style.color=(cFault||lost)?'var(--crit)':st==='WARNING'?'var(--warn)':'var(--ok)';
    }

    const mo=document.getElementById('meshOn');
    const snLive=4-sFault;
    mo.textContent=snLive+' / 4';
    mo.style.color=cFault?'var(--crit)':(sFault?'var(--warn)':'var(--ok)');
    const mhu=document.getElementById('meshHub');
    if(mhu){mhu.textContent=hubLive+' / 2';mhu.style.color=hubLive<2?'var(--warn)':'var(--ok)';}
    const mjb=document.getElementById('meshJb');
    if(mjb){mjb.textContent=jbLive+' / 4';mjb.style.color=jbLive<4?'var(--warn)':'var(--ok)';}
    const mrng=document.getElementById('meshRing');
    if(mrng){mrng.textContent=hubLive<2?'WRAPPED / ALERT':'INTACT (↻ ↺)';mrng.style.color=hubLive<2?'var(--warn)':'var(--ok)';}
    const mbuzz=document.getElementById('meshBuzz');
    if(mbuzz){const bCount=hubLive*2;mbuzz.textContent=bCount+' / 4 ARMED';mbuzz.style.color=bCount<4?'var(--warn)':'var(--ok)';}
    const mlig=document.getElementById('meshLights');
    if(mlig){const lCount=jbLive*6;mlig.textContent=lCount+' / 24';mlig.style.color=lCount<24?'var(--warn)':'var(--ok)';}
    const mug=document.getElementById('meshUg');
    if(mug){mug.textContent='NONE (SURFACE MONITORED)';mug.style.color='var(--dim)';}
    const mh=document.getElementById('meshHealth');
    mh.textContent=Math.round((snLive/4)*100)+'%';
    mh.style.color=snLive<4?'var(--warn)':'var(--ok)';
    const mr=document.getElementById('meshRer');
    mr.textContent=cFault?'UPLINK LOST · LOCAL LOG ONLY'
      :sFault?('DEGRADED · '+sFault+' NODE'+(sFault>1?'S':'')+' OFF AIR')
      :lost?'SEGMENT ISOLATED':lost===0&&st!=='NOMINAL'?'ARMED':'IDLE';
    mr.style.color=(cFault||lost)?'var(--crit)':(sFault||st!=='NOMINAL')?'var(--warn)':'var(--dim)';
    const mg=document.getElementById('meshGasp');
    const gasps=[d.nodes.node_1.status==='CRITICAL'?'E5':'',d.nodes.node_2.status==='CRITICAL'?'E8':''].filter(Boolean).join(' + ');
    mg.textContent=gasps||'—';
    mg.style.color=gasps?'var(--crit)':'var(--dim)';
    document.getElementById('meshDot').style.background=(cFault||lost)?'var(--crit)':(sFault||st==='WARNING')?'var(--warn)':'var(--ok)';
    document.getElementById('meshDot').style.boxShadow='0 0 10px '+((cFault||lost)?'var(--crit)':(sFault||st==='WARNING')?'var(--warn)':'var(--ok)');
    const sdr=document.getElementById('stabDotR');
    if(sdr){const sc=(cFault||lost)?'var(--crit)':(sFault||st==='WARNING')?'var(--warn)':'var(--ok)';
      sdr.style.background=sc;sdr.style.boxShadow='0 0 7px '+sc;}
  }

  const zA=d.rfid_log.filter(r=>r.zone==='Tunnel A').length;
  const eA=d.rfid_log.filter(r=>r.zone==='Evacuating A').length;
  const zB=d.rfid_log.filter(r=>r.zone==='Tunnel B').length;
  const eB=d.rfid_log.filter(r=>r.zone==='Evacuating B').length;
  if(window.UG) UG.api.crew={a:{n:zA,e:eA},b:{n:zB,e:eB}};
  if(window.UG&&window.MINE){
    const EXIT3D={AW:[-4.35,0.25,-0.30],BW:[-4.50,0.25,-0.30],AS:[3.2,0.25,-0.30],SE:[4.35,0.25,-0.30]};
    const mkRoute=fromId=>{
      const pl=window.MINE.plan(fromId,rA,rB); if(!pl)return null;
      const pts=[];
      pl.path.forEach(id=>{
        const n=window.MINE.N[id];
        if(n.kind==='exit')pts.push(EXIT3D[id]||[n.x,0.25,-0.30]);
        else pts.push([n.x,(n.y>-1.6?-1.075:-2.195)+0.06,-0.62]);
      });
      return{pts,exit:pl.exit};
    };
    UG.api.routes3d={a:mkRoute('aJ2'),b:mkRoute('bJ2'),
                     aBlocked:rA==='BLOCKED',bBlocked:rB==='BLOCKED'};
  }
  const sr=window.UG_SAFE(rA,rB);
  if(window.UG) UG.api.siren=sr.lvl;
  LAST_DATA=d;

  pushCellHistory(d);
  paintCellStatus(d);
  if(CUR_VIEW==='node')renderCellView();

  const sirenOn=!!sr.lvl;
  const pill=document.getElementById('sirenPill');
  pill.className='siren-pill'+(sirenOn?' on':'');
  document.getElementById('sirenTxt').textContent=sirenOn?'RINGING':'READY';
  const lvlTxt=sr.lvl==='ALL'?'ALL LEVELS':sr.lvl?('LEVEL '+sr.lvl):'—';
  document.getElementById('sirenLvl').textContent=sirenOn?lvlTxt:'—';
  document.getElementById('sirenDot').style.background=sirenOn?'var(--crit)':'var(--faint)';
  document.getElementById('sirenDot').style.boxShadow=sirenOn?'0 0 10px var(--crit)':'none';
  const audioOn=document.getElementById('tgSiren').classList.contains('on');
  if(sirenOn&&audioOn&&!SURF_ALARM.hornOn())Siren.play(sr.lvl); else Siren.stop();

  const crewA=zA+eA, crewB=zB+eB;
  const air=(v,ph)=>v==='OPEN'?(3.4+0.9*Math.abs(Math.sin(Date.now()/4000+ph))).toFixed(1)+' m/s':'0.4 m/s · stagnant';
  const setCard=(sfx,v,crew,airst,exitText,exitBad)=>{
    document.getElementById('tc'+sfx+'st').textContent=v;
    document.getElementById('tc'+sfx+'st').className='tc-st'+(v==='BLOCKED'?' bad':'');
    document.getElementById('tc'+sfx+'dot').className='dot'+(v==='BLOCKED'?' bad':'');
    document.getElementById('tc'+sfx+'crew').textContent=crew;
    document.getElementById('tc'+sfx+'air').textContent=airst;
    const ex=document.getElementById('tc'+sfx+'exit');
    ex.textContent=exitText;
    ex.style.color=exitBad?'var(--crit)':'var(--ok)';
  };
  const exitA=rA==='BLOCKED'?'EAST AIR SHAFT':'NEAREST EXIT (ROUTED)';
  const exitB=rB==='BLOCKED'?'EAST AIR SHAFT':'NEAREST EXIT (ROUTED)';
  setCard('A',rA,crewA,air(rA,0),exitA,rA==='BLOCKED');
  setCard('B',rB,crewB,air(rB,2),exitB,rB==='BLOCKED');

  try{SURF_ALARM.update(d);}catch(e){console.warn('surface alarm',e);}

  setMapBanner(d);

  const key=JSON.stringify(d.rfid_log);
  if(key!==lastLog){ lastLog=key;
    document.getElementById('rfidBody').innerHTML=d.rfid_log.map(r=>
      `<tr><td style="color:var(--faint)">${esc(r.id)}</td>
       <td style="font-family:var(--sans);font-size:12px">${esc(r.name)}</td>
       <td><span class="z ${zoneClass(r.zone)}">${esc(r.zone)}</span></td>
       <td style="text-align:right;color:var(--dim)">${esc(r.time)}</td></tr>`).join('');
  }
  document.getElementById('tkAdc').textContent=Math.round(worstD/100*4095);

  const alarmed=st!=='NOMINAL';
  document.querySelectorAll('.ri').forEach(r=>{
    if(r.dataset.view==='overview') r.classList.toggle('alarmed', alarmed && !r.classList.contains('on'));
    if(r.dataset.view==='evacmap') r.classList.toggle('alarmed', alarmed);
  });

  if(document.getElementById('v-telemetry').classList.contains('on')){
    drawChart('cAcc','acceleration',{threshold:3.0});
    drawChart('cDisp','displacement_mm');
    drawChart('cTilt','tilt_x');
    drawChart('cInv','inv_v',{store:invSeries,max:MAXINV,dp:1,band:true});
  }
  updateAiPanel();
}

function renderExt(e){
  e=cleanExtended(e);
  document.getElementById('tkMode').textContent=e.mode;
  Object.entries(e.nodes).forEach(([n,v])=>{
    const el=document.getElementById('pk_'+n);
    if(el) el.textContent='PEAK '+v.peak_acceleration.toFixed(2);
    pushInv(n,v.velocity);
    if(aiState[n])aiState[n].v=v.velocity;
  });
  const mu=e.muster;
  document.getElementById('cTotal').textContent=mu.total;
  document.getElementById('cUnder').textContent=mu.underground;
  document.getElementById('cSafe').textContent=mu.safe;
  document.getElementById('ugCount').textContent=mu.underground+' / '+mu.total;
  document.getElementById('muHead').textContent=mu.underground+' UNDERGROUND';
  document.getElementById('eventLog').innerHTML=e.events.map(v=>
    `<div><span class="t">${esc(v.time)}</span><span class="${esc(v.level)}">${esc(v.text)}</span></div>`).join('');
}

let aiState={node_1:{d:0,v:0,a:0},node_2:{d:0,v:0,a:0}};
let aiModel={model:'—',status:'OFFLINE',horizon:'—',last_train:'—',confidence:'—',note:'Awaiting /api/ai'};
const aiFeed=[]; let lastTtfSig={};
function fmtDur(s){s=Math.max(0,Math.round(s));
  if(s<3600)return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');
  return Math.floor(s/3600)+'h '+Math.floor(s%3600/60)+'m';}
function aiBreachTime(d0,v0,a0){
  const R=100-d0; if(R<=0)return 0;
  if(a0>0.02){
    const t=(-v0+Math.sqrt(v0*v0+2*a0*R))/a0;
    return t>0?t:null;
  }
  if(v0>0.02)return R/v0;
  return null;
}
function aiFeedPush(n,ttf,risk){
  const sig=ttf===null?'na':Math.round(ttf/60);
  if(lastTtfSig[n]===sig)return;
  lastTtfSig[n]=sig;
  const t=new Date().toTimeString().slice(0,8);
  const name=n==='node_1'?'NODE 1':'NODE 2';
  const text=ttf===null?name+' stable — no failure convergence (risk '+Math.round(risk)+'%)'
    :name+' TTF '+fmtDur(ttf)+' (risk '+Math.round(risk)+'%)'+(ttf<3600?' — IMMINENT':' — monitoring');
  aiFeed.unshift({t,ttf:ttf===null?null:ttf<3600,text});
  if(aiFeed.length>30)aiFeed.pop();
  renderAiFeed();
}
function renderAiFeed(){
  const el=document.getElementById('aiLog'); if(!el)return;
  el.innerHTML=aiFeed.map(f=>
    `<div><span class="t">${esc(f.t)}</span><span style="color:${f.ttf?'var(--crit)':'var(--dim)'}">${esc(f.text)}</span></div>`).join('');
}
function drawForecast(n){
  const cv=document.getElementById(n==='node_1'?'cFc1':'cFc2'); if(!cv)return;
  const b=cv.getBoundingClientRect(); if(!b.width)return;
  const {c,w,h}=fit(cv);
  const st=aiState[n];
  const pad={l:36,r:10,t:10,b:22};
  const Yv=v=>pad.t+(1-v/110)*(h-pad.t-pad.b);
  const Xv=t=>pad.l+(t/3600)*(w-pad.l-pad.r);
  c.clearRect(0,0,w,h);
  [0,25,50,75,100].forEach(v=>{
    const y=Yv(v);
    c.strokeStyle=v===100?'rgba(255,90,80,.8)':'rgba(255,255,255,.05)';
    c.lineWidth=v===100?1.5:1;
    if(v===100)c.setLineDash([6,4]);
    c.beginPath();c.moveTo(pad.l,y);c.lineTo(w-pad.r,y);c.stroke();c.setLineDash([]);
    c.fillStyle='#6c645e';c.font='9px ui-monospace,monospace';c.textAlign='right';c.textBaseline='middle';
    c.fillText(v,pad.l-5,y);
  });
  c.textAlign='center';c.textBaseline='top';c.fillStyle='#5f574f';
  [0,900,1800,2700,3600].forEach(t=>c.fillText(t===0?'now':(t/60)+' min',Xv(t),h-pad.b+5));
  const d=series[n].displacement_mm;
  if(d&&d.length>1){
    c.strokeStyle='#7cc6f0';c.lineWidth=1.8;c.beginPath();
    const dt=0.5; let started=false;
    d.forEach((v,i)=>{
      const t=(i-(d.length-1))*dt; if(t<0)return;
      const x=Xv(t),y=Yv(Math.min(110,Math.max(0,v)));
      started?c.lineTo(x,y):c.moveTo(x,y); started=true;
    });
    c.stroke();
  }
  const d0=Math.min(st.d,109), v0=Math.max(0,st.v), a0=Math.max(0,st.a);
  const pts=[]; let breach=null;
  for(let t=0;t<=3600;t+=30){
    const x=d0+v0*t+0.5*a0*t*t;
    if(x>=100&&breach===null)breach=t;
    pts.push([t,Math.min(110,x)]);
    if(x>=110)break;
  }
  c.strokeStyle=a0>0.25?'#ff9538':'rgba(255,196,116,.6)';
  c.lineWidth=1.6;c.setLineDash([7,5]);
  c.beginPath();
  pts.forEach(([t,x],i)=>{const px=Xv(t),py=Yv(x);i?c.lineTo(px,py):c.moveTo(px,py);});
  c.stroke();c.setLineDash([]);
  if(breach!==null){
    const bx=Xv(breach);
    c.fillStyle='#ff6b5e';
    c.beginPath();c.moveTo(bx,Yv(100));c.lineTo(bx-5,Yv(100)-9);c.lineTo(bx+5,Yv(100)-9);c.closePath();c.fill();
    c.font='8.5px ui-monospace,monospace';c.textAlign='center';c.textBaseline='bottom';
    c.fillText('T-'+fmtDur(breach),bx,Yv(100)-11);
  }
}
function updateAiPanel(){
  NODES.forEach((n,i)=>{
    const nd=lastTelemetry&&lastTelemetry.nodes[n]; if(!nd)return;
    aiState[n].d=nd.displacement_mm; aiState[n].a=nd.acceleration;
    const s=aiState[n];
    const ttfEl=document.getElementById('aiTtf'+(i+1));
    const riskEl=document.getElementById('aiRisk'+(i+1));
    const brEl=document.getElementById('aiBreach'+(i+1));
    let ttf=null;
    if(s.a>0.25&&s.v>0.03)ttf=s.v/s.a;
    const bt=aiBreachTime(s.d,s.v,s.a);
    ttfEl.textContent=ttf===null?'N/A':'T−'+fmtDur(ttf);
    ttfEl.style.color=ttf===null?'var(--ok)':ttf<3600?'var(--crit)':'var(--warn)';
    const risk=Math.min(100,s.a/3*100);
    riskEl.textContent=Math.round(risk)+'%';
    riskEl.style.color=risk>66?'var(--crit)':risk>25?'var(--warn)':'var(--ok)';
    brEl.textContent=bt===null?'—':bt<=0?'BREACHED':'T−'+fmtDur(bt);
    brEl.style.color=bt===null?'var(--dim)':bt<=0?'var(--crit)':bt<3600?'var(--crit)':'var(--warn)';
    aiFeedPush(n,ttf,risk);
  });
  if(document.getElementById('v-ai').classList.contains('on')){
    NODES.forEach(drawForecast);
  }
}
async function pollAi(){
  try{
    if(!backendDue())throw new Error('offline');
    const j=await getJSON(apiUrl('/api/ai'),2000);
    if(j&&j.model)aiModel=j;
  }catch(e){
    aiModel={model:'—',status:'OFFLINE',horizon:'—',last_train:'—',confidence:'—',
             note:'Model service offline — kinematic fallback only.'};
  }
  document.getElementById('aiModel').textContent=text(aiModel.model,'—');
  const st=text(aiModel.status,'—');
  const se=document.getElementById('aiStatus');
  se.textContent=st;
  se.style.color=st==='ACTIVE'?'var(--ok)':st==='AWAITING_INTEGRATION'?'var(--amber)':'var(--crit)';
  document.getElementById('aiHorizon').textContent=text(aiModel.horizon,'—');
  document.getElementById('aiTrain').textContent=text(aiModel.last_train,'—');
  document.getElementById('aiConf').textContent=text(aiModel.confidence,'—');
  document.getElementById('aiNote').textContent=text(aiModel.note,'',180);
  NODES.forEach((n,i)=>{
    const fc=aiModel.forecasts&&aiModel.forecasts[n];
    document.getElementById('aiTag'+(i+1)).textContent=
      fc?'AI FORECAST ACTIVE':'KINEMATIC MODE';
  });
}

let MODE='surface', LVL='all', LINK=false, lastSwitch=performance.now();
let CUR_VIEW='overview';

function onActivate(el,fn){
  if(!el)return;
  el.addEventListener('click',fn);
  el.addEventListener('keydown',e=>{
    if(e.key==='Enter'||e.key===' '||e.key==='Spacebar'){e.preventDefault();fn(e);}
  });
}

let CUR_CELL='E5';
let SEL_CELL=null;
const cellSeries={}; MESH_CELLS.forEach(c=>cellSeries[c.id]=[]);

function cellReading(id,d){
  const meta=CELL_BY_ID[id];
  const owner=CELL_OF[id];
  if(owner&&d&&d.nodes&&d.nodes[owner]){
    const n=d.nodes[owner];
    return {d:n.displacement_mm,t:n.tilt_x,a:n.acceleration,
            status:n.status,instrumented:true,owner};
  }
  if(!d||!d.nodes)return{d:0,t:0,a:0,status:'NOMINAL',instrumented:false,owner:null};
  let wsum=0,dd=0,tt=0,acc=0,nearAlert=false;
  NODES.forEach(n=>{
    const src=CELL_BY_ID[NODE_META[n].cell]; const nd=d.nodes[n]; if(!src||!nd)return;
    const dist=Math.abs(src.row-meta.row)+Math.abs(src.col-meta.col);
    const w=1/Math.pow(1+dist,2.1);
    wsum+=w; dd+=nd.displacement_mm*w; tt+=nd.tilt_x*w;
    acc=Math.max(acc,nd.acceleration/(1+Math.pow(dist,1.9)));
    if(dist<=1&&nd.status!=='NOMINAL')nearAlert=true;
  });
  if(!wsum)return{d:0,t:0,a:0,status:'NOMINAL',instrumented:false,owner:null};
  const st=(acc>0.8&&nearAlert)?'WARNING':'NOMINAL';
  return{d:dd/wsum,t:tt/wsum,a:acc,status:st,instrumented:false,owner:null};
}

function pushCellHistory(d){
  MESH_CELLS.forEach(c=>{
    const a=cellSeries[c.id], v=cellReading(c.id,d).a;
    if(a.length===0){for(let i=0;i<MAXPTS;i++)a.push(v);}
    else{a.push(v); if(a.length>MAXPTS)a.shift();}
  });
}

function paintCellStatus(d){
  MESH_CELLS.forEach(c=>{
    if(CELL_OF[c.id])return;
    const el=document.getElementById('cl_'+c.id); if(!el)return;
    const st=cellReading(c.id,d).status;
    el.classList.toggle('crit',st==='CRITICAL');
    el.classList.toggle('sel',st==='WARNING');
  });
}

function buildCellNav(){
  const nav=document.getElementById('ndNav'); if(!nav||nav.childElementCount)return;
  nav.innerHTML=MESH_CELLS.map(c=>{
    const live=!!CELL_OF[c.id];
    return `<button type="button" data-ndcell="${c.id}" class="${live?'inst':''}">${c.id}${live?' ·':''}</button>`;
  }).join('');
  nav.querySelectorAll('[data-ndcell]').forEach(b=>{
    b.addEventListener('click',()=>showCell(b.dataset.ndcell));
  });
}

function pointAtCell(id){
  const meta=CELL_BY_ID[id]; if(!meta)return;
  CUR_CELL=id; SEL_CELL=id;
  const i=meta.idx;
  if(window.SURF&&SURF.selectCell)SURF.selectCell(i);
  if(window.UG&&UG.selectCell)UG.selectCell(i,MODE==='underground');
  document.querySelectorAll('#cells .cell').forEach(el=>
    el.classList.toggle('act',el.dataset.cell===id));
  const nav=document.getElementById('ndNav');
  if(nav)nav.querySelectorAll('[data-ndcell]').forEach(b=>
    b.classList.toggle('on',b.dataset.ndcell===id));
  updateCellBar();
}

function clearCellPointer(){
  if(window.SURF&&SURF.selectCell)SURF.selectCell(null);
  if(window.UG&&UG.selectCell)UG.selectCell(null);
  SEL_CELL=null;
  document.querySelectorAll('#cells .cell').forEach(el=>el.classList.remove('act'));
  updateCellBar();
}

function updateCellBar(){
  const bar=document.getElementById('cellBar'); if(!bar)return;
  if(!SEL_CELL){bar.classList.remove('on');return;}
  bar.classList.add('on');
  const r=cellReading(SEL_CELL,LAST_DATA);
  document.getElementById('cbId').textContent=SEL_CELL;
  document.getElementById('cbWhat').textContent =
    r.instrumented?NODE_META[r.owner].name.replace(/ — .*/,'')+' · instrumented'
                  :'Relay cell · '+CELL_BY_ID[SEL_CELL].grid;
  document.getElementById('cbOpen').textContent='OPEN '+SEL_CELL+' DETAIL ▸';
}

(function(){
  const o=document.getElementById('cbOpen'), x=document.getElementById('cbClear');
  if(o)o.addEventListener('click',()=>{if(SEL_CELL)showCell(SEL_CELL);});
  if(x)x.addEventListener('click',clearCellPointer);
  const loc=document.getElementById('ndLocate');
  if(loc)loc.addEventListener('click',()=>{
    pointAtCell(CUR_CELL);
    if(MODE==='underground'&&window.UG&&UG.selectCell)
      UG.selectCell(CELL_BY_ID[CUR_CELL].idx,true);
  });
})();

function showCell(id){
  if(!CELL_BY_ID[id])return;
  SEL_CELL=id;
  pointAtCell(id);
  buildCellNav();
  show('node');
  renderCellView();
}

function renderCellView(){
  const id=CUR_CELL, meta=CELL_BY_ID[id]; if(!meta)return;
  buildCellNav();
  const r=cellReading(id,LAST_DATA);
  const st=r.status;
  const cls=st==='CRITICAL'?'crit':st==='WARNING'?'warn':r.instrumented?'':'quiet';
  const col=st==='CRITICAL'?'#ff4d4d':st==='WARNING'?'#ff9538':r.instrumented?'#4ade80':'#8b8178';

  document.getElementById('ndTitle').textContent='Mesh cell '+id;
  document.getElementById('ndLead').textContent=
    r.instrumented?'Instrumented monument · '+NODE_META[r.owner].name
                  :'Relay cell · derived from neighbouring monuments';
  document.getElementById('ndHero').className='nodehero '+cls;
  document.getElementById('ndBig').textContent=id;
  document.getElementById('ndName').textContent=
    r.instrumented?NODE_META[r.owner].name:'Cell '+id+' — mesh relay';
  document.getElementById('ndSub').textContent=meta.zone+' · '+meta.grid;
  const badge=document.getElementById('ndBadge');
  badge.textContent=r.instrumented?st:(st==='NOMINAL'?'RELAY OK':st);

  document.getElementById('ndD').textContent=r.d.toFixed(1);
  document.getElementById('ndT').textContent=r.t.toFixed(1);
  document.getElementById('ndA').textContent=r.a.toFixed(2);
  document.getElementById('ndDb').style.width=Math.max(1.5,Math.min(100,r.d))+'%';
  const tb=document.getElementById('ndTb'),tv=Math.max(-45,Math.min(45,r.t)),tw=Math.abs(tv)/45*50;
  tb.style.left=(tv>=0?50:50-tw)+'%'; tb.style.width=Math.max(0.6,tw)+'%';
  const ab=document.getElementById('ndAb');
  ab.style.width=Math.max(1,Math.min(100,(r.a+1)/6*100))+'%';
  ab.style.background=r.a>=3?'linear-gradient(90deg,#7a1c1c,#ff4d4d)':
    r.a>0.25?'linear-gradient(90deg,#8f5a1e,#ff9538)':'linear-gradient(90deg,#1c7a45,#4ade80)';

  document.getElementById('ndGrid').textContent=meta.grid+' · '+meta.zone;
  document.getElementById('ndInst').textContent=
    r.instrumented?'MPU-6050 + SLIDE POT (LIVE)':'SX1278 RELAY · DERIVED';
  document.getElementById('ndNbr').textContent=CELL_ADJ[meta.idx].join(' · ');
  document.getElementById('ndHop').textContent =
    st==='CRITICAL'?'DROP ISOLATED · LAST-GASP SENT':'DROP → JB → HEAD-END · 1 BUS HOP';
  document.getElementById('ndParent').textContent=
    'JUNCTION BOX JB-'+meta.jb+' → MINI HUB MH'+meta.lvl+' (LEVEL '+meta.lvl+') → M-01';
  document.getElementById('ndBatt').textContent=meta.batt+' V · '+meta.solar+' W · '+meta.rssi+' dBm';
  document.getElementById('ndSeen').textContent =
    st==='CRITICAL'&&r.instrumented?'LAST-GASP PACKET':(LAST_DATA?LAST_DATA.timestamp||'live':'—');

  document.getElementById('ndLegDot').style.background=col;
  document.getElementById('ndLegTxt').textContent=id;
  document.getElementById('ndChartTitle').textContent='CELL '+id+' · ACCELERATION · 120-SECOND WINDOW';

  document.querySelectorAll('#ndNav [data-ndcell]').forEach(b=>{
    const cid=b.dataset.ndcell, cr=cellReading(cid,LAST_DATA);
    b.classList.toggle('on',cid===id);
    b.classList.toggle('warnst',cr.status==='WARNING');
    b.classList.toggle('critst',cr.status==='CRITICAL');
  });

  drawCellChart(id,col);
}

function drawCellChart(id,col){
  const cv=document.getElementById('cNode');
  if(!cv||!cv.getBoundingClientRect().width)return;
  const{c,w,h}=fit(cv);
  const pad={l:40,r:12,t:12,b:26},lo=-1,hi=5,N=MAXPTS;
  const X=i=>pad.l+(i/(N-1))*(w-pad.l-pad.r);
  const Y=v=>pad.t+(1-((Math.min(hi,Math.max(lo,v))-lo)/(hi-lo)))*(h-pad.t-pad.b);
  c.clearRect(0,0,w,h);
  c.font='9px ui-monospace,monospace';c.textAlign='right';c.textBaseline='middle';
  for(let i=0;i<=4;i++){const v=lo+(hi-lo)*i/4,y=Y(v);
    c.strokeStyle='rgba(255,255,255,.045)';c.lineWidth=1;
    c.beginPath();c.moveTo(pad.l,y);c.lineTo(w-pad.r,y);c.stroke();
    c.fillStyle='#6c645e';c.fillText(v.toFixed(1),pad.l-7,y);}
  c.textAlign='center';c.textBaseline='top';
  for(let i=0;i<=4;i++){const x=pad.l+(i/4)*(w-pad.l-pad.r);
    c.fillStyle='#5f574f';c.fillText(i===4?'NOW':'−'+Math.round(120*(1-i/4))+'s',x,h-pad.b+5);}
  const y0=Y(0);c.strokeStyle='rgba(255,255,255,.10)';c.setLineDash([3,3]);
  c.beginPath();c.moveTo(pad.l,y0);c.lineTo(w-pad.r,y0);c.stroke();c.setLineDash([]);
  const yt=Y(3);c.strokeStyle='rgba(255,77,77,.75)';c.lineWidth=1.3;c.setLineDash([6,4]);
  c.beginPath();c.moveTo(pad.l,yt);c.lineTo(w-pad.r,yt);c.stroke();c.setLineDash([]);
  c.textAlign='left';c.fillStyle='rgba(255,77,77,.9)';c.fillText('CRITICAL 3.0',pad.l+6,yt-14);
  const data=cellSeries[id]||[];
  if(data.length>1){
    const off=N-data.length;
    c.lineWidth=1.9;c.strokeStyle=col;c.lineJoin='round';
    c.beginPath();data.forEach((v,i)=>{const x=X(off+i),y=Y(v);i?c.lineTo(x,y):c.moveTo(x,y);});c.stroke();
    const g=c.createLinearGradient(0,pad.t,0,h-pad.b);
    g.addColorStop(0,col+'33');g.addColorStop(1,col+'00');
    c.lineTo(X(off+data.length-1),h-pad.b);c.lineTo(X(off),h-pad.b);c.closePath();
    c.fillStyle=g;c.fill();
    const lx=X(off+data.length-1),ly=Y(data[data.length-1]);
    c.fillStyle=col;c.beginPath();c.arc(lx,ly,2.8,0,7);c.fill();
  }
}

function redrawView(view){
  if(view==='telemetry'){
    drawChart('cAcc','acceleration',{threshold:3.0});
    drawChart('cDisp','displacement_mm'); drawChart('cTilt','tilt_x');
    drawChart('cInv','inv_v',{store:invSeries,max:MAXINV,dp:1,band:true});
  }
  if(view==='ai')NODES.forEach(drawForecast);
  if(view==='evacmap')drawMap(performance.now());
  if(view==='node')renderCellView();
}
function show(view){
  CUR_VIEW=view;
  document.querySelectorAll('.ri[data-view]').forEach(r=>{
    const on=r.dataset.view===view;
    r.classList.toggle('on',on);
    r.setAttribute('aria-current',on?'page':'false');
  });
  document.querySelectorAll('.view').forEach(v=>{
    const on=v.id==='v-'+view;
    v.classList.toggle('on',on);
    v.setAttribute('aria-hidden',on?'false':'true');
  });
  setTimeout(()=>redrawView(view),30);
}
document.querySelectorAll('.ri[data-view]').forEach(r=>onActivate(r,()=>show(r.dataset.view)));
document.querySelectorAll('.vclose').forEach(b=>b.onclick=()=>show('overview'));
document.querySelectorAll('.tg').forEach(t=>onActivate(t,()=>{
  const on=t.classList.toggle('on');
  t.setAttribute('aria-checked',on?'true':'false');
}));

onActivate(document.getElementById('panelsBtn'),()=>document.body.classList.toggle('panels'));

(function(){
  const KEY='ns.slide.';
  [['L','left'],['R','right']].forEach(function(pair){
    const k=pair[0], side=pair[1], el=document.getElementById('stab'+k);
    if(!el)return;
    let parked=false;
    try{parked=localStorage.getItem(KEY+side)==='1';}catch(e){}
    const paint=function(){
      document.body.classList.toggle('hide'+k,parked);
      el.setAttribute('aria-pressed',parked?'true':'false');
      el.title=(k==='L'?'Sensor strip (S1–S4 · M-01)':'Metric panels (deformation · slope motion · mesh)')+
        (parked?' — slide back in':' — slide out of the way');
    };
    paint();
    onActivate(el,function(){
      parked=!parked;paint();
      try{localStorage.setItem(KEY+side,parked?'1':'0');}catch(e){}
    });
  });
})();

function setMode(m){
  MODE=m; lastSwitch=performance.now();
  document.body.classList.toggle('ug',m==='underground');
  document.body.classList.remove('rfid');
  const bs=document.getElementById('mbSurf'), bu=document.getElementById('mbUg');
  bs.classList.toggle('on',m==='surface'); bs.setAttribute('aria-pressed',m==='surface');
  bu.classList.toggle('on',m==='underground'); bu.setAttribute('aria-pressed',m==='underground');
  document.getElementById('modeLine').textContent=
    m==='surface'?'Surface 2D plan · north up · mesh + plant':
    'Underground · 3D evac network · live RFID + Dijkstra';
  if(m==='underground'&&window.UG){
    UG.scene.setLevel(LVL);
    if(SEL_CELL&&UG.selectCell)UG.selectCell(CELL_BY_ID[SEL_CELL].idx,true);
  }
}
document.getElementById('mbSurf').onclick=()=>setMode('surface');
document.getElementById('mbUg').onclick=()=>setMode('underground');
document.querySelectorAll('.lv').forEach(b=>b.onclick=()=>{
  LVL=b.dataset.lvl;
  document.querySelectorAll('.lv').forEach(x=>{
    const on=x===b; x.classList.toggle('on',on); x.setAttribute('aria-pressed',on);
  });
  if(window.UG)UG.scene.setLevel(LVL);
});

const VIEW_KEYS={'1':'overview','2':'telemetry','3':'control','4':'records','5':'evacmap','6':'ai'};
document.addEventListener('keydown',e=>{
  if(e.metaKey||e.ctrlKey||e.altKey)return;
  const t=e.target;
  if(t&&(t.tagName==='INPUT'||t.tagName==='TEXTAREA'||t.isContentEditable))return;
  if(e.key==='Escape'){
    if(document.body.classList.contains('panels')){document.body.classList.remove('panels');return;}
    if(CUR_VIEW!=='overview'){show('overview');return;}
    if(SEL_CELL){clearCellPointer();return;}
  }
  if(e.key==='['||e.key===']'){
    const cur=SEL_CELL?CELL_BY_ID[SEL_CELL].idx:(e.key===']'?-1:0);
    const nx=((e.key===']'?cur+1:cur-1)+CELL_COUNT)%CELL_COUNT;
    pointAtCell(MESH_CELLS[nx].id);
    if(CUR_VIEW==='node')showCell(MESH_CELLS[nx].id);
    return;
  }
  if(VIEW_KEYS[e.key]){show(VIEW_KEYS[e.key]);return;}
  const k=e.key.toLowerCase();
  if(k==='s'){setMode('surface');return;}
  if(k==='u'){setMode('underground');return;}
  if(k==='r'){rearm();return;}
  if(k==='i'){openScenarios();return;}
  if(k==='?'){show('control');return;}
});

let rzT=null;
window.addEventListener('resize',()=>{
  clearTimeout(rzT);
  rzT=setTimeout(()=>redrawView(CUR_VIEW),140);
});
document.getElementById('evacBtn').onclick=()=>{
  if(MODE!=='underground')setMode('underground');
  show('evacmap');
};
const post=(p,b)=>fetch(p,{method:'POST',headers:{'Content-Type':'application/json'},
                          body:JSON.stringify(b||{})}).catch(()=>{});
function doTrigger(node,severity){
  if(LINK)post(apiUrl('/api/sim/trigger'),{node,severity});
  else SIM.trigger(node,severity);
}
function rearm(){
  if(LINK)post(apiUrl('/api/reset'));
  else SIM.rearm();
  SURF_ALARM.rearm();
  NODES.forEach(n=>{series[n]={acceleration:[],displacement_mm:[],tilt_x:[]};invSeries[n]={inv_v:[]};});
  document.querySelectorAll('#sconsole .sc-b').forEach(x=>x.classList.remove('armed'));
  const ss=document.getElementById('scStatus');
  if(ss){ss.textContent='NO INJECTION ARMED';ss.style.color='';}
}
const scStatus=document.getElementById('scStatus');
function fireScenario(node,severity,btn){
  doTrigger(node,severity);
  if(scStatus){
    scStatus.textContent=(node==='node_1'?'N1':'N2')+' · '+severity.toUpperCase()+' INJECTED';
    scStatus.style.color=severity==='critical'?'var(--crit)':'var(--amber-2)';
  }
  document.querySelectorAll('#sconsole .sc-b').forEach(x=>x.classList.remove('armed'));
  if(btn)btn.classList.add('armed');
}
document.querySelectorAll('[data-trig]').forEach(b=>b.onclick=()=>{
  const[node,severity]=b.dataset.trig.split('|');
  fireScenario(node,severity,b);
});
function openScenarios(){
  show('control');
  const p=document.getElementById('scenarioPanel');
  if(p){
    if(p.scrollIntoView)p.scrollIntoView({block:'center',behavior:'smooth'});
    const f=p.querySelector('.sc-b'); if(f)setTimeout(()=>f.focus(),260);
  }
}
const scBtn=document.getElementById('scenarioBtn');
if(scBtn)scBtn.onclick=openScenarios;
document.getElementById('mainBtn').onclick=e=>{
  if(e.target.dataset.act==='rearm')rearm();
  else fireScenario('node_1','critical',
    document.querySelector('#sconsole [data-trig="node_1|critical"]'));
};
document.getElementById('rearmBtn').onclick=rearm;

function setLink(ok){
  document.getElementById('linkDot').style.background=ok?'var(--ok)':'#8b8178';
  document.getElementById('linkDot').style.boxShadow='0 0 9px '+(ok?'var(--ok)':'transparent');
  document.getElementById('linkTxt').textContent=ok?'Online':'Sim mode';
  document.getElementById('tkMode').textContent=ok?'LIVE':'SIM';
}
let retryAt=0, retryStep=1000, linkKnown=false;
const backendDue=()=>LINK||performance.now()>=retryAt;
function backendFailed(){
  if(LINK||!linkKnown){LINK=false;linkKnown=true;setLink(false);}
  retryStep=Math.min(15000,retryStep*1.8);
  retryAt=performance.now()+retryStep;
}
function backendOk(){
  if(!LINK||!linkKnown){LINK=true;linkKnown=true;setLink(true);}
  retryStep=1000; retryAt=0;
}
const API_BASE=(function(){
  var b='';
  try{
    var q=new URLSearchParams(location.search).get('api');
    if(q)b=q;
    else if(typeof window.NEURAL_STRATA_API==='string')b=window.NEURAL_STRATA_API;
  }catch(e){}
  return String(b||'').replace(/\/+$/,'');
})();
const apiUrl=p=>API_BASE+p;

async function getJSON(url,ms){
  const ac=('AbortController' in window)?new AbortController():null;
  const to=ac?setTimeout(()=>ac.abort(),ms||2000):null;
  try{
    const r=await fetch(url,{cache:'no-store',signal:ac?ac.signal:undefined});
    if(!r.ok)throw new Error('HTTP '+r.status);
    return await r.json();
  } finally { if(to)clearTimeout(to); }
}
async function poll(){
  if(!backendDue()){ render(SIM.tick()); return; }
  try{
    const d=await getJSON(apiUrl('/api/telemetry'),1500);
    backendOk();
    render(d);
  }catch(e){
    backendFailed();
    render(SIM.tick());
  }
}
async function pollExt(){
  if(!backendDue()){ renderExt(cleanExtended(SIM.extended())); return; }
  try{
    const raw=await getJSON(apiUrl('/api/extended'),2000);
    if(window.BBX&&BBX.ingest)try{BBX.ingest(raw);}catch(e){}
    renderExt(cleanExtended(raw));
  }
  catch(e){ renderExt(cleanExtended(SIM.extended())); }
}
async function backfill(){
  try{ const h=await getJSON(apiUrl('/api/history'),2500);
    if(!h||typeof h!=='object'||Array.isArray(h))return;
    NODES.forEach(n=>{
      const arr=Array.isArray(h[n])?h[n]:[];
      arr.slice(-MAXPTS).forEach(s=>push(n,cleanNode(s)));
    });
  }catch(e){ backendFailed(); }
}

setInterval(()=>document.getElementById('tkClock').textContent=
  new Date().toLocaleTimeString('en-GB'),1000);

document.addEventListener('visibilitychange',()=>{ if(document.hidden)Siren.stop(); });

let MAP_LEVEL=null;

const MINE=(function(){
  const N={};
  const A=-1.075, B=-2.195, S=0.10;
  const add=(id,x,y,kind,name)=>{N[id]={x,y,kind,name};};
  add('AS',3.2,S,'exit','EAST AIR SHAFT');
  add('AW',-4.7,S,'exit','WEST PORTAL');
  add('BW',-3.7,S,'exit','WEST AIR SHAFT');
  add('SE',4.35,S,'exit','SECONDARY EMERGENCY INCLINE');
  add('aWt',-3.6,A,'jt');
  add('aH1',-2.9,A,'hub','MINI HUB MH1');
  add('aJ1',-1.2,A,'junction','JUNCTION BOX JB-1');
  add('aJ2', 1.2,A,'junction','JUNCTION BOX JB-2');
  add('aE',3.2,A,'jt');
  add('aSE',3.9,A,'jt');
  add('aS2',-0.9,-0.70,'stope','VENTILATION DRIFT 1');
  add('aS3',0.55,A-0.40,'stope','DEVELOPMENT DRIFT 2');
  add('aS4',2.85,A+0.40,'stope','EXPLORATION DRIFT');
  add('bWt',-3.6,B,'jt');
  add('bH1',-2.8,B,'hub','MINI HUB MH2');
  add('bJ1',-1.0,B,'junction','JUNCTION BOX JB-3');
  add('bJ2', 1.2,B,'junction','JUNCTION BOX JB-4');
  add('bE',3.2,B,'jt');
  add('bSE',3.8,B,'jt');
  add('bS2',-0.6,B-0.40,'stope','EXPLORATION DRIFT');
  add('bS3',1.20,B+0.40,'stope','EXPLORATION DRIFT');
  add('bS4',2.8,B-0.36,'stope','EXPLORATION DRIFT')
  add('S1',-1.80,0.46,'hub','SURFACE NODE S1')
  add('S2',-0.55,0.34,'hub','SURFACE NODE S2')
  add('S3', 1.15,0.36,'hub','SURFACE NODE S3')
  add('S4', 2.30,0.48,'hub','SURFACE NODE S4')
  add('M01',0.30,0.78,'hub','MAIN HUB M-01');
  const E=[];
  const link=(a,b)=>E.push({a,b,w:Math.hypot(N[a].x-N[b].x,N[a].y-N[b].y)});
  link('AW','aWt'); link('BW','bWt'); link('AS','aE'); link('aE','bE');
  link('SE','aSE'); link('aSE','bSE'); link('aE','aSE'); link('bE','bSE');
  link('aJ2','bJ2');
  link('aWt','aH1');link('aH1','aJ1');link('aJ1','aJ2');link('aJ2','aE');
  link('aJ1','aS2');link('aJ1','aS3');link('aJ2','aS4');
  link('bWt','bH1');link('bH1','bJ1');link('bJ1','bJ2');link('bJ2','bE');
  link('bJ1','bS2');link('bJ1','bS3');link('bJ2','bS4');
  const key=(a,b)=>a<b?a+'|'+b:b+'|'+a;
  const blockedEdges=(rA,rB)=>{
    const set=new Set();
    if(rA==='BLOCKED')['AW|aWt','aH1|aWt','aH1|aJ1','aJ1|aS2'].forEach(k=>set.add(k));
    if(rB==='BLOCKED')['BW|bWt','bH1|bWt','bH1|bJ1','bJ1|bS2'].forEach(k=>set.add(k));
    return set;
  };
  const dijkstra=(start,blocked)=>{
    const dist={},prev={},done={};
    for(const id in N)dist[id]=1e9;
    dist[start]=0;
    for(;;){
      let u=null,ub=1e9;
      for(const id in N){if(!done[id]&&dist[id]<ub){ub=dist[id];u=id;}}
      if(u===null)break;
      done[u]=true;
      for(const e of E){
        if(blocked.has(key(e.a,e.b)))continue;
        let v=null;
        if(e.a===u)v=e.b; else if(e.b===u)v=e.a; else continue;
        if(dist[u]+e.w<dist[v]){dist[v]=dist[u]+e.w;prev[v]=u;}
      }
    }
    return{dist,prev};
  };
  const plan=(from,rA,rB)=>{
    const blocked=blockedEdges(rA,rB);
    const{dist,prev}=dijkstra(from,blocked);
    let best=null,bd=1e9;
    const exits=Object.keys(N).filter(id=>N[id].kind==='exit');
    for(const e of exits)if(dist[e]<bd){bd=dist[e];best=e;}
    if(!best||bd>=1e8)return null;
    const path=[]; let u=best;
    for(;;){
      path.push(u);
      if(u===from)break;
      u=prev[u];
      if(!u)break;
    }
    path.reverse();
    return{exit:best,path,dist:bd};
  };
  const CREW_POS={a:['aS2','aJ1','aH1','aS4'], b:['bS2','bJ1','bH1','bS4']};
  const M=window.NS_MESH;
  const cellsOf=f=>M.nums.filter(f).map(n=>'E'+n);
  const BUS=[
    {lvl:1,level:'l1',hub:'aH1',hubName:'MH1',eol:'aE',cells:cellsOf(n=>M.levelOf(n)===1),
     jb:[{id:'aJ1',name:'JB-1',cells:cellsOf(n=>M.jbOf(n)===1)},{id:'aJ2',name:'JB-2',cells:cellsOf(n=>M.jbOf(n)===2)}]},
    {lvl:2,level:'l2',hub:'bH1',hubName:'MH2',eol:'bE',cells:cellsOf(n=>M.levelOf(n)===2),
     jb:[{id:'bJ1',name:'JB-3',cells:cellsOf(n=>M.jbOf(n)===3)},{id:'bJ2',name:'JB-4',cells:cellsOf(n=>M.jbOf(n)===4)}]}
  ];
  return{N,E,key,blockedEdges,plan,CREW_POS,BUS};
})();
window.MINE=MINE;
function pointAt(path,t){
  const N=MINE.N;
  const pts=path.map(id=>[N[id].x,N[id].y]);
  const segs=[]; let total=0;
  for(let i=0;i<pts.length-1;i++){
    const l=Math.hypot(pts[i+1][0]-pts[i][0],pts[i+1][1]-pts[i][1]);
    segs.push(l); total+=l;
  }
  let d=t*total;
  for(let i=0;i<segs.length;i++){
    if(d<=segs[i]||i===segs.length-1){
      const u=segs[i]?Math.min(1,d/segs[i]):0;
      return[pts[i][0]+(pts[i+1][0]-pts[i][0])*u, pts[i][1]+(pts[i+1][1]-pts[i][1])*u];
    }
    d-=segs[i];
  }
  return pts[pts.length-1];
}

function setMapBanner(d){
  const mb=document.getElementById('mapBanner');
  const rA=d.underground.route_A_status, rB=d.underground.route_B_status;
  const zA=d.rfid_log.filter(r=>r.zone==='Tunnel A').length;
  const eA=d.rfid_log.filter(r=>r.zone==='Evacuating A').length;
  const zB=d.rfid_log.filter(r=>r.zone==='Tunnel B').length;
  const eB=d.rfid_log.filter(r=>r.zone==='Evacuating B').length;
  const crewA=zA+eA, crewB=zB+eB;
  const safeN=d.rfid_log.filter(r=>r.zone==='Safe Exit').length;
  const ms=document.getElementById('mapStats');
  if(ms)ms.textContent='Live Dijkstra routing from the backend · 4 surface entrances · L1: '+crewA+
    ' · L2: '+crewB+' · Total Mustered: '+safeN;
  const mc=document.getElementById('mapCalc');
  if(mc){
    const active=(crewA+crewB)>0;
    const danger=rA==='BLOCKED'||rB==='BLOCKED';
    mc.textContent=active?(danger?'PATH CALCULATION ACTIVE — PANIC ROUTES':'PATHS NOMINAL — ALL CREW ROUTED'):'PATHS NOMINAL';
    mc.className='calc'+(active&&danger?' act':'');
  }
  const both=rA==='BLOCKED'&&rB==='BLOCKED';
  if(both){
    mb.className='mapbanner crit';
    mb.textContent='⚠ BOTH WEST ENTRANCES BLOCKED — ALL CREW EXIT VIA EAST AIR SHAFT + EMERGENCY INCLINE (or cross level via CROSS SHAFT). SIREN: ALL LEVELS · L1 crew: '+crewA+' · L2 crew: '+crewB;
  } else if(rA==='BLOCKED'){
    mb.className='mapbanner warn';
    mb.textContent='⚠ LEVEL 1 — WEST PORTAL BLOCKED · L1 CREW EXIT VIA EAST AIR SHAFT / EMERGENCY INCLINE'+(crewB?' · L2 unaffected':'')+'. SIREN: LEVEL 1 · L1 crew: '+crewA+' · L2 crew: '+crewB;
  } else if(rB==='BLOCKED'){
    mb.className='mapbanner warn';
    mb.textContent='⚠ LEVEL 2 — WEST AIR SHAFT BLOCKED · L2 CREW EXIT VIA EAST AIR SHAFT / EMERGENCY INCLINE'+(crewA?' · L1 unaffected':'')+'. SIREN: LEVEL 2 · L1 crew: '+crewA+' · L2 crew: '+crewB;
  } else {
    mb.className='mapbanner';
    mb.textContent='✓ ALL ENTRANCES OPEN — crew routed to nearest exit (Dijkstra). L1 crew: '+crewA+' · L2 crew: '+crewB+' · Mustered: '+d.rfid_log.filter(r=>r.zone==='Safe Exit').length;
  }
  if(MAP_LEVEL){
    const isL1=MAP_LEVEL==='a';
    const own=isL1?rA:rB;
    mb.textContent+=' · VIEW: '+(isL1?'LEVEL 1':'LEVEL 2')+' NETWORK'+(own==='BLOCKED'?' — PANIC ROUTING ACTIVE':'')+' · click map to return';
  }
}
function mapProj(W,H,zoom,lv){
  const base=Math.min((W-100)/10.0,(H-150)/3.8)*(zoom||1);
  const cy=lv==='a'?-1.075:lv==='b'?-2.195:-1.15;
  return{base, X:x=>W/2+x*base, Y:y=>H/2+(cy-y)*base};
}
function mapHitLevel(mx,my,W,H){
  const{Y}=mapProj(W,H,1,null);
  if(Math.abs(my-Y(-1.075))<24)return'a';
  if(Math.abs(my-Y(-2.195))<24)return'b';
  return null;
}
function rr(c,x,y,w,h,r){
  c.beginPath();
  if(c.roundRect)c.roundRect(x,y,w,h,r); else c.rect(x,y,w,h);
}
let rockTex=null, rockTexKey='';
const coalGlints=(()=>{ let seed=42; const rnd=()=>{seed|=0;seed=seed+0x6D2B79F5|0;
  let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;
  return((t^t>>>14)>>>0)/4294967296;};
  const a=[]; for(let i=0;i<240;i++)a.push([rnd(),rnd()]); return a;})();
function getRockTex(W,H){
  const key=W+'x'+H;
  if(rockTex&&rockTexKey===key)return rockTex;
  rockTexKey=key;
  const off=document.createElement('canvas');
  off.width=Math.max(2,W); off.height=Math.max(2,H);
  const c=off.getContext('2d');
  c.fillStyle='#14110e';c.fillRect(0,0,W,H);
  let seed=1337;
  const rnd=()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);
    t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};
  for(let i=0;i<3200;i++){
    const x=rnd()*W,y=rnd()*H,v=rnd();
    c.fillStyle=v<0.55?`rgba(0,0,0,${0.10+rnd()*0.30})`:`rgba(255,235,200,${0.012+rnd()*0.05})`;
    const sz=0.6+rnd()*2.1;
    c.fillRect(x,y,sz,rnd()<0.85?sz:sz*0.5);
  }
  c.strokeStyle='rgba(0,0,0,.22)';c.lineWidth=1;
  for(let y=0;y<H;y+=6+rnd()*4){c.globalAlpha=0.4+rnd()*0.5;
    c.beginPath();c.moveTo(0,y);c.lineTo(W,y);c.stroke();}
  c.globalAlpha=1;
  rockTex=off;
  return off;
}
const STRATA=[
  [0.75,0.10,'#211c16'],
  [0.10,-0.50,'#251f19'],
  [-0.50,-0.78,'#0f0d0b'],
  [-0.78,-1.50,'#211b15'],
  [-1.50,-2.45,'#1e1813'],
  [-2.45,-2.70,'#0e0c0a'],
  [-2.70,-3.40,'#171310']
];
const SEAMS=[[-0.50,-0.78],[-2.45,-2.70]];

let _mapCtx=null,_mapW=0,_mapH=0;
function drawMap(now){
  const cv=document.getElementById('cMap'); if(!cv)return;
  const b=cv.getBoundingClientRect(); if(!b.width)return;
  const r=Math.min(window.devicePixelRatio||1,2);
  const cw=Math.round(b.width*r),ch=Math.round(b.height*r);
  if(cw!==_mapW||ch!==_mapH){cv.width=_mapW=cw;cv.height=_mapH=ch;_mapCtx=null;}
  const c=_mapCtx||(_mapCtx=cv.getContext('2d'));
  c.setTransform(r,0,0,r,0,0);
  const W=b.width,H=b.height;
  c.clearRect(0,0,W,H);
  const d=LAST_DATA;
  if(!d){c.fillStyle='#6c645e';c.font='12px sans-serif';c.fillText('Waiting for telemetry…',20,30);return;}
  const lv=MAP_LEVEL;
  const{base,X,Y}=mapProj(W,H,lv?1.55:1,lv);
  const A=-1.075, B=-2.195;
  const rA=d.underground.route_A_status, rB=d.underground.route_B_status;
  const both=rA==='BLOCKED'&&rB==='BLOCKED';
  const danger=rA==='BLOCKED'||rB==='BLOCKED';
  const M=MINE.N;
  const blocked=MINE.blockedEdges(rA,rB);
  const isBl=(a,b2)=>blocked.has(MINE.key(a,b2));
  const inView=y=>Y(y)>-60&&Y(y)<H+60;

  c.drawImage(getRockTex(W,H),0,0);
  STRATA.forEach(([y0,y1,col])=>{
    const ya=Y(y0),yb=Y(y1);
    c.fillStyle=col;c.globalAlpha=0.82;
    c.fillRect(0,Math.min(ya,yb),W,Math.abs(yb-ya));c.globalAlpha=1;
  });
  c.strokeStyle='rgba(0,0,0,.5)';c.lineWidth=1;
  STRATA.forEach(([y0])=>{const y=Y(y0);c.beginPath();c.moveTo(0,y);c.lineTo(W,y);c.stroke();});
  SEAMS.forEach(([y0,y1])=>{
    const ya=Y(y0),yb=Y(y1);
    c.fillStyle='#0b0908';c.fillRect(0,ya,W,yb-ya);
    c.strokeStyle='rgba(255,200,150,.10)';
    coalGlints.forEach(([fx,fy])=>{
      const x=fx*W,y=ya+fy*(yb-ya);
      c.fillStyle=`rgba(255,215,170,${0.04+((fx*7)%1)*0.20})`;
      c.fillRect(x,y,1.5,1);
    });
  });

  if(inView(0.10)){
    const ys=Y(0.10);
    c.strokeStyle='rgba(190,168,135,.75)';c.lineWidth=2;
    c.beginPath();c.moveTo(0,ys);c.lineTo(W,ys);c.stroke();
    c.strokeStyle='rgba(0,0,0,.55)';c.lineWidth=1;
    c.beginPath();c.moveTo(0,ys+2);c.lineTo(W,ys+2);c.stroke();
  }

  const tube=(p,q,w,core,glowCol,glowW)=>{
    c.lineCap='round';
    c.strokeStyle='#0c0a08';c.lineWidth=w+4;
    c.beginPath();c.moveTo(X(p.x),Y(p.y));c.lineTo(X(q.x),Y(q.y));c.stroke();
    c.strokeStyle=core;c.lineWidth=w;
    c.beginPath();c.moveTo(X(p.x),Y(p.y));c.lineTo(X(q.x),Y(q.y));c.stroke();
    if(glowCol){
      c.shadowColor='#39ff88';c.shadowBlur=5;
      c.strokeStyle=glowCol;c.lineWidth=glowW||1.5;
      c.beginPath();c.moveTo(X(p.x),Y(p.y));c.lineTo(X(q.x),Y(q.y));c.stroke();
      c.shadowBlur=0;
    }
  };
  MINE.E.forEach(e=>{
    const p=M[e.a],q=M[e.b];
    const bl=isBl(e.a,e.b);
    const vert=Math.abs(p.x-q.x)<0.05;
    const main=Math.abs(p.y-q.y)<0.01;
    const w=vert?7:(main?9:6);
    if(bl){
      c.lineCap='round';
      c.strokeStyle='rgba(255,70,55,.25)';c.lineWidth=w+6;
      c.beginPath();c.moveTo(X(p.x),Y(p.y));c.lineTo(X(q.x),Y(q.y));c.stroke();
      c.shadowColor='#ff4638';c.shadowBlur=7;
      c.strokeStyle='rgba(255,80,62,.9)';c.lineWidth=Math.max(2,w-3);
      c.beginPath();c.moveTo(X(p.x),Y(p.y));c.lineTo(X(q.x),Y(q.y));c.stroke();
      c.shadowBlur=0;
      const mx=(X(p.x)+X(q.x))/2,my=(Y(p.y)+Y(q.y))/2;
      c.strokeStyle='#ff6b5e';c.lineWidth=4;
      c.beginPath();c.moveTo(mx-9,my-9);c.lineTo(mx+9,my+9);
      c.moveTo(mx+9,my-9);c.lineTo(mx-9,my+9);c.stroke();
      return;
    }
    tube(p,q,w,'#221d17',main||vert?'rgba(125,255,176,.5)':'rgba(125,255,176,.35)');
  });
  Object.values(M).forEach(p=>{
    if(p.kind!=='jt')return;
    c.fillStyle='#7dffb0';
    c.fillRect(X(p.x)-3,Y(p.y)-3,6,6);
    c.strokeStyle='#0c0a08';c.lineWidth=1;c.strokeRect(X(p.x)-3,Y(p.y)-3,6,6);
  });

  Object.entries(M).forEach(([id,p])=>{
    if(p.kind!=='stope')return;
    const e=MINE.E.find(e2=>e2.a===id||e2.b===id);
    if(!e)return;
    const other=M[e.a===id?e.b:e.a];
    const dx=X(p.x)-X(other.x),dy=Y(p.y)-Y(other.y);
    const ang=Math.atan2(dy,dx);
    c.strokeStyle='rgba(210,190,160,.75)';c.lineWidth=1.5;
    for(let k=-1;k<=1;k++){
      const px=X(p.x)+Math.cos(ang)*4+Math.cos(ang+Math.PI/2)*k*5;
      const py=Y(p.y)+Math.sin(ang)*4+Math.sin(ang+Math.PI/2)*k*5;
      c.beginPath();c.moveTo(px,py);
      c.lineTo(px+Math.cos(ang)*6,py+Math.sin(ang)*6);c.stroke();
    }
    c.font='8.5px ui-monospace,Menlo,monospace';
    c.fillStyle='#948a7e';
    c.textAlign=dx>=0?'left':'right';
    c.fillText(p.name,X(p.x)+(dx>=0?10:-10),Y(p.y)+(dy>=0?16:-8));
    c.textAlign='left';
    if(p.name.indexOf('VENTILATION')===0){
      const vx=X(p.x),vy=Y(p.y);
      c.fillStyle='#26221e';c.strokeStyle='rgba(255,255,255,.25)';c.lineWidth=1;
      rr(c,vx+6,vy-14,26,16,3);c.fill();c.stroke();
      c.strokeStyle='rgba(160,220,255,.7)';c.lineWidth=1.2;
      c.beginPath();c.arc(vx+19,vy-6,4.5,0,7);c.stroke();
      const fa=now/400;
      c.beginPath();
      for(let k=0;k<3;k++){const a2=fa+k*2.09;
        c.moveTo(vx+19,vy-6);c.lineTo(vx+19+Math.cos(a2)*4,vy-6+Math.sin(a2)*4);}
      c.stroke();
    }
  });
  c.font='700 10px ui-monospace,Menlo,monospace';
  c.fillStyle='#d3cbc0';
  c.fillText('MAIN HAULAGE ROAD 1',X(-3.45),Y(A)-15);
  c.fillText('CONVEYOR DRIFT A',X(-3.45),Y(B)-15);
  c.font='8px ui-monospace,monospace';c.fillStyle='#948a7e';
  c.fillText('CROSS SHAFT',X(1.72)+9,(Y(A)+Y(B))/2);
  c.fillText('SECONDARY',X(4.02)+12,Y(-1.45));
  c.fillText('EMERGENCY INCLINE',X(4.02)+12,Y(-1.45)+10);

  const exitStruct=(id,kind)=>{
    const p=M[id]; if(!inView(p.y))return;
    const px=X(p.x),py=Y(p.y);
    if(kind==='portal'){
      c.fillStyle='#26221e';
      c.beginPath();c.arc(px,py,15,Math.PI,0);c.closePath();c.fill();
      c.strokeStyle='rgba(255,255,255,.3)';c.lineWidth=1.5;
      c.beginPath();c.arc(px,py,15,Math.PI,0);c.stroke();
      c.fillStyle='#0c0a08';
      c.beginPath();c.arc(px,py,9,Math.PI,0);c.closePath();c.fill();
    } else if(kind==='shaft'){
      c.fillStyle='#26221e';
      c.fillRect(px-14,py-22,28,18);
      c.strokeStyle='rgba(255,255,255,.3)';c.lineWidth=1;
      c.strokeRect(px-14,py-22,28,18);
      c.strokeStyle='#8d857e';c.lineWidth=1.4;
      c.beginPath();c.arc(px,py-13,5.5,0,7);c.stroke();
      c.beginPath();c.moveTo(px-5.5,py-13);c.lineTo(px+5.5,py-13);
      c.moveTo(px,py-18.5);c.lineTo(px,py-7.5);c.stroke();
    } else {
      c.fillStyle='#26221e';c.strokeStyle='rgba(255,255,255,.3)';c.lineWidth=1;
      c.beginPath();c.moveTo(px,py-11);c.lineTo(px+9,py);c.lineTo(px,py+11);c.lineTo(px-9,py);
      c.closePath();c.fill();c.stroke();
      c.fillStyle='#ffb84d';
      c.beginPath();c.moveTo(px,py-5);c.lineTo(px+4,py+3);c.lineTo(px-4,py+3);c.closePath();c.fill();
    }
  };
  exitStruct('AW','portal');
  exitStruct('BW','shaft');
  exitStruct('AS','shaft');
  exitStruct('SE','incline');
  const exitLabel=(id,name,sub,d1,d2)=>{
    const p=M[id]; const px=X(p.x),py=Y(p.y);
    const bl=(id==='AW'&&rA==='BLOCKED')||(id==='BW'&&rB==='BLOCKED');
    c.textAlign='center';
    c.font='700 10.5px ui-monospace,Menlo,monospace';
    c.fillStyle=bl?'#ff9d9d':'#a7e5bf';
    c.fillText(name,px,py+d1);
    c.font='8.5px ui-monospace,monospace';c.fillStyle='#8d857e';
    c.fillText(sub,px,py+d2);
    if(bl){c.font='700 9px ui-monospace,monospace';c.fillStyle='#ff6b5e';
      c.fillText('BLOCKED',px,py+d1-12);}
    c.textAlign='left';
  };
  exitLabel('AW','EXIT · WEST PORTAL','L1 · INCLINED',-38,-27);
  exitLabel('BW','EXIT · WEST AIR SHAFT','L2 · VERTICAL',-56,-45);
  exitLabel('AS','EXIT · EAST AIR SHAFT','SURFACE · L1 · L2',-38,-27);
  exitLabel('SE','SECONDARY INCLINE','EMERGENCY · L1 · L2',-38,-27);

  const chamber=(p,danger)=>{
    const px=X(p.x),py=Y(p.y);
    const w=54,h=34;
    c.fillStyle='#0d0b09';
    rr(c,px-w/2,py-h/2,w,h,5);c.fill();
    c.strokeStyle=danger?'rgba(255,90,70,.85)':'rgba(125,255,176,.5)';
    c.lineWidth=1.5;
    if(danger){c.shadowColor='#ff5a46';c.shadowBlur=9;}
    rr(c,px-w/2,py-h/2,w,h,5);c.stroke();c.shadowBlur=0;
    c.fillStyle='rgba(255,255,255,.09)';
    c.fillRect(px-w/2+5,py+h/2-9,w*0.42,5);
    c.fillRect(px+w/2-16,py-h/2+6,11,7);
    c.fillStyle='rgba(125,255,176,.55)';
    c.fillRect(px+w/2-15,py-h/2+7,9,2.5);
    c.fillStyle='#0d0b09';
    c.fillRect(px+w/2-1.5,py-6,3,12);
    c.strokeStyle='rgba(255,255,255,.2)';c.lineWidth=1;
    c.strokeRect(px+w/2-1.5,py-6,3,12);
    if(danger){
      c.fillStyle='#ff5a46';
      c.beginPath();c.moveTo(px-w/2+11,py-7);c.lineTo(px-w/2+19,py+7);c.lineTo(px-w/2+3,py+7);c.closePath();c.fill();
      c.fillStyle='#ffc061';
      c.beginPath();c.arc(px-w/2+11,py+3,2.2+0.6*Math.sin(now/120),0,7);c.fill();
    }
    for(let i=0;i<2;i++){
      c.fillStyle='#ffb84d';
      c.beginPath();c.arc(px-9+i*9,py+3,2.8,0,7);c.fill();
      c.strokeStyle='#0d0b09';c.lineWidth=1;c.stroke();
    }
    c.font='600 9px ui-monospace,monospace';c.textAlign='center';
    c.fillStyle=danger?'#ff9d9d':'#a7e5bf';
    c.fillText(p.name,px,py+h/2+13);
    c.textAlign='left';
  };
  Object.values(M).forEach(p=>{
    if(p.kind!=='hub')return;
    chamber(p,p.name.indexOf('L1')===0?rA==='BLOCKED':rB==='BLOCKED');
  });

  const crewCount=tag=>{
    const zones=tag==='a'?['Tunnel A','Evacuating A']:['Tunnel B','Evacuating B'];
    return d.rfid_log.filter(q=>zones.includes(q.zone)).length;
  };
  const evacCount=tag=>{
    const zones=tag==='a'?['Evacuating A']:['Evacuating B'];
    return d.rfid_log.filter(q=>zones.includes(q.zone)).length;
  };
  [['a',rA],['b',rB]].forEach(([tag,ownSt])=>{
    const n=Math.min(crewCount(tag),4);
    const evac=evacCount(tag)>0;
    const panic=ownSt==='BLOCKED';
    for(let i=0;i<n;i++){
      const fromId=MINE.CREW_POS[tag][i%MINE.CREW_POS[tag].length];
      const from=M[fromId];
      const pl=MINE.plan(fromId,rA,rB);
      if(pl){
        c.lineCap='round';c.lineJoin='round';
        c.shadowColor='#39ff88';c.shadowBlur=panic?9:4;
        c.strokeStyle=panic?`rgba(125,255,176,${0.7+0.3*Math.sin(now/120+i)})`:'rgba(125,255,176,.5)';
        c.lineWidth=panic?3.4:2.2;
        c.setLineDash([16,9]);c.lineDashOffset=-((now/26)%25);
        c.beginPath();
        pl.path.forEach((id,k)=>{const p=M[id];k?c.lineTo(X(p.x),Y(p.y)):c.moveTo(X(p.x),Y(p.y));});
        c.stroke();c.setLineDash([]);c.shadowBlur=0;
        for(let k=0;k<3;k++){
          const u=((now/2400)+k/3+i*0.13)%1;
          const p1=pointAt(pl.path,u),p2=pointAt(pl.path,Math.min(1,u+0.012));
          const ang=Math.atan2(Y(p2[1])-Y(p1[1]),X(p2[0])-X(p1[0]));
          c.save();c.translate(X(p1[0]),Y(p1[1]));c.rotate(ang);
          c.fillStyle=panic?'#7dffb0':'rgba(125,255,176,.8)';
          c.beginPath();c.moveTo(5,0);c.lineTo(-4,-4.5);c.lineTo(-4,4.5);c.closePath();c.fill();
          c.restore();
        }
        const ex=M[pl.exit];
        const pr=8+4*Math.abs(Math.sin(now/200));
        c.strokeStyle='rgba(125,255,176,.85)';c.lineWidth=1.6;
        c.beginPath();c.arc(X(ex.x),Y(ex.y)-14,pr,0,7);c.stroke();
        c.font='700 9px ui-monospace,monospace';c.fillStyle='#7dffb0';c.textAlign='center';
        c.fillText('EXIT',X(ex.x),Y(ex.y)-14-pr-5);
        c.textAlign='left';
      } else {
        let hb=null,bd=1e9;
        const hubs=Object.values(M).filter(p2=>p2.kind==='hub'&&p2.name.indexOf(tag==='a'?'L1':'L2')===0);
        hubs.forEach(p2=>{const dd=Math.hypot(p2.x-from.x,p2.y-from.y);if(dd<bd){bd=dd;hb=p2;}});
        if(hb){
          c.strokeStyle='rgba(255,192,97,.8)';c.lineWidth=1.8;c.setLineDash([5,4]);
          c.beginPath();c.moveTo(X(from.x),Y(from.y));c.lineTo(X(hb.x),Y(hb.y));c.stroke();c.setLineDash([]);
          c.font='700 9px ui-monospace,monospace';c.fillStyle='#ffc061';c.textAlign='center';
          c.fillText('SHELTER',X((from.x+hb.x)/2),Y((from.y+hb.y)/2)-10);
          c.textAlign='left';
        }
      }
      let cx=from.x,cy=from.y;
      if(evac&&pl){const p2=pointAt(pl.path,(now/9000+i*0.33)%1);cx=p2[0];cy=p2[1];}
      c.fillStyle=evac?'#ff7849':'#ffb84d';
      c.shadowColor=evac?'#ff7849':'#ffb84d';c.shadowBlur=6;
      c.beginPath();c.arc(X(cx),Y(cy),4.5,0,7);c.fill();
      c.shadowBlur=0;
      c.strokeStyle='#0c0a08';c.lineWidth=1.2;c.stroke();
    }
  });

  c.font='700 11px ui-monospace,monospace';c.textAlign='right';c.textBaseline='middle';
  c.fillStyle='#d8d1c8';
  c.fillText('LEVEL 1  ·  RL+200',W-14,Y(A));
  c.fillText('LEVEL 2  ·  RL+186',W-14,Y(B));
  c.fillStyle='#9b938c';c.font='10px ui-monospace,monospace';
  c.fillText('SURFACE  ·  RL+212',W-14,Y(0.10)-14);
  c.textAlign='left';c.textBaseline='alphabetic';

  const cx=W-118,cy=96;
  c.strokeStyle='rgba(210,200,190,.4)';c.lineWidth=1.2;
  c.beginPath();c.arc(cx,cy,24,0,7);c.stroke();
  c.beginPath();c.moveTo(cx,cy-24);c.lineTo(cx,cy+24);
  c.moveTo(cx-24,cy);c.lineTo(cx+24,cy);c.stroke();
  c.fillStyle='#e8e2da';
  c.beginPath();c.moveTo(cx,cy-19);c.lineTo(cx-6,cy);c.lineTo(cx+6,cy);c.closePath();c.fill();
  c.fillStyle='rgba(210,200,190,.3)';
  c.beginPath();c.moveTo(cx,cy+19);c.lineTo(cx-6,cy);c.lineTo(cx+6,cy);c.closePath();c.fill();
  c.font='700 9px ui-monospace,monospace';c.fillStyle='#cfc7c0';c.textAlign='center';c.textBaseline='middle';
  c.fillText('N',cx,cy-33);c.fillText('S',cx,cy+33);
  c.fillText('E',cx+33,cy);c.fillText('W',cx-33,cy);
  c.textAlign='left';c.textBaseline='alphabetic';

  const bx=22,by=H-22;
  c.strokeStyle='rgba(210,200,190,.55)';c.lineWidth=1.5;
  c.beginPath();c.moveTo(bx,by);c.lineTo(bx+2*base,by);c.stroke();
  c.beginPath();c.moveTo(bx,by-4);c.lineTo(bx,by+4);
  c.moveTo(bx+2*base,by-4);c.lineTo(bx+2*base,by+4);c.stroke();
  c.font='9px ui-monospace,monospace';c.fillStyle='rgba(210,200,190,.6)';c.textAlign='center';c.textBaseline='bottom';
  c.fillText('20 m',bx+base,by-5);
  c.textAlign='left';c.textBaseline='alphabetic';
}
(function(){
  const cv=document.getElementById('cMap');
  if(!cv)return;
  cv.style.cursor='pointer';
  cv.addEventListener('click',e=>{
    if(MAP_LEVEL){ MAP_LEVEL=null; }
    else{
      const b=cv.getBoundingClientRect();
      const hit=mapHitLevel(e.clientX-b.left,e.clientY-b.top,b.width,b.height);
      if(hit)MAP_LEVEL=hit;
    }
    if(LAST_DATA)setMapBanner(LAST_DATA);
    drawMap(performance.now());
  });
})();

let _evacView=null;
function loop(){
  const now=performance.now();
  const covered=(CUR_VIEW!=='overview')||document.hidden;
  const fade=(now-lastSwitch<700);
  if(window.SURF){
    SURF.scene.wantRender=!covered&&((MODE==='surface')||fade);
    SURF.scene.tick();
  }
  if(window.UG){
    UG.scene.wantRender=!covered&&((MODE==='underground')||fade);
    UG.scene.tick();
  }
  if(window.UG3D) UG3D.setActive(!covered&&((MODE==='underground')||fade));
  const ev=_evacView||(_evacView=document.getElementById('v-evacmap'));
  if(ev&&ev.classList.contains('on')&&!document.hidden)drawMap(now);
  requestAnimationFrame(loop);
}

show('overview');
backfill().then(()=>{poll();pollExt();pollAi();loop();});
setInterval(poll,500);
setInterval(pollExt,1500);
setInterval(pollAi,5000);

window.__NS={show,rearm,doTrigger,fireScenario,openScenarios,Siren,Horn,surfaceAlarm:SURF_ALARM,drawMap,showCell,
             pointAtCell,clearCellPointer,setMode,
             get cell(){return CUR_CELL;},get selCell(){return SEL_CELL;},
             cellReading:(id)=>cellReading(id,LAST_DATA),
             mapClick:(x,y)=>{const b=document.getElementById('cMap').getBoundingClientRect();
               if(MAP_LEVEL)MAP_LEVEL=null;
               else{const hit=mapHitLevel(x,y,b.width,b.height); if(hit)MAP_LEVEL=hit;}
               if(LAST_DATA)setMapBanner(LAST_DATA); drawMap(performance.now());},
             get mapLevel(){return MAP_LEVEL;},
             get data(){return LAST_DATA;}};
