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
  /* Tank raw unit unverified: never shown, never listed as missing. */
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
    faultCount:o.faultFresh?num(o.faultCount):null,gear:snap.gear||null,speedKmh:num(snap.speedKmh),
    lastTripText:(typeof relay.lastTripText==='string'&&relay.lastTripText)?relay.lastTripText:
      ((typeof relay.lastTrip==='string'&&relay.lastTrip)?relay.lastTrip:''),
    yesterdayText:(typeof relay.yesterdayText==='string'&&relay.yesterdayText)?relay.yesterdayText:''
  };
}
function render(cv,rect,data,helpers){
  var b=build(data),txt=helpers.txt,rr=helpers.rr;
  var x=rect.left+28,w=rect.right-rect.left-56,y=rect.panelY;
  txt('D A S H B O A R D',x+2,y+26,13,'#6eb8ff',true,'left');
  txt('Car Dashboard',x+2,y+62,34,'#ffffff',true,'left');
  var cols=['#22a2e8','#1f44b8','#d41f3a'];
  for(var i=0;i<3;i++)rr(x+2+i*50,y+72,44,4,2,cols[i]);
  txt('fuel \u00b7 trips \u00b7 stats',x+w,y+54,14,'#aeb6c4',false,'right');
  var top=y+92,H=Math.max(240,rect.panelH-110);
  function card(cx,cy,cw,ch,title){
    rr(cx,cy,cw,ch,18,helpers.cardBg);cv.strokeRoundRect(cx,cy,cw,ch,18,1,helpers.cardEdge);
    txt(title,cx+20,cy+26,12,'#6eb8ff',true,'left');
  }
  function row(cx,cy,cw,label,val,color){
    txt(label,cx+20,cy,14,'#8e96a6',false,'left');
    txt(val,cx+cw-20,cy,15,color||'#e6ecf8',true,'right');
  }
  function f(c){return c===null?'\u2014':Math.round(c*9/5+32)+'\u00b0F';}
  /* Left: tall fuel/range card (0.6.5 preview layout; rows sized to fit,
     no clipping into the card below because there is no card below). */
  var heroW=Math.floor(w*0.38);
  card(x,top,heroW,H,'FUEL / RANGE');
  var rangeMi=b.rangeKm===null?null:Math.round(mi(b.rangeKm));
  txt(rangeMi===null?'\u2014':String(rangeMi),x+24,top+104,68,'#ffffff',true,'left');
  txt('mi of range',x+24+(rangeMi===null?52:String(rangeMi).length*40+14),top+104,16,'#aeb6c4',false,'left');
  /* Honest bar: range against a labeled 400 mi scale, not tank percent. */
  var barY=top+124,barW=heroW-48;
  rr(x+24,barY,barW,12,6,'#232a38');
  if(rangeMi!==null&&rangeMi>0)rr(x+24,barY,Math.max(12,Math.min(barW,Math.round(barW*rangeMi/400))),12,6,'#4da3ff');
  txt('range scale 400 mi',x+24,barY+30,11,'#6e7681',false,'left');
  var heroRows=[
    ['Odometer',fmtMi(b.odoKm)],
    ['Avg consumption',b.mpg===null?'Not yet':b.mpg.toFixed(1)+' mpg'],
    ['Range use est.',b.rangePerMileEst===null?'building\u2026':b.rangePerMileEst.toFixed(2)+' range-mi / mi'],
    ['Tank level','\u2014 (sensor unit unverified, hidden raw)'],
    ['Faults',b.faultCount===null?'scan not fresh':String(b.faultCount)],
    ['12V',(b.soc===null?'\u2014':Math.round(b.soc)+'%')+(b.v12!==null?' \u00b7 '+b.v12.toFixed(1)+'V':'')]
  ];
  var rowsTop=top+178,rowStep=Math.max(24,Math.min(36,Math.floor((H-178-16)/heroRows.length)));
  for(var hi=0;hi<heroRows.length;hi++){
    var hry=rowsTop+hi*rowStep;
    if(hry>top+H-14)break;
    row(x,hry,heroW,heroRows[hi][0],heroRows[hi][1]);
  }
  /* Right top: recent trips, honest empty state. */
  var rx=x+heroW+16,rw=w-heroW-16,tripsH=Math.floor(H*0.52);
  card(rx,top,rw,tripsH,'RECENT TRIPS');
  if(!b.trips.length){
    txt('No trip segments yet.',rx+20,top+64,17,'#e6ecf8',false,'left');
    txt('Trips build from park/wake snapshots \u2014 no continuous polling.',rx+20,top+92,14,'#8e96a6',false,'left');
    var extra=[b.lastTripText,b.yesterdayText].filter(Boolean).join(' \u00b7 ');
    txt(extra?('Last trip / yesterday: '+extra):'Last trip / yesterday: shown here when relay has it (not invented).',
      rx+20,top+120,14,'#8e96a6',false,'left');
  }else{
    var ry=top+60;
    for(var ti=0;ti<b.trips.length&&ry<top+tripsH-14;ti++){
      var t=b.trips[ti];
      txt(fmtTime12(t.startTs)+' \u2192 '+fmtTime12(t.endTs),rx+20,ry,15,'#e6ecf8',true,'left');
      var detail=(t.distMi!==null&&t.distMi!==undefined?Number(t.distMi).toFixed(1)+' mi':'\u2014')+' \u00b7 '+fmtDur(t.durationMin)+(t.avgMph?' \u00b7 avg '+Math.round(t.avgMph)+' mph':'');
      txt(detail,rx+rw-20,ry,15,'#aeb6c4',false,'right');
      ry+=28;
    }
  }
  /* Right bottom: trip computer + head unit, rows fit the card. */
  var sy=top+tripsH+14,sh=H-tripsH-14;
  card(rx,sy,rw,sh,'TRIP COMPUTER + HEAD UNIT');
  var statRows=[
    ['Trip distance / time / avg speed',fmtMi(b.tripDistKm)+' / '+fmtDur(b.tripMinutes)+' / '+(b.avgSpeedKmh===null?'\u2014':Math.round(b.avgSpeedKmh*0.621)+' mph')],
    ['Coolant / oil',f(b.coolantC)+' / '+f(b.oilC)],
    ['Outside / gear / speed',f(b.ambientC)+' / '+(b.gear||'\u2014')+(b.speedKmh?' '+Math.round(b.speedKmh*0.621)+' mph':'')],
    ['CPU load / RAM / Wi-Fi',(b.load1===null?'\u2014':b.load1.toFixed(2))+' / '+(b.ramPct===null?'\u2014':Math.round(b.ramPct)+'%')+' / '+(b.wifi||'\u2014')+(b.wifiDbm!==null?' '+Math.round(b.wifiDbm)+' dBm':'')],
    ['TPMS',b.tpms.map(function(p){return p===null?'\u2014':p.toFixed(0);}).join(' / ')+' psi'+(b.faultCount===null?' \u00b7 scan not fresh':'')]
  ];
  var sTop=sy+54,sStep=Math.max(22,Math.min(30,Math.floor((sh-54-12)/statRows.length)));
  for(var si=0;si<statRows.length;si++){
    var sry=sTop+si*sStep;
    if(sry>sy+sh-12)break;
    row(rx,sry,rw,statRows[si][0],statRows[si][1]);
  }
  if(b.missing.length)txt('Not yet: '+b.missing.join(', '),x+w,rect.panelY+rect.panelH-10,12,'#8e96a6',false,'right');
  return {maxScrollY:0,scrollY:0,built:b};
}
module.exports={build:build,render:render,deriveTrips:deriveTrips,consumption:consumption,fmtTime12:fmtTime12,fmtDur:fmtDur};
