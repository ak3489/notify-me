importScripts('common.js');

const { REMINDERS_KEY, SETTINGS_KEY } = ReminderUtils;
const ALARM_PREFIX = 'due-reminder:';
const NOTIFICATION_PREFIX = 'due-reminder:';
const SNOOZE_MINUTES = 5;

function alarmName(id) {
  return `${ALARM_PREFIX}${id}`;
}

async function getStoredData() {
  const data = await chrome.storage.local.get([REMINDERS_KEY, SETTINGS_KEY]);
  return {
    reminders: Array.isArray(data[REMINDERS_KEY]) ? data[REMINDERS_KEY] : [],
    settings: { sound: true, ...data[SETTINGS_KEY] }
  };
}

async function updateBadge() {
  const { reminders } = await getStoredData();
  const count = reminders.filter((item) => item.status === 'pending').length;
  await chrome.action.setBadgeBackgroundColor({ color: '#d8ff63' });
  await chrome.action.setBadgeTextColor({ color: '#11140f' });
  await chrome.action.setBadgeText({ text: count > 0 ? (count > 9 ? '9+' : String(count)) : '' });
  await chrome.action.setTitle({
    title: count > 0 ? `到点 · ${count} 条待提醒` : '到点 · Due'
  });
}

async function scheduleReminder(reminder) {
  if (reminder.status !== 'pending') {
    await chrome.alarms.clear(alarmName(reminder.id));
    return;
  }

  const remindTime = new Date(reminder.remindAt).getTime();
  await chrome.alarms.create(alarmName(reminder.id), {
    when: Math.max(remindTime, Date.now() + 500)
  });
}

async function reschedulePendingReminders() {
  const { reminders } = await getStoredData();
  const pendingIds = new Set(
    reminders.filter((item) => item.status === 'pending').map((item) => alarmName(item.id))
  );
  const alarms = await chrome.alarms.getAll();

  await Promise.all(
    alarms
      .filter((alarm) => alarm.name.startsWith(ALARM_PREFIX) && !pendingIds.has(alarm.name))
      .map((alarm) => chrome.alarms.clear(alarm.name))
  );
  await Promise.all(reminders.filter((item) => item.status === 'pending').map(scheduleReminder));
  await updateBadge();
}

async function playSound() {
  const { settings } = await getStoredData();
  if (!settings.sound) return;

  const existingContexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [chrome.runtime.getURL('offscreen.html')]
  });

  if (existingContexts.length === 0) {
    await chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['AUDIO_PLAYBACK'],
      justification: '播放到期提醒音'
    });
  }

  await chrome.runtime.sendMessage({ type: 'PLAY_SOUND' });
}

async function saveReminders(reminders) {
  await chrome.storage.local.set({ [REMINDERS_KEY]: reminders });
  await updateBadge();
}

async function completeReminder(id) {
  const { reminders } = await getStoredData();
  await saveReminders(
    reminders.map((item) =>
      item.id === id
        ? { ...item, status: 'done', updatedAt: new Date().toISOString(), firedAt: null }
        : item
    )
  );
  await chrome.alarms.clear(alarmName(id));
}

async function snoozeReminder(id) {
  const { reminders } = await getStoredData();
  const remindAt = new Date(Date.now() + SNOOZE_MINUTES * 60_000).toISOString();
  let updated;

  await saveReminders(
    reminders.map((item) => {
      if (item.id !== id) return item;
      updated = { ...item, status: 'pending', remindAt, updatedAt: new Date().toISOString() };
      return updated;
    })
  );

  if (updated) await scheduleReminder(updated);
}

async function fireReminder(id) {
  const { reminders, settings } = await getStoredData();
  const reminder = reminders.find((item) => item.id === id);
  if (!reminder || reminder.status !== 'pending') return;

  const remindTime = new Date(reminder.remindAt).getTime();
  if (remindTime > Date.now() + 1500) {
    await scheduleReminder(reminder);
    return;
  }

  const firedAt = new Date().toISOString();
  const recurring = reminder.repeat === 'daily' || reminder.repeat === 'weekly';
  const repeatTime = recurring
    ? reminder.repeatTime || ReminderUtils.toLocalTime(reminder.remindAt)
    : null;
  const repeatLabel = repeatTime
    ? ReminderUtils.repeatLabel(reminder.repeat, reminder.repeatDays)
    : '';
  const nextRemindAt = repeatTime
    ? ReminderUtils.nextRepeatAt(reminder.repeat, reminder.repeatDays, repeatTime)
    : null;
  const buttons = reminder.url
    ? [{ title: '打开网页' }, { title: '稍后 5 分钟' }]
    : [{ title: '标记完成' }, { title: '稍后 5 分钟' }];

  try {
    await chrome.notifications.create(`${NOTIFICATION_PREFIX}${id}`, {
      type: 'basic',
      iconUrl: 'icons/icon128.png',
      title: `到点了 · ${reminder.title}`,
      message: nextRemindAt
        ? `${repeatLabel} · 下次 ${ReminderUtils.formatDateTime(nextRemindAt)}`
        : `计划时间 ${ReminderUtils.formatDateTime(reminder.remindAt)}`,
      contextMessage: nextRemindAt ? `${repeatLabel}提醒` : '到点 · Due',
      priority: 2,
      requireInteraction: true,
      buttons
    });
  } catch (error) {
    console.warn('系统通知未发送，请检查浏览器通知权限。', error);
    return;
  }

  let updatedReminder;
  await saveReminders(
    reminders.map((item) => {
      if (item.id !== id) return item;
      updatedReminder = nextRemindAt
        ? { ...item, remindAt: nextRemindAt, firedAt, updatedAt: firedAt }
        : { ...item, status: 'fired', firedAt, updatedAt: firedAt };
      return updatedReminder;
    })
  );

  if (nextRemindAt) {
    await scheduleReminder(updatedReminder);
  } else {
    await chrome.alarms.clear(alarmName(id));
  }

  if (settings.sound) {
    try {
      await playSound();
    } catch (error) {
      console.warn('提示音播放失败。', error);
    }
  }
}

chrome.runtime.onInstalled.addListener(reschedulePendingReminders);
chrome.runtime.onStartup.addListener(reschedulePendingReminders);

chrome.alarms.onAlarm.addListener((alarm) => {
  if (!alarm.name.startsWith(ALARM_PREFIX)) return;
  const id = alarm.name.slice(ALARM_PREFIX.length);
  fireReminder(id).catch((error) => console.error('处理到期提醒失败。', error));
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local' || !changes[REMINDERS_KEY]) return;

  const reminders = changes[REMINDERS_KEY].newValue ?? [];
  Promise.all(reminders.map(scheduleReminder))
    .then(updateBadge)
    .catch((error) => console.error('同步提醒失败。', error));
});

chrome.notifications.onClicked.addListener(async (notificationId) => {
  if (!notificationId.startsWith(NOTIFICATION_PREFIX)) return;
  const id = notificationId.slice(NOTIFICATION_PREFIX.length);
  const { reminders } = await getStoredData();
  const reminder = reminders.find((item) => item.id === id);

  if (reminder?.url) {
    await chrome.tabs.create({ url: reminder.url });
  } else {
    await chrome.runtime.openOptionsPage();
  }
});

chrome.notifications.onButtonClicked.addListener(async (notificationId, buttonIndex) => {
  if (!notificationId.startsWith(NOTIFICATION_PREFIX)) return;
  const id = notificationId.slice(NOTIFICATION_PREFIX.length);
  const { reminders } = await getStoredData();
  const reminder = reminders.find((item) => item.id === id);
  if (!reminder) return;

  if (buttonIndex === 1) {
    await snoozeReminder(id);
    await chrome.notifications.clear(notificationId);
    return;
  }

  if (reminder.url) {
    await chrome.tabs.create({ url: reminder.url });
    await chrome.notifications.clear(notificationId);
  } else {
    await completeReminder(id);
    await chrome.notifications.clear(notificationId);
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'TEST_SOUND') {
    playSound()
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  if (message?.type === 'RESCHEDULE_ALL') {
    reschedulePendingReminders()
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  return false;
});

reschedulePendingReminders().catch((error) => console.error('初始化提醒失败。', error));
