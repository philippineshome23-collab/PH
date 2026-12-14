const playButton = document.querySelector("#play-button");
const playerStatus = document.querySelector("#player-status");
const decks = [new Audio(), new Audio()];
decks.forEach((deck) => {
  deck.preload = "auto";
});

const CROSSFADE_MS = 8_000;
let stationState = null;
let currentTrackKey = null;
let activeDeck = 0;
let listenerOptedIn = false;
let playing = false;
let loadingTrackKey = null;
let advanceRequestedKey = null;
let lastAdvanceAttemptAt = 0;
let advanceInFlight = null;
let fadeFrame = null;
let statePollTimer = null;
let scheduleTimer = null;

function localSchedule() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila",
    weekday: "short",
    hour: "numeric",
    hourCycle: "h23"
  }).formatToParts(new Date());
  const weekday = parts.find((part) => part.type === "weekday")?.value;
  const hour = Number(parts.find((part) => part.type === "hour")?.value);

  if (hour >= 1 && hour < 4) return { onAir: false, key: "off" };
  if (weekday === "Sun" && hour >= 4 && hour < 9) return { onAir: true, key: "sunday-filipino" };
  if (hour >= 16 && hour < 20) return { onAir: true, key: "disco" };
  if (hour >= 20 || hour < 1) return { onAir: true, key: "love-evening" };
  return { onAir: true, key: "love-daytime" };
}

function trackKey(state) {
  const startedAt = state?.started_at ? Date.parse(state.started_at) : NaN;
  return state?.track_id && Number.isFinite(startedAt)
    ? `${state.track_id}|${startedAt}`
    : null;
}

function setPlaying(value) {
  playing = value;
  playButton.setAttribute("aria-pressed", String(value));
  playButton.setAttribute("aria-label", value ? "Pause radio" : "Play radio");
  playButton.firstElementChild.textContent = value ? "Ⅱ" : "▶";
}

function reportError(error) {
  console.error("107.1 YS FM:", error);
  playerStatus.textContent = "The radio could not connect.";
  window.alert(error.message || "The radio could not connect. Please try again.");
}

function pauseAudio() {
  if (fadeFrame !== null) cancelAnimationFrame(fadeFrame);
  fadeFrame = null;
  if (loadingTrackKey) {
    currentTrackKey = null;
    loadingTrackKey = null;
  }
  decks.forEach((deck) => deck.pause());
  decks[activeDeck].volume = 1;
  setPlaying(false);
}

async function fetchState() {
  const response = await fetch("/api/state", { cache: "no-store" });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Could not load station state.");
  return data;
}

async function requestNext(expectedState, force = false) {
  const key = trackKey(expectedState) || "empty";
  if (advanceInFlight) return advanceInFlight;
  if (
    !force &&
    advanceRequestedKey === key &&
    Date.now() - lastAdvanceAttemptAt < 15_000
  ) return;
  advanceRequestedKey = key;
  lastAdvanceAttemptAt = Date.now();
  advanceInFlight = (async () => {
    try {
      const response = await fetch("/api/next", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expected_track_id: expectedState?.track_id || null,
          expected_started_at: expectedState?.started_at || null
        })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not find the next recording.");
      await receiveState(data);
    } catch (error) {
      if (listenerOptedIn) reportError(error);
    } finally {
      advanceInFlight = null;
    }
  })();
  return advanceInFlight;
}

function bindTrackEvents(deck, key, state) {
  deck.ontimeupdate = () => {
    if (!listenerOptedIn || currentTrackKey !== key || !Number.isFinite(deck.duration)) return;
    if (deck.duration - deck.currentTime <= CROSSFADE_MS / 1000) {
      requestNext(state);
    }
  };
  deck.onended = () => {
    if (listenerOptedIn && currentTrackKey === key) requestNext(state, true);
  };
  deck.onerror = () => {
    if (listenerOptedIn && currentTrackKey === key) {
      reportError(new Error("The shared recording could not be played."));
    }
  };
}

function waitForMetadata(deck) {
  if (deck.readyState >= HTMLMediaElement.HAVE_METADATA) return Promise.resolve();
  return new Promise((resolve, reject) => {
    deck.addEventListener("loadedmetadata", resolve, { once: true });
    deck.addEventListener("error", () => reject(new Error("The recording could not be loaded.")), { once: true });
  });
}

async function playStationTrack(state) {
  const key = trackKey(state);
  if (!key || !state.audio_url || !listenerOptedIn) return;
  if (key === currentTrackKey) {
    if (loadingTrackKey === key) return;
    const currentDeck = decks[activeDeck];
    if (currentDeck.paused) {
      currentDeck.volume = 1;
      await currentDeck.play();
      setPlaying(true);
    }
    return;
  }

  const oldDeck = decks[activeDeck];
  const hadPreviousTrack = Boolean(currentTrackKey && !oldDeck.paused);
  const nextDeckIndex = 1 - activeDeck;
  const nextDeck = decks[nextDeckIndex];
  nextDeck.pause();
  nextDeck.removeAttribute("src");
  nextDeck.load();
  nextDeck.src = state.audio_url;
  nextDeck.volume = hadPreviousTrack ? 0 : 1;
  bindTrackEvents(nextDeck, key, state);

  stationState = state;
  currentTrackKey = key;
  loadingTrackKey = key;
  advanceRequestedKey = null;

  try {
    await waitForMetadata(nextDeck);
    if (!listenerOptedIn || currentTrackKey !== key) return;

    const elapsed = Math.max(0, (Date.now() - Date.parse(state.started_at)) / 1000);
    if (Number.isFinite(nextDeck.duration) && elapsed >= nextDeck.duration) {
      await requestNext(state);
      return;
    }
    if (Number.isFinite(nextDeck.duration)) {
      nextDeck.currentTime = Math.min(elapsed, Math.max(0, nextDeck.duration - 0.25));
    }
    await nextDeck.play();
    activeDeck = nextDeckIndex;
    setPlaying(true);

    if (!hadPreviousTrack) {
      oldDeck.pause();
      oldDeck.removeAttribute("src");
      oldDeck.load();
      nextDeck.volume = 1;
      return;
    }

    const fadeDuration = Math.max(
      250,
      Math.min(CROSSFADE_MS, Number.isFinite(oldDeck.duration)
        ? Math.max(250, (oldDeck.duration - oldDeck.currentTime) * 1000)
        : CROSSFADE_MS)
    );
    const oldVolume = oldDeck.volume;
    const started = performance.now();
    const fade = (now) => {
      const progress = Math.min(1, (now - started) / fadeDuration);
      oldDeck.volume = oldVolume * (1 - progress);
      nextDeck.volume = progress;
      if (progress < 1) {
        fadeFrame = requestAnimationFrame(fade);
        return;
      }
      oldDeck.pause();
      oldDeck.removeAttribute("src");
      oldDeck.load();
      nextDeck.volume = 1;
      fadeFrame = null;
    };
    if (fadeFrame !== null) cancelAnimationFrame(fadeFrame);
    fadeFrame = requestAnimationFrame(fade);
  } finally {
    if (loadingTrackKey === key) loadingTrackKey = null;
  }
}

async function receiveState(state) {
  stationState = state;
  if (!localSchedule().onAir || state.is_on_air === false) {
    pauseAudio();
    return;
  }
  if (listenerOptedIn && state.track_id) {
    await playStationTrack(state);
  }
}

async function startListening() {
  const schedule = localSchedule();
  if (!schedule.onAir) {
    window.alert("The station is signed off until 4 AM Manila time.");
    return;
  }
  listenerOptedIn = true;
  try {
    stationState = await fetchState();
    if (!stationState.track_id || stationState.schedule_key !== schedule.key) {
      await requestNext(stationState);
    } else {
      await receiveState(stationState);
    }
    playerStatus.textContent = "";
  } catch (error) {
    listenerOptedIn = false;
    setPlaying(false);
    reportError(error);
  }
}

playButton.addEventListener("click", () => {
  if (playing) {
    listenerOptedIn = false;
    pauseAudio();
  } else {
    startListening().catch(reportError);
  }
});

function checkSchedule() {
  if (!listenerOptedIn || !stationState) return;
  const schedule = localSchedule();
  if (!schedule.onAir) {
    pauseAudio();
    return;
  }
  if (stationState.schedule_key !== schedule.key) {
    requestNext(stationState);
  } else if (!playing && stationState.track_id) {
    playStationTrack(stationState).catch(reportError);
  }
}

function stopStatePolling() {
  if (statePollTimer !== null) {
    window.clearInterval(statePollTimer);
    statePollTimer = null;
  }
}

function startStatePolling() {
  if (statePollTimer !== null) return;
  statePollTimer = window.setInterval(async () => {
    try {
      const state = await fetchState();
      if (
        trackKey(state) !== trackKey(stationState) ||
        state.is_on_air !== stationState?.is_on_air ||
        state.current_schedule !== stationState?.current_schedule
      ) {
        const schedule = localSchedule();
        if (listenerOptedIn && schedule.onAir && state.schedule_key !== schedule.key) {
          stationState = state;
          await requestNext(state);
        } else {
          await receiveState(state);
        }
      }
    } catch (error) {
      console.warn("Could not refresh station state.", error);
    }
  }, 5_000);
}

async function initialize() {
  try {
    stationState = await fetchState();
    startStatePolling();
    scheduleTimer = window.setInterval(checkSchedule, 30_000);
  } catch (error) {
    console.error("107.1 YS FM initialization failed:", error);
    playButton.disabled = true;
    playButton.setAttribute("aria-label", "Radio setup is required");
  }
}

window.addEventListener("pagehide", () => {
  stopStatePolling();
  if (scheduleTimer !== null) window.clearInterval(scheduleTimer);
  pauseAudio();
});
initialize();
