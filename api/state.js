const { getSchedule, sendError, sendJson, supabaseRequest } = require("../lib/server");

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return sendJson(res, 405, { error: "Method not allowed." });
  }
  try {
    const rows = await supabaseRequest("station_state?id=eq.main&select=*&limit=1");
    if (!rows.length) return sendJson(res, 404, { error: "Station state is not initialized." });
    const schedule = getSchedule();
    return sendJson(res, 200, {
      ...rows[0],
      is_on_air: schedule.onAir,
      current_schedule: schedule.key
    });
  } catch (error) {
    return sendError(res, error);
  }
};
