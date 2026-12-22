document.addEventListener('DOMContentLoaded', () => {
  const routeGrid = document.querySelector('#tdx-route-grid');
  const refreshRoutesButton = document.querySelector('#tdx-refresh');
  const routeUpdatedAt = document.querySelector('#tdx-updated-at');
  const planner = document.querySelector('#traffic-planner');
  if (planner) {
    const farmButtons = [...planner.querySelectorAll('[data-farm-id]')];
    const directionButtons = [...planner.querySelectorAll('[data-trip-direction]')];
    const answer = planner.querySelector('#planner-answer-body');
    const pickerTitle = planner.querySelector('#farm-picker-title');
    const plannerHelp = planner.querySelector('#planner-direction-help');
    const status = planner.querySelector('#planner-data-status');
    const related = planner.querySelector('#planner-related-routes');
    const allRouteStations = planner.querySelector('#all-route-stations');
    const updated = planner.querySelector('#planner-updated-at');
    const refreshButton = planner.querySelector('#planner-refresh');
    const originGroup = planner.querySelector('#planner-origin-group');
    const destinationGroup = planner.querySelector('#planner-destination-group');
    const originButtons = [...planner.querySelectorAll('[data-origin-choice]')];
    const destinationButtons = [...planner.querySelectorAll('[data-return-destination]')];
    const locationButton = planner.querySelector('#planner-use-location');
    const returnLocationButton = planner.querySelector('#planner-return-use-location');
    const locationStatus = planner.querySelector('#planner-location-status');
    const returnLocationStatus = planner.querySelector('#planner-return-location-status');
    const otherDestinationInput = planner.querySelector('#planner-other-destination');
    const otherDestinationWrap = planner.querySelector('#planner-other-destination-wrap');
    let plannerData = null;
    let selectedFarm = farmButtons[0]?.dataset.farmId;
    let selectedDirection = 'outbound';
    let selectedOrigin = 'miaoli';
    let selectedReturnDestination = 'miaoli';
    let currentPosition = null;
    let currentAccuracy = null;
    let returnLocationPosition = null;
    const routeLabels = {
      '5656': ['往大湖（苗栗 → 大湖）', '往苗栗（大湖 → 苗栗）'],
      '5656A': ['往大湖（苗栗 → 大湖）', '往苗栗（大湖 → 苗栗）'],
      '5655': ['往卓蘭（大湖 → 卓蘭）', '往大湖（卓蘭 → 大湖）'],
      '5663': ['往卓蘭（大湖 → 卓蘭）', '往大湖（卓蘭 → 大湖）'],
      '5661': ['往中興（大湖 → 中興）', '往大湖（中興 → 大湖）'],
      '101B': ['往雪霸管理處／汶水', '往高鐵苗栗站']
    };
    const routeDirectionMap = {
      '5656': {outbound:0, return:1}, '5656A': {outbound:0, return:1},
      '5655': {outbound:1, return:0}, '5663': {outbound:1, return:0},
      '5661': {outbound:1, return:0}, '101B': {outbound:0, return:1}
    };
    const safe = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
    const stopMapUrl = stop => stop.position
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${stop.position.lat},${stop.position.lon}`)}`
      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${stop.name} 苗栗`)}`;
    const routeTypeLabel = (route, stops = []) => route.type === 'live'
      ? (stops.some(stop => stop.source !== 'route_catalog' && stop.eta && !String(stop.eta).startsWith('目前無即時')) ? '● 即時到站' : '即時預估暫缺')
      : '時刻表';
    const routeStopList = route => route.directions?.[routeDirectionMap[route.code]?.[selectedDirection] ?? 0] || [];
    const farmCoordinateNote = farm => farm?.coordinate_confidence === '低'
      ? `園區座標信心低：${farm.coordinate_note || 'CSV 標示為近似位置'}；距離仍以直線距離呈現。`
      : '';
    const mapsSearch = position => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${position.lat},${position.lon}`)}`;
    const walkingMap = (origin, destination) => `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(`${origin.lat},${origin.lon}`)}&destination=${encodeURIComponent(`${destination.lat},${destination.lon}`)}&travelmode=walking`;
    const mapPlace = value => typeof value === 'string' ? value : `${value.lat},${value.lon}`;
    const transitMap = (origin, destination) => `https://www.google.com/maps/dir/?api=1${origin ? `&origin=${encodeURIComponent(mapPlace(origin))}` : ''}&destination=${encodeURIComponent(mapPlace(destination))}&travelmode=transit`;
    function distanceMeters(a, b) {
      const radians = value => value * Math.PI / 180;
      const dLat = radians(b.lat-a.lat), dLon = radians(b.lon-a.lon);
      const x = Math.sin(dLat/2)**2 + Math.cos(radians(a.lat))*Math.cos(radians(b.lat))*Math.sin(dLon/2)**2;
      return Math.round(6371000 * 2 * Math.atan2(Math.sqrt(x),Math.sqrt(1-x)));
    }
    function stationPosition(choice) {
      const candidates = [];
      for (const route of plannerData?.routes || []) for (const directions of Object.values(route.directions || {})) for (const stop of directions) {
        if (!stop.position) continue;
        const name = String(stop.name || '');
        if (choice === 'hsr' && route.code === '101B' && /高鐵苗栗/.test(name)) candidates.push({stop,score:/站/.test(name)?0:1});
        if (choice === 'miaoli' && ['5656','5656A'].includes(route.code) && /苗栗/.test(name) && !/高鐵/.test(name)) candidates.push({stop,score:/車站/.test(name)?0:1});
      }
      candidates.sort((a,b)=>a.score-b.score);
      return candidates[0]?.stop.position || null;
    }
    function routeStop(routeCode, directionIndex, predicate) {
      const route = plannerData?.routes?.find(item => item.code === routeCode);
      return (route?.directions?.[directionIndex] || []).find(predicate) || null;
    }
    function departureAtStop(route, directionIndex, stop) {
      if (!route || !stop) return '班次資料暫缺，請查看官方時刻表。';
      if (stop.eta && !String(stop.eta).startsWith('目前無即時') && !String(stop.eta).startsWith('今日末班')) return `即時到站：${stop.eta}（${stop.name}站）`;
      const base = route.schedule?.[directionIndex];
      if (stop.stop_uid && base) {
        const atStop = {};
        for (const dayType of ['weekday','holiday']) atStop[dayType] = (base[dayType] || []).map(trip => {
          const tripStop = (trip.stops || []).find(item => item.stop_uid === stop.stop_uid);
          const time = tripStop?.departure_time || tripStop?.arrival_time;
          return time ? {...trip,time,station:stop.name} : null;
        }).filter(Boolean);
        const prediction = getDeparture({...route,schedule:{[directionIndex]:atStop}},directionIndex,new Date(),stop);
        if (prediction.ended && prediction.next) return `今日末班已過，${prediction.tomorrow?'明日':`下一行駛日 ${prediction.nextDayLabel}`}首班 ${prediction.next.slice(0,5)} 自${stop.name}站發車。`;
        if (prediction.next) return `下一班 ${prediction.wait} 分鐘後（${prediction.next.slice(0,5)}）自${stop.name}站發車（TDX 班表）。`;
      }
      const prediction = getDeparture(route,directionIndex,new Date(),stop);
      if (prediction.next) return `下一班 ${prediction.wait} 分鐘後（${prediction.next.slice(0,5)}）自${prediction.origin}發車；此站表定到站時間未提供。`;
      return '目前無即時預估或可用班次，請查看官方時刻表。';
    }
    function locationRecommendation(mode = selectedDirection, position = currentPosition) {
      if (!position || !plannerData) return null;
      const candidates = [];
      for (const route of plannerData.routes || []) {
        const directionIndex = routeDirectionMap[route.code]?.[mode] ?? 0;
        for (const stop of route.directions?.[directionIndex] || []) {
          if (stop.position && stop.source !== 'route_catalog') candidates.push({route,directionIndex,stop,distance:distanceMeters(position,stop.position)});
        }
      }
      candidates.sort((a,b)=>a.distance-b.distance);
      return candidates[0] || null;
    }
    function taipeiClock(date = new Date()) {
      const parts = new Intl.DateTimeFormat('en-GB', {timeZone:'Asia/Taipei', year:'numeric',month:'2-digit',day:'2-digit',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date);
      return Object.fromEntries(parts.filter(item => item.type !== 'literal').map(item => [item.type, item.value]));
    }
    function getDeparture(route, directionIndex, now = new Date(), recommendedStop = null) {
      const fromApi = route.schedule?.[directionIndex];
      const fromStatic = plannerData.static_schedules?.[route.code]?.directions?.[String(directionIndex)];
      const today = taipeiClock(now);
      const minutesNow = Number(today.hour) * 60 + Number(today.minute);
      const dayType = ['Sat','Sun'].includes(today.weekday) ? 'holiday' : 'weekday';
      const staticDepartures = fromStatic?.[dayType] || [];
      const departures = (fromApi?.[dayType]?.length ? fromApi[dayType] : staticDepartures.map(value => typeof value === 'string' ? {time:value, station:fromStatic?.departure_stop} : value))
        .filter(item => /^\d{2}:\d{2}/.test(item.time || '')).sort((a,b) => a.time.localeCompare(b.time));
      const minuteOf = value => Number(value.slice(0,2)) * 60 + Number(value.slice(3,5));
      const todayNext = departures.find(item => minuteOf(item.time) >= minutesNow);
      let next = todayNext;
      let tomorrow = false;
      let dayOffset = 0;
      let nextDayLabel = '今天';
      if (!next) for (let offset = 1; offset <= 7 && !next; offset++) {
        const date = new Date(now.getTime() + offset*24*60*60*1000);
        const futureDay = taipeiClock(date);
        const futureType = ['Sat','Sun'].includes(futureDay.weekday) ? 'holiday' : 'weekday';
        const futureTrips = fromApi?.[futureType]?.length ? fromApi[futureType] : (fromStatic?.[futureType] || []).map(value => typeof value === 'string' ? {time:value, station:fromStatic?.departure_stop} : value);
        next = futureTrips.filter(item => /^\d{2}:\d{2}/.test(item.time || '')).sort((a,b) => a.time.localeCompare(b.time))[0];
        if (next) { dayOffset = offset; tomorrow = offset === 1; nextDayLabel = `${Number(futureDay.month)}/${Number(futureDay.day)}`; }
      }
      const origin = next?.station || departures[0]?.station || fromStatic?.departure_stop || '發車站待確認';
      let arrival = null;
      if (next && recommendedStop) {
        const stop = (next.stops || []).find(item => (recommendedStop.stop_uid && item.stop_uid === recommendedStop.stop_uid) || (item.station && item.station === recommendedStop.name));
        if (stop?.arrival_time && /^\d{2}:\d{2}/.test(stop.arrival_time)) {
          let travelMinutes = minuteOf(stop.arrival_time) - minuteOf(next.time);
          if (travelMinutes < 0) travelMinutes += 1440;
          arrival = {time: stop.arrival_time.slice(0,5), minutes: travelMinutes};
        }
      }
      return {origin, first:departures[0]?.time, last:departures.at(-1)?.time, next:next?.time, nextTrip:next, arrival,
        wait: next ? (dayOffset ? dayOffset*1440 - minutesNow + minuteOf(next.time) : minuteOf(next.time) - minutesNow) : null,
        ended:departures.length > 0 && !todayNext, missing:!departures.length, tomorrow, nextDayLabel,
        dayType, service:fromStatic?.service_days || (fromApi?.[dayType]?.length ? '依 TDX 班表行駛日' : '官方班表尚待核實')};
    }

    function matchTripStop(route,directionIndex,tripStop,targetStop) {
      if (!tripStop || !targetStop) return false;
      if (targetStop.stop_uid && tripStop.stop_uid === targetStop.stop_uid) return true;
      const nameA=String(tripStop.station||'').replace(/站$/,'').trim(), nameB=String(targetStop.name||'').replace(/站$/,'').trim();
      if (nameA && nameA===nameB) return true;
      const routeStopByTripUid=(route.directions?.[directionIndex]||[]).find(stop=>tripStop.stop_uid&&stop.stop_uid===tripStop.stop_uid);
      return Boolean(routeStopByTripUid?.position&&targetStop.position&&distanceMeters(routeStopByTripUid.position,targetStop.position)<=150);
    }

    function scheduledLeg(route,directionIndex,fromStop,toStop,now=new Date()) {
      return scheduledLegOptions(route,directionIndex,fromStop,toStop,now)[0] || null;
    }

    function scheduledLegOptions(route,directionIndex,fromStop,toStop,now=new Date()) {
      if (!route||!fromStop||!toStop) return [];
      const schedule=route.schedule?.[directionIndex];
      if (!schedule) return [];
      const clock=taipeiClock(now),currentMinute=Number(clock.hour)*60+Number(clock.minute);
      const absolute=value=>Number(value.slice(0,2))*60+Number(value.slice(3,5));
      const options=[];
      for(let offset=0;offset<=7;offset++) {
        const future=taipeiClock(new Date(now.getTime()+offset*86400000));
        const dayType=['Sat','Sun'].includes(future.weekday)?'holiday':'weekday';
        for(const trip of schedule[dayType]||[]) {
          const stops=(trip.stops||[]).slice().sort((a,b)=>a.sequence-b.sequence);
          const fromIndex=stops.findIndex(item=>matchTripStop(route,directionIndex,item,fromStop));
          const toIndex=stops.findIndex((item,index)=>index>fromIndex&&matchTripStop(route,directionIndex,item,toStop));
          if(fromIndex<0||toIndex<0) continue;
          const board=stops[fromIndex],alight=stops[toIndex];
          const departureTime=board.departure_time||board.arrival_time;
          const arrivalTime=alight.arrival_time||alight.departure_time;
          if(!departureTime||!arrivalTime||!/^[0-2]\d:[0-5]\d/.test(departureTime)||!/^[0-2]\d:[0-5]\d/.test(arrivalTime)) continue;
          const departureAbs=offset*1440+absolute(departureTime), nowAbs=currentMinute;
          if(departureAbs<nowAbs) continue;
          let arrivalAbs=offset*1440+absolute(arrivalTime);
          if(arrivalAbs<departureAbs) arrivalAbs+=1440;
          options.push({route:route.code,direction:directionIndex,departure:departureTime.slice(0,5),departureAbs,
            arrival:arrivalTime.slice(0,5),arrivalAbs,minutes:arrivalAbs-nowAbs,rideMinutes:arrivalAbs-departureAbs,
            origin:fromStop.name,arrivalStop:toStop.name,trip});
        }
      }
      return options.sort((a,b)=>a.arrivalAbs-b.arrivalAbs);
    }

    function pastScheduledLegExists(route,directionIndex,fromStop,toStop,now=new Date()) {
      if(!route||!fromStop||!toStop) return false;
      const clock=taipeiClock(now),nowMinute=Number(clock.hour)*60+Number(clock.minute);
      const dayType=['Sat','Sun'].includes(clock.weekday)?'holiday':'weekday';
      return (route.schedule?.[directionIndex]?.[dayType]||[]).some(trip=>{
        const stops=(trip.stops||[]).slice().sort((a,b)=>a.sequence-b.sequence);
        const fromIndex=stops.findIndex(item=>matchTripStop(route,directionIndex,item,fromStop));
        const toIndex=stops.findIndex((item,index)=>index>fromIndex&&matchTripStop(route,directionIndex,item,toStop));
        if(fromIndex<0||toIndex<0) return false;
        const time=stops[fromIndex].departure_time||stops[fromIndex].arrival_time;
        return Boolean(time&&Number(time.slice(0,2))*60+Number(time.slice(3,5))<nowMinute);
      });
    }

    function transferComparison(direct,alternative,now=new Date()) {
      if (!alternative) return null;
      if (alternative.first&&alternative.second) {
        if (direct&&Number.isFinite(direct.minutes)&&alternative.minutes>=direct.minutes) return null;
        const saved=direct&&Number.isFinite(direct.minutes)?direct.minutes-alternative.minutes:null;
        return {kind:'timed',direct,alternative,saved,now};
      }
      return alternative.routeLevel ? {kind:'route',alternative,now} : null;
    }

    function renderTransferReminder(result) {
      if (!result) return '';
      const alt=result.alternative;
      if (result.kind==='timed') return `<aside class="planner-transfer-reminder"><strong>轉乘提醒</strong><p>${result.direct?.ended?'直達今日末班已過；':result.direct?`直達下一班 ${safe(result.direct.departure)} 發車；`:''}改搭 ${safe(alt.first.route)} ${safe(alt.first.departure)}，在<strong>${safe(alt.hub)}</strong>轉乘 ${safe(alt.second.route)} ${safe(alt.second.departure)}，預計 ${safe(alt.second.arrival)} 抵達${Number.isFinite(result.saved)?`（${safe(result.saved)} 分鐘較早）`:''}。</p><small>轉乘預留至少 15 分鐘；時間依 TDX 班表計算，非即時定位。</small></aside>`;
      return `<aside class="planner-transfer-reminder"><strong>轉乘提醒</strong><p>${safe(alt.routeLevel)}</p><small>目前班表資料不足，未比較或推估發車、抵達時間；請核對轉乘銜接。</small></aside>`;
    }

    function closestStop(route,directionIndex,position) {
      if(!position) return null;
      return (route?.directions?.[directionIndex]||[]).filter(stop=>stop.position&&stop.source!=='route_catalog')
        .map(stop=>({stop,distance:distanceMeters(position,stop.position)})).sort((a,b)=>a.distance-b.distance)[0]?.stop||null;
    }

    function buildTransferAdvice(recommendation,sourcePosition,targetPosition,now=new Date()) {
      if(!recommendation||!sourcePosition||!targetPosition) return null;
      const direct=[];
      for(const route of plannerData.routes||[]) {
        const directionIndex=routeDirectionMap[route.code]?.[selectedDirection]??0;
        const from=closestStop(route,directionIndex,sourcePosition),to=closestStop(route,directionIndex,targetPosition);
        if(!from||!to||distanceMeters(from.position,sourcePosition)>250||distanceMeters(to.position,targetPosition)>250) continue;
        direct.push(...scheduledLegOptions(route,directionIndex,from,to,now));
      }
      const bestDirect=direct.sort((a,b)=>a.minutes-b.minutes)[0]||null;
      let pairs=[];
      if(selectedDirection==='outbound'&&selectedOrigin==='hsr') pairs=[['101B',0,'5656',0,/汶水|雪霸/]];
      if(selectedDirection==='outbound'&&selectedOrigin==='location') {
        const candidate=locationRecommendation('outbound',currentPosition);
        if(candidate&&['5655','5663','5661'].includes(candidate.route.code)) pairs=[[candidate.route.code,candidate.directionIndex,'5656',0,/大湖/]];
      }
      if(selectedDirection==='return'&&selectedReturnDestination==='hsr') pairs=[['5656',1,'101B',1,/汶水|雪霸/],['5656A',1,'101B',1,/汶水|雪霸/]];
      if(selectedDirection==='return'&&selectedReturnDestination==='miaoli') pairs=[['5655',1,'5656',1,/大湖/],['5663',1,'5656',1,/大湖/],['5661',1,'5656',1,/大湖/]];
      let bestTransfer=null,routeFallback=null;
      for(const [firstCode,firstDir,secondCode,secondDir,hubPattern] of pairs) {
        const firstRoute=plannerData.routes.find(route=>route.code===firstCode),secondRoute=plannerData.routes.find(route=>route.code===secondCode);
        const from=closestStop(firstRoute,firstDir,sourcePosition),to=closestStop(secondRoute,secondDir,targetPosition);
        if(!from||!to||distanceMeters(from.position,sourcePosition)>250||distanceMeters(to.position,targetPosition)>250) continue;
        const firstHubs=(firstRoute?.directions?.[firstDir]||[]).filter(stop=>hubPattern.test(stop.name||''));
        const secondHubs=(secondRoute?.directions?.[secondDir]||[]).filter(stop=>hubPattern.test(stop.name||''));
        for(const hubA of firstHubs) for(const hubB of secondHubs) {
          if(!hubA.position||!hubB.position||distanceMeters(hubA.position,hubB.position)>250) continue;
          const firstLegs=scheduledLegOptions(firstRoute,firstDir,from,hubA,now);
          for(const first of firstLegs) {
            const transferNow=new Date(now.getTime()+(first.minutes+15)*60_000);
            const secondLegs=scheduledLegOptions(secondRoute,secondDir,hubB,to,transferNow);
            const second=secondLegs[0];
            if(!second) continue;
            const alternative={first,second,hub:hubA.name,minutes:first.minutes+15+second.minutes};
            if(!bestTransfer||alternative.minutes<bestTransfer.minutes) bestTransfer=alternative;
          }
        }
        if(!routeFallback) {
          const hasFrom=Boolean(from),hasHub=firstHubs.length>0&&secondHubs.length>0,hasTo=Boolean(to);
          if(hasFrom&&hasHub&&hasTo) routeFallback={routeLevel:`可考慮搭 ${firstCode}，在${firstHubs[0].name}轉乘 ${secondCode}；目前資料不足以比較抵達時間。`};
        }
      }
      if(!bestTransfer&&routeFallback) bestTransfer=routeFallback;
      if(!bestDirect&&bestTransfer&&!bestTransfer.routeLevel) {
        const ended=(plannerData.routes||[]).some(route=>{
          const directionIndex=routeDirectionMap[route.code]?.[selectedDirection]??0;
          const from=closestStop(route,directionIndex,sourcePosition),to=closestStop(route,directionIndex,targetPosition);
          return from&&to&&distanceMeters(from.position,sourcePosition)<=250&&distanceMeters(to.position,targetPosition)<=250&&pastScheduledLegExists(route,directionIndex,from,to,now);
        });
        if(ended) bestDirect={ended:true};
      }
      return transferComparison(bestDirect,bestTransfer,now);
    }

    function renderPlanner() {
      if (!plannerData) return;
      const farm = farmButtons.find(button => button.dataset.farmId === selectedFarm);
      const farmName = farm?.dataset.farmName || '所選草莓園';
      const recommendation = plannerData.recommendations?.[selectedFarm]?.[selectedDirection];
      const farmData = plannerData.farms?.find(item => item.id === selectedFarm);
      const directionText = selectedDirection === 'outbound' ? '下車' : '上車';
      if (pickerTitle) pickerTitle.textContent = selectedDirection === 'outbound' ? '你要去哪一座草莓園？' : '你要從哪一座草莓園回程？';
      if (plannerHelp) plannerHelp.textContent = selectedDirection === 'outbound' ? '選園區後查看去程下車站與可搭路線。' : '選園區後查看回程上車站與可搭路線。';
      if (originGroup) originGroup.hidden = selectedDirection !== 'outbound';
      if (destinationGroup) destinationGroup.hidden = selectedDirection !== 'return';
      const statusText = plannerData.has_tdx ? '已取得路線資料' : 'TDX 目前無法連線';
      status.textContent = statusText;
      const routeRows = (plannerData.routes || []).map(route => {
        const stops = routeStopList(route);
        return {route, stops};
      });
      const relatedCodes = new Set(recommendation?.routes || []);
      const relatedRows = routeRows.filter(({route}) => relatedCodes.has(route.code));
      const farmPosition = farmData?.position;
      const confidenceNote = farmCoordinateNote(farmData);
      const localCandidate = selectedOrigin === 'location' ? locationRecommendation('outbound',currentPosition) : null;
      const returnLocalCandidate = returnLocationPosition ? locationRecommendation('return',returnLocationPosition) : null;
      const returnTarget = selectedReturnDestination === 'other'
        ? (otherDestinationInput?.value.trim() || null)
        : (selectedReturnDestination ? stationPosition(selectedReturnDestination) : null);
      const selectedStartPosition = selectedDirection === 'outbound'
        ? (selectedOrigin === 'location' ? currentPosition : stationPosition(selectedOrigin))
        : returnTarget;
      const transitDestination = selectedDirection === 'outbound' ? farmPosition : returnTarget;
      const transitHref = selectedStartPosition && transitDestination
        ? (selectedDirection === 'outbound' ? transitMap(selectedStartPosition,transitDestination) : transitMap(farmPosition,transitDestination)) : null;
      const itineraryStart = selectedDirection==='outbound'
        ? (localCandidate?.stop.position || selectedStartPosition)
        : (returnLocalCandidate?.stop.position || recommendation?.position);
      const itineraryEnd = selectedDirection==='outbound' ? farmPosition : (returnTarget&&typeof returnTarget==='object'?returnTarget:null);
      const transferMarkup = renderTransferReminder(buildTransferAdvice(recommendation,itineraryStart,itineraryEnd));
      let stepsMarkup = '';
      if (recommendation && selectedDirection === 'outbound') {
        if (selectedOrigin === 'location' && localCandidate) {
          const {route,directionIndex,stop,distance} = localCandidate;
          stepsMarkup = `<div class="planner-steps"><h4>從你的位置出發</h4><ol><li>最近的候選上車站是<strong>${safe(stop.name)}</strong>，直線距離約 ${distance} 公尺；座標只在瀏覽器端比對。${currentAccuracy > 500 ? '位置精度較低，結果僅供參考。' : ''}</li><li>搭乘 ${safe(route.code)}（${safe(routeLabels[route.code]?.[directionIndex] || '往大湖方向')}）。${safe(departureAtStop(route,directionIndex,stop))}</li>${route.code==='101B'?'<li>在汶水／雪霸管理處下車，轉乘 5656 往大湖；101B 不直達草莓園。</li>':''}<li>在<strong>${safe(recommendation.name)}</strong>下車，往園區的距離資料為${safe(recommendation.distance_label)}；此為直線距離，不代表步行距離。</li></ol></div>`;
        } else if (selectedOrigin === 'hsr') {
          const bus101 = plannerData.routes.find(route=>route.code==='101B');
          const startStop = routeStop('101B',0,name=>/高鐵苗栗/.test(name.name));
          const transferStop = routeStop('5656',0,name=>/汶水|雪霸/.test(name.name));
          const transferRoute = plannerData.routes.find(route=>route.code==='5656');
          stepsMarkup = `<div class="planner-steps"><h4>從高鐵苗栗站出發</h4><ol><li>在高鐵苗栗站搭乘 101B 往雪霸管理處／汶水。${safe(departureAtStop(bus101,0,startStop))}</li><li>在汶水下車，轉乘 5656 往大湖。${safe(departureAtStop(transferRoute,0,transferStop))}</li><li>在<strong>${safe(recommendation.name)}</strong>下車，前往園區；目前標示${safe(recommendation.distance_label)}（直線距離，不等同步行距離）。</li></ol></div>`;
        } else {
          const route = plannerData.routes.find(item=>item.code==='5656');
          const routeA = plannerData.routes.find(item=>item.code==='5656A');
          const originStop = routeStop('5656',0,name=>/苗栗/.test(name.name) && !/高鐵/.test(name.name));
          const originStopA = routeStop('5656A',0,name=>/苗栗/.test(name.name) && !/高鐵/.test(name.name));
          stepsMarkup = `<div class="planner-steps"><h4>從苗栗火車站出發</h4><ol><li>在苗栗火車站轉搭 5656 往大湖；若當日有行駛合適班次，也可搭 5656A。5656：${safe(departureAtStop(route,0,originStop))} 5656A：${safe(departureAtStop(routeA,0,originStopA))}</li><li>搭到<strong>${safe(recommendation.name)}</strong>下車，再前往園區，${safe(recommendation.distance_label)}（直線距離，不等同步行距離）。</li></ol></div>`;
        }
      } else if (recommendation && selectedDirection === 'return' && selectedReturnDestination) {
        const throughCode = ['5656','5656A'].find(code=>recommendation.routes.includes(code));
        const branchCode = ['5655','5663','5661'].find(code=>recommendation.routes.includes(code));
        const baseCode = throughCode || branchCode || recommendation.routes[0];
        const baseRoute = plannerData.routes.find(route=>route.code===baseCode);
        const baseDirection = throughCode ? (routeDirectionMap[baseCode]?.return ?? 1) : branchCode ? (routeDirectionMap[baseCode]?.outbound ?? 1) : (routeDirectionMap[baseCode]?.return ?? 1);
        const baseStop = closestStop(baseRoute,baseDirection,recommendation.position) || routeStop(baseCode,baseDirection,stop=>stop.name===recommendation.name);
        const firstLeg = departureAtStop(baseRoute,baseDirection,baseStop);
        const lakeRoute = plannerData.routes.find(route=>route.code==='5656');
        const lakeStop = routeStop('5656',1,stop=>/大湖/.test(stop.name));
        const lakeToHome = departureAtStop(lakeRoute,1,lakeStop);
        const locationStep = returnLocalCandidate ? `<li>依目前位置最近的離開大湖方向站牌是<strong>${safe(returnLocalCandidate.stop.name)}</strong>，直線距離約 ${returnLocalCandidate.distance} 公尺；${safe(returnLocalCandidate.route.code)} 班次：${safe(departureAtStop(returnLocalCandidate.route,returnLocalCandidate.directionIndex,returnLocalCandidate.stop))}${currentAccuracy > 500 ? '位置精度較低，結果僅供參考。' : ''}</li>` : '';
        const firstReturnStep = throughCode
          ? `<li>由草莓園前往<strong>${safe(recommendation.name)}</strong>搭 ${safe(baseCode)} 往苗栗方向。${safe(firstLeg)}${safe(recommendation.distance_label)}（直線距離）。</li>`
          : `<li>由草莓園前往<strong>${safe(recommendation.name)}</strong>搭 ${safe(baseCode)} 往大湖方向。${safe(firstLeg)}${safe(recommendation.distance_label)}（直線距離）。</li><li>到大湖站轉乘 5656 往苗栗；前往高鐵站時，在汶水下車。${safe(lakeToHome)}</li>`;
        if (selectedReturnDestination === 'other') stepsMarkup = `<div class="planner-steps"><h4>先搭公車離開大湖，再接續前往其他目的地</h4><ol>${locationStep}${firstReturnStep}<li>抵達苗栗站後接續鐵路；或到汶水轉乘 101B 前往高鐵苗栗站。接下來使用 Google 地圖大眾運輸導航前往「${safe(otherDestinationInput?.value.trim() || '你輸入的目的地')}」。</li></ol></div>`;
        else if (selectedReturnDestination === 'hsr') {
          const hsrRoute = plannerData.routes.find(route=>route.code==='101B');
          const hsrStop = routeStop('101B',1,stop=>/汶水|雪霸/.test(stop.name));
          stepsMarkup = `<div class="planner-steps"><h4>從草莓園返回高鐵苗栗站</h4><ol>${locationStep}${firstReturnStep}<li>在汶水轉乘 101B 往高鐵苗栗站。${safe(departureAtStop(hsrRoute,1,hsrStop))}</li></ol></div>`;
        } else stepsMarkup = `<div class="planner-steps"><h4>從草莓園返回苗栗火車站</h4><ol>${locationStep}${firstReturnStep}<li>抵達苗栗火車站後轉乘鐵路。</li></ol></div>`;
      }
      const recommendationContent = recommendation ? `<h3>${safe(recommendation.name)}</h3><p>${safe(recommendation.distance_label)}｜經過路線：${recommendation.routes.map(safe).join('、')}</p>
          <div class="planner-answer-routes">${recommendation.routes.map(code => { const row = routeRows.find(item => item.route.code === code); return row ? `<span class="route-chip"><strong>${safe(code)}</strong> ${routeTypeLabel(row.route,row.stops)}</span>` : ''; }).join('')}</div>
          ${recommendation.routes.map(code => { const row=routeRows.find(item=>item.route.code===code); const stopEta=recommendation.etas?.[code]; if (!row) return ''; const directionIndex=routeDirectionMap[code]?.[selectedDirection]??0; const selectedStop={name:recommendation.name,stop_uid:recommendation.stop_uids_by_route?.[code]}; const dep=getDeparture(row.route,directionIndex,new Date(),selectedStop); const hasLive=stopEta && !String(stopEta).startsWith('目前無即時') && !String(stopEta).startsWith('今日末班'); if (hasLive) return `<p class="planner-next is-live-arrival"><strong>${safe(code)} 即時</strong>｜${safe(stopEta)} 到達${safe(recommendation.name)}站<small>即時到站預估；最後更新 ${safe(plannerData.updated_at || '時間未提供')}</small></p>`; if (dep.ended && dep.next) return `<p class="planner-next">今日末班已過，${dep.tomorrow ? '明日' : `下一行駛日 ${safe(dep.nextDayLabel)}`}首班 ${safe(dep.next.slice(0,5))} 發車（自${safe(dep.origin)}）<small>首班時間依 TDX 班表資料；請確認當日行駛日。</small></p>`; if (dep.next) return `<p class="planner-next">${safe(code)} 下一班 ${dep.tomorrow ? '明日 ' : ''}${dep.wait} 分鐘後（${safe(dep.next.slice(0,5))}）自${safe(dep.origin)}發車${dep.arrival ? `，表定 ${safe(dep.arrival.time)} 到達${safe(recommendation.name)}站（自發車約 ${dep.arrival.minutes} 分鐘）` : ''}<small>${dep.arrival ? '表定到站時間依 TDX 班表；非即時定位。' : '班表有起站發車時間，但未提供此站表定到站時間，故不推估到站。'}${dep.first ? ` 首班 ${safe(dep.first.slice(0,5))}／末班 ${safe(dep.last.slice(0,5))}；` : ''}行駛日：${safe(dep.service)}</small></p>`; if (dep.ended) return `<p class="planner-next">今日末班已過${dep.first ? `，明日首班 ${safe(dep.first.slice(0,5))} 發車` : ''}<small>請確認明日行駛日及官方班表。</small></p>`; return `<p class="planner-next is-no-service">${safe(code)} 目前無即時到站預估，時刻表也尚未取得可用班次。<small><a href="${safe(row.route.url)}" target="_blank" rel="noopener noreferrer">查看官方時刻表 ↗</a></small></p>`; }).join('')}
          ${recommendation.alternative ? `<p class="planner-alternative">備選站點：${safe(recommendation.alternative.name)}（直線距離約 ${recommendation.alternative.distance_m} 公尺；主要差異為距離及可搭路線）。</p>` : '<p class="planner-alternative">目前沒有第二個具核實座標的備選站點。</p>'}
          ${stepsMarkup}
          ${transferMarkup}
          <div class="planner-map-actions"><a class="button button-outline" href="${mapsSearch(recommendation.position)}" target="_blank" rel="noopener noreferrer">看站牌位置 ↗</a><a class="button button-outline" href="${walkingMap(selectedDirection==='outbound'?recommendation.position:farmPosition,selectedDirection==='outbound'?farmPosition:recommendation.position)}" target="_blank" rel="noopener noreferrer">${selectedDirection==='outbound'?'站牌 → 草莓園步行導航':'草莓園 → 站牌步行導航'} ↗</a>${transitHref ? `<a class="button button-primary" href="${transitHref}" target="_blank" rel="noopener noreferrer">地圖導航（大眾運輸）↗</a>` : ''}</div>
          <p class="planner-recommendation-reason">${safe(recommendation.reason)} ${safe(confidenceNote)}</p>` : `<h3>暫無可計算的推薦站</h3><p>${farmPosition ? 'TDX 目前未提供帶座標的候選站牌，無法計算距離與步行導航。' : '此園區尚缺座標，無法計算距離與步行導航。'}</p><p class="planner-honesty">目前環境無 TDX 認證時，顯示專案既有重點站名作備援；不會推測站牌座標或距離。</p><a class="button button-outline" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${farmName} 苗栗大湖`)}" target="_blank" rel="noopener noreferrer">搜尋草莓園位置 ↗</a>`;
      answer.innerHTML = `<div class="planner-answer-farm"><span>目前選擇</span><strong>${safe(farmName)}</strong><span>${selectedDirection === 'outbound' ? '去程交通建議' : '回程交通建議'}</span></div>
        <div class="planner-station-answer"><span class="route-number">推薦${directionText}站</span><p class="planner-farm-status">園區狀態：${safe(farmData?.open_status || '開園狀態未提供，請電洽確認。')}</p>${recommendationContent}</div>`;
      related.innerHTML = relatedRows.length ? relatedRows.map(({route, stops}) => {
        const directionIndex = routeDirectionMap[route.code]?.[selectedDirection] ?? 0;
        const visibleStops = stops.slice(0, 8);
        const hasEta = stops.some(stop => stop.source !== 'route_catalog' && stop.eta && !String(stop.eta).startsWith('目前無即時'));
        const usingCatalogStops = stops.length > 0 && stops.every(stop => stop.source === 'route_catalog');
        const recStopKey = recommendation ? `${recommendation.position.lat.toFixed(5)},${recommendation.position.lon.toFixed(5)}` : '';
        return `<article class="planner-route-card"><div class="planner-route-heading"><span class="route-number">${safe(route.code)}</span><span class="planner-mode ${route.type === 'schedule' ? 'is-schedule' : hasEta ? 'is-live' : 'is-schedule'}">${routeTypeLabel(route, stops)}</span></div>
          <h3>${safe(route.name)}</h3><div class="planner-direction-label">${safe(routeLabels[route.code]?.[directionIndex] || '路線方向')}</div>
          ${route.code === '5656A' ? '<p class="planner-route-warning">部分班次繞駛學校並延駛南湖國小，請確認班次與行駛日。</p>' : ''}
          ${route.code === '101B' ? '<p class="planner-route-warning">101B 到雪霸管理處／汶水後，需另轉 5656 前往大湖，並非直達草莓園。</p>' : ''}
          ${usingCatalogStops ? '<p class="planner-route-warning">目前是專案原有重點站名備援，並非 TDX 完整站序；請以官方路線核對沿線各站與順序。</p>' : ''}
          ${route.type === 'schedule' ? (() => { const dep=getDeparture(route,directionIndex); return `<p class="planner-route-warning">${dep.next ? `下一班由 ${safe(dep.origin)} 發車 ${safe(dep.next)}` : dep.ended ? '今日末班已過' : `常態班次尚未核實，請查看 ${safe(dep.origin)} 官方時刻表。`} ${dep.first ? `首班 ${safe(dep.first)}／末班 ${safe(dep.last)}。` : ''}行駛日：${safe(dep.service)}</p>`; })() : ''}
          ${route.type === 'live' && !hasEta ? '<p class="planner-route-warning">目前沒有此方向的即時到站預估；請查詢官方班次，並留意當日行駛狀況。</p>' : ''}
          <details class="planner-stops"><summary>依站序查看站點（${stops.length} 筆）</summary>${stops.length ? `<ol>${visibleStops.map(stop => { const stopKey=stop.position?`${stop.position.lat.toFixed(5)},${stop.position.lon.toFixed(5)}`:''; const selected=recStopKey && stopKey===recStopKey; return `<li class="${selected?'is-recommended':''}"><span>${safe(stop.name)}${selected?` <b>你要在這站${selectedDirection==='outbound'?'下車':'上車'}</b>`:''}<small>${stop.eta==='目前無即時預估'?'目前無即時預估':safe(stop.eta||'')}</small></span><a href="${stopMapUrl(stop)}" target="_blank" rel="noopener noreferrer">${stop.position ? '地圖' : '站名搜尋'}</a></li>`; }).join('')}</ol>${stops.length > visibleStops.length ? `<details><summary>展開其餘 ${stops.length - visibleStops.length} 站</summary><ol>${stops.slice(8).map(stop => `<li><span>${safe(stop.name)}<small>${safe(stop.eta||'目前無即時預估')}</small></span><a href="${stopMapUrl(stop)}" target="_blank" rel="noopener noreferrer">${stop.position ? '地圖' : '站名搜尋'}</a></li>`).join('')}</ol></details>` : ''}</details>` : '<p>站序端點暫無資料；下列為專案既有重點站名備援。</p>'}</details>
          <a class="text-link" href="${safe(route.url)}" target="_blank" rel="noopener noreferrer">官方班次與路線查詢 ↗</a></article>`;
      }).join('') : `<div class="planner-empty">${recommendation ? '此推薦站的相關路線詳情目前沒有站序資料。' : '尚無可核實推薦站，因此不展示無關路線；全部路線可在頁面底部總覽查詢。'} ${safe(plannerData.message || '')}</div>`;
      if (allRouteStations) {
        allRouteStations.innerHTML = (plannerData.routes || []).map(route => `<details class="all-route-detail"><summary><strong>${safe(route.code)}</strong> ${safe(route.name)}</summary>${[0,1].map(direction => {
          const stops = route.directions?.[direction] || [];
          return `<details class="all-route-direction"><summary>${safe(routeLabels[route.code]?.[direction] || `方向 ${direction}`)}｜${stops.length} 站</summary><ol>${stops.map(stop => `<li><span>${safe(stop.name)}<small>${safe(stop.eta || '目前無即時預估')}</small></span><a href="${stopMapUrl(stop)}" target="_blank" rel="noopener noreferrer">${stop.position ? '看地圖' : '站名搜尋'}</a></li>`).join('')}</ol></details>`;
        }).join('')}<a class="text-link" href="${safe(route.url)}" target="_blank" rel="noopener noreferrer">官方班次查詢 ↗</a></details>`).join('') || '<p class="planner-empty">目前沒有可顯示的路線資料。</p>';
      }
    }

    async function loadPlanner(force = false) {
      status.textContent = force ? '更新中…' : '正在查詢站序…';
      refreshButton.disabled = true;
      try {
        const response = await fetch(`/api/transport/planner${force ? '?refresh=1' : ''}`, {cache: 'no-store'});
        if (!response.ok) throw new Error('route data unavailable');
        plannerData = await response.json();
        updated.textContent = `最後更新：${new Date(plannerData.updated_at).toLocaleString('zh-TW', {hour12:false})}`;
        renderPlanner();
      } catch {
        plannerData = {has_tdx:false, routes:[], farms:[], message:'目前無法取得 TDX 站序與即時資料，請使用官方路線查詢。'};
        status.textContent = '資料暫不可用';
        updated.textContent = '即時資料暫時無法載入';
        renderPlanner();
      } finally { refreshButton.disabled = false; }
    }
    farmButtons.forEach(button => button.addEventListener('click', () => {
      selectedFarm = button.dataset.farmId;
      farmButtons.forEach(item => { const active = item === button; item.classList.toggle('is-selected', active); item.setAttribute('aria-pressed', String(active)); });
      renderPlanner();
    }));
    directionButtons.forEach(button => button.addEventListener('click', () => {
      selectedDirection = button.dataset.tripDirection;
      directionButtons.forEach(item => { const active = item === button; item.classList.toggle('is-selected', active); item.setAttribute('aria-pressed', String(active)); });
      renderPlanner();
    }));
    originButtons.forEach(button => button.addEventListener('click', () => {
      const choice = button.dataset.originChoice;
      if (choice === 'location') {
        locationStatus.hidden = false;
        locationStatus.textContent = '正在取得位置…';
        button.disabled = true;
        if (!navigator.geolocation) {
          locationStatus.textContent = '無法取得位置，請改選出發點或使用地圖導航。';
          button.disabled = false;
          return;
        }
        try { navigator.geolocation.getCurrentPosition(position => {
          currentPosition = {lat:position.coords.latitude,lon:position.coords.longitude};
          currentAccuracy = Number(position.coords.accuracy) || null;
          if (!locationRecommendation()) {
            currentPosition = null;
            locationStatus.textContent = '目前沒有可用站牌座標，請改選出發點或使用地圖導航。';
          } else {
            selectedOrigin = 'location';
            locationStatus.textContent = `已在瀏覽器端比對站牌。${currentAccuracy > 500 ? '位置精度較低，結果僅供參考。' : ''}`;
            originButtons.forEach(item => { const active = item === button; item.classList.toggle('is-selected',active); item.setAttribute('aria-pressed',String(active)); });
            renderPlanner();
          }
          button.disabled = false;
        }, () => {
          currentPosition = null;
          locationStatus.textContent = '無法取得位置，請改選出發點或使用地圖導航。';
          button.disabled = false;
        }, {enableHighAccuracy:true,timeout:12_000,maximumAge:60_000}); } catch {
          currentPosition = null;
          locationStatus.textContent = '無法取得位置，請改選出發點或使用地圖導航。';
          button.disabled = false;
        }
        return;
      }
      selectedOrigin = choice;
      currentPosition = null;
      locationStatus.hidden = true;
      originButtons.forEach(item => { const active = item === button; item.classList.toggle('is-selected',active); item.setAttribute('aria-pressed',String(active)); });
      renderPlanner();
    }));
    destinationButtons.forEach(button => button.addEventListener('click', () => {
      selectedReturnDestination = button.dataset.returnDestination;
      destinationButtons.forEach(item => { const active=item===button; item.classList.toggle('is-selected',active); item.setAttribute('aria-pressed',String(active)); });
      if (otherDestinationWrap) otherDestinationWrap.hidden = selectedReturnDestination !== 'other';
      renderPlanner();
    }));
    otherDestinationInput?.addEventListener('input', renderPlanner);
    returnLocationButton?.addEventListener('click', () => {
      returnLocationStatus.hidden = false;
      returnLocationStatus.textContent = '正在取得位置…';
      returnLocationButton.disabled = true;
      if (!navigator.geolocation) {
        returnLocationStatus.textContent = '無法取得位置，請選擇回程目的地或使用地圖導航。';
        returnLocationButton.disabled = false;
        return;
      }
      try { navigator.geolocation.getCurrentPosition(position => {
        const candidatePosition = {lat:position.coords.latitude,lon:position.coords.longitude};
        currentAccuracy = Number(position.coords.accuracy) || null;
        const candidate = locationRecommendation('return',candidatePosition);
        if (!candidate) {
          returnLocationPosition = null;
          returnLocationStatus.textContent = '目前沒有可用站牌座標，請選擇回程目的地或使用地圖導航。';
        } else {
          returnLocationPosition = candidatePosition;
          returnLocationStatus.textContent = `已在瀏覽器端比對離開大湖方向站牌：${candidate.stop.name}，直線距離約 ${candidate.distance} 公尺。${currentAccuracy > 500 ? '位置精度較低，結果僅供參考。' : ''}`;
          renderPlanner();
        }
        returnLocationButton.disabled = false;
      }, () => {
        returnLocationPosition = null;
        returnLocationStatus.textContent = '無法取得位置，請選擇回程目的地或使用地圖導航。';
        returnLocationButton.disabled = false;
      }, {enableHighAccuracy:true,timeout:12_000,maximumAge:60_000}); } catch {
        returnLocationPosition = null;
        returnLocationStatus.textContent = '無法取得位置，請選擇回程目的地或使用地圖導航。';
        returnLocationButton.disabled = false;
      }
    });
    refreshButton.addEventListener('click', () => loadPlanner(true));
    window.setInterval(() => { if (plannerData) renderPlanner(); }, 60_000);
    const urlFarm = new URLSearchParams(location.search).get('farm');
    if (urlFarm && farmButtons.some(button => button.dataset.farmId === urlFarm)) selectedFarm = urlFarm;
    loadPlanner();
  }

  if (routeGrid) {
    const renderStops = (container, stops) => {
      container.replaceChildren();
      stops.forEach(stop => {
        const row = document.createElement('div');
        row.className = 'tdx-live-stop';
        const name = document.createElement('span');
        name.className = 'tdx-live-stop-name';
        name.textContent = `${stop.stop_name}｜${stop.direction}`;
        const arrival = document.createElement('span');
        arrival.className = 'tdx-live-arrival';
        arrival.textContent = stop.status;
        row.append(name, arrival);
        container.append(row);
      });
    };

    const refreshRouteStatus = async (forceRefresh = false) => {
      if (refreshRoutesButton) {
        refreshRoutesButton.disabled = true;
        refreshRoutesButton.textContent = '更新中…';
      }
      try {
        const response = await fetch(`/api/transport/routes${forceRefresh ? '?refresh=1' : ''}`, { cache: 'no-store' });
        if (!response.ok) throw new Error('route status unavailable');
        const data = await response.json();
        routeUpdatedAt.textContent = `最後更新：${new Date(data.updated_at).toLocaleString('zh-TW', { hour12: false })}`;
        (data.routes || []).forEach(route => {
          const card = routeGrid.querySelector(`[data-route-code="${CSS.escape(route.code)}"]`);
          if (!card) return;
          const summary = card.querySelector('[data-live-summary]');
          const stopsContainer = card.querySelector('[data-live-stops]');
          const message = card.querySelector('[data-live-message]');
          const stops = route.stops_live || [];
          summary.textContent = route.is_live ? `${stops.length} 個重點站牌有即時資料` : '目前顯示官方時刻表備援';
          summary.classList.toggle('is-live', Boolean(route.is_live));
          summary.classList.toggle('is-fallback', !route.is_live);
          renderStops(stopsContainer, stops);
          message.textContent = route.message || '';
          message.hidden = Boolean(stops.length) && !route.message;
        });
      } catch (error) {
        routeUpdatedAt.textContent = '即時資料暫時無法載入';
        routeGrid.querySelectorAll('.tdx-route-card').forEach(card => {
          card.querySelector('[data-live-summary]').textContent = '目前顯示官方時刻表備援';
          card.querySelector('[data-live-summary]').classList.add('is-fallback');
          card.querySelector('[data-live-message]').textContent = '即時動態連線暫不可用，請使用下方官方路線查詢。';
        });
      } finally {
        if (refreshRoutesButton) {
          refreshRoutesButton.disabled = false;
          refreshRoutesButton.textContent = '重新整理';
        }
      }
    };

    routeGrid.querySelectorAll('[data-tdx-toggle]').forEach(button => {
      button.addEventListener('click', () => {
        const panel = document.getElementById(button.getAttribute('aria-controls'));
        if (!panel) return;
        const expanded = button.getAttribute('aria-expanded') !== 'true';
        panel.hidden = !expanded;
        button.setAttribute('aria-expanded', String(expanded));
        button.querySelector('[data-toggle-sign]').textContent = expanded ? '－' : '＋';
        button.querySelector('[data-toggle-label]').textContent = expanded ? '收合即時動態' : '查看即時動態';
      });
    });
    refreshRoutesButton?.addEventListener('click', () => refreshRouteStatus(true));
    refreshRouteStatus();
  }

  let currentWeatherData = null;
  const comfortTone = text => /冷|寒意/.test(text) ? 'comfort-cool' : /熱|中暑/.test(text) ? 'comfort-warm' : 'comfort-mild';
  const weatherList = document.querySelector('#weather-forecast-list');
  if (weatherList) {
    const status = document.querySelector('#weather-loading');
    const mockHint = document.querySelector('#weather-mock-hint');
    const weeklyGrid = document.querySelector('#weekly-weather-grid');
    fetch('/api/weather')
      .then(response => { if (!response.ok) throw new Error('forecast unavailable'); return response.json(); })
      .then(data => {
        currentWeatherData = data;
        status.textContent = `更新時間：${new Date(data.updated_at).toLocaleString('zh-TW', { hour12: false })}`;
        mockHint.hidden = !data.is_mock;
        if (data.is_mock) mockHint.textContent = `模擬資料｜${data.hint}`;
        weatherList.innerHTML = (data.forecasts || []).map(item => `<article class="weather-forecast-card"><div class="forecast-card-top"><span>${item.time}</span><span class="comfort-badge ${comfortTone(item.comfort || '')}">${item.comfort || '資料未提供'}</span></div><strong>${item.weather}</strong><b>${item.temperature ?? '—'}°C</b><small>降雨機率 ${item.rain_probability ?? '—'}%</small></article>`).join('');
        if (weeklyGrid) {
          const renderPeriod = period => `<div class="weekly-period"><div class="weekly-period-top"><strong>${period.label}</strong><span class="comfort-badge ${comfortTone(period.comfort || '')}">${period.comfort || '資料未提供'}</span></div><p class="weekly-weather-condition">${period.weather || '天氣現象資料未提供'}</p><p class="weekly-temperature">${period.temperature || '—'}</p><small>降雨機率 ${period.rain_probability ?? '—'}%</small></div>`;
          weeklyGrid.innerHTML = (data.week_forecasts || []).map(day => `<article class="weekly-day-card"><h3>${day.date}</h3><div class="weekly-periods">${renderPeriod(day.day)}${renderPeriod(day.night)}</div></article>`).join('') || '<p class="weather-load-error">目前沒有一週預報資料。</p>';
        }
      })
      .catch(() => {
        status.textContent = '預報暫時無法載入，請查看中央氣象署官方頁面。';
        weatherList.innerHTML = '<p class="weather-load-error">目前無法顯示預報資料。</p>';
        if (weeklyGrid) weeklyGrid.innerHTML = '<p class="weather-load-error">目前無法顯示一週預報資料。</p>';
      });
  }

  document.querySelectorAll('[data-forecast-toggle]').forEach(button => {
    button.addEventListener('click', () => {
      const region = document.getElementById(button.getAttribute('aria-controls'));
      if (!region) return;
      const expanded = button.getAttribute('aria-expanded') !== 'true';
      region.hidden = !expanded;
      button.setAttribute('aria-expanded', String(expanded));
      button.setAttribute('aria-label', `${expanded ? '收合' : '展開'}${button.dataset.regionLabel}`);
      button.textContent = expanded ? '−' : '+';
    });
    const regionId = button.getAttribute('aria-controls');
    button.dataset.regionLabel = regionId === 'weather-forecast-content' ? '72 小時預報' : '未來 7 天預報';
  });

  const menu = document.querySelector('.menu-toggle');
  const nav = document.querySelector('.main-nav');
  menu?.addEventListener('click', () => {
    const open = nav.classList.toggle('open');
    menu.setAttribute('aria-expanded', String(open));
  });

  document.querySelectorAll('[data-disclosure-scope]').forEach(scope => {
    const cards = [...scope.querySelectorAll('.disclosure-card')];
    const section = scope.closest('section');
    const expandAllButton = section?.querySelector('[data-disclosure-all]');

    function setExpanded(card, expanded) {
      const trigger = card.querySelector('.disclosure-trigger');
      const panel = card.querySelector('.disclosure-panel');
      if (!trigger || !panel) return;
      card.classList.toggle('is-expanded', expanded);
      trigger.setAttribute('aria-expanded', String(expanded));
      trigger.setAttribute('aria-label', `${expanded ? '收合' : '展開'}${trigger.dataset.itemLabel || trigger.textContent.trim()}`);
      panel.setAttribute('aria-hidden', String(!expanded));
      panel.inert = !expanded;
    }

    function refreshExpandAllLabel() {
      if (!expandAllButton) return;
      const allExpanded = cards.length > 0 && cards.every(card => card.classList.contains('is-expanded'));
      expandAllButton.textContent = allExpanded ? '全部收合' : '全部展開';
      expandAllButton.setAttribute('aria-expanded', String(allExpanded));
    }

    cards.forEach(card => {
      const trigger = card.querySelector('.disclosure-trigger');
      if (trigger) {
        trigger.dataset.itemLabel = trigger.getAttribute('aria-label')?.replace(/^展開/, '') || trigger.textContent.trim();
        trigger.addEventListener('click', () => {
          setExpanded(card, trigger.getAttribute('aria-expanded') !== 'true');
          refreshExpandAllLabel();
        });
      }
    });

    expandAllButton?.addEventListener('click', () => {
      const expand = !cards.every(card => card.classList.contains('is-expanded'));
      cards.forEach(card => setExpanded(card, expand));
      refreshExpandAllLabel();
    });
    refreshExpandAllLabel();
  });

  const form = document.querySelector('#trip-planner');
  const result = document.querySelector('#trip-result');
  if (form && result) {
    const today = new Date();
    today.setMinutes(today.getMinutes() - today.getTimezoneOffset());
    form.elements.date.value = today.toISOString().slice(0, 10);
    form.addEventListener('submit', event => {
      event.preventDefault();
      const time = form.elements.time.value;
      const dateString = form.elements.date.value;
      const dateValue = new Date(`${dateString}T00:00:00`);
      const weekend = [0, 6].includes(dateValue.getDay());
      const tips = [];
      if (time === 'morning') tips.push('上午時段較適合安排採果，先向園區確認入園時間與果況。');
      if (time === 'peak') tips.push('中午前後預留交通與停車時間，熱門園區先確認預約方式。');
      if (time === 'afternoon') tips.push('午後出發前先詢問園區是否仍開放採果，並安排好回程。');
      const targetHour = time === 'morning' ? 9 : time === 'peak' ? 12 : 15;
      const todayString = currentWeatherData?.updated_at?.slice(0, 10) || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date());
      const [todayYear, todayMonth, todayDay] = todayString.split('-').map(Number);
      const [selectedYear, selectedMonth, selectedDay] = dateString.split('-').map(Number);
      const dayOffset = Math.round((Date.UTC(selectedYear, selectedMonth - 1, selectedDay) - Date.UTC(todayYear, todayMonth - 1, todayDay)) / 86400000);
      if (dayOffset >= 0 && dayOffset <= 2) {
        const matchingForecasts = (currentWeatherData?.forecasts || []).filter(item => String(item.time).startsWith(dateString));
        const forecast = matchingForecasts.sort((a, b) => {
          const hour = item => Number(String(item.time).slice(11, 13)) || 0;
          return Math.abs(hour(a) - targetHour) - Math.abs(hour(b) - targetHour);
        })[0];
        if (forecast) {
          const rainProbability = Number(forecast.rain_probability);
          const weatherText = String(forecast.weather || '');
          const rainExpected = (Number.isFinite(rainProbability) && rainProbability >= 40) || /雨|雷/.test(weatherText);
          const comfort = forecast.comfort || '資料未提供';
          const weatherSummary = `72 小時預報：${weatherText || '天氣現象資料未提供'}，${forecast.temperature ?? '氣溫資料未提供'}°C，降雨機率 ${forecast.rain_probability ?? '未提供'}%，舒適度 ${comfort}。`;
          tips.push(weatherSummary);
          if (rainExpected) tips.push('預報有降雨機會，建議穿止滑鞋、攜帶雨具，並優先詢問有溫室遮蔽或高架設施的園區。');
          else if (/晴/.test(weatherText)) tips.push('預報時段較晴，記得防曬補水，並用淺盒或保冷袋減少草莓擠壓。');
          else tips.push('出發前再確認園區果況與天氣變化，準備合適雨具及外套。');
          if (/冷|寒意/.test(comfort)) tips.push('舒適度偏涼，建議加帶薄外套。');
        } else {
          tips.push('所選時段的 72 小時預報資料不足，建議出發前再查中央氣象署最新預報。');
        }
      } else if (dayOffset >= 3 && dayOffset <= 6) {
        const weeklyDay = currentWeatherData?.week_forecasts?.[dayOffset];
        const period = weeklyDay?.day;
        if (period) {
          const night = weeklyDay.night;
          const rainProbability = Number(period.rain_probability);
          const weatherText = String(period.weather || '');
          const comfort = period.comfort || '資料未提供';
          const rainExpected = (Number.isFinite(rainProbability) && rainProbability >= 40) || /雨|雷/.test(weatherText);
          tips.push(`一週預報白天：${weatherText || '天氣現象資料未提供'}，${period.temperature || '溫度資料未提供'}，降雨機率 ${period.rain_probability ?? '未提供'}%，舒適度 ${comfort}。`);
          if (night) tips.push(`晚上參考：${night.weather || '天氣現象資料未提供'}，${night.temperature || '溫度資料未提供'}，舒適度 ${night.comfort || '資料未提供'}。`);
          if (rainExpected) tips.push('白天預報有降雨機會，建議帶雨具、穿止滑鞋，並優先詢問溫室或高架園區。');
          else if (/冷|寒意/.test(comfort) || /冷|寒意/.test(night?.comfort || '')) tips.push('早晚體感偏涼，建議穿著方便增減的衣物並加帶薄外套。');
          else if (/悶熱|易中暑|炎熱/.test(comfort)) tips.push('白天較悶熱，記得防曬、補充飲水並安排休息。');
          else tips.push('依白天預報穿著輕便衣物，出發前再確認園區果況與最新天氣。');
        } else {
          tips.push('目前沒有該日期的一週預報資料，建議出發前再查看中央氣象署最新預報。');
        }
      } else if (dayOffset > 6) {
        tips.push('所選日期超出目前中央氣象署預報涵蓋範圍，建議於出發前一週再回來查看最新預報，或先參考大湖草莓季歷年氣候安排行程。');
      } else {
        tips.push('請選擇今天或之後的出發日期，再依預報規劃行程。');
      }
      if (currentWeatherData?.is_mock) tips.push('目前顯示備援情境，請於出發前查看中央氣象署最新預報。');
      if (weekend) tips.push('出發日期落在週末，建議先確認預約規定、交通與停車安排。');
      result.innerHTML = `<span class="feature-icon">🧭</span><span class="eyebrow">YOUR TRIP NOTES</span><h3>${dateValue.toLocaleDateString('zh-TW')} 行前提醒</h3><ul>${tips.map(t => `<li>${t}</li>`).join('')}</ul><a class="button button-primary has-meijie" href="/farms#farm-grid">依條件找園區 →<img class="button-mascot" src="${form.dataset.meijiePoint}" alt="" aria-hidden="true"></a>`;
    });
  }

  const farmCards = [...document.querySelectorAll('.farm-card')];
  let selectedArea = 'all';
  const selectedTags = new Set();
  function filterFarms() {
    let visible = 0;
    const tagPatterns = {
      '高架免彎腰': /高架/,
      '溫室／雨天可採': /溫室|網室/,
      '寵物友善（需牽繩）': /寵物/,
      '咖啡廳／下午茶': /咖啡|下午茶/,
      '手作 DIY': /手作|DIY/i,
      '稀有品種': /稀有品種|白草莓|粉紅草莓|紅顏/,
      '好停車': /停車/,
    };
    farmCards.forEach(card => {
      const tags = card.dataset.tags.split('|');
      const matchesArea = selectedArea === 'all' || card.dataset.area === selectedArea;
      const matchesTags = [...selectedTags].every(tag => tags.some(value => tagPatterns[tag]?.test(value) || value.includes(tag)));
      card.hidden = !(matchesArea && matchesTags);
      if (!card.hidden) visible++;
    });
    const count = document.querySelector('#farm-count');
    if (count) count.textContent = `${visible} 家草莓園`;
    const empty = document.querySelector('#no-farms');
    if (empty) empty.hidden = visible > 0;
  }
  document.querySelectorAll('#area-filters .pill').forEach(button => button.addEventListener('click', () => {
    document.querySelector('#area-filters .active')?.classList.remove('active');
    button.classList.add('active');
    selectedArea = button.dataset.area;
    filterFarms();
  }));
  document.querySelectorAll('#tag-filters input').forEach(input => input.addEventListener('change', () => {
    input.checked ? selectedTags.add(input.value) : selectedTags.delete(input.value);
    filterFarms();
  }));
  document.querySelector('#clear-filters')?.addEventListener('click', () => {
    selectedArea = 'all';
    selectedTags.clear();
    document.querySelectorAll('#area-filters .pill').forEach(pill => pill.classList.toggle('active', pill.dataset.area === 'all'));
    document.querySelectorAll('#tag-filters input').forEach(input => { input.checked = false; });
    filterFarms();
  });

  document.querySelectorAll('.tab').forEach(tab => tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(item => {
      item.classList.toggle('active', item === tab);
      item.setAttribute('aria-selected', String(item === tab));
    });
    document.querySelectorAll('.tab-panel').forEach(panel => {
      const active = panel.id === `panel-${tab.dataset.tab}`;
      panel.hidden = !active;
      panel.classList.toggle('active', active);
    });
    if (document.body.dataset.page === 'traffic') {
      document.querySelectorAll('[data-mascot-tip].is-mascot-context').forEach(item => item.classList.remove('is-mascot-context'));
      updateMascotTip();
    }
  }));

  const trigger = document.querySelector('#mascot-trigger');
  const mascotCard = document.querySelector('#mascot-card');
  const mascotTip = document.querySelector('#mascot-tip');
  const pageTips = {
    index: '嗨，我是莓姐！從天氣、園區、品種到交通，選一站開始規劃吧。',
    weather: '雨天或連日降雨後，優先挑有溫室遮蔽，或高架並鋪設防水布、稻殼的園區。',
    farms: '選好區域和設施後，出發前聯繫園區確認預約、果量和採果規定。',
    guide: '戀香草莓蒂頭旁的微白留白是品種特徵，不是沒熟喔！',
    traffic: '大湖沒有火車站。苗栗站搭 5656 前往大湖；高鐵苗栗站可查 101B 接到汶水，再轉 5656。'
  };
  function updateMascotTip(override) {
    if (!mascotTip) return;
    if (override) {
      mascotTip.textContent = override;
      return;
    }
    const page = document.body.dataset.page;
    const activeTip = document.querySelector('[data-mascot-tip].is-mascot-context');
    if (activeTip) {
      mascotTip.textContent = activeTip.dataset.mascotTip;
      return;
    }
    if (page === 'traffic') {
      const drive = document.querySelector('[data-tab="drive"].active');
      mascotTip.textContent = drive ? '自駕前查看大湖道路與天氣狀況，入園後按現場標示停車。' : pageTips.traffic;
      return;
    }
    mascotTip.textContent = pageTips[page] || pageTips.index;
  }
  updateMascotTip();
  trigger?.addEventListener('click', () => {
    const open = mascotCard.hidden;
    mascotCard.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
  });
  document.querySelector('#mascot-close')?.addEventListener('click', () => {
    mascotCard.hidden = true;
    trigger?.setAttribute('aria-expanded', 'false');
    trigger?.focus();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && mascotCard && !mascotCard.hidden) {
      mascotCard.hidden = true;
      trigger?.setAttribute('aria-expanded', 'false');
      trigger?.focus();
    }
  });
  document.querySelectorAll('[data-mascot-tip]').forEach(element => {
    element.addEventListener('mouseenter', () => updateMascotTip(element.dataset.mascotTip));
    element.addEventListener('focusin', () => updateMascotTip(element.dataset.mascotTip));
    element.addEventListener('click', () => updateMascotTip(element.dataset.mascotTip));
  });
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      const visible = entries.filter(entry => entry.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      document.querySelectorAll('[data-mascot-tip].is-mascot-context').forEach(item => item.classList.remove('is-mascot-context'));
      if (visible) {
        visible.target.classList.add('is-mascot-context');
        updateMascotTip();
      }
    }, { threshold: [0.12, 0.35, 0.6], rootMargin: '-15% 0px -45% 0px' });
    document.querySelectorAll('[data-mascot-tip]').forEach(element => observer.observe(element));
  }
});
