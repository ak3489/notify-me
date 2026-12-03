(() => {
  const REMINDERS_KEY = 'reminders';
  const SETTINGS_KEY = 'settings';
  const STATUSES = new Set(['pending', 'done', 'fired']);
  const REPEAT_TYPES = new Set(['none', 'daily', 'weekly']);
  const WEEKDAY_NAMES = ['', '一', '二', '三', '四', '五', '六', '日'];

  function createId() {
    return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function normalizeUrl(value) {
    const input = String(value ?? '').trim();
    if (!input) return '';

    let url;
    try {
      url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
    } catch {
      throw new Error('请输入有效的网页链接，例如 https://example.com');
    }

    if (!['http:', 'https:'].includes(url.protocol)) {
      throw new Error('只支持 http 或 https 网页链接');
    }
    return url.href;
  }

  function normalizeRepeatDays(value) {
    if (!Array.isArray(value)) return [];
    return [...new Set(value.map(Number).filter((day) => Number.isInteger(day) && day >= 1 && day <= 7))]
      .sort((a, b) => a - b);
  }

  function toIsoWeekday(date) {
    return date.getDay() || 7;
  }

  function normalizeReminder(input) {
    const title = String(input.title ?? '').trim();
    const requestedAt = new Date(input.remindAt);
    if (!title) throw new Error('请填写提醒事项');
    if (!input.remindAt || Number.isNaN(requestedAt.getTime())) throw new Error('请选择有效的提醒时间');

    const repeat = REPEAT_TYPES.has(input.repeat) ? input.repeat : 'none';
    const repeatDays = repeat === 'weekly' ? normalizeRepeatDays(input.repeatDays) : [];
    if (repeat === 'weekly' && repeatDays.length === 0) {
      throw new Error('请至少选择一个每周重复日');
    }

    const repeatTime = repeat === 'none' ? null : toLocalTime(requestedAt);
    const initialAt = repeat === 'none'
      ? requestedAt
      : nextRepeatAt(repeat, repeatDays, repeatTime, Math.max(requestedAt.getTime(), Date.now()) - 1000);

    return {
      id: String(input.id || createId()),
      title,
      url: normalizeUrl(input.url),
      remindAt: new Date(initialAt || requestedAt).toISOString(),
      repeat,
      repeatDays,
      repeatTime,
      status: STATUSES.has(input.status) ? input.status : 'pending',
      createdAt: input.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      firedAt: input.firedAt || null
    };
  }

  function toLocalInputValue(date) {
    const local = new Date(date);
    const offset = local.getTimezoneOffset() * 60_000;
    return new Date(local.getTime() - offset).toISOString().slice(0, 19);
  }

  function toLocalTime(date) {
    const local = new Date(date);
    return [local.getHours(), local.getMinutes(), local.getSeconds()]
      .map((value) => String(value).padStart(2, '0'))
      .join(':');
  }

  function nextDailyAt(time, now = Date.now()) {
    const [hours, minutes, seconds] = String(time).split(':').map(Number);
    const next = new Date(now);
    next.setHours(hours, minutes, seconds, 0);
    if (next.getTime() <= now) next.setDate(next.getDate() + 1);
    return next.toISOString();
  }

  function nextRepeatAt(repeat, repeatDays, time, from = Date.now()) {
    const [hours, minutes, seconds] = String(time).split(':').map(Number);
    const days = normalizeRepeatDays(repeatDays);
    const start = new Date(from);

    for (let offset = 0; offset <= 7; offset += 1) {
      const candidate = new Date(start);
      candidate.setDate(start.getDate() + offset);
      candidate.setHours(hours, minutes, seconds, 0);
      if (candidate.getTime() <= from) continue;
      if (repeat === 'daily' || days.includes(toIsoWeekday(candidate))) {
        return candidate.toISOString();
      }
    }
    return null;
  }

  function repeatLabel(repeat, repeatDays) {
    if (repeat === 'daily') return '每天';
    if (repeat !== 'weekly') return '';

    const days = normalizeRepeatDays(repeatDays);
    if (days.length === 0) return '每周';
    if (days.join(',') === '1,2,3,4,5') return '工作日';
    return `每周${days.map((day) => WEEKDAY_NAMES[day]).join('、')}`;
  }

  function formatDateTime(value) {
    return new Intl.DateTimeFormat('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(new Date(value));
  }

  function getHost(url) {
    if (!url) return '';
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return '';
    }
  }

  globalThis.ReminderUtils = {
    REMINDERS_KEY,
    SETTINGS_KEY,
    createId,
    normalizeUrl,
    normalizeReminder,
    normalizeRepeatDays,
    toIsoWeekday,
    toLocalInputValue,
    toLocalTime,
    nextDailyAt,
    nextRepeatAt,
    repeatLabel,
    formatDateTime,
    getHost
  };
})();
