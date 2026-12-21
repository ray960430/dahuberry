document.addEventListener('DOMContentLoaded', () => {
  const routeGrid = document.querySelector('#tdx-route-grid');
  const refreshRoutesButton = document.querySelector('#tdx-refresh');
  const routeUpdatedAt = document.querySelector('#tdx-updated-at');
  const planner = document.querySelector('#traffic-planner');
  if (planner) {
    const farmButtons = [...planner.querySelectorAll('[data-farm-id]')];
    const directionButtons = [...planner.querySelectorAll('[data-trip-direction]')];
    const answer = planner.querySelector('#planner-answer-body');
    const status = planner.querySelector('#planner-data-status');
    const related = planner.querySelector('#planner-related-routes');
    const updated = planner.querySelector('#planner-updated-at');
    const refreshButton = planner.querySelector('#planner-refresh');
    let plannerData = null;
    let selectedFarm = farmButtons[0]?.dataset.farmId;
    let selectedDirection = 'outbound';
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
      ? (stops.some(stop => stop.eta) ? '● 即時到站' : '即時預估暫缺')
      : '時刻表';
    const routeStopList = route => route.directions?.[routeDirectionMap[route.code]?.[selectedDirection] ?? 0] || [];

    function renderPlanner() {
      if (!plannerData) return;
      const farm = farmButtons.find(button => button.dataset.farmId === selectedFarm);
      const farmName = farm?.textContent.trim() || '所選草莓園';
      const coordinatesAvailable = plannerData.farms?.find(item => item.id === selectedFarm)?.position;
      const directionText = selectedDirection === 'outbound' ? '下車' : '上車';
      const statusText = plannerData.has_tdx ? '已取得路線資料' : 'TDX 目前無法連線';
      status.textContent = statusText;
      const routeRows = (plannerData.routes || []).map(route => {
        const stops = routeStopList(route);
        return {route, stops};
      });
      answer.innerHTML = `<div class="planner-answer-farm"><span>目前選擇</span><strong>${safe(farmName)}</strong><span>${selectedDirection === 'outbound' ? '我要去草莓園' : '我要從草莓園回程'}</span></div>
        <div class="planner-station-answer"><span class="route-number">推薦${directionText}站</span><h3>園區與站牌座標尚未完成核實</h3>
        <p>${coordinatesAvailable ? '目前沒有對應的方向性站牌資料。' : '網站既有園區資料沒有經緯度，因此暫不能可靠計算最近站、直線距離、備選站或站牌至園區步行導航。'}</p>
        <p class="planner-honesty">不以推測座標或站名距離代替實際資料。可先查看下方 TDX 站序與官方路線資訊。</p>
        <div class="planner-answer-routes">${routeRows.map(({route, stops}) => `<span class="route-chip"><strong>${safe(route.code)}</strong> ${routeTypeLabel(route, stops)}</span>`).join('') || '<span>路線 API 暫時無資料</span>'}</div>
        <a class="button button-outline" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(farmName)}" target="_blank" rel="noopener noreferrer">搜尋草莓園位置 ↗</a>
        </div>`;
      related.innerHTML = routeRows.length ? routeRows.map(({route, stops}) => {
        const directionIndex = routeDirectionMap[route.code]?.[selectedDirection] ?? 0;
        const visibleStops = stops.slice(0, 8);
        const hasEta = stops.some(stop => stop.eta);
        return `<article class="planner-route-card"><div class="planner-route-heading"><span class="route-number">${safe(route.code)}</span><span class="planner-mode ${route.type === 'schedule' ? 'is-schedule' : hasEta ? 'is-live' : 'is-schedule'}">${routeTypeLabel(route, stops)}</span></div>
          <h3>${safe(route.name)}</h3><div class="planner-direction-label">${safe(routeLabels[route.code]?.[directionIndex] || '路線方向')}</div>
          ${route.code === '5656A' ? '<p class="planner-route-warning">部分班次繞駛學校並延駛南湖國小，請確認班次與行駛日。</p>' : ''}
          ${route.code === '101B' ? '<p class="planner-route-warning">101B 到雪霸管理處／汶水後，需另轉 5656 前往大湖，並非直達草莓園。</p>' : ''}
          ${route.type === 'schedule' ? `<p class="planner-route-warning">常態發車時間尚未能從官方資料核實；請查看官方時刻表。${safe(route.code === '101B' ? '（需留意汶水轉乘）' : '')}</p>` : ''}
          ${route.type === 'live' && !hasEta ? '<p class="planner-route-warning">目前沒有此方向的即時到站預估；請查詢官方班次，並留意當日行駛狀況。</p>' : ''}
          <details class="planner-stops"><summary>依站序查看站點（${stops.length} 筆）</summary>${stops.length ? `<ol>${visibleStops.map(stop => `<li><span>${safe(stop.name)}${stop.eta ? ` <b>${safe(stop.eta)}</b>` : ''}</span><a href="${stopMapUrl(stop)}" target="_blank" rel="noopener noreferrer">${stop.position ? '地圖' : '站名搜尋'}</a></li>`).join('')}</ol>${stops.length > visibleStops.length ? `<details><summary>展開其餘 ${stops.length - visibleStops.length} 站</summary><ol>${stops.slice(8).map(stop => `<li><span>${safe(stop.name)}${stop.eta ? ` <b>${safe(stop.eta)}</b>` : ''}</span><a href="${stopMapUrl(stop)}" target="_blank" rel="noopener noreferrer">${stop.position ? '地圖' : '站名搜尋'}</a></li>`).join('')}</ol></details>` : ''}` : '<p>TDX 尚未回傳站序資料；請使用官方路線查詢。</p>'}</details>
          <a class="text-link" href="${safe(route.url)}" target="_blank" rel="noopener noreferrer">官方班次與路線查詢 ↗</a></article>`;
      }).join('') : `<div class="planner-empty">${safe(plannerData.message || '目前沒有路線資料，請稍後重新整理或使用 TaiwanBus 官方查詢。')}</div>`;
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
    refreshButton.addEventListener('click', () => loadPlanner(true));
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
    farmCards.forEach(card => {
      const tags = card.dataset.tags.split('|');
      const matchesArea = selectedArea === 'all' || card.dataset.area === selectedArea;
      const matchesTags = [...selectedTags].every(tag => tags.some(value => value.includes(tag)));
      card.hidden = !(matchesArea && matchesTags);
      if (!card.hidden) visible++;
    });
    const count = document.querySelector('#farm-count');
    if (count) count.textContent = `${visible} 座草莓園`;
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
