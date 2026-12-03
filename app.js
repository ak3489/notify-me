(() => {
  const {
    REMINDERS_KEY,
    SETTINGS_KEY,
    normalizeReminder,
    toLocalInputValue,
    toLocalTime,
    nextDailyAt,
    repeatLabel,
    formatDateTime,
    getHost
  } = ReminderUtils;
  const isPopup = new URLSearchParams(location.search).get('view') === 'popup';

  const state = {
    reminders: [],
    settings: { sound: true },
    filter: 'pending',
    permission: 'default',
    nextReminderId: null,
    toastTimer: null
  };

  const elements = {
    list: document.getElementById('reminder-list'),
    count: document.getElementById('reminder-count'),
    nextContent: document.getElementById('next-content'),
    dialog: document.getElementById('reminder-dialog'),
    form: document.getElementById('reminder-form'),
    formError: document.getElementById('form-error'),
    repeatSelect: document.getElementById('reminder-repeat'),
    repeatDaysField: document.getElementById('repeat-days-field'),
    repeatSummary: document.getElementById('repeat-summary'),
    toast: document.getElementById('toast'),
    permissionButton: document.getElementById('permission-button'),
    permissionCopy: document.getElementById('permission-copy'),
    permissionDot: document.getElementById('permission-dot'),
    popupPermissionButton: document.getElementById('popup-permission-button'),
    popupPermissionCopy: document.getElementById('popup-permission-copy'),
    soundToggle: document.getElementById('sound-toggle')
  };

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (character) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    })[character]);
  }

  function icon(name) {
    return `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
  }

  function showToast(message) {
    clearTimeout(state.toastTimer);
    elements.toast.textContent = message;
    elements.toast.classList.add('is-visible');
    state.toastTimer = setTimeout(() => elements.toast.classList.remove('is-visible'), 2600);
  }

  async function loadData() {
    const data = await chrome.storage.local.get([REMINDERS_KEY, SETTINGS_KEY]);
    state.reminders = Array.isArray(data[REMINDERS_KEY]) ? data[REMINDERS_KEY] : [];
    state.settings = { sound: true, ...data[SETTINGS_KEY] };
    elements.soundToggle.checked = state.settings.sound;
  }

  async function refreshPermission() {
    try {
      const result = await navigator.permissions.query({ name: 'notifications' });
      state.permission = result.state;
      result.onchange = () => {
        state.permission = result.state;
        renderPermission();
        if (result.state === 'granted') {
          chrome.runtime.sendMessage({ type: 'RESCHEDULE_ALL' }).catch(() => {});
        }
      };
    } catch {
      state.permission = Notification.permission;
    }
    renderPermission();
  }

  function renderPermission() {
    const granted = state.permission === 'granted';
    const denied = state.permission === 'denied';
    elements.permissionDot.classList.toggle('is-granted', granted);
    elements.permissionButton.classList.toggle('is-granted', granted);
    elements.permissionButton.textContent = granted ? '已开启 · 再发一次测试' : denied ? '打开扩展设置' : '允许系统通知';
    elements.permissionButton.disabled = false;
    elements.permissionCopy.textContent = granted ? '到期将发送系统通知' : denied ? '通知已被浏览器阻止' : '需要你的授权';
    elements.popupPermissionButton.hidden = granted;
    elements.popupPermissionCopy.textContent = denied ? '通知被阻止 · 查看设置' : '开启系统通知，避免错过提醒';
  }

  function remainingTime(remindAt, now = Date.now()) {
    const difference = new Date(remindAt).getTime() - now;
    const overdue = difference < 0;
    const absolute = Math.abs(difference);
    const days = Math.floor(absolute / 86_400_000);
    const hours = Math.floor((absolute % 86_400_000) / 3_600_000);
    const minutes = Math.floor((absolute % 3_600_000) / 60_000);
    const seconds = Math.floor((absolute % 60_000) / 1000);
    const clock = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    return {
      overdue,
      text: `${overdue ? '超时' : days > 0 ? `${days}天 ` : ''}${clock}`,
      imminent: !overdue && difference <= 60_000
    };
  }

  function sortedReminders(reminders) {
    return [...reminders].sort((a, b) => {
      if (a.status === 'pending' && b.status !== 'pending') return -1;
      if (a.status !== 'pending' && b.status === 'pending') return 1;
      const direction = a.status === 'pending' ? 1 : -1;
      return (new Date(a.remindAt) - new Date(b.remindAt)) * direction;
    });
  }

  function renderNext() {
    const next = sortedReminders(state.reminders.filter((item) => item.status === 'pending'))[0];
    state.nextReminderId = next?.id ?? null;

    if (!next) {
      elements.nextContent.innerHTML = `
        <div class="next-heading">
          <div>
            <p class="eyebrow" id="next-title">下一次提醒</p>
            <h1 class="next-title">还没有安排</h1>
          </div>
          <span class="status-pill">等待添加</span>
        </div>
        <div class="empty-clock" aria-hidden="true">${icon('clock')}</div>
        <p class="next-description">给抢购、签到或重要日程设一个时间，剩下交给到点。</p>
        <div class="empty-actions">
          <button class="primary-button empty-add" data-open-dialog type="button">
            ${icon('plus')}新建提醒
          </button>
          <button class="text-button" data-quick-create="daily-two" type="button">
            ${icon('clock')}每日两场秒杀
          </button>
        </div>`;
      return;
    }

    const remaining = remainingTime(next.remindAt);
    const statusText = remaining.overdue ? '已过时' : remaining.imminent ? '马上提醒' : '已安排';
    const statusClass = remaining.overdue ? 'is-overdue' : 'is-live';
    const host = getHost(next.url);
    const repeatText = repeatLabel(next.repeat, next.repeatDays);

    elements.nextContent.innerHTML = `
      <div class="next-heading">
        <div>
          <p class="eyebrow" id="next-title">下一次提醒</p>
          <h1 class="next-title">${escapeHtml(next.title)}</h1>
        </div>
        <span class="status-pill ${statusClass}" id="next-status">${statusText}</span>
      </div>
      <div class="countdown-block">
        <div>
          <div class="countdown-label">${remaining.overdue ? 'TIME OVERDUE' : 'TIME REMAINING'}</div>
          <div class="countdown-value ${remaining.overdue ? 'is-overdue' : ''}" id="countdown-value" aria-live="off">${remaining.text}</div>
          <div class="next-meta">
            <span>${icon('clock')}${escapeHtml(formatDateTime(next.remindAt))}</span>
            ${repeatText ? `<span>${icon('snooze')}${escapeHtml(repeatText)}</span>` : ''}
            ${host ? `<span>${icon('link')}${escapeHtml(host)}</span>` : ''}
          </div>
        </div>
        <div class="next-actions">
          ${next.url ? `<button class="primary-button" data-hero-action="open" data-url="${escapeHtml(next.url)}" type="button">打开网页${icon('arrow')}</button>` : ''}
          <button class="secondary-button" data-hero-action="snooze" type="button">稍后 5 分钟</button>
          <button class="text-button" data-hero-action="complete" type="button">${icon('check')}完成</button>
        </div>
      </div>`;
  }

  function reminderStateLabel(reminder, remaining) {
    if (reminder.status === 'done') return '已完成';
    if (reminder.status === 'fired') return '已提醒';
    if (remaining.overdue) return '已过时';
    if (remaining.imminent) return '马上';
    return '待提醒';
  }

  function renderList() {
    const filtered = state.reminders.filter((item) => {
      if (state.filter === 'pending') return item.status === 'pending';
      if (state.filter === 'history') return item.status !== 'pending';
      return true;
    });
    const sorted = sortedReminders(filtered);
    elements.count.textContent = String(sorted.length);

    if (sorted.length === 0) {
      const history = state.filter === 'history';
      elements.list.innerHTML = `
        <div class="list-empty">
          <div>
            <div class="list-empty-icon">${icon(history ? 'check' : 'clock')}</div>
            <strong>${history ? '还没有已结束的提醒' : state.filter === 'all' ? '从这里安排你的时间' : '待提醒列表是空的'}</strong>
            <p>${history ? '完成或触发后的提醒会出现在这里。' : '新建一个提醒，到点后就不会错过。'}</p>
          </div>
        </div>`;
      return;
    }

    elements.list.innerHTML = sorted.map((reminder) => {
      const remaining = remainingTime(reminder.remindAt);
      const overdue = reminder.status === 'pending' && remaining.overdue;
      const host = getHost(reminder.url);
      const pending = reminder.status === 'pending';
      const stateLabel = reminderStateLabel(reminder, remaining);
      const repeatText = repeatLabel(reminder.repeat, reminder.repeatDays);

      return `
        <article class="reminder-item ${overdue ? 'is-overdue' : ''} is-${reminder.status}">
          <div class="reminder-main">
            <div class="reminder-title-row">
              <button class="reminder-title reminder-title-button" type="button" data-action="edit" data-id="${escapeHtml(reminder.id)}" title="编辑提醒">${escapeHtml(reminder.title)}</button>
              ${repeatText ? `<span class="repeat-badge">${escapeHtml(repeatText)}</span>` : ''}
              <span class="reminder-state">${stateLabel}</span>
            </div>
            <div class="reminder-details">
              <span>${icon('clock')}${escapeHtml(formatDateTime(reminder.remindAt))}</span>
              ${pending ? `<span class="remaining">${escapeHtml(remaining.text)}</span>` : ''}
              ${host ? `<span>${icon('link')}${escapeHtml(host)}</span>` : ''}
            </div>
          </div>
          <div class="reminder-actions">
            ${reminder.url ? `<button class="icon-button" type="button" data-action="open" data-id="${escapeHtml(reminder.id)}" aria-label="打开关联网页" title="打开网页">${icon('arrow')}</button>` : ''}
            <button class="icon-button" type="button" data-action="snooze" data-id="${escapeHtml(reminder.id)}" aria-label="稍后五分钟提醒" title="稍后 5 分钟">${icon('snooze')}</button>
            ${pending
              ? `<button class="icon-button" type="button" data-action="complete" data-id="${escapeHtml(reminder.id)}" aria-label="标记完成" title="标记完成">${icon('check')}</button>`
              : `<button class="icon-button" type="button" data-action="edit" data-id="${escapeHtml(reminder.id)}" aria-label="重新安排" title="重新安排">${icon('clock')}</button>`}
            <button class="icon-button" type="button" data-action="edit" data-id="${escapeHtml(reminder.id)}" aria-label="编辑提醒" title="编辑">${icon('edit')}</button>
            <button class="icon-button danger" type="button" data-action="delete" data-id="${escapeHtml(reminder.id)}" aria-label="删除提醒" title="删除">${icon('trash')}</button>
          </div>
        </article>`;
    }).join('');
  }

  function render() {
    renderNext();
    renderList();
    document.querySelectorAll('.filter-button').forEach((button) => {
      const active = button.dataset.filter === state.filter;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', String(active));
    });
    updateClock();
  }

  function updateClock() {
    const now = new Date();
    document.getElementById('footer-clock').textContent = new Intl.DateTimeFormat('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }).format(now);

    const next = state.reminders.find((item) => item.id === state.nextReminderId);
    if (!next || next.status !== 'pending') return;

    const remaining = remainingTime(next.remindAt, now.getTime());
    const value = document.getElementById('countdown-value');
    const status = document.getElementById('next-status');
    if (!value || !status) return;

    value.textContent = remaining.text;
    value.classList.toggle('is-overdue', remaining.overdue);
    status.textContent = remaining.overdue ? '已过时' : remaining.imminent ? '马上提醒' : '已安排';
    status.classList.toggle('is-overdue', remaining.overdue);
    status.classList.toggle('is-live', !remaining.overdue);
  }

  async function persistReminders(reminders) {
    await chrome.storage.local.set({ [REMINDERS_KEY]: reminders });
    await chrome.runtime.sendMessage({ type: 'RESCHEDULE_ALL' }).catch(() => {});
  }

  function selectedRepeatDays() {
    return [...document.querySelectorAll('[data-repeat-day]')]
      .filter((button) => button.getAttribute('aria-pressed') === 'true')
      .map((button) => Number(button.dataset.repeatDay))
      .sort((a, b) => a - b);
  }

  function setSelectedRepeatDays(days) {
    const selected = new Set(days);
    document.querySelectorAll('[data-repeat-day]').forEach((button) => {
      button.setAttribute('aria-pressed', String(selected.has(Number(button.dataset.repeatDay))));
    });
  }

  function updateRepeatControls() {
    const weekly = elements.repeatSelect.value === 'weekly';
    elements.repeatDaysField.hidden = !weekly;

    const days = selectedRepeatDays();
    elements.repeatSummary.textContent = weekly
      ? days.length > 0 ? `已选：${repeatLabel('weekly', days)}` : '请至少选择一个星期'
      : '';
    elements.repeatSummary.classList.toggle('is-invalid', weekly && days.length === 0);
  }

  function openDialog(reminder) {
    elements.form.reset();
    elements.formError.textContent = '';
    document.getElementById('reminder-id').value = reminder?.id ?? '';
    document.getElementById('reminder-title').value = reminder?.title ?? '';
    document.getElementById('reminder-time').value = reminder
      ? toLocalInputValue(reminder.remindAt)
      : toLocalInputValue(Date.now() + 5 * 60_000);
    document.getElementById('reminder-url').value = reminder?.url ?? '';
    elements.repeatSelect.value = ['daily', 'weekly'].includes(reminder?.repeat) ? reminder.repeat : 'none';
    setSelectedRepeatDays(reminder?.repeat === 'weekly' ? reminder.repeatDays : []);
    updateRepeatControls();
    document.getElementById('dialog-title').textContent = reminder ? '编辑提醒' : '新建提醒';
    document.querySelector('.dialog-header .card-index').textContent = reminder ? 'EDIT SIGNAL' : 'NEW SIGNAL';
    elements.dialog.showModal();
    setTimeout(() => document.getElementById('reminder-title').focus(), 50);
  }

  function closeDialog() {
    elements.dialog.close();
  }

  async function saveReminder(event) {
    event.preventDefault();
    elements.formError.textContent = '';

    const id = document.getElementById('reminder-id').value;
    const title = document.getElementById('reminder-title').value;
    const remindAt = document.getElementById('reminder-time').value;
    const url = document.getElementById('reminder-url').value;
    const repeat = elements.repeatSelect.value;
    const repeatDays = selectedRepeatDays();
    const requestedAt = new Date(remindAt);
    const existing = state.reminders.find((item) => item.id === id);

    if (!remindAt || Number.isNaN(requestedAt.getTime())) {
      elements.formError.textContent = '请选择有效的提醒时间。';
      return;
    }

    if (repeat === 'weekly' && repeatDays.length === 0) {
      elements.formError.textContent = '请至少选择一个每周重复日。';
      updateRepeatControls();
      return;
    }

    if (repeat === 'none' && requestedAt.getTime() <= Date.now() + 30_000) {
      elements.formError.textContent = '提醒时间至少要晚于现在 30 秒。';
      return;
    }

    try {
      const reminder = normalizeReminder({
        id,
        title,
        remindAt: requestedAt.toISOString(),
        url,
        repeat,
        repeatDays,
        status: 'pending',
        createdAt: existing?.createdAt,
        firedAt: null
      });
      const reminders = existing
        ? state.reminders.map((item) => item.id === id ? reminder : item)
        : [...state.reminders, reminder];

      await persistReminders(reminders);
      await loadData();
      closeDialog();
      render();
      showToast(existing ? '提醒已更新' : '提醒已创建');
    } catch (error) {
      elements.formError.textContent = error.message;
    }
  }

  async function createDailySalesReminders() {
    const reminders = [...state.reminders];
    const slots = ['10:00:00', '15:00:00'];

    for (const repeatTime of slots) {
      const remindAt = nextDailyAt(repeatTime);
      const existingIndex = reminders.findIndex((item) =>
        item.status === 'pending'
        && item.title === '服务器秒杀'
        && (item.repeatTime === repeatTime || (item.repeat !== 'daily' && toLocalTime(item.remindAt) === repeatTime))
      );
      const existing = existingIndex >= 0 ? reminders[existingIndex] : null;
      const reminder = normalizeReminder({
        ...existing,
        title: '服务器秒杀',
        remindAt,
        repeat: 'daily',
        status: 'pending',
        firedAt: null
      });

      if (existingIndex >= 0) reminders[existingIndex] = reminder;
      else reminders.push(reminder);
    }

    await persistReminders(reminders);
    if (elements.dialog.open) closeDialog();
    state.filter = 'pending';
    await loadData();
    render();
    showToast('已设置每天 10:00 和 15:00 秒杀提醒');
  }

  async function snoozeReminder(id) {
    const reminder = state.reminders.find((item) => item.id === id);
    if (!reminder) return;
    const updated = {
      ...reminder,
      status: 'pending',
      remindAt: new Date(Date.now() + 5 * 60_000).toISOString(),
      firedAt: null,
      updatedAt: new Date().toISOString()
    };
    await persistReminders(state.reminders.map((item) => item.id === id ? updated : item));
    await loadData();
    render();
    showToast('已延后 5 分钟');
  }

  async function completeReminder(id) {
    const reminders = state.reminders.map((item) =>
      item.id === id
        ? { ...item, status: 'done', firedAt: null, updatedAt: new Date().toISOString() }
        : item
    );
    await persistReminders(reminders);
    await loadData();
    render();
    showToast('已标记完成');
  }

  async function deleteReminder(id) {
    const reminder = state.reminders.find((item) => item.id === id);
    if (!reminder || !confirm(`删除“${reminder.title}”？此操作无法撤销。`)) return;

    await chrome.alarms.clear(`due-reminder:${id}`);
    await chrome.notifications.clear(`due-reminder:${id}`).catch(() => {});
    await persistReminders(state.reminders.filter((item) => item.id !== id));
    await loadData();
    render();
    showToast('提醒已删除');
  }

  function openUrl(url) {
    if (!url) return;
    chrome.tabs.create({ url }).catch(() => showToast('网页打开失败，请检查链接'));
  }

  async function requestPermission() {
    if (state.permission === 'granted') {
      sendTestNotification();
      return;
    }

    if (state.permission === 'denied') {
      chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` })
        .catch(() => showToast('请打开 chrome://extensions，进入「到点」的详细信息设置通知'));
      return;
    }

    try {
      state.permission = await Notification.requestPermission();
      renderPermission();
      if (state.permission === 'granted') {
        await chrome.runtime.sendMessage({ type: 'RESCHEDULE_ALL' }).catch(() => {});
        showToast('系统通知已开启');
      } else {
        showToast('未获得通知权限，可在浏览器设置中修改');
      }
    } catch {
      showToast('请在 Chrome 扩展程序页面允许通知');
    }
  }

  async function sendTestNotification() {
    if (state.permission !== 'granted') {
      showToast('请先允许系统通知');
      return;
    }

    try {
      await chrome.notifications.create(`due-test:${Date.now()}`, {
        type: 'basic',
        iconUrl: 'icons/icon128.png',
        title: '到点测试',
        message: '系统通知已正常工作。关键时刻记得保持 Chrome 运行。',
        contextMessage: '到点 · Due',
        priority: 2
      });
      if (state.settings.sound) {
        await chrome.runtime.sendMessage({ type: 'TEST_SOUND' });
      }
      showToast('测试提醒已发送');
    } catch (error) {
      showToast(`测试失败：${error.message}`);
    }
  }

  function bindEvents() {
    document.getElementById('add-button').addEventListener('click', () => openDialog());
    document.getElementById('dialog-close').addEventListener('click', closeDialog);
    document.getElementById('cancel-button').addEventListener('click', closeDialog);
    elements.form.addEventListener('submit', saveReminder);

    elements.dialog.addEventListener('click', (event) => {
      if (event.target === elements.dialog) {
        const bounds = elements.dialog.getBoundingClientRect();
        const inside = event.clientX >= bounds.left && event.clientX <= bounds.right
          && event.clientY >= bounds.top && event.clientY <= bounds.bottom;
        if (!inside) closeDialog();
      }
    });

    document.querySelectorAll('[data-preset]').forEach((button) => {
      button.addEventListener('click', () => {
        document.getElementById('reminder-title').value = button.dataset.preset;
        document.getElementById('reminder-title').focus();
      });
    });

    elements.repeatSelect.addEventListener('change', () => {
      elements.formError.textContent = '';
      updateRepeatControls();
    });

    document.querySelectorAll('[data-repeat-day]').forEach((button) => {
      button.addEventListener('click', () => {
        elements.formError.textContent = '';
        button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true'));
        updateRepeatControls();
      });
    });

    document.querySelectorAll('[data-repeat-preset]').forEach((button) => {
      button.addEventListener('click', () => {
        elements.formError.textContent = '';
        setSelectedRepeatDays(button.dataset.repeatPreset === 'workdays' ? [1, 2, 3, 4, 5] : []);
        updateRepeatControls();
      });
    });

    document.querySelectorAll('.filter-button').forEach((button) => {
      button.addEventListener('click', () => {
        state.filter = button.dataset.filter;
        renderList();
        document.querySelectorAll('.filter-button').forEach((item) => {
          const active = item === button;
          item.classList.toggle('is-active', active);
          item.setAttribute('aria-selected', String(active));
        });
      });
    });

    document.getElementById('dashboard-button').addEventListener('click', () => {
      chrome.runtime.openOptionsPage().catch(() => showToast('管理页打开失败'));
    });
    document.getElementById('popup-settings-button').addEventListener('click', () => {
      chrome.runtime.openOptionsPage().catch(() => showToast('提醒设置打开失败'));
    });

    elements.permissionButton.addEventListener('click', requestPermission);
    elements.popupPermissionButton.addEventListener('click', requestPermission);
    document.getElementById('test-button').addEventListener('click', sendTestNotification);
    elements.soundToggle.addEventListener('change', async () => {
      state.settings.sound = elements.soundToggle.checked;
      await chrome.storage.local.set({ [SETTINGS_KEY]: state.settings });
      showToast(state.settings.sound ? '提示音已开启' : '提示音已关闭');
      if (state.settings.sound) {
        chrome.runtime.sendMessage({ type: 'TEST_SOUND' }).then(() => showToast('提示音已开启，可试听')).catch(() => {});
      }
    });

    document.addEventListener('click', async (event) => {
      const quickCreateButton = event.target.closest('[data-quick-create="daily-two"]');
      if (quickCreateButton) {
        createDailySalesReminders();
        return;
      }

      const dialogButton = event.target.closest('[data-open-dialog]');
      if (dialogButton) {
        openDialog();
        return;
      }

      const heroButton = event.target.closest('[data-hero-action]');
      if (heroButton && state.nextReminderId) {
        const action = heroButton.dataset.heroAction;
        if (action === 'open') openUrl(heroButton.dataset.url);
        if (action === 'snooze') snoozeReminder(state.nextReminderId);
        if (action === 'complete') completeReminder(state.nextReminderId);
        return;
      }

      const actionButton = event.target.closest('[data-action]');
      if (!actionButton) return;
      const id = actionButton.dataset.id;
      const action = actionButton.dataset.action;

      if (action === 'edit') openDialog(state.reminders.find((item) => item.id === id));
      if (action === 'open') openUrl(state.reminders.find((item) => item.id === id)?.url);
      if (action === 'snooze') snoozeReminder(id);
      if (action === 'complete') completeReminder(id);
      if (action === 'delete') deleteReminder(id);
    });

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local' || (!changes[REMINDERS_KEY] && !changes[SETTINGS_KEY])) return;
      loadData().then(render).catch((error) => showToast(error.message));
    });
  }

  async function init() {
    document.body.dataset.view = isPopup ? 'popup' : 'dashboard';
    document.getElementById('timezone-label').textContent = `${Intl.DateTimeFormat().resolvedOptions().timeZone} · UTC${-new Date().getTimezoneOffset() / 60 >= 0 ? '+' : ''}${-new Date().getTimezoneOffset() / 60}`;

    if (!globalThis.chrome?.runtime?.id) {
      elements.nextContent.innerHTML = '<div class="list-empty"><div><strong>请在 Chrome 中加载此扩展</strong><p>打开 chrome://extensions，开启开发者模式并加载已解压的扩展程序。</p></div></div>';
      return;
    }

    await loadData();
    bindEvents();
    await refreshPermission();
    render();
    setInterval(updateClock, 1000);
  }

  init().catch((error) => {
    console.error(error);
    showToast(`初始化失败：${error.message}`);
  });
})();
