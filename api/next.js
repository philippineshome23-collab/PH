const { randomUUID } = require("node:crypto");
const {
  findCandidates,
  getSchedule,
  sendError,
  sendJson,
  supabaseRequest
} = require("../lib/server");

function parseBody(body) {
  if (body && typeof body === "object") return body;
  if (typeof body === "string") {
    try {
      return JSON.parse(body);
    } catch {
      return null;
    }
  }
  return null;
}

function matchesExpected(state, trackId, startedAt) {
  const expectedTime = startedAt ? Date.parse(startedAt) : null;
  const actualTime = state.started_at ? Date.parse(state.started_at) : null;
  return state.track_id === trackId &&
    actualTime === expectedTime;
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  const body = parseBody(req.body);
  const trackId = body?.expected_track_id ?? null;
  const startedAt = body?.expected_started_at ?? null;
  if (
    (trackId !== null && (typeof trackId !== "string" || trackId.length > 255)) ||
    (startedAt !== null && (typeof startedAt !== "string" || Number.isNaN(Date.parse(startedAt))))
  ) {
    return sendJson(res, 400, { error: "Invalid expected station state." });
  }

  let claimToken = null;
  try {
    const rows = await supabaseRequest("station_state?id=eq.main&select=*&limit=1");
    if (!rows.length) return sendJson(res, 404, { error: "Station state is not initialized." });
    const current = rows[0];
    if (!matchesExpected(current, trackId, startedAt)) {
      return sendJson(res, 200, current);
    }

    const schedule = getSchedule();
    if (!schedule.onAir) {
      return sendJson(res, 200, { ...current, is_on_air: false, current_schedule: schedule.key });
    }

    claimToken = randomUUID();
    const claimResponse = await supabaseRequest("rpc/claim_station_advance", {
      method: "POST",
      body: {
        p_expected_track_id: trackId,
        p_expected_started_at: startedAt,
        p_claim_token: claimToken
      }
    });
    const claim = Array.isArray(claimResponse) ? claimResponse[0] : claimResponse;
    if (!claim?.claimed) {
      claimToken = null;
      return sendJson(res, 200, claim?.state || current);
    }

    const candidates = (await findCandidates(schedule)).map((candidate) => ({
      ...candidate,
      schedule_key: schedule.key
    }));
    if (!candidates.length) {
      await supabaseRequest("rpc/release_station_advance", {
        method: "POST",
        body: { p_claim_token: claimToken }
      });
      claimToken = null;
      return sendJson(res, 503, { error: "No eligible Public Domain or CC0 recording was found." });
    }

    const result = await supabaseRequest("rpc/advance_station", {
      method: "POST",
      body: {
        p_candidates: candidates,
        p_expected_track_id: trackId,
        p_expected_started_at: startedAt,
        p_claim_token: claimToken
      }
    });
    await supabaseRequest("rpc/release_station_advance", {
      method: "POST",
      body: { p_claim_token: claimToken }
    });
    claimToken = null;
    const updated = Array.isArray(result) ? result[0] : result;
    if (!updated?.track_id) {
      return sendJson(res, 503, { error: "No eligible recording could be advanced." });
    }
    if (matchesExpected(updated, trackId, startedAt)) {
      return sendJson(res, 503, { error: "No eligible non-repeating recording could be found." });
    }
    return sendJson(res, 200, updated);
  } catch (error) {
    if (claimToken) {
      try {
        await supabaseRequest("rpc/release_station_advance", {
          method: "POST",
          body: { p_claim_token: claimToken }
        });
      } catch (releaseError) {
        console.error("Could not release station advance claim:", releaseError);
      }
    }
    if (error.message?.includes("Wikimedia Commons search failed")) {
      return sendJson(res, 502, { error: error.message });
    }
    return sendError(res, error);
  }
};
