document.addEventListener('DOMContentLoaded', () => {
  const weatherList = document.querySelector('#weather-forecast-list');
  if (weatherList) {
    const status = document.querySelector('#weather-loading');
    const mockHint = document.querySelector('#weather-mock-hint');
    fetch('/api/weather')
      .then(response => { if (!response.ok) throw new Error('forecast unavailable'); return response.json(); })
      .then(data => {
        status.textContent = `更新時間：${new Date(data.updated_at).toLocaleString('zh-TW', { hour12: false })}`;
        mockHint.hidden = !data.is_mock;
        if (data.is_mock) mockHint.textContent = `模擬資料｜${data.hint}`;
        weatherList.innerHTML = (data.forecasts || []).map(item => `<article class="weather-forecast-card"><span>${item.time}</span><strong>${item.weather}</strong><b>${item.temperature ?? '—'}°C</b><small>降雨機率 ${item.rain_probability ?? '—'}%</small></article>`).join('');
        const rain = Number(data.forecasts?.[0]?.rain_probability);
        const condition = document.querySelector('#trip-planner [name="weather"]');
        if (condition && Number.isFinite(rain) && rain >= 40) condition.value = 'rain';
      })
      .catch(() => {
        status.textContent = '預報暫時無法載入，請查看中央氣象署官方頁面。';
        weatherList.innerHTML = '<p class="weather-load-error">目前無法顯示預報資料。</p>';
      });
  }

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
      const weather = form.elements.weather.value;
      const dateValue = new Date(`${form.elements.date.value}T00:00:00`);
      const weekend = [0, 6].includes(dateValue.getDay());
      const tips = [];
      if (time === 'morning') tips.push('上午時段較適合安排採果，先向園區確認入園時間與果況。');
      if (time === 'peak') tips.push('中午前後預留交通與停車時間，熱門園區先確認預約方式。');
      if (time === 'afternoon') tips.push('午後出發前先詢問園區是否仍開放採果，並安排好回程。');
      if (weather === 'rain') tips.push('雨天穿止滑鞋、攜帶雨具，優先詢問溫室遮蔽或高架園區。');
      if (weather === 'after-rain') tips.push('連日降雨後先確認果況，可優先挑選溫室遮蔽或鋪設防水布、稻殼的高架園區。');
      if (weather === 'sunny') tips.push('晴天做好防曬與補水，攜帶淺盒或保冷袋減少草莓擠壓。');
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
