'use strict';
/* X7 AI car dashboard: fuel/trips/stats, pure helpers + canvas render.
   Real data only. Tank raw unit is unverified in KombiIF, so it is
   labeled as sensor value, never converted to gallons/percent. */
function num(v){var n=Number(v);return(v===null||v===undefined||v===''||!isFinite(n))?null:n;}
function mi(km){return km===null?null:km*0.621371;}
function fmtMi(km){var m=mi(km);return m===null?'—':Math.round(m).toLocaleString('en-US')+' mi';}
function easternParts(ms){
  var y=new Date(ms).getUTCFullYear();
  function nth(month,n,hour){var f=Date.UTC(y,month,1,hour);var dow=new Date(f).getUTCDay();return Date.UTC(y,month,1+((7-dow)%7)+(n-1)*7,hour);}
  var off=(ms>=nth(2,2,7)&&ms<nth(10,1,6))?-4:-5;
  var d=new Date(ms+off*3600000);
  return {h:d.getUTCHours(),m:d.getUTCMinutes(),mo:d.getUTCMonth()+1,day:d.getUTCDate()};
}
function fmtTime12(tsSec){
  if(!num(tsSec))return '—';
  var p=easternParts(tsSec*1000);var ap=p.h>=12?'PM':'AM';var h=p.h%12;if(h===0)h=12;
  return p.mo+'/'+p.day+' '+h+':'+(p.m<10?'0':'')+p.m+' '+ap;
}
function fmtDur(min){
  if(num(min)===null)return '—';
  min=Math.round(min);if(min<60)return min+' min';
  return Math.floor(min/60)+'h '+(min%60<10?'0':'')+(min%60)+'m';
}
/* Trips from sparse samples: consecutive samples with odo increase,
   gap <=6h, form a segment. Park/wake reasons bound segments. */
function deriveTrips(samples){
  var s=(Array.isArray(samples)?samples:[]).filter(function(x){return x&&num(x.ts)&&num(x.odoKm)!==null;})
    .sort(function(a,b){return a.ts-b.ts;});
  var trips=[],cur=null;
  for(var i=0;i<s.length;i++){
    var x=s[i];
    if(!cur){cur={startTs:x.ts,endTs:x.ts,startOdo:x.odoKm,endOdo:x.odoKm,rangeStart:num(x.rangeKm),rangeEnd:num(x.rangeKm)};continue;}
    var gap=x.ts-cur.endTs;
    if(gap>6*3600||x.odoKm<cur.endOdo-1){
      if(cur.endOdo>cur.startOdo)trips.push(cur);
      cur={startTs:x.ts,endTs:x.ts,startOdo:x.odoKm,endOdo:x.odoKm,rangeStart:num(x.rangeKm),rangeEnd:num(x.rangeKm)};
    }else{
      cur.endTs=x.ts;cur.endOdo=Math.max(cur.endOdo,x.odoKm);
      if(num(x.rangeKm)!==null)cur.rangeEnd=x.rangeKm;
    }
    if(x.reason==='park'&&cur.endOdo>cur.startOdo){trips.push(cur);cur=null;}
  }
  if(cur&&cur.endOdo>cur.startOdo)trips.push(cur);
  return trips.slice(-20).reverse().map(function(t){
    var distKm=t.endOdo-t.startOdo;
    var durMin=Math.max(0,(t.endTs-t.startTs)/60);
    var rangeUsed=(t.rangeStart!==null&&t.rangeEnd!==null)?(t.rangeStart-t.rangeEnd):null;
    return {startTs:t.startTs,endTs:t.endTs,distKm:distKm,distMi:mi(distKm),
      durationMin:durMin,avgMph:durMin>2?mi(distKm)/(durMin/60):null,
      rangeUsedKm:rangeUsed,
      /* estimate only: range miles consumed per mile driven */
      rangePerMile:(rangeUsed!==null&&distKm>2)?rangeUsed/distKm:null};
  });
}
function consumption(samples,avgFuelL100){
  var mpg=null;
  if(num(avgFuelL100)&&avgFuelL100>0)mpg=235.214583/avgFuelL100;
  var trips=deriveTrips(samples);
  var est=null;
  for(var i=0;i<trips.length;i++){if(trips[i].rangePerMile!==null&&trips[i].distKm>10){est=trips[i].rangePerMile;break;}}
  return {mpg:mpg,avgFuelL100:num(avgFuelL100),rangePerMileEst:est,trips:trips};
}
function build(input){
  var o=input||{},snap=o.snap||{},d=snap.decoded||{};
  var ft=d.fuelTrip||{},el=d.electrical||{},tp=d.temps||{},tpms=d.tpms||{};
  var stats=o.stats||{},cpu=stats.cpu||{},mem=stats.memory||{},net=stats.network||{};
  var relay=o.dashboard||{};
  var samples=Array.isArray(relay.samples)?relay.samples:[];
  var cons=consumption(samples,num(ft.avgFuelL100));
  var trips=Array.isArray(relay.trips)&&relay.trips.length?relay.trips:cons.trips;
  var missing=[];
  if(num(ft.rangeKm)===null)missing.push('range');
  if(num(ft.odoKm)===null)missing.push('odometer');
  if(num(ft.fuelLevelRaw)===null)missing.push('tank sensor');
  if(!trips.length)missing.push('trip history (builds from park/wake snapshots)');
  return {
    rangeKm:num(ft.rangeKm),odoKm:num(ft.odoKm),fuelLevelRaw:num(ft.fuelLevelRaw),
    tripDistKm:num(ft.tripDistKm),tripMinutes:num(ft.tripMinutes),
    avgSpeedKmh:num(ft.avgSpeedKmh),mpg:cons.mpg,rangePerMileEst:cons.rangePerMileEst,
    trips:trips.slice(0,8),missing:missing,
    cpuPct:num(cpu.overallPct),load1:cpu.loadAvg?num(cpu.loadAvg[0]):null,ramPct:num(mem.usedPct),
    wifi:net.wlan0Ip?'on':(net.available?'off':null),wifiDbm:num(net.wifiSignalDbm),
    coolantC:num(tp.coolantC),oilC:num(tp.oilC),ambientC:num(tp.ambientC),
    soc:num(el.soc12Pct),v12:num(el.v12),
    tpms:['FL','FR','RL','RR'].map(function(c){return tpms[c]?num(tpms[c].pressurePsi):null;}),
    faultCount:o.faultFresh?num(o.faultCount):null,gear:snap.gear||null,speedKmh:num(snap.speedKmh)
  };
}
function render(cv,rect,data,helpers){
  var b=build(data),txt=helpers.txt,rr=helpers.rr;
  var x=rect.left+28,w=rect.right-rect.left-56,y=rect.panelY;
  txt('D A S H B O A R D',x+2,y+26,13,'#6eb8ff',true,'left');
  txt('Car Dashboard',x+2,y+62,34,'#ffffff',true,'left');
  var cols=['#22a2e8','#1f44b8','#d41f3a'];
  for(var i=0;i<3;i++)rr(x+2+i*50,y+72,44,4,2,cols[i]);
  txt('fuel · trips · stats',x+w,y+54,14,'#aeb6c4',false,'right');
  var top=y+92,H=rect.panelH-110;
  function card(cx,cy,cw,ch,title){
    rr(cx,cy,cw,ch,18,helpers.cardBg);cv.strokeRoundRect(cx,cy,cw,ch,18,1,helpers.cardEdge);
    txt(title,cx+20,cy+26,12,'#6eb8ff',true,'left');
  }
  function row(cx,cy,cw,label,val,color){
    txt(label,cx+20,cy,14,'#8e96a6',false,'left');
    txt(val,cx+cw-20,cy,15,color||'#e6ecf8',true,'right');
  }
  /* Hero fuel card, left, tall */
  var heroW=Math.floor(w*0.38),heroH=Math.floor(H*0.58);
  card(x,top,heroW,heroH,'FUEL / RANGE');
  txt(b.rangeKm===null?'—':String(Math.round(mi(b.rangeKm))),x+24,top+108,72,'#ffffff',true,'left');
  txt('miles of range',x+26,top+136,16,'#aeb6c4',false,'left');
  var ry=top+172;
  row(x,ry,heroW,'Odometer',fmtMi(b.odoKm));ry+=30;
  row(x,ry,heroW,'Tank sensor',b.fuelLevelRaw===null?'Not yet':String(b.fuelLevelRaw)+' (unit unverified)');ry+=30;
  row(x,ry,heroW,'Avg consumption',b.mpg===null?'Not yet':b.mpg.toFixed(1)+' mpg');ry+=30;
  row(x,ry,heroW,'Range use est.',b.rangePerMileEst===null?'building…':b.rangePerMileEst.toFixed(2)+' range-mi / mi');
  /* Trip computer card under hero */
  var tcY=top+heroH+14,tcH=H-heroH-14;
  card(x,tcY,heroW,tcH,'TRIP COMPUTER (CAR)');
  ry=tcY+58;
  row(x,ry,heroW,'Trip distance',fmtMi(b.tripDistKm));ry+=30;
  row(x,ry,heroW,'Trip time',fmtDur(b.tripMinutes));ry+=30;
  row(x,ry,heroW,'Avg speed',b.avgSpeedKmh===null?'—':Math.round(b.avgSpeedKmh*0.621)+' mph');
  /* Trips list, right top, wide */
  var rx=x+heroW+16,rw=w-heroW-16,tripsH=Math.floor(H*0.58);
  card(rx,top,rw,tripsH,'RECENT TRIPS');
  if(!b.trips.length){
    txt('No trip segments yet.',rx+20,top+66,17,'#e6ecf8',false,'left');
    txt('Trips build from park/wake snapshots — no continuous polling.',rx+20,top+94,14,'#8e96a6',false,'left');
  }else{
    ry=top+62;
    for(var ti=0;ti<b.trips.length&&ry<top+tripsH-16;ti++){
      var t=b.trips[ti];
      txt(fmtTime12(t.startTs)+' → '+fmtTime12(t.endTs),rx+20,ry,15,'#e6ecf8',true,'left');
      var detail=(t.distMi!==null&&t.distMi!==undefined?Number(t.distMi).toFixed(1)+' mi':'—')+' · '+fmtDur(t.durationMin)+(t.avgMph?' · avg '+Math.round(t.avgMph)+' mph':'');
      txt(detail,rx+rw-20,ry,15,'#aeb6c4',false,'right');
      ry+=30;
    }
  }
  /* Stats strip bottom right */
  var sy=top+tripsH+14,sh=H-tripsH-14;
  card(rx,sy,rw,sh,'CAR / HEAD UNIT');
  var half=Math.floor(rw/2);ry=sy+56;
  row(rx,ry,half,'CPU / load',(b.cpuPct===null?'—':Math.round(b.cpuPct)+'%')+' / '+(b.load1===null?'—':b.load1.toFixed(2)));
  row(rx+half,ry,half,'RAM',b.ramPct===null?'—':Math.round(b.ramPct)+'%');ry+=28;
  row(rx,ry,half,'Wi-Fi',(b.wifi||'—')+(b.wifiDbm!==null?' '+Math.round(b.wifiDbm)+' dBm':''));
  row(rx+half,ry,half,'Gear / speed',(b.gear||'—')+(b.speedKmh?' '+Math.round(b.speedKmh*0.621)+' mph':''));ry+=28;
  function f(c){return c===null?'—':Math.round(c*9/5+32)+'°F';}
  row(rx,ry,half,'Coolant / oil',f(b.coolantC)+' / '+f(b.oilC));
  row(rx+half,ry,half,'Outside',f(b.ambientC));ry+=28;
  row(rx,ry,half,'12V',(b.soc===null?'—':Math.round(b.soc)+'%')+(b.v12!==null?' · '+b.v12.toFixed(1)+'V':''));
  row(rx+half,ry,half,'Faults',b.faultCount===null?'scan not fresh':String(b.faultCount));ry+=28;
  txt('TPMS  '+b.tpms.map(function(p){return p===null?'—':p.toFixed(0);}).join(' / ')+' psi',rx+20,ry,14,'#aeb6c4',false,'left');
  if(b.missing.length)txt('Not yet: '+b.missing.join(', '),x+w,rect.panelY+rect.panelH-10,12,'#8e96a6',false,'right');
  return {maxScrollY:0,scrollY:0,built:b};
}
module.exports={build:build,render:render,deriveTrips:deriveTrips,consumption:consumption,fmtTime12:fmtTime12,fmtDur:fmtDur};
