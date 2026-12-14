const { getSupabaseConfig, sendError, sendJson } = require("../lib/server");

module.exports = function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return sendJson(res, 405, { error: "Method not allowed." });
  }
  try {
    const config = getSupabaseConfig();
    return sendJson(res, 200, { url: config.url, anonKey: config.anonKey });
  } catch (error) {
    return sendError(res, error);
  }
};
