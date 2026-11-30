let audioContext;

async function playChime() {
  audioContext ??= new AudioContext();
  await audioContext.resume();

  const start = audioContext.currentTime + 0.03;
  const notes = [880, 1174.66, 880];

  notes.forEach((frequency, index) => {
    const noteStart = start + index * 0.3;
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();

    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(frequency, noteStart);
    gain.gain.setValueAtTime(0.0001, noteStart);
    gain.gain.exponentialRampToValueAtTime(0.32, noteStart + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, noteStart + 0.22);

    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start(noteStart);
    oscillator.stop(noteStart + 0.24);
  });
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!['PLAY_SOUND', 'TEST_SOUND'].includes(message?.type)) return false;

  playChime()
    .then(() => sendResponse({ ok: true }))
    .catch((error) => sendResponse({ ok: false, error: error.message }));
  return true;
});
