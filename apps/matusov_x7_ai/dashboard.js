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
function fmtSampleAge(tsSec, nowMs) {
  var t = num(tsSec);
  if (t === null || t <= 0) return '';
  var now = num(nowMs) || Date.now();
  var ageMin = Math.max(0, Math.floor((now - t * 1000) / 60000));
  var ageStr = ageMin < 1 ? 'just now' : (ageMin < 60 ? ageMin + 'm ago' : (ageMin < 48 * 60 ? Math.floor(ageMin / 60) + 'h ago' : Math.floor(ageMin / 1440) + 'd ago'));
  var stale = ageMin >= 24 * 60;
  return fmtTime12(t) + ' (' + ageStr + (stale ? ', stale' : '') + ')';
}
function latestSampleTs(samples, trips) {
  var best = null;
  if (Array.isArray(samples)) {
    for (var i = 0; i < samples.length; i++) {
      var ts = samples[i] && num(samples[i].ts);
      if (ts !== null && (best === null || ts > best)) best = ts;
    }
  }
  if (Array.isArray(trips)) {
    for (var j = 0; j < trips.length; j++) {
      var te = trips[j] && (num(trips[j].endTs) || num(trips[j].startTs));
      if (te !== null && (best === null || te > best)) best = te;
    }
  }
  return best;
}
function build(input){
  var o=input||{},snap=o.snap||{},d=snap.decoded||{};
  var ft=d.fuelTrip||{},el=d.electrical||{},tp=d.temps||{},tpms=d.tpms||{};
  var stats=o.stats||{},cpu=stats.cpu||{},mem=stats.memory||{},net=stats.network||{};
  var relay=o.dashboard||{};
  var samples=Array.isArray(relay.samples)?relay.samples:[];
  var cons=consumption(samples,num(ft.avgFuelL100));
  var trips=Array.isArray(relay.trips)&&relay.trips.length?relay.trips:cons.trips;
  var lastSampleTs=latestSampleTs(samples,trips);
  var lastSampleRangeKm=null,lastSampleOdoKm=null;
  for(var si2=samples.length-1;si2>=0;si2--){
    var sm=samples[si2];
    if(!sm)continue;
    if(lastSampleRangeKm===null&&num(sm.rangeKm)!==null)lastSampleRangeKm=num(sm.rangeKm);
    if(lastSampleOdoKm===null&&num(sm.odoKm)!==null)lastSampleOdoKm=num(sm.odoKm);
    if(lastSampleRangeKm!==null&&lastSampleOdoKm!==null)break;
  }
  var totalMi=0,totalMin=0,hasAnyDist=false;
  for(var ti2=0;ti2<trips.length;ti2++){
    var tr=trips[ti2];
    if(tr&&num(tr.distMi)!==null){totalMi+=num(tr.distMi);hasAnyDist=true;}
    if(tr&&num(tr.durationMin)!==null)totalMin+=num(tr.durationMin);
  }
  var tripTotals={
    count:trips.length,
    totalMi:hasAnyDist?Math.round(totalMi*10)/10:null,
    totalMin:totalMin>0?Math.round(totalMin):null,
    avgMph:(hasAnyDist&&totalMin>2)?Math.round(totalMi/(totalMin/60)):null
  };
  var nowMs=num(o.nowMs)||Date.now();
  var sampleAgeText=lastSampleTs!==null?fmtSampleAge(lastSampleTs,nowMs):'';
  var tripsStale=lastSampleTs!==null&&(nowMs-lastSampleTs*1000)>=24*3600*1000;
  var missing=[];
  if(num(ft.rangeKm)===null)missing.push('range');
  if(num(ft.odoKm)===null)missing.push('odometer');
  /* Tank raw unit unverified: never shown, never listed as missing. */
  if(!trips.length)missing.push('trip history');
  return {
    rangeKm:num(ft.rangeKm),odoKm:num(ft.odoKm),fuelLevelRaw:num(ft.fuelLevelRaw),
    tripDistKm:num(ft.tripDistKm),tripMinutes:num(ft.tripMinutes),
    avgSpeedKmh:num(ft.avgSpeedKmh),mpg:cons.mpg,rangePerMileEst:cons.rangePerMileEst,
    trips:trips.slice(0,8),tripTotals:tripTotals,missing:missing,
    lastSampleTs:lastSampleTs,lastSampleRangeKm:lastSampleRangeKm,lastSampleOdoKm:lastSampleOdoKm,
    sampleAgeText:sampleAgeText,tripsStale:tripsStale,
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
function renderFallback(cv,rect,data,helpers,err){
  var o=data||{},snap=o.snap||{},ft=(snap.decoded&&snap.decoded.fuelTrip)||{};
  var txt=helpers.txt,rr=helpers.rr;
  var x=rect.left+28,w=rect.right-rect.left-56,y=rect.panelY;
  txt('D A S H B O A R D',x+2,y+26,13,'#6eb8ff',true,'left');
  txt('Car Dashboard',x+2,y+62,32,'#ffffff',true,'left');
  var cols=['#22a2e8','#1f44b8','#d41f3a'];
  for(var i=0;i<3;i++)rr(x+2+i*50,y+72,44,4,2,cols[i]);
  var cy=y+100,ch=Math.max(200,rect.panelH-128);
  rr(x,cy,w,ch,18,helpers.cardBg||'#191d26');
  if(cv&&typeof cv.strokeRoundRect==='function')cv.strokeRoundRect(x,cy,w,ch,18,1,'#ff453a88');
  txt('DASHBOARD FALLBACK',x+24,cy+34,13,'#ff6961',true,'left');
  txt('Could not render full dashboard view.',x+24,cy+72,24,'#ffffff',true,'left');
  var errMsg=err&&err.message?String(err.message):String(err||'unexpected render error');
  txt('Error: '+errMsg.slice(0,96),x+24,cy+104,15,'#ffb340',false,'left');
  var rangeMi=num(ft.rangeKm)===null?null:Math.round(mi(num(ft.rangeKm)));
  txt('Local range: '+(rangeMi===null?'\u2014':rangeMi+' mi'),x+24,cy+148,18,'#e6ecf8',true,'left');
  txt('Local odometer: '+fmtMi(num(ft.odoKm)),x+24,cy+180,18,'#e6ecf8',true,'left');
  txt('Navigation remains available on the left rail.',x+24,cy+ch-24,14,'#8e96a6',false,'left');
  return {maxScrollY:0,scrollY:0,fallback:true,error:errMsg};
}
function render(cv,rect,data,helpers){
  try{
    return renderInner(cv,rect,data,helpers);
  }catch(err){
    return renderFallback(cv,rect,data,helpers,err);
  }
}
function renderInner(cv,rect,data,helpers){
  var b=build(data),txt=helpers.txt,rr=helpers.rr;
  var x=rect.left+24,w=rect.right-rect.left-48,y=rect.panelY;
  txt('D A S H B O A R D',x+2,y+24,13,'#6eb8ff',true,'left');
  txt('Car Dashboard',x+2,y+58,32,'#ffffff',true,'left');
  var cols=['#22a2e8','#1f44b8','#d41f3a'];
  for(var i=0;i<3;i++)rr(x+2+i*50,y+68,44,4,2,cols[i]);
  txt('fuel \u00b7 trips \u00b7 computer \u00b7 2s live',x+w,y+50,14,'#aeb6c4',false,'right');
  var top=y+84,H=Math.max(280,rect.panelH-110);
  function card(cx,cy,cw,ch,title,meta){
    rr(cx,cy,cw,ch,16,helpers.cardBg);
    if(typeof cv.strokeRoundRect==='function')cv.strokeRoundRect(cx,cy,cw,ch,16,1,helpers.cardEdge);
    txt(title,cx+20,cy+26,13,'#6eb8ff',true,'left');
    if(meta)txt(meta,cx+cw-20,cy+26,13,b.tripsStale&&title==='RECENT TRIPS'?'#ffb340':'#8e96a6',false,'right');
  }
  function row(cx,cy,cw,label,val,color){
    txt(label,cx+20,cy,14,'#9aa5b5',false,'left');
    txt(val,cx+cw-20,cy,15,color||'#e6ecf8',true,'right');
  }
  function f(c){return c===null?'\u2014':Math.round(c*9/5+32)+'\u00b0F';}
  var tall=H>=410;
  /* Left: Fuel / Range hero (tank-hidden row removed). */
  var heroW=Math.floor(w*0.36);
  card(x,top,heroW,H,'FUEL / RANGE');
  var rangeMi=b.rangeKm===null?null:Math.round(mi(b.rangeKm));
  txt(rangeMi===null?'\u2014':String(rangeMi),x+22,top+(tall?108:96),tall?68:62,'#ffffff',true,'left');
  txt('mi range',x+22+(rangeMi===null?52:String(rangeMi).length*(tall?41:37)+12),top+(tall?108:96),tall?18:17,'#aeb6c4',false,'left');
  var barY=top+(tall?128:114),barW=heroW-44;
  rr(x+22,barY,barW,tall?14:12,tall?7:6,'#232a38');
  if(rangeMi!==null&&rangeMi>0)rr(x+22,barY,Math.max(12,Math.min(barW,Math.round(barW*rangeMi/400))),tall?14:12,tall?7:6,'#4da3ff');
  txt('400 mi scale',x+22,barY+(tall?34:30),13,'#8e96a6',false,'left');
  var heroRows=[
    ['Odometer',fmtMi(b.odoKm)],
    ['Avg consumption',b.mpg===null?'Not yet':b.mpg.toFixed(1)+' mpg'],
    ['Range use est.',b.rangePerMileEst===null?'Building\u2026':b.rangePerMileEst.toFixed(2)+' mi/mi'],
    ['Fault scan',b.faultCount===null?'Scan not fresh':(b.faultCount===0?'0 DTCs':b.faultCount+' DTCs')],
    ['12V battery',(b.soc===null?'\u2014':Math.round(b.soc)+'%')+(b.v12!==null?' \u00b7 '+b.v12.toFixed(1)+'V':'')]
  ];
  var rowsTop=top+(tall?200:176),rowStep=Math.max(28,Math.min(tall?50:42,Math.floor((H-(tall?200:176)-16)/heroRows.length)));
  for(var hi=0;hi<heroRows.length;hi++){
    var hry=rowsTop+hi*rowStep;
    if(hry>top+H-14)break;
    row(x,hry,heroW,heroRows[hi][0],heroRows[hi][1]);
  }
  /* Right top: Recent Trips with last sample date/age, honest aggregate summary, and useful empty state. */
  var rx=x+heroW+16,rw=w-heroW-16,tripsH=Math.floor(H*(tall?0.48:0.50));
  var tripMeta=b.sampleAgeText?('last sample '+b.sampleAgeText):'no samples yet';
  card(rx,top,rw,tripsH,'RECENT TRIPS',tripMeta);
  if(!b.trips.length){
    txt('No trip segments yet',rx+20,top+(tall?64:56),19,'#e6ecf8',true,'left');
    txt('Trips build automatically from park/wake snapshots (no continuous polling).',rx+20,top+(tall?94:82),15,'#9aa5b5',false,'left');
    var knownLine='Last known: range '+(rangeMi===null?'\u2014':rangeMi+' mi')+' \u00b7 odo '+fmtMi(b.odoKm)+(b.sampleAgeText?' \u00b7 '+b.sampleAgeText:'');
    txt(knownLine,rx+20,top+(tall?124:108),15,'#c9d1d9',false,'left');
    var extra=[b.lastTripText,b.yesterdayText].filter(Boolean).join(' \u00b7 ');
    if(extra&&top+136<top+tripsH-10)txt(extra,rx+20,top+(tall?154:134),14,'#aeb6c4',false,'left');
  }else{
    var sumStripH=tall?80:50;
    var tripStartY=top+(tall?58:50);
    var tripListBot=top+tripsH-sumStripH-4;
    var availTripH=Math.max(54,tripListBot-tripStartY+20);
    var visibleCount=Math.max(1,Math.min(b.trips.length,Math.floor(availTripH/(tall?30:26))));
    var tripStep=Math.max(24,Math.min(tall?34:27,Math.floor(availTripH/visibleCount)));
    var ry=tripStartY;
    for(var ti=0;ti<visibleCount&&ry<=tripListBot+4;ti++){
      var t=b.trips[ti];
      txt(fmtTime12(t.startTs)+' \u2192 '+fmtTime12(t.endTs),rx+20,ry,tall?16:15,'#e6ecf8',true,'left');
      var detail=(t.distMi!==null&&t.distMi!==undefined?Number(t.distMi).toFixed(1)+' mi':'\u2014')+' \u00b7 '+fmtDur(t.durationMin)+(t.avgMph?' \u00b7 '+Math.round(t.avgMph)+' mph':'');
      txt(detail,rx+rw-20,ry,tall?16:15,'#aeb6c4',false,'right');
      ry+=tripStep;
    }
    var divY=top+tripsH-sumStripH;
    cv.fillRect(rx+20,divY,rw-40,1,'#ffffff1a');
    var tt=b.tripTotals||{count:b.trips.length,totalMi:null,totalMin:null,avgMph:null};
    var sumParts=[];
    if(tt.totalMi!==null)sumParts.push(tt.totalMi.toFixed(1)+' mi');
    if(tt.totalMin!==null)sumParts.push(fmtDur(tt.totalMin));
    if(tt.avgMph!==null)sumParts.push(tt.avgMph+' mph avg');
    var sumLeft='Summary ('+tt.count+' trip'+(tt.count===1?'':'s')+')';
    row(rx,divY+(tall?22:19),rw,sumLeft,sumParts.join(' \u00b7 ')||'\u2014','#9fd8f5');
    var sampParts=[];
    if(b.lastSampleRangeKm!==null)sampParts.push('range '+Math.round(mi(b.lastSampleRangeKm))+' mi');
    else if(rangeMi!==null)sampParts.push('range '+rangeMi+' mi');
    if(b.lastSampleOdoKm!==null)sampParts.push('odo '+fmtMi(b.lastSampleOdoKm));
    else if(b.odoKm!==null)sampParts.push('odo '+fmtMi(b.odoKm));
    row(rx,divY+(tall?44:39),rw,'Last sample',sampParts.join(' \u00b7 ')||'\u2014','#c9d1d9');
    if(tall){
      txt('Snapshots build from park/wake events (no continuous polling).',rx+20,divY+68,13,'#8e96a6',false,'left');
    }
  }
  /* Right bottom: Trip Computer + Head Unit split into two clean columns (no slash packing). */
  var sy=top+tripsH+14,sh=H-tripsH-14;
  card(rx,sy,rw,sh,'TRIP COMPUTER + HEAD UNIT');
  var halfW=Math.floor((rw-20)/2);
  var leftColRows=[
    ['Trip distance',fmtMi(b.tripDistKm)],
    ['Trip time',fmtDur(b.tripMinutes)],
    ['Avg speed',b.avgSpeedKmh===null?'\u2014':Math.round(b.avgSpeedKmh*0.621)+' mph'],
    ['Outside',f(b.ambientC)],
    ['Gear / speed',(b.gear||'\u2014')+(b.speedKmh?' \u00b7 '+Math.round(b.speedKmh*0.621)+' mph':'')]
  ];
  var rightColRows=[
    ['Coolant',f(b.coolantC)],
    ['Engine oil',f(b.oilC)],
    ['CPU load',b.load1===null?'\u2014':b.load1.toFixed(2)],
    ['Memory',b.ramPct===null?'\u2014':Math.round(b.ramPct)+'%'],
    ['Wi-Fi',(b.wifi||'\u2014')+(b.wifiDbm!==null?' \u00b7 '+Math.round(b.wifiDbm)+' dBm':'')]
  ];
  var sTop=sy+(tall?56:47),sBottomPad=tall?34:26;
  var sStep=tall
    ? Math.max(24,Math.min(34,Math.floor((sh-56-sBottomPad)/leftColRows.length)))
    : Math.max(20,Math.floor((sh-47-sBottomPad)/leftColRows.length));
  var sLblSz=tall?14:13,sValSz=tall?15:14;
  for(var si=0;si<leftColRows.length;si++){
    var sry=sTop+si*sStep;
    if(sry>sy+sh-sBottomPad+4)break;
    txt(leftColRows[si][0],rx+20,sry,sLblSz,'#9aa5b5',false,'left');
    txt(leftColRows[si][1],rx+halfW-20,sry,sValSz,'#e6ecf8',true,'right');
    txt(rightColRows[si][0],rx+halfW+40,sry,sLblSz,'#9aa5b5',false,'left');
    txt(rightColRows[si][1],rx+rw-20,sry,sValSz,'#e6ecf8',true,'right');
  }
  var tpmsY=sy+sh-(tall?16:11);
  var tpmsStr='FL '+(b.tpms[0]===null?'\u2014':b.tpms[0].toFixed(0))+' \u00b7 FR '+(b.tpms[1]===null?'\u2014':b.tpms[1].toFixed(0))+' \u00b7 RL '+(b.tpms[2]===null?'\u2014':b.tpms[2].toFixed(0))+' \u00b7 RR '+(b.tpms[3]===null?'\u2014':b.tpms[3].toFixed(0))+' psi';
  txt('TPMS',rx+20,tpmsY,13,'#9aa5b5',false,'left');
  txt(tpmsStr,rx+rw-20,tpmsY,14,'#e6ecf8',true,'right');
  if(b.missing.length)txt('Not yet: '+b.missing.join(', '),x+w,rect.panelY+rect.panelH-10,13,'#8e96a6',false,'right');
  return {maxScrollY:0,scrollY:0,built:b};
}
module.exports={build:build,render:render,renderFallback:renderFallback,deriveTrips:deriveTrips,consumption:consumption,fmtTime12:fmtTime12,fmtDur:fmtDur,fmtSampleAge:fmtSampleAge};
