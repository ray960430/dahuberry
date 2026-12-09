document.addEventListener('DOMContentLoaded', () => {
  const menu = document.querySelector('.menu-toggle');
  const nav = document.querySelector('.main-nav');
  menu?.addEventListener('click', () => {
    const open = nav.classList.toggle('open');
    menu.setAttribute('aria-expanded', String(open));
  });

  const board = document.querySelector('#weather-board');
  if (board) {
    fetch(board.dataset.weatherApi).then(r => r.json()).then(data => {
      const icons = {多雲:'⛅',晴時多雲:'🌤️',短暫雨:'🌦️',局部雨:'🌧️'};
      board.innerHTML = `<article class="weather-current"><span class="eyebrow">${data.location} · 示範情境</span><h2>${data.current.condition}</h2><div class="temp">${data.current.temperature_c}°</div><p>${data.notice}</p><div class="weather-metrics"><span>☔ 降雨 ${data.current.rain_chance}%</span><span>💧 濕度 ${data.current.humidity}%</span></div></article><article class="forecast-card"><h3>未來七日趨勢（示範）</h3><div class="forecast-list">${data.week.map(d=>`<div class="forecast-day"><b>${d.day}</b><span class="emoji">${icons[d.condition]||'⛅'}</span><span>${d.condition}</span><small>${d.high}° / ${d.low}°</small><small>雨 ${d.rain}%</small></div>`).join('')}</div></article>`;
    }).catch(() => { board.innerHTML = '<div class="notice notice-warm">示範天氣載入失敗，請直接查詢中央氣象署公告。</div>'; });
  }

  const form = document.querySelector('#trip-planner');
  const result = document.querySelector('#trip-result');
  if (form && result) {
    form.elements.date.value = new Date().toISOString().slice(0,10);
    form.addEventListener('submit', event => {
      event.preventDefault();
      const time = form.elements.time.value;
      const sky = form.elements.weather.value;
      const dateValue = new Date(`${form.elements.date.value}T00:00:00`);
      const weekend = [0,6].includes(dateValue.getDay());
      const tips = [];
      if (time === 'morning') tips.push('上午通常較適合安排採果，仍需先確認園區開放與果量。');
      if (time === 'peak') tips.push('此時段可能遇到較多車潮與人潮，建議提早出門並留足轉乘時間。');
      if (time === 'afternoon') tips.push('午後果量可能變動，出發前先聯絡園區確認是否仍開放採果。');
      if (sky === 'rain') tips.push('雨天注意步道濕滑，查詢有遮雨設施的園區並準備雨具。');
      if (sky === 'after-rain') tips.push('連日雨後先問園區果況；可篩選溫室或高架設施，並穿止滑鞋。');
      if (sky === 'sunny') tips.push('晴天做好防曬與補水，攜帶保冷袋保護採下的果實。');
      if (weekend) tips.push('日期落在週末，建議先確認預約規定與停車安排。');
      result.innerHTML = `<span class="feature-icon">🧭</span><span class="eyebrow">YOUR TRIP NOTES</span><h3>${dateValue.toLocaleDateString('zh-TW')} 行前提醒</h3><ul>${tips.map(t=>`<li>${t}</li>`).join('')}<li>以上為行程規劃建議，天氣與園區資訊並非即時資料。</li></ul><a class="button button-primary" href="/farms">依條件找園區 →</a>`;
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
      const matchesTags = [...selectedTags].every(tag => tags.some(t => t.includes(tag)));
      card.hidden = !(matchesArea && matchesTags);
      if (!card.hidden) visible++;
    });
    const count = document.querySelector('#farm-count');
    if(count) count.textContent = `${visible} 個示範園區`;
    const empty = document.querySelector('#no-farms');
    if(empty) empty.hidden = visible > 0;
  }
  document.querySelectorAll('#area-filters .pill').forEach(button => button.addEventListener('click', () => {
    document.querySelector('#area-filters .active')?.classList.remove('active'); button.classList.add('active'); selectedArea=button.dataset.area; filterFarms();
  }));
  document.querySelectorAll('#tag-filters input').forEach(input => input.addEventListener('change', () => {
    input.checked ? selectedTags.add(input.value) : selectedTags.delete(input.value); filterFarms();
  }));
  document.querySelector('#clear-filters')?.addEventListener('click', () => {
    selectedArea='all'; selectedTags.clear(); document.querySelectorAll('#area-filters .pill').forEach(p=>p.classList.toggle('active',p.dataset.area==='all')); document.querySelectorAll('#tag-filters input').forEach(i=>i.checked=false); filterFarms();
  });

  const modal = document.querySelector('#admin-modal');
  let currentFarm = farmCards[0];
  function closeModal(){ modal.hidden=true; }
  document.querySelectorAll('.status-toggle').forEach(button=>button.addEventListener('click',()=>{currentFarm=button.closest('.farm-card'); modal.hidden=false; document.querySelector('#status-select').value=currentFarm.dataset.status; document.querySelector('#admin-feedback').textContent=`目前選取：${currentFarm.querySelector('h3').textContent}`;}));
  document.querySelector('#admin-toggle')?.addEventListener('click',()=>{currentFarm=farmCards.find(c=>!c.hidden)||farmCards[0]; modal.hidden=false; document.querySelector('#admin-feedback').textContent=`目前選取：${currentFarm.querySelector('h3').textContent}`;});
  modal?.querySelector('.modal-close')?.addEventListener('click',closeModal);
  modal?.addEventListener('click',e=>{if(e.target===modal)closeModal();});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&modal&&!modal.hidden)closeModal();});
  document.querySelector('#apply-status')?.addEventListener('click',()=>{if(!currentFarm)return;const status=document.querySelector('#status-select').value;currentFarm.dataset.status=status;currentFarm.querySelector('.status-tag').textContent=status;document.querySelector('#admin-feedback').textContent='已套用前端模擬狀態；重新載入後還原。';});

  document.querySelectorAll('.tab').forEach(tab=>tab.addEventListener('click',()=>{
    document.querySelectorAll('.tab').forEach(t=>{t.classList.toggle('active',t===tab);t.setAttribute('aria-selected',String(t===tab));});
    document.querySelectorAll('.tab-panel').forEach(panel=>{const active=panel.id===`panel-${tab.dataset.tab}`;panel.hidden=!active;panel.classList.toggle('active',active);});
  }));
});
