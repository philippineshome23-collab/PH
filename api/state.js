const { getSchedule, getSql, getStationState, sendError, sendJson } = require("../lib/server");

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return sendJson(res, 405, { error: "Method not allowed." });
  }
  try {
    const state = await getStationState(getSql());
    if (!state) return sendJson(res, 404, { error: "Station state is not initialized." });
    const schedule = getSchedule();
    return sendJson(res, 200, {
      ...state,
      is_on_air: schedule.onAir,
      current_schedule: schedule.key
    });
  } catch (error) {
    return sendError(res, error);
  }
};
